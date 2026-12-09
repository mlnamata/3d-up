import { useEffect, useRef, useState } from 'react';
import { Bluetooth, BluetoothOff, FlaskConical, Keyboard, BatteryMedium, Crosshair, Ruler, TriangleRight, Scissors, Camera, Tablet, RotateCcw, Settings2, ChevronRight } from 'lucide-react';
import { useDevices } from '../../store/deviceStore';
import { useCanvas } from '../../store/canvasStore';
import { Section, Segmented } from '../ui';
import { toast } from '../../store/uiStore';
import {
  bluetoothSupported,
  connectLaser,
  disconnectLaser,
  emitMeasurement,
  isSimulated,
  onLaserStatus,
  onMeasurement,
  onTelemetry,
  simulateAngle,
  simulateMeasurement,
  simulateTilt,
  type DeviceTelemetry,
  type LaserStatus,
  type MeasureSource,
} from '../../devices/laser';
import { FLAT, cornerFromAzimuths, requestMotionPermission, screenNormal, tiltFromGravity, watchMotion, type MotionSample, type Vec3 } from '../../devices/ipadSensors';
import { cameraMeasureSupport, measureWithCamera, type CameraSupport } from '../../lib/native';
import { deg, mm, num } from '../../lib/format';
import { applyDimension, currentSize } from '../../canvas/actions';
import { dragLineEnd } from '../../canvas/constraints';
import { cornerAngle, mitreCut, normalizeCornerReading, setCornerAngle } from '../../canvas/angle';

/**
 * Panel „Přístroj“: laser · metr · úhloměr.
 * Každé měřidlo má dvě cesty – přesný přístroj Techta TM 3 (Bluetooth) a čidla samotného iPadu
 * (kamera / LiDAR, gyroskop, akcelerometr), když přístroj není po ruce.
 */

const SOURCE_LABEL: Record<MeasureSource, string> = { laser: 'laser', tape: 'metr', camera: 'kamera' };
const SOURCE_WHO: Record<MeasureSource, string> = { laser: 'Dálkoměr', tape: 'Svinovací metr', camera: 'Kamera iPadu' };

/** Délka bez otevřené klávesnice se zapíše přímo do vybraného prvku (aktivní po celou dobu práce s plátnem). */
export function useLaserAutoApply() {
  useEffect(
    () =>
      onMeasurement((v, source) => {
        const st = useCanvas.getState();
        if (st.dialog?.kind === 'dimension') return; // vyřeší numerická klávesnice
        const who = SOURCE_WHO[source];
        const e = st.drawing.entities.find((x) => x.id === st.selection);
        if (!e) return toast(`${who}: ${num(v)} mm – vyber prvek, kam hodnotu zapsat.`, 'info');
        applyDimension(e.id, e.type === 'rect' ? (e.dimW ? 'h' : 'w') : undefined, v, 'start', true, source);
        toast(`${who}: ${num(v)} mm → ${e.label || (e.type === 'line' ? 'čára' : 'obdélník')}`, 'ok');
      }),
    [],
  );
}

/** Spustí měření kamerou iPadu; výsledek jde stejnou cestou jako z přístroje (klávesnice / vybraný prvek). */
export async function measureByCamera() {
  try {
    const v = await measureWithCamera('Měření kamerou iPadu');
    if (v !== null) emitMeasurement(v, 'camera');
  } catch (e) {
    toast(`Měření kamerou se nezdařilo: ${(e as Error).message ?? e}`, 'bad');
  }
}

export function useCameraSupport() {
  const [cam, setCam] = useState<CameraSupport>({ available: false, lidar: false });
  useEffect(() => {
    let alive = true;
    cameraMeasureSupport().then((c) => alive && setCam(c));
    return () => {
      alive = false;
    };
  }, []);
  return cam;
}

/* ------------------------------------------------------------------ čidla iPadu */

function useIpadMotion() {
  const [on, setOn] = useState(false);
  const [sample, setSample] = useState<MotionSample>({});
  const stop = useRef<(() => void) | null>(null);
  const start = async () => {
    if (stop.current) return true;
    const ok = await requestMotionPermission();
    if (!ok) {
      toast('Čidla pohybu nejsou povolená (Nastavení → Techta Plan → Pohyb a kondice).', 'bad');
      return false;
    }
    stop.current = watchMotion(setSample);
    setOn(true);
    return true;
  };
  useEffect(() => () => stop.current?.(), []);
  return { on, sample, start };
}

type Mode = 'laser' | 'tape' | 'angle';

export function LaserPanel() {
  const [status, setStatus] = useState<LaserStatus>('disconnected');
  const [info, setInfo] = useState<string>();
  const [tel, setTel] = useState<DeviceTelemetry>({});
  const [mode, setMode] = useState<Mode>('laser');
  const [last, setLast] = useState<{ v: number; t: number; source: MeasureSource }[]>([]);
  const cam = useCameraSupport();
  const motion = useIpadMotion();
  // úhel rohu iPadem: první záchyt (azimut), výsledek
  const [firstWall, setFirstWall] = useState<number | null>(null);
  const [ipadCorner, setIpadCorner] = useState<{ v: number; t: number } | null>(null);
  const [deviceCornerAt, setDeviceCornerAt] = useState(0);
  const [flatRef, setFlatRef] = useState<Vec3>(FLAT);
  const [tiltSource, setTiltSource] = useState<'device' | 'ipad'>('device');

  const selection = useCanvas((s) => s.selection);
  const dialogOpen = useCanvas((s) => s.dialog?.kind === 'dimension');
  const entities = useCanvas((s) => s.drawing.entities);
  const sel = entities.find((e) => e.id === selection);

  useEffect(() => onLaserStatus((s, i) => { setStatus(s); setInfo(i); }), []);
  const prevAngle = useRef<number | undefined>(undefined);
  useEffect(
    () =>
      onTelemetry((t) => {
        if (t.angleDeg !== undefined && t.angleDeg !== prevAngle.current) {
          prevAngle.current = t.angleDeg;
          setDeviceCornerAt(Date.now());
        }
        setTel(t);
      }),
    [],
  );
  useEffect(
    () =>
      onMeasurement((v, source) => {
        setLast((l) => [{ v, t: Date.now(), source }, ...l].slice(0, 6));
        if (source !== 'camera') setMode(source); // tabulka přeskočí na to, čím se právě měřilo
      }),
    [],
  );

  const connected = status === 'connected';
  const sim = connected && isSimulated();
  const line = sel?.type === 'line' ? sel : undefined;
  const linePitch = line ? Math.abs((Math.atan2(-(line.b.y - line.a.y), Math.abs(line.b.x - line.a.x)) * 180) / Math.PI) : null;
  const drawnCorner = line ? cornerAngle(entities, line.id) : null;
  const deviceCorner = connected && tel.angleDeg !== undefined ? normalizeCornerReading(tel.angleDeg) : undefined;
  // platí novější z obou měření rohu
  const useIpadCorner = ipadCorner && (deviceCorner === undefined || ipadCorner.t > deviceCornerAt);
  const corner = useIpadCorner ? ipadCorner!.v : deviceCorner;
  const cornerFrom = useIpadCorner ? 'iPad' : deviceCorner !== undefined ? 'přístroj' : '';
  const ipadTilt = motion.sample.gravity ? tiltFromGravity(motion.sample.gravity, flatRef) : undefined;
  const devicePitch = connected && tel.pitchDeg !== undefined ? Math.abs(tel.pitchDeg) : undefined;
  const tilt = tiltSource === 'ipad' ? ipadTilt : devicePitch ?? ipadTilt;
  const target = sel ? currentSize(sel, sel.type === 'rect' ? (sel.dimW ? 'h' : 'w') : undefined) : 0;
  const where = dialogOpen ? 'otevřené klávesnice' : selection ? 'vybraného prvku' : 'vybraného prvku (žádný není vybrán)';
  const normal = motion.sample.orientation ? screenNormal(motion.sample.orientation.alpha, motion.sample.orientation.beta, motion.sample.orientation.gamma) : undefined;

  const captureWall = async () => {
    if (!(await motion.start())) return;
    if (!normal) return toast('Čidla se rozbíhají – zkus to za vteřinu znovu.', 'info');
    if (Math.abs(normal.vertical) > 0.5) return toast('Drž iPad svisle a přilož ho zády na stěnu.', 'info');
    if (firstWall === null) {
      setFirstWall(normal.azimuth);
      toast('1. stěna zachycena – přilož iPad zády na druhou stěnu.', 'ok');
    } else {
      const v = cornerFromAzimuths(firstWall, normal.azimuth);
      setIpadCorner({ v, t: Date.now() });
      setFirstWall(null);
      toast(`Úhel rohu iPadem: ${deg(v)}`, 'ok');
    }
  };

  const cameraButton = (
    <div className="border-t border-line pt-3 mt-1">
      <div className="label flex items-center gap-1.5"><Tablet size={14} /> Bez přístroje – iPadem</div>
      <button className="btn w-full" disabled={!cam.available} onClick={measureByCamera}>
        <Camera size={18} /> Změřit kamerou iPadu
      </button>
      <p className="text-xs text-mute mt-1.5">
        {cam.available
          ? cam.lidar
            ? 'Tento iPad má LiDAR – přesnost kolem ±5 mm na pár metrů.'
            : 'Zaměř začátek a konec. Přesnost kolem ±1 cm – na výrobu raději přístroj.'
          : 'Měření kamerou je v aplikaci Techta Plan pro iPad.'}
      </p>
    </div>
  );

  return (
    <div className="px-4">
      <Section title="Laser · úhloměr · metr">
        <div className={`border px-3 py-2.5 mb-3 flex items-center gap-2 ${connected ? 'border-ok text-ok' : 'border-line text-mute'}`}>
          {connected ? <Bluetooth size={20} /> : <BluetoothOff size={20} />}
          <span className="font-semibold text-sm flex-1">{connected ? info : status === 'connecting' ? 'Připojuji…' : status === 'unsupported' ? 'Bluetooth není k dispozici' : status === 'error' ? `Chyba: ${info}` : 'Přístroj Techta TM 3 nepřipojen'}</span>
          {connected && tel.battery !== undefined && (
            <span className={`flex items-center gap-1 text-xs font-bold tnum ${tel.lowBattery ? 'text-bad' : 'text-mute'}`} title="Baterie přístroje">
              <BatteryMedium size={16} /> {tel.battery} %
            </span>
          )}
        </div>
        {!connected ? (
          <div className="space-y-2 mb-3">
            <button className="btn btn-brand w-full" disabled={!bluetoothSupported()} onClick={() => connectLaser('techta').catch(() => undefined)}>
              <Bluetooth size={18} /> Připojit Techta TM 3
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button className="btn btn-sm" disabled={!bluetoothSupported()} onClick={() => connectLaser('other').catch(() => undefined)}>
                <Bluetooth size={16} /> Bosch / Leica
              </button>
              <button className="btn btn-sm" onClick={() => connectLaser('simulated')}>
                <FlaskConical size={16} /> Simulace TM 3
              </button>
            </div>
          </div>
        ) : (
          <button className="btn btn-sm w-full mb-3" onClick={disconnectLaser}>Odpojit přístroj</button>
        )}
        <button className="btn btn-ghost btn-sm w-full mb-3 justify-between" onClick={() => useDevices.getState().setOpen(useDevices.getState().connectedId ?? '')}>
          <span className="flex items-center gap-2">
            <Settings2 size={16} /> Spravovat zařízení a nástroje
          </span>
          <ChevronRight size={16} />
        </button>

        <Segmented<Mode>
          label="Měřidlo"
          value={mode}
          onChange={(m) => {
            setMode(m);
            if (m === 'angle') motion.start(); // povolení čidel iPadu se musí vyžádat z klepnutí
          }}
          options={[
            { value: 'laser', label: <span className="flex items-center gap-1.5"><Crosshair size={16} /> Laser</span> },
            { value: 'tape', label: <span className="flex items-center gap-1.5"><Ruler size={16} /> Metr</span> },
            { value: 'angle', label: <span className="flex items-center gap-1.5"><TriangleRight size={16} /> Úhloměr</span> },
          ]}
        />

        <div className="space-y-3 mt-3">
          {mode === 'laser' && (
            <>
              {connected ? (
                <p className="text-sm text-mute">Zamiř na protější stěnu a stiskni <b>MĚŘ</b>. Délka se zapíše do {where} a kóta se zamkne.</p>
              ) : (
                <p className="text-sm text-mute">S přístrojem TM 3: zamiř a stiskni <b>MĚŘ</b> – délka se zapíše sama.</p>
              )}
              {sim && (
                <button className="btn w-full" disabled={!sel} onClick={() => simulateMeasurement(target, 'laser')}>
                  {sel ? 'Simulovat laser' : 'Simulace: vyber prvek'}
                </button>
              )}
              {cameraButton}
            </>
          )}
          {mode === 'tape' && (
            <>
              <p className="text-sm text-mute">
                {connected ? 'Vytáhni pásmo, zahákni a stiskni ' : 'S přístrojem TM 3: vytáhni pásmo, zahákni a stiskni '}
                <b>SEND</b>. Pásmo se měří kolečkem přímo na pásce (±1 mm) – niky, rámy, dvířka, vnitřky skříní.
              </p>
              {sim && (
                <button className="btn w-full" disabled={!sel} onClick={() => simulateMeasurement(target, 'tape')}>
                  {sel ? 'Simulovat metr' : 'Simulace: vyber prvek'}
                </button>
              )}
              {cameraButton}
            </>
          )}
          {mode === 'angle' && (
            <>
              <div className="flex items-baseline justify-between">
                <span className="t-head text-[34px] tnum leading-none">{corner !== undefined ? deg(corner, 1) : '—'}</span>
                <span className="text-xs text-mute tnum">{cornerFrom ? `úhel rohu · ${cornerFrom}` : 'úhel rohu'}{cornerFrom === 'přístroj' && tel.angleDeg !== undefined ? ` · rameno ${deg(tel.angleDeg, 1)}` : ''}</span>
              </div>
              {corner !== undefined && (
                <div className="border border-line px-3 py-2 text-sm flex items-center gap-2">
                  <Scissors size={16} className="text-mute shrink-0" />
                  <span className="flex-1">Pokos pro lišty / soklíky</span>
                  <b className="tnum">{deg(mitreCut(corner), 1)}</b>
                </div>
              )}
              <p className="text-xs text-mute">
                {connected ? 'Přístroj: přilož tělo na jednu stěnu, sklop rameno na druhou. Vnější roh se přepočte sám (268° → 92°).' : 'S přístrojem TM 3: tělo na jednu stěnu, rameno na druhou.'}
              </p>
              {sim && (
                <button className="btn btn-sm w-full" disabled={drawnCorner === null} onClick={() => drawnCorner !== null && simulateAngle(drawnCorner + (Math.random() - 0.5) * 4)}>
                  Simulovat přiložení do rohu
                </button>
              )}
              <div>
                <div className="label flex items-center gap-1.5"><Tablet size={14} /> Úhel rohu iPadem</div>
                <button className="btn w-full" onClick={captureWall}>
                  {firstWall === null ? 'Zachytit 1. stěnu' : 'Zachytit 2. stěnu'}
                </button>
                <p className="text-xs text-mute mt-1.5">
                  {firstWall === null ? 'Přilož iPad zády (svisle) na první stěnu a klepni.' : 'Teď ho přilož zády na druhou stěnu a klepni znovu.'} Přesnost kolem ±1°.
                  {firstWall !== null && (
                    <button className="ml-1 underline" onClick={() => setFirstWall(null)}>Znovu</button>
                  )}
                </p>
              </div>
              <button className="btn btn-primary w-full" disabled={drawnCorner === null || corner === undefined} onClick={() => line && corner !== undefined && applyCorner(line.id, corner)}>
                {drawnCorner !== null ? `Nastavit úhel rohu (teď ${deg(drawnCorner)})` : 'Vyber čáru, která navazuje v rohu'}
              </button>

              <div className="pt-3 border-t border-line">
                <div className="flex items-baseline justify-between">
                  <span className="label mb-0">Sklon</span>
                  <Segmented<'device' | 'ipad'>
                    size="sm"
                    label="Zdroj sklonu"
                    value={tiltSource}
                    onChange={(v) => {
                      setTiltSource(v);
                      if (v === 'ipad') motion.start();
                    }}
                    options={[
                      { value: 'device', label: 'Přístroj' },
                      { value: 'ipad', label: 'iPad' },
                    ]}
                  />
                </div>
                <div className="t-head text-[26px] tnum leading-none my-2">{tilt !== undefined ? deg(tilt) : '—'}</div>
                {tiltSource === 'ipad' ? (
                  <>
                    <p className="text-xs text-mute mb-2">Polož iPad displejem nahoru na krokev, schodnici nebo střechu. Natočení na ploše nevadí.</p>
                    <button className="btn btn-sm w-full mb-2" disabled={!motion.sample.gravity} onClick={() => motion.sample.gravity && (setFlatRef(motion.sample.gravity), toast('Kalibrováno – tahle plocha je teď 0°.', 'ok'))}>
                      <RotateCcw size={16} /> Kalibrovat na rovné ploše
                    </button>
                  </>
                ) : (
                  <>
                    {!connected && <p className="text-xs text-mute mb-2">Připoj přístroj, nebo přepni na iPad.</p>}
                    {sim && (
                      <button className="btn btn-sm w-full mb-2" disabled={linePitch === null} onClick={() => linePitch !== null && simulateTilt(linePitch + (Math.random() - 0.5) * 1.5)}>
                        Simulovat položení na čáru
                      </button>
                    )}
                  </>
                )}
                <button className="btn w-full" disabled={!line || tilt === undefined} onClick={() => line && tilt !== undefined && applyPitch(line.id, tilt)}>
                  {line ? `Nastavit sklon čáry (teď ${deg(linePitch ?? 0)})` : 'Vyber čáru'}
                </button>
              </div>
            </>
          )}
        </div>
        <p className="text-xs text-mute mt-3 flex gap-1.5">
          <Keyboard size={14} className="shrink-0 mt-0.5" />
          Délka z laseru, metru i kamery se zapíše do {where} a kóta se zamkne.
        </p>
      </Section>
      {last.length > 0 && (
        <Section title="Poslední měření">
          <ul className="text-sm tnum space-y-1">
            {last.map((m) => (
              <li key={m.t} className="flex justify-between gap-2">
                <span className="font-bold">{mm(m.v)}</span>
                <span className="text-xs uppercase font-bold text-mute">{SOURCE_LABEL[m.source]}</span>
                <span className="text-mute ml-auto">{new Date(m.t).toLocaleTimeString('cs-CZ')}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

/** Dorovná úhel rohu podle měření – vybraná čára se natočí kolem rohu, délka zůstane. */
function applyCorner(id: string, angle: number) {
  const st = useCanvas.getState();
  const l = st.drawing.entities.find((e) => e.id === id);
  if (!l || l.type !== 'line') return;
  st.commit((d) => ({ ...d, entities: setCornerAngle(d.entities, id, angle) }));
  toast(`Úhel rohu ${deg(angle)} → ${l.label || 'čára'} · pokos ${deg(mitreCut(angle))}`, 'ok');
}

/** Natočí čáru na naměřený sklon: otáčí se kolem nižšího konce, délka a směr (vlevo/vpravo, nahoru/dolů) zůstanou. */
function applyPitch(id: string, pitch: number) {
  const st = useCanvas.getState();
  const l = st.drawing.entities.find((e) => e.id === id);
  if (!l || l.type !== 'line') return;
  const lowIsA = l.a.y >= l.b.y; // y roste dolů
  const pivot = lowIsA ? l.a : l.b;
  const other = lowIsA ? l.b : l.a;
  const L = Math.hypot(other.x - pivot.x, other.y - pivot.y);
  const sx = other.x >= pivot.x ? 1 : -1;
  const r = (pitch * Math.PI) / 180;
  const to = { x: pivot.x + sx * L * Math.cos(r), y: pivot.y - L * Math.sin(r) };
  st.commit((d) => ({ ...d, entities: dragLineEnd(d.entities, id, lowIsA ? 'b' : 'a', to) }));
  toast(`Sklon ${deg(pitch)} → ${l.label || 'čára'}`, 'ok');
}

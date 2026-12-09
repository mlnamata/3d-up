import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  Bell,
  Bluetooth,
  Camera,
  CheckCircle2,
  ChevronRight,
  Download,
  FlaskConical,
  Gauge,
  Lightbulb,
  Pencil,
  RefreshCw,
  Ruler,
  ShieldCheck,
  Smartphone,
  Tablet,
  Trash2,
  TriangleAlert,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  bluetoothSupported,
  captureNextMeasurement,
  disconnectLaser,
  onLaserStatus,
  onTelemetry,
  sendCommand,
  setMeasurementCorrection,
  setSimulatedTarget,
  simulateAngle,
  updateFirmware,
  type DeviceTelemetry,
  type Measured,
} from '../../devices/laser';
import { TlpCommand } from '../../devices/techtaProtocol';
import {
  CHECK_INTERVAL_DAYS,
  LOW_BATTERY,
  MODEL_INFO,
  TOLERANCE,
  checkDue,
  lastCheck,
  logToCsv,
  suggestedCorrection,
  updateAvailable,
  useDevices,
  warrantyUntil,
  type DeviceSettings,
  type OwnedDevice,
} from '../../store/deviceStore';
import { toast } from '../../store/uiStore';
import { downloadText, slug } from '../../lib/download';
import { Modal, Section, Segmented, Switch } from '../ui';
import { useCameraSupport } from '../panels/DevicePanel';
import { MeasureTools } from './MeasureTools';
import { startConnect } from './BleScanner';

/* ------------------------------------------------------------------ pomocné */

const ago = (t: number) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'právě teď';
  if (s < 3600) return `před ${Math.round(s / 60)} min`;
  if (s < 86400) return `před ${Math.round(s / 3600)} h`;
  const d = Math.round(s / 86400);
  return d === 1 ? 'včera' : `před ${d} dny`;
};
const date = (t: number | Date) => new Date(t).toLocaleDateString('cs-CZ');
const mmFmt = (v: number) => `${v.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} mm`;

function useLaser() {
  const [status, setStatus] = useState('disconnected');
  const [tel, setTel] = useState<DeviceTelemetry>({});
  useEffect(() => onLaserStatus((s) => setStatus(s)), []);
  useEffect(() => onTelemetry(setTel), []);
  return { status, tel };
}

function Battery({ pct }: { pct?: number }) {
  if (pct === undefined) return <span className="text-mute">—</span>;
  const Icon = pct <= LOW_BATTERY ? BatteryLow : pct < 60 ? BatteryMedium : BatteryFull;
  return (
    <span className={`inline-flex items-center gap-1 tnum ${pct <= LOW_BATTERY ? 'text-bad font-bold' : ''}`}>
      <Icon size={18} /> {pct} %
    </span>
  );
}

function Badge({ tone, children }: { tone: 'ok' | 'bad' | 'accent' | 'mute'; children: ReactNode }) {
  const cls = { ok: 'text-ok border-ok/40', bad: 'text-bad border-bad/40', accent: 'text-accent border-accent/50', mute: 'text-mute' }[tone];
  return <span className={`chip ${cls}`}>{children}</span>;
}

/** Odešle příkaz, pokud je tento přístroj připojený. */
const useSend = (dev: OwnedDevice) => {
  const connected = useDevices((s) => s.connectedId === dev.id);
  return async (cmd: Uint8Array, ok?: string) => {
    if (!connected) return false;
    const r = await sendCommand(cmd);
    if (ok) toast(r ? ok : 'Přístroj příkaz nepřijal.', r ? 'ok' : 'bad');
    return r;
  };
};

/* ------------------------------------------------------------------ obrazovka */

export function DevicesScreen() {
  const open = useDevices((s) => s.open);
  const setOpen = useDevices((s) => s.setOpen);
  const dev = useDevices((s) => s.devices.find((d) => d.id === s.open));
  if (open === null) return null;
  return (
    <div className="fixed inset-0 z-40 bg-bg text-ink flex flex-col" role="dialog" aria-modal="true" aria-label="Správa zařízení">
      <header className="brand-bar flex items-center gap-2 px-3 py-2" style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}>
        <button className="icon-btn" aria-label={dev ? 'Zpět na přístroje' : 'Zavřít správu zařízení'} onClick={() => setOpen(dev ? '' : null)}>
          <ArrowLeft size={22} />
        </button>
        <h1 className="t-head text-[20px] flex-1 truncate">{dev ? dev.name : 'Zařízení'}</h1>
        {!dev && (
          <button className="btn btn-sm glass hover:bg-white/10" onClick={() => setOpen(null)}>
            Hotovo
          </button>
        )}
      </header>
      <main className="flex-1 overflow-y-auto">{dev ? <DeviceDetail dev={dev} /> : <DeviceList />}</main>
    </div>
  );
}

/* ------------------------------------------------------------------ seznam */

function DeviceList() {
  const devices = useDevices((s) => s.devices);
  const connectedId = useDevices((s) => s.connectedId);
  const setOpen = useDevices((s) => s.setOpen);
  const { status } = useLaser();
  const busy = status === 'connecting';
  const connect = startConnect;

  return (
    <div className="max-w-[1100px] mx-auto p-4 pb-10">
      <section className="bg-[#0A0A0A] text-[#F2F2F2] border-b-4 border-[#CC1A1D] -mx-4 -mt-4 px-4 py-6 mb-6">
        <p className="eyebrow text-[#FF3B3E]">Správa zařízení</p>
        <h2 className="t-head text-[30px] leading-tight mt-1">Tvoje přístroje na jednom místě</h2>
        <p className="text-[#D6D6D6] max-w-[60ch] mt-2">
          Baterie, firmware, nastavení, kontrola přesnosti, komu je přístroj půjčený a historie měření. Přístroj se sem přidá sám při prvním připojení.
        </p>
        <div className="flex flex-wrap gap-2 mt-4">
          <button className="btn btn-brand" disabled={busy || !bluetoothSupported()} onClick={() => connect('techta')}>
            <Bluetooth size={18} /> Přidat Techta TM 3
          </button>
          <button className="btn btn-sm glass hover:bg-white/10" disabled={busy || !bluetoothSupported()} onClick={() => connect('other')}>
            Bosch / Leica
          </button>
          <button className="btn btn-sm glass hover:bg-white/10" disabled={busy} onClick={() => connect('simulated')}>
            <FlaskConical size={16} /> Vyzkoušet simulaci
          </button>
        </div>
        {!bluetoothSupported() && <p className="text-sm text-[#A3A3A3] mt-2">Tento prohlížeč neumí Bluetooth – použij aplikaci Techta Plan v iPadu.</p>}
      </section>

      <p className="eyebrow">Přístroje</p>
      <AutoConnectSwitch />
      {devices.length === 0 ? (
        <div className="card p-6 my-3 text-center">
          <Ruler size={36} className="mx-auto text-mute" />
          <p className="font-bold text-lg mt-2">Zatím žádný přístroj</p>
          <p className="text-mute">Zapni Techta TM 3 a klepni na „Přidat Techta TM 3“. Bez přístroje si vše vyzkoušíš v simulaci.</p>
        </div>
      ) : (
        <ul className="grid md:grid-cols-2 gap-3 my-3">
          {devices.map((d) => (
            <li key={d.id}>
              <DeviceCard dev={d} connected={d.id === connectedId} onOpen={() => setOpen(d.id)} />
            </li>
          ))}
        </ul>
      )}

      <p className="eyebrow mt-8">Měřicí nástroje</p>
      <h2 className="t-head text-[24px] mb-3">Spočítá to za tebe</h2>
      <MeasureTools />

      <p className="eyebrow mt-8">Tento iPad</p>
      <ThisIpad />
    </div>
  );
}

function AutoConnectSwitch() {
  const auto = useDevices((s) => s.autoConnect);
  const setAuto = useDevices((s) => s.setAutoConnect);
  return (
    <div className="card px-4 my-3">
      <Switch label="Připojovat přístroje automaticky" checked={auto} onChange={setAuto} />
      <p className="text-sm text-mute pb-3 -mt-1">Jakmile zapneš přístroj, který už byl s tímto iPadem spárovaný, připojí se sám – stačí mít otevřenou aplikaci.</p>
    </div>
  );
}

function DeviceCard({ dev, connected, onOpen }: { dev: OwnedDevice; connected: boolean; onOpen: () => void }) {
  const due = checkDue(dev);
  const upd = updateAvailable(dev);
  return (
    <button className="card w-full text-left p-4 hover:bg-raised flex flex-col gap-3" onClick={onOpen}>
      <div className="flex items-start gap-3">
        <div className={`rounded-lg p-2 ${connected ? 'bg-accent text-white' : 'bg-raised text-mute'}`}>
          <Ruler size={24} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-bold text-[17px] truncate">{dev.name}</div>
          <div className="text-[13px] text-mute truncate">
            {MODEL_INFO[dev.model].name} · {MODEL_INFO[dev.model].tools}
            {dev.serial ? ` · ${dev.serial}` : ''}
          </div>
        </div>
        <ChevronRight className="text-mute shrink-0" />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {connected ? <Badge tone="ok">Připojeno</Badge> : <Badge tone="mute">{ago(dev.lastSeenAt)}</Badge>}
        {dev.simulated && <Badge tone="mute">Simulace</Badge>}
        {upd && <Badge tone="accent">Nový firmware</Badge>}
        {due ? <Badge tone="bad">Zkontrolovat přesnost</Badge> : <Badge tone="ok">Přesnost OK</Badge>}
        {dev.holder && <Badge tone="mute">Má: {dev.holder}</Badge>}
      </div>
      <div className="grid grid-cols-3 gap-2 text-sm">
        <div>
          <div className="label mb-0">Baterie</div>
          <Battery pct={dev.battery} />
        </div>
        <div>
          <div className="label mb-0">Měření</div>
          <span className="tnum">{dev.measurements.toLocaleString('cs-CZ')}</span>
        </div>
        <div>
          <div className="label mb-0">Firmware</div>
          <span className="tnum">{dev.firmware ?? '—'}</span>
        </div>
      </div>
    </button>
  );
}

function ThisIpad() {
  const cam = useCameraSupport();
  const motion = typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  const rows: { icon: ReactNode; name: string; ok: boolean; text: string }[] = [
    { icon: <Bluetooth size={20} />, name: 'Bluetooth', ok: bluetoothSupported(), text: bluetoothSupported() ? 'připojí TM 3, Bosch GLM i Leica DISTO' : 'jen v aplikaci Techta Plan' },
    {
      icon: <Camera size={20} />,
      name: 'Měření kamerou',
      ok: cam.available,
      text: cam.available ? (cam.lidar ? 'LiDAR – přesnost cca ±1 cm' : 'kamera a AR – orientačně ±1–2 cm') : 'jen v aplikaci na iPadu',
    },
    { icon: <Tablet size={20} />, name: 'Úhloměr a sklonoměr', ok: motion, text: motion ? 'gyroskop a akcelerometr iPadu' : 'čidla nejsou k dispozici' },
  ];
  return (
    <div className="card my-3 divide-y divide-line">
      {rows.map((r) => (
        <div key={r.name} className="flex items-center gap-3 p-4">
          <span className={r.ok ? 'text-ok' : 'text-mute'}>{r.icon}</span>
          <div className="flex-1">
            <div className="font-semibold">{r.name}</div>
            <div className="text-sm text-mute">{r.text}</div>
          </div>
          {r.ok ? <CheckCircle2 className="text-ok" size={20} /> : <span className="text-mute text-sm">není</span>}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ detail */

function DeviceDetail({ dev }: { dev: OwnedDevice }) {
  const connected = useDevices((s) => s.connectedId === dev.id);
  const update = useDevices((s) => s.update);
  const remove = useDevices((s) => s.remove);
  const setOpen = useDevices((s) => s.setOpen);
  const { tel } = useLaser();
  const send = useSend(dev);
  const [laserOn, setLaserOn] = useState(false);
  const [check, setCheck] = useState(false);
  const [rename, setRename] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const techta = dev.model === 'techta-tm3';
  const lc = lastCheck(dev);
  const warranty = warrantyUntil(dev);
  const battery = connected ? (tel.battery ?? dev.battery) : dev.battery;

  return (
    <div className="max-w-[1100px] mx-auto p-4 pb-12 grid lg:grid-cols-[1fr_1fr] gap-x-8">
      <div>
        {/* přehled */}
        <div className="card p-4 mb-4">
          <div className="flex items-start gap-3">
            <div className={`rounded-lg p-3 ${connected ? 'bg-accent text-white' : 'bg-raised text-mute'}`}>
              <Ruler size={30} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-black text-[22px] truncate">{dev.name}</h2>
                <button className="icon-btn" aria-label="Přejmenovat přístroj" onClick={() => setRename(true)}>
                  <Pencil size={18} />
                </button>
              </div>
              <div className="text-sm text-mute">
                {MODEL_INFO[dev.model].name} · {dev.serial ?? 'bez sériového čísla'}
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {connected ? <Badge tone="ok">Připojeno</Badge> : <Badge tone="mute">Naposledy {ago(dev.lastSeenAt)}</Badge>}
                {dev.simulated && <Badge tone="mute">Simulace</Badge>}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3 mt-4">
            <div>
              <div className="label mb-0">Baterie</div>
              <Battery pct={battery} />
            </div>
            <div>
              <div className="label mb-0">Měření</div>
              <span className="tnum font-semibold">{dev.measurements.toLocaleString('cs-CZ')}</span>
            </div>
            <div>
              <div className="label mb-0">V evidenci od</div>
              <span className="tnum">{date(dev.addedAt)}</span>
            </div>
          </div>
          {connected && tel.lowBattery && (
            <p className="mt-3 text-bad font-semibold flex items-center gap-2">
              <TriangleAlert size={18} /> Slabá baterie – nabij přístroj přes USB-C.
            </p>
          )}
        </div>

        {/* rychlé akce */}
        <div className="grid grid-cols-2 gap-2 mb-4">
          {connected ? (
            <button className="btn" onClick={disconnectLaser}>
              Odpojit
            </button>
          ) : (
            <button
              className="btn btn-brand"
              onClick={() => startConnect(dev.simulated ? 'simulated' : techta ? 'techta' : 'other')}
            >
              <Bluetooth size={18} /> Připojit
            </button>
          )}
          <button className="btn" disabled={!connected || !techta} onClick={() => send(TlpCommand.beep(), 'Přístroj pípá – hledej ho po zvuku.')}>
            <Bell size={18} /> Najít pípnutím
          </button>
          <button
            className={`btn ${laserOn ? 'btn-primary' : ''}`}
            aria-pressed={laserOn}
            disabled={!connected || !techta}
            onClick={async () => {
              if (await send(TlpCommand.laser(!laserOn))) setLaserOn(!laserOn);
            }}
          >
            <Zap size={18} /> {laserOn ? 'Vypnout paprsek' : 'Zapnout paprsek'}
          </button>
          <button
            className="btn"
            disabled={!connected || !techta}
            onClick={() => {
              if (dev.simulated) setSimulatedTarget(null);
              void send(TlpCommand.measure());
            }}
          >
            <Ruler size={18} /> Změřit z iPadu
          </button>
        </div>
        {!techta && <p className="text-sm text-mute -mt-2 mb-4">Dálkoměry jiných značek umí jen posílat měření – nastavení, pípnutí a paprsek jsou jen u Techta TM 3.</p>}

        {techta && <SettingsSection dev={dev} />}

        <Section title="Kontrola přesnosti">
          <div className="flex items-center gap-3">
            {checkDue(dev) ? <TriangleAlert className="text-bad" /> : <ShieldCheck className="text-ok" />}
            <div className="flex-1">
              {lc ? (
                <>
                  <div className="font-semibold">
                    {lc.ok ? 'V toleranci' : 'Mimo toleranci'} · {date(lc.at)}
                  </div>
                  <div className="text-sm text-mute">
                    odchylka {lc.kind === 'angle' ? `${lc.deviation.toFixed(2)}°` : mmFmt(lc.deviation)}
                    {checkDue(dev) && lc.ok ? ` · doporučeno jednou za ${Math.round(CHECK_INTERVAL_DAYS / 30)} měsíců` : ''}
                  </div>
                </>
              ) : (
                <div className="font-semibold">Ještě neproběhla</div>
              )}
            </div>
            <button className="btn btn-sm" disabled={!connected} onClick={() => setCheck(true)}>
              <Gauge size={16} /> Zkontrolovat
            </button>
          </div>
          {(dev.correction?.laser || dev.correction?.tape) && (
            <div className="mt-3 flex items-center gap-2 text-sm">
              <span className="chip text-accent border-accent/50">Korekce</span>
              {dev.correction.laser ? `laser ${dev.correction.laser > 0 ? '+' : ''}${mmFmt(dev.correction.laser)}` : ''}
              {dev.correction.tape ? ` metr ${dev.correction.tape > 0 ? '+' : ''}${mmFmt(dev.correction.tape)}` : ''}
              <button
                className="btn btn-ghost btn-sm ml-auto"
                onClick={() => {
                  update(dev.id, { correction: {} });
                  if (connected) setMeasurementCorrection({});
                  toast('Korekce zrušena.', 'ok');
                }}
              >
                Zrušit korekci
              </button>
            </div>
          )}
          {dev.checks.length > 1 && (
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer text-mute min-h-touch flex items-center">Historie kontrol ({dev.checks.length})</summary>
              <ul className="divide-y divide-line">
                {dev.checks.map((c, i) => (
                  <li key={i} className="py-1.5 flex justify-between tnum">
                    <span>{date(c.at)}</span>
                    <span>{c.kind === 'angle' ? `${c.deviation.toFixed(2)}°` : mmFmt(c.deviation)}</span>
                    <span className={c.ok ? 'text-ok' : 'text-bad'}>{c.ok ? 'OK' : 'mimo'}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Section>

        {techta && <FirmwareSection dev={dev} connected={connected} />}
      </div>

      <div>
        <Section title="Komu je svěřený">
          <div className="grid grid-cols-2 gap-3">
            <label className="block col-span-2 sm:col-span-1">
              <span className="label">Pracovník</span>
              <input className="field" defaultValue={dev.holder ?? ''} placeholder="např. Pepa – parta 2" onBlur={(e) => update(dev.id, { holder: e.target.value.trim() || undefined })} />
            </label>
            <label className="block col-span-2 sm:col-span-1">
              <span className="label">Datum nákupu</span>
              <input className="field" type="date" defaultValue={dev.purchasedAt ?? ''} onChange={(e) => update(dev.id, { purchasedAt: e.target.value || undefined })} />
            </label>
            <label className="block col-span-2">
              <span className="label">Poznámka</span>
              <textarea className="field py-2 min-h-[80px]" defaultValue={dev.note ?? ''} placeholder="např. spadl ze štaflí 3. 11., kufr č. 4" onBlur={(e) => update(dev.id, { note: e.target.value.trim() || undefined })} />
            </label>
          </div>
          {warranty && (
            <p className={`text-sm mt-2 flex items-center gap-2 ${warranty.getTime() > Date.now() ? 'text-ok' : 'text-mute'}`}>
              <ShieldCheck size={16} />
              {warranty.getTime() > Date.now() ? `Záruka do ${date(warranty)}` : `Záruka skončila ${date(warranty)}`}
            </p>
          )}
        </Section>

        <LogSection dev={dev} />

        <Section title="Tipy k přístroji">
          <ul className="space-y-2 text-[15px]">
            {(techta ? TIPS_TM3 : TIPS_OTHER).map((t) => (
              <li key={t} className="flex gap-2">
                <Lightbulb size={18} className="text-accent shrink-0 mt-0.5" /> <span>{t}</span>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Servis">
          <div className="flex flex-wrap gap-2">
            <button
              className="btn btn-sm"
              onClick={() =>
                void navigator.clipboard?.writeText(serviceBody(dev)).then(
                  () => toast('Údaje pro servis zkopírovány – vlož je do e-mailu nebo zprávy.', 'ok'),
                  () => toast('Kopírování se nepovedlo.', 'bad'),
                )
              }
            >
              <Wrench size={16} /> Údaje pro servis
            </button>
            <button className="btn btn-sm btn-danger" onClick={() => setConfirmRemove(true)}>
              <Trash2 size={16} /> Odebrat ze správy
            </button>
          </div>
        </Section>
      </div>

      {rename && <RenameDialog dev={dev} onClose={() => setRename(false)} />}
      {check && <AccuracyCheckDialog dev={dev} onClose={() => setCheck(false)} />}
      {confirmRemove && (
        <Modal
          title={`Odebrat ${dev.name}?`}
          onClose={() => setConfirmRemove(false)}
          footer={
            <>
              <button className="btn" onClick={() => setConfirmRemove(false)}>
                Ponechat
              </button>
              <button
                className="btn btn-danger"
                onClick={() => {
                  if (connected) disconnectLaser();
                  remove(dev.id);
                  setOpen('');
                  toast(`${dev.name} odebrán ze správy zařízení.`, 'ok');
                }}
              >
                Odebrat přístroj
              </button>
            </>
          }
        >
          <p>Smaže se historie měření, kontroly přesnosti a korekce. Až přístroj znovu připojíš, přidá se jako nový.</p>
        </Modal>
      )}
    </div>
  );
}

const TIPS_TM3 = [
  'Při měření z rohu přepni referenci na koncový kolík – měří se od jeho špičky.',
  'Úhloměr: přilož tělo k jedné stěně, sklopné rameno ke druhé. Úhel rohu i pokos uvidíš hned v aplikaci.',
  'Svinovací metr pošle délku do iPadu stiskem tlačítka na přístroji – nemusíš nic opisovat.',
  'Na přímém slunci laserový bod hůř vidíš – zamiř na tmavší místo nebo použij měřicí terčík.',
  'Po pádu přístroje udělej kontrolu přesnosti – zabere minutu.',
];
const TIPS_OTHER = [
  'Zapni na dálkoměru Bluetooth – hodnota přijde do iPadu po každém měření.',
  'Referenční hranu nastavíš přímo na dálkoměru, aplikace ji převezme tak, jak přijde.',
  'Po pádu přístroje udělej kontrolu přesnosti – zabere minutu.',
];

const serviceBody = (d: OwnedDevice) =>
  [
    `Přístroj: ${MODEL_INFO[d.model].name}`,
    `Sériové číslo: ${d.serial ?? '—'}`,
    `Firmware: ${d.firmware ?? '—'}`,
    `Počet měření: ${d.measurements}`,
    d.purchasedAt ? `Datum nákupu: ${d.purchasedAt}` : '',
    lastCheck(d) ? `Poslední kontrola: ${date(lastCheck(d).at)}, odchylka ${lastCheck(d).deviation}` : '',
    '',
    'Popis závady:',
    '',
  ]
    .filter((x) => x !== '')
    .join('\n');

/* ------------------------------------------------------------------ nastavení */

function SettingsSection({ dev }: { dev: OwnedDevice }) {
  const connected = useDevices((s) => s.connectedId === dev.id);
  const updateSettings = useDevices((s) => s.updateSettings);
  const s = dev.settings;
  const set = async <K extends keyof DeviceSettings>(k: K, v: DeviceSettings[K], cmd: Uint8Array) => {
    updateSettings(dev.id, { [k]: v } as Partial<DeviceSettings>);
    if (!connected) return toast('Uloženo – do přístroje se zapíše při příštím připojení.', 'info');
    if (!(await sendCommand(cmd))) toast('Přístroj nastavení nepřijal – zkusí se to při příštím připojení.', 'bad');
  };
  return (
    <Section title="Nastavení přístroje">
      <div className="space-y-3">
        <div>
          <span className="label">Měřit od</span>
          <Segmented
            label="Referenční hrana"
            value={s.reference}
            onChange={(v) => set('reference', v, TlpCommand.reference(v))}
            options={[
              { value: 0, label: 'Přední hrany' },
              { value: 1, label: 'Zadní hrany' },
              { value: 2, label: 'Kolíku (z rohu)' },
            ]}
          />
        </div>
        <div>
          <span className="label">Jednotky na displeji</span>
          <Segmented
            label="Jednotky"
            value={s.unit}
            onChange={(v) => set('unit', v, TlpCommand.displayUnit(v))}
            options={[
              { value: 0, label: 'mm' },
              { value: 1, label: 'cm' },
              { value: 2, label: 'm' },
            ]}
          />
        </div>
        <div>
          <span className="label">Automatické vypnutí</span>
          <Segmented
            label="Automatické vypnutí"
            value={s.autoOff}
            onChange={(v) => set('autoOff', v, TlpCommand.autoOff(v))}
            options={[1, 3, 5, 10, 30].map((m) => ({ value: m, label: `${m} min` }))}
          />
        </div>
        <Switch label="Zvuk tlačítek a potvrzení" checked={s.sound} onChange={(v) => set('sound', v, TlpCommand.sound(v))} />
        <Switch label="Režim klávesnice (píše do jakékoli aplikace)" checked={s.keyboard} onChange={(v) => set('keyboard', v, TlpCommand.keyboardMode(v))} />
        {!connected && <p className="text-sm text-mute">Přístroj není připojený – změny se do něj zapíšou při příštím připojení.</p>}
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------ firmware */

const CHANGELOG: Record<string, string[]> = {
  '1.0.0': ['Rychlejší měření v průběžném režimu', 'Přesnější úhloměr u úhlů nad 180°', 'Delší výdrž baterie v pohotovosti', 'Nastavení z aplikace (jednotky, vypnutí, zvuk)'],
};

function FirmwareSection({ dev, connected }: { dev: OwnedDevice; connected: boolean }) {
  const [pct, setPct] = useState<number | null>(null);
  const latest = MODEL_INFO[dev.model].latestFirmware;
  const upd = updateAvailable(dev);
  const run = async () => {
    if (!latest) return;
    setPct(0);
    try {
      await updateFirmware(latest, setPct);
      useDevices.getState().update(dev.id, { firmware: latest });
      toast(`Firmware ${latest} nahrán.`, 'ok');
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setPct(null);
    }
  };
  return (
    <Section title="Firmware">
      <div className="flex items-center gap-3">
        <RefreshCw className={upd ? 'text-accent' : 'text-ok'} />
        <div className="flex-1">
          <div className="font-semibold">Verze {dev.firmware ?? '—'}</div>
          <div className="text-sm text-mute">{upd ? `K dispozici ${latest}` : 'Aktuální'}</div>
        </div>
        {upd && (
          <button className="btn btn-sm btn-primary" disabled={!connected || pct !== null} onClick={run}>
            <Download size={16} /> Aktualizovat
          </button>
        )}
      </div>
      {pct !== null && (
        <div className="mt-3" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Nahrávání firmware">
          <div className="h-2 rounded bg-line overflow-hidden">
            <div className="h-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-sm text-mute mt-1">Nahrávám {pct} % – nech přístroj u iPadu a nevypínej ho.</p>
        </div>
      )}
      {upd && latest && CHANGELOG[latest] && (
        <ul className="mt-3 text-sm list-disc pl-5 text-mute">
          {CHANGELOG[latest].map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      )}
      {upd && !connected && <p className="text-sm text-mute mt-2">Pro aktualizaci přístroj připoj.</p>}
    </Section>
  );
}

/* ------------------------------------------------------------------ historie měření */

function LogSection({ dev }: { dev: OwnedDevice }) {
  const clearLog = useDevices((s) => s.clearLog);
  const log = dev.log ?? [];
  const src: Record<string, string> = { laser: 'laser', tape: 'metr', camera: 'kamera' };
  return (
    <Section
      title={`Historie měření (${log.length})`}
      action={
        log.length > 0 ? (
          <div className="flex gap-1">
            <button className="btn btn-sm" onClick={() => downloadText(logToCsv(dev), `mereni-${slug(dev.name)}.csv`, 'text/csv;charset=utf-8')}>
              <Download size={16} /> CSV
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => clearLog(dev.id)} aria-label="Smazat historii měření">
              <Trash2 size={16} />
            </button>
          </div>
        ) : undefined
      }
    >
      {log.length === 0 ? (
        <p className="text-sm text-mute">Každé měření do výkresu se tu zapíše i se zakázkou – hodí se pro kontrolu a vyúčtování.</p>
      ) : (
        <ul className="divide-y divide-line max-h-[280px] overflow-y-auto">
          {log.slice(0, 50).map((e, i) => (
            <li key={i} className="py-1.5 flex items-center gap-3 tnum text-[15px]">
              <span className="font-semibold w-24">{mmFmt(e.mm)}</span>
              <span className="text-mute w-14">{src[e.source]}</span>
              <span className="flex-1 truncate text-mute">{e.project ?? ''}</span>
              <span className="text-mute text-sm">{ago(e.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/* ------------------------------------------------------------------ přejmenování */

function RenameDialog({ dev, onClose }: { dev: OwnedDevice; onClose: () => void }) {
  const [name, setName] = useState(dev.name);
  const connected = useDevices((s) => s.connectedId === dev.id);
  const save = async () => {
    const n = name.trim();
    if (!n) return;
    useDevices.getState().update(dev.id, { name: n });
    if (connected && dev.model === 'techta-tm3') {
      const ok = await sendCommand(TlpCommand.setName(n));
      toast(ok ? 'Jméno uloženo i v přístroji.' : 'Jméno uloženo v aplikaci; přístroj ho nepřijal.', ok ? 'ok' : 'bad');
    }
    onClose();
  };
  return (
    <Modal
      title="Přejmenovat přístroj"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Zrušit
          </button>
          <button className="btn btn-primary" onClick={save} disabled={!name.trim()}>
            Uložit jméno
          </button>
        </>
      }
    >
      <label className="block">
        <span className="label">Jméno</span>
        <input className="field" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} data-autofocus />
      </label>
      <p className="text-sm text-mute mt-2">U Techta TM 3 se jméno zapíše i do přístroje (max. 16 znaků) – v Bluetooth ho pak poznáš, třeba „TM 3 – Pepa“.</p>
    </Modal>
  );
}

/* ------------------------------------------------------------------ kontrola přesnosti */

function AccuracyCheckDialog({ dev, onClose }: { dev: OwnedDevice; onClose: () => void }) {
  const techta = dev.model === 'techta-tm3';
  const [kind, setKind] = useState<'distance' | 'angle'>('distance');
  const [ref, setRef] = useState(2000);
  const [vals, setVals] = useState<Measured[]>([]);
  const [waiting, setWaiting] = useState(false);
  const [done, setDone] = useState(false);
  const { tel } = useLaser();
  const addCheck = useDevices((s) => s.addCheck);
  const update = useDevices((s) => s.update);

  // každé měření během kontroly jde sem, ne do výkresu
  useEffect(() => {
    if (kind !== 'distance' || vals.length >= 3 || done) return;
    const c = captureNextMeasurement();
    setWaiting(true);
    c.result.then((m) => setVals((v) => [...v, m])).catch(() => undefined).finally(() => setWaiting(false));
    return c.cancel;
  }, [kind, vals.length, done]);

  const source = vals[0]?.source === 'tape' ? 'tape' : 'laser';
  const tol = source === 'tape' ? TOLERANCE.tape : TOLERANCE.laser;
  const avg = vals.length ? vals.reduce((s, v) => s + v.mm, 0) / vals.length : 0;
  const rawAvg = vals.length ? vals.reduce((s, v) => s + v.raw, 0) / vals.length : 0;
  const deviation = Math.round((avg - ref) * 10) / 10;
  const ok = Math.abs(deviation) <= tol;
  const corr = suggestedCorrection(ref, rawAvg);

  const angle = tel.angleDeg;
  const angleDev = angle === undefined ? null : Math.round((angle - 90) * 100) / 100;

  const save = (withCorrection: boolean) => {
    if (kind === 'distance') {
      addCheck(dev.id, { at: Date.now(), kind, source, reference: ref, measured: Math.round(avg * 10) / 10, deviation, ok: withCorrection || ok });
      if (withCorrection && corr !== null) {
        const c = { ...dev.correction, [source]: corr };
        update(dev.id, { correction: c });
        setMeasurementCorrection(c);
        toast(`Korekce ${corr > 0 ? '+' : ''}${mmFmt(corr)} uložena – platí pro všechna další měření.`, 'ok');
      } else toast(ok ? 'Přístroj měří v toleranci.' : 'Kontrola uložena – přístroj je mimo toleranci.', ok ? 'ok' : 'bad');
    } else if (angleDev !== null) {
      const aok = Math.abs(angleDev) <= TOLERANCE.angle;
      addCheck(dev.id, { at: Date.now(), kind, source: 'angle', reference: 90, measured: angle!, deviation: angleDev, ok: aok });
      toast(aok ? 'Úhloměr měří v toleranci.' : 'Úhloměr je mimo toleranci – kontaktuj servis.', aok ? 'ok' : 'bad');
    }
    setDone(true);
    onClose();
  };

  const triggerMeasure = () => {
    if (dev.simulated) setSimulatedTarget(ref);
    void sendCommand(TlpCommand.measure());
  };

  return (
    <Modal
      title="Kontrola přesnosti"
      onClose={onClose}
      footer={
        kind === 'distance' ? (
          <>
            <button className="btn" onClick={onClose}>
              Zrušit
            </button>
            {vals.length >= 3 && !ok && corr !== null && (
              <button className="btn" onClick={() => save(true)}>
                Uložit s korekcí {corr > 0 ? '+' : ''}
                {mmFmt(corr)}
              </button>
            )}
            <button className="btn btn-primary" disabled={vals.length < 3} onClick={() => save(false)}>
              Uložit kontrolu
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={onClose}>
              Zrušit
            </button>
            <button className="btn btn-primary" disabled={angleDev === null} onClick={() => save(false)}>
              Uložit kontrolu
            </button>
          </>
        )
      }
    >
      {techta && (
        <div className="mb-4">
          <Segmented
            label="Co kontrolovat"
            value={kind}
            onChange={(k) => {
              setKind(k);
              setVals([]);
            }}
            options={[
              { value: 'distance', label: 'Délka' },
              { value: 'angle', label: 'Úhloměr' },
            ]}
          />
        </div>
      )}
      {kind === 'distance' ? (
        <div className="space-y-4">
          <ol className="list-decimal pl-5 text-[15px] space-y-1">
            <li>Vyber známou vzdálenost – ověřené pásmo, kalibrační přípravek nebo dvě značky na podlaze.</li>
            <li>Zadej ji níže a změř ji třikrát po sobě. Měření se nezapíšou do výkresu.</li>
          </ol>
          <label className="block">
            <span className="label">Známá vzdálenost</span>
            <div className="relative">
              <input
                className="field pr-12"
                inputMode="numeric"
                value={ref}
                onChange={(e) => {
                  setRef(Number(e.target.value.replace(/\D/g, '')) || 0);
                  setVals([]);
                }}
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-mute">mm</span>
            </div>
          </label>
          <div className="grid grid-cols-3 gap-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className={`rounded-lg border-2 px-3 py-2 ${i === vals.length ? 'border-accent' : 'border-line'}`}>
                <div className="label mb-0">{i + 1}. měření</div>
                <div className="font-bold tnum">{vals[i] ? mmFmt(vals[i].mm) : i === vals.length && waiting ? 'čekám…' : '—'}</div>
              </div>
            ))}
          </div>
          {vals.length < 3 && techta && (
            <button className="btn btn-brand w-full" onClick={triggerMeasure}>
              <Ruler size={18} /> Změřit z iPadu
            </button>
          )}
          {vals.length >= 3 && (
            <div className={`rounded-xl p-4 ${ok ? 'bg-ok/15' : 'bg-bad/10'}`} role="status">
              <div className={`font-black text-xl ${ok ? 'text-ok' : 'text-bad'}`}>{ok ? 'V toleranci' : 'Mimo toleranci'}</div>
              <div className="tnum">
                průměr {mmFmt(avg)} · odchylka {deviation > 0 ? '+' : ''}
                {mmFmt(deviation)} · tolerance ±{tol} mm
              </div>
              {!ok && corr === null && <p className="text-sm mt-1">Odchylka je příliš velká na korekci – pošli přístroj do servisu.</p>}
              {!ok && corr !== null && <p className="text-sm mt-1">Můžeš uložit korekci – aplikace ji přičte ke každému měření tímto přístrojem.</p>}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <ol className="list-decimal pl-5 text-[15px] space-y-1">
            <li>Přilož přístroj a sklopné rameno k ověřenému úhelníku 90°.</li>
            <li>Až se hodnota ustálí, ulož kontrolu.</li>
          </ol>
          <div className="text-center py-3">
            <div className="label mb-0">Úhloměr ukazuje</div>
            <div className="text-[44px] font-black tnum">{angle === undefined ? '—' : `${angle.toFixed(2)}°`}</div>
            {angleDev !== null && (
              <div className={Math.abs(angleDev) <= TOLERANCE.angle ? 'text-ok font-semibold' : 'text-bad font-semibold'}>
                odchylka {angleDev > 0 ? '+' : ''}
                {angleDev.toFixed(2)}° · tolerance ±{TOLERANCE.angle}°
              </div>
            )}
          </div>
          {dev.simulated && (
            <button className="btn btn-sm w-full" onClick={() => simulateAngle(90 + (Math.random() - 0.5) * 0.3)}>
              <Smartphone size={16} /> Simulace: přiložit k úhelníku
            </button>
          )}
        </div>
      )}
    </Modal>
  );
}

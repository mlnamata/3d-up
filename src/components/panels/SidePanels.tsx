import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, Lock, Unlock, Check, ImagePlus, Trash2, Bluetooth, BluetoothOff, FlaskConical, AlertTriangle, XCircle, CheckCircle2, Keyboard, CheckCheck, BatteryMedium } from 'lucide-react';
import { useCanvas } from '../../store/canvasStore';
import { useProjects } from '../../store/projectStore';
import { LAYERS, type LayerId, type Substrate } from '../../types';
import { Field, NumField, Section, Select, Switch } from '../ui';
import { compressImage, pdfToImage } from '../../media/media';
import { toast } from '../../store/uiStore';
import { bluetoothSupported, connectLaser, disconnectLaser, isSimulated, onLaserStatus, onMeasurement, onTelemetry, simulateMeasurement, simulateTilt, type DeviceTelemetry, type LaserStatus } from '../../devices/laser';
import { SUBSTRATES } from '../../data/materials';
import { runChecklist, type CheckItem } from '../../engines/checklist';
import { computeProduction } from '../../engines';
import { dateTime, deg, mm, num } from '../../lib/format';
import { entitiesBox } from '../../lib/geometry';
import { applyDimension, currentSize } from '../../canvas/actions';
import { dragLineEnd } from '../../canvas/constraints';

/* ------------------------------------------------------------------ vrstvy */

const LAYER_DOT: Record<LayerId, string> = { existing: 'bg-[rgb(var(--l-existing))]', new: 'bg-[rgb(var(--l-new))]', install: 'bg-[rgb(var(--l-install))]' };

export function LayersPanel() {
  const layers = useCanvas((s) => s.drawing.layers);
  const active = useCanvas((s) => s.activeLayer);
  const counts = useCanvas((s) => s.drawing.entities.reduce((m, e) => ({ ...m, [e.layer]: (m[e.layer] ?? 0) + 1 }), {} as Record<string, number>));
  const patch = (id: LayerId, p: Partial<(typeof layers)[LayerId]>) =>
    useCanvas.getState().commit((d) => ({ ...d, layers: { ...d.layers, [id]: { ...d.layers[id], ...p } } }));
  return (
    <div className="px-4">
      <Section title="Vrstvy výkresu">
        <div className="space-y-1.5">
          {LAYERS.map((l) => (
            <div key={l.id} className={`flex items-center gap-1 rounded-lg border pl-3 ${active === l.id ? 'border-accent bg-accent/10' : 'border-line'}`}>
              <button className="flex-1 flex items-center gap-2.5 min-h-touch text-left" onClick={() => useCanvas.getState().set('activeLayer', l.id)} aria-pressed={active === l.id}>
                <span className={`w-3 h-3 rounded-full ${LAYER_DOT[l.id]}`} />
                <span className="font-semibold text-[15px]">{l.name}</span>
                <span className="text-xs text-mute tnum">{counts[l.id] ?? 0}</span>
                {active === l.id && <Check size={16} className="text-accent" />}
              </button>
              <button className="icon-btn" onClick={() => patch(l.id, { visible: !layers[l.id].visible })} aria-label={layers[l.id].visible ? `Skrýt ${l.name}` : `Zobrazit ${l.name}`} title={layers[l.id].visible ? 'Skrýt' : 'Zobrazit'}>
                {layers[l.id].visible ? <Eye size={20} /> : <EyeOff size={20} className="text-mute" />}
              </button>
              <button className="icon-btn" onClick={() => patch(l.id, { locked: !layers[l.id].locked })} aria-label={layers[l.id].locked ? `Odemknout ${l.name}` : `Zamknout ${l.name}`} title={layers[l.id].locked ? 'Odemknout' : 'Zamknout'}>
                {layers[l.id].locked ? <Lock size={20} /> : <Unlock size={20} className="text-mute" />}
              </button>
            </div>
          ))}
        </div>
        <p className="text-xs text-mute mt-2">Nové prvky se kreslí do aktivní vrstvy. Niky jdou do stávajícího stavu, překážky do instalací.</p>
      </Section>
      <UnderlayPanel />
    </div>
  );
}

/* ------------------------------------------------------------------ podklad */

function UnderlayPanel() {
  const u = useCanvas((s) => s.drawing.underlay);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<NonNullable<typeof u>>) => useCanvas.getState().commit((d) => (d.underlay ? { ...d, underlay: { ...d.underlay, ...p } } : d));
  const onFile = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    try {
      const img = f.type === 'application/pdf' ? await pdfToImage(f) : await compressImage(f, 2400, 0.85);
      const st = useCanvas.getState();
      const box = entitiesBox(st.drawing.entities);
      const widthMm = box ? Math.max(2000, box.maxX - box.minX) : 5000;
      st.commit((d) => ({ ...d, underlay: { src: img.dataUrl, name: f.name, x: box?.minX ?? 0, y: box?.minY ?? 0, widthMm, aspect: img.h / img.w, opacity: 0.45, visible: true } }));
      if (!box) setTimeout(() => useCanvas.getState().fit([{ id: 'u', type: 'rect', x: 0, y: 0, w: widthMm, h: widthMm * (img.h / img.w), layer: 'existing', kind: 'generic', splitsX: [], splitsY: [] }]), 0);
      toast('Podklad vložen. Nastav jeho skutečnou šířku v mm pro správné měřítko.', 'ok');
    } catch (e) {
      toast(`Podklad nelze načíst: ${(e as Error).message}`, 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Podklad (fotka / PDF)">
      <input ref={fileRef} type="file" accept="image/*,application/pdf" hidden onChange={(e) => onFile(e.target.files?.[0])} />
      {!u ? (
        <button className="btn w-full" onClick={() => fileRef.current?.click()} disabled={busy}>
          <ImagePlus size={18} /> {busy ? 'Načítám…' : 'Nahrát fotku stěny nebo PDF půdorysu'}
        </button>
      ) : (
        <div className="space-y-3">
          <div className="text-sm truncate font-semibold">{u.name}</div>
          <Switch checked={u.visible} onChange={(v) => set({ visible: v })} label="Zobrazit podklad" />
          <Field label={`Průhlednost ${Math.round(u.opacity * 100)} %`}>
            <input type="range" min={0.1} max={1} step={0.05} value={u.opacity} onChange={(e) => useCanvas.getState().live((d) => (d.underlay ? { ...d, underlay: { ...d.underlay, opacity: Number(e.target.value) } } : d))} className="w-full h-10 accent-[rgb(var(--accent))]" />
          </Field>
          <NumField label="Skutečná šířka podkladu" value={Math.round(u.widthMm)} onChange={(v) => set({ widthMm: v })} min={10} hint="Kalibrace měřítka – zadej známý rozměr celé šířky obrázku." />
          <div className="grid grid-cols-2 gap-2">
            <NumField label="Posun X" value={Math.round(u.x)} onChange={(v) => set({ x: v })} />
            <NumField label="Posun Y" value={Math.round(u.y)} onChange={(v) => set({ y: v })} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn btn-sm" onClick={() => fileRef.current?.click()}>Vyměnit</button>
            <button className="btn btn-sm btn-danger" onClick={() => useCanvas.getState().commit((d) => ({ ...d, underlay: undefined }))}>
              <Trash2 size={16} /> Odebrat
            </button>
          </div>
        </div>
      )}
    </Section>
  );
}

/* ------------------------------------------------------------------ dálkoměr */

/** Hodnota z dálkoměru bez otevřené klávesnice se zapíše přímo do vybraného prvku (aktivní po celou dobu práce s plátnem). */
export function useLaserAutoApply() {
  useEffect(
    () =>
      onMeasurement((v) => {
        const st = useCanvas.getState();
        if (st.dialog?.kind === 'dimension') return; // vyřeší numerická klávesnice
        const e = st.drawing.entities.find((x) => x.id === st.selection);
        if (!e) return toast(`Dálkoměr: ${num(v)} mm – vyber prvek, kam hodnotu zapsat.`, 'info');
        applyDimension(e.id, e.type === 'rect' ? (e.dimW ? 'h' : 'w') : undefined, v, 'start', true, 'laser');
        toast(`Kóta z dálkoměru: ${num(v)} mm → ${e.label || (e.type === 'line' ? 'čára' : 'obdélník')}`, 'ok');
      }),
    [],
  );
}

export function LaserPanel() {
  const [status, setStatus] = useState<LaserStatus>('disconnected');
  const [info, setInfo] = useState<string>();
  const [tel, setTel] = useState<DeviceTelemetry>({});
  const [last, setLast] = useState<{ v: number; t: number }[]>([]);
  const selection = useCanvas((s) => s.selection);
  const dialogOpen = useCanvas((s) => s.dialog?.kind === 'dimension');
  const sel = useCanvas((s) => s.drawing.entities.find((e) => e.id === s.selection));

  useEffect(() => onLaserStatus((s, i) => { setStatus(s); setInfo(i); }), []);
  useEffect(() => onTelemetry(setTel), []);
  useEffect(() => onMeasurement((v) => setLast((l) => [{ v, t: Date.now() }, ...l].slice(0, 6))), []);

  const connected = status === 'connected';
  const line = sel?.type === 'line' ? sel : undefined;
  const linePitch = line ? Math.abs((Math.atan2(-(line.b.y - line.a.y), Math.abs(line.b.x - line.a.x)) * 180) / Math.PI) : null;
  return (
    <div className="px-4">
      <Section title="Měřicí přístroj">
        <div className={`border px-3 py-2.5 mb-3 flex items-center gap-2 ${connected ? 'border-ok text-ok' : 'border-line text-mute'}`}>
          {connected ? <Bluetooth size={20} /> : <BluetoothOff size={20} />}
          <span className="font-semibold text-sm flex-1">{connected ? info : status === 'connecting' ? 'Připojuji…' : status === 'unsupported' ? 'Web Bluetooth nepodporován' : status === 'error' ? `Chyba: ${info}` : 'Nepřipojeno'}</span>
          {connected && tel.battery !== undefined && (
            <span className={`flex items-center gap-1 text-xs font-bold tnum ${tel.lowBattery ? 'text-bad' : 'text-mute'}`} title="Baterie přístroje">
              <BatteryMedium size={16} /> {tel.battery} %
            </span>
          )}
        </div>
        {!connected ? (
          <div className="space-y-2">
            <button className="btn btn-brand w-full" disabled={!bluetoothSupported()} onClick={() => connectLaser('bluetooth').catch(() => undefined)}>
              <Bluetooth size={18} /> Připojit Techta Laser TL 50
            </button>
            <button className="btn w-full" disabled={!bluetoothSupported()} onClick={() => connectLaser('bluetooth').catch(() => undefined)}>
              <Bluetooth size={18} /> Bosch GLM / Leica DISTO
            </button>
            <button className="btn w-full" onClick={() => connectLaser('simulated')}>
              <FlaskConical size={18} /> Simulace TL 50 (bez přístroje)
            </button>
            {!bluetoothSupported() && (
              <p className="text-xs text-mute">
                Safari na iPadu Web Bluetooth neumí. Techta Laser přepni dlouhým stiskem tlačítka do režimu <b>klávesnice</b> – naměřená hodnota se zapíše do otevřené numerické klávesnice. Plné spojení (náklon, baterie) funguje v prohlížeči Bluefy.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <button className="btn w-full" disabled={!sel} onClick={() => sel && simulateMeasurement(currentSize(sel, sel.type === 'rect' ? (sel.dimW ? 'h' : 'w') : undefined))}>
              Změřit vybraný prvek {sel ? '' : '(vyber prvek)'}
            </button>
            <button className="btn btn-sm w-full" onClick={disconnectLaser}>Odpojit</button>
          </div>
        )}
        <p className="text-xs text-mute mt-3 flex gap-1.5">
          <Keyboard size={14} className="shrink-0 mt-0.5" />
          Naměřená hodnota se zapíše do {dialogOpen ? 'otevřené klávesnice' : selection ? 'vybraného prvku' : 'vybraného prvku (žádný není vybrán)'} a kóta se zamkne.
        </p>
      </Section>
      {connected && tel.pitchDeg !== undefined && (
        <Section title="Sklonoměr">
          <div className="flex items-baseline justify-between">
            <span className="t-head text-[34px] tnum leading-none">{deg(Math.abs(tel.pitchDeg))}</span>
            <span className="text-xs text-mute tnum">příčně {deg(tel.rollDeg ?? 0)}</span>
          </div>
          <p className="text-xs text-mute mt-1 mb-2">Přilož přístroj na krokev, schodnici nebo šikmou stěnu.</p>
          {isSimulated() && (
            <button className="btn btn-sm w-full mb-2" disabled={linePitch === null} onClick={() => linePitch !== null && simulateTilt(linePitch + (Math.random() - 0.5) * 1.5)}>
              Simulovat přiložení na vybranou čáru
            </button>
          )}
          <button className="btn w-full" disabled={!line} onClick={() => line && applyPitch(line.id, Math.abs(tel.pitchDeg!))}>
            Nastavit sklon vybrané čáry {line ? `(teď ${deg(linePitch ?? 0)})` : '(vyber čáru)'}
          </button>
        </Section>
      )}
      {last.length > 0 && (
        <Section title="Poslední měření">
          <ul className="text-sm tnum space-y-1">
            {last.map((m) => (
              <li key={m.t} className="flex justify-between"><span className="font-bold">{mm(m.v)}</span><span className="text-mute">{new Date(m.t).toLocaleTimeString('cs-CZ')}</span></li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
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
  toast(`Sklon ${deg(pitch)} z přístroje → ${l.label || 'čára'}`, 'ok');
}

/* ------------------------------------------------------------------ předodjezdový checklist */

export function ChecklistPanel() {
  const project = useProjects((s) => s.current)!;
  const drawing = useCanvas((s) => s.drawing);
  const patch = useProjects((s) => s.patch);
  const items = useMemo(() => {
    const p = { ...project, drawing };
    return runChecklist(p, drawing, computeProduction(p));
  }, [project, drawing]);
  const errors = items.filter((i) => i.level === 'error');
  const site = project.site;
  const setAccess = (k: keyof typeof site.access, v: boolean | null) => patch((p) => ({ ...p, site: { ...p.site, access: { ...p.site.access, [k]: v } } }));

  const focus = (it: CheckItem) => {
    const st = useCanvas.getState();
    st.set('highlight', it.entityIds ?? []);
    if (it.entityIds?.length) {
      const ents = st.drawing.entities.filter((e) => it.entityIds!.includes(e.id));
      if (ents.length) st.fit(ents);
      if (it.action === 'dimension') {
        const first = ents[0];
        if (first) {
          st.select(first.id);
          st.setTool('dimension');
        }
      }
      if (it.action === 'niche' && ents[0]) st.set('dialog', { kind: 'niche', id: ents[0].id });
    }
  };

  const close = () => {
    if (errors.length && !confirm(`Kontrola hlásí ${errors.length} chyb. Opravdu uzavřít zaměření?`)) return;
    patch((p) => ({ ...p, measurementClosedAt: Date.now(), phase: 3 }));
    toast('Zaměření uzavřeno – pokračuj přepočtem do výroby.', 'ok');
  };

  return (
    <div className="px-4 pb-6">
      <Section title="Podmínky na stavbě">
        <div className="space-y-3">
          <Select<Substrate> label="Typ zdiva / podkladu (kotvení)" value={site.substrate} options={[{ value: '' as Substrate, label: '— vyber —' }, ...SUBSTRATES.map((s) => ({ value: s.id as Substrate, label: s.name }))]} onChange={(v) => patch((p) => ({ ...p, site: { ...p.site, substrate: v } }))} />
          <div>
            <span className="label">Průchodnost (potvrdit)</span>
            {(['stairs', 'lift', 'door'] as const).map((k) => (
              <div key={k} className="flex items-center gap-2 mb-1.5">
                <span className="w-24 text-[15px]">{{ stairs: 'Schodiště', lift: 'Výtah', door: 'Dveře' }[k]}</span>
                {([[true, 'Projde'], [false, 'Netýká se']] as const).map(([v, l]) => (
                  <button key={l} className={`btn btn-sm flex-1 ${site.access[k] === v ? (v ? 'bg-ok text-white border-ok' : 'bg-ink text-bg border-ink') : ''}`} onClick={() => setAccess(k, site.access[k] === v ? null : v)}>
                    {l}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <NumField label="Nejužší průchod – šířka" value={site.accessWidth} onChange={(v) => patch((p) => ({ ...p, site: { ...p.site, accessWidth: v } }))} min={100} />
            <NumField label="– výška" value={site.accessHeight} onChange={(v) => patch((p) => ({ ...p, site: { ...p.site, accessHeight: v } }))} min={100} />
          </div>
        </div>
      </Section>
      <Section title={`Předodjezdová kontrola · ${errors.length ? `${errors.length} chyb` : 'OK'}`}>
        <ul className="space-y-1.5">
          {items.map((it) => (
            <li key={it.id}>
              <button className={`w-full text-left flex gap-2.5 rounded-lg border px-3 py-2.5 ${it.level === 'error' ? 'border-bad/60' : it.level === 'warn' ? 'border-warn/60' : 'border-line'}`} onClick={() => focus(it)}>
                {it.level === 'error' ? <XCircle size={20} className="text-bad shrink-0" /> : it.level === 'warn' ? <AlertTriangle size={20} className="text-warn shrink-0" /> : <CheckCircle2 size={20} className="text-ok shrink-0" />}
                <span>
                  <span className="block font-semibold text-[14px] leading-snug">{it.title}</span>
                  {it.detail && <span className="block text-xs text-mute mt-0.5">{it.detail}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {project.measurementClosedAt ? (
          <p className="text-sm text-ok font-semibold mt-3 flex items-center gap-1.5"><CheckCheck size={18} /> Zaměření uzavřeno {dateTime(project.measurementClosedAt)}</p>
        ) : (
          <button className={`btn w-full mt-3 ${errors.length ? '' : 'btn-primary'}`} onClick={close}>
            <CheckCheck size={18} /> Uzavřít zaměření
          </button>
        )}
      </Section>
      <Section title="Poznámky ke stavbě">
        <textarea className="field min-h-[90px] py-2" defaultValue={site.notes} onBlur={(e) => patch((p) => ({ ...p, site: { ...p.site, notes: e.target.value } }))} placeholder="Přístup, parkování, klíče, kontakt na stavbyvedoucího…" />
      </Section>
    </div>
  );
}

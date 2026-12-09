import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Box, Copy, Crosshair, Maximize2, Plus, Ruler, Sigma, Square, Triangle, Trash2 } from 'lucide-react';
import {
  connectedDevice,
  interceptMeasurements,
  onLaserStatus,
  onTelemetry,
  sendCommand,
  setSimulatedTarget,
  type DeviceTelemetry,
  type MeasureSource,
  type Measured,
} from '../../devices/laser';
import { TlpCommand } from '../../devices/techtaProtocol';
import { toast } from '../../store/uiStore';

/* ------------------------------------------------------------------ výpočty (testované) */

export const area = (a: number, b: number) => (a * b) / 1e6; // m²
export const volume = (a: number, b: number, c: number) => (a * b * c) / 1e9; // m³
/** Nepřímá výška: přepona (šikmo nahoru) a odvěsna (vodorovně kolmo) → druhá odvěsna. */
export const pythagoras = (hyp: number, leg: number) => (hyp > leg ? Math.sqrt(hyp * hyp - leg * leg) : null);
/** Výška a vodorovná vzdálenost z jednoho měření a sklonu přístroje. */
export const fromTilt = (d: number, pitchDeg: number) => ({
  height: Math.abs(d * Math.sin((pitchDeg * Math.PI) / 180)),
  horizontal: Math.abs(d * Math.cos((pitchDeg * Math.PI) / 180)),
});
/** Vytyčení: nejbližší cíl z řady (start + n·krok) a kolik k němu zbývá (kladně = dál od přístroje). */
export const stakeOut = (measured: number, start: number, step: number) => {
  const n = step > 0 ? Math.max(0, Math.round((measured - start) / step)) : 0;
  const target = start + n * step;
  return { n: n + 1, target, remaining: Math.round((target - measured) * 10) / 10 };
};

const fmt = (v: number, digits = 0) => v.toLocaleString('cs-CZ', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const fmtMm = (v: number) => `${fmt(Math.round(v))} mm`;

/* ------------------------------------------------------------------ společné */

type ToolId = 'area' | 'volume' | 'pyth' | 'tilt' | 'stake' | 'minmax' | 'sum';

export const TOOLS: { id: ToolId; name: string; text: string; icon: ReactNode }[] = [
  { id: 'area', name: 'Plocha', text: 'Dvě délky → m² a obvod', icon: <Square size={22} /> },
  { id: 'volume', name: 'Objem', text: 'Tři délky → m³', icon: <Box size={22} /> },
  { id: 'pyth', name: 'Nepřímá výška', text: 'Pythagoras ze dvou měření', icon: <Triangle size={22} /> },
  { id: 'tilt', name: 'Výška ze sklonu', text: 'Jedno měření + sklonoměr TM 3', icon: <Ruler size={22} /> },
  { id: 'stake', name: 'Vytyčení', text: 'Rozteče krokví, sloupků, latí', icon: <Crosshair size={22} /> },
  { id: 'minmax', name: 'Min / Max', text: 'Kolmá vzdálenost, úhlopříčka', icon: <Maximize2 size={22} /> },
  { id: 'sum', name: 'Součet', text: 'Sčítání a odečítání úseků', icon: <Sigma size={22} /> },
];

/** Dokud je nástroj otevřený, měření jdou do něj, ne do výkresu. */
function useToolMeasurements(fn: (m: Measured) => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => interceptMeasurements((m) => ref.current(m)), []);
}

function useTelemetry() {
  const [t, setT] = useState<DeviceTelemetry>({});
  useEffect(() => onTelemetry(setT), []);
  return t;
}

function MeasureButton({ label = 'Změřit', target }: { label?: string; target?: number }) {
  const [connected, setConnected] = useState(false);
  useEffect(() => onLaserStatus((s) => setConnected(s === 'connected')), []);
  const dev = connectedDevice();
  if (!connected) return <p className="text-sm text-mute">Připoj přístroj – měř tlačítkem na přístroji nebo odsud.</p>;
  if (!dev?.controllable) return <p className="text-sm text-mute">Změř tlačítkem na přístroji – hodnota se objeví tady.</p>;
  return (
    <button
      className="btn btn-brand w-full"
      onClick={() => {
        if (dev.simulated) setSimulatedTarget(target ?? null);
        void sendCommand(TlpCommand.measure());
      }}
    >
      <Ruler size={18} /> {label}
    </button>
  );
}

function Result({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <div className="border-l-4 border-accent pl-3">
      <div className="label mb-0">{label}</div>
      <div className={`font-black tnum ${big ? 'text-[34px] leading-tight' : 'text-xl'}`}>{value}</div>
    </div>
  );
}

const copy = (text: string) => {
  void navigator.clipboard?.writeText(text).then(
    () => toast('Zkopírováno.', 'ok'),
    () => toast('Kopírování se nepovedlo.', 'bad'),
  );
};

/** Nástroj s pevnými políčky – každé měření vyplní aktivní políčko a posune se na další. */
function SlotTool({ labels, children }: { labels: string[]; children: (v: (number | null)[]) => ReactNode }) {
  const [vals, setVals] = useState<(number | null)[]>(labels.map(() => null));
  const [active, setActive] = useState(0);
  useToolMeasurements((m) => {
    setVals((v) => v.map((x, i) => (i === active ? m.mm : x)));
    setActive((a) => (a + 1) % labels.length);
  });
  return (
    <div className="space-y-4">
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${labels.length}, minmax(0, 1fr))` }}>
        {labels.map((l, i) => (
          <button
            key={l}
            aria-pressed={i === active}
            onClick={() => setActive(i)}
            className={`text-left rounded-lg border-2 px-3 py-2 ${i === active ? 'border-accent bg-accent/5' : 'border-line'}`}
          >
            <div className="label mb-0">{l}</div>
            <div className="text-lg font-bold tnum">{vals[i] === null ? '—' : fmtMm(vals[i]!)}</div>
          </button>
        ))}
      </div>
      <MeasureButton label={`Změřit: ${labels[active].toLowerCase()}`} />
      {children(vals)}
    </div>
  );
}

/* ------------------------------------------------------------------ jednotlivé nástroje */

function AreaTool() {
  return (
    <SlotTool labels={['Délka', 'Šířka']}>
      {([a, b]) =>
        a && b ? (
          <div className="grid grid-cols-2 gap-3">
            <Result big label="Plocha" value={`${fmt(area(a, b), 2)} m²`} />
            <Result label="Obvod" value={`${fmt((2 * (a + b)) / 1000, 2)} m`} />
            <button className="btn btn-sm col-span-2" onClick={() => copy(`${fmt(area(a, b), 2)} m²`)}>
              <Copy size={16} /> Kopírovat
            </button>
          </div>
        ) : null
      }
    </SlotTool>
  );
}

function VolumeTool() {
  return (
    <SlotTool labels={['Délka', 'Šířka', 'Výška']}>
      {([a, b, c]) =>
        a && b && c ? (
          <div className="grid grid-cols-2 gap-3">
            <Result big label="Objem" value={`${fmt(volume(a, b, c), 3)} m³`} />
            <Result label="Podlaha" value={`${fmt(area(a, b), 2)} m²`} />
            <Result label="Stěny" value={`${fmt((2 * (a + b) * c) / 1e6, 2)} m²`} />
          </div>
        ) : null
      }
    </SlotTool>
  );
}

function PythTool() {
  return (
    <div className="space-y-3">
      <p className="text-sm text-mute">Změř šikmo k hornímu bodu, pak vodorovně kolmo ke stěně. Výška se dopočítá – nemusíš nikam lézt.</p>
      <SlotTool labels={['Šikmo nahoru', 'Vodorovně']}>
        {([h, l]) => {
          if (!h || !l) return null;
          const r = pythagoras(h, l);
          return r === null ? <p className="text-bad font-semibold">Šikmé měření musí být delší než vodorovné.</p> : <Result big label="Výška" value={fmtMm(r)} />;
        }}
      </SlotTool>
    </div>
  );
}

function TiltTool() {
  const tel = useTelemetry();
  const [m, setM] = useState<{ d: number; pitch: number } | null>(null);
  useToolMeasurements((x) => {
    if (tel.pitchDeg === undefined) return toast('Přístroj neposílá sklon – tahle funkce potřebuje Techta TM 3.', 'bad');
    setM({ d: x.mm, pitch: tel.pitchDeg });
  });
  const r = m && fromTilt(m.d, m.pitch);
  return (
    <div className="space-y-4">
      <p className="text-sm text-mute">Zamiř přístrojem na horní bod. TM 3 změří vzdálenost i svůj sklon a dopočítá výšku a vodorovnou vzdálenost.</p>
      <Result label="Sklon přístroje" value={tel.pitchDeg === undefined ? '—' : `${fmt(tel.pitchDeg, 1)}°`} />
      <MeasureButton />
      {r && m && (
        <div className="grid grid-cols-3 gap-3">
          <Result label="Šikmo" value={fmtMm(m.d)} />
          <Result big label="Výška" value={fmtMm(r.height)} />
          <Result label="Vodorovně" value={fmtMm(r.horizontal)} />
        </div>
      )}
    </div>
  );
}

function StakeTool() {
  const [start, setStart] = useState(600);
  const [step, setStep] = useState(600);
  const [last, setLast] = useState<number | null>(null);
  const [cont, setCont] = useState(false);
  const hitRef = useRef<number | null>(null);
  useToolMeasurements((m) => {
    setLast(m.mm);
    const s = stakeOut(m.mm, start, step);
    if (Math.abs(s.remaining) <= 1 && hitRef.current !== s.n) {
      hitRef.current = s.n;
      void sendCommand(TlpCommand.beep());
    }
  });
  useEffect(
    () => () => {
      void sendCommand(TlpCommand.continuous(false));
    },
    [],
  );
  const s = last === null ? null : stakeOut(last, start, step);
  const ok = s && Math.abs(s.remaining) <= 1;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">První bod</span>
          <input className="field" inputMode="numeric" value={start} onChange={(e) => setStart(Number(e.target.value.replace(/\D/g, '')) || 0)} />
        </label>
        <label className="block">
          <span className="label">Rozteč</span>
          <input className="field" inputMode="numeric" value={step} onChange={(e) => setStep(Number(e.target.value.replace(/\D/g, '')) || 0)} />
        </label>
      </div>
      <div className="flex gap-2">
        <button
          className={`btn flex-1 ${cont ? 'btn-primary' : ''}`}
          aria-pressed={cont}
          onClick={() => {
            const on = !cont;
            setCont(on);
            void sendCommand(TlpCommand.continuous(on));
          }}
        >
          {cont ? 'Průběžné měření běží' : 'Průběžné měření'}
        </button>
      </div>
      <MeasureButton target={s ? s.target - 6 + Math.random() * 12 : start + 4} />
      {s && (
        <div className={`rounded-xl p-4 text-center ${ok ? 'bg-ok/15 text-ok' : 'bg-raised'}`} role="status">
          <div className="label mb-0">Bod {s.n} · cíl {fmtMm(s.target)}</div>
          <div className="text-[40px] font-black tnum leading-tight">{ok ? 'Tady ✓' : `${s.remaining > 0 ? 'Dál' : 'Blíž'} ${fmt(Math.abs(s.remaining), 0)} mm`}</div>
          <div className="text-sm text-mute">naměřeno {fmtMm(last!)} · přístroj pípne, až budeš na bodě</div>
        </div>
      )}
    </div>
  );
}

function MinMaxTool() {
  const [vals, setVals] = useState<number[]>([]);
  const [cont, setCont] = useState(false);
  useToolMeasurements((m) => setVals((v) => [...v, m.mm].slice(-500)));
  useEffect(
    () => () => {
      void sendCommand(TlpCommand.continuous(false));
    },
    [],
  );
  return (
    <div className="space-y-4">
      <p className="text-sm text-mute">Zapni průběžné měření a pomalu přejeď přístrojem přes stěnu: minimum je kolmá vzdálenost, maximum úhlopříčka.</p>
      <button
        className={`btn w-full ${cont ? 'btn-primary' : ''}`}
        aria-pressed={cont}
        onClick={() => {
          const on = !cont;
          setCont(on);
          void sendCommand(TlpCommand.continuous(on));
        }}
      >
        {cont ? 'Zastavit průběžné měření' : 'Spustit průběžné měření'}
      </button>
      <MeasureButton label="Jednotlivé měření" />
      <div className="grid grid-cols-3 gap-3">
        <Result big label="Minimum" value={vals.length ? fmtMm(Math.min(...vals)) : '—'} />
        <Result big label="Maximum" value={vals.length ? fmtMm(Math.max(...vals)) : '—'} />
        <Result label="Poslední" value={vals.length ? fmtMm(vals[vals.length - 1]) : '—'} />
      </div>
      {vals.length > 0 && (
        <button className="btn btn-sm" onClick={() => setVals([])}>
          <Trash2 size={16} /> Vynulovat
        </button>
      )}
    </div>
  );
}

function SumTool() {
  const [items, setItems] = useState<{ v: number; sign: 1 | -1; source: MeasureSource }[]>([]);
  const [sign, setSign] = useState<1 | -1>(1);
  useToolMeasurements((m) => setItems((l) => [...l, { v: m.mm, sign, source: m.source }]));
  const total = items.reduce((s, i) => s + i.sign * i.v, 0);
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <button className={`btn flex-1 ${sign === 1 ? 'btn-primary' : ''}`} aria-pressed={sign === 1} onClick={() => setSign(1)}>
          <Plus size={18} /> Přičítat
        </button>
        <button className={`btn flex-1 ${sign === -1 ? 'btn-primary' : ''}`} aria-pressed={sign === -1} onClick={() => setSign(-1)}>
          − Odečítat
        </button>
      </div>
      <MeasureButton />
      <ul className="divide-y divide-line">
        {items.map((i, k) => (
          <li key={k} className="flex items-center justify-between py-1.5 tnum">
            <span>
              {i.sign > 0 ? '+' : '−'} {fmtMm(i.v)}
            </span>
            <button className="icon-btn" aria-label="Odebrat" onClick={() => setItems((l) => l.filter((_, j) => j !== k))}>
              <Trash2 size={16} />
            </button>
          </li>
        ))}
      </ul>
      <Result big label="Celkem" value={fmtMm(total)} />
    </div>
  );
}

const BODY: Record<ToolId, () => ReactNode> = {
  area: () => <AreaTool />,
  volume: () => <VolumeTool />,
  pyth: () => <PythTool />,
  tilt: () => <TiltTool />,
  stake: () => <StakeTool />,
  minmax: () => <MinMaxTool />,
  sum: () => <SumTool />,
};

export function MeasureTools() {
  const [tool, setTool] = useState<ToolId | null>(null);
  if (tool) {
    const t = TOOLS.find((x) => x.id === tool)!;
    return (
      <div>
        <button className="btn btn-ghost btn-sm -ml-2 mb-2" onClick={() => setTool(null)}>
          <ArrowLeft size={18} /> Nástroje
        </button>
        <h3 className="t-head text-[24px] mb-1">{t.name}</h3>
        <p className="text-xs text-mute mb-4">Měření v nástroji se nezapisují do výkresu.</p>
        {BODY[tool]()}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-[2px] bg-line border border-line">
      {TOOLS.map((t) => (
        <button key={t.id} className="bg-panel text-left p-4 hover:bg-raised flex flex-col gap-1" onClick={() => setTool(t.id)}>
          <span className="text-accent">{t.icon}</span>
          <span className="font-bold">{t.name}</span>
          <span className="text-[13px] text-mute">{t.text}</span>
        </button>
      ))}
    </div>
  );
}

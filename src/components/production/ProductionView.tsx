import { useMemo, useState } from 'react';
import { AlertTriangle, FileSpreadsheet, RotateCcw } from 'lucide-react';
import { useProjects } from '../../store/projectStore';
import { useCanvas } from '../../store/canvasStore';
import { computeProduction } from '../../engines';
import type { CutPart, ProductionResult, StockPlan } from '../../types/production';
import type { EdgeMm, Project } from '../../types';
import { NumField, Section, Segmented, Select, Stat, Empty } from '../ui';
import { CanvasView } from '../canvas/CanvasView';
import { ZoomControls } from '../canvas/Toolbar';
import { SHEETS } from '../../data/materials';
import { deg, kg, m, m2, num } from '../../lib/format';
import { downloadText, slug } from '../../lib/download';
import { cutListCsv, bomCsv } from '../client/exportData';

export function useProduction(): { project: Project; result: ProductionResult } | null {
  const current = useProjects((s) => s.current);
  const drawing = useCanvas((s) => s.drawing);
  return useMemo(() => {
    if (!current) return null;
    const project = { ...current, drawing };
    return { project, result: computeProduction(project) };
  }, [current, drawing]);
}

type Tab = 'parts' | 'stock' | 'areas' | 'bom' | 'drawing';

export function ProductionView() {
  const data = useProduction();
  const [tab, setTab] = useState<Tab>('parts');
  if (!data) return null;
  const { project, result } = data;
  const prof = project.profession;
  const tabs: { value: Tab; label: string }[] = [
    ...(prof === 'builder' ? [{ value: 'areas' as Tab, label: 'Plochy a moduly' }] : [{ value: 'parts' as Tab, label: prof === 'joiner' ? 'Nářezový plán' : 'Prvky a úhly' }]),
    ...(prof === 'carpenter' ? [{ value: 'stock' as Tab, label: '1D optimalizace pořezu' }] : []),
    { value: 'bom', label: 'Kusovník a spotřeba' },
    { value: 'drawing', label: prof === 'joiner' ? 'Výkres + kolize' : 'Výkres' },
  ];
  const active = tabs.some((t) => t.value === tab) ? tab : tabs[0].value;

  return (
    <div className="flex flex-1 min-h-0">
      <aside className="w-[340px] shrink-0 border-r border-line bg-panel overflow-y-auto">
        <SettingsPanel project={project} />
      </aside>
      <main className="flex-1 min-w-0 flex flex-col">
        <div className="px-4 pt-3 pb-2 flex flex-wrap gap-2 items-center border-b border-line bg-panel">
          {result.summary.map((s) => (
            <Stat key={s.label} label={s.label} value={s.value} tone={s.label.startsWith('Hmotnost') ? 'accent' : undefined} />
          ))}
        </div>
        {result.warnings.length > 0 && (
          <details className="mx-4 mt-3 card border-warn/60 px-3 py-2" open={result.warnings.length <= 3}>
            <summary className="font-semibold text-warn flex items-center gap-2 cursor-pointer min-h-[36px]">
              <AlertTriangle size={18} /> Upozornění ({result.warnings.length})
            </summary>
            <ul className="text-sm list-disc pl-6 py-1 space-y-0.5">
              {result.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </details>
        )}
        <div className="px-4 py-3 flex flex-wrap items-center gap-2 justify-between">
          <Segmented value={active} options={tabs} onChange={setTab} label="Výstup" />
          <div className="flex gap-2">
            {result.parts.length > 0 && (
              <button className="btn btn-sm" onClick={() => downloadText(cutListCsv(project, result), `${slug(project.name)}-narezovy-plan.csv`, 'text/csv;charset=utf-8')}>
                <FileSpreadsheet size={16} /> CSV dílce
              </button>
            )}
            <button className="btn btn-sm" onClick={() => downloadText(bomCsv(project, result), `${slug(project.name)}-kusovnik.csv`, 'text/csv;charset=utf-8')}>
              <FileSpreadsheet size={16} /> CSV kusovník
            </button>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-auto px-4 pb-6">
          {active === 'parts' && <PartsTable project={project} parts={result.parts} />}
          {active === 'stock' && <StockPlans plans={result.stockPlans} />}
          {active === 'areas' && <AreasTable result={result} />}
          {active === 'bom' && <BomTable result={result} />}
          {active === 'drawing' && (
            <div className="relative h-[calc(100vh-300px)] min-h-[380px] card overflow-hidden">
              <CanvasView readOnly />
              <ZoomControls />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------ nastavení profese */

function SettingsPanel({ project }: { project: Project }) {
  const patch = useProjects((s) => s.patch);
  const p = project.profession;
  if (p === 'joiner') {
    const s = project.settings.joiner;
    const set = (x: Partial<typeof s>) => patch((pr) => ({ ...pr, settings: { ...pr.settings, joiner: { ...pr.settings.joiner, ...x } } }));
    return (
      <div className="px-4">
        <Section title="Truhlář – výpočet">
          <div className="space-y-3">
            <Select label="Materiál zad a den šuplíků" value={s.backMaterialId} options={SHEETS.map((m) => ({ value: m.id, label: m.name }))} onChange={(v) => set({ backMaterialId: v })} />
            <div className="grid grid-cols-2 gap-2">
              <NumField label="Montážní spára" value={s.assemblyGap} onChange={(v) => set({ assemblyGap: v })} min={0} hint="na každou stranu" />
              <NumField label="Spára čel" value={s.frontGap} onChange={(v) => set({ frontGap: v })} min={0} />
              <NumField label="Odsazení od zad" value={s.backInset} onChange={(v) => set({ backInset: v })} min={0} />
              <NumField label="Přesah krycí lišty" value={s.blendOverlap} onChange={(v) => set({ blendOverlap: v })} min={0} />
              <NumField label="Úhel otevření dvířek" unit="°" value={s.doorAngle} onChange={(v) => set({ doorAngle: v })} min={10} />
              <NumField label="Hloubka úchytky" value={s.handleDepth} onChange={(v) => set({ handleDepth: v })} min={0} />
            </div>
            <p className="text-xs text-mute">Materiál korpusu, hrany a směr let se nastavují u každé skříně (výběr skříně ve výkresu) nebo ručně u dílce v nářezovém plánu.</p>
          </div>
        </Section>
      </div>
    );
  }
  if (p === 'carpenter') {
    const s = project.settings.carpenter;
    const set = (x: Partial<typeof s>) => patch((pr) => ({ ...pr, settings: { ...pr.settings, carpenter: { ...pr.settings.carpenter, ...x } } }));
    const ALL = [3000, 4000, 4500, 5000, 6000, 7000, 8000];
    return (
      <div className="px-4">
        <Section title="Tesař – obchodní délky řeziva">
          <div className="flex flex-wrap gap-1.5">
            {ALL.map((l) => (
              <button key={l} className="btn btn-sm tnum" aria-pressed={s.stockLengths.includes(l)} onClick={() => set({ stockLengths: s.stockLengths.includes(l) ? s.stockLengths.filter((x) => x !== l) : [...s.stockLengths, l].sort((a, b) => a - b) })} style={s.stockLengths.includes(l) ? { background: 'rgb(var(--ink))', color: 'rgb(var(--bg))' } : undefined}>
                {num(l / 1000, l % 1000 ? 1 : 0)} m
              </button>
            ))}
          </div>
        </Section>
        <Section title="Přídavky a spoje">
          <div className="grid grid-cols-2 gap-2">
            <NumField label="Prořez pily" value={s.kerf} onChange={(v) => set({ kerf: v })} min={0} />
            <NumField label="Zarovnání konců" value={s.trimAllowance} onChange={(v) => set({ trimAllowance: v })} min={0} hint="celkem na kus" />
            <NumField label="Délka čepu" value={s.tenonLength} onChange={(v) => set({ tenonLength: v })} min={0} />
            <NumField label="Délka plátu" value={s.lapLength} onChange={(v) => set({ lapLength: v })} min={0} />
            <NumField label="Objem. hmotnost" unit="kg/m³" value={s.density} onChange={(v) => set({ density: v })} min={100} />
          </div>
        </Section>
      </div>
    );
  }
  const s = project.settings.builder;
  const set = (x: Partial<typeof s>) => patch((pr) => ({ ...pr, settings: { ...pr.settings, builder: { ...pr.settings.builder, ...x } } }));
  return (
    <div className="px-4">
      <Section title="Stavař – moduly a prořez">
        <div className="grid grid-cols-2 gap-2">
          <NumField label="Prořez" unit="%" value={s.wastePct} onChange={(v) => set({ wastePct: v })} min={0} />
          <NumField label="Rozteč profilů CW" value={s.studSpacing} onChange={(v) => set({ studSpacing: v })} min={200} />
          <NumField label="Šířka desky SDK" value={s.boardW} onChange={(v) => set({ boardW: v })} min={300} />
          <NumField label="Výška desky SDK" value={s.boardH} onChange={(v) => set({ boardH: v })} min={1000} />
        </div>
        <p className="text-xs text-mute mt-2">Systém (SDK / zdivo / obklad) se volí u každé stěny. Okna a dveře ležící v ploše se odečítají automaticky.</p>
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ nářezový plán */

const EDGE_CYCLE: EdgeMm[] = [0, 0.5, 1, 2];
const edgeColor = (e: EdgeMm) => (e === 0 ? 'rgb(var(--line))' : e === 2 ? 'rgb(var(--accent))' : e === 1 ? 'rgb(var(--l-install))' : 'rgb(var(--ink))');

/** Mini náhled dílce: klepnutím na hranu se mění ABS (0 → 0,5 → 1 → 2 mm), klepnutím doprostřed směr let. */
function PartEditor({ part, onChange }: { part: CutPart; onChange: (edges: CutPart['edges'], grain: CutPart['grain']) => void }) {
  const W = 92;
  const H = 52;
  const cyc = (i: number) => {
    const e = [...part.edges] as CutPart['edges'];
    e[i] = EDGE_CYCLE[(EDGE_CYCLE.indexOf(e[i]) + 1) % EDGE_CYCLE.length];
    onChange(e, part.grain);
  };
  const g = part.grain;
  const edgeLabel = (e: EdgeMm) => (e ? num(e, e === 0.5 ? 1 : 0) : '–');
  // L1 = dolní dlouhá (přední hrana), L2 = horní dlouhá, W1 = levá, W2 = pravá
  const hit = 14;
  return (
    <svg width={W + 48} height={H + 28} viewBox={`-24 -14 ${W + 48} ${H + 28}`} className="block" role="group" aria-label={`Hrany a lety dílce ${part.name}`}>
      <rect x={0} y={0} width={W} height={H} fill="rgb(var(--raised))" />
      {g !== 'none' && (
        <g stroke="rgb(var(--mute))" strokeWidth={1} opacity={0.7}>
          {g === 'L'
            ? [12, 22, 32, 42].map((y) => <line key={y} x1={10} y1={y} x2={W - 10} y2={y} />)
            : [16, 32, 48, 64, 80].map((x) => <line key={x} x1={x} y1={8} x2={x} y2={H - 8} />)}
        </g>
      )}
      <rect x={20} y={14} width={W - 40} height={H - 28} fill="transparent" onClick={() => onChange(part.edges, g === 'L' ? 'W' : g === 'W' ? 'none' : 'L')} style={{ cursor: 'pointer' }}>
        <title>Směr let: {g === 'L' ? 'po délce' : g === 'W' ? 'po šířce' : 'bez let'} (klepni pro změnu)</title>
      </rect>
      {[
        { i: 0, x1: 0, y1: H, x2: W, y2: H, tx: W / 2, ty: H + 11 },
        { i: 1, x1: 0, y1: 0, x2: W, y2: 0, tx: W / 2, ty: -4 },
        { i: 2, x1: 0, y1: 0, x2: 0, y2: H, tx: -12, ty: H / 2 + 4 },
        { i: 3, x1: W, y1: 0, x2: W, y2: H, tx: W + 12, ty: H / 2 + 4 },
      ].map((e) => (
        <g key={e.i} onClick={() => cyc(e.i)} style={{ cursor: 'pointer' }}>
          <line x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke="transparent" strokeWidth={hit} />
          <line x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke={edgeColor(part.edges[e.i])} strokeWidth={part.edges[e.i] ? 4 : 1.5} />
          <text x={e.tx} y={e.ty} fontSize={9.5} fontWeight={700} textAnchor="middle" fill="rgb(var(--mute))">
            {edgeLabel(part.edges[e.i])}
          </text>
        </g>
      ))}
    </svg>
  );
}

function PartsTable({ project, parts }: { project: Project; parts: CutPart[] }) {
  const patch = useProjects((s) => s.patch);
  if (!parts.length) return <Empty icon={<AlertTriangle size={36} />} title="Žádné dílce" text="Výkres zatím neobsahuje prvky pro výrobu. Vlož šablonu nebo nakresli skříň / trám." />;
  const joiner = project.profession === 'joiner';
  const groups = [...new Set(parts.map((p) => p.group))];
  const setOv = (key: string, edges: CutPart['edges'], grain: CutPart['grain']) => patch((p) => ({ ...p, partOverrides: { ...p.partOverrides, [key]: { edges, grain } } }));
  const hasOverrides = Object.keys(project.partOverrides).length > 0;
  return (
    <div className="card overflow-hidden">
      {joiner && (
        <div className="px-3 py-2 text-xs text-mute flex flex-wrap items-center gap-3 border-b border-line">
          <span>Klepni na hranu dílce: bez → 0,5 → 1 → 2 mm ABS. Klepni doprostřed: směr let.</span>
          <span className="inline-flex items-center gap-1"><i className="inline-block w-4 h-1 bg-accent" />2 mm</span>
          <span className="inline-flex items-center gap-1"><i className="inline-block w-4 h-1 bg-ink" />0,5 mm</span>
          {hasOverrides && (
            <button className="btn btn-sm ml-auto" onClick={() => patch((p) => ({ ...p, partOverrides: {} }))}>
              <RotateCcw size={14} /> Zrušit ruční úpravy
            </button>
          )}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th>Dílec</th>
              <th className="text-right">Ks</th>
              {joiner ? (
                <>
                  <th className="text-right">Hotový d × š</th>
                  <th className="text-right">Řezný d × š</th>
                  <th>Materiál</th>
                  <th>Hrany / lety</th>
                </>
              ) : (
                <>
                  <th className="text-right">Průřez</th>
                  <th className="text-right">Osová délka</th>
                  <th className="text-right">Výrobní délka</th>
                  <th className="text-right">Řez A</th>
                  <th className="text-right">Řez B</th>
                  <th>Spoje</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <FragmentGroup key={g} title={g} cols={joiner ? 6 : 7}>
                {parts
                  .filter((p) => p.group === g)
                  .map((p) => (
                    <tr key={p.key}>
                      <td className="font-semibold">
                        {p.name}
                        {p.note && joiner && <div className="text-xs text-mute font-normal">{p.note}</div>}
                      </td>
                      <td className="text-right font-bold">{p.qty}</td>
                      {joiner ? (
                        <>
                          <td className="text-right whitespace-nowrap">{num(p.length, 1)} × {num(p.width, 1)}</td>
                          <td className="text-right whitespace-nowrap font-bold text-accent">{num(p.cutLength, 1)} × {num(p.cutWidth, 1)}</td>
                          <td className="whitespace-nowrap">{p.materialName}</td>
                          <td>
                            <PartEditor part={p} onChange={(e, gr) => setOv(p.key, e, gr)} />
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="text-right whitespace-nowrap">{p.width}×{p.thickness}</td>
                          <td className="text-right">{num(p.length)}</td>
                          <td className="text-right font-bold text-accent">{num(p.cutLength)}</td>
                          <td className="text-right">{deg(p.angleA ?? 0)}</td>
                          <td className="text-right">{deg(p.angleB ?? 0)}</td>
                          <td className="text-xs text-mute max-w-[320px]">{p.note}</td>
                        </>
                      )}
                    </tr>
                  ))}
              </FragmentGroup>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FragmentGroup({ title, cols, children }: { title: string; cols: number; children: React.ReactNode }) {
  return (
    <>
      <tr>
        <td colSpan={cols} className="bg-raised font-bold text-[13px] uppercase tracking-wide">{title}</td>
      </tr>
      {children}
    </>
  );
}

/* ------------------------------------------------------------------ 1D optimalizace */

export function StockPlans({ plans, compact }: { plans: StockPlan[]; compact?: boolean }) {
  if (!plans.length) return <Empty icon={<AlertTriangle size={36} />} title="Nic k optimalizaci" text="Ve výkresu nejsou tesařské prvky." />;
  const colors = ['#e4572e', '#17bebb', '#ffc914', '#76b041', '#7e5bef', '#2e86ab', '#f18f01', '#c73e1d'];
  return (
    <div className="space-y-5">
      {plans.map((pl) => {
        const names = [...new Set(pl.bars.flatMap((b) => b.pieces.map((p) => p.name)))];
        const max = Math.max(...pl.bars.map((b) => b.stockLength), 1);
        return (
          <div key={pl.section} className={`card p-4 avoid-break ${compact ? 'border-0 p-0' : ''}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
              <h3 className="font-bold text-lg">Průřez {pl.section} mm</h3>
              <div className="text-sm tnum text-mute">
                {pl.bars.length} ks řeziva · {m(pl.totalStock, 1)} · odpad <b className={pl.wastePct > 15 ? 'text-bad' : 'text-ok'}>{num(pl.wastePct, 1)} %</b>
              </div>
            </div>
            <div className="space-y-1.5">
              {pl.bars.map((b, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-14 text-right text-xs font-bold tnum">{m(b.stockLength, 1)}</span>
                  <div className="flex-1 h-8 rounded border border-line flex overflow-hidden" style={{ maxWidth: `${(b.stockLength / max) * 100}%` }}>
                    {b.pieces.map((p, j) => (
                      <div key={j} className="h-full flex items-center justify-center text-[10px] font-bold text-black/80 border-r-2 border-white/90 overflow-hidden whitespace-nowrap" style={{ width: `${(p.length / b.stockLength) * 100}%`, background: colors[names.indexOf(p.name) % colors.length] }} title={`${p.name} – ${p.length} mm`}>
                        {num(p.length)}
                      </div>
                    ))}
                    <div className="h-full flex-1 bg-[repeating-linear-gradient(45deg,transparent,transparent_4px,rgb(var(--line))_4px,rgb(var(--line))_6px)]" title={`Odpad ${b.waste} mm`} />
                  </div>
                  <span className="w-16 text-xs text-mute tnum">−{num(b.waste)}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-3 mt-3 text-xs">
              {names.map((n) => (
                <span key={n} className="inline-flex items-center gap-1.5">
                  <i className="w-3 h-3 rounded-sm inline-block" style={{ background: colors[names.indexOf(n) % colors.length] }} />
                  {n}
                </span>
              ))}
            </div>
            {pl.oversize.length > 0 && <p className="text-bad text-sm font-semibold mt-2">Na míru (nad obchodní délku): {groupOversize(pl.oversize)}</p>}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ plochy a kusovník */

export function AreasTable({ result }: { result: ProductionResult }) {
  if (!result.areas.length) return <Empty icon={<AlertTriangle size={36} />} title="Žádné plochy" text="Nakresli obdélník typu „Stěna / plocha“ nebo vlož šablonu SDK příčky." />;
  return (
    <div className="card overflow-x-auto">
      <table className="tbl">
        <thead>
          <tr>
            <th>Plocha</th>
            <th>Systém</th>
            <th className="text-right">Hrubá</th>
            <th className="text-right">Otvory</th>
            <th className="text-right">Čistá</th>
            <th className="text-right">Moduly</th>
          </tr>
        </thead>
        <tbody>
          {result.areas.map((a) => (
            <tr key={a.entityId}>
              <td className="font-semibold">{a.name}</td>
              <td>{a.system}</td>
              <td className="text-right">{m2(a.grossM2)}</td>
              <td className="text-right">−{m2(a.openingsM2)}</td>
              <td className="text-right font-bold text-accent">{m2(a.netM2)}</td>
              <td className="text-right">{a.units} {a.unitName}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const GROUP_NAMES = { material: 'Materiál', hardware: 'Kování a spojovací prvky', consumable: 'Spotřební materiál', labor: 'Práce' } as const;

export function BomTable({ result }: { result: ProductionResult }) {
  return (
    <div className="card overflow-x-auto">
      <table className="tbl">
        <thead>
          <tr>
            <th>Položka</th>
            <th className="text-right">Množství</th>
            <th>Jedn.</th>
            <th className="text-right">Hmotnost</th>
            <th>Poznámka</th>
          </tr>
        </thead>
        <tbody>
          {(Object.keys(GROUP_NAMES) as (keyof typeof GROUP_NAMES)[]).map((g) => {
            const lines = result.bom.filter((l) => l.group === g);
            if (!lines.length) return null;
            return (
              <FragmentGroup key={g} title={GROUP_NAMES[g]} cols={5}>
                {lines.map((l, i) => (
                  <tr key={i}>
                    <td className="font-semibold">{l.name}</td>
                    <td className="text-right font-bold">{num(l.qty, Number.isInteger(l.qty) ? 0 : 2)}</td>
                    <td>{l.unit}</td>
                    <td className="text-right text-mute">{l.weightKg ? kg(l.weightKg) : ''}</td>
                    <td className="text-xs text-mute">{l.note}</td>
                  </tr>
                ))}
              </FragmentGroup>
            );
          })}
          <tr>
            <td className="font-bold">Celková hmotnost zakázky</td>
            <td colSpan={2} />
            <td className="text-right font-bold text-accent">{kg(result.weightKg, 0)}</td>
            <td className="text-xs text-mute">pro logistiku a nakládku</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/** „Krokev L 6,09 m ×13" místo třináctkrát vypsaného stejného dílu. */
function groupOversize(list: { name: string; length: number }[]): string {
  const g = new Map<string, number>();
  for (const o of list) {
    const k = `${o.name} ${m(o.length, 2)}`;
    g.set(k, (g.get(k) ?? 0) + 1);
  }
  return [...g].map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)).join(', ');
}

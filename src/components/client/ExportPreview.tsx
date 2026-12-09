import { useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import type { Drawing, LayerId, Project, RectEntity } from '../../types';
import type { PriceSummary, ProductionResult } from '../../types/production';
import { DrawingSvg, type RenderOptions } from '../canvas/DrawingSvg';
import { entitiesBox } from '../../lib/geometry';
import { czk, date, dateTime, kg, m2, mm, num, deg } from '../../lib/format';
import { clientBreakdown } from '../../engines/pricing';
import { analyzeNiche } from '../../engines/niche';
import { fingerprint } from '../../engines';
import { sheetById, SUBSTRATES, blockById } from '../../data/materials';
import { StockPlans } from '../production/ProductionView';
import { printPage } from '../../lib/native';
import { toast } from '../../store/uiStore';
import { PROFESSIONS } from '../../types';

/** Statický výkres přizpůsobený zadanému rozměru (pro PDF). */
export function StaticDrawing({ drawing, width, height, opts }: { drawing: Drawing; width: number; height: number; opts: Omit<RenderOptions, 'selection'> }) {
  const view = useMemo(() => {
    const ents = drawing.entities.filter((e) => !opts.layers || opts.layers.includes(e.layer));
    const box = entitiesBox(ents, opts.showPins ? drawing.pins.map((p) => p.at) : []);
    if (!box) return { x: 0, y: 0, scale: 0.1 };
    const pad = 60;
    const w = Math.max(200, box.maxX - box.minX);
    const h = Math.max(200, box.maxY - box.minY);
    const scale = Math.min((width - 2 * pad) / w, (height - 2 * pad) / h);
    return { scale, x: (box.minX + box.maxX) / 2 - width / 2 / scale, y: (box.minY + box.maxY) / 2 - height / 2 / scale };
  }, [drawing, width, height, opts.layers, opts.showPins]);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" style={{ display: 'block', border: '1px solid rgb(var(--line))' }}>
      <DrawingSvg drawing={drawing} view={view} opts={opts} />
    </svg>
  );
}

function Header({ project, title, subtitle }: { project: Project; title: string; subtitle: string }) {
  return (
    <header className="flex justify-between items-start border-b-2 border-black pb-3 mb-4">
      <div>
        <div className="text-[11px] uppercase tracking-widest text-[rgb(var(--mute))] font-bold">{subtitle}</div>
        <h1 className="text-2xl font-extrabold leading-tight">{title}</h1>
        <div className="text-sm mt-1">
          Zakázka: <b>{project.name}</b>
        </div>
      </div>
      <div className="text-right text-sm">
        <div className="font-bold">{project.client.name || 'Klient neuveden'}</div>
        <div>{project.client.address}</div>
        <div>{[project.client.phone, project.client.email].filter(Boolean).join(' · ')}</div>
        <div className="text-[rgb(var(--mute))] mt-1">Vystaveno {date(Date.now())}</div>
        <div className="text-[10px] text-[rgb(var(--mute))] mt-0.5">zpracováno v Techta Plan</div>
      </div>
    </header>
  );
}

const H2 = ({ children }: { children: React.ReactNode }) => <h2 className="text-[13px] font-extrabold uppercase tracking-wider mt-5 mb-2 border-b border-[rgb(var(--line))] pb-1">{children}</h2>;

/** Hlavní rozměry prvků nové konstrukce – pro klienta. */
function mainItems(project: Project) {
  const d = project.drawing;
  const out: { name: string; size: string; spec: string }[] = [];
  for (const e of d.entities) {
    if (e.layer !== 'new') continue;
    if (e.type === 'rect' && e.kind === 'cabinet' && e.cabinet) {
      const c = e.cabinet;
      const size = c.view === 'front' ? `${mm(e.w)} × ${mm(e.h)} × hl. ${mm(c.depth)}` : `${mm(e.w)} × hl. ${mm(e.h)} × v. ${mm(c.height)}`;
      out.push({ name: e.label || 'Skříň', size, spec: `${sheetById(c.materialId).name}, hrany ABS ${num(c.edgeVisible, 1)} mm, lety ${c.grain === 'vertical' ? 'svisle' : 'vodorovně'}` });
    } else if (e.type === 'rect' && e.kind === 'wall' && e.wall) {
      const w = e.wall;
      out.push({ name: e.label || 'Stěna', size: `${mm(e.w)} × ${mm(e.h)}`, spec: w.system === 'sdk' ? `SDK ${w.sides}× opláštění, ${w.boardLayers} vrstva${w.insulation ? ', s izolací' : ''}` : w.system === 'masonry' ? blockById(w.blockId).name : `obklad ${w.tileW}×${w.tileH}` });
    } else if (e.type === 'line' && e.kind === 'beam' && e.beam) {
      out.push({ name: `${e.beam.role}${e.label ? ` ${e.label}` : ''}`, size: `${mm(Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y))} · ${e.beam.qty} ks`, spec: `hranol ${e.beam.b}×${e.beam.h} mm` });
    }
  }
  return out;
}

export function ClientPdf({ project, pricing }: { project: Project; pricing: PriceSummary }) {
  const sig = project.signature;
  const valid = sig && sig.fingerprint === fingerprint(project);
  const layers: LayerId[] = ['existing', 'new'];
  return (
    <div className="sheet">
      <Header project={project} title="Návrh a orientační nabídka" subtitle={`${PROFESSIONS.find((p) => p.id === project.profession)?.name} · podklad pro klienta`} />
      <StaticDrawing drawing={project.drawing} width={1000} height={620} opts={{ showDims: true, cleanDims: true, showPins: false, showLabels: true, markUndimensioned: false, showCollisions: false, showModules: false, layers, joiner: project.settings.joiner, builder: project.settings.builder }} />
      <H2>Hlavní rozměry a materiály</H2>
      <table className="w-full text-sm">
        <tbody>
          {mainItems(project).map((i, k) => (
            <tr key={k} className="border-b border-[rgb(var(--line))]">
              <td className="py-1.5 font-semibold pr-3">{i.name}</td>
              <td className="py-1.5 tnum pr-3 whitespace-nowrap">{i.size}</td>
              <td className="py-1.5 text-[rgb(var(--mute))]">{i.spec}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid grid-cols-2 gap-6 mt-2 avoid-break">
        <div>
          <H2>Orientační cena</H2>
          <table className="w-full text-sm tnum">
            <tbody>
              {clientBreakdown(pricing).map((b) => (
                <tr key={b.label}>
                  <td className="py-1">{b.label}</td>
                  <td className="py-1 text-right">{czk(b.value)}</td>
                </tr>
              ))}
              <tr className="border-t border-black">
                <td className="py-1">Celkem bez DPH</td>
                <td className="py-1 text-right">{czk(pricing.priceNoVat)}</td>
              </tr>
              <tr>
                <td className="py-1">DPH {project.vatPct} %</td>
                <td className="py-1 text-right">{czk(pricing.vat)}</td>
              </tr>
              <tr className="text-lg font-extrabold">
                <td className="py-1">Celkem s DPH</td>
                <td className="py-1 text-right">{czk(pricing.priceWithVat)}</td>
              </tr>
            </tbody>
          </table>
          <p className="text-[11px] text-[rgb(var(--mute))] mt-2">Cena je orientační, stanovená z rozměrů zaměření. Konečná cena bude upřesněna v závazné nabídce.</p>
        </div>
        <div>
          <H2>Souhlas klienta</H2>
          <p className="text-[12px] mb-2">Svým podpisem potvrzuji souhlas s uvedenými rozměry, rozvržením a zvolenými materiály / dekorem.</p>
          {sig ? (
            <div>
              <img src={sig.dataUrl} alt="Podpis klienta" className="max-h-24" />
              <div className="text-[12px] border-t border-black pt-1">
                {sig.signer} · {dateTime(sig.signedAt)}
              </div>
              <div className={`text-[10px] mt-1 ${valid ? 'text-[rgb(var(--mute))]' : 'text-red-700 font-bold'}`}>
                {valid ? `Otisk dokumentu ${sig.fingerprint}` : 'POZOR: výkres byl po podpisu změněn – podpis neplatí pro tuto verzi.'}
              </div>
            </div>
          ) : (
            <div className="h-24 border-b border-black flex items-end text-[11px] text-[rgb(var(--mute))]">podpis, datum</div>
          )}
        </div>
      </div>
    </div>
  );
}

export function WorkshopPdf({ project, result }: { project: Project; result: ProductionResult }) {
  const niches = project.drawing.entities.filter((e): e is RectEntity => e.type === 'rect' && e.kind === 'niche');
  const s = project.settings.joiner;
  const joiner = project.profession === 'joiner';
  const carpenter = project.profession === 'carpenter';
  return (
    <>
      <div className="sheet">
        <Header project={project} title="Výrobní podklad" subtitle={`${PROFESSIONS.find((p) => p.id === project.profession)?.name} · dílna – interní`} />
        <StaticDrawing drawing={project.drawing} width={1000} height={700} opts={{ showDims: true, showPins: true, pinNumbers: true, showLabels: true, markUndimensioned: true, showCollisions: joiner, showModules: project.profession === 'builder', joiner: project.settings.joiner, builder: project.settings.builder }} />
        <div className="grid grid-cols-3 gap-3 mt-3 text-sm">
          {result.summary.map((x) => (
            <div key={x.label} className="border border-[rgb(var(--line))] px-2 py-1.5">
              <div className="text-[10px] uppercase text-[rgb(var(--mute))] font-bold">{x.label}</div>
              <div className="font-extrabold tnum">{x.value}</div>
            </div>
          ))}
        </div>
        <H2>Stavba</H2>
        <table className="w-full text-sm">
          <tbody>
            <tr><td className="py-0.5 w-48 text-[rgb(var(--mute))]">Podklad / kotvení</td><td className="font-semibold">{SUBSTRATES.find((x) => x.id === project.site.substrate)?.name ?? 'NEZADÁNO'}</td></tr>
            <tr><td className="py-0.5 text-[rgb(var(--mute))]">Průchodnost</td><td>{(['stairs', 'lift', 'door'] as const).map((k) => `${{ stairs: 'schodiště', lift: 'výtah', door: 'dveře' }[k]}: ${project.site.access[k] === true ? 'OK' : project.site.access[k] === false ? 'netýká se' : 'nepotvrzeno'}`).join(' · ')}</td></tr>
            {project.site.accessWidth && <tr><td className="py-0.5 text-[rgb(var(--mute))]">Nejužší průchod</td><td className="tnum">{mm(project.site.accessWidth)} × {mm(project.site.accessHeight ?? 0)}</td></tr>}
            {project.site.notes && <tr><td className="py-0.5 text-[rgb(var(--mute))] align-top">Poznámky</td><td>{project.site.notes}</td></tr>}
            {project.measurementClosedAt && <tr><td className="py-0.5 text-[rgb(var(--mute))]">Zaměření uzavřeno</td><td>{dateTime(project.measurementClosedAt)}</td></tr>}
          </tbody>
        </table>
        {result.warnings.length > 0 && (
          <>
            <H2>Upozornění</H2>
            <ul className="text-sm list-disc pl-5">{result.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
          </>
        )}
      </div>

      {(niches.length > 0 || project.drawing.pins.length > 0) && (
        <div className="sheet">
          {niches.length > 0 && (
            <>
              <H2>Měření ve 3 bodech – odchylky</H2>
              <table className="w-full text-sm tnum">
                <thead>
                  <tr className="text-left text-[11px] uppercase text-[rgb(var(--mute))]"><th>Nika</th><th>Šířky (N/S/D)</th><th>Výšky (L/S/P)</th><th>Δ úhlopř.</th><th>Výroba</th><th>Lišta bok/horní</th></tr>
                </thead>
                <tbody>
                  {niches.map((n) => {
                    const a = analyzeNiche(n.niche, s.assemblyGap, s.blendOverlap);
                    const f = (v: (number | null)[]) => v.map((x) => (x ? num(x) : '–')).join(' / ');
                    return (
                      <tr key={n.id} className="border-b border-[rgb(var(--line))]">
                        <td className="py-1 font-semibold">{n.label || 'Nika'}</td>
                        <td>{f(n.niche?.widths ?? [])}</td>
                        <td>{f(n.niche?.heights ?? [])}</td>
                        <td>{a.diagDiff !== null ? mm(a.diagDiff) : '–'}</td>
                        <td className="font-bold">{a.prodW ? `${num(a.prodW)} × ${num(a.prodH ?? 0)}` : '–'}</td>
                        <td>{a.blendSide ? `${a.blendSide} / ${a.blendTop}` : '–'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}
          {project.drawing.pins.length > 0 && (
            <>
              <H2>Fotopiny a poznámky</H2>
              <div className="grid grid-cols-3 gap-3">
                {project.drawing.pins.map((p, i) => (
                  <div key={p.id} className="avoid-break border border-[rgb(var(--line))] p-2 text-[12px]">
                    <div className="font-extrabold mb-1">#{i + 1} · {p.kind === 'photo' ? 'Foto' : p.kind === 'audio' ? 'Hlasová poznámka' : 'Poznámka'}</div>
                    {p.kind === 'photo' && p.media && <img src={p.media} alt="" className="w-full h-32 object-cover mb-1" />}
                    {p.kind === 'audio' && <div className="text-[rgb(var(--mute))] mb-1">🎙 záznam je v aplikaci</div>}
                    <div>{p.note || <span className="text-[rgb(var(--mute))]">bez popisu</span>}</div>
                    <div className="text-[10px] text-[rgb(var(--mute))] mt-1 tnum">[{Math.round(p.at.x)}, {Math.round(p.at.y)}] · {dateTime(p.createdAt)}</div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <div className="sheet">
        {result.parts.length > 0 && (
          <>
            <H2>{joiner ? 'Nářezový plán (řezné rozměry po odečtu hran)' : 'Prvky, délky a úhly řezů'}</H2>
            <table className="w-full text-[11.5px] tnum">
              <thead>
                <tr className="text-left text-[10px] uppercase text-[rgb(var(--mute))] border-b border-black">
                  <th className="py-1">Skupina</th><th>Dílec</th><th className="text-right">Ks</th>
                  {joiner ? <><th className="text-right">Řez d×š</th><th className="text-right">Hotový d×š</th><th>Mat.</th><th>Lety</th><th>Hrany L1/L2/W1/W2</th></> : <><th className="text-right">Průřez</th><th className="text-right">Výr. délka</th><th className="text-right">Řez A</th><th className="text-right">Řez B</th></>}
                </tr>
              </thead>
              <tbody>
                {result.parts.map((p) => (
                  <tr key={p.key} className="border-b border-[rgb(var(--line))] avoid-break">
                    <td className="py-0.5 pr-1 text-[rgb(var(--mute))]">{p.group}</td>
                    <td className="font-semibold pr-1">{p.name}</td>
                    <td className="text-right font-bold">{p.qty}</td>
                    {joiner ? (
                      <>
                        <td className="text-right font-bold">{num(p.cutLength, 1)}×{num(p.cutWidth, 1)}</td>
                        <td className="text-right">{num(p.length, 1)}×{num(p.width, 1)}</td>
                        <td className="pl-1">{p.materialName}</td>
                        <td>{p.grain === 'L' ? 'po d.' : p.grain === 'W' ? 'po š.' : '–'}</td>
                        <td>{p.edges.map((e) => (e ? num(e, e === 0.5 ? 1 : 0) : '–')).join(' / ')}</td>
                      </>
                    ) : (
                      <>
                        <td className="text-right">{p.width}×{p.thickness}</td>
                        <td className="text-right font-bold">{num(p.cutLength)}</td>
                        <td className="text-right">{deg(p.angleA ?? 0)}</td>
                        <td className="text-right">{deg(p.angleB ?? 0)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {result.areas.length > 0 && (
          <>
            <H2>Plochy</H2>
            <table className="w-full text-sm tnum">
              <tbody>
                {result.areas.map((a) => (
                  <tr key={a.entityId} className="border-b border-[rgb(var(--line))]">
                    <td className="py-1 font-semibold">{a.name}</td>
                    <td>{a.system}</td>
                    <td className="text-right">hrubá {m2(a.grossM2)}</td>
                    <td className="text-right">otvory −{m2(a.openingsM2)}</td>
                    <td className="text-right font-bold">čistá {m2(a.netM2)}</td>
                    <td className="text-right">{a.units} {a.unitName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {carpenter && result.stockPlans.length > 0 && (
          <>
            <H2>1D optimalizace pořezu</H2>
            <StockPlans plans={result.stockPlans} compact />
          </>
        )}
        <H2>Kusovník, kování a spotřební materiál</H2>
        <table className="w-full text-[12px] tnum">
          <tbody>
            {result.bom.map((l, i) => (
              <tr key={i} className="border-b border-[rgb(var(--line))] avoid-break">
                <td className="py-0.5 font-semibold">{l.name}</td>
                <td className="text-right font-bold whitespace-nowrap">{num(l.qty, Number.isInteger(l.qty) ? 0 : 2)} {l.unit}</td>
                <td className="text-right text-[rgb(var(--mute))] whitespace-nowrap pl-2">{l.weightKg ? kg(l.weightKg) : ''}</td>
                <td className="pl-2 text-[rgb(var(--mute))] text-[11px]">{l.note}</td>
              </tr>
            ))}
            <tr className="font-extrabold">
              <td className="py-1">Celková hmotnost zakázky (nakládka)</td>
              <td />
              <td className="text-right">{kg(result.weightKg, 0)}</td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Celoobrazovkový náhled exportu s tiskem do PDF (Sdílet → Uložit do souborů / Tisk → PDF). */
export function ExportPreview({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return createPortal(
    <div className="print-host fixed inset-0 z-50 bg-[#5b6068] flex flex-col">
      <div className="no-print flex items-center gap-2 px-4 py-2 bg-panel border-b border-line">
        <h2 className="font-bold text-lg flex-1">{title}</h2>
        <button className="btn btn-primary" onClick={() => printPage(title).catch((e) => toast(`Tisk se nezdařil: ${(e as Error).message ?? e}`, 'bad'))}>
          <Printer size={18} /> Uložit jako PDF / tisk
        </button>
        <button className="icon-btn" onClick={onClose} aria-label="Zavřít náhled">
          <X size={22} />
        </button>
      </div>
      <div className="flex-1 overflow-auto py-6 print-root">{children}</div>
    </div>,
    document.body,
  );
}

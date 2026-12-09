import { Copy, Trash2, Lock, Unlock, Ruler, Scissors, MapPin, MousePointerClick, Combine, Sofa } from 'lucide-react';
import { useCanvas, updateEntity, removeEntity } from '../../store/canvasStore';
import { useProjects } from '../../store/projectStore';
import type { BeamProps, BeamRole, CabinetProps, Entity, FrontType, JointType, LayerId, LineEntity, RectEntity, RectKind, WallProps } from '../../types';
import { LAYERS } from '../../types';
import { Field, NumField, Section, Segmented, Select, Switch, Empty } from '../ui';
import { resizeFronts } from '../../canvas/constraints';
import { columnBounds, dist, inclination, rowBounds } from '../../lib/geometry';
import { mm, deg } from '../../lib/format';
import { len } from '../../store/unitStore';
import { SHEETS, BLOCKS, COMMON_THICKNESS, baseMaterialId, sheetById, withThickness } from '../../data/materials';
import { defaultBeam, defaultCabinet, defaultWall, emptyNiche } from '../../data/defaults';
import { analyzeNiche } from '../../engines/niche';
import { JOINT_NAMES } from '../../engines/carpenter';
import { uid } from '../../lib/id';
import { PresetBar } from './PresetBar';
import { LinkPanel, RoomPanel } from './SubprojectPanel';
import { cornerAngle, mitreCut, setCornerAngle } from '../../canvas/angle';
import { dragLineEnd } from '../../canvas/constraints';
import { DEFAULT_ROOM_HEIGHT } from '../../lib/subprojects';
import { toast } from '../../store/uiStore';
import { pickBeam, pickCabinet } from '../../store/presetStore';
import { canMerge, mergeInRow } from '../../lib/mergeWalls';

const FRONTS: { value: FrontType; label: string }[] = [
  { value: 'none', label: 'Bez čela (otevřené)' },
  { value: 'door-l', label: 'Dvířka – panty vlevo' },
  { value: 'door-r', label: 'Dvířka – panty vpravo' },
  { value: 'door-double', label: 'Dvoukřídlá dvířka' },
  { value: 'drawers-2', label: '2 šuplíky' },
  { value: 'drawers-3', label: '3 šuplíky' },
  { value: 'drawers-4', label: '4 šuplíky' },
];

const ROLES: BeamRole[] = ['krokev', 'pozednice', 'vaznice', 'kleština', 'sloupek', 'vzpěra', 'pásek', 'trám', 'práh'];
const JOINTS = Object.entries(JOINT_NAMES).map(([value, label]) => ({ value: value as JointType, label }));

const RECT_KINDS: { value: RectKind; label: string }[] = [
  { value: 'generic', label: 'Obecný obdélník' },
  { value: 'cabinet', label: 'Skříň / korpus' },
  { value: 'niche', label: 'Nika (zaměřovaný prostor)' },
  { value: 'wall', label: 'Stěna / plocha' },
  { value: 'opening', label: 'Otvor (okno, dveře)' },
  { value: 'obstacle', label: 'Překážka (radiátor, parapet…)' },
  { value: 'room', label: 'Místnost (půdorys se stěnami A–D)' },
];

export function Inspector() {
  const sel = useCanvas((s) => s.drawing.entities.find((e) => e.id === s.selection));
  const pinId = useCanvas((s) => s.selectedPin);
  const pin = useCanvas((s) => s.drawing.pins.find((p) => p.id === s.selectedPin));

  if (pin)
    return (
      <div className="p-4">
        <button className="btn w-full" onClick={() => useCanvas.getState().set('dialog', { kind: 'pin', id: pinId! })}>
          <MapPin size={18} /> Otevřít pin ({pin.kind === 'photo' ? 'foto' : pin.kind === 'audio' ? 'hlas' : 'poznámka'})
        </button>
        {pin.media && pin.kind === 'photo' && <img src={pin.media} alt="" className="mt-3 rounded-lg border border-line" />}
        {pin.note && <p className="mt-2 text-sm">{pin.note}</p>}
      </div>
    );
  if (!sel)
    return (
      <>
        <Empty icon={<MousePointerClick size={36} />} title="Nic není vybráno" text="Klepni na prvek ve výkresu. Dvojklepem ho rozdělíš na N stejných dílů. Podržením prstu vybereš prvek z jakéhokoli nástroje." />
        <FurnitureToJoiner />
      </>
    );

  const commit = (fn: (e: Entity) => Entity) => useCanvas.getState().commit((d) => updateEntity(d, sel.id, fn));
  if (sel.projFrom)
    return (
      <div className="p-4 space-y-3">
        <h3 className="font-bold text-lg">{sel.label ?? 'Průmět'}</h3>
        <p className="text-sm text-mute">
          Tenhle prvek je průmět z hlavního výkresu ({len(sel.type === 'rect' ? sel.w : 0, true)} × {len(sel.type === 'rect' ? sel.h : 0, true)}). Rozměry a vlastnosti měň v hlavním výkresu – při přepnutí pohledu se sem propíšou. Do pohledu můžeš kreslit vlastní detaily.
        </p>
        <button className="btn btn-sm w-full" onClick={() => useProjects.getState().switchView(null)}>
          Otevřít hlavní výkres
        </button>
      </div>
    );
  return (
    <div className="px-4 pb-6">
      <Section title="Prvek">
        <div className="space-y-3">
          <Field label="Popisek">
            <input className="field" value={sel.label ?? ''} placeholder="např. Skříň do předsíně" onChange={(e) => useCanvas.getState().live((d) => updateEntity(d, sel.id, (x) => ({ ...x, label: e.target.value })))} onFocus={() => useCanvas.getState().begin()} />
          </Field>
          <Select<LayerId> label="Vrstva" value={sel.layer} options={LAYERS.map((l) => ({ value: l.id, label: l.name }))} onChange={(v) => commit((x) => ({ ...x, layer: v }))} />
          {sel.type === 'rect' && (
            <Select<RectKind>
              label="Typ"
              value={sel.kind}
              options={RECT_KINDS}
              onChange={(v) =>
                commit((x) => {
                  const r = x as RectEntity;
                  return {
                    ...r,
                    kind: v,
                    cabinet: v === 'cabinet' ? r.cabinet ?? defaultCabinet({ fronts: resizeFronts([], r.splitsX.length + 1) }) : r.cabinet,
                    wall: v === 'wall' ? r.wall ?? defaultWall() : r.wall,
                    opening: v === 'opening' ? r.opening ?? { type: 'window' } : r.opening,
                    niche: v === 'niche' ? r.niche ?? emptyNiche() : r.niche,
                    room: v === 'room' ? r.room ?? { height: DEFAULT_ROOM_HEIGHT } : r.room,
                  };
                })
              }
            />
          )}
          {sel.type === 'line' && (
            <Segmented
              label="Typ čáry"
              value={sel.kind}
              options={[{ value: 'generic', label: 'Obecná' }, { value: 'wall', label: 'Stěna' }, { value: 'beam', label: 'Trám' }]}
              onChange={(v) => commit((x) => ({ ...(x as LineEntity), kind: v, beam: v === 'beam' ? (x as LineEntity).beam ?? defaultBeam() : (x as LineEntity).beam }))}
            />
          )}
        </div>
      </Section>
      {sel.type === 'line' ? <LineDims l={sel} /> : <RectDims r={sel} />}
      {sel.type === 'line' && sel.kind === 'beam' && sel.beam && <BeamPanel l={sel} commit={commit} />}
      {sel.type === 'rect' && sel.kind === 'cabinet' && sel.cabinet && <CabinetPanel r={sel} commit={commit} />}
      {sel.type === 'rect' && sel.kind === 'wall' && sel.wall && <WallPanel r={sel} commit={commit} />}
      {sel.type === 'rect' && sel.kind === 'opening' && (
        <Section title="Otvor">
          <Select
            label="Typ otvoru"
            value={sel.opening?.type ?? 'window'}
            options={[
              { value: 'window', label: 'Okno' },
              { value: 'door', label: 'Dveře' },
              { value: 'door-double', label: 'Dveře dvoukřídlé' },
              { value: 'door-sliding', label: 'Dveře posuvné' },
              { value: 'balcony', label: 'Balkonové dveře' },
            ]}
            onChange={(v) => commit((x) => ({ ...(x as RectEntity), opening: { ...(x as RectEntity).opening, type: v } }))}
          />
          <div className="mt-3 flex flex-wrap gap-1.5">
            <button className="chip" aria-pressed={!!sel.opening?.plan} onClick={() => commit((x) => ({ ...(x as RectEntity), opening: { type: 'window', ...(x as RectEntity).opening, plan: !(x as RectEntity).opening?.plan } }))}>
              Značka v půdorysu
            </button>
            {sel.opening?.plan && sel.opening.type !== 'window' && (
              <button className="chip" onClick={() => commit((x) => ({ ...(x as RectEntity), opening: { ...(x as RectEntity).opening!, hinge: (x as RectEntity).opening?.hinge === 'r' ? 'l' : 'r' } }))}>
                Pant {sel.opening.hinge === 'r' ? 'vpravo' : 'vlevo'} ⇄
              </button>
            )}
          </div>
        </Section>
      )}
      {sel.type === 'rect' && sel.kind === 'niche' && <NichePanel r={sel} />}
      {sel.type === 'rect' && sel.kind === 'room' && <RoomPanel r={sel} />}
      <LinkPanel e={sel} />
      <MergeRow e={sel} />
      <Section title="Akce">
        <div className="grid grid-cols-2 gap-2">
          <button className="btn btn-sm" onClick={() => useCanvas.getState().set('dialog', { kind: 'divide', id: sel.id })}>
            <Scissors size={16} /> Rozdělit
          </button>
          <button
            className="btn btn-sm"
            onClick={() => {
              const copy: Entity =
                sel.type === 'line'
                  ? { ...sel, id: uid('l_'), a: { x: sel.a.x + 300, y: sel.a.y + 300 }, b: { x: sel.b.x + 300, y: sel.b.y + 300 }, dim: undefined }
                  : { ...sel, id: uid('r_'), x: sel.x + sel.w + 300, dimW: undefined, dimH: undefined };
              useCanvas.getState().commit((d) => ({ ...d, entities: [...d.entities, copy] }));
              useCanvas.getState().select(copy.id);
            }}
          >
            <Copy size={16} /> Duplikovat
          </button>
          <button
            className="btn btn-sm btn-danger col-span-2"
            onClick={() => {
              useCanvas.getState().commit((d) => removeEntity(d, sel.id));
              useCanvas.getState().select(null);
            }}
          >
            <Trash2 size={16} /> Smazat
          </button>
        </div>
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ nábytek → truhlář */

/** Ze stavby (dům, byt) poslat všechen nakreslený nábytek do truhlářských podprojektů. */
function FurnitureToJoiner() {
  const entities = useCanvas((s) => s.drawing.entities);
  const subs = useProjects((s) => s.current?.subprojects);
  const isChild = useProjects((s) => !!s.current?.parent);
  if (isChild) return null;
  const linked = new Set((subs ?? []).map((r) => r.entityId));
  const cabs = entities.filter((e) => e.type === 'rect' && e.kind === 'cabinet' && !e.projFrom);
  const todo = cabs.filter((e) => !linked.has(e.id));
  if (!cabs.length) return null;
  return (
    <div className="px-4 pb-4">
      <Section title="Nábytek → truhlář">
        <p className="text-sm text-mute mb-2">
          Ve výkresu {cabs.length === 1 ? 'je 1 skříň' : `je ${cabs.length} skříní`}
          {todo.length < cabs.length ? `, ${cabs.length - todo.length} už má truhlářský podprojekt` : ''}. Každá se rozkreslí zepředu jako samostatná truhlářská zakázka – rozměry se převezmou odsud a budou se měnit s domem.
        </p>
        <button
          className="btn btn-sm btn-primary w-full"
          disabled={!todo.length}
          onClick={async () => {
            const n = await useProjects.getState().createJoinerSubprojects();
            toast(n ? `${n === 1 ? 'Založen 1 truhlářský podprojekt' : n < 5 ? `Založeny ${n} truhlářské podprojekty` : `Založeno ${n} truhlářských podprojektů`} – najdeš ${n === 1 ? 'ho pod skříní' : 'je pod skříněmi'} (Rozkreslit) i v seznamu zakázek.` : 'Všechny skříně už podprojekt mají.', 'ok');
          }}
        >
          <Sofa size={16} /> {todo.length ? `Rozkreslit ${todo.length === 1 ? 'skříň' : `${todo.length} skříní`} v Truhláři` : 'Vše rozkresleno'}
        </button>
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ spojení v řadě */

/** Stěna, na kterou v jedné řadě navazuje další → nabídnout spojení do jedné dlouhé. */
function MergeRow({ e }: { e: Entity }) {
  const drawing = useCanvas((s) => s.drawing);
  const subs = useProjects((s) => s.current?.subprojects);
  if (!canMerge(e)) return null;
  const keep = new Set((subs ?? []).map((r) => r.entityId));
  const r = mergeInRow(drawing.entities, e.id, keep);
  if (!r.merged) return null;
  return (
    <Section title="Stěny v řadě">
      <p className="text-sm text-mute mb-2">Na tuto stěnu v jedné řadě navazuje {r.merged === 1 ? 'další stěna' : `${r.merged} další stěny`}. Spojením vznikne jedna dlouhá.</p>
      <button
        className="btn btn-sm w-full"
        onClick={() => {
          useCanvas.getState().commit((d) => ({ ...d, entities: mergeInRow(d.entities, e.id, keep).entities }));
          const m = useCanvas.getState().drawing.entities.find((x) => !drawing.entities.includes(x));
          if (m) useCanvas.getState().select(m.id);
          toast('Stěny spojeny do jedné.', 'ok');
        }}
      >
        <Combine size={16} /> Spojit do jedné stěny
      </button>
    </Section>
  );
}

/* ------------------------------------------------------------------ kóty */

function DimRow({ label, value, dim, onEdit, onToggleLock }: { label: string; value: number; dim?: { locked: boolean; source: string }; onEdit: () => void; onToggleLock: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <button className="flex-1 flex items-center justify-between rounded-lg border border-line px-3 min-h-touch active:bg-raised" onClick={onEdit}>
        <span className="text-sm text-mute">{label}</span>
        <span className={`tnum font-bold ${dim ? 'text-accent' : 'text-warn'}`}>
          {dim ? '' : '≈ '}
          {len(value, true)}
        </span>
      </button>
      <button className="icon-btn border-line" title={dim?.locked ? 'Odemknout kótu' : 'Zamknout kótu'} aria-label={dim?.locked ? 'Odemknout kótu' : 'Zamknout kótu'} onClick={onToggleLock} disabled={!dim}>
        {dim?.locked ? <Lock size={18} /> : <Unlock size={18} />}
      </button>
    </div>
  );
}

function LineDims({ l }: { l: LineEntity }) {
  const L = dist(l.a, l.b);
  return (
    <Section title="Rozměr" action={<span className="text-xs text-mute">{l.dim?.source === 'laser' ? 'z dálkoměru' : l.dim?.source === 'tape' ? 'ze svinovacího metru' : l.dim?.source === 'camera' ? 'kamerou iPadu' : l.dim ? 'zadáno' : 'neokótováno'}</span>}>
      <DimRow
        label="Délka"
        value={L}
        dim={l.dim}
        onEdit={() => useCanvas.getState().set('dialog', { kind: 'dimension', id: l.id })}
        onToggleLock={() => useCanvas.getState().commit((d) => updateEntity(d, l.id, (x) => ({ ...(x as LineEntity), dim: l.dim ? { ...l.dim, locked: !l.dim.locked } : undefined })))}
      />
      <LineAngles l={l} />
      {l.kind === 'wall' && <WallThicknessField l={l} />}
    </Section>
  );
}

/** Tloušťka stěny – kreslí se jako pás, pohledy ji berou jako hloubku zdi. */
function WallThicknessField({ l }: { l: LineEntity }) {
  const set = (v: number) => {
    useCanvas.getState().commit((d) => updateEntity(d, l.id, (x) => ({ ...(x as LineEntity), thickness: v })));
    useCanvas.getState().set('wallThickness', v); // další stěny se kreslí stejně
  };
  return (
    <div className="mt-3 space-y-2">
      <NumField label="Tloušťka stěny" unit="mm" value={l.thickness ?? null} min={10} onChange={set} hint="Osa stěny je kreslená čára, tloušťka se rozloží na obě strany." />
      <div className="flex flex-wrap gap-1.5">
        {[100, 125, 150, 200, 300, 450].map((v) => (
          <button key={v} className="chip tnum" aria-pressed={l.thickness === v} onClick={() => set(v)}>
            {v} mm
          </button>
        ))}
      </div>
    </div>
  );
}

/** Libovolný úhel: směr čáry a úhel rohu se sousední čárou (stěnou) zadané číslem. */
function LineAngles({ l }: { l: LineEntity }) {
  const entities = useCanvas((s) => s.drawing.entities);
  const dir = ((Math.atan2(-(l.b.y - l.a.y), l.b.x - l.a.x) * 180) / Math.PI + 360) % 360;
  const corner = cornerAngle(entities, l.id);
  const setDir = (v: number) => {
    const L = dist(l.a, l.b);
    const r = (((v % 360) + 360) % 360) * (Math.PI / 180);
    // otáčí se kolem začátku A; navázané čáry v bodě B se posunou s ním
    useCanvas.getState().commit((d) => ({ ...d, entities: dragLineEnd(d.entities, l.id, 'b', { x: l.a.x + L * Math.cos(r), y: l.a.y - L * Math.sin(r) }) }));
  };
  return (
    <div className="grid grid-cols-2 gap-2 mt-3">
      <NumField label="Směr" unit="°" step={0.1} value={Math.round(dir * 10) / 10} onChange={setDir} hint={`sklon ${deg(inclination(l.a, l.b))}`} />
      {corner !== null ? (
        <NumField
          label="Úhel rohu"
          unit="°"
          step={0.1}
          value={Math.round(corner * 10) / 10}
          min={1}
          onChange={(v) => {
            if (v <= 0 || v >= 360) return toast('Úhel rohu musí být mezi 0° a 360°.', 'bad');
            useCanvas.getState().commit((d) => ({ ...d, entities: setCornerAngle(d.entities, l.id, v) }));
          }}
          hint={`pokos ${deg(mitreCut(corner))}`}
        />
      ) : (
        <p className="text-xs text-mute self-center">Úhel rohu se ukáže, když čára navazuje na jinou.</p>
      )}
    </div>
  );
}

function RectDims({ r }: { r: RectEntity }) {
  const toggle = (k: 'dimW' | 'dimH') => useCanvas.getState().commit((d) => updateEntity(d, r.id, (x) => ({ ...x, [k]: r[k] ? { ...r[k]!, locked: !r[k]!.locked } : undefined })));
  const cols = columnBounds(r);
  const rows = rowBounds(r);
  return (
    <Section title="Rozměry">
      <div className="space-y-2">
        <DimRow label={r.kind === 'room' ? 'Stěny A a C' : 'Šířka'} value={r.w} dim={r.dimW} onEdit={() => useCanvas.getState().set('dialog', { kind: 'dimension', id: r.id, edge: 'w' })} onToggleLock={() => toggle('dimW')} />
        <DimRow label={r.kind === 'room' ? 'Stěny B a D' : 'Výška / hloubka'} value={r.h} dim={r.dimH} onEdit={() => useCanvas.getState().set('dialog', { kind: 'dimension', id: r.id, edge: 'h' })} onToggleLock={() => toggle('dimH')} />
      </div>
      {cols.length > 2 && (
        <div className="mt-3">
          <span className="label">Sekce (svisle)</span>
          <div className="flex flex-wrap gap-1">
            {cols.slice(0, -1).map((c, i) => (
              <span key={i} className="chip tnum">{len(cols[i + 1] - c)}</span>
            ))}
          </div>
        </div>
      )}
      {rows.length > 2 && (
        <div className="mt-2">
          <span className="label">Pole (vodorovně)</span>
          <div className="flex flex-wrap gap-1">
            {rows.slice(0, -1).map((c, i) => (
              <span key={i} className="chip tnum">{len(rows[i + 1] - c)}</span>
            ))}
          </div>
        </div>
      )}
      {(r.splitsX.length > 0 || r.splitsY.length > 0) && (
        <button className="btn btn-sm mt-3 w-full" onClick={() => useCanvas.getState().commit((d) => updateEntity(d, r.id, (x) => ({ ...(x as RectEntity), splitsX: [], splitsY: [] })))}>
          Odstranit všechny příčky
        </button>
      )}
    </Section>
  );
}

function NichePanel({ r }: { r: RectEntity }) {
  const s = useProjects((x) => x.current?.settings.joiner);
  const a = analyzeNiche(r.niche, s?.assemblyGap ?? 5, s?.blendOverlap ?? 10);
  return (
    <Section title="Měření ve 3 bodech">
      <button className="btn w-full" onClick={() => useCanvas.getState().set('dialog', { kind: 'niche', id: r.id })}>
        <Ruler size={18} /> {a.complete ? 'Upravit měření' : 'Změřit ve 3 bodech'}
      </button>
      {a.minW && (
        <p className="text-sm mt-2 tnum">
          Výroba: <b>{mm(a.prodW ?? 0)}</b> × <b>{mm(a.prodH ?? 0)}</b> · lišta {mm(a.blendSide ?? 0)}
        </p>
      )}
    </Section>
  );
}

/* ------------------------------------------------------------------ truhlář */

function CabinetPanel({ r, commit }: { r: RectEntity; commit: (fn: (e: Entity) => Entity) => void }) {
  const c = r.cabinet!;
  const set = (p: Partial<CabinetProps>) => commit((x) => ({ ...(x as RectEntity), cabinet: { ...c, ...p } }));
  const plan = c.view === 'plan';
  const vertical = plan && (c.frontSide === 'left' || c.frontSide === 'right');
  const sections = (vertical ? rowBounds(r) : columnBounds(r)).length - 1;
  const fronts = resizeFronts(c.fronts, sections);
  return (
    <Section title="Skříň">
      <div className="space-y-3">
        <Segmented label="Pohled" value={c.view} options={[{ value: 'front', label: 'Pohled zepředu' }, { value: 'plan', label: 'Půdorys' }]} onChange={(v) => set({ view: v })} />
        <PresetBar
          kind="cabinet"
          current={pickCabinet(c)}
          suggestName={`${sheetById(c.materialId).name}, hl. ${c.depth}`}
          onApply={(v) => set(v)}
          applyAll={{
            label: 'Použít na všechny skříně',
            count: useCanvas.getState().drawing.entities.filter((e) => e.type === 'rect' && e.kind === 'cabinet' && e.cabinet && e.id !== r.id).length,
            run: () => {
              const v = pickCabinet(c);
              useCanvas.getState().commit((d) => ({
                ...d,
                entities: d.entities.map((e) => (e.type === 'rect' && e.kind === 'cabinet' && e.cabinet ? { ...e, cabinet: { ...e.cabinet, ...v } } : e)),
              }));
              toast('Nastavení desky použito na všechny skříně v zakázce.', 'ok');
            },
          }}
        />
        <div className="grid grid-cols-2 gap-2">
          {plan ? <NumField length label="Výška korpusu" value={c.height} onChange={(v) => set({ height: v })} min={100} /> : <NumField length label="Hloubka" value={c.depth} onChange={(v) => set({ depth: v })} min={100} />}
          <NumField label="Sokl" value={c.plinth} onChange={(v) => set({ plinth: v })} min={0} />
        </div>
        {plan && (
          <Segmented size="sm" label="Strana čela" value={c.frontSide} options={[{ value: 'bottom', label: 'Dole' }, { value: 'top', label: 'Nahoře' }, { value: 'left', label: 'Vlevo' }, { value: 'right', label: 'Vpravo' }]} onChange={(v) => set({ frontSide: v, fronts: resizeFronts(c.fronts, ((v === 'left' || v === 'right') ? rowBounds(r) : columnBounds(r)).length - 1) })} />
        )}
        <Select label="Materiál korpusu" value={baseMaterialId(c.materialId)} options={SHEETS.filter((m) => m.thickness > 10).map((m) => ({ value: m.id, label: m.name.replace(/ \d+ mm/, '') }))} onChange={(v) => set({ materialId: withThickness(v, sheetById(c.materialId).thickness) })} />
        <div>
          <NumField label="Tloušťka desky" value={sheetById(c.materialId).thickness} min={6} step={0.5} onChange={(v) => set({ materialId: withThickness(c.materialId, Math.min(60, v)) })} hint="Výkres i světlosti sekcí se hned přepočítají." />
          <div className="flex flex-wrap gap-1 mt-1.5">
            {COMMON_THICKNESS.map((t) => (
              <button key={t} className="chip" aria-pressed={sheetById(c.materialId).thickness === t} onClick={() => set({ materialId: withThickness(c.materialId, t) })}>
                {t} mm
              </button>
            ))}
          </div>
        </div>
        <Segmented label="Směr let na čelech" value={c.grain} options={[{ value: 'vertical', label: 'Svisle ↕' }, { value: 'horizontal', label: 'Vodorovně ↔' }]} onChange={(v) => set({ grain: v })} />
        <div className="grid grid-cols-2 gap-2">
          <Select label="Hrana pohledová" value={String(c.edgeVisible)} options={['0.5', '1', '2'].map((v) => ({ value: v, label: `ABS ${v.replace('.', ',')} mm` }))} onChange={(v) => set({ edgeVisible: Number(v) as CabinetProps['edgeVisible'] })} />
          <Select label="Hrana skrytá" value={String(c.edgeHidden)} options={['0', '0.5', '1', '2'].map((v) => ({ value: v, label: v === '0' ? 'bez hrany' : `ABS ${v.replace('.', ',')} mm` }))} onChange={(v) => set({ edgeHidden: Number(v) as CabinetProps['edgeHidden'] })} />
        </div>
        {!plan && <Switch checked={c.fitToNiche} onChange={(v) => set({ fitToNiche: v })} label="Dosadit do niky (spáry + 3bodové měření)" />}
        <div>
          <span className="label">Čela po sekcích {plan ? '(moduly)' : ''}</span>
          <div className="space-y-1.5">
            {fronts.map((f, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="chip tnum w-9 justify-center">{i + 1}</span>
                <select className="field min-h-[42px] py-1" value={f} onChange={(e) => set({ fronts: fronts.map((x, j) => (j === i ? (e.target.value as FrontType) : x)) })} aria-label={`Čelo sekce ${i + 1}`}>
                  {FRONTS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------ tesař */

function BeamPanel({ l, commit }: { l: LineEntity; commit: (fn: (e: Entity) => Entity) => void }) {
  const b = l.beam!;
  const set = (p: Partial<BeamProps>) => commit((x) => ({ ...(x as LineEntity), beam: { ...b, ...p } }));
  return (
    <Section title="Tesařský prvek">
      <div className="space-y-3">
        <PresetBar
          kind="beam"
          current={pickBeam(b)}
          suggestName={`${b.role.charAt(0).toUpperCase() + b.role.slice(1)} ${b.b}×${b.h}`}
          onApply={(v) => set(v)}
          applyAll={{
            label: `Průřez na všechny: ${b.role}`,
            count: useCanvas.getState().drawing.entities.filter((e) => e.type === 'line' && e.kind === 'beam' && e.beam?.role === b.role && e.id !== l.id).length,
            run: () => {
              useCanvas.getState().commit((d) => ({
                ...d,
                entities: d.entities.map((e) => (e.type === 'line' && e.kind === 'beam' && e.beam?.role === b.role ? { ...e, beam: { ...e.beam, b: b.b, h: b.h } } : e)),
              }));
              toast(`Průřez ${b.b}×${b.h} použit na všechny prvky „${b.role}“.`, 'ok');
            },
          }}
        />
        <Select<BeamRole> label="Role" value={b.role} options={ROLES.map((r) => ({ value: r, label: r.charAt(0).toUpperCase() + r.slice(1) }))} onChange={(v) => set({ role: v })} />
        <div className="grid grid-cols-3 gap-2">
          <NumField label="Šířka b" value={b.b} onChange={(v) => set({ b: v })} min={10} />
          <NumField label="Výška h" value={b.h} onChange={(v) => set({ h: v })} min={10} />
          <NumField label="Počet" unit="ks" value={b.qty} onChange={(v) => set({ qty: Math.max(1, Math.round(v)) })} min={1} />
        </div>
        <div className="flex flex-wrap gap-1">
          {[[60, 120], [80, 160], [80, 180], [100, 160], [120, 120], [140, 160], [160, 200]].map(([x, y]) => (
            <button key={`${x}${y}`} className="chip" aria-pressed={b.b === x && b.h === y} onClick={() => set({ b: x, h: y })}>
              {x}×{y}
            </button>
          ))}
        </div>
        <Select<JointType> label="Spoj na začátku (A)" value={b.jointA} options={JOINTS} onChange={(v) => set({ jointA: v })} />
        <Select<JointType> label="Spoj na konci (B)" value={b.jointB} options={JOINTS} onChange={(v) => set({ jointB: v })} />
        <p className="text-xs text-mute">Osová délka {mm(dist(l.a, l.b))}, sklon {deg(inclination(l.a, l.b))}. Přídavky na čepy a plátování se přičtou ve výrobě.</p>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------ stavař */

function WallPanel({ r, commit }: { r: RectEntity; commit: (fn: (e: Entity) => Entity) => void }) {
  const w = r.wall!;
  const set = (p: Partial<WallProps>) => commit((x) => ({ ...(x as RectEntity), wall: { ...w, ...p } }));
  return (
    <Section title="Stěna / plocha">
      <div className="space-y-3">
        <Segmented label="Systém" value={w.system} options={[{ value: 'sdk', label: 'SDK' }, { value: 'masonry', label: 'Zdivo' }, { value: 'tiles', label: 'Obklad' }]} onChange={(v) => set({ system: v })} />
        {w.system === 'sdk' && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Segmented size="sm" label="Strany" value={w.sides} options={[{ value: 1, label: '1 strana' }, { value: 2, label: '2 strany' }]} onChange={(v) => set({ sides: v })} />
              <Segmented size="sm" label="Vrstvy" value={w.boardLayers} options={[{ value: 1, label: '1 vrstva' }, { value: 2, label: '2 vrstvy' }]} onChange={(v) => set({ boardLayers: v })} />
            </div>
            <Switch checked={w.insulation} onChange={(v) => set({ insulation: v })} label="Minerální vata v konstrukci" />
          </>
        )}
        {w.system === 'masonry' && <Select label="Tvárnice" value={w.blockId} options={BLOCKS.map((b) => ({ value: b.id, label: b.name }))} onChange={(v) => set({ blockId: v })} />}
        {w.system === 'tiles' && (
          <div className="grid grid-cols-2 gap-2">
            <NumField label="Obklad šířka" value={w.tileW} onChange={(v) => set({ tileW: v })} min={20} />
            <NumField label="Obklad výška" value={w.tileH} onChange={(v) => set({ tileH: v })} min={20} />
          </div>
        )}
        <NumField label="Prořez (0 = globální)" unit="%" value={w.wastePct} onChange={(v) => set({ wastePct: v })} min={0} />
      </div>
    </Section>
  );
}


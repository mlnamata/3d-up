import { useMemo, useState } from 'react';
import type { Drawing, RectEntity, Vec, ViewSide } from '../../types';
import { OBJECTS, objectCabinet, type LibraryObject } from '../../data/objects';
import { defaultCabinet } from '../../data/defaults';
import { useCanvas } from '../../store/canvasStore';
import { useProjects } from '../../store/projectStore';
import { mainSideOf } from '../../lib/views';
import { uid } from '../../lib/id';
import { len } from '../../store/unitStore';
import { toast } from '../../store/uiStore';
import { Modal, Segmented } from '../ui';
import { openingEls, symbolEls } from '../canvas/symbols';

/** Prvek, do kterého se objekt vloží (vybraná stěna / nika / místnost). */
const isHost = (e: RectEntity) => e.kind === 'wall' || e.kind === 'niche' || e.kind === 'room' || (e.kind === 'generic' && !e.symbol);

/**
 * Nový prvek z knihovny. S vybranou stěnou se vloží do ní: v pohledu na podlahu
 * (okno na parapet), v půdorysu dveře a okna do horní stěny místnosti.
 */
export function placeObject(o: LibraryObject, d: Drawing, center: Vec, selectedId: string | null): RectEntity {
  const host = d.entities.find((e): e is RectEntity => e.id === selectedId && e.type === 'rect' && isHost(e));
  const round = (v: number) => Math.round(v / 10) * 10;
  let x = round(center.x - o.w / 2);
  let y = round(center.y - o.h / 2);
  if (host) {
    x = round(host.x + (host.w - o.w) / 2);
    if (o.view === 'elev') y = host.y + host.h - (o.sill ?? 0) - o.h;
    else if (o.kind === 'opening') y = host.y - o.h / 2;
    else y = round(host.y + (host.h - o.h) / 2);
  } else if (o.view === 'elev' && o.sill) y -= o.sill;
  const cols = o.cabinet?.fronts.length ?? 1;
  return {
    id: uid('r_'),
    type: 'rect',
    x,
    y,
    w: o.w,
    h: o.h,
    kind: o.kind,
    layer: o.layer,
    label: o.kind === 'opening' ? undefined : o.name,
    splitsX: cols > 1 ? Array.from({ length: cols - 1 }, (_, i) => Math.round((o.w / cols) * (i + 1))) : [],
    splitsY: [],
    opening: o.opening ? { ...o.opening } : undefined,
    symbol: o.symbol,
    cabinet: o.cabinet ? objectCabinet(o, defaultCabinet({ fronts: o.cabinet.fronts })) : undefined,
  };
}

/** Náhled ikony v knihovně – stejné značky jako ve výkresu. */
function Thumb({ o }: { o: LibraryObject }) {
  const W = 72;
  const H = 52;
  const s = Math.min((W - 8) / o.w, (H - 8) / o.h);
  const w = o.w * s;
  const h = o.h * s;
  const x = (W - w) / 2;
  const y = (H - h) / 2;
  const r = { opening: o.opening, symbol: o.symbol } as RectEntity;
  const ink = 'rgb(var(--ink))';
  const mute = 'rgb(var(--mute))';
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
      <rect x={x} y={y} width={w} height={h} fill={o.kind === 'opening' ? 'rgb(var(--panel))' : 'none'} stroke={ink} strokeWidth={1.4} />
      {o.kind === 'opening' && openingEls(r, x, y, w, h, ink, mute)}
      {o.symbol && symbolEls(r, x, y, w, h, ink, mute)}
      {o.cabinet &&
        o.cabinet.fronts.map((f, i) => {
          const cw = w / o.cabinet!.fronts.length;
          const cx = x + cw * i;
          return f.startsWith('drawers') ? (
            <g key={i}>
              {[1, 2].map((k) => <line key={k} x1={cx} y1={y + (h * k) / 3} x2={cx + cw} y2={y + (h * k) / 3} stroke={mute} />)}
            </g>
          ) : (
            <g key={i}>
              {i > 0 && <line x1={cx} y1={y} x2={cx} y2={y + h} stroke={ink} />}
              <polyline points={`${cx + cw},${y} ${cx},${y + h / 2} ${cx + cw},${y + h}`} fill="none" stroke={mute} strokeDasharray="3 2" />
            </g>
          );
        })}
    </svg>
  );
}

const sideToMode = (s: ViewSide): 'elev' | 'plan' => (s === 'top' ? 'plan' : 'elev');

export function ObjectsDialog() {
  const close = () => useCanvas.getState().set('dialog', null);
  const project = useProjects((s) => s.current);
  const viewId = useProjects((s) => s.viewId);
  const live = useCanvas((s) => s.drawing);
  const side: ViewSide = project ? (viewId ? project.views?.find((v) => v.id === viewId)?.side ?? 'front' : mainSideOf(project, live)) : 'front';
  const [mode, setMode] = useState<'elev' | 'plan'>(sideToMode(side));
  const sel = useCanvas((s) => s.drawing.entities.find((e) => e.id === s.selection));
  const host = sel?.type === 'rect' && isHost(sel) ? sel : null;
  const groups = useMemo(() => {
    const m = new Map<string, LibraryObject[]>();
    for (const o of OBJECTS.filter((x) => x.view === mode)) m.set(o.group, [...(m.get(o.group) ?? []), o]);
    return [...m];
  }, [mode]);

  const insert = (o: LibraryObject) => {
    const st = useCanvas.getState();
    const center = { x: st.view.x + st.viewport.w / 2 / st.view.scale, y: st.view.y + st.viewport.h / 2 / st.view.scale };
    const e = placeObject(o, st.drawing, center, st.selection);
    st.commit((d) => ({ ...d, entities: [...d.entities, e] }));
    st.select(e.id);
    st.setTool('select');
    toast(`${o.name} ${len(o.w)} × ${len(o.h, true)}${host ? ` vloženo do „${host.label ?? 'stěny'}“` : ''} – přetáhni na místo.`, 'ok');
    close();
  };

  return (
    <Modal title="Objekty" onClose={close} wide>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Segmented
          size="sm"
          label="Druh výkresu"
          value={mode}
          options={[
            { value: 'elev', label: 'Pohled (zepředu / z boku)' },
            { value: 'plan', label: 'Půdorys (shora)' },
          ]}
          onChange={setMode}
        />
        <span className="text-sm text-mute">{host ? `Vloží se do vybraného prvku „${host.label ?? 'stěna'}“${mode === 'elev' ? ' – na podlahu, okna na parapet' : ''}.` : 'Tip: nejdřív vyber stěnu nebo místnost a objekt se vloží rovnou do ní.'}</span>
      </div>
      <div className="space-y-4">
        {groups.map(([g, items]) => (
          <section key={g}>
            <h3 className="text-[12px] font-bold uppercase tracking-wider text-mute mb-2">{g}</h3>
            <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
              {items.map((o) => (
                <button key={o.id} className="flex flex-col items-center gap-1 rounded-xl border border-line p-2 hover:border-ink active:bg-raised text-center" onClick={() => insert(o)}>
                  <Thumb o={o} />
                  <span className="text-[13px] font-semibold leading-tight">{o.name}</span>
                  <span className="text-[11px] text-mute tnum">{o.hint ?? `${len(o.w)} × ${len(o.h, true)}`}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Modal>
  );
}

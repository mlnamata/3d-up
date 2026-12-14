import type { Drawing, Entity, LineEntity, Project, RectEntity, SheetView, ViewSide } from '../types';
import { emptyDrawing } from '../data/defaults';
import { DEFAULT_ROOM_HEIGHT } from './subprojects';
import { uid } from './id';

/**
 * Další 2D pohledy na zakázku (zepředu, zezadu, zleva, zprava, shora).
 *
 * Každý prvek hlavního výkresu, u kterého známe hloubku (skříň, místnost, otvor, překážka),
 * se převede na kvádr a ten se promítne do zvoleného pohledu. Souřadnice kvádru:
 *  X – zleva doprava, Y – hloubka (čelo = nejmenší Y), Z – výška (nahoru).
 */

export const SIDE_NAMES: Record<ViewSide, string> = {
  front: 'Zepředu',
  back: 'Zezadu',
  left: 'Zleva',
  right: 'Zprava',
  top: 'Shora',
};
export const SIDES: ViewSide[] = ['front', 'left', 'right', 'back', 'top'];

interface Box {
  src: Entity;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

/** Hloubka otvoru / překážky, když ji výkres nezná (tloušťka zdi, radiátor…). */
const OPENING_DEPTH = 150;
const OBSTACLE_DEPTH = 120;

/** Co ukazuje hlavní výkres, když to uživatel nezvolil: místnosti a skříně v půdorysu → shora. */
export function guessMainSide(d: Drawing, empty: ViewSide = 'front'): ViewSide {
  if (!d.entities.length) return empty;
  const plan = d.entities.some((e) => (e.type === 'line' && e.kind === 'wall') || (e.type === 'rect' && (e.kind === 'room' || (e.kind === 'cabinet' && e.cabinet?.view === 'plan') || e.opening?.plan)));
  const front = d.entities.some((e) => e.type === 'rect' && e.kind === 'cabinet' && e.cabinet?.view !== 'plan');
  return plan && !front ? 'top' : 'front';
}

/** Výška stěn: z místnosti ve výkresu, jinak běžná světlá výška. */
export const wallHeight = (d: Drawing) => Math.max(0, ...d.entities.map((e) => (e.type === 'rect' && e.kind === 'room' ? e.room?.height ?? 0 : 0))) || DEFAULT_ROOM_HEIGHT;

/** Stěna nakreslená čarou v půdorysu → kvádr (osa ± polovina tloušťky, výška stěn). */
function wallBox(l: LineEntity, H: number): Box {
  const dx = l.b.x - l.a.x;
  const dy = l.b.y - l.a.y;
  const L = Math.hypot(dx, dy) || 1;
  const t = (l.thickness ?? 0) / 2;
  const ex = (t * Math.abs(dy)) / L; // rozšíření kolmo na osu
  const ey = (t * Math.abs(dx)) / L;
  return { src: l, x0: Math.min(l.a.x, l.b.x) - ex, x1: Math.max(l.a.x, l.b.x) + ex, y0: -(Math.max(l.a.y, l.b.y) + ey), y1: -(Math.min(l.a.y, l.b.y) - ey), z0: 0, z1: H };
}

/** Kvádr prvku nakresleného v hlavním výkresu (pohled `main`). */
function boxOf(e: Entity, main: ViewSide, H = DEFAULT_ROOM_HEIGHT): Box | null {
  if (e.projFrom) return null;
  if (e.type === 'line') return main === 'top' && e.kind !== 'beam' ? wallBox(e, H) : null;
  const r = e;
  if (main === 'top') {
    // půdorys: obrazovkové y roste k čelu (dolů) → hloubka Y = -y
    const height =
      r.kind === 'room' ? r.room?.height ?? DEFAULT_ROOM_HEIGHT : r.kind === 'cabinet' && r.cabinet ? r.cabinet.height : r.kind === 'opening' ? (r.opening?.type === 'window' ? 1500 : 1970) : r.kind === 'obstacle' || r.symbol ? symbolHeight(r) : null;
    if (height === null) return null;
    const z0 = r.kind === 'opening' && r.opening?.type === 'window' ? 900 : 0;
    return { src: r, x0: r.x, x1: r.x + r.w, y0: -(r.y + r.h), y1: -r.y, z0, z1: z0 + height };
  }
  // pohled (zepředu / zezadu / z boku): obrazovkové y roste dolů → výška Z = -y
  const depth = r.kind === 'cabinet' && r.cabinet ? r.cabinet.depth : r.kind === 'opening' ? OPENING_DEPTH : r.kind === 'obstacle' ? OBSTACLE_DEPTH : r.symbol ? symbolDepth(r) : null;
  if (depth === null) return null;
  const z = { z0: -(r.y + r.h), z1: -r.y };
  // hlavní výkres může být i boční nebo zadní pohled – převrátit na „zepředu“
  if (main === 'front') return { src: r, x0: r.x, x1: r.x + r.w, y0: 0, y1: depth, ...z };
  if (main === 'back') return { src: r, x0: -(r.x + r.w), x1: -r.x, y0: 0, y1: depth, ...z };
  if (main === 'left') return { src: r, x0: 0, x1: depth, y0: -(r.x + r.w), y1: -r.x, ...z };
  return { src: r, x0: 0, x1: depth, y0: r.x, y1: r.x + r.w, ...z };
}

const symbolHeight = (r: RectEntity) => ({ bed: 450, sofa: 850, table: 750, bathtub: 600, shower: 2000, wc: 400, sink: 850, stove: 850, fridge: 1850, stairs: 2700, radiator: 600, socket: 80, washer: 850 })[r.symbol ?? 'table'] ?? 800;
const symbolDepth = (r: RectEntity) => ({ bed: 2000, sofa: 900, table: 800, bathtub: 750, shower: 900, wc: 650, sink: 450, stove: 600, fridge: 650, stairs: 2500, radiator: 100, socket: 40, washer: 600 })[r.symbol ?? 'table'] ?? 600;

/** Obdélník průmětu kvádru do pohledu `side` (obrazovkové souřadnice: x doprava, y dolů). */
function project(b: Box, side: ViewSide) {
  switch (side) {
    case 'front':
      return { x: b.x0, y: -b.z1, w: b.x1 - b.x0, h: b.z1 - b.z0 };
    case 'back':
      return { x: -b.x1, y: -b.z1, w: b.x1 - b.x0, h: b.z1 - b.z0 };
    case 'left': // stojím vlevo, dívám se doprava → čelo je vpravo
      return { x: -b.y1, y: -b.z1, w: b.y1 - b.y0, h: b.z1 - b.z0 };
    case 'right':
      return { x: b.y0, y: -b.z1, w: b.y1 - b.y0, h: b.z1 - b.z0 };
    case 'top':
      return { x: b.x0, y: -b.y1, w: b.x1 - b.x0, h: b.y1 - b.y0 };
  }
}

const NAME: Partial<Record<RectEntity['kind'], string>> = { cabinet: 'Skříň', room: 'Místnost', opening: 'Otvor', obstacle: 'Překážka' };

/** Průměty všech prvků hlavního výkresu do pohledu `side`. */
export function projectEntities(main: Drawing, mainSide: ViewSide, side: ViewSide): Entity[] {
  const out: Entity[] = [];
  const seen = new Set<string>();
  const H = wallHeight(main);
  const boxes = main.entities.map((e) => boxOf(e, mainSide, H)).filter((b): b is Box => !!b);
  // zdi dospodu, otvory a nábytek přes ně
  boxes.sort((a, b) => Number(a.src.type === 'rect') - Number(b.src.type === 'rect'));
  for (const b of boxes) {
    const q = project(b, side);
    if (b.src.type === 'line') {
      const l = b.src;
      const key = [q.x, q.y, q.w, q.h].map((v) => Math.round(v)).join(',') + 'wall';
      if (seen.has(key) || (q.w < 1 && q.h < 1)) continue;
      seen.add(key);
      const base = { id: uid('v_'), layer: l.layer, label: l.label || 'Stěna', linked: true, projFrom: l.id };
      // stěna bez tloušťky viděná z boku je jen čára
      if (q.w < 1 || q.h < 1) out.push({ ...base, type: 'line', kind: 'wall', a: { x: q.x, y: q.y }, b: { x: q.x + q.w, y: q.y + q.h } });
      else out.push({ ...base, type: 'rect', ...q, kind: 'wall', splitsX: [], splitsY: [] });
      continue;
    }
    const r = b.src;
    // stejné průměty (např. skříně vedle sebe při pohledu z boku) jen jednou
    const key = [q.x, q.y, q.w, q.h].map((v) => Math.round(v)).join(',') + r.kind;
    if (seen.has(key)) continue;
    seen.add(key);
    // skříň, která byla v půdorysu, se zepředu nakreslí i s dvířky a zásuvkami
    const showFront = r.kind === 'cabinet' && r.cabinet && side === 'front';
    const sameFace = (mainSide === 'front' && side === 'front') || (mainSide === 'top' && side === 'top');
    const ent: RectEntity = {
      id: uid('v_'),
      type: 'rect',
      ...q,
      layer: r.layer,
      label: r.label || (r.kind === 'opening' ? (r.opening?.type === 'window' ? 'Okno' : 'Dveře') : NAME[r.kind]),
      linked: true,
      projFrom: r.id,
      kind: showFront ? 'cabinet' : r.kind === 'opening' && (side === 'front' || side === 'back' || sameFace) ? 'opening' : r.kind === 'room' ? 'generic' : r.kind === 'obstacle' ? 'obstacle' : 'generic',
      splitsX: showFront || sameFace ? r.splitsX : [],
      splitsY: showFront || sameFace ? r.splitsY : [],
      cabinet: showFront ? { ...r.cabinet!, view: 'front' } : undefined,
      opening: r.opening && (side === 'front' || side === 'back') ? { ...r.opening, plan: false } : sameFace ? r.opening : undefined,
      symbol: sameFace ? r.symbol : undefined,
    };
    if (side === 'back' && ent.splitsX.length) ent.splitsX = ent.splitsX.map((s) => q.w - s).sort((a, b) => a - b);
    out.push(ent);
  }
  // podlaha pod pohledem
  if (side !== 'top' && boxes.length) {
    const xs = out.flatMap((e) => (e.type === 'rect' ? [e.x, e.x + e.w] : [e.a.x, e.b.x]));
    const x0 = Math.min(...xs) - 300;
    const x1 = Math.max(...xs) + 300;
    out.unshift({ id: uid('v_'), type: 'line', kind: 'generic', layer: 'existing', label: 'Podlaha', linked: true, projFrom: 'floor', a: { x: x0, y: 0 }, b: { x: x1, y: 0 } });
  }
  return out;
}

/** Obnoví průměty v pohledu – vlastní kresba v pohledu zůstane. */
export function refreshView(view: SheetView, main: Drawing, mainSide: ViewSide): SheetView {
  const own = view.drawing.entities.filter((e) => !e.projFrom);
  return { ...view, drawing: { ...view.drawing, entities: [...projectEntities(main, mainSide, view.side), ...own] } };
}

export function newView(side: ViewSide, main: Drawing, mainSide: ViewSide): SheetView {
  const base = emptyDrawing();
  return refreshView({ id: uid('view_'), side, name: SIDE_NAMES[side], drawing: { ...base, layers: main.layers } }, main, mainSide);
}

/** Hlavní strana projektu; `live` = aktuální kresba z plátna (projekt ve store se ukládá až při uložení). */
export const mainSideOf = (p: Project, live?: Drawing) => p.mainSide ?? guessMainSide(live ?? p.drawing, p.profession === 'builder' ? 'top' : 'front');

import type { CabinetProps, Drawing, Entity, LinkTarget, RectEntity } from '../types';
import { defaultCabinet, defaultWall, emptyDrawing, emptyNiche } from '../data/defaults';
import { rectEdges } from './geometry';
import { uid } from './id';

/**
 * Podprojekty: místnost (půdorys) → skříň nebo stěna jako samostatná zakázka.
 * Rozměry tečou z nadřazeného projektu do podprojektu: šířka stěny = délka hrany místnosti,
 * výška = výška místnosti; u skříně šířka, hloubka a výška korpusu z půdorysu.
 */

export const WALL_NAMES = ['A', 'B', 'C', 'D'] as const;
export const DEFAULT_ROOM_HEIGHT = 2600;

export interface LinkSize {
  /** šířka pohledu (mm) */
  w: number;
  /** výška pohledu (mm) */
  h: number;
  /** hloubka skříně (mm) – jen u skříně */
  depth?: number;
}

const round = (v: number) => Math.round(v * 10) / 10;

/** Místnost, ve které prvek leží (největší obdélník typu místnost, který obsahuje jeho střed). */
export function roomOf(d: Drawing, e: Entity): RectEntity | null {
  const c = e.type === 'rect' ? { x: e.x + e.w / 2, y: e.y + e.h / 2 } : { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
  let best: RectEntity | null = null;
  for (const r of d.entities)
    if (r.type === 'rect' && r.kind === 'room' && r.id !== e.id && c.x >= r.x - 1 && c.x <= r.x + r.w + 1 && c.y >= r.y - 1 && c.y <= r.y + r.h + 1 && (!best || r.w * r.h < best.w * best.h))
      best = r;
  return best;
}

export const roomHeight = (d: Drawing, e: Entity) => (e.type === 'rect' && e.kind === 'room' ? e.room?.height : roomOf(d, e)?.room?.height) ?? DEFAULT_ROOM_HEIGHT;

/** Rozměry, které podprojekt přebírá z prvku nadřazeného výkresu. null = prvek už neexistuje. */
export function linkSize(d: Drawing, t: LinkTarget): LinkSize | null {
  const e = d.entities.find((x) => x.id === t.entityId);
  if (!e) return null;
  if (t.kind === 'cabinet') {
    if (e.type !== 'rect') return null;
    const c = e.cabinet ?? defaultCabinet();
    const side = c.frontSide === 'left' || c.frontSide === 'right';
    return { w: round(side ? e.h : e.w), h: round(c.height), depth: round(side ? e.w : e.h) };
  }
  // stěna: hrana místnosti nebo čára
  const len = e.type === 'line' ? Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) : (() => {
    const [a, b] = rectEdges(e)[t.edge ?? 0];
    return Math.hypot(b.x - a.x, b.y - a.y);
  })();
  return { w: round(len), h: round(roomHeight(d, e)) };
}

export const targetName = (d: Drawing, t: LinkTarget) => {
  const e = d.entities.find((x) => x.id === t.entityId);
  if (t.kind === 'cabinet') return e?.label || 'Skříň';
  const room = e?.type === 'rect' ? e.label || 'Místnost' : e?.label || 'Stěna';
  return e?.type === 'rect' ? `${room} – stěna ${WALL_NAMES[t.edge ?? 0]}` : room;
};

/** Výkres nového podprojektu: pohled zepředu na stěnu nebo skříň v převzatých rozměrech. */
/** Dělení skříně na sekce, jak ho vidí člověk stojící před čelem (zleva doprava, mm). */
export function frontSplits(r: RectEntity): number[] {
  const side = r.cabinet?.frontSide ?? 'bottom';
  const rev = (xs: number[], L: number) => xs.map((s) => L - s).reverse();
  const xs = [...r.splitsX].sort((a, b) => a - b);
  const ys = [...r.splitsY].sort((a, b) => a - b);
  if (side === 'bottom') return xs;
  if (side === 'top') return rev(xs, r.w);
  if (side === 'left') return ys;
  return rev(ys, r.h);
}

export function childDrawing(t: LinkTarget, size: LinkSize, use: 'joiner' | 'builder', source?: CabinetProps, splits?: number[]): Drawing {
  const d = emptyDrawing();
  const host: RectEntity = {
    id: uid(),
    type: 'rect',
    layer: 'existing',
    label: t.kind === 'cabinet' ? 'Prostor pro skříň' : 'Stěna',
    linked: true,
    x: 0,
    y: 0,
    w: size.w,
    h: size.h,
    kind: use === 'builder' ? 'wall' : 'niche',
    splitsX: [],
    splitsY: [],
    wall: use === 'builder' ? defaultWall() : undefined,
    niche: use === 'builder' ? undefined : emptyNiche(),
  };
  d.entities.push(host);
  if (use === 'joiner') {
    const own = splits?.filter((s) => s > 0 && s < size.w);
    const cols = own?.length ? own.length + 1 : Math.max(1, Math.round(size.w / 800));
    const fronts = Array.from({ length: cols }, (_, i) => source?.fronts[i] ?? (i % 2 ? 'door-r' : 'door-l'));
    d.entities.push({
      id: uid(),
      type: 'rect',
      layer: 'new',
      label: 'Skříň',
      linked: true,
      x: 0,
      y: 0,
      w: size.w,
      h: size.h,
      kind: 'cabinet',
      splitsX: own?.length ? own.map(round) : Array.from({ length: cols - 1 }, (_, i) => round((size.w * (i + 1)) / cols)),
      splitsY: [],
      cabinet: defaultCabinet({ ...source, view: 'front', depth: size.depth ?? source?.depth ?? 600, fronts: fronts as CabinetProps['fronts'], fitToNiche: true }),
    });
  }
  return d;
}

const scale = (splits: number[], from: number, to: number) => (from > 0 ? splits.map((s) => round((s * to) / from)) : splits);

/** Přenese nové rozměry z nadřazeného projektu do prvků podprojektu označených „linked“. */
export function applyLinkSize(d: Drawing, size: LinkSize): { drawing: Drawing; changed: boolean } {
  let changed = false;
  const entities = d.entities.map((e) => {
    if (!e.linked || e.type !== 'rect') return e;
    const depthChange = e.kind === 'cabinet' && size.depth !== undefined && e.cabinet && e.cabinet.depth !== size.depth;
    if (e.w === size.w && e.h === size.h && !depthChange) return e;
    changed = true;
    return {
      ...e,
      w: size.w,
      h: size.h,
      // příčky a police zůstanou ve stejném poměru
      splitsX: scale(e.splitsX, e.w, size.w),
      splitsY: scale(e.splitsY, e.h, size.h),
      cabinet: e.cabinet && size.depth !== undefined ? { ...e.cabinet, depth: size.depth } : e.cabinet,
    };
  });
  return { drawing: changed ? { ...d, entities } : d, changed };
}

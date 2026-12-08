import type { Entity, LineEntity, RectEntity, Vec } from '../types';

export const EPS = 0.5; // mm – tolerance shody bodů

export const v = (x: number, y: number): Vec => ({ x, y });
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Vec, k: number): Vec => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y;
export const cross = (a: Vec, b: Vec) => a.x * b.y - a.y * b.x;
export const len = (a: Vec) => Math.hypot(a.x, a.y);
export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
export const norm = (a: Vec): Vec => {
  const l = len(a);
  return l < 1e-9 ? { x: 1, y: 0 } : { x: a.x / l, y: a.y / l };
};
export const lerp = (a: Vec, b: Vec, t: number): Vec => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const same = (a: Vec, b: Vec, tol = EPS) => dist(a, b) <= tol;
export const rad = (d: number) => (d * Math.PI) / 180;
export const toDeg = (r: number) => (r * 180) / Math.PI;

export const lineLength = (l: LineEntity) => dist(l.a, l.b);

/** Úhel úsečky od vodorovné osy 0..90° (orientace nehraje roli). */
export const inclination = (a: Vec, b: Vec) => {
  const ang = Math.abs(toDeg(Math.atan2(b.y - a.y, b.x - a.x))) % 180;
  return ang > 90 ? 180 - ang : ang;
};

/** Nejbližší bod na úsečce a parametr t. */
export function closestOnSegment(p: Vec, a: Vec, b: Vec): { point: Vec; t: number; d: number } {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  const point = lerp(a, b, t);
  return { point, t, d: dist(p, point) };
}

export const rectCorners = (r: { x: number; y: number; w: number; h: number }): Vec[] => [
  { x: r.x, y: r.y },
  { x: r.x + r.w, y: r.y },
  { x: r.x + r.w, y: r.y + r.h },
  { x: r.x, y: r.y + r.h },
];

/** Hrany obdélníku v pořadí: horní, pravá, dolní, levá. */
export const rectEdges = (r: RectEntity): [Vec, Vec][] => {
  const c = rectCorners(r);
  return [
    [c[0], c[1]],
    [c[1], c[2]],
    [c[2], c[3]],
    [c[3], c[0]],
  ];
};

export const pointInRect = (p: Vec, r: { x: number; y: number; w: number; h: number }, pad = 0) =>
  p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;

export const rectContains = (outer: RectEntity, inner: RectEntity, tol = 1) =>
  inner.x >= outer.x - tol &&
  inner.y >= outer.y - tol &&
  inner.x + inner.w <= outer.x + outer.w + tol &&
  inner.y + inner.h <= outer.y + outer.h + tol;

/** Plocha průniku dvou obdélníků (mm²). */
export function rectOverlapArea(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Normalizace obdélníku tak, aby w,h > 0. */
export function normRect<T extends { x: number; y: number; w: number; h: number }>(r: T): T {
  let { x, y, w, h } = r;
  if (w < 0) {
    x += w;
    w = -w;
  }
  if (h < 0) {
    y += h;
    h = -h;
  }
  return { ...r, x, y, w, h };
}

/* ---------------------------------------------------------------- polygony */

export function pointInPolygon(p: Vec, poly: Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function segmentsIntersect(p1: Vec, p2: Vec, q1: Vec, q2: Vec): boolean {
  const d1 = cross(sub(q2, q1), sub(p1, q1));
  const d2 = cross(sub(q2, q1), sub(p2, q1));
  const d3 = cross(sub(p2, p1), sub(q1, p1));
  const d4 = cross(sub(p2, p1), sub(q2, p1));
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Průnik dvou (i nekonvexních) polygonů – stačí pro kontrolu kolizí. */
export function polygonsOverlap(a: Vec[], b: Vec[]): boolean {
  if (a.some((p) => pointInPolygon(p, b)) || b.some((p) => pointInPolygon(p, a))) return true;
  for (let i = 0; i < a.length; i++) {
    const a1 = a[i];
    const a2 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      if (segmentsIntersect(a1, a2, b[j], b[(j + 1) % b.length])) return true;
    }
  }
  return false;
}

/** Kruhová výseč jako polygon (pro kolize otevírání). Úhly v radiánech. */
export function sectorPolygon(center: Vec, radius: number, from: number, to: number, steps = 16): Vec[] {
  const pts: Vec[] = [center];
  for (let i = 0; i <= steps; i++) {
    const t = from + ((to - from) * i) / steps;
    pts.push({ x: center.x + Math.cos(t) * radius, y: center.y + Math.sin(t) * radius });
  }
  return pts;
}

/* ---------------------------------------------------------------- bounding box */

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function entitiesBox(entities: Entity[], extra: Vec[] = []): Box | null {
  let b: Box | null = null;
  const grow = (p: Vec) => {
    if (!b) b = { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y };
    else {
      b.minX = Math.min(b.minX, p.x);
      b.minY = Math.min(b.minY, p.y);
      b.maxX = Math.max(b.maxX, p.x);
      b.maxY = Math.max(b.maxY, p.y);
    }
  };
  for (const e of entities) {
    if (e.type === 'line') {
      grow(e.a);
      grow(e.b);
    } else rectCorners(e).forEach(grow);
  }
  extra.forEach(grow);
  return b;
}

/** Všechny "uchopitelné" body entity (pro přichytávání). */
export function entityPoints(e: Entity): Vec[] {
  if (e.type === 'line') return [e.a, e.b, lerp(e.a, e.b, 0.5)];
  const c = rectCorners(e);
  const mids = [lerp(c[0], c[1], 0.5), lerp(c[1], c[2], 0.5), lerp(c[2], c[3], 0.5), lerp(c[3], c[0], 0.5)];
  const splits: Vec[] = [];
  for (const sx of e.splitsX) splits.push({ x: e.x + sx, y: e.y }, { x: e.x + sx, y: e.y + e.h });
  for (const sy of e.splitsY) splits.push({ x: e.x, y: e.y + sy }, { x: e.x + e.w, y: e.y + sy });
  return [...c, ...mids, ...splits];
}

/** Rozdělení sloupců obdélníku podle svislých příček → hranice [0, s1, s2, …, w]. */
export const columnBounds = (r: RectEntity): number[] => [0, ...[...r.splitsX].sort((a, b) => a - b), r.w];
export const rowBounds = (r: RectEntity): number[] => [0, ...[...r.splitsY].sort((a, b) => a - b), r.h];

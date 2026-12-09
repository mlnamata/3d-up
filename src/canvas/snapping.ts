import type { Entity, Vec } from '../types';
import { dist, entityPoints, len, sub } from '../lib/geometry';
import { edgeName, entityName, entitySegments } from './entityNames';

export const GRID_STEPS = [5, 10, 50, 100, 500, 1000, 5000];

/** Krok mřížky (mm) podle měřítka – drobná mřížka nikdy hustší než ~12 px. */
export function gridStep(scale: number): number {
  for (const s of GRID_STEPS) if (s * scale >= 12) return s;
  return GRID_STEPS[GRID_STEPS.length - 1];
}

/** Na co se bod přichytil – kvůli zvýraznění hrany a popisku „na které stěně jsem“. */
export interface SnapHit {
  id: string;
  /** úsečky ke zvýraznění */
  segs: [Vec, Vec][];
  name: string;
}

export interface SnapResult {
  p: Vec;
  kind: 'point' | 'edge' | 'align' | 'grid' | 'none';
  hit?: SnapHit;
  /** vodicí čáry zarovnání: od bodu, se kterým jsem v jedné řadě, k přichycenému bodu */
  guides?: [Vec, Vec][];
}

export interface SnapOptions {
  grid: boolean;
  points: boolean;
  step: number;
  /** tolerance v mm (přepočtená z px) */
  tol: number;
  exclude?: Set<string>;
  extraPoints?: Vec[];
  /** přichytávat i kamkoli na hranu jiného prvku (výchozí: když jsou zapnuté body) */
  edges?: boolean;
}

/** Nejbližší bod úsečky a–b k bodu p (t = poloha 0…1). */
export function closestOnSegment(p: Vec, a: Vec, b: Vec): { q: Vec; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  const t = L2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
  return { q: { x: a.x + dx * t, y: a.y + dy * t }, t };
}

/** Průsečík přímky s→d s úsečkou a–b (null, když jsou rovnoběžné nebo je průsečík mimo úsečku). */
export function intersectWithSegment(s: Vec, d: Vec, a: Vec, b: Vec, slack = 0.5): Vec | null {
  const r = sub(d, s);
  const q = sub(b, a);
  const den = r.x * q.y - r.y * q.x;
  if (Math.abs(den) < 1e-9) return null;
  const w = sub(a, s);
  const u = (w.x * r.y - w.y * r.x) / den; // poloha na a–b
  const L = len(q);
  if (u * L < -slack || u * L > L + slack) return null;
  return { x: a.x + q.x * u, y: a.y + q.y * u };
}

const hitFor = (e: Entity, all: Entity[], at: Vec, edge?: number): SnapHit => {
  const segs = entitySegments(e);
  if (edge !== undefined) return { id: e.id, segs: [segs[edge]], name: edgeName(e, edge, all) };
  const on = segs.map((sg, i) => [sg, i] as const).filter(([[a, b]]) => dist(closestOnSegment(at, a, b).q, at) < 0.5);
  return { id: e.id, segs: on.map(([sg]) => sg), name: on.length === 1 ? edgeName(e, on[0][1], all) : entityName(e, all) };
};

export function snapPoint(p: Vec, entities: Entity[], o: SnapOptions): SnapResult {
  if (o.points) {
    let best: Vec | null = null;
    let bestE: Entity | null = null;
    let bestD = o.tol;
    for (const e of entities) {
      if (o.exclude?.has(e.id)) continue;
      for (const q of entityPoints(e)) {
        const d = dist(p, q);
        if (d < bestD) {
          bestD = d;
          best = q;
          bestE = e;
        }
      }
    }
    for (const q of o.extraPoints ?? []) {
      const d = dist(p, q);
      if (d < bestD) {
        bestD = d;
        best = q;
        bestE = null;
      }
    }
    if (best) return { p: { ...(best as Vec) }, kind: 'point', hit: bestE ? hitFor(bestE, entities, best) : undefined };
  }
  if (o.edges ?? o.points) {
    const e = nearestEdge(p, entities, o.tol, o.exclude);
    if (e) return { p: e.q, kind: 'edge', hit: hitFor(e.e, entities, e.q, e.edge) };
  }
  if (o.points) {
    const al = alignSnap(p, alignPoints(entities, o.exclude, o.extraPoints), o.tol);
    if (al) {
      // nezarovnanou osu dorovnat na mřížku
      const g = (v: number) => (o.grid ? Math.round(v / o.step) * o.step : v);
      const q = { x: al.ax ? al.p.x : g(p.x), y: al.ay ? al.p.y : g(p.y) };
      return { p: q, kind: 'align', guides: al.guides.map(([from]) => [from, q] as [Vec, Vec]) };
    }
  }
  if (o.grid) return { p: { x: Math.round(p.x / o.step) * o.step, y: Math.round(p.y / o.step) * o.step }, kind: 'grid' };
  return { p, kind: 'none' };
}

/** Body, ke kterým se dá zarovnat: konce čar a rohy obdélníků. */
export function alignPoints(entities: Entity[], exclude?: Set<string>, extra: Vec[] = []): Vec[] {
  const out: Vec[] = [...extra];
  for (const e of entities) {
    if (exclude?.has(e.id)) continue;
    if (e.type === 'line') out.push(e.a, e.b);
    else out.push({ x: e.x, y: e.y }, { x: e.x + e.w, y: e.y }, { x: e.x + e.w, y: e.y + e.h }, { x: e.x, y: e.y + e.h });
  }
  return out;
}

/**
 * Zarovnání: bod p se přichytí na svislici / vodorovnici jiného bodu (jsem s ním „v jedné řadě“).
 * S `ray` (start + jednotkový směr) se hledá průsečík paprsku s těmito vodicími čarami.
 */
export function alignSnap(
  p: Vec,
  pts: Vec[],
  tol: number,
  ray?: { start: Vec; u: Vec },
): { p: Vec; ax: boolean; ay: boolean; guides: [Vec, Vec][] } | null {
  const far = (q: Vec) => dist(q, p) > tol; // bod přímo pod kurzorem řeší přichycení k bodu
  if (ray) {
    let best: { r: Vec; q: Vec; d: number } | null = null;
    for (const q of pts) {
      if (!far(q) || dist(q, ray.start) < 0.5) continue;
      for (const axis of ['x', 'y'] as const) {
        const ux = axis === 'x' ? ray.u.x : ray.u.y;
        if (Math.abs(ux) < 1e-6) continue;
        const t = ((axis === 'x' ? q.x - ray.start.x : q.y - ray.start.y)) / ux;
        if (t <= 0.5) continue;
        const r = { x: ray.start.x + ray.u.x * t, y: ray.start.y + ray.u.y * t };
        const d = dist(r, p);
        if (d < tol && (!best || d < best.d - 1e-6 || (Math.abs(d - best.d) < 1e-6 && dist(q, r) < dist(best.q, best.r)))) best = { r, q, d };
      }
    }
    return best ? { p: best.r, ax: true, ay: true, guides: [[best.q, best.r]] } : null;
  }
  let bx: Vec | null = null;
  let by: Vec | null = null;
  for (const q of pts) {
    if (!far(q)) continue;
    const dx = Math.abs(q.x - p.x);
    const dy = Math.abs(q.y - p.y);
    if (dx < tol && (!bx || dx < Math.abs(bx.x - p.x) - 1e-6 || (Math.abs(dx - Math.abs(bx.x - p.x)) < 1e-6 && dist(q, p) < dist(bx, p)))) bx = q;
    if (dy < tol && (!by || dy < Math.abs(by.y - p.y) - 1e-6 || (Math.abs(dy - Math.abs(by.y - p.y)) < 1e-6 && dist(q, p) < dist(by, p)))) by = q;
  }
  if (!bx && !by) return null;
  const r = { x: bx ? bx.x : p.x, y: by ? by.y : p.y };
  const guides: [Vec, Vec][] = [];
  if (bx) guides.push([bx, r]);
  if (by) guides.push([by, r]);
  return { p: r, ax: !!bx, ay: !!by, guides };
}

/** Nejbližší hrana jiného prvku v toleranci. */
export function nearestEdge(p: Vec, entities: Entity[], tol: number, exclude?: Set<string>) {
  let best: { e: Entity; edge: number; q: Vec; d: number } | null = null;
  for (const e of entities) {
    if (exclude?.has(e.id)) continue;
    entitySegments(e).forEach(([a, b], i) => {
      const { q } = closestOnSegment(p, a, b);
      const d = dist(p, q);
      if (d < tol && (!best || d < best.d)) best = { e, edge: i, q, d };
    });
  }
  return best as { e: Entity; edge: number; q: Vec; d: number } | null;
}

/** Hit pro hranu – pro přichycení průsečíkem (ortho paprsek × hrana). */
export const edgeHit = (e: Entity, edge: number, all: Entity[]): SnapHit => hitFor(e, all, { x: 0, y: 0 }, edge);

/**
 * Ortho – narovnání směru na násobky 45° (0°/45°/90°…).
 * Délka se převezme z průmětu kurzoru do zvoleného směru, volitelně zaokrouhlená na krok mřížky.
 */
export function orthoConstrain(start: Vec, p: Vec, roundTo = 0, stepDeg = 45): Vec {
  const d = sub(p, start);
  const L = len(d);
  if (L < 1e-6) return p;
  const ang = Math.atan2(d.y, d.x);
  const st = (Math.max(1, stepDeg) * Math.PI) / 180;
  const snapped = Math.round(ang / st) * st;
  const ux = Math.cos(snapped);
  const uy = Math.sin(snapped);
  let proj = d.x * ux + d.y * uy;
  if (roundTo > 0) proj = Math.round(proj / roundTo) * roundTo;
  return { x: start.x + ux * proj, y: start.y + uy * proj };
}

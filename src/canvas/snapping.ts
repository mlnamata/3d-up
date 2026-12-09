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
  kind: 'point' | 'edge' | 'grid' | 'none';
  hit?: SnapHit;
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
  if (o.grid) return { p: { x: Math.round(p.x / o.step) * o.step, y: Math.round(p.y / o.step) * o.step }, kind: 'grid' };
  return { p, kind: 'none' };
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

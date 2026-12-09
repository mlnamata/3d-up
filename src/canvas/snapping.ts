import type { Entity, Vec } from '../types';
import { dist, entityPoints, len, sub } from '../lib/geometry';

export const GRID_STEPS = [5, 10, 50, 100, 500, 1000, 5000];

/** Krok mřížky (mm) podle měřítka – drobná mřížka nikdy hustší než ~12 px. */
export function gridStep(scale: number): number {
  for (const s of GRID_STEPS) if (s * scale >= 12) return s;
  return GRID_STEPS[GRID_STEPS.length - 1];
}

export interface SnapResult {
  p: Vec;
  kind: 'point' | 'grid' | 'none';
}

export interface SnapOptions {
  grid: boolean;
  points: boolean;
  step: number;
  /** tolerance v mm (přepočtená z px) */
  tol: number;
  exclude?: Set<string>;
  extraPoints?: Vec[];
}

export function snapPoint(p: Vec, entities: Entity[], o: SnapOptions): SnapResult {
  if (o.points) {
    let best: Vec | null = null;
    let bestD = o.tol;
    const consider = (q: Vec) => {
      const d = dist(p, q);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    };
    for (const e of entities) {
      if (o.exclude?.has(e.id)) continue;
      entityPoints(e).forEach(consider);
    }
    o.extraPoints?.forEach(consider);
    if (best) return { p: { ...(best as Vec) }, kind: 'point' };
  }
  if (o.grid) return { p: { x: Math.round(p.x / o.step) * o.step, y: Math.round(p.y / o.step) * o.step }, kind: 'grid' };
  return { p, kind: 'none' };
}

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

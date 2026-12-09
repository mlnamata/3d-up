import type { Drawing, Entity, LineEntity, Pin, RectEntity, Vec } from '../types';
import { closestOnSegment, dist, pointInRect, rectCorners, rectEdges } from '../lib/geometry';

export type Hit =
  | { kind: 'line'; entity: LineEntity; d: number }
  | { kind: 'rect-edge'; entity: RectEntity; edge: 0 | 1 | 2 | 3; d: number }
  | { kind: 'rect-split'; entity: RectEntity; axis: 'x' | 'y'; index: number; d: number }
  | { kind: 'rect-inside'; entity: RectEntity; d: number }
  | { kind: 'pin'; pin: Pin; d: number };

export const selectable = (d: Drawing, e: Entity) => d.layers[e.layer].visible && !d.layers[e.layer].locked;

/** Hit-test v pořadí priority: piny → čáry/hrany → příčky → vnitřek nejmenšího obdélníku. */
export function hitTest(p: Vec, d: Drawing, tol: number, opts: { pins?: boolean; inside?: boolean } = {}): Hit | null {
  if (opts.pins !== false) {
    let best: Hit | null = null;
    for (const pin of d.pins) {
      const dd = dist(p, pin.at);
      if (dd < tol * 1.4 && (!best || dd < best.d)) best = { kind: 'pin', pin, d: dd };
    }
    if (best) return best;
  }
  let best: Hit | null = null;
  // při shodě (stejná vzdálenost / plocha) vyhraje prvek před nikou – skříň vyplňující niku jde vybrat klepnutím
  const ents = d.entities.filter((e) => selectable(d, e)).sort((a, b) => Number(a.type === 'rect' && a.kind === 'niche') - Number(b.type === 'rect' && b.kind === 'niche'));
  for (const e of ents) {
    if (e.type === 'line') {
      const c = closestOnSegment(p, e.a, e.b);
      // tlustá stěna se dá chytit kdekoli v její tloušťce
      const half = e.kind === 'wall' && e.thickness ? e.thickness / 2 : 0;
      const d = Math.max(0, c.d - half);
      if (d < tol && (!best || d < best.d)) best = { kind: 'line', entity: e, d };
    } else {
      rectEdges(e).forEach(([a, b], i) => {
        const c = closestOnSegment(p, a, b);
        if (c.d < tol && (!best || c.d < best.d)) best = { kind: 'rect-edge', entity: e, edge: i as 0 | 1 | 2 | 3, d: c.d };
      });
    }
  }
  if (best) return best;
  for (const e of ents) {
    if (e.type !== 'rect' || !pointInRect(p, e)) continue;
    e.splitsX.forEach((sx, i) => {
      const d0 = Math.abs(p.x - (e.x + sx));
      if (d0 < tol && (!best || d0 < best.d)) best = { kind: 'rect-split', entity: e, axis: 'x', index: i, d: d0 };
    });
    e.splitsY.forEach((sy, i) => {
      const d0 = Math.abs(p.y - (e.y + sy));
      if (d0 < tol && (!best || d0 < best.d)) best = { kind: 'rect-split', entity: e, axis: 'y', index: i, d: d0 };
    });
  }
  if (best || opts.inside === false) return best;
  let smallest: RectEntity | null = null;
  for (const e of ents)
    if (e.type === 'rect' && pointInRect(p, e) && (!smallest || e.w * e.h < smallest.w * smallest.h)) smallest = e;
  return smallest ? { kind: 'rect-inside', entity: smallest, d: 0 } : null;
}

export type Handle = { kind: 'end'; end: 'a' | 'b' } | { kind: 'corner'; index: 0 | 1 | 2 | 3 };

export function hitHandle(p: Vec, e: Entity, tol: number): Handle | null {
  if (e.type === 'line') {
    if (dist(p, e.a) < tol) return { kind: 'end', end: 'a' };
    if (dist(p, e.b) < tol) return { kind: 'end', end: 'b' };
    return null;
  }
  const c = rectCorners(e);
  for (let i = 0; i < 4; i++) if (dist(p, c[i]) < tol) return { kind: 'corner', index: i as 0 | 1 | 2 | 3 };
  return null;
}

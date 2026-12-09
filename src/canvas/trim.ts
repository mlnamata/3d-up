import type { Entity, LineEntity, Vec } from '../types';
import { rectEdges } from '../lib/geometry';
import { uid } from '../lib/id';

/**
 * Guma po úsecích: čára se smaže jen mezi nejbližšími spoji s jinými čarami / hranami,
 * ne celá. Bez spojů se smaže celá.
 */

const EPS = 0.5; // mm

/** Parametry t (0…1) na úsečce a–b, kde ji kříží nebo se jí dotýká jiná úsečka. */
function cutsOn(a: Vec, b: Vec, segs: [Vec, Vec][]): number[] {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const L = Math.hypot(r.x, r.y);
  if (L < EPS) return [];
  const out: number[] = [];
  for (const [c, d] of segs) {
    const s = { x: d.x - c.x, y: d.y - c.y };
    const den = r.x * s.y - r.y * s.x;
    const w = { x: c.x - a.x, y: c.y - a.y };
    if (Math.abs(den) < 1e-9) {
      // rovnoběžné: na čáře leží jen koncové body té druhé (navazující úsek v řadě)
      for (const p of [c, d]) {
        const cross = (p.x - a.x) * r.y - (p.y - a.y) * r.x;
        if (Math.abs(cross) / L > EPS) continue;
        out.push(((p.x - a.x) * r.x + (p.y - a.y) * r.y) / (L * L));
      }
      continue;
    }
    const t = (w.x * s.y - w.y * s.x) / den;
    const u = (w.x * r.y - w.y * r.x) / den;
    const sl = Math.hypot(s.x, s.y);
    if (u * sl < -EPS || u * sl > sl + EPS) continue;
    out.push(t);
  }
  return out.filter((t) => t * L > EPS && t * L < L - EPS);
}

const segsOf = (e: Entity): [Vec, Vec][] => (e.type === 'line' ? [[e.a, e.b]] : rectEdges(e));

/**
 * Smaže z čáry `line` úsek, na který se klepnulo v bodě `p`.
 * Vrací nové entity místo čáry (0, 1 nebo 2 kusy).
 */
export function trimLine(line: LineEntity, p: Vec, others: Entity[]): LineEntity[] {
  const segs = others.filter((o) => o.id !== line.id).flatMap(segsOf);
  const cuts = cutsOn(line.a, line.b, segs)
    .sort((x, y) => x - y)
    .filter((t, i, arr) => i === 0 || t - arr[i - 1] > 1e-9);
  if (!cuts.length) return [];
  const r = { x: line.b.x - line.a.x, y: line.b.y - line.a.y };
  const L2 = r.x * r.x + r.y * r.y;
  const tp = Math.max(0, Math.min(1, ((p.x - line.a.x) * r.x + (p.y - line.a.y) * r.y) / L2));
  const bounds = [0, ...cuts, 1];
  let i = 0;
  while (i < bounds.length - 2 && tp > bounds[i + 1]) i++;
  const q = (v: number) => Math.round(v * 100) / 100;
  const at = (t: number) => ({ x: q(line.a.x + r.x * t), y: q(line.a.y + r.y * t) });
  const pieces: LineEntity[] = [];
  if (bounds[i] > 0) pieces.push({ ...line, b: at(bounds[i]), dim: undefined });
  if (bounds[i + 1] < 1) pieces.push({ ...line, id: pieces.length ? uid('l_') : line.id, a: at(bounds[i + 1]), dim: undefined });
  return pieces;
}

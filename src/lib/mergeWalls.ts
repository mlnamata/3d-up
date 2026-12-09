import type { Entity, LineEntity, RectEntity, Vec } from '../types';

/**
 * Spojování stěn a příček, které leží v jedné řadě, do jedné dlouhé.
 * Čáry: stejný druh a vrstva, na jedné přímce a dotýkají se / překrývají.
 * Obdélníky (stěna / plocha): stejná výška a y (nebo šířka a x) a dotýkají se.
 */

const TOL = 1; // mm

/** trámy se nespojují – jsou to samostatné kusy dřeva */
const mergeableLine = (e: Entity): e is LineEntity => e.type === 'line' && e.kind !== 'beam';
const mergeableRect = (e: Entity): e is RectEntity => e.type === 'rect' && e.kind === 'wall';

const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y;
const cross = (a: Vec, b: Vec) => a.x * b.y - a.y * b.x;

/** Spojí dvě čáry, pokud leží v řadě; jinak null. Výsledek má id a směr čáry `a`. */
export function mergeTwoLines(a: LineEntity, b: LineEntity): LineEntity | null {
  if (a.kind !== b.kind || a.layer !== b.layer || (a.thickness ?? 0) !== (b.thickness ?? 0)) return null;
  const d = { x: a.b.x - a.a.x, y: a.b.y - a.a.y };
  const L = Math.hypot(d.x, d.y);
  if (L < TOL) return null;
  const u = { x: d.x / L, y: d.y / L };
  const rel = (p: Vec) => ({ x: p.x - a.a.x, y: p.y - a.a.y });
  if (Math.abs(cross(u, rel(b.a))) > TOL || Math.abs(cross(u, rel(b.b))) > TOL) return null;
  const tb = [dot(u, rel(b.a)), dot(u, rel(b.b))].sort((x, y) => x - y);
  if (tb[0] > L + TOL || tb[1] < -TOL) return null; // mezera mezi nimi
  const t0 = Math.min(0, tb[0]);
  const t1 = Math.max(L, tb[1]);
  const at = (t: number) => ({ x: a.a.x + u.x * t, y: a.a.y + u.y * t });
  const bothMeasured = a.dim && b.dim;
  return {
    ...a,
    a: at(t0),
    b: at(t1),
    dim: bothMeasured ? { ...a.dim!, locked: false, at: Date.now() } : undefined,
    label: a.label || b.label,
  };
}

/** Spojí dva obdélníky stěn vedle sebe (nebo nad sebou); jinak null. */
export function mergeTwoRects(a: RectEntity, b: RectEntity): RectEntity | null {
  if (a.kind !== b.kind || a.layer !== b.layer) return null;
  const near = (x: number, y: number) => Math.abs(x - y) <= TOL;
  const touchX = near(a.x + a.w, b.x) || near(b.x + b.w, a.x) || (a.x < b.x + b.w && b.x < a.x + a.w);
  const touchY = near(a.y + a.h, b.y) || near(b.y + b.h, a.y) || (a.y < b.y + b.h && b.y < a.y + a.h);
  if (near(a.y, b.y) && near(a.h, b.h) && touchX) {
    const x = Math.min(a.x, b.x);
    const w = Math.max(a.x + a.w, b.x + b.w) - x;
    // příčky (dělení) zůstanou na svých místech
    const splitsX = [...new Set([...a.splitsX.map((s) => s + a.x - x), ...b.splitsX.map((s) => s + b.x - x)])].sort((p, q) => p - q);
    return { ...a, x, w, splitsX, dimW: undefined, label: a.label || b.label };
  }
  if (near(a.x, b.x) && near(a.w, b.w) && touchY) {
    const y = Math.min(a.y, b.y);
    const h = Math.max(a.y + a.h, b.y + b.h) - y;
    const splitsY = [...new Set([...a.splitsY.map((s) => s + a.y - y), ...b.splitsY.map((s) => s + b.y - y)])].sort((p, q) => p - q);
    return { ...a, y, h, splitsY, dimH: undefined, label: a.label || b.label };
  }
  return null;
}

const mergeTwo = (a: Entity, b: Entity): Entity | null =>
  mergeableLine(a) && mergeableLine(b) ? mergeTwoLines(a, b) : mergeableRect(a) && mergeableRect(b) ? mergeTwoRects(a, b) : null;

export const canMerge = (e: Entity) => mergeableLine(e) || mergeableRect(e);

/**
 * Spojí prvek `id` se vším, co s ním leží v řadě (i řetězově).
 * `keep` – id, která se mají zachovat (např. stěny s podprojektem); jinak přežije `id`.
 */
export function mergeInRow(entities: Entity[], id: string, keep: Set<string> = new Set()): { entities: Entity[]; merged: number } {
  let cur = entities.find((e) => e.id === id);
  if (!cur || !canMerge(cur)) return { entities, merged: 0 };
  let rest = entities.filter((e) => e.id !== id);
  let merged = 0;
  for (let again = true; again; ) {
    again = false;
    for (const o of rest) {
      if (o.id === cur.id) continue;
      // nespojovat dvě stěny, na které obě navazuje podprojekt
      if (keep.has(o.id) && keep.has(cur.id)) continue;
      const m = mergeTwo(cur, o);
      if (!m) continue;
      cur = keep.has(o.id) ? { ...m, id: o.id } : m;
      rest = rest.filter((x) => x.id !== o.id);
      merged++;
      again = true;
      break;
    }
  }
  if (!merged) return { entities, merged: 0 };
  // přeživší zůstane na místě původního prvku v pořadí kreslení
  const idx = entities.findIndex((e) => e.id === id);
  const out = [...rest];
  out.splice(Math.min(idx, out.length), 0, cur);
  return { entities: out, merged };
}

/** Spojí všechny stěny v řadách v celém výkresu. */
export function mergeAllRows(entities: Entity[], keep: Set<string> = new Set()): { entities: Entity[]; merged: number } {
  let ents = entities;
  let total = 0;
  for (const e of entities) {
    if (!ents.some((x) => x.id === e.id)) continue;
    const r = mergeInRow(ents, e.id, keep);
    ents = r.entities;
    total += r.merged;
  }
  return { entities: ents, merged: total };
}

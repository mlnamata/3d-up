import type { Entity, LineEntity, Vec } from '../types';
import { dist, same } from '../lib/geometry';
import { dragLineEnd } from './constraints';

/**
 * Úhly v rozích – podklad pro úhloměr Techta TM 3.
 * Roh = dvě čáry se společným koncovým bodem (stěny v půdorysu, krokev a vaznice v řezu…).
 */

export interface Corner {
  /** konec vybrané čáry, který leží v rohu */
  pivotEnd: 'a' | 'b';
  pivot: Vec;
  /** sousední čára v rohu */
  other: LineEntity;
  /** vzdálený konec sousední čáry */
  otherFar: Vec;
}

const DEG = 180 / Math.PI;

/** Najde roh, ve kterém vybraná čára navazuje na jinou čáru (preferuje konec „b“ = konec kreslení). */
export function findCorner(entities: Entity[], lineId: string): Corner | null {
  const line = entities.find((e) => e.id === lineId);
  if (!line || line.type !== 'line') return null;
  for (const pivotEnd of ['a', 'b'] as const) {
    const pivot = line[pivotEnd];
    for (const e of entities) {
      if (e.type !== 'line' || e.id === lineId) continue;
      if (same(e.a, pivot)) return { pivotEnd, pivot, other: e, otherFar: e.b };
      if (same(e.b, pivot)) return { pivotEnd, pivot, other: e, otherFar: e.a };
    }
  }
  return null;
}

/** Úhel mezi dvěma paprsky z rohu, 0–180°. */
export function rayAngle(pivot: Vec, p: Vec, q: Vec): number {
  const a1 = Math.atan2(p.y - pivot.y, p.x - pivot.x);
  const a2 = Math.atan2(q.y - pivot.y, q.x - pivot.x);
  let d = Math.abs(a1 - a2) * DEG;
  if (d > 180) d = 360 - d;
  return d;
}

/** Aktuální úhel v rohu vybrané čáry (nebo null, když na nic nenavazuje). */
export function cornerAngle(entities: Entity[], lineId: string): number | null {
  const c = findCorner(entities, lineId);
  const line = entities.find((e) => e.id === lineId) as LineEntity | undefined;
  if (!c || !line) return null;
  const far = c.pivotEnd === 'a' ? line.b : line.a;
  return rayAngle(c.pivot, far, c.otherFar);
}

/**
 * Úhloměr měří úhel ramene 0–360°. Přiložený zevnitř rohu ukáže vnitřní úhel (např. 92°),
 * přiložený na vnější roh ukáže doplněk (např. 268°). Pro výkres potřebujeme úhel mezi stěnami 0–180°.
 */
export const normalizeCornerReading = (reading: number) => {
  const r = ((reading % 360) + 360) % 360;
  return r > 180 ? 360 - r : r;
};

/**
 * Pokos pro lišty / podlahové soklíky / obklady v rohu: nastavení pokosové pily (0° = kolmý řez).
 * 90° roh → 45°, 92° roh → 44°, 135° roh → 22,5°.
 */
export const mitreCut = (cornerDeg: number) => (180 - cornerDeg) / 2;

/**
 * Natočí vybranou čáru kolem rohu tak, aby úhel mezi ní a sousední čárou byl `angleDeg`.
 * Délka čáry zůstane, strana natočení (po / proti směru hodin) zůstane také – úprava je jen „dorovnání“
 * úhlu podle měření. Na vzdálený konec navázané čáry se posunou podle parametrických vazeb.
 */
export function setCornerAngle(entities: Entity[], lineId: string, angleDeg: number): Entity[] {
  const c = findCorner(entities, lineId);
  const line = entities.find((e) => e.id === lineId) as LineEntity | undefined;
  if (!c || !line) return entities;
  const farEnd = c.pivotEnd === 'a' ? 'b' : 'a';
  const far = line[farEnd];
  const L = dist(c.pivot, far);
  if (L < 1e-6) return entities;
  const base = Math.atan2(c.otherFar.y - c.pivot.y, c.otherFar.x - c.pivot.x);
  const cur = Math.atan2(far.y - c.pivot.y, far.x - c.pivot.x);
  // strana: znaménko vektorového součinu (sousední → vybraná)
  const side = Math.sin(cur - base) >= 0 ? 1 : -1;
  const t = base + side * (Math.max(0, Math.min(180, angleDeg)) / DEG);
  const to = { x: c.pivot.x + L * Math.cos(t), y: c.pivot.y + L * Math.sin(t) };
  return dragLineEnd(entities, lineId, farEnd, to);
}

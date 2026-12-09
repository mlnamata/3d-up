import type { Dim, Entity, LineEntity, RectEntity, Vec } from '../types';
import { add, dist, dot, lerp, mul, norm, same, sub } from '../lib/geometry';
import { uid } from '../lib/id';

/**
 * Parametrické vazby výkresu.
 *
 * Body čar, které se dotýkají (shodné souřadnice v toleranci), tvoří uzly.
 * Když se uzel posune, posunou se konce všech čar v uzlu:
 *  - nezamčená čára se natáhne / zkrátí podél své osy; kolmá složka posunu ji posune celou
 *    (zachová úhel) a šíří se dál z jejího druhého konce,
 *  - čára se ZAMČENOU kótou se posune celá (zachová délku) a posun se šíří dál z jejího druhého konce.
 */
export function propagateMove(entities: Entity[], seeds: { from: Vec; delta: Vec }[], visited: Set<string>): Entity[] {
  const orig = new Map(entities.map((e) => [e.id, e] as const));
  const result = new Map(orig);
  const queue = [...seeds];
  let guard = 0;
  while (queue.length && guard++ < 5000) {
    const { from, delta } = queue.shift()!;
    for (const e of orig.values()) {
      if (e.type !== 'line') continue;
      for (const end of ['a', 'b'] as const) {
        const key = `${e.id}:${end}`;
        if (visited.has(key) || !same(e[end], from)) continue;
        visited.add(key);
        const cur = result.get(e.id) as LineEntity;
        const other = end === 'a' ? 'b' : 'a';
        const okey = `${e.id}:${other}`;
        // zamčená čára se posune celá; jinak se natáhne podél své osy a kolmou
        // složku posunu přenese i na druhý konec – stěny tak drží svůj úhel
        // (obdélník místnosti zůstane obdélníkem)
        const u = norm(sub(e.b, e.a));
        const along = mul(u, dot(delta, u));
        const carry = e.dim?.locked ? delta : sub(delta, along);
        if (!visited.has(okey) && Math.hypot(carry.x, carry.y) > 1e-6) {
          visited.add(okey);
          queue.push({ from: e[other], delta: carry });
          result.set(e.id, { ...cur, [end]: add(e[end], delta), [other]: add(e[other], carry) });
        } else {
          result.set(e.id, { ...cur, [end]: add(e[end], delta) });
        }
      }
    }
  }
  return entities.map((e) => result.get(e.id)!);
}

/** Nastavení délky čáry z kóty. `anchor` = konec, který zůstane na místě. */
export function setLineLength(entities: Entity[], id: string, value: number, anchor: 'a' | 'b', dim: Dim): Entity[] {
  const line = entities.find((e) => e.id === id) as LineEntity | undefined;
  if (!line || value <= 0) return entities;
  const fixed = line[anchor];
  const moving: 'a' | 'b' = anchor === 'a' ? 'b' : 'a';
  const dir = norm(sub(line[moving], fixed));
  const target = add(fixed, mul(dir, value));
  const delta = sub(target, line[moving]);
  const updated: LineEntity = { ...line, [moving]: target, dim };
  const visited = new Set([`${id}:a`, `${id}:b`]);
  const next = entities.map((e) => (e.id === id ? updated : e));
  return propagateMove(next, [{ from: line[moving], delta }], visited);
}

/** Přesun koncového bodu čáry (tažení úchytu). Zamčená čára jen rotuje kolem druhého konce. */
export function dragLineEnd(entities: Entity[], id: string, end: 'a' | 'b', to: Vec): Entity[] {
  const line = entities.find((e) => e.id === id) as LineEntity | undefined;
  if (!line) return entities;
  const other = end === 'a' ? 'b' : 'a';
  let target = to;
  if (line.dim?.locked) {
    const L = dist(line.a, line.b);
    target = add(line[other], mul(norm(sub(to, line[other])), L));
  }
  const delta = sub(target, line[end]);
  const visited = new Set([`${id}:a`, `${id}:b`]);
  const next = entities.map((e) => (e.id === id ? { ...line, [end]: target } : e));
  return propagateMove(next, [{ from: line[end], delta }], visited);
}

/** Posun celé entity – připojené čáry se natáhnou (nebo posunou, jsou-li zamčené). */
export function moveEntity(entities: Entity[], id: string, delta: Vec, propagate = true): Entity[] {
  const e = entities.find((x) => x.id === id);
  if (!e) return entities;
  if (e.type === 'rect') return entities.map((x) => (x.id === id ? { ...e, x: e.x + delta.x, y: e.y + delta.y } : x));
  const moved: LineEntity = { ...e, a: add(e.a, delta), b: add(e.b, delta) };
  const next = entities.map((x) => (x.id === id ? moved : x));
  if (!propagate) return next;
  const visited = new Set([`${id}:a`, `${id}:b`]);
  return propagateMove(next, [{ from: e.a, delta }, { from: e.b, delta }], visited);
}

/** Změna rozměru obdélníku – příčky se přepočítají poměrně. */
export function setRectSize(
  r: RectEntity,
  patch: { w?: number; h?: number },
  anchorX: 'start' | 'end' = 'start',
  anchorY: 'start' | 'end' = 'start',
): RectEntity {
  const w = patch.w ?? r.w;
  const h = patch.h ?? r.h;
  const kx = w / r.w;
  const ky = h / r.h;
  return {
    ...r,
    x: anchorX === 'end' ? r.x + r.w - w : r.x,
    y: anchorY === 'end' ? r.y + r.h - h : r.y,
    w,
    h,
    splitsX: r.splitsX.map((s) => s * kx),
    splitsY: r.splitsY.map((s) => s * ky),
  };
}

/** Tažení rohu obdélníku – protilehlý roh zůstává. */
export function dragRectCorner(r: RectEntity, index: 0 | 1 | 2 | 3, to: Vec): RectEntity {
  const x1 = r.x;
  const y1 = r.y;
  const x2 = r.x + r.w;
  const y2 = r.y + r.h;
  const ox = index === 0 || index === 3 ? x2 : x1;
  const oy = index === 0 || index === 1 ? y2 : y1;
  let nx = Math.min(ox, to.x);
  let ny = Math.min(oy, to.y);
  let w = Math.max(1, Math.abs(to.x - ox));
  let h = Math.max(1, Math.abs(to.y - oy));
  if (r.dimW?.locked) {
    w = r.w;
    nx = r.x;
  }
  if (r.dimH?.locked) {
    h = r.h;
    ny = r.y;
  }
  return { ...setRectSize(r, { w, h }), x: nx, y: ny };
}

/** Chytré dělení čáry na N stejných dílů (vznikne N navazujících čar). */
export function divideLine(line: LineEntity, n: number): LineEntity[] {
  const out: LineEntity[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      ...line,
      id: i === 0 ? line.id : uid('l_'),
      a: lerp(line.a, line.b, i / n),
      b: lerp(line.a, line.b, (i + 1) / n),
      dim: line.dim ? { ...line.dim, locked: false } : undefined,
    });
  }
  return out;
}

/** Chytré dělení obdélníku na N stejných polí (police, šuplíky, sloupky…). */
export function divideRect(r: RectEntity, n: number, axis: 'x' | 'y', mode: 'replace' | 'add' = 'replace'): RectEntity {
  const total = axis === 'x' ? r.w : r.h;
  const splits = Array.from({ length: n - 1 }, (_, i) => (total * (i + 1)) / n);
  const cur = axis === 'x' ? r.splitsX : r.splitsY;
  const next = mode === 'add' ? [...cur, ...splits].sort((a, b) => a - b) : splits;
  const patch = axis === 'x' ? { splitsX: next } : { splitsY: next };
  const out = { ...r, ...patch };
  if (axis === 'x' && out.cabinet) out.cabinet = { ...out.cabinet, fronts: resizeFronts(out.cabinet.fronts, next.length + 1) };
  if (axis === 'y' && out.cabinet?.view === 'plan' && (out.cabinet.frontSide === 'left' || out.cabinet.frontSide === 'right'))
    out.cabinet = { ...out.cabinet, fronts: resizeFronts(out.cabinet.fronts, next.length + 1) };
  return out;
}

export function resizeFronts<T extends string>(fronts: T[], n: number): T[] {
  const last = (fronts[fronts.length - 1] ?? 'door-l') as T;
  return Array.from({ length: n }, (_, i) => fronts[i] ?? last);
}

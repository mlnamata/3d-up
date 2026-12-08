import type { Drawing, JoinerSettings, RectEntity, Vec } from '../types';
import type { Collision } from '../types/production';
import { columnBounds, polygonsOverlap, rad, rectCorners, rowBounds, sectorPolygon, closestOnSegment } from '../lib/geometry';
import { runnerLength } from '../data/materials';

export interface SwingShape {
  entityId: string;
  column: number;
  kind: 'door' | 'drawer';
  /** polygon obálky otevírání (světové souřadnice) */
  poly: Vec[];
  /** pro vykreslení oblouku */
  hinge?: Vec;
  radius?: number;
  from?: number;
  to?: number;
}

/**
 * Obálky otevírání dvířek a výsuvů u skříní kreslených v PŮDORYSU.
 * Lokální soustava: osa u = podél čela, osa n = kolmo ven z čela.
 */
export function swingShapes(rect: RectEntity, s: JoinerSettings): SwingShape[] {
  const cab = rect.cabinet;
  if (!cab || cab.view !== 'plan') return [];
  const c = rectCorners(rect);
  // počátek čela, směr podél čela, normála ven
  let origin: Vec, u: Vec, n: Vec, bounds: number[], depth: number;
  switch (cab.frontSide) {
    case 'top':
      origin = c[0]; u = { x: 1, y: 0 }; n = { x: 0, y: -1 }; bounds = columnBounds(rect); depth = rect.h; break;
    case 'left':
      origin = c[0]; u = { x: 0, y: 1 }; n = { x: -1, y: 0 }; bounds = rowBounds(rect); depth = rect.w; break;
    case 'right':
      origin = c[1]; u = { x: 0, y: 1 }; n = { x: 1, y: 0 }; bounds = rowBounds(rect); depth = rect.w; break;
    default:
      origin = c[3]; u = { x: 1, y: 0 }; n = { x: 0, y: 1 }; bounds = columnBounds(rect); depth = rect.h;
  }
  const P = (a: number, b: number): Vec => ({ x: origin.x + u.x * a + n.x * b, y: origin.y + u.y * a + n.y * b });
  const angU = Math.atan2(u.y, u.x);
  const angN = Math.atan2(n.y, n.x);
  const open = rad(Math.min(180, Math.max(10, s.doorAngle)));
  const out: SwingShape[] = [];

  const door = (col: number, hingeAt: number, width: number, dir: 1 | -1) => {
    // dvířka leží podél čela od závěsu směrem dir; otevírají se ven o úhel `open`
    const hinge = P(hingeAt, 0);
    const closedAng = dir === 1 ? angU : angU + Math.PI;
    // otevření ven: rotace od zavřené polohy směrem k normále
    const towardsN = normalizeAngle(angN - closedAng) > 0 ? 1 : -1;
    const from = closedAng;
    const to = closedAng + towardsN * open;
    const r = width + s.handleDepth;
    out.push({ entityId: rect.id, column: col, kind: 'door', poly: sectorPolygon(hinge, r, from, to, 18), hinge, radius: width, from, to });
  };

  for (let i = 0; i < bounds.length - 1; i++) {
    const a = bounds[i];
    const b = bounds[i + 1];
    const w = b - a;
    const f = cab.fronts[i] ?? 'none';
    if (f === 'door-l') door(i, a, w, 1);
    else if (f === 'door-r') door(i, b, w, -1);
    else if (f === 'door-double') {
      door(i, a, w / 2, 1);
      door(i, b, w / 2, -1);
    } else if (f.startsWith('drawers-')) {
      const ext = runnerLength(depth) + s.handleDepth;
      out.push({ entityId: rect.id, column: i, kind: 'drawer', poly: [P(a + 2, 0), P(b - 2, 0), P(b - 2, ext), P(a + 2, ext)] });
    }
  }
  return out;
}

const normalizeAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Kontrola kolizí obálek otevírání s překážkami, stěnami a s jinými obálkami. */
export function detectCollisions(drawing: Drawing, s: JoinerSettings): Collision[] {
  const cabinets = drawing.entities.filter((e): e is RectEntity => e.type === 'rect' && e.kind === 'cabinet' && e.cabinet?.view === 'plan');
  if (!cabinets.length) return [];
  const shapes = cabinets.flatMap((r) => swingShapes(r, s));
  const obstacles = drawing.entities.filter(
    (e): e is RectEntity => e.type === 'rect' && (e.kind === 'obstacle' || (e.layer === 'install' && e.kind === 'generic')),
  );
  const walls = drawing.entities.filter((e) => e.type === 'line' && (e.kind === 'wall' || e.layer === 'existing'));
  const out: Collision[] = [];
  const label = (r: RectEntity | undefined) => r?.label || 'překážka';

  for (const sh of shapes) {
    const owner = cabinets.find((c) => c.id === sh.entityId)!;
    const what = `${owner.label || 'Skříň'} – sekce ${sh.column + 1} (${sh.kind === 'door' ? 'dvířka' : 'výsuv'})`;
    for (const o of obstacles) {
      if (polygonsOverlap(sh.poly, rectCorners(o)))
        out.push({ entityId: sh.entityId, column: sh.column, withId: o.id, message: `Kolize: ${what} narazí na „${label(o)}“.` });
    }
    for (const w of walls) {
      if (w.type !== 'line') continue;
      // stěna, která se dotýká přímo hrany skříně (skříň u zdi), kolizi netvoří – testujeme jen průnik s vnitřkem obálky
      const inner = shrink(sh.poly, 0.97);
      if (polygonsOverlap(inner, [w.a, w.b, w.b, w.a]) || inner.some((p) => closestOnSegment(p, w.a, w.b).d < 1))
        out.push({ entityId: sh.entityId, column: sh.column, withId: w.id, message: `Kolize: ${what} narazí na stěnu.` });
    }
  }
  for (let i = 0; i < shapes.length; i++)
    for (let j = i + 1; j < shapes.length; j++) {
      const a = shapes[i];
      const b = shapes[j];
      // čela jedné linky leží v jedné rovině a otevírají se od sebe – kolize hledáme jen mezi různými linkami (roh do L)
      if (a.entityId === b.entityId) continue;
      if (polygonsOverlap(shrink(a.poly, 0.95), shrink(b.poly, 0.95)))
        out.push({ entityId: a.entityId, column: a.column, withId: b.entityId, withColumn: b.column, message: `Kolize: otevírání sekce ${a.column + 1} se kříží s jinou skříní/sekcí ${b.column + 1}.` });
    }
  return dedupe(out);
}

/** Mírné zmenšení polygonu k těžišti – eliminuje falešné kolize na dotyku hran. */
function shrink(poly: Vec[], k: number): Vec[] {
  const cx = poly.reduce((s, p) => s + p.x, 0) / poly.length;
  const cy = poly.reduce((s, p) => s + p.y, 0) / poly.length;
  return poly.map((p) => ({ x: cx + (p.x - cx) * k, y: cy + (p.y - cy) * k }));
}

function dedupe(c: Collision[]) {
  const seen = new Set<string>();
  return c.filter((x) => {
    const k = `${x.entityId}|${x.column}|${x.withId}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

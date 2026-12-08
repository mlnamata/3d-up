import { describe, expect, it } from 'vitest';
import { optimizeCuts } from './cutting1d';
import { analyzeNiche } from './niche';
import { computeJoiner } from './joiner';
import { computeCarpenter, endCut } from './carpenter';
import { computeBuilder } from './builder';
import { detectCollisions } from './collisions';
import { priceBom } from './pricing';
import { TEMPLATES } from '../templates';
import { DEFAULT_PRICES, DEFAULT_SETTINGS, emptyDrawing, newProject } from '../data/defaults';
import { setLineLength } from '../canvas/constraints';
import type { Drawing, LineEntity, RectEntity } from '../types';

const tpl = (id: string, params: Record<string, number> = {}): Drawing => {
  const t = TEMPLATES.find((x) => x.id === id)!;
  const p = Object.fromEntries(t.params.map((x) => [x.key, params[x.key] ?? x.value]));
  return { ...emptyDrawing(), entities: t.build(p) };
};
const site = newProject('t', 'joiner').site;

describe('1D optimalizace pořezu', () => {
  it('rozvrhne kusy do obchodních délek s minimálním odpadem', () => {
    const pieces = [2900, 2900, 1900, 1900, 1000, 1000].map((length, i) => ({ key: String(i), name: 'x', length }));
    const plan = optimizeCuts(pieces, [4000, 5000, 6000], 4);
    // 2900+1000 = 3904 → 4000; 2 × (2900+1000) + (1900+1900+4=3804 → 4000)
    expect(plan.bars.length).toBe(3);
    expect(plan.totalStock).toBe(12000);
    expect(plan.oversize.length).toBe(0);
  });
  it('označí kusy delší než největší obchodní délka', () => {
    const plan = optimizeCuts([{ key: 'a', name: 'a', length: 7000 }], [4000, 6000], 4);
    expect(plan.oversize.length).toBe(1);
  });
});

describe('Měření ve 3 bodech', () => {
  it('bere nejmenší rozměr a dopočítá krycí lištu', () => {
    const a = analyzeNiche({ widths: [2004, 1998, 2010], heights: [2600, 2596, 2605], diag1: 3280, diag2: 3290 }, 5, 10);
    expect(a.minW).toBe(1998);
    expect(a.prodW).toBe(1988);
    expect(a.blendSide).toBe(Math.ceil((2010 - 1988) / 2 + 10));
    expect(a.prodH).toBe(2591);
    expect(a.complete).toBe(true);
  });
});

describe('Truhlář', () => {
  it('vestavěná skříň – boky, příčky, záda, hrany, kování', () => {
    const d = tpl('wardrobe');
    const r = computeJoiner(d, DEFAULT_SETTINGS.joiner, site, {});
    const sides = r.parts.find((p) => p.name === 'Bok')!;
    // nika 2600 bez 3bodového měření → výška 2600 − spára 5
    expect(sides.length).toBe(2595);
    expect(sides.qty).toBe(2);
    // řezný rozměr bok: šířka − 2 mm hrana na přední hraně
    expect(sides.cutWidth).toBe(598);
    expect(r.parts.some((p) => p.name === 'Příčka' && p.qty === 2)).toBe(true);
    expect(r.bom.some((l) => l.key === 'hinge' && l.qty > 0)).toBe(true);
    expect(r.bom.some((l) => l.key === 'runner' && l.qty === 3)).toBe(true);
    expect(r.weightKg).toBeGreaterThan(50);
  });
  it('kontrola kolizí – překážka v dráze výsuvu', () => {
    const d = tpl('kitchen-l');
    expect(detectCollisions(d, DEFAULT_SETTINGS.joiner)).toEqual([]);
    const lineA = d.entities.find((e) => e.type === 'rect' && e.label === 'Linka A') as RectEntity;
    d.entities.push({ id: 'obs', type: 'rect', x: lineA.x + 1300, y: lineA.y + lineA.h + 200, w: 300, h: 100, layer: 'install', kind: 'obstacle', splitsX: [], splitsY: [], label: 'Sloup' });
    expect(detectCollisions(d, DEFAULT_SETTINGS.joiner).length).toBeGreaterThan(0);
  });
});

describe('Tesař', () => {
  it('sedlová střecha – úhly řezů a délky krokví', () => {
    const d = tpl('gable-roof', { pitch: 40 });
    const r = computeCarpenter(d, DEFAULT_SETTINGS.carpenter);
    const rafter = r.parts.find((p) => p.name.startsWith('Krokev'))!;
    expect(rafter.angleB).toBeCloseTo(40, 0); // hřeben: svislý řez = sklon
    expect(rafter.angleA).toBeCloseTo(40, 0); // volný konec okapu – svislý řez
    const collar = r.parts.find((p) => p.name.startsWith('Kleština'))!;
    expect(collar.angleA).toBeCloseTo(50, 0); // řez podél krokve: 90 − 40
    expect(r.stockPlans.length).toBeGreaterThan(0);
    expect(r.bom.some((l) => l.key === 'bolt')).toBe(true);
  });
  it('endCut – konec na těle svislého prvku', () => {
    const post: LineEntity = { id: 'p', type: 'line', a: { x: 0, y: 0 }, b: { x: 0, y: 1000 }, layer: 'new', kind: 'beam' };
    const brace: LineEntity = { id: 'b', type: 'line', a: { x: 0, y: 500 }, b: { x: 500, y: 0 }, layer: 'new', kind: 'beam' };
    expect(endCut(brace, 'a', [post, brace]).angle).toBeCloseTo(45, 5);
  });
});

describe('Stavař', () => {
  it('SDK příčka – čistá plocha s odečtem dveří', () => {
    const d = tpl('sdk-wall', { w: 4000, h: 2500, door: 800 });
    const r = computeBuilder(d, DEFAULT_SETTINGS.builder, site);
    const a = r.areas[0];
    expect(a.grossM2).toBeCloseTo(10, 5);
    expect(a.openingsM2).toBeCloseTo((870 * 1980) / 1e6, 5);
    expect(r.weightKg).toBeGreaterThan(100);
    expect(r.bom.find((l) => l.key === 'sdk')).toBeTruthy();
  });
});

describe('Parametrické kóty', () => {
  it('zadání délky protáhne navazující čáru, zamčená se jen posune', () => {
    const l1: LineEntity = { id: 'l1', type: 'line', a: { x: 0, y: 0 }, b: { x: 1000, y: 0 }, layer: 'new', kind: 'generic' };
    const l2: LineEntity = { id: 'l2', type: 'line', a: { x: 1000, y: 0 }, b: { x: 1000, y: 1000 }, layer: 'new', kind: 'generic', dim: { locked: true, source: 'manual', at: 0 } };
    const l3: LineEntity = { id: 'l3', type: 'line', a: { x: 1000, y: 1000 }, b: { x: 0, y: 1000 }, layer: 'new', kind: 'generic' };
    const out = setLineLength([l1, l2, l3], 'l1', 1500, 'a', { locked: true, source: 'manual', at: 1 }) as LineEntity[];
    expect(out[0].b).toEqual({ x: 1500, y: 0 });
    expect(out[1].a).toEqual({ x: 1500, y: 0 });
    expect(out[1].b).toEqual({ x: 1500, y: 1000 }); // zamčená – posun celé čáry
    expect(out[2].a).toEqual({ x: 1500, y: 1000 }); // nezamčená – natažení
    expect(out[2].b).toEqual({ x: 0, y: 1000 });
  });
});

describe('Kalkulace', () => {
  it('ocení kusovník s přirážkou a DPH', () => {
    const s = priceBom([{ key: 'labor', name: 'Práce', qty: 10, unit: 'h', group: 'labor' }], DEFAULT_PRICES, 21);
    expect(s.priceNoVat).toBe(6500);
    expect(s.priceWithVat).toBeCloseTo(7865, 5);
  });
});

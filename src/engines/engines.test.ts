import { describe, expect, it } from 'vitest';
import { optimizeCuts } from './cutting1d';
import { analyzeNiche } from './niche';
import { computeJoiner } from './joiner';
import { computeCarpenter, endCut } from './carpenter';
import { detectCollisions } from './collisions';
import { priceBom } from './pricing';
import { TEMPLATES, buildTemplate, defaultValues, templateById, templateWarnings, visibleParams, type TemplateValues } from '../templates';
import { matchIntent, parseDims, dimsToValues } from '../templates/intent';
import { DEFAULT_PRICES, DEFAULT_SETTINGS, emptyDrawing, newProject } from '../data/defaults';
import { setLineLength } from '../canvas/constraints';
import { computeBuilder } from './builder';
import type { Drawing, LineEntity, RectEntity } from '../types';

const tpl = (id: string, params: TemplateValues = {}): Drawing => {
  const t = templateById(id)!;
  return { ...emptyDrawing(), entities: buildTemplate(t, { ...defaultValues(t), ...params }) };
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
    const d = tpl('kitchen');
    expect(detectCollisions(d, DEFAULT_SETTINGS.joiner)).toEqual([]);
    const lineA = d.entities.find((e) => e.type === 'rect' && e.label === 'Linka A') as RectEntity;
    d.entities.push({ id: 'obs', type: 'rect', x: lineA.x + 1300, y: lineA.y + lineA.h + 200, w: 300, h: 100, layer: 'install', kind: 'obstacle', splitsX: [], splitsY: [], label: 'Sloup' });
    expect(detectCollisions(d, DEFAULT_SETTINGS.joiner).length).toBeGreaterThan(0);
  });
});

describe('Tesař', () => {
  it('sedlová střecha – úhly řezů a délky krokví', () => {
    const d = tpl('roof', { pitch: 40 });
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
    const d = tpl('partition', { w: 4000, h: 2500, door: true, doorW: 800 });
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

  it('kóta stěny místnosti zachová pravé úhly sousedních stěn', () => {
    const L = (id: string, ax: number, ay: number, bx: number, by: number): LineEntity => ({ id, type: 'line', a: { x: ax, y: ay }, b: { x: bx, y: by }, layer: 'new', kind: 'wall' });
    const room = [L('t', 0, 0, 4000, 0), L('r', 4000, 0, 4000, 3000), L('b', 4000, 3000, 0, 3000), L('l', 0, 3000, 0, 0)];
    const out = setLineLength(room, 'r', 5000, 'a', { locked: true, source: 'manual', at: 1 }) as LineEntity[];
    expect(out[1].b).toEqual({ x: 4000, y: 5000 });
    expect(out[2].a).toEqual({ x: 4000, y: 5000 });
    expect(out[2].b).toEqual({ x: 0, y: 5000 }); // spodní stěna posunuta, ne zkosena
    expect(out[3].a).toEqual({ x: 0, y: 5000 }); // levá stěna natažena
    expect(out[3].b).toEqual({ x: 0, y: 0 });
    expect(out[0]).toEqual(room[0]);
  });
});

describe('Kalkulace', () => {
  it('ocení kusovník s přirážkou a DPH', () => {
    const s = priceBom([{ key: 'labor', name: 'Práce', qty: 10, unit: 'h', group: 'labor' }], DEFAULT_PRICES, 21);
    expect(s.priceNoVat).toBe(6500);
    expect(s.priceWithVat).toBeCloseTo(7865, 5);
  });
});

describe('Šablony, které se přizpůsobí', () => {
  it('rozměry z popisu zakázky v mm', () => {
    expect(parseDims('skříň 240 × 260')).toEqual([2400, 2600]);
    expect(parseDims('pergola 5 x 3,5 m')).toEqual([5000, 3500]);
    expect(parseDims('příčka 4000 mm, 265 cm')).toEqual([4000, 2650]);
  });
  it('popis najde šablonu i variantu (i se skloňováním a bez diakritiky)', () => {
    expect(matchIntent('šatní skříň do niky')[0].template.id).toBe('wardrobe');
    expect(matchIntent('knihovna do obyvaku')[0].preset?.id).toBe('knihovna');
    expect(matchIntent('kuchyne do L')[0].template.id).toBe('kitchen');
    expect(matchIntent('carport pro auto')[0].preset?.id).toBe('carport');
    expect(matchIntent('akustická příčka do ložnice')[0].preset?.id).toBe('akustika');
    expect(matchIntent('pultova strecha garaz')[0].template.id).toBe('roof');
    expect(matchIntent('obklad za linku')[0].preset?.id).toBe('zalinka');
  });
  it('otázky se zobrazí jen když dávají smysl', () => {
    const k = templateById('kitchen')!;
    const keys = (v: TemplateValues) => visibleParams(k, { ...defaultValues(k), ...v }).map((p) => p.key);
    expect(keys({ shape: 'I' })).not.toContain('b');
    expect(keys({ shape: 'L' })).toContain('b');
    expect(keys({ shape: 'L' })).not.toContain('c');
    expect(keys({ shape: 'U' })).toContain('c');
    const pr = templateById('partition')!;
    expect(visibleParams(pr, { ...defaultValues(pr), system: 'masonry' }).map((p) => p.key)).toContain('block');
    expect(visibleParams(pr, { ...defaultValues(pr), system: 'masonry' }).map((p) => p.key)).not.toContain('insulation');
  });
  it('kuchyně do U ze tří rozměrů – tři linky bez kolizí', () => {
    const t = templateById('kitchen')!;
    const v = dimsToValues(t, parseDims('kuchyň 3 m, 2,2 m, 2,2 m'));
    expect(v.shape).toBe('U');
    const d = tpl('kitchen', v);
    expect(d.entities.filter((e) => e.type === 'rect' && e.kind === 'cabinet').length).toBe(3);
    expect(detectCollisions(d, DEFAULT_SETTINGS.joiner)).toEqual([]);
  });
  it('zděná příčka počítá tvárnice, SDK desky', () => {
    const z = computeBuilder(tpl('partition', { system: 'masonry', block: 'ytong100' }), DEFAULT_SETTINGS.builder, site);
    expect(z.bom.some((l) => l.name.toLowerCase().includes('pórobeton'))).toBe(true);
    const s = computeBuilder(tpl('partition', { system: 'sdk' }), DEFAULT_SETTINGS.builder, site);
    expect(s.bom.find((l) => l.key === 'sdk')).toBeTruthy();
  });
  it('pultová střecha a terasa dají prvky do výpočtu tesaře', () => {
    const shed = computeCarpenter(tpl('roof', { type: 'shed', span: 3000, pitch: 8 }), DEFAULT_SETTINGS.carpenter);
    expect(shed.parts.some((p) => p.name.startsWith('Krokev'))).toBe(true);
    expect(shed.parts.some((p) => p.name.startsWith('Kleština'))).toBe(false);
    const deck = computeCarpenter(tpl('deck', { w: 4500, d: 3000, joist: 450 }), DEFAULT_SETTINGS.carpenter);
    expect(deck.parts.find((p) => p.name.startsWith('Trám'))?.qty).toBe(11);
  });
  it('kuchyně L i U bez kolizí v celém rozsahu rozměrů', () => {
    const bad: string[] = [];
    for (const shape of ['L', 'U'])
      for (let a = 1800; a <= 4800; a += 300)
        for (let b = 1500; b <= 4000; b += 250)
          for (const style of ['doors', 'mix', 'drawers']) {
            const d = tpl('kitchen', { shape, a, b, c: b, style });
            if (detectCollisions(d, DEFAULT_SETTINGS.joiner).length) bad.push(`${shape} a=${a} b=${b} ${style}`);
          }
    expect(bad).toEqual([]);
    // užší U se nedá postavit bez kolize – šablona to řekne
    const k = templateById('kitchen')!;
    expect(templateWarnings(k, { ...defaultValues(k), shape: 'U', a: 2000 })[0]).toMatch(/Ulička/);
    expect(templateWarnings(k, { ...defaultValues(k), shape: 'L', a: 2000 })).toEqual([]);
  });
  it('každá šablona a varianta se sestaví', () => {
    for (const t of TEMPLATES)
      for (const p of [undefined, ...t.presets]) expect(buildTemplate(t, defaultValues(t, p)).length, `${t.id}/${p?.id}`).toBeGreaterThan(0);
  });
});

describe('Stavař – stěny z půdorysu', () => {
  it('stěny nakreslené čarou se spočítají jako plochy a odečtou se dveře', () => {
    const wall = (id: string, ax: number, ay: number, bx: number, by: number, thickness: number): LineEntity => ({ id, type: 'line', layer: 'new', kind: 'wall', a: { x: ax, y: ay }, b: { x: bx, y: by }, thickness });
    const door: RectEntity = { id: 'd', type: 'rect', layer: 'new', kind: 'opening', x: 1000, y: -400, w: 800, h: 800, splitsX: [], splitsY: [], opening: { type: 'door', plan: true } };
    const d: Drawing = { ...emptyDrawing(), entities: [wall('w1', 0, 0, 4000, 0, 125), wall('w2', 4000, 0, 4000, 3000, 300), { ...wall('w3', 0, 0, 0, 3000, 300), layer: 'existing' }, door] };
    const r = computeBuilder(d, DEFAULT_SETTINGS.builder, site);
    expect(r.areas).toHaveLength(2);
    const [a, b] = r.areas;
    expect(a.system).toContain('SDK');
    expect(a.grossM2).toBeCloseTo((4000 * 2600) / 1e6, 5);
    expect(a.openingsM2).toBeCloseTo((800 * 1970) / 1e6, 5);
    expect(b.unitName).toBe('m²');
    expect(r.warnings.some((w) => w.includes('jen plochu'))).toBe(true);
  });
});

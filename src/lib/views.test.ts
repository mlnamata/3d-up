import { describe, expect, it } from 'vitest';
import type { Drawing, RectEntity } from '../types';
import { emptyDrawing, defaultCabinet } from '../data/defaults';
import { guessMainSide, newView, projectEntities, refreshView } from './views';

const cab = (id: string, x: number, w: number, view: 'front' | 'plan' = 'front'): RectEntity => ({
  id, type: 'rect', x, y: -2000, w, h: 2000, kind: 'cabinet', layer: 'new', splitsX: [], splitsY: [],
  cabinet: { ...defaultCabinet({ fronts: ['door-l'] }), depth: 600, height: 2000, view },
});
const d = (...e: RectEntity[]): Drawing => ({ ...emptyDrawing(), entities: e });

describe('pohledy ze všech stran', () => {
  it('skříně zepředu → z boku jedna hloubka × výška, shora šířka × hloubka', () => {
    const main = d(cab('a', 0, 800), cab('b', 800, 1000));
    const left = projectEntities(main, 'front', 'left');
    expect(left).toHaveLength(1); // obě skříně mají stejný bok
    expect(left[0]).toMatchObject({ w: 600, h: 2000, projFrom: 'a' });
    const top = projectEntities(main, 'front', 'top');
    expect(top.map((r) => [r.x, r.w, r.h])).toEqual([[0, 800, 600], [800, 1000, 600]]);
    const back = projectEntities(main, 'front', 'back');
    expect(back.map((r) => r.x)).toEqual([-800, -1800]); // zrcadlově
  });
  it('půdorys → zepředu kreslí skříň s dvířky ve výšce korpusu', () => {
    const plan: RectEntity = { ...cab('p', 0, 1200, 'plan'), y: 0, h: 600 };
    expect(guessMainSide(d(plan))).toBe('top');
    const front = projectEntities(d(plan), 'top', 'front');
    expect(front[0]).toMatchObject({ kind: 'cabinet', w: 1200, h: 2000, y: -2000 });
    expect(front[0].cabinet?.view).toBe('front');
  });
  it('obnovení zachová vlastní kresbu v pohledu a přepočítá průměty', () => {
    const main = d(cab('a', 0, 800));
    const v = newView('top', main, 'front');
    v.drawing.entities.push({ id: 'own', type: 'line', a: { x: 0, y: 0 }, b: { x: 1, y: 1 }, kind: 'generic', layer: 'new' });
    const main2 = d({ ...cab('a', 0, 900) });
    const r = refreshView(v, main2, 'front');
    expect(r.drawing.entities.map((e) => e.id)).toContain('own');
    expect((r.drawing.entities.find((e) => e.projFrom === 'a') as RectEntity).w).toBe(900);
  });
});

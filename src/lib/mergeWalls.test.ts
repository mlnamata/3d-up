import { describe, expect, it } from 'vitest';
import type { LineEntity, RectEntity } from '../types';
import { mergeAllRows, mergeInRow, mergeTwoLines, mergeTwoRects } from './mergeWalls';

const line = (id: string, ax: number, ay: number, bx: number, by: number, kind: LineEntity['kind'] = 'wall'): LineEntity => ({ id, type: 'line', a: { x: ax, y: ay }, b: { x: bx, y: by }, kind, layer: 'new' } as LineEntity);
const wall = (id: string, x: number, y: number, w: number, h: number): RectEntity => ({ id, type: 'rect', x, y, w, h, kind: 'wall', layer: 'new', splitsX: [], splitsY: [] } as RectEntity);

describe('spojování stěn v řadě', () => {
  it('spojí navazující čáry na jedné přímce', () => {
    const m = mergeTwoLines(line('a', 0, 0, 1000, 0), line('b', 1000, 0, 2500, 0))!;
    expect(m.id).toBe('a');
    expect(m.a).toEqual({ x: 0, y: 0 });
    expect(m.b).toEqual({ x: 2500, y: 0 });
  });
  it('spojí i opačně kreslenou a překrývající se', () => {
    const m = mergeTwoLines(line('a', 0, 0, 1000, 0), line('b', 1800, 0, 600, 0))!;
    expect(m.b.x).toBe(1800);
  });
  it('nespojí rovnoběžné, s mezerou ani v rohu', () => {
    expect(mergeTwoLines(line('a', 0, 0, 1000, 0), line('b', 0, 100, 1000, 100))).toBeNull();
    expect(mergeTwoLines(line('a', 0, 0, 1000, 0), line('b', 1200, 0, 2000, 0))).toBeNull();
    expect(mergeTwoLines(line('a', 0, 0, 1000, 0), line('b', 1000, 0, 1000, 900))).toBeNull();
  });
  it('nespojí stěnu s obyčejnou čárou ani trámy', () => {
    expect(mergeInRow([line('a', 0, 0, 1000, 0), line('b', 1000, 0, 2000, 0, 'generic')], 'a').merged).toBe(0);
    expect(mergeInRow([line('a', 0, 0, 1000, 0, 'beam'), line('b', 1000, 0, 2000, 0, 'beam')], 'a').merged).toBe(0);
  });
  it('řetězově spojí tři úseky a zachová stěnu s podprojektem', () => {
    const r = mergeInRow([line('a', 0, 0, 1000, 0), line('b', 2000, 0, 3000, 0), line('c', 1000, 0, 2000, 0)], 'a', new Set(['b']));
    expect(r.merged).toBe(2);
    expect(r.entities).toHaveLength(1);
    expect(r.entities[0].id).toBe('b');
    expect((r.entities[0] as LineEntity).b.x).toBe(3000);
  });
  it('spojí stěny-obdélníky vedle sebe a zachová dělení', () => {
    const m = mergeTwoRects(wall('a', 0, 0, 1200, 2600), { ...wall('b', 1200, 0, 800, 2600), splitsX: [400] })!;
    expect(m.w).toBe(2000);
    expect(m.splitsX).toEqual([1600]);
    expect(mergeTwoRects(wall('a', 0, 0, 1200, 2600), wall('b', 1200, 0, 800, 2500))).toBeNull();
  });
  it('spojí vše ve výkresu', () => {
    const r = mergeAllRows([line('a', 0, 0, 1000, 0), line('b', 1000, 0, 2000, 0), line('c', 2000, 0, 2000, 1000), line('d', 2000, 1000, 2000, 3000)]);
    expect(r.entities).toHaveLength(2);
    expect(r.merged).toBe(2);
  });
});

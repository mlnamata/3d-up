import { describe, expect, it } from 'vitest';
import type { LineEntity } from '../types';
import { trimLine } from './trim';

const L = (id: string, ax: number, ay: number, bx: number, by: number): LineEntity => ({ id, type: 'line', a: { x: ax, y: ay }, b: { x: bx, y: by }, kind: 'wall', layer: 'new' });

describe('guma po úsecích', () => {
  const wall = L('w', 0, 0, 3000, 0);
  const cross1 = L('c1', 1000, -500, 1000, 500);
  const cross2 = L('c2', 2000, 0, 2000, 800); // jen se dotýká
  it('bez spojů smaže celou čáru', () => {
    expect(trimLine(wall, { x: 500, y: 0 }, [])).toEqual([]);
  });
  it('smaže prostřední úsek mezi dvěma spoji', () => {
    const r = trimLine(wall, { x: 1500, y: 0 }, [wall, cross1, cross2]);
    expect(r.map((x) => [x.a.x, x.b.x])).toEqual([[0, 1000], [2000, 3000]]);
    expect(r[0].id).toBe('w');
  });
  it('smaže krajní úsek až po první spoj', () => {
    const r = trimLine(wall, { x: 200, y: 0 }, [cross1, cross2]);
    expect(r.map((x) => [x.a.x, x.b.x])).toEqual([[1000, 3000]]);
    const r2 = trimLine(wall, { x: 2800, y: 0 }, [cross1, cross2]);
    expect(r2.map((x) => [x.a.x, x.b.x])).toEqual([[0, 2000]]);
  });
  it('spoj na konci čáry se nepočítá', () => {
    expect(trimLine(wall, { x: 500, y: 0 }, [L('e', 3000, 0, 3000, 900)])).toEqual([]);
  });
});

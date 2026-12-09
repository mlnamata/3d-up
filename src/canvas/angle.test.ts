import { describe, expect, it } from 'vitest';
import type { Entity, LineEntity } from '../types';
import { cornerAngle, mitreCut, normalizeCornerReading, setCornerAngle } from './angle';

const line = (id: string, ax: number, ay: number, bx: number, by: number): LineEntity => ({ id, type: 'line', a: { x: ax, y: ay }, b: { x: bx, y: by }, layer: 'existing', kind: 'wall' } as LineEntity);

describe('Úhloměr – úhly v rozích', () => {
  // stěna 1 vodorovně 0→3000, stěna 2 z rohu (3000,0) dolů 2500 mm → pravý úhel
  const walls: Entity[] = [line('w1', 0, 0, 3000, 0), line('w2', 3000, 0, 3000, 2500)];

  it('změří úhel v rohu z výkresu', () => {
    expect(cornerAngle(walls, 'w2')).toBeCloseTo(90, 6);
  });
  it('nastaví naměřený úhel 92,4° – délka i strana zůstanou', () => {
    const next = setCornerAngle(walls, 'w2', 92.4);
    expect(cornerAngle(next, 'w2')).toBeCloseTo(92.4, 6);
    const w2 = next.find((e) => e.id === 'w2') as LineEntity;
    expect(Math.hypot(w2.b.x - w2.a.x, w2.b.y - w2.a.y)).toBeCloseTo(2500, 6);
    expect(w2.b.y).toBeGreaterThan(0); // pořád „dolů“
    expect(w2.a).toEqual({ x: 3000, y: 0 }); // roh se nehne
  });
  it('vnější roh: úhloměr ukáže 268° → stěny svírají 92°', () => {
    expect(normalizeCornerReading(268)).toBe(92);
    expect(normalizeCornerReading(92)).toBe(92);
  });
  it('pokos pro lišty', () => {
    expect(mitreCut(90)).toBe(45);
    expect(mitreCut(92)).toBe(44);
    expect(mitreCut(135)).toBe(22.5);
  });
  it('čára bez navazující čáry se nemění', () => {
    const lone: Entity[] = [line('x', 0, 0, 100, 0)];
    expect(cornerAngle(lone, 'x')).toBeNull();
    expect(setCornerAngle(lone, 'x', 45)).toBe(lone);
  });
});

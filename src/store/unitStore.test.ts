import { describe, expect, it } from 'vitest';
import { lenIn, toField } from './unitStore';

const n = (s: string) => s.replace(/\s/g, ' ');
describe('jednotky', () => {
  it('formátuje mm, cm a m', () => {
    expect(n(lenIn(2400, 'mm'))).toBe('2 400');
    expect(lenIn(2405, 'cm', true)).toBe('240,5 cm');
    expect(lenIn(2400, 'm', true)).toBe('2,4 m');
    expect(lenIn(2415.4, 'm')).toBe('2,415');
  });
  it('připraví hodnotu pro pole', () => {
    expect(toField(2405, 'cm')).toBe('240,5');
    expect(toField(18, 'mm')).toBe('18');
    expect(toField(1234.5678, 'm')).toBe('1,235');
  });
});

import { describe, expect, it } from 'vitest';
import { emptyDrawing } from './defaults';
import { OBJECTS } from './objects';
import { placeObject } from '../components/panels/ObjectsDialog';
import type { RectEntity } from '../types';

const get = (id: string) => OBJECTS.find((o) => o.id === id)!;
const wall: RectEntity = { id: 'w', type: 'rect', x: 0, y: -2600, w: 3000, h: 2600, kind: 'wall', layer: 'existing', splitsX: [], splitsY: [] };

describe('knihovna objektů', () => {
  it('každý objekt má rozumné rozměry a jedinečné id', () => {
    expect(new Set(OBJECTS.map((o) => o.id)).size).toBe(OBJECTS.length);
    for (const o of OBJECTS) expect(o.w > 0 && o.h > 0).toBe(true);
  });
  it('okno ve vybrané stěně sedí na parapetu, dveře na podlaze', () => {
    const d = { ...emptyDrawing(), entities: [wall] };
    const win = placeObject(get('window'), d, { x: 0, y: 0 }, 'w');
    expect(win.y + win.h).toBe(-900); // podlaha je y = 0
    expect(win.x).toBe(900);
    const door = placeObject(get('door'), d, { x: 0, y: 0 }, 'w');
    expect(door.y + door.h).toBe(0);
    expect(door.opening?.type).toBe('door');
  });
  it('kuchyňská linka v půdorysu má sekce podle čel', () => {
    const k = placeObject(get('p-kitchen'), emptyDrawing(), { x: 0, y: 0 }, null);
    expect(k.splitsX).toEqual([600, 1200, 1800]);
    expect(k.cabinet).toMatchObject({ view: 'plan', depth: 600, height: 850 });
  });
});

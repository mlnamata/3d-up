import { describe, expect, it } from 'vitest';
import type { Drawing, LineEntity, RectEntity } from '../types';
import { emptyDrawing, defaultCabinet } from '../data/defaults';
import { applyLinkSize, childDrawing, frontSplits, linkSize, roomOf, targetName } from './subprojects';

const room: RectEntity = { id: 'room', type: 'rect', layer: 'existing', label: 'Kuchyň', x: 0, y: 0, w: 4000, h: 3000, kind: 'room', splitsX: [], splitsY: [], room: { height: 2650 } };
const cab: RectEntity = { id: 'cab', type: 'rect', layer: 'new', x: 0, y: 0, w: 2400, h: 600, kind: 'cabinet', splitsX: [], splitsY: [], cabinet: defaultCabinet({ view: 'plan', height: 850, frontSide: 'bottom' }) };
const wallLine: LineEntity = { id: 'wl', type: 'line', layer: 'existing', a: { x: 0, y: 0 }, b: { x: 3000, y: 4000 }, kind: 'wall' };
const d = (): Drawing => ({ ...emptyDrawing(), entities: [room, cab, wallLine] });

describe('podprojekty', () => {
  it('vezme délku stěny z hrany místnosti a výšku místnosti', () => {
    expect(linkSize(d(), { entityId: 'room', kind: 'wall', edge: 0 })).toEqual({ w: 4000, h: 2650 });
    expect(linkSize(d(), { entityId: 'room', kind: 'wall', edge: 1 })).toEqual({ w: 3000, h: 2650 });
    expect(targetName(d(), { entityId: 'room', kind: 'wall', edge: 1 })).toBe('Kuchyň – stěna B');
  });
  it('stěna nakreslená šikmou čárou má skutečnou délku a výšku místnosti, ve které leží', () => {
    expect(linkSize(d(), { entityId: 'wl', kind: 'wall' })).toEqual({ w: 5000, h: 2650 });
  });
  it('skříň v půdorysu dá šířku, hloubku a výšku', () => {
    expect(linkSize(d(), { entityId: 'cab', kind: 'cabinet' })).toEqual({ w: 2400, h: 850, depth: 600 });
    expect(roomOf(d(), cab)?.id).toBe('room');
  });
  it('převezme sekce skříně tak, jak je vidí člověk před čelem', () => {
    const c4 = { ...cab, splitsX: [600, 1200, 1800] };
    expect(frontSplits(c4)).toEqual([600, 1200, 1800]);
    expect(frontSplits({ ...c4, splitsX: [500], cabinet: { ...cab.cabinet!, frontSide: 'top' } })).toEqual([1900]);
    const ch = childDrawing({ entityId: 'cab', kind: 'cabinet' }, { w: 2400, h: 850, depth: 600 }, 'joiner', cab.cabinet, frontSplits(c4));
    const inner = ch.entities.find((e) => e.type === 'rect' && e.kind === 'cabinet') as RectEntity;
    expect(inner.splitsX).toEqual([600, 1200, 1800]);
    expect(inner.cabinet!.fronts).toHaveLength(4);
  });
  it('podprojekt skříně má niku a skříň v převzatých rozměrech', () => {
    const c = childDrawing({ entityId: 'cab', kind: 'cabinet' }, { w: 2400, h: 850, depth: 600 }, 'joiner', cab.cabinet);
    const rects = c.entities as RectEntity[];
    expect(rects.map((r) => [r.kind, r.w, r.h, r.linked])).toEqual([
      ['niche', 2400, 850, true],
      ['cabinet', 2400, 850, true],
    ]);
    expect(rects[1].cabinet?.view).toBe('front');
    expect(rects[1].splitsX).toEqual([800, 1600]);
  });
  it('změna místnosti přepočítá podprojekt a zachová poměr příček', () => {
    const c = childDrawing({ entityId: 'room', kind: 'wall', edge: 0 }, { w: 4000, h: 2650 }, 'joiner');
    const r = applyLinkSize(c, { w: 3600, h: 2600 });
    expect(r.changed).toBe(true);
    const cabinet = r.drawing.entities.find((e) => e.type === 'rect' && e.kind === 'cabinet') as RectEntity;
    expect([cabinet.w, cabinet.h]).toEqual([3600, 2600]);
    expect(cabinet.splitsX[0]).toBeCloseTo(3600 / 5, 0);
    expect(applyLinkSize(r.drawing, { w: 3600, h: 2600 }).changed).toBe(false);
  });
  it('smazaný prvek v místnosti nic nerozbije', () => {
    expect(linkSize(d(), { entityId: 'nic', kind: 'cabinet' })).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { baseMaterialId, sheetById, withThickness } from './materials';
import { matches, pickBeam, pickCabinet } from '../store/presetStore';
import { defaultBeam, defaultCabinet } from './defaults';

describe('vlastní tloušťka desky', () => {
  it('kóduje tloušťku do id materiálu', () => {
    expect(withThickness('ltd18', 22)).toBe('ltd18@22');
    expect(withThickness('ltd18@22', 18)).toBe('ltd18');
    expect(baseMaterialId('mdf18@19')).toBe('mdf18');
  });
  it('materiál s vlastní tloušťkou má správný název a tloušťku', () => {
    const m = sheetById('ltd18@22');
    expect(m.thickness).toBe(22);
    expect(m.name).toBe('LTD 22 mm');
    expect(m.priceKey).toBe('ltd18');
    expect(sheetById('plywood18@15,5'.replace(',', '.')).name).toBe('Překližka bříza 15,5 mm');
    expect(sheetById('ltd18').thickness).toBe(18);
  });
});

describe('předvolby', () => {
  it('vezme z prvku jen hodnoty předvolby', () => {
    const v = pickCabinet(defaultCabinet({ materialId: 'ltd18@22', depth: 560 }));
    expect(v).toEqual({ materialId: 'ltd18@22', depth: 560, plinth: 0, edgeVisible: 2, edgeHidden: 0.5, grain: 'vertical' });
    const b = pickBeam(defaultBeam({ role: 'krokev', b: 80, h: 180 }));
    expect(matches({ id: 'x', kind: 'beam', name: 'K', values: b }, { ...b, qty: 7 })).toBe(true);
    expect(matches({ id: 'x', kind: 'beam', name: 'K', values: b }, { ...b, h: 200 })).toBe(false);
  });
});

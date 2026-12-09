import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, checkDue, logToCsv, settingsCommands, suggestedCorrection, updateAvailable, warrantyUntil, type OwnedDevice } from './deviceStore';
import { area, fromTilt, pythagoras, stakeOut, volume } from '../components/devices/MeasureTools';

const dev = (p: Partial<OwnedDevice> = {}): OwnedDevice => ({
  id: 'x',
  model: 'techta-tm3',
  name: 'TM 3',
  addedAt: 0,
  lastSeenAt: 0,
  measurements: 0,
  settings: { ...DEFAULT_SETTINGS },
  checks: [],
  ...p,
});

describe('správa zařízení', () => {
  it('pozná dostupnou aktualizaci firmware', () => {
    expect(updateAvailable(dev({ firmware: '0.9.2' }))).toBe(true);
    expect(updateAvailable(dev({ firmware: '1.0.0' }))).toBe(false);
    expect(updateAvailable(dev({ model: 'bosch-glm', firmware: '0.1' }))).toBe(false);
  });
  it('hlídá termín kontroly přesnosti', () => {
    const now = Date.UTC(2026, 11, 9);
    expect(checkDue(dev(), now)).toBe(true);
    const c = { at: now - 10 * 86400000, kind: 'distance' as const, source: 'laser' as const, reference: 2000, measured: 2000.5, deviation: 0.5, ok: true };
    expect(checkDue(dev({ checks: [c] }), now)).toBe(false);
    expect(checkDue(dev({ checks: [{ ...c, ok: false }] }), now)).toBe(true);
    expect(checkDue(dev({ checks: [{ ...c, at: now - 200 * 86400000 }] }), now)).toBe(true);
  });
  it('navrhne korekci jen u malé odchylky', () => {
    expect(suggestedCorrection(2000, 2001.6)).toBe(-1.6);
    expect(suggestedCorrection(2000, 2030)).toBeNull();
  });
  it('spočítá konec záruky', () => {
    expect(warrantyUntil(dev({ purchasedAt: '2026-03-15' }))?.toISOString().slice(0, 7)).toBe('2028-03');
    expect(warrantyUntil(dev())).toBeNull();
  });
  it('exportuje měření do CSV pro český Excel', () => {
    const csv = logToCsv(dev({ log: [{ at: 0, mm: 1234.5, source: 'tape', project: 'Kuchyň; Novák' }] }));
    expect(csv.split('\r\n')[0]).toBe('﻿Čas;Délka (mm);Zdroj;Zakázka');
    expect(csv).toContain(';1234,5;metr;Kuchyň, Novák');
  });
  it('převede nastavení na příkazy přístroje', () => {
    const cmds = settingsCommands({ reference: 2, unit: 1, autoOff: 10, sound: false, keyboard: true }).map((c) => [...c]);
    expect(cmds).toEqual([[0x04, 2], [0x0c, 1], [0x09, 10], [0x0a, 0], [0x0b, 1]]);
  });
});

describe('měřicí nástroje', () => {
  it('plocha a objem', () => {
    expect(area(4000, 2500)).toBe(10);
    expect(volume(4000, 2500, 2600)).toBeCloseTo(26);
  });
  it('nepřímá výška', () => {
    expect(pythagoras(5000, 3000)).toBe(4000);
    expect(pythagoras(3000, 5000)).toBeNull();
    const t = fromTilt(2000, 30);
    expect(t.height).toBeCloseTo(1000);
    expect(t.horizontal).toBeCloseTo(1732.05, 1);
  });
  it('vytyčení najde nejbližší bod řady', () => {
    expect(stakeOut(1190, 600, 600)).toEqual({ n: 2, target: 1200, remaining: 10 });
    expect(stakeOut(300, 600, 600)).toEqual({ n: 1, target: 600, remaining: 300 });
    expect(stakeOut(1805, 600, 600).remaining).toBe(-5);
  });
});

describe('hledání přístrojů', () => {
  it('pozná dálkoměr podle jména nebo služby', async () => {
    const { recognizeDevice } = await import('../devices/laser');
    const { TLP_SERVICE } = await import('../devices/techtaProtocol');
    expect(recognizeDevice('XY', [TLP_SERVICE.toUpperCase()])).toBe('techta-tm3');
    expect(recognizeDevice('Techta TM 3')).toBe('techta-tm3');
    expect(recognizeDevice('GLM 50 C')).toBe('bosch-glm');
    expect(recognizeDevice('DISTO D2')).toBe('leica-disto');
    expect(recognizeDevice('AirPods Pro')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { cornerFromAzimuths, screenNormal, tiltFromGravity } from './ipadSensors';

const g = 9.81;
const rad = (d: number) => (d * Math.PI) / 180;

describe('Měření čidly iPadu', () => {
  it('sklon: iPad na krokvi 40° – nezávisle na natočení na ploše', () => {
    for (const yaw of [0, 30, 90, 145]) {
      // plocha skloněná o 40°: gravitace svírá s osou z 40°, vodorovná složka v libovolném směru
      const s = Math.sin(rad(40)) * g;
      const v = { x: s * Math.cos(rad(yaw)), y: s * Math.sin(rad(yaw)), z: -Math.cos(rad(40)) * g };
      expect(tiltFromGravity(v)).toBeCloseTo(40, 6);
    }
  });
  it('sklon: znaménko gravitace prohlížeče nehraje roli', () => {
    expect(tiltFromGravity({ x: 0, y: 0, z: 9.81 })).toBeCloseTo(0, 6);
    expect(tiltFromGravity({ x: 0, y: 0, z: -9.81 })).toBeCloseTo(0, 6);
  });
  it('sklon: kalibrace vyrovná vystouplý fotoaparát', () => {
    const bump = { x: 0, y: Math.sin(rad(0.8)) * g, z: -Math.cos(rad(0.8)) * g };
    expect(tiltFromGravity(bump)).toBeCloseTo(0.8, 6);
    expect(tiltFromGravity(bump, bump)).toBeCloseTo(0, 6);
  });
  it('kolmice displeje: svislý iPad otočený o 90° změní azimut o 90°', () => {
    const a = screenNormal(10, 90, 0);
    const b = screenNormal(100, 90, 0);
    expect(Math.abs(a.vertical)).toBeLessThan(1e-9);
    expect(cornerFromAzimuths(a.azimuth, b.azimuth)).toBeCloseTo(90, 6);
  });
  it('úhel rohu = 180° − otočení iPadu mezi stěnami', () => {
    expect(cornerFromAzimuths(0, 88)).toBe(92);
    expect(cornerFromAzimuths(350, 82)).toBe(88); // přes 0°/360°
    expect(cornerFromAzimuths(10, 10)).toBe(180); // rovná stěna
  });
});

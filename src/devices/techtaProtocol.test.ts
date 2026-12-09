import { describe, expect, it } from 'vitest';
import { TLP_PACKET_LEN, TlpCommand, compareVersions, crc16, decodeMeasurement, encodeMeasurement } from './techtaProtocol';

const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

describe('Techta Laser Protocol v2 (TM 3: laser + úhloměr + metr)', () => {
  it('CRC-16/CCITT-FALSE – referenční hodnota „123456789“ = 0x29B1', () => {
    expect(crc16(new TextEncoder().encode('123456789'))).toBe(0x29b1);
  });
  it('paket se vejde do jedné notifikace při výchozím MTU 23 (max. 20 B)', () => {
    expect(TLP_PACKET_LEN).toBeLessThanOrEqual(20);
  });
  it('vzdálenost a náklon projdou kódováním beze ztráty (0,1 mm / 0,01°)', () => {
    const p = encodeMeasurement({ seq: 7, distanceMm: 2412.3, pitchDeg: 38.57, rollDeg: -0.42, battery: 81, fromRear: true });
    expect(p.length).toBe(TLP_PACKET_LEN);
    const r = decodeMeasurement(dv(p))!;
    expect(r).toMatchObject({ seq: 7, distanceMm: 2412.3, source: 'laser', pitchDeg: 38.57, rollDeg: -0.42, battery: 81, fromRear: true, error: false });
    expect(r.angleDeg).toBeUndefined();
  });
  it('svinovací metr – zdroj vzdálenosti „tape“', () => {
    const r = decodeMeasurement(dv(encodeMeasurement({ seq: 3, distanceMm: 1834, source: 'tape', battery: 64 })))!;
    expect(r).toMatchObject({ distanceMm: 1834, source: 'tape' });
  });
  it('úhloměr – úhel ramene 0–360° po 0,01°', () => {
    for (const a of [0, 45, 89.99, 92.35, 135.5, 270, 359.99]) {
      const r = decodeMeasurement(dv(encodeMeasurement({ seq: 1, angleDeg: a, battery: 50 })))!;
      expect(r.angleDeg).toBeCloseTo(a, 2);
      expect(r.distanceMm).toBeUndefined();
    }
    expect(decodeMeasurement(dv(encodeMeasurement({ seq: 1, angleDeg: 360, battery: 50 })))!.angleDeg).toBe(0);
  });
  it('jen náklon (sklonoměr) – bez vzdálenosti', () => {
    const r = decodeMeasurement(dv(encodeMeasurement({ seq: 1, pitchDeg: -12.5, battery: 50 })))!;
    expect(r.distanceMm).toBeUndefined();
    expect(r.pitchDeg).toBe(-12.5);
  });
  it('přijme i 16bajtový paket v1 z prvních vzorků', () => {
    const b = new Uint8Array(16);
    const d = dv(b);
    d.setUint8(0, 1);
    d.setUint8(1, 1);
    d.setUint16(2, 9, true);
    d.setUint32(4, 12345, true);
    d.setUint8(13, 77);
    d.setUint16(14, crc16(b, 14), true);
    expect(decodeMeasurement(d)).toMatchObject({ seq: 9, distanceMm: 1234.5, source: 'laser', battery: 77 });
  });
  it('poškozený paket se zahodí', () => {
    const p = encodeMeasurement({ seq: 2, distanceMm: 1000, battery: 90 });
    p[5] ^= 0xff;
    expect(decodeMeasurement(dv(p))).toBeNull();
    expect(decodeMeasurement(dv(new Uint8Array(8)))).toBeNull();
  });
  it('příkazy', () => {
    expect([...TlpCommand.reference(1)]).toEqual([0x04, 1]);
    expect([...TlpCommand.laser(false)]).toEqual([0x03]);
    expect([...TlpCommand.zeroAngle()]).toEqual([0x07]);
  });
  it('nastavení přístroje', () => {
    expect([...TlpCommand.autoOff(10)]).toEqual([0x09, 10]);
    expect([...TlpCommand.autoOff(500)]).toEqual([0x09, 60]);
    expect([...TlpCommand.sound(false)]).toEqual([0x0a, 0]);
    expect([...TlpCommand.displayUnit(1)]).toEqual([0x0c, 1]);
    const n = TlpCommand.setName('TM 3 – Pepa Novák dílna');
    expect(n[0]).toBe(0x0d);
    expect(n.length).toBeLessThanOrEqual(17);
    expect(() => new TextDecoder('utf-8', { fatal: true }).decode(n.slice(1))).not.toThrow();
  });
  it('porovnání verzí firmware', () => {
    expect(compareVersions('1.0.0', '0.9.2')).toBe(1);
    expect(compareVersions('1.2.10', '1.2.9')).toBe(1);
    expect(compareVersions('1.0', '1.0.0')).toBe(0);
    expect(compareVersions('0.9.2', '1.0.0')).toBe(-1);
  });
});

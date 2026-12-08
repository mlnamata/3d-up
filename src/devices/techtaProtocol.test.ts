import { describe, expect, it } from 'vitest';
import { TLP_PACKET_LEN, TlpCommand, crc16, decodeMeasurement, encodeMeasurement } from './techtaProtocol';

const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

describe('Techta Laser Protocol v1', () => {
  it('CRC-16/CCITT-FALSE – referenční hodnota „123456789“ = 0x29B1', () => {
    expect(crc16(new TextEncoder().encode('123456789'))).toBe(0x29b1);
  });
  it('vzdálenost a náklon projdou kódováním beze ztráty (0,1 mm / 0,01°)', () => {
    const p = encodeMeasurement({ seq: 7, distanceMm: 2412.3, pitchDeg: 38.57, rollDeg: -0.42, battery: 81, fromRear: true });
    expect(p.length).toBe(TLP_PACKET_LEN);
    const r = decodeMeasurement(dv(p))!;
    expect(r).toMatchObject({ seq: 7, distanceMm: 2412.3, pitchDeg: 38.57, rollDeg: -0.42, battery: 81, fromRear: true, error: false });
  });
  it('jen náklon (sklonoměr) – bez vzdálenosti', () => {
    const r = decodeMeasurement(dv(encodeMeasurement({ seq: 1, pitchDeg: -12.5, battery: 50 })))!;
    expect(r.distanceMm).toBeUndefined();
    expect(r.pitchDeg).toBe(-12.5);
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
  });
});

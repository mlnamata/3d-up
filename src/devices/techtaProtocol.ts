/**
 * Techta Laser Protocol (TLP) v1 – komunikace aplikace Techta Plan s měřicím přístrojem Techta Laser TL 50.
 * Úplná specifikace: docs/hardware/techta-laser-tl50.md. Tento modul je jediný zdroj pravdy pro
 * formát paketů na straně aplikace; firmware musí kódovat stejně (testováno v techtaProtocol.test.ts).
 *
 * BLE GATT (vlastní 128bitová UUID Techta, společná báze …-7e3d2c1b0a90):
 *   služba        a7c40001-5f3b-4d2e-9a61-7e3d2c1b0a90
 *   Measurement   a7c40002-…  notify   16 B paket níže
 *   Control       a7c40003-…  write    příkazy (opcode + parametr)
 * Standardní služby: Battery 0x180F, Device Information 0x180A.
 * Navíc HID klávesnice (dlouhý stisk tlačítka): přístroj „napíše“ hodnotu v mm + Enter – funguje
 * i v Safari na iPadu, kde Web Bluetooth není.
 *
 * Paket Measurement (little-endian, 16 B – vejde se do výchozího MTU 23):
 *   0     u8   verze protokolu (1)
 *   1     u8   obsah: bit0 vzdálenost, bit1 náklon
 *   2–3   u16  pořadové číslo měření (přetéká)
 *   4–7   u32  vzdálenost v 0,1 mm
 *   8–9   i16  podélný náklon (pitch) v 0,01° – sklon měřené přímky od vodorovné
 *   10–11 i16  příčný náklon (roll) v 0,01°
 *   12    u8   příznaky: bit0 měřeno od zadní hrany, bit1 slabá baterie, bit2 chyba / mimo rozsah, bit3 držení (průběžné měření)
 *   13    u8   baterie v %
 *   14–15 u16  CRC-16/CCITT-FALSE přes bajty 0–13
 */

export const TLP_SERVICE = 'a7c40001-5f3b-4d2e-9a61-7e3d2c1b0a90';
export const TLP_MEASUREMENT = 'a7c40002-5f3b-4d2e-9a61-7e3d2c1b0a90';
export const TLP_CONTROL = 'a7c40003-5f3b-4d2e-9a61-7e3d2c1b0a90';
export const TLP_VERSION = 1;
export const TLP_PACKET_LEN = 16;

export const FLAG_REAR = 1;
export const FLAG_LOW_BATTERY = 2;
export const FLAG_ERROR = 4;
export const FLAG_CONTINUOUS = 8;

export interface TlpReading {
  seq: number;
  /** vzdálenost v mm (rozlišení 0,1 mm) */
  distanceMm?: number;
  /** sklon měřené přímky od vodorovné ve stupních (+ nahoru) */
  pitchDeg?: number;
  rollDeg?: number;
  fromRear: boolean;
  lowBattery: boolean;
  error: boolean;
  continuous: boolean;
  battery: number;
}

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) – na MCU je k dispozici v ROM / HAL. */
export function crc16(bytes: Uint8Array, len = bytes.length): number {
  let crc = 0xffff;
  for (let i = 0; i < len; i++) {
    crc ^= bytes[i] << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

export function encodeMeasurement(r: Omit<TlpReading, 'fromRear' | 'lowBattery' | 'error' | 'continuous'> & Partial<TlpReading>): Uint8Array {
  const buf = new Uint8Array(TLP_PACKET_LEN);
  const dv = new DataView(buf.buffer);
  const hasD = r.distanceMm !== undefined;
  const hasT = r.pitchDeg !== undefined;
  dv.setUint8(0, TLP_VERSION);
  dv.setUint8(1, (hasD ? 1 : 0) | (hasT ? 2 : 0));
  dv.setUint16(2, r.seq & 0xffff, true);
  dv.setUint32(4, hasD ? Math.round(r.distanceMm! * 10) : 0, true);
  dv.setInt16(8, hasT ? Math.round(r.pitchDeg! * 100) : 0, true);
  dv.setInt16(10, Math.round((r.rollDeg ?? 0) * 100), true);
  dv.setUint8(12, (r.fromRear ? FLAG_REAR : 0) | (r.lowBattery ? FLAG_LOW_BATTERY : 0) | (r.error ? FLAG_ERROR : 0) | (r.continuous ? FLAG_CONTINUOUS : 0));
  dv.setUint8(13, Math.max(0, Math.min(100, Math.round(r.battery))));
  dv.setUint16(14, crc16(buf, 14), true);
  return buf;
}

/** Dekóduje paket; vrací null pro neznámou verzi, krátký paket nebo špatné CRC (rušení se zahodí). */
export function decodeMeasurement(dv: DataView): TlpReading | null {
  if (dv.byteLength < TLP_PACKET_LEN) return null;
  const bytes = new Uint8Array(dv.buffer, dv.byteOffset, TLP_PACKET_LEN);
  if (dv.getUint8(0) !== TLP_VERSION) return null;
  if (crc16(bytes, 14) !== dv.getUint16(14, true)) return null;
  const has = dv.getUint8(1);
  const flags = dv.getUint8(12);
  return {
    seq: dv.getUint16(2, true),
    distanceMm: has & 1 ? dv.getUint32(4, true) / 10 : undefined,
    pitchDeg: has & 2 ? dv.getInt16(8, true) / 100 : undefined,
    rollDeg: has & 2 ? dv.getInt16(10, true) / 100 : undefined,
    fromRear: !!(flags & FLAG_REAR),
    lowBattery: !!(flags & FLAG_LOW_BATTERY),
    error: !!(flags & FLAG_ERROR),
    continuous: !!(flags & FLAG_CONTINUOUS),
    battery: dv.getUint8(13),
  };
}

/** Příkazy pro charakteristiku Control. */
export const TlpCommand = {
  measure: () => new Uint8Array([0x01]),
  laser: (on: boolean) => new Uint8Array([on ? 0x02 : 0x03]),
  /** 0 = přední hrana, 1 = zadní hrana, 2 = koncový kolík (měření z rohu) */
  reference: (ref: 0 | 1 | 2) => new Uint8Array([0x04, ref]),
  continuous: (on: boolean) => new Uint8Array([0x05, on ? 1 : 0]),
  beep: () => new Uint8Array([0x06]),
} as const;

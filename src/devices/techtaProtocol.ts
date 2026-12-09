/**
 * Techta Laser Protocol (TLP) v2 – komunikace aplikace Techta Plan s přístrojem Techta TM 3
 * (laserový dálkoměr + úhloměr + svinovací metr v jednom těle).
 * Úplná specifikace: docs/hardware/techta-tm3.md. Tento modul je jediný zdroj pravdy pro formát
 * paketů na straně aplikace; firmware musí kódovat stejně (testováno v techtaProtocol.test.ts).
 *
 * BLE GATT (vlastní 128bitová UUID Techta, společná báze …-7e3d2c1b0a90):
 *   služba        a7c40001-5f3b-4d2e-9a61-7e3d2c1b0a90
 *   Measurement   a7c40002-…  notify   18 B paket níže
 *   Control       a7c40003-…  write    příkazy (opcode + parametr)
 * Standardní služby: Battery 0x180F, Device Information 0x180A.
 * Navíc HID klávesnice (dlouhý stisk tlačítka): přístroj „napíše“ hodnotu + Enter.
 *
 * Paket Measurement v2 (little-endian, 18 B – vejde se do výchozího MTU 23, tj. 20 B dat):
 *   0     u8   verze protokolu (2)
 *   1     u8   obsah: bit0 vzdálenost, bit1 náklon, bit2 úhel ramene;
 *              bity 4–5 zdroj vzdálenosti: 0 laser, 1 svinovací metr
 *   2–3   u16  pořadové číslo měření (přetéká)
 *   4–7   u32  vzdálenost v 0,1 mm
 *   8–9   i16  podélný náklon (pitch) v 0,01° – sklon od vodorovné
 *   10–11 i16  příčný náklon (roll) v 0,01°
 *   12–13 u16  úhel sklopného ramene (úhloměr) v 0,01°, 0–360°
 *   14    u8   příznaky: bit0 od zadní hrany, bit1 slabá baterie, bit2 chyba / mimo rozsah, bit3 průběžné měření
 *   15    u8   baterie v %
 *   16–17 u16  CRC-16/CCITT-FALSE přes bajty 0–15
 *
 * Dekodér přijímá i 16bajtový paket v1 (jen laser + náklon) z prvních vzorků.
 */

export const TLP_SERVICE = 'a7c40001-5f3b-4d2e-9a61-7e3d2c1b0a90';
export const TLP_MEASUREMENT = 'a7c40002-5f3b-4d2e-9a61-7e3d2c1b0a90';
export const TLP_CONTROL = 'a7c40003-5f3b-4d2e-9a61-7e3d2c1b0a90';
export const TLP_VERSION = 2;
export const TLP_PACKET_LEN = 18;
const V1_LEN = 16;

export const FLAG_REAR = 1;
export const FLAG_LOW_BATTERY = 2;
export const FLAG_ERROR = 4;
export const FLAG_CONTINUOUS = 8;

/** Odkud pochází vzdálenost. */
export type DistanceSource = 'laser' | 'tape';
const SOURCES: DistanceSource[] = ['laser', 'tape'];

export interface TlpReading {
  seq: number;
  /** vzdálenost v mm (rozlišení 0,1 mm) */
  distanceMm?: number;
  source: DistanceSource;
  /** sklon od vodorovné ve stupních (+ nahoru) */
  pitchDeg?: number;
  rollDeg?: number;
  /** úhel mezi tělem a sklopným ramenem úhloměru, 0–360° */
  angleDeg?: number;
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

type EncodeInput = Partial<TlpReading> & { seq: number; battery: number };

export function encodeMeasurement(r: EncodeInput): Uint8Array {
  const buf = new Uint8Array(TLP_PACKET_LEN);
  const dv = new DataView(buf.buffer);
  const hasD = r.distanceMm !== undefined;
  const hasT = r.pitchDeg !== undefined;
  const hasA = r.angleDeg !== undefined;
  const src = Math.max(0, SOURCES.indexOf(r.source ?? 'laser'));
  dv.setUint8(0, TLP_VERSION);
  dv.setUint8(1, (hasD ? 1 : 0) | (hasT ? 2 : 0) | (hasA ? 4 : 0) | (src << 4));
  dv.setUint16(2, r.seq & 0xffff, true);
  dv.setUint32(4, hasD ? Math.round(r.distanceMm! * 10) : 0, true);
  dv.setInt16(8, hasT ? Math.round(r.pitchDeg! * 100) : 0, true);
  dv.setInt16(10, Math.round((r.rollDeg ?? 0) * 100), true);
  dv.setUint16(12, hasA ? Math.round((((r.angleDeg! % 360) + 360) % 360) * 100) % 36000 : 0, true);
  dv.setUint8(14, (r.fromRear ? FLAG_REAR : 0) | (r.lowBattery ? FLAG_LOW_BATTERY : 0) | (r.error ? FLAG_ERROR : 0) | (r.continuous ? FLAG_CONTINUOUS : 0));
  dv.setUint8(15, Math.max(0, Math.min(100, Math.round(r.battery))));
  dv.setUint16(16, crc16(buf, 16), true);
  return buf;
}

/** Dekóduje paket; vrací null pro neznámou verzi, krátký paket nebo špatné CRC (rušení se zahodí). */
export function decodeMeasurement(dv: DataView): TlpReading | null {
  if (dv.byteLength < 1) return null;
  const ver = dv.getUint8(0);
  const len = ver === 2 ? TLP_PACKET_LEN : ver === 1 ? V1_LEN : 0;
  if (!len || dv.byteLength < len) return null;
  const bytes = new Uint8Array(dv.buffer, dv.byteOffset, len);
  if (crc16(bytes, len - 2) !== dv.getUint16(len - 2, true)) return null;
  const has = dv.getUint8(1);
  const v2 = ver === 2;
  const flags = dv.getUint8(v2 ? 14 : 12);
  return {
    seq: dv.getUint16(2, true),
    distanceMm: has & 1 ? dv.getUint32(4, true) / 10 : undefined,
    source: v2 ? (SOURCES[(has >> 4) & 3] ?? 'laser') : 'laser',
    pitchDeg: has & 2 ? dv.getInt16(8, true) / 100 : undefined,
    rollDeg: has & 2 ? dv.getInt16(10, true) / 100 : undefined,
    angleDeg: v2 && has & 4 ? dv.getUint16(12, true) / 100 : undefined,
    fromRear: !!(flags & FLAG_REAR),
    lowBattery: !!(flags & FLAG_LOW_BATTERY),
    error: !!(flags & FLAG_ERROR),
    continuous: !!(flags & FLAG_CONTINUOUS),
    battery: dv.getUint8(v2 ? 15 : 13),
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
  /** vynuluje úhloměr v aktuální poloze ramene (relativní měření úhlu) */
  zeroAngle: () => new Uint8Array([0x07]),
  /** odešle aktuální délku vytaženého pásma (jako stisk tlačítka na metru) */
  sendTape: () => new Uint8Array([0x08]),
  /* ---- nastavení přístroje (správa zařízení v aplikaci); přístroj si je uloží do flash ---- */
  /** automatické vypnutí po N minutách nečinnosti (1–60) */
  autoOff: (minutes: number) => new Uint8Array([0x09, Math.max(1, Math.min(60, Math.round(minutes)))]),
  /** zvuk tlačítek a potvrzení měření */
  sound: (on: boolean) => new Uint8Array([0x0a, on ? 1 : 0]),
  /** režim klávesnice (HID) zapnutý trvale – pro práci bez aplikace */
  keyboardMode: (on: boolean) => new Uint8Array([0x0b, on ? 1 : 0]),
  /** jednotky na displeji přístroje: 0 mm, 1 cm, 2 m */
  displayUnit: (u: 0 | 1 | 2) => new Uint8Array([0x0c, u]),
  /** jméno přístroje v Bluetooth (UTF-8, max. 16 B), např. „TM 3 – Pepa“ */
  setName: (name: string) => {
    const enc = new TextEncoder().encode(name);
    let n = Math.min(enc.length, 16);
    while (n > 0 && (enc[n] & 0xc0) === 0x80) n--; // neřezat uprostřed znaku
    return new Uint8Array([0x0d, ...enc.slice(0, n)]);
  },
} as const;

/** Device Information Service (0x180A) – standardní charakteristiky, které aplikace čte při připojení. */
export const DIS_SERVICE = 0x180a;
export const DIS_SERIAL = 0x2a25;
export const DIS_FIRMWARE = 0x2a26;
export const DIS_MODEL = 0x2a24;

/** Porovnání verzí firmware „1.2.10“ > „1.2.9“. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

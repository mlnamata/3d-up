/**
 * Měřicí přístroje přes Bluetooth LE.
 * Primární zařízení je Techta TM 3 – laserový dálkoměr, úhloměr a svinovací metr v jednom těle
 * (vlastní protokol TLP – techtaProtocol.ts). Podporované jsou i Bosch GLM a Leica DISTO.
 *
 * Přenos:
 *  - nativní aplikace pro iPad (Capacitor) → CoreBluetooth přes @capacitor-community/bluetooth-le,
 *  - prohlížeč → Web Bluetooth (Chrome/Edge; Safari ho nemá),
 *  - režim „klávesnice“ (HID) přístroje funguje všude bez párování v aplikaci,
 *  - simulace pro vývoj a předvádění (posílá skutečně zakódované pakety TLP).
 *
 * UUID služeb Bosch/Leica vychází z veřejně zdokumentovaných open-source integrací; před nasazením
 * je ověř s konkrétním modelem a verzí firmware.
 */

import { Capacitor } from '@capacitor/core';
import { BleClient, numbersToDataView } from '@capacitor-community/bluetooth-le';
import { TLP_MEASUREMENT, TLP_SERVICE, decodeMeasurement, encodeMeasurement, type DistanceSource } from './techtaProtocol';

export type { DistanceSource } from './techtaProtocol';
/** Odkud je délka: laser / metr přístroje, nebo kamera iPadu. */
export type MeasureSource = DistanceSource | 'camera';
export type LaserStatus = 'disconnected' | 'connecting' | 'connected' | 'unsupported' | 'error';

export interface LaserDevice {
  readonly name: string;
  connect(): Promise<void>;
  disconnect(): void;
}

type Listener = (mm: number, source: MeasureSource) => void;
type StatusListener = (s: LaserStatus, info?: string) => void;
/** Živá telemetrie přístroje Techta: náklon, úhel ramene úhloměru a baterie (u cizích dálkoměrů se neposílá). */
export interface DeviceTelemetry {
  pitchDeg?: number;
  rollDeg?: number;
  /** úhel sklopného ramene úhloměru 0–360° */
  angleDeg?: number;
  battery?: number;
  lowBattery?: boolean;
  fromRear?: boolean;
}
type TelemetryListener = (t: DeviceTelemetry) => void;

const listeners = new Set<Listener>();
const telemetryListeners = new Set<TelemetryListener>();
let telemetry: DeviceTelemetry = {};
export const onTelemetry = (fn: TelemetryListener) => {
  telemetryListeners.add(fn);
  fn(telemetry);
  return () => {
    telemetryListeners.delete(fn);
  };
};
const emitTelemetry = (t: DeviceTelemetry) => {
  const defined = Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined));
  telemetry = { ...telemetry, ...defined };
  telemetryListeners.forEach((f) => f(telemetry));
};
const statusListeners = new Set<StatusListener>();
let status: LaserStatus = 'disconnected';
let statusInfo: string | undefined;
let current: LaserDevice | null = null;

export const onMeasurement = (fn: Listener) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const onLaserStatus = (fn: StatusListener) => {
  statusListeners.add(fn);
  fn(status, statusInfo);
  return () => {
    statusListeners.delete(fn);
  };
};
const setStatus = (s: LaserStatus, info?: string) => {
  status = s;
  statusInfo = info;
  if (s !== 'connected') {
    telemetry = {};
    telemetryListeners.forEach((f) => f(telemetry));
  }
  statusListeners.forEach((f) => f(s, info));
};
/** Rozešle naměřenou délku (mm) všem posluchačům – volají ji ovladače i simulace. */
export const emitMeasurement = (mm: number, source: MeasureSource = 'laser') => {
  const v = Math.round(mm);
  if (v > 0 && v < 300000) listeners.forEach((f) => f(v, source));
};

/* ------------------------------------------------------------------ profily zařízení */

interface Reading {
  mm?: number;
  source?: DistanceSource;
  telemetry?: DeviceTelemetry;
}

interface Profile {
  id: string;
  label: string;
  service: string;
  characteristic: string;
  /** volitelný příkaz pro zapnutí automatického odesílání */
  enable?: { characteristic: string; bytes: number[] };
  parse(dv: DataView): Reading | null;
}

/** Zpracuje paket TLP – společné pro skutečný přístroj i simulaci. */
let lastSeq = -1;
function handleTlp(dv: DataView): Reading | null {
  const r = decodeMeasurement(dv);
  if (!r || r.seq === lastSeq) return null; // duplicitní notifikace po obnovení spojení
  lastSeq = r.seq;
  return {
    mm: r.error ? undefined : r.distanceMm,
    source: r.source,
    telemetry: { pitchDeg: r.pitchDeg, rollDeg: r.rollDeg, angleDeg: r.angleDeg, battery: r.battery, lowBattery: r.lowBattery, fromRear: r.fromRear },
  };
}

const PROFILES: Profile[] = [
  {
    id: 'techta-tm3',
    label: 'Techta TM 3',
    service: TLP_SERVICE,
    characteristic: TLP_MEASUREMENT,
    parse: handleTlp,
  },
  {
    id: 'bosch-glm',
    label: 'Bosch GLM (50C, 100C…)',
    service: '02a6c0d0-0451-4000-b000-fb3210111989',
    characteristic: '02a6c0d1-0451-4000-b000-fb3210111989',
    enable: { characteristic: '02a6c0d1-0451-4000-b000-fb3210111989', bytes: [0xc0, 0x55, 0x02, 0x01, 0x00, 0x1a] },
    parse: (dv) => (dv.byteLength >= 11 ? { mm: dv.getFloat32(7, true) * 1000 } : null),
  },
  {
    id: 'leica-disto',
    label: 'Leica DISTO (D2, D110, X3…)',
    service: '3ab10100-f831-4395-b29d-570977d5bf94',
    characteristic: '3ab10101-f831-4395-b29d-570977d5bf94',
    parse: (dv) => (dv.byteLength >= 4 ? { mm: dv.getFloat32(0, true) * 1000 } : null),
  },
];

function deliver(prof: Profile, dv: DataView) {
  const r = prof.parse(dv);
  if (r?.telemetry) emitTelemetry(r.telemetry);
  if (r?.mm !== undefined && Number.isFinite(r.mm)) emitMeasurement(r.mm, r.source ?? 'laser');
}

export const isNativeApp = () => Capacitor.isNativePlatform();
export const bluetoothSupported = () => isNativeApp() || (typeof navigator !== 'undefined' && 'bluetooth' in navigator);

/* ------------------------------------------------------------------ nativní aplikace (CoreBluetooth) */

class NativeBleLaser implements LaserDevice {
  name = 'Bluetooth přístroj';
  private deviceId: string | null = null;
  constructor(private onlyTechta: boolean) {}

  async connect() {
    setStatus('connecting');
    try {
      await BleClient.initialize({ androidNeverForLocation: true });
      const dev = await BleClient.requestDevice(this.onlyTechta ? { services: [TLP_SERVICE] } : { optionalServices: PROFILES.map((p) => p.service) });
      this.deviceId = dev.deviceId;
      this.name = dev.name ?? this.name;
      await BleClient.connect(dev.deviceId, () => setStatus('disconnected'));
      for (const prof of PROFILES) {
        try {
          await BleClient.startNotifications(dev.deviceId, prof.service, prof.characteristic, (dv) => deliver(prof, dv));
          if (prof.enable) await BleClient.write(dev.deviceId, prof.service, prof.enable.characteristic, numbersToDataView(prof.enable.bytes));
          setStatus('connected', `${this.name} · ${prof.label}`);
          return;
        } catch {
          /* zkusíme další profil */
        }
      }
      throw new Error('Zařízení nemá známou měřicí službu.');
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      setStatus('error', /cancel/i.test(msg) ? 'Výběr přístroje zrušen.' : /unauthori|denied|disabled|off/i.test(msg) ? 'Bluetooth je vypnutý nebo aplikace nemá povolení (Nastavení → Techta Plan → Bluetooth).' : msg);
      throw e;
    }
  }
  disconnect() {
    if (this.deviceId) BleClient.disconnect(this.deviceId).catch(() => undefined);
    setStatus('disconnected');
  }
}

/* ------------------------------------------------------------------ prohlížeč (Web Bluetooth) */

/* Minimální typy Web Bluetooth (nejsou součástí lib.dom) */
interface BtChar {
  startNotifications(): Promise<BtChar>;
  addEventListener(t: 'characteristicvaluechanged', f: (e: Event) => void): void;
  writeValue(v: BufferSource): Promise<void>;
  value?: DataView;
}
interface BtDevice {
  name?: string;
  gatt?: { connect(): Promise<BtServer>; disconnect(): void; connected: boolean };
  addEventListener(t: 'gattserverdisconnected', f: () => void): void;
}
interface BtServer {
  getPrimaryService(uuid: string): Promise<{ getCharacteristic(uuid: string): Promise<BtChar> }>;
}

class WebBluetoothLaser implements LaserDevice {
  name = 'Bluetooth přístroj';
  private device: BtDevice | null = null;

  async connect() {
    if (!bluetoothSupported()) {
      setStatus('unsupported', 'Prohlížeč nepodporuje Web Bluetooth. Použij aplikaci Techta Plan pro iPad nebo režim klávesnice.');
      throw new Error('unsupported');
    }
    setStatus('connecting');
    try {
      const bt = (navigator as unknown as { bluetooth: { requestDevice(o: unknown): Promise<BtDevice> } }).bluetooth;
      this.device = await bt.requestDevice({
        filters: [{ services: [TLP_SERVICE] }, { namePrefix: 'Techta' }, { namePrefix: 'GLM' }, { namePrefix: 'DISTO' }, { namePrefix: 'Bosch' }, { namePrefix: 'PLR' }],
        optionalServices: [...PROFILES.map((p) => p.service), 'battery_service'],
      });
      this.name = this.device.name ?? this.name;
      const server = await this.device.gatt!.connect();
      this.device.addEventListener('gattserverdisconnected', () => setStatus('disconnected'));
      for (const prof of PROFILES) {
        try {
          const svc = await server.getPrimaryService(prof.service);
          const ch = await svc.getCharacteristic(prof.characteristic);
          await ch.startNotifications();
          ch.addEventListener('characteristicvaluechanged', (e) => {
            const dv = (e.target as unknown as BtChar).value;
            if (dv) deliver(prof, dv);
          });
          if (prof.enable) {
            const en = await svc.getCharacteristic(prof.enable.characteristic);
            await en.writeValue(new Uint8Array(prof.enable.bytes));
          }
          setStatus('connected', `${this.name} · ${prof.label}`);
          return;
        } catch {
          /* zkusíme další profil */
        }
      }
      throw new Error('Zařízení nemá známou měřicí službu.');
    } catch (e) {
      setStatus('error', (e as Error).message);
      throw e;
    }
  }
  disconnect() {
    this.device?.gatt?.disconnect();
    setStatus('disconnected');
  }
}

/* ------------------------------------------------------------------ simulace */

/** Simulace přístroje Techta TM 3 – posílá skutečně zakódované pakety TLP, takže
 * aplikace i bez hardwaru prochází stejnou cestou jako se skutečným přístrojem. */
class SimulatedLaser implements LaserDevice {
  name = 'Techta TM 3 (simulace)';
  seq = 0;
  battery = 87;
  pitch = 0;
  angle = 90;
  async connect() {
    setStatus('connected', this.name);
    this.send({});
  }
  disconnect() {
    setStatus('disconnected');
  }
  send(p: { distanceMm?: number; source?: DistanceSource; pitchDeg?: number; angleDeg?: number }) {
    this.seq = (this.seq + 1) & 0xffff;
    if (p.pitchDeg !== undefined) this.pitch = p.pitchDeg;
    if (p.angleDeg !== undefined) this.angle = p.angleDeg;
    const pkt = encodeMeasurement({
      seq: this.seq,
      distanceMm: p.distanceMm,
      source: p.source,
      pitchDeg: this.pitch + (Math.random() - 0.5) * 0.1,
      rollDeg: (Math.random() - 0.5) * 0.4,
      angleDeg: this.angle,
      battery: this.battery,
    });
    const r = handleTlp(new DataView(pkt.buffer));
    if (r?.telemetry) emitTelemetry(r.telemetry);
    if (r?.mm !== undefined) emitMeasurement(r.mm, r.source);
  }
}

/** techta = jen přístroje Techta, other = libovolný BLE dálkoměr (Bosch, Leica), simulated = bez hardwaru */
export async function connectLaser(kind: 'techta' | 'other' | 'simulated') {
  current?.disconnect();
  current = kind === 'simulated' ? new SimulatedLaser() : isNativeApp() ? new NativeBleLaser(kind === 'techta') : new WebBluetoothLaser();
  await current.connect();
}
export const disconnectLaser = () => {
  current?.disconnect();
  current = null;
};
export const laserStatus = () => status;
export const isSimulated = () => current instanceof SimulatedLaser;

/** Simulace měření délky: reálná hodnota ± šum (laser ~2 mm, metr ~1 mm). */
export const simulateMeasurement = (approxMm: number, source: DistanceSource = 'laser') => {
  const v = approxMm + (Math.random() - 0.5) * (source === 'tape' ? 2 : 4);
  if (current instanceof SimulatedLaser) current.send({ distanceMm: v, source });
  else emitMeasurement(v, source);
};
/** Simulace sklonoměru – náklon přístroje položeného na prvek. */
export const simulateTilt = (deg: number) => {
  if (current instanceof SimulatedLaser) current.send({ pitchDeg: deg });
};
/** Simulace úhloměru – rameno přiložené do rohu. */
export const simulateAngle = (deg: number) => {
  if (current instanceof SimulatedLaser) current.send({ angleDeg: deg });
};

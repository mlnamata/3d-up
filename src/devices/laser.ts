/**
 * Napojení Bluetooth laserových dálkoměrů přes Web Bluetooth API.
 * Primární zařízení je Techta Laser TL 50 (vlastní protokol TLP – techtaProtocol.ts),
 * podporované jsou i Bosch GLM a Leica DISTO.
 *
 * Podpora prohlížečů: Chrome/Edge (Android, desktop), na iPadu prohlížeč Bluefy.
 * Safari na iPadOS Web Bluetooth nepodporuje – tam použij:
 *   a) režim „klávesnice“ (HID) – Leica DISTO a některé Bosch GLM umí posílat hodnotu jako stisky kláves,
 *      numerická klávesnice v aplikaci je zachytí, nebo
 *   b) simulaci pro testování.
 *
 * UUID služeb vychází z veřejně zdokumentovaných open-source integrací; před nasazením
 * je ověř s konkrétním modelem a verzí firmware.
 */

import { TLP_MEASUREMENT, TLP_SERVICE, decodeMeasurement, encodeMeasurement } from './techtaProtocol';

export type LaserStatus = 'disconnected' | 'connecting' | 'connected' | 'unsupported' | 'error';

export interface LaserDevice {
  readonly name: string;
  connect(): Promise<void>;
  disconnect(): void;
}

type Listener = (mm: number) => void;
type StatusListener = (s: LaserStatus, info?: string) => void;
/** Telemetrie přístroje Techta: náklon a baterie (u cizích dálkoměrů se neposílá). */
export interface DeviceTelemetry {
  pitchDeg?: number;
  rollDeg?: number;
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
  telemetry = { ...telemetry, ...t };
  telemetryListeners.forEach((f) => f(telemetry));
};
const statusListeners = new Set<StatusListener>();
let status: LaserStatus = 'disconnected';
let current: LaserDevice | null = null;

export const onMeasurement = (fn: Listener) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const onLaserStatus = (fn: StatusListener) => {
  statusListeners.add(fn);
  fn(status);
  return () => {
    statusListeners.delete(fn);
  };
};
const setStatus = (s: LaserStatus, info?: string) => {
  status = s;
  if (s !== 'connected') {
    telemetry = {};
    telemetryListeners.forEach((f) => f(telemetry));
  }
  statusListeners.forEach((f) => f(s, info));
};
/** Rozešle naměřenou hodnotu (mm) všem posluchačům – volají ji ovladače i simulace. */
export const emitMeasurement = (mm: number) => {
  const v = Math.round(mm);
  if (v > 0 && v < 300000) listeners.forEach((f) => f(v));
};

/* ------------------------------------------------------------------ profily zařízení */

interface Reading {
  mm?: number;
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
    telemetry: { pitchDeg: r.pitchDeg, rollDeg: r.rollDeg, battery: r.battery, lowBattery: r.lowBattery, fromRear: r.fromRear },
  };
}

const PROFILES: Profile[] = [
  {
    id: 'techta-tl50',
    label: 'Techta Laser TL 50',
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

export const bluetoothSupported = () => typeof navigator !== 'undefined' && 'bluetooth' in navigator;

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
  name = 'Bluetooth dálkoměr';
  private device: BtDevice | null = null;

  async connect() {
    if (!bluetoothSupported()) {
      setStatus('unsupported', 'Prohlížeč nepodporuje Web Bluetooth (Safari na iPadu). Použij Bluefy nebo režim klávesnice.');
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
            if (!dv) return;
            const r = prof.parse(dv);
            if (r?.telemetry) emitTelemetry(r.telemetry);
            if (r?.mm !== undefined && Number.isFinite(r.mm)) emitMeasurement(r.mm);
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

/** Simulace přístroje Techta Laser TL 50 – posílá skutečně zakódované pakety TLP, takže
 * aplikace i bez hardwaru prochází stejnou cestou jako se skutečným přístrojem. */
class SimulatedLaser implements LaserDevice {
  name = 'Techta Laser TL 50 (simulace)';
  seq = 0;
  battery = 87;
  pitch = 0;
  async connect() {
    setStatus('connected', this.name);
    this.send({});
  }
  disconnect() {
    setStatus('disconnected');
  }
  send(p: { distanceMm?: number; pitchDeg?: number }) {
    this.seq = (this.seq + 1) & 0xffff;
    if (p.pitchDeg !== undefined) this.pitch = p.pitchDeg;
    const pkt = encodeMeasurement({ seq: this.seq, distanceMm: p.distanceMm, pitchDeg: this.pitch + (Math.random() - 0.5) * 0.1, rollDeg: (Math.random() - 0.5) * 0.4, battery: this.battery });
    const r = handleTlp(new DataView(pkt.buffer));
    if (r?.telemetry) emitTelemetry(r.telemetry);
    if (r?.mm !== undefined) emitMeasurement(r.mm);
  }
}

export async function connectLaser(kind: 'bluetooth' | 'simulated') {
  current?.disconnect();
  current = kind === 'bluetooth' ? new WebBluetoothLaser() : new SimulatedLaser();
  await current.connect();
}
export const disconnectLaser = () => {
  current?.disconnect();
  current = null;
};
export const laserStatus = () => status;
export const isSimulated = () => current instanceof SimulatedLaser;

/** Simulace měření: reálná hodnota ± šum ~2 mm (jako skutečný dálkoměr). */
export const simulateMeasurement = (approxMm: number) => {
  const v = approxMm + (Math.random() - 0.5) * 4;
  if (current instanceof SimulatedLaser) current.send({ distanceMm: v });
  else emitMeasurement(v);
};
/** Simulace sklonoměru TL 50 – náklon přístroje položeného na prvek. */
export const simulateTilt = (deg: number) => {
  if (current instanceof SimulatedLaser) current.send({ pitchDeg: deg });
};

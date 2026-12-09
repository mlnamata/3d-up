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
import { BleClient, numberToUUID, numbersToDataView } from '@capacitor-community/bluetooth-le';
import { DIS_FIRMWARE, DIS_SERIAL, DIS_SERVICE, TLP_CONTROL, TLP_MEASUREMENT, TLP_SERVICE, decodeMeasurement, encodeMeasurement, type DistanceSource } from './techtaProtocol';

export type { DistanceSource } from './techtaProtocol';
/** Odkud je délka: laser / metr přístroje, nebo kamera iPadu. */
export type MeasureSource = DistanceSource | 'camera';
export type LaserStatus = 'disconnected' | 'connecting' | 'connected' | 'unsupported' | 'error';

export interface LaserDevice {
  readonly name: string;
  connect(): Promise<void>;
  disconnect(): void;
  /** zápis do charakteristiky Control (jen přístroje Techta) */
  send?(bytes: Uint8Array): Promise<void>;
}

/* ------------------------------------------------------------------ připojený přístroj (pro správu zařízení) */

export type DeviceModel = 'techta-tm3' | 'bosch-glm' | 'leica-disto' | 'other';
export interface ConnectedDevice {
  /** stabilní identifikátor: sériové číslo, jinak Bluetooth ID */
  id: string;
  name: string;
  model: DeviceModel;
  firmware?: string;
  serial?: string;
  simulated: boolean;
  /** přijímá příkazy (nastavení, pípnutí) – jen protokol TLP */
  controllable: boolean;
  /** Bluetooth ID v tomto iPadu – pro automatické znovupřipojení */
  bleId?: string;
}
let device: ConnectedDevice | null = null;
const deviceListeners = new Set<(d: ConnectedDevice | null) => void>();
export const onDevice = (fn: (d: ConnectedDevice | null) => void) => {
  deviceListeners.add(fn);
  fn(device);
  return () => {
    deviceListeners.delete(fn);
  };
};
export const connectedDevice = () => device;
const announce = (d: ConnectedDevice | null) => {
  device = d;
  deviceListeners.forEach((f) => f(d));
};
const decodeText = (dv: DataView) => new TextDecoder().decode(new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength)).replace(/\0+$/, '').trim();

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
export const currentTelemetry = () => telemetry;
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
    if (device) announce(null);
  }
  statusListeners.forEach((f) => f(s, info));
};
/** Korekce délky (mm) podle kontroly přesnosti připojeného přístroje – nastavuje ji správa zařízení. */
let correction: Partial<Record<MeasureSource, number>> = {};
export const setMeasurementCorrection = (c: Partial<Record<MeasureSource, number>>) => {
  correction = c;
};

export interface Measured {
  mm: number;
  source: MeasureSource;
  /** hodnota před korekcí */
  raw: number;
}
type Interceptor = (m: Measured) => void;
const interceptors: Interceptor[] = [];
/**
 * Dokud je aktivní, naměřené délky nejdou do výkresu, ale sem
 * (měřicí nástroje, kontrola přesnosti). Vrací funkci pro ukončení.
 */
export const interceptMeasurements = (fn: Interceptor) => {
  interceptors.push(fn);
  return () => {
    const i = interceptors.lastIndexOf(fn);
    if (i >= 0) interceptors.splice(i, 1);
  };
};

/** Rozešle naměřenou délku (mm) – volají ji ovladače i simulace. */
export const emitMeasurement = (mm: number, source: MeasureSource = 'laser') => {
  const raw = Math.round(mm * 10) / 10;
  if (!(raw > 0 && raw < 300000)) return;
  const v = Math.round((raw + (correction[source] ?? 0)) * 10) / 10;
  const top = interceptors[interceptors.length - 1];
  if (top) {
    top({ mm: v, source, raw });
    return;
  }
  const r = Math.round(v);
  listeners.forEach((f) => f(r, source));
};

/** Další naměřená délka se nezapíše do výkresu, ale vrátí se sem (kontrola přesnosti). */
export function captureNextMeasurement(): { result: Promise<Measured>; cancel: () => void } {
  let cancel = () => {};
  const result = new Promise<Measured>((resolve, reject) => {
    const stop = interceptMeasurements((m) => {
      stop();
      resolve(m);
    });
    cancel = () => {
      stop();
      reject(new Error('cancelled'));
    };
  });
  return { result, cancel };
}

/* ------------------------------------------------------------------ profily zařízení */

interface Reading {
  mm?: number;
  source?: DistanceSource;
  telemetry?: DeviceTelemetry;
}

interface Profile {
  id: string;
  model: DeviceModel;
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
    model: 'techta-tm3',
    label: 'Techta TM 3',
    service: TLP_SERVICE,
    characteristic: TLP_MEASUREMENT,
    parse: handleTlp,
  },
  {
    id: 'bosch-glm',
    model: 'bosch-glm',
    label: 'Bosch GLM (50C, 100C…)',
    service: '02a6c0d0-0451-4000-b000-fb3210111989',
    characteristic: '02a6c0d1-0451-4000-b000-fb3210111989',
    enable: { characteristic: '02a6c0d1-0451-4000-b000-fb3210111989', bytes: [0xc0, 0x55, 0x02, 0x01, 0x00, 0x1a] },
    parse: (dv) => (dv.byteLength >= 11 ? { mm: dv.getFloat32(7, true) * 1000 } : null),
  },
  {
    id: 'leica-disto',
    model: 'leica-disto',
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
  private tlp = false;
  constructor(private target: { deviceId: string; name?: string }) {}

  async connect() {
    setStatus('connecting', this.target.name);
    try {
      await BleClient.initialize({ androidNeverForLocation: true });
      // přístroj vybraný v našem okně hledání (vlastní okno místo systémového – to na iPadu nejde zavřít)
      const dev = { deviceId: this.target.deviceId, name: this.target.name };
      this.deviceId = dev.deviceId;
      this.name = dev.name ?? this.name;
      await withTimeout(BleClient.connect(dev.deviceId, () => setStatus('disconnected')), 15000, 'Přístroj neodpovídá – je zapnutý a blízko iPadu?');
      for (const prof of PROFILES) {
        try {
          await BleClient.startNotifications(dev.deviceId, prof.service, prof.characteristic, (dv) => deliver(prof, dv));
          if (prof.enable) await BleClient.write(dev.deviceId, prof.service, prof.enable.characteristic, numbersToDataView(prof.enable.bytes));
          const read = (c: number) => BleClient.read(dev.deviceId, numberToUUID(DIS_SERVICE), numberToUUID(c)).then(decodeText).catch(() => undefined);
          const serial = await read(DIS_SERIAL);
          const firmware = await read(DIS_FIRMWARE);
          this.tlp = prof.model === 'techta-tm3';
          setStatus('connected', `${this.name} · ${prof.label}`);
          announce({ id: serial || dev.deviceId, name: this.name, model: prof.model, firmware, serial, simulated: false, controllable: this.tlp, bleId: dev.deviceId });
          return;
        } catch {
          /* zkusíme další profil */
        }
      }
      await BleClient.disconnect(dev.deviceId).catch(() => undefined);
      throw new Error('Tohle zařízení není podporovaný dálkoměr (Techta TM 3, Bosch GLM, Leica DISTO).');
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
  async send(bytes: Uint8Array) {
    if (!this.deviceId || !this.tlp) throw new Error('Přístroj nepřijímá příkazy.');
    await BleClient.write(this.deviceId, TLP_SERVICE, TLP_CONTROL, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  }
}

const withTimeout = <T,>(p: Promise<T>, ms: number, msg: string) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);

/* ------------------------------------------------------------------ hledání přístrojů (aplikace) */

export interface FoundDevice {
  deviceId: string;
  name: string;
  rssi?: number;
  /** rozpoznaný model; null = neznámé zařízení */
  model: DeviceModel | null;
}

/** Pozná dálkoměr podle inzerované služby nebo jména. */
export const recognizeDevice = (name: string, uuids: string[] = []): DeviceModel | null => {
  const u = uuids.map((x) => x.toLowerCase());
  if (u.includes(TLP_SERVICE) || /techta|\btm ?3\b/i.test(name)) return 'techta-tm3';
  if (u.includes(PROFILES[1].service) || /\bglm\b|bosch/i.test(name)) return 'bosch-glm';
  if (u.includes(PROFILES[2].service) || /disto|leica/i.test(name)) return 'leica-disto';
  return null;
};

/**
 * Spustí hledání Bluetooth zařízení v okolí. Vrací funkci pro zastavení.
 * Hlásí i neznámá pojmenovaná zařízení – dálkoměry jiných značek často neinzerují službu.
 */
export async function scanDevices(onFound: (d: FoundDevice) => void): Promise<() => Promise<void>> {
  await BleClient.initialize({ androidNeverForLocation: true });
  if (!(await BleClient.isEnabled().catch(() => true))) throw new Error('Bluetooth je vypnutý – zapni ho v Ovládacím centru iPadu.');
  await BleClient.requestLEScan({}, (r) => {
    const name = r.localName || r.device.name;
    if (!name) return; // bezejmenná zařízení (sluchátka, hodinky…) nezobrazujeme
    onFound({ deviceId: r.device.deviceId, name, rssi: r.rssi, model: recognizeDevice(name, r.uuids) });
  });
  return () => BleClient.stopLEScan().catch(() => undefined);
}
export const openBluetoothSettings = () => BleClient.openAppSettings().catch(() => undefined);

/* ------------------------------------------------------------------ prohlížeč (Web Bluetooth) */

/* Minimální typy Web Bluetooth (nejsou součástí lib.dom) */
interface BtChar {
  startNotifications(): Promise<BtChar>;
  readValue(): Promise<DataView>;
  addEventListener(t: 'characteristicvaluechanged', f: (e: Event) => void): void;
  writeValue(v: BufferSource): Promise<void>;
  value?: DataView;
}
interface BtDevice {
  id?: string;
  name?: string;
  gatt?: { connect(): Promise<BtServer>; disconnect(): void; connected: boolean };
  addEventListener(t: 'gattserverdisconnected', f: () => void): void;
}
interface BtServer {
  getPrimaryService(uuid: string | number): Promise<{ getCharacteristic(uuid: string | number): Promise<BtChar> }>;
}

class WebBluetoothLaser implements LaserDevice {
  name = 'Bluetooth přístroj';
  private device: BtDevice | null = null;
  private control: BtChar | null = null;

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
        optionalServices: [...PROFILES.map((p) => p.service), 'battery_service', 'device_information'],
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
          if (prof.model === 'techta-tm3') this.control = await svc.getCharacteristic(TLP_CONTROL).catch(() => null);
          const dis = await server.getPrimaryService(DIS_SERVICE).catch(() => null);
          const read = (c: number) => (dis ? dis.getCharacteristic(c).then((ch) => ch.readValue()).then(decodeText).catch(() => undefined) : Promise.resolve(undefined));
          const serial = await read(DIS_SERIAL);
          const firmware = await read(DIS_FIRMWARE);
          setStatus('connected', `${this.name} · ${prof.label}`);
          announce({ id: serial || this.device.id || this.name, name: this.name, model: prof.model, firmware, serial, simulated: false, controllable: !!this.control });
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
  async send(bytes: Uint8Array) {
    if (!this.control) throw new Error('Přístroj nepřijímá příkazy.');
    await this.control.writeValue(new Uint8Array(bytes));
  }
}

/* ------------------------------------------------------------------ simulace */

/** Simulace přístroje Techta TM 3 – posílá skutečně zakódované pakety TLP, takže
 * aplikace i bez hardwaru prochází stejnou cestou jako se skutečným přístrojem. */
export const SIM_SERIAL = 'TM3-2026-00187';
let simFirmware = '0.9.2';
let simName = 'Techta TM 3 (simulace)';
let simTarget: number | null = null;
/** simulace má malou systematickou chybu, aby kontrola přesnosti a korekce měly co ukázat */
const simBias = 1.6;
/** Na co simulace „míří“ při měření z iPadu (kontrola přesnosti, vytyčování). null = náhodně. */
export const setSimulatedTarget = (mm: number | null) => {
  simTarget = mm;
};

class SimulatedLaser implements LaserDevice {
  name = simName;
  seq = 0;
  battery = 87;
  pitch = 0;
  angle = 90;
  async connect() {
    setStatus('connected', this.name);
    this.packet({});
    this.announce();
  }
  announce() {
    announce({ id: SIM_SERIAL, name: simName, model: 'techta-tm3', firmware: simFirmware, serial: SIM_SERIAL, simulated: true, controllable: true });
  }
  disconnect() {
    setStatus('disconnected');
  }
  async send(bytes: Uint8Array) {
    // simulace přijme všechny příkazy; přejmenování se projeví v Bluetooth jménu
    if (bytes[0] === 0x01) {
      // měření spuštěné z iPadu
      const target = simTarget ?? 800 + Math.random() * 3600;
      setTimeout(() => this.packet({ distanceMm: target + (Math.random() - 0.5) * 3 + simBias, source: 'laser' }), 250);
    }
    if (bytes[0] === 0x0d) {
      simName = new TextDecoder().decode(bytes.slice(1)) || simName;
      this.name = simName;
      setStatus('connected', simName);
      this.announce();
    }
    await new Promise((r) => setTimeout(r, 60));
  }
  packet(p: { distanceMm?: number; source?: DistanceSource; pitchDeg?: number; angleDeg?: number }) {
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
export async function connectLaser(kind: 'techta' | 'other' | 'simulated', target?: { deviceId: string; name?: string }) {
  userDisconnected = false;
  current?.disconnect();
  if (kind !== 'simulated' && isNativeApp() && !target) throw new Error('V aplikaci vyber přístroj v okně hledání.');
  current = kind === 'simulated' ? new SimulatedLaser() : target ? new NativeBleLaser(target) : new WebBluetoothLaser();
  await current.connect();
}
/** Uživatel přístroj odpojil sám – automatické připojení ho do dalšího spuštění aplikace nechá být. */
let userDisconnected = false;
export const wasDisconnectedByUser = () => userDisconnected;
export const disconnectLaser = () => {
  userDisconnected = true;
  current?.disconnect();
  current = null;
};
export const laserStatus = () => status;
export const isSimulated = () => current instanceof SimulatedLaser;

/** Simulace měření délky: reálná hodnota ± šum (laser ~2 mm, metr ~1 mm). */
export const simulateMeasurement = (approxMm: number, source: DistanceSource = 'laser') => {
  const v = approxMm + (Math.random() - 0.5) * (source === 'tape' ? 2 : 4);
  if (current instanceof SimulatedLaser) current.packet({ distanceMm: v, source });
  else emitMeasurement(v, source);
};
/** Simulace sklonoměru – náklon přístroje položeného na prvek. */
export const simulateTilt = (deg: number) => {
  if (current instanceof SimulatedLaser) current.packet({ pitchDeg: deg });
};
/** Simulace úhloměru – rameno přiložené do rohu. */
export const simulateAngle = (deg: number) => {
  if (current instanceof SimulatedLaser) current.packet({ angleDeg: deg });
};

/** Pošle příkaz připojenému přístroji Techta (nastavení, pípnutí…). Vrací false, když to nejde. */
export async function sendCommand(bytes: Uint8Array): Promise<boolean> {
  if (!current?.send || !device?.controllable) return false;
  try {
    await current.send(bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * Aktualizace firmware. Skutečné přístroje se budou aktualizovat přes Bluetooth (MCUboot / SMP) –
 * to přijde s první sérií. Simulace průběh předvede, aby šla vyzkoušet celá správa zařízení.
 */
export async function updateFirmware(version: string, onProgress: (pct: number) => void): Promise<void> {
  if (!(current instanceof SimulatedLaser)) throw new Error('Aktualizace přes Bluetooth bude k dispozici s první sérií přístrojů.');
  for (let p = 0; p <= 100; p += 5) {
    onProgress(p);
    await new Promise((r) => setTimeout(r, 70));
  }
  simFirmware = version;
  current.announce();
}

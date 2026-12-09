import { create } from 'zustand';
import type { ConnectedDevice, DeviceModel, MeasureSource } from '../devices/laser';
import { TlpCommand, compareVersions } from '../devices/techtaProtocol';

/**
 * Správa zařízení – evidence měřicích přístrojů firmy uložená v iPadu.
 * Přístroj se do evidence přidá sám při prvním připojení; pak se u něj vede stav baterie,
 * verze firmware, počet měření, kdy byl naposledy vidět, komu je svěřený a kontroly přesnosti.
 */

export interface DeviceSettings {
  /** referenční hrana: 0 přední, 1 zadní, 2 koncový kolík */
  reference: 0 | 1 | 2;
  /** jednotky na displeji přístroje: 0 mm, 1 cm, 2 m */
  unit: 0 | 1 | 2;
  /** automatické vypnutí v minutách */
  autoOff: number;
  sound: boolean;
  /** trvalý režim klávesnice (HID) pro práci bez aplikace */
  keyboard: boolean;
}

export interface AccuracyCheck {
  at: number;
  kind: 'distance' | 'angle';
  source: MeasureSource | 'angle';
  reference: number;
  measured: number;
  /** odchylka: mm u délky, ° u úhlu */
  deviation: number;
  ok: boolean;
}

export interface OwnedDevice {
  id: string;
  model: DeviceModel;
  /** jméno v aplikaci (a po zápisu i v Bluetooth) */
  name: string;
  serial?: string;
  firmware?: string;
  simulated?: boolean;
  addedAt: number;
  lastSeenAt: number;
  battery?: number;
  measurements: number;
  /** komu je přístroj svěřený */
  holder?: string;
  note?: string;
  settings: DeviceSettings;
  checks: AccuracyCheck[];
  /** korekce délky v mm (z kontroly přesnosti) – přičte se ke každému měření */
  correction?: { laser?: number; tape?: number };
  /** datum nákupu (YYYY-MM-DD) – hlídání záruky */
  purchasedAt?: string;
  /** Bluetooth ID v tomto iPadu – automatické připojení */
  bleId?: string;
  /** posledních 200 měření – export do CSV */
  log?: LogEntry[];
}

export interface LogEntry {
  at: number;
  mm: number;
  source: MeasureSource;
  /** u které zakázky se měřilo */
  project?: string;
}

export const DEFAULT_SETTINGS: DeviceSettings = { reference: 1, unit: 0, autoOff: 3, sound: true, keyboard: false };

export const MODEL_INFO: Record<DeviceModel, { name: string; tools: string; latestFirmware?: string }> = {
  'techta-tm3': { name: 'Techta TM 3', tools: 'laser · úhloměr · metr', latestFirmware: '1.0.0' },
  'bosch-glm': { name: 'Bosch GLM', tools: 'laser' },
  'leica-disto': { name: 'Leica DISTO', tools: 'laser' },
  other: { name: 'Bluetooth dálkoměr', tools: 'laser' },
};

/** Tolerance kontroly přesnosti. */
export const TOLERANCE = { laser: 2, tape: 1, camera: 15, angle: 0.3 } as const;
/** Kontrola přesnosti je doporučená jednou za půl roku (a po pádu přístroje). */
export const CHECK_INTERVAL_DAYS = 182;

export const updateAvailable = (d: OwnedDevice) => {
  const latest = MODEL_INFO[d.model].latestFirmware;
  return !!(latest && d.firmware && compareVersions(latest, d.firmware) > 0);
};
/** Záruka 24 měsíců od nákupu (u firmy 12 – zobrazujeme spotřebitelskou). */
export const WARRANTY_MONTHS = 24;
export const warrantyUntil = (d: OwnedDevice) => {
  if (!d.purchasedAt) return null;
  const t = new Date(d.purchasedAt + 'T00:00:00');
  if (isNaN(t.getTime())) return null;
  t.setMonth(t.getMonth() + WARRANTY_MONTHS);
  return t;
};
export const LOW_BATTERY = 15;

/** Měření do CSV (středník + desetinná čárka – otevře se rovnou v českém Excelu). */
export const logToCsv = (d: OwnedDevice) => {
  const src: Record<string, string> = { laser: 'laser', tape: 'metr', camera: 'kamera' };
  const rows = (d.log ?? []).map((e) =>
    [new Date(e.at).toLocaleString('cs-CZ'), String(e.mm).replace('.', ','), src[e.source] ?? e.source, (e.project ?? '').replace(/;/g, ',')].join(';'),
  );
  return '\uFEFF' + ['Čas;Délka (mm);Zdroj;Zakázka', ...rows].join('\r\n');
};

/** Korekce z kontroly: rozdíl referenční a naměřené délky; rozumná jen do ±10 mm. */
export const suggestedCorrection = (reference: number, measured: number) => {
  const c = Math.round((reference - measured) * 10) / 10;
  return Math.abs(c) <= 10 ? c : null;
};

export const lastCheck = (d: OwnedDevice) => d.checks[0];
export const checkDue = (d: OwnedDevice, now = Date.now()) => {
  const c = lastCheck(d);
  return !c || !c.ok || now - c.at > CHECK_INTERVAL_DAYS * 86400000;
};

/** Příkazy, kterými se nastavení zapíše do přístroje. */
export const settingsCommands = (s: DeviceSettings): Uint8Array[] => [
  TlpCommand.reference(s.reference),
  TlpCommand.displayUnit(s.unit),
  TlpCommand.autoOff(s.autoOff),
  TlpCommand.sound(s.sound),
  TlpCommand.keyboardMode(s.keyboard),
];

const KEY = 'techta.devices';
const load = (): OwnedDevice[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

interface DeviceState {
  devices: OwnedDevice[];
  /** id přístroje, který je právě připojený */
  connectedId: string | null;
  /** otevřená obrazovka správy zařízení (null = zavřená, '' = seznam, id = detail) */
  open: string | null;
  setOpen(id: string | null): void;
  register(d: ConnectedDevice | null): OwnedDevice | null;
  seen(id: string, patch: { battery?: number; measured?: boolean }): void;
  /** naposledy připojený přístroj – rychlé znovupřipojení */
  lastConnectedId: string | null;
  /** připojovat známé přístroje automaticky, jakmile jsou v dosahu */
  autoConnect: boolean;
  setAutoConnect(v: boolean): void;
  update(id: string, patch: Partial<Pick<OwnedDevice, 'name' | 'holder' | 'note' | 'firmware' | 'purchasedAt' | 'correction'>>): void;
  log(id: string, e: LogEntry): void;
  clearLog(id: string): void;
  updateSettings(id: string, patch: Partial<DeviceSettings>): void;
  addCheck(id: string, c: AccuracyCheck): void;
  remove(id: string): void;
}

export const useDevices = create<DeviceState>((set, get) => {
  const save = (devices: OwnedDevice[]) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(devices));
    } catch {
      /* plné úložiště – evidence se neuloží, aplikace jede dál */
    }
    set({ devices });
  };
  const patchOne = (id: string, fn: (d: OwnedDevice) => OwnedDevice) => save(get().devices.map((d) => (d.id === id ? fn(d) : d)));
  return {
    devices: typeof localStorage === 'undefined' ? [] : load(),
    connectedId: null,
    lastConnectedId: typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY + '.last'),
    open: null,
    autoConnect: typeof localStorage === 'undefined' ? true : localStorage.getItem(KEY + '.auto') !== '0',
    setAutoConnect: (v) => {
      try {
        localStorage.setItem(KEY + '.auto', v ? '1' : '0');
      } catch {
        /* nevadí */
      }
      set({ autoConnect: v });
    },
    setOpen: (open) => set({ open }),
    register: (c) => {
      if (!c) {
        set({ connectedId: null });
        return null;
      }
      const now = Date.now();
      const existing = get().devices.find((d) => d.id === c.id);
      const dev: OwnedDevice = existing
        ? { ...existing, firmware: c.firmware ?? existing.firmware, serial: c.serial ?? existing.serial, bleId: c.bleId ?? existing.bleId, lastSeenAt: now }
        : {
            id: c.id,
            model: c.model,
            name: c.name,
            serial: c.serial,
            firmware: c.firmware,
            simulated: c.simulated,
            bleId: c.bleId,
            addedAt: now,
            lastSeenAt: now,
            measurements: 0,
            settings: { ...DEFAULT_SETTINGS },
            checks: [],
          };
      save(existing ? get().devices.map((d) => (d.id === c.id ? dev : d)) : [dev, ...get().devices]);
      try {
        localStorage.setItem(KEY + '.last', c.id);
      } catch {
        /* nevadí */
      }
      set({ connectedId: c.id, lastConnectedId: c.id });
      return dev;
    },
    seen: (id, { battery, measured }) =>
      patchOne(id, (d) => ({ ...d, lastSeenAt: Date.now(), battery: battery ?? d.battery, measurements: d.measurements + (measured ? 1 : 0) })),
    update: (id, patch) => patchOne(id, (d) => ({ ...d, ...patch })),
    updateSettings: (id, patch) => patchOne(id, (d) => ({ ...d, settings: { ...d.settings, ...patch } })),
    addCheck: (id, c) => patchOne(id, (d) => ({ ...d, checks: [c, ...d.checks].slice(0, 20) })),
    log: (id, e) => patchOne(id, (d) => ({ ...d, lastSeenAt: e.at, measurements: d.measurements + 1, log: [e, ...(d.log ?? [])].slice(0, 200) })),
    clearLog: (id) => patchOne(id, (d) => ({ ...d, log: [] })),
    remove: (id) => save(get().devices.filter((d) => d.id !== id)),
  };
});

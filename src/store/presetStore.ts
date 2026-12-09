import { create } from 'zustand';
import type { BeamProps, CabinetProps } from '../types';
import { uid } from '../lib/id';

/**
 * Předvolby materiálu – uložené nastavení skříně (deska, tloušťka, hloubka, sokl, hrany)
 * nebo tesařského prvku (průřez, role, spoje). Jedna předvolba může být výchozí pro nové prvky.
 */

export const CABINET_PRESET_KEYS = ['materialId', 'depth', 'plinth', 'edgeVisible', 'edgeHidden', 'grain'] as const;
export const BEAM_PRESET_KEYS = ['role', 'b', 'h', 'jointA', 'jointB'] as const;

export type CabinetPresetValues = Pick<CabinetProps, (typeof CABINET_PRESET_KEYS)[number]>;
export type BeamPresetValues = Pick<BeamProps, (typeof BEAM_PRESET_KEYS)[number]>;

export type Preset =
  | { id: string; kind: 'cabinet'; name: string; values: CabinetPresetValues }
  | { id: string; kind: 'beam'; name: string; values: BeamPresetValues };
export type PresetKind = Preset['kind'];

export const pickCabinet = (c: CabinetProps): CabinetPresetValues =>
  Object.fromEntries(CABINET_PRESET_KEYS.map((k) => [k, c[k]])) as CabinetPresetValues;
export const pickBeam = (b: BeamProps): BeamPresetValues => Object.fromEntries(BEAM_PRESET_KEYS.map((k) => [k, b[k]])) as BeamPresetValues;

/** Odpovídá prvek předvolbě? (pro zvýraznění aktivní předvolby) */
export const matches = (p: Preset, v: Record<string, unknown>) => Object.entries(p.values).every(([k, x]) => v[k] === x);

const KEY = 'techta.presets';
interface Saved {
  presets: Preset[];
  defaults: Partial<Record<PresetKind, string>>;
}
const load = (): Saved => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && Array.isArray(v.presets)) return { presets: v.presets, defaults: v.defaults ?? {} };
  } catch {
    /* poškozená data – začneme znovu */
  }
  return { presets: [], defaults: {} };
};

interface PresetState extends Saved {
  add(p: Omit<Preset, 'id'>): Preset;
  remove(id: string): void;
  rename(id: string, name: string): void;
  setDefault(kind: PresetKind, id: string | null): void;
}

export const usePresets = create<PresetState>((set, get) => {
  const save = (s: Saved) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* plné úložiště */
    }
    set(s);
  };
  const cur = () => ({ presets: get().presets, defaults: get().defaults });
  return {
    ...(typeof localStorage === 'undefined' ? { presets: [], defaults: {} } : load()),
    add: (p) => {
      const n = { ...p, id: uid() } as Preset;
      save({ ...cur(), presets: [...get().presets, n] });
      return n;
    },
    remove: (id) => {
      const d = { ...get().defaults };
      (Object.keys(d) as PresetKind[]).forEach((k) => d[k] === id && delete d[k]);
      save({ presets: get().presets.filter((p) => p.id !== id), defaults: d });
    },
    rename: (id, name) => save({ ...cur(), presets: get().presets.map((p) => (p.id === id ? { ...p, name } : p)) }),
    setDefault: (kind, id) => {
      const d = { ...get().defaults };
      if (id) d[kind] = id;
      else delete d[kind];
      save({ ...cur(), defaults: d });
    },
  };
});

/** Hodnoty výchozí předvolby pro nové prvky (nebo prázdný objekt). */
export function defaultPresetValues(kind: 'cabinet'): Partial<CabinetPresetValues>;
export function defaultPresetValues(kind: 'beam'): Partial<BeamPresetValues>;
export function defaultPresetValues(kind: PresetKind) {
  const s = usePresets.getState();
  const p = s.presets.find((x) => x.id === s.defaults[kind] && x.kind === kind);
  return p ? { ...p.values } : {};
}

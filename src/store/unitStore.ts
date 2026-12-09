import { create } from 'zustand';

/** Jednotka, ve které se zobrazují a zadávají délky. Uvnitř se vše počítá v mm. */
export type Unit = 'mm' | 'cm' | 'm';
export const UNITS: Unit[] = ['mm', 'cm', 'm'];
export const UNIT_FACTOR: Record<Unit, number> = { mm: 1, cm: 10, m: 1000 };
const DIGITS: Record<Unit, number> = { mm: 0, cm: 1, m: 3 };
const KEY = 'dimUnit';

const load = (): Unit => {
  try {
    const u = localStorage.getItem(KEY) as Unit | null;
    return u && UNITS.includes(u) ? u : 'mm';
  } catch {
    return 'mm';
  }
};

export const useUnit = create<{ unit: Unit; setUnit: (u: Unit) => void; cycle: () => void }>((set, get) => ({
  unit: load(),
  setUnit: (unit) => {
    try {
      localStorage.setItem(KEY, unit);
    } catch {
      /* soukromý režim */
    }
    set({ unit });
  },
  cycle: () => get().setUnit(UNITS[(UNITS.indexOf(get().unit) + 1) % UNITS.length]),
}));

const fmt = new Map<number, Intl.NumberFormat>();
const nf = (d: number) => {
  let f = fmt.get(d);
  if (!f) fmt.set(d, (f = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: d })));
  return f;
};

/** Délka v mm → text ve zvolené jednotce („2 400“, „240“, „2,4“). */
export const lenIn = (vMm: number, unit: Unit, withUnit = false): string => {
  const v = (Number.isFinite(vMm) ? vMm : 0) / UNIT_FACTOR[unit];
  const t = nf(DIGITS[unit]).format(unit === 'mm' ? Math.round(v) : v);
  return withUnit ? `${t} ${unit}` : t;
};
/** Totéž pro aktuální jednotku (mimo React – komponenta si musí odebírat `useUnit`). */
export const len = (vMm: number, withUnit = false) => lenIn(vMm, useUnit.getState().unit, withUnit);
/** Hodnota pro editační pole: bez mezer tisíců, desetinná čárka. */
export const toField = (vMm: number, unit: Unit) => String(Math.round((vMm / UNIT_FACTOR[unit]) * 10 ** DIGITS[unit]) / 10 ** DIGITS[unit]).replace('.', ',');

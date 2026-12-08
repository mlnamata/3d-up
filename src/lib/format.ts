/** Formátování čísel a jednotek pro češtinu. */

const nf = (digits: number) =>
  new Intl.NumberFormat('cs-CZ', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const cache = new Map<number, Intl.NumberFormat>();
export const num = (v: number, digits = 0): string => {
  let f = cache.get(digits);
  if (!f) {
    f = nf(digits);
    cache.set(digits, f);
  }
  return f.format(Number.isFinite(v) ? v : 0);
};

export const mm = (v: number) => `${num(Math.round(v))} mm`;
export const m = (vMm: number, digits = 2) => `${num(vMm / 1000, digits)} m`;
export const m2 = (v: number, digits = 2) => `${num(v, digits)} m²`;
export const m3 = (v: number, digits = 3) => `${num(v, digits)} m³`;
export const kg = (v: number, digits = 1) => `${num(v, digits)} kg`;
export const czk = (v: number) => `${num(Math.round(v))} Kč`;
export const deg = (v: number, digits = 1) => `${num(v, digits)}°`;

export const dateTime = (ts: number) =>
  new Date(ts).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const date = (ts: number) => new Date(ts).toLocaleDateString('cs-CZ');

/** Převod uživatelského vstupu "1 250,5" → 1250.5 */
export const parseNum = (s: string): number | null => {
  const t = s.replace(/\s/g, '').replace(',', '.');
  if (t === '' || t === '-' || t === '.') return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
};

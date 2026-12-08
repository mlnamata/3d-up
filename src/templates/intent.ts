import type { Profession } from '../types';
import { TEMPLATES, type TemplateDef, type TemplatePreset, type TemplateValues } from './index';

/** Odstraní diakritiku a sjednotí velikost písmen – „Kuchyň“ = „kuchyn“. */
export const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

export interface IntentMatch {
  template: TemplateDef;
  preset?: TemplatePreset;
  score: number;
}

/**
 * Rozměry z volného textu v mm. „2,4 m“ → 2400, „240 cm“ → 2400, „2400“ → 2400, „240×260“ → 2400, 2600.
 * Čísla bez jednotky: do 30 = metry, do 600 = centimetry, jinak milimetry (jak se mluví na stavbě).
 */
export function parseDims(text: string): number[] {
  const out: number[] = [];
  const re = /(\d+(?:[.,]\d+)?)\s*(mm|cm|m(?![a-z]))?/gi;
  for (const m of text.matchAll(re)) {
    const n = parseFloat(m[1].replace(',', '.'));
    if (!Number.isFinite(n) || n <= 0) continue;
    const unit = m[2]?.toLowerCase();
    const mm = unit === 'mm' ? n : unit === 'cm' ? n * 10 : unit === 'm' ? n * 1000 : n <= 30 ? n * 1000 : n <= 600 ? n * 10 : n;
    out.push(Math.round(mm));
  }
  return out;
}

/** Slova z textu bez čísel a jednotek. */
const words = (text: string) =>
  fold(text)
    .replace(/\d+(?:[.,]\d+)?\s*(mm|cm|m\b)?/g, ' ')
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3);

/** Shoda slova s klíčovým slovem – i pro skloňované tvary („skříně“, „kuchyni“). */
function wordScore(w: string, kw: string): number {
  const k = fold(kw);
  if (k.includes(' ')) return 0;
  if (w === k) return 3;
  const stem = Math.min(w.length, k.length, 5);
  if (stem >= 4 && w.slice(0, stem) === k.slice(0, stem)) return 2;
  return 0;
}

function phraseScore(text: string, kws: string[]): number {
  const t = fold(text);
  const ws = words(text);
  let s = 0;
  for (const kw of kws) {
    const k = fold(kw);
    if (k.includes(' ')) {
      if (t.includes(k)) s += 4;
    } else {
      s += Math.max(0, ...ws.map((w) => wordScore(w, k)));
    }
  }
  return s;
}

/**
 * Najde šablony (a jejich varianty) podle popisu zakázky. Vlastní profese má malý bonus,
 * aby truhlář při slově „terasa“ dostal nejdřív svou šablonu, pokud nějakou má.
 */
export function matchIntent(text: string, profession?: Profession): IntentMatch[] {
  if (!words(text).length) return [];
  const out: IntentMatch[] = [];
  for (const t of TEMPLATES) {
    const base = phraseScore(text, [...t.keywords, t.name]);
    const bonus = profession && t.profession === profession ? 0.5 : 0;
    let best: IntentMatch | null = base > 0 ? { template: t, score: base + bonus } : null;
    for (const p of t.presets) {
      const ps = phraseScore(text, [...p.keywords, p.name]);
      if (ps > 0) {
        const m = { template: t, preset: p, score: base + ps + bonus + 0.1 };
        if (!best || m.score > best.score) best = m;
      }
    }
    if (best) out.push(best);
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Přiřadí rozměry z textu číselným otázkám šablony v pořadí `dimKeys`. */
export function dimsToValues(t: TemplateDef, dims: number[]): TemplateValues {
  const v: TemplateValues = {};
  t.dimKeys.forEach((k, i) => {
    if (dims[i] !== undefined) v[k] = dims[i];
  });
  // u kuchyně do L/U zadané třemi rozměry je zřejmé, jaký tvar člověk chce
  if (t.id === 'kitchen' && dims.length >= 2) v.shape = dims.length >= 3 ? 'U' : 'L';
  return v;
}

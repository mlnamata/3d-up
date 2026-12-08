import type { Drawing, Project } from '../types';
import type { BomLine, ProductionResult } from '../types/production';
import { computeJoiner } from './joiner';
import { computeCarpenter } from './carpenter';
import { computeBuilder } from './builder';

/**
 * Jednotný vstupní bod profesních enginů – přepínač profese mění výpočetní logiku.
 * Enginy jsou čisté funkce (bez vedlejších efektů) a dají se samostatně testovat.
 */
export function computeProduction(p: Project, drawing: Drawing = p.drawing): ProductionResult {
  const r =
    p.profession === 'joiner'
      ? computeJoiner(drawing, p.settings.joiner, p.site, p.partOverrides)
      : p.profession === 'carpenter'
        ? computeCarpenter(drawing, p.settings.carpenter)
        : computeBuilder(drawing, p.settings.builder, p.site);
  r.summary.push({ label: 'Hmotnost zakázky', value: `${Math.round(r.weightKg)} kg` });
  return r;
}

/** Položky mimo kusovník, které se vždy promítnou do kalkulace (doprava). */
export const fixedExtras = (): BomLine[] => [
  { key: 'transport', name: 'Doprava a manipulace', qty: 1, unit: 'paušál', group: 'labor' },
];

/** Otisk obsahu zakázky – změna geometrie nebo kót po podpisu podpis zneplatní. */
export function fingerprint(p: Project, drawing: Drawing = p.drawing): string {
  const data = JSON.stringify({
    e: drawing.entities,
    pr: p.profession,
    s: p.settings,
    o: p.partOverrides,
  });
  // FNV-1a 32bit ×2 (rychlý, stabilní, offline – nejde o kryptografický podpis)
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < data.length; i++) {
    const c = data.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')).toUpperCase();
}

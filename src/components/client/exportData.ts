import type { Project } from '../../types';
import type { ProductionResult } from '../../types/production';
import { toCsv } from '../../lib/download';

/** CSV nářezového plánu – formát běžně importovatelný do optimalizačních programů (středník, UTF-8 s BOM). */
export function cutListCsv(p: Project, r: ProductionResult): string {
  if (p.profession === 'carpenter') {
    return toCsv([
      ['Skupina', 'Prvek', 'Počet', 'Šířka [mm]', 'Výška [mm]', 'Osová délka [mm]', 'Výrobní délka [mm]', 'Řez A [°]', 'Řez B [°]', 'Poznámka'],
      ...r.parts.map((x) => [x.group, x.name, x.qty, x.width, x.thickness, x.length, x.cutLength, x.angleA ?? 0, x.angleB ?? 0, x.note ?? '']),
    ]);
  }
  return toCsv([
    ['Skupina', 'Dílec', 'Počet', 'Materiál', 'Tl. [mm]', 'Délka hotová', 'Šířka hotová', 'Délka řezná', 'Šířka řezná', 'Lety', 'Hrana L1', 'Hrana L2', 'Hrana W1', 'Hrana W2', 'Poznámka'],
    ...r.parts.map((x) => [x.group, x.name, x.qty, x.materialName, x.thickness, x.length, x.width, x.cutLength, x.cutWidth, x.grain === 'L' ? 'po délce' : x.grain === 'W' ? 'po šířce' : 'bez', ...x.edges, x.note ?? '']),
  ]);
}

export function bomCsv(_p: Project, r: ProductionResult): string {
  return toCsv([
    ['Skupina', 'Položka', 'Množství', 'Jednotka', 'Hmotnost [kg]', 'Poznámka'],
    ...r.bom.map((l) => [l.group, l.name, l.qty, l.unit, Math.round((l.weightKg ?? 0) * 10) / 10, l.note ?? '']),
    ['', 'Celková hmotnost zakázky', '', '', Math.round(r.weightKg), ''],
  ]);
}

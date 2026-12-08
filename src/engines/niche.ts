import type { NicheMeasure } from '../types';

export interface NicheAnalysis {
  complete: boolean;
  minW: number | null;
  maxW: number | null;
  minH: number | null;
  maxH: number | null;
  /** rozdíl úhlopříček (mm) – míra nepravoúhlosti */
  diagDiff: number | null;
  /** výrobní (vnější) rozměr korpusu po odečtu montážních spár */
  prodW: number | null;
  prodH: number | null;
  /** šířka krycí lišty – boční (každá strana) a horní */
  blendSide: number | null;
  blendTop: number | null;
  warnings: string[];
}

const vals = (a: (number | null)[]) => a.filter((x): x is number => typeof x === 'number' && x > 0);

/**
 * Měření ve 3 bodech: za základ výroby se bere NEJMENŠÍ naměřený rozměr
 * (korpus musí projít nejužším místem), mínus montážní spára na každé straně.
 * Krycí lišta musí zakrýt nejširší mezeru: (max − výrobní) / 2 + přesah.
 */
export function analyzeNiche(m: NicheMeasure | undefined, gap: number, overlap: number): NicheAnalysis {
  const w = vals(m?.widths ?? []);
  const h = vals(m?.heights ?? []);
  const warnings: string[] = [];
  const minW = w.length ? Math.min(...w) : null;
  const maxW = w.length ? Math.max(...w) : null;
  const minH = h.length ? Math.min(...h) : null;
  const maxH = h.length ? Math.max(...h) : null;
  const diagDiff = m?.diag1 && m?.diag2 ? Math.abs(m.diag1 - m.diag2) : null;

  const prodW = minW !== null ? minW - 2 * gap : null;
  const prodH = minH !== null ? minH - gap : null; // spára jen nahoře – korpus stojí na podlaze
  const blendSide = prodW !== null && maxW !== null ? Math.ceil((maxW - prodW) / 2 + overlap) : null;
  const blendTop = prodH !== null && maxH !== null ? Math.ceil(maxH - prodH + overlap) : null;

  if (minW !== null && maxW !== null && maxW - minW > 15)
    warnings.push(`Šířka niky se liší o ${Math.round(maxW - minW)} mm – zvaž širší krycí lištu nebo vyrovnání stěny.`);
  if (minH !== null && maxH !== null && maxH - minH > 15)
    warnings.push(`Výška niky se liší o ${Math.round(maxH - minH)} mm – podlaha nebo strop není v rovině.`);
  if (diagDiff !== null && diagDiff > 10)
    warnings.push(`Úhlopříčky se liší o ${Math.round(diagDiff)} mm – nika není pravoúhlá.`);

  return {
    complete: w.length === 3 && h.length === 3,
    minW,
    maxW,
    minH,
    maxH,
    diagDiff,
    prodW,
    prodH,
    blendSide,
    blendTop,
    warnings,
  };
}

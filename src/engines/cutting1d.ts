import type { StockBar } from '../types/production';

export interface Piece {
  key: string;
  name: string;
  length: number;
}

export interface CutPlan {
  bars: StockBar[];
  oversize: Piece[];
  totalStock: number;
  totalUsed: number;
  wastePct: number;
}

/**
 * 1D optimalizace pořezu (cutting stock) – heuristika Best-Fit Decreasing
 * s dodatečným zmenšením každé tyče na nejkratší obchodní délku, do které se vejde.
 *
 * 1. Kusy se seřadí sestupně.
 * 2. Každý kus jde do otevřené tyče s nejmenším zbytkem, kam se vejde (včetně prořezu pily).
 *    Když se nevejde nikam, otevře se nová tyč maximální obchodní délky.
 * 3. Každá tyč se zkrátí na nejkratší obchodní délku, která pojme její obsah.
 * 4. Celé se to zopakuje pro každou obchodní délku jako "otevírací" a vybere se plán s nejmenším odpadem.
 */
export function optimizeCuts(pieces: Piece[], stockLengths: number[], kerf: number): CutPlan {
  const stocks = [...new Set(stockLengths.filter((s) => s > 0))].sort((a, b) => a - b);
  if (!stocks.length) return { bars: [], oversize: pieces, totalStock: 0, totalUsed: 0, wastePct: 0 };
  const maxStock = stocks[stocks.length - 1];
  const oversize = pieces.filter((p) => p.length > maxStock);
  const fits = pieces.filter((p) => p.length <= maxStock).sort((a, b) => b.length - a.length);

  const consumed = (bar: { pieces: Piece[] }) =>
    bar.pieces.reduce((s, p) => s + p.length, 0) + Math.max(0, bar.pieces.length - 1) * kerf;

  let best: StockBar[] | null = null;
  let bestStock = Infinity;

  for (const opener of stocks) {
    const bars: { cap: number; pieces: Piece[] }[] = [];
    for (const p of fits) {
      let target: (typeof bars)[number] | null = null;
      let targetRest = Infinity;
      for (const bar of bars) {
        const rest = bar.cap - consumed(bar) - (bar.pieces.length ? kerf : 0);
        if (rest >= p.length && rest - p.length < targetRest) {
          target = bar;
          targetRest = rest - p.length;
        }
      }
      if (!target) {
        target = { cap: p.length > opener ? maxStock : opener, pieces: [] };
        bars.push(target);
      }
      target.pieces.push(p);
    }
    const result: StockBar[] = bars.map((b) => {
      const used = consumed(b);
      const stockLength = stocks.find((s) => s >= used) ?? maxStock;
      return {
        stockLength,
        pieces: b.pieces.map((p) => ({ key: p.key, name: p.name, length: p.length })),
        used,
        waste: stockLength - used,
      };
    });
    const total = result.reduce((s, b) => s + b.stockLength, 0);
    if (total < bestStock) {
      bestStock = total;
      best = result;
    }
  }

  const bars = (best ?? []).sort((a, b) => b.stockLength - a.stockLength || a.waste - b.waste);
  const totalStock = bars.reduce((s, b) => s + b.stockLength, 0);
  const totalUsed = bars.reduce((s, b) => s + b.pieces.reduce((x, p) => x + p.length, 0), 0);
  return {
    bars,
    oversize,
    totalStock,
    totalUsed,
    wastePct: totalStock ? ((totalStock - totalUsed) / totalStock) * 100 : 0,
  };
}

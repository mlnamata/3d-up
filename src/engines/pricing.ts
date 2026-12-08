import type { PriceItem } from '../types';
import type { BomLine, PricedLine, PriceSummary } from '../types/production';

/** Ocenění kusovníku podle ceníku. Prodejní cena = nákupní × (1 + přirážka). */
export function priceBom(bom: BomLine[], prices: PriceItem[], vatPct: number, extras: BomLine[] = []): PriceSummary {
  const byKey = new Map(prices.map((p) => [p.key, p]));
  const missing = new Set<string>();
  const lines: PricedLine[] = [...bom, ...extras].map((l) => {
    const p = byKey.get(l.key);
    if (!p) missing.add(l.key);
    const unitCost = p?.cost ?? 0;
    const unitPrice = unitCost * (1 + (p?.markup ?? 0) / 100);
    return { ...l, unitCost, unitPrice, cost: unitCost * l.qty, price: unitPrice * l.qty };
  });
  const costTotal = lines.reduce((s, l) => s + l.cost, 0);
  const priceNoVat = lines.reduce((s, l) => s + l.price, 0);
  const vat = (priceNoVat * vatPct) / 100;
  return { lines, costTotal, priceNoVat, vat, priceWithVat: priceNoVat + vat, missingKeys: [...missing] };
}

/** Rozpad ceny pro klienta (bez nákupních cen a dílenských detailů). */
export function clientBreakdown(s: PriceSummary) {
  const g = { material: 0, hardware: 0, consumable: 0, labor: 0 } as Record<string, number>;
  for (const l of s.lines) g[l.group] = (g[l.group] ?? 0) + l.price;
  return [
    { label: 'Materiál', value: g.material + g.consumable },
    { label: 'Kování a spojovací prvky', value: g.hardware },
    { label: 'Práce, doprava a montáž', value: g.labor },
  ].filter((x) => x.value > 0);
}

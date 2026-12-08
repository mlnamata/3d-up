import type { EdgeMm, Profession } from './index';

/** Řádek kusovníku / spotřeby. `key` odkazuje na položku ceníku. */
export interface BomLine {
  key: string;
  name: string;
  qty: number;
  unit: string;
  note?: string;
  weightKg?: number;
  /** skupina pro zobrazení */
  group: 'material' | 'hardware' | 'consumable' | 'labor';
}

/** Dílec nářezového plánu (truhlář – deska, tesař – prvek z řeziva). */
export interface CutPart {
  /** deterministický klíč – slouží pro ruční úpravy (`partOverrides`) */
  key: string;
  entityId: string;
  group: string;
  name: string;
  /** hotový rozměr – délka (ve směru let) */
  length: number;
  width: number;
  thickness: number;
  /** řezný rozměr – po odečtu tloušťky hran */
  cutLength: number;
  cutWidth: number;
  qty: number;
  materialId: string;
  materialName: string;
  grain: 'L' | 'W' | 'none';
  /** hrany: L1, L2 (dlouhé), W1, W2 (krátké) */
  edges: [EdgeMm, EdgeMm, EdgeMm, EdgeMm];
  /** tesař: úhly řezu na koncích (° od pravoúhlého řezu) */
  angleA?: number;
  angleB?: number;
  note?: string;
}

/** Jedna obchodní délka v plánu 1D pořezu. */
export interface StockBar {
  stockLength: number;
  pieces: { key: string; name: string; length: number }[];
  used: number;
  waste: number;
}

export interface StockPlan {
  section: string; // např. "100×160"
  b: number;
  h: number;
  bars: StockBar[];
  totalStock: number;
  totalUsed: number;
  wastePct: number;
  /** prvky delší než největší obchodní délka */
  oversize: { key: string; name: string; length: number }[];
}

export interface SummaryItem {
  label: string;
  value: string;
}

/** Plocha (stavař) – pro rozvržení modulů a výpočet ploch. */
export interface AreaReport {
  entityId: string;
  name: string;
  system: string;
  grossM2: number;
  openingsM2: number;
  netM2: number;
  units: number;
  unitName: string;
}

export interface Collision {
  entityId: string;
  /** index sloupce/sekce */
  column: number;
  withId: string;
  /** u kolize dvou skříní: sekce druhé skříně */
  withColumn?: number;
  message: string;
}

export interface ProductionResult {
  profession: Profession;
  parts: CutPart[];
  stockPlans: StockPlan[];
  areas: AreaReport[];
  bom: BomLine[];
  weightKg: number;
  warnings: string[];
  summary: SummaryItem[];
  collisions: Collision[];
}

export interface PricedLine extends BomLine {
  unitCost: number;
  unitPrice: number;
  cost: number;
  price: number;
}

export interface PriceSummary {
  lines: PricedLine[];
  costTotal: number;
  priceNoVat: number;
  vat: number;
  priceWithVat: number;
  missingKeys: string[];
}

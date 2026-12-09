/**
 * Katalog materiálů. Hmotnosti a spotřeby jsou orientační hodnoty
 * běžně uváděné výrobci – před ostrým nasazením je ověřte u svého dodavatele.
 */

export interface SheetMaterial {
  id: string;
  name: string;
  thickness: number; // mm
  density: number; // kg/m³
  sheetL: number; // formát desky (mm)
  sheetW: number;
  priceKey: string;
  hasGrain: boolean;
}

export const SHEETS: SheetMaterial[] = [
  { id: 'ltd18', name: 'LTD 18 mm', thickness: 18, density: 650, sheetL: 2800, sheetW: 2070, priceKey: 'ltd18', hasGrain: true },
  { id: 'ltd25', name: 'LTD 25 mm', thickness: 25, density: 620, sheetL: 2800, sheetW: 2070, priceKey: 'ltd25', hasGrain: true },
  { id: 'mdf18', name: 'MDF 18 mm (lak)', thickness: 18, density: 750, sheetL: 2800, sheetW: 2070, priceKey: 'mdf18', hasGrain: false },
  { id: 'plywood18', name: 'Překližka bříza 18 mm', thickness: 18, density: 680, sheetL: 2500, sheetW: 1250, priceKey: 'plywood18', hasGrain: true },
  { id: 'hdf3', name: 'HDF 3 mm (záda)', thickness: 3, density: 850, sheetL: 2800, sheetW: 2070, priceKey: 'hdf3', hasGrain: false },
];

/**
 * Materiál s vlastní tloušťkou se zapisuje jako „základ@tloušťka“ (např. ltd18@22 = LTD 22 mm).
 * Výpočty (dílce, desky, hmotnost) pak běží s touto tloušťkou; cena za m² se bere ze základu.
 */
export const baseMaterialId = (id: string) => id.split('@')[0];
export const withThickness = (id: string, t: number) => {
  const base = SHEETS.find((s) => s.id === baseMaterialId(id)) ?? SHEETS[0];
  const r = Math.round(t * 10) / 10;
  return r === base.thickness ? base.id : `${base.id}@${r}`;
};
export const sheetById = (id: string): SheetMaterial => {
  const [baseId, tRaw] = id.split('@');
  const base = SHEETS.find((s) => s.id === baseId) ?? SHEETS[0];
  const t = Number(tRaw);
  if (!tRaw || !(t > 0)) return base;
  const tTxt = String(t).replace('.', ',');
  return { ...base, id, thickness: t, name: /\d+ mm/.test(base.name) ? base.name.replace(/\d+ mm/, `${tTxt} mm`) : `${base.name} ${tTxt} mm` };
};
/** Běžné tloušťky desek pro rychlou volbu. */
export const COMMON_THICKNESS = [16, 18, 19, 22, 25, 28, 36];

export interface MasonryBlock {
  id: string;
  name: string;
  l: number;
  h: number;
  t: number;
  kgPerPiece: number;
  adhesiveKgM2: number;
}

export const BLOCKS: MasonryBlock[] = [
  { id: 'p115', name: 'Cihelná tvárnice 11,5 (497×238×115)', l: 497, h: 238, t: 115, kgPerPiece: 12.3, adhesiveKgM2: 2.5 },
  { id: 'p14', name: 'Cihelná tvárnice 14 (497×238×140)', l: 497, h: 238, t: 140, kgPerPiece: 14.6, adhesiveKgM2: 3 },
  { id: 'ytong100', name: 'Pórobeton 100 (599×249×100)', l: 599, h: 249, t: 100, kgPerPiece: 8.9, adhesiveKgM2: 2 },
  { id: 'ytong150', name: 'Pórobeton 150 (599×249×150)', l: 599, h: 249, t: 150, kgPerPiece: 13.4, adhesiveKgM2: 3 },
];

export const blockById = (id: string) => BLOCKS.find((b) => b.id === id) ?? BLOCKS[0];

/** Hmotnosti doplňků a profilů. */
export const WEIGHTS = {
  sdkBoardKgM2: 8.8, // GKB 12,5 mm
  cwKgM: 0.68, // CW 50
  uwKgM: 0.55, // UW 50
  woolKgM2: 1.0, // minerální vata 50 mm
  tileKgM2: 20, // keramický obklad 8 mm
  tileAdhesiveKgM2: 4,
  groutKgM2: 0.5,
  fillerKgM2: 0.45,
  runnerPairKg: 1.1,
  hingeKg: 0.1,
  hangerKg: 0.25,
};

/** Počet závěsů podle výšky dvířek (běžné doporučení výrobců kování). */
export const hingesForDoor = (heightMm: number) =>
  heightMm <= 900 ? 2 : heightMm <= 1600 ? 3 : heightMm <= 2000 ? 4 : 5;

/** Nejbližší kratší standardní délka výsuvu (mm). */
export const runnerLength = (depthMm: number) => {
  const std = [270, 300, 350, 400, 450, 500, 550, 600, 650];
  let best = std[0];
  for (const s of std) if (s <= depthMm - 20) best = s;
  return best;
};

export const SUBSTRATES: { id: string; name: string }[] = [
  { id: 'beton', name: 'Beton / železobeton' },
  { id: 'cihla-plna', name: 'Cihla plná' },
  { id: 'cihla-dutinova', name: 'Cihla dutinová (Porotherm)' },
  { id: 'porobeton', name: 'Pórobeton (Ytong)' },
  { id: 'sdk', name: 'Sádrokarton' },
  { id: 'drevo', name: 'Dřevo / OSB' },
];

/** Doporučené kotvení podle podkladu (pro kusovník). */
export const anchorForSubstrate: Record<string, string> = {
  beton: 'Hmoždinka nylonová 8×50 + vrut 5×60',
  'cihla-plna': 'Hmoždinka nylonová 8×50 + vrut 5×60',
  'cihla-dutinova': 'Hmoždinka do dutých materiálů 8×60',
  porobeton: 'Hmoždinka do pórobetonu 8×60 (spirálová)',
  sdk: 'Hmoždinka do SDK (motýlková) – ověř nosnost / CW profil',
  drevo: 'Vrut do dřeva 5×60',
  '': 'Kotvení – nezadán podklad!',
};

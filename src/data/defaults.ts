import type { CabinetProps, Drawing, PriceItem, Project, ProfessionSettings, WallProps, BeamProps, NicheMeasure } from '../types';
import { uid } from '../lib/id';
import { defaultPresetValues } from '../store/presetStore';

/** Výchozí ceník – nákupní ceny bez DPH (orientační, editovatelné v aplikaci). */
export const DEFAULT_PRICES: PriceItem[] = [
  // truhlář
  { key: 'ltd18', name: 'LTD 18 mm', unit: 'm²', cost: 420, markup: 35, category: 'material' },
  { key: 'ltd25', name: 'LTD 25 mm', unit: 'm²', cost: 560, markup: 35, category: 'material' },
  { key: 'mdf18', name: 'MDF 18 mm lakovaná', unit: 'm²', cost: 1450, markup: 35, category: 'material' },
  { key: 'plywood18', name: 'Překližka 18 mm', unit: 'm²', cost: 980, markup: 35, category: 'material' },
  { key: 'hdf3', name: 'HDF 3 mm', unit: 'm²', cost: 120, markup: 35, category: 'material' },
  { key: 'abs05', name: 'ABS hrana 0,5 mm', unit: 'bm', cost: 8, markup: 40, category: 'material' },
  { key: 'abs1', name: 'ABS hrana 1 mm', unit: 'bm', cost: 14, markup: 40, category: 'material' },
  { key: 'abs2', name: 'ABS hrana 2 mm', unit: 'bm', cost: 22, markup: 40, category: 'material' },
  { key: 'hinge', name: 'Závěs s tlumením', unit: 'ks', cost: 95, markup: 30, category: 'hardware' },
  { key: 'runner', name: 'Výsuv plnovýsuvný s tlumením (pár)', unit: 'pár', cost: 650, markup: 30, category: 'hardware' },
  { key: 'handle', name: 'Úchytka', unit: 'ks', cost: 180, markup: 30, category: 'hardware' },
  { key: 'shelfpin', name: 'Podpěrka police', unit: 'ks', cost: 2, markup: 50, category: 'hardware' },
  { key: 'confirmat', name: 'Konfirmát 7×50', unit: 'ks', cost: 1.5, markup: 50, category: 'consumable' },
  { key: 'leg', name: 'Rektifikační nožka', unit: 'ks', cost: 25, markup: 40, category: 'hardware' },
  { key: 'blend', name: 'Krycí lišta (LTD pruh)', unit: 'bm', cost: 90, markup: 35, category: 'material' },
  { key: 'anchor', name: 'Kotvení (hmoždinka + vrut)', unit: 'ks', cost: 6, markup: 40, category: 'consumable' },
  // tesař
  { key: 'timber', name: 'Řezivo SM/JD hranoly (KVH)', unit: 'm³', cost: 11500, markup: 25, category: 'material' },
  { key: 'hanger', name: 'Trámová botka', unit: 'ks', cost: 48, markup: 30, category: 'hardware' },
  { key: 'carpscrew', name: 'Tesařský vrut 8×200', unit: 'ks', cost: 26, markup: 30, category: 'hardware' },
  { key: 'bolt', name: 'Svorník M12 + podložky', unit: 'sada', cost: 68, markup: 30, category: 'hardware' },
  { key: 'anchornail', name: 'Kotevní hřebík 4×40', unit: 'ks', cost: 1.2, markup: 40, category: 'consumable' },
  { key: 'dowel', name: 'Dřevěný kolík do čepu', unit: 'ks', cost: 8, markup: 40, category: 'consumable' },
  // stavař
  { key: 'sdk', name: 'SDK deska GKB 12,5 mm', unit: 'm²', cost: 95, markup: 25, category: 'material' },
  { key: 'cw', name: 'Profil CW 50', unit: 'bm', cost: 38, markup: 25, category: 'material' },
  { key: 'uw', name: 'Profil UW 50', unit: 'bm', cost: 32, markup: 25, category: 'material' },
  { key: 'sdkscrew', name: 'Vrut TN 25 do SDK', unit: 'ks', cost: 0.35, markup: 40, category: 'consumable' },
  { key: 'tape', name: 'Výztužná páska', unit: 'bm', cost: 2, markup: 40, category: 'consumable' },
  { key: 'filler', name: 'Spárovací tmel', unit: 'kg', cost: 42, markup: 30, category: 'consumable' },
  { key: 'wool', name: 'Minerální vata 50 mm', unit: 'm²', cost: 75, markup: 25, category: 'material' },
  { key: 'sealtape', name: 'Těsnicí páska pod profily', unit: 'bm', cost: 6, markup: 40, category: 'consumable' },
  { key: 'block', name: 'Tvárnice', unit: 'ks', cost: 52, markup: 20, category: 'material' },
  { key: 'masonryglue', name: 'Lepidlo / malta na zdivo', unit: 'kg', cost: 9, markup: 25, category: 'consumable' },
  { key: 'tile', name: 'Obklad', unit: 'm²', cost: 450, markup: 20, category: 'material' },
  { key: 'tileglue', name: 'Lepidlo na obklad', unit: 'kg', cost: 14, markup: 25, category: 'consumable' },
  { key: 'grout', name: 'Spárovací hmota', unit: 'kg', cost: 62, markup: 25, category: 'consumable' },
  { key: 'primer', name: 'Penetrace', unit: 'l', cost: 68, markup: 25, category: 'consumable' },
  // práce a ostatní
  { key: 'labor', name: 'Práce (výroba + montáž)', unit: 'h', cost: 650, markup: 0, category: 'labor' },
  { key: 'transport', name: 'Doprava a manipulace', unit: 'paušál', cost: 1500, markup: 0, category: 'other' },
];

export const DEFAULT_SETTINGS: ProfessionSettings = {
  joiner: {
    materialId: 'ltd18',
    backMaterialId: 'hdf3',
    assemblyGap: 5,
    frontGap: 3,
    backInset: 20,
    blendOverlap: 10,
    doorAngle: 100,
    handleDepth: 35,
  },
  carpenter: {
    stockLengths: [4000, 5000, 6000],
    kerf: 4,
    trimAllowance: 20,
    tenonLength: 40,
    lapLength: 150,
    density: 470,
  },
  builder: {
    wastePct: 10,
    boardW: 1250,
    boardH: 2000,
    studSpacing: 625,
  },
};

export const defaultCabinet = (patch: Partial<CabinetProps> = {}): CabinetProps => ({
  view: 'front',
  depth: 600,
  height: 850,
  plinth: 0,
  materialId: 'ltd18',
  grain: 'vertical',
  edgeVisible: 2,
  edgeHidden: 0.5,
  fronts: [],
  frontSide: 'bottom',
  fitToNiche: true,
  // výchozí předvolba uživatele (deska, tloušťka, hrany…) – parametry šablony mají přednost
  ...defaultPresetValues('cabinet'),
  ...patch,
});

export const defaultWall = (patch: Partial<WallProps> = {}): WallProps => ({
  system: 'sdk',
  sides: 2,
  boardLayers: 1,
  insulation: true,
  blockId: 'p115',
  tileW: 300,
  tileH: 600,
  wastePct: 0,
  ...patch,
});

export const defaultBeam = (patch: Partial<BeamProps> = {}): BeamProps => ({
  role: 'trám',
  b: 100,
  h: 160,
  qty: 1,
  jointA: 'none',
  jointB: 'none',
  ...defaultPresetValues('beam'),
  ...patch,
});

export const emptyNiche = (): NicheMeasure => ({
  widths: [null, null, null],
  heights: [null, null, null],
  diag1: null,
  diag2: null,
});

export const emptyDrawing = (): Drawing => ({
  entities: [],
  pins: [],
  layers: {
    existing: { visible: true, locked: false },
    new: { visible: true, locked: false },
    install: { visible: true, locked: false },
  },
});

export function newProject(name: string, profession: Project['profession']): Project {
  const now = Date.now();
  return {
    id: uid('p_'),
    name,
    client: { name: '', address: '', phone: '', email: '' },
    createdAt: now,
    updatedAt: now,
    profession,
    phase: 1,
    drawing: emptyDrawing(),
    site: {
      substrate: '',
      access: { stairs: null, lift: null, door: null },
      accessWidth: null,
      accessHeight: null,
      notes: '',
    },
    settings: structuredClone(DEFAULT_SETTINGS),
    priceList: structuredClone(DEFAULT_PRICES),
    vatPct: 21,
    partOverrides: {},
    sync: { status: 'local', dirty: true },
  };
}

/** Doplnění chybějících polí u starších uložených zakázek (migrace schématu). */
export function migrateProject(p: Project): Project {
  const base = newProject(p.name, p.profession);
  const prices = [...p.priceList];
  for (const d of DEFAULT_PRICES) if (!prices.some((x) => x.key === d.key)) prices.push(structuredClone(d));
  return {
    ...base,
    ...p,
    site: { ...base.site, ...p.site, access: { ...base.site.access, ...p.site?.access } },
    settings: {
      joiner: { ...base.settings.joiner, ...p.settings?.joiner },
      carpenter: { ...base.settings.carpenter, ...p.settings?.carpenter },
      builder: { ...base.settings.builder, ...p.settings?.builder },
    },
    drawing: { ...base.drawing, ...p.drawing, layers: { ...base.drawing.layers, ...p.drawing?.layers } },
    priceList: prices,
    partOverrides: p.partOverrides ?? {},
  };
}

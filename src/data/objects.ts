import type { CabinetProps, FrontType, LayerId, OpeningProps, RectKind, SymbolId } from '../types';

/** Položka knihovny objektů – typické rozměry v mm. */
export interface LibraryObject {
  id: string;
  name: string;
  group: string;
  /** do pohledu (zepředu / z boku) nebo do půdorysu */
  view: 'elev' | 'plan';
  w: number;
  h: number;
  kind: RectKind;
  layer: LayerId;
  opening?: OpeningProps;
  symbol?: SymbolId;
  cabinet?: { depth: number; fronts: FrontType[]; plinth?: number; height?: number };
  /** výška spodní hrany nad podlahou (okno = parapet) */
  sill?: number;
  hint?: string;
}

const op = (type: OpeningProps['type'], plan = false): OpeningProps => ({ type, plan });

export const OBJECTS: LibraryObject[] = [
  // ---------------------------------------------------------------- pohled
  { id: 'door', name: 'Dveře', group: 'Dveře a okna', view: 'elev', w: 800, h: 1970, kind: 'opening', layer: 'existing', opening: op('door'), hint: '80 × 197' },
  { id: 'door-90', name: 'Dveře 90', group: 'Dveře a okna', view: 'elev', w: 900, h: 1970, kind: 'opening', layer: 'existing', opening: op('door'), hint: '90 × 197' },
  { id: 'door-double', name: 'Dveře dvoukřídlé', group: 'Dveře a okna', view: 'elev', w: 1450, h: 1970, kind: 'opening', layer: 'existing', opening: op('door-double'), hint: '145 × 197' },
  { id: 'door-sliding', name: 'Posuvné dveře', group: 'Dveře a okna', view: 'elev', w: 900, h: 1970, kind: 'opening', layer: 'existing', opening: op('door-sliding') },
  { id: 'balcony', name: 'Balkonové dveře', group: 'Dveře a okna', view: 'elev', w: 900, h: 2200, kind: 'opening', layer: 'existing', opening: op('balcony') },
  { id: 'window', name: 'Okno', group: 'Dveře a okna', view: 'elev', w: 1200, h: 1500, kind: 'opening', layer: 'existing', opening: op('window'), sill: 900, hint: 'parapet 90 cm' },
  { id: 'window-small', name: 'Okno malé', group: 'Dveře a okna', view: 'elev', w: 600, h: 600, kind: 'opening', layer: 'existing', opening: op('window'), sill: 1500, hint: 'koupelna, WC' },
  { id: 'base-600', name: 'Spodní skříňka', group: 'Kuchyň', view: 'elev', w: 600, h: 850, kind: 'cabinet', layer: 'new', cabinet: { depth: 560, fronts: ['door-l'], plinth: 100 } },
  { id: 'drawers-600', name: 'Zásuvkový kontejner', group: 'Kuchyň', view: 'elev', w: 600, h: 850, kind: 'cabinet', layer: 'new', cabinet: { depth: 560, fronts: ['drawers-3'], plinth: 100 } },
  { id: 'wall-600', name: 'Horní skříňka', group: 'Kuchyň', view: 'elev', w: 600, h: 720, kind: 'cabinet', layer: 'new', cabinet: { depth: 350, fronts: ['door-l'], plinth: 0 }, sill: 1450 },
  { id: 'tall-600', name: 'Vysoká skříň', group: 'Kuchyň', view: 'elev', w: 600, h: 2100, kind: 'cabinet', layer: 'new', cabinet: { depth: 560, fronts: ['door-l'], plinth: 100 } },
  { id: 'wardrobe', name: 'Šatní skříň', group: 'Nábytek', view: 'elev', w: 1000, h: 2400, kind: 'cabinet', layer: 'new', cabinet: { depth: 600, fronts: ['door-double'], plinth: 80 } },
  { id: 'dresser', name: 'Komoda', group: 'Nábytek', view: 'elev', w: 1000, h: 800, kind: 'cabinet', layer: 'new', cabinet: { depth: 450, fronts: ['drawers-3'], plinth: 60 } },
  { id: 'radiator', name: 'Radiátor', group: 'Instalace', view: 'elev', w: 1000, h: 600, kind: 'obstacle', layer: 'install', symbol: 'radiator', sill: 150 },
  { id: 'socket', name: 'Zásuvka', group: 'Instalace', view: 'elev', w: 80, h: 80, kind: 'obstacle', layer: 'install', symbol: 'socket', sill: 300 },
  { id: 'switch', name: 'Vypínač', group: 'Instalace', view: 'elev', w: 80, h: 80, kind: 'obstacle', layer: 'install', sill: 1200 },
  { id: 'fridge-e', name: 'Lednice', group: 'Spotřebiče', view: 'elev', w: 600, h: 1850, kind: 'obstacle', layer: 'install', symbol: 'fridge' },
  { id: 'washer-e', name: 'Pračka', group: 'Spotřebiče', view: 'elev', w: 600, h: 850, kind: 'obstacle', layer: 'install', symbol: 'washer' },
  // ---------------------------------------------------------------- půdorys
  { id: 'p-door', name: 'Dveře', group: 'Dveře a okna', view: 'plan', w: 800, h: 150, kind: 'opening', layer: 'existing', opening: op('door', true), hint: 'otevírání vlevo' },
  { id: 'p-door-90', name: 'Dveře 90', group: 'Dveře a okna', view: 'plan', w: 900, h: 150, kind: 'opening', layer: 'existing', opening: op('door', true) },
  { id: 'p-door-double', name: 'Dveře dvoukřídlé', group: 'Dveře a okna', view: 'plan', w: 1450, h: 150, kind: 'opening', layer: 'existing', opening: op('door-double', true) },
  { id: 'p-door-sliding', name: 'Posuvné dveře', group: 'Dveře a okna', view: 'plan', w: 900, h: 150, kind: 'opening', layer: 'existing', opening: op('door-sliding', true) },
  { id: 'p-window', name: 'Okno', group: 'Dveře a okna', view: 'plan', w: 1200, h: 150, kind: 'opening', layer: 'existing', opening: op('window', true) },
  { id: 'p-kitchen', name: 'Kuchyňská linka', group: 'Kuchyň', view: 'plan', w: 2400, h: 600, kind: 'cabinet', layer: 'new', cabinet: { depth: 600, fronts: ['door-l', 'drawers-3', 'door-l', 'door-l'], plinth: 100, height: 850 } },
  { id: 'p-stove', name: 'Sporák / varná deska', group: 'Kuchyň', view: 'plan', w: 600, h: 600, kind: 'obstacle', layer: 'install', symbol: 'stove' },
  { id: 'p-sink-k', name: 'Dřez', group: 'Kuchyň', view: 'plan', w: 800, h: 500, kind: 'obstacle', layer: 'install', symbol: 'sink' },
  { id: 'p-fridge', name: 'Lednice', group: 'Kuchyň', view: 'plan', w: 600, h: 650, kind: 'obstacle', layer: 'install', symbol: 'fridge' },
  { id: 'p-bathtub', name: 'Vana', group: 'Koupelna', view: 'plan', w: 1700, h: 750, kind: 'obstacle', layer: 'install', symbol: 'bathtub' },
  { id: 'p-shower', name: 'Sprchový kout', group: 'Koupelna', view: 'plan', w: 900, h: 900, kind: 'obstacle', layer: 'install', symbol: 'shower' },
  { id: 'p-wc', name: 'WC', group: 'Koupelna', view: 'plan', w: 380, h: 650, kind: 'obstacle', layer: 'install', symbol: 'wc' },
  { id: 'p-sink', name: 'Umyvadlo', group: 'Koupelna', view: 'plan', w: 600, h: 450, kind: 'obstacle', layer: 'install', symbol: 'sink' },
  { id: 'p-washer', name: 'Pračka', group: 'Koupelna', view: 'plan', w: 600, h: 600, kind: 'obstacle', layer: 'install', symbol: 'washer' },
  { id: 'p-bed2', name: 'Postel dvojlůžko', group: 'Nábytek', view: 'plan', w: 1600, h: 2000, kind: 'generic', layer: 'new', symbol: 'bed' },
  { id: 'p-bed1', name: 'Postel jednolůžko', group: 'Nábytek', view: 'plan', w: 900, h: 2000, kind: 'generic', layer: 'new', symbol: 'bed' },
  { id: 'p-sofa', name: 'Sedačka', group: 'Nábytek', view: 'plan', w: 2200, h: 900, kind: 'generic', layer: 'new', symbol: 'sofa' },
  { id: 'p-table', name: 'Jídelní stůl', group: 'Nábytek', view: 'plan', w: 1400, h: 800, kind: 'generic', layer: 'new', symbol: 'table' },
  { id: 'p-wardrobe', name: 'Šatní skříň', group: 'Nábytek', view: 'plan', w: 1000, h: 600, kind: 'cabinet', layer: 'new', cabinet: { depth: 600, fronts: ['door-double'], plinth: 80, height: 2400 } },
  { id: 'p-stairs', name: 'Schodiště', group: 'Stavba', view: 'plan', w: 1000, h: 3000, kind: 'generic', layer: 'existing', symbol: 'stairs' },
  { id: 'p-radiator', name: 'Radiátor', group: 'Stavba', view: 'plan', w: 1000, h: 100, kind: 'obstacle', layer: 'install', symbol: 'radiator' },
];

export const objectCabinet = (o: LibraryObject, base: CabinetProps): CabinetProps => ({
  ...base,
  depth: o.cabinet!.depth,
  height: o.view === 'plan' ? o.cabinet!.height ?? 850 : o.h,
  plinth: o.cabinet!.plinth ?? base.plinth,
  view: o.view === 'plan' ? 'plan' : 'front',
  fronts: o.cabinet!.fronts,
});

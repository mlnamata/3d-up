/**
 * Doménový model aplikace.
 *
 * Konvence:
 *  - všechny délky jsou v milimetrech (mm), světové souřadnice, osa Y míří dolů (jako na obrazovce),
 *  - geometrie je zdrojem pravdy; kóta (`Dim`) jen označuje, že rozměr byl změřen/zadán a případně zamčen,
 *  - entity jsou neměnné (immutable) – úpravy vždy vytvářejí novou kopii.
 */

export interface Vec {
  x: number;
  y: number;
}

/* ------------------------------------------------------------------ vrstvy */

export type LayerId = 'existing' | 'new' | 'install';

export interface LayerState {
  visible: boolean;
  locked: boolean;
}

export const LAYERS: { id: LayerId; name: string }[] = [
  { id: 'existing', name: '1. Stávající stav' },
  { id: 'new', name: '2. Nová konstrukce' },
  { id: 'install', name: '3. Instalace a překážky' },
];

/* ------------------------------------------------------------------ kóty */

export interface Dim {
  /** Zamčená kóta se nemění při parametrických úpravách sousedních prvků. */
  locked: boolean;
  source: 'manual' | 'laser' | 'tape' | 'camera';
  at: number;
}

/* ------------------------------------------------------------------ entity */

interface EntityBase {
  id: string;
  layer: LayerId;
  label?: string;
  /** rozměr převzatý z nadřazeného projektu (místnosti) – mění se s ním */
  linked?: boolean;
  /** v dalším pohledu: průmět prvku z hlavního výkresu (id zdroje) – při přepnutí pohledu se přepočítá */
  projFrom?: string;
}

export type LineKind = 'generic' | 'wall' | 'beam';

export type BeamRole =
  | 'krokev'
  | 'pozednice'
  | 'vaznice'
  | 'kleština'
  | 'sloupek'
  | 'vzpěra'
  | 'pásek'
  | 'trám'
  | 'práh';

/** Typ spoje na konci prvku – ovlivňuje přídavky na délku a spojovací kování. */
export type JointType = 'none' | 'cep' | 'platovani' | 'osedlani' | 'botka';

export interface BeamProps {
  role: BeamRole;
  /** šířka průřezu (mm) */
  b: number;
  /** výška průřezu (mm) */
  h: number;
  /** počet kusů (např. krokve v řadě za sebou) */
  qty: number;
  jointA: JointType;
  jointB: JointType;
}

export interface LineEntity extends EntityBase {
  type: 'line';
  a: Vec;
  b: Vec;
  kind: LineKind;
  dim?: Dim;
  beam?: BeamProps;
  /** tloušťka stěny v mm (čára je osa stěny) */
  thickness?: number;
}

export type RectKind = 'generic' | 'cabinet' | 'niche' | 'wall' | 'opening' | 'obstacle' | 'room';

/** Místnost v půdorysu: hrany obdélníku jsou stěny A (nahoře), B (vpravo), C (dole), D (vlevo). */
export interface RoomProps {
  /** světlá výška místnosti (mm) */
  height: number;
}

export type FrontType =
  | 'none'
  | 'door-l'
  | 'door-r'
  | 'door-double'
  | 'drawers-2'
  | 'drawers-3'
  | 'drawers-4';

export type EdgeMm = 0 | 0.5 | 1 | 2;

export interface CabinetProps {
  /** 'front' = pohled zepředu (w × výška), 'plan' = půdorys (w × hloubka) */
  view: 'front' | 'plan';
  /** hloubka korpusu – u pohledu zepředu */
  depth: number;
  /** výška korpusu – u půdorysu */
  height: number;
  /** výška soklu (0 = bez soklu) */
  plinth: number;
  materialId: string;
  /** směr let na viditelných dílcích */
  grain: 'vertical' | 'horizontal';
  edgeVisible: EdgeMm;
  edgeHidden: EdgeMm;
  /** typ čela pro každý sloupec (sekci) – index odpovídá sloupci zleva */
  fronts: FrontType[];
  /** u půdorysu: která strana obdélníku je čelo skříně */
  frontSide: 'bottom' | 'top' | 'left' | 'right';
  /** dosednout do niky (odečíst spáry, použít nejmenší rozměr z 3bodového měření) */
  fitToNiche: boolean;
}

export type WallSystem = 'sdk' | 'masonry' | 'tiles';

export interface WallProps {
  system: WallSystem;
  /** SDK: počet stran opláštění (1/2), počet vrstev desek na stranu */
  sides: 1 | 2;
  boardLayers: 1 | 2;
  insulation: boolean;
  /** zdivo: id tvárnice; obklad: rozměr obkladu */
  blockId: string;
  tileW: number;
  tileH: number;
  /** procento prořezu (%) – přepisuje globální nastavení, pokud je > 0 */
  wastePct: number;
}

export interface OpeningProps {
  type: 'window' | 'door' | 'door-double' | 'door-sliding' | 'balcony';
  /** značka v půdorysu (křídlo dveří s obloukem, okno třemi čarami) místo pohledu */
  plan?: boolean;
  /** otevírání dveří v půdorysu: pant vlevo / vpravo */
  hinge?: 'l' | 'r';
}

/** Značka zařizovacího předmětu kreslená uvnitř obdélníku (postel, vana, WC…). */
export type SymbolId =
  | 'bed'
  | 'sofa'
  | 'table'
  | 'bathtub'
  | 'shower'
  | 'wc'
  | 'sink'
  | 'stove'
  | 'fridge'
  | 'stairs'
  | 'radiator'
  | 'socket'
  | 'washer';

/** Měření ve 3 bodech – hodnoty v mm, `null` = nezměřeno. */
export interface NicheMeasure {
  widths: [number | null, number | null, number | null]; // nahoře, uprostřed, dole
  heights: [number | null, number | null, number | null]; // vlevo, uprostřed, vpravo
  diag1: number | null; // levý horní → pravý dolní
  diag2: number | null; // pravý horní → levý dolní
}

export interface RectEntity extends EntityBase {
  type: 'rect';
  x: number;
  y: number;
  w: number;
  h: number;
  kind: RectKind;
  dimW?: Dim;
  dimH?: Dim;
  /** svislé dělicí příčky – vzdálenosti od levé hrany (mm) */
  splitsX: number[];
  /** vodorovné příčky / police – vzdálenosti od horní hrany (mm) */
  splitsY: number[];
  cabinet?: CabinetProps;
  wall?: WallProps;
  opening?: OpeningProps;
  symbol?: SymbolId;
  niche?: NicheMeasure;
  room?: RoomProps;
}

export type Entity = LineEntity | RectEntity;

/* ------------------------------------------------------------------ piny */

export interface Pin {
  id: string;
  at: Vec;
  kind: 'photo' | 'audio' | 'note';
  note: string;
  /** data URL (JPEG / audio) – ukládá se lokálně v IndexedDB */
  media?: string;
  createdAt: number;
}

/* ------------------------------------------------------------------ podklad */

export interface Underlay {
  src: string; // data URL rastrového obrázku (PDF se převádí na obrázek)
  name: string;
  x: number;
  y: number;
  widthMm: number;
  /** poměr výška / šířka zdroje */
  aspect: number;
  opacity: number;
  visible: boolean;
}

/* ------------------------------------------------------------------ výkres */

export interface Drawing {
  entities: Entity[];
  pins: Pin[];
  underlay?: Underlay;
  layers: Record<LayerId, LayerState>;
}

/* ------------------------------------------------------------------ zakázka */

export type Profession = 'joiner' | 'carpenter' | 'builder';

export const PROFESSIONS: { id: Profession; name: string }[] = [
  { id: 'joiner', name: 'Truhlář' },
  { id: 'carpenter', name: 'Tesař' },
  { id: 'builder', name: 'Stavař' },
];

export type Phase = 1 | 2 | 3 | 4;

export type Substrate =
  | ''
  | 'beton'
  | 'cihla-plna'
  | 'cihla-dutinova'
  | 'porobeton'
  | 'sdk'
  | 'drevo';

export interface JoinerSettings {
  /** výchozí materiál korpusu */
  materialId: string;
  backMaterialId: string;
  /** montážní spára mezi korpusem a stěnou/nikou – na každé straně (mm) */
  assemblyGap: number;
  /** spára mezi čely (mm) */
  frontGap: number;
  /** odsazení polic/příček od zad (mm) */
  backInset: number;
  /** přesah krycí lišty přes korpus (mm) */
  blendOverlap: number;
  /** úhel otevření dvířek pro kontrolu kolizí (°) */
  doorAngle: number;
  /** hloubka úchytky (mm) – připočítá se ke kolizní obálce */
  handleDepth: number;
}

export interface CarpenterSettings {
  stockLengths: number[];
  /** šířka řezu pily (mm) */
  kerf: number;
  /** přídavek na zarovnání konců celkem (mm) */
  trimAllowance: number;
  /** délka čepu (mm) */
  tenonLength: number;
  /** délka plátu (mm) */
  lapLength: number;
  /** objemová hmotnost dřeva (kg/m³) */
  density: number;
}

export interface BuilderSettings {
  wastePct: number;
  boardW: number;
  boardH: number;
  studSpacing: number;
}

export interface ProfessionSettings {
  joiner: JoinerSettings;
  carpenter: CarpenterSettings;
  builder: BuilderSettings;
}

export interface PriceItem {
  key: string;
  name: string;
  unit: string;
  /** nákupní cena za jednotku (Kč) */
  cost: number;
  /** přirážka (%) */
  markup: number;
  category: 'material' | 'hardware' | 'consumable' | 'labor' | 'other';
}

/** Ruční úprava dílce v nářezovém plánu (směr let, hrany). */
export interface PartOverride {
  grain?: 'L' | 'W' | 'none';
  edges?: [EdgeMm, EdgeMm, EdgeMm, EdgeMm]; // L1, L2, W1, W2
}

export interface Signature {
  dataUrl: string;
  signer: string;
  signedAt: number;
  /** otisk obsahu zakázky v okamžiku podpisu – změna výkresu podpis zneplatní */
  fingerprint: string;
}

export type SyncStatus = 'local' | 'synced' | 'syncing' | 'error';

export interface SiteInfo {
  substrate: Substrate;
  access: {
    stairs: boolean | null; // null = nepotvrzeno
    lift: boolean | null;
    door: boolean | null;
  };
  /** nejužší průchod na cestě do místa montáže (mm) */
  accessWidth: number | null;
  accessHeight: number | null;
  notes: string;
}

export interface Project {
  id: string;
  name: string;
  client: { name: string; address: string; phone: string; email: string };
  createdAt: number;
  updatedAt: number;
  profession: Profession;
  phase: Phase;
  drawing: Drawing;
  site: SiteInfo;
  settings: ProfessionSettings;
  priceList: PriceItem[];
  vatPct: number;
  partOverrides: Record<string, PartOverride>;
  signature?: Signature;
  measurementClosedAt?: number;
  sync: { status: SyncStatus; lastSyncedAt?: number; dirty: boolean };
  /** podprojekt: odkud přebírá rozměry */
  parent?: ProjectLink;
  /** podprojekty navázané na prvky tohoto výkresu */
  subprojects?: SubprojectRef[];
  /** co ukazuje hlavní výkres (výchozí: zepředu, u místností shora) */
  mainSide?: ViewSide;
  /** další 2D pohledy na totéž – zepředu, z boku, shora… */
  views?: SheetView[];
}

export type ViewSide = 'front' | 'back' | 'left' | 'right' | 'top';
export interface SheetView {
  id: string;
  side: ViewSide;
  name: string;
  drawing: Drawing;
}

/** Na co je podprojekt navázaný: skříň v půdorysu, nebo stěna místnosti. */
export interface LinkTarget {
  entityId: string;
  kind: 'cabinet' | 'wall';
  /** u stěny: hrana obdélníku místnosti (0 = A nahoře, 1 = B vpravo, 2 = C dole, 3 = D vlevo); u čáry se nevyplňuje */
  edge?: 0 | 1 | 2 | 3;
}
export interface ProjectLink extends LinkTarget {
  projectId: string;
  projectName: string;
}
export interface SubprojectRef extends LinkTarget {
  id: string;
  name: string;
  profession: Profession;
}

/** Lehký záznam pro seznam zakázek (bez výkresu a médií). */
export interface ProjectMeta {
  id: string;
  name: string;
  clientName: string;
  profession: Profession;
  phase: Phase;
  updatedAt: number;
  sync: Project['sync'];
  signed: boolean;
  parentId?: string;
  subprojectCount?: number;
}

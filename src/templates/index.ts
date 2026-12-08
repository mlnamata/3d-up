import type { BeamProps, Entity, FrontType, LayerId, LineEntity, Profession, RectEntity, Vec } from '../types';
import { DEFAULT_SETTINGS, defaultBeam, defaultCabinet, defaultWall, emptyDrawing, emptyNiche } from '../data/defaults';
import { detectCollisions } from '../engines/collisions';
import { uid } from '../lib/id';
import { rad } from '../lib/geometry';

/* ------------------------------------------------------------------ model šablony
 * Šablona se přizpůsobuje tomu, co člověk chce dělat:
 *  - otázky jsou čísla, volby i přepínače a zobrazí se jen ty, které dávají smysl (`when`),
 *  - varianty (presety) jedním klepnutím nastaví celou sadu odpovědí („Knihovna“, „Botník“…),
 *  - z popisu zakázky („skříň do niky 240 × 260“) se najde šablona, varianta i rozměry,
 *  - poslední zadané hodnoty a nejpoužívanější šablony si aplikace pamatuje (templates/memory.ts).
 */

export type ParamValue = number | string | boolean;
export type TemplateValues = Record<string, ParamValue>;

interface ParamBase {
  key: string;
  label: string;
  hint?: string;
  /** otázka se zobrazí jen tehdy, když dává smysl pro dosavadní odpovědi */
  when?: (v: TemplateValues) => boolean;
}
export interface NumberParam extends ParamBase {
  kind: 'number';
  unit: string;
  value: number;
  min: number;
  max: number;
}
export interface ChoiceParam extends ParamBase {
  kind: 'choice';
  value: string;
  options: { value: string; label: string }[];
}
export interface ToggleParam extends ParamBase {
  kind: 'toggle';
  value: boolean;
}
export type TemplateParam = NumberParam | ChoiceParam | ToggleParam;

export interface TemplatePreset {
  id: string;
  name: string;
  description: string;
  values: TemplateValues;
  keywords: string[];
}

export interface TemplateDef {
  id: string;
  name: string;
  profession: Profession;
  description: string;
  /** slova, podle kterých šablonu najde vyhledávání „Co chceš dělat?“ */
  keywords: string[];
  /** pořadí, ve kterém se rozměry z popisu zakázky přiřadí číselným otázkám */
  dimKeys: string[];
  params: TemplateParam[];
  presets: TemplatePreset[];
  build: (v: TemplateValues) => Entity[];
  /** upozornění pro zadané odpovědi (např. příliš úzká ulička) – šablona radí, ne zakazuje */
  warnings?: (v: TemplateValues) => string[];
}

export function templateWarnings(t: TemplateDef, v: TemplateValues): string[] {
  return t.warnings?.(normalizeValues(t, v)) ?? [];
}

/** Výchozí odpovědi šablony (případně s variantou). */
export function defaultValues(t: TemplateDef, preset?: TemplatePreset): TemplateValues {
  return { ...Object.fromEntries(t.params.map((p) => [p.key, p.value])), ...(preset?.values ?? {}) };
}

/** Otázky, které jsou pro dané odpovědi relevantní. */
export function visibleParams(t: TemplateDef, v: TemplateValues): TemplateParam[] {
  return t.params.filter((p) => !p.when || p.when(v));
}

/** Ořízne čísla do povolených mezí a doplní chybějící odpovědi. */
export function normalizeValues(t: TemplateDef, v: TemplateValues): TemplateValues {
  const out: TemplateValues = {};
  for (const p of t.params) {
    const raw = v[p.key];
    if (p.kind === 'number') {
      const n = typeof raw === 'number' && Number.isFinite(raw) ? raw : p.value;
      out[p.key] = Math.min(p.max, Math.max(p.min, n));
    } else if (p.kind === 'choice') {
      out[p.key] = typeof raw === 'string' && p.options.some((o) => o.value === raw) ? raw : p.value;
    } else {
      out[p.key] = typeof raw === 'boolean' ? raw : p.value;
    }
  }
  return out;
}

export function buildTemplate(t: TemplateDef, v: TemplateValues): Entity[] {
  return t.build(normalizeValues(t, v));
}

/* ------------------------------------------------------------------ stavebnice entit */

const num = (v: TemplateValues, k: string) => Number(v[k]);
const str = (v: TemplateValues, k: string) => String(v[k]);
const on = (v: TemplateValues, k: string) => v[k] === true;

const line = (a: Vec, b: Vec, layer: LayerId, patch: Partial<LineEntity> = {}): LineEntity => ({
  id: uid('l_'),
  type: 'line',
  a,
  b,
  layer,
  kind: 'generic',
  ...patch,
});

const beam = (a: Vec, b: Vec, props: Partial<BeamProps>, label?: string): LineEntity =>
  line(a, b, 'new', { kind: 'beam', beam: defaultBeam(props), label });

const rect = (x: number, y: number, w: number, h: number, layer: LayerId, patch: Partial<RectEntity> = {}): RectEntity => ({
  id: uid('r_'),
  type: 'rect',
  x,
  y,
  w,
  h,
  layer,
  kind: 'generic',
  splitsX: [],
  splitsY: [],
  ...patch,
});

const equal = (total: number, n: number) => Array.from({ length: Math.max(0, n - 1) }, (_, i) => (total * (i + 1)) / n);

const MATERIALS = [
  { value: 'ltd18', label: 'LTD 18' },
  { value: 'mdf18', label: 'MDF lak' },
  { value: 'plywood18', label: 'Překližka' },
  { value: 'ltd25', label: 'LTD 25' },
];

/* ------------------------------------------------------------------ truhlář */

const wardrobe: TemplateDef = {
  id: 'wardrobe',
  name: 'Skříň, knihovna, komoda',
  profession: 'joiner',
  description: 'Korpusový nábytek v pohledu zepředu – do niky i volně stojící. Sekce, police, dvířka a zásuvky podle použití.',
  keywords: ['skrin', 'vestavena', 'vestavba', 'nika', 'satni', 'satna', 'knihovna', 'regal', 'police', 'komoda', 'botnik', 'nabytek', 'korpus', 'satnik'],
  dimKeys: ['w', 'h', 'd'],
  params: [
    { kind: 'toggle', key: 'niche', label: 'Do niky (mezi zdi)', value: true, hint: 'Skříň dosedne do niky – odečtou se spáry a použije se nejmenší naměřený rozměr.' },
    { kind: 'number', key: 'w', label: 'Šířka', unit: 'mm', value: 2000, min: 300, max: 6000 },
    { kind: 'number', key: 'h', label: 'Výška', unit: 'mm', value: 2600, min: 300, max: 3200 },
    { kind: 'number', key: 'd', label: 'Hloubka', unit: 'mm', value: 600, min: 200, max: 900 },
    { kind: 'number', key: 'cols', label: 'Počet sekcí', unit: 'ks', value: 3, min: 1, max: 8 },
    {
      kind: 'choice',
      key: 'fronts',
      label: 'Čela',
      value: 'mix',
      options: [
        { value: 'doors', label: 'Dvířka' },
        { value: 'mix', label: 'Dvířka + zásuvky' },
        { value: 'drawers', label: 'Jen zásuvky' },
        { value: 'open', label: 'Otevřené' },
      ],
    },
    {
      kind: 'choice',
      key: 'drawers',
      label: 'Zásuvek v sekci',
      value: '3',
      options: [
        { value: '2', label: '2' },
        { value: '3', label: '3' },
        { value: '4', label: '4' },
      ],
      when: (v) => v.fronts === 'mix' || v.fronts === 'drawers',
    },
    { kind: 'number', key: 'shelves', label: 'Polic v sekci', unit: 'ks', value: 4, min: 0, max: 12, when: (v) => v.fronts !== 'drawers' },
    { kind: 'toggle', key: 'plinth', label: 'Sokl', value: true },
    { kind: 'choice', key: 'material', label: 'Materiál korpusu', value: 'ltd18', options: MATERIALS },
  ],
  presets: [
    { id: 'satni', name: 'Šatní skříň do niky', description: 'Dvířka, uprostřed zásuvky', keywords: ['satni', 'satna', 'obleceni', 'vestavena'], values: { niche: true, w: 2400, h: 2600, d: 600, cols: 3, fronts: 'mix', drawers: '3', shelves: 4 } },
    { id: 'knihovna', name: 'Knihovna', description: 'Otevřené police, mělká', keywords: ['knihovna', 'knihy', 'regal', 'police'], values: { niche: false, w: 1800, h: 2200, d: 320, cols: 3, fronts: 'open', shelves: 6, material: 'plywood18' } },
    { id: 'komoda', name: 'Komoda', description: 'Nízká, samé zásuvky', keywords: ['komoda', 'zasuvky', 'prádelník', 'pradelnik'], values: { niche: false, w: 1200, h: 900, d: 450, cols: 2, fronts: 'drawers', drawers: '4', plinth: true, material: 'mdf18' } },
    { id: 'botnik', name: 'Botník do chodby', description: 'Mělký, dvířka', keywords: ['botnik', 'boty', 'chodba', 'predsin'], values: { niche: false, w: 1000, h: 1000, d: 320, cols: 2, fronts: 'doors', shelves: 3 } },
  ],
  build: (v) => {
    const w = num(v, 'w');
    const h = num(v, 'h');
    const cols = num(v, 'cols');
    const kind = str(v, 'fronts');
    const drawers = `drawers-${str(v, 'drawers')}` as FrontType;
    const mid = Math.floor(cols / 2);
    const fronts: FrontType[] = Array.from({ length: cols }, (_, i) => {
      if (kind === 'open') return 'none';
      if (kind === 'drawers') return drawers;
      if (kind === 'mix' && (cols === 1 ? false : cols === 2 ? i === 1 : i === mid)) return drawers;
      return cols === 1 ? 'door-l' : i % 2 === 0 ? 'door-l' : 'door-r';
    });
    const shelves = kind === 'drawers' ? 0 : num(v, 'shelves');
    const out: Entity[] = [];
    if (on(v, 'niche')) out.push(rect(0, 0, w, h, 'existing', { kind: 'niche', label: 'Nika', niche: emptyNiche() }));
    out.push(
      rect(0, 0, w, h, 'new', {
        kind: 'cabinet',
        label: kind === 'open' ? 'Knihovna' : kind === 'drawers' ? 'Komoda' : 'Skříň',
        splitsX: equal(w, cols),
        splitsY: equal(h, shelves + 1),
        cabinet: defaultCabinet({ view: 'front', depth: num(v, 'd'), plinth: on(v, 'plinth') ? 80 : 0, fronts, materialId: str(v, 'material'), fitToNiche: on(v, 'niche') }),
      }),
    );
    return out;
  },
};

const kitchen: TemplateDef = {
  id: 'kitchen',
  name: 'Kuchyňská linka',
  profession: 'joiner',
  description: 'Spodní linka v půdoryse – rovná, do L nebo do U. Moduly, zásuvky a kontrola kolizí otevírání.',
  keywords: ['kuchyn', 'kuchynska', 'linka', 'kuchynska linka', 'spodni skrinky', 'dresy'],
  dimKeys: ['a', 'b', 'c'],
  params: [
    {
      kind: 'choice',
      key: 'shape',
      label: 'Tvar',
      value: 'L',
      options: [
        { value: 'I', label: 'Rovná' },
        { value: 'L', label: 'Do L' },
        { value: 'U', label: 'Do U' },
      ],
    },
    { kind: 'number', key: 'a', label: 'Délka hlavní stěny', unit: 'mm', value: 3000, min: 900, max: 6000 },
    { kind: 'number', key: 'b', label: 'Délka levé stěny', unit: 'mm', value: 2400, min: 1200, max: 6000, when: (v) => v.shape !== 'I' },
    { kind: 'number', key: 'c', label: 'Délka pravé stěny', unit: 'mm', value: 2000, min: 1200, max: 6000, when: (v) => v.shape === 'U' },
    { kind: 'number', key: 'd', label: 'Hloubka linky', unit: 'mm', value: 600, min: 350, max: 700 },
    { kind: 'number', key: 'module', label: 'Šířka modulu', unit: 'mm', value: 600, min: 300, max: 1000 },
    {
      kind: 'choice',
      key: 'style',
      label: 'Úložný prostor',
      value: 'mix',
      options: [
        { value: 'doors', label: 'Hlavně dvířka' },
        { value: 'mix', label: 'Střídat' },
        { value: 'drawers', label: 'Hlavně zásuvky' },
      ],
    },
    { kind: 'toggle', key: 'radiator', label: 'Radiátor u linky', value: false, hint: 'Přidá překážku – aplikace ohlídá kolizi s otevíráním.' },
  ],
  presets: [
    { id: 'rovna', name: 'Rovná linka', description: '3 m podél jedné stěny', keywords: ['rovna', 'jedna stena', 'garsonka'], values: { shape: 'I', a: 3000 } },
    { id: 'L', name: 'Kuchyň do L', description: 'Roh se slepým modulem', keywords: ['do l', 'rohova', 'roh'], values: { shape: 'L', a: 3000, b: 2400 } },
    { id: 'U', name: 'Kuchyň do U', description: 'Tři stěny', keywords: ['do u', 'tri steny'], values: { shape: 'U', a: 3000, b: 2200, c: 2200 } },
    { id: 'zasuvky', name: 'Moderní – samé zásuvky', description: 'Zásuvky místo dvířek', keywords: ['zasuvky', 'moderni'], values: { style: 'drawers' } },
  ],
  build: (v) => {
    const shape = str(v, 'shape');
    const a = num(v, 'a');
    const d = num(v, 'd');
    const module = num(v, 'module');
    const style = str(v, 'style');
    const pattern: FrontType[] =
      style === 'drawers' ? ['drawers-3', 'drawers-4', 'drawers-3', 'door-double'] : style === 'doors' ? ['door-l', 'door-r', 'door-double', 'drawers-3'] : ['door-l', 'drawers-3', 'door-r', 'door-double'];
    const hasB = shape !== 'I';
    const hasC = shape === 'U';
    const b = hasB ? num(v, 'b') : 0;
    const c = hasC ? num(v, 'c') : 0;
    const nA = Math.max(1, Math.round(a / module));
    // rohové moduly jsou bez čel (slepý roh), jinak by se čela v rohu srazila
    const frontsA: FrontType[] = Array.from({ length: nA }, (_, i) =>
      (hasB && i === 0) || (hasC && i === nA - 1) ? 'none' : (hasB && i === 1) || (hasC && i === nA - 2) ? 'drawers-3' : pattern[i % pattern.length],
    );
    const out: Entity[] = [
      line({ x: -100, y: -100 }, { x: a + (hasC ? 100 : 400), y: -100 }, 'existing', { kind: 'wall', label: 'Stěna A' }),
      rect(0, 0, a, d, 'new', {
        kind: 'cabinet',
        label: 'Linka A',
        splitsX: equal(a, nA),
        cabinet: defaultCabinet({ view: 'plan', height: 850, plinth: 100, frontSide: 'bottom', fronts: frontsA, fitToNiche: false }),
      }),
    ];
    // ulička mezi protilehlými linkami U: když je těsná, protější linka dostane zásuvky (kratší výsuv než křídlo dvířek)
    const aisle = a - 2 * d;
    const side = (x: number, len: number, label: string, frontSide: 'left' | 'right', wallX: number, drawersOnly = false) => {
      // slepý rohový modul musí být delší než výsuv zásuvky v sousedním modulu hlavní linky,
      // jinak se čelo boční linky srazí s vysunutou zásuvkou (kontrolováno testem i v kolizích)
      const run = len - d;
      const blind = Math.min(run, d + 50);
      const m = Math.max(0, Math.round((run - blind) / module));
      const splits = m > 0 ? [blind, ...equal(run - blind, m).map((y) => blind + y)] : [];
      const n = splits.length + 1;
      const fronts: FrontType[] = Array.from({ length: n }, (_, i) => (i === 0 ? 'none' : drawersOnly ? 'drawers-3' : pattern[(i + 1) % pattern.length]));
      out.push(line({ x: wallX, y: -100 }, { x: wallX, y: len + 400 }, 'existing', { kind: 'wall', label: `Stěna ${label}` }));
      out.push(
        rect(x, d, d, len - d, 'new', {
          kind: 'cabinet',
          label: `Linka ${label}`,
          splitsY: splits,
          cabinet: defaultCabinet({ view: 'plan', height: 850, plinth: 100, frontSide, fronts, fitToNiche: false }),
        }),
      );
    };
    if (hasB) side(0, b, 'B', 'right', -100);
    if (hasC) side(a - d, c, 'C', 'left', a + 100, aisle < 1400);
    if (on(v, 'radiator')) out.push(rect(hasB ? -100 : a * 0.4, hasB ? b + 500 : d + 900, hasB ? 100 : 800, hasB ? 800 : 100, 'install', { kind: 'obstacle', label: 'Radiátor' }));
    return resolveFrontCollisions(out);
  },
  warnings: (v) => {
    const w: string[] = [];
    const aisle = num(v, 'a') - 2 * num(v, 'd');
    if (v.shape === 'U' && aisle < 1200)
      w.push(`Ulička mezi linkami B a C má jen ${Math.round(aisle)} mm – doporučeno aspoň 1 200 mm, jinak se otevřená čela srazí. Zvaž kuchyň do L.`);
    else if (v.shape === 'U' && aisle < 1400) w.push('Těsnější ulička – linka C má proto zásuvky místo dvířek.');
    return w;
  },
};

/**
 * Šablona se sama zkontroluje stejnou kontrolou kolizí jako plátno a kolidující čela upraví:
 * dvířka → zásuvky → otevřená police. Nejdřív se mění boční linky (C, B), hlavní linka až nakonec.
 */
function resolveFrontCollisions(entities: Entity[]): Entity[] {
  const priority = (e: Entity) => (e.label === 'Linka C' ? 0 : e.label === 'Linka B' ? 1 : 2);
  for (let iter = 0; iter < 40; iter++) {
    const cols = detectCollisions({ ...emptyDrawing(), entities }, DEFAULT_SETTINGS.joiner);
    if (!cols.length) break;
    // kandidáti: obě strany každé kolize, vybere se ta s nejnižší prioritou (boční linka)
    const cands = cols.flatMap((c) => [
      { id: c.entityId, col: c.column },
      ...(c.withId && c.withColumn !== undefined ? [{ id: c.withId, col: c.withColumn }] : []),
    ]);
    const pick = cands
      .map((c) => ({ ...c, e: entities.find((e) => e.id === c.id) }))
      .filter((c): c is { id: string; col: number; e: RectEntity } => c.e?.type === 'rect' && !!c.e.cabinet && (c.e.cabinet.fronts[c.col] ?? 'none') !== 'none')
      .sort((x, y) => priority(x.e) - priority(y.e))[0];
    if (!pick) break;
    const fronts = [...pick.e.cabinet!.fronts];
    fronts[pick.col] = fronts[pick.col].startsWith('door') ? 'drawers-3' : 'none';
    entities = entities.map((e) => (e.id === pick.id && e.type === 'rect' ? { ...e, cabinet: { ...e.cabinet!, fronts } } : e));
  }
  return entities;
}

/* ------------------------------------------------------------------ tesař */

const pergola: TemplateDef = {
  id: 'pergola',
  name: 'Pergola, přístřešek, carport',
  profession: 'carpenter',
  description: 'Čelní rám (sloupky, vaznice, pásky) + krokve v řezu. Volně stojící, nebo kotvená ke zdi domu.',
  keywords: ['pergola', 'pristresek', 'carport', 'pristresek na auto', 'altan', 'kryte stani', 'terasa zastreseni'],
  dimKeys: ['w', 'depth', 'h'],
  params: [
    {
      kind: 'choice',
      key: 'mount',
      label: 'Konstrukce',
      value: 'free',
      options: [
        { value: 'free', label: 'Volně stojící' },
        { value: 'wall', label: 'Ke zdi domu' },
      ],
    },
    { kind: 'number', key: 'w', label: 'Šířka (rozpon sloupků)', unit: 'mm', value: 4000, min: 1500, max: 8000 },
    { kind: 'number', key: 'depth', label: 'Hloubka', unit: 'mm', value: 3000, min: 1500, max: 7000 },
    { kind: 'number', key: 'h', label: 'Výška sloupku', unit: 'mm', value: 2400, min: 1800, max: 3500 },
    { kind: 'number', key: 'spacing', label: 'Rozteč krokví', unit: 'mm', value: 800, min: 400, max: 1200 },
    { kind: 'number', key: 'over', label: 'Přesah', unit: 'mm', value: 300, min: 0, max: 800 },
    { kind: 'toggle', key: 'braces', label: 'Pásky (vyztužení rohů)', value: true },
    {
      kind: 'choice',
      key: 'post',
      label: 'Sloupky',
      value: '120',
      options: [
        { value: '120', label: '120×120' },
        { value: '140', label: '140×140' },
        { value: '160', label: '160×160' },
      ],
    },
  ],
  presets: [
    { id: 'pergola', name: 'Zahradní pergola', description: 'Volně stojící 4 × 3 m', keywords: ['pergola', 'zahrada', 'altan'], values: { mount: 'free', w: 4000, depth: 3000 } },
    { id: 'terasa', name: 'Zastřešení terasy', description: 'Ke zdi domu', keywords: ['terasa', 'ke zdi', 'k domu'], values: { mount: 'wall', w: 5000, depth: 3000 } },
    { id: 'carport', name: 'Carport na 1 auto', description: '3 × 5,5 m, sloupky 140', keywords: ['carport', 'auto', 'garaz', 'stani'], values: { mount: 'free', w: 3000, depth: 5500, h: 2500, post: '140' } },
  ],
  build: (v) => {
    const w = num(v, 'w');
    const h = num(v, 'h');
    const over = num(v, 'over');
    const depth = num(v, 'depth');
    const ps = num(v, 'post');
    const rafters = Math.ceil(w / num(v, 'spacing')) + 1;
    const wall = str(v, 'mount') === 'wall';
    const postsPerSide = wall ? 1 : 2;
    const br = 600;
    const rl = depth + (wall ? over : 2 * over);
    const slope = rl * 0.03;
    const out: Entity[] = [
      beam({ x: 0, y: h }, { x: 0, y: 0 }, { role: 'sloupek', b: ps, h: ps, qty: postsPerSide, jointA: 'botka', jointB: 'cep' }, 'L'),
      beam({ x: w, y: h }, { x: w, y: 0 }, { role: 'sloupek', b: ps, h: ps, qty: postsPerSide, jointA: 'botka', jointB: 'cep' }, 'P'),
      beam({ x: -over, y: 0 }, { x: w + over, y: 0 }, { role: 'vaznice', b: 120, h: 200, qty: wall ? 1 : 2, jointA: 'none', jointB: 'none' }),
      beam({ x: w + 1200, y: -slope }, { x: w + 1200 + rl, y: 0 }, { role: 'krokev', b: 80, h: 160, qty: rafters, jointA: 'osedlani', jointB: wall ? 'none' : 'osedlani' }, '(řez)'),
      line({ x: -800, y: h }, { x: w + 800, y: h }, 'existing', { kind: 'generic', label: 'Terén' }),
    ];
    if (on(v, 'braces'))
      out.push(
        beam({ x: 0, y: br }, { x: br, y: 0 }, { role: 'pásek', b: 100, h: 100, qty: postsPerSide, jointA: 'cep', jointB: 'cep' }, 'L'),
        beam({ x: w, y: br }, { x: w - br, y: 0 }, { role: 'pásek', b: 100, h: 100, qty: postsPerSide, jointA: 'cep', jointB: 'cep' }, 'P'),
      );
    if (wall) {
      out.push(beam({ x: -over, y: -slope - 300 }, { x: w + over, y: -slope - 300 }, { role: 'vaznice', b: 100, h: 160, qty: 1, jointA: 'none', jointB: 'none' }, 'na zdi'));
      out.push(line({ x: w + 1200 + rl, y: -2600 }, { x: w + 1200 + rl, y: h + 0 }, 'existing', { kind: 'wall', label: 'Zeď domu' }));
    }
    return out;
  },
};

const roof: TemplateDef = {
  id: 'roof',
  name: 'Krov – sedlová / pultová',
  profession: 'carpenter',
  description: 'Příčný řez krovu: krokve, kleštiny, pozednice. Počet vazeb se spočítá z délky objektu.',
  keywords: ['krov', 'strecha', 'sedlova', 'pultova', 'krokve', 'podkrovi', 'garaz strecha', 'rd strecha'],
  dimKeys: ['span', 'length'],
  params: [
    {
      kind: 'choice',
      key: 'type',
      label: 'Typ střechy',
      value: 'gable',
      options: [
        { value: 'gable', label: 'Sedlová' },
        { value: 'shed', label: 'Pultová' },
      ],
    },
    { kind: 'number', key: 'span', label: 'Rozpon (vnější líc zdí)', unit: 'mm', value: 8000, min: 2500, max: 14000 },
    { kind: 'number', key: 'length', label: 'Délka objektu', unit: 'mm', value: 10000, min: 2500, max: 30000 },
    { kind: 'number', key: 'pitch', label: 'Sklon', unit: '°', value: 40, min: 3, max: 60, hint: 'Sklon změříš přístrojem Techta Laser – náklon se zapíše sám.' },
    { kind: 'number', key: 'spacing', label: 'Rozteč krokví', unit: 'mm', value: 900, min: 500, max: 1200 },
    { kind: 'number', key: 'eave', label: 'Přesah okapu', unit: 'mm', value: 500, min: 0, max: 1200 },
    { kind: 'toggle', key: 'collar', label: 'Kleštiny', value: true, when: (v) => v.type === 'gable' },
    {
      kind: 'choice',
      key: 'rafter',
      label: 'Průřez krokve',
      value: '80x180',
      options: [
        { value: '80x160', label: '80×160' },
        { value: '80x180', label: '80×180' },
        { value: '100x200', label: '100×200' },
      ],
    },
  ],
  presets: [
    { id: 'rd', name: 'Rodinný dům – sedlová', description: '8 × 10 m, sklon 40°', keywords: ['rodinny dum', 'rd', 'sedlova'], values: { type: 'gable', span: 8000, length: 10000, pitch: 40 } },
    { id: 'podkrovi', name: 'Obytné podkroví', description: 'Strmá 45°, silnější krokve', keywords: ['podkrovi', 'obytne', 'vikyr'], values: { type: 'gable', pitch: 45, rafter: '100x200', collar: true } },
    { id: 'garaz', name: 'Garáž / dílna – pultová', description: '3 × 6 m, sklon 8°', keywords: ['garaz', 'dilna', 'pultova', 'kulna'], values: { type: 'shed', span: 3000, length: 6000, pitch: 8, rafter: '80x160', eave: 400 } },
  ],
  build: (v) => {
    const span = num(v, 'span');
    const length = num(v, 'length');
    const t = Math.tan(rad(num(v, 'pitch')));
    const eave = num(v, 'eave');
    const [rb, rh] = str(v, 'rafter').split('x').map(Number);
    const pairs = Math.ceil(length / num(v, 'spacing')) + 1;
    const out: Entity[] = [
      line({ x: 0, y: 0 }, { x: 0, y: 1500 }, 'existing', { kind: 'wall', label: 'Obvodová zeď' }),
      line({ x: span, y: 0 }, { x: span, y: 1500 }, 'existing', { kind: 'wall', label: 'Obvodová zeď' }),
      line({ x: 0, y: 0 }, { x: span, y: 0 }, 'existing', { kind: 'generic', label: 'Strop' }),
      beam({ x: 0, y: 1600 }, { x: length, y: 1600 }, { role: 'pozednice', b: 140, h: 160, qty: 2, jointA: 'none', jointB: 'none' }, '(podélně)'),
    ];
    if (str(v, 'type') === 'shed') {
      // pultová: krokev z nižší zdi na vyšší, přesah na obou koncích
      const rise = span * t;
      out.push(line({ x: span, y: 0 }, { x: span, y: -rise }, 'existing', { kind: 'wall', label: 'Nadezdívka' }));
      out.push(beam({ x: -eave, y: eave * t }, { x: span + eave, y: -rise - eave * t }, { role: 'krokev', b: rb, h: rh, qty: pairs, jointA: 'osedlani', jointB: 'osedlani' }));
      return out;
    }
    const rise = (span / 2) * t;
    const ridge = { x: span / 2, y: -rise };
    out.push(
      beam({ x: -eave, y: eave * t }, ridge, { role: 'krokev', b: rb, h: rh, qty: pairs, jointA: 'osedlani', jointB: 'cep' }, 'L'),
      beam({ x: span + eave, y: eave * t }, ridge, { role: 'krokev', b: rb, h: rh, qty: pairs, jointA: 'osedlani', jointB: 'cep' }, 'P'),
    );
    if (on(v, 'collar')) {
      const cy = -rise / 3; // kleština ve 2/3 výšky
      const cx = -cy / t;
      out.push(beam({ x: cx, y: cy }, { x: span - cx, y: cy }, { role: 'kleština', b: 50, h: 160, qty: pairs * 2, jointA: 'platovani', jointB: 'platovani' }));
    }
    return out;
  },
};

const deck: TemplateDef = {
  id: 'deck',
  name: 'Dřevěná terasa – rošt',
  profession: 'carpenter',
  description: 'Nosný rošt terasy v půdoryse: podkladní hranoly a příčné nosníky s roztečí pro prkna.',
  keywords: ['terasa', 'drevena terasa', 'rost', 'mola', 'podlaha venku', 'decking', 'prkna'],
  dimKeys: ['w', 'd'],
  params: [
    { kind: 'number', key: 'w', label: 'Délka terasy', unit: 'mm', value: 5000, min: 1000, max: 15000 },
    { kind: 'number', key: 'd', label: 'Hloubka terasy', unit: 'mm', value: 3000, min: 1000, max: 8000 },
    { kind: 'number', key: 'joist', label: 'Rozteč nosníků', unit: 'mm', value: 450, min: 300, max: 600, hint: 'Pro prkna 25–28 mm max. 450 mm, pro WPC podle výrobce.' },
    { kind: 'number', key: 'bearer', label: 'Rozteč podkladních hranolů', unit: 'mm', value: 1500, min: 600, max: 2500 },
  ],
  presets: [
    { id: 'mala', name: 'Malá terasa', description: '3 × 2 m', keywords: ['mala', 'balkon'], values: { w: 3000, d: 2000 } },
    { id: 'velka', name: 'Velká terasa', description: '6 × 4 m', keywords: ['velka', 'bazen'], values: { w: 6000, d: 4000 } },
  ],
  build: (v) => {
    const w = num(v, 'w');
    const d = num(v, 'd');
    const nJ = Math.floor(w / num(v, 'joist')) + 1;
    const nB = Math.floor(d / num(v, 'bearer')) + 1;
    const out: Entity[] = [rect(0, 0, w, d, 'existing', { kind: 'generic', label: 'Plocha terasy' })];
    for (let i = 0; i < nB; i++) {
      const y = nB === 1 ? d / 2 : (d * i) / (nB - 1);
      out.push(beam({ x: 0, y }, { x: w, y }, { role: 'práh', b: 100, h: 100, qty: 1, jointA: 'none', jointB: 'none' }, i === 0 ? 'podklad' : undefined));
    }
    out.push(beam({ x: 0, y: 0 }, { x: 0, y: d }, { role: 'trám', b: 45, h: 70, qty: nJ, jointA: 'none', jointB: 'none' }, 'nosník'));
    return out;
  },
};

/* ------------------------------------------------------------------ stavař */

const partition: TemplateDef = {
  id: 'partition',
  name: 'Příčka – SDK nebo zděná',
  profession: 'builder',
  description: 'Pohled na příčku s dveřmi nebo oknem. Desky, profily, vata, nebo tvárnice, lepidlo a spotřební materiál.',
  keywords: ['pricka', 'sdk', 'sadrokarton', 'zdena', 'zdivo', 'stena', 'predstena', 'ytong', 'porotherm', 'tvarnice'],
  dimKeys: ['w', 'h'],
  params: [
    {
      kind: 'choice',
      key: 'system',
      label: 'Systém',
      value: 'sdk',
      options: [
        { value: 'sdk', label: 'Sádrokarton' },
        { value: 'masonry', label: 'Zděná' },
      ],
    },
    { kind: 'number', key: 'w', label: 'Délka', unit: 'mm', value: 4000, min: 600, max: 12000 },
    { kind: 'number', key: 'h', label: 'Výška', unit: 'mm', value: 2650, min: 1500, max: 4500 },
    {
      kind: 'choice',
      key: 'layers',
      label: 'Opláštění',
      value: '1',
      options: [
        { value: '1', label: '1 deska' },
        { value: '2', label: '2 desky (akustika, požár)' },
      ],
      when: (v) => v.system === 'sdk',
    },
    { kind: 'toggle', key: 'insulation', label: 'Minerální vata', value: true, when: (v) => v.system === 'sdk' },
    {
      kind: 'choice',
      key: 'block',
      label: 'Tvárnice',
      value: 'ytong100',
      options: [
        { value: 'ytong100', label: 'Pórobeton 100' },
        { value: 'ytong150', label: 'Pórobeton 150' },
        { value: 'p115', label: 'Cihla 11,5' },
        { value: 'p14', label: 'Cihla 14' },
      ],
      when: (v) => v.system === 'masonry',
    },
    { kind: 'toggle', key: 'door', label: 'Dveře', value: true },
    { kind: 'number', key: 'doorW', label: 'Šířka dveří', unit: 'mm', value: 800, min: 600, max: 1600, when: (v) => v.door === true },
    { kind: 'toggle', key: 'window', label: 'Okno / prosvětlení', value: false },
    { kind: 'number', key: 'winW', label: 'Šířka okna', unit: 'mm', value: 1200, min: 400, max: 4000, when: (v) => v.window === true },
  ],
  presets: [
    { id: 'kancelar', name: 'SDK příčka do kanceláře', description: 'S dveřmi, vata', keywords: ['kancelar', 'sdk', 'sadrokarton'], values: { system: 'sdk', w: 4000, h: 2650, door: true } },
    { id: 'akustika', name: 'Akustická SDK příčka', description: '2 desky, vata', keywords: ['akustika', 'hluk', 'zvukova', 'loznice'], values: { system: 'sdk', layers: '2', insulation: true } },
    { id: 'koupelna', name: 'Zděná příčka koupelny', description: 'Pórobeton 100', keywords: ['koupelna', 'wc', 'zdena', 'ytong'], values: { system: 'masonry', block: 'ytong100', w: 2400, h: 2600, door: true, doorW: 700 } },
  ],
  build: (v) => {
    const w = num(v, 'w');
    const h = num(v, 'h');
    const sdk = str(v, 'system') === 'sdk';
    const out: Entity[] = [
      rect(0, 0, w, h, 'new', {
        kind: 'wall',
        label: sdk ? 'SDK příčka' : 'Zděná příčka',
        wall: sdk ? defaultWall({ system: 'sdk', boardLayers: str(v, 'layers') === '2' ? 2 : 1, insulation: on(v, 'insulation') }) : defaultWall({ system: 'masonry', blockId: str(v, 'block') }),
      }),
    ];
    const doorW = on(v, 'door') ? Math.min(num(v, 'doorW'), w - 400) : 0;
    if (doorW > 0) out.push(rect(Math.min(600, w - doorW - 150), h - 1980, doorW + 70, 1980, 'new', { kind: 'opening', label: 'Dveře', opening: { type: 'door' } }));
    if (on(v, 'window')) {
      const ww = Math.min(num(v, 'winW'), w - (doorW ? doorW + 1000 : 300));
      if (ww >= 300) out.push(rect(w - ww - 300, 900, ww, Math.min(1200, h - 1300), 'new', { kind: 'opening', label: 'Okno', opening: { type: 'window' } }));
    }
    return out;
  },
};

const tiles: TemplateDef = {
  id: 'tiles',
  name: 'Obklad stěny',
  profession: 'builder',
  description: 'Stěna k obložení – počet obkladů s prořezem, lepidlo, spárovačka. Okno se odečte.',
  keywords: ['obklad', 'obkladacky', 'dlazba', 'koupelna', 'kuchyn obklad', 'zrcadlo', 'sprcha'],
  dimKeys: ['w', 'h'],
  params: [
    { kind: 'number', key: 'w', label: 'Šířka stěny', unit: 'mm', value: 2400, min: 300, max: 8000 },
    { kind: 'number', key: 'h', label: 'Výška obkladu', unit: 'mm', value: 2000, min: 300, max: 3500 },
    {
      kind: 'choice',
      key: 'tile',
      label: 'Formát obkladu',
      value: '300x600',
      options: [
        { value: '200x250', label: '20×25' },
        { value: '300x600', label: '30×60' },
        { value: '600x600', label: '60×60' },
        { value: '600x1200', label: '60×120' },
        { value: '100x300', label: 'Metro 10×30' },
      ],
    },
    { kind: 'toggle', key: 'window', label: 'Okno ve stěně', value: false },
    { kind: 'number', key: 'win', label: 'Šířka okna', unit: 'mm', value: 900, min: 300, max: 3000, when: (v) => v.window === true },
  ],
  presets: [
    { id: 'koupelna', name: 'Koupelna do stropu', description: '2,4 × 2,6 m, 30×60', keywords: ['koupelna', 'sprcha', 'do stropu'], values: { w: 2400, h: 2600, tile: '300x600' } },
    { id: 'zalinka', name: 'Za kuchyňskou linku', description: 'Pás 60 cm, metro', keywords: ['kuchyn', 'za linku', 'zastena', 'metro'], values: { w: 3000, h: 600, tile: '100x300', window: false } },
    { id: 'velkoformat', name: 'Velkoformát', description: '60×120', keywords: ['velkoformat', 'velke'], values: { tile: '600x1200' } },
  ],
  build: (v) => {
    const w = num(v, 'w');
    const h = num(v, 'h');
    const [tw, th] = str(v, 'tile').split('x').map(Number);
    const out: Entity[] = [rect(0, 0, w, h, 'new', { kind: 'wall', label: 'Obklad', wall: defaultWall({ system: 'tiles', tileW: tw, tileH: th }) })];
    if (on(v, 'window')) {
      const ww = Math.min(num(v, 'win'), w - 200);
      out.push(rect((w - ww) / 2, Math.min(200, h / 4), ww, Math.min(900, h * 0.6), 'existing', { kind: 'opening', label: 'Okno', opening: { type: 'window' } }));
    }
    return out;
  },
};

export const TEMPLATES: TemplateDef[] = [wardrobe, kitchen, pergola, roof, deck, partition, tiles];

export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id);

/** Posune vygenerované entity tak, aby levý horní roh byl v bodě `at`. */
export function placeEntities(entities: Entity[], at: Vec): Entity[] {
  let minX = Infinity;
  let minY = Infinity;
  for (const e of entities) {
    if (e.type === 'line') {
      minX = Math.min(minX, e.a.x, e.b.x);
      minY = Math.min(minY, e.a.y, e.b.y);
    } else {
      minX = Math.min(minX, e.x);
      minY = Math.min(minY, e.y);
    }
  }
  if (!Number.isFinite(minX)) return entities;
  const dx = at.x - minX;
  const dy = at.y - minY;
  return entities.map((e) =>
    e.type === 'line'
      ? { ...e, a: { x: e.a.x + dx, y: e.a.y + dy }, b: { x: e.b.x + dx, y: e.b.y + dy } }
      : { ...e, x: e.x + dx, y: e.y + dy },
  );
}

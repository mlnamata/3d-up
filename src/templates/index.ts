import type { BeamProps, Entity, FrontType, LayerId, LineEntity, Profession, RectEntity, Vec } from '../types';
import { defaultBeam, defaultCabinet, defaultWall, emptyNiche } from '../data/defaults';
import { uid } from '../lib/id';
import { rad } from '../lib/geometry';

export interface TemplateParam {
  key: string;
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
}

export interface TemplateDef {
  id: string;
  name: string;
  profession: Profession;
  description: string;
  params: TemplateParam[];
  build: (p: Record<string, number>) => Entity[];
}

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

export const TEMPLATES: TemplateDef[] = [
  {
    id: 'wardrobe',
    name: 'Vestavěná skříň',
    profession: 'joiner',
    description: 'Nika + korpus s příčkami, policemi a dvířky (pohled zepředu).',
    params: [
      { key: 'w', label: 'Šířka niky', unit: 'mm', value: 2000, min: 400, max: 6000 },
      { key: 'h', label: 'Výška niky', unit: 'mm', value: 2600, min: 600, max: 3200 },
      { key: 'd', label: 'Hloubka', unit: 'mm', value: 600, min: 250, max: 900 },
      { key: 'cols', label: 'Počet sekcí', unit: 'ks', value: 3, min: 1, max: 8 },
      { key: 'shelves', label: 'Polic v sekci', unit: 'ks', value: 4, min: 0, max: 10 },
    ],
    build: (p) => {
      const fronts: FrontType[] = Array.from({ length: p.cols }, (_, i) =>
        p.cols >= 3 && i === Math.floor(p.cols / 2) ? 'drawers-3' : i % 2 === 0 ? 'door-l' : 'door-r',
      );
      return [
        rect(0, 0, p.w, p.h, 'existing', { kind: 'niche', label: 'Nika', niche: emptyNiche() }),
        rect(0, 0, p.w, p.h, 'new', {
          kind: 'cabinet',
          label: 'Vestavěná skříň',
          splitsX: equal(p.w, p.cols),
          splitsY: equal(p.h, p.shelves + 1),
          cabinet: defaultCabinet({ view: 'front', depth: p.d, plinth: 80, fronts }),
        }),
      ];
    },
  },
  {
    id: 'kitchen-l',
    name: 'Kuchyně do L',
    profession: 'joiner',
    description: 'Spodní linka do L v půdoryse – moduly, šuplíky, kontrola kolizí.',
    params: [
      { key: 'a', label: 'Délka stěny A', unit: 'mm', value: 3000, min: 1200, max: 6000 },
      { key: 'b', label: 'Délka stěny B', unit: 'mm', value: 2400, min: 1200, max: 6000 },
      { key: 'd', label: 'Hloubka linky', unit: 'mm', value: 600, min: 350, max: 700 },
      { key: 'module', label: 'Šířka modulu', unit: 'mm', value: 600, min: 300, max: 1000 },
    ],
    build: (p) => {
      const nA = Math.max(1, Math.round(p.a / p.module));
      const nB = Math.max(1, Math.round((p.b - p.d) / p.module));
      const pattern: FrontType[] = ['door-l', 'drawers-3', 'door-r', 'door-double'];
      // rohové moduly: A0 je slepý roh, A1 šuplíky, B0 otevřená police – jinak by se čela v rohu L srazila
      const frontsA: FrontType[] = Array.from({ length: nA }, (_, i) => (i === 0 ? 'none' : i === 1 ? 'drawers-3' : pattern[(i - 2) % pattern.length]));
      const frontsB: FrontType[] = Array.from({ length: nB }, (_, i) => (i === 0 ? 'none' : pattern[(i + 1) % pattern.length]));
      return [
        line({ x: -100, y: -100 }, { x: p.a + 400, y: -100 }, 'existing', { kind: 'wall', label: 'Stěna A' }),
        line({ x: -100, y: -100 }, { x: -100, y: p.b + 400 }, 'existing', { kind: 'wall', label: 'Stěna B' }),
        rect(0, 0, p.a, p.d, 'new', {
          kind: 'cabinet',
          label: 'Linka A',
          splitsX: equal(p.a, nA),
          cabinet: defaultCabinet({ view: 'plan', height: 850, plinth: 100, frontSide: 'bottom', fronts: frontsA, fitToNiche: false }),
        }),
        rect(0, p.d, p.d, p.b - p.d, 'new', {
          kind: 'cabinet',
          label: 'Linka B',
          splitsY: equal(p.b - p.d, nB),
          cabinet: defaultCabinet({ view: 'plan', height: 850, plinth: 100, frontSide: 'right', fronts: frontsB, fitToNiche: false }),
        }),
        rect(-100, p.b + 500, 100, 800, 'install', { kind: 'obstacle', label: 'Radiátor' }),
      ];
    },
  },
  {
    id: 'pergola',
    name: 'Pergola / přístřešek',
    profession: 'carpenter',
    description: 'Čelní rám (sloupky, vaznice, pásky) + krokve v řezu.',
    params: [
      { key: 'w', label: 'Šířka (rozpon sloupků)', unit: 'mm', value: 4000, min: 1500, max: 8000 },
      { key: 'h', label: 'Výška sloupku', unit: 'mm', value: 2400, min: 1800, max: 3500 },
      { key: 'depth', label: 'Hloubka', unit: 'mm', value: 3000, min: 1500, max: 6000 },
      { key: 'spacing', label: 'Rozteč krokví', unit: 'mm', value: 800, min: 400, max: 1200 },
      { key: 'over', label: 'Přesah', unit: 'mm', value: 300, min: 0, max: 800 },
    ],
    build: (p) => {
      const rafters = Math.ceil(p.w / p.spacing) + 1;
      const br = 600;
      const rl = p.depth + 2 * p.over;
      const slope = rl * 0.03;
      return [
        beam({ x: 0, y: p.h }, { x: 0, y: 0 }, { role: 'sloupek', b: 120, h: 120, qty: 2, jointA: 'botka', jointB: 'cep' }, 'L'),
        beam({ x: p.w, y: p.h }, { x: p.w, y: 0 }, { role: 'sloupek', b: 120, h: 120, qty: 2, jointA: 'botka', jointB: 'cep' }, 'P'),
        beam({ x: -p.over, y: 0 }, { x: p.w + p.over, y: 0 }, { role: 'vaznice', b: 120, h: 200, qty: 2, jointA: 'none', jointB: 'none' }),
        beam({ x: 0, y: br }, { x: br, y: 0 }, { role: 'pásek', b: 100, h: 100, qty: 2, jointA: 'cep', jointB: 'cep' }, 'L'),
        beam({ x: p.w, y: br }, { x: p.w - br, y: 0 }, { role: 'pásek', b: 100, h: 100, qty: 2, jointA: 'cep', jointB: 'cep' }, 'P'),
        beam({ x: p.w + 1200, y: -slope }, { x: p.w + 1200 + rl, y: 0 }, { role: 'krokev', b: 80, h: 160, qty: rafters, jointA: 'osedlani', jointB: 'osedlani' }, '(řez)'),
        line({ x: -800, y: p.h }, { x: p.w + 800, y: p.h }, 'existing', { kind: 'generic', label: 'Terén' }),
      ];
    },
  },
  {
    id: 'gable-roof',
    name: 'Sedlová střecha',
    profession: 'carpenter',
    description: 'Příčný řez krovu: krokve, kleština, pozednice; počet vazeb z délky objektu.',
    params: [
      { key: 'span', label: 'Rozpon (vnější líc zdí)', unit: 'mm', value: 8000, min: 3000, max: 14000 },
      { key: 'pitch', label: 'Sklon střechy', unit: '°', value: 40, min: 15, max: 60 },
      { key: 'length', label: 'Délka objektu', unit: 'mm', value: 10000, min: 3000, max: 30000 },
      { key: 'spacing', label: 'Rozteč krokví', unit: 'mm', value: 900, min: 600, max: 1200 },
      { key: 'eave', label: 'Přesah okapu (vodorovně)', unit: 'mm', value: 500, min: 0, max: 1000 },
    ],
    build: (p) => {
      const t = Math.tan(rad(p.pitch));
      const rise = (p.span / 2) * t;
      const pairs = Math.ceil(p.length / p.spacing) + 1;
      const ridge = { x: p.span / 2, y: -rise };
      const eL = { x: -p.eave, y: p.eave * t };
      const eR = { x: p.span + p.eave, y: p.eave * t };
      const cy = -rise / 3; // kleština ve 2/3 výšky
      const cx = (-cy) / t;
      return [
        line({ x: 0, y: 0 }, { x: 0, y: 1500 }, 'existing', { kind: 'wall', label: 'Obvodová zeď' }),
        line({ x: p.span, y: 0 }, { x: p.span, y: 1500 }, 'existing', { kind: 'wall', label: 'Obvodová zeď' }),
        line({ x: 0, y: 0 }, { x: p.span, y: 0 }, 'existing', { kind: 'generic', label: 'Strop' }),
        beam(eL, ridge, { role: 'krokev', b: 80, h: 180, qty: pairs, jointA: 'osedlani', jointB: 'cep' }, 'L'),
        beam(eR, ridge, { role: 'krokev', b: 80, h: 180, qty: pairs, jointA: 'osedlani', jointB: 'cep' }, 'P'),
        beam({ x: cx, y: cy }, { x: p.span - cx, y: cy }, { role: 'kleština', b: 50, h: 160, qty: pairs * 2, jointA: 'platovani', jointB: 'platovani' }),
        beam({ x: 0, y: 1200 + 400 }, { x: p.length, y: 1200 + 400 }, { role: 'pozednice', b: 140, h: 160, qty: 2, jointA: 'none', jointB: 'none' }, '(podélně)'),
      ];
    },
  },
  {
    id: 'sdk-wall',
    name: 'SDK příčka',
    profession: 'builder',
    description: 'Pohled na příčku s dveřním otvorem – desky, profily, vata, spotřební materiál.',
    params: [
      { key: 'w', label: 'Délka příčky', unit: 'mm', value: 4000, min: 600, max: 12000 },
      { key: 'h', label: 'Výška příčky', unit: 'mm', value: 2650, min: 1500, max: 4000 },
      { key: 'door', label: 'Šířka dveří (0 = bez)', unit: 'mm', value: 800, min: 0, max: 1600 },
    ],
    build: (p) => {
      const out: Entity[] = [rect(0, 0, p.w, p.h, 'new', { kind: 'wall', label: 'SDK příčka', wall: defaultWall({ system: 'sdk' }) })];
      if (p.door > 0)
        out.push(rect(600, p.h - 1970 - 10, p.door + 70, 1970 + 10, 'new', { kind: 'opening', label: 'Dveře', opening: { type: 'door' } }));
      return out;
    },
  },
  {
    id: 'tiles',
    name: 'Obklad stěny',
    profession: 'builder',
    description: 'Stěna k obložení s oknem – počet obkladů, lepidlo, spárovačka.',
    params: [
      { key: 'w', label: 'Šířka stěny', unit: 'mm', value: 2400, min: 500, max: 8000 },
      { key: 'h', label: 'Výška obkladu', unit: 'mm', value: 2000, min: 300, max: 3500 },
      { key: 'win', label: 'Šířka okna (0 = bez)', unit: 'mm', value: 900, min: 0, max: 3000 },
    ],
    build: (p) => {
      const out: Entity[] = [rect(0, 0, p.w, p.h, 'new', { kind: 'wall', label: 'Obklad', wall: defaultWall({ system: 'tiles', tileW: 300, tileH: 600 }) })];
      if (p.win > 0) out.push(rect((p.w - p.win) / 2, 200, p.win, 900, 'existing', { kind: 'opening', label: 'Okno', opening: { type: 'window' } }));
      return out;
    },
  },
];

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
  const dx = at.x - minX;
  const dy = at.y - minY;
  return entities.map((e) =>
    e.type === 'line'
      ? { ...e, a: { x: e.a.x + dx, y: e.a.y + dy }, b: { x: e.b.x + dx, y: e.b.y + dy } }
      : { ...e, x: e.x + dx, y: e.y + dy },
  );
}

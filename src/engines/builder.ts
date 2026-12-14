import type { BuilderSettings, Drawing, LineEntity, RectEntity } from '../types';
import { defaultWall } from '../data/defaults';
import { wallHeight } from '../lib/views';
import { closestOnSegment } from '../lib/geometry';
import type { AreaReport, BomLine, ProductionResult } from '../types/production';
import { rectOverlapArea } from '../lib/geometry';
import { BLOCKS, blockById, WEIGHTS, anchorForSubstrate } from '../data/materials';
import { mergeBom } from './joiner';
import { m2, num, kg } from '../lib/format';
import type { SiteInfo } from '../types';

/** Otvory (okna/dveře) ležící v ploše stěny – vrací plochu průniku v m². */
export function openingsIn(wall: RectEntity, drawing: Drawing) {
  return drawing.entities
    .filter((e): e is RectEntity => e.type === 'rect' && e.kind === 'opening' && e.id !== wall.id)
    .map((o) => ({ o, area: rectOverlapArea(wall, o) / 1e6 }))
    .filter((x) => x.area > 0);
}

/** Svislé dělení stěny na moduly (desky SDK / řady zdiva / obklad) pro vykreslení na plátně. */
export function moduleGrid(wall: RectEntity, s: BuilderSettings): { xs: number[]; ys: number[]; stagger: boolean } {
  const p = wall.wall;
  if (!p) return { xs: [], ys: [], stagger: false };
  const steps = (total: number, step: number) => {
    const out: number[] = [];
    for (let v = step; v < total - 1; v += step) out.push(v);
    return out;
  };
  if (p.system === 'sdk') {
    const bh = s.boardH >= wall.h ? 0 : s.boardH;
    return { xs: steps(wall.w, s.boardW), ys: bh ? steps(wall.h, bh) : [], stagger: false };
  }
  if (p.system === 'masonry') {
    const b = blockById(p.blockId);
    return { xs: steps(wall.w, b.l), ys: steps(wall.h, b.h), stagger: true };
  }
  return { xs: steps(wall.w, p.tileW + 2), ys: steps(wall.h, p.tileH + 2), stagger: false };
}

type Opening = { o: RectEntity; area: number };
type WallItem = { w: RectEntity; ops: Opening[]; name?: string; system?: string };

/** Výška otvoru z půdorysu (dveře / okno) – stejná jako v pohledech. */
const openingHeight = (o: RectEntity) => (o.opening?.type === 'window' ? 1500 : 1970);

/**
 * Stěny nakreslené čarou v půdorysu (nová konstrukce, ne stávající) → plochy stěn:
 * délka osy × výška místnosti; dveře a okna ležící na stěně se odečtou.
 * Tloušťka určí systém: 100/125 mm SDK příčka, jinak zdivo z tvárnice stejné tloušťky
 * (když v katalogu není, spočítá se jen plocha).
 */
export function planWalls(drawing: Drawing): WallItem[] {
  const H = wallHeight(drawing);
  const lines = drawing.entities.filter((e): e is LineEntity => e.type === 'line' && e.kind === 'wall' && e.layer !== 'existing');
  const openings = drawing.entities.filter((e): e is RectEntity => e.type === 'rect' && e.kind === 'opening' && !!e.opening?.plan);
  return lines.map((l, i) => {
    const L = Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y);
    const ux = L ? (l.b.x - l.a.x) / L : 1;
    const uy = L ? (l.b.y - l.a.y) / L : 0;
    const t = l.thickness ?? 0;
    const ops: Opening[] = openings
      .map((o) => {
        const c = { x: o.x + o.w / 2, y: o.y + o.h / 2 };
        const along = Math.abs(ux) * o.w + Math.abs(uy) * o.h;
        const across = Math.abs(uy) * o.w + Math.abs(ux) * o.h;
        const hit = closestOnSegment(c, l.a, l.b);
        if (hit.d > across / 2 + t / 2 + 50 || hit.t <= 0 || hit.t >= 1) return null;
        const width = Math.min(along, L);
        return { o: { ...o, w: width }, area: (width * Math.min(openingHeight(o), H)) / 1e6 };
      })
      .filter((x): x is Opening => !!x);
    const sdk = t === 100 || t === 125 || (t > 0 && t < 100);
    const block = sdk ? undefined : BLOCKS.find((b) => b.t === t);
    const wall = sdk ? defaultWall({ system: 'sdk' }) : block ? defaultWall({ system: 'masonry', blockId: block.id }) : undefined;
    const rect: RectEntity = { id: l.id, type: 'rect', layer: l.layer, label: l.label, x: 0, y: 0, w: L, h: H, kind: 'wall', splitsX: [], splitsY: [], wall };
    return { w: rect, ops, name: l.label || `Stěna ${i + 1}`, system: wall ? undefined : `Stěna tl. ${t ? `${t / 10} cm` : '?'} – jen plocha` };
  });
}

export function computeBuilder(drawing: Drawing, s: BuilderSettings, site: SiteInfo): ProductionResult {
  const items: WallItem[] = [
    ...drawing.entities.filter((e): e is RectEntity => e.type === 'rect' && e.kind === 'wall' && !!e.wall).map((w) => ({ w, ops: openingsIn(w, drawing) })),
    ...planWalls(drawing),
  ];
  const warnings: string[] = [];
  const bom: BomLine[] = [];
  const areas: AreaReport[] = [];
  if (!items.length) warnings.push('Výkres neobsahuje žádnou stěnu. Nakresli stěny čarou typu „Stěna“ v půdorysu, nebo obdélník „Stěna / plocha“ v pohledu.');
  const areaOnly = items.filter((x) => !x.w.wall);
  if (areaOnly.length) warnings.push(`${areaOnly.length} ${areaOnly.length === 1 ? 'stěna má' : 'stěn má'} tloušťku, pro kterou není v katalogu tvárnice – počítám u ${areaOnly.length === 1 ? 'ní' : 'nich'} jen plochu.`);

  let hours = 0;
  items.forEach(({ w, ops, name: itemName, system }, i) => {
    const name = itemName ?? (w.label || `Plocha ${i + 1}`);
    const gross = (w.w * w.h) / 1e6;
    if (!w.wall) {
      const openings = ops.reduce((x, o) => x + o.area, 0);
      const net = Math.max(0, gross - openings);
      areas.push({ entityId: w.id, name, system: system ?? 'Stěna', grossM2: gross, openingsM2: openings, netM2: net, units: Math.round(net * 100) / 100, unitName: 'm²' });
      return;
    }
    const p = w.wall;
    const openings = ops.reduce((x, o) => x + o.area, 0);
    const net = Math.max(0, gross - openings);
    const waste = 1 + (p.wastePct > 0 ? p.wastePct : s.wastePct) / 100;
    // dveřní otvor přeruší spodní UW profil
    const doorWidthM = ops.filter((o) => o.o.opening?.type === 'door').reduce((x, o) => x + o.o.w / 1000, 0);

    if (p.system === 'sdk') {
      const boardH = [2000, 2600, 2750, 3000].find((h) => h >= w.h) ?? s.boardH;
      const boardArea = (s.boardW * boardH) / 1e6;
      const boardM2 = net * p.sides * p.boardLayers * waste;
      const boards = Math.ceil(boardM2 / boardArea);
      const studs = Math.floor(w.w / s.studSpacing) + 1 + ops.length * 2;
      const cwM = (studs * w.h) / 1000 + ops.reduce((x, o) => x + o.o.w / 1000, 0); // + překlady nad otvory
      const uwM = (2 * w.w) / 1000 - doorWidthM + ops.reduce((x, o) => x + (o.o.w + 400) / 1000, 0); // + výměny nad otvory
      const layersTotal = p.sides * p.boardLayers;
      const screws = Math.ceil(net * layersTotal * 20 * 1.05); // ~20 ks/m² na vrstvu
      const tapeM = net * p.sides * 1.5;
      const fillerKg = net * p.sides * WEIGHTS.fillerKgM2 * p.boardLayers;
      areas.push({ entityId: w.id, name, system: 'SDK příčka / předstěna', grossM2: gross, openingsM2: openings, netM2: net, units: boards, unitName: `desek ${s.boardW}×${boardH}` });
      bom.push(
        { key: 'sdk', name: `SDK deska GKB 12,5 (${s.boardW}×${boardH})`, qty: Math.round(boards * boardArea * 100) / 100, unit: 'm²', group: 'material', note: `${boards} ks desek · ${p.sides} str. × ${p.boardLayers} vrstva`, weightKg: boards * boardArea * WEIGHTS.sdkBoardKgM2 },
        { key: 'cw', name: 'Profil CW 50', qty: Math.round(cwM * 1.05 * 10) / 10, unit: 'bm', group: 'material', note: `${studs} stojek po ${num(w.h / 1000, 2)} m, rozteč ${s.studSpacing} mm`, weightKg: cwM * WEIGHTS.cwKgM },
        { key: 'uw', name: 'Profil UW 50', qty: Math.round(uwM * 1.05 * 10) / 10, unit: 'bm', group: 'material', weightKg: uwM * WEIGHTS.uwKgM },
        { key: 'sealtape', name: 'Těsnicí páska pod profily', qty: Math.round(((2 * w.w + 2 * w.h) / 1000) * 10) / 10, unit: 'bm', group: 'consumable' },
        { key: 'sdkscrew', name: 'Vrut TN 25', qty: screws, unit: 'ks', group: 'consumable', weightKg: screws * 0.0015 },
        { key: 'tape', name: 'Výztužná páska na spáry', qty: Math.ceil(tapeM), unit: 'bm', group: 'consumable' },
        { key: 'filler', name: 'Spárovací tmel', qty: Math.round(fillerKg * 10) / 10, unit: 'kg', group: 'consumable', weightKg: fillerKg },
        { key: 'anchor', name: anchorForSubstrate[site.substrate] ?? 'Kotvení', qty: Math.ceil((2 * w.w + 2 * w.h) / 800), unit: 'ks', group: 'consumable', note: 'kotvení UW/CW po 800 mm' },
      );
      if (p.insulation) bom.push({ key: 'wool', name: 'Minerální vata 50 mm', qty: Math.round(net * 1.05 * 100) / 100, unit: 'm²', group: 'material', weightKg: net * WEIGHTS.woolKgM2 });
      hours += net * (0.45 * p.sides * p.boardLayers + 0.3);
    } else if (p.system === 'masonry') {
      const b = blockById(p.blockId);
      const perM2 = 1 / ((b.l + 3) * (b.h + 3) / 1e6);
      const blocks = Math.ceil(net * perM2 * waste);
      const glue = net * b.adhesiveKgM2 * waste;
      areas.push({ entityId: w.id, name, system: `Zdivo – ${b.name}`, grossM2: gross, openingsM2: openings, netM2: net, units: blocks, unitName: 'tvárnic' });
      bom.push(
        { key: 'block', name: b.name, qty: blocks, unit: 'ks', group: 'material', note: `${num(perM2, 1)} ks/m²`, weightKg: blocks * b.kgPerPiece },
        { key: 'masonryglue', name: 'Lepidlo / malta na zdivo', qty: Math.round(glue * 10) / 10, unit: 'kg', group: 'consumable', weightKg: glue },
      );
      if (ops.length) bom.push({ key: 'anchor', name: 'Překlad / ztužení nad otvorem', qty: ops.length, unit: 'ks', group: 'consumable', note: 'dle délky otvoru + 2× 125 mm uložení' });
      hours += net * 0.9;
    } else {
      const tileArea = (p.tileW * p.tileH) / 1e6;
      const tiles = Math.ceil((net / tileArea) * waste);
      const tileM2 = tiles * tileArea;
      areas.push({ entityId: w.id, name, system: `Obklad ${p.tileW}×${p.tileH}`, grossM2: gross, openingsM2: openings, netM2: net, units: tiles, unitName: 'ks obkladu' });
      bom.push(
        { key: 'tile', name: `Obklad ${p.tileW}×${p.tileH} mm`, qty: Math.round(tileM2 * 100) / 100, unit: 'm²', group: 'material', note: `${tiles} ks vč. ${Math.round((waste - 1) * 100)} % prořezu`, weightKg: tileM2 * WEIGHTS.tileKgM2 },
        { key: 'tileglue', name: 'Lepidlo na obklad (C2T)', qty: Math.ceil(net * WEIGHTS.tileAdhesiveKgM2), unit: 'kg', group: 'consumable', weightKg: net * WEIGHTS.tileAdhesiveKgM2 },
        { key: 'grout', name: 'Spárovací hmota', qty: Math.round(net * WEIGHTS.groutKgM2 * 10) / 10, unit: 'kg', group: 'consumable', weightKg: net * WEIGHTS.groutKgM2 },
        { key: 'primer', name: 'Penetrace', qty: Math.ceil(net * 0.2), unit: 'l', group: 'consumable', weightKg: net * 0.2 },
      );
      hours += net * 1.1;
    }
  });

  const merged = mergeBom(bom);
  if (!site.substrate && items.length) warnings.push('Není zadán podklad – kotvení a penetraci nelze správně určit.');
  if (hours > 0) merged.push({ key: 'labor', name: 'Stavební práce', qty: Math.round(hours * 2) / 2, unit: 'h', group: 'labor' });
  const weightKg = merged.reduce((x, l) => x + (l.weightKg ?? 0), 0);
  const net = areas.reduce((x, a) => x + a.netM2, 0);
  const gross = areas.reduce((x, a) => x + a.grossM2, 0);

  return {
    profession: 'builder',
    parts: [],
    stockPlans: [],
    areas,
    bom: merged,
    weightKg,
    warnings,
    collisions: [],
    summary: [
      { label: 'Ploch', value: String(areas.length) },
      { label: 'Hrubá plocha', value: m2(gross) },
      { label: 'Čistá plocha', value: m2(net) },
      { label: 'Hmotnost', value: kg(weightKg, 0) },
    ],
  };
}

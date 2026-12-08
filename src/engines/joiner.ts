import type { Drawing, EdgeMm, JoinerSettings, PartOverride, RectEntity, SiteInfo } from '../types';
import type { BomLine, CutPart, ProductionResult } from '../types/production';
import { columnBounds, rectContains, rowBounds } from '../lib/geometry';
import { analyzeNiche } from './niche';
import { hingesForDoor, runnerLength, sheetById, WEIGHTS, anchorForSubstrate } from '../data/materials';
import { detectCollisions } from './collisions';
import { mm, m2, num } from '../lib/format';

type Edges = [EdgeMm, EdgeMm, EdgeMm, EdgeMm];

interface PartInput {
  entityId: string;
  group: string;
  role: string;
  name: string;
  length: number;
  width: number;
  qty: number;
  materialId: string;
  grain: 'L' | 'W' | 'none';
  edges: Edges;
  note?: string;
}

/** Vnější rozměry korpusu po zohlednění niky (měření ve 3 bodech) a montážních spár. */
export function cabinetOuter(rect: RectEntity, drawing: Drawing, s: JoinerSettings) {
  const cab = rect.cabinet!;
  const isPlan = cab.view === 'plan';
  let W = rect.w;
  let H = isPlan ? cab.height : rect.h;
  const D = isPlan ? (cab.frontSide === 'left' || cab.frontSide === 'right' ? rect.w : rect.h) : cab.depth;
  if (isPlan && (cab.frontSide === 'left' || cab.frontSide === 'right')) W = rect.h;
  let niche: RectEntity | undefined;
  let blendSide = 0;
  let blendTop = 0;
  const notes: string[] = [];
  if (!isPlan && cab.fitToNiche) {
    niche = drawing.entities.find(
      (e): e is RectEntity => e.type === 'rect' && e.kind === 'niche' && e.id !== rect.id && rectContains(e, rect, 2),
    );
    if (niche) {
      const a = analyzeNiche(niche.niche, s.assemblyGap, s.blendOverlap);
      W = a.prodW ?? niche.w - 2 * s.assemblyGap;
      H = a.prodH ?? niche.h - s.assemblyGap;
      blendSide = a.blendSide ?? s.assemblyGap + s.blendOverlap;
      blendTop = a.blendTop ?? s.assemblyGap + s.blendOverlap;
      notes.push(
        a.complete
          ? `Rozměr z 3bodového měření niky: ${mm(W)} × ${mm(H)} (nejmenší rozměr − spáry).`
          : `Nika není změřena ve 3 bodech – použit rozměr výkresu mínus spáry.`,
      );
    }
  }
  return { W, H, D, niche, blendSide, blendTop, notes };
}

/** Výpočet jednoho korpusu (pohled zepředu = jeden korpus s příčkami; půdorys = moduly). */
function carcass(
  out: PartInput[],
  bom: BomLine[],
  ctx: {
    id: string;
    group: string;
    W: number;
    H: number;
    D: number;
    plinth: number;
    t: number;
    materialId: string;
    backMaterialId: string;
    edgeV: EdgeMm;
    edgeH: EdgeMm;
    grainV: boolean;
    colBounds: number[]; // hranice sloupců v mm od levé strany (vč. 0 a W)
    shelvesPerCol: number;
    fronts: string[];
    s: JoinerSettings;
  },
) {
  const { id, group, W, H, D, plinth, t, materialId, edgeV, edgeH, s } = ctx;
  const innerH = H - plinth - 2 * t;
  const inset = s.backInset;
  const nCols = ctx.colBounds.length - 1;
  const vertGrain: 'L' | 'W' = 'L'; // délka dílce je vždy ve směru let, pokud to jde
  const add = (p: Omit<PartInput, 'entityId' | 'group' | 'materialId'> & { materialId?: string }) =>
    out.push({ entityId: id, group, materialId: p.materialId ?? materialId, ...p });

  add({ role: 'side', name: 'Bok', length: H, width: D, qty: 2, grain: vertGrain, edges: [edgeV, 0, edgeH, edgeH] });
  add({ role: 'top', name: 'Strop', length: W - 2 * t, width: D, qty: 1, grain: 'L', edges: [edgeV, 0, 0, 0] });
  add({ role: 'bottom', name: 'Dno', length: W - 2 * t, width: D, qty: 1, grain: 'L', edges: [edgeV, 0, 0, 0] });
  if (plinth > 0)
    add({ role: 'plinth', name: 'Sokl', length: W - 2 * t, width: plinth, qty: 1, grain: 'L', edges: [edgeV, 0, 0, 0] });
  add({
    role: 'back',
    name: 'Záda',
    length: H - plinth - 4,
    width: W - 4,
    qty: 1,
    grain: 'none',
    edges: [0, 0, 0, 0],
    materialId: ctx.backMaterialId,
    note: 'přibít / sponkovat na korpus',
  });
  if (nCols > 1)
    add({
      role: 'partition',
      name: 'Příčka',
      length: innerH,
      width: D - inset,
      qty: nCols - 1,
      grain: 'L',
      edges: [edgeV, 0, 0, 0],
    });

  let confirmats = 4 * 2 + (nCols - 1) * 4 + (plinth > 0 ? 4 : 0);
  let shelfPins = 0;
  let hinges = 0;
  let runners = 0;
  let handles = 0;

  for (let c = 0; c < nCols; c++) {
    const outerW = ctx.colBounds[c + 1] - ctx.colBounds[c];
    const innerW = outerW - (c === 0 ? t : t / 2) - (c === nCols - 1 ? t : t / 2);
    const colLabel = nCols > 1 ? ` (sekce ${c + 1})` : '';
    const front = ctx.fronts[c] ?? 'none';
    if (ctx.shelvesPerCol > 0 && !front.startsWith('drawers-')) {
      add({
        role: `shelf-${c}`,
        name: `Police${colLabel}`,
        length: innerW - 2,
        width: D - inset - 3,
        qty: ctx.shelvesPerCol,
        grain: 'L',
        edges: [edgeV, 0, 0, 0],
        note: 'volně ložená na podpěrkách',
      });
      shelfPins += 4 * ctx.shelvesPerCol;
    }

    const fH = H - plinth - s.frontGap;
    if (front === 'door-l' || front === 'door-r') {
      add({ role: `door-${c}`, name: `Dvířka ${front === 'door-l' ? 'L' : 'P'}${colLabel}`, length: fH, width: outerW - s.frontGap, qty: 1, grain: ctx.grainV ? 'L' : 'W', edges: [edgeV, edgeV, edgeV, edgeV] });
      hinges += hingesForDoor(fH);
      handles += 1;
    } else if (front === 'door-double') {
      add({ role: `door-${c}`, name: `Dvířka dvoukřídlá${colLabel}`, length: fH, width: outerW / 2 - s.frontGap, qty: 2, grain: ctx.grainV ? 'L' : 'W', edges: [edgeV, edgeV, edgeV, edgeV] });
      hinges += 2 * hingesForDoor(fH);
      handles += 2;
    } else if (front.startsWith('drawers-')) {
      const n = Number(front.split('-')[1]);
      const dH = (H - plinth) / n - s.frontGap;
      const rl = runnerLength(D);
      const boxH = Math.max(80, Math.round(dH - 50));
      const boxInnerW = innerW - 2 * 13; // vůle pro výsuvy 2 × 13 mm
      add({ role: `drawerfront-${c}`, name: `Čelo šuplíku${colLabel}`, length: outerW - s.frontGap, width: dH, qty: n, grain: ctx.grainV ? 'W' : 'L', edges: [edgeV, edgeV, edgeV, edgeV] });
      add({ role: `drawerside-${c}`, name: `Šuplík – bok${colLabel}`, length: rl, width: boxH, qty: 2 * n, grain: 'L', edges: [edgeH, 0, 0, 0] });
      add({ role: `drawerfb-${c}`, name: `Šuplík – přední/zadní${colLabel}`, length: boxInnerW - 2 * t, width: boxH, qty: 2 * n, grain: 'L', edges: [edgeH, 0, 0, 0] });
      add({ role: `drawerbottom-${c}`, name: `Šuplík – dno${colLabel}`, length: rl - 2, width: boxInnerW - 2, qty: n, grain: 'none', edges: [0, 0, 0, 0], materialId: ctx.backMaterialId });
      runners += n;
      handles += n;
      confirmats += n * 4;
    }
  }

  const legs = plinth > 0 ? 4 + 2 * Math.max(0, Math.ceil(W / 600) - 2) : 0;
  const push = (key: string, name: string, qty: number, unit: string, group: BomLine['group'], weightKg?: number, note?: string) => {
    if (qty > 0) bom.push({ key, name, qty, unit, group, weightKg, note });
  };
  push('hinge', 'Závěs s tlumením', hinges, 'ks', 'hardware', hinges * WEIGHTS.hingeKg);
  push('runner', 'Výsuv plnovýsuvný (pár)', runners, 'pár', 'hardware', runners * WEIGHTS.runnerPairKg, `délka ${runnerLength(D)} mm`);
  push('handle', 'Úchytka', handles, 'ks', 'hardware', handles * 0.15);
  push('shelfpin', 'Podpěrka police', shelfPins, 'ks', 'hardware');
  push('confirmat', 'Konfirmát 7×50', confirmats, 'ks', 'consumable');
  push('leg', 'Rektifikační nožka', legs, 'ks', 'hardware');
}

const EDGE_KEY: Record<number, string> = { 0.5: 'abs05', 1: 'abs1', 2: 'abs2' };

export function computeJoiner(
  drawing: Drawing,
  s: JoinerSettings,
  site: SiteInfo,
  overrides: Record<string, PartOverride>,
): ProductionResult {
  const raw: PartInput[] = [];
  const bom: BomLine[] = [];
  const warnings: string[] = [];
  const cabinets = drawing.entities.filter((e): e is RectEntity => e.type === 'rect' && e.kind === 'cabinet' && !!e.cabinet);

  if (!cabinets.length) warnings.push('Výkres neobsahuje žádnou skříň (obdélník typu „Skříň / korpus“).');

  let blendM = 0;
  let anchors = 0;
  cabinets.forEach((rect, idx) => {
    const cab = rect.cabinet!;
    const mat = sheetById(cab.materialId);
    const t = mat.thickness;
    const group = rect.label || `Skříň ${idx + 1}`;
    const { W, H, D, niche, blendSide, blendTop, notes } = cabinetOuter(rect, drawing, s);
    notes.forEach((n) => warnings.push(`${group}: ${n}`));
    const shelvesPerCol = cab.view === 'front' ? rect.splitsY.length : 1;
    const base = {
      group,
      plinth: cab.plinth,
      t,
      materialId: mat.id,
      backMaterialId: s.backMaterialId,
      edgeV: cab.edgeVisible,
      edgeH: cab.edgeHidden,
      grainV: cab.grain === 'vertical',
      shelvesPerCol,
      s,
    };
    if (cab.view === 'front') {
      // příčky se přepočítají poměrně na výrobní šířku (rozměr z niky může být jiný než výkres)
      const k = W / rect.w;
      const bounds = columnBounds(rect).map((b) => b * k);
      carcass(raw, bom, { ...base, id: rect.id, W, H, D, colBounds: bounds, fronts: cab.fronts });
      anchors += 4;
      if (niche) {
        blendM += (2 * H + W) / 1000;
        raw.push({ entityId: rect.id, group, role: 'blend-side', name: 'Krycí lišta boční', length: H + blendTop, width: blendSide, qty: 2, materialId: mat.id, grain: 'L', edges: [cab.edgeVisible, cab.edgeVisible, 0, 0], note: 'zaříznout podle stěny' });
        raw.push({ entityId: rect.id, group, role: 'blend-top', name: 'Krycí lišta horní', length: W, width: blendTop, qty: 1, materialId: mat.id, grain: 'L', edges: [cab.edgeVisible, cab.edgeVisible, 0, 0], note: 'zaříznout podle stropu' });
      }
    } else {
      // půdorys – každá sekce je samostatný modul (kuchyňská linka)
      const horizontal = cab.frontSide === 'bottom' || cab.frontSide === 'top';
      const bounds = horizontal ? columnBounds(rect) : rowBounds(rect);
      for (let c = 0; c < bounds.length - 1; c++) {
        const w = bounds[c + 1] - bounds[c];
        carcass(raw, bom, {
          ...base,
          group: `${group} – modul ${c + 1}`,
          id: rect.id,
          W: w,
          H,
          D,
          colBounds: [0, w],
          fronts: [cab.fronts[c] ?? 'none'],
        });
        anchors += 2;
      }
    }
    if (H > 2700) warnings.push(`${group}: výška korpusu ${mm(H)} přesahuje formát desky – nutné dělení.`);
  });

  // ---- dílce: aplikace ručních úprav a výpočet řezných rozměrů
  const parts: CutPart[] = raw.map((p, i) => {
    const key = `${p.entityId}:${p.group}:${p.role}:${i}`;
    const stableKey = `${p.entityId}:${p.group}:${p.role}`;
    const ov = overrides[stableKey] ?? overrides[key];
    const mat = sheetById(p.materialId);
    const edges = (ov?.edges ?? p.edges) as Edges;
    const grain = ov?.grain ?? (mat.hasGrain ? p.grain : 'none');
    return {
      key: stableKey,
      entityId: p.entityId,
      group: p.group,
      name: p.name,
      length: Math.round(p.length * 10) / 10,
      width: Math.round(p.width * 10) / 10,
      thickness: mat.thickness,
      // řezný rozměr = hotový − tloušťky nalepených hran
      cutLength: Math.round((p.length - edges[2] - edges[3]) * 10) / 10,
      cutWidth: Math.round((p.width - edges[0] - edges[1]) * 10) / 10,
      qty: p.qty,
      materialId: mat.id,
      materialName: mat.name,
      grain,
      edges,
      note: p.note,
    };
  });

  // ---- materiál (m², desky), hrany (bm), hmotnost
  const byMat = new Map<string, number>();
  const edgeBm = new Map<number, number>();
  let weightKg = 0;
  for (const p of parts) {
    const area = (p.length * p.width * p.qty) / 1e6;
    byMat.set(p.materialId, (byMat.get(p.materialId) ?? 0) + area);
    const mat = sheetById(p.materialId);
    weightKg += area * (mat.thickness / 1000) * mat.density;
    const lens = [p.length, p.length, p.width, p.width];
    p.edges.forEach((e, i) => {
      if (e > 0) edgeBm.set(e, (edgeBm.get(e) ?? 0) + ((lens[i] + 50) * p.qty) / 1000);
    });
  }
  const materials: BomLine[] = [];
  for (const [id, area] of byMat) {
    const mat = sheetById(id);
    const sheetArea = (mat.sheetL * mat.sheetW) / 1e6;
    const sheets = Math.ceil((area / sheetArea) / 0.82); // ~18 % prořez při formátování
    materials.push({
      key: mat.priceKey,
      name: mat.name,
      qty: Math.round(area * 1.18 * 100) / 100,
      unit: 'm²',
      group: 'material',
      note: `čistá plocha ${m2(area)} · cca ${sheets} ${sheets === 1 ? 'deska' : sheets < 5 ? 'desky' : 'desek'} ${mat.sheetL}×${mat.sheetW}`,
      weightKg: area * (mat.thickness / 1000) * mat.density,
    });
  }
  for (const [e, bm] of [...edgeBm].sort((a, b) => a[0] - b[0])) {
    materials.push({ key: EDGE_KEY[e], name: `ABS hrana ${num(e, 1)} mm`, qty: Math.round(bm * 10) / 10, unit: 'bm', group: 'material', note: 'vč. přídavku 50 mm na každou hranu' });
  }
  if (blendM > 0) materials.push({ key: 'blend', name: 'Krycí lišty (pruhy z desky)', qty: Math.round(blendM * 10) / 10, unit: 'bm', group: 'material' });

  if (anchors > 0) {
    bom.push({ key: 'anchor', name: anchorForSubstrate[site.substrate] ?? 'Kotvení', qty: anchors, unit: 'ks', group: 'consumable' });
    if (!site.substrate) warnings.push('Není zadán typ podkladu (zdiva) – kotvení nelze správně určit.');
  }

  // sloučení stejných položek kusovníku
  const merged = mergeBom([...materials, ...bom]);
  weightKg += merged.reduce((s, l) => s + (l.group !== 'material' ? l.weightKg ?? 0 : 0), 0);

  // odhad práce: 0,35 h na dílec + 0,5 h na čelo + 1,5 h montáž na korpus
  const pieces = parts.reduce((s, p) => s + p.qty, 0);
  const fronts = parts.filter((p) => /Dvířka|Čelo/.test(p.name)).reduce((s, p) => s + p.qty, 0);
  const hours = Math.round((pieces * 0.35 + fronts * 0.5 + cabinets.length * 1.5) * 2) / 2;
  if (hours > 0) merged.push({ key: 'labor', name: 'Výroba a montáž', qty: hours, unit: 'h', group: 'labor', note: `${pieces} dílců, ${fronts} čel` });

  const collisions = detectCollisions(drawing, s);
  collisions.forEach((c) => warnings.push(c.message));

  const totalArea = [...byMat.values()].reduce((a, b) => a + b, 0);
  return {
    profession: 'joiner',
    parts,
    stockPlans: [],
    areas: [],
    bom: merged,
    weightKg,
    warnings,
    collisions,
    summary: [
      { label: 'Korpusů', value: String(cabinets.length) },
      { label: 'Dílců', value: String(pieces) },
      { label: 'Plocha desek', value: m2(totalArea) },
      { label: 'Hrany celkem', value: `${num([...edgeBm.values()].reduce((a, b) => a + b, 0), 1)} bm` },
    ],
  };
}

export function mergeBom(lines: BomLine[]): BomLine[] {
  const map = new Map<string, BomLine>();
  for (const l of lines) {
    const k = `${l.key}|${l.name}|${l.unit}`;
    const ex = map.get(k);
    if (ex) {
      ex.qty = Math.round((ex.qty + l.qty) * 100) / 100;
      ex.weightKg = (ex.weightKg ?? 0) + (l.weightKg ?? 0);
      if (l.note && ex.note !== l.note) ex.note = ex.note ? `${ex.note}; ${l.note}` : l.note;
    } else map.set(k, { ...l });
  }
  return [...map.values()];
}

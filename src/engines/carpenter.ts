import type { CarpenterSettings, Drawing, JointType, LineEntity, Vec } from '../types';
import type { BomLine, CutPart, ProductionResult, StockPlan } from '../types/production';
import { closestOnSegment, dist, inclination, same, sub, dot, len, toDeg } from '../lib/geometry';
import { optimizeCuts, type Piece } from './cutting1d';
import { mergeBom } from './joiner';
import { m, m3, num } from '../lib/format';

export const JOINT_NAMES: Record<JointType, string> = {
  none: 'tupý spoj',
  cep: 'čep',
  platovani: 'plátování',
  osedlani: 'osedlání',
  botka: 'trámová botka',
};

/** Úhel mezi dvěma přímkami 0..90° */
function angleBetween(a1: Vec, a2: Vec, b1: Vec, b2: Vec) {
  const u = sub(a2, a1);
  const w = sub(b2, b1);
  const c = Math.abs(dot(u, w)) / (len(u) * len(w) || 1);
  return toDeg(Math.acos(Math.min(1, c)));
}

/**
 * Úhel řezu na konci prvku (° od pravoúhlého řezu):
 *  - konec se potkává s koncem jiného prvku (např. hřeben krokví) → řez v ose úhlu: |90 − φ/2|
 *  - konec doléhá na tělo jiného prvku (krokev na sloupek, vzpěra na trám) → řez podél prvku: |90 − φ|
 *  - konec je volný → 0° (pravoúhlý řez); u šikmých prvků bez napojení navrhneme svislý řez (= sklon).
 */
export function endCut(beam: LineEntity, end: 'a' | 'b', others: LineEntity[]): { angle: number; desc: string; touches?: LineEntity } {
  const p = beam[end];
  const q = end === 'a' ? beam.b : beam.a;
  for (const o of others) {
    if (o.id === beam.id) continue;
    if (same(p, o.a, 2) || same(p, o.b, 2)) {
      // spoj konec-konec: vnitřní úhel φ mezi prvky (0..180)
      const oq = same(p, o.a, 2) ? o.b : o.a;
      const u = sub(q, p);
      const w = sub(oq, p);
      const phi = toDeg(Math.acos(Math.max(-1, Math.min(1, dot(u, w) / (len(u) * len(w) || 1)))));
      return { angle: Math.abs(90 - phi / 2), desc: 'pokosový řez v ose úhlu', touches: o };
    }
    const c = closestOnSegment(p, o.a, o.b);
    if (c.d < 2 && c.t > 0.001 && c.t < 0.999) {
      const phi = angleBetween(beam.a, beam.b, o.a, o.b);
      return { angle: Math.abs(90 - phi), desc: 'řez podél napojeného prvku', touches: o };
    }
  }
  const inc = inclination(beam.a, beam.b);
  if (inc > 1 && inc < 89) return { angle: inc, desc: 'svislý řez (volný konec)' };
  return { angle: 0, desc: 'pravoúhlý řez' };
}

const allowance = (j: JointType, s: CarpenterSettings, h: number) =>
  j === 'cep' ? s.tenonLength : j === 'platovani' ? Math.max(s.lapLength, h) : 0;

export function computeCarpenter(drawing: Drawing, s: CarpenterSettings): ProductionResult {
  const beams = drawing.entities.filter((e): e is LineEntity => e.type === 'line' && e.kind === 'beam' && !!e.beam);
  const warnings: string[] = [];
  const bom: BomLine[] = [];
  const parts: CutPart[] = [];
  if (!beams.length) warnings.push('Výkres neobsahuje žádné tesařské prvky (čáry typu „Trám / prvek krovu“).');

  let joints = 0;
  beams.forEach((bm) => {
    const p = bm.beam!;
    const L = dist(bm.a, bm.b);
    const A = endCut(bm, 'a', beams);
    const B = endCut(bm, 'b', beams);
    const add = allowance(p.jointA, s, p.h) + allowance(p.jointB, s, p.h);
    // přídavek na šikmý řez: prvek je nutné nařezat delší o průmět šikmého řezu přes výšku průřezu
    const bevel = (Math.tan((Math.min(A.angle, 75) * Math.PI) / 180) + Math.tan((Math.min(B.angle, 75) * Math.PI) / 180)) * p.h * 0.5;
    const prodLen = Math.ceil(L + add + bevel + s.trimAllowance);
    const name = `${capital(p.role)}${bm.label ? ` ${bm.label}` : ''}`;
    if (A.angle > 60 || B.angle > 60) warnings.push(`${name}: velmi ostrý úhel řezu – ověř výrobu.`);
    parts.push({
      key: `${bm.id}:beam`,
      entityId: bm.id,
      group: `${p.b}×${p.h}`,
      name,
      length: Math.round(L),
      width: p.b,
      thickness: p.h,
      cutLength: prodLen,
      cutWidth: p.b,
      qty: p.qty,
      materialId: 'timber',
      materialName: `Hranol ${p.b}×${p.h}`,
      grain: 'L',
      edges: [0, 0, 0, 0],
      angleA: Math.round(A.angle * 10) / 10,
      angleB: Math.round(B.angle * 10) / 10,
      note: [
        `A: ${JOINT_NAMES[p.jointA]}, ${A.desc}`,
        `B: ${JOINT_NAMES[p.jointB]}, ${B.desc}`,
        `sklon ${num(inclination(bm.a, bm.b), 1)}°`,
      ].join(' · '),
    });

    // spojovací prostředky podle typu spoje na každém konci
    for (const j of [p.jointA, p.jointB]) {
      joints += p.qty;
      if (j === 'botka') {
        bom.push({ key: 'hanger', name: `Trámová botka ${p.b}×${p.h}`, qty: p.qty, unit: 'ks', group: 'hardware', weightKg: 0.25 * p.qty });
        bom.push({ key: 'anchornail', name: 'Kotevní hřebík 4×40', qty: 14 * p.qty, unit: 'ks', group: 'consumable', weightKg: 0.006 * 14 * p.qty });
      } else if (j === 'platovani') bom.push({ key: 'bolt', name: 'Svorník M12 + podložky', qty: 2 * p.qty, unit: 'sada', group: 'hardware', weightKg: 0.3 * 2 * p.qty });
      else if (j === 'cep') bom.push({ key: 'dowel', name: 'Dřevěný kolík do čepu', qty: p.qty, unit: 'ks', group: 'consumable' });
      else if (j === 'osedlani') bom.push({ key: 'carpscrew', name: `Tesařský vrut 8×${Math.max(160, Math.ceil((p.h * 1.6) / 20) * 20)}`, qty: p.qty, unit: 'ks', group: 'hardware', weightKg: 0.07 * p.qty });
      else bom.push({ key: 'carpscrew', name: 'Tesařský vrut 8×200', qty: 2 * p.qty, unit: 'ks', group: 'hardware', weightKg: 0.08 * 2 * p.qty });
    }
  });

  // ---- 1D optimalizace pořezu po průřezech
  const sections = new Map<string, { b: number; h: number; pieces: Piece[] }>();
  for (const part of parts) {
    const k = part.group;
    if (!sections.has(k)) sections.set(k, { b: part.width, h: part.thickness, pieces: [] });
    for (let i = 0; i < part.qty; i++) sections.get(k)!.pieces.push({ key: part.key, name: part.name, length: part.cutLength });
  }
  const stockPlans: StockPlan[] = [];
  let volBought = 0;
  let volNet = 0;
  for (const [section, v] of sections) {
    const plan = optimizeCuts(v.pieces, s.stockLengths, s.kerf);
    stockPlans.push({ section, b: v.b, h: v.h, ...plan });
    plan.oversize.forEach((o) =>
      warnings.push(`${o.name} (${section}) má ${m(o.length)} – delší než největší obchodní délka, objednej na míru nebo nastav spoj.`),
    );
    const area = (v.b * v.h) / 1e6;
    const oversizeLen = plan.oversize.reduce((x, o) => x + o.length, 0);
    volBought += area * ((plan.totalStock + oversizeLen) / 1000);
    volNet += area * (v.pieces.reduce((x, p) => x + p.length, 0) / 1000);
    const counts = new Map<number, number>();
    plan.bars.forEach((b) => counts.set(b.stockLength, (counts.get(b.stockLength) ?? 0) + 1));
    bom.push({
      key: 'timber',
      name: `Řezivo ${section}`,
      qty: Math.round(area * ((plan.totalStock + oversizeLen) / 1000) * 1000) / 1000,
      unit: 'm³',
      group: 'material',
      note: [...counts].map(([l, c]) => `${c}× ${m(l, 0)}`).join(', ') + (plan.oversize.length ? ` + ${plan.oversize.length}× na míru` : ''),
      weightKg: area * ((plan.totalStock + oversizeLen) / 1000) * s.density,
    });
  }

  const merged = mergeBom(bom);
  const weightKg = volNet * s.density + merged.filter((l) => l.group !== 'material').reduce((x, l) => x + (l.weightKg ?? 0), 0);
  const pieces = parts.reduce((x, p) => x + p.qty, 0);
  const hours = Math.round((pieces * 0.5 + joints * 0.25 + volNet * 6) * 2) / 2;
  if (hours > 0) merged.push({ key: 'labor', name: 'Tesařské práce', qty: hours, unit: 'h', group: 'labor', note: `${pieces} prvků, ${joints} spojů` });

  const totalStock = stockPlans.reduce((x, p) => x + p.totalStock, 0);
  const totalUsed = stockPlans.reduce((x, p) => x + p.totalUsed, 0);
  return {
    profession: 'carpenter',
    parts,
    stockPlans,
    areas: [],
    bom: merged,
    weightKg,
    warnings,
    collisions: [],
    summary: [
      { label: 'Prvků', value: String(pieces) },
      { label: 'Řezivo čisté', value: m3(volNet) },
      { label: 'Řezivo k nákupu', value: m3(volBought) },
      { label: 'Odpad', value: totalStock ? `${num(((totalStock - totalUsed) / totalStock) * 100, 1)} %` : '–' },
    ],
  };
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

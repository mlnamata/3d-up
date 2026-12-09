import { memo, useMemo, type ReactElement } from 'react';
import type { BuilderSettings, Drawing, Entity, JoinerSettings, LayerId, LineEntity, Pin, RectEntity, Vec } from '../../types';
import { columnBounds, dist, norm, rectCorners, rowBounds, sub } from '../../lib/geometry';
import { num } from '../../lib/format';
import { len, useUnit } from '../../store/unitStore';
import { openingEls, symbolEls } from './symbols';
import { detectCollisions, swingShapes } from '../../engines/collisions';
import { moduleGrid } from '../../engines/builder';
import { isDimensioned } from '../../engines/checklist';
import { sheetById } from '../../data/materials';

export interface RenderOptions {
  showDims: boolean;
  showPins: boolean;
  showLabels: boolean;
  /** zvýraznit neokótované prvky (fáze zaměření) */
  markUndimensioned: boolean;
  showCollisions: boolean;
  showModules: boolean;
  /** omezení vrstev (export pro klienta) */
  layers?: LayerId[];
  selection?: string | null;
  selectedPin?: string | null;
  highlight?: string[];
  joiner?: JoinerSettings;
  builder?: BuilderSettings;
  /** čísla pinů místo ikon (export) */
  pinNumbers?: boolean;
  /** kóty bez značek ≈ a zámku (výstup pro klienta) */
  cleanDims?: boolean;
}

interface Props {
  drawing: Drawing;
  view: { x: number; y: number; scale: number };
  opts: RenderOptions;
}

const LAYER_COLOR: Record<LayerId, string> = {
  existing: 'rgb(var(--l-existing))',
  new: 'rgb(var(--l-new))',
  install: 'rgb(var(--l-install))',
};
const ACCENT = 'rgb(var(--accent))';
const WARN = 'rgb(var(--warn))';
const BAD = 'rgb(var(--bad))';
const MUTE = 'rgb(var(--mute))';

/** Vykreslení výkresu ve screen-space (text a čáry mají konstantní velikost při zoomu). */
export const DrawingSvg = memo(function DrawingSvg({ drawing, view, opts }: Props) {
  useUnit((u) => u.unit); // překreslit kóty při změně jednotky
  const s = view.scale;
  const T = (p: Vec): Vec => ({ x: (p.x - view.x) * s, y: (p.y - view.y) * s });
  const visible = (l: LayerId) => drawing.layers[l].visible && (!opts.layers || opts.layers.includes(l));
  const ents = drawing.entities.filter((e) => visible(e.layer));

  const collisions = useMemo(
    () => (opts.showCollisions && opts.joiner ? detectCollisions(drawing, opts.joiner) : []),
    [drawing, opts.showCollisions, opts.joiner],
  );
  const hl = new Set(opts.highlight ?? []);

  // pořadí: plochy → obdélníky → čáry → kóty → piny
  const rects = ents.filter((e): e is RectEntity => e.type === 'rect').sort((a, b) => b.w * b.h - a.w * a.h);
  const lines = ents.filter((e): e is LineEntity => e.type === 'line');

  return (
    <g fontFamily="-apple-system, BlinkMacSystemFont, 'SF Pro Text', Inter, system-ui, sans-serif">
      <defs>
        <pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="8" stroke="rgb(var(--l-install))" strokeWidth="1.2" opacity="0.55" />
        </pattern>
        <pattern id="hatch-gray" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="10" stroke="rgb(var(--l-existing))" strokeWidth="1" opacity="0.35" />
        </pattern>
      </defs>

      {drawing.underlay?.visible && (
        <image
          href={drawing.underlay.src}
          x={T(drawing.underlay).x}
          y={T(drawing.underlay).y}
          width={drawing.underlay.widthMm * s}
          height={drawing.underlay.widthMm * drawing.underlay.aspect * s}
          opacity={drawing.underlay.opacity}
          preserveAspectRatio="none"
          style={{ pointerEvents: 'none' }}
        />
      )}

      {/* tloušťky stěn: jedna průhledná vrstva na hladinu, aby se rohy nepřekrývaly tmavěji */}
      {(Object.keys(drawing.layers) as LayerId[]).map((layer) => {
        const walls = lines.filter((l) => l.layer === layer && l.kind === 'wall' && l.thickness);
        if (!walls.length) return null;
        return (
          <g key={`wb-${layer}`} opacity={layer === 'existing' ? 0.32 : 0.45} pointerEvents="none">
            {walls.map((l) => {
              const a = T(l.a);
              const b = T(l.b);
              return <line key={l.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={LAYER_COLOR[layer]} strokeWidth={Math.max(4, l.thickness! * s)} strokeLinecap="square" />;
            })}
          </g>
        );
      })}
      {rects.map((r) => (
        <RectShape key={r.id} r={r} T={T} s={s} opts={opts} collidingCols={collisions.filter((c) => c.entityId === r.id).map((c) => c.column)} hl={hl.has(r.id)} />
      ))}
      {lines.map((l) => (
        <LineShape key={l.id} l={l} T={T} s={s} opts={opts} hl={hl.has(l.id)} />
      ))}
      {collisions.length > 0 &&
        ents
          .filter((e) => collisions.some((c) => c.withId === e.id) && e.type === 'rect')
          .map((e) => {
            const c = rectCorners(e as RectEntity).map(T);
            return <polygon key={`cw-${e.id}`} points={c.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={BAD} strokeWidth={3} />;
          })}
      {opts.showDims && ents.map((e) => <Dims key={`d-${e.id}`} e={e} T={T} s={s} opts={opts} />)}
      {opts.showPins && drawing.pins.map((p, i) => <PinMark key={p.id} pin={p} at={T(p.at)} index={i + 1} selected={opts.selectedPin === p.id} numbered={!!opts.pinNumbers} />)}
    </g>
  );
});

/* ------------------------------------------------------------------ obdélníky */

function RectShape({ r, T, s, opts, collidingCols, hl }: { r: RectEntity; T: (p: Vec) => Vec; s: number; opts: RenderOptions; collidingCols: number[]; hl: boolean }) {
  const p = T(r);
  const w = r.w * s;
  const h = r.h * s;
  const color = LAYER_COLOR[r.layer];
  const sel = opts.selection === r.id;
  const undim = opts.markUndimensioned && !isDimensioned(r);
  const stroke = sel ? ACCENT : undim ? WARN : color;
  const sw = r.kind === 'cabinet' || r.kind === 'wall' ? 2.2 : r.kind === 'niche' ? 1.4 : 1.6;
  const els: ReactElement[] = [];

  let fill = 'none';
  let dash: string | undefined;
  if (r.kind === 'niche') {
    fill = 'url(#hatch-gray)';
    dash = '10 5';
  } else if (r.kind === 'obstacle') fill = 'url(#hatch)';
  else if (r.kind === 'wall') fill = 'rgb(var(--l-new) / 0.05)';
  else if (r.kind === 'opening') fill = 'rgb(var(--panel))';

  // příčky / police
  const cols = columnBounds(r);
  r.splitsX.forEach((sx, i) =>
    els.push(<line key={`sx${i}`} x1={p.x + sx * s} y1={p.y} x2={p.x + sx * s} y2={p.y + h} stroke={color} strokeWidth={r.kind === 'cabinet' ? 2 : 1.2} />),
  );
  r.splitsY.forEach((sy, i) => {
    if (r.kind === 'cabinet' && r.cabinet?.view === 'front') {
      // police jen v sekcích bez šuplíků
      for (let c = 0; c < cols.length - 1; c++) {
        if ((r.cabinet.fronts[c] ?? '').startsWith('drawers-')) continue;
        els.push(<line key={`sy${i}-${c}`} x1={p.x + cols[c] * s} y1={p.y + sy * s} x2={p.x + cols[c + 1] * s} y2={p.y + sy * s} stroke={color} strokeWidth={1} opacity={0.55} />);
      }
    } else els.push(<line key={`sy${i}`} x1={p.x} y1={p.y + sy * s} x2={p.x + w} y2={p.y + sy * s} stroke={color} strokeWidth={1} />);
  });

  // korpus v reálné tloušťce desky: boky, strop, dno, příčky a police + světlosti sekcí
  if (r.kind === 'cabinet' && r.cabinet?.view === 'front') {
    const t = sheetById(r.cabinet.materialId).thickness;
    const tp = t * s;
    const bodyH = (r.h - r.cabinet.plinth) * s;
    if (tp >= 1.2 && bodyH > 2 * tp) {
      const board = (key: string, x: number, y: number, bw: number, bh: number) =>
        els.push(<rect key={key} x={x} y={y} width={Math.max(0, bw)} height={Math.max(0, bh)} fill={color} fillOpacity={0.22} stroke="none" />);
      board('side-l', p.x, p.y, tp, bodyH);
      board('side-r', p.x + w - tp, p.y, tp, bodyH);
      board('top', p.x + tp, p.y, w - 2 * tp, tp);
      board('bottom', p.x + tp, p.y + bodyH - tp, w - 2 * tp, tp);
      r.splitsX.forEach((sx, i) => board(`div${i}`, p.x + sx * s - tp / 2, p.y + tp, tp, bodyH - 2 * tp));
      r.splitsY.forEach((sy, i) => {
        for (let c = 0; c < cols.length - 1; c++) {
          if ((r.cabinet!.fronts[c] ?? '').startsWith('drawers-')) continue;
          const x0 = c === 0 ? tp : cols[c] * s + tp / 2;
          const x1 = c === cols.length - 2 ? w - tp : cols[c + 1] * s - tp / 2;
          board(`sh${i}-${c}`, p.x + x0, p.y + sy * s - tp / 2, x1 - x0, tp);
        }
      });
    }
    // světlost každé sekce – co se do ní vejde (mění se s tloušťkou desky)
    if (opts.showDims) {
      for (let c = 0; c < cols.length - 1; c++) {
        const inner = cols[c + 1] - cols[c] - (c === 0 ? t : t / 2) - (c === cols.length - 2 ? t : t / 2);
        const cw = (cols[c + 1] - cols[c]) * s;
        if (cw < 58 || inner <= 0) continue;
        els.push(
          <text key={`clear${c}`} x={p.x + (cols[c] + cols[c + 1]) / 2 * s} y={p.y + tp + 15} textAnchor="middle" fontSize={11} fontWeight={600} fill={MUTE} className="tnum">
            ↔ {useUnit.getState().unit === 'mm' ? num(Math.round(inner * 10) / 10, inner % 1 ? 1 : 0) : len(inner)}
          </text>,
        );
      }
    }
  }

  // symboly čel – pohled zepředu
  if (r.kind === 'cabinet' && r.cabinet?.view === 'front') {
    const plinthPx = r.cabinet.plinth * s;
    if (plinthPx > 0) els.push(<line key="plinth" x1={p.x} y1={p.y + h - plinthPx} x2={p.x + w} y2={p.y + h - plinthPx} stroke={color} strokeWidth={1.2} />);
    for (let c = 0; c < cols.length - 1; c++) {
      const x0 = p.x + cols[c] * s;
      const x1 = p.x + cols[c + 1] * s;
      const y0 = p.y;
      const y1 = p.y + h - plinthPx;
      const f = r.cabinet.fronts[c] ?? 'none';
      const ym = (y0 + y1) / 2;
      const dashP = '7 5';
      if (f === 'door-l') els.push(<polyline key={`f${c}`} points={`${x1},${y0} ${x0},${ym} ${x1},${y1}`} fill="none" stroke={MUTE} strokeDasharray={dashP} strokeWidth={1} />);
      else if (f === 'door-r') els.push(<polyline key={`f${c}`} points={`${x0},${y0} ${x1},${ym} ${x0},${y1}`} fill="none" stroke={MUTE} strokeDasharray={dashP} strokeWidth={1} />);
      else if (f === 'door-double') {
        const xm = (x0 + x1) / 2;
        els.push(<line key={`fm${c}`} x1={xm} y1={y0} x2={xm} y2={y1} stroke={color} strokeWidth={1} />);
        els.push(<polyline key={`f${c}a`} points={`${xm},${y0} ${x0},${ym} ${xm},${y1}`} fill="none" stroke={MUTE} strokeDasharray={dashP} strokeWidth={1} />);
        els.push(<polyline key={`f${c}b`} points={`${xm},${y0} ${x1},${ym} ${xm},${y1}`} fill="none" stroke={MUTE} strokeDasharray={dashP} strokeWidth={1} />);
      } else if (f.startsWith('drawers-')) {
        const n = Number(f.split('-')[1]);
        for (let k = 0; k < n; k++) {
          const yy = y0 + ((y1 - y0) * k) / n;
          if (k > 0) els.push(<line key={`dr${c}-${k}`} x1={x0} y1={yy} x2={x1} y2={yy} stroke={color} strokeWidth={1.2} />);
          const hy = yy + (y1 - y0) / n / 2;
          els.push(<line key={`dh${c}-${k}`} x1={(x0 + x1) / 2 - 14} y1={hy} x2={(x0 + x1) / 2 + 14} y2={hy} stroke={color} strokeWidth={2.5} strokeLinecap="round" />);
        }
      }
    }
  }

  // půdorys – čelo + oblouky otevírání
  if (r.kind === 'cabinet' && r.cabinet?.view === 'plan' && opts.joiner) {
    const c = rectCorners(r).map(T);
    const fs = r.cabinet.frontSide;
    const [a, b] = fs === 'top' ? [c[0], c[1]] : fs === 'right' ? [c[1], c[2]] : fs === 'left' ? [c[3], c[0]] : [c[2], c[3]];
    els.push(<line key="front" x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={4} />);
    if (opts.showCollisions) {
      swingShapes(r, opts.joiner).forEach((sh, i) => {
        const bad = collidingCols.includes(sh.column);
        const col = bad ? BAD : ACCENT;
        if (sh.kind === 'door' && sh.hinge && sh.radius !== undefined && sh.from !== undefined && sh.to !== undefined) {
          const H = T(sh.hinge);
          const R = sh.radius * s;
          const p1 = { x: H.x + Math.cos(sh.from) * R, y: H.y + Math.sin(sh.from) * R };
          const p2 = { x: H.x + Math.cos(sh.to) * R, y: H.y + Math.sin(sh.to) * R };
          const large = Math.abs(sh.to - sh.from) > Math.PI ? 1 : 0;
          const sweep = sh.to > sh.from ? 1 : 0;
          els.push(
            <g key={`sw${i}`} opacity={0.9}>
              <path d={`M${H.x},${H.y} L${p2.x},${p2.y}`} stroke={col} strokeWidth={bad ? 2.5 : 1.5} />
              <path d={`M${p1.x},${p1.y} A${R},${R} 0 ${large} ${sweep} ${p2.x},${p2.y}`} fill={bad ? 'rgb(var(--bad) / 0.12)' : 'none'} stroke={col} strokeDasharray="6 4" strokeWidth={bad ? 2 : 1.2} />
            </g>,
          );
        } else {
          const pts = sh.poly.map(T);
          els.push(<polygon key={`sw${i}`} points={pts.map((q) => `${q.x},${q.y}`).join(' ')} fill={bad ? 'rgb(var(--bad) / 0.14)' : 'none'} stroke={col} strokeDasharray="6 4" strokeWidth={bad ? 2 : 1.2} />);
        }
      });
    }
  }

  // stavař – rozvržení modulů
  if (r.kind === 'wall' && opts.showModules && opts.builder) {
    const g = moduleGrid(r, opts.builder);
    g.ys.forEach((yy, i) => els.push(<line key={`my${i}`} x1={p.x} y1={p.y + yy * s} x2={p.x + w} y2={p.y + yy * s} stroke={ACCENT} strokeWidth={0.8} opacity={0.7} />));
    const rowsY = [0, ...g.ys, r.h];
    for (let ri = 0; ri < rowsY.length - 1; ri++) {
      const off = g.stagger && ri % 2 === 1 ? (g.xs[0] ?? 0) / 2 : 0;
      g.xs.forEach((xx, i) => {
        const X = p.x + (xx - off) * s;
        if (X > p.x && X < p.x + w)
          els.push(<line key={`mx${ri}-${i}`} x1={X} y1={p.y + rowsY[ri] * s} x2={X} y2={p.y + rowsY[ri + 1] * s} stroke={ACCENT} strokeWidth={0.8} opacity={0.7} />);
      });
    }
  }

  if (r.kind === 'opening') els.push(...openingEls(r, p.x, p.y, w, h, color, MUTE));
  if (r.symbol) els.push(...symbolEls(r, p.x, p.y, w, h, color, MUTE));

  return (
    <g>
      {hl && <rect x={p.x - 5} y={p.y - 5} width={w + 10} height={h + 10} fill="none" stroke={WARN} strokeWidth={5} opacity={0.5} rx={4} />}
      <rect x={p.x} y={p.y} width={Math.max(0.5, w)} height={Math.max(0.5, h)} fill={fill} stroke={stroke} strokeWidth={sel ? sw + 1 : sw} strokeDasharray={dash} />
      {els}
      {opts.showLabels && r.label && w > 50 && h > 22 && (
        // nika má popisek dole, aby se nepřekrýval se skříní vloženou do ní
        <text x={p.x + 6} y={r.kind === 'niche' ? p.y + h - 8 : p.y + 16} fontSize={12} fontWeight={600} fill={r.kind === 'obstacle' ? 'rgb(var(--l-install))' : MUTE}>
          {r.label}
        </text>
      )}
    </g>
  );
}

/* ------------------------------------------------------------------ čáry */

function LineShape({ l, T, s, opts, hl }: { l: LineEntity; T: (p: Vec) => Vec; s: number; opts: RenderOptions; hl: boolean }) {
  const a = T(l.a);
  const b = T(l.b);
  const sel = opts.selection === l.id;
  const undim = opts.markUndimensioned && !l.dim;
  const color = sel ? ACCENT : undim ? WARN : LAYER_COLOR[l.layer];
  if (l.kind === 'beam' && l.beam) {
    // trám jako pás o šířce průřezu
    const n = norm({ x: -(b.y - a.y), y: b.x - a.x });
    const half = Math.max(2, (l.beam.b * s) / 2);
    const pts = [
      { x: a.x + n.x * half, y: a.y + n.y * half },
      { x: b.x + n.x * half, y: b.y + n.y * half },
      { x: b.x - n.x * half, y: b.y - n.y * half },
      { x: a.x - n.x * half, y: a.y - n.y * half },
    ];
    return (
      <g>
        {hl && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={WARN} strokeWidth={half * 2 + 10} opacity={0.4} strokeLinecap="round" />}
        <polygon points={pts.map((q) => `${q.x},${q.y}`).join(' ')} fill="rgb(var(--l-new) / 0.08)" stroke={color} strokeWidth={sel ? 2.5 : 1.5} />
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={0.8} strokeDasharray="12 4 2 4" opacity={0.6} />
      </g>
    );
  }
  if (l.kind === 'wall' && l.thickness) {
    // pás stěny se kreslí zvlášť (viz DrawingSvg) – tady obrys výběru / neokótování a osa
    const n = norm({ x: -(b.y - a.y), y: b.x - a.x });
    const half = Math.max(2, (l.thickness * s) / 2);
    const d = norm({ x: b.x - a.x, y: b.y - a.y });
    const pts = [
      { x: a.x + n.x * half - d.x * half, y: a.y + n.y * half - d.y * half },
      { x: b.x + n.x * half + d.x * half, y: b.y + n.y * half + d.y * half },
      { x: b.x - n.x * half + d.x * half, y: b.y - n.y * half + d.y * half },
      { x: a.x - n.x * half - d.x * half, y: a.y - n.y * half - d.y * half },
    ];
    return (
      <g>
        {hl && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={WARN} strokeWidth={half * 2 + 10} opacity={0.4} strokeLinecap="round" />}
        {(sel || undim) && <polygon points={pts.map((q) => `${q.x},${q.y}`).join(' ')} fill="none" stroke={color} strokeWidth={sel ? 2.5 : 1.5} />}
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={1} strokeDasharray="10 4" opacity={0.7} />
      </g>
    );
  }
  return (
    <g>
      {hl && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={WARN} strokeWidth={12} opacity={0.4} strokeLinecap="round" />}
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={l.kind === 'wall' ? 5 : sel ? 3 : 2} strokeLinecap="round" />
    </g>
  );
}

/* ------------------------------------------------------------------ kóty */

function DimLabel({ x, y, text, tone, locked }: { x: number; y: number; text: string; tone: 'ok' | 'warn' | 'mute'; locked?: boolean }) {
  const w = text.length * 7 + (locked ? 14 : 10);
  const fill = tone === 'ok' ? ACCENT : tone === 'warn' ? WARN : MUTE;
  return (
    <g>
      <rect x={x - w / 2} y={y - 10} width={w} height={20} rx={5} fill="rgb(var(--panel))" stroke={fill} strokeWidth={1} opacity={0.96} />
      <text x={x + (locked ? 4 : 0)} y={y + 4.5} fontSize={12.5} fontWeight={700} textAnchor="middle" fill={fill} style={{ fontVariantNumeric: 'tabular-nums' }}>
        {text}
      </text>
      {locked && <circle cx={x - w / 2 + 7} cy={y} r={2.6} fill={fill} />}
    </g>
  );
}

function Dims({ e, T, s, opts }: { e: Entity; T: (p: Vec) => Vec; s: number; opts: RenderOptions }) {
  if (e.type === 'line') {
    const L = dist(e.a, e.b);
    if (L * s < 28) return null;
    const a = T(e.a);
    const b = T(e.b);
    const d = norm(sub(b, a));
    const n = { x: -d.y, y: d.x };
    const off = e.kind === 'beam' && e.beam ? (e.beam.b * s) / 2 + 14 : 14;
    const mx = (a.x + b.x) / 2 + n.x * off;
    const my = (a.y + b.y) / 2 + n.y * off;
    const approx = e.dim || opts.cleanDims ? '' : '≈';
    const text = `${approx}${len(L)}${e.beam && e.beam.qty > 1 ? `  ×${e.beam.qty}` : ''}`;
    return <DimLabel x={mx} y={my} text={text} tone={opts.cleanDims ? 'mute' : e.dim ? 'ok' : opts.markUndimensioned ? 'warn' : 'mute'} locked={!opts.cleanDims && e.dim?.locked} />;
  }
  const p = T(e);
  const w = e.w * s;
  const h = e.h * s;
  const out: ReactElement[] = [];
  const tick = (x: number, y: number, vert: boolean, k: string) =>
    out.push(<line key={k} x1={vert ? x - 5 : x} y1={vert ? y : y - 5} x2={vert ? x + 5 : x} y2={vert ? y : y + 5} stroke={MUTE} strokeWidth={1} />);
  // rozměrová čára nad obdélníkem a vlevo
  const ty = p.y - 18;
  const lx = p.x - 18;
  if (w > 36) {
    out.push(<line key="wl" x1={p.x} y1={ty} x2={p.x + w} y2={ty} stroke={MUTE} strokeWidth={0.8} />);
    tick(p.x, ty, false, 't1');
    tick(p.x + w, ty, false, 't2');
    out.push(<DimLabel key="wt" x={p.x + w / 2} y={ty} text={`${e.dimW || opts.cleanDims ? '' : '≈'}${len(e.w)}`} tone={opts.cleanDims ? 'mute' : e.dimW ? 'ok' : opts.markUndimensioned ? 'warn' : 'mute'} locked={!opts.cleanDims && e.dimW?.locked} />);
  }
  if (h > 36) {
    out.push(<line key="hl" x1={lx} y1={p.y} x2={lx} y2={p.y + h} stroke={MUTE} strokeWidth={0.8} />);
    tick(lx, p.y, true, 't3');
    tick(lx, p.y + h, true, 't4');
    out.push(<DimLabel key="ht" x={lx} y={p.y + h / 2} text={`${e.dimH || opts.cleanDims ? '' : '≈'}${len(e.h)}`} tone={opts.cleanDims ? 'mute' : e.dimH ? 'ok' : opts.markUndimensioned ? 'warn' : 'mute'} locked={!opts.cleanDims && e.dimH?.locked} />);
  }
  // řetězové kóty sekcí (příčky)
  const cols = columnBounds(e);
  if (cols.length > 2)
    for (let i = 0; i < cols.length - 1; i++) {
      const cw = (cols[i + 1] - cols[i]) * s;
      // půdorysná linka: popisky uvnitř u čela (venku by kolidovaly s navazující linkou do L)
      const cy = e.kind === 'cabinet' && e.cabinet?.view === 'plan' && h > 40 ? p.y + h - 8 : p.y + h + 16;
      if (cw > 44) out.push(<text key={`c${i}`} x={p.x + (cols[i] + cols[i + 1]) * s * 0.5} y={cy} fontSize={11} textAnchor="middle" fill={MUTE} style={{ fontVariantNumeric: 'tabular-nums' }}>{len(cols[i + 1] - cols[i])}</text>);
    }
  const rows = rowBounds(e);
  if (rows.length > 2 && e.kind !== 'cabinet')
    for (let i = 0; i < rows.length - 1; i++) {
      const rh = (rows[i + 1] - rows[i]) * s;
      if (rh > 20) out.push(<text key={`r${i}`} x={p.x + w + 6} y={p.y + (rows[i] + rows[i + 1]) * s * 0.5 + 4} fontSize={11} fill={MUTE} style={{ fontVariantNumeric: 'tabular-nums' }}>{len(rows[i + 1] - rows[i])}</text>);
    }
  return <g>{out}</g>;
}

/* ------------------------------------------------------------------ piny */

function PinMark({ pin, at, index, selected, numbered }: { pin: Pin; at: Vec; index: number; selected: boolean; numbered: boolean }) {
  const color = pin.kind === 'photo' ? 'rgb(var(--accent))' : pin.kind === 'audio' ? 'rgb(var(--l-install))' : 'rgb(var(--ok))';
  return (
    <g transform={`translate(${at.x},${at.y})`}>
      <path d="M0,0 C-10,-12 -13,-18 -13,-24 A13,13 0 1,1 13,-24 C13,-18 10,-12 0,0 Z" fill={color} stroke={selected ? 'rgb(var(--ink))' : 'rgb(var(--panel))'} strokeWidth={selected ? 3 : 2} />
      <text x={0} y={-19.5} fontSize={12} fontWeight={800} textAnchor="middle" fill="#fff">
        {numbered ? index : pin.kind === 'photo' ? 'F' : pin.kind === 'audio' ? 'A' : 'P'}
      </text>
    </g>
  );
}

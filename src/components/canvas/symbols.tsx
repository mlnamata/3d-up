import type { ReactElement } from 'react';
import type { RectEntity } from '../../types';

/**
 * Značky otvorů a zařizovacích předmětů – kreslí se do obdélníku prvku (px, levý horní roh x,y, rozměr w×h).
 * Jednoduché čáry, aby se daly vytisknout i na černobílé tiskárně.
 */
export function openingEls(r: RectEntity, x: number, y: number, w: number, h: number, color: string, mute: string): ReactElement[] {
  const o = r.opening;
  const t = o?.type ?? 'window';
  const els: ReactElement[] = [];
  const L = (k: string, x1: number, y1: number, x2: number, y2: number, c = color, sw = 1, dash?: string) =>
    els.push(<line key={k} x1={x1} y1={y1} x2={x2} y2={y2} stroke={c} strokeWidth={sw} strokeDasharray={dash} />);

  if (o?.plan) {
    // půdorys: delší strana = šířka otvoru ve zdi
    const horiz = w >= h;
    if (t === 'window') {
      // tři rovnoběžné čáry (rám + sklo)
      for (const f of [0, 0.5, 1]) horiz ? L(`pw${f}`, x, y + h * f, x + w, y + h * f) : L(`pw${f}`, x + w * f, y, x + w * f, y + h);
      return els;
    }
    if (t === 'door-sliding') {
      horiz ? (L('s1', x, y + h * 0.35, x + w * 0.6, y + h * 0.35, color, 2), L('s2', x + w * 0.4, y + h * 0.65, x + w, y + h * 0.65, color, 2)) : (L('s1', x + w * 0.35, y, x + w * 0.35, y + h * 0.6, color, 2), L('s2', x + w * 0.65, y + h * 0.4, x + w * 0.65, y + h, color, 2));
      return els;
    }
    // křídlo + oblouk otevírání (do místnosti = dolů / doprava)
    const leaves = t === 'door-double' || t === 'balcony' ? 2 : 1;
    const right = o.hinge === 'r';
    const span = (horiz ? w : h) / leaves;
    for (let i = 0; i < leaves; i++) {
      const fromRight = leaves === 2 ? i === 1 : right;
      if (horiz) {
        // pant na kraji otvoru, křídlo otevřené do místnosti (dolů)
        const px = fromRight ? x + w : x;
        const dir = fromRight ? -1 : 1;
        L(`l${i}`, px, y + h, px, y + h + span, color, 2);
        els.push(<path key={`a${i}`} d={`M ${px} ${y + h + span} A ${span} ${span} 0 0 ${dir > 0 ? 0 : 1} ${px + dir * span} ${y + h}`} fill="none" stroke={mute} strokeWidth={1} strokeDasharray="5 4" />);
      } else {
        const py = fromRight ? y + h : y;
        const dir = fromRight ? -1 : 1;
        L(`l${i}`, x + w, py, x + w + span, py, color, 2);
        els.push(<path key={`a${i}`} d={`M ${x + w + span} ${py} A ${span} ${span} 0 0 ${dir > 0 ? 1 : 0} ${x + w} ${py + dir * span}`} fill="none" stroke={mute} strokeWidth={1} strokeDasharray="5 4" />);
      }
    }
    return els;
  }

  // pohled
  const chevron = (k: string, x0: number, x1: number) =>
    els.push(<polyline key={k} points={`${x0},${y + h} ${(x0 + x1) / 2},${y} ${x1},${y + h}`} fill="none" stroke={mute} strokeDasharray="6 4" strokeWidth={1} />);
  const handle = (k: string, hx: number) => L(k, hx, y + h * 0.52, hx, y + h * 0.58, color, 3);
  if (t === 'window') {
    L('w1', x, y + h / 2, x + w, y + h / 2);
    L('w2', x + w / 2, y, x + w / 2, y + h);
  } else if (t === 'door') {
    chevron('d1', x, x + w);
    handle('h1', x + w * 0.88);
  } else if (t === 'door-double') {
    L('dd', x + w / 2, y, x + w / 2, y + h);
    chevron('d1', x, x + w / 2);
    chevron('d2', x + w / 2, x + w);
    handle('h1', x + w * 0.46);
    handle('h2', x + w * 0.54);
  } else if (t === 'door-sliding') {
    L('ds', x + w / 2, y, x + w / 2, y + h);
    els.push(<path key="arr" d={`M ${x + w * 0.2} ${y + h * 0.5} h ${w * 0.25} m -8 -6 l 8 6 l -8 6`} fill="none" stroke={mute} strokeWidth={1.4} />);
  } else if (t === 'balcony') {
    L('bm', x + w / 2, y, x + w / 2, y + h);
    L('bs', x, y + h * 0.72, x + w, y + h * 0.72);
    chevron('d1', x, x + w / 2);
  }
  return els;
}

export function symbolEls(r: RectEntity, x: number, y: number, w: number, h: number, color: string, mute: string): ReactElement[] {
  const s = r.symbol;
  if (!s) return [];
  const els: ReactElement[] = [];
  const k = (n: string) => `sym-${n}`;
  const R = (n: string, rx: number, ry: number, rw: number, rh: number, rr = 0, c = color) =>
    els.push(<rect key={k(n)} x={rx} y={ry} width={Math.max(0, rw)} height={Math.max(0, rh)} rx={rr} fill="none" stroke={c} strokeWidth={1} />);
  const C = (n: string, cx: number, cy: number, rr: number, c = color) => els.push(<circle key={k(n)} cx={cx} cy={cy} r={Math.max(0.5, rr)} fill="none" stroke={c} strokeWidth={1} />);
  const L = (n: string, x1: number, y1: number, x2: number, y2: number, c = color) => els.push(<line key={k(n)} x1={x1} y1={y1} x2={x2} y2={y2} stroke={c} strokeWidth={1} />);
  const m = Math.min(w, h);
  switch (s) {
    case 'bed': {
      const two = w > 0.7 * h;
      const pw = two ? w / 2 - m * 0.08 : w - m * 0.16; // dvě nebo jedna polštář
      R('p1', x + m * 0.06, y + m * 0.06, pw, h * 0.14, 4);
      if (two) R('p2', x + w / 2 + m * 0.02, y + m * 0.06, pw, h * 0.14, 4);
      L('fold', x, y + h * 0.32, x + w, y + h * 0.32, mute);
      break;
    }
    case 'sofa':
      R('back', x, y, w, h * 0.25);
      R('al', x, y, w * 0.12, h);
      R('ar', x + w * 0.88, y, w * 0.12, h);
      break;
    case 'table':
      R('top', x + m * 0.12, y + m * 0.12, w - m * 0.24, h - m * 0.24, 3);
      break;
    case 'bathtub':
      R('in', x + m * 0.1, y + m * 0.1, w - m * 0.2, h - m * 0.2, m * 0.25);
      C('drain', w >= h ? x + w - m * 0.3 : x + w / 2, w >= h ? y + h / 2 : y + h - m * 0.3, m * 0.05);
      break;
    case 'shower':
      L('d1', x, y, x + w, y + h, mute);
      L('d2', x + w, y, x, y + h, mute);
      C('drain', x + w / 2, y + h / 2, m * 0.06);
      break;
    case 'wc':
      R('tank', x + w * 0.15, y, w * 0.7, h * 0.22, 2);
      els.push(<ellipse key={k('bowl')} cx={x + w / 2} cy={y + h * 0.6} rx={w * 0.36} ry={h * 0.36} fill="none" stroke={color} strokeWidth={1} />);
      break;
    case 'sink':
      els.push(<ellipse key={k('basin')} cx={x + w / 2} cy={y + h * 0.55} rx={w * 0.38} ry={h * 0.32} fill="none" stroke={color} strokeWidth={1} />);
      C('tap', x + w / 2, y + h * 0.14, m * 0.06);
      break;
    case 'stove':
      for (const [i, j] of [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]]) C(`b${i}${j}`, x + w * i, y + h * j, m * 0.16);
      break;
    case 'washer':
      C('drum', x + w / 2, y + h / 2, m * 0.32);
      C('in', x + w / 2, y + h / 2, m * 0.22, mute);
      break;
    case 'fridge':
      L('door', x, y + h * 0.35, x + w, y + h * 0.35, mute);
      L('hd', x + w * 0.85, y + h * 0.42, x + w * 0.85, y + h * 0.55);
      break;
    case 'stairs': {
      const along = h >= w;
      const n = Math.max(3, Math.round((along ? h : w) / Math.max(8, (along ? w : h) * 0.28)));
      for (let i = 1; i < n; i++) along ? L(`t${i}`, x, y + (h * i) / n, x + w, y + (h * i) / n, mute) : L(`t${i}`, x + (w * i) / n, y, x + (w * i) / n, y + h, mute);
      els.push(<path key={k('arrow')} d={along ? `M ${x + w / 2} ${y + h * 0.9} V ${y + h * 0.1} m -6 8 l 6 -8 l 6 8` : `M ${x + w * 0.1} ${y + h / 2} H ${x + w * 0.9} m -8 -6 l 8 6 l -8 6`} fill="none" stroke={color} strokeWidth={1.2} />);
      break;
    }
    case 'radiator': {
      const n = Math.max(3, Math.round(w / Math.max(6, m * 0.35)));
      for (let i = 1; i < n; i++) L(`r${i}`, x + (w * i) / n, y + h * 0.08, x + (w * i) / n, y + h * 0.92, mute);
      break;
    }
    case 'socket':
      C('o', x + w / 2, y + h / 2, m * 0.42);
      C('pin1', x + w * 0.36, y + h / 2, m * 0.06);
      C('pin2', x + w * 0.64, y + h / 2, m * 0.06);
      break;
  }
  return els;
}

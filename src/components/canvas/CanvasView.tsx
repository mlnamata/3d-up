import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import type { Drawing, Entity, LineEntity, RectEntity, Vec } from '../../types';
import { useCanvas, updateEntity, removeEntity } from '../../store/canvasStore';
import { useProjects } from '../../store/projectStore';
import { DrawingSvg, type RenderOptions } from './DrawingSvg';
import { alignPoints, alignSnap, edgeHit, gridStep, intersectWithSegment, nearestEdge, orthoConstrain, snapPoint, type SnapResult } from '../../canvas/snapping';

/** přichyceno k bodu nebo hraně jiného prvku → zvýraznit */
const isHit = (sn: SnapResult) => sn.kind === 'point' || sn.kind === 'edge' || sn.kind === 'align';
import { hitHandle, hitTest, type Handle } from '../../canvas/hitTest';
import { dragLineEnd, dragRectCorner, moveEntity, resizeFronts } from '../../canvas/constraints';
import { dist, entityPoints, normRect, pointInRect, rectContains, sub, inclination } from '../../lib/geometry';
import { uid } from '../../lib/id';
import { num } from '../../lib/format';
import { len } from '../../store/unitStore';
import { mergeInRow } from '../../lib/mergeWalls';
import { trimLine } from '../../canvas/trim';
import { rectEdges as edgeSegs } from '../../lib/geometry';
import { defaultBeam, defaultCabinet, defaultWall, emptyNiche } from '../../data/defaults';
import { toast } from '../../store/uiStore';

/** Jak dlouho podržet prst nebo pero pro výběr prvku (ms). */
const HOLD_MS = 600;

type Op =
  | { kind: 'pan'; sx: number; sy: number; view: { x: number; y: number; scale: number } }
  | { kind: 'pinch'; d0: number; mid0: Vec; view: { x: number; y: number; scale: number } }
  | { kind: 'line'; start: Vec; moved: boolean; downScreen: Vec; fresh?: boolean }
  | { kind: 'rect'; start: Vec; moved: boolean; downScreen: Vec }
  | { kind: 'move'; id: string; ref: Vec; startWorld: Vec; base: Drawing; began: boolean; downScreen: Vec; children: string[] }
  | { kind: 'movePin'; id: string; startWorld: Vec; base: Drawing; began: boolean; downScreen: Vec }
  | { kind: 'handle'; id: string; handle: Handle; base: Drawing; began: boolean }
  | { kind: 'split'; id: string; axis: 'x' | 'y'; index: number; base: Drawing; began: boolean }
  | { kind: 'erase'; began: boolean }
  | null;

interface Preview {
  line?: [Vec, Vec];
  rect?: { x: number; y: number; w: number; h: number };
  snap?: SnapResult;
  divider?: [Vec, Vec];
}

export function CanvasView({ readOnly = false }: { readOnly?: boolean }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const st = useCanvas();
  const project = useProjects((s) => s.current);
  const pointers = useRef(new Map<number, { x: number; y: number; type: string }>());
  const op = useRef<Op>(null);
  const lastTap = useRef<{ id: string; t: number } | null>(null);
  /** podržení prstu / pera na místě → výběr prvku pod ním (z jakéhokoli nástroje) */
  const hold = useRef<{ id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const clearHold = () => {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  };
  const [preview, setPreview] = useState<Preview>({});
  const [chainStart, setChainStart] = useState<Vec | null>(null);
  /** první bod lomené čáry – klepnutím na něj se obrys uzavře */
  const [chainOrigin, setChainOrigin] = useState<Vec | null>(null);
  const spaceDown = useRef(false);

  const { drawing, view } = st;
  const step = gridStep(view.scale);

  /* --------------------------------------------------------- systémový zoom stránky (Safari / WKWebView) */
  useEffect(() => {
    const stop = (ev: Event) => ev.preventDefault();
    document.addEventListener('gesturestart', stop);
    document.addEventListener('gesturechange', stop);
    return () => {
      document.removeEventListener('gesturestart', stop);
      document.removeEventListener('gesturechange', stop);
    };
  }, []);

  /* --------------------------------------------------------- velikost plátna */
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const cs = useCanvas.getState();
      const prev = cs.viewport;
      if (r.width < 10 || r.height < 10 || (prev.w === r.width && prev.h === r.height)) return;
      cs.set('viewport', { w: r.width, h: r.height });
      if (prev.w === 1000 && prev.h === 700) return cs.fit();
      // otočení iPadu / skrytí panelu: střed výkresu zůstane uprostřed (jen výška = klávesnice → nechat)
      if (Math.abs(prev.w - r.width) > 1) {
        const v = cs.view;
        cs.setView({ ...v, x: v.x + (prev.w - r.width) / 2 / v.scale, y: v.y + (prev.h - r.height) / 2 / v.scale });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* --------------------------------------------------------- klávesnice */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [role="dialog"]')) return;
      const s = useCanvas.getState();
      if (e.key === ' ') spaceDown.current = e.type === 'keydown';
      if (e.type !== 'keydown') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') return s.redo();
      if (e.key === 'Escape') {
        setChainStart(null);
        setChainOrigin(null);
        setPreview({});
        s.select(null);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !readOnly) {
        if (s.selection) {
          s.commit((d) => removeEntity(d, s.selection!));
          s.select(null);
        } else if (s.selectedPin) {
          s.commit((d) => ({ ...d, pins: d.pins.filter((p) => p.id !== s.selectedPin) }));
          s.set('selectedPin', null);
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const map: Record<string, Parameters<typeof s.setTool>[0]> = { v: 'select', l: 'line', r: 'rect', p: 'divider', e: 'eraser', k: 'dimension', f: 'pin', h: 'pan' };
      const tool = map[e.key.toLowerCase()];
      if (tool && !readOnly) s.setTool(tool);
      if (e.key.toLowerCase() === 'o') s.set('ortho', !s.ortho);
      if (e.key.toLowerCase() === 'g') s.set('snapGrid', !s.snapGrid);
      if (e.key === '0') s.fit();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
    };
  }, [readOnly]);

  useEffect(() => {
    setChainStart(null);
    setChainOrigin(null);
    setPreview({});
  }, [st.tool]);

  /* --------------------------------------------------------- souřadnice */
  const toScreen = (e: { clientX: number; clientY: number }): Vec => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toWorld = (sp: Vec): Vec => ({ x: view.x + sp.x / view.scale, y: view.y + sp.y / view.scale });
  // „magnet“ – dosah přichycení v px podle vstupu (prst je nejméně přesný)
  const tolPx = (type: string) => (type === 'touch' ? 34 : type === 'pen' ? 22 : 14);

  const snap = (p: Vec, type: string, exclude?: Set<string>, extra?: Vec[]) =>
    snapPoint(p, drawing.entities.filter((e) => drawing.layers[e.layer].visible), {
      grid: st.snapGrid,
      points: st.snapPoints,
      step,
      tol: tolPx(type) / view.scale,
      exclude,
      extraPoints: extra,
    });

  /** koncový bod kreslené čáry: ortho + přichycení */
  const lineEnd = (start: Vec, raw: Vec, type: string): SnapResult => {
    const sn = snap(raw, type, undefined, [start]);
    if (!st.ortho) return sn;
    if (sn.kind === 'point') {
      const o = orthoConstrain(start, sn.p, 0, st.angleStep);
      // přichycený bod leží přesně ve směru ortho → zachovat
      if (dist(o, sn.p) < 1) return sn;
    }
    // narovnaný směr narazí na hranu jiného prvku → skončit přesně na ní
    if (st.snapPoints) {
      const o = orthoConstrain(start, raw, 0, st.angleStep);
      const vis = drawing.entities.filter((e) => drawing.layers[e.layer].visible);
      const near = nearestEdge(o, vis, (tolPx(type) * 1.5) / view.scale);
      if (near && dist(start, near.q) > 1) {
        const [a, b] = near.e.type === 'line' ? [near.e.a, near.e.b] : edgeSegs(near.e)[near.edge];
        const x = intersectWithSegment(start, o, a, b);
        if (x && dist(x, start) > 1) return { p: x, kind: 'edge', hit: edgeHit(near.e, near.edge, vis) };
      }
      // v jedné řadě s jiným bodem (např. roh protější stěny) → skončit přesně tam
      const L = dist(start, o);
      if (L > 1) {
        const u = { x: (o.x - start.x) / L, y: (o.y - start.y) / L };
        const al = alignSnap(o, alignPoints(vis, undefined, chainOrigin ? [chainOrigin] : []), tolPx(type) / view.scale, { start, u });
        if (al) return { p: al.p, kind: 'align', guides: al.guides };
      }
    }
    return { p: orthoConstrain(start, raw, st.snapGrid ? Math.min(step, 10) : 0, st.angleStep), kind: 'none' as const };
  };

  const layerLocked = (l: Entity['layer']) => drawing.layers[l].locked || !drawing.layers[l].visible;

  /* --------------------------------------------------------- vytváření entit */
  const addLine = (a: Vec, b: Vec) => {
    if (dist(a, b) < 5) return;
    if (layerLocked(st.activeLayer)) return toast('Aktivní vrstva je zamčená nebo skrytá.', 'warn');
    const l: LineEntity = {
      id: uid('l_'),
      type: 'line',
      a,
      b,
      layer: st.activeLayer,
      kind: st.lineKind,
      thickness: st.lineKind === 'wall' ? st.wallThickness : undefined,
      beam: st.lineKind === 'beam' ? defaultBeam({ role: inclination(a, b) > 80 ? 'sloupek' : inclination(a, b) > 10 ? 'krokev' : 'trám' }) : undefined,
    };
    st.commit((d) => ({ ...d, entities: [...d.entities, l] }));
    autoMerge(l.id);
  };

  /** stěna navazující v jedné řadě na jinou → jedna dlouhá stěna */
  const autoMerge = (id: string) => {
    const s2 = useCanvas.getState();
    if (!s2.mergeWalls) return;
    const keep = new Set((project?.subprojects ?? []).map((r) => r.entityId));
    const r = mergeInRow(s2.drawing.entities, id, keep);
    if (!r.merged) return;
    // bez nového kroku historie – „Zpět“ vrátí nakreslení i spojení najednou
    s2.live((d) => ({ ...d, entities: r.entities }));
    const m = r.entities.find((e) => !s2.drawing.entities.includes(e));
    if (m && s2.selection === id) s2.select(m.id);
    const L = m ? (m.type === 'line' ? dist(m.a, m.b) : Math.max(m.w, m.h)) : 0;
    toast(`Spojeno do jedné stěny · ${len(L, true)}`, 'ok');
  };

  const addRect = (r0: { x: number; y: number; w: number; h: number }) => {
    const r = normRect(r0);
    if (r.w < 10 || r.h < 10) return;
    const kind = st.rectKind;
    const layer = kind === 'niche' ? 'existing' : kind === 'obstacle' ? 'install' : st.activeLayer;
    if (layerLocked(layer)) return toast('Cílová vrstva je zamčená nebo skrytá.', 'warn');
    const e: RectEntity = {
      id: uid('r_'),
      type: 'rect',
      ...r,
      layer,
      kind,
      splitsX: [],
      splitsY: [],
      cabinet: kind === 'cabinet' ? defaultCabinet({ fronts: ['door-l'], view: project?.profession === 'joiner' && r.h < 800 ? 'plan' : 'front' }) : undefined,
      wall: kind === 'wall' ? defaultWall() : undefined,
      opening: kind === 'opening' ? { type: 'window' } : undefined,
      niche: kind === 'niche' ? emptyNiche() : undefined,
      label: kind === 'obstacle' ? 'Překážka' : undefined,
    };
    st.commit((d) => ({ ...d, entities: [...d.entities, e] }));
    st.select(e.id);
    if (kind === 'wall') autoMerge(e.id);
  };

  const smallestRectAt = (p: Vec) =>
    drawing.entities
      .filter((e): e is RectEntity => e.type === 'rect' && pointInRect(p, e) && !layerLocked(e.layer))
      .sort((a, b) => a.w * a.h - b.w * b.h)[0];

  const dividerPreview = (p: Vec): Preview['divider'] => {
    const r = smallestRectAt(p);
    if (!r) return undefined;
    if (st.dividerAxis === 'x') {
      const x = r.x + Math.round((p.x - r.x) / step) * step;
      return [{ x, y: r.y }, { x, y: r.y + r.h }];
    }
    const y = r.y + Math.round((p.y - r.y) / step) * step;
    return [{ x: r.x, y }, { x: r.x + r.w, y }];
  };

  const addSplit = (p: Vec) => {
    const r = smallestRectAt(p);
    if (!r) return toast('Příčku vlož dovnitř obdélníku (skříň, stěna…).', 'info');
    const axis = st.dividerAxis;
    const off = axis === 'x' ? Math.round((p.x - r.x) / step) * step : Math.round((p.y - r.y) / step) * step;
    const total = axis === 'x' ? r.w : r.h;
    if (off <= 5 || off >= total - 5) return;
    st.commit((d) =>
      updateEntity(d, r.id, (e) => {
        const re = e as RectEntity;
        const splits = [...(axis === 'x' ? re.splitsX : re.splitsY), off].sort((a, b) => a - b);
        const next: RectEntity = axis === 'x' ? { ...re, splitsX: splits } : { ...re, splitsY: splits };
        const frontAxis = re.cabinet?.view === 'plan' && (re.cabinet.frontSide === 'left' || re.cabinet.frontSide === 'right') ? 'y' : 'x';
        if (next.cabinet && axis === frontAxis) next.cabinet = { ...next.cabinet, fronts: resizeFronts(next.cabinet.fronts, splits.length + 1) };
        return next;
      }),
    );
  };

  /* --------------------------------------------------------- guma */
  const eraseAt = (p: Vec, type: string) => {
    const h = hitTest(p, drawing, tolPx(type) / view.scale, { inside: false });
    if (!h) return;
    const o = op.current;
    const apply = (fn: (d: Drawing) => Drawing) => {
      if (o?.kind === 'erase' && !o.began) {
        st.begin();
        o.began = true;
      }
      st.live(fn);
    };
    if (h.kind === 'pin') apply((d) => ({ ...d, pins: d.pins.filter((x) => x.id !== h.pin.id) }));
    else if (h.kind === 'rect-split')
      apply((d) =>
        updateEntity(d, h.entity.id, (e) => {
          const r = e as RectEntity;
          return h.axis === 'x' ? { ...r, splitsX: r.splitsX.filter((_, i) => i !== h.index) } : { ...r, splitsY: r.splitsY.filter((_, i) => i !== h.index) };
        }),
      );
    else if (h.entity.type === 'line') {
      // jen úsek mezi nejbližšími spoji s jinými čarami
      const line = h.entity;
      apply((d) => {
        const pieces = trimLine(line, p, d.entities);
        const i = d.entities.findIndex((x) => x.id === line.id);
        if (i < 0) return d;
        const ents = [...d.entities];
        ents.splice(i, 1, ...pieces);
        return { ...d, entities: ents };
      });
    } else apply((d) => removeEntity(d, h.entity.id));
  };

  /* --------------------------------------------------------- pointer handlers */
  const startPinch = () => {
    const pts = [...pointers.current.values()].filter((p) => p.type === 'touch');
    if (pts.length < 2) return;
    // rozpracovaná úprava se vrátí
    const o = op.current;
    if (o && 'began' in o && o.began && o.kind !== 'erase') {
      useCanvas.setState({ drawing: o.base, past: useCanvas.getState().past.slice(0, -1) });
    }
    setPreview({});
    op.current = {
      kind: 'pinch',
      d0: dist(pts[0], pts[1]),
      mid0: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
      view: { ...useCanvas.getState().view },
    };
  };

  const onPointerDown = (e: RPE<SVGSVGElement>) => {
    const sp = toScreen(e);
    svgRef.current?.setPointerCapture(e.pointerId);
    // první prst nového gesta: zapomenout prsty, jejichž zvednutí iOS neposlal (jinak by se z dalšího
    // dotyku stal falešný pinch se starým bodem a zoom by uskočil)
    if (e.pointerType === 'touch' && e.isPrimary) for (const [id, p] of pointers.current) if (p.type === 'touch') pointers.current.delete(id);
    if (e.pointerType === 'touch' && e.isPrimary && op.current?.kind === 'pinch') op.current = null;
    pointers.current.set(e.pointerId, { ...sp, type: e.pointerType });
    if (e.pointerType === 'pen' && !st.penOnly) {
      st.set('penOnly', true);
      toast('Režim Apple Pencil: perem kreslíš, prstem posouváš a zoomuješ.', 'info');
    }
    const touches = [...pointers.current.values()].filter((p) => p.type === 'touch').length;
    clearHold();
    if (e.pointerType === 'touch' && touches >= 2) return startPinch();
    if (e.pointerType !== 'mouse') {
      const pid = e.pointerId;
      const at = toWorld(sp);
      const tolW = (tolPx(e.pointerType) * 1.3) / view.scale;
      hold.current = {
        id: pid,
        x: sp.x,
        y: sp.y,
        timer: setTimeout(() => {
          hold.current = null;
          if (!pointers.current.has(pid)) return;
          // zrušit rozdělanou akci (kreslení, posun) a vybrat
          const o = op.current;
          if (o && 'began' in o && o.began && o.kind !== 'erase') useCanvas.setState({ drawing: o.base, past: useCanvas.getState().past.slice(0, -1) });
          op.current = null;
          setPreview({});
          setChainStart(null);
          const h = hitTest(at, useCanvas.getState().drawing, tolW);
          const id = h && 'entity' in h ? h.entity.id : null;
          st.setTool('select');
          st.select(id);
          navigator.vibrate?.(12);
          toast(id ? `Vybráno: ${h && 'entity' in h ? h.entity.label || (h.entity.type === 'line' ? 'čára' : 'obdélník') : ''}` : 'Nástroj Výběr', 'info');
        }, HOLD_MS),
      };
    }

    const panByInput = e.button === 1 || e.button === 2 || spaceDown.current || (e.pointerType === 'touch' && st.penOnly) || st.tool === 'pan';
    if (panByInput) {
      op.current = { kind: 'pan', sx: sp.x, sy: sp.y, view: { ...view } };
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const w = toWorld(sp);
    const tol = tolPx(e.pointerType) / view.scale;
    const tool = readOnly ? 'select' : st.tool;

    switch (tool) {
      case 'select': {
        // úchyty vybrané entity mají přednost
        const sel = drawing.entities.find((x) => x.id === st.selection);
        if (sel && !readOnly && !layerLocked(sel.layer)) {
          const hd = hitHandle(w, sel, tol * 1.2);
          if (hd) {
            op.current = { kind: 'handle', id: sel.id, handle: hd, base: drawing, began: false };
            return;
          }
        }
        const h = hitTest(w, drawing, tol);
        if (!h) {
          st.select(null);
          op.current = { kind: 'pan', sx: sp.x, sy: sp.y, view: { ...view } };
          return;
        }
        if (h.kind === 'pin') {
          useCanvas.setState({ selectedPin: h.pin.id, selection: null });
          op.current = readOnly ? null : { kind: 'movePin', id: h.pin.id, startWorld: w, base: drawing, began: false, downScreen: sp };
          return;
        }
        st.select(h.entity.id);
        if (readOnly) return;
        if (h.kind === 'rect-split') {
          op.current = { kind: 'split', id: h.entity.id, axis: h.axis, index: h.index, base: drawing, began: false };
          return;
        }
        const pts = entityPoints(h.entity).slice(0, h.entity.type === 'line' ? 2 : 4);
        const ref = pts.reduce((best, p) => (dist(p, w) < dist(best, w) ? p : best), pts[0]);
        const children =
          h.entity.type === 'rect'
            ? drawing.entities
                .filter((c): c is RectEntity => c.type === 'rect' && c.id !== h.entity.id && rectContains(h.entity as RectEntity, c) && (c.w * c.h < (h.entity as RectEntity).w * (h.entity as RectEntity).h || (h.entity as RectEntity).kind === 'niche'))
                .map((c) => c.id)
            : [];
        op.current = { kind: 'move', id: h.entity.id, ref, startWorld: w, base: drawing, began: false, downScreen: sp, children };
        return;
      }
      case 'line': {
        if (chainStart) {
          const cs = T(chainStart);
          // tah začatý daleko od konce řetězu = nová samostatná čára
          if (Math.hypot(sp.x - cs.x, sp.y - cs.y) > 40) {
            op.current = { kind: 'line', start: snap(w, e.pointerType).p, moved: false, downScreen: sp, fresh: true };
            return;
          }
          const end = lineEnd(chainStart, w, e.pointerType);
          op.current = { kind: 'line', start: chainStart, moved: false, downScreen: sp };
          setPreview({ line: [chainStart, end.p], snap: isHit(end) ? end : undefined });
        } else op.current = { kind: 'line', start: snap(w, e.pointerType).p, moved: false, downScreen: sp };
        return;
      }
      case 'rect': {
        op.current = { kind: 'rect', start: snap(w, e.pointerType).p, moved: false, downScreen: sp };
        return;
      }
      case 'divider':
        addSplit(w);
        return;
      case 'eraser':
        op.current = { kind: 'erase', began: false };
        eraseAt(w, e.pointerType);
        return;
      case 'dimension': {
        const h = hitTest(w, drawing, tol);
        if (!h) return toast('Klepni na čáru nebo hranu obdélníku.', 'info');
        if (h.kind === 'pin') return st.set('dialog', { kind: 'pin', id: h.pin.id });
        st.select(h.entity.id);
        if (h.kind === 'line') st.set('dialog', { kind: 'dimension', id: h.entity.id });
        else if (h.kind === 'rect-edge') st.set('dialog', { kind: 'dimension', id: h.entity.id, edge: h.edge % 2 === 0 ? 'w' : 'h' });
        else if (h.kind === 'rect-inside' && h.entity.kind === 'niche') st.set('dialog', { kind: 'niche', id: h.entity.id });
        else st.set('dialog', { kind: 'dimension', id: h.entity.id, edge: 'w' });
        return;
      }
      case 'pin': {
        const h = hitTest(w, drawing, tol);
        if (h?.kind === 'pin') return st.set('dialog', { kind: 'pin', id: h.pin.id });
        const id = uid('pin_');
        st.addPin({ id, at: w, kind: 'photo', note: '', createdAt: Date.now() });
        useCanvas.setState({ selectedPin: id, dialog: { kind: 'pin', id } });
        return;
      }
    }
  };

  const onPointerMove = (e: RPE<SVGSVGElement>) => {
    const sp = toScreen(e);
    if (hold.current?.id === e.pointerId && Math.hypot(sp.x - hold.current.x, sp.y - hold.current.y) > 10) clearHold();
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { ...sp, type: e.pointerType });
    const o = op.current;
    const w = toWorld(sp);

    // náhled bez stisku (myš / hover Apple Pencil)
    if (!o) {
      if (readOnly) return;
      if (st.tool === 'line' && chainStart) {
        const end = lineEnd(chainStart, w, e.pointerType);
        setPreview({ line: [chainStart, end.p], snap: isHit(end) ? end : undefined });
      }
      else if (st.tool === 'divider') setPreview({ divider: dividerPreview(w) });
      else if (st.tool === 'line' || st.tool === 'rect') {
        const sn = snap(w, e.pointerType);
        setPreview(isHit(sn) ? { snap: sn } : {});
      }
      return;
    }

    switch (o.kind) {
      case 'pan':
        st.setView({ ...o.view, x: o.view.x - (sp.x - o.sx) / o.view.scale, y: o.view.y - (sp.y - o.sy) / o.view.scale });
        return;
      case 'pinch': {
        const pts = [...pointers.current.values()].filter((p) => p.type === 'touch');
        if (pts.length < 2) return;
        const d = dist(pts[0], pts[1]);
        const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        const scale = Math.min(20, Math.max(0.01, o.view.scale * (d / Math.max(1, o.d0))));
        const wx = o.view.x + o.mid0.x / o.view.scale;
        const wy = o.view.y + o.mid0.y / o.view.scale;
        st.setView({ scale, x: wx - mid.x / scale, y: wy - mid.y / scale });
        return;
      }
      case 'line': {
        if (dist(sp, o.downScreen) > 8) o.moved = true;
        const end = lineEnd(o.start, w, e.pointerType);
        setPreview({ line: [o.start, end.p], snap: isHit(end) ? end : undefined });
        return;
      }
      case 'rect': {
        if (dist(sp, o.downScreen) > 8) o.moved = true;
        const sn = snap(w, e.pointerType);
        setPreview({ rect: normRect({ x: o.start.x, y: o.start.y, w: sn.p.x - o.start.x, h: sn.p.y - o.start.y }), snap: isHit(sn) ? sn : undefined });
        return;
      }
      case 'move': {
        if (!o.began && dist(sp, o.downScreen) < 6) return;
        if (!o.began) {
          st.begin();
          o.began = true;
        }
        const raw = { x: o.ref.x + (w.x - o.startWorld.x), y: o.ref.y + (w.y - o.startWorld.y) };
        const sn = snap(raw, e.pointerType, new Set([o.id, ...o.children]));
        const delta = sub(sn.p, o.ref);
        let ents = moveEntity(o.base.entities, o.id, delta);
        for (const c of o.children) ents = moveEntity(ents, c, delta, false);
        st.live((d) => ({ ...d, entities: ents }));
        setPreview(isHit(sn) ? { snap: sn } : {});
        return;
      }
      case 'movePin': {
        if (!o.began && dist(sp, o.downScreen) < 6) return;
        if (!o.began) {
          st.begin();
          o.began = true;
        }
        st.live((d) => ({ ...d, pins: o.base.pins.map((p) => (p.id === o.id ? { ...p, at: w } : p)) }));
        return;
      }
      case 'handle': {
        if (!o.began) {
          st.begin();
          o.began = true;
        }
        const ent = o.base.entities.find((x) => x.id === o.id)!;
        if (o.handle.kind === 'end' && ent.type === 'line') {
          const other = o.handle.end === 'a' ? ent.b : ent.a;
          const end = lineEnd(other, w, e.pointerType);
          const ex = new Set([o.id]);
          const sn = isHit(end) ? end : st.ortho ? end : snap(w, e.pointerType, ex);
          st.live((d) => ({ ...d, entities: dragLineEnd(o.base.entities, o.id, (o.handle as { end: 'a' | 'b' }).end, sn.p) }));
          setPreview(isHit(sn) ? { snap: sn } : {});
        } else if (o.handle.kind === 'corner' && ent.type === 'rect') {
          const sn = snap(w, e.pointerType, new Set([o.id]));
          const idx = o.handle.index;
          st.live((d) => updateEntity({ ...d, entities: o.base.entities }, o.id, () => dragRectCorner(ent, idx, sn.p)));
          setPreview(isHit(sn) ? { snap: sn } : {});
        }
        return;
      }
      case 'split': {
        if (!o.began) {
          st.begin();
          o.began = true;
        }
        const r = o.base.entities.find((x) => x.id === o.id) as RectEntity;
        const total = o.axis === 'x' ? r.w : r.h;
        const raw = o.axis === 'x' ? w.x - r.x : w.y - r.y;
        const v = Math.max(10, Math.min(total - 10, st.snapGrid ? Math.round(raw / Math.min(step, 10)) * Math.min(step, 10) : raw));
        st.live((d) =>
          updateEntity({ ...d, entities: o.base.entities }, o.id, (x) => {
            const re = x as RectEntity;
            return o.axis === 'x' ? { ...re, splitsX: re.splitsX.map((s, i) => (i === o.index ? v : s)) } : { ...re, splitsY: re.splitsY.map((s, i) => (i === o.index ? v : s)) };
          }),
        );
        return;
      }
      case 'erase':
        eraseAt(w, e.pointerType);
        return;
    }
  };

  const onPointerUp = (e: RPE<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (hold.current?.id === e.pointerId) clearHold();
    const o = op.current;
    const sp = toScreen(e);
    const w = toWorld(sp);
    if (o?.kind === 'pinch') {
      // pinch končí, až zvednu oba prsty
      if ([...pointers.current.values()].filter((p) => p.type === 'touch').length === 0) op.current = null;
      return;
    }
    op.current = null;
    if (!o) return;

    switch (o.kind) {
      case 'line': {
        const end = lineEnd(o.start, w, e.pointerType).p;
        const endChain = () => {
          setChainStart(null);
          setChainOrigin(null);
          setPreview({});
        };
        /** další bod lomené čáry; klepnutí na její začátek obrys uzavře */
        const next = (from: Vec, to: Vec) => {
          addLine(from, to);
          if (chainOrigin && dist(to, chainOrigin) < 0.5) {
            toast('Obrys uzavřen.', 'ok');
            return endChain();
          }
          setChainStart(to);
        };
        if (o.fresh && !o.moved) {
          // klepnutí daleko od konce řetězu = další bod
          return next(chainStart!, lineEnd(chainStart!, w, e.pointerType).p);
        }
        if (o.moved && (!chainStart || o.fresh)) {
          // nakreslená čára → rovnou pokračuje řetěz z jejího konce, stačí klepat body
          addLine(o.start, end);
          setChainStart(end);
          setChainOrigin(o.start);
          setPreview({});
          return;
        }
        if (chainStart) {
          // klepnutí na konec řetězu = konec kreslení
          if (dist(end, chainStart) * view.scale < 14) return endChain();
          return next(chainStart, end);
        }
        setChainStart(o.start);
        setChainOrigin(o.start);
        setPreview({});
        return;
      }
      case 'rect': {
        const sn = snap(w, e.pointerType).p;
        if (o.moved) addRect({ x: o.start.x, y: o.start.y, w: sn.x - o.start.x, h: sn.y - o.start.y });
        setPreview({});
        return;
      }
      case 'move': {
        setPreview({});
        if (!o.began) {
          // klepnutí bez pohybu → dvojklep otevře „Rozdělit na N dílů“
          const now = Date.now();
          if (lastTap.current && lastTap.current.id === o.id && now - lastTap.current.t < 380) {
            st.set('dialog', { kind: 'divide', id: o.id });
            lastTap.current = null;
          } else lastTap.current = { id: o.id, t: now };
        }
        return;
      }
      default:
        setPreview({});
    }
  };

  const onPointerCancel = (e: RPE<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (hold.current?.id === e.pointerId) clearHold();
    const o = op.current;
    if (o && 'began' in o && o.began && o.kind !== 'erase') useCanvas.setState({ drawing: o.base, past: useCanvas.getState().past.slice(0, -1) });
    op.current = null;
    setPreview({});
  };

  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const sp = toScreen(e);
    const isMouseWheel = !e.ctrlKey && e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 40;
    if (e.ctrlKey || isMouseWheel) st.zoomAt(sp, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
    else st.setView({ ...view, x: view.x + e.deltaX / view.scale, y: view.y + e.deltaY / view.scale });
  };

  /* --------------------------------------------------------- vykreslení */
  const opts: RenderOptions = useMemo(
    () => ({
      showDims: st.showDims,
      showPins: true,
      showLabels: true,
      markUndimensioned: (project?.phase ?? 1) >= 2,
      showCollisions: st.showCollisions,
      showModules: st.showModules,
      selection: st.selection,
      selectedPin: st.selectedPin,
      highlight: st.highlight,
      joiner: project?.settings.joiner,
      builder: project?.settings.builder,
    }),
    [st.showDims, st.showCollisions, st.showModules, st.selection, st.selectedPin, st.highlight, project?.phase, project?.settings.joiner, project?.settings.builder],
  );

  const T = (p: Vec) => ({ x: (p.x - view.x) * view.scale, y: (p.y - view.y) * view.scale });
  const sel = drawing.entities.find((x) => x.id === st.selection);
  const minor = step * view.scale;
  const major = minor * 10;
  const ox = -view.x * view.scale;
  const oy = -view.y * view.scale;

  const cursor = st.tool === 'pan' ? 'grab' : st.tool === 'select' ? 'default' : st.tool === 'eraser' ? 'cell' : 'crosshair';

  return (
    <svg
      ref={svgRef}
      className="absolute inset-0 w-full h-full touch-none select-none bg-[rgb(var(--paper))]"
      style={{ cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={(e) => e.pointerType === 'mouse' && !op.current && !chainStart && setPreview({})}
      onWheel={onWheel}
      onContextMenu={(e) => e.preventDefault()}
      role="application"
      aria-label="Kreslicí plátno"
    >
      <defs>
        <pattern id="grid-minor" width={minor} height={minor} patternUnits="userSpaceOnUse" x={ox} y={oy}>
          <path d={`M ${minor} 0 L 0 0 0 ${minor}`} fill="none" stroke="rgb(var(--grid-minor))" strokeWidth={1} />
        </pattern>
        <pattern id="grid-major" width={major} height={major} patternUnits="userSpaceOnUse" x={ox} y={oy}>
          <rect width={major} height={major} fill="url(#grid-minor)" />
          <path d={`M ${major} 0 L 0 0 0 ${major}`} fill="none" stroke="rgb(var(--grid-major))" strokeWidth={1} />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#grid-major)" />

      <DrawingSvg drawing={drawing} view={view} opts={opts} />

      {/* úchyty vybrané entity */}
      {sel && !readOnly &&
        (sel.type === 'line' ? [sel.a, sel.b] : [{ x: sel.x, y: sel.y }, { x: sel.x + sel.w, y: sel.y }, { x: sel.x + sel.w, y: sel.y + sel.h }, { x: sel.x, y: sel.y + sel.h }]).map((p, i) => {
          const q = T(p);
          return <rect key={i} x={q.x - 8} y={q.y - 8} width={16} height={16} rx={3} fill="rgb(var(--panel))" stroke="rgb(var(--accent))" strokeWidth={2.5} />;
        })}

      {/* náhledy */}
      {preview.line && (() => {
        const a = T(preview.line[0]);
        const b = T(preview.line[1]);
        const L = dist(preview.line[0], preview.line[1]);
        const ang = (Math.atan2(-(preview.line[1].y - preview.line[0].y), preview.line[1].x - preview.line[0].x) * 180) / Math.PI;
        return (
          <g pointerEvents="none">
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="rgb(var(--accent))" strokeWidth={2.5} strokeDasharray="8 5" />
            <circle cx={a.x} cy={a.y} r={4} fill="rgb(var(--accent))" />
            <g transform={`translate(${b.x + 16},${b.y - 22})`}>
              <rect x={0} y={-13} width={118} height={24} rx={6} fill="rgb(var(--ink))" />
              <text x={8} y={4} fontSize={13} fontWeight={700} fill="rgb(var(--bg))" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {len(L, true)} · {num(((ang % 360) + 360) % 360, 0)}°
              </text>
            </g>
          </g>
        );
      })()}
      {chainStart && !preview.line && (() => {
        const q = T(chainStart);
        return <circle cx={q.x} cy={q.y} r={6} fill="none" stroke="rgb(var(--accent))" strokeWidth={2.5} pointerEvents="none" />;
      })()}
      {preview.rect && (() => {
        const q = T(preview.rect);
        return (
          <g pointerEvents="none">
            <rect x={q.x} y={q.y} width={preview.rect.w * view.scale} height={preview.rect.h * view.scale} fill="rgb(var(--accent) / 0.08)" stroke="rgb(var(--accent))" strokeWidth={2} strokeDasharray="8 5" />
            <text x={q.x + 6} y={q.y - 8} fontSize={13} fontWeight={700} fill="rgb(var(--accent))" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {len(preview.rect.w)} × {len(preview.rect.h, true)}
            </text>
          </g>
        );
      })()}
      {preview.divider && (() => {
        const a = T(preview.divider[0]);
        const b = T(preview.divider[1]);
        return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="rgb(var(--accent))" strokeWidth={2.5} strokeDasharray="8 5" pointerEvents="none" />;
      })()}
      {preview.snap && (() => {
        const sn = preview.snap;
        const q = T(sn.p);
        const tag = sn.hit?.name;
        const tw = tag ? Math.min(260, 18 + tag.length * 7.2) : 0;
        return (
          <g pointerEvents="none">
            {sn.guides?.map(([a, b], i) => {
              const A = T(a);
              const B = T(b);
              return (
                <g key={`g${i}`}>
                  <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke="rgb(var(--accent))" strokeWidth={1.5} strokeDasharray="4 4" />
                  <path d={`M ${A.x - 5} ${A.y - 5} l 10 10 m 0 -10 l -10 10`} stroke="rgb(var(--accent))" strokeWidth={2} />
                </g>
              );
            })}
            {sn.hit?.segs.map(([a, b], i) => {
              const A = T(a);
              const B = T(b);
              return <line key={i} x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke="rgb(var(--ok))" strokeOpacity={0.45} strokeWidth={9} strokeLinecap="round" />;
            })}
            {sn.kind === 'edge' ? (
              <circle cx={q.x} cy={q.y} r={7} fill="rgb(var(--panel))" stroke="rgb(var(--ok))" strokeWidth={3} />
            ) : (
              <rect x={q.x - 7} y={q.y - 7} width={14} height={14} transform={`rotate(45 ${q.x} ${q.y})`} fill="none" stroke="rgb(var(--ok))" strokeWidth={2.5} />
            )}
            {tag && (
              <g transform={`translate(${q.x + 14},${q.y + 18})`}>
                <rect x={0} y={0} width={tw} height={24} rx={6} fill="rgb(var(--ok))" />
                <text x={9} y={16.5} fontSize={12.5} fontWeight={700} fill="#fff">
                  {sn.kind === 'edge' ? '⟂ ' : '◆ '}
                  {tag}
                </text>
              </g>
            )}
          </g>
        );
      })()}
      {chainStart && (
        <foreignObject x={12} y={12} width={260} height={52}>
          <button
            className="btn btn-sm bg-ink text-bg border-ink"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              setChainStart(null);
              setChainOrigin(null);
              setPreview({});
            }}
          >
            Ukončit lomenou čáru
          </button>
        </foreignObject>
      )}
    </svg>
  );
}

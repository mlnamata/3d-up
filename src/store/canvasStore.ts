import { create } from 'zustand';
import type { Drawing, Entity, LayerId, LineKind, Pin, RectKind, Vec } from '../types';
import { emptyDrawing } from '../data/defaults';
import { entitiesBox } from '../lib/geometry';

/**
 * Stav plátna – oddělený od zakázek. Drží výkres otevřené zakázky, historii (undo/redo),
 * nástroj, pohled (pan/zoom), výběr a režimy přichytávání.
 */

export type Tool = 'select' | 'line' | 'rect' | 'divider' | 'eraser' | 'dimension' | 'pin' | 'pan';

export interface View {
  /** světová souřadnice (mm) v levém horním rohu plátna */
  x: number;
  y: number;
  /** px na mm */
  scale: number;
}

export type Dialog =
  | { kind: 'dimension'; id: string; edge?: 'w' | 'h' }
  | { kind: 'divide'; id: string }
  | { kind: 'niche'; id: string }
  | { kind: 'pin'; id: string }
  | { kind: 'templates' }
  | { kind: 'objects' }
  | { kind: 'help' }
  | null;

interface CanvasState {
  drawing: Drawing;
  past: Drawing[];
  future: Drawing[];
  /** zvyšuje se při každé změně výkresu – spouští autosave */
  rev: number;

  tool: Tool;
  activeLayer: LayerId;
  rectKind: RectKind;
  lineKind: LineKind;
  dividerAxis: 'x' | 'y';

  view: View;
  viewport: { w: number; h: number };
  selection: string | null;
  selectedPin: string | null;
  highlight: string[];
  dialog: Dialog;

  snapGrid: boolean;
  snapPoints: boolean;
  ortho: boolean;
  /** krok úhlu při kreslení, když je ortho zapnuté (45° nebo 15°); ortho vypnuté = libovolný úhel */
  angleStep: 90 | 45 | 15;
  showDims: boolean;
  showCollisions: boolean;
  showModules: boolean;
  /** nově nakreslená stěna se spojí se stěnou, na kterou v jedné řadě navazuje */
  mergeWalls: boolean;
  /** tloušťka nově kreslené stěny (mm) */
  wallThickness: number;
  /** po prvním použití Apple Pencilu kreslí jen pero, prst posouvá plátno (odmítnutí dlaně) */
  penOnly: boolean;
  /** uživatel skryl krátké nápovědy k nástrojům */
  hideHints: boolean;

  load(d: Drawing): void;
  /** změna výkresu se záznamem do historie */
  commit(fn: (d: Drawing) => Drawing): void;
  /** začátek interakce (tažení) – uloží snímek pro undo jen jednou */
  begin(): void;
  /** průběžná změna během tažení (bez záznamu do historie) */
  live(fn: (d: Drawing) => Drawing): void;
  undo(): void;
  redo(): void;

  setTool(t: Tool): void;
  set<K extends keyof CanvasState>(k: K, v: CanvasState[K]): void;
  select(id: string | null): void;
  setView(v: View): void;
  zoomAt(screen: Vec, factor: number): void;
  fit(entities?: Entity[]): void;
  addPin(pin: Pin): void;
}

const HISTORY = 120;

export const useCanvas = create<CanvasState>((set, get) => ({
  drawing: emptyDrawing(),
  past: [],
  future: [],
  rev: 0,
  tool: 'select',
  activeLayer: 'new',
  rectKind: 'generic',
  lineKind: 'generic',
  dividerAxis: 'x',
  view: { x: -500, y: -500, scale: 0.25 },
  viewport: { w: 1000, h: 700 },
  selection: null,
  selectedPin: null,
  highlight: [],
  dialog: null,
  snapGrid: true,
  snapPoints: true,
  ortho: true,
  angleStep: 90,
  showDims: true,
  showCollisions: true,
  showModules: false,
  mergeWalls: true,
  wallThickness: 150,
  penOnly: false,
  hideHints: (() => {
    try {
      return localStorage.getItem('hideHints') === '1';
    } catch {
      return false;
    }
  })(),

  load: (d) => {
    set({ drawing: d, past: [], future: [], selection: null, selectedPin: null, highlight: [], dialog: null, rev: 0 });
    setTimeout(() => get().fit(), 0);
  },
  commit: (fn) => {
    const { drawing, past, rev } = get();
    const next = fn(drawing);
    if (next === drawing) return;
    set({ drawing: next, past: [...past.slice(-HISTORY), drawing], future: [], rev: rev + 1 });
  },
  begin: () => {
    const { drawing, past } = get();
    set({ past: [...past.slice(-HISTORY), drawing], future: [] });
  },
  live: (fn) => {
    const { drawing, rev } = get();
    const next = fn(drawing);
    if (next !== drawing) set({ drawing: next, rev: rev + 1 });
  },
  undo: () => {
    const { past, drawing, future, rev } = get();
    if (!past.length) return;
    set({ drawing: past[past.length - 1], past: past.slice(0, -1), future: [drawing, ...future], rev: rev + 1, selection: null });
  },
  redo: () => {
    const { past, drawing, future, rev } = get();
    if (!future.length) return;
    set({ drawing: future[0], future: future.slice(1), past: [...past, drawing], rev: rev + 1 });
  },

  setTool: (tool) => set({ tool, dialog: null }),
  set: (k, v) => {
    if (k === 'hideHints') {
      try {
        localStorage.setItem('hideHints', v ? '1' : '0');
      } catch {
        /* soukromý režim – jen do zavření */
      }
    }
    set({ [k]: v } as Partial<CanvasState>);
  },
  select: (id) => set({ selection: id, selectedPin: null }),
  setView: (view) => set({ view }),
  zoomAt: (screen, factor) => {
    const { view } = get();
    const scale = Math.min(20, Math.max(0.01, view.scale * factor));
    const wx = view.x + screen.x / view.scale;
    const wy = view.y + screen.y / view.scale;
    set({ view: { scale, x: wx - screen.x / scale, y: wy - screen.y / scale } });
  },
  fit: (entities) => {
    const { drawing, viewport } = get();
    const box = entitiesBox(entities ?? drawing.entities, drawing.pins.map((p) => p.at));
    if (!box) {
      set({ view: { x: -200, y: -200, scale: Math.min(viewport.w, viewport.h) / 4000 } });
      return;
    }
    // okraje: nahoře lišta nástrojů, dole zoom – kóty se kreslí vně obrysu
    const padX = 90;
    const padTop = 110;
    const padBottom = 90;
    const w = Math.max(400, box.maxX - box.minX);
    const h = Math.max(400, box.maxY - box.minY);
    const scale = Math.min((viewport.w - 2 * padX) / w, (viewport.h - padTop - padBottom) / h);
    const cx = (box.minX + box.maxX) / 2;
    const cy = (box.minY + box.maxY) / 2;
    set({ view: { scale, x: cx - viewport.w / 2 / scale, y: cy - (padTop + (viewport.h - padTop - padBottom) / 2) / scale } });
  },
  addPin: (pin) => get().commit((d) => ({ ...d, pins: [...d.pins, pin] })),
}));

/** Pomocníci pro úpravy výkresu */
export const updateEntity = (d: Drawing, id: string, fn: (e: Entity) => Entity): Drawing => ({
  ...d,
  entities: d.entities.map((e) => (e.id === id ? fn(e) : e)),
});
export const removeEntity = (d: Drawing, id: string): Drawing => ({ ...d, entities: d.entities.filter((e) => e.id !== id) });

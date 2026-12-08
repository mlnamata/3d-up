import type { Dim, Entity, RectEntity } from '../types';
import { useCanvas, updateEntity } from '../store/canvasStore';
import { setLineLength, setRectSize, divideLine, divideRect } from './constraints';
import { isDimensioned } from '../engines/checklist';
import { dist } from '../lib/geometry';

export type Anchor = 'start' | 'end';

/** Zapíše kótu do výkresu – geometrie se parametricky přizpůsobí. */
export function applyDimension(id: string, edge: 'w' | 'h' | undefined, value: number, anchor: Anchor, locked: boolean, source: Dim['source']) {
  const dim: Dim = { locked, source, at: Date.now() };
  const s = useCanvas.getState();
  s.commit((d) => {
    const e = d.entities.find((x) => x.id === id);
    if (!e) return d;
    if (e.type === 'line') return { ...d, entities: setLineLength(d.entities, id, value, anchor === 'start' ? 'a' : 'b', dim) };
    return updateEntity(d, id, (x) => {
      const r = x as RectEntity;
      return edge === 'h'
        ? { ...setRectSize(r, { h: value }, 'start', anchor), dimH: dim }
        : { ...setRectSize(r, { w: value }, anchor, 'start'), dimW: dim };
    });
  });
}

/** Aktuální rozměr cíle kóty (mm). */
export const currentSize = (e: Entity, edge?: 'w' | 'h') => (e.type === 'line' ? dist(e.a, e.b) : edge === 'h' ? e.h : e.w);

/** Další neokótovaný prvek (pro rychlé zaměřování „uložit a další“). */
export function nextUndimensioned(afterId?: string): { id: string; edge?: 'w' | 'h' } | null {
  const { drawing } = useCanvas.getState();
  const list = drawing.entities.filter((e) => drawing.layers[e.layer].visible && !drawing.layers[e.layer].locked);
  const start = afterId ? list.findIndex((e) => e.id === afterId) : -1;
  const ordered = [...list.slice(start + 1), ...list.slice(0, start + 1)];
  for (const e of ordered) {
    if (e.type === 'line' && !e.dim) return { id: e.id };
    if (e.type === 'rect' && !isDimensioned(e)) return { id: e.id, edge: e.dimW ? 'h' : 'w' };
  }
  return null;
}

export function divideEntity(id: string, n: number, axis: 'x' | 'y', mode: 'replace' | 'add') {
  useCanvas.getState().commit((d) => {
    const e = d.entities.find((x) => x.id === id);
    if (!e || n < 2) return d;
    if (e.type === 'line') {
      const parts = divideLine(e, n);
      const idx = d.entities.indexOf(e);
      return { ...d, entities: [...d.entities.slice(0, idx), ...parts, ...d.entities.slice(idx + 1)] };
    }
    return updateEntity(d, id, (x) => divideRect(x as RectEntity, n, axis, mode));
  });
}

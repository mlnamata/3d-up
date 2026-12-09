import type { Entity, RectEntity } from '../types';
import { rectEdges } from '../lib/geometry';
import { WALL_NAMES } from '../lib/subprojects';

const RECT_NAME: Record<RectEntity['kind'], string> = {
  generic: 'Obdélník',
  cabinet: 'Skříň',
  niche: 'Nika',
  wall: 'Stěna',
  opening: 'Otvor',
  obstacle: 'Překážka',
  room: 'Místnost',
};
const SIDE = ['horní', 'pravá', 'spodní', 'levá'];

/** Krátký lidský název prvku – „Stěna 3“, „Skříň“, „Okno“… (pořadí se počítá mezi prvky stejného druhu). */
export function entityName(e: Entity, all: Entity[]): string {
  if (e.label?.trim()) return e.label.trim();
  if (e.type === 'line') {
    const base = e.kind === 'wall' ? 'Stěna' : e.kind === 'beam' ? (e.beam?.role ? e.beam.role[0].toUpperCase() + e.beam.role.slice(1) : 'Trám') : 'Čára';
    const same = all.filter((x) => x.type === 'line' && x.kind === e.kind && !x.label?.trim());
    return same.length > 1 ? `${base} ${same.indexOf(e) + 1}` : base;
  }
  if (e.kind === 'opening') return e.opening?.type === 'door' ? 'Dveře' : 'Okno';
  return RECT_NAME[e.kind];
}

/** Název konkrétní hrany: u místnosti stěna A–D, u ostatních obdélníků strana. */
export function edgeName(e: Entity, edge: number, all: Entity[]): string {
  const n = entityName(e, all);
  if (e.type === 'line') return n;
  if (e.kind === 'room') return `Stěna ${WALL_NAMES[edge]} · ${n}`;
  return `${n} – ${SIDE[edge]} hrana`;
}

/** Úsečky prvku (čára = 1, obdélník = 4 hrany). */
export const entitySegments = (e: Entity) => (e.type === 'line' ? [[e.a, e.b] as [typeof e.a, typeof e.b]] : rectEdges(e));

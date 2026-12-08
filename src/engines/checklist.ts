import type { Drawing, Project, RectEntity } from '../types';
import type { ProductionResult } from '../types/production';
import { analyzeNiche } from './niche';
import { mm } from '../lib/format';

export interface CheckItem {
  id: string;
  level: 'error' | 'warn' | 'ok';
  title: string;
  detail?: string;
  /** entity k označení na plátně */
  entityIds?: string[];
  /** akce v UI */
  action?: 'substrate' | 'access' | 'niche' | 'dimension';
}

/**
 * Předodjezdová kontrola – spouští se před uzavřením zaměření.
 * Chyby (error) zabrání uzavření bez výslovného potvrzení.
 */
export function runChecklist(p: Project, drawing: Drawing, prod: ProductionResult): CheckItem[] {
  const out: CheckItem[] = [];
  const ents = drawing.entities;

  // 1) neokótované prvky
  const undimNew = ents.filter((e) => e.layer === 'new' && !isDimensioned(e));
  const undimOther = ents.filter((e) => e.layer !== 'new' && !isDimensioned(e));
  if (undimNew.length)
    out.push({ id: 'dim-new', level: 'error', title: `Neokótované prvky nové konstrukce: ${undimNew.length}`, detail: 'Klepni v režimu Kótovat na zvýrazněné čáry.', entityIds: undimNew.map((e) => e.id), action: 'dimension' });
  if (undimOther.length)
    out.push({ id: 'dim-other', level: 'warn', title: `Neokótované prvky stávajícího stavu / instalací: ${undimOther.length}`, entityIds: undimOther.map((e) => e.id), action: 'dimension' });
  if (!undimNew.length && !undimOther.length && ents.length) out.push({ id: 'dim-ok', level: 'ok', title: 'Všechny prvky jsou okótované' });
  if (!ents.length) out.push({ id: 'empty', level: 'error', title: 'Výkres je prázdný' });

  // 2) podklad pro kotvení
  if (!p.site.substrate)
    out.push({ id: 'substrate', level: 'error', title: 'Chybí typ zdiva / podkladu', detail: 'Bez něj nelze určit kotvení.', action: 'substrate' });
  else out.push({ id: 'substrate', level: 'ok', title: 'Podklad pro kotvení zadán' });

  // 3) průchodnost
  const labels: Record<string, string> = { stairs: 'schodiště', lift: 'výtah', door: 'dveře' };
  const unconfirmed = Object.entries(p.site.access).filter(([, v]) => v === null).map(([k]) => labels[k]);
  if (unconfirmed.length)
    out.push({ id: 'access', level: 'error', title: `Nepotvrzená průchodnost: ${unconfirmed.join(', ')}`, detail: 'Potvrď, že dílce projdou (nebo označ „netýká se“).', action: 'access' });
  else out.push({ id: 'access', level: 'ok', title: 'Průchodnost potvrzena' });

  // 4) největší dílec vs. nejužší průchod
  const W = p.site.accessWidth;
  const H = p.site.accessHeight;
  if (W && H && prod.parts.length && p.profession !== 'carpenter') {
    // deskový dílec projde, pokud jeho kratší strana je užší než průchod a delší strana projde úhlopříčně
    const diag = Math.hypot(W, H);
    const tooBig = prod.parts.filter((pt) => Math.min(pt.length, pt.width) > W || Math.max(pt.length, pt.width) > diag);
    if (tooBig.length)
      out.push({ id: 'fit', level: 'error', title: `${tooBig.length} dílců neprojde průchodem ${mm(W)} × ${mm(H)}`, detail: tooBig.slice(0, 4).map((t) => `${t.name} ${Math.round(t.length)}×${Math.round(t.width)}`).join(', '), entityIds: [...new Set(tooBig.map((t) => t.entityId))] });
    else out.push({ id: 'fit', level: 'ok', title: 'Největší dílec projde nejužším průchodem' });
  } else if (prod.parts.length && p.profession !== 'carpenter') out.push({ id: 'fit', level: 'warn', title: 'Nezadán rozměr nejužšího průchodu', action: 'access' });

  // 5) niky bez 3bodového měření
  const niches = ents.filter((e): e is RectEntity => e.type === 'rect' && e.kind === 'niche');
  const unmeasured = niches.filter((n) => !analyzeNiche(n.niche, 0, 0).complete);
  if (unmeasured.length)
    out.push({ id: 'niche', level: 'warn', title: `Niky bez měření ve 3 bodech: ${unmeasured.length}`, detail: 'Doporučeno kvůli křivosti stěn.', entityIds: unmeasured.map((n) => n.id), action: 'niche' });
  niches.forEach((n) => analyzeNiche(n.niche, 0, 0).warnings.forEach((w, i) => out.push({ id: `nw-${n.id}-${i}`, level: 'warn', title: w, entityIds: [n.id] })));

  // 6) kolize a varování výpočtu
  prod.collisions.forEach((c, i) => out.push({ id: `col-${i}`, level: 'error', title: c.message, entityIds: [c.entityId, c.withId] }));

  // 7) dokumentace
  if (!drawing.pins.length) out.push({ id: 'pins', level: 'warn', title: 'Žádné fotopiny ani poznámky', detail: 'Vyfoť rozvaděč, vodu, kritické rohy.' });
  else out.push({ id: 'pins', level: 'ok', title: `Fotodokumentace: ${drawing.pins.length} pinů` });

  return out;
}

export const isDimensioned = (e: Drawing['entities'][number]) =>
  e.type === 'line' ? !!e.dim : !!e.dimW && !!e.dimH;

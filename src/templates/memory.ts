import type { Entity, Profession } from '../types';
import { uid } from '../lib/id';
import type { TemplateValues } from './index';

/* Paměť šablon v zařízení (localStorage): poslední odpovědi u každé šablony,
 * četnost použití (nejpoužívanější šablony jdou nahoru) a vlastní šablony uživatele. */

const K_LAST = 'techta.tpl.last';
const K_USE = 'techta.tpl.use';
const K_MINE = 'techta.tpl.mine';
const K_PROF = 'techta.profession';

/** Profese, kterou člověk dělá – řadí šablony a příklady. */
export function myProfession(): Profession | null {
  return read<Profession | null>(K_PROF, null);
}
export function setMyProfession(p: Profession) {
  write(K_PROF, p);
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* plné úložiště nebo soukromý režim – paměť šablon není kritická */
  }
}

export function lastValues(templateId: string): TemplateValues | undefined {
  return read<Record<string, TemplateValues>>(K_LAST, {})[templateId];
}

/** Uloží odpovědi a zvýší četnost použití šablony. */
export function rememberUse(templateId: string, values: TemplateValues) {
  write(K_LAST, { ...read<Record<string, TemplateValues>>(K_LAST, {}), [templateId]: values });
  const use = read<Record<string, number>>(K_USE, {});
  write(K_USE, { ...use, [templateId]: (use[templateId] ?? 0) + 1 });
}

export function useCounts(): Record<string, number> {
  return read<Record<string, number>>(K_USE, {});
}

export interface MyTemplate {
  id: string;
  name: string;
  profession: Profession;
  createdAt: number;
  entities: Entity[];
}

export function myTemplates(): MyTemplate[] {
  return read<MyTemplate[]>(K_MINE, []);
}

export function saveMyTemplate(name: string, profession: Profession, entities: Entity[]): MyTemplate {
  const t: MyTemplate = { id: uid('mt_'), name, profession, createdAt: Date.now(), entities };
  write(K_MINE, [t, ...myTemplates()]);
  return t;
}

export function deleteMyTemplate(id: string) {
  write(K_MINE, myTemplates().filter((t) => t.id !== id));
}

/** Kopie entit s novými id – každé vložení vlastní šablony musí mít vlastní prvky. */
export function cloneEntities(entities: Entity[]): Entity[] {
  return entities.map((e) => ({ ...structuredClone(e), id: uid(e.type === 'line' ? 'l_' : 'r_') }));
}

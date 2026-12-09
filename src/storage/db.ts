import type { Project, ProjectMeta } from '../types';

/**
 * Lokální úložiště zakázek v IndexedDB (offline-first).
 * Dva object stores: `meta` (lehký seznam) a `projects` (celá zakázka vč. médií).
 * Fallback na paměť, pokud IndexedDB není k dispozici (např. privátní režim starého Safari).
 */

const DB_NAME = 'zamer-vyrob';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;
const memory = { meta: new Map<string, ProjectMeta>(), projects: new Map<string, Project>() };
let useMemory = typeof indexedDB === 'undefined';

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbPromise.catch(() => {
    useMemory = true;
  });
  return dbPromise;
}

function tx<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(stores, mode);
        const req = fn(t);
        t.oncomplete = () => resolve(req ? req.result : (undefined as T));
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error ?? new Error('Transakce přerušena'));
      }),
  );
}

export const toMeta = (p: Project): ProjectMeta => ({
  id: p.id,
  name: p.name,
  clientName: p.client.name,
  profession: p.profession,
  phase: p.phase,
  updatedAt: p.updatedAt,
  sync: p.sync,
  signed: !!p.signature,
  parentId: p.parent?.projectId,
  subprojectCount: p.subprojects?.length || undefined,
});

export async function listProjects(): Promise<ProjectMeta[]> {
  if (useMemory) return [...memory.meta.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  try {
    const all = await tx<ProjectMeta[]>(['meta'], 'readonly', (t) => t.objectStore('meta').getAll());
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    useMemory = true;
    return listProjects();
  }
}

export async function loadProject(id: string): Promise<Project | undefined> {
  if (useMemory) return structuredClone(memory.projects.get(id));
  return tx<Project | undefined>(['projects'], 'readonly', (t) => t.objectStore('projects').get(id));
}

export async function saveProject(p: Project): Promise<void> {
  if (useMemory) {
    memory.projects.set(p.id, structuredClone(p));
    memory.meta.set(p.id, toMeta(p));
    return;
  }
  await tx(['projects', 'meta'], 'readwrite', (t) => {
    t.objectStore('projects').put(p);
    t.objectStore('meta').put(toMeta(p));
  });
}

export async function deleteProject(id: string): Promise<void> {
  if (useMemory) {
    memory.projects.delete(id);
    memory.meta.delete(id);
    return;
  }
  await tx(['projects', 'meta'], 'readwrite', (t) => {
    t.objectStore('projects').delete(id);
    t.objectStore('meta').delete(id);
  });
}

/** Požádá prohlížeč o trvalé úložiště (iPadOS jinak může data po čase smazat). */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch {
    /* nepodporováno */
  }
  return false;
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    return e ? { usage: e.usage ?? 0, quota: e.quota ?? 0 } : null;
  } catch {
    return null;
  }
}

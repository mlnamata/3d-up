import { create } from 'zustand';
import type { Entity, Phase, Profession, Project, ProjectMeta } from '../types';
import { migrateProject, newProject } from '../data/defaults';
import { deleteProject, listProjects, loadProject, saveProject, toMeta } from '../storage/db';
import { getSyncAdapter } from '../storage/sync';
import { useCanvas } from './canvasStore';
import { uid } from '../lib/id';
import { toast } from './uiStore';

/**
 * Stav zakázek – seznam, otevřená zakázka (bez živého výkresu, ten drží `useCanvas`),
 * autosave do IndexedDB a synchronizace.
 */
interface ProjectState {
  list: ProjectMeta[];
  current: Project | null;
  saving: boolean;
  online: boolean;

  refresh(): Promise<void>;
  create(name: string, profession: Profession, entities?: Entity[]): Promise<void>;
  open(id: string): Promise<void>;
  close(): Promise<void>;
  remove(id: string): Promise<void>;
  duplicate(id: string): Promise<void>;
  importProject(p: Project): Promise<void>;
  patch(fn: (p: Project) => Project): void;
  setPhase(phase: Phase): void;
  /** aktuální zakázka včetně živého výkresu z plátna */
  snapshot(): Project | null;
  flush(): Promise<void>;
  sync(): Promise<void>;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

export const useProjects = create<ProjectState>((set, get) => ({
  list: [],
  current: null,
  saving: false,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,

  refresh: async () => set({ list: await listProjects() }),

  create: async (name, profession, entities) => {
    const p = newProject(name, profession);
    if (entities) p.drawing.entities = entities;
    await saveProject(p);
    await get().refresh();
    await get().open(p.id);
  },

  open: async (id) => {
    const raw = await loadProject(id);
    if (!raw) {
      toast('Zakázku se nepodařilo načíst.', 'bad');
      return;
    }
    const p = migrateProject(raw);
    set({ current: p });
    useCanvas.getState().load(p.drawing);
  },

  close: async () => {
    await get().flush();
    set({ current: null });
    await get().refresh();
  },

  remove: async (id) => {
    await deleteProject(id);
    if (get().current?.id === id) set({ current: null });
    await get().refresh();
  },

  duplicate: async (id) => {
    const raw = await loadProject(id);
    if (!raw) return;
    const now = Date.now();
    const copy: Project = {
      ...migrateProject(raw),
      id: uid('p_'),
      name: `${raw.name} (kopie)`,
      createdAt: now,
      updatedAt: now,
      signature: undefined,
      measurementClosedAt: undefined,
      sync: { status: 'local', dirty: true },
    };
    await saveProject(copy);
    await get().refresh();
  },

  importProject: async (p) => {
    const m = migrateProject({ ...p, sync: { status: 'local', dirty: true } });
    await saveProject(m);
    await get().refresh();
  },

  patch: (fn) => {
    const cur = get().current;
    if (!cur) return;
    set({ current: { ...fn(cur), updatedAt: Date.now(), sync: { ...cur.sync, dirty: true, status: cur.sync.status === 'syncing' ? 'syncing' : 'local' } } });
    scheduleSave();
  },

  setPhase: (phase) => get().patch((p) => ({ ...p, phase })),

  snapshot: () => {
    const cur = get().current;
    if (!cur) return null;
    return { ...cur, drawing: useCanvas.getState().drawing };
  },

  flush: async () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const snap = get().snapshot();
    if (!snap) return;
    set({ saving: true });
    try {
      await saveProject(snap);
      set((s) => ({ saving: false, list: s.list.some((m) => m.id === snap.id) ? s.list.map((m) => (m.id === snap.id ? toMeta(snap) : m)) : [toMeta(snap), ...s.list] }));
    } catch (e) {
      set({ saving: false });
      toast(`Uložení selhalo: ${(e as Error).message}. Uvolni místo v zařízení.`, 'bad');
    }
  },

  sync: async () => {
    const cur = get().current;
    if (!cur) return;
    await get().flush();
    set({ current: { ...cur, sync: { ...cur.sync, status: 'syncing' } } });
    const res = await getSyncAdapter().push(get().snapshot()!);
    const c2 = get().current;
    if (!c2) return;
    if (res.ok) {
      set({ current: { ...c2, sync: { status: 'synced', dirty: false, lastSyncedAt: res.at } } });
      toast('Zakázka synchronizována.', 'ok');
    } else {
      set({ current: { ...c2, sync: { ...c2.sync, status: 'error' } } });
      toast(res.error, 'warn');
    }
    await get().flush();
  },
}));

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void useProjects.getState().flush();
  }, 500);
}

// Každá změna výkresu na plátně označí zakázku jako neuloženou/nesynchronizovanou a naplánuje uložení.
useCanvas.subscribe((s, prev) => {
  if (s.rev !== prev.rev && s.rev > 0) {
    const cur = useProjects.getState().current;
    if (!cur) return;
    useProjects.setState({ current: { ...cur, updatedAt: Date.now(), sync: { ...cur.sync, dirty: true, status: cur.sync.status === 'syncing' ? 'syncing' : 'local' } } });
    scheduleSave();
  }
});

if (typeof window !== 'undefined') {
  const upd = () => {
    useProjects.setState({ online: navigator.onLine });
    // po návratu signálu automaticky odešleme neodeslané změny
    if (navigator.onLine && useProjects.getState().current?.sync.dirty) void useProjects.getState().sync();
  };
  window.addEventListener('online', upd);
  window.addEventListener('offline', upd);
  // uložit při přepnutí aplikace do pozadí (iPad)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void useProjects.getState().flush();
  });
}

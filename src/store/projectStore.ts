import { create } from 'zustand';
import type { Entity, LinkTarget, Phase, Profession, Project, ProjectMeta, ViewSide } from '../types';
import { SIDE_NAMES, mainSideOf, newView, refreshView } from '../lib/views';
import { applyLinkSize, childDrawing, frontSplits, linkSize, targetName } from '../lib/subprojects';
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
  /** otevřený další pohled (null = hlavní výkres) */
  viewId: string | null;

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
  /** vytvoří podprojekt navázaný na skříň nebo stěnu místnosti a otevře ho */
  createSubproject(target: LinkTarget, use: 'joiner' | 'builder', openIt?: boolean): Promise<void>;
  /** všechen nábytek (skříně) bez podprojektu → truhlářské podprojekty */
  createJoinerSubprojects(): Promise<number>;
  /** otevře nadřazený projekt (místnost) */
  openParent(): Promise<void>;
  /** přepne plátno na jiný 2D pohled (null = hlavní výkres) */
  switchView(id: string | null): void;
  addView(side: ViewSide): void;
  removeView(id: string): void;
  setMainSide(side: ViewSide): void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

export const useProjects = create<ProjectState>((set, get) => ({
  list: [],
  current: null,
  saving: false,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  viewId: null,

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
    set({ current: p, viewId: null });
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

  setPhase: (phase) => {
    // výroba a nabídka se počítají z hlavního výkresu
    if (phase >= 3 && get().viewId) get().switchView(null);
    get().patch((p) => ({ ...p, phase }));
  },

  snapshot: () => {
    const cur = get().current;
    if (!cur) return null;
    const vid = get().viewId;
    const live = useCanvas.getState().drawing;
    if (vid && cur.views?.some((v) => v.id === vid)) return { ...cur, views: cur.views.map((v) => (v.id === vid ? { ...v, drawing: live } : v)) };
    return { ...cur, drawing: live };
  },

  switchView: (id) => {
    const snap = get().snapshot();
    if (!snap) return;
    const side = mainSideOf(snap);
    const views = (snap.views ?? []).map((v) => (v.id === id ? refreshView(v, snap.drawing, side) : v));
    const target = views.find((v) => v.id === id);
    const next = { ...snap, views };
    set({ current: next, viewId: target ? target.id : null });
    useCanvas.getState().load(target ? target.drawing : next.drawing);
    get().patch((p) => p);
  },

  addView: (side) => {
    const snap = get().snapshot();
    if (!snap) return;
    const v = newView(side, snap.drawing, mainSideOf(snap));
    // co ukazuje hlavní výkres se od teď nemění samo
    set({ current: { ...snap, mainSide: mainSideOf(snap), views: [...(snap.views ?? []), v] } });
    get().switchView(v.id);
    const n = v.drawing.entities.length;
    toast(n ? `Pohled ${SIDE_NAMES[side].toLowerCase()}: ${n} ${n === 1 ? 'prvek převzat' : n < 5 ? 'prvky převzaty' : 'prvků převzato'} z hlavního výkresu.` : `Pohled ${SIDE_NAMES[side].toLowerCase()} – prázdný list, kresli.`, 'ok');
  },

  removeView: (id) => {
    if (get().viewId === id) get().switchView(null);
    get().patch((p) => ({ ...p, views: (p.views ?? []).filter((v) => v.id !== id) }));
  },

  setMainSide: (side) => {
    get().patch((p) => ({ ...p, mainSide: side }));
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
      if (snap.subprojects?.length) await syncSubprojects(snap);
      set((s) => ({ saving: false, list: s.list.some((m) => m.id === snap.id) ? s.list.map((m) => (m.id === snap.id ? toMeta(snap) : m)) : [toMeta(snap), ...s.list] }));
    } catch (e) {
      set({ saving: false });
      toast(`Uložení selhalo: ${(e as Error).message}. Uvolni místo v zařízení.`, 'bad');
    }
  },

  createSubproject: async (target, use, openIt = true) => {
    await get().flush();
    const parent = get().snapshot();
    if (!parent) return;
    const size = linkSize(parent.drawing, target);
    if (!size) return;
    const ent = parent.drawing.entities.find((e) => e.id === target.entityId);
    const source = target.kind === 'cabinet' && ent?.type === 'rect' ? ent.cabinet : undefined;
    const name = `${parent.name} – ${targetName(parent.drawing, target)}`;
    const child = newProject(name, use);
    child.client = { ...parent.client };
    child.site = structuredClone(parent.site);
    child.drawing = childDrawing(target, size, use, source, target.kind === 'cabinet' && ent?.type === 'rect' ? frontSplits(ent) : undefined);
    child.parent = { ...target, projectId: parent.id, projectName: parent.name };
    const updated: Project = { ...parent, subprojects: [...(parent.subprojects ?? []), { ...target, id: child.id, name, profession: use }], updatedAt: Date.now() };
    await saveProject(child);
    await saveProject(updated);
    set({ current: updated });
    await get().refresh();
    if (!openIt) return;
    await get().open(child.id);
    toast(`Podprojekt „${name}“ založen – rozměry ${Math.round(size.w)} × ${Math.round(size.h)} mm převzaty z místnosti.`, 'ok');
  },

  createJoinerSubprojects: async () => {
    if (get().viewId) get().switchView(null);
    const snap = get().snapshot();
    if (!snap) return 0;
    const linked = new Set((snap.subprojects ?? []).map((r) => r.entityId));
    const cabs = snap.drawing.entities.filter((e) => e.type === 'rect' && e.kind === 'cabinet' && e.cabinet && !linked.has(e.id));
    for (const c of cabs) await get().createSubproject({ entityId: c.id, kind: 'cabinet' }, 'joiner', false);
    return cabs.length;
  },

  openParent: async () => {
    const link = get().current?.parent;
    if (!link) return;
    await get().flush();
    if (!(await loadProject(link.projectId))) {
      toast('Nadřazený projekt už neexistuje.', 'bad');
      return;
    }
    await get().open(link.projectId);
    await get().refresh();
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

/**
 * Po uložení místnosti přenese rozměry do navázaných podprojektů (stěny, skříně).
 * Smazané podprojekty z místnosti vyřadí.
 */
async function syncSubprojects(parent: Project) {
  const keep = [];
  const changed: string[] = [];
  for (const ref of parent.subprojects ?? []) {
    const child = await loadProject(ref.id);
    if (!child) continue;
    keep.push({ ...ref, name: child.name });
    const size = linkSize(parent.drawing, ref);
    if (!size) continue; // prvek v místnosti byl smazán – podprojekt zůstane, jak je
    const r = applyLinkSize(child.drawing, size);
    const parentName = child.parent?.projectName !== parent.name;
    if (r.changed || parentName) {
      await saveProject({
        ...child,
        drawing: r.drawing,
        parent: child.parent ? { ...child.parent, projectName: parent.name } : child.parent,
        updatedAt: Date.now(),
        sync: { ...child.sync, dirty: true, status: 'local' },
      });
      if (r.changed) changed.push(child.name);
    }
  }
  const before = parent.subprojects ?? [];
  if (keep.length !== before.length || keep.some((k, i) => k.name !== before[i].name)) {
    const upd = { ...parent, subprojects: keep };
    await saveProject(upd);
    const cur = useProjects.getState().current;
    if (cur?.id === parent.id) useProjects.setState({ current: { ...cur, subprojects: keep } });
  }
  if (changed.length) toast(changed.length === 1 ? `Podprojekt „${changed[0]}“ upraven podle místnosti.` : `${changed.length} podprojekty upraveny podle místnosti.`, 'ok');
}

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

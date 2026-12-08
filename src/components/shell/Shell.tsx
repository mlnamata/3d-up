import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft, Sun, Moon, Cloud, CloudOff, RefreshCw, Check, Plus, Copy, Trash2, Upload, PenLine, Ruler, Factory, FileSignature,
  HardDrive, PanelRightClose, PanelRightOpen, AlertCircle, FolderOpen, Armchair, Home, BrickWall,
} from 'lucide-react';
import { useProjects } from '../../store/projectStore';
import { useUi } from '../../store/uiStore';
import { useCanvas } from '../../store/canvasStore';
import { PROFESSIONS, type Phase, type Profession, type Project } from '../../types';
import { Modal, Segmented, Field, Empty } from '../ui';
import { dateTime } from '../../lib/format';
import { TEMPLATES, placeEntities } from '../../templates';
import { Toolbar, CanvasBar, ZoomControls } from '../canvas/Toolbar';
import { CanvasView } from '../canvas/CanvasView';
import { CanvasDialogs } from '../panels/Dialogs';
import { Inspector } from '../panels/Inspector';
import { LayersPanel, LaserPanel, ChecklistPanel, useLaserAutoApply } from '../panels/SidePanels';
import { storageEstimate } from '../../storage/db';
import { toast } from '../../store/uiStore';

const PHASES: { id: Phase; name: string; hint: string; icon: React.ReactNode }[] = [
  { id: 1, name: 'Náčrt', hint: 'příprava', icon: <PenLine size={18} /> },
  { id: 2, name: 'Zaměření', hint: 'na stavbě', icon: <Ruler size={18} /> },
  { id: 3, name: 'Výroba', hint: 'přepočet', icon: <Factory size={18} /> },
  { id: 4, name: 'Klient', hint: 'cena, podpis, export', icon: <FileSignature size={18} /> },
];

/* ------------------------------------------------------------------ horní lišta */

export function SyncBadge() {
  const online = useProjects((s) => s.online);
  const p = useProjects((s) => s.current);
  const saving = useProjects((s) => s.saving);
  const sync = useProjects((s) => s.sync);
  if (!p) return null;
  const st = p.sync.status;
  const label = !online ? 'Offline · uloženo v zařízení' : st === 'syncing' ? 'Synchronizuji…' : st === 'error' ? 'Synchronizace selhala' : p.sync.dirty ? 'Uloženo lokálně' : 'Synchronizováno';
  return (
    <button className={`btn btn-sm glass hover:bg-white/25 ${!online || st === 'error' ? 'bg-black/25' : ''}`} onClick={() => online && sync()} title={p.sync.lastSyncedAt ? `Naposledy ${dateTime(p.sync.lastSyncedAt)}` : 'Zatím nesynchronizováno'}>
      {!online ? <CloudOff size={16} /> : st === 'syncing' || saving ? <RefreshCw size={16} className="animate-spin" /> : p.sync.dirty ? <Cloud size={16} /> : <Check size={16} />}
      <span className="hidden md:inline">{label}</span>
    </button>
  );
}

export function ThemeToggle() {
  const theme = useUi((s) => s.theme);
  const set = useUi((s) => s.setTheme);
  return (
    <button className="icon-btn" onClick={() => set(theme === 'dark' ? 'light' : 'dark')} aria-label={theme === 'dark' ? 'Světlý režim (na slunce)' : 'Tmavý režim'} title={theme === 'dark' ? 'Světlý režim – čitelnost na slunci' : 'Tmavý režim'}>
      {theme === 'dark' ? <Sun size={22} /> : <Moon size={22} />}
    </button>
  );
}

function TopBar({ project }: { project: Project }) {
  const close = useProjects((s) => s.close);
  const patch = useProjects((s) => s.patch);
  const setPhase = useProjects((s) => s.setPhase);
  const [editing, setEditing] = useState(false);
  return (
    <header className="brand-bar flex items-center gap-2 px-2 py-1.5 no-print" style={{ paddingTop: 'max(6px, env(safe-area-inset-top))' }}>
      <button className="icon-btn" onClick={close} aria-label="Zpět na zakázky" title="Zakázky">
        <ChevronLeft size={26} />
      </button>
      <div className="min-w-0 max-w-[220px]">
        {editing ? (
          <input autoFocus className="field min-h-[40px] text-ink" defaultValue={project.name} onBlur={(e) => { patch((p) => ({ ...p, name: e.target.value || p.name })); setEditing(false); }} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
        ) : (
          <button className="text-left w-full" onClick={() => setEditing(true)} title="Přejmenovat">
            <div className="font-bold truncate leading-tight">{project.name}</div>
            <div className="text-xs text-white/75 truncate">{project.client.name || 'bez klienta'}</div>
          </button>
        )}
      </div>
      <nav aria-label="Fáze zakázky" className="flex-1 flex justify-center">
        <ol className="flex items-center gap-1 rounded-xl bg-black/15 p-1">
          {PHASES.map((ph) => {
            const active = project.phase === ph.id;
            return (
              <li key={ph.id}>
                <button onClick={() => setPhase(ph.id)} aria-current={active ? 'step' : undefined} className={`flex items-center gap-2 rounded-lg px-3 min-h-[44px] font-semibold text-[14px] transition-colors ${active ? 'bg-white text-[rgb(var(--brand-a))] shadow' : 'text-white/85 hover:bg-white/10'}`}>
                  <span className={`flex items-center justify-center w-6 h-6 rounded-full text-[12px] font-bold ${active ? 'btn-brand' : 'border border-white/50'}`}>{ph.id}</span>
                  <span className="hidden lg:inline">{ph.name}</span>
                  <span className="lg:hidden">{active ? ph.name : ''}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <Segmented size="sm" variant="glass" label="Profese" value={project.profession} options={PROFESSIONS.map((p) => ({ value: p.id, label: p.name }))} onChange={(v) => patch((p) => ({ ...p, profession: v }))} />
      <SyncBadge />
      <ThemeToggle />
    </header>
  );
}

/* ------------------------------------------------------------------ pracovní plocha */

function DrawingWorkspace({ project }: { project: Project }) {
  useLaserAutoApply();
  const phase = project.phase;
  type Tab = 'props' | 'layers' | 'check' | 'laser';
  const [tab, setTab] = useState<Tab>(phase === 2 ? 'check' : 'props');
  const [open, setOpen] = useState(true);
  useEffect(() => setTab(phase === 2 ? 'check' : 'props'), [phase]);
  const selection = useCanvas((s) => s.selection ?? s.selectedPin);
  useEffect(() => {
    if (selection) {
      setTab('props');
      setOpen(true);
    }
  }, [selection]);
  const tabs: { value: Tab; label: string }[] = [
    { value: 'props', label: 'Vlastnosti' },
    { value: 'layers', label: 'Vrstvy' },
    ...(phase === 2 ? [{ value: 'check' as Tab, label: 'Kontrola' }, { value: 'laser' as Tab, label: 'Dálkoměr' }] : []),
  ];
  return (
    <div className="flex flex-1 min-h-0">
      <Toolbar phase={phase} />
      <div className="relative flex-1 min-w-0 overflow-hidden">
        <CanvasView />
        <CanvasBar profession={project.profession} />
        <ZoomControls besidePanelToggle />
        <button className="absolute bottom-3 right-3 float icon-btn no-print" onClick={() => setOpen(!open)} aria-label={open ? 'Skrýt panel' : 'Zobrazit panel'} title={open ? 'Skrýt panel' : 'Zobrazit panel'}>
          {open ? <PanelRightClose size={22} /> : <PanelRightOpen size={22} />}
        </button>
      </div>
      {open && (
        <aside className="w-[340px] xl:w-[380px] shrink-0 border-l border-line bg-panel flex flex-col min-h-0 no-print">
          <div className="p-2.5">
            <Segmented size="sm" label="Panel" value={tab} options={tabs} onChange={setTab} />
          </div>
          <div className="flex-1 overflow-y-auto">
            {tab === 'props' && <Inspector />}
            {tab === 'layers' && <LayersPanel />}
            {tab === 'check' && <ChecklistPanel />}
            {tab === 'laser' && <LaserPanel />}
          </div>
        </aside>
      )}
      <CanvasDialogs />
    </div>
  );
}

export function ProjectScreen({ project, children }: { project: Project; children?: React.ReactNode }) {
  return (
    <div className="h-full flex flex-col">
      <TopBar project={project} />
      {project.phase <= 2 ? <DrawingWorkspace project={project} /> : children}
    </div>
  );
}

/* ------------------------------------------------------------------ seznam zakázek */

export function HomeScreen() {
  const list = useProjects((s) => s.list);
  const open = useProjects((s) => s.open);
  const remove = useProjects((s) => s.remove);
  const duplicate = useProjects((s) => s.duplicate);
  const importProject = useProjects((s) => s.importProject);
  const online = useProjects((s) => s.online);
  const [creating, setCreating] = useState<{ profession?: Profession; template?: string } | null>(null);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void storageEstimate().then(setUsage);
  }, [list.length]);

  const onImport = async (f?: File) => {
    if (!f) return;
    try {
      const p = JSON.parse(await f.text()) as Project;
      if (!p.id || !p.drawing) throw new Error('Neplatný soubor');
      await importProject(p);
      toast(`Zakázka „${p.name}“ importována.`, 'ok');
    } catch (e) {
      toast(`Import selhal: ${(e as Error).message}`, 'bad');
    }
  };

  return (
    <div className="h-full flex flex-col">
      <header className="brand-bar flex items-center gap-3 px-4 py-2" style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}>
        <img src="/icon.svg" alt="" className="w-9 h-9 rounded-lg shadow" />
        <div className="flex-1">
          <h1 className="text-xl font-extrabold leading-tight">Zaměř & Vyrob</h1>
          <p className="text-xs text-white/80">Náčrt · zaměření · výroba · klient</p>
        </div>
        <span className="chip glass">
          {online ? <Cloud size={14} /> : <CloudOff size={14} />} {online ? 'Online' : 'Offline – vše se ukládá do zařízení'}
        </span>
        <ThemeToggle />
      </header>
      <main className="flex-1 overflow-y-auto">
        <div className="max-w-[1100px] mx-auto p-4">
          <section className="relative overflow-hidden rounded-2xl brand-bar px-6 py-7 mb-5 text-center">
            <h2 className="text-[28px] font-extrabold leading-tight">Co dnes zaměříme?</h2>
            <p className="text-white/85 mt-1">Začni prázdným plátnem nebo parametrickou šablonou – rozměry doladíš na stavbě.</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button className="btn bg-white text-[rgb(var(--brand-a))] border-white hover:bg-white/90" onClick={() => setCreating({})}>
                <Plus size={20} /> Nová zakázka
              </button>
              <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => onImport(e.target.files?.[0])} />
              <button className="btn glass hover:bg-white/25" onClick={() => fileRef.current?.click()}>
                <Upload size={18} /> Import zálohy
              </button>
            </div>
          </section>
          <div className="flex gap-3 overflow-x-auto pb-2 mb-5 -mx-1 px-1" aria-label="Rychlý start ze šablony">
            {TEMPLATES.map((t) => {
              const prof = PROFESSIONS.find((p) => p.id === t.profession);
              return (
                <button key={t.id} className="group flex flex-col items-center gap-2 shrink-0 w-[104px] text-center" onClick={() => setCreating({ profession: t.profession, template: t.id })}>
                  <span className={`flex items-center justify-center w-16 h-16 rounded-full text-white shadow-md transition-transform group-hover:scale-105 group-active:scale-95 ${TPL_TONE[t.profession]}`}>
                    {TPL_ICON[t.profession]}
                  </span>
                  <span className="text-[13px] font-semibold leading-tight">{t.name}</span>
                  <span className="text-[11px] text-mute -mt-1.5">{prof?.name}</span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <h2 className="text-lg font-bold flex-1">Zakázky</h2>
          </div>
          {!list.length ? (
            <Empty icon={<FolderOpen size={44} />} title="Zatím žádné zakázky" text="Založ první zakázku – můžeš začít z prázdného plátna nebo z parametrické šablony (skříň, kuchyň, pergola, krov, SDK příčka)." action={<button className="btn btn-primary" onClick={() => setCreating({})}><Plus size={20} /> Nová zakázka</button>} />
          ) : (
            <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {list.map((m) => (
                <li key={m.id} className="card flex flex-col overflow-hidden transition-shadow hover:shadow-xl">
                  <button className="text-left p-4 flex-1" onClick={() => open(m.id)}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`w-2.5 h-2.5 rounded-full ${TPL_TONE[m.profession]}`} aria-hidden />
                      <span className="chip">{PROFESSIONS.find((p) => p.id === m.profession)?.name}</span>
                      <span className="chip">Fáze {m.phase}: {PHASES[m.phase - 1].name}</span>
                      {m.signed && <span className="chip text-ok border-ok/60">Podepsáno</span>}
                    </div>
                    <div className="font-bold text-lg leading-snug">{m.name}</div>
                    <div className="text-sm text-mute">{m.clientName || 'bez klienta'}</div>
                    <div className="text-xs text-mute mt-2 flex items-center gap-1.5">
                      {m.sync.dirty ? <HardDrive size={13} /> : <Check size={13} className="text-ok" />}
                      {m.sync.dirty ? 'jen v zařízení' : 'synchronizováno'} · {dateTime(m.updatedAt)}
                    </div>
                  </button>
                  <div className="flex border-t border-line/70">
                    <button className="flex-1 btn btn-ghost btn-sm rounded-none" onClick={() => duplicate(m.id)}>
                      <Copy size={16} /> Kopie
                    </button>
                    <button className="flex-1 btn btn-ghost btn-sm rounded-none text-bad" onClick={() => confirm(`Smazat zakázku „${m.name}“? Tuto akci nelze vrátit.`) && remove(m.id)}>
                      <Trash2 size={16} /> Smazat
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {usage && usage.quota > 0 && (
            <p className="text-xs text-mute mt-6 flex items-center gap-1.5">
              <HardDrive size={14} /> Lokální úložiště: {(usage.usage / 1e6).toFixed(1)} MB z {(usage.quota / 1e6).toFixed(0)} MB
            </p>
          )}
        </div>
      </main>
      {creating && <NewProjectDialog initial={creating} onClose={() => setCreating(null)} />}
    </div>
  );
}

const TPL_TONE: Record<Profession, string> = {
  // dub, smrk, cihla – barvy materiálů jednotlivých profesí
  joiner: 'bg-gradient-to-br from-[#e3a54a] to-[#b0631c]',
  carpenter: 'bg-gradient-to-br from-[#4caf6a] to-[#1f6b3a]',
  builder: 'bg-gradient-to-br from-[#e0705a] to-[#a33a2a]',
};
const TPL_ICON: Record<Profession, React.ReactNode> = {
  joiner: <Armchair size={28} />,
  carpenter: <Home size={28} />,
  builder: <BrickWall size={28} />,
};

function NewProjectDialog({ initial, onClose }: { initial: { profession?: Profession; template?: string }; onClose: () => void }) {
  const create = useProjects((s) => s.create);
  const [name, setName] = useState('');
  const [prof, setProf] = useState<Profession>(initial.profession ?? 'joiner');
  const [tpl, setTpl] = useState<string>(initial.template ?? '');
  const templates = TEMPLATES.filter((t) => t.profession === prof);
  const go = async () => {
    const t = TEMPLATES.find((x) => x.id === tpl);
    const ents = t ? placeEntities(t.build(Object.fromEntries(t.params.map((p) => [p.key, p.value]))), { x: 0, y: 0 }) : undefined;
    await create(name.trim() || (t ? t.name : 'Nová zakázka'), prof, ents);
    onClose();
  };
  return (
    <Modal title="Nová zakázka" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Zrušit</button><button className="btn btn-brand" onClick={go}>Založit zakázku</button></>}>
      <div className="space-y-4">
        <Field label="Název zakázky">
          <input className="field" data-autofocus value={name} onChange={(e) => setName(e.target.value)} placeholder="např. Novákovi – vestavěná skříň" onKeyDown={(e) => e.key === 'Enter' && go()} />
        </Field>
        <div>
          <span className="label">Profese</span>
          <Segmented value={prof} options={PROFESSIONS.map((p) => ({ value: p.id, label: p.name }))} onChange={(v) => { setProf(v); setTpl(''); }} label="Profese" />
        </div>
        <div>
          <span className="label">Začít z šablony</span>
          <div className="grid grid-cols-1 gap-1.5">
            <button className={`text-left rounded-lg border-2 px-3 py-2.5 ${tpl === '' ? 'border-accent bg-accent/10' : 'border-line'}`} onClick={() => setTpl('')}>
              <div className="font-bold">Prázdné plátno</div>
              <div className="text-xs text-mute">Nakreslím od nuly</div>
            </button>
            {templates.map((t) => (
              <button key={t.id} className={`text-left rounded-lg border-2 px-3 py-2.5 ${tpl === t.id ? 'border-accent bg-accent/10' : 'border-line'}`} onClick={() => setTpl(t.id)}>
                <div className="font-bold">{t.name}</div>
                <div className="text-xs text-mute">{t.description}</div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ notifikace */

export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  const dismiss = useUi((s) => s.dismiss);
  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] flex flex-col gap-2 items-center pointer-events-none no-print" role="status" aria-live="polite">
      {toasts.map((t) => (
        <button key={t.id} onClick={() => dismiss(t.id)} className={`pointer-events-auto max-w-[560px] rounded-xl px-4 py-3 shadow-2xl font-semibold text-[15px] flex items-center gap-2 border ${t.tone === 'bad' ? 'bg-bad text-white border-bad' : t.tone === 'warn' ? 'bg-warn text-black border-warn' : t.tone === 'ok' ? 'bg-ink text-bg border-ok' : 'bg-ink text-bg border-ink'}`}>
          {t.tone === 'bad' || t.tone === 'warn' ? <AlertCircle size={18} /> : t.tone === 'ok' ? <Check size={18} className="text-ok" /> : null}
          {t.text}
        </button>
      ))}
    </div>
  );
}

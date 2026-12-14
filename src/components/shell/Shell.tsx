import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft, Sun, Moon, Cloud, CloudOff, RefreshCw, Check, Plus, Copy, Trash2, Upload, PenLine, Ruler, Factory, FileSignature,
  HardDrive, PanelRightClose, PanelRightOpen, AlertCircle, FolderOpen,
} from 'lucide-react';
import { useProjects } from '../../store/projectStore';
import { useUi } from '../../store/uiStore';
import { useCanvas } from '../../store/canvasStore';
import { PROFESSIONS, type LineKind, type Phase, type Profession, type Project, type RectKind } from '../../types';
import { Modal, Segmented, Field, Empty } from '../ui';
import { dateTime } from '../../lib/format';
import { TEMPLATES, placeEntities } from '../../templates';
import { myProfession, rememberUse, setMyProfession } from '../../templates/memory';
import { TemplateWizard, type WizardResult } from '../templates/TemplateWizard';
import { Toolbar, CanvasBar, ZoomControls } from '../canvas/Toolbar';
import { CanvasView } from '../canvas/CanvasView';
import { EmptyCanvas } from '../canvas/EmptyCanvas';
import { CanvasDialogs } from '../panels/Dialogs';
import { Inspector } from '../panels/Inspector';
import { LayersPanel, LaserPanel, ChecklistPanel, useLaserAutoApply } from '../panels/SidePanels';
import { storageEstimate } from '../../storage/db';
import { ProductMark, Wordmark } from '../brand/Wordmark';
import { toast } from '../../store/uiStore';
import { ParentBanner } from '../panels/SubprojectPanel';
import { ViewTabs } from '../canvas/ViewTabs';
import { LOW_BATTERY, checkDue, updateAvailable, useDevices } from '../../store/deviceStore';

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
      <span className="hidden lg:inline">{label}</span>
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
      <span className="hidden xl:inline-flex h-[15px] text-[#F2F2F2] mr-1" aria-hidden>
        <Wordmark className="h-full w-auto" />
      </span>
      <div className="min-w-0 max-w-[150px] lg:max-w-[220px] xl:border-l xl:border-[#2C2C2C] xl:pl-3">
        {editing ? (
          <input autoFocus className="field min-h-[40px] text-ink" defaultValue={project.name} onBlur={(e) => { patch((p) => ({ ...p, name: e.target.value || p.name })); setEditing(false); }} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
        ) : (
          <button className="text-left w-full" onClick={() => setEditing(true)} title="Přejmenovat">
            <div className="font-bold truncate leading-tight">{project.name}</div>
            <div className="text-xs text-[#A3A3A3] truncate">{project.client.name || 'bez klienta'}</div>
          </button>
        )}
      </div>
      <nav aria-label="Fáze zakázky" className="flex-1 flex justify-center">
        <ol className="flex items-stretch gap-1">
          {PHASES.map((ph) => {
            const active = project.phase === ph.id;
            return (
              <li key={ph.id}>
                <button onClick={() => setPhase(ph.id)} aria-current={active ? 'step' : undefined} className={`flex items-center gap-2 px-2 lg:px-3 min-h-[44px] font-bold text-[14px] border-b-2 transition-colors ${active ? 'text-white border-[#CC1A1D]' : 'text-[#A3A3A3] border-transparent hover:text-white'}`}>
                  <span className={`t-head text-[13px] tracking-[0.1em] hidden lg:inline ${active ? 'text-[#FF3B3E]' : ''}`}>0{ph.id}</span>
                  <span>{ph.name}</span>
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

const PROFESSION_DEFAULTS: Record<Project['profession'], { line: LineKind; rect: RectKind }> = {
  builder: { line: 'wall', rect: 'wall' },
  joiner: { line: 'generic', rect: 'cabinet' },
  carpenter: { line: 'beam', rect: 'generic' },
};

function DrawingWorkspace({ project }: { project: Project }) {
  useLaserAutoApply();
  const phase = project.phase;
  // výchozí typ čáry a obdélníku podle profese (stavař kreslí stěny, truhlář skříně, tesař trámy)
  useEffect(() => {
    const s = useCanvas.getState();
    const d = PROFESSION_DEFAULTS[project.profession];
    s.set('lineKind', d.line);
    s.set('rectKind', d.rect);
  }, [project.profession, project.id]);
  type Tab = 'props' | 'layers' | 'check' | 'laser';
  const [tab, setTab] = useState<Tab>(phase === 2 ? 'check' : 'props');
  // na výšku (úzké plátno) je panel ve výchozím stavu skrytý – otevře se výběrem prvku
  const [open, setOpen] = useState(() => typeof window === 'undefined' || window.innerWidth >= 1000);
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
    ...(phase === 2 ? [{ value: 'check' as Tab, label: 'Kontrola' }, { value: 'laser' as Tab, label: 'Přístroj' }] : []),
  ];
  return (
    <div className="flex flex-1 min-h-0">
      <Toolbar phase={phase} />
      <div className="flex-1 min-w-0 flex flex-col">
        <ViewTabs />
        <div className="relative flex-1 min-h-0 overflow-hidden">
          <CanvasView />
          {phase === 1 && <EmptyCanvas profession={project.profession} />}
          <CanvasBar profession={project.profession} />
          <ZoomControls besidePanelToggle />
          <button className="absolute bottom-3 right-3 float icon-btn no-print" onClick={() => setOpen(!open)} aria-label={open ? 'Skrýt panel' : 'Zobrazit panel'} title={open ? 'Skrýt panel' : 'Zobrazit panel'}>
            {open ? <PanelRightClose size={22} /> : <PanelRightOpen size={22} />}
          </button>
        </div>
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
      <ParentBanner />
      {project.phase <= 2 ? <DrawingWorkspace project={project} /> : children}
    </div>
  );
}

/* ------------------------------------------------------------------ seznam zakázek */

function DevicesButton() {
  const setOpen = useDevices((s) => s.setOpen);
  const count = useDevices((s) => s.devices.length);
  const connected = useDevices((s) => s.connectedId !== null);
  const attention = useDevices((s) => s.devices.some((d) => checkDue(d) || updateAvailable(d) || (d.battery !== undefined && d.battery <= LOW_BATTERY)));
  return (
    <button className="btn btn-sm glass hover:bg-white/10 relative" onClick={() => setOpen('')}>
      <Ruler size={16} /> Zařízení{count ? ` (${count})` : ''}
      {connected && <span className="w-2 h-2 rounded-full bg-[#3BD16F]" aria-label="přístroj připojen" />}
      {attention && <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#FF3B3E]" aria-label="vyžaduje pozornost" />}
    </button>
  );
}

/** Podprojekty hned pod svou místností; ostatní podle data úpravy. */
function groupByParent<T extends { id: string; parentId?: string }>(list: T[]): T[] {
  const ids = new Set(list.map((m) => m.id));
  const top = list.filter((m) => !m.parentId || !ids.has(m.parentId));
  const seen = new Set<string>();
  const walk = (m: T): T[] => {
    if (seen.has(m.id)) return [];
    seen.add(m.id);
    return [m, ...list.filter((c) => c.parentId === m.id).flatMap(walk)];
  };
  const out = top.flatMap(walk);
  // cyklus v datech (nemělo by nastat) – nic nesmí zmizet ze seznamu
  return [...out, ...list.filter((m) => !seen.has(m.id))];
}

export function HomeScreen() {
  const list = useProjects((s) => s.list);
  const open = useProjects((s) => s.open);
  const remove = useProjects((s) => s.remove);
  const duplicate = useProjects((s) => s.duplicate);
  const importProject = useProjects((s) => s.importProject);
  const online = useProjects((s) => s.online);
  const [creating, setCreating] = useState<NewProjectInit | null>(null);
  const [intent, setIntent] = useState('');
  const [prof, setProf] = useState<Profession>(() => myProfession() ?? 'joiner');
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
  const chooseProf = (p: Profession) => {
    setProf(p);
    setMyProfession(p);
  };
  const quick = [...TEMPLATES].sort((a, b) => Number(b.profession === prof) - Number(a.profession === prof));

  return (
    <div className="h-full flex flex-col">
      <header className="brand-bar flex items-center gap-3 px-4 py-2" style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}>
        <ProductMark size={20} />
        <span className="flex-1" />
        <DevicesButton />
        <span className="chip glass">
          {online ? <Cloud size={14} /> : <CloudOff size={14} />} {online ? 'Online' : 'Offline – ukládá se do zařízení'}
        </span>
        <ThemeToggle />
      </header>
      <main className="flex-1 overflow-y-auto">
        {/* hero ve stylu Techta – vždy tmavý s červenou linkou */}
        <section className="bg-[#0A0A0A] text-[#F2F2F2] border-b-4 border-[#CC1A1D]">
          <div className="max-w-[1100px] mx-auto px-4 py-8 md:py-10">
            <p className="eyebrow text-[#FF3B3E]">Náčrt · zaměření · výroba · klient</p>
            <h1 className="t-head text-[34px] md:text-[48px] leading-[1.05] mt-2 mb-3">Zaměř, spočítej, vyrob.</h1>
            <p className="text-[#D6D6D6] max-w-[56ch] text-[17px]">Napiš, co děláš – šablona se přizpůsobí: zeptá se jen na to podstatné a rozměry si vezme z tvého popisu.</p>
            <form
              className="mt-5 flex flex-col sm:flex-row gap-2 max-w-[720px]"
              onSubmit={(e) => {
                e.preventDefault();
                setCreating({ query: intent, profession: prof });
              }}
            >
              <label className="sr-only" htmlFor="home-intent">Co chceš dělat?</label>
              <input
                id="home-intent"
                className="field flex-1 bg-[#161616] border-[#3A3A3A] text-[#F2F2F2] placeholder:text-[#777] text-[17px]"
                value={intent}
                onChange={(e) => setIntent(e.target.value)}
                placeholder="Co chceš dělat? např. „šatní skříň do niky 240 × 260“"
                autoComplete="off"
              />
              <button type="submit" className="btn btn-brand">
                <Plus size={20} /> Nová zakázka
              </button>
            </form>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <span className="text-[13px] text-[#A3A3A3] font-bold uppercase tracking-[0.08em]">Dělám</span>
              <Segmented size="sm" variant="glass" label="Moje profese" value={prof} options={PROFESSIONS.map((p) => ({ value: p.id, label: p.name }))} onChange={chooseProf} />
              <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => onImport(e.target.files?.[0])} />
              <button className="btn btn-sm glass hover:bg-white/10 ml-auto" onClick={() => fileRef.current?.click()}>
                <Upload size={16} /> Import zálohy
              </button>
            </div>
          </div>
        </section>

        <div className="max-w-[1100px] mx-auto p-4">
          <p className="eyebrow mt-4">Rychlý start</p>
          <h2 className="t-head text-[26px] mb-3">Šablony, které se přizpůsobí</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-[2px] bg-line border border-line mb-8">
            {quick.map((t) => (
              <button key={t.id} className="bg-panel text-left p-4 hover:bg-raised flex flex-col" onClick={() => setCreating({ template: t.id, profession: t.profession })}>
                <span className={`chip self-start mb-2 ${t.profession === prof ? 'bg-accent text-white border-accent' : 'text-mute'}`}>{PROFESSIONS.find((p) => p.id === t.profession)?.name}</span>
                <span className="font-bold text-[16px] leading-snug">{t.name}</span>
                <span className="text-[13px] text-mute mt-1 flex-1">{t.presets.map((p) => p.name).join(' · ')}</span>
                <span className="mt-3 self-start font-bold text-[14px] border-b-2 border-accent">Začít</span>
              </button>
            ))}
            <button className="bg-panel text-left p-4 hover:bg-raised flex flex-col" onClick={() => setCreating({ profession: prof })}>
              <span className="chip self-start mb-2 text-mute">Vlastní</span>
              <span className="font-bold text-[16px] leading-snug">Prázdné plátno nebo moje šablona</span>
              <span className="text-[13px] text-mute mt-1 flex-1">Nakresli od nuly, nebo použij šablonu uloženou z vlastního výkresu.</span>
              <span className="mt-3 self-start font-bold text-[14px] border-b-2 border-accent">Začít</span>
            </button>
          </div>

          <div className="flex items-end gap-2 mb-3">
            <div className="flex-1">
              <p className="eyebrow">Zakázky</p>
              <h2 className="t-head text-[26px]">Rozpracované</h2>
            </div>
          </div>
          {!list.length ? (
            <Empty icon={<FolderOpen size={44} />} title="Zatím žádné zakázky" text="Napiš nahoře, co chceš dělat, nebo vyber šablonu – zakázka se uloží do zařízení a funguje i bez signálu." />
          ) : (
            <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-[2px] bg-line border border-line">
              {groupByParent(list).map((m) => (
                <li key={m.id} className={`bg-panel flex flex-col ${m.parentId && list.some((x) => x.id === m.parentId) ? 'border-l-4 border-accent' : ''}`}>
                  <button className="text-left p-4 flex-1 hover:bg-raised" onClick={() => open(m.id)}>
                    <div className="flex items-center gap-1.5 mb-2 flex-wrap">
                      <span className="chip">{PROFESSIONS.find((p) => p.id === m.profession)?.name}</span>
                      <span className="chip">0{m.phase} {PHASES[m.phase - 1].name}</span>
                      {m.signed && <span className="chip text-ok border-ok/60">Podepsáno</span>}
                      {m.parentId && <span className="chip text-accent border-accent/50">Podprojekt</span>}
                      {!!m.subprojectCount && <span className="chip">{m.subprojectCount} {m.subprojectCount === 1 ? 'podprojekt' : m.subprojectCount < 5 ? 'podprojekty' : 'podprojektů'}</span>}
                    </div>
                    <div className="font-bold text-lg leading-snug">{m.name}</div>
                    <div className="text-sm text-mute">{m.clientName || 'bez klienta'}</div>
                    <div className="text-xs text-mute mt-2 flex items-center gap-1.5">
                      {m.sync.dirty ? <HardDrive size={13} /> : <Check size={13} className="text-ok" />}
                      {m.sync.dirty ? 'jen v zařízení' : 'synchronizováno'} · {dateTime(m.updatedAt)}
                    </div>
                  </button>
                  <div className="flex border-t border-line">
                    <button className="flex-1 btn btn-ghost btn-sm" onClick={() => duplicate(m.id)}>
                      <Copy size={16} /> Kopie
                    </button>
                    <button className="flex-1 btn btn-ghost btn-sm text-bad" onClick={() => confirm(`Smazat zakázku „${m.name}“? Tuto akci nelze vrátit.`) && remove(m.id)}>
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
          <p className="text-xs text-mute mt-2 mb-6">Techta Plan · Techta – vyvíjíme a vyrábíme v Česku · info@techta.cz</p>
        </div>
      </main>
      {creating && <NewProjectDialog initial={creating} onClose={() => setCreating(null)} />}
    </div>
  );
}

interface NewProjectInit {
  profession?: Profession;
  template?: string;
  query?: string;
}

function NewProjectDialog({ initial, onClose }: { initial: NewProjectInit; onClose: () => void }) {
  const create = useProjects((s) => s.create);
  const [name, setName] = useState('');
  const [result, setResult] = useState<WizardResult | null>(null);
  const prof = initial.profession ?? myProfession() ?? 'joiner';
  const go = async () => {
    if (!result) return;
    const isTpl = result.source.kind !== 'blank';
    if (result.source.kind === 'tpl' && result.values) rememberUse(result.source.id, result.values);
    const ents = isTpl ? placeEntities(result.entities, { x: 0, y: 0 }) : undefined;
    await create(name.trim() || result.name || 'Nová zakázka', isTpl ? result.profession : prof, ents);
    onClose();
  };
  return (
    <Modal
      title="Nová zakázka"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>Zrušit</button>
          <button className="btn btn-brand" onClick={go} disabled={!result}>
            Založit zakázku
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Název zakázky (nepovinné)">
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder={result?.name ? `${result.name} – doplň klienta` : 'např. Novákovi – vestavěná skříň'} />
        </Field>
        <TemplateWizard profession={prof} allowBlank onResult={setResult} autoFocus initialQuery={initial.query} initialTemplate={initial.template} />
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

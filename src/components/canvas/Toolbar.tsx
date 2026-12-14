import { toast } from '../../store/uiStore';
import { useUnit } from '../../store/unitStore';
import type { ReactNode } from 'react';
import {
  MousePointer2,
  Slash,
  Square,
  SeparatorVertical,
  Eraser,
  Ruler,
  MapPin,
  Hand,
  Undo2,
  Redo2,
  LayoutTemplate,
  Grid3x3,
  Magnet,
  Move3d,
  Tags,
  DoorOpen,
  Layers3,
  ZoomIn,
  ZoomOut,
  Maximize,
  SeparatorHorizontal,
  Combine,
  Armchair,
  X,
  CircleHelp,
} from 'lucide-react';
import { useCanvas, type Tool } from '../../store/canvasStore';
import type { LineKind, Phase, Profession, RectKind } from '../../types';
import { Segmented } from '../ui';

const TOOLS: { id: Tool; label: string; key: string; icon: ReactNode; phases: Phase[] }[] = [
  { id: 'select', label: 'Výběr', key: 'V', icon: <MousePointer2 size={22} />, phases: [1, 2] },
  { id: 'line', label: 'Čára', key: 'L', icon: <Slash size={22} />, phases: [1, 2] },
  { id: 'rect', label: 'Obdélník', key: 'R', icon: <Square size={22} />, phases: [1, 2] },
  { id: 'divider', label: 'Příčka', key: 'P', icon: <SeparatorVertical size={22} />, phases: [1, 2] },
  { id: 'dimension', label: 'Kótovat', key: 'K', icon: <Ruler size={22} />, phases: [1, 2] },
  { id: 'pin', label: 'Fotopin', key: 'F', icon: <MapPin size={22} />, phases: [1, 2] },
  { id: 'eraser', label: 'Guma', key: 'E', icon: <Eraser size={22} />, phases: [1, 2] },
  { id: 'pan', label: 'Posun', key: 'H', icon: <Hand size={22} />, phases: [1, 2] },
];

export function Toolbar({ phase }: { phase: Phase }) {
  const tool = useCanvas((s) => s.tool);
  const setTool = useCanvas((s) => s.setTool);
  const undo = useCanvas((s) => s.undo);
  const redo = useCanvas((s) => s.redo);
  const canUndo = useCanvas((s) => s.past.length > 0);
  const canRedo = useCanvas((s) => s.future.length > 0);
  const set = useCanvas((s) => s.set);

  // ve fázi zaměření je kótování první volbou
  const tools = phase === 2 ? [TOOLS[4], TOOLS[5], TOOLS[0], ...TOOLS.filter((t) => ![4, 5, 0].includes(TOOLS.indexOf(t)))] : TOOLS;

  return (
    <nav aria-label="Nástroje" className="flex flex-col gap-0.5 px-1.5 py-2 bg-panel border-r border-line w-[80px] shrink-0 overflow-y-auto no-print">
      {tools.map((t) => {
        const on = tool === t.id;
        const hint = t.id === 'dimension' && phase === 2 && !on;
        return (
          <button
            key={t.id}
            aria-pressed={on}
            title={`${t.label} (${t.key})`}
            onClick={() => setTool(t.id)}
            className={`group flex flex-col items-center justify-center gap-0.5 min-h-[54px] text-[11px] font-bold transition-colors ${on ? 'text-ink' : 'text-mute hover:text-ink'}`}
          >
            <span
              className={`flex items-center justify-center w-11 h-8 rounded-lg transition-colors ${
                on ? 'bg-accent text-white' : hint ? 'ring-2 ring-accent' : 'group-hover:bg-raised group-active:bg-raised'
              }`}
            >
              {t.icon}
            </span>
            {t.label}
          </button>
        );
      })}
      <div className="h-px bg-line mx-2 my-1" />
      <div className="grid grid-cols-2">
        <button className="icon-btn !min-w-0 w-full text-ink" onClick={undo} disabled={!canUndo} title="Zpět (⌘Z)" aria-label="Zpět">
          <Undo2 size={21} />
        </button>
        <button className="icon-btn !min-w-0 w-full text-ink" onClick={redo} disabled={!canRedo} title="Znovu (⇧⌘Z)" aria-label="Znovu">
          <Redo2 size={21} />
        </button>
      </div>
      <div className="h-px bg-line mx-2 my-1" />
      <UnitButton />
      <button
        className="group flex flex-col items-center justify-center gap-0.5 rounded-xl min-h-[54px] text-[11px] font-semibold text-mute hover:text-ink"
        onClick={() => set('dialog', { kind: 'objects' })}
        title="Dveře, okna, kuchyň, koupelna, nábytek"
      >
        <span className="flex items-center justify-center w-11 h-8 rounded-lg border border-line text-ink">
          <Armchair size={20} />
        </span>
        Objekty
      </button>
      <button
        className="group flex flex-col items-center justify-center gap-0.5 rounded-xl min-h-[54px] text-[11px] font-semibold text-mute hover:text-ink"
        onClick={() => set('dialog', { kind: 'templates' })}
        title="Knihovna šablon"
      >
        <span className="flex items-center justify-center w-11 h-8 rounded-lg btn-brand">
          <LayoutTemplate size={20} />
        </span>
        Šablony
      </button>
    </nav>
  );
}

/** Jedním klepnutím přepne jednotky kót a zadávání: mm → cm → m. */
function UnitButton() {
  const unit = useUnit((s) => s.unit);
  const cycle = useUnit((s) => s.cycle);
  return (
    <button
      className="flex flex-col items-center justify-center gap-0.5 rounded-xl min-h-[50px] text-[11px] font-semibold text-mute hover:text-ink active:bg-raised"
      onClick={() => {
        cycle();
        toast(`Rozměry v ${useUnit.getState().unit === 'mm' ? 'milimetrech' : useUnit.getState().unit === 'cm' ? 'centimetrech' : 'metrech'}.`, 'ok');
      }}
      title="Jednotky rozměrů (mm / cm / m)"
      aria-label={`Jednotky: ${unit}. Klepnutím přepneš.`}
    >
      <span className="flex items-center justify-center w-11 h-7 rounded-lg border border-line text-ink text-[15px] font-bold">{unit}</span>
      Jednotky
    </button>
  );
}

const RECT_KINDS: Record<Profession, { value: RectKind; label: string }[]> = {
  joiner: [
    { value: 'cabinet', label: 'Skříň' },
    { value: 'niche', label: 'Nika' },
    { value: 'obstacle', label: 'Překážka' },
    { value: 'generic', label: 'Obecný' },
  ],
  carpenter: [
    { value: 'generic', label: 'Obecný' },
    { value: 'obstacle', label: 'Překážka' },
  ],
  builder: [
    { value: 'wall', label: 'Stěna / plocha' },
    { value: 'opening', label: 'Otvor' },
    { value: 'obstacle', label: 'Překážka' },
    { value: 'generic', label: 'Obecný' },
  ],
};

const LINE_KINDS: Record<Profession, { value: LineKind; label: string }[]> = {
  joiner: [
    { value: 'generic', label: 'Obecná' },
    { value: 'wall', label: 'Stěna' },
  ],
  carpenter: [
    { value: 'beam', label: 'Trám / prvek krovu' },
    { value: 'generic', label: 'Obecná' },
    { value: 'wall', label: 'Zeď' },
  ],
  builder: [
    { value: 'wall', label: 'Stěna' },
    { value: 'generic', label: 'Obecná' },
  ],
};

const THICK = [100, 150, 200, 300, 450];

/** Tloušťka kreslené stěny – rychlá volba (příčka 10 cm … obvodová 45 cm). */
function WallThickness() {
  const t = useCanvas((s) => s.wallThickness);
  return (
    <div className="flex items-center gap-1 ml-1.5 pl-1.5 border-l border-line" role="group" aria-label="Tloušťka stěny">
      <span className="text-[12px] font-semibold text-mute px-1 hidden lg:inline">Tloušťka</span>
      {THICK.map((v) => (
        <button key={v} className="chip tnum" aria-pressed={t === v} onClick={() => useCanvas.getState().set('wallThickness', v)} title={`Stěna ${v} mm`}>
          {v / 10}
        </button>
      ))}
      <span className="text-[12px] text-mute">cm</span>
    </div>
  );
}

/** Přepínač: stěny a příčky v jedné řadě se spojí do jedné dlouhé. */
function MergeToggle() {
  const on = useCanvas((s) => s.mergeWalls);
  return (
    <button className="chip ml-1" aria-pressed={on} onClick={() => useCanvas.getState().set('mergeWalls', !on)} title="Stěny a příčky v jedné řadě spojit do jedné">
      <Combine size={16} /> Spojovat v řadě
    </button>
  );
}

const BAR_BTN = 'icon-btn flex-col gap-0.5 !min-w-[54px] px-1.5 py-1 text-[10px] font-bold leading-none';

/** Krátká nápověda k právě zvolenému nástroji. */
const TOOL_HINTS: Record<Tool, string> = {
  select: 'Klepni na prvek = výběr · táhni = posun · dvojklep = rozdělit na díly',
  line: 'Táhni první čáru, pak jen klepej na další body · klep na začátek obrys uzavře · klep na poslední bod kreslení ukončí',
  rect: 'Táhni z rohu do rohu · rozměr pak zadáš nástrojem Kótovat',
  divider: 'Klepni do obdélníku, kam má přijít příčka nebo police',
  dimension: 'Klepni na čáru nebo hranu a zadej rozměr · uvnitř niky → měření ve 3 bodech',
  pin: 'Klepni, kam chceš přidat fotku, hlasovku nebo poznámku',
  eraser: 'Klepni na úsek čáry – smaže se jen po nejbližší spoj · tažením mažeš víc',
  pan: 'Táhni plátno · dvěma prsty posun a zoom funguje vždy',
};

function ToolHint({ tool }: { tool: Tool }) {
  const hidden = useCanvas((s) => s.hideHints);
  const empty = useCanvas((s) => s.drawing.entities.length === 0);
  // na prázdném plátně radí karta „Co budeš kreslit?“
  if (hidden || !TOOL_HINTS[tool] || (empty && tool === 'select')) return null;
  return (
    <div className="float pl-3 pr-1 py-1 text-[13px] text-mute flex items-center gap-1 max-w-[520px]">
      <span className="min-w-0">{TOOL_HINTS[tool]}</span>
      <button className="icon-btn !min-w-[36px] !min-h-[36px] shrink-0" onClick={() => useCanvas.getState().set('hideHints', true)} aria-label="Skrýt nápovědy" title="Skrýt nápovědy (zapneš je v nabídce Nápověda)">
        <X size={16} />
      </button>
    </div>
  );
}

/** Kontextová lišta nahoře na plátně – volby nástroje + přepínače přichytávání a zobrazení. */
export function CanvasBar({ profession }: { profession: Profession }) {
  const s = useCanvas();
  const toggle = (k: 'snapGrid' | 'snapPoints' | 'ortho' | 'showDims' | 'showCollisions' | 'showModules', short: string, label: string, icon: ReactNode) => (
    <button key={k} className={BAR_BTN} aria-pressed={s[k]} onClick={() => s.set(k, !s[k])} title={label} aria-label={label}>
      {icon}
      <span>{short}</span>
    </button>
  );
  return (
    <div className="absolute top-3 left-3 right-3 flex items-start justify-between gap-2 pointer-events-none no-print">
      <div className="flex flex-col items-start gap-2 min-w-0 flex-1">
      <div className="pointer-events-auto flex items-center gap-2 flex-wrap min-w-0">
        {s.tool === 'rect' && (
          <div className="float p-1 flex items-center">
            <Segmented size="sm" label="Typ obdélníku" value={s.rectKind} options={RECT_KINDS[profession]} onChange={(v) => s.set('rectKind', v)} />
            {s.rectKind === 'wall' && <MergeToggle />}
          </div>
        )}
        {s.tool === 'line' && (
          <div className="float p-1 flex items-center flex-wrap gap-y-1">
            <Segmented size="sm" label="Typ čáry" value={s.lineKind} options={LINE_KINDS[profession]} onChange={(v) => s.set('lineKind', v)} />
            {s.lineKind === 'wall' && <WallThickness />}
            {s.lineKind !== 'beam' && <MergeToggle />}
          </div>
        )}
        {s.tool === 'divider' && (
          <div className="float p-1">
            <Segmented
              size="sm"
              label="Směr příčky"
              value={s.dividerAxis}
              options={[
                { value: 'x', label: <span className="inline-flex items-center gap-1"><SeparatorVertical size={16} />Svislá</span> },
                { value: 'y', label: <span className="inline-flex items-center gap-1"><SeparatorHorizontal size={16} />Vodorovná (police)</span> },
              ]}
              onChange={(v) => s.set('dividerAxis', v)}
            />
          </div>
        )}
      </div>
      <div className="pointer-events-auto">
        <ToolHint tool={s.tool} />
      </div>
      </div>
      <div className="pointer-events-auto float p-1 flex flex-col items-stretch gap-0.5 shrink-0" role="toolbar" aria-label="Přichytávání a zobrazení">
        {toggle('snapGrid', 'Mřížka', 'Přichytit k mřížce (G)', <Grid3x3 size={19} />)}
        {toggle('snapPoints', 'Magnet', 'Přichytit k bodům a hranám', <Magnet size={19} />)}
        <button
          className={`${BAR_BTN} tnum`}
          aria-pressed={s.ortho}
          onClick={() => {
            // 90° (jen pravé úhly) → 45° → 15° → volně → 90°
            if (s.ortho && s.angleStep === 90) s.set('angleStep', 45);
            else if (s.ortho && s.angleStep === 45) s.set('angleStep', 15);
            else if (s.ortho) s.set('ortho', false);
            else {
              s.set('ortho', true);
              s.set('angleStep', 90);
            }
          }}
          title="Úhel při kreslení: jen pravé úhly, po 45°, po 15°, nebo libovolný (O)"
          aria-label={`Úhel při kreslení: ${s.ortho ? `po ${s.angleStep}°` : 'libovolný'}`}
        >
          <Move3d size={19} />
          <span>{s.ortho ? `Úhel ${s.angleStep}°` : 'Úhel volně'}</span>
        </button>
        <div className="h-px bg-line my-0.5" />
        {toggle('showDims', 'Kóty', 'Zobrazit kóty', <Tags size={19} />)}
        {profession === 'joiner' && toggle('showCollisions', 'Kolize', 'Kontrola kolizí otevírání', <DoorOpen size={19} />)}
        {profession === 'builder' && toggle('showModules', 'Moduly', 'Rozvržení modulů (desky, zdivo, obklad)', <Layers3 size={19} />)}
      </div>
    </div>
  );
}

/** Zoom vpravo dole jako v grafických editorech: posuvník (logaritmicky) + měřítko + celý výkres. */
export function ZoomControls({ besidePanelToggle = false }: { besidePanelToggle?: boolean }) {
  const s = useCanvas();
  const c = { x: s.viewport.w / 2, y: s.viewport.h / 2 };
  const lg = Math.log10(s.view.scale);
  return (
    <div className={`absolute bottom-3 ${besidePanelToggle ? 'right-[68px]' : 'right-3'} float flex items-center gap-1 p-1 pl-2 no-print`}>
      <button className="icon-btn min-w-[40px] min-h-[40px]" onClick={() => s.zoomAt(c, 1 / 1.3)} aria-label="Oddálit" title="Oddálit">
        <ZoomOut size={18} />
      </button>
      <input
        type="range"
        className="zoom-range w-28 hidden md:block"
        min={-2}
        max={0.7}
        step={0.01}
        value={Math.min(0.7, Math.max(-2, lg))}
        onChange={(e) => s.zoomAt(c, Math.pow(10, Number(e.target.value)) / s.view.scale)}
        aria-label="Přiblížení"
      />
      <button className="icon-btn min-w-[40px] min-h-[40px]" onClick={() => s.zoomAt(c, 1.3)} aria-label="Přiblížit" title="Přiblížit">
        <ZoomIn size={18} />
      </button>
      <span className="text-xs font-semibold tnum min-w-[52px] text-center text-ink" title="Měřítko obrazovky">
        1:{Math.max(1, Math.round(3.78 / s.view.scale))}
      </span>
      <button className="icon-btn min-w-[40px] min-h-[40px]" onClick={() => s.fit()} aria-label="Celý výkres" title="Celý výkres (0)">
        <Maximize size={18} />
      </button>
      <div className="w-px h-7 bg-line mx-0.5" />
      <button className="icon-btn min-w-[40px] min-h-[40px]" onClick={() => s.set('dialog', { kind: 'help' })} aria-label="Nápověda" title="Nápověda – gesta a první kroky">
        <CircleHelp size={19} />
      </button>
    </div>
  );
}

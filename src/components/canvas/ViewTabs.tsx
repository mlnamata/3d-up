import { useState } from 'react';
import { X, Eye } from 'lucide-react';
import { useProjects } from '../../store/projectStore';
import { useCanvas } from '../../store/canvasStore';
import { SIDES, SIDE_NAMES, mainSideOf } from '../../lib/views';
import type { ViewSide } from '../../types';

/** Malá ikonka strany – krychle s vyznačenou plochou, ze které se díváme. */
function SideIcon({ side }: { side: ViewSide }) {
  const face: Record<ViewSide, string> = {
    front: 'M3 7h9v9H3z',
    back: 'M7 3h9v9H7z',
    left: 'M3 7l4-4v9l-4 4z',
    right: 'M12 7l4-4v9l-4 4z',
    top: 'M3 7l4-4h9l-4 4z',
  };
  return (
    <svg width="18" height="18" viewBox="0 0 19 19" aria-hidden className="shrink-0">
      <path d="M3 7h9v9H3zM3 7l4-4h9v9l-4 4M12 7l4-4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" opacity="0.55" />
      <path d={face[side]} fill="currentColor" opacity="0.85" />
    </svg>
  );
}

/** Lišta pohledů nad plátnem: hlavní výkres + další pohledy (zepředu, z boku, shora…). */
export function ViewTabs() {
  const project = useProjects((s) => s.current);
  const viewId = useProjects((s) => s.viewId);
  const [menu, setMenu] = useState<null | 'main'>(null);
  const live = useCanvas((s) => s.drawing);
  if (!project) return null;
  const { switchView, addView, removeView, setMainSide } = useProjects.getState();
  const mainSide = mainSideOf(project, viewId ? undefined : live);
  const views = project.views ?? [];
  const tab = (active: boolean) =>
    `h-9 px-3 rounded-lg flex items-center gap-1.5 text-[14px] font-semibold whitespace-nowrap ${active ? 'bg-ink text-bg' : 'text-mute hover:text-ink hover:bg-raised'}`;
  return (
    <div className="relative flex items-center gap-1 px-2 h-12 border-b border-line bg-panel no-print overflow-x-auto" role="tablist" aria-label="Pohledy">
      <span className="text-[11px] font-bold uppercase tracking-wider text-mute px-1.5 hidden md:inline">Pohled</span>
      <button role="tab" aria-selected={!viewId} className={tab(!viewId)} onClick={() => (viewId ? switchView(null) : setMenu(menu === 'main' ? null : 'main'))} title="Hlavní výkres – z něj se počítá výroba a nabídka">
        <SideIcon side={mainSide} /> Hlavní · {SIDE_NAMES[mainSide].toLowerCase()}
      </button>
      {SIDES.filter((sd) => sd !== mainSide).map((sd) => {
        const v = views.find((x) => x.side === sd);
        const active = !!v && viewId === v.id;
        return (
          <span key={sd} className="flex items-center">
            {/* pohled se vytvoří při prvním otevření a pokaždé se přegeneruje z hlavního výkresu */}
            <button role="tab" aria-selected={active} className={tab(active)} onClick={() => (v ? switchView(v.id) : addView(sd))}>
              <SideIcon side={sd} /> {SIDE_NAMES[sd]}
            </button>
            {active && v && (
              <button
                className="icon-btn w-8 h-8 min-h-0 text-mute"
                aria-label={`Vymazat kresbu v pohledu ${v.name}`}
                title="Vymazat vlastní kresbu v pohledu"
                onClick={() => {
                  if (confirm(`Vymazat vlastní kresbu v pohledu „${v.name}“? Průměty z hlavního výkresu zůstanou.`)) removeView(v.id);
                }}
              >
                <X size={16} />
              </button>
            )}
          </span>
        );
      })}
      {menu && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setMenu(null)} />
          <div className="absolute left-2 top-12 z-40 float p-1.5 min-w-[260px]" role="menu">
            <p className="px-2.5 pt-1.5 pb-2 text-sm text-mute flex items-center gap-1.5">
              <Eye size={15} />
              Co ukazuje hlavní výkres? Ostatní pohledy se z něj vygenerují.
            </p>
            {SIDES.map((s) => (
              <button
                key={s}
                role="menuitem"
                className={`w-full flex items-center gap-2 px-2.5 h-11 rounded-lg text-left font-semibold hover:bg-raised ${s === mainSide ? 'text-accent' : ''}`}
                onClick={() => {
                  setMenu(null);
                  setMainSide(s);
                }}
              >
                <SideIcon side={s} /> {SIDE_NAMES[s]}
                {s === 'top' && <span className="text-sm font-normal text-mute">· půdorys</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

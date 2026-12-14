import { useEffect, useState, type ReactNode } from 'react';
import { Armchair, BrickWall, Box, CircleHelp, LayoutTemplate, Slash, SquareDashed, X } from 'lucide-react';
import { useCanvas } from '../../store/canvasStore';
import { useProjects } from '../../store/projectStore';
import type { Profession } from '../../types';

type Action = { icon: ReactNode; title: string; text: string; run: () => void; primary?: boolean };

const st = () => useCanvas.getState();
const drawWalls = () => {
  const s = st();
  s.setTool('line');
  s.set('lineKind', 'wall');
  s.set('ortho', true);
  s.set('angleStep', 90);
};
const drawRect = (kind: 'cabinet' | 'niche' | 'wall') => {
  st().setTool('rect');
  st().set('rectKind', kind);
};
const objects = () => st().set('dialog', { kind: 'objects' });
const templates = () => st().set('dialog', { kind: 'templates' });

function actions(p: Profession): Action[] {
  if (p === 'builder')
    return [
      { icon: <BrickWall size={22} />, title: 'Nakreslit stěny domu', text: 'Táhni první stěnu, pak klepej na rohy', run: drawWalls, primary: true },
      { icon: <Armchair size={22} />, title: 'Dveře, okna, nábytek', text: 'Vložit z knihovny objektů', run: objects },
      { icon: <SquareDashed size={22} />, title: 'Příčka nebo obklad', text: 'Plocha stěny v pohledu zepředu', run: () => drawRect('wall') },
      { icon: <LayoutTemplate size={22} />, title: 'Ze šablony', text: 'SDK příčka, zdivo, obklad…', run: templates },
    ];
  if (p === 'carpenter')
    return [
      {
        icon: <Slash size={22} />,
        title: 'Nakreslit trámy',
        text: 'Čára typu trám, rozměr pak zakótuješ',
        run: () => {
          st().setTool('line');
          st().set('lineKind', 'beam');
        },
        primary: true,
      },
      { icon: <LayoutTemplate size={22} />, title: 'Ze šablony', text: 'Pergola, krov, terasa…', run: templates },
    ];
  return [
    { icon: <Box size={22} />, title: 'Nakreslit skříň', text: 'Táhni z rohu do rohu', run: () => drawRect('cabinet'), primary: true },
    { icon: <SquareDashed size={22} />, title: 'Zaměřit niku', text: 'Prostor, do kterého skříň přijde', run: () => drawRect('niche') },
    { icon: <Armchair size={22} />, title: 'Kuchyň, koupelna, nábytek', text: 'Vložit z knihovny objektů', run: objects },
    { icon: <LayoutTemplate size={22} />, title: 'Ze šablony', text: 'Skříň, knihovna, kuchyňská linka…', run: templates },
  ];
}

/** Prázdné plátno: rychlý start podle profese místo prázdné mřížky. */
export function EmptyCanvas({ profession }: { profession: Profession }) {
  const empty = useCanvas((s) => s.drawing.entities.length === 0 && s.drawing.pins.length === 0);
  const projectId = useProjects((s) => s.current?.id);
  const viewId = useProjects((s) => s.viewId);
  // vybral si nástroj sám v liště → karta nesmí překážet kreslení
  const toolChosen = useCanvas((s) => s.tool !== 'select');
  const [hidden, setHidden] = useState(false);
  useEffect(() => setHidden(false), [projectId]);
  if (!empty || hidden || viewId || toolChosen) return null;
  const go = (a: Action) => {
    a.run();
    setHidden(true);
  };
  return (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none p-6 no-print">
      <div className="pointer-events-auto float w-full max-w-[520px] p-5">
        <div className="flex items-start gap-2 mb-1">
          <h2 className="flex-1 text-xl font-black italic">Co budeš kreslit?</h2>
          <button className="icon-btn !min-w-[40px] !min-h-[40px] -mt-1 -mr-1" onClick={() => setHidden(true)} aria-label="Zavřít a kreslit volně">
            <X size={18} />
          </button>
        </div>
        <p className="text-sm text-mute mb-4">Vyber, čím začít – nástroj se nastaví sám. Kdykoli můžeš kreslit i volně nástroji vlevo.</p>
        <div className="grid grid-cols-2 gap-2">
          {actions(profession).map((a) => (
            <button
              key={a.title}
              className={`text-left rounded-xl border p-3 min-h-[88px] flex flex-col gap-1.5 transition-colors active:scale-[0.98] ${a.primary ? 'border-accent bg-accent/10 hover:bg-accent/15' : 'border-line hover:bg-raised'}`}
              onClick={() => go(a)}
            >
              <span className={a.primary ? 'text-accent' : 'text-ink'}>{a.icon}</span>
              <span className="font-semibold leading-tight">{a.title}</span>
              <span className="text-[13px] text-mute leading-snug">{a.text}</span>
            </button>
          ))}
        </div>
        <div className="mt-4 pt-3 border-t border-line flex items-center gap-2 text-[13px] text-mute">
          <span className="flex-1">1 prst kreslí · 2 prsty posun a zoom · podržení prstu vybírá</span>
          <button className="btn btn-sm btn-ghost" onClick={() => st().set('dialog', { kind: 'help' })}>
            <CircleHelp size={16} /> Nápověda
          </button>
        </div>
      </div>
    </div>
  );
}

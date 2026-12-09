import { ArrowUpRight, Hammer, Layers, Sofa } from 'lucide-react';
import type { Entity, LinkTarget, RectEntity, SubprojectRef } from '../../types';
import { useCanvas, updateEntity } from '../../store/canvasStore';
import { useProjects } from '../../store/projectStore';
import { DEFAULT_ROOM_HEIGHT, WALL_NAMES, linkSize } from '../../lib/subprojects';
import { rectEdges } from '../../lib/geometry';
import { len } from '../../store/unitStore';
import { NumField, Section } from '../ui';

const NO_SUBS: SubprojectRef[] = [];
const same = (r: SubprojectRef, t: LinkTarget) => r.entityId === t.entityId && r.kind === t.kind && (r.edge ?? -1) === (t.edge ?? -1);

/** Tlačítka podprojektu pro jeden cíl (skříň / stěnu): otevřít existující, nebo založit nový. */
function LinkButtons({ target, uses }: { target: LinkTarget; uses: ('joiner' | 'builder')[] }) {
  const subs = useProjects((s) => s.current?.subprojects ?? NO_SUBS);
  const { createSubproject, open, flush } = useProjects.getState();
  const existing = subs.filter((r) => same(r, target));
  return (
    <div className="flex flex-wrap gap-1.5">
      {existing.map((r) => (
        <button
          key={r.id}
          className="btn btn-sm btn-primary"
          onClick={async () => {
            await flush();
            await open(r.id);
          }}
        >
          <ArrowUpRight size={16} /> {r.name.split(' – ').slice(1).join(' – ') || r.name}
        </button>
      ))}
      {uses.map((u) => (
        <button key={u} className="btn btn-sm" onClick={() => void createSubproject(target, u)}>
          {u === 'joiner' ? <Sofa size={16} /> : <Hammer size={16} />}
          {u === 'joiner' ? (target.kind === 'cabinet' ? 'Rozkreslit skříň' : 'Skříň na stěnu') : 'Příčka / obklad'}
        </button>
      ))}
    </div>
  );
}

/** Místnost: výška a stěny A–D s délkami a podprojekty. */
export function RoomPanel({ r }: { r: RectEntity }) {
  const drawing = useCanvas((s) => s.drawing);
  const edges = rectEdges(r);
  const setHeight = (v: number) => useCanvas.getState().commit((d) => updateEntity(d, r.id, (x) => ({ ...(x as RectEntity), room: { height: v } })));
  return (
    <Section title="Místnost">
      <div className="space-y-3">
        <NumField length label="Výška místnosti" value={r.room?.height ?? DEFAULT_ROOM_HEIGHT} min={1000} onChange={setHeight} hint="Převezmou ji stěny a skříně v podprojektech." />
        <p className="text-sm text-mute">Stěny se počítají po směru hodinových ručiček od horní: A nahoře, B vpravo, C dole, D vlevo. Když změníš rozměry místnosti, navázané podprojekty se samy upraví.</p>
        <ul className="divide-y divide-line">
          {edges.map(([a, b], i) => {
            const target: LinkTarget = { entityId: r.id, kind: 'wall', edge: i as 0 | 1 | 2 | 3 };
            const size = linkSize(drawing, target);
            return (
              <li key={i} className="py-2 space-y-1.5">
                <div className="flex items-baseline gap-2">
                  <span className="chip w-9 justify-center">{WALL_NAMES[i]}</span>
                  <span className="font-semibold tnum">{len(Math.hypot(b.x - a.x, b.y - a.y), true)}</span>
                  <span className="text-sm text-mute tnum">× {len(size?.h ?? 0, true)}</span>
                </div>
                <LinkButtons target={target} uses={['joiner', 'builder']} />
              </li>
            );
          })}
        </ul>
      </div>
    </Section>
  );
}

/** Podprojekt pro skříň nebo stěnu nakreslenou čarou. */
export function LinkPanel({ e }: { e: Entity }) {
  const target: LinkTarget | null =
    e.type === 'rect' && e.kind === 'cabinet' ? { entityId: e.id, kind: 'cabinet' } : e.type === 'line' && e.kind === 'wall' ? { entityId: e.id, kind: 'wall' } : null;
  if (!target) return null;
  return (
    <Section title="Podprojekt">
      <p className="text-sm text-mute mb-2">
        {target.kind === 'cabinet'
          ? 'Rozkresli skříň jako samostatnou zakázku v pohledu zepředu. Šířka, hloubka a výška se převezmou odsud a budou se měnit s místností.'
          : 'Založ zakázku na tuto stěnu – šířka a výška se převezmou odsud a budou se měnit s ní.'}
      </p>
      <LinkButtons target={target} uses={target.kind === 'cabinet' ? ['joiner'] : ['joiner', 'builder']} />
    </Section>
  );
}

/** Pruh v podprojektu: odkud přebírá rozměry + návrat do místnosti. */
export function ParentBanner() {
  const link = useProjects((s) => s.current?.parent);
  const drawing = useCanvas((s) => s.drawing);
  if (!link) return null;
  const linked = drawing.entities.filter((x) => x.linked && x.type === 'rect') as RectEntity[];
  const host = linked[0];
  return (
    <div className="flex items-center gap-2 px-3 py-1.5 bg-accent/10 border-b border-accent/30 text-[14px]">
      <Layers size={16} className="text-accent shrink-0" />
      <span className="flex-1 min-w-0 truncate">
        Podprojekt <b>{link.projectName}</b>
        {host ? ` · rozměry ${link.kind === 'cabinet' ? 'ze skříně' : 'ze stěny'} ${len(host.w)} × ${len(host.h, true)}` : ''}
      </span>
      <button className="btn btn-sm btn-ghost" onClick={() => void useProjects.getState().openParent()}>
        <ArrowUpRight size={16} /> {link.kind === 'cabinet' ? 'Zpět do stavby' : 'Otevřít místnost'}
      </button>
    </div>
  );
}

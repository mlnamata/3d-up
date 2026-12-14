import { Hand, MousePointer2, Pointer, Ruler, Slash, Eraser, ZoomIn, Undo2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCanvas } from '../../store/canvasStore';
import { Modal, Switch } from '../ui';

const GESTURES: { icon: ReactNode; title: string; text: string }[] = [
  { icon: <Pointer size={20} />, title: 'Jeden prst nebo Pencil', text: 'Kreslí zvoleným nástrojem.' },
  { icon: <ZoomIn size={20} />, title: 'Dva prsty', text: 'Roztažením přiblížíš, posunem posouváš plátno – funguje u každého nástroje.' },
  { icon: <MousePointer2 size={20} />, title: 'Podržet prst', text: 'Vybere prvek pod prstem, ať máš zrovna jakýkoli nástroj.' },
  { icon: <Hand size={20} />, title: 'Dvojklep na prvek', text: 'Rozdělí ho na N stejných dílů.' },
  { icon: <Undo2 size={20} />, title: 'Zpět / Znovu', text: 'Šipky v levé liště (na klávesnici ⌘Z).' },
];

const STEPS: { icon: ReactNode; title: string; text: string }[] = [
  { icon: <Slash size={20} />, title: 'Nakresli obrys', text: 'Nástroj Čára → Stěna. Táhni první stěnu, pak jen klepej na rohy. Úhly drží 90°, konce se samy přichytí k ostatním stěnám a čárkovaná linie ukáže zarovnání. Klepnutím do počátku obrys uzavřeš.' },
  { icon: <Ruler size={20} />, title: 'Zadej rozměry', text: 'Nástroj Kótovat → klepni na stěnu a zadej délku (nebo změř laserem). Sousední stěny se posunou a zachovají pravé úhly.' },
  { icon: <Eraser size={20} />, title: 'Oprav', text: 'Guma smaže jen úsek čáry po nejbližší spoj. Celý prvek vybereš podržením prstu a smažeš v pravém panelu.' },
];

/** Nápověda: gesta a první kroky – otevře se tlačítkem „?“ u zoomu. */
export function HelpDialog() {
  const hideHints = useCanvas((s) => s.hideHints);
  const close = () => useCanvas.getState().set('dialog', null);
  const row = (x: { icon: ReactNode; title: string; text: string }) => (
    <li key={x.title} className="flex gap-3 py-2.5">
      <span className="w-10 h-10 rounded-lg bg-raised flex items-center justify-center shrink-0 text-ink">{x.icon}</span>
      <span className="min-w-0">
        <span className="block font-semibold">{x.title}</span>
        <span className="block text-sm text-mute">{x.text}</span>
      </span>
    </li>
  );
  return (
    <Modal title="Nápověda" onClose={close} footer={<button className="btn btn-primary" onClick={close}>Rozumím</button>}>
      <h3 className="text-[11px] font-bold uppercase tracking-wider text-mute">Gesta</h3>
      <ul className="divide-y divide-line mb-4">{GESTURES.map(row)}</ul>
      <h3 className="text-[11px] font-bold uppercase tracking-wider text-mute">Dům za minutu</h3>
      <ul className="divide-y divide-line mb-4">{STEPS.map(row)}</ul>
      <Switch checked={!hideHints} onChange={(v) => useCanvas.getState().set('hideHints', !v)} label="Ukazovat nápovědu k nástrojům nahoře na plátně" />
    </Modal>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Camera, Mic, Square as StopIcon, StickyNote, Trash2, Plus, Minus } from 'lucide-react';
import { useCanvas, updateEntity } from '../../store/canvasStore';
import { useProjects } from '../../store/projectStore';
import { Modal, NumField, Segmented, Field } from '../ui';
import { NumPad } from './NumPad';
import { ObjectsDialog } from './ObjectsDialog';
import { HelpDialog } from './HelpDialog';
import { divideEntity } from '../../canvas/actions';
import type { NicheMeasure, Pin, RectEntity } from '../../types';
import { analyzeNiche } from '../../engines/niche';
import { emptyNiche } from '../../data/defaults';
import { mm, dateTime } from '../../lib/format';
import { compressImage, VoiceRecorder } from '../../media/media';
import { toast } from '../../store/uiStore';
import { placeEntities } from '../../templates';
import { rememberUse, saveMyTemplate } from '../../templates/memory';
import { TemplateWizard, type WizardResult } from '../templates/TemplateWizard';
import { PROFESSIONS } from '../../types';
import { entitiesBox } from '../../lib/geometry';

/** Hostitel dialogů plátna – vykreslí dialog podle stavu v `useCanvas`. */
export function CanvasDialogs() {
  const dialog = useCanvas((s) => s.dialog);
  if (!dialog) return null;
  switch (dialog.kind) {
    case 'dimension':
      return <NumPad id={dialog.id} edge={dialog.edge} />;
    case 'divide':
      return <DivideDialog id={dialog.id} />;
    case 'niche':
      return <NicheDialog id={dialog.id} />;
    case 'pin':
      return <PinDialog id={dialog.id} />;
    case 'templates':
      return <TemplatesDialog />;
    case 'objects':
      return <ObjectsDialog />;
    case 'help':
      return <HelpDialog />;
  }
}

const close = () => useCanvas.getState().set('dialog', null);

/* ------------------------------------------------------------------ dělení */

function DivideDialog({ id }: { id: string }) {
  const e = useCanvas((s) => s.drawing.entities.find((x) => x.id === id));
  const [n, setN] = useState(3);
  const [axis, setAxis] = useState<'x' | 'y'>('x');
  const [mode, setMode] = useState<'replace' | 'add'>('replace');
  if (!e) return null;
  const total = e.type === 'line' ? Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) : axis === 'x' ? e.w : e.h;
  return (
    <Modal
      title="Rozdělit na stejné díly"
      onClose={close}
      footer={
        <>
          <button className="btn" onClick={close}>Zrušit</button>
          <button
            className="btn btn-primary"
            onClick={() => {
              divideEntity(id, n, axis, mode);
              close();
            }}
          >
            Rozdělit na {n} dílů
          </button>
        </>
      }
    >
      <p className="text-mute text-sm mb-4">
        {e.type === 'line' ? 'Čára se rozdělí na navazující úseky (krokve, sloupky, rozteče).' : 'Obdélník dostane rovnoměrné příčky (sekce skříně, police, šuplíky, moduly).'}
      </p>
      {e.type === 'rect' && (
        <div className="flex flex-wrap gap-2 mb-4">
          <Segmented label="Směr" value={axis} options={[{ value: 'x', label: 'Svisle (sekce)' }, { value: 'y', label: 'Vodorovně (police)' }]} onChange={setAxis} />
          <Segmented label="Režim" value={mode} options={[{ value: 'replace', label: 'Nahradit příčky' }, { value: 'add', label: 'Přidat' }]} onChange={setMode} />
        </div>
      )}
      <div className="flex items-center justify-center gap-4">
        <button className="btn h-16 w-16" onClick={() => setN(Math.max(2, n - 1))} aria-label="Méně">
          <Minus size={26} />
        </button>
        <div className="text-center">
          <div className="text-5xl font-bold tnum">{n}</div>
          <div className="text-sm text-mute tnum">po {mm(total / n)}</div>
        </div>
        <button className="btn h-16 w-16" onClick={() => setN(Math.min(40, n + 1))} aria-label="Více">
          <Plus size={26} />
        </button>
      </div>
      <div className="flex justify-center gap-2 mt-4">
        {[2, 3, 4, 5, 6, 8].map((k) => (
          <button key={k} className="btn btn-sm w-12" aria-pressed={k === n} onClick={() => setN(k)}>
            {k}
          </button>
        ))}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ měření ve 3 bodech */

function NicheDialog({ id }: { id: string }) {
  const e = useCanvas((s) => s.drawing.entities.find((x) => x.id === id)) as RectEntity | undefined;
  const settings = useProjects((s) => s.current?.settings.joiner);
  const [m, setM] = useState<NicheMeasure>(() => structuredClone(e?.niche ?? emptyNiche()));
  if (!e || !settings) return null;
  const a = analyzeNiche(m, settings.assemblyGap, settings.blendOverlap);
  const setW = (i: number, v: number) => setM((x) => ({ ...x, widths: x.widths.map((w, j) => (j === i ? v : w)) as NicheMeasure['widths'] }));
  const setH = (i: number, v: number) => setM((x) => ({ ...x, heights: x.heights.map((w, j) => (j === i ? v : w)) as NicheMeasure['heights'] }));
  const save = () => {
    useCanvas.getState().commit((d) =>
      updateEntity(d, id, (x) => {
        const r = x as RectEntity;
        // výkres převezme největší rozměr (líc niky), výroba počítá s nejmenším
        const next: RectEntity = { ...r, niche: m };
        if (a.maxW) next.w = a.maxW;
        if (a.maxH) next.h = a.maxH;
        if (a.maxW) next.dimW = { locked: true, source: 'manual', at: Date.now() };
        if (a.maxH) next.dimH = { locked: true, source: 'manual', at: Date.now() };
        return next;
      }),
    );
    close();
  };
  return (
    <Modal title={`Měření ve 3 bodech – ${e.label || 'nika'}`} onClose={close} wide footer={<><button className="btn" onClick={close}>Zrušit</button><button className="btn btn-primary" onClick={save}>Uložit měření</button></>}>
      <div className="grid md:grid-cols-[1fr_260px] gap-5">
        <div className="space-y-4">
          <div>
            <h3 className="font-bold mb-2">Šířka</h3>
            <div className="grid grid-cols-3 gap-2">
              {['Nahoře', 'Uprostřed', 'Dole'].map((l, i) => (
                <NumField length key={l} label={l} value={m.widths[i]} onChange={(v) => setW(i, v)} min={1} />
              ))}
            </div>
          </div>
          <div>
            <h3 className="font-bold mb-2">Výška</h3>
            <div className="grid grid-cols-3 gap-2">
              {['Vlevo', 'Uprostřed', 'Vpravo'].map((l, i) => (
                <NumField length key={l} label={l} value={m.heights[i]} onChange={(v) => setH(i, v)} min={1} />
              ))}
            </div>
          </div>
          <div>
            <h3 className="font-bold mb-2">Úhlopříčky</h3>
            <div className="grid grid-cols-2 gap-2">
              <NumField length label="Levý horní → pravý dolní" value={m.diag1} onChange={(v) => setM((x) => ({ ...x, diag1: v }))} min={1} />
              <NumField length label="Pravý horní → levý dolní" value={m.diag2} onChange={(v) => setM((x) => ({ ...x, diag2: v }))} min={1} />
            </div>
          </div>
        </div>
        <div className="card p-4 bg-raised space-y-2 text-sm self-start">
          <h3 className="font-bold text-base">Výsledek pro výrobu</h3>
          <Row k="Nejmenší šířka" v={a.minW ? mm(a.minW) : '–'} />
          <Row k="Největší šířka" v={a.maxW ? mm(a.maxW) : '–'} />
          <Row k="Nejmenší výška" v={a.minH ? mm(a.minH) : '–'} />
          <Row k="Rozdíl úhlopříček" v={a.diagDiff !== null ? mm(a.diagDiff) : '–'} />
          <div className="h-px bg-line my-2" />
          <Row k="Výrobní šířka korpusu" v={a.prodW ? mm(a.prodW) : '–'} strong />
          <Row k="Výrobní výška korpusu" v={a.prodH ? mm(a.prodH) : '–'} strong />
          <Row k="Krycí lišta boční" v={a.blendSide ? mm(a.blendSide) : '–'} strong />
          <Row k="Krycí lišta horní" v={a.blendTop ? mm(a.blendTop) : '–'} strong />
          <p className="text-xs text-mute pt-1">Spára {settings.assemblyGap} mm na stranu, přesah lišty {settings.blendOverlap} mm (nastavení truhláře).</p>
          {a.warnings.map((w) => (
            <p key={w} className="text-warn font-semibold">{w}</p>
          ))}
        </div>
      </div>
    </Modal>
  );
}

const Row = ({ k, v, strong }: { k: string; v: string; strong?: boolean }) => (
  <div className="flex justify-between gap-2">
    <span className="text-mute">{k}</span>
    <span className={`tnum ${strong ? 'font-bold text-accent' : 'font-semibold'}`}>{v}</span>
  </div>
);

/* ------------------------------------------------------------------ fotopiny a hlasové poznámky */

function PinDialog({ id }: { id: string }) {
  const pin = useCanvas((s) => s.drawing.pins.find((p) => p.id === id));
  const fileRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<VoiceRecorder | null>(null);
  const [recording, setRecording] = useState(false);
  const [note, setNote] = useState(pin?.note ?? '');
  useEffect(() => () => void recRef.current?.stop(), []);
  if (!pin) return null;
  const patch = (p: Partial<Pin>) => useCanvas.getState().commit((d) => ({ ...d, pins: d.pins.map((x) => (x.id === id ? { ...x, ...p } : x)) }));
  const remove = () => {
    useCanvas.getState().commit((d) => ({ ...d, pins: d.pins.filter((x) => x.id !== id) }));
    close();
  };
  const onPhoto = async (f?: File) => {
    if (!f) return;
    try {
      const { dataUrl } = await compressImage(f);
      patch({ media: dataUrl, kind: 'photo' });
    } catch {
      toast('Fotku se nepodařilo zpracovat.', 'bad');
    }
  };
  const toggleRec = async () => {
    if (recording) {
      const url = await recRef.current!.stop();
      recRef.current = null;
      setRecording(false);
      if (url) patch({ media: url, kind: 'audio' });
      return;
    }
    try {
      recRef.current = new VoiceRecorder();
      await recRef.current.start();
      setRecording(true);
    } catch {
      toast('Mikrofon není dostupný – povol přístup v nastavení prohlížeče.', 'bad');
    }
  };
  const saveAndClose = () => {
    if (note !== pin.note) patch({ note, kind: pin.media ? pin.kind : 'note' });
    close();
  };
  return (
    <Modal
      title="Fotopin / poznámka"
      onClose={saveAndClose}
      footer={
        <>
          <button className="btn btn-danger mr-auto" onClick={remove}>
            <Trash2 size={18} /> Smazat pin
          </button>
          <button className="btn btn-primary" onClick={saveAndClose}>Hotovo</button>
        </>
      }
    >
      <div className="flex flex-wrap gap-2 mb-4">
        <button className="btn" onClick={() => fileRef.current?.click()}>
          <Camera size={20} /> {pin.kind === 'photo' && pin.media ? 'Vyfotit znovu' : 'Vyfotit'}
        </button>
        {VoiceRecorder.supported() && (
          <button className={`btn ${recording ? 'btn-primary animate-pulse' : ''}`} onClick={toggleRec}>
            {recording ? <StopIcon size={20} /> : <Mic size={20} />} {recording ? 'Zastavit nahrávání' : 'Hlasová poznámka'}
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onPhoto(e.target.files?.[0])} />
      </div>
      {pin.media && pin.kind === 'photo' && <img src={pin.media} alt="Fotka k pinu" className="rounded-lg border border-line max-h-[40vh] w-full object-contain bg-raised mb-3" />}
      {pin.media && pin.kind === 'audio' && <audio src={pin.media} controls className="w-full mb-3" />}
      <Field label="Poznámka">
        <textarea className="field min-h-[96px] py-2" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Např. rozvaděč, výstup vody 60 cm nad podlahou, křivý roh…" />
      </Field>
      <p className="text-xs text-mute mt-2 flex items-center gap-1">
        <StickyNote size={14} /> Vytvořeno {dateTime(pin.createdAt)} · bod [{Math.round(pin.at.x)}, {Math.round(pin.at.y)}] mm
      </p>
    </Modal>
  );
}

/* ------------------------------------------------------------------ šablony */

function TemplatesDialog() {
  const profession = useProjects((s) => s.current?.profession ?? 'joiner');
  const [result, setResult] = useState<WizardResult | null>(null);
  const [saveName, setSaveName] = useState('');
  const hasDrawing = useCanvas((s) => s.drawing.entities.length > 0);
  const insert = () => {
    if (!result || !result.entities.length) return;
    const st = useCanvas.getState();
    const box = entitiesBox(st.drawing.entities);
    const at = box ? { x: box.maxX + 1500, y: box.minY } : { x: 0, y: 0 };
    const ents = placeEntities(result.entities, at);
    st.commit((d) => ({ ...d, entities: [...d.entities, ...ents] }));
    if (result.source.kind === 'tpl' && result.values) rememberUse(result.source.id, result.values);
    if (profession !== result.profession) toast(`Šablona je pro profesi „${PROFESSIONS.find((p) => p.id === result.profession)?.name}“ – přepni profesi pro správný výpočet.`, 'warn');
    close();
    setTimeout(() => useCanvas.getState().fit(), 0);
  };
  const saveMine = () => {
    const st = useCanvas.getState();
    const sel = st.selection ? st.drawing.entities.filter((e) => e.id === st.selection) : [];
    const ents = placeEntities(sel.length ? sel : st.drawing.entities, { x: 0, y: 0 });
    const name = saveName.trim() || useProjects.getState().current?.name || 'Moje šablona';
    saveMyTemplate(name, profession, structuredClone(ents));
    toast(`Uloženo do „Moje šablony“: ${name}`, 'ok');
    close();
  };
  return (
    <Modal
      title="Knihovna šablon"
      onClose={close}
      wide
      footer={
        <>
          {hasDrawing && (
            <div className="flex items-center gap-2 mr-auto">
              <input className="field min-h-[44px] w-[220px]" value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="Název vlastní šablony" aria-label="Název vlastní šablony" />
              <button className="btn" onClick={saveMine} title="Uloží celý výkres (nebo vybraný prvek) mezi vlastní šablony">
                Uložit výkres jako šablonu
              </button>
            </div>
          )}
          <button className="btn" onClick={close}>Zrušit</button>
          <button className="btn btn-brand" onClick={insert} disabled={!result?.entities.length}>
            Vložit do výkresu
          </button>
        </>
      }
    >
      <TemplateWizard profession={profession} onResult={setResult} autoFocus />
    </Modal>
  );
}

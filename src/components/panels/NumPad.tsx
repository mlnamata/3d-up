import { useEffect, useState } from 'react';
import { Delete, Lock, Unlock, Radio, ChevronsRight, Camera } from 'lucide-react';
import { measureByCamera, useCameraSupport } from './DevicePanel';
import { useCanvas } from '../../store/canvasStore';
import { Modal, Segmented } from '../ui';
import { applyDimension, currentSize, nextUndimensioned, type Anchor } from '../../canvas/actions';
import { onMeasurement, onLaserStatus, simulateMeasurement, isSimulated, type LaserStatus } from '../../devices/laser';
import { num } from '../../lib/format';
import { toast } from '../../store/uiStore';
import type { Dim } from '../../types';

type Unit = 'mm' | 'cm' | 'm';
const FACTOR: Record<Unit, number> = { mm: 1, cm: 10, m: 1000 };

/**
 * Velká dotyková numerická klávesnice pro zadání kóty.
 * Přijímá i vstup z fyzické klávesnice – dálkoměry v režimu HID „píšou“ hodnotu jako klávesy.
 */
export function NumPad({ id, edge }: { id: string; edge?: 'w' | 'h' }) {
  const entity = useCanvas((s) => s.drawing.entities.find((e) => e.id === id));
  const close = () => useCanvas.getState().set('dialog', null);
  const [text, setText] = useState('');
  const [unit, setUnit] = useState<Unit>(() => (localStorage.getItem('dimUnit') as Unit) || 'mm');
  const [anchor, setAnchor] = useState<Anchor>('start');
  const [locked, setLocked] = useState(true);
  const [laser, setLaser] = useState<LaserStatus>('disconnected');
  const cam = useCameraSupport();

  useEffect(() => onLaserStatus((s) => setLaser(s)), []);
  useEffect(() => localStorage.setItem('dimUnit', unit), [unit]);
  useEffect(() => setText(''), [id, edge]);

  const valueMm = (() => {
    const v = Number(text.replace(',', '.'));
    return text && Number.isFinite(v) ? v * FACTOR[unit] : null;
  })();

  const commit = (mm: number | null, source: Dim['source'], next = false) => {
    if (mm === null || mm <= 0) return;
    applyDimension(id, edge, Math.round(mm * 10) / 10, anchor, locked, source);
    if (next) {
      const n = nextUndimensioned(id);
      if (n) {
        useCanvas.getState().select(n.id);
        useCanvas.getState().set('dialog', { kind: 'dimension', id: n.id, edge: n.edge });
        return;
      }
      toast('Vše okótováno.', 'ok');
    }
    close();
  };

  // hodnota z Bluetooth dálkoměru se zapíše rovnou do vybrané čáry
  useEffect(
    () =>
      onMeasurement((mm, source) => {
        setText(String(mm / FACTOR[unit]).replace('.', ','));
        toast(`${source === 'tape' ? 'Svinovací metr' : source === 'camera' ? 'Kamera iPadu' : 'Dálkoměr'}: ${num(mm)} mm`, 'ok');
        commit(mm, source, true);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id, edge, anchor, locked, unit],
  );

  // fyzická klávesnice / HID dálkoměr
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) setText((t) => (t + e.key).slice(0, 9));
      else if (e.key === ',' || e.key === '.') setText((t) => (t.includes(',') ? t : (t || '0') + ','));
      else if (e.key === 'Backspace') setText((t) => t.slice(0, -1));
      else if (e.key === 'Enter') {
        e.preventDefault();
        commit(valueMm, 'manual', e.shiftKey);
      } else return;
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!entity) return null;
  const cur = currentSize(entity, edge);
  const isLine = entity.type === 'line';
  const title = isLine ? `Kóta: ${entity.label || (entity.kind === 'beam' ? entity.beam?.role : 'čára')}` : `Kóta: ${edge === 'h' ? 'výška' : 'šířka'} – ${entity.label || 'obdélník'}`;
  const press = (k: string) => {
    if (k === '⌫') setText((t) => t.slice(0, -1));
    else if (k === ',') setText((t) => (t.includes(',') ? t : (t || '0') + ','));
    else setText((t) => (t + k).slice(0, 9));
  };

  return (
    <Modal title={title} onClose={close}>
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <div className="text-sm text-mute">
          Nyní: <span className="tnum font-semibold text-ink">{num(Math.round(cur))} mm</span>
        </div>
        <Segmented size="sm" label="Jednotka" value={unit} options={[{ value: 'mm', label: 'mm' }, { value: 'cm', label: 'cm' }, { value: 'm', label: 'm' }]} onChange={setUnit} />
      </div>
      <div className="rounded-xl border-2 border-accent bg-raised px-4 py-3 mb-3 flex items-baseline justify-end gap-2" aria-live="polite">
        <span className="text-4xl font-bold tnum">{text || <span className="text-mute">{num(cur / FACTOR[unit], unit === 'mm' ? 0 : unit === 'cm' ? 1 : 3)}</span>}</span>
        <span className="text-lg text-mute">{unit}</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {['7', '8', '9', '4', '5', '6', '1', '2', '3', ',', '0', '⌫'].map((k) => (
          <button key={k} className="btn h-16 text-2xl tnum" onClick={() => press(k)} aria-label={k === '⌫' ? 'Smazat znak' : k}>
            {k === '⌫' ? <Delete size={26} /> : k}
          </button>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Segmented
          size="sm"
          label="Pevný konec"
          value={anchor}
          options={
            isLine
              ? [{ value: 'start', label: 'Pevný začátek' }, { value: 'end', label: 'Pevný konec' }]
              : edge === 'h'
                ? [{ value: 'start', label: 'Pevně nahoře' }, { value: 'end', label: 'Pevně dole' }]
                : [{ value: 'start', label: 'Pevně vlevo' }, { value: 'end', label: 'Pevně vpravo' }]
          }
          onChange={setAnchor}
        />
        <button className="btn btn-sm" aria-pressed={locked} onClick={() => setLocked(!locked)}>
          {locked ? <Lock size={18} /> : <Unlock size={18} />}
          {locked ? 'Kóta zamčená' : 'Kóta volná'}
        </button>
      </div>
      <div className="mt-3 flex items-center gap-2 text-sm">
        <Radio size={18} className={laser === 'connected' ? 'text-ok' : 'text-mute'} />
        <span className="text-mute flex-1">
          {laser === 'connected' ? 'Přístroj připojen – změř laserem nebo metrem a hodnota se zapíše sama.' : cam.available ? 'Přístroj nepřipojen – změř kamerou iPadu, nebo zadej ručně.' : 'Přístroj nepřipojen (panel Přístroj). Režim klávesnice funguje i tak.'}
        </span>
        {laser === 'connected' && isSimulated() && (
          <button className="btn btn-sm" onClick={() => simulateMeasurement(cur)}>
            Simulovat měření
          </button>
        )}
        {cam.available && (
          <button className="btn btn-sm" onClick={measureByCamera} title="Změřit kamerou iPadu">
            <Camera size={16} /> Kamerou
          </button>
        )}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button className="btn" onClick={() => commit(valueMm, 'manual', true)} disabled={!valueMm}>
          Uložit a další <ChevronsRight size={18} />
        </button>
        <button className="btn btn-primary" onClick={() => commit(valueMm ?? cur, 'manual')} data-autofocus>
          {valueMm ? 'Uložit kótu' : 'Potvrdit stávající'}
        </button>
      </div>
    </Modal>
  );
}

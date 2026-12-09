import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { parseNum } from '../../lib/format';
import { UNIT_FACTOR, toField, useUnit } from '../../store/unitStore';

/* ------------------------------------------------------------------ Modal */

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
  side,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** výsuvný panel zprava místo dialogu uprostřed */
  side?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>('[data-autofocus]') ?? ref.current?.querySelector<HTMLElement>('button, input, select, textarea');
    first?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
      if (e.key === 'Tab' && ref.current) {
        const f = [...ref.current.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled'));
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) {
          e.preventDefault();
          f[f.length - 1].focus();
        } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
          e.preventDefault();
          f[0].focus();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      prev?.focus?.({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className={`fixed inset-0 z-50 flex ${side ? 'justify-end' : 'items-center justify-center p-4'} bg-black/45`} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`bg-panel text-ink shadow-2xl flex flex-col ${
          side ? 'h-full w-full max-w-[440px] border-y-0 border-r-0' : `rounded-2xl w-full ${wide ? 'max-w-[880px]' : 'max-w-[520px]'} max-h-[92vh]`
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-3 border-b border-line">
          <h2 id={titleId} className="text-lg font-bold">
            {title}
          </h2>
          <button className="icon-btn -mr-2" onClick={onClose} aria-label="Zavřít" title="Zavřít (Esc)">
            <X size={22} />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4 flex-1">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-line flex flex-wrap gap-2 justify-end">{footer}</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Formulářové prvky */

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="block text-xs text-mute mt-1">{hint}</span>}
    </label>
  );
}

/** Číselný vstup s jednotkou – změna se potvrdí při opuštění pole nebo Enteru. */
export function NumField({
  label,
  value,
  onChange,
  unit = 'mm',
  min,
  step,
  hint,
  length,
}: {
  label: string;
  value: number | null;
  onChange: (v: number) => void;
  unit?: string;
  min?: number;
  step?: number;
  hint?: string;
  /** délka v mm, která se zobrazuje a zadává ve zvolené jednotce (mm / cm / m) */
  length?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const lu = useUnit((s) => s.unit);
  const shown = (v: number | null) => (v === null ? '' : length ? toField(v, lu) : String(v).replace('.', ','));
  useEffect(() => {
    if (ref.current && document.activeElement !== ref.current) ref.current.value = shown(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, lu, length]);
  const commit = () => {
    const raw = parseNum(ref.current?.value ?? '');
    const v = raw === null ? null : length ? Math.round(raw * UNIT_FACTOR[lu] * 10) / 10 : raw;
    if (v === null || (min !== undefined && v < min)) {
      if (ref.current) ref.current.value = shown(value);
      return;
    }
    if (v !== value) onChange(v);
    else if (ref.current) ref.current.value = shown(value);
  };
  return (
    <Field label={label} hint={hint}>
      <div className="relative">
        <input
          ref={ref}
          className="field pr-12"
          inputMode="decimal"
          defaultValue={shown(value)}
          step={step}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
        />
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-mute pointer-events-none">{length ? lu : unit}</span>
      </div>
    </Field>
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
  size = 'md',
  variant = 'default',
}: {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (v: T) => void;
  label?: string;
  size?: 'sm' | 'md';
  /** 'glass' = varianta pro černou horní lištu Techta */
  variant?: 'default' | 'glass';
}) {
  const glass = variant === 'glass';
  return (
    <div role="radiogroup" aria-label={label} className={`inline-flex rounded-lg ${glass ? 'border border-[#2C2C2C]' : 'bg-raised'} p-0.5 gap-0.5 max-w-full overflow-x-auto`}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-3 ${size === 'sm' ? 'min-h-[36px] text-[13px]' : 'min-h-[44px] text-[14px]'} font-semibold whitespace-nowrap transition-colors ${
            o.value === value
              ? glass
                ? 'bg-[#CC1A1D] text-white'
                : 'bg-ink text-bg'
              : glass
                ? 'text-[#A3A3A3] hover:text-white hover:bg-white/10'
                : 'text-mute hover:text-ink active:bg-line/40'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <button role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex items-center justify-between gap-3 w-full min-h-touch text-left">
      <span className="text-[15px]">{label}</span>
      <span className={`relative inline-flex h-7 w-12 shrink-0 rounded-full transition-colors ${checked ? 'bg-accent' : 'bg-line'}`}>
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
      </span>
    </button>
  );
}

export function Select<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <Field label={label}>
      <select className="field appearance-none" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="py-3 border-b border-line last:border-b-0">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-[12px] font-bold uppercase tracking-wider text-mute">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: 'accent' | 'ok' | 'bad' }) {
  return (
    <div className="card px-4 py-3 min-w-[140px]">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-mute">{label}</div>
      <div className={`text-xl font-bold tnum mt-0.5 ${tone === 'accent' ? 'text-accent' : tone === 'ok' ? 'text-ok' : tone === 'bad' ? 'text-bad' : ''}`}>{value}</div>
    </div>
  );
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center gap-3 py-16 px-6">
      <div className="text-mute">{icon}</div>
      <div className="text-lg font-bold">{title}</div>
      <p className="text-mute max-w-md">{text}</p>
      {action}
    </div>
  );
}

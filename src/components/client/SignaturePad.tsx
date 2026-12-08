import { useEffect, useRef, useState } from 'react';
import { Eraser } from 'lucide-react';

/**
 * Podpisové pole (Canvas) pro prst i Apple Pencil.
 * Tloušťka čáry reaguje na přítlak pera (pointer pressure).
 */
export function SignaturePad({ onChange, height = 220 }: { onChange: (dataUrl: string | null) => void; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = ref.current!;
    const resize = () => {
      const r = c.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      c.width = r.width * dpr;
      c.height = r.height * dpr;
      const ctx = c.getContext('2d')!;
      ctx.scale(dpr, dpr);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0a1a4a';
    };
    resize();
  }, []);

  const pos = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    last.current = pos(e);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!last.current) return;
    const ctx = ref.current!.getContext('2d')!;
    const events = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [e.nativeEvent];
    for (const ev of events) {
      const r = ref.current!.getBoundingClientRect();
      const p = { x: ev.clientX - r.left, y: ev.clientY - r.top };
      const pressure = ev.pointerType === 'pen' ? Math.max(0.2, ev.pressure || 0.5) : 0.55;
      ctx.lineWidth = 1 + pressure * 3.2;
      ctx.beginPath();
      ctx.moveTo(last.current.x, last.current.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      last.current = p;
    }
    if (empty) setEmpty(false);
  };
  const up = () => {
    if (!last.current) return;
    last.current = null;
    if (!empty) onChange(exportTrimmed(ref.current!));
  };
  const clear = () => {
    const c = ref.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    setEmpty(true);
    onChange(null);
  };

  return (
    <div>
      <div className="relative rounded-xl border-2 border-dashed border-line bg-white" style={{ height }}>
        <canvas
          ref={ref}
          className="absolute inset-0 w-full h-full touch-none rounded-xl"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          aria-label="Podpisové pole – podepište se prstem nebo perem"
        />
        {empty && <span className="absolute inset-0 flex items-center justify-center text-[#8a8f98] text-lg pointer-events-none">Podepište se zde</span>}
        <span className="absolute left-6 right-6 bottom-10 border-b border-[#c6cad1] pointer-events-none" />
      </div>
      <div className="flex justify-end mt-2">
        <button className="btn btn-sm" onClick={clear} disabled={empty}>
          <Eraser size={16} /> Vymazat
        </button>
      </div>
    </div>
  );
}

/** Ořízne prázdné okraje podpisu a vrátí PNG. */
function exportTrimmed(c: HTMLCanvasElement): string {
  const ctx = c.getContext('2d')!;
  const { width, height } = c;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width, minY = height, maxX = 0, maxY = 0;
  for (let y = 0; y < height; y += 2)
    for (let x = 0; x < width; x += 2)
      if (data[(y * width + x) * 4 + 3] > 10) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
  if (maxX <= minX || maxY <= minY) return c.toDataURL('image/png');
  const pad = 12;
  const w = Math.min(width, maxX - minX + 2 * pad);
  const h = Math.min(height, maxY - minY + 2 * pad);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d')!.drawImage(c, Math.max(0, minX - pad), Math.max(0, minY - pad), w, h, 0, 0, w, h);
  return out.toDataURL('image/png');
}

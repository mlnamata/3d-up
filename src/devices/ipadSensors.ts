/**
 * Měření čidly samotného iPadu – když přístroj Techta TM 3 není po ruce.
 *
 *  - Sklon: iPad se položí displejem nahoru na plochu (krokev, schodnice, střecha). Sklon plochy je úhel
 *    mezi tíhovým zrychlením a referenčním „rovným“ směrem (po kalibraci na rovné ploše se kompenzuje
 *    i vystouplý fotoaparát a obal). Nezávisí na tom, jak je iPad na ploše natočený.
 *  - Úhel rohu: záda iPadu se přiloží na první stěnu (zachytit), pak na druhou (zachytit). Z natočení
 *    kolem svislé osy (gyroskop) se spočítá úhel mezi stěnami: roh = 180° − otočení.
 *
 * Přesnost: sklon ±0,3°, roh ±1° (gyroskop mezi dvěma záchyty krátce driftuje). Přístroj TM 3 je přesnější.
 * Funguje v aplikaci pro iPad i v prohlížeči (Safari si vyžádá povolení „Pohyb a orientace“).
 */

export type Vec3 = { x: number; y: number; z: number };

const DEG = 180 / Math.PI;
const len = (v: Vec3) => Math.hypot(v.x, v.y, v.z);
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

/** Výchozí „rovně“: iPad leží na zádech, gravitace míří do zad (−z). */
export const FLAT: Vec3 = { x: 0, y: 0, z: -1 };

/** Sklon plochy pod iPadem ve stupních (0 = vodorovně). */
export function tiltFromGravity(g: Vec3, ref: Vec3 = FLAT): number {
  const lg = len(g);
  const lr = len(ref);
  if (lg < 1e-6 || lr < 1e-6) return 0;
  let c = Math.max(-1, Math.min(1, dot(g, ref) / (lg * lr)));
  // Bez kalibrace nevíme, jaké znaménko gravitace prohlížeč hlásí (Safari −z, Chrome +z) – sklon plochy je stejný.
  if (ref === FLAT) c = Math.abs(c);
  return Math.acos(c) * DEG;
}

/**
 * Směr kolmice k displeji (ven z displeje) ve vodorovné rovině – azimut ve stupních 0–360.
 * Vstup jsou Eulerovy úhly DeviceOrientationEvent (α kolem z, β kolem x, γ kolem y; Z-X'-Y'').
 * Vrací také svislou složku kolmice – pro záchyt rohu musí iPad stát zhruba svisle (|z| malé).
 */
export function screenNormal(alpha: number, beta: number, gamma: number): { azimuth: number; vertical: number } {
  const a = alpha / DEG;
  const b = beta / DEG;
  const c = gamma / DEG;
  const x = Math.cos(a) * Math.sin(c) + Math.sin(a) * Math.sin(b) * Math.cos(c);
  const y = Math.sin(a) * Math.sin(c) - Math.cos(a) * Math.sin(b) * Math.cos(c);
  const z = Math.cos(b) * Math.cos(c);
  return { azimuth: ((Math.atan2(y, x) * DEG) % 360 + 360) % 360, vertical: z };
}

/** Úhel mezi stěnami (0–180°) ze dvou azimutů kolmice iPadu přiloženého zády na stěny. */
export function cornerFromAzimuths(a1: number, a2: number): number {
  let d = Math.abs(a1 - a2) % 360;
  if (d > 180) d = 360 - d;
  return 180 - d;
}

/* ------------------------------------------------------------------ živá čidla */

export interface MotionSample {
  /** gravitace v souřadnicích zařízení (m/s²), vyhlazená */
  gravity?: Vec3;
  /** Eulerovy úhly orientace */
  orientation?: { alpha: number; beta: number; gamma: number };
}

type PermissionApi = { requestPermission?: () => Promise<'granted' | 'denied'> };

/** iOS vyžaduje povolení k pohybovým čidlům – musí se volat z klepnutí uživatele. */
export async function requestMotionPermission(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const dm = (window as unknown as { DeviceMotionEvent?: PermissionApi }).DeviceMotionEvent;
  const dor = (window as unknown as { DeviceOrientationEvent?: PermissionApi }).DeviceOrientationEvent;
  try {
    if (dm?.requestPermission && (await dm.requestPermission()) !== 'granted') return false;
    if (dor?.requestPermission && (await dor.requestPermission()) !== 'granted') return false;
  } catch {
    return false;
  }
  return 'DeviceMotionEvent' in window || 'DeviceOrientationEvent' in window;
}

/** Spustí čtení čidel; vrací funkci pro zastavení. Gravitace je vyhlazená dolní propustí (~0,3 s). */
export function watchMotion(onSample: (s: MotionSample) => void): () => void {
  let g: Vec3 | undefined;
  let o: MotionSample['orientation'];
  const k = 0.15;
  const onMotion = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x === null || a.y === null || a.z === null) return;
    const raw = { x: a.x, y: a.y, z: a.z };
    g = g ? { x: g.x + (raw.x - g.x) * k, y: g.y + (raw.y - g.y) * k, z: g.z + (raw.z - g.z) * k } : raw;
    onSample({ gravity: g, orientation: o });
  };
  const onOrient = (e: DeviceOrientationEvent) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    o = { alpha: e.alpha, beta: e.beta, gamma: e.gamma };
    onSample({ gravity: g, orientation: o });
  };
  window.addEventListener('devicemotion', onMotion);
  window.addEventListener('deviceorientation', onOrient);
  return () => {
    window.removeEventListener('devicemotion', onMotion);
    window.removeEventListener('deviceorientation', onOrient);
  };
}

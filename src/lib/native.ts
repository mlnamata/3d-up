import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/**
 * Most mezi webovým obsahem a nativní aplikací Techta Plan pro iPad.
 * V prohlížeči (vývoj, náhled na webu) se použije běžné stažení / window.print().
 */

export const isNative = () => Capacitor.isNativePlatform();

interface TechtaPrintPlugin {
  printPage(o: { jobName?: string }): Promise<{ completed: boolean }>;
}
/** Vlastní nativní plugin (ios/App/App/TechtaPrintPlugin.swift). */
const TechtaPrint = registerPlugin<TechtaPrintPlugin>('TechtaPrint');

/** Tisk / uložení do PDF. V aplikaci otevře systémový tiskový dialog iPadu (Sdílet → Uložit do Souborů). */
export async function printPage(jobName = document.title) {
  if (isNative()) await TechtaPrint.printPage({ jobName });
  else window.print();
}

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

/** Uloží soubor do mezipaměti aplikace a otevře nabídku Sdílet (Uložit do Souborů, AirDrop, Mail…). */
export async function shareFile(blob: Blob, filename: string) {
  const data = await toBase64(blob);
  const { uri } = await Filesystem.writeFile({ path: filename, data, directory: Directory.Cache });
  try {
    await Share.share({ title: filename, files: [uri], dialogTitle: 'Uložit nebo poslat' });
  } catch (e) {
    // zavření nabídky Sdílet není chyba
    if (!/cancel/i.test(String((e as Error)?.message ?? e))) throw e;
  }
}

/* ------------------------------------------------------------------ měření kamerou iPadu (ARKit) */

interface TechtaMeasurePlugin {
  isAvailable(): Promise<{ available: boolean; lidar: boolean }>;
  measureDistance(o: { title?: string }): Promise<{ distanceMm: number; lidar: boolean }>;
}
/** Vlastní nativní plugin (ios/App/App/TechtaMeasurePlugin.swift). */
const TechtaMeasure = registerPlugin<TechtaMeasurePlugin>('TechtaMeasure');

export interface CameraSupport {
  available: boolean;
  lidar: boolean;
}
let cameraSupport: Promise<CameraSupport> | null = null;
/** Umí tento iPad měřit kamerou? (v prohlížeči ne) */
export const cameraMeasureSupport = (): Promise<CameraSupport> =>
  (cameraSupport ??= isNative() ? TechtaMeasure.isAvailable().catch(() => ({ available: false, lidar: false })) : Promise.resolve({ available: false, lidar: false }));

/** Otevře měření kamerou; vrací délku v mm, nebo null při zrušení. */
export async function measureWithCamera(title?: string): Promise<number | null> {
  try {
    const r = await TechtaMeasure.measureDistance({ title });
    return r.distanceMm;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err?.code === 'CANCELLED' || /zrušen/i.test(err?.message ?? '')) return null;
    throw e;
  }
}

import { isNative, shareFile } from './native';
import { toast } from '../store/uiStore';

/** Uloží soubor – v aplikaci pro iPad přes nabídku Sdílet, v prohlížeči klasickým stažením. */
export function downloadBlob(blob: Blob, filename: string) {
  if (isNative()) {
    shareFile(blob, filename).catch((e) => toast(`Soubor nelze uložit: ${(e as Error).message ?? e}`, 'bad'));
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const downloadText = (text: string, filename: string, type = 'text/plain;charset=utf-8') =>
  downloadBlob(new Blob([text], { type }), filename);

/** CSV se středníkem a BOM – Excel v české lokalizaci ho otevře správně. */
export function toCsv(rows: (string | number)[][]): string {
  const esc = (v: string | number) => {
    const s = typeof v === 'number' ? String(v).replace('.', ',') : v;
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map((r) => r.map(esc).join(';')).join('\r\n');
}

export const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'zakazka';

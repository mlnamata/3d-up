import type { Project } from '../types';

/**
 * Rozhraní synchronizace se serverem/cloudem firmy.
 *
 * Aplikace je navržená offline-first: zdrojem pravdy je lokální IndexedDB, každá změna
 * nastaví `sync.dirty = true`. Po návratu signálu se zakázky odešlou přes `SyncAdapter`.
 * Výchozí `LocalOnlyAdapter` server nemá – jen simuluje úspěšné odeslání, aby šlo
 * otestovat celý tok stavů. Pro produkci stačí implementovat `push` (např. REST / Supabase).
 */
export interface SyncAdapter {
  name: string;
  push(p: Project): Promise<{ ok: true; at: number } | { ok: false; error: string }>;
}

export const LocalOnlyAdapter: SyncAdapter = {
  name: 'Bez serveru (simulace)',
  async push() {
    await new Promise((r) => setTimeout(r, 500));
    if (typeof navigator !== 'undefined' && !navigator.onLine) return { ok: false, error: 'Offline – zkusím znovu po připojení.' };
    return { ok: true, at: Date.now() };
  },
};

let adapter: SyncAdapter = LocalOnlyAdapter;
export const setSyncAdapter = (a: SyncAdapter) => {
  adapter = a;
};
export const getSyncAdapter = () => adapter;

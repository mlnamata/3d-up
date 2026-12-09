import { useState } from 'react';
import { Check, Copy, Pencil, Save, Star, Trash2, X } from 'lucide-react';
import { matches, usePresets, type Preset, type PresetKind } from '../../store/presetStore';
import { toast } from '../../store/uiStore';

/**
 * Lišta předvoleb v inspektoru: použít jedním klepnutím, uložit aktuální nastavení,
 * nastavit výchozí pro nové prvky, hromadně použít na celou zakázku.
 */
export function PresetBar<V extends Record<string, unknown>>({
  kind,
  current,
  suggestName,
  onApply,
  applyAll,
}: {
  kind: PresetKind;
  current: V;
  suggestName: string;
  onApply: (values: V) => void;
  /** hromadné použití – popisek a počet dalších prvků */
  applyAll?: { label: string; count: number; run: () => void };
}) {
  const all = usePresets((s) => s.presets);
  const defaults = usePresets((s) => s.defaults);
  const { add, remove, rename, setDefault } = usePresets.getState();
  const list = all.filter((p) => p.kind === kind);
  const [naming, setNaming] = useState<string | null>(null);
  const [manage, setManage] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  const save = () => {
    const name = (naming ?? '').trim();
    if (!name) return;
    const p = add({ kind, name, values: { ...current } } as unknown as Omit<Preset, 'id'>);
    if (!list.length) setDefault(kind, p.id); // první předvolba je rovnou výchozí
    toast(`Předvolba „${name}“ uložena.`, 'ok');
    setNaming(null);
  };

  return (
    <div className="rounded-lg border border-line p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="label mb-0">Předvolby</span>
        {list.length > 0 && (
          <button className="btn btn-ghost btn-sm -mr-2" aria-pressed={manage} onClick={() => setManage((m) => !m)}>
            {manage ? 'Hotovo' : 'Upravit'}
          </button>
        )}
      </div>

      {list.length === 0 && naming === null && <p className="text-sm text-mute">Ulož si nastavení, které používáš často – pak ho použiješ jedním klepnutím.</p>}

      {!manage && list.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {list.map((p) => (
            <button
              key={p.id}
              className="chip normal-case tracking-normal text-[13px] min-h-[36px]"
              aria-pressed={matches(p, current)}
              onClick={() => {
                onApply({ ...current, ...p.values } as V);
                toast(`Použita předvolba „${p.name}“.`, 'ok');
              }}
              title={defaults[kind] === p.id ? 'Výchozí pro nové prvky' : undefined}
            >
              {defaults[kind] === p.id && <Star size={13} className="fill-current" />}
              {p.name}
            </button>
          ))}
        </div>
      )}

      {manage && (
        <ul className="divide-y divide-line">
          {list.map((p) => (
            <li key={p.id} className="flex items-center gap-1 py-1">
              {renaming?.id === p.id ? (
                <>
                  <input
                    className="field min-h-[40px] flex-1"
                    value={renaming.name}
                    autoFocus
                    aria-label="Nový název předvolby"
                    onChange={(e) => setRenaming({ id: p.id, name: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && renaming.name.trim()) {
                        rename(p.id, renaming.name.trim());
                        setRenaming(null);
                      }
                    }}
                  />
                  <button
                    className="icon-btn"
                    aria-label="Uložit název"
                    disabled={!renaming.name.trim()}
                    onClick={() => {
                      rename(p.id, renaming.name.trim());
                      setRenaming(null);
                    }}
                  >
                    <Check size={18} />
                  </button>
                </>
              ) : (
                <>
                  <span className="flex-1 truncate">{p.name}</span>
                  <button
                    className="icon-btn"
                    aria-pressed={defaults[kind] === p.id}
                    aria-label={defaults[kind] === p.id ? `Zrušit výchozí: ${p.name}` : `Nastavit jako výchozí: ${p.name}`}
                    title="Výchozí pro nové prvky"
                    onClick={() => setDefault(kind, defaults[kind] === p.id ? null : p.id)}
                  >
                    <Star size={18} />
                  </button>
                  <button className="icon-btn" aria-label={`Přejmenovat ${p.name}`} onClick={() => setRenaming({ id: p.id, name: p.name })}>
                    <Pencil size={16} />
                  </button>
                  <button
                    className="icon-btn"
                    aria-label={`Smazat ${p.name}`}
                    onClick={() => {
                      remove(p.id);
                      toast(`Předvolba „${p.name}“ smazána.`, 'ok');
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </>
              )}
            </li>
          ))}
          <li className="pt-2 text-xs text-mute">★ = výchozí: nové prvky (i ze šablon) dostanou tohle nastavení.</li>
        </ul>
      )}

      {naming !== null ? (
        <div className="flex gap-1.5">
          <input
            className="field min-h-[44px] flex-1"
            value={naming}
            autoFocus
            maxLength={40}
            aria-label="Název předvolby"
            onChange={(e) => setNaming(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
          <button className="btn btn-primary btn-sm" disabled={!naming.trim()} onClick={save}>
            Uložit
          </button>
          <button className="icon-btn" aria-label="Zrušit ukládání" onClick={() => setNaming(null)}>
            <X size={18} />
          </button>
        </div>
      ) : (
        !manage && (
          <div className="flex flex-wrap gap-1.5">
            <button className="btn btn-sm" onClick={() => setNaming(suggestName)}>
              <Save size={16} /> Uložit jako předvolbu
            </button>
            {applyAll && applyAll.count > 0 && (
              <button className="btn btn-sm" onClick={applyAll.run}>
                <Copy size={16} /> {applyAll.label} ({applyAll.count})
              </button>
            )}
          </div>
        )
      )}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Search, Sparkles, Trash2, Star } from 'lucide-react';
import { PROFESSIONS, type Entity, type Profession } from '../../types';
import {
  TEMPLATES,
  buildTemplate,
  defaultValues,
  normalizeValues,
  templateById,
  templateWarnings,
  visibleParams,
  type TemplateDef,
  type TemplatePreset,
  type TemplateValues,
} from '../../templates';
import { dimsToValues, matchIntent, parseDims } from '../../templates/intent';
import { cloneEntities, deleteMyTemplate, lastValues, myTemplates, useCounts, type MyTemplate } from '../../templates/memory';
import { emptyDrawing } from '../../data/defaults';
import { NumField, Segmented, Switch } from '../ui';
import { StaticDrawing } from '../client/ExportPreview';

export type WizardSource = { kind: 'tpl'; id: string } | { kind: 'mine'; id: string } | { kind: 'blank' };

export interface WizardResult {
  source: WizardSource;
  /** název pro novou zakázku (šablona + varianta) */
  name: string;
  profession: Profession;
  entities: Entity[];
  /** odpovědi šablony – uloží se do paměti při použití */
  values?: TemplateValues;
}

const profName = (p: Profession) => PROFESSIONS.find((x) => x.id === p)?.name ?? p;

const EXAMPLES: Record<Profession, string[]> = {
  joiner: ['šatní skříň do niky 240 × 260', 'knihovna', 'kuchyň do L 3 m a 2,4 m', 'komoda'],
  carpenter: ['pergola ke zdi 5 × 3 m', 'carport', 'pultová střecha na garáž', 'terasa 6 × 4'],
  builder: ['SDK příčka 4 × 2,65 m', 'akustická příčka do ložnice', 'obklad koupelny', 'obklad za linku'],
};

/**
 * Průvodce šablonou: „Co chceš dělat?“ → návrhy → varianty → jen relevantní otázky → živý náhled.
 * Používá ho zakládání zakázky i knihovna šablon na plátně.
 */
export function TemplateWizard({
  profession,
  allowBlank,
  onResult,
  autoFocus,
  initialQuery = '',
  initialTemplate,
}: {
  profession: Profession;
  initialQuery?: string;
  initialTemplate?: string;
  /** v nové zakázce lze začít prázdným plátnem */
  allowBlank?: boolean;
  onResult: (r: WizardResult | null) => void;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [mine, setMine] = useState<MyTemplate[]>(() => myTemplates());
  const counts = useMemo(() => useCounts(), []);
  const firstTpl = useMemo(() => templateById(initialTemplate ?? '') ?? sortTemplates(profession, counts)[0], [profession, counts, initialTemplate]);
  const [source, setSource] = useState<WizardSource>(() => (allowBlank && !initialTemplate ? { kind: 'blank' } : { kind: 'tpl', id: firstTpl.id }));
  const [values, setValues] = useState<TemplateValues>(() => startValues(firstTpl));
  const [presetId, setPresetId] = useState<string | null>(null);

  const tpl = source.kind === 'tpl' ? templateById(source.id) : undefined;
  const my = source.kind === 'mine' ? mine.find((m) => m.id === source.id) : undefined;
  const matches = useMemo(() => matchIntent(query, profession).slice(0, 6), [query, profession]);
  const dims = useMemo(() => parseDims(query), [query]);

  const selectTemplate = (t: TemplateDef, preset?: TemplatePreset, extra?: TemplateValues) => {
    setSource({ kind: 'tpl', id: t.id });
    setPresetId(preset?.id ?? null);
    setValues(normalizeValues(t, { ...startValues(t), ...(preset?.values ?? {}), ...(extra ?? {}) }));
  };

  // šablona se přizpůsobuje tomu, co člověk píše: nejlepší shoda + rozměry z textu
  useEffect(() => {
    const best = matches[0];
    if (best) selectTemplate(best.template, best.preset, dimsToValues(best.template, dims));
    else if (dims.length && tpl) setValues((v) => normalizeValues(tpl, { ...v, ...dimsToValues(tpl, dims) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const entities = useMemo<Entity[]>(() => {
    if (tpl) return buildTemplate(tpl, values);
    if (my) return my.entities;
    return [];
  }, [tpl, my, values]);

  useEffect(() => {
    if (source.kind === 'blank') onResult({ source, name: '', profession, entities: [] });
    else if (tpl) {
      const preset = tpl.presets.find((p) => p.id === presetId);
      onResult({ source, name: preset?.name ?? tpl.name, profession: tpl.profession, entities, values });
    } else if (my) onResult({ source, name: my.name, profession: my.profession, entities: cloneEntities(my.entities) });
    else onResult(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, entities, presetId]);

  const set = (k: string, v: TemplateValues[string]) => {
    if (!tpl) return;
    setPresetId(null);
    setValues((s) => normalizeValues(tpl, { ...s, [k]: v }));
  };

  const ordered = useMemo(() => sortTemplates(profession, counts), [profession, counts]);
  const groups = PROFESSIONS.map((p) => ({ ...p, items: ordered.filter((t) => t.profession === p.id) })).sort(
    (a, b) => Number(b.id === profession) - Number(a.id === profession),
  );

  return (
    <div className="space-y-4">
      {/* Co chceš dělat? */}
      <div>
        <label className="eyebrow block mb-1.5" htmlFor="tpl-intent">
          Co chceš dělat?
        </label>
        <div className="relative">
          <Search size={20} className="absolute left-3 top-1/2 -translate-y-1/2 text-mute pointer-events-none" />
          <input
            id="tpl-intent"
            data-autofocus={autoFocus ? '' : undefined}
            className="field pl-11 text-[17px]"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`např. „${EXAMPLES[profession][0]}“`}
            autoComplete="off"
          />
        </div>
        {!query && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {EXAMPLES[profession].map((ex) => (
              <button key={ex} className="chip normal-case tracking-normal text-[12px] hover:border-accent" onClick={() => setQuery(ex)}>
                {ex}
              </button>
            ))}
          </div>
        )}
        {query && (
          <div className="mt-2 text-sm" aria-live="polite">
            {matches.length ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <Sparkles size={16} className="text-accent" />
                {matches.map((m) => (
                  <button
                    key={m.template.id + (m.preset?.id ?? '')}
                    className={`chip normal-case tracking-normal text-[12px] ${tpl?.id === m.template.id && (m.preset?.id ?? null) === presetId ? 'bg-ink text-bg border-ink' : 'hover:border-accent'}`}
                    onClick={() => selectTemplate(m.template, m.preset, dimsToValues(m.template, dims))}
                  >
                    {m.preset ? `${m.preset.name}` : m.template.name} · {profName(m.template.profession)}
                  </button>
                ))}
                {dims.length > 0 && <span className="text-mute">rozměry z textu: {dims.map((d) => `${d} mm`).join(' × ')}</span>}
              </div>
            ) : (
              <span className="text-mute">Nic přesného jsem nenašel – vyber šablonu ze seznamu{allowBlank ? ' nebo začni prázdným plátnem' : ''}.</span>
            )}
          </div>
        )}
      </div>

      <div className="grid md:grid-cols-[230px_1fr] gap-4">
        {/* seznam šablon */}
        <nav aria-label="Šablony" className="flex flex-col gap-3 max-h-[46vh] md:max-h-[52vh] overflow-y-auto pr-1">
          {allowBlank && (
            <SourceButton active={source.kind === 'blank'} onClick={() => setSource({ kind: 'blank' })} title="Prázdné plátno" sub="Nakreslím od nuly" />
          )}
          {mine.length > 0 && (
            <div className="flex flex-col gap-1">
              <div className="eyebrow">Moje šablony</div>
              {mine.map((m) => (
                <div key={m.id} className="flex items-stretch gap-1">
                  <SourceButton active={source.kind === 'mine' && source.id === m.id} onClick={() => setSource({ kind: 'mine', id: m.id })} title={m.name} sub={profName(m.profession)} icon={<Star size={14} className="text-accent" />} />
                  <button
                    className="icon-btn min-w-[40px] text-mute"
                    aria-label={`Smazat šablonu ${m.name}`}
                    title="Smazat vlastní šablonu"
                    onClick={() => {
                      if (!confirm(`Smazat vlastní šablonu „${m.name}“?`)) return;
                      deleteMyTemplate(m.id);
                      setMine(myTemplates());
                      if (source.kind === 'mine' && source.id === m.id) setSource(allowBlank ? { kind: 'blank' } : { kind: 'tpl', id: firstTpl.id });
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {groups.map((g) => (
            <div key={g.id} className="flex flex-col gap-1">
              <div className={`eyebrow ${g.id === profession ? '' : 'text-mute'}`}>{g.name}</div>
              {g.items.map((t) => (
                <SourceButton key={t.id} active={tpl?.id === t.id} onClick={() => selectTemplate(t)} title={t.name} sub={counts[t.id] ? `použito ${counts[t.id]}×` : undefined} />
              ))}
            </div>
          ))}
        </nav>

        {/* detail */}
        <div className="min-w-0">
          {source.kind === 'blank' && (
            <div className="border border-dashed border-line p-6 text-center text-mute">
              <div className="t-head text-xl text-ink mb-1">Prázdné plátno</div>
              Začneš od nuly – šablonu můžeš vložit kdykoli později z lišty nástrojů.
            </div>
          )}
          {my && (
            <div className="space-y-3">
              <div>
                <div className="t-head text-xl">{my.name}</div>
                <p className="text-sm text-mute">Vlastní šablona · {profName(my.profession)} · {my.entities.length} prvků. Vloží se tak, jak byla uložena – rozměry pak upravíš kótováním.</p>
              </div>
              <Preview entities={my.entities} />
            </div>
          )}
          {tpl && (
            <div className="space-y-3">
              <div>
                <div className="t-head text-xl leading-tight">{tpl.name}</div>
                <p className="text-sm text-mute">{tpl.description}</p>
              </div>
              <div>
                <div className="label">Varianta</div>
                <div className="flex flex-wrap gap-1.5">
                  {tpl.presets.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => selectTemplate(tpl, p)}
                      title={p.description}
                      className={`border px-3 py-1.5 text-left text-[13px] leading-tight ${presetId === p.id ? 'border-accent bg-accent/10' : 'border-line hover:border-mute'}`}
                    >
                      <span className="font-bold block">{p.name}</span>
                      <span className="text-mute text-[11px]">{p.description}</span>
                    </button>
                  ))}
                </div>
              </div>
              <Questions tpl={tpl} values={values} set={set} />
              {templateWarnings(tpl, values).map((w) => (
                <p key={w} className="flex items-start gap-2 text-sm border-l-4 border-warn bg-warn/10 px-3 py-2">
                  <AlertTriangle size={16} className="text-warn shrink-0 mt-0.5" />
                  {w}
                </p>
              ))}
              <Preview entities={entities} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SourceButton({ active, onClick, title, sub, icon }: { active: boolean; onClick: () => void; title: string; sub?: string; icon?: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={active} className={`flex-1 text-left border-l-[3px] px-3 py-2 min-h-[44px] ${active ? 'border-accent bg-raised' : 'border-transparent hover:bg-raised'}`}>
      <span className="font-bold flex items-center gap-1.5 leading-tight">
        {icon}
        {title}
      </span>
      {sub && <span className="block text-[11px] text-mute">{sub}</span>}
    </button>
  );
}

/** Jen otázky, které pro dosavadní odpovědi dávají smysl. */
function Questions({ tpl, values, set }: { tpl: TemplateDef; values: TemplateValues; set: (k: string, v: TemplateValues[string]) => void }) {
  const ps = visibleParams(tpl, values);
  const nums = ps.filter((p) => p.kind === 'number');
  const choices = ps.filter((p) => p.kind === 'choice');
  const toggles = ps.filter((p) => p.kind === 'toggle');
  return (
    <div className="space-y-3">
      {choices.map((p) => (
        <div key={p.key}>
          <div className="label">{p.label}</div>
          <Segmented size="sm" label={p.label} value={String(values[p.key])} options={p.options} onChange={(v) => set(p.key, v)} />
          {p.hint && <p className="text-xs text-mute mt-1">{p.hint}</p>}
        </div>
      ))}
      {nums.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
          {nums.map((p) => (
            <NumField key={p.key} label={p.label} unit={p.unit} value={Number(values[p.key])} min={p.min} hint={p.hint} onChange={(v) => set(p.key, v)} />
          ))}
        </div>
      )}
      {toggles.length > 0 && (
        <div className="grid sm:grid-cols-2 gap-x-6 border-t border-line pt-1">
          {toggles.map((p) => (
            <div key={p.key}>
              <Switch checked={values[p.key] === true} onChange={(v) => set(p.key, v)} label={p.label} />
              {p.hint && values[p.key] === true && <p className="text-xs text-mute -mt-1 mb-1">{p.hint}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Preview({ entities }: { entities: Entity[] }) {
  const drawing = useMemo(() => ({ ...emptyDrawing(), entities }), [entities]);
  if (!entities.length) return null;
  return (
    <figure className="bg-[rgb(var(--paper))]" aria-label="Náhled šablony">
      <StaticDrawing drawing={drawing} width={640} height={260} opts={{ showDims: true, showPins: false, showLabels: true, markUndimensioned: false, showCollisions: false, showModules: false, cleanDims: true }} />
    </figure>
  );
}

function startValues(t: TemplateDef): TemplateValues {
  return normalizeValues(t, { ...defaultValues(t), ...(lastValues(t.id) ?? {}) });
}

/** Vlastní profese první, uvnitř podle četnosti použití. */
function sortTemplates(profession: Profession, counts: Record<string, number>): TemplateDef[] {
  return [...TEMPLATES].sort((a, b) => Number(b.profession === profession) - Number(a.profession === profession) || (counts[b.id] ?? 0) - (counts[a.id] ?? 0));
}

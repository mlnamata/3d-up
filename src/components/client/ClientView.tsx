import { useMemo, useState } from 'react';
import { FileText, Wrench, FileSpreadsheet, DatabaseBackup, PenLine, ShieldAlert, ShieldCheck, ListOrdered } from 'lucide-react';
import { useProjects } from '../../store/projectStore';
import { useProduction } from '../production/ProductionView';
import { priceBom, clientBreakdown } from '../../engines/pricing';
import { fingerprint, fixedExtras } from '../../engines';
import { Field, Modal, NumField, Section } from '../ui';
import { czk, dateTime, num } from '../../lib/format';
import { SignaturePad } from './SignaturePad';
import { ClientPdf, ExportPreview, WorkshopPdf } from './ExportPreview';
import { downloadText, slug } from '../../lib/download';
import { bomCsv, cutListCsv } from './exportData';
import { toast } from '../../store/uiStore';
import type { PriceItem } from '../../types';

export function ClientView() {
  const data = useProduction();
  const patch = useProjects((s) => s.patch);
  const [preview, setPreview] = useState<'client' | 'workshop' | null>(null);
  const [priceEditor, setPriceEditor] = useState(false);
  const [sig, setSig] = useState<string | null>(null);
  const [signer, setSigner] = useState('');
  const pricing = useMemo(() => (data ? priceBom(data.result.bom, data.project.priceList, data.project.vatPct, fixedExtras()) : null), [data]);
  if (!data || !pricing) return null;
  const { project, result } = data;
  const fp = fingerprint(project);
  const signed = project.signature;
  const sigValid = signed && signed.fingerprint === fp;
  const margin = pricing.priceNoVat - pricing.costTotal;

  const sign = () => {
    if (!sig) return;
    patch((p) => ({ ...p, signature: { dataUrl: sig, signer: signer || p.client.name || 'Klient', signedAt: Date.now(), fingerprint: fp } }));
    setSig(null);
    toast('Podpis uložen s časovým razítkem.', 'ok');
  };
  const setClient = (k: keyof typeof project.client, v: string) => patch((p) => ({ ...p, client: { ...p.client, [k]: v } }));

  return (
    <div className="flex flex-1 min-h-0">
      {/* ----------------------------------------------- živá kalkulace */}
      <aside className="w-[360px] shrink-0 border-r border-line bg-panel overflow-y-auto px-4">
        <Section title="Orientační kalkulace">
          <div className="text-[12px] text-mute font-semibold uppercase">Cena pro klienta s DPH</div>
          <div className="text-4xl font-extrabold tnum text-accent leading-tight">{czk(pricing.priceWithVat)}</div>
          <div className="text-sm text-mute tnum">bez DPH {czk(pricing.priceNoVat)}</div>
          <table className="w-full text-sm tnum mt-3">
            <tbody>
              {clientBreakdown(pricing).map((b) => (
                <tr key={b.label}>
                  <td className="py-1">{b.label}</td>
                  <td className="py-1 text-right font-semibold">{czk(b.value)}</td>
                </tr>
              ))}
              <tr className="border-t border-line">
                <td className="py-1">DPH</td>
                <td className="py-1 text-right">
                  <select className="bg-transparent font-semibold text-right" value={project.vatPct} onChange={(e) => patch((p) => ({ ...p, vatPct: Number(e.target.value) }))} aria-label="Sazba DPH">
                    {[0, 12, 21].map((v) => (
                      <option key={v} value={v}>{v} %</option>
                    ))}
                  </select>
                </td>
              </tr>
            </tbody>
          </table>
          <div className="card bg-raised px-3 py-2 mt-3 text-sm tnum">
            <div className="flex justify-between"><span className="text-mute">Nákupní náklady (interní)</span><b>{czk(pricing.costTotal)}</b></div>
            <div className="flex justify-between"><span className="text-mute">Marže</span><b className={margin >= 0 ? 'text-ok' : 'text-bad'}>{czk(margin)}</b></div>
          </div>
          {pricing.missingKeys.length > 0 && <p className="text-warn text-sm mt-2">Chybí ceny pro: {pricing.missingKeys.join(', ')}</p>}
          <button className="btn w-full mt-3" onClick={() => setPriceEditor(true)}>
            <ListOrdered size={18} /> Upravit ceník
          </button>
        </Section>
        <Section title="Položky kalkulace">
          <ul className="text-sm space-y-1">
            {pricing.lines.map((l, i) => (
              <li key={i} className="flex justify-between gap-2 tnum">
                <span className="truncate">{l.name} <span className="text-mute">{num(l.qty, Number.isInteger(l.qty) ? 0 : 2)} {l.unit}</span></span>
                <span className="font-semibold whitespace-nowrap">{czk(l.price)}</span>
              </li>
            ))}
          </ul>
        </Section>
      </aside>

      {/* ----------------------------------------------- souhrn, podpis, exporty */}
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-[980px] mx-auto p-4 grid lg:grid-cols-2 gap-4">
          <div className="card p-4">
            <h2 className="font-bold text-lg mb-3">Klient</h2>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Jméno / firma"><input className="field" defaultValue={project.client.name} onBlur={(e) => setClient('name', e.target.value)} /></Field>
              <Field label="Telefon"><input className="field" inputMode="tel" defaultValue={project.client.phone} onBlur={(e) => setClient('phone', e.target.value)} /></Field>
              <Field label="Adresa stavby"><input className="field" defaultValue={project.client.address} onBlur={(e) => setClient('address', e.target.value)} /></Field>
              <Field label="E-mail"><input className="field" inputMode="email" defaultValue={project.client.email} onBlur={(e) => setClient('email', e.target.value)} /></Field>
            </div>
          </div>

          <div className="card p-4">
            <h2 className="font-bold text-lg mb-3">Exporty</h2>
            <div className="grid grid-cols-2 gap-2">
              <button className="btn h-auto py-3 flex-col items-start text-left" onClick={() => setPreview('client')}>
                <span className="flex items-center gap-2"><FileText size={20} /> PDF pro klienta</span>
                <span className="text-xs text-mute font-normal whitespace-normal">Náhled, rozměry, materiály, cena, podpis</span>
              </button>
              <button className="btn h-auto py-3 flex-col items-start text-left" onClick={() => setPreview('workshop')}>
                <span className="flex items-center gap-2"><Wrench size={20} /> PDF pro dílnu</span>
                <span className="text-xs text-mute font-normal whitespace-normal">Všechny kóty, odchylky, fotopiny, nářez, kusovník</span>
              </button>
              <button className="btn h-auto py-3 flex-col items-start text-left" onClick={() => { downloadText(cutListCsv(project, result), `${slug(project.name)}-dilce.csv`, 'text/csv;charset=utf-8'); downloadText(bomCsv(project, result), `${slug(project.name)}-kusovnik.csv`, 'text/csv;charset=utf-8'); }}>
                <span className="flex items-center gap-2"><FileSpreadsheet size={20} /> CSV pro výrobu</span>
                <span className="text-xs text-mute font-normal whitespace-normal">Dílce + kusovník (Excel, optimalizátor)</span>
              </button>
              <button className="btn h-auto py-3 flex-col items-start text-left" onClick={() => downloadText(JSON.stringify(project), `${slug(project.name)}.zamer.json`, 'application/json')}>
                <span className="flex items-center gap-2"><DatabaseBackup size={20} /> Záloha zakázky</span>
                <span className="text-xs text-mute font-normal whitespace-normal">Celá zakázka vč. fotek (JSON)</span>
              </button>
            </div>
          </div>

          <div className="card p-4 lg:col-span-2">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="font-bold text-lg">Souhlas klienta s rozměry, rozvržením a dekorem</h2>
              {signed && (sigValid ? <span className="chip text-ok border-ok"><ShieldCheck size={14} /> Podepsáno</span> : <span className="chip text-bad border-bad"><ShieldAlert size={14} /> Podpis neplatný</span>)}
            </div>
            {signed && (
              <div className={`rounded-xl border p-3 mb-4 ${sigValid ? 'border-line' : 'border-bad'}`}>
                <img src={signed.dataUrl} alt="Podpis klienta" className="max-h-28 bg-white rounded" />
                <div className="text-sm mt-2">
                  <b>{signed.signer}</b> · {dateTime(signed.signedAt)} · otisk <span className="font-mono">{signed.fingerprint}</span>
                </div>
                {!sigValid && <p className="text-bad font-semibold text-sm mt-1">Výkres nebo nastavení se po podpisu změnily (aktuální otisk {fp}). Nech klienta podepsat znovu.</p>}
                <button className="btn btn-sm btn-danger mt-2" onClick={() => confirm('Odstranit podpis klienta?') && patch((p) => ({ ...p, signature: undefined }))}>Odstranit podpis</button>
              </div>
            )}
            {(!signed || !sigValid) && (
              <div className="grid md:grid-cols-[1fr_260px] gap-4">
                <SignaturePad onChange={setSig} />
                <div className="space-y-3">
                  <Field label="Jméno podepisujícího"><input className="field" value={signer} placeholder={project.client.name || 'Jméno a příjmení'} onChange={(e) => setSigner(e.target.value)} /></Field>
                  <p className="text-xs text-mute">Podpis se uloží s časovým razítkem a otiskem zakázky. Změna výkresu podpis zneplatní.</p>
                  <button className="btn btn-primary w-full" disabled={!sig} onClick={sign}>
                    <PenLine size={18} /> Potvrdit a podepsat
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {priceEditor && <PriceListEditor items={project.priceList} onClose={() => setPriceEditor(false)} onChange={(priceList) => patch((p) => ({ ...p, priceList }))} />}
      {preview === 'client' && (
        <ExportPreview title="PDF pro klienta" onClose={() => setPreview(null)}>
          <ClientPdf project={project} pricing={pricing} />
        </ExportPreview>
      )}
      {preview === 'workshop' && (
        <ExportPreview title="PDF pro výrobu (dílna)" onClose={() => setPreview(null)}>
          <WorkshopPdf project={project} result={result} />
        </ExportPreview>
      )}
    </div>
  );
}

function PriceListEditor({ items, onChange, onClose }: { items: PriceItem[]; onChange: (p: PriceItem[]) => void; onClose: () => void }) {
  const [filter, setFilter] = useState('');
  const set = (key: string, p: Partial<PriceItem>) => onChange(items.map((i) => (i.key === key ? { ...i, ...p } : i)));
  const shown = items.filter((i) => i.name.toLowerCase().includes(filter.toLowerCase()));
  return (
    <Modal title="Ceník (nákupní ceny bez DPH)" onClose={onClose} wide footer={<button className="btn btn-primary" onClick={onClose}>Hotovo</button>}>
      <input className="field mb-3" placeholder="Hledat položku…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <table className="tbl">
        <thead>
          <tr>
            <th>Položka</th>
            <th>Jedn.</th>
            <th className="w-36">Nákup Kč</th>
            <th className="w-32">Přirážka %</th>
            <th className="text-right">Prodej</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((i) => (
            <tr key={i.key}>
              <td className="font-semibold">{i.name}</td>
              <td>{i.unit}</td>
              <td><PriceInput value={i.cost} onChange={(v) => set(i.key, { cost: v })} label={`Nákupní cena ${i.name}`} /></td>
              <td><PriceInput value={i.markup} onChange={(v) => set(i.key, { markup: v })} label={`Přirážka ${i.name}`} /></td>
              <td className="text-right tnum font-semibold">{num(i.cost * (1 + i.markup / 100), 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}

const PriceInput = ({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) => (
  <div className="[&_.label]:sr-only">
    <NumField label={label} value={value} onChange={onChange} unit="" min={0} />
  </div>
);

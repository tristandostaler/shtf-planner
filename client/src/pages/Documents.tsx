import { useState } from 'react';
import { Plus, FileText, Sparkles, Printer, Backpack, HardDrive, CheckCircle2, Vault as VaultIcon, Upload } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useRows, updateRow, refresh } from '../lib/store';
import { api, uid } from '../lib/api';
import { PageHead, Empty, Bar, Seg, toast, toastError } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { groupBy, PRIORITY_ORDER, relDate } from '../lib/format';
import { askAssistant, usePageContext } from '../App';
import { choiceIcon } from '../lib/choices';
import { useVault, uploadFiles } from '../lib/vault';
import { UploadProgressBar } from './Vault';

const FIELDS = ['name', 'category', 'priority', 'why', 'printed', 'copies', 'in_go_bag', 'digital_backup', 'location', 'last_reviewed', 'notes'];

function Toggle({ on, onClick, icon, label }: { on: boolean; onClick: () => void; icon: any; label: string }) {
  const Icon = icon;
  return (
    <button className={`chip ${on ? 'on' : ''}`} style={on ? { background: 'var(--green)', borderColor: 'var(--green)', color: '#0b130a' } : {}}
      onClick={(e) => { e.stopPropagation(); onClick(); }} aria-pressed={on} title={label}>
      <Icon size={14} /> <span className="hide-mobile">{label}</span>
    </button>
  );
}

export default function Documents() {
  const docs = useRows('documents');
  const vault = useVault();
  const inVault = (d: any) => vault?.byDocument?.[d.id] || 0;
  const hasDigital = (d: any) => !!d.digital_backup || inVault(d) > 0;
  const [edit, setEdit] = useState<any>(null);
  const [filter, setFilter] = useState<'all' | 'todo' | 'done'>('all');
  usePageContext(`Documents to print (${docs.length} documents)`);
  const printed = docs.filter((d: any) => d.printed).length;
  const bag = docs.filter((d: any) => d.in_go_bag).length;
  const digital = docs.filter(hasDigital).length;
  const complete = (d: any) => d.printed && d.in_go_bag && hasDigital(d);
  const shown = docs.filter((d: any) => filter === 'all' || (filter === 'done' ? complete(d) : !complete(d)));
  const groups = groupBy([...shown].sort((a: any, b: any) => (PRIORITY_ORDER[a.priority] ?? 2) - (PRIORITY_ORDER[b.priority] ?? 2)), (d: any) => d.category);

  const addEssentials = async () => {
    try {
      const b = uid();
      const r = await api('/templates/apply', { body: { type: 'bundle', key: 'documents' }, batch: b });
      await refresh(['documents']);
      toast(r.created ? `Added ${r.created} essential documents` : 'You already have all the essentials', { batch: r.created ? b : undefined });
    } catch (e) { toastError(e); }
  };
  const toggle = (d: any, k: string) => updateRow('documents', d.id, { [k]: !d[k] }).catch(toastError);
  const pickFor = (d: any) => {
    const input = document.createElement('input');
    input.type = 'file'; input.multiple = true;
    input.onchange = async () => {
      try {
        if (await uploadFiles(Array.from(input.files || []), d.id)) toast(`Encrypted and stored in the vault for ${d.name}`);
      } catch (e) { toastError(e); }
    };
    input.click();
  };

  return (
    <div className="page">
      <PageHead eyebrow={<><FileText size={14} /> Stock</>} title="Documents" sub="What to print, keep in your go-bag, and back up digitally. Phones die and networks fail — paper doesn’t."
        actions={<>
          <button className="btn" onClick={() => askAssistant('Which documents should my household print and keep in the go-bag? Add any that are missing for our situation (kids, pets, medical needs, property).')}><Sparkles size={16} /> Tailor</button>
          <button className="btn icon" onClick={() => window.print()} aria-label="Print checklist" title="Print checklist"><Printer size={16} /></button>
          <button className="btn primary" onClick={() => setEdit({})}><Plus size={16} /> Add</button>
        </>} />

      <UploadProgressBar />
      {docs.length > 0 && (
        <div className="grid c3" style={{ marginBottom: 16 }}>
          {[
            { label: 'Printed', icon: Printer, n: printed },
            { label: 'In go-bag', icon: Backpack, n: bag },
            { label: 'Digital backup', icon: HardDrive, n: digital },
          ].map((x) => (
            <div key={x.label} className="card stat">
              <div className="k"><x.icon size={14} /> {x.label}</div>
              <div className="v">{x.n}<small>/ {docs.length}</small></div>
              <Bar thin value={x.n / docs.length} cls={x.n === docs.length ? 'green' : ''} />
            </div>
          ))}
        </div>
      )}

      {docs.length === 0 ? (
        <div className="card"><Empty icon="📄" title="No documents tracked" text={`Add the ${34} documents emergency agencies recommend keeping copies of: IDs, insurance, medical lists, deeds, maps and more.`} action={<button className="btn primary" onClick={addEssentials}><Sparkles size={16} /> Add essential documents</button>} /></div>
      ) : (
        <>
          <div className="row wrap no-print" style={{ marginBottom: 12 }}>
            <Seg value={filter} onChange={(v) => setFilter(v as any)} options={[{ value: 'all', label: 'All' }, { value: 'todo', label: 'Incomplete' }, { value: 'done', label: 'Complete' }]} />
            <span className="spacer" />
            <button className="btn sm ghost" onClick={addEssentials}><Plus size={14} /> Add missing essentials</button>
          </div>
          <div className="card flush">
            {[...groups.entries()].map(([g, rows]) => (
              <div key={g}>
                <div className="group-head">{choiceIcon(null, 'document_category', g)} {g}<span className="n">{rows.filter(complete).length}/{rows.length} complete</span></div>
                {rows.map((d: any) => (
                  <div key={d.id} className="item-row" style={{ cursor: 'pointer', flexWrap: 'wrap' }} onClick={() => setEdit(d)}>
                    {complete(d) ? <CheckCircle2 size={20} color="var(--green)" /> : <span className={`dot prio-${d.priority}`} style={{ margin: '0 6px' }} />}
                    <div className="grow" style={{ minWidth: 200 }}>
                      <div className="title">{d.name} {d.priority === 'critical' && <span className="badge red" style={{ marginLeft: 6 }}>critical</span>}</div>
                      <div className="meta">{d.why && <span>{d.why}</span>}{d.location && <span>📍 {d.location}</span>}{d.last_reviewed && <span>Reviewed {relDate(d.last_reviewed)}</span>}{d.copies > 0 && <span>{d.copies} copies</span>}</div>
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <Toggle on={d.printed} onClick={() => toggle(d, 'printed')} icon={Printer} label="Printed" />
                      <Toggle on={d.in_go_bag} onClick={() => toggle(d, 'in_go_bag')} icon={Backpack} label="Go-bag" />
                      {inVault(d) > 0
                        ? <Link to={`/vault?doc=${d.id}`} className="chip on" style={{ background: 'var(--green)', borderColor: 'var(--green)', color: '#0b130a' }} onClick={(e) => e.stopPropagation()} title={`${inVault(d)} file${inVault(d) === 1 ? '' : 's'} in the vault`}><VaultIcon size={14} /> <span className="hide-mobile">Vault · {inVault(d)}</span></Link>
                        : <Toggle on={d.digital_backup} onClick={() => toggle(d, 'digital_backup')} icon={HardDrive} label="Digital" />}
                      {vault?.configured && <button className="chip" title="Add a scan to the vault" aria-label={`Add a scan of ${d.name} to the vault`} onClick={(e) => { e.stopPropagation(); pickFor(d); }}><Upload size={14} /></button>}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <p className="tiny muted mt-16">Tip: keep originals in a fireproof/waterproof safe, printed copies in a zip bag in each go-bag, and scans in the password-protected <Link to="/vault" style={{ color: 'var(--accent)' }}>document vault</Link> (a file there counts as a digital backup) or on an encrypted USB. Store one copy off-site with a trusted out-of-area contact.</p>
        </>
      )}
      {edit && <RecordForm collection="documents" record={edit.id ? edit : undefined} fields={FIELDS} onClose={() => setEdit(null)} />}
    </div>
  );
}

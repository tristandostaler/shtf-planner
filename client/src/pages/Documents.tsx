import { useState } from 'react';
import { Plus, FileText, Sparkles, Printer, Backpack, HardDrive, CheckCircle2, Vault as VaultIcon, Upload, Lock } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useRows, updateRow, refresh } from '../lib/store';
import { api, uid } from '../lib/api';
import { PageHead, Empty, Bar, Seg, toast, toastError } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { groupBy, PRIORITY_ORDER, relDate } from '../lib/format';
import { printOrSave, pdfName } from '../lib/print';
import { askAssistant, usePageContext } from '../App';
import { choiceIcon } from '../lib/choices';
import { useVault, uploadFiles } from '../lib/vault';
import { UploadProgressBar } from './Vault';
import { DOC_CHECKS, DOC_CHECK_LABEL, docApplies, docSkipped, type DocCheck } from '../lib/docChecks';

const FIELDS = ['name', 'category', 'priority', 'why', 'not_needed', 'printed', 'copies', 'in_go_bag', 'digital_backup', 'in_safe', 'location', 'last_reviewed', 'notes'];
const ICON: Record<DocCheck, any> = { printed: Printer, in_go_bag: Backpack, digital_backup: HardDrive, in_safe: Lock };
// A check hidden in the form when the document does not need it (copies go with printing).
const CHECK_OF: Record<string, DocCheck> = { printed: 'printed', copies: 'printed', in_go_bag: 'in_go_bag', digital_backup: 'digital_backup', in_safe: 'in_safe' };

function Toggle({ on, onClick, icon, label, skipped }: { on: boolean; onClick: () => void; icon: any; label: string; skipped?: boolean }) {
  const Icon = icon;
  const style = skipped ? { borderStyle: 'dashed', opacity: 0.45 } : on ? { background: 'var(--green)', borderColor: 'var(--green)', color: '#0b130a' } : {};
  return (
    <button className={`chip ${on && !skipped ? 'on' : ''}`} style={style}
      onClick={(e) => { e.stopPropagation(); onClick(); }} aria-pressed={on && !skipped}
      title={skipped ? `${label}: not needed for this document (click to track it)` : label}>
      <Icon size={14} /> <span className="hide-mobile">{label}</span>
    </button>
  );
}

/** Which checks apply to a document; turning one off leaves it out of the score. */
function ChecksEditor({ draft, set }: { draft: any; set: (k: string, v: any) => void }) {
  const skip = docSkipped(draft);
  return (
    <div className="chips">
      {DOC_CHECKS.map((k) => {
        const Icon = ICON[k];
        const on = !skip.includes(k);
        return (
          <button key={k} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on}
            onClick={() => set('not_needed', on ? [...skip, k] : skip.filter((x) => x !== k))}>
            <Icon size={14} /> {DOC_CHECK_LABEL[k]}
          </button>
        );
      })}
    </div>
  );
}

export default function Documents() {
  const docs = useRows('documents');
  const vault = useVault();
  const inVault = (d: any) => vault?.byDocument?.[d.id] || 0;
  const hasDigital = (d: any) => !!d.digital_backup || inVault(d) > 0;
  const [edit, setEdit] = useState<any>(null);
  const [filter, setFilter] = useState<'all' | 'todo' | 'done'>('all');
  const [params, setParams] = useSearchParams();
  const missing = (DOC_CHECKS as readonly string[]).includes(params.get('missing') || '') ? params.get('missing') as DocCheck : null;
  const toggleMissing = (k: DocCheck) => setParams(missing === k ? {} : { missing: k }, { replace: true });
  usePageContext(`Documents to print (${docs.length} documents)`);
  const done = (d: any, k: DocCheck) => (k === 'digital_backup' ? hasDigital(d) : !!d[k]);
  const complete = (d: any) => DOC_CHECKS.every((k) => !docApplies(d, k) || done(d, k));
  const stats = DOC_CHECKS.map((k) => {
    const rows = docs.filter((d: any) => docApplies(d, k));
    return { key: k, label: k === 'printed' ? 'Printed' : k === 'in_go_bag' ? 'In go-bag' : k === 'digital_backup' ? 'Digital backup' : 'In safe', icon: ICON[k], n: rows.filter((d: any) => done(d, k)).length, of: rows.length };
  }).filter((x) => x.of > 0);
  const shown = docs.filter((d: any) => (filter === 'all' || (filter === 'done' ? complete(d) : !complete(d)))
    && (!missing || (docApplies(d, missing) && !done(d, missing))));
  const allHave = !!missing && filter !== 'done';
  const groups = groupBy([...shown].sort((a: any, b: any) => (PRIORITY_ORDER[a.priority] ?? 2) - (PRIORITY_ORDER[b.priority] ?? 2)), (d: any) => d.category);

  const addEssentials = async () => {
    try {
      const b = uid();
      const r = await api('/templates/apply', { body: { type: 'bundle', key: 'documents' }, batch: b });
      await refresh(['documents']);
      toast(r.created ? `Added ${r.created} essential documents` : 'You already have all the essentials', { batch: r.created ? b : undefined });
    } catch (e) { toastError(e); }
  };
  const toggle = (d: any, k: DocCheck) => {
    // A check the document skipped is tracked again (and ticked) when its chip is clicked.
    const patch = docApplies(d, k) ? { [k]: !d[k] } : { [k]: true, not_needed: docSkipped(d).filter((x) => x !== k) };
    updateRow('documents', d.id, patch).catch(toastError);
  };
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
          <button className="btn icon" onClick={() => printOrSave(null, pdfName('documents-checklist'))} aria-label="Print checklist" title="Print checklist"><Printer size={16} /></button>
          <button className="btn primary" onClick={() => setEdit({})}><Plus size={16} /> Add</button>
        </>} />

      <UploadProgressBar />
      {docs.length > 0 && (
        <div className={`grid ${stats.length === 4 ? 'c4' : 'c3'}`} style={{ marginBottom: 16 }}>
          {stats.map((x) => (
            <button key={x.key} className={`card stat link ${missing === x.key ? 'on' : ''}`} style={{ textAlign: 'left' }} onClick={() => toggleMissing(x.key)}
              aria-pressed={missing === x.key} title={missing === x.key ? 'Show all documents' : `Show documents missing “${x.label}”`}>
              <div className="k"><x.icon size={14} /> {x.label}</div>
              <div className="v">{x.n}<small>/ {x.of}</small></div>
              <Bar thin value={x.n / x.of} cls={x.n === x.of ? 'green' : ''} />
              <div className="s no-print">{missing === x.key ? `Showing ${x.of - x.n} missing · tap to clear` : x.n < x.of ? 'Tap to show missing' : 'All done'}</div>
            </button>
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
          {shown.length === 0 && <div className="card"><Empty icon={allHave ? '✅' : '🔍'} title={allHave ? `Nothing missing “${stats.find((x) => x.key === missing)?.label}”` : 'Nothing matches'} text={allHave ? 'Every document that needs this step has it.' : 'Try another filter.'} action={allHave ? <button className="btn" onClick={() => setParams({}, { replace: true })}>Show all</button> : undefined} /></div>}
          {shown.length > 0 && <div className="card flush">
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
                      {DOC_CHECKS.map((k) => (k === 'digital_backup' && inVault(d) > 0
                        ? <Link key={k} to={`/vault?doc=${d.id}`} className="chip on" style={{ background: 'var(--green)', borderColor: 'var(--green)', color: '#0b130a' }} onClick={(e) => e.stopPropagation()} title={`${inVault(d)} file${inVault(d) === 1 ? '' : 's'} in the vault`}><VaultIcon size={14} /> <span className="hide-mobile">Vault · {inVault(d)}</span></Link>
                        : <Toggle key={k} on={!!d[k]} skipped={!docApplies(d, k)} onClick={() => toggle(d, k)} icon={ICON[k]} label={DOC_CHECK_LABEL[k]} />))}
                      {vault?.configured && <button className="chip" title="Add a scan to the vault" aria-label={`Add a scan of ${d.name} to the vault`} onClick={(e) => { e.stopPropagation(); pickFor(d); }}><Upload size={14} /></button>}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>}
          <p className="tiny muted mt-16">Tip: keep originals in a fireproof/waterproof safe (tick <b>Safe</b>; things you will never print, like spare keys, can skip <b>Printed</b> in their edit form), printed copies in a zip bag in each go-bag, and scans in the password-protected <Link to="/vault" style={{ color: 'var(--accent)' }}>document vault</Link> (a file there counts as a digital backup) or on an encrypted USB. Store one copy off-site with a trusted out-of-area contact.</p>
        </>
      )}
      {edit && <RecordForm collection="documents" record={edit.id ? edit : undefined} fields={FIELDS} onClose={() => setEdit(null)}
        visible={(k, draft) => !CHECK_OF[k] || docApplies(draft, CHECK_OF[k])}
        hints={{ not_needed: 'Turn off what you will not do for this document (a key is not printed, a map needs no safe). Checks that are off do not count against your score.' }}
        custom={{ not_needed: (draft, set) => <ChecksEditor draft={draft} set={set} /> }} />}
    </div>
  );
}

// Recovery & claims: the damage, expense and claim entries of the crisis log, with totals and follow-ups, and the recovery checklist.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { HandCoins, Plus, ListChecks, Printer } from 'lucide-react';
import { useRows, useSettings, updateRow, refresh } from '../lib/store';
import { api, uid } from '../lib/api';
import { PageHead, Empty, Check, toast, toastError } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { KIND_ICON, RECOVERY_KINDS, logTime } from '../components/CrisisLog';
import { fmtNum, todayStr } from '../lib/format';
import { usePageContext } from '../App';
import { printOrSave, pdfName } from '../lib/print';

const FIELDS = ['kind', 'text', 'amount', 'reference', 'who', 'at', 'follow_up', 'resolved', 'scenario_id'];
const GROUPS = [
  { kind: 'claim', title: 'Claims', empty: 'Insurance, government or aid claims: number, who you spoke to, when to call back.' },
  { kind: 'expense', title: 'Expenses', empty: 'Lodging, meals, fuel, repairs, tools. Keep the receipts.' },
  { kind: 'damage', title: 'Damage', empty: 'What was damaged, with an estimate. Take photos before you clean up.' },
];

export default function Recovery() {
  const s = useSettings();
  const nav = useNavigate();
  const rows = useRows('crisis_log').filter((r: any) => RECOVERY_KINDS.includes(r.kind) || r.follow_up);
  const scenarios = useRows('scenarios');
  const recoveryList = useRows('lists').find((l: any) => /^recovery after/i.test(l.name));
  const [edit, setEdit] = useState<any>(null);
  usePageContext(`Recovery & claims (${rows.length} crisis_log entries of kind claim, expense or damage)`);
  const sum = (f: (r: any) => boolean) => rows.filter(f).reduce((t: number, r: any) => t + (r.amount || 0), 0);
  const money = (n: number) => `${fmtNum(n, 2)} ${s.currency}`;
  const today = todayStr();
  const due = rows.filter((r: any) => r.follow_up && !r.resolved).sort((a: any, b: any) => a.follow_up.localeCompare(b.follow_up));
  const active = scenarios.find((x: any) => x.active);
  const add = (kind: string) => setEdit({ kind, scenario_id: active?.id ?? null });

  const startList = async () => {
    try {
      const batch = uid();
      const r = await api('/templates/apply', { body: { type: 'list', key: 'recovery' }, batch });
      await refresh(['lists', 'list_items']);
      toast(`Added ${r.list.name}`, { batch });
      nav(`/lists/${r.list.id}`);
    } catch (e) { toastError(e); }
  };

  return (
    <div className="page">
      <PageHead back={{ to: '/scenarios', label: 'Scenarios' }} eyebrow={<><HandCoins size={14} /> Plan</>} title="Recovery & claims"
        sub="After it passes: what was damaged, what it cost, and who owes you an answer. Entries come from the crisis log."
        actions={<>
          <button className="btn icon" onClick={() => printOrSave(null, pdfName('recovery-claims'))} aria-label="Print"><Printer size={16} /></button>
          {recoveryList ? <Link className="btn" to={`/lists/${recoveryList.id}`}><ListChecks size={16} /> Recovery checklist</Link> : <button className="btn" onClick={startList}><ListChecks size={16} /> Start the recovery checklist</button>}
          <button className="btn primary" onClick={() => add('expense')}><Plus size={16} /> Add entry</button>
        </>} />

      <div className="grid c4" style={{ marginBottom: 16 }}>
        <div className="card stat"><div className="k">Spent</div><div className="v">{money(sum((r) => r.kind === 'expense'))}</div><div className="s">{money(sum((r) => r.kind === 'expense' && !r.resolved))} not reimbursed</div></div>
        <div className="card stat"><div className="k">Damage estimate</div><div className="v">{money(sum((r) => r.kind === 'damage'))}</div></div>
        <div className="card stat"><div className="k">Claimed</div><div className="v">{money(sum((r) => r.kind === 'claim'))}</div><div className="s">{rows.filter((r: any) => r.kind === 'claim' && !r.resolved).length} open</div></div>
        <div className="card stat"><div className="k">Next follow-up</div><div className="v" style={{ color: due[0] && due[0].follow_up <= today ? 'var(--red)' : undefined }}>{due[0]?.follow_up || '—'}</div><div className="s ellipsis">{due[0]?.text || 'Nothing to chase'}</div></div>
      </div>

      {GROUPS.map((g) => {
        const list = rows.filter((r: any) => r.kind === g.kind || (g.kind === 'claim' && !RECOVERY_KINDS.includes(r.kind)));
        return (
          <div className="card flush" key={g.kind} style={{ marginBottom: 16 }}>
            <div className="card-head" style={{ padding: '14px 16px 6px' }}><h2>{g.title}</h2><button className="btn sm no-print" onClick={() => add(g.kind)}><Plus size={14} /> Add</button></div>
            {list.length === 0 ? <p className="small muted" style={{ padding: '0 16px 16px' }}>{g.empty}</p> : list.map((r: any) => (
              <div key={r.id} className={`item-row ${r.resolved ? 'done' : ''}`} style={{ cursor: 'pointer' }} onClick={() => setEdit(r)}>
                <span onClick={(e) => e.stopPropagation()}><Check on={r.resolved} onChange={(v) => updateRow('crisis_log', r.id, { resolved: v }).catch(toastError)} label="Settled" /></span>
                <span>{KIND_ICON[r.kind]}</span>
                <div className="grow">
                  <div className="title" style={{ whiteSpace: 'pre-wrap' }}>{r.text}</div>
                  <div className="meta"><span>{logTime(r.at)}</span>{r.who && <span>{r.who}</span>}{r.reference && <span>#{r.reference}</span>}{r.follow_up && !r.resolved && <span style={{ color: r.follow_up <= today ? 'var(--red)' : undefined }}>follow up {r.follow_up}</span>}</div>
                </div>
                {r.amount != null && <span className="num strong small">{money(r.amount)}</span>}
              </div>
            ))}
          </div>
        );
      })}
      {rows.length === 0 && <div className="card"><Empty icon="🧾" title="Nothing logged" text="During and after an emergency, log damage, expenses and claims here. Insurers and aid programs ask for exactly this." /></div>}
      {edit && <RecordForm collection="crisis_log" record={edit} title={edit.id ? 'Edit entry' : 'New entry'} fields={FIELDS} onClose={() => setEdit(null)} />}
    </div>
  );
}

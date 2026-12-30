// Crisis log: a timestamped record kept during an emergency (check-ins, decisions, radio traffic, damage…).
import { useEffect, useState } from 'react';
import { NotebookPen, Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { fmtNum, parseNum } from '../lib/format';
import { useRows, useSettings, createRow } from '../lib/store';
import { toast, toastError } from './ui';
import { RecordForm } from './RecordForm';
import { nextCheckin } from '../lib/radio';
import { SuggestInput } from './SuggestInput';

export const LOG_KINDS: [string, string, string][] = [
  ['note', '📝', 'Note'], ['checkin', '✅', 'Check-in'], ['radio', '📻', 'Radio'], ['decision', '🧭', 'Decision'],
  ['supplies', '📦', 'Supplies'], ['medical', '🩹', 'Medical'], ['damage', '🏚️', 'Damage'], ['claim', '🧾', 'Claim'], ['expense', '💵', 'Expense'], ['other', '•', 'Other'],
];
export const KIND_ICON: Record<string, string> = Object.fromEntries(LOG_KINDS.map(([k, i]) => [k, i]));
/** Entries the Recovery & claims page follows. */
export const RECOVERY_KINDS = ['claim', 'expense', 'damage'];
const PETS = ['dog', 'cat', 'other_pet'];

export function logTime(at: string, now = new Date()) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at || '';
  const t = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === now.toDateString() ? t : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${t}`;
}
export function ago(at: string, now = new Date()) {
  const m = Math.round((now.getTime() - new Date(at).getTime()) / 60000);
  if (!Number.isFinite(m)) return '';
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min ago` : `${Math.floor(m / 1440)} d ago`;
}

export function CrisisLog({ scenarioId, limit, title = 'Crisis log' }: { scenarioId?: number | null; limit?: number; title?: string }) {
  const all = useRows('crisis_log');
  const members = useRows('members').filter((m: any) => !PETS.includes(m.kind));
  const points = useRows('meeting_points');
  const channels = useRows('radio_channels');
  const s = useSettings();
  const [kind, setKind] = useState('note');
  const [text, setText] = useState('');
  const [who, setWho] = useState('');
  const [place, setPlace] = useState('');
  const [channel, setChannel] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<any>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);

  const rows = scenarioId ? all.filter((r: any) => r.scenario_id === scenarioId || r.scenario_id == null) : all;
  const shown = limit ? rows.slice(0, limit) : rows;
  const nx = nextCheckin(Array.isArray(s.checkins) ? s.checkins : [], now);
  const lastCheckin = (name: string) => rows.find((r: any) => r.kind === 'checkin' && r.who === name);

  const add = async (data: any) => {
    try {
      const { batch } = await createRow('crisis_log', { scenario_id: scenarioId ?? null, ...data });
      toast('Logged', { batch });
      return true;
    } catch (e) { toastError(e); return false; }
  };
  const submit = async () => {
    if (!text.trim() || busy) return;
    const cost = RECOVERY_KINDS.includes(kind) ? parseNum(amount, { money: true }) : null;
    if (Number.isNaN(cost)) return toastError(new Error(`“${amount}” is not an amount. Write it like 1200.50`));
    setBusy(true);
    const ok = await add({ kind, text: text.trim(), who: who.trim() || null, place: place.trim() || null, channel: channel.trim() || null, amount: cost });
    setBusy(false);
    if (!ok) return; // what was typed stays, to try again
    setText(''); setWho(''); setPlace(''); setAmount('');
  };
  const checkIn = (name: string) => add({ kind: 'checkin', who: name, text: `${name} checked in`, channel: nx?.c.channel || null });

  return (
    <div className="card col" style={{ gap: 12 }}>
      <div className="row"><h3 className="grow"><NotebookPen size={16} style={{ verticalAlign: -3 }} /> {title}</h3><span className="tiny muted">{rows.length} entries</span></div>

      {members.length > 0 && (
        <div className="row wrap" style={{ gap: 6 }}>
          {members.map((m: any) => {
            const last = lastCheckin(m.name);
            return (
              <button key={m.id} className="btn sm" onClick={() => checkIn(m.name)} title={`Log that ${m.name} checked in`}>
                <Check size={14} /> {m.name}{last ? <span className="tiny muted"> · {ago(last.at, now)}</span> : <span className="tiny muted"> · not yet</span>}
              </button>
            );
          })}
        </div>
      )}

      <div className="chips">{LOG_KINDS.map(([k, i, l]) => <button key={k} className={`chip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{i} {l}</button>)}</div>
      <textarea className="input" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="What happened? (Enter to log, Shift+Enter for a new line)"
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} aria-label="Log entry" />
      <div className="row wrap" style={{ gap: 6 }}>
        <SuggestInput className="input sm" options={members.map((x: any) => ({ value: x.name }))} value={who} onValue={setWho} placeholder={kind === 'radio' ? 'station / call sign' : 'who'} style={{ width: 140 }} aria-label="Who" />
        <SuggestInput className="input sm" options={points.map((x: any) => ({ value: x.name }))} value={place} onValue={setPlace} placeholder="where" style={{ width: 140 }} aria-label="Where" />
        {(kind === 'radio' || kind === 'checkin') && <SuggestInput className="input sm" options={channels.map((x: any) => ({ value: x.name }))} value={channel} onValue={setChannel} placeholder="channel" style={{ width: 110 }} aria-label="Channel" />}
        {RECOVERY_KINDS.includes(kind) && <input className="input sm" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={`amount (${s.currency})`} style={{ width: 120 }} aria-label="Amount" />}
        <span className="grow" />
        <button className="btn sm primary" disabled={!text.trim() || busy} onClick={submit}>Log it</button>
      </div>

      {shown.length === 0 ? <p className="small muted">Nothing logged yet. Note times, decisions and who checked in: it helps you keep track, and it's useful for insurance claims later.</p> : (
        <div className="col" style={{ gap: 0 }}>
          {shown.map((r: any) => (
            <div key={r.id} className="log-row" onClick={() => setEdit(r)}>
              <span className="num tiny muted" style={{ width: 86, flexShrink: 0 }}>{logTime(r.at, now)}</span>
              <span style={{ width: 22 }}>{KIND_ICON[r.kind] || '•'}</span>
              <div className="grow small">
                <span style={{ whiteSpace: 'pre-wrap' }}>{r.text}</span>
                {(r.who || r.place || r.channel || r.amount || r.reference) && <div className="tiny muted">{[r.who, r.place, r.channel, r.amount ? `${fmtNum(r.amount, 2)} ${s.currency}` : '', r.reference].filter(Boolean).join(' · ')}</div>}
              </div>
            </div>
          ))}
          {rows.some((r: any) => RECOVERY_KINDS.includes(r.kind)) && <p className="tiny mt-8"><Link to="/recovery">Totals, claims and follow-ups →</Link></p>}
          {limit && rows.length > limit && <p className="tiny muted mt-8">{rows.length - limit} older entries on the scenario page.</p>}
        </div>
      )}
      {edit && <RecordForm collection="crisis_log" record={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

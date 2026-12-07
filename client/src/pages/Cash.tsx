import { useState } from 'react';
import { Plus, Banknote, Sparkles, MapPin } from 'lucide-react';
import { useRows, useSettings } from '../lib/store';
import { PageHead, Empty, Ring } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { SettingField } from './Household';
import { fmtMoney, scoreColor } from '../lib/format';
import { askAssistant, usePageContext } from '../App';

export default function Cash() {
  const stashes = useRows('cash_stashes');
  const s = useSettings();
  const [edit, setEdit] = useState<any>(null);
  usePageContext(`Cash reserves page (${stashes.length} stashes)`);
  const total = stashes.filter((c: any) => !c.currency || c.currency === s.currency).reduce((a: number, c: any) => a + (c.amount || 0), 0);
  const other = stashes.filter((c: any) => c.currency && c.currency !== s.currency);
  const ratio = s.cash_target ? total / s.cash_target : 0;
  const suggested = s.monthly_expenses ? Math.round(s.monthly_expenses / 2 / 50) * 50 : null;

  return (
    <div className="page">
      <PageHead eyebrow={<><Banknote size={14} /> Stock</>} title="Cash" sub="When power or networks fail, cards and phone payments stop. Keep cash in small bills, spread across places."
        actions={<>
          <button className="btn" onClick={() => askAssistant('How much emergency cash should my household keep, in what denominations, and where? Update my cash goal if needed.')}><Sparkles size={16} /> Advise me</button>
          <button className="btn primary" onClick={() => setEdit({ currency: s.currency })}><Plus size={16} /> Add stash</button>
        </>} />
      <div className="split">
        <div className="col" style={{ gap: 16 }}>
          <div className="card row wrap" style={{ gap: 24 }}>
            <Ring value={ratio} size={130} stroke={11} color={scoreColor(ratio)}>
              <div><div className="num" style={{ fontSize: 26, fontWeight: 700 }}>{Math.round(ratio * 100)}%</div><div className="tiny muted">of goal</div></div>
            </Ring>
            <div className="col grow" style={{ gap: 4, minWidth: 200 }}>
              <div className="muted small">Total on hand</div>
              <div className="num" style={{ fontSize: 34, fontWeight: 700 }}>{fmtMoney(total, s.currency)}</div>
              <div className="muted small">Goal {fmtMoney(s.cash_target, s.currency)}{s.cash_target > total ? ` · ${fmtMoney(s.cash_target - total, s.currency)} to go` : ' · reached ✓'}</div>
              {other.length > 0 && <div className="tiny muted">+ {other.map((o: any) => `${o.amount} ${o.currency}`).join(', ')} in other currencies</div>}
            </div>
          </div>
          <div className="card flush">
            {stashes.length === 0 ? <Empty icon="💵" title="No cash recorded" text="Record where you keep emergency cash — home safe, each go-bag, car." action={<button className="btn primary" onClick={() => setEdit({ currency: s.currency })}><Plus size={16} /> Add stash</button>} /> : (
              <div className="rows">
                {stashes.map((c: any) => (
                  <div key={c.id} className="item-row" style={{ cursor: 'pointer' }} onClick={() => setEdit(c)}>
                    <div className="icon-tile green" style={{ width: 36, height: 36 }}><MapPin size={16} /></div>
                    <div className="grow"><div className="title">{c.location}</div><div className="meta">{c.denominations && <span>{c.denominations}</span>}{c.notes && <span>{c.notes}</span>}</div></div>
                    <div className="num strong">{fmtMoney(c.amount, c.currency || s.currency)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="col" style={{ gap: 16 }}>
          <div className="card col" style={{ gap: 12 }}>
            <h2>Goal</h2>
            <SettingField k="cash_target" label="Emergency cash goal" type="number" suffix={s.currency} hint={suggested ? `About half a month of essentials would be ${fmtMoney(suggested, s.currency)}.` : 'Common advice: 1–2 weeks of essential spending.'} />
            <SettingField k="monthly_expenses" label="Essential monthly spending" type="number" suffix={s.currency} hint="Housing, food, utilities, transport, insurance." />
            <SettingField k="currency" label="Currency code" hint="e.g. USD, CAD, EUR" />
          </div>
          <div className="card small">
            <h3>Cash tips</h3>
            <ul className="muted" style={{ paddingLeft: 18, margin: '8px 0 0' }}>
              <li>Small bills ($1, $5, $10, $20) — nobody will have change.</li>
              <li>Some coins for vending machines and pay phones.</li>
              <li>Split it: home safe, each go-bag, vehicle.</li>
              <li>Long term, build 3–6 months of expenses in savings too.</li>
            </ul>
          </div>
        </div>
      </div>
      {edit && <RecordForm collection="cash_stashes" record={edit.id ? edit : undefined} defaults={edit.id ? {} : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

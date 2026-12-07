import { useVault } from '../lib/vault';
import { useState } from 'react';
import { Printer } from 'lucide-react';
import { useRows, useSettings, useDashboard } from '../lib/store';
import { PageHead } from '../components/ui';
import { fmtVolume, fmtNum, groupBy, todayStr, KIND_EMOJI, ageLabel } from '../lib/format';
import { usePageContext } from '../App';

const SECTIONS = [
  ['household', 'Household & medical'], ['comms', 'Contacts & comms plan'], ['scenarios', 'Scenario action plans'], ['documents', 'Documents checklist'],
  ['kits', 'Go-bags & kit lists'], ['inventory', 'Supplies inventory'], ['reference', 'Quick reference'],
] as const;
const PHASE_LABEL: Record<string, string> = { prepare: 'Prepare now', trigger: 'When it hits', during: 'During', after: 'Recovery' };
const Box = ({ on }: { on?: boolean }) => <span className={`box ${on ? 'on' : ''}`} />;

export default function Binder() {
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(SECTIONS.map(([k]) => [k, true])));
  const s = useSettings();
  const members = useRows('members');
  const meds = useRows('medications');
  const contacts = useRows('contacts');
  const points = useRows('meeting_points');
  const scenarios = useRows('scenarios');
  const steps = useRows('scenario_steps');
  const docs = useRows('documents');
  const vault = useVault();
  const lists = useRows('lists').filter((l: any) => l.kind !== 'shopping');
  const items = useRows('list_items');
  const inv = useRows('inventory');
  const dash = useDashboard();
  usePageContext('Print binder builder');
  const n = dash?.readiness.needs;

  return (
    <div className="page">
      <div className="no-print">
        <PageHead eyebrow={<><Printer size={14} /> Tools</>} title="Print binder" sub="A paper copy of your whole plan for when screens are dark. Print it, put it in a sheet-protector binder, keep one in each go-bag."
          actions={<button className="btn primary" onClick={() => window.print()}><Printer size={16} /> Print / save PDF</button>} />
        <div className="chips" style={{ marginBottom: 16 }}>
          {SECTIONS.map(([k, l]) => <button key={k} className={`chip ${on[k] ? 'on' : ''}`} onClick={() => setOn({ ...on, [k]: !on[k] })}>{l}</button>)}
        </div>
      </div>

      <div className="card binder" style={{ padding: 'clamp(16px, 4vw, 40px)' }}>
        <div className="binder-section">
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="grow">
              <h1 style={{ fontSize: 30 }}>{s.household_name} — Emergency Plan</h1>
              <p className="muted">Printed {todayStr()} · {s.location || 'Location not set'} · Goal: {s.target_days} days self-sufficient</p>
            </div>
            <img src="icon.svg" width="48" height="48" alt="" />
          </div>
          {n && <p className="mt-8 small">Daily needs: <b>{fmtNum(n.household.kcalPerDay, 0)} kcal</b> food · <b>{fmtVolume(n.household.waterLPerDay, s.units)}</b> water. Stock covers ~{fmtNum(n.water.daysCovered)} days of water and ~{fmtNum(n.food.daysCovered)} days of food as of printing.</p>}
          <p className="small mt-8"><b>Emergency number:</b> 911 / 112 · <b>Poison control:</b> ____________ · <b>Utility outage line:</b> ____________</p>
        </div>

        {on.household && (
          <div className="binder-section">
            <h2>Household & medical</h2>
            <table><thead><tr><th>Name</th><th>Type / age</th><th>Blood</th><th>Medications</th><th>Conditions / allergies</th></tr></thead>
              <tbody>{members.map((m: any) => <tr key={m.id}><td>{KIND_EMOJI[m.kind]} {m.name}</td><td>{m.kind}{ageLabel(m) ? `, ${ageLabel(m)}` : ''}</td><td>{m.blood_type}</td><td>{meds.filter((x: any) => x.member_id === m.id).map((x: any) => <div key={x.id}>{x.name}{x.dose ? ` ${x.dose}` : ''}: {fmtNum(x.qty, 1)} {x.unit || ''}{x.expiry_date ? ` (exp. ${x.expiry_date})` : ''}</div>)}{m.medications}</td><td>{[m.medical, m.allergies && `Allergies: ${m.allergies}`].filter(Boolean).join(' · ')}</td></tr>)}</tbody></table>
          </div>
        )}

        {on.comms && (
          <div className="binder-section">
            <h2>Contacts & communication plan</h2>
            <h3>PACE plan</h3>
            <table><tbody>
              {[['Primary', s.pace_primary], ['Alternate', s.pace_alternate], ['Contingency', s.pace_contingency], ['Emergency', s.pace_emergency]].map(([k, v]) => <tr key={k}><th style={{ width: 120 }}>{k}</th><td>{v}</td></tr>)}
            </tbody></table>
            {s.comms_notes && <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{s.comms_notes}</p>}
            <h3>Contacts</h3>
            <table><thead><tr><th>Name</th><th>Role</th><th>Phone</th><th>Alt / radio</th><th>Address / email</th></tr></thead>
              <tbody>{contacts.map((c: any) => <tr key={c.id}><td>{c.is_ice ? '★ ' : ''}{c.name}</td><td>{c.role}{c.relation ? ` (${c.relation})` : ''}</td><td>{c.phone}</td><td>{[c.alt_phone, c.radio].filter(Boolean).join(' · ')}</td><td>{[c.address, c.email].filter(Boolean).join(' · ')}</td></tr>)}
                {Array.from({ length: Math.max(0, 4 - contacts.length) }).map((_, i) => <tr key={`b${i}`}><td>&nbsp;</td><td /><td /><td /><td /></tr>)}</tbody></table>
            <h3>Meeting points</h3>
            <table><thead><tr><th>Name</th><th>Type</th><th>Address</th><th>Route</th></tr></thead>
              <tbody>{points.map((m: any) => <tr key={m.id}><td>{m.name}</td><td>{m.kind}</td><td>{m.address}</td><td>{m.route}</td></tr>)}</tbody></table>
          </div>
        )}

        {on.scenarios && scenarios.map((sc: any) => (
          <div key={sc.id} className="binder-section">
            <h2>{sc.icon} {sc.name}</h2>
            <p className="small">{sc.description}</p>
            <p className="small mt-8"><b>Strategy:</b> {sc.strategy} · <b>Be self-sufficient for:</b> {sc.duration_days} days{sc.triggers ? <> · <b>Act when:</b> {sc.triggers}</> : null}</p>
            {['prepare', 'trigger', 'during', 'after'].map((ph) => {
              const ps = steps.filter((x: any) => x.scenario_id === sc.id && x.phase === ph);
              if (!ps.length) return null;
              return <div key={ph}><h3>{PHASE_LABEL[ph]}</h3>{ps.map((x: any) => <div key={x.id} className="small" style={{ padding: '2px 0' }}><Box on={x.done} />{x.text}{x.priority === 'critical' ? ' (!)' : ''}</div>)}</div>;
            })}
          </div>
        ))}

        {on.documents && docs.length > 0 && (
          <div className="binder-section">
            <h2>Documents checklist</h2>
            {[...groupBy(docs, (d: any) => d.category).entries()].map(([g, rows]) => (
              <div key={g}><h3>{g}</h3>
                <table><thead><tr><th>Document</th><th style={{ width: 70 }}>Printed</th><th style={{ width: 70 }}>Go-bag</th><th style={{ width: 70 }}>Digital</th><th>Location</th></tr></thead>
                  <tbody>{rows.map((d: any) => <tr key={d.id}><td>{d.name}</td><td><Box on={d.printed} /></td><td><Box on={d.in_go_bag} /></td><td><Box on={d.digital_backup || !!vault?.byDocument?.[d.id]} /></td><td>{d.location}</td></tr>)}</tbody></table>
              </div>
            ))}
          </div>
        )}

        {on.kits && lists.map((l: any) => (
          <div key={l.id} className="binder-section">
            <h2>{l.icon} {l.name}</h2>
            <p className="small muted">{[l.owner && `Owner: ${l.owner}`, l.location && `Location: ${l.location}`, l.last_checked && `Last inspected ${l.last_checked}`].filter(Boolean).join(' · ')}</p>
            <div style={{ columns: 2, columnGap: 24 }}>
              {items.filter((i: any) => i.list_id === l.id).map((i: any) => <div key={i.id} className="small" style={{ breakInside: 'avoid', padding: '2px 0' }}><Box on={i.checked} />{i.name}{i.qty > 1 ? ` ×${i.qty}` : ''}</div>)}
            </div>
          </div>
        ))}

        {on.inventory && inv.length > 0 && (
          <div className="binder-section">
            <h2>Supplies inventory</h2>
            <table><thead><tr><th>Item</th><th>Category</th><th>Qty</th><th>Target</th><th>Location</th><th>Expires</th></tr></thead>
              <tbody>{inv.map((i: any) => <tr key={i.id}><td>{i.name}</td><td>{i.category}</td><td>{fmtNum(i.qty)} {i.unit}</td><td>{i.target_qty ?? ''}</td><td>{i.location}</td><td>{i.expiry_date}</td></tr>)}</tbody></table>
          </div>
        )}

        {on.reference && (
          <div className="binder-section small">
            <h2>Quick reference</h2>
            <h3>Water</h3>
            <p>Need ~4 L (1 gal) per person per day; double in heat. <b>Boil</b> clear water 1 minute (3 minutes above 2,000 m). <b>Bleach</b> (unscented, 6–8%): 2 drops per liter / 8 drops per gallon, wait 30 min; double if cloudy. Water heater and toilet tank (not bowl) hold usable water.</p>
            <h3>Food safety without power</h3>
            <p>Fridge stays cold ~4 h closed; full freezer ~48 h (half-full 24 h). Discard perishables above 4 °C / 40 °F for over 2 hours. Eat fridge → freezer → pantry.</p>
            <h3>Carbon monoxide</h3>
            <p>Never run generators, grills or camp stoves indoors or in garages. Generators 6 m (20 ft) from openings. Headache, dizziness, nausea → get to fresh air, call for help.</p>
            <h3>Bleeding control</h3>
            <p>Call for help. Firm direct pressure with gauze. Life-threatening limb bleeding: tourniquet 5–8 cm (2–3 in) above the wound, tighten until bleeding stops, note the time.</p>
            <h3>Shutoffs</h3>
            <p>Gas: quarter-turn so the valve is perpendicular to the pipe — only if you smell gas; the utility must restore it. Water main: ____________ · Electrical panel: ____________</p>
            <h3>Radio</h3>
            <p>NOAA weather: 162.400–162.550 MHz. GMRS/FRS family channel: ______ · Check-in times: ______</p>
          </div>
        )}
      </div>
    </div>
  );
}

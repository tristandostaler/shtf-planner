import { useVault } from '../lib/vault';
import { docApplies, type DocCheck } from '../lib/docChecks';
import { useRef, useState } from 'react';
import { buildSnapshot, deliverSnapshot, SNAPSHOT_KEY } from '../lib/snapshot';
import { buildTextSnapshot } from '../lib/binderText';
import { printOrSave, printUnavailable, pdfName } from '../lib/print';
import { toast, toastError } from '../components/ui';
import { Printer, Smartphone, Loader2, Pencil } from 'lucide-react';
import { Link } from 'react-router-dom';
import { SettingField } from './Household';
import { useRows, useSettings, useDashboard } from '../lib/store';
import { PageHead } from '../components/ui';
import { fmtVolume, fmtNum, medicationOnHand, groupBy, todayStr, KIND_EMOJI, ageLabel, cardContacts } from '../lib/format';
import { usePageContext } from '../App';
import * as C from '../../../shared/calculators.mjs';
import { REFERENCE, refHtml } from '../lib/reference';
import { PHONETIC, familyChannels, channelLine, type Checkin } from '../lib/radio';
import { KIND_ICON, logTime } from '../components/CrisisLog';
import { goPlanRows } from '../components/StayOrGo';

const mgrs = (lat: any, lon: any) => { try { return lat == null || lon == null ? '' : C.toMgrs({ lat, lon }).mgrs; } catch { return ''; } };
const ll = (lat: any, lon: any) => (lat == null || lon == null ? '' : `${Number(lat).toFixed(5)}, ${Number(lon).toFixed(5)}`);
const checkinText = (c: Checkin) => `${c.every === 'day' ? `Daily ${String(c.hour ?? 12).padStart(2, '0')}:${String(c.minute || 0).padStart(2, '0')}` : `Every hour at :${String(c.minute || 0).padStart(2, '0')}`} for ${c.duration_min || 5} min${c.channel ? ` on ${c.channel}` : ''}${c.notes ? ` — ${c.notes}` : ''}`;

const SECTIONS = [
  ['household', 'Household & medical'], ['comms', 'Contacts & comms plan'], ['go', 'Stay-or-go plan'], ['scenarios', 'Scenario action plans'], ['documents', 'Documents checklist'],
  ['kits', 'Go-bags & kit lists'], ['inventory', 'Supplies inventory'], ['radio', 'Radio plan'], ['places', 'Map places'], ['cards', 'Wallet cards'], ['log', 'Crisis log sheet'], ['reference', 'Quick reference'],
] as const;
/** File types for the offline copy. Only HTML has the Field tools calculators (they need JavaScript). */
const OFFLINE_FORMATS = [
  { f: 'html', name: 'HTML', hint: 'Opens in any browser, with the Field tools calculators' },
  { f: 'md', name: 'Markdown', hint: 'For notes apps such as Obsidian, Joplin or Notion' },
  { f: 'txt', name: 'Plain text', hint: 'Opens anywhere, even on the simplest phone or e-reader' },
] as const;
type OfflineFormat = (typeof OFFLINE_FORMATS)[number]['f'];
const FORMAT_KEY = 'ready.snapshotFormat';
const PHASE_LABEL: Record<string, string> = { prepare: 'Prepare now', trigger: 'When it hits', during: 'During', after: 'Recovery' };
const PETS = ['dog', 'cat', 'other_pet'];
const Box = ({ on }: { on?: boolean }) => <span className={`box ${on ? 'on' : ''}`} />;
const BLANK = '____________';
/** Link from a binder section to the page where its content is edited. Hidden in print and removed from the offline copy. */
const Edit = ({ to }: { to: string }) => <Link to={to} className="no-print binder-edit"><Pencil size={12} /> Edit</Link>;

/** The phone numbers and shut-off locations printed on the binder's first page and in Quick reference. */
export function BinderFields() {
  return (
    <div className="form-grid">
      <SettingField k="emergency_number" label="Emergency number" />
      <SettingField k="poison_control" label="Poison control" />
      <SettingField k="utility_outage_line" label="Utility outage line" />
      <SettingField k="water_shutoff" label="Water main shut-off" hint="Where it is and what you need to turn it." />
      <SettingField k="gas_shutoff" label="Gas shut-off" hint="Only the utility should turn gas back on." />
      <SettingField k="electric_panel" label="Electrical panel" />
    </div>
  );
}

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
  const channels = useRows('radio_channels');
  const waypoints = useRows('waypoints');
  const log = useRows('crisis_log');
  const ownRefs = useRows('reference_cards');
  const stations = useRows('power_stations');
  const loads = useRows('power_loads');
  const vehicles = useRows('vehicles');
  const fam = familyChannels(channels, s);
  usePageContext('Print binder builder');
  const n = dash?.readiness.needs;
  const binderRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(() => localStorage.getItem(SNAPSHOT_KEY));
  const [fmt, setFmt] = useState<OfflineFormat>(() => OFFLINE_FORMATS.find((x) => x.f === localStorage.getItem(FORMAT_KEY))?.f || 'html');
  const pickFmt = (f: OfflineFormat) => { setFmt(f); localStorage.setItem(FORMAT_KEY, f); };
  /** What the offline copy's Field tools need from the plan: the same inputs the Field tools page uses. */
  const offlineToolsData = () => ({
    units: s.units,
    home: s.home_lat != null && s.home_lon != null ? { lat: s.home_lat, lon: s.home_lon } : null,
    declination: s.magnetic_declination ?? null,
    sunHours: s.solar_sun_hours ?? 4,
    needs: n ? { days: n.days, household: n.household, food: n.food, water: n.water } : null,
    stationWh: stations.reduce((t: number, x: any) => t + (x.capacity_wh || 0) * (x.quantity || 1), 0),
    loadW: loads.filter((l: any) => l.source !== 'generator').reduce((t: number, l: any) => t + (l.watts || 0) * (l.quantity || 1), 0),
    points: points.map((p: any) => ({ name: p.name, lat: p.lat ?? null, lon: p.lon ?? null, distance_km: p.distance_km ?? null })),
    waypoints: waypoints.filter((w: any) => w.lat != null && w.lon != null).map((w: any) => ({ name: w.name, lat: w.lat, lon: w.lon })),
    vehicles: vehicles.map((v: any) => ({ name: v.name, fuel: v.fuel, tank_l: v.tank_l, fuel_pct: v.fuel_pct, l_per_100km: v.l_per_100km, extra_l: v.extra_l })),
  });
  const saveOffline = async () => {
    setSaving(true);
    const before = on;
    try {
      setOn(Object.fromEntries(SECTIONS.map(([k]) => [k, true])));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const now = new Date();
      const household = s.household_name || 'Household';
      const content = fmt === 'html'
        ? buildSnapshot(binderRef.current!, { household, savedAt: now, tools: offlineToolsData() })
        : buildTextSnapshot(binderRef.current!, fmt, { household, savedAt: now });
      const name = `${(s.household_name || 'ready').replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'ready'}-plan-${todayStr()}.${fmt}`;
      const how = await deliverSnapshot(content, name, fmt);
      if (how !== 'cancelled') {
        localStorage.setItem(SNAPSHOT_KEY, now.toISOString());
        setSavedAt(now.toISOString());
        toast(how === 'shared' ? 'Offline copy shared' : `Saved ${name}`);
      }
    } catch (e) { toastError(e); } finally { setOn(before); setSaving(false); }
  };

  return (
    <div className="page">
      <div className="no-print">
        <PageHead eyebrow={<><Printer size={14} /> Tools</>} title="Print binder" sub="A paper copy of your whole plan for when screens are dark. Print it, put it in a sheet-protector binder, keep one in each go-bag."
          actions={<div className="row wrap" style={{ gap: 8 }}>
            <select className="select" style={{ width: 'auto' }} value={fmt} onChange={(e) => pickFmt(e.target.value as OfflineFormat)} aria-label="File type for the offline copy" title={OFFLINE_FORMATS.find((x) => x.f === fmt)!.hint}>
              {OFFLINE_FORMATS.map((x) => <option key={x.f} value={x.f}>{x.name}</option>)}
            </select>
            <button className="btn" onClick={saveOffline} disabled={saving} title="One file with the whole plan that opens on a phone without the Ready server">{saving ? <Loader2 size={16} className="spin" /> : <Smartphone size={16} />} Offline copy for phones</button>
            <button className="btn primary" onClick={() => printOrSave(binderRef.current, pdfName(`${s.household_name || 'ready'}-binder`))}><Printer size={16} /> {printUnavailable() ? 'Save PDF' : 'Print / save PDF'}</button></div>} />
        <p className="small muted" style={{ marginTop: -6, marginBottom: 12 }}><b>Offline copy</b> saves the whole plan as one file that opens in any browser with no server or internet. Pick the file type next to the button: <b>HTML</b> (default) opens in any browser and includes the Field tools calculators; <b>Markdown</b> and <b>plain text</b> hold the same plan for notes apps and simple devices. Keep it in Files (iPhone) or Downloads (Android) on every phone, and save a new one after big changes.{savedAt ? ` Last saved on this device ${new Date(savedAt).toLocaleDateString()}.` : ''} It holds your household's personal and medical details, so only keep it on your own devices.</p>
        <div className="chips" style={{ marginBottom: SECTIONS.some(([k]) => on[k]) ? 16 : 6, alignItems: 'center' }}>
          <button className="btn ghost sm" onClick={() => setOn(Object.fromEntries(SECTIONS.map(([k]) => [k, true])))} disabled={SECTIONS.every(([k]) => on[k])}>All</button>
          <button className="btn ghost sm" onClick={() => setOn(Object.fromEntries(SECTIONS.map(([k]) => [k, false])))} disabled={!SECTIONS.some(([k]) => on[k])}>None</button>
          {SECTIONS.map(([k, l]) => <button key={k} className={`chip ${on[k] ? 'on' : ''}`} onClick={() => setOn({ ...on, [k]: !on[k] })}>{l}</button>)}
        </div>
        {!SECTIONS.some(([k]) => on[k]) && <p className="small muted" style={{ marginBottom: 16 }}>No sections picked: only the first page will print. Tap a section to add it.</p>}
        <details className="card" style={{ marginBottom: 16 }}>
          <summary className="strong" style={{ cursor: 'pointer' }}>Phone numbers and shut-offs</summary>
          <p className="small muted" style={{ margin: '8px 0 12px' }}>Printed on the first page and in Quick reference. Leave one empty to print a blank line to fill in by hand. Everything else in the binder comes from your plan: use <b>Edit</b> next to a section to change it.</p>
          <BinderFields />
        </details>
      </div>

      <div ref={binderRef} className="card binder" style={{ padding: 'clamp(16px, 4vw, 40px)' }}>
        <div className="binder-section">
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="grow">
              <h1 style={{ fontSize: 30 }}>{s.household_name} — Emergency Plan <Edit to="/household" /></h1>
              <p className="muted">Printed {todayStr()} · {s.location || 'Location not set'} · Goal: {s.target_days} days self-sufficient</p>
            </div>
            <img src="icon.svg" width="48" height="48" alt="" />
          </div>
          {n && <p className="mt-8 small">Daily needs: <b>{fmtNum(n.household.kcalPerDay, 0)} kcal</b> food · <b>{fmtVolume(n.household.waterLPerDay, s.units)}</b> water. Stock covers ~{fmtNum(n.water.daysCovered)} days of water and ~{fmtNum(n.food.daysCovered)} days of food as of printing.</p>}
          <p className="small mt-8"><b>Emergency number:</b> {s.emergency_number || BLANK} · <b>Poison control:</b> {s.poison_control || BLANK} · <b>Utility outage line:</b> {s.utility_outage_line || BLANK}</p>
        </div>

        {on.household && (
          <div className="binder-section">
            <h2>Household & medical <Edit to="/household" /></h2>
            <table><thead><tr><th>Name</th><th>Type / age</th><th>Blood</th><th>Medications</th><th>Conditions / allergies</th></tr></thead>
              <tbody>{members.map((m: any) => <tr key={m.id}><td>{KIND_EMOJI[m.kind]} {m.name}</td><td>{m.kind}{ageLabel(m) ? `, ${ageLabel(m)}` : ''}</td><td>{m.blood_type}</td><td>{meds.filter((x: any) => x.member_id === m.id).map((x: any) => <div key={x.id}>{x.name}{x.dose ? ` ${x.dose}` : ''}: {fmtNum(medicationOnHand(x), 1)} {x.unit || ''}{x.expiry_date ? ` (exp. ${x.expiry_date})` : ''}</div>)}{m.medications}</td><td>{[m.medical, m.allergies && `Allergies: ${m.allergies}`].filter(Boolean).join(' · ')}</td></tr>)}</tbody></table>
          </div>
        )}

        {on.comms && (
          <div className="binder-section">
            <h2>Contacts & communication plan <Edit to="/comms" /></h2>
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
            <table><thead><tr><th>Name</th><th>Type</th><th>Address</th><th>Grid (MGRS)</th><th>Route</th></tr></thead>
              <tbody>{points.map((m: any) => <tr key={m.id}><td>{m.name}</td><td>{m.kind}</td><td>{m.address}</td><td>{mgrs(m.lat, m.lon)}</td><td>{m.route}</td></tr>)}</tbody></table>
          </div>
        )}

        {on.go && (
          <div className="binder-section">
            <h2>Stay-or-go plan <Edit to="/scenarios#stay-or-go" /></h2>
            <table><tbody>
              {goPlanRows(s, points).map(([k, v]) => <tr key={k}><th style={{ width: 190 }}>{k}</th><td style={{ whiteSpace: 'pre-wrap' }}>{v || BLANK}</td></tr>)}
            </tbody></table>
          </div>
        )}

        {on.scenarios && scenarios.map((sc: any) => (
          <div key={sc.id} className="binder-section">
            <h2>{sc.icon} {sc.name} <Edit to={`/scenarios/${sc.id}`} /></h2>
            <p className="small">{sc.description}</p>
            <p className="small mt-8"><b>Strategy:</b> {sc.strategy} · <b>Be self-sufficient for:</b> {sc.duration_days} days{sc.water_days > 0 && sc.water_days < sc.duration_days ? <> (stored water for {sc.water_days}, then a sustainable source)</> : null}{sc.triggers ? <> · <b>Act when:</b> {sc.triggers}</> : null}</p>
            {['prepare', 'trigger', 'during', 'after'].map((ph) => {
              const ps = steps.filter((x: any) => x.scenario_id === sc.id && x.phase === ph);
              if (!ps.length) return null;
              return <div key={ph}><h3>{PHASE_LABEL[ph]}</h3>{ps.map((x: any) => <div key={x.id} className="small" style={{ padding: '2px 0' }}><Box on={x.done} />{x.text}{x.priority === 'critical' ? ' (!)' : ''}</div>)}</div>;
            })}
          </div>
        ))}

        {on.documents && docs.length > 0 && (
          <div className="binder-section">
            <h2>Documents checklist <Edit to="/documents" /></h2>
            {[...groupBy(docs, (d: any) => d.category).entries()].map(([g, rows]) => (
              <div key={g}><h3>{g}</h3>
                <table><thead><tr><th>Document</th><th style={{ width: 70 }}>Printed</th><th style={{ width: 70 }}>Go-bag</th><th style={{ width: 70 }}>Digital</th><th style={{ width: 70 }}>Safe</th><th>Location</th></tr></thead>
                  <tbody>{rows.map((d: any) => {
                    const cell = (k: DocCheck, on: boolean) => <td>{docApplies(d, k) ? <Box on={on} /> : <span className="muted">n/a</span>}</td>;
                    return <tr key={d.id}><td>{d.name}</td>{cell('printed', d.printed)}{cell('in_go_bag', d.in_go_bag)}{cell('digital_backup', d.digital_backup || !!vault?.byDocument?.[d.id])}{cell('in_safe', d.in_safe)}<td>{d.location}</td></tr>;
                  })}</tbody></table>
              </div>
            ))}
          </div>
        )}

        {on.kits && lists.map((l: any) => (
          <div key={l.id} className="binder-section">
            <h2>{l.icon} {l.name} <Edit to={`/lists/${l.id}`} /></h2>
            <p className="small muted">{[l.owner && `Owner: ${l.owner}`, l.location && `Location: ${l.location}`, l.last_checked && `Last inspected ${l.last_checked}`].filter(Boolean).join(' · ')}</p>
            <div style={{ columns: 2, columnGap: 24 }}>
              {items.filter((i: any) => i.list_id === l.id).map((i: any) => <div key={i.id} className="small" style={{ breakInside: 'avoid', padding: '2px 0' }}><Box on={i.checked} />{i.name}{i.qty > 1 ? ` ×${i.qty}` : ''}</div>)}
            </div>
          </div>
        ))}

        {on.inventory && inv.length > 0 && (
          <div className="binder-section">
            <h2>Supplies inventory <Edit to="/supplies" /></h2>
            <table><thead><tr><th>Item</th><th>Category</th><th>Qty</th><th>Target</th><th>Location</th><th>Expires</th></tr></thead>
              <tbody>{inv.map((i: any) => <tr key={i.id}><td>{i.name}</td><td>{i.category}</td><td>{fmtNum(i.qty)} {i.unit}</td><td>{i.target_qty ?? ''}</td><td>{i.location}</td><td>{i.expiry_date}</td></tr>)}</tbody></table>
          </div>
        )}

        {on.radio && (channels.length > 0 || (Array.isArray(s.checkins) && s.checkins.length > 0)) && (
          <div className="binder-section">
            <h2>Radio plan <Edit to="/comms" /></h2>
            {Array.isArray(s.checkins) && s.checkins.length > 0 && <><h3>Check-in times</h3><ul className="small">{s.checkins.map((c: Checkin, i: number) => <li key={i}>{checkinText(c)}</li>)}</ul></>}
            {channels.length > 0 && <><h3>Channels</h3>
              {(fam.primary || fam.backup) && <p className="small">{fam.primary && <>Primary: <b>{fam.primary.name}</b> {channelLine(fam.primary)}</>}{fam.primary && fam.backup && ' · '}{fam.backup && <>Backup: <b>{fam.backup.name}</b> {channelLine(fam.backup)}</>}</p>}
              <table><thead><tr><th>#</th><th>Name</th><th>MHz</th><th>Offset</th><th>Tone</th><th>Mode</th><th>Service</th><th>Use</th></tr></thead>
                <tbody>{channels.map((c: any, i: number) => <tr key={c.id}><td>{i + 1}</td><td>{c.name}{c === fam.primary ? ' ★ primary' : c === fam.backup ? ' · backup' : ''}</td><td>{Number(c.mhz).toFixed(4)}</td><td>{c.duplex === '+' || c.duplex === '-' ? `${c.duplex}${c.offset_mhz}` : c.duplex === 'off' ? 'RX only' : c.duplex === 'split' ? `TX ${c.offset_mhz}` : ''}</td><td>{c.tone_mode === 'DTCS' ? `DCS ${c.dtcs}` : c.tone_mode ? c.tone : ''}</td><td>{c.mode}</td><td>{c.service}</td><td>{c.purpose || c.notes}</td></tr>)}</tbody></table></>}
            <h3>Phonetic alphabet</h3>
            <p className="small" style={{ columns: 4 }}>{PHONETIC.slice(0, 26).map(([k, v]) => <span key={k} style={{ display: 'block' }}><b>{k}</b> {v}</span>)}</p>
            <p className="small">Distress: <b>MAYDAY</b> ×3 (life in danger), <b>PAN-PAN</b> ×3 (urgent). Listen first; give who, where, what, what you need; end with “out”.</p>
          </div>
        )}

        {on.places && (waypoints.length > 0 || points.some((m: any) => m.lat != null) || s.home_lat != null) && (
          <div className="binder-section">
            <h2>Map places <Edit to="/maps" /></h2>
            <p className="small muted">Coordinates as latitude, longitude (WGS84) and MGRS grid. Read MGRS over the radio letter by letter.{s.magnetic_declination != null ? ` Magnetic declination here: ${s.magnetic_declination}° (${Number(s.magnetic_declination) >= 0 ? 'east' : 'west'}).` : ''}</p>
            <table><thead><tr><th>Place</th><th>Type</th><th>Lat, lon</th><th>MGRS</th><th>Notes</th></tr></thead>
              <tbody>
                {s.home_lat != null && s.home_lon != null && <tr><td>Home</td><td>home</td><td>{ll(s.home_lat, s.home_lon)}</td><td>{mgrs(s.home_lat, s.home_lon)}</td><td>{s.location}</td></tr>}
                {points.filter((m: any) => m.lat != null && m.lon != null).map((m: any) => <tr key={m.id}><td>{m.name}</td><td>meeting point</td><td>{ll(m.lat, m.lon)}</td><td>{mgrs(m.lat, m.lon)}</td><td>{m.address}</td></tr>)}
                {waypoints.map((w: any) => <tr key={w.id}><td>{w.name}</td><td>{w.kind}</td><td>{ll(w.lat, w.lon)}</td><td>{mgrs(w.lat, w.lon)}</td><td>{w.notes}</td></tr>)}
              </tbody></table>
          </div>
        )}

        {on.cards && members.some((m: any) => !PETS.includes(m.kind)) && (
          <div className="binder-section">
            <h2>Wallet cards <Edit to="/household" /></h2>
            <p className="small muted">Cut out each card along the dashed line, fold it in the middle and laminate it or keep it in a wallet or backpack pocket. Credit-card size.</p>
            <div className="wallet-grid">
              {members.filter((m: any) => !PETS.includes(m.kind)).map((m: any) => <WalletCard key={m.id} m={m} meds={meds.filter((x: any) => x.member_id === m.id)} contacts={contacts} points={points} channels={channels} s={s} />)}
            </div>
          </div>
        )}

        {on.log && (
          <div className="binder-section">
            <h2>Crisis log <Edit to="/" /></h2>
            <p className="small muted">Write down times, decisions, who checked in and where, radio messages, damage and supplies used.</p>
            <table><thead><tr><th style={{ width: 90 }}>Time</th><th style={{ width: 90 }}>Who</th><th>What happened</th><th style={{ width: 110 }}>Where / channel</th></tr></thead>
              <tbody>
                {log.slice().reverse().map((r: any) => <tr key={r.id}><td>{logTime(r.at)}</td><td>{r.who}</td><td>{KIND_ICON[r.kind]} {r.text}{r.amount ? ` (${fmtNum(r.amount, 2)} ${s.currency})` : ''}{r.reference ? ` #${r.reference}` : ''}</td><td>{[r.place, r.channel].filter(Boolean).join(' · ')}</td></tr>)}
                {Array.from({ length: Math.max(12, 24 - log.length) }).map((_, i) => <tr key={`b${i}`} style={{ height: 26 }}><td /><td /><td /><td /></tr>)}
              </tbody></table>
          </div>
        )}

        {on.reference && (
          <div className="binder-section small">
            <h2>Quick reference <Edit to="/tools?t=reference" /></h2>
            <p className="small">Water main: {s.water_shutoff || BLANK} · Gas shut-off: {s.gas_shutoff || BLANK} · Electrical panel: {s.electric_panel || BLANK}</p>
            <div style={{ columns: 2, columnGap: 24 }}>
              {ownRefs.map((r: any) => <div key={`own${r.id}`} style={{ breakInside: 'avoid', marginBottom: 10 }}><h3>{r.icon || '📘'} {r.title}</h3><div className="md" dangerouslySetInnerHTML={{ __html: refHtml(r.body || '') }} /></div>)}
              {REFERENCE.map((r) => <div key={r.key} style={{ breakInside: 'avoid', marginBottom: 10 }}><h3>{r.icon} {r.title}</h3><div className="md" dangerouslySetInnerHTML={{ __html: refHtml(r.body) }} /></div>)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function WalletCard({ m, meds, contacts, points, channels, s }: { m: any; meds: any[]; contacts: any[]; points: any[]; channels: any[]; s: any }) {
  const ice = cardContacts(m, contacts, s);
  const { primary: ch, backup } = familyChannels(channels, s);
  const checkins: Checkin[] = Array.isArray(s.checkins) ? s.checkins : [];
  const times = checkins.slice(0, 2).map((c) => (c.every === 'day' ? `daily ${String(c.hour ?? 12).padStart(2, '0')}:${String(c.minute || 0).padStart(2, '0')}` : `every hour at :${String(c.minute || 0).padStart(2, '0')}`)).join(', ');
  const med = [m.blood_type && `Blood ${m.blood_type}`, m.allergies && `Allergies: ${m.allergies}`, m.medical].filter(Boolean).join(' · ');
  const medList = meds.map((x: any) => `${x.name}${x.dose ? ` ${x.dose}` : ''}`).join(', ') || m.medications;
  return (
    <div className="wallet-card">
      <div className="face">
        <div className="wc-title">EMERGENCY CARD · {s.household_name}</div>
        <div className="wc-name">{m.name}</div>
        {m.birth_date && <div>Born {m.birth_date}</div>}
        {med && <div><b>Medical:</b> {med}</div>}
        {medList && <div><b>Takes:</b> {medList}</div>}
        <div className="wc-sub">If found or hurt, call:</div>
        {ice.length ? ice.map((c: any) => <div key={c.id}>{c.is_ice ? '★ ' : ''}{c.name}{c.relation ? ` (${c.relation})` : ''}: <b>{c.phone || c.alt_phone || '__________'}</b></div>) : <div>__________________ : __________</div>}
        <div>Emergency: <b>{s.emergency_number || BLANK}</b></div>
      </div>
      <div className="face">
        <div className="wc-title">IF WE GET SEPARATED</div>
        {points.slice(0, 3).map((p: any, i: number) => <div key={p.id}><b>{i + 1}. {p.name}</b>{p.address ? `, ${p.address}` : ''}</div>)}
        {points.length === 0 && <div>Meet at: __________________</div>}
        <div className="wc-sub">Radio</div>
        <div>{ch ? <><b>{ch.name}</b> {channelLine(ch)}</> : 'Channel: ______'}{times ? ` · ${times}` : ''}</div>
        {backup && <div>Backup: <b>{backup.name}</b> {channelLine(backup)}</div>}
        <div className="wc-sub">Plan</div>
        <div>{[s.pace_primary, s.pace_alternate, s.pace_contingency].filter(Boolean).join(' → ')}</div>
        <div className="wc-foot">Text, don't call: texts get through when lines are busy.</div>
      </div>
    </div>
  );
}

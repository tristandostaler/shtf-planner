import { useEffect, useRef, useState } from 'react';
import { Plus, Radio, Sparkles, Phone, MapPin, Star, Navigation, Download, Upload, Trash2, Volume2, Lightbulb, Clock, Map as MapIcon } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import * as C from '../../../shared/calculators.mjs';
import { api, uid, BASE } from '../lib/api';
import { bulk, refresh } from '../lib/store';
import { Modal, Seg, Check, confirmDialog, Masonry } from '../components/ui';
import { PHONETIC, MORSE, toMorse, PROWORDS, CALL_SCRIPT, nextCheckin, hhmm, familyChannels, type Checkin } from '../lib/radio';
import { useRows, useSettings, saveSettings } from '../lib/store';
import { PageHead, Empty, toast, toastError } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { MeetingPointForm, placeMeetingPoint } from '../components/MeetingPointForm';
import { askAssistant, usePageContext } from '../App';
import { SuggestInput } from '../components/SuggestInput';

const PACE = [
  { k: 'pace_primary', l: 'P', name: 'Primary', tone: 'green', hint: 'How you normally reach each other' },
  { k: 'pace_alternate', l: 'A', name: 'Alternate', tone: 'blue', hint: 'If the primary fails' },
  { k: 'pace_contingency', l: 'C', name: 'Contingency', tone: 'yellow', hint: 'Slower, but works when networks are jammed' },
  { k: 'pace_emergency', l: 'E', name: 'Emergency', tone: 'red', hint: 'Last resort — no infrastructure' },
];
const MP_ICON: Record<string, string> = { home: '🏠', neighborhood: '🌳', town: '🏛️', 'out-of-area': '🛣️', 'evacuation-destination': '🏕️' };

const CONTACT_EXPORTS = [
  { f: 'vcf', name: 'vCard (.vcf)', hint: 'Import into iPhone, Android, Outlook, Mac Contacts or Thunderbird' },
  { f: 'google', name: 'Google / Outlook CSV', hint: 'Import at contacts.google.com or into Outlook' },
  { f: 'csv', name: 'CSV, all fields', hint: 'Every field, for Excel, Numbers or Sheets' },
  { f: 'txt', name: 'Plain text', hint: 'A simple list to print, text or paste' },
  { f: 'md', name: 'Markdown', hint: 'A table for notes apps and wikis' },
  { f: 'json', name: 'JSON', hint: 'For scripts and other tools' },
];

function ExportContacts({ count, iceCount, onClose }: { count: number; iceCount: number; onClose: () => void }) {
  const [iceOnly, setIceOnly] = useState(false);
  const base = `${BASE ? `${BASE}/` : ''}api/contacts/export/`;
  return (
    <Modal title="Export contacts" onClose={onClose} size="narrow">
      <p className="small muted" style={{ marginTop: 0 }}>Save your contacts to a file, to load into your phone or keep a copy off the server. They hold personal details, so keep the file somewhere private.</p>
      <label className="row" style={{ gap: 8, marginBottom: 12 }}>
        <Check on={iceOnly} onChange={setIceOnly} label="Only ICE contacts" />
        <span className="small">Only emergency (ICE) contacts ({iceCount})</span>
      </label>
      <div className="col" style={{ gap: 8 }}>
        {CONTACT_EXPORTS.map((x) => (
          <a key={x.f} className="btn" style={{ justifyContent: 'flex-start', textAlign: 'left', height: 'auto', padding: '10px 14px' }} href={`${base}${x.f}${iceOnly ? '?ice=1' : ''}`} onClick={onClose}>
            <Download size={16} /><span className="col" style={{ gap: 2 }}><span className="strong">{x.name}</span><span className="tiny muted">{x.hint}</span></span>
          </a>
        ))}
      </div>
      <p className="tiny muted" style={{ marginBottom: 0 }}>{iceOnly ? iceCount : count} contact{(iceOnly ? iceCount : count) === 1 ? '' : 's'} will be exported.</p>
    </Modal>
  );
}

/** A text setting saved when its box is left. Follows changes made elsewhere until something is typed here. */
function useSettingText(key: string, saved: string) {
  const current = useSettings()[key] || '';
  const [value, setValue] = useState(current);
  const edited = useRef(false);
  useEffect(() => { if (!edited.current) setValue(current); }, [current]);
  return {
    value,
    onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => { edited.current = true; setValue(e.target.value); },
    onBlur: async () => {
      if (!edited.current) return;
      edited.current = false;
      if (value === current) return;
      try { const { batch } = await saveSettings({ [key]: value }); toast(saved, { batch }); } catch (e) { edited.current = true; setValue(value); toastError(e); }
    },
  };
}

function PaceCard({ p }: { p: (typeof PACE)[number] }) {
  const field = useSettingText(p.k, `${p.name} method saved`);
  return (
    <div className="card col" style={{ gap: 10 }}>
      <div className="row"><div className={`icon-tile ${p.tone}`} style={{ fontFamily: 'var(--display)', fontWeight: 700 }}>{p.l}</div><div><div className="strong">{p.name}</div><div className="tiny muted">{p.hint}</div></div></div>
      <textarea id={p.k} className="textarea" rows={2} style={{ minHeight: 60 }} {...field} aria-label={`${p.name} communication method`} />
    </div>
  );
}

export default function Comms() {
  const contacts = useRows('contacts');
  const points = useRows('meeting_points');
  const s = useSettings();
  const [edit, setEdit] = useState<{ c: string; r: any } | null>(null);
  const notes = useSettingText('comms_notes', 'Notes saved');
  const channels = useRows('radio_channels');
  usePageContext(`Comms & radio page (${contacts.length} contacts, ${points.length} meeting points, ${channels.length} radio channels)`);
  const hasOOA = contacts.some((c: any) => c.role === 'out-of-area');
  const wps = useRows('waypoints');
  const navigate = useNavigate();
  const [placing, setPlacing] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const mapUrl = (m: any, p = m) => `/maps?lat=${p.lat}&lon=${p.lon}&place=mp${m.id}`;
  // An address but no coordinates: find it, add a waypoint there, then show it on the Maps page.
  const showOnMap = async (m: any) => {
    setPlacing(m.id);
    try {
      const hit = await placeMeetingPoint(m);
      if (hit) navigate(mapUrl(m, hit));
      else toast(`"${m.address}" was not found. Pick the place on the map, or link a waypoint in the meeting point.`);
    } catch (e) { toastError(e); }
    setPlacing(null);
  };

  return (
    <div className="page">
      <PageHead eyebrow={<><Radio size={14} /> Plan</>} title="Comms & radio" sub="How your family finds each other when phones don’t work: a PACE plan, contacts on paper, places to meet, your radio channels and a check-in schedule."
        actions={<button className="btn" onClick={() => askAssistant('Review my communication plan, contacts and meeting points. What is missing? Suggest a PACE plan with radio channels and a check-in schedule, and update it.')}><Sparkles size={16} /> Review plan</button>} />

      <h2 style={{ marginBottom: 12 }}>PACE plan</h2>
      <div className="grid c4" style={{ marginBottom: 24 }}>{PACE.map((p) => <PaceCard key={p.k} p={p} />)}</div>

      {exporting && <ExportContacts count={contacts.length} iceCount={contacts.filter((c: any) => c.is_ice).length} onClose={() => setExporting(false)} />}
      <Masonry className="c2">
        <div className="card flush">
          <div className="card-head" style={{ padding: '16px 16px 4px' }}><h2 className="grow">Contacts</h2>{contacts.length > 0 && <button className="btn sm ghost" onClick={() => setExporting(true)}><Download size={14} /> Export</button>}<button className="btn sm" onClick={() => setEdit({ c: 'contacts', r: {} })}><Plus size={14} /> Add</button></div>
          {!hasOOA && contacts.length > 0 && <div className="small" style={{ padding: '0 16px 10px', color: 'var(--accent)' }}>Add an out-of-area contact — long-distance calls often work when local ones don’t.</div>}
          {contacts.length === 0 ? <Empty icon="📇" title="No contacts" text="Family, an out-of-area relay contact, neighbors, doctor, utilities." /> : (
            <div className="rows">
              {contacts.map((c: any) => (
                <div key={c.id} className="item-row" style={{ cursor: 'pointer' }} onClick={() => setEdit({ c: 'contacts', r: c })}>
                  <div className="icon-tile" style={{ width: 36, height: 36, fontSize: 15, fontWeight: 650 }}>{c.name.split(' ').map((x: string) => x[0]).slice(0, 2).join('')}</div>
                  <div className="grow">
                    <div className="title row" style={{ gap: 6 }}>{c.name}{c.is_ice && <Star size={13} fill="var(--accent)" color="var(--accent)" />}</div>
                    <div className="meta"><span>{c.role.replace(/-/g, ' ')}{c.relation ? ` · ${c.relation}` : ''}</span>{c.radio && <span>📻 {c.radio}</span>}</div>
                  </div>
                  {c.phone && <a className="btn sm" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} onClick={(e) => e.stopPropagation()}><Phone size={14} /><span className="hide-mobile">{c.phone}</span></a>}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="card flush">
          <div className="card-head" style={{ padding: '16px 16px 4px' }}><h2>Meeting points</h2><button className="btn sm" onClick={() => setEdit({ c: 'meeting_points', r: {} })}><Plus size={14} /> Add</button></div>
          {points.length === 0 ? <Empty icon="📍" title="No meeting points" text="Pick one near home (fire), one in your neighborhood, and one out of town." /> : (
            <div className="rows">
              {points.map((m: any) => (
                <div key={m.id} className="item-row" style={{ cursor: 'pointer', alignItems: 'flex-start' }} onClick={() => setEdit({ c: 'meeting_points', r: m })}>
                  <span style={{ fontSize: 24 }}>{MP_ICON[m.kind] || '📍'}</span>
                  <div className="grow">
                    <div className="title">{m.name}</div>
                    <div className="meta"><span>{m.kind.replace(/-/g, ' ')}</span>{m.distance_km != null && <span>{m.distance_km} km</span>}</div>
                    {m.address && <div className="small mt-8"><MapPin size={12} /> {m.address}</div>}
                    {m.route && <div className="small muted"><Navigation size={12} /> {m.route}</div>}
                    {(() => { const w = m.waypoint_id != null && wps.find((x: any) => x.id === m.waypoint_id); return w ? <div className="tiny muted">Waypoint: {w.name}</div> : null; })()}
                  </div>
                  {m.lat != null && m.lon != null
                    ? <Link className="btn sm ghost" to={mapUrl(m)} onClick={(e) => e.stopPropagation()} title="Show on the Maps page"><MapIcon size={14} /> Map</Link>
                    : m.address
                      ? <button className="btn sm ghost" disabled={placing === m.id} onClick={(e) => { e.stopPropagation(); showOnMap(m); }} title="Find the address, add a waypoint there and show it on the Maps page (looks it up on OpenStreetMap)"><MapIcon size={14} /> {placing === m.id ? 'Finding…' : 'Map'}</button>
                      : <Link className="btn sm ghost" to="/maps" onClick={(e) => e.stopPropagation()} title="Open the Maps page: tap the map and choose “Meeting point here”, or add an address"><MapIcon size={14} /> Map</Link>}
                </div>
              ))}
            </div>
          )}
        </div>
      </Masonry>

      <Masonry className="c2 mt-16">
        <CheckinSchedule channels={channels} />
        <CheatSheet />
      </Masonry>

      <div className="card mt-16">
        <h3>Comms notes</h3>
        <textarea className="textarea mt-8" rows={4} {...notes} placeholder="e.g. If separated, turn radios on at the top of every hour for 5 minutes on GMRS channel 20. Leave a note on the fridge saying where you went." aria-label="Comms notes" />
      </div>

      {/* Last: the channel list is long and keeps growing. */}
      <ChannelPlan channels={channels} />
      {edit && (edit.c === 'meeting_points'
        ? <MeetingPointForm record={edit.r.id ? edit.r : undefined} onClose={() => setEdit(null)} />
        : <RecordForm collection={edit.c} record={edit.r.id ? edit.r : undefined} onClose={() => setEdit(null)} />)}
    </div>
  );
}

// ---------------------------------------------------------------- radio channel plan

const SERVICE_OF: Record<string, string> = { 'FRS/GMRS': 'GMRS', 'GMRS repeater': 'GMRS', MURS: 'MURS', 'NOAA weather': 'NOAA', CB: 'CB', 'Marine VHF': 'Marine', Amateur: 'Amateur' };
const shortName = (c: any) => (c.service === 'FRS/GMRS' ? `GMRS${c.channel}` : c.service === 'GMRS repeater' ? c.channel : c.service === 'MURS' ? `MURS${c.channel}` : c.service === 'NOAA weather' ? c.channel : c.service === 'CB' ? `CB${c.channel}` : c.service === 'Marine VHF' ? `MAR${c.channel}` : String(c.channel).replace(/\s+calling$/, '').replace(/\s+/g, '').toUpperCase()).slice(0, 8);

function ReferencePicker({ onClose }: { onClose: () => void }) {
  const groups = [...new Set(C.RADIO_CHANNELS.map((c: any) => c.service))];
  const [g, setG] = useState(groups[0]);
  const [on, setOn] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const list = C.RADIO_CHANNELS.map((c: any, i: number) => ({ ...c, i })).filter((c: any) => c.service === g);
  const add = async () => {
    setBusy(true);
    try {
      const create = [...on].map((i) => { const c: any = C.RADIO_CHANNELS[i]; return {
        name: shortName(c), mhz: c.mhz, mode: c.mode || 'FM', service: SERVICE_OF[c.service] || 'Other',
        duplex: c.rx_only ? 'off' : c.duplex || '', offset_mhz: c.offset || 0, notes: c.note || null,
      }; });
      const r = await bulk('radio_channels', { create });
      toast(`Added ${create.length} channel${create.length === 1 ? '' : 's'}`, { batch: r.batch });
      onClose();
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  return (
    <Modal title="Add standard channels" onClose={onClose} size="wide" footer={<><span className="small muted grow">{on.size} selected</span><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!on.size || busy} onClick={add}>Add to my plan</button></>}>
      <div className="chips" style={{ marginBottom: 12 }}>{groups.map((x) => <button key={x as string} className={`chip ${g === x ? 'on' : ''}`} onClick={() => setG(x)}>{x as string}</button>)}</div>
      <div className="row" style={{ marginBottom: 8 }}><button className="btn sm ghost" onClick={() => setOn(new Set([...on, ...list.map((c: any) => c.i)]))}>Select all {g as string}</button></div>
      <div className="rows">{list.map((c: any) => (
        <div key={c.i} className="item-row" style={{ cursor: 'pointer' }} onClick={() => { const n = new Set(on); n.has(c.i) ? n.delete(c.i) : n.add(c.i); setOn(n); }}>
          <Check on={on.has(c.i)} onChange={() => { const n = new Set(on); n.has(c.i) ? n.delete(c.i) : n.add(c.i); setOn(n); }} label={`Channel ${c.channel}`} />
          <div className="grow"><div className="title">{c.service} {c.channel}</div>{c.note && <div className="tiny muted">{c.note}</div>}</div>
          <div className="num strong">{c.mhz.toFixed(4)} MHz</div>
        </div>
      ))}</div>
      <p className="tiny muted mt-8">US frequencies and rules. FRS needs no license (radio's own antenna only); GMRS needs an FCC license that covers your family; amateur frequencies need a ham license; NOAA weather is receive only. Other countries differ.</p>
    </Modal>
  );
}

/** Picks the family's primary and backup channels (settings radio_primary_channel / radio_backup_channel). */
function ChannelPicks({ channels }: { channels: any[] }) {
  const s = useSettings();
  const { primary, backup, picked } = familyChannels(channels, s);
  const save = async (k: string, v: string, label: string) => {
    try { const { batch } = await saveSettings({ [k]: v ? Number(v) : null }); toast(`${label} saved`, { batch }); } catch (e) { toastError(e); }
  };
  const opts = channels.map((c: any) => <option key={c.id} value={c.id}>{c.name} · {Number(c.mhz).toFixed(4)} MHz{c.purpose ? ` · ${c.purpose}` : ''}</option>);
  return (
    <div className="form-grid" style={{ padding: '4px 16px 12px' }}>
      <div className="field">
        <label htmlFor="ch-primary">Primary channel</label>
        <select id="ch-primary" className="select" value={picked ? primary.id : ''} onChange={(e) => save('radio_primary_channel', e.target.value, 'Primary channel')}>
          <option value="">{primary ? `Automatic (${primary.name})` : 'Automatic'}</option>{opts}
        </select>
        <span className="hint">Where the family talks first. Printed on the wallet cards.</span>
      </div>
      <div className="field">
        <label htmlFor="ch-backup">Backup channel</label>
        <select id="ch-backup" className="select" value={backup ? backup.id : ''} onChange={(e) => save('radio_backup_channel', e.target.value, 'Backup channel')}>
          <option value="">None</option>{channels.filter((c: any) => c !== primary).map((c: any) => <option key={c.id} value={c.id}>{c.name} · {Number(c.mhz).toFixed(4)} MHz{c.purpose ? ` · ${c.purpose}` : ''}</option>)}
        </select>
        <span className="hint">Where to switch when the primary is busy or jammed.</span>
      </div>
    </div>
  );
}

function ChannelPlan({ channels }: { channels: any[] }) {
  const s = useSettings();
  const fam = familyChannels(channels, s);
  const [edit, setEdit] = useState<any>(null);
  const [pick, setPick] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const doImport = async (f: File) => {
    try {
      const csv = await f.text();
      let replace = false;
      if (channels.length) replace = await confirmDialog('Replace your channel plan with this file?', { detail: `Replace removes your ${channels.length} channels first; Cancel adds the file's channels to them.`, ok: 'Replace' });
      const r = await api('/radio/chirp', { body: { csv, replace }, batch: uid() });
      await refresh(['radio_channels']);
      toast(`Imported ${r.added} channels${r.removed ? `, replaced ${r.removed}` : ''}`, { batch: r.batch });
    } catch (e) { toastError(e); } finally { if (fileRef.current) fileRef.current.value = ''; }
  };
  const tone = (c: any) => (c.tone_mode === 'DTCS' ? `DCS ${String(c.dtcs || 23).padStart(3, '0')}` : c.tone_mode ? `${c.tone_mode === 'TSQL' ? 'T/R' : 'T'} ${c.tone}` : '');
  const offset = (c: any) => (c.duplex === '+' || c.duplex === '-' ? `${c.duplex}${c.offset_mhz}` : c.duplex === 'split' ? `TX ${c.offset_mhz}` : c.duplex === 'off' ? 'RX only' : '');
  return (
    <div className="card flush mt-16">
      <div className="card-head wrap" style={{ padding: '16px 16px 4px', gap: 8 }}>
        <h2 className="grow"><Radio size={17} style={{ verticalAlign: -3 }} /> Radio channel plan</h2>
        <button className="btn sm" onClick={() => setPick(true)}><Plus size={14} /> Standard channels</button>
        <button className="btn sm" onClick={() => setEdit({})}><Plus size={14} /> Channel</button>
        <button className="btn sm ghost" onClick={() => fileRef.current?.click()}><Upload size={14} /> Import CHIRP</button>
        <a className={`btn sm ghost ${channels.length ? '' : 'disabled'}`} href={`${BASE ? `${BASE}/` : ''}api/radio/chirp.csv`} aria-disabled={!channels.length}><Download size={14} /> Export CHIRP CSV</a>
        <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && doImport(e.target.files[0])} />
      </div>
      {channels.length > 0 && <ChannelPicks channels={channels} />}
      {channels.length === 0 ? <Empty icon="📻" title="No channels yet" text="Pick a family channel (e.g. GMRS 20 with a tone), your local repeaters and NOAA weather. Export to CHIRP to program every radio the same way." /> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>#</th><th>Name</th><th className="right">MHz</th><th>Offset</th><th>Tone</th><th>Mode</th><th>Service</th><th>Use</th></tr></thead>
          <tbody>{channels.map((c: any, i: number) => (
            <tr key={c.id} className="clickable" onClick={() => setEdit(c)}>
              <td className="muted num">{i + 1}</td><td className="strong" style={{ whiteSpace: 'nowrap' }}>{c.name}{c === fam.primary && <span className="badge green" style={{ marginLeft: 6 }}>Primary</span>}{c === fam.backup && <span className="badge blue" style={{ marginLeft: 6 }}>Backup</span>}</td><td className="right num">{Number(c.mhz).toFixed(4)}</td><td className="num">{offset(c)}</td><td className="num">{tone(c)}</td><td>{c.mode}</td><td><span className="badge">{c.service}</span></td><td className="small">{c.purpose || c.notes || ''}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <p className="tiny muted" style={{ padding: '8px 16px 14px' }}>CHIRP (chirpmyradio.com) programs most handhelds: File → Import the CSV into your radio's image, then upload it to the radio. The table prints with the binder.</p>
      {pick && <ReferencePicker onClose={() => setPick(false)} />}
      {edit && <RecordForm collection="radio_channels" record={edit.id ? edit : undefined} onClose={() => setEdit(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------- check-ins

function useNow(ms = 30000) {
  const [n, setN] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setN(new Date()), ms); return () => clearInterval(t); }, [ms]);
  return n;
}

export function NextCheckin({ compact = false }: { compact?: boolean }) {
  const s = useSettings();
  const now = useNow();
  const nx = nextCheckin(Array.isArray(s.checkins) ? s.checkins : [], now);
  if (!nx) return compact ? null : <span className="small muted">No check-ins scheduled</span>;
  const mins = Math.round((nx.at.getTime() - now.getTime()) / 60000);
  const label = nx.open ? `Now, until ${hhmm(new Date(nx.at.getTime() + (nx.c.duration_min || 5) * 60000))}` : mins < 60 ? `in ${mins} min (${hhmm(nx.at)})` : `at ${hhmm(nx.at)}`;
  return <span className={compact ? '' : 'small'}><b style={nx.open ? { color: 'var(--green)' } : undefined}>{label}</b>{nx.c.channel ? ` · ${nx.c.channel}` : ''}</span>;
}

function CheckinSchedule({ channels }: { channels: any[] }) {
  const s = useSettings();
  const list: Checkin[] = Array.isArray(s.checkins) ? s.checkins : [];
  const [draft, setDraft] = useState<Checkin[]>(list);
  useEffect(() => setDraft(list), [JSON.stringify(list)]);
  const save = async (next: Checkin[]) => {
    setDraft(next);
    try { const { batch } = await saveSettings({ checkins: next }); toast('Check-in schedule saved', { batch }); } catch (e) { toastError(e); }
  };
  const upd = (i: number, ch: Partial<Checkin>) => setDraft(draft.map((c, j) => (j === i ? { ...c, ...ch } : c)));
  const dirty = JSON.stringify(draft) !== JSON.stringify(list);
  return (
    <div className="card col" style={{ gap: 12 }}>
      <div className="row wrap"><h3 className="grow" style={{ whiteSpace: 'nowrap', flex: '1 0 auto' }}><Clock size={16} style={{ verticalAlign: -3 }} /> Check-in schedule</h3><NextCheckin /></div>
      <p className="tiny muted">When separated, everyone turns their radio on at these times. Short windows on the hour save batteries.</p>
      {draft.map((c, i) => (
        <div key={i} className="row wrap" style={{ gap: 6, alignItems: 'flex-end', paddingBottom: 8, borderBottom: i < draft.length - 1 ? '1px solid var(--border)' : undefined }}>
          <Seg value={c.every} onChange={(v) => upd(i, { every: v as any })} options={[{ value: 'hour', label: 'Hourly' }, { value: 'day', label: 'Daily' }]} />
          {c.every === 'day' && <input className="input sm" type="number" min={0} max={23} value={c.hour ?? 12} onChange={(e) => upd(i, { hour: Math.max(0, Math.min(23, Number(e.target.value))) })} style={{ width: 64 }} aria-label="Hour" />}
          <span className="small muted">at :</span>
          <input className="input sm" type="number" min={0} max={59} value={c.minute} onChange={(e) => upd(i, { minute: Math.max(0, Math.min(59, Number(e.target.value))) })} style={{ width: 64 }} aria-label="Minute" />
          <span className="small muted">for</span>
          <input className="input sm" type="number" min={1} max={60} value={c.duration_min ?? 5} onChange={(e) => upd(i, { duration_min: Math.max(1, Number(e.target.value)) })} style={{ width: 60 }} aria-label="Minutes" />
          <span className="small muted">min on</span>
          <SuggestInput className="input sm" options={channels.map((x: any) => ({ value: x.name }))} value={c.channel || ''} onValue={(channel) => upd(i, { channel })} placeholder="channel" style={{ flex: '1 1 160px', minWidth: 120 }} aria-label="Channel" title={c.channel || ''} />
          <button className="icon-btn" aria-label="Remove" onClick={() => save(draft.filter((_, j) => j !== i))}><Trash2 size={15} /></button>
          <textarea className="textarea" value={c.notes || ''} onChange={(e) => upd(i, { notes: e.target.value })} placeholder="notes (what to report, who listens…)"
            rows={Math.min(8, Math.max(3, Math.ceil((c.notes || '').length / 45) + (c.notes || '').split('\n').length - 1))}
            style={{ flex: '1 1 100%', minHeight: 0, fieldSizing: 'content', maxHeight: 240 } as any} aria-label="Notes" />
        </div>
      ))}
      <div className="row wrap">
        <button className="btn sm" onClick={() => setDraft([...draft, { every: 'hour', minute: 0, duration_min: 5, channel: channels[0]?.name || '' }])}><Plus size={14} /> Add a time</button>
        {dirty && <button className="btn sm primary" onClick={() => save(draft)}>Save</button>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- cheat sheet

function MorsePlayer() {
  const [text, setText] = useState('SOS');
  const [flash, setFlash] = useState(false);
  const [lit, setLit] = useState(false);
  const stop = useRef(false);
  const code = toMorse(text);
  const play = async (light: boolean) => {
    stop.current = false;
    const unit = 80; // ms, about 15 words a minute
    let ctx: AudioContext | null = null, osc: OscillatorNode | null = null, gain: GainNode | null = null;
    if (!light) {
      ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      osc = ctx.createOscillator(); gain = ctx.createGain(); osc.frequency.value = 650; gain.gain.value = 0; osc.connect(gain).connect(ctx.destination); osc.start();
    } else setFlash(true);
    const on = (v: boolean) => { if (light) setLit(v); else gain!.gain.setTargetAtTime(v ? 0.25 : 0, ctx!.currentTime, 0.005); };
    const wait = (n: number) => new Promise((r) => setTimeout(r, n * unit));
    for (const ch of code) {
      if (stop.current) break;
      if (ch === '.') { on(true); await wait(1); on(false); await wait(1); }
      else if (ch === '-') { on(true); await wait(3); on(false); await wait(1); }
      else if (ch === ' ') await wait(2);
      else if (ch === '/') await wait(2);
    }
    on(false);
    if (ctx) { osc!.stop(); ctx.close(); }
    setFlash(false);
  };
  return (
    <div className="col" style={{ gap: 8 }}>
      <input className="input" value={text} onChange={(e) => setText(e.target.value)} aria-label="Text to send in Morse" />
      <div className="morse small" style={{ wordBreak: 'break-word' }}>{code || '—'}</div>
      <div className="row wrap" style={{ gap: 6 }}>
        <button className="btn sm" onClick={() => play(false)}><Volume2 size={14} /> Play sound</button>
        <button className="btn sm" onClick={() => play(true)}><Lightbulb size={14} /> Flash screen</button>
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(70px, 1fr))', gap: 4 }}>
        {Object.entries(MORSE).slice(0, 36).map(([k, v]) => <div key={k} className="small"><b>{k}</b> <span className="morse muted">{v}</span></div>)}
      </div>
      {flash && <div onClick={() => { stop.current = true; setFlash(false); }} style={{ position: 'fixed', inset: 0, zIndex: 1000, background: lit ? '#fff' : '#000', display: 'grid', placeItems: 'end center', paddingBottom: 40, color: '#666' }}>Tap to stop</div>}
    </div>
  );
}

function CheatSheet() {
  const [t, setT] = useState<'phonetic' | 'morse' | 'prowords'>('phonetic');
  return (
    <div className="card col" style={{ gap: 12 }}>
      <div className="row wrap"><h3 className="grow" style={{ whiteSpace: 'nowrap', flex: '1 0 auto' }}>Radio cheat sheet</h3>
        <Seg value={t} onChange={(v) => setT(v as any)} options={[{ value: 'phonetic', label: 'Phonetic' }, { value: 'morse', label: 'Morse' }, { value: 'prowords', label: 'How to call' }]} /></div>
      {t === 'phonetic' && <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 4 }}>{PHONETIC.map(([k, v]) => <div key={k} className="small"><b style={{ display: 'inline-block', width: 16 }}>{k}</b> {v}</div>)}</div>}
      {t === 'morse' && <MorsePlayer />}
      {t === 'prowords' && <div className="col" style={{ gap: 8 }}>
        <ol className="small" style={{ paddingLeft: 18, margin: 0 }}>{CALL_SCRIPT.map((x) => <li key={x} style={{ marginBottom: 4 }}>{x}</li>)}</ol>
        <table className="table"><tbody>{PROWORDS.map(([k, v]) => <tr key={k}><td className="strong" style={{ whiteSpace: 'nowrap' }}>{k}</td><td className="small">{v}</td></tr>)}</tbody></table>
      </div>}
    </div>
  );
}

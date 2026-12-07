import { useEffect, useState } from 'react';
import { Plus, Radio, Sparkles, Phone, MapPin, Star, Navigation } from 'lucide-react';
import { useRows, useSettings, saveSettings } from '../lib/store';
import { PageHead, Empty, toast, toastError } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { askAssistant, usePageContext } from '../App';

const PACE = [
  { k: 'pace_primary', l: 'P', name: 'Primary', tone: 'green', hint: 'How you normally reach each other' },
  { k: 'pace_alternate', l: 'A', name: 'Alternate', tone: 'blue', hint: 'If the primary fails' },
  { k: 'pace_contingency', l: 'C', name: 'Contingency', tone: 'yellow', hint: 'Slower, but works when networks are jammed' },
  { k: 'pace_emergency', l: 'E', name: 'Emergency', tone: 'red', hint: 'Last resort — no infrastructure' },
];
const MP_ICON: Record<string, string> = { home: '🏠', neighborhood: '🌳', town: '🏛️', 'out-of-area': '🛣️', 'evacuation-destination': '🏕️' };

function PaceCard({ p }: { p: (typeof PACE)[number] }) {
  const s = useSettings();
  const [v, setV] = useState(s[p.k] || '');
  useEffect(() => { if (document.activeElement?.id !== p.k) setV(s[p.k] || ''); }, [s[p.k]]);
  return (
    <div className="card col" style={{ gap: 10 }}>
      <div className="row"><div className={`icon-tile ${p.tone}`} style={{ fontFamily: 'var(--display)', fontWeight: 700 }}>{p.l}</div><div><div className="strong">{p.name}</div><div className="tiny muted">{p.hint}</div></div></div>
      <textarea id={p.k} className="textarea" rows={2} style={{ minHeight: 60 }} value={v} onChange={(e) => setV(e.target.value)}
        onBlur={async () => { if (v !== s[p.k]) { try { const { batch } = await saveSettings({ [p.k]: v }); toast(`${p.name} method saved`, { batch }); } catch (e) { toastError(e); } } }} aria-label={`${p.name} communication method`} />
    </div>
  );
}

export default function Comms() {
  const contacts = useRows('contacts');
  const points = useRows('meeting_points');
  const s = useSettings();
  const [edit, setEdit] = useState<{ c: string; r: any } | null>(null);
  const [notes, setNotes] = useState(s.comms_notes || '');
  usePageContext(`Comms & contacts page (${contacts.length} contacts, ${points.length} meeting points)`);
  const hasOOA = contacts.some((c: any) => c.role === 'out-of-area');

  return (
    <div className="page">
      <PageHead eyebrow={<><Radio size={14} /> Plan</>} title="Comms & contacts" sub="How your family finds each other when phones don’t work: a PACE plan, contacts on paper, and places to meet."
        actions={<button className="btn" onClick={() => askAssistant('Review my communication plan, contacts and meeting points. What is missing? Suggest a PACE plan with radio channels and a check-in schedule, and update it.')}><Sparkles size={16} /> Review plan</button>} />

      <h2 style={{ marginBottom: 12 }}>PACE plan</h2>
      <div className="grid c4" style={{ marginBottom: 24 }}>{PACE.map((p) => <PaceCard key={p.k} p={p} />)}</div>

      <div className="grid c2">
        <div className="card flush">
          <div className="card-head" style={{ padding: '16px 16px 4px' }}><h2>Contacts</h2><button className="btn sm" onClick={() => setEdit({ c: 'contacts', r: {} })}><Plus size={14} /> Add</button></div>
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
                  </div>
                  {m.address && <a className="btn sm ghost" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(m.address)}`} onClick={(e) => e.stopPropagation()}>Map</a>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="card mt-16">
        <h3>Check-in schedule & notes</h3>
        <textarea className="textarea mt-8" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. If separated, turn radios on at the top of every hour for 5 minutes on GMRS channel 20. Leave a note on the fridge saying where you went."
          onBlur={async () => { if (notes !== (s.comms_notes || '')) { try { const { batch } = await saveSettings({ comms_notes: notes }); toast('Notes saved', { batch }); } catch (e) { toastError(e); } } }} aria-label="Comms notes" />
      </div>
      {edit && <RecordForm collection={edit.c} record={edit.r.id ? edit.r : undefined} onClose={() => setEdit(null)} fields={edit.c === 'meeting_points' ? ['name', 'kind', 'address', 'route', 'distance_km', 'notes'] : undefined} />}
    </div>
  );
}

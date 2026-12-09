import { useEffect, useRef, useState } from 'react';
import { Search, Loader2, Plus, ChevronDown, X } from 'lucide-react';
import { api, uid } from '../lib/api';
import { createRow, updateRow, useRows, useSettings } from '../lib/store';
import { toast, toastError } from './ui';
import { RecordForm } from './RecordForm';

type Hit = { name: string; lat: number; lon: number; share?: number };
const FIELDS = ['name', 'kind', 'address', 'waypoint_id', 'route', 'distance_km', 'lat', 'lon', 'notes'];
const WP_ICON: Record<string, string> = { water: '💧', cache: '📦', shelter: '⛺', medical: '⛑️', fuel: '⛽', food: '🍞', hazard: '⚠️', checkpoint: '🚩', other: '📍' };

/** Address -> best map matches (OpenStreetMap, needs internet). */
export const findAddress = (q: string) => api<Hit[]>('/geocode', { body: { q } });

/** A waypoint for a found address; returns its id. */
async function addWaypoint(name: string, hit: Hit, batch: string) {
  const { row } = await createRow('waypoints', { name: name || hit.name.split(',')[0], lat: hit.lat, lon: hit.lon, notes: hit.name }, batch);
  return row.id as number;
}

/**
 * Looks up a meeting point's address, adds a waypoint there and links the two (one undoable change).
 * Returns the coordinates, or null when the address was not found.
 */
export async function placeMeetingPoint(m: any): Promise<Hit | null> {
  const [hit] = await findAddress(m.address);
  if (!hit) return null;
  const batch = uid();
  const waypoint_id = await addWaypoint(m.name, hit, batch);
  await updateRow('meeting_points', m.id, { waypoint_id }, batch);
  toast(`${m.name} is on the map: ${hit.name}`, { batch });
  return hit;
}

/** Meeting point editor: link a map waypoint, or find the address and add one. */
export function MeetingPointForm({ record, defaults, onClose, onSaved }: { record?: any; defaults?: Record<string, any>; onClose: () => void; onSaved?: (row: any) => void }) {
  const wps = useRows('waypoints');
  const points = useRows('meeting_points');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const st = useSettings();
  const home = st.home_lat != null && st.home_lon != null ? { lat: st.home_lat, lon: st.home_lon } : null;
  const linked = (d: any) => (d.waypoint_id != null && d.waypoint_id !== '') || !!d._place;

  const search = async (d: any, set: (k: string, v: any) => void) => {
    setBusy(true);
    try {
      const r = await findAddress(d.address);
      setHits(r);
      if (!r.length) toast('No match for that address. Try adding the town, or pick the place on the Maps page.');
      if (r.length === 1) { set('_place', r[0]); set('waypoint_id', ''); }
    } catch (e) { toastError(e); }
    setBusy(false);
  };

  const beforeSave = async (payload: any, { draft, isNew, batch }: { draft: any; isNew: boolean; batch: string }) => {
    let place: Hit | undefined = draft._place;
    // A new or changed address with no place on the map yet: look it up and add a waypoint.
    const addressChanged = isNew || (payload.address || '') !== (record?.address || '');
    if (!place && payload.waypoint_id == null && payload.lat == null && payload.address && addressChanged) {
      try {
        [place] = await findAddress(payload.address);
        if (!place) toast('Address not found on the map: pick the place on the Maps page or link a waypoint.');
      } catch (e: any) { toast(`Saved without a map place: ${e.message}`); }
    }
    if (place) {
      payload.waypoint_id = await addWaypoint(place.share ? place.name : payload.name, place, batch);
      // Picked another meeting point's spot: both are linked to the new waypoint, so they stay together.
      if (place.share) await updateRow('meeting_points', place.share, { waypoint_id: payload.waypoint_id }, batch);
      delete payload.lat; delete payload.lon;
    }
    return payload;
  };

  return (
    <RecordForm collection="meeting_points" title={record?.id ? 'Edit meeting point' : 'New meeting point'} record={record} defaults={defaults} fields={FIELDS} onClose={onClose} onSaved={onSaved} beforeSave={beforeSave}
      visible={(k, d) => !((k === 'lat' || k === 'lon') && linked(d))}
      hints={{ waypoint_id: 'Pick one of your waypoints, or another place on the map to add a waypoint there. Linked, the meeting point shows on the map at the waypoint, and moving either one moves both. A new address is looked up on OpenStreetMap when you save (needs internet).' }}
      custom={{
        waypoint_id: (d, set) => (
          <div className="col" style={{ gap: 6 }}>
            <PlacePicker d={d} set={set} record={record} wps={wps} points={points} home={home} busy={busy} onFind={() => search(d, set)} />
            {hits && hits.length > 1 && (
              <div className="rows" style={{ border: '1px solid var(--border)', borderRadius: 8 }}>
                <div className="tiny muted" style={{ padding: '6px 12px 0' }}>Several matches for the address: pick one</div>
                {hits.map((h, i) => (
                  <button type="button" key={i} className="item-row" style={{ textAlign: 'left', width: '100%', background: d._place === h ? 'var(--accent-soft)' : 'transparent', color: 'inherit', border: 0 }}
                    onClick={() => { set('_place', h); set('waypoint_id', ''); }}>
                    <span className="small grow">{h.name}</span><span className="tiny muted num">{h.lat.toFixed(4)}, {h.lon.toFixed(4)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ),
      }} />
  );
}

/**
 * The map place dropdown. Drawn in the page, not a native <select>: a native option list sits outside the page,
 * and picking from it could land on the dialog's backdrop and close the form without saving.
 * Lists waypoints, and other places on the map that are not waypoints (meeting points with their own
 * coordinates, home): picking one of those adds a waypoint there.
 */
function PlacePicker({ d, set, record, wps, points, home, busy, onFind }: {
  d: any; set: (k: string, v: any) => void; record?: any; wps: any[]; points: any[]; home: { lat: number; lon: number } | null; busy: boolean; onFind: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    panel.current?.scrollIntoView({ block: 'nearest' });
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  const wp = d.waypoint_id != null && d.waypoint_id !== '' ? wps.find((w: any) => w.id === Number(d.waypoint_id)) : null;
  const hasCoords = d.lat != null && d.lat !== '' && d.lon != null && d.lon !== '';
  const others = points.filter((p: any) => p.id !== record?.id && p.waypoint_id == null && p.lat != null && p.lon != null);
  const same = (a: any, b: any) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lon - b.lon) < 1e-6;
  const showHome = home && !wps.some((w: any) => same(w, home)) && !others.some((p: any) => same(p, home));
  const match = (name: string) => !q.trim() || name.toLowerCase().includes(q.trim().toLowerCase());
  const pick = (fn: () => void) => { fn(); setOpen(false); setQ(''); };
  const linkTo = (id: number) => pick(() => { set('_place', null); set('waypoint_id', id); });
  const newAt = (p: Hit) => pick(() => { set('waypoint_id', ''); set('_place', p); });
  const total = wps.length + others.length + (showHome ? 1 : 0);

  const label = wp ? <>{WP_ICON[wp.kind] || '📍'} {wp.name}</>
    : d._place ? <>📍 New waypoint{d._place.name ? <> at {d._place.name}</> : ' at these coordinates'} <span className="tiny muted">(added when you save)</span></>
    : hasCoords ? <span className="muted">Own coordinates ({Number(d.lat).toFixed(4)}, {Number(d.lon).toFixed(4)}), no waypoint</span>
    : <span className="muted">Not on the map</span>;
  const item = (key: string, icon: string, name: string, meta: string, onClick: () => void, on = false) => (
    <button type="button" key={key} role="option" aria-selected={on} className="item-row" onClick={onClick}
      style={{ textAlign: 'left', width: '100%', background: on ? 'var(--accent-soft)' : 'transparent', color: 'inherit', border: 0, padding: '8px 12px' }}>
      <span style={{ fontSize: 17, width: 22, textAlign: 'center' }}>{icon}</span>
      <span className="small grow">{name}</span>
      {meta && <span className="tiny muted num">{meta}</span>}
    </button>
  );
  const head = (t: string) => <div className="tiny muted strong" style={{ padding: '8px 12px 2px', textTransform: 'uppercase', letterSpacing: '.04em' }}>{t}</div>;
  const ll = (p: any) => `${Number(p.lat).toFixed(4)}, ${Number(p.lon).toFixed(4)}`;

  return (
    <div ref={box} style={{ position: 'relative' }} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}>
      <div className="row" style={{ gap: 6 }}>
        <button type="button" className="select grow" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}
          style={{ textAlign: 'left', display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', backgroundImage: 'none' }}>
          <span className="grow ellipsis">{label}</span><ChevronDown size={16} />
        </button>
        {(wp || d._place) && <button type="button" className="icon-btn" aria-label={wp ? 'Unlink the waypoint' : 'Cancel the new waypoint'} title={wp ? 'Unlink' : 'Cancel'}
          onClick={() => { set('_place', null); set('waypoint_id', ''); }}><X size={16} /></button>}
      </div>
      {open && (
        <div role="listbox" ref={panel} style={{ marginTop: 4, maxHeight: 300, overflowY: 'auto',
          background: 'var(--surface)', border: '1px solid var(--border-strong)', borderRadius: 10, paddingBottom: 4 }}>
          {total > 8 && <div style={{ padding: 8 }}><input className="input" autoFocus placeholder="Filter places" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter places" /></div>}
          {head('Add a waypoint')}
          {hasCoords && !wp && !d._place && item('new', '➕', 'New waypoint at these coordinates', ll(d), () => newAt({ name: '', lat: Number(d.lat), lon: Number(d.lon) }))}
          {item('find', busy ? '⏳' : '🔍', d.address?.trim() ? 'Find the address on the map' : 'Find the address (type one above first)', '', () => { if (d.address?.trim() && !busy) { setOpen(false); onFind(); } })}
          {wps.some((w: any) => match(w.name)) && head('Your waypoints')}
          {wps.filter((w: any) => match(w.name)).map((w: any) => {
            const other = points.find((p: any) => p.waypoint_id === w.id && p.id !== record?.id);
            return item(`w${w.id}`, WP_ICON[w.kind] || '📍', `${w.name}${other ? ` · used by ${other.name}` : ''}${home && same(w, home) ? ' · home' : ''}`, ll(w), () => linkTo(w.id), wp?.id === w.id);
          })}
          {(others.some((p: any) => match(p.name)) || (showHome && match('Home'))) && head('Other places on the map (adds a waypoint there)')}
          {showHome && match('Home') && item('home', '🏠', 'Home', ll(home), () => newAt({ name: 'Home', lat: home!.lat, lon: home!.lon }))}
          {others.filter((p: any) => match(p.name)).map((p: any) => item(`m${p.id}`, '🚩', `${p.name} (meeting point)`, ll(p), () => newAt({ name: p.name, lat: p.lat, lon: p.lon, share: p.id })))}
          {!total && <div className="tiny muted" style={{ padding: '6px 12px 8px' }}>No waypoints yet: tap the map on the Offline maps page to add some.</div>}
        </div>
      )}
    </div>
  );
}

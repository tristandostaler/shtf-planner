import { useState } from 'react';
import { Search, Loader2, Plus, MapPin } from 'lucide-react';
import { api, uid } from '../lib/api';
import { createRow, updateRow, useRows } from '../lib/store';
import { toast, toastError } from './ui';
import { RecordForm } from './RecordForm';

type Hit = { name: string; lat: number; lon: number };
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
  // An in-form list rather than a native dropdown: a native option list is drawn outside the page, and picking
  // from it can land on the dialog's backdrop and close the dialog (seen in some browsers and the Home Assistant app).
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState('');
  const linked = (d: any) => (d.waypoint_id != null && d.waypoint_id !== '') || !!d._place;

  const search = async (d: any, set: (k: string, v: any) => void) => {
    setBusy(true);
    try {
      const r = await findAddress(d.address);
      setHits(r);
      if (r.length > 1) toast('Several matches: pick one below');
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
      payload.waypoint_id = await addWaypoint(payload.name, place, batch);
      delete payload.lat; delete payload.lon;
    }
    return payload;
  };

  return (
    <RecordForm collection="meeting_points" title={record?.id ? 'Edit meeting point' : 'New meeting point'} record={record} defaults={defaults} fields={FIELDS} onClose={onClose} onSaved={onSaved} beforeSave={beforeSave}
      visible={(k, d) => !((k === 'lat' || k === 'lon') && linked(d))}
      hints={{ waypoint_id: 'Linked to a waypoint, the meeting point shows on the map there, and moving either one moves both. A new address is looked up on OpenStreetMap when you save (needs internet).' }}
      custom={{
        waypoint_id: (d, set) => {
          const wp = d.waypoint_id != null && d.waypoint_id !== '' ? wps.find((w: any) => w.id === Number(d.waypoint_id)) : null;
          const hasCoords = d.lat != null && d.lat !== '' && d.lon != null && d.lon !== '';
          const unlink = () => { set('_place', null); set('waypoint_id', ''); };
          return (
            <div className="col" style={{ gap: 8 }}>
              <div className="row" style={{ gap: 8, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 8 }}>
                <span className="small grow">
                  {wp ? <>{WP_ICON[wp.kind] || '📍'} Linked to waypoint <b>{wp.name}</b></>
                    : d._place ? <>📍 New waypoint {d._place.name ? <>at <b>{d._place.name}</b></> : 'at these coordinates'}, added when you save</>
                    : hasCoords ? <>Own coordinates ({Number(d.lat).toFixed(4)}, {Number(d.lon).toFixed(4)}), no waypoint</>
                    : <span className="muted">Not on the map yet</span>}
                </span>
                {(wp || d._place) && <button type="button" className="btn sm ghost" onClick={unlink}>{wp ? 'Unlink' : 'Cancel'}</button>}
              </div>
              <div className="row wrap" style={{ gap: 6 }}>
                <button type="button" className="btn sm" disabled={!hasCoords || !!wp || !!d._place} onClick={() => set('_place', { name: '', lat: Number(d.lat), lon: Number(d.lon) })}
                  title={hasCoords ? 'Add a waypoint at this meeting point\'s coordinates and link it' : 'Enter the latitude and longitude below, or use Find address'}>
                  <Plus size={14} /> New waypoint
                </button>
                <button type="button" className="btn sm" disabled={!d.address?.trim() || busy} onClick={() => search(d, set)} title={d.address?.trim() ? 'Look up the address on OpenStreetMap and add a waypoint there' : 'Type an address first'}>
                  {busy ? <Loader2 size={14} className="spin" /> : <Search size={14} />} Find address
                </button>
                <button type="button" className={`btn sm ${picking ? 'primary' : ''}`} disabled={!wps.length} onClick={() => setPicking(!picking)}
                  title={wps.length ? 'Link one of your waypoints' : 'No waypoints yet: add them on the Offline maps page'}>
                  <MapPin size={14} /> {wps.length ? 'Link existing waypoint' : 'No waypoints yet'}
                </button>
              </div>
              {picking && (
                <div className="col" style={{ gap: 6 }}>
                  {wps.length > 6 && <input className="input" placeholder="Filter waypoints" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter waypoints" />}
                  <div className="rows" style={{ border: '1px solid var(--border)', borderRadius: 8, maxHeight: 220, overflowY: 'auto' }}>
                    {wps.filter((w: any) => !q.trim() || w.name.toLowerCase().includes(q.trim().toLowerCase())).map((w: any) => {
                      const other = points.find((p: any) => p.waypoint_id === w.id && p.id !== record?.id);
                      const on = wp?.id === w.id;
                      return (
                        <button type="button" key={w.id} className="item-row" aria-pressed={on} style={{ textAlign: 'left', width: '100%', background: on ? 'var(--accent-soft)' : 'transparent', color: 'inherit', border: 0 }}
                          onClick={() => { set('_place', null); set('waypoint_id', w.id); setPicking(false); setQ(''); }}>
                          <span style={{ fontSize: 18 }}>{WP_ICON[w.kind] || '📍'}</span>
                          <span className="small grow">{w.name}{other && <span className="tiny muted"> · used by {other.name}</span>}</span>
                          <span className="tiny muted num">{Number(w.lat).toFixed(4)}, {Number(w.lon).toFixed(4)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {hits && hits.length > 1 && (
                <div className="rows" style={{ border: '1px solid var(--border)', borderRadius: 8 }}>
                  {hits.map((h, i) => (
                    <button type="button" key={i} className="item-row" style={{ textAlign: 'left', width: '100%', background: d._place === h ? 'var(--accent-soft)' : 'transparent', color: 'inherit', border: 0 }}
                      onClick={() => { set('_place', h); set('waypoint_id', ''); }}>
                      <span className="small grow">{h.name}</span><span className="tiny muted num">{h.lat.toFixed(4)}, {h.lon.toFixed(4)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        },
      }} />
  );
}

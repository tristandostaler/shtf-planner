import { useEffect, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import * as C from '../../../shared/calculators.mjs';
import { findAddress } from './MeetingPointForm';
import { toast } from './ui';

type Pos = { lat: number; lon: number };
const show = (p: Pos) => `${Number(p.lat.toFixed(6))}, ${Number(p.lon.toFixed(6))}`;
const mgrs = (p: Pos) => { try { return C.toMgrs(p).mgrs; } catch { return ''; } };
/** The position as Ready understood it, so a mistake shows before it is used. */
const readAs = (p: Pos) => `= ${show(p)}${mgrs(p) ? ` · MGRS ${mgrs(p)}` : ''}`;

/** One field for a record's lat and lon, typed or pasted in any common form. Unreadable text blocks saving (`_posError`). */
export function PositionInput({ id, draft, set }: { id: string; draft: any; set: (k: string, v: any) => void }) {
  const has = draft.lat != null && draft.lat !== '' && draft.lon != null && draft.lon !== '';
  const [text, setText] = useState(has ? show({ lat: Number(draft.lat), lon: Number(draft.lon) }) : '');
  const typed = useRef<Pos | null>(null);
  // Set from elsewhere (the assistant's suggestions): show that.
  useEffect(() => {
    if (!has || (typed.current && typed.current.lat === draft.lat && typed.current.lon === draft.lon)) return;
    setText(show({ lat: Number(draft.lat), lon: Number(draft.lon) }));
    set('_posError', '');
  }, [draft.lat, draft.lon]);
  const change = (t: string) => {
    setText(t);
    const p = C.parsePosition(t);
    typed.current = p;
    set('lat', p ? p.lat : ''); set('lon', p ? p.lon : '');
    set('_posError', !p && t.trim() ? C.POSITION_HELP : '');
  };
  const p = C.parsePosition(text);
  return <>
    <input id={id} className="input" value={text} onChange={(e) => change(e.target.value)} placeholder="45.5017, -73.5673" autoComplete="off" spellCheck={false} aria-invalid={!!draft._posError} />
    <span className="hint num" style={draft._posError ? { color: 'var(--red)' } : undefined}>{draft._posError || (p ? readAs(p) : 'Latitude, longitude (45.5017, -73.5673 · 42N 71W · 45°30′N 73°34′W), MGRS or UTM')}</span>
  </>;
}

/** The search on the map: a position in any common form (works offline), or an address (asks OpenStreetMap). */
export function MapSearch({ onFound }: { onFound: (p: Pos) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [hits, setHits] = useState<(Pos & { name: string })[]>([]);
  const asked = useRef(0); // an answer to an earlier question is dropped
  const pos = C.parsePosition(q);
  const reset = () => { asked.current++; setBusy(false); setErr(''); setHits([]); };
  const go = (p: Pos) => { reset(); setOpen(false); onFound({ lat: p.lat, lon: p.lon }); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!q.trim()) return;
    if (pos) { go(pos); return; }
    reset();
    if (C.looksLikePosition(q)) { setErr(C.POSITION_HELP); return; }
    const n = asked.current;
    setBusy(true);
    try {
      const r = await findAddress(q);
      if (n !== asked.current) return;
      if (r.length === 1) { go(r[0]); toast(r[0].name); } else if (r.length) setHits(r); else setErr('No match. Try adding the town, or type coordinates.');
    } catch (x: any) { if (n === asked.current) setErr(x.message); }
    if (n === asked.current) setBusy(false);
  };
  return <>
    <button type="button" className="btn sm map-search-btn" aria-expanded={open} onClick={() => { reset(); setOpen(!open); }} title="Go to coordinates or an address" aria-label="Go to coordinates or an address">{open ? <X size={15} /> : <Search size={15} />}</button>
    {open && (
      <form className="map-search" onSubmit={submit} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); reset(); setOpen(false); } }}>
        <div className="row" style={{ gap: 6 }}>
          <input className="input grow" autoFocus value={q} onChange={(e) => { setQ(e.target.value); reset(); }} placeholder="Coordinates or address" aria-label="Coordinates or address" autoComplete="off" spellCheck={false} enterKeyHint="search" />
          <button className="btn sm primary" disabled={busy || !q.trim()}>{busy ? <Loader2 size={15} className="spin" /> : 'Go'}</button>
        </div>
        <div className={`tiny ${pos ? 'num' : 'muted'}`} role="status" style={err ? { color: 'var(--red)' } : undefined}>
          {err || (pos ? readAs(pos) : 'Works offline: 45.5017, -73.5673 · 42N 71W · 45°30′N 73°34′W · MGRS · UTM. An address needs internet.')}
        </div>
        {hits.length > 0 && <div className="rows">{hits.map((h, i) => (
          <button type="button" key={i} className="item-row" onClick={() => go(h)}><span className="small grow">{h.name}</span></button>
        ))}</div>}
      </form>
    )}
  </>;
}

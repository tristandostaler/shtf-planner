import { useEffect, useRef, useState } from 'react';
import { HardDrive, AlertTriangle, Loader2, MemoryStick } from 'lucide-react';
import { api } from '../lib/api';
import { fmtBytes } from '../lib/vault';
import { toastError, confirmDialog } from './ui';

type Place = 'internal' | 'card';
type Status = {
  supported: boolean; location: Place; used: number;
  internal: { free: number | null; total: number | null };
  card: { state: 'none' | 'ready' | 'error'; error: string | null; device: string | null; fat32: boolean; hasData: boolean; free?: number | null; total?: number | null };
  move: { to: Place; phase: 'copying' | 'finishing'; copied: number; total: number } | null;
  error: string | null; copyAt: number | null; copyError: string | null;
};

/** Settings → Storage, in the Home Assistant app only: moves Ready's data to an SD card or USB drive, and back. */
export function StorageCard() {
  const [st, setSt] = useState<Status | null>(null);
  const [away, setAway] = useState(false); // the server is stopped for the last part of a move
  const [busy, setBusy] = useState(false);
  const watching = useRef(false);
  const load = () => api<Status>('/storage').then((s) => {
    if (watching.current && !s.move && !s.error) { location.reload(); return; } // moved: reconnect everything to the new server
    watching.current = !!s.move || (watching.current && !s.error);
    setSt(s); setAway(false);
  }).catch(() => { if (watching.current) setAway(true); });
  const moving = !!st?.move || away;
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!st?.supported) return;
    const t = setInterval(load, moving ? 2000 : 15000);
    return () => clearInterval(t);
  }, [st?.supported, moving]);
  useEffect(() => { if (st?.supported && location.hash === '#storage') document.getElementById('storage')?.scrollIntoView({ block: 'start' }); }, [st?.supported]);
  if (!st?.supported) return null;

  const run = async (path: string, body: any) => {
    setBusy(true);
    try { const s = await api<Status>(path, { body }); watching.current = path !== '/storage/cancel'; setSt(s); if (path === '/storage/use') setAway(true); } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const move = async (to: Place) => {
    const replace = to === 'card' && st.card.hasData;
    const ok = await confirmDialog(to === 'card' ? 'Move all of Ready’s data to the card?' : 'Move all of Ready’s data back to internal storage?', {
      ok: 'Move',
      detail: `${fmtBytes(st.used)} will be copied. You can keep using Ready meanwhile; it closes for a few minutes at the end. The old files are deleted once Ready runs from the new place.${to === 'card' ? ' From then on Home Assistant backups contain your plan (from a daily copy) but not your maps, manuals and library, and Ready needs the card to run.' : ''}${replace ? ' The Ready data already on the card is kept there, in a folder named “set-aside”.' : ''}`,
    });
    if (ok) run('/storage/move', { to, replace });
  };
  const useCard = async () => {
    if (await confirmDialog('Use the Ready data that is on the card?', { ok: 'Use it', detail: 'Ready restarts with the plan and files on the card. The plan you see now is kept in internal storage, in a folder named “set-aside”.' })) run('/storage/use', {});
  };
  const cancel = () => run('/storage/cancel', {});

  const m = st.move;
  const pct = m?.total ? Math.min(100, Math.floor((m.copied / m.total) * 100)) : 0;
  const row = (place: Place, name: string, s: { free?: number | null; total?: number | null }) => (
    <div className="row" style={{ gap: 12 }}>
      <div className={`icon-tile ${st.location === place ? 'accent' : ''}`}>{place === 'card' ? <MemoryStick size={18} /> : <HardDrive size={18} />}</div>
      <div className="grow"><div className="strong">{name}</div>
        <div className="small muted">{s.free != null && s.total != null ? `${fmtBytes(s.free)} free of ${fmtBytes(s.total)}` : 'Not available'}</div></div>
      {st.location === place && <span className="badge green">In use</span>}
    </div>
  );
  return (
    <div className="card col" id="storage" style={{ gap: 14 }}>
      <h2><HardDrive size={18} style={{ verticalAlign: -3 }} /> Storage</h2>
      <p className="small muted" style={{ margin: 0 }}>Ready’s data (plan, vault, maps, manuals and library) takes {fmtBytes(st.used)}.</p>
      {row('internal', 'Internal storage', st.internal)}
      {st.card.state === 'ready' && row('card', 'SD card or USB drive', st.card)}
      {st.card.state === 'none' && <p className="small muted" style={{ margin: 0 }}>To use an SD card or USB drive: put it in, open <b>Settings → Apps → Ready → Configuration</b> in Home Assistant, turn on <b>Show unused optional configuration options</b>, choose the card’s partition under <b>SD card or USB drive</b>, save and restart the app. The card must be formatted as ext4 or exFAT.</p>}
      {st.card.state === 'error' && <p className="small" role="alert" style={{ margin: 0 }}><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> {st.card.error}</p>}
      {st.card.state === 'ready' && st.card.fat32 && <p className="small muted" style={{ margin: 0 }}>This card is formatted as FAT32, which cannot hold files over 4 GB. Format it as ext4 or exFAT for large library archives.</p>}
      {st.error && !moving && <p className="small" role="alert" style={{ margin: 0 }}><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> The data was not moved: {st.error}</p>}
      {moving ? (
        <div className="col" style={{ gap: 8 }}>
          <div className="row small" aria-live="polite"><Loader2 size={15} className="spin" />
            <span className="grow">{away || m?.phase === 'finishing' ? 'Finishing: Ready is closed for a few minutes and comes back by itself.' : `Copying ${fmtBytes(m!.copied)} of ${fmtBytes(m!.total)} (${pct}%). You can keep using Ready.`}</span>
            {!away && m?.phase === 'copying' && <button className="btn ghost" disabled={busy} onClick={cancel}>Cancel</button>}
          </div>
          {!away && m?.phase === 'copying' && <progress value={pct} max={100} style={{ width: '100%' }} aria-label="Moving data" />}
        </div>
      ) : (
        <div className="row wrap">
          {st.location === 'card' && <button className="btn" disabled={busy} onClick={() => move('internal')}>Move back to internal storage</button>}
          {st.location === 'internal' && st.card.state === 'ready' && <button className="btn primary" disabled={busy} onClick={() => move('card')}>Move everything to the card</button>}
          {st.location === 'internal' && st.card.hasData && <button className="btn" disabled={busy} onClick={useCard}>Use the data on the card</button>}
        </div>
      )}
      {st.location === 'card' && !moving && <p className="small muted" style={{ margin: 0 }}>Don’t take the card out while Ready is running. Home Assistant backups contain your plan from a daily copy{st.copyAt ? ` (last one: ${new Date(st.copyAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })})` : ''}, but not the maps, manuals and library on the card.{st.copyError ? ` The last copy failed: ${st.copyError}.` : ''}</p>}
    </div>
  );
}

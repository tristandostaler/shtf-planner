import { useEffect, useMemo, useState } from 'react';
import { Smartphone, Download, Loader2, AlertTriangle, RefreshCw } from 'lucide-react';
import qrcode from 'qrcode-generator';
import { api, BASE } from '../lib/api';
import { fmtBytes } from '../lib/vault';
import { toastError } from './ui';

type Status = { ready: boolean; version: string | null; size: number | null; checked_at: string | null; progress: { got: number; total: number } | null; error: string; addresses: string[]; releases: string };

/** Black on white in every theme: cameras need that. */
function Qr({ text, label }: { text: string; label: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M'); q.addData(text); q.make();
    const n = q.getModuleCount(); let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return { n, d };
  }, [text]);
  return <svg role="img" aria-label={label} viewBox={`-4 -4 ${svg.n + 8} ${svg.n + 8}`} shapeRendering="crispEdges" style={{ width: 210, maxWidth: '100%', background: '#fff', borderRadius: 12 }}><path d={svg.d} fill="#000" /></svg>;
}

/** Settings → Android app: this server hands the app (its APK) to phones on the network, also without internet. */
export function AndroidAppCard() {
  const [st, setSt] = useState<Status | null>(null);
  const load = () => api<Status>('/android-app').then(setSt).catch(() => {});
  useEffect(() => { load(); }, []);
  useEffect(() => { if (!st?.progress) return; const t = setInterval(load, 1000); return () => clearInterval(t); }, [!!st?.progress]);
  useEffect(() => { if (st && location.hash === '#android') document.getElementById('android')?.scrollIntoView({ block: 'start' }); }, [!!st]);
  if (!st) return null;
  const get = () => api<Status>('/android-app', { body: {} }).then(setSt).catch(toastError);
  const here = location.hostname === 'localhost' || location.hostname.startsWith('127.');
  // Opened on the server itself: other devices need its address on the network.
  const origin = here ? (st.addresses[0] ? `${location.protocol}//${st.addresses[0]}${location.port ? `:${location.port}` : ''}` : '') : location.origin;
  const page = BASE || !origin ? '' : `${origin}/get-app`;
  const p = st.progress;
  return (
    <div className="card col" id="android" style={{ gap: 14 }}>
      <h2><Smartphone size={18} style={{ verticalAlign: -3 }} /> Android app</h2>
      <p className="small muted" style={{ margin: 0 }}>Ready can keep a copy of its Android app here and hand it to phones on your network, also when the internet is down. {st.ready ? 'The copy is kept up to date while there is internet.' : 'Get the copy now, while there is internet.'}</p>
      {st.ready && !BASE && page && (
        <div className="row wrap" style={{ gap: 18, alignItems: 'flex-start' }}>
          <Qr text={page} label="Code that opens the page with the app" />
          <div className="col grow" style={{ gap: 8, minWidth: 220 }}>
            <b>Scan this with the phone’s camera</b>
            <span className="small muted">The phone must be on the same network. Or type this in its browser:</span>
            <a href={page} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)', wordBreak: 'break-all' }}>{page}</a>
            <span className="small muted">This page needs no passcode: it has only the app, and nothing of your plan.</span>
          </div>
        </div>
      )}
      {st.ready && BASE && <p className="small muted" style={{ margin: 0 }}>Inside Home Assistant the download works on phones that are signed in to Home Assistant: open Ready there and tap <b>Download the app</b>. For other phones, open Ready at its direct address (Settings → Apps → Ready → Configuration: set a passcode and the port) and scan the code shown here, or share the app from a phone that has it: <b>More → Share nearby</b>.</p>}
      {p && <div className="col" style={{ gap: 6 }}>
        <div className="row small" aria-live="polite"><Loader2 size={15} className="spin" /> {p.total && p.got ? `Getting the app: ${fmtBytes(p.got)} of ${fmtBytes(p.total)}` : 'Looking for the newest version'}</div>
        {!!p.total && <progress value={p.got} max={p.total} style={{ width: '100%' }} aria-label="Getting the app" />}
      </div>}
      {st.error && !p && <p className="small" role="alert" style={{ margin: 0 }}><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> The newest version could not be fetched: {st.error}.{st.ready ? ' The copy here still works.' : ''}</p>}
      <div className="row wrap">
        {st.ready ? <>
          <a className="btn" href={`get-app/Ready-${st.version}.apk`} download><Download size={16} /> Download the app ({fmtBytes(st.size!)})</a>
          <button className="btn ghost" disabled={!!p} onClick={get}><RefreshCw size={16} /> Look for a newer one</button>
          <span className="small muted">Version {st.version}</span>
        </> : <button className="btn primary" disabled={!!p} onClick={get}><Download size={16} /> Get the app for this server</button>}
        <a className="small" style={{ color: 'var(--accent)' }} href={st.releases} target="_blank" rel="noreferrer">On GitHub</a>
      </div>
    </div>
  );
}

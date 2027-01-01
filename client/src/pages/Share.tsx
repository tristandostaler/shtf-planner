import { useEffect, useState } from 'react';
import { Smartphone, Download, Loader2, AlertTriangle, RefreshCw } from 'lucide-react';
import { api, BASE } from '../lib/api';
import { fmtBytes } from '../lib/vault';
import { Qr } from '../components/Qr';
import { PageHead, toastError } from '../components/ui';
import { usePageContext } from '../App';

type Status = { auto: boolean; ready: boolean; version: string | null; size: number | null; checked_at: string | null; progress: { got: number; total: number } | null; error: string; addresses: string[]; releases: string };

/** Share nearby: this server hands the Android app (its APK) to phones on the network, also without internet. */
export default function Share() {
  usePageContext('Share nearby: gives the Ready Android app to phones on the network');
  const [st, setSt] = useState<Status | null>(null);
  const [failed, setFailed] = useState('');
  const load = () => api<Status>('/android-app').then((s) => { setSt(s); setFailed(''); }).catch((e) => setFailed(e.message));
  useEffect(() => { load(); }, []);
  // The server also gets the app by itself: until it is here, look now and then.
  const wait = st?.progress ? 1000 : st?.auto && !st.ready ? 10_000 : 0;
  useEffect(() => { if (!wait) return; const t = setInterval(load, wait); return () => clearInterval(t); }, [wait]);
  const head = <PageHead eyebrow="Tools" title="Share nearby" sub="Give the Ready app to a phone next to you. No internet needed." />;
  if (!st) return <div className="page">{head}<div className="card muted">{failed ? <>Can’t reach the Ready server: {failed} <button className="btn sm" onClick={load}>Retry</button></> : 'Loading…'}</div></div>;
  const get = () => api<Status>('/android-app', { body: {} }).then(setSt).catch(toastError);
  const here = location.hostname === 'localhost' || location.hostname.startsWith('127.');
  // Opened on the server itself: other devices need its address on the network.
  const origin = here ? (st.addresses[0] ? `${location.protocol}//${st.addresses[0]}${location.port ? `:${location.port}` : ''}` : '') : location.origin;
  const page = BASE || !origin ? '' : `${origin}/get-app`;
  const p = st.progress;
  return (
    <div className="page">
    {head}
    <div className="card col" style={{ gap: 14 }}>
      <h2><Smartphone size={18} style={{ verticalAlign: -3 }} /> Android app</h2>
      <p className="small muted" style={{ margin: 0 }}>Ready keeps a copy of its Android app here and hands it to phones on your network, also when the internet is down. {!st.auto ? (st.ready ? 'Automatic updates of the copy are off on this server.' : 'Get the copy now, while there is internet.') : st.ready ? 'While there is internet, a newer version replaces it by itself.' : 'It is fetched by itself as soon as there is internet.'}</p>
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
          <a className="btn primary" href={`get-app/Ready-${st.version}.apk`} download><Download size={16} /> Download the app ({fmtBytes(st.size!)})</a>
          <button className="btn ghost" disabled={!!p} onClick={get}><RefreshCw size={16} /> Look for a newer one</button>
          <span className="small muted">Version {st.version}</span>
        </> : <button className="btn primary" disabled={!!p} onClick={get}><Download size={16} /> Get the app for this server</button>}
        <a className="small" style={{ color: 'var(--accent)' }} href={st.releases} target="_blank" rel="noreferrer">On GitHub</a>
      </div>
    </div>
    </div>
  );
}

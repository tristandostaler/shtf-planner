import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, CloudLightning, House, RefreshCw } from 'lucide-react';
import { alertKey, officialKey } from '../../../shared/alertread.mjs';
import { usePageContext } from '../App';
import { PageHead, toast, toastError } from '../components/ui';
import { api } from '../lib/api';
import { useLiveAlerts, useOfficialAlerts } from '../lib/liveAlerts';
import { markRead, useReadAlerts } from '../lib/readAlerts';
import { loadHa, refreshDashboard, saveSettings, useHa, useSettings } from '../lib/store';

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const edge = (a: any, read: boolean) => (read ? undefined : a.level === 'danger' ? 'var(--red)' : a.level === 'warn' ? 'var(--yellow)' : undefined);
const link = { color: 'var(--accent)' };

function ReadButton({ k, read, text }: { k: string; read: boolean; text: string }) {
  const label = read ? 'Mark as unread' : 'Mark as read';
  return <button type="button" className="btn ghost sm" aria-label={`${label}: ${text}`} onClick={() => markRead(k, !read)}>{label}</button>;
}

/** What is happening now: official weather and emergency alerts for home, and Home Assistant sensors. */
export default function Alerts() {
  usePageContext('Alerts page: official weather and emergency alerts, and home sensors');
  const ha = useHa();
  const official = useOfficialAlerts();
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    try {
      const [st] = await Promise.all([
        official.on ? api('/official-alerts/refresh', { method: 'POST' }) : null,
        ha?.available ? api('/ha/poll', { method: 'POST' }).then(loadHa) : null,
      ]);
      if (st) official.take(st);
      refreshDashboard();
      if (st?.error) toastError(new Error(st.error)); else toast('Checked just now');
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  return (
    <div className="page">
      <PageHead eyebrow={<><BellRing size={14} /> Overview</>} title="Alerts" sub="What is happening now: official weather and emergency alerts for your home, and your home sensors."
        actions={(official.on || ha?.available) && <button className="btn" disabled={busy} onClick={check}><RefreshCw size={15} className={busy ? 'spin' : undefined} /> Check now</button>} />
      <div className="col" style={{ gap: 16 }}>
        <Official {...official} />
        <Sensors />
      </div>
    </div>
  );
}

function Official({ on, status: st, failed }: ReturnType<typeof useOfficialAlerts>) {
  const s = useSettings();
  const readKeys = useReadAlerts();
  const [open, setOpen] = useState<string | null>(null);
  const noHome = s.home_lat == null || s.home_lon == null;
  const items = !on ? [] : ((st?.items || []) as any[]).filter((a) => !a.ends || Date.parse(a.ends) > Date.now())
    .map((a) => ({ ...a, read: readKeys.includes(officialKey(a)) })).sort((a, b) => Number(a.read) - Number(b.read));
  const checked = st?.at ? ` (checked ${time(st.at)})` : '';
  const problem = on && !noHome && (failed ? 'Can’t reach the Ready server: these alerts may be out of date.' : st?.error);
  return (
    <section className="card col" style={{ gap: 12 }}>
      <h2 className="row" style={{ gap: 8 }}><CloudLightning size={18} /> Official alerts</h2>
      {items.map((a) => (
        <div key={a.id} className="card tight col" style={{ gap: 6, boxShadow: 'none', background: 'var(--surface-2)', opacity: a.read ? 0.7 : undefined, borderColor: edge(a, a.read) }}>
          <div className="row wrap"><b className="grow first-cap">{a.event}</b>{a.ends && <span className="tiny muted">until {when(a.ends)}</span>}</div>
          {a.area && <div className="tiny muted">{a.area}</div>}
          {open === a.id && <div className="small" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{a.text || a.headline}{a.url && <div className="tiny muted mt-8">Source: {a.url}</div>}</div>}
          <div className="row wrap" style={{ gap: 4 }}>
            <button type="button" className="btn sm" aria-expanded={open === a.id} onClick={() => setOpen(open === a.id ? null : a.id)}>{open === a.id ? 'Close' : 'Read it'}</button>
            <ReadButton k={officialKey(a)} read={a.read} text={a.event} />
          </div>
        </div>
      ))}
      {problem && <p className="small" style={{ color: 'var(--yellow)' }}>{problem}</p>}
      {on && noHome ? <p className="small">Set your home location in <Link to="/settings#alerts" style={link}>Settings</Link> first: alerts are for that place.</p>
        : !on ? <p className="small">Off. Choose the service that covers your home.</p>
        : !problem && <p className="small muted">{!st?.at ? 'Waiting for the first answer.' : items.length ? `From ${st.sources?.[st.source]}${checked}.` : `No alerts for your home${checked}.`}</p>}
      <div className="field" style={{ maxWidth: 420 }}>
        <label htmlFor="alerts-source">Service</label>
        <select id="alerts-source" className="select" value={s.official_alerts || 'off'} onChange={(e) => saveSettings({ official_alerts: e.target.value }).catch(toastError)}>
          <option value="off">Off</option><option value="us">United States: National Weather Service</option><option value="ca">Canada: Environment Canada</option>
        </select>
        <span className="hint">For the whole household. Ready sends your home location, rounded to about 1 km, to that service every 10 minutes.</span>
      </div>
    </section>
  );
}

function reading(l: any) {
  const r = l.reading;
  if (l.kind === 'grid') return !r ? 'No reading' : l.outage_since ? `Out since ${time(l.outage_since)}` : 'On';
  if (!r?.ok) return 'No reading';
  return r.value != null ? `${Math.round(r.value * 10) / 10} ${r.unit || ''}`.trim() : r.state.charAt(0).toUpperCase() + r.state.slice(1);
}

function Sensors() {
  const ha = useHa();
  const { unread, read } = useLiveAlerts();
  const sensor = (a: any) => a.type !== 'official' && a.type !== 'official-error';
  const links = ha?.available ? ha.links || [] : [];
  const setup = <Link to="/settings#home-assistant" style={link}>Settings → Home Assistant</Link>;
  return (
    <section className="card col" style={{ gap: 12 }}>
      <h2 className="row" style={{ gap: 8 }}><House size={18} /> Home sensors</h2>
      {[...unread.filter(sensor).map((a) => [a, false]), ...read.filter(sensor).map((a) => [a, true])].map(([a, wasRead]: any) => (
        <div key={alertKey(a)} className="card tight col" style={{ gap: 6, boxShadow: 'none', background: 'var(--surface-2)', opacity: wasRead ? 0.7 : undefined, borderColor: edge(a, wasRead) }}>
          <div className="strong small first-cap">{a.text}</div>
          {/* Trouble reaching Home Assistant cannot be marked as read. */}
          {a.type === 'ha' ? <div className="small">Check {setup}.</div> : <div><ReadButton k={alertKey(a)} read={wasRead} text={a.text} /></div>}
        </div>
      ))}
      {ha && !ha.available && <p className="small muted">A water leak, a warm freezer or a power cut: these come from Home Assistant. Connect it in {setup}.</p>}
      {ha?.available && !links.length && <p className="small muted">No sensors linked. Link a freezer, tank, barometer, alarm or grid sensor in {setup}.</p>}
      {links.map((l: any) => {
        const tr = l.kind === 'pressure' ? l.reading?.trend : null;
        return (
          <div key={l.id} className="row" style={{ gap: 10 }}>
            <div className="grow">
              <div className="small">{l.label || l.reading?.name || l.entity_id}</div>
              {l.kind === 'pressure' && <div className="tiny muted">{tr ? <>{tr.change > 0 ? 'Rising' : tr.change < 0 ? 'Falling' : 'Steady'}{tr.change !== 0 && ` ${Math.abs(tr.change)} hPa`} in {tr.hours} h{tr.change <= -(l.drop ?? 4) && <b style={{ color: 'var(--red)' }}> · storm likely</b>}</> : 'Trend after 1.5 h of readings'}</div>}
              {l.kind !== 'pressure' && l.reading?.at && <div className="tiny muted">Changed {when(l.reading.at)}</div>}
            </div>
            <b className="small">{reading(l)}</b>
          </div>
        );
      })}
      {links.some((l: any) => l.kind === 'pressure') && <p className="tiny muted">A fall of 3–4 hPa in 3 hours often means wind and rain within a day; 6 hPa or more, a strong storm.</p>}
    </section>
  );
}

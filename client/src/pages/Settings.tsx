import { useEffect, useRef, useState } from 'react';
import { Settings as SettingsIcon, LogOut, KeyRound, ExternalLink, Download, Upload, RotateCcw, Wallet, Sparkles, Loader2, ShieldCheck, Trash2, Target, Home, Zap, Radio, SlidersHorizontal } from 'lucide-react';
import { useSettings, saveSettings, bootstrap } from '../lib/store';
import { api } from '../lib/api';
import { PageHead, Seg, Switch, toast, toastError, confirmDialog } from '../components/ui';
import { usePageContext } from '../App';
import { Link } from 'react-router-dom';
import { SettingField } from './Household';

const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

export function useAiStatus(poll = false) {
  const [st, setSt] = useState<any>(null);
  const load = (refresh = false) => api(`/ai/status${refresh ? '?refresh=1' : ''}`).then(setSt).catch(() => {});
  useEffect(() => { load(true); }, []);
  useEffect(() => {
    if (!poll && st?.signIn?.phase !== 'waiting-browser' && st?.signIn?.phase !== 'exchanging') return;
    const t = setInterval(() => load(), 1500);
    return () => clearInterval(t);
  }, [poll, st?.signIn?.phase]);
  return [st, load] as const;
}

function PasteCallback({ value, onChange, onSubmit, busy, open }: { value: string; onChange: (v: string) => void; onSubmit: () => void; busy: boolean; open?: boolean }) {
  return (
    <div className="col" style={{ gap: 8 }}>
      {open && <ol className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
        <li>Approve in the DeepSeek tab.</li>
        <li>The tab then tries to open <code>127.0.0.1/oauth/callback</code> and shows an error such as “This site can’t be reached”. That’s expected.</li>
        <li>Copy the full address from that tab’s address bar and paste it here.</li>
      </ol>}
      <div className="row">
        <input className="input grow" value={value} onChange={(e) => onChange(e.target.value)} placeholder="http://127.0.0.1:8787/oauth/callback?code=…&state=…" aria-label="Sign-in address" onKeyDown={(e) => e.key === 'Enter' && value && onSubmit()} />
        <button className="btn primary" disabled={!value || busy} onClick={onSubmit}>Finish sign-in</button>
      </div>
    </div>
  );
}

export function DeepSeekCard() {
  const [st, load] = useAiStatus();
  const s = useSettings();
  const [balance, setBalance] = useState<any>(null);
  const [models, setModels] = useState<string[]>([]);
  const [key, setKey] = useState('');
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const prevSigned = useRef<boolean | null>(null);

  const loadExtras = () => {
    api('/ai/balance').then(setBalance).catch(() => setBalance(null));
    api('/ai/models').then(setModels).catch(() => {});
  };
  useEffect(() => { if (st?.active) loadExtras(); else setBalance(null); }, [st?.active, st?.account?.signedIn, st?.apiKey?.set]);
  useEffect(() => {
    if (prevSigned.current === false && st?.account?.signedIn) toast('Signed in to DeepSeek');
    if (st) prevSigned.current = !!st.account?.signedIn;
    if (st?.signIn?.phase === 'failed' && st.signIn.error) toast(st.signIn.error, { kind: 'error' });
  }, [st?.account?.signedIn, st?.signIn?.phase]);

  const signIn = async () => {
    const tab = window.open('about:blank', '_blank');
    setBusy(true);
    try {
      const r = await api('/ai/login/start', { body: { origin: location.origin, locale: navigator.language } });
      // Inside Home Assistant the page is in a frame: never navigate it away. If the pop-up was blocked,
      // the waiting panel shows an "Open sign-in page" link instead.
      if (tab) tab.location.href = r.authorizeUrl; else if (window.top === window.self) window.location.href = r.authorizeUrl;
      load();
    } catch (e) { tab?.close(); toastError(e); } finally { setBusy(false); }
  };
  const finishPasted = async () => {
    setBusy(true);
    try { await api('/ai/login/complete', { body: { url: pasted } }); setPasted(''); load(); } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const cancel = async () => { await api('/ai/login/cancel', { body: {} }); load(); };
  const signOut = async () => {
    if (!(await confirmDialog('Sign out of DeepSeek?', { detail: 'The assistant will use your API key if you set one.' }))) return;
    await api('/ai/logout', { body: {} }); load(); toast('Signed out');
  };
  const saveKey = async () => { try { await api('/ai/api-key', { method: 'PUT', body: { key } }); setKey(''); load(); toast('API key saved'); } catch (e) { toastError(e); } };
  const removeKey = async () => { await api('/ai/api-key', { method: 'DELETE' }); load(); toast('API key removed'); };
  const setPref = async (p: string) => { try { await api('/ai/preference', { method: 'PUT', body: { preference: p } }); load(); } catch (e) { toastError(e); } };

  if (!st) return <div className="card" style={{ height: 200, opacity: .5 }} />;
  const waiting = st.signIn?.phase === 'waiting-browser' || st.signIn?.phase === 'exchanging' || st.signIn?.phase === 'initializing';
  const user = st.account.user;

  return (
    <div className="card col" style={{ gap: 18 }}>
      <div className="row">
        <div className="icon-tile accent"><Sparkles size={20} /></div>
        <div className="grow"><h2>DeepSeek assistant</h2><div className="small muted">Uses your own DeepSeek account and credits — the same sign-in as DeepSeek Harness.</div></div>
        {st.active && <span className="badge green"><ShieldCheck size={13} /> Connected</span>}
      </div>

      <div className="card tight" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}>
        {st.account.signedIn ? (
          <div className="row wrap">
            <div className="icon-tile" style={{ borderRadius: 99, overflow: 'hidden' }}>{user?.avatarUrl ? <img src={user.avatarUrl} width="40" height="40" alt="" referrerPolicy="no-referrer" /> : (user?.name || 'D')[0]}</div>
            <div className="grow" style={{ minWidth: 160 }}>
              <div className="strong">{user?.name || 'DeepSeek account'}</div>
              <div className="small muted">{user?.contact || 'Signed in'} · billed to this account</div>
            </div>
            <button className="btn sm" onClick={signOut}><LogOut size={14} /> Sign out</button>
          </div>
        ) : waiting ? (
          <div className="col" style={{ gap: 12 }}>
            <div className="row wrap">
              <Loader2 className="spin" size={20} color="var(--accent)" />
              <div className="grow"><div className="strong">Waiting for you to approve in the DeepSeek tab…</div><div className="small muted">Didn’t open? <a href={st.signIn.authorizeUrl || '#'} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>Open sign-in page</a></div></div>
              <button className="btn sm" onClick={cancel}>Cancel</button>
            </div>
            {st.signIn.mode === 'paste' ? (
              <PasteCallback value={pasted} onChange={setPasted} onSubmit={finishPasted} busy={busy} open />
            ) : (
              <details className="small muted"><summary style={{ cursor: 'pointer' }}>The tab says “can’t be reached”?</summary>
                <div className="mt-8"><PasteCallback value={pasted} onChange={setPasted} onSubmit={finishPasted} busy={busy} /></div>
              </details>
            )}
          </div>
        ) : (
          <div className="col" style={{ gap: 10 }}>
            <div className="row wrap">
              <div className="grow" style={{ minWidth: 200 }}><div className="strong">Sign in with DeepSeek</div><div className="small muted">Opens platform.deepseek.com in a new tab. Approve, then come back here.</div></div>
              <button className="btn primary" onClick={signIn} disabled={busy}>{busy ? <Loader2 className="spin" size={16} /> : <Sparkles size={16} />} Sign in with DeepSeek</button>
            </div>
            {!isLoopback && <div className="small muted">DeepSeek only sends you back to a 127.0.0.1 address. From this device that page won’t load: copy its address and paste it here to finish. Once signed in, every device uses the account.</div>}
          </div>
        )}
      </div>

      {st.active && balance && (
        <div className="row wrap" style={{ gap: 16 }}>
          <Wallet size={18} className="muted" />
          {balance.error ? <span className="small muted">Balance unavailable: {balance.error}</span> : <>
            {balance.wallets?.map((w: any) => <div key={w.currency} className="stat"><div className="k">Balance</div><div className="num strong" style={{ fontSize: 20 }}>{Number(w.balance).toFixed(2)} {w.currency}</div></div>)}
            {balance.bonus?.filter((w: any) => Number(w.balance) > 0).map((w: any) => <div key={`b${w.currency}`} className="stat"><div className="k">Bonus</div><div className="num strong" style={{ fontSize: 20 }}>{Number(w.balance).toFixed(2)} {w.currency}</div></div>)}
          </>}
          <span className="spacer" />
          <a className="btn sm" href={st.topUpUrl} target="_blank" rel="noreferrer">Top up <ExternalLink size={13} /></a>
          <a className="btn sm ghost" href={st.usageUrl} target="_blank" rel="noreferrer">Usage <ExternalLink size={13} /></a>
        </div>
      )}

      <div className="form-grid">
        <div className="field">
          <label htmlFor="model">Model</label>
          <select id="model" className="select" value={s.ai_model || ''} onChange={(e) => saveSettings({ ai_model: e.target.value })}>
            <option value="">Default ({models[0] || 'deepseek-v4-flash'})</option>
            {models.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <span className="hint">Flash is fast and cheap; Pro reasons better on big planning tasks.</span>
        </div>
        <div className="field">
          <label htmlFor="vision-model">Photo model</label>
          <select id="vision-model" className="select" value={s.ai_vision_model || ''} onChange={(e) => saveSettings({ ai_vision_model: e.target.value })}>
            <option value="">Automatic (a model that reads images)</option>
            {models.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <span className="hint">Used when you send photos for the assistant to identify.</span>
        </div>
        <div className="field">
          <label>Internet access</label>
          <div className="row" style={{ height: 40 }}><Switch on={s.ai_web !== false} onChange={(v) => saveSettings({ ai_web: v })} label="Internet access" /></div>
          <span className="hint">Lets the assistant search the web and read pages. Your home network stays off limits.</span>
        </div>
        <div className="field">
          <label>Thinking mode</label>
          <div className="row" style={{ height: 40 }}><Switch on={!!s.ai_thinking} onChange={(v) => saveSettings({ ai_thinking: v })} label="Thinking mode" /></div>
          <span className="hint">Deeper reasoning, slower and uses more credits.</span>
        </div>
      </div>

      <details>
        <summary className="strong small" style={{ cursor: 'pointer' }}><KeyRound size={14} style={{ verticalAlign: -2 }} /> Use an API key instead {st.apiKey.set && <span className="badge green" style={{ marginLeft: 6 }}>key {st.apiKey.hint}</span>}</summary>
        <div className="col mt-16" style={{ gap: 12 }}>
          <p className="small muted">Create a key at platform.deepseek.com → API keys. It is stored only on the server running Ready.</p>
          {st.apiKey.set ? (
            <div className="row"><span className="grow small">API key ending in <b>{st.apiKey.hint}</b></span><button className="btn sm danger" onClick={removeKey}><Trash2 size={14} /> Remove</button></div>
          ) : (
            <form className="row" onSubmit={(e) => { e.preventDefault(); saveKey(); }}>
              <input className="input" type="password" autoComplete="off" placeholder="sk-…" value={key} onChange={(e) => setKey(e.target.value)} aria-label="DeepSeek API key" />
              <button className="btn" disabled={key.length < 8}>Save</button>
            </form>
          )}
          {st.account.signedIn && st.apiKey.set && (
            <div className="row wrap"><span className="small strong">Bill requests to</span>
              <Seg value={st.preference} onChange={setPref} options={[{ value: 'auto', label: 'Account first' }, { value: 'account', label: 'Account only' }, { value: 'api-key', label: 'API key only' }]} />
            </div>
          )}
        </div>
      </details>
    </div>
  );
}

export default function SettingsPage() {
  const s = useSettings();
  const fileRef = useRef<HTMLInputElement>(null);
  usePageContext('Settings page');
  useEffect(() => { if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, []);

  const doImport = async (f: File) => {
    try {
      const data = JSON.parse(await f.text());
      if (!(await confirmDialog('Replace ALL data with this backup?', { danger: true, ok: 'Replace', detail: `Backup from ${data.exported_at?.slice(0, 10) || 'unknown date'}. Your current plan will be overwritten — export it first if unsure.` }))) return;
      await api('/import', { body: data });
      await bootstrap();
      toast('Backup restored');
    } catch (e) { toastError(e); }
  };
  const reset = async () => {
    if (!(await confirmDialog('Erase everything and start over?', { danger: true, ok: 'Erase all data', detail: 'Deletes all supplies, lists, plans, documents and settings. This cannot be undone. Your DeepSeek sign-in and the document vault are kept (erase the vault on its own page).' }))) return;
    await api('/reset', { body: {} });
    await bootstrap();
  };

  return (
    <div className="page">
      <PageHead eyebrow={<><SettingsIcon size={14} /> Tools</>} title="Settings" />
      <div className="col" style={{ gap: 16, maxWidth: 820 }}>
        <Link to="/customize" className="card link row" style={{ gap: 14 }}>
          <div className="icon-tile"><SlidersHorizontal size={18} /></div>
          <div className="grow"><div className="strong">Customize categories, defaults and templates</div><div className="small muted">Your own supply categories and dropdown values, what new records start with, and the kit and scenario templates.</div></div>
        </Link>
        <div className="card col" id="plan" style={{ gap: 14 }}>
          <h2><Target size={18} style={{ verticalAlign: -3 }} /> Goals</h2>
          <div className="form-grid">
            <SettingField k="target_days" label="Self-sufficiency goal" type="number" suffix="days" hint="Water, food, battery and fuel targets are sized for this many days. FEMA suggests 3 days minimum; 14+ is a robust goal." />
            <SettingField k="cash_target" label="Emergency cash goal" type="number" suffix={s.currency} hint="Common advice: 1–2 weeks of essential spending." />
            <SettingField k="monthly_expenses" label="Essential monthly spending" type="number" suffix={s.currency} hint="Housing, food, utilities, transport, insurance." />
            <SettingField k="currency" label="Currency" hint="3-letter code, e.g. USD, CAD, EUR." normalize={(v) => v.trim().toUpperCase().slice(0, 3) || 'USD'} />
          </div>
        </div>

        <div className="card col" style={{ gap: 14 }}>
          <h2><Home size={18} style={{ verticalAlign: -3 }} /> Household</h2>
          <div className="form-grid">
            <SettingField k="household_name" label="Household name" />
            <SettingField k="location" label="Location / region" hint="Helps the assistant tailor advice to local hazards." />
            <SettingField k="climate" label="Climate" options={['temperate', 'hot', 'cold', 'arid', 'tropical']} hint="Hot climates need ~1.5× water." />
            <SettingField k="housing" label="Housing" options={['house', 'apartment', 'rural', 'mobile', 'other']} />
          </div>
          <p className="small muted">People and pets, which set the daily food and water needs, are on the <Link to="/household" style={{ color: 'var(--accent)' }}>Household</Link> page.</p>
        </div>

        <div className="card col" style={{ gap: 14 }}>
          <h2><Zap size={18} style={{ verticalAlign: -3 }} /> Generator &amp; solar</h2>
          <div className="form-grid">
            <SettingField k="generator_l_per_hour" label="Fuel burn (liters / hour)" type="number" hint="0 if you have no generator. Typical 3–5 kW: 1–1.5 L/h at half load." />
            <SettingField k="generator_hours_per_day" label="Run time per day" type="number" suffix="hours" hint="Running 6 h/day keeps a fridge/freezer cold." />
            <SettingField k="solar_sun_hours" label="Peak sun hours per day" type="number" suffix="hours" hint="For solar recharging of power stations. About 4 on average; set it lower for winter planning." />
          </div>
        </div>

        <div className="card col" style={{ gap: 14 }}>
          <h2><Radio size={18} style={{ verticalAlign: -3 }} /> Communication plan (PACE)</h2>
          <div className="form-grid">
            <SettingField k="pace_primary" label="Primary" />
            <SettingField k="pace_alternate" label="Alternate" />
            <SettingField k="pace_contingency" label="Contingency" />
            <SettingField k="pace_emergency" label="Emergency" />
          </div>
          <p className="small muted">Contacts and meeting points are on the <Link to="/comms" style={{ color: 'var(--accent)' }}>Comms</Link> page.</p>
        </div>

        <DeepSeekCard />

        <div className="card col" style={{ gap: 14 }}>
          <h2>Appearance</h2>
          <div className="row wrap"><span className="grow">Theme</span>
            <Seg value={s.theme || 'system'} onChange={(v) => { localStorage.setItem('ready-theme', v); saveSettings({ theme: v }); }} options={[{ value: 'system', label: 'System' }, { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} />
          </div>
          <div className="row wrap"><span className="grow">Units</span>
            <Seg value={s.units} onChange={(v) => saveSettings({ units: v })} options={[{ value: 'imperial', label: 'Imperial (gal)' }, { value: 'metric', label: 'Metric (L)' }]} />
          </div>
        </div>

        <div className="card col" style={{ gap: 14 }}>
          <h2>Your data</h2>
          <p className="small muted">Everything is stored in a local SQLite database on the machine running Ready — nothing is sent anywhere except the messages you send to the assistant (which go to DeepSeek) and, if you connect it, Google Drive sync, which only downloads. The JSON backup does not include the document vault; the vault is in the database, so Home Assistant backups contain it, encrypted.</p>
          <div className="row wrap">
            <a className="btn" href="api/export"><Download size={16} /> Export backup (JSON)</a>
            <button className="btn" onClick={() => fileRef.current?.click()}><Upload size={16} /> Restore backup</button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && doImport(e.target.files[0])} />
            <a className="btn ghost" href="api/export/inventory.csv">Inventory CSV</a>
            <a className="btn ghost" href="api/export/documents.csv">Documents CSV</a>
          </div>
          <div className="row wrap" style={{ borderTop: '1px solid var(--border)', paddingTop: 14 }}>
            <button className="btn ghost" onClick={() => saveSettings({ onboarded: false })}><RotateCcw size={16} /> Re-run setup wizard</button>
            <span className="spacer" />
            <button className="btn danger" onClick={reset}><Trash2 size={16} /> Erase all data</button>
          </div>
        </div>

        <div className="card small muted">
          <b style={{ color: 'var(--text)' }}>Ready</b> — self-hosted preparedness planner. Open it on your phone over your home network by starting the server with <code>HOST=0.0.0.0 APP_PASSCODE=…</code>. Keyboard: <code>Ctrl/⌘ + J</code> toggles the assistant.
        </div>
      </div>
    </div>
  );
}

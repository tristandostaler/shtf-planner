import { useEffect, useRef, useState } from 'react';
import { Settings as SettingsIcon, LogOut, KeyRound, ExternalLink, Download, Upload, RotateCcw, Wallet, Sparkles, Loader2, ShieldCheck, Trash2, Target, Home, Zap, Radio, SlidersHorizontal, MapPin, Crosshair, Plug, Plus, RefreshCw, Printer, Globe, CheckCircle2, AlertTriangle, Share2 } from 'lucide-react';
import { useSettings, saveSettings, bootstrap, useHa, useRows, loadHa, useMaps } from '../lib/store';
import { useGps } from './Tools';
import * as C from '../../../shared/calculators.mjs';
import { api } from '../lib/api';
import { parseNum } from '../lib/format';
import { PageHead, Seg, Switch, toast, toastError, confirmDialog } from '../components/ui';
import { usePageContext } from '../App';
import { Link } from 'react-router-dom';
import { SettingField } from './Household';
import { BinderFields } from './Binder';
import { SuggestInput } from '../components/SuggestInput';
import { StorageCard } from '../components/StorageCard';
import { ONLINE_MAPS, onlineMap } from '../../../shared/maptiles.mjs';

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

type ModelList = { models: string[]; source: 'discovered' | 'cached' | 'fallback' | 'none'; fetchedAt: string | null; error?: string };

/** The discovered models, plus the saved one when DeepSeek no longer lists it, so the picker never hides the choice. */
function modelOptions(models: string[], saved?: string) {
  return [
    ...models.map((m) => <option key={m} value={m}>{m}</option>),
    ...(saved && !models.includes(saved) ? [<option key={`saved-${saved}`} value={saved}>{saved} (not listed by DeepSeek)</option>] : []),
  ];
}

function modelListHint(l: ModelList | null) {
  if (!l) return 'Loading the models your DeepSeek account offers…';
  const when = l.fetchedAt ? new Date(l.fetchedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const pro = l.models.some((m) => /flash/i.test(m)) && l.models.some((m) => /pro/i.test(m)) ? ' Flash is fast and cheap; Pro reasons better on big planning tasks.' : '';
  if (l.source === 'discovered') return `${l.models.length} model${l.models.length === 1 ? '' : 's'} offered by your DeepSeek account.${pro}`;
  if (l.source === 'cached') return `Could not refresh the list (${l.error}). Showing the models DeepSeek listed on ${when}.`;
  if (l.source === 'fallback') return `Could not load the list from DeepSeek (${l.error}). Showing the usual models; use refresh to try again.`;
  return 'Sign in to see the models DeepSeek offers.';
}

export function DeepSeekCard() {
  const [st, load] = useAiStatus();
  const s = useSettings();
  const [balance, setBalance] = useState<any>(null);
  const [modelList, setModelList] = useState<ModelList | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const models = modelList?.models || [];
  const [key, setKey] = useState('');
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const prevSigned = useRef<boolean | null>(null);

  const loadExtras = () => {
    api('/ai/balance').then(setBalance).catch(() => setBalance(null));
    api('/ai/models').then(setModelList).catch(() => {});
  };
  const refreshModels = async () => {
    setRefreshing(true);
    try {
      const r: ModelList = await api('/ai/models?refresh=1');
      setModelList(r);
      if (r.source === 'discovered') toast(`${r.models.length} model${r.models.length === 1 ? '' : 's'} found`);
      else toast(r.error || 'Could not load the model list', { kind: 'error' });
    } catch (e) { toastError(e); } finally { setRefreshing(false); }
  };
  useEffect(() => { if (st?.active) loadExtras(); else { setBalance(null); setModelList(st ? { models: [], source: 'none', fetchedAt: null } : null); } }, [st?.active, st?.account?.signedIn, st?.apiKey?.set]);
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
          <div className="row" style={{ gap: 6 }}>
            <select id="model" className="select" style={{ flex: 1 }} value={s.ai_model || ''} onChange={(e) => saveSettings({ ai_model: e.target.value })}>
              <option value="">Default ({models[0] || 'first one DeepSeek lists'})</option>
              {modelOptions(models, s.ai_model)}
            </select>
            <button className="btn sm ghost" onClick={refreshModels} disabled={refreshing || !st.active} title="Ask DeepSeek again which models it offers" aria-label="Refresh the model list">
              {refreshing ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
            </button>
          </div>
          <span className="hint">{modelListHint(modelList)}</span>
        </div>
        <div className="field">
          <label htmlFor="vision-model">Photo model</label>
          <select id="vision-model" className="select" value={s.ai_vision_model || ''} onChange={(e) => saveSettings({ ai_vision_model: e.target.value })}>
            <option value="">Automatic (a model that reads images)</option>
            {modelOptions(models, s.ai_vision_model)}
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
        {!!s.ai_thinking && (
          <div className="field">
            <label htmlFor="reasoning-effort">Reasoning effort</label>
            <select id="reasoning-effort" className="select" value={s.ai_reasoning_effort || 'high'} onChange={(e) => saveSettings({ ai_reasoning_effort: e.target.value })}>
              <option value="low">Low (fastest, cheapest)</option>
              <option value="high">High (default)</option>
              <option value="max">Max (most thorough, slowest)</option>
            </select>
            <span className="hint">How hard the assistant thinks before answering.</span>
          </div>
        )}
      </div>

      <CustomInstructions />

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

      {s.ai_web !== false && <WebSearchSettings />}
    </div>
  );
}

/** What the household wants the assistant to know and do in every chat. Saved when leaving the box. */
function CustomInstructions() {
  const saved: string = useSettings().ai_instructions || '';
  const [v, setV] = useState(saved);
  useEffect(() => { if (document.activeElement?.id !== 'ai-instructions') setV(saved); }, [saved]);
  const commit = async () => {
    const val = v.trim();
    setV(val);
    if (val === saved) return;
    try { const { batch } = await saveSettings({ ai_instructions: val }); toast('Custom instructions saved', { batch }); } catch (e) { toastError(e); }
  };
  return (
    <div className="field">
      <label htmlFor="ai-instructions">Custom instructions</label>
      <textarea id="ai-instructions" className="textarea" rows={4} maxLength={8000} value={v} onChange={(e) => setV(e.target.value)} onBlur={commit}
        placeholder="e.g. We live off-grid with a wood stove and a well pump. Answer in French. Keep it short." />
      <span className="hint">Added to every chat with the assistant, here and in the Ready Android app. The text is sent to DeepSeek with your messages, so leave out passwords and account numbers.</span>
    </div>
  );
}

type SearchStatus = { provider: 'duckduckgo' | 'brave' | 'google' | 'searxng'; brave: { set: boolean; hint: string | null }; google: { set: boolean; hint: string | null; cx: string }; searxng: { url: string } };
type SearchTest = { ok: boolean; count: number; error: string | null; first: { title: string; url: string } | null };

/** Which search engine the assistant's web search uses. */
function WebSearchSettings() {
  const [st, setSt] = useState<SearchStatus | null>(null);
  const [key, setKey] = useState('');
  const [url, setUrl] = useState('');
  const [cx, setCx] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SearchTest | null>(null);
  useEffect(() => { api<SearchStatus>('/ai/search').then((r) => { setSt(r); setUrl(r.searxng.url); setCx(r.google.cx); }).catch(() => {}); }, []);
  if (!st) return null;

  const save = async (patch: Record<string, string>) => {
    setBusy(true); setResult(null);
    try { const r = await api<SearchStatus>('/ai/search', { method: 'PUT', body: patch }); setSt(r); setUrl(r.searxng.url); setCx(r.google.cx); setKey(''); return true; }
    catch (e) { toastError(e); return false; }
    finally { setBusy(false); }
  };
  const runTest = async () => {
    setBusy(true); setResult(null);
    try { setResult(await api<SearchTest>('/ai/search/test', { method: 'POST', body: {} })); }
    catch (e) { toastError(e); }
    finally { setBusy(false); }
  };
  const pick = (provider: string) => {
    setKey(''); setResult(null);
    if (provider === 'brave' && !st.brave.set) { setSt({ ...st, provider: 'brave' }); return; }
    if (provider === 'google' && !(st.google.set && st.google.cx)) { setSt({ ...st, provider: 'google' }); return; }
    if (provider === 'searxng' && !st.searxng.url) { setSt({ ...st, provider: 'searxng' }); return; }
    save({ provider });
  };

  return (
    <div className="col" style={{ gap: 12 }} id="web-search">
      <div className="strong small"><Globe size={14} style={{ verticalAlign: -2 }} /> Web search</div>
      <Seg value={st.provider} onChange={pick} options={[{ value: 'duckduckgo', label: 'DuckDuckGo' }, { value: 'brave', label: 'Brave Search' }, { value: 'google', label: 'Google' }, { value: 'searxng', label: 'SearXNG' }]} />
      {st.provider === 'duckduckgo' && (
        <p className="small muted">No setup needed, but DuckDuckGo often blocks searches from apps like this one, sometimes for days. If searches keep failing, switch to Brave Search, Google or your own SearXNG server.</p>
      )}
      {st.provider === 'brave' && (
        <>
          <p className="small muted">Uses the Brave Search API. Create a key at <a href="https://brave.com/search/api/" target="_blank" rel="noreferrer">brave.com/search/api <ExternalLink size={12} /></a>. Searches are sent to Brave; the key is stored only on the server running Ready.</p>
          {st.brave.set ? (
            <div className="row"><span className="grow small">API key ending in <b>{st.brave.hint}</b></span><button className="btn sm danger" disabled={busy} onClick={() => save({ provider: 'duckduckgo', braveKey: '' })}><Trash2 size={14} /> Remove</button></div>
          ) : (
            <form className="row" onSubmit={(e) => { e.preventDefault(); save({ braveKey: key, provider: 'brave' }); }}>
              <input className="input" type="password" autoComplete="off" placeholder="Brave Search API key" value={key} onChange={(e) => setKey(e.target.value)} aria-label="Brave Search API key" />
              <button className="btn" disabled={busy || key.trim().length < 10}>Save</button>
            </form>
          )}
        </>
      )}
      {st.provider === 'google' && (
        <>
          <p className="small muted">Uses Google’s Custom Search JSON API with your API key and the ID of a <a href="https://programmablesearchengine.google.com/" target="_blank" rel="noreferrer">Programmable Search Engine <ExternalLink size={12} /></a> set to search the entire web. Searches are sent to Google; the key is stored only on the server running Ready. Google has closed this API to new customers and plans to retire it, so an existing key may stop working; Brave Search is the longer-term choice.</p>
          <form className="row wrap" onSubmit={(e) => { e.preventDefault(); save({ ...(key ? { googleKey: key } : {}), googleCx: cx, provider: 'google' }); }}>
            {st.google.set
              ? <span className="small grow">API key ending in <b>{st.google.hint}</b></span>
              : <input className="input" type="password" autoComplete="off" placeholder="Google API key" value={key} onChange={(e) => setKey(e.target.value)} aria-label="Google API key" />}
            <input className="input" autoComplete="off" placeholder="Search engine ID (cx)" value={cx} onChange={(e) => setCx(e.target.value)} aria-label="Google search engine ID" />
            <button className="btn" disabled={busy || !cx.trim() || (!st.google.set && key.trim().length < 10) || (st.google.set && cx.trim() === st.google.cx)}>Save</button>
            {st.google.set && <button type="button" className="btn sm danger" disabled={busy} onClick={() => save({ provider: 'duckduckgo', googleKey: '', googleCx: '' })}><Trash2 size={14} /> Remove</button>}
          </form>
        </>
      )}
      {st.provider === 'searxng' && (
        <>
          <p className="small muted">Uses your own SearXNG server, which can be on your home network. In its <code>settings.yml</code>, add <code>json</code> under <code>search: formats</code>, and turn the <code>limiter</code> off or allow Ready’s address.</p>
          <form className="row" onSubmit={(e) => { e.preventDefault(); save({ searxngUrl: url, provider: 'searxng' }); }}>
            <input className="input grow" inputMode="url" autoComplete="off" placeholder="http://192.168.1.20:8888" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="SearXNG address" />
            <button className="btn" disabled={busy || !url.trim() || url.trim() === st.searxng.url}>Save</button>
          </form>
        </>
      )}
      {(st.provider === 'duckduckgo' || (st.provider === 'brave' && st.brave.set) || (st.provider === 'google' && st.google.set && st.google.cx) || (st.provider === 'searxng' && st.searxng.url)) && (
        <div className="row wrap">
          <button className="btn sm" disabled={busy} onClick={runTest}>{busy ? <Loader2 size={14} className="spin" /> : <Globe size={14} />} Test search</button>
          {result && (result.ok
            ? <span className="small"><CheckCircle2 size={14} style={{ verticalAlign: -2, color: 'var(--green)' }} /> Working: {result.count} results{result.first ? <>, first: {result.first.title}</> : null}</span>
            : <span className="small"><AlertTriangle size={14} style={{ verticalAlign: -2, color: 'var(--yellow)' }} /> {result.error}</span>)}
        </div>
      )}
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

        <div className="card col" id="binder" style={{ gap: 14 }}>
          <h2><Printer size={18} style={{ verticalAlign: -3 }} /> Print binder</h2>
          <p className="small muted" style={{ margin: 0 }}>Phone numbers and shut-off locations printed in the <Link to="/binder" style={{ color: 'var(--accent)' }}>binder</Link>. Leave one empty to print a blank line.</p>
          <BinderFields />
        </div>

        <HomeLocationCard />
        <HomeAssistantCard />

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

        <div className="card row wrap" id="android">
          <span className="grow"><b>Android app</b><br /><span className="small muted">Install it on a phone from this server, also without internet.</span></span>
          <Link className="btn" to="/share"><Share2 size={16} /> Share nearby</Link>
        </div>

        <StorageCard />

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
            <button className="btn ghost" onClick={() => saveSettings({ onboarded: false }).catch(toastError)}><RotateCcw size={16} /> Re-run setup wizard</button>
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

// ---------------------------------------------------------------- home location

/** A number field that keeps what is typed ("-", "4,") until it is a number; leaving it shows the value that counts. */
function NumText({ value, onNum, ...rest }: { value: number | null | undefined; onNum: (v: number | null) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value'>) {
  const [txt, setTxt] = useState(String(value ?? ''));
  useEffect(() => { setTxt((t) => (Object.is(parseNum(t), value ?? null) ? t : String(value ?? ''))); }, [value]);
  return <input {...rest} className="input" inputMode="text" value={txt} onBlur={() => setTxt(String(value ?? ''))}
    onChange={(e) => { setTxt(e.target.value); const n = parseNum(e.target.value); if (!Number.isNaN(n)) onNum(n); }} />;
}

function HomeLocationCard() {
  const s = useSettings();
  const gps = useGps();
  const [lat, setLat] = useState(s.home_lat ?? '');
  const [lon, setLon] = useState(s.home_lon ?? '');
  const [dec, setDec] = useState(s.magnetic_declination ?? '');
  useEffect(() => { setLat(s.home_lat ?? ''); setLon(s.home_lon ?? ''); setDec(s.magnetic_declination ?? ''); }, [s.home_lat, s.home_lon, s.magnetic_declination]);
  const save = async (patch: any, label: string) => {
    try { const { batch } = await saveSettings(patch); toast(`${label} saved`, { batch }); } catch (e) { toastError(e); }
  };
  const commitLL = () => {
    const a = parseNum(lat), b = parseNum(lon);
    if (Number.isNaN(a) || Number.isNaN(b)) return toastError(new Error('Write the latitude and longitude as numbers, like 45.5017 and -73.5673'));
    if ((a != null && Math.abs(a) > 90) || (b != null && Math.abs(b) > 180)) return toastError(new Error('Latitude is −90 to 90 and longitude −180 to 180'));
    if (a === (s.home_lat ?? null) && b === (s.home_lon ?? null)) return;
    save({ home_lat: a, home_lon: b }, 'Home location');
  };
  let grid = '';
  try { if (s.home_lat != null && s.home_lon != null) grid = C.toMgrs({ lat: s.home_lat, lon: s.home_lon }).mgrs; } catch { /* ignore */ }
  return (
    <div className="card col" style={{ gap: 14 }} id="location">
      <h2><MapPin size={18} style={{ verticalAlign: -3 }} /> Home location</h2>
      <p className="small muted">Used for sunrise and sunset, distances and bearings to meeting points, and to center the offline maps. It stays on this server.</p>
      <div className="form-grid">
        <div className="field"><label htmlFor="s-home-lat">Latitude</label><input id="s-home-lat" className="input" inputMode="decimal" value={lat} placeholder="45.50170" onChange={(e) => setLat(e.target.value)} onBlur={commitLL} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} /></div>
        <div className="field"><label htmlFor="s-home-lon">Longitude</label><input id="s-home-lon" className="input" inputMode="decimal" value={lon} placeholder="-73.56730" onChange={(e) => setLon(e.target.value)} onBlur={commitLL} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} /><span className="hint">West and south are negative.</span></div>
        <div className="field"><label htmlFor="s-decl">Magnetic declination</label>
          <div className="row" style={{ gap: 6 }}><input id="s-decl" className="input" inputMode="decimal" value={dec} placeholder="-14.2" onChange={(e) => setDec(e.target.value)}
            onBlur={() => { const d = parseNum(dec); if (Number.isNaN(d)) return toastError(new Error('Write the declination as a number, like -14.2')); if (d != null && Math.abs(d) > 90) return toastError(new Error('Declination is between −90° and 90°')); if (d !== (s.magnetic_declination ?? null)) save({ magnetic_declination: d }, 'Declination'); }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} /><span className="muted small">°</span></div>
          <span className="hint">East positive, west negative. It is printed on topographic maps, or look it up at ngdc.noaa.gov/geomag.</span></div>
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <button className="btn sm" disabled={gps.busy} onClick={async () => { try { const p = await gps.get(); await save({ home_lat: Math.round(p.lat * 1e5) / 1e5, home_lon: Math.round(p.lon * 1e5) / 1e5 }, 'Home location'); } catch (e) { toastError(e); } }}>
          {gps.busy ? <Loader2 size={14} className="spin" /> : <Crosshair size={14} />} Use my location</button>
        {grid && <span className="small muted">MGRS: <b>{grid}</b></span>}
        {s.home_lat != null && <Link className="btn sm ghost" to={`/maps?lat=${s.home_lat}&lon=${s.home_lon}`}>Show on map</Link>}
      </div>
      <DefaultMapField />
      <div className="field" id="alerts">
        <label htmlFor="s-official">Official weather and emergency alerts</label>
        <select id="s-official" className="select" value={s.official_alerts || 'off'} onChange={(e) => save({ official_alerts: e.target.value }, 'Official alerts')}>
          <option value="off">Off</option><option value="us">United States: National Weather Service</option><option value="ca">Canada: Environment Canada</option>
        </select>
        <span className="hint">Checked every 10 minutes while the server is online, and shown on the dashboard and on the Alerts page. Your home location, rounded to about 1 km, is sent to that service.{s.official_alerts && s.official_alerts !== 'off' && s.home_lat == null ? ' Set your home location above first.' : ''}</span>
      </div>
    </div>
  );
}

/** Which map the Maps page opens on: automatic, an online map, or one of the offline maps. */
function DefaultMapField() {
  const s = useSettings();
  const maps = useMaps();
  const v = String(s.default_map ?? '');
  const missing = v && !onlineMap(v) && !maps.some((m: any) => String(m.id) === v);
  const save = (val: string) => saveSettings({ default_map: val }).then(({ batch }) => toast('Default map saved', { batch })).catch(toastError);
  return (
    <div className="field" id="default-map">
      <label htmlFor="s-default-map">Default map</label>
      <select id="s-default-map" className="select" value={missing ? '' : v} onChange={(e) => save(e.target.value)}>
        <option value="">Automatic (first offline map)</option>
        {ONLINE_MAPS.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.by}, saved as you browse)</option>)}
        {maps.map((m: any) => <option key={m.id} value={String(m.id)}>{m.name}{m.kind === 'pdf' ? ' (PDF)' : ''}</option>)}
      </select>
      <span className="hint">The map the Maps page opens on, also from a link to a place. If the place is outside that map, an offline map that covers it opens instead. You can also pick it with the star next to each map on the Maps page.{missing ? ' The map chosen before was deleted, so the first offline map opens.' : ''}</span>
    </div>
  );
}

// ---------------------------------------------------------------- Home Assistant

type HaLink = { id?: string; entity_id: string; kind: string; label?: string | null; drop?: number; station_id?: number | null; min?: number | null; max?: number | null; outage_states?: string; alarm_states?: string; scenario_id?: number | null; after_min?: number; reading?: any };

/** On/off sensors that are alarms by nature. */
const ALARM_CLASSES = new Set(['moisture', 'smoke', 'carbon_monoxide', 'gas', 'heat', 'cold', 'tamper', 'problem']);

function HomeAssistantCard() {
  const st = useHa();
  const stations = useRows('power_stations');
  const scenarios = useRows('scenarios');
  const [url, setUrl] = useState('');
  const [cx, setCx] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [ents, setEnts] = useState<any[] | null>(null);
  const [draft, setDraft] = useState<HaLink[] | null>(null);
  const links: HaLink[] = st?.links || [];
  const list = draft ?? links;
  const kinds: Record<string, string> = st?.kinds || {};
  const strip = (l: HaLink) => { const { reading, outage_since, restored_at, ...rest } = l as any; return rest; };
  const dirty = draft != null && JSON.stringify(draft.map(strip)) !== JSON.stringify(links.map(strip));

  useEffect(() => {
    if (!st?.available || ents) return;
    api('/ha/entities').then(setEnts).catch(() => setEnts([]));
  }, [st?.available]);

  if (!st) return null;
  const run = async (f: () => Promise<any>) => { setBusy(true); try { await f(); } catch (e) { toastError(e); } finally { setBusy(false); } };
  const upd = (i: number, ch: Partial<HaLink>) => setDraft(list.map((l, j) => (j === i ? { ...l, ...ch } : l)));
  const entOptions = (ents || []).map((e) => ({ value: e.entity_id, label: `${e.name || e.entity_id}${e.unit ? ` (${e.unit})` : ''}` }));
  const entName = (id: string) => ents?.find((e) => e.entity_id === id);
  const fmtReading = (r: any) => (!r ? 'not read yet' : r.ok === false ? r.error || r.state : `${r.value != null ? Math.round(r.value * 10) / 10 : r.state}${r.unit ? ` ${r.unit}` : ''}${r.trend ? ` (${r.trend.change > 0 ? '+' : ''}${r.trend.change} hPa in ${r.trend.hours} h)` : ''}`);

  return (
    <div className="card col" style={{ gap: 14 }} id="home-assistant">
      <div className="row"><h2 className="grow"><Plug size={18} style={{ verticalAlign: -3 }} /> Home Assistant sensors</h2>
        {st.available && <span className={`badge ${st.error ? 'red' : 'green'}`}>{st.error ? 'Error' : 'Connected'}</span>}</div>
      <p className="small muted">Link sensors to your plan: power-station charge updates itself, freezer and tank readings raise alerts when out of range, a water leak or smoke sensor raises one within seconds, and a grid-power sensor can turn on crisis mode during an outage.</p>

      {!st.available && (st.inside_ha
        ? <p className="small">Ready runs inside Home Assistant but has no API access. Update the app, then restart it.</p>
        : <div className="col" style={{ gap: 10 }}>
          <div className="form-grid">
            <div className="field"><label htmlFor="ha-url">Home Assistant address</label><input id="ha-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://homeassistant.local:8123" /></div>
            <div className="field"><label htmlFor="ha-token">Long-lived access token</label><input id="ha-token" className="input" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /><span className="hint">In Home Assistant: your profile → Security → Long-lived access tokens → Create token.</span></div>
          </div>
          <div><button className="btn primary sm" disabled={busy || !url || !token} onClick={() => run(async () => { await api('/ha/connection', { method: 'PUT', body: { url: url.trim(), token: token.trim() } }); setToken(''); await loadHa(); toast('Connected to Home Assistant'); })}>Connect</button></div>
        </div>)}

      {st.available && <>
        <div className="row wrap small muted" style={{ gap: 10 }}>
          {st.mode === 'direct' && <span>{st.url}</span>}
          <span>{st.last_poll ? `Last read ${new Date(st.last_poll).toLocaleTimeString()}` : 'Not read yet'}</span>
          {st.error && <span style={{ color: 'var(--red)' }}>{st.error}</span>}
          <span className="grow" />
          <button className="btn sm ghost" disabled={busy} onClick={() => run(async () => { await api('/ha/poll', { body: {} }); await loadHa(); })}><RefreshCw size={14} /> Read now</button>
          {st.mode === 'direct' && <button className="btn sm ghost" disabled={busy} onClick={() => run(async () => { if (!(await confirmDialog('Disconnect Home Assistant?', { detail: 'The token is deleted from this server. Your sensor links are kept.', ok: 'Disconnect' }))) return; await api('/ha/connection', { method: 'DELETE' }); setEnts(null); await loadHa(); })}>Disconnect</button>}
        </div>

        {list.length === 0 && <p className="small muted">No sensors linked yet.</p>}
        {list.map((l, i) => {
          const e = entName(l.entity_id);
          return (
            <div key={l.id || i} className="card tight col" style={{ gap: 8, background: 'var(--surface-2)', boxShadow: 'none' }}>
              <div className="row wrap" style={{ gap: 8, alignItems: 'flex-end' }}>
                <div className="field grow" style={{ minWidth: 200 }}><label>Entity</label><SuggestInput options={entOptions} value={l.entity_id} onValue={(v) => { const id = v.trim(); upd(i, { entity_id: id, ...(l.kind === 'temperature' && ALARM_CLASSES.has(entName(id)?.device_class) ? { kind: 'alarm' } : {}) }); }} placeholder="sensor.freezer_temperature" /></div>
                <div className="field"><label>Use as</label><select className="select" value={l.kind} onChange={(ev) => upd(i, { kind: ev.target.value })}>{Object.entries(kinds).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                <div className="field"><label>Label</label><input className="input" value={l.label || ''} onChange={(ev) => upd(i, { label: ev.target.value })} placeholder={e?.name || 'optional'} style={{ width: 160 }} /></div>
                <button className="icon-btn" aria-label="Remove link" onClick={() => setDraft(list.filter((_, j) => j !== i))}><Trash2 size={15} /></button>
              </div>
              <div className="row wrap" style={{ gap: 8, alignItems: 'flex-end' }}>
                {l.kind === 'station_charge' && <div className="field"><label>Power station</label><select className="select" value={l.station_id ?? ''} onChange={(ev) => upd(i, { station_id: Number(ev.target.value) || null })}><option value="">Choose…</option>{stations.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>}
                {['temperature', 'level', 'other'].includes(l.kind) && <>
                  <div className="field"><label>Alert below</label><NumText value={l.min} onNum={(min) => upd(i, { min })} style={{ width: 100 }} /></div>
                  <div className="field"><label>Alert above</label><NumText value={l.max} onNum={(max) => upd(i, { max })} style={{ width: 100 }} placeholder={l.kind === 'temperature' ? 'e.g. -12' : ''} /></div>
                </>}
                {l.kind === 'alarm' && <div className="field"><label>Alarm states</label><input className="input" value={l.alarm_states ?? 'on'} onChange={(ev) => upd(i, { alarm_states: ev.target.value })} style={{ width: 160 }} /></div>}
                {l.kind === 'pressure' && <div className="field"><label>Alert when it falls by</label><div className="row" style={{ gap: 6 }}><NumText value={l.drop ?? 4} onNum={(drop) => { if (drop != null) upd(i, { drop }); }} style={{ width: 70 }} /><span className="small muted">hPa in 3 h</span></div></div>}
                {l.kind === 'grid' && <>
                  <div className="field"><label>Outage states</label><input className="input" value={l.outage_states ?? 'off, unavailable'} onChange={(ev) => upd(i, { outage_states: ev.target.value })} style={{ width: 160 }} /></div>
                  <div className="field"><label>Turn on crisis mode</label><select className="select" value={l.scenario_id ?? ''} onChange={(ev) => upd(i, { scenario_id: Number(ev.target.value) || null })}><option value="">No, alert only</option>{scenarios.map((x: any) => <option key={x.id} value={x.id}>{x.icon} {x.name}</option>)}</select></div>
                  <div className="field"><label>after</label><div className="row" style={{ gap: 6 }}><input className="input" inputMode="numeric" value={l.after_min ?? 5} onChange={(ev) => upd(i, { after_min: Number(ev.target.value) || 0 })} style={{ width: 70 }} /><span className="small muted">min</span></div></div>
                </>}
                <span className="grow" />
                <span className="small">Now: <b>{fmtReading(l.reading)}</b></span>
              </div>
            </div>
          );
        })}
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn sm" onClick={() => setDraft([...list, { entity_id: '', kind: 'temperature' }])}><Plus size={14} /> Link a sensor</button>
          {dirty && <button className="btn sm primary" disabled={busy} onClick={() => run(async () => { const r = await api('/ha/links', { method: 'PUT', body: { links: list.map(strip) } }); setDraft(null); await loadHa(); toast('Sensor links saved', { batch: r.batch }); api('/ha/poll', { body: {} }).then(loadHa).catch(() => {}); })}>Save links</button>}
          {dirty && <button className="btn sm ghost" onClick={() => setDraft(null)}>Cancel</button>}
        </div>
      </>}
    </div>
  );
}

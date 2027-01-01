import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { BrowserRouter, NavLink, Route, Routes, useLocation, useNavigate, Link } from 'react-router-dom';
import {
  LayoutDashboard, BellRing, Users, Siren, Package, ListChecks, FileText, BatteryCharging, Banknote, Radio, CalendarCheck,
  GraduationCap, ShoppingCart, Printer, History, Settings as SettingsIcon, Sparkles, Menu, WifiOff, Lock, Vault as VaultIcon, SlidersHorizontal, Map as MapIcon, Calculator, BookOpen, Library as LibraryIcon, MessagesSquare, Share2,
} from 'lucide-react';
import { myDevice, resumeSharing } from './lib/people';
import { loadMessages, unreadCount, useMessages } from './lib/messages';
import { onOpenChat, subscribe } from './lib/notify';
import { bootstrap, connectLive, useStore, useDashboard } from './lib/store';
import { canRead, useLiveAlerts } from './lib/liveAlerts';
import { api, setUnauthorizedHandler, BASE } from './lib/api';
import { Toasts, ConfirmHost } from './components/ui';
import { Assistant } from './components/Assistant';
import Dashboard from './pages/Dashboard';
import Alerts from './pages/Alerts';
import Household from './pages/Household';
import Scenarios, { ScenarioDetail } from './pages/Scenarios';
import Supplies from './pages/Supplies';
import Lists, { ListDetail } from './pages/Lists';
import Documents from './pages/Documents';
import VaultPage from './pages/Vault';
import Power from './pages/Power';
import Cash from './pages/Cash';
import Comms from './pages/Comms';
import Messages from './pages/Messages';
import Tasks from './pages/Tasks';
import Skills from './pages/Skills';
import Shopping from './pages/Shopping';
import Binder from './pages/Binder';
import Share from './pages/Share';
import SettingsPage from './pages/Settings';
import HistoryPage from './pages/History';
import More from './pages/More';
import Customize from './pages/Customize';
import Onboarding from './pages/Onboarding';
import ToolsPage from './pages/Tools';
import Manuals, { ManualDetail } from './pages/Manuals';
import Recovery from './pages/Recovery';
import Library, { LibraryDetail } from './pages/Library';
import { EquipmentDocDetail } from './pages/EquipmentDocs';
// The map viewer (MapLibre) is large: load it only when the Maps page opens.
const MapsPage = lazy(() => import('./pages/Maps'));

/** The menu. `tone` is the colour of a page's icon (an `.icon-tile` class, empty for grey), the same as in the Android app's `ReadyMenu.kt`: change both. */
export const NAV = [
  { group: 'Overview', items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard, tone: 'accent', end: true }, { to: '/alerts', label: 'Alerts', icon: BellRing, tone: 'red' }] },
  { group: 'Plan', items: [
    { to: '/scenarios', label: 'Scenarios', icon: Siren, tone: 'red' },
    { to: '/household', label: 'Household', icon: Users, tone: 'blue' },
    { to: '/comms', label: 'Comms & radio', icon: Radio, tone: 'blue' },
    { to: '/messages', label: 'Messages', icon: MessagesSquare, tone: 'blue' },
    { to: '/maps', label: 'Offline maps', icon: MapIcon, tone: 'green' },
  ] },
  { group: 'Stock', items: [
    { to: '/supplies', label: 'Supplies', icon: Package, tone: 'accent' },
    { to: '/lists', label: 'Lists & kits', icon: ListChecks, tone: 'green' },
    { to: '/documents', label: 'Documents', icon: FileText, tone: 'accent' },
    { to: '/vault', label: 'Document vault', icon: VaultIcon, tone: 'accent' },
    { to: '/manuals', label: 'Manuals & warranties', icon: BookOpen, tone: 'blue' },
    { to: '/library', label: 'Library', icon: LibraryIcon, tone: 'green' },
    { to: '/power', label: 'Power & batteries', icon: BatteryCharging, tone: 'yellow' },
    { to: '/cash', label: 'Cash', icon: Banknote, tone: 'accent' },
    { to: '/shopping', label: 'Shopping', icon: ShoppingCart, tone: 'accent' },
  ] },
  { group: 'Maintain', items: [
    { to: '/tasks', label: 'Tasks', icon: CalendarCheck, tone: 'accent' },
    { to: '/skills', label: 'Skills', icon: GraduationCap, tone: 'blue' },
  ] },
  { group: 'Tools', items: [
    { to: '/tools', label: 'Field tools', icon: Calculator, tone: 'green' },
    { to: '/share', label: 'Share nearby', icon: Share2, tone: 'green' },
    { to: '/binder', label: 'Print binder', icon: Printer, tone: 'accent' },
    { to: '/customize', label: 'Customize', icon: SlidersHorizontal, tone: '' },
    { to: '/history', label: 'Activity & undo', icon: History, tone: '' },
    { to: '/settings', label: 'Settings & AI', icon: SettingsIcon, tone: '' },
  ] },
];

// ---- assistant open state + page context (shared) ----
let aiOpen = localStorage.getItem('ready-ai-open') === '1' && matchMedia('(min-width: 861px)').matches;
const aiL = new Set<() => void>();
export const setAiOpen = (v: boolean) => { aiOpen = v; localStorage.setItem('ready-ai-open', v ? '1' : '0'); aiL.forEach((l) => l()); };
export const useAiOpen = () => useSyncExternalStore((l) => { aiL.add(l); return () => aiL.delete(l); }, () => aiOpen);

let pageCtx = '';
export function usePageContext(text: string) {
  useEffect(() => { pageCtx = text; return () => { if (pageCtx === text) pageCtx = ''; }; }, [text]);
}
export const getPageContext = () => pageCtx;

let pendingPrompt: string | null = null;
const pL = new Set<() => void>();
let pendingImages: string[] = [];
/** Opens the assistant and sends `prompt`, with optional photos (JPEG data URLs from lib/photos). */
export function askAssistant(prompt: string, images: string[] = []) { pendingPrompt = prompt; pendingImages = images; setAiOpen(true); pL.forEach((l) => l()); }
export const takePendingImages = () => { const i = pendingImages; pendingImages = []; return i; };
export const usePendingPrompt = () => useSyncExternalStore((l) => { pL.add(l); return () => pL.delete(l); }, () => pendingPrompt);
/** Reads and clears the pending prompt in one step, so an effect that runs twice (re-render, status reload) cannot send it twice. */
export const takePendingPrompt = () => { const p = pendingPrompt; pendingPrompt = null; return p; };

export const ROUTE_FOR: Record<string, (id?: number | null, extra?: { pdf_page?: number }) => string> = {
  dashboard: () => '/', alerts: () => '/alerts', household: () => '/household', scenarios: () => '/scenarios', scenario: (id) => (id ? `/scenarios/${id}` : '/scenarios'), recovery: () => '/recovery',
  supplies: () => '/supplies', lists: () => '/lists', list: (id) => (id ? `/lists/${id}` : '/lists'), documents: () => '/documents', vault: () => '/vault', power: () => '/power',
  cash: () => '/cash', comms: () => '/comms', tasks: () => '/tasks', skills: () => '/skills', shopping: () => '/shopping', binder: () => '/binder',
  settings: () => '/settings', history: () => '/history', customize: () => '/customize', tools: () => '/tools', share: () => '/share', maps: () => '/maps',
  manuals: () => '/manuals', manual: (id, extra) => (id ? `/manuals/${id}${extra?.pdf_page ? `?page=${extra.pdf_page}` : ''}` : '/manuals'),
  library: () => '/library', library_item: (id) => (id ? `/library/${id}` : '/library'),
  equipment_doc: (id) => (id ? `/manuals/doc/${id}` : '/manuals'),
};

function useTheme() {
  const theme = useStore((s) => s.settings.theme);
  useEffect(() => {
    const t = theme || localStorage.getItem('ready-theme') || 'system';
    localStorage.setItem('ready-theme', t);
    const apply = () => {
      const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

/** What needs attention on each page of the menu, shown as red badges. */
export function useNavCounts(): Record<string, number> {
  const dash = useDashboard();
  const { unread } = useLiveAlerts();
  const messages = unreadCount(useMessages());
  const count = (type: string) => (dash?.alerts || []).filter((a: any) => a.type === type).length;
  return { '/alerts': unread.filter(canRead).length, '/tasks': count('overdue'), '/supplies': count('expired'), '/messages': messages };
}

function Sidebar() {
  const counts = useNavCounts();
  const name = useStore((s) => s.settings.household_name);
  return (
    <aside className="sidebar">
      <Link to="/" className="brand">
        <div className="brand-mark"><img src="icon.svg" width="26" height="26" alt="" /></div>
        <div><div className="brand-name">Ready</div><div className="brand-sub ellipsis" style={{ maxWidth: 170 }}>{name || 'Preparedness planner'}</div></div>
      </Link>
      {NAV.map((g) => (
        <div key={g.group}>
          <div className="nav-group">{g.group}</div>
          {g.items.map((it: any) => (
            <NavLink key={it.to} to={it.to} end={it.end} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
              <span className={`icon-tile ${it.tone}`}><it.icon size={16} /></span> {it.label}
              {counts[it.to] > 0 && <span className="count">{counts[it.to]}</span>}
            </NavLink>
          ))}
        </div>
      ))}
      <div className="sidebar-foot">
        <button className="btn block" onClick={() => setAiOpen(!aiOpen)}><Sparkles size={16} /> Assistant</button>
      </div>
    </aside>
  );
}

function titleFor(path: string) {
  for (const g of NAV) for (const it of g.items) if (it.to !== '/' && path.startsWith(it.to)) return it.label;
  if (path.startsWith('/more')) return 'More';
  if (path.startsWith('/recovery')) return 'Recovery & claims';
  return 'Ready';
}

function Shell() {
  const open = useAiOpen();
  const loc = useLocation();
  const nav = useNavigate();
  const offline = useStore((s) => s.offline);
  const counts = useNavCounts();
  // What waits on pages behind More, which has no room for numbers.
  const waiting = [[counts['/messages'], 'unread message'], [counts['/alerts'], 'alert']].filter(([n]) => n).map(([n, what]) => `${n} ${what}${n === 1 ? '' : 's'}`).join(', ');
  useTheme();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); setAiOpen(!aiOpen); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  useEffect(() => onOpenChat((chat) => nav(`/messages?chat=${encodeURIComponent(chat)}`)), []);
  const tab = (to: string) => (to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(to));
  const moreActive = !['/', '/supplies', '/lists'].some((p) => (p === '/' ? loc.pathname === '/' : loc.pathname.startsWith(p)));
  return (
    <div className={`app ${open ? 'with-panel' : ''}`}>
      <Sidebar />
      <header className="topbar">
        <img src="icon.svg" width="26" height="26" alt="" />
        <div className="t">{titleFor(loc.pathname)}</div>
        {offline && <span className="badge yellow"><WifiOff size={13} /> Offline</span>}
        <button className="icon-btn" aria-label="Assistant" onClick={() => setAiOpen(true)}><Sparkles size={20} color="var(--accent)" /></button>
      </header>
      <main className="main">
        {offline && <div className="card tight hide-mobile" style={{ marginBottom: 16, borderColor: 'var(--yellow)' }}><WifiOff size={15} /> Can’t reach the Ready server — showing the last saved data. Changes won’t save until it’s back.</div>}
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/alerts" element={<Alerts />} />
          <Route path="/household" element={<Household />} />
          <Route path="/scenarios" element={<Scenarios />} />
          <Route path="/scenarios/:id" element={<ScenarioDetail />} />
          <Route path="/recovery" element={<Recovery />} />
          <Route path="/supplies" element={<Supplies />} />
          <Route path="/lists" element={<Lists />} />
          <Route path="/lists/:id" element={<ListDetail />} />
          <Route path="/documents" element={<Documents />} />
          <Route path="/vault" element={<VaultPage />} />
          <Route path="/power" element={<Power />} />
          <Route path="/cash" element={<Cash />} />
          <Route path="/comms" element={<Comms />} />
          <Route path="/messages" element={<Messages />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/skills" element={<Skills />} />
          <Route path="/shopping" element={<Shopping />} />
          <Route path="/binder" element={<Binder />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/customize" element={<Customize />} />
          <Route path="/tools" element={<ToolsPage />} />
          <Route path="/share" element={<Share />} />
          <Route path="/manuals" element={<Manuals />} />
          <Route path="/manuals/:id" element={<ManualDetail />} />
          <Route path="/manuals/doc/:id" element={<EquipmentDocDetail />} />
          <Route path="/library" element={<Library />} />
          <Route path="/library/:id" element={<LibraryDetail />} />
          <Route path="/maps" element={<Suspense fallback={<div className="page"><div className="card muted">Loading maps…</div></div>}><MapsPage /></Suspense>} />
          <Route path="/more" element={<More />} />
          <Route path="*" element={<Dashboard />} />
        </Routes>
      </main>
      {open && <Assistant onClose={() => setAiOpen(false)} onNavigate={(p, id, extra) => nav(ROUTE_FOR[p]?.(id, extra) || '/')} />}
      {!open && <button className="fab no-print" onClick={() => setAiOpen(true)}><Sparkles size={19} /> Ask Ready</button>}
      <nav className="tabbar no-print">
        <Link to="/" className={tab('/') ? 'active' : ''}><LayoutDashboard size={21} />Home</Link>
        <Link to="/supplies" className={tab('/supplies') ? 'active' : ''}><Package size={21} />Supplies</Link>
        <button className="ai-tab" onClick={() => setAiOpen(true)}><span className="bubble"><Sparkles size={18} /></span>Assistant</button>
        <Link to="/lists" className={tab('/lists') ? 'active' : ''}><ListChecks size={21} />Lists</Link>
        <Link to="/more" className={moreActive ? 'active' : ''}><span className="tab-icon"><Menu size={21} />{waiting && <span className="dot" role="img" aria-label={waiting} />}</span>More</Link>
      </nav>
    </div>
  );
}

function PasscodeGate({ onOk }: { onOk: () => void }) {
  const [p, setP] = useState('');
  const [err, setErr] = useState('');
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 20 }}>
      <form className="card col" style={{ width: 'min(380px, 100%)', gap: 14, textAlign: 'center' }} onSubmit={async (e) => {
        e.preventDefault();
        try { await api('/session', { body: { passcode: p } }); onOk(); } catch (x: any) { setErr(x.message); }
      }}>
        <img src="icon.svg" width="56" height="56" alt="" style={{ margin: '0 auto' }} />
        <h2>Ready is locked</h2>
        <p className="muted small">Enter the passcode set on the server (APP_PASSCODE).</p>
        <input className="input" type="password" autoFocus value={p} onChange={(e) => setP(e.target.value)} placeholder="Passcode" aria-label="Passcode" />
        {err && <div className="small" style={{ color: 'var(--red)' }}>{err}</div>}
        <button className="btn primary lg"><Lock size={16} /> Unlock</button>
      </form>
    </div>
  );
}

export default function App() {
  const loaded = useStore((s) => s.loaded);
  const onboarded = useStore((s) => s.settings.onboarded);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState('');
  const start = () => {
    setError('');
    bootstrap().then(() => { connectLive(); resumeSharing(); loadMessages().then(() => subscribe(myDevice())); setLocked(false); }).catch((e) => { if (e.code === 'PASSCODE') setLocked(true); else setError(e.message); });
  };
  useEffect(() => {
    setUnauthorizedHandler(() => setLocked(true));
    start();
    // No service worker under Home Assistant ingress: its URL prefix is session-specific.
    if ('serviceWorker' in navigator && !BASE && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
  if (locked) return <PasscodeGate onOk={start} />;
  if (!loaded) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <div className="col" style={{ alignItems: 'center' }}>
          <img src="icon.svg" width="54" height="54" alt="" style={{ animation: error ? 'none' : 'pulse 1.4s infinite' }} />
          {error && <><p className="muted">Can’t reach the Ready server: {error}</p><button className="btn" onClick={start}>Retry</button></>}
        </div>
      </div>
    );
  }
  return (
    <BrowserRouter basename={BASE || undefined}>
      {onboarded ? <Shell /> : <Onboarding />}
      <Toasts />
      <ConfirmHost />
    </BrowserRouter>
  );
}

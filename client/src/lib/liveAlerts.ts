import { useEffect, useState } from 'react';
import { api } from './api';
import { useDashboard, useSettings } from './store';

const LEVELS = ['danger', 'warn', 'info'];
export const byLevel = (a: any, b: any) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level);

const LIVE_TYPES = ['official', 'official-error', 'ha', 'grid-out', 'grid-back', 'pressure-drop'];
/** Official alerts, and those of Home Assistant sensors (server/ha.mjs): what is happening now, not the state of the plan. */
export const isLive = (a: any) => LIVE_TYPES.includes(a.type) || String(a.type).startsWith('ha-');
/** Trouble getting the alerts is not an alert: it stays visible until it is solved. */
export const canRead = (a: any) => a.type !== 'official-error' && a.type !== 'ha';

/** The alerts of now, the most serious first, split by whether they were marked as read. */
export function useLiveAlerts() {
  const dash = useDashboard();
  const all = ((dash?.alerts || []) as any[]).filter(isLive).sort(byLevel);
  return { unread: all.filter((a) => !a.read), read: all.filter((a) => a.read) };
}

/** What the weather service last answered, asked again every minute and whenever the plan's figures change. */
export function useOfficialAlerts() {
  const s = useSettings();
  const dash = useDashboard();
  const on = !!s.official_alerts && s.official_alerts !== 'off';
  const [status, setStatus] = useState<any>(null);
  const [failed, setFailed] = useState(false);
  const take = (x: any) => {
    setStatus(x);
    setFailed(false);
  };
  useEffect(() => {
    if (!on) return;
    let gone = false;
    const ask = () => api('/official-alerts').then((x: any) => { if (!gone) take(x); }).catch(() => { if (!gone) setFailed(true); });
    ask();
    const t = setInterval(ask, 60000);
    return () => { gone = true; clearInterval(t); };
  }, [on, dash]);
  return { on, status, failed, take };
}

// Stay-or-go plan: decided in advance, so nobody has to argue about it under stress. Kept in the settings, printed in the binder.
import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Car } from 'lucide-react';
import { useRows, useSettings, saveSettings } from '../lib/store';
import { todayStr } from '../lib/format';
import { toast, toastError } from './ui';
import { SettingField } from '../pages/Household';

const pointName = (points: any[], id: any) => {
  const p = points.find((x) => x.id === id);
  return p ? [p.name, p.address].filter(Boolean).join(', ') : '';
};

/** The plan as label / value rows, for the binder. */
export function goPlanRows(s: any, points: any[]): [string, string][] {
  const first = points.find((p) => p.id === s.go_primary_point);
  return [
    ['We leave when', s.go_trigger], ['Otherwise we stay in', s.shelter_room], ['Who decides', s.go_decider], ['Phrase for "leave now"', s.go_phrase],
    ['We go to', pointName(points, s.go_primary_point)], ['If that is out of reach', pointName(points, s.go_backup_point)],
    ['Route', first?.route || ''], ['Route last driven', s.go_route_driven || ''],
  ];
}

function PointField({ k, label, hint, points }: { k: string; label: string; hint?: string; points: any[] }) {
  const s = useSettings();
  const set = async (v: string) => {
    try { const { batch } = await saveSettings({ [k]: v ? Number(v) : null }); toast(`${label} updated`, { batch }); } catch (e) { toastError(e); }
  };
  return (
    <div className="field">
      <label htmlFor={`s-${k}`}>{label}</label>
      <select id={`s-${k}`} className="select" value={points.some((p) => p.id === s[k]) ? s[k] : ''} onChange={(e) => set(e.target.value)}>
        <option value="">Not chosen</option>
        {points.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function StayOrGo() {
  const s = useSettings();
  const points = useRows('meeting_points');
  const loc = useLocation();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (loc.hash === '#stay-or-go') ref.current?.scrollIntoView({ block: 'start' }); }, [loc.hash]);
  const same = s.go_primary_point && s.go_primary_point === s.go_backup_point;
  const drove = async () => {
    try { const { batch } = await saveSettings({ go_route_driven: todayStr() }); toast('Route marked as driven today', { batch }); } catch (e) { toastError(e); }
  };
  return (
    <div className="card mt-24" id="stay-or-go" ref={ref}>
      <div className="card-head"><h2>Stay or go</h2><Link className="btn sm" to="/binder">Print binder</Link></div>
      <p className="small muted" style={{ marginTop: 0 }}>Decide now, calmly, what makes you leave. Staying is usually right unless home is unsafe or officials tell you to go; then leave early. Destinations are your <Link to="/comms">meeting points</Link>.</p>
      <div className="form-grid">
        <SettingField k="go_trigger" label="We leave when" hint="Something you can see or hear: evacuation order, water at the curb, no heat for 12 hours." />
        <SettingField k="shelter_room" label="Otherwise we stay in" hint="Inside, few windows; lowest floor for storms." />
        <SettingField k="go_decider" label="Who decides" hint="When you cannot all talk." />
        <SettingField k="go_phrase" label={'Phrase for "leave now"'} hint="Also asked of anyone who comes to pick up a child." />
        <PointField k="go_primary_point" label="We go to" points={points} />
        <PointField k="go_backup_point" label="If that is out of reach" points={points} hint={same ? 'This is the same place: choose one in another direction.' : 'In another direction, by another road.'} />
        <div className="field">
          <label>Route actually driven</label>
          <div className="row" style={{ gap: 8 }}><span className="small grow">{s.go_route_driven ? `Last driven ${s.go_route_driven}` : 'Not yet. Drive it once, without a phone.'}</span><button className="btn sm" onClick={drove}><Car size={14} /> Driven today</button></div>
        </div>
      </div>
    </div>
  );
}

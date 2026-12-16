import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Clock, Info, Sparkles, ShoppingCart, Printer, Plus, ChevronRight, Droplets, Wheat, BatteryCharging, Banknote, ShieldAlert } from 'lucide-react';
import { useDashboard, useSettings, useRows, refresh } from '../lib/store';
import { api, uid } from '../lib/api';
import { Ring, Bar, toast, toastError } from '../components/ui';
import { AREAS } from '../lib/areas';
import { fmtVolume, fmtNum, fmtMoney, pct, scoreColor, scoreBar } from '../lib/format';
import { askAssistant, usePageContext } from '../App';
import { useEffect, useState } from 'react';
import * as C from '../../../shared/calculators.mjs';
import { NextCheckin } from './Comms';
import { CrisisLog } from '../components/CrisisLog';
import { shortfallHref } from '../lib/shortfalls';

function elapsed(from: string | null | undefined, now: Date) {
  if (!from) return null;
  const ms = now.getTime() - new Date(from.includes('T') ? from : `${from.replace(' ', 'T')}Z`).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m % 60} min` : `${m} min`;
}

function CrisisClock({ since, water, food }: { since?: string; water?: number; food?: number }) {
  const s = useSettings();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
  let sun: any = null;
  if (s.home_lat != null && s.home_lon != null) { try { sun = C.sunTimes({ lat: s.home_lat, lon: s.home_lon }); } catch { /* ignore */ } }
  const t = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—');
  const left = (days?: number) => (days == null ? '—' : `${fmtNum(days)} days`);
  return (
    <div className="crisis-clock" onClick={(e) => e.preventDefault()}>
      <div className="cell"><div className="tiny muted">Since it started</div><div className="v">{elapsed(since, now) || '—'}</div></div>
      <div className="cell"><div className="tiny muted">Next check-in</div><div className="v"><NextCheckin compact /> {!(Array.isArray(s.checkins) && s.checkins.length) && '—'}</div></div>
      <div className="cell"><div className="tiny muted">Water on hand</div><div className="v">{left(water)}</div></div>
      <div className="cell"><div className="tiny muted">Food on hand</div><div className="v">{left(food)}</div></div>
      {sun?.sunset && <div className="cell"><div className="tiny muted">Sunset today</div><div className="v">{t(sun.sunset)}</div></div>}
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Stay sharp' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function verdict(x: number) {
  if (x >= 0.85) return ['Well prepared', 'Keep rotating stock and running drills.'];
  if (x >= 0.6) return ['Solid footing', 'A few gaps left — tackle the weakest areas below.'];
  if (x >= 0.3) return ['Getting there', 'Focus on water, food and a packed go-bag first.'];
  return ['Just starting', 'Start with water, a 72-hour kit and printed contacts.'];
}

export default function Dashboard() {
  const dash = useDashboard();
  const s = useSettings();
  const scenarios = useRows('scenarios');
  const members = useRows('members');
  const nav = useNavigate();
  usePageContext('Dashboard (readiness overview)');

  if (!dash) return <div className="page"><div className="card" style={{ height: 220, opacity: .5 }} /></div>;
  const { readiness: r, alerts, shortfalls } = dash;
  const n = r.needs;
  const [title, sub] = verdict(r.overall);
  const active = scenarios.filter((x: any) => x.active);
  const scen = [...dash.scenarios].sort((a: any, b: any) => b.risk - a.risk);
  const scenById = Object.fromEntries(scenarios.map((x: any) => [x.id, x]));
  const people = members.filter((m: any) => !['dog', 'cat', 'other_pet'].includes(m.kind)).length;
  const pets = members.length - people;

  const addShopping = async () => {
    try {
      const b = uid();
      const res = await api('/shopping/from-shortfalls', { body: {}, batch: b });
      await refresh(['lists', 'list_items']);
      toast(res.added ? `Added ${res.added} items to the shopping list` : 'Shopping list already has everything', { batch: res.added ? b : undefined });
      if (res.added) nav('/shopping');
    } catch (e) { toastError(e); }
  };

  return (
    <div className="page">
      {active.map((a: any) => (
        <Link key={a.id} to={`/scenarios/${a.id}`} className="card tight row" style={{ marginBottom: 16, borderColor: 'var(--red)', background: 'var(--red-soft)' }}>
          <ShieldAlert color="var(--red)" />
          <div className="grow col" style={{ gap: 8 }}>
            <div><div className="strong">Crisis mode: {a.name}</div><div className="small muted">Open the action plan — “Trigger” and “During” steps first.</div></div>
            <CrisisClock since={a.activated_at} water={n.water?.daysCovered} food={n.food?.daysCovered} />
          </div>
          <ChevronRight size={18} />
        </Link>
      ))}
      {active.length > 0 && <div style={{ marginBottom: 16 }}><CrisisLog scenarioId={active[0].id} limit={5} /></div>}

      <div className="card hero">
        <Ring value={r.overall} size={148} stroke={12} color={scoreColor(r.overall)}>
          <div><div className="num" style={{ fontSize: 38, fontWeight: 700, lineHeight: 1 }}>{Math.round(r.overall * 100)}<span style={{ fontSize: 18, color: 'var(--muted)' }}>%</span></div><div className="tiny muted">ready</div></div>
        </Ring>
        <div className="col" style={{ gap: 12 }}>
          <div className="muted small">{greeting()}, {s.household_name}</div>
          <h1>{title}</h1>
          <p className="muted">{sub} Goal: <Link to="/settings#plan" title="Change the goal in Settings" style={{ color: 'var(--text)', fontWeight: 700, textDecoration: 'underline dotted', textUnderlineOffset: 3 }}>{n.days} days</Link> self-sufficient for {people} {people === 1 ? 'person' : 'people'}{pets ? ` and ${pets} pet${pets > 1 ? 's' : ''}` : ''}.</p>
          <div className="row wrap" style={{ gap: 8 }}>
            <button className="btn primary" onClick={() => askAssistant('Review my preparedness plan and tell me the 5 most important things to do next. Be specific to my household.')}><Sparkles size={16} /> What should I do next?</button>
            <button className="btn" onClick={addShopping}><ShoppingCart size={16} /> Shortfalls → shopping</button>
            <Link className="btn hide-mobile" to="/binder"><Printer size={16} /> Print binder</Link>
          </div>
        </div>
      </div>

      <div className="grid c4 mt-16">
        <Link to="/supplies?kind=water" className="card link stat">
          <div className="k"><Droplets size={15} color="var(--blue)" /> Water</div>
          <div className="v">{fmtNum(n.water.daysCovered, 1)}<small>days</small></div>
          <Bar value={n.water.daysCovered / n.days} cls={scoreBar(n.water.daysCovered / n.days)} thin />
          <div className="s">{fmtVolume(n.water.haveL, s.units, 0)} of {fmtVolume(n.water.needL, s.units, 0)}</div>
        </Link>
        <Link to="/supplies?kind=food" className="card link stat">
          <div className="k"><Wheat size={15} color="var(--yellow)" /> Food</div>
          <div className="v">{fmtNum(n.food.daysCovered, 1)}<small>days</small></div>
          <Bar value={n.food.daysCovered / n.days} cls={scoreBar(n.food.daysCovered / n.days)} thin />
          <div className="s">{fmtNum(n.food.perDayKcal, 0)} kcal/day household{n.food.uncountedItems ? ` · ${n.food.uncountedItems} items w/o kcal` : ''}</div>
        </Link>
        <Link to="/power" className="card link stat">
          <div className="k"><BatteryCharging size={15} color="var(--green)" /> Batteries</div>
          {n.batteries.length ? <>
            <div className="v">{n.batteries.filter((b: any) => b.have >= b.need).length}<small>/ {n.batteries.length} types</small></div>
            <Bar value={r.areas.power.score ?? 0} cls={scoreBar(r.areas.power.score)} thin />
            <div className="s">{n.batteries.filter((b: any) => b.short > 0).map((b: any) => `${b.short}×${b.type}`).join(', ') || 'All covered'}{n.batteries.some((b: any) => b.short > 0) ? ' short' : ''}</div>
          </> : <><div className="v">—</div><div className="s">Add devices to calculate</div></>}
        </Link>
        <Link to="/cash" className="card link stat">
          <div className="k"><Banknote size={15} color="var(--accent)" /> Cash</div>
          <div className="v" style={{ fontSize: 24 }}>{fmtMoney(n.cash.have, n.cash.currency)}</div>
          <Bar value={n.cash.target ? n.cash.have / n.cash.target : 0} cls={scoreBar(n.cash.target ? n.cash.have / n.cash.target : null)} thin />
          <div className="s">Goal {fmtMoney(n.cash.target, n.cash.currency)}</div>
        </Link>
      </div>

      <div className="split mt-16">
        <div className="col" style={{ gap: 16 }}>
          <div className="card">
            <div className="card-head"><h2>Readiness by area</h2><span className="tiny muted hide-mobile">Weighted toward water & food</span></div>
            <div className="grid auto-sm" style={{ gap: 10 }}>
              {Object.entries<any>(r.areas).map(([k, a]) => {
                const meta = AREAS[k];
                const Icon = meta.icon;
                return (
                  <Link key={k} to={meta.to} className="card link area-tile" style={{ boxShadow: 'none', background: 'var(--surface-2)' }}>
                    <div className="top"><div className={`icon-tile ${meta.tone}`} style={{ width: 32, height: 32, borderRadius: 9 }}><Icon size={16} /></div><span className="strong small">{meta.label}</span><span className="pct" style={{ color: scoreColor(a.score) }}>{pct(a.score)}</span></div>
                    <Bar value={a.score ?? 0} cls={scoreBar(a.score)} thin />
                    <div className="tiny muted ellipsis">{a.detail}</div>
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h2>Scenarios</h2><Link to="/scenarios" className="btn sm ghost">All <ChevronRight size={14} /></Link></div>
            {scen.length === 0 ? <p className="muted small">No scenarios yet. <Link to="/scenarios" style={{ color: 'var(--accent)' }}>Add one</Link>.</p> : (
              <div className="col" style={{ gap: 4 }}>
                {scen.slice(0, 6).map((x: any) => {
                  const sc = scenById[x.id];
                  if (!sc) return null;
                  return (
                    <Link key={x.id} to={`/scenarios/${x.id}`} className="alert-row">
                      <span style={{ fontSize: 22 }}>{sc.icon}</span>
                      <div className="grow">
                        <div className="row"><span className="strong ellipsis">{sc.name}</span>{sc.active && <span className="badge red">Active</span>}</div>
                        <div className="tiny muted">{x.prepDone}/{x.prepSteps} prep steps · {sc.duration_days} days · risk {x.risk}/25</div>
                      </div>
                      <div style={{ width: 90 }} className="hide-mobile"><Bar value={x.score} cls={scoreBar(x.score)} thin /></div>
                      <span className="num strong" style={{ color: scoreColor(x.score), width: 42, textAlign: 'right' }}>{pct(x.score)}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="col" style={{ gap: 16 }}>
          <div className="card">
            <div className="card-head"><h2>Needs attention</h2><span className="badge">{alerts.length}</span></div>
            {alerts.length === 0 ? <p className="muted small">Nothing urgent. Nice.</p> : (
              <div className="col" style={{ gap: 2, maxHeight: 340, overflowY: 'auto' }}>
                {alerts.slice(0, 30).map((a: any, i: number) => (
                  <Link key={i} className="alert-row" to={a.to ? a.to : a.collection === 'inventory' ? '/supplies?expiring=1' : a.collection === 'tasks' ? '/tasks' : a.collection === 'lists' ? `/lists/${a.id}` : a.collection === 'power_stations' ? '/power' : `/scenarios/${a.id}`}>
                    {a.level === 'danger' ? <AlertTriangle size={16} color="var(--red)" /> : a.level === 'warn' ? <Clock size={16} color="var(--yellow)" /> : <Info size={16} color="var(--blue)" />}
                    <span className="small grow">{a.text}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-head"><h2>Shortfalls</h2><button className="btn sm" onClick={addShopping}><Plus size={14} /> To shopping</button></div>
            {shortfalls.length === 0 ? <p className="muted small">You have everything your targets call for.</p> : (
              <div className="col" style={{ gap: 0 }}>
                {shortfalls.slice(0, 8).map((x: any, i: number) => (
                  <Link key={i} to={shortfallHref(x)} className="row shortfall-row" title={x.reason}>
                    <span className="grow small ellipsis">{x.name}</span>
                    <span className="num small strong">{fmtNum(x.qty, 1)} {x.unit}</span>
                    <ChevronRight size={14} className="muted" />
                  </Link>
                ))}
                {shortfalls.length > 8 && <Link to="/shopping" className="tiny muted mt-8" style={{ display: 'block' }}>+{shortfalls.length - 8} more</Link>}
              </div>
            )}
          </div>

          <div className="card">
            <h3>Ask the assistant</h3>
            <div className="suggestions mt-8">
              {[
                'Which documents should I print first, and mark the ones already in my go-bag?',
                `How many batteries do I need for ${n.days} days? Add any missing devices.`,
                'Build a 2-week pantry plan for my household and add it to supplies.',
              ].map((q) => <button key={q} className="suggestion" onClick={() => askAssistant(q)}><Sparkles size={15} color="var(--accent)" />{q}</button>)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

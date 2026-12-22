import { useEffect, useMemo, useRef, useState } from 'react';
import { Car, Footprints, Undo2, Pencil, Pipette, Save, Download, Trash2, X, Route as RouteIcon, LocateFixed, Home } from 'lucide-react';
import { drawInto, offRoadLength, packRoute, routeLength, simplify, toGpx, unpackRoute } from '../../../shared/pictureroute.mjs';
import { RouteFinder, readRoadColor, roadColors, setRoadColors, type Leg as DoneLeg, type Mode, type PictureSource, type Pos } from '../lib/routes';
import { createRow, updateRow, deleteRow, useRows, useSettings } from '../lib/store';
import { InlineEdit, toast, toastError } from './ui';
import { RecordForm } from './RecordForm';
import { fmtNum } from '../lib/format';

/** `todo`: still to be worked out; it is a straight line until then. */
type Leg = DoneLeg & { todo?: boolean };
type Route = { stops: Pos[]; legs: Leg[] };
type Tool = 'stop' | 'draw' | 'color';
type Px = { x: number; y: number };

const straight = (a: Pos, b: Pos): Leg => ({ line: [a, b], drawn: false, off: [], todo: true });

/** Removes stop i: its two legs become one (still by hand when both were). */
function withoutStop(r: Route, i: number): Route {
  const stops = r.stops.filter((_, k) => k !== i), legs = [...r.legs];
  if (i === 0) legs.shift();
  else if (i === r.stops.length - 1) legs.pop();
  else {
    const [a, b] = [r.legs[i - 1], r.legs[i]];
    legs.splice(i - 1, 2, a.drawn && b.drawn ? { line: [...a.line, ...b.line.slice(1)], drawn: true, off: [] } : straight(stops[i - 1], stops[i]));
  }
  return { stops, legs };
}
/** Moves stop i. A leg drawn by hand keeps its shape, all but the end that moved. */
function withStopAt(r: Route, i: number, p: Pos): Route {
  const stops = r.stops.map((s, k) => (k === i ? p : s)), legs = [...r.legs];
  if (i > 0) legs[i - 1] = legs[i - 1].drawn ? { ...legs[i - 1], line: [...legs[i - 1].line.slice(0, -1), p] } : straight(stops[i - 1], p);
  if (i < legs.length) legs[i] = legs[i].drawn ? { ...legs[i], line: [p, ...legs[i].line.slice(1)] } : straight(p, stops[i + 1]);
  return { stops, legs };
}
/** Puts a new stop on leg i. */
function withStopIn(r: Route, i: number, p: Pos): Route {
  const stops = [...r.stops], legs = [...r.legs];
  stops.splice(i + 1, 0, p);
  legs.splice(i, 1, straight(stops[i], p), straight(p, stops[i + 2]));
  return { stops, legs };
}

/** The route being planned, and everything that can be done to it. `src` reads the map on screen (null: no positions on it). */
export function usePlanner(src: PictureSource | null) {
  const [open, setOpen] = useState(false);
  const [route, setRoute] = useState<Route>({ stops: [], legs: [] });
  const [mode, setModeState] = useState<Mode>('drive');
  const [tool, setTool] = useState<Tool>('stop');
  const [past, setPast] = useState<Route[]>([]);
  const [saved, setSaved] = useState<{ id: number; name: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [problem, setProblem] = useState('');
  const [wantStart, setWantStart] = useState(false);
  const [colors, setColors] = useState<number[][]>([]);
  const [turn, setTurn] = useState(0);
  const finder = useRef<RouteFinder | null>(null), busy = useRef(false);
  useEffect(() => () => { finder.current?.stop(); }, []);
  useEffect(() => { setColors(src?.teachable ? roadColors(src.id) : []); setTool('stop'); setProblem(''); }, [src]);

  // Legs are worked out one by one, on the map on screen. An edit made meanwhile replaces the leg, and the answer is dropped.
  useEffect(() => {
    if (!open || !src || busy.current) return;
    const i = route.legs.findIndex((l) => l.todo);
    if (i < 0) return;
    const leg = route.legs[i], [a, b] = [route.stops[i], route.stops[i + 1]];
    busy.current = true;
    const put = (l: Leg) => setRoute((r) => ({ stops: r.stops, legs: r.legs.map((x) => (x === leg ? l : x)) }));
    (finder.current ??= new RouteFinder()).leg(src, mode, a, b)
      .then((l) => { put(l); setProblem(''); })
      .catch((e) => { put({ line: [a, b], drawn: false, off: [[a, b]] }); setProblem(e.message || 'Could not work out this part of the route.'); })
      .finally(() => { busy.current = false; setTurn((n) => n + 1); });
  }, [open, src, route, mode, turn]);

  const change = (next: Route) => { setPast((p) => [...p.slice(-49), route]); setRoute(next); setDirty(true); };
  const again = (r: Route) => ({ stops: r.stops, legs: r.legs.map((l, i) => (l.drawn ? l : straight(r.stops[i], r.stops[i + 1]))) });
  const clear = () => { setPast([]); setRoute({ stops: [], legs: [] }); setSaved(null); setDirty(false); setProblem(''); setTool('stop'); setWantStart(false); };
  const add = (p: Pos) => {
    const { stops, legs } = route;
    if (wantStart && stops.length) { setWantStart(false); change({ stops: [p, ...stops], legs: [straight(p, stops[0]), ...legs] }); return; }
    change({ stops: [...stops, p], legs: stops.length ? [...legs, straight(stops[stops.length - 1], p)] : legs });
  };
  return {
    open, route, mode, tool, setTool, saved, dirty, problem, colors, wantStart, teachable: !!src?.teachable,
    working: route.legs.some((l) => l.todo), canUndo: past.length > 0,
    start: () => setOpen(true),
    close: () => { setOpen(false); clear(); },
    clear, add,
    /** A tap on the map: a new stop, or a road to learn the colour of. */
    tap: async (p: Pos) => {
      if (tool !== 'color') { if (tool === 'stop') add(p); return; }
      try {
        const c = await readRoadColor(src!, p);
        if (!c) { setProblem('No clear colour there. Zoom in and tap the middle of a road.'); return; }
        const all = [...colors, c].slice(-8);
        setRoadColors(src!.id, all); setColors(all); setProblem('');
        setRoute(again(route));
      } catch (e: any) { setProblem(e.message); }
    },
    forget: (i: number) => { const all = colors.filter((_, k) => k !== i); setRoadColors(src!.id, all); setColors(all); setRoute(again(route)); },
    /** From a known start to a place; asks for the start when there is none. */
    routeTo: (p: Pos, from: Pos | null) => {
      if (open && route.stops.length) { add(p); return; }
      clear(); setOpen(true); setDirty(true);
      if (from) setRoute({ stops: [from, p], legs: [straight(from, p)] }); else { setRoute({ stops: [p], legs: [] }); setWantStart(true); }
    },
    setMode: (m: Mode) => { if (m !== mode) { setModeState(m); setRoute(again(route)); setDirty(true); } },
    undo: () => { const r = past[past.length - 1]; if (r) { setPast(past.slice(0, -1)); setRoute(r); setProblem(''); } },
    moveStop: (i: number, p: Pos) => change(withStopAt(route, i, p)),
    addTo: (leg: number, p: Pos) => change(withStopIn(route, leg, p)),
    removeStop: (i: number) => change(withoutStop(route, i)),
    draw: (line: Pos[]) => { if (line.length > 1 && route.legs.length) change(drawInto(route, line)); setTool('stop'); },
    load: (row: any) => {
      const r = unpackRoute(row.shape);
      if (!r) { toastError(new Error('This route has no line saved.')); return null; }
      clear(); setOpen(true); setModeState(row.mode === 'walk' ? 'walk' : 'drive'); setRoute(r); setSaved({ id: row.id, name: row.name });
      return r;
    },
    renamed: (id: number, name: string) => { if (saved?.id === id) setSaved({ id, name }); },
    save: async (name: string) => {
      const row = { name, mode, distance_km: Number((routeLength(route) / 1000).toFixed(2)), shape: packRoute(route) };
      if (saved) { const { batch } = await updateRow('routes', saved.id, row); setSaved({ id: saved.id, name }); setDirty(false); toast(`Saved ${name}`, { batch }); return; }
      const { row: made, batch } = await createRow('routes', row);
      setSaved({ id: made.id, name }); setDirty(false); toast(`Saved ${name}`, { batch });
    },
  };
}
export type Planner = ReturnType<typeof usePlanner>;

/** The route over a map. Drag the line to add a stop there, drag a stop to move it, tap a stop to remove it. */
export function RouteLayer({ planner, toPx, toPos, wheel }: { planner: Planner; toPx: (p: Pos) => Px; toPos: (p: Px) => Pos; wheel?: (e: WheelEvent) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ stop?: number; leg?: number; from: Px; at: Px; moved: boolean } | null>(null);
  const [pen, setPen] = useState<Px[] | null>(null);
  const { route, tool } = planner;
  const pass = useRef(wheel); pass.current = wheel;
  useEffect(() => {
    const el = svg.current; if (!el) return;
    const on = (e: WheelEvent) => { if (pass.current) { e.preventDefault(); pass.current(e); } };
    el.addEventListener('wheel', on, { passive: false });
    return () => el.removeEventListener('wheel', on);
  }, []);
  const at = (e: React.PointerEvent): Px => { const r = svg.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const grab = (what: { stop?: number; leg?: number }) => (e: React.PointerEvent) => {
    if (tool !== 'stop' || e.button) return;
    e.stopPropagation(); e.preventDefault();
    svg.current!.setPointerCapture(e.pointerId);
    const p = at(e);
    setDrag({ ...what, from: p, at: p, moved: false });
  };
  const down = (e: React.PointerEvent) => { if (tool !== 'draw' || e.button) return; e.preventDefault(); svg.current!.setPointerCapture(e.pointerId); setPen([at(e)]); };
  const move = (e: React.PointerEvent) => {
    const p = at(e);
    if (pen) setPen([...pen, p]);
    else if (drag) setDrag({ ...drag, at: p, moved: drag.moved || Math.hypot(p.x - drag.from.x, p.y - drag.from.y) > 5 });
  };
  const up = () => {
    if (pen) { const line = simplify(pen).map(toPos); setPen(null); if (pen.length > 2) planner.draw(line); }
    if (!drag) return;
    setDrag(null);
    if (drag.stop != null) { if (drag.moved) planner.moveStop(drag.stop, toPos(drag.at)); else planner.removeStop(drag.stop); }
    else if (drag.moved) planner.addTo(drag.leg!, toPos(drag.at));
  };
  const points = (l: Pos[]) => l.map((p) => { const q = toPx(p); return `${q.x.toFixed(1)},${q.y.toFixed(1)}`; }).join(' ');
  // While dragging, the ends of the legs involved follow the pointer; the route is worked out again on release.
  const pull = drag?.moved ? (drag.stop != null ? [route.stops[drag.stop - 1], route.stops[drag.stop + 1]] : [route.stops[drag.leg!], route.stops[drag.leg! + 1]]).filter(Boolean).map(toPx) : [];
  const hit = tool === 'stop' ? undefined : { pointerEvents: 'none' as const };
  return (
    <svg ref={svg} className={`route-layer ${tool === 'draw' ? 'drawing' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { setDrag(null); setPen(null); }} onClick={(e) => e.stopPropagation()}>
      {route.legs.map((l, i) => { const p = points(l.line); return (
        <g key={i} className={l.todo ? 'todo' : ''}>
          <polyline className="route-edge" points={p} /><polyline className={`route-line ${l.drawn ? 'by-hand' : ''}`} points={p} />
          {l.off.map((o, k) => <polyline key={k} className="route-off" points={points(o)} />)}
          <polyline className="route-hit" style={hit} points={p} onPointerDown={grab({ leg: i })} />
        </g>
      ); })}
      {pull.map((q, i) => <line key={i} className="route-pull" x1={q.x} y1={q.y} x2={drag!.at.x} y2={drag!.at.y} />)}
      {route.stops.map((s, i) => {
        const q = drag?.stop === i && drag.moved ? drag.at : toPx(s), end = i === 0 ? 'first' : i === route.stops.length - 1 ? 'last' : '';
        return <g key={i} className={`route-stop ${end}`} style={hit} onPointerDown={grab({ stop: i })}><title>Drag to move, tap to remove</title><circle className="touch" cx={q.x} cy={q.y} r={16} /><circle cx={q.x} cy={q.y} r={end ? 8 : 6} /></g>;
      })}
      {drag?.leg != null && drag.moved && <circle className="route-new" cx={drag.at.x} cy={drag.at.y} r={7} />}
      {pen && <polyline className="route-pen" points={pen.map((q) => `${q.x},${q.y}`).join(' ')} />}
    </svg>
  );
}

const distance = (m: number, imperial: boolean) => (imperial ? (m < 160 ? `${Math.round(m * 3.28084)} ft` : `${fmtNum(m / 1609.344, m < 16000 ? 1 : 0)} mi`) : m < 1000 ? `${Math.round(m)} m` : `${fmtNum(m / 1000, m < 10000 ? 1 : 0)} km`);
const walkTime = (m: number) => { const min = Math.max(1, Math.round(m / 75)); return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`; }; // 4.5 km/h
const fileName = (s: string) => `${s.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'route'}.gpx`;

function saveGpx(name: string, r: Route) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([toGpx(name, r)], { type: 'application/gpx+xml' }));
  a.download = fileName(name);
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** The planner's buttons, below the map. */
export function RouteBar({ planner: p, me, home }: { planner: Planner; me: Pos | null; home: Pos | null }) {
  const imperial = useSettings().units === 'imperial', rows = useRows('routes');
  const [name, setName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const n = p.route.stops.length, length = useMemo(() => routeLength(p.route), [p.route]), off = useMemo(() => offRoadLength(p.route), [p.route]);
  useEffect(() => { if (!n) setName(null); }, [n]);
  const store = async (as: string) => {
    if (!as.trim() || saving) return;
    setSaving(true);
    try { await p.save(as.trim()); setName(null); } catch (e) { toastError(e); } finally { setSaving(false); }
  };
  // Asked in the bar, not in a dialog: those don't show over a fullscreen map.
  const [leaving, setLeaving] = useState(false);
  const unsaved = p.dirty && n > 1;
  const leave = () => (unsaved ? setLeaving(true) : p.close());
  const hint = p.tool === 'draw' ? 'Draw along the way you want to go. Start and end on the route.'
    : p.tool === 'color' ? 'Tap the middle of a road. Do it once for each kind of road on this map.'
      : p.wantStart ? 'Tap where you start from.'
        : !n ? 'Tap the map or a place where you start.'
          : n === 1 ? 'Tap where you want to go.'
            : 'Tap to go on further. Drag the line to change the way, tap a point to remove it.';
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => { bar.current?.scrollIntoView({ block: 'nearest' }); }, []);
  return (
    <div ref={bar} className="route-bar" role="region" aria-label="Route planner">
      <div className="row wrap" style={{ gap: 6 }}>
        <div className="route-modes" role="group" aria-label="Travel by">
          <button className={`btn sm ${p.mode === 'drive' ? 'primary' : 'ghost'}`} aria-pressed={p.mode === 'drive'} onClick={() => p.setMode('drive')}><Car size={15} /> Drive</button>
          <button className={`btn sm ${p.mode === 'walk' ? 'primary' : 'ghost'}`} aria-pressed={p.mode === 'walk'} onClick={() => p.setMode('walk')}><Footprints size={15} /> Walk</button>
        </div>
        <button className="btn sm" disabled={!p.canUndo} onClick={p.undo}><Undo2 size={15} /> Undo</button>
        <button className={`btn sm ${p.tool === 'draw' ? 'primary' : ''}`} aria-pressed={p.tool === 'draw'} disabled={n < 2 || p.working} onClick={() => p.setTool(p.tool === 'draw' ? 'stop' : 'draw')} title="Draw part of the route by hand"><Pencil size={15} /> Draw</button>
        {p.teachable && <button className={`btn sm ${p.tool === 'color' ? 'primary' : ''}`} aria-pressed={p.tool === 'color'} onClick={() => p.setTool(p.tool === 'color' ? 'stop' : 'color')} title="Show Ready what roads look like on this map"><Pipette size={15} /> Road colour</button>}
        <button className="btn sm" disabled={n < 2 || p.working} onClick={() => (p.saved ? store(p.saved.name) : setName(name == null ? `Route ${rows.length + 1}` : null))}><Save size={15} /> {p.saved ? (p.dirty ? 'Save changes' : 'Saved') : 'Save'}</button>
        <button className="btn sm" disabled={n < 2 || p.working} onClick={() => saveGpx(p.saved?.name || name || 'Route', p.route)} title="For other navigation apps"><Download size={15} /> GPX</button>
        <button className="btn sm ghost" disabled={!n} onClick={p.clear}><Trash2 size={15} /> Clear</button>
        <span className="spacer" />
        <button className="btn sm ghost" onClick={leave} aria-label="Close the route planner"><X size={15} /></button>
      </div>
      {leaving && unsaved && <div className="row wrap" role="alertdialog" aria-label="Leave without saving?" style={{ gap: 6 }}>
        <span className="small">{p.saved ? 'Leave without saving your changes?' : 'Leave without saving this route?'}</span>
        <button className="btn sm primary" autoFocus onClick={p.close}>Leave</button>
        <button className="btn sm ghost" onClick={() => setLeaving(false)}>Keep planning</button>
      </div>}
      {name != null && <form className="row" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); store(name); }}>
        <input className="input grow" value={name} onChange={(e) => setName(e.target.value)} aria-label="Route name" autoFocus maxLength={120} />
        <button className="btn sm primary" disabled={!name.trim() || saving}>Save route</button>
      </form>}
      {p.colors.length > 0 && <div className="row wrap small" style={{ gap: 6 }}><span className="muted">Road colours:</span>{p.colors.map((c, i) => <button key={i} className="route-swatch" style={{ background: `rgb(${c.join(',')})` }} onClick={() => p.forget(i)} aria-label={`Forget road colour ${i + 1}`} title="Click to forget this colour" />)}</div>}
      <div className="row wrap small" style={{ gap: 10 }} aria-live="polite">
        {n > 1 && (p.working ? <b>Following the roads…</b> : <>
          <b className="num" data-testid="route-length">{distance(length, imperial)}</b>
          {p.mode === 'walk' && <span>about {walkTime(length)} on foot</span>}
          {off > 20 && <span style={{ color: 'var(--red)' }}>{distance(off, imperial)} not on a road it recognised (red)</span>}
        </>)}
        <span className="muted">{hint}</span>
        {!n && home && <button className="btn sm" onClick={() => p.add(home)}><Home size={14} /> From home</button>}
        {!n && me && <button className="btn sm" onClick={() => p.add(me)}><LocateFixed size={14} /> From my position</button>}
      </div>
      {p.problem && <div className="small" role="alert" style={{ color: 'var(--red)' }}>{p.problem}</div>}
      {n > 1 && <div className="tiny muted">Read from the roads drawn on the map. It can't know about one-way streets, closed roads, or roads that cross on a bridge without meeting: check it before you rely on it.</div>}
    </div>
  );
}

/** The saved routes. */
export function RoutesCard({ planner, canPlan, onShow }: { planner: Planner; canPlan: boolean; onShow: (p: Pos[]) => void }) {
  const rows = useRows('routes'), imperial = useSettings().units === 'imperial';
  const [edit, setEdit] = useState<any>(null);
  const openRow = (r: any) => { if (!canPlan) { toastError(new Error('This PDF has no positions. Pick another map to see the route on.')); return; } const x = planner.load(r); if (x) onShow(x.legs.flatMap((l) => l.line)); };
  return (
    <div className="card flush">
      <div className="card-head" style={{ padding: '16px 16px 4px' }}><h2>Routes</h2>{canPlan && !planner.open && <button className="btn sm" onClick={planner.start}><RouteIcon size={14} /> Plan a route</button>}</div>
      {!rows.length ? <p className="small muted" style={{ padding: '4px 16px 16px' }}>Plan a route on any of your maps, offline too, and save it here. Think of a second way out in case the first is blocked.</p> : (
        <div className="rows">{rows.map((r: any) => (
          <div key={r.id} className={`item-row ${planner.saved?.id === r.id ? 'active' : ''}`} role="button" tabIndex={0} style={{ cursor: 'pointer', ...(planner.saved?.id === r.id ? { background: 'var(--accent-soft)' } : {}) }}
            onClick={() => openRow(r)} onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); openRow(r); } }}>
            <div className="icon-tile" style={{ width: 34, height: 34 }}>{r.mode === 'walk' ? <Footprints size={16} /> : <Car size={16} />}</div>
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="title ellipsis"><InlineEdit value={r.name} onSave={(v) => updateRow('routes', r.id, { name: v }).then(() => planner.renamed(r.id, v)).catch(toastError)} /></div>
              <div className="meta">{r.distance_km != null && <span>{distance(r.distance_km * 1000, imperial)}</span>}{r.mode === 'walk' && r.distance_km != null && <span>{walkTime(r.distance_km * 1000)} on foot</span>}{r.notes && <span className="ellipsis">{r.notes}</span>}</div>
            </div>
            <button className="icon-btn" aria-label={`Edit ${r.name}`} title="Name and notes" onClick={(e) => { e.stopPropagation(); setEdit(r); }}><Pencil size={15} /></button>
            <button className="icon-btn" aria-label={`Delete ${r.name}`} onClick={(e) => { e.stopPropagation(); if (planner.saved?.id === r.id) planner.close(); deleteRow('routes', r.id).then(({ batch }) => toast(`Deleted ${r.name}`, { batch })).catch(toastError); }}><Trash2 size={15} /></button>
          </div>
        ))}</div>
      )}
      {edit && <RecordForm collection="routes" record={edit} fields={['name', 'notes']} onClose={() => setEdit(null)} onSaved={(r) => planner.renamed(r.id, r.name)} />}
    </div>
  );
}

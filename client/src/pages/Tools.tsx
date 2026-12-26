import { ReactNode, useEffect, useMemo, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Calculator, Droplets, ArrowLeftRight, Zap, Wheat, Radio, Compass, Sun, Thermometer, CloudRain, Car, BookOpen, LocateFixed, Plus, Sparkles, Printer, AlertTriangle, Pencil } from 'lucide-react';
import * as C from '../../../shared/calculators.mjs';
import { useSettings, useDashboard, useRows, saveSettings, useHa } from '../lib/store';
import { api, BASE } from '../lib/api';
import { PageHead, Seg, Switch, toast, toastError, Empty, Masonry } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { markRead, useReadAlerts } from '../lib/readAlerts';
import { officialKey } from '../../../shared/alertread.mjs';
import { fmtNum } from '../lib/format';
import { REFERENCE, refHtml } from '../lib/reference';
import { askAssistant, usePageContext } from '../App';

const TABS = [
  { k: 'water', label: 'Water', icon: Droplets },
  { k: 'convert', label: 'Converter', icon: ArrowLeftRight },
  { k: 'power', label: 'Power', icon: Zap },
  { k: 'ration', label: 'Rationing', icon: Wheat },
  { k: 'antenna', label: 'Antenna', icon: Radio },
  { k: 'coords', label: 'Coordinates', icon: Compass },
  { k: 'sun', label: 'Sun & moon', icon: Sun },
  { k: 'weather', label: 'Weather & alerts', icon: Thermometer },
  { k: 'rain', label: 'Rainwater', icon: CloudRain },
  { k: 'range', label: 'Bug-out range', icon: Car },
  { k: 'reference', label: 'Reference', icon: BookOpen },
] as const;

const r = (x: any, d = 2) => (typeof x === 'number' && Number.isFinite(x) ? fmtNum(x, d) : '—');

/** Number input that keeps what is typed and reports a number (or NaN while empty). */
function Num({ label, value, onChange, suffix, hint, step, id, min }: { label: ReactNode; value: number | string; onChange: (v: string) => void; suffix?: ReactNode; hint?: ReactNode; step?: string; id?: string; min?: number }) {
  const fid = id || `n-${String(label).replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <div className="field">
      <label htmlFor={fid}>{label}</label>
      <div className="row" style={{ gap: 6 }}>
        <input id={fid} className="input" type="number" inputMode="decimal" step={step || 'any'} min={min} value={value} onChange={(e) => onChange(e.target.value)} />
        {suffix && <span className="muted small" style={{ whiteSpace: 'nowrap' }}>{suffix}</span>}
      </div>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

function Out({ k, v, big }: { k: ReactNode; v: ReactNode; big?: boolean }) {
  return <div className="card tight" style={{ background: 'var(--surface-2)', boxShadow: 'none' }}><div className="tiny muted">{k}</div><div className={big ? 'num' : 'strong'} style={big ? { fontSize: 26, fontWeight: 700, fontFamily: 'var(--display)' } : undefined}>{v}</div></div>;
}

function safe<T>(fn: () => T): { v: T | null; e: string | null } {
  try { return { v: fn(), e: null }; } catch (x: any) { return { v: null, e: x.message }; }
}

function Err({ e }: { e: string | null }) { return e ? <div className="small" style={{ color: 'var(--muted)' }}>{e}</div> : null; }


// ---------------------------------------------------------------- water

function WaterTool() {
  const s = useSettings();
  const dash = useDashboard();
  const imp = s.units === 'imperial';
  const [amt, setAmt] = useState(imp ? '1' : '4');
  const [unit, setUnit] = useState(imp ? 'gal' : 'L');
  const [conc, setConc] = useState('6');
  const [cloudy, setCloudy] = useState(false);
  const [alt, setAlt] = useState('0');
  const liters = Number(amt) * (unit === 'gal' ? C.L_PER_GAL : 1);
  const w = safe(() => C.waterTreatment({ liters, concentration: Number(conc), cloudy }));
  const boil = C.boilTime({ altitude_m: imp ? Number(alt) * C.M_PER_FT : Number(alt) });
  const need = dash?.readiness?.needs?.water?.needL;
  return (
    <div className="split">
      <div className="card col" style={{ gap: 14 }}>
        <h2>Disinfect with bleach</h2>
        <div className="form-grid">
          <Num label="Amount of water" value={amt} onChange={setAmt} suffix={<Seg value={unit} onChange={setUnit} options={[{ value: 'L', label: 'L' }, { value: 'gal', label: 'gal' }]} />} />
          <div className="field">
            <label htmlFor="bleach">Bleach strength (on the label)</label>
            <select id="bleach" className="select" value={conc} onChange={(e) => setConc(e.target.value)}>
              {['5.25', '6', '8.25'].map((c) => <option key={c} value={c}>{c} % sodium hypochlorite</option>)}
            </select>
          </div>
        </div>
        <div className="row"><Switch on={cloudy} onChange={setCloudy} label="Cloudy or very cold water" /><span>Cloudy, colored or very cold water</span></div>
        {need ? <div className="chips"><button className="chip" onClick={() => { setUnit('L'); setAmt(String(Math.round(need))); }}>Your {dash.readiness.needs.days}-day water: {fmtNum(need, 0)} L</button><button className="chip" onClick={() => { setUnit('gal'); setAmt('55'); }}>55-gal drum</button></div> : null}
        <Err e={w.e} />
        {w.v && <>
          <div className="grid c3" style={{ gap: 10 }}>
            <Out big k="Drops" v={w.v.drops > 400 ? '—' : w.v.drops} />
            <Out big k="Milliliters" v={r(w.v.ml, 1)} />
            <Out big k={w.v.tablespoons >= 1 ? 'Tablespoons' : 'Teaspoons'} v={r(w.v.tablespoons >= 1 ? w.v.tablespoons : w.v.teaspoons, 2)} />
          </div>
          <ol className="small" style={{ paddingLeft: 18, margin: 0 }}>{w.v.steps.map((x: string) => <li key={x} style={{ marginBottom: 4 }}>{x}</li>)}</ol>
          <div className="small muted">{w.v.warnings.map((x: string) => <div key={x}>• {x}</div>)}</div>
        </>}
      </div>
      <div className="col" style={{ gap: 16 }}>
        <div className="card col" style={{ gap: 12 }}>
          <h2>Boil</h2>
          <Num label="Altitude" value={alt} onChange={setAlt} suffix={imp ? 'ft' : 'm'} />
          <Out big k="Rolling boil for" v={`${boil.minutes} minute${boil.minutes > 1 ? 's' : ''}`} />
          <p className="small muted">{boil.note}</p>
        </div>
        <div className="card small muted">Boiling kills germs but does not remove chemicals. Filters remove bacteria and parasites; most do not stop viruses unless the label says so. Water you store from the tap needs no treatment if the containers are clean: replace it every 6 months.</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- converter

function ConvertTool() {
  const s = useSettings();
  const [cat, setCat] = useState<keyof typeof C.UNITS>('length');
  const units = Object.keys(C.UNITS[cat].units);
  const [from, setFrom] = useState(units[0]);
  const [val, setVal] = useState('1');
  useEffect(() => { setFrom(Object.keys(C.UNITS[cat].units)[cat === 'temperature' && s.units === 'imperial' ? 1 : 0]); }, [cat]);
  const res = safe(() => C.convertAll({ category: cat, value: Number(val), from }));
  return (
    <div className="card col" style={{ gap: 14 }}>
      <div className="chips">{Object.entries(C.UNITS).map(([k, c]: any) => <button key={k} className={`chip ${cat === k ? 'on' : ''}`} onClick={() => setCat(k)}>{c.label}</button>)}</div>
      <div className="form-grid">
        <Num label="Value" value={val} onChange={setVal} />
        <div className="field"><label htmlFor="cv-from">From</label>
          <select id="cv-from" className="select" value={from} onChange={(e) => setFrom(e.target.value)}>{units.map((u) => <option key={u}>{u}</option>)}</select></div>
      </div>
      <Err e={Number.isFinite(Number(val)) && val !== '' ? res.e : null} />
      {res.v && val !== '' && <div className="grid auto-sm" style={{ gap: 10 }}>{res.v.filter((x: any) => x.unit !== from).map((x: any) => <Out key={x.unit} k={x.unit} v={r(x.value, Math.abs(x.value) < 1 ? 5 : 3)} />)}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- power

function PowerTool() {
  const s = useSettings();
  const stations = useRows('power_stations');
  const loads = useRows('power_loads');
  const imp = s.units === 'imperial';
  const totalWh = stations.reduce((t: number, x: any) => t + (x.capacity_wh || 0) * (x.quantity || 1), 0);
  const [v, setV] = useState('12'); const [wh, setWh] = useState(totalWh ? String(totalWh) : '1000'); const [ah, setAh] = useState('100');
  const [load, setLoad] = useState('60'); const [usable, setUsable] = useState('85');
  const [run, setRun] = useState(String(loads.filter((l: any) => l.source !== 'generator').reduce((t: number, l: any) => t + (l.watts || 0) * (l.quantity || 1), 0) || 500)); const [surge, setSurge] = useState('1200');
  const [sun, setSun] = useState(String(s.solar_sun_hours ?? 4)); const [share, setShare] = useState('100');
  const [dv, setDv] = useState('12'); const [amps, setAmps] = useState('20'); const [len, setLen] = useState(imp ? '15' : '5'); const [awg, setAwg] = useState('10');
  const e1 = safe(() => C.energy({ volts: Number(v), ah: Number(ah) }));
  const rt = safe(() => C.runtime({ wh: Number(wh), load_w: Number(load), usable_pct: Number(usable) }));
  const inv = safe(() => C.inverterSize({ running_w: Number(run), surge_w: Number(surge) }));
  const sol = safe(() => C.solarSizing({ capacity_wh: Number(wh), sun_hours: Number(sun), share_pct: Number(share) }));
  const vd = safe(() => C.voltageDrop({ volts: Number(dv), amps: Number(amps), length_m: Number(len) * (imp ? C.M_PER_FT : 1), awg }));
  return (
    <Masonry className="c2">
      <div className="card col" style={{ gap: 12 }}>
        <h2>Battery runtime</h2>
        <div className="form-grid">
          <Num label="Battery capacity" value={wh} onChange={setWh} suffix="Wh" hint={totalWh ? `Your power stations: ${fmtNum(totalWh, 0)} Wh` : undefined} />
          <Num label="Load" value={load} onChange={setLoad} suffix="W" />
          <Num label="Usable" value={usable} onChange={setUsable} suffix="%" hint="≈85 % from an inverter, 50 % for lead-acid" />
        </div>
        <Err e={rt.e} />
        {rt.v && <div className="grid c2" style={{ gap: 10 }}><Out big k="Hours" v={r(rt.v.hours, 1)} /><Out big k="Days (24 h)" v={r(rt.v.days_at_24h, 1)} /></div>}
        <h3 className="mt-8">Amp-hours ↔ watt-hours</h3>
        <div className="form-grid"><Num label="Amp-hours" value={ah} onChange={setAh} suffix="Ah" /><Num label="Voltage" value={v} onChange={setV} suffix="V" /></div>
        {e1.v && <Out k={`${ah} Ah at ${v} V`} v={`${r(e1.v.wh, 0)} Wh`} />}
      </div>
      <div className="card col" style={{ gap: 12 }}>
        <h2>Solar panels to refill it</h2>
        <div className="form-grid">
          <Num label="Peak sun hours" value={sun} onChange={setSun} suffix="h/day" />
          <Num label="Refill per day" value={share} onChange={setShare} suffix="% of capacity" />
        </div>
        <Err e={sol.e} />
        {sol.v && <div className="grid c2" style={{ gap: 10 }}><Out big k="Panels needed" v={`${sol.v.panel_w} W`} /><Out k="Each 100 W panel gives" v={`≈ ${sol.v.per_100w_panel_wh} Wh/day`} /></div>}
        <p className="tiny muted">Real output is about 75 % of the panel rating (heat, angle, dust, charging losses). Check the station's maximum solar input.</p>
        <h3 className="mt-8">Inverter size</h3>
        <div className="form-grid"><Num label="Running at once" value={run} onChange={setRun} suffix="W" /><Num label="Biggest start-up surge" value={surge} onChange={setSurge} suffix="W" /></div>
        {inv.v && <div className="grid c2" style={{ gap: 10 }}><Out k="Continuous rating" v={`≥ ${inv.v.continuous_w} W`} /><Out k="Surge rating" v={`≥ ${inv.v.peak_w} W`} /></div>}
      </div>
      <div className="card col" style={{ gap: 12, gridColumn: '1 / -1' }}>
        <h2>DC wire size (voltage drop)</h2>
        <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))' }}>
          <Num label="System voltage" value={dv} onChange={setDv} suffix="V" />
          <Num label="Current" value={amps} onChange={setAmps} suffix="A" />
          <Num label="Length, one way" value={len} onChange={setLen} suffix={imp ? 'ft' : 'm'} />
          <div className="field"><label htmlFor="awg">Wire</label><select id="awg" className="select" value={awg} onChange={(e) => setAwg(e.target.value)}>{C.AWG.map((g) => <option key={g} value={g}>{g} AWG ({r(C.awgToMm2(g), 1)} mm²)</option>)}</select></div>
        </div>
        <Err e={vd.e} />
        {vd.v && <div className="grid c4" style={{ gap: 10 }}>
          <Out k="Voltage drop" v={<span style={{ color: vd.v.drop_pct > 3 ? 'var(--red)' : 'var(--green)' }}>{r(vd.v.drop_v, 2)} V ({r(vd.v.drop_pct, 1)} %)</span>} />
          <Out k="At the load" v={`${r(vd.v.volts_at_load, 2)} V`} />
          <Out k="Lost as heat" v={`${r(vd.v.loss_w, 1)} W`} />
          <Out k="Thinnest wire for ≤3 %" v={vd.v.recommended_awg ? `${vd.v.recommended_awg} AWG (${vd.v.recommended_mm2} mm²)` : 'none'} />
        </div>}
        {vd.v && <p className="tiny muted">{vd.v.note}</p>}
      </div>
    </Masonry>
  );
}

// ---------------------------------------------------------------- rationing

function RationTool() {
  const s = useSettings();
  const dash = useDashboard();
  const n = dash?.readiness?.needs;
  const [pct, setPct] = useState(75);
  if (!n || !n.household.members) return <Empty icon="🍲" title="Add your household first" text="Rationing works from your household's daily needs and the food and water in Supplies." action={<Link className="btn" to="/household">Household</Link>} />;
  const res = C.ration({ have_kcal: n.food.haveKcal, kcal_per_day: n.food.perDayKcal, ration_pct: pct, have_water_l: n.water.haveL, water_l_per_day: n.water.perDayL, people: n.household.people || 1 });
  const imp = s.units === 'imperial';
  return (
    <div className="split">
      <div className="card col" style={{ gap: 14 }}>
        <h2>If you ration food</h2>
        <div className="field">
          <label htmlFor="ration">Eat {pct} % of normal ({fmtNum(res.kcal_per_day, 0)} kcal/day for the household, ≈ {fmtNum(res.kcal_per_day / Math.max(1, n.household.people + n.household.pets * 0.3), 0)} per person)</label>
          <input id="ration" type="range" min={50} max={100} step={5} value={pct} onChange={(e) => setPct(Number(e.target.value))} />
        </div>
        <div className="grid c3" style={{ gap: 10 }}>
          <Out big k="Food lasts" v={`${r(res.food_days, 1)} days`} />
          <Out big k="Extra days" v={`+${r(res.extra_food_days, 1)}`} />
          <Out big k="Water lasts" v={`${r(res.water_days, 1)} days`} />
        </div>
        <p className="small muted">From {fmtNum(n.food.haveKcal, 0)} kcal of food and {imp ? `${fmtNum(n.water.haveL / C.L_PER_GAL, 0)} gal` : `${fmtNum(n.water.haveL, 0)} L`} of water in Supplies{n.food.uncountedItems ? `; ${n.food.uncountedItems} food items have no calories yet and are not counted` : ''}.</p>
        {res.warnings.map((w: string) => <div key={w} className="small row" style={{ gap: 8, alignItems: 'flex-start' }}><AlertTriangle size={15} color="var(--accent)" style={{ flexShrink: 0, marginTop: 2 }} />{w}</div>)}
        <div className="small row" style={{ gap: 8, alignItems: 'flex-start' }}><Droplets size={15} color="var(--blue)" style={{ flexShrink: 0, marginTop: 2 }} />Water is not rationed here: drink what you need. Children, pregnant or nursing women, the sick and anyone working hard should not have food cut.</div>
      </div>
      <div className="card small col" style={{ gap: 8 }}>
        <h3>Stretching supplies</h3>
        <div>• Eat perishables first (fridge, then freezer), then pantry.</div>
        <div>• Cut activity rather than calories when you can: rest in the heat of the day.</div>
        <div>• Salty food makes you thirsty: if water is short, eat less of it.</div>
        <div>• Keep a written log of what you eat and drink each day.</div>
        <button className="btn mt-8" onClick={() => askAssistant(`Help me plan rationing at ${pct}% for my household: a simple daily menu from what is in my supplies, eating perishables first.`)}><Sparkles size={15} /> Plan a ration menu</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- antenna

const PRESETS: [string, number][] = [
  ['GMRS 462.6', 462.6], ['2 m 146.52', 146.52], ['70 cm 446.0', 446], ['MURS 151.9', 151.88], ['NOAA 162.475 (rx)', 162.475],
  ['CB 27.185', 27.185], ['10 m 28.4', 28.4], ['20 m 14.2', 14.2], ['40 m 7.2', 7.2], ['FM radio 98 (rx)', 98],
];

function AntennaDiagram({ type }: { type: string }) {
  const st = { stroke: 'var(--accent)', strokeWidth: 4, strokeLinecap: 'round' as const, fill: 'none' };
  const lab = { fontSize: 13, fill: 'var(--text-2)', fontFamily: 'var(--font)' };
  const dim = { stroke: 'var(--muted)', strokeWidth: 1, strokeDasharray: '3 3' };
  if (type === 'dipole') return (
    <svg viewBox="0 0 360 120" width="100%" style={{ maxWidth: 420 }} role="img" aria-label="Dipole diagram">
      <line x1="20" y1="40" x2="172" y2="40" {...st} /><line x1="188" y1="40" x2="340" y2="40" {...st} />
      <rect x="172" y="32" width="16" height="16" rx="3" fill="var(--surface-3)" stroke="var(--text-2)" />
      <line x1="180" y1="48" x2="180" y2="110" stroke="var(--text-2)" strokeWidth="3" />
      <text x="96" y="25" textAnchor="middle" {...lab}>leg</text><text x="264" y="25" textAnchor="middle" {...lab}>leg</text>
      <line x1="20" y1="62" x2="340" y2="62" {...dim} /><text x="96" y="78" textAnchor="middle" {...lab}>total length</text>
      <text x="188" y="104" {...lab}>coax to radio</text>
    </svg>
  );
  if (type === 'ground_plane') return (
    <svg viewBox="0 0 300 200" width="100%" style={{ maxWidth: 340 }} role="img" aria-label="Ground plane diagram">
      <line x1="150" y1="20" x2="150" y2="110" {...st} />
      <line x1="150" y1="115" x2="60" y2="165" {...st} /><line x1="150" y1="115" x2="240" y2="165" {...st} /><line x1="150" y1="115" x2="120" y2="175" {...st} opacity=".6" /><line x1="150" y1="115" x2="180" y2="175" {...st} opacity=".6" />
      <rect x="142" y="108" width="16" height="12" rx="2" fill="var(--surface-3)" stroke="var(--text-2)" />
      <line x1="150" y1="120" x2="150" y2="195" stroke="var(--text-2)" strokeWidth="3" />
      <text x="160" y="60" {...lab}>vertical</text><text x="20" y="150" {...lab}>radials, 45° down</text><text x="160" y="192" {...lab}>coax</text>
    </svg>
  );
  if (type === 'j_pole') return (
    <svg viewBox="0 0 220 260" width="100%" style={{ maxWidth: 240 }} role="img" aria-label="J-pole diagram">
      <line x1="80" y1="15" x2="80" y2="230" {...st} /><line x1="120" y1="150" x2="120" y2="230" {...st} /><line x1="80" y1="230" x2="120" y2="230" {...st} />
      <circle cx="80" cy="205" r="4" fill="var(--text)" /><circle cx="120" cy="205" r="4" fill="var(--text)" />
      <path d="M80 205 C 60 215, 70 250, 100 255 M120 205 C 140 215, 130 250, 100 255" stroke="var(--text-2)" strokeWidth="2" fill="none" />
      <text x="88" y="80" {...lab}>radiator</text><text x="128" y="185" {...lab}>stub</text><text x="128" y="210" {...lab}>feed</text>
      <text x="10" y="120" {...lab} transform="rotate(-90 20 120)">long element</text>
    </svg>
  );
  return (
    <svg viewBox="0 0 360 110" width="100%" style={{ maxWidth: 420 }} role="img" aria-label="End-fed antenna diagram">
      <rect x="20" y="70" width="36" height="24" rx="4" fill="var(--surface-3)" stroke="var(--text-2)" /><text x="24" y="86" fontSize="11" fill="var(--text-2)">49:1</text>
      <line x1="56" y1="76" x2="340" y2="20" {...st} /><text x="190" y="38" {...lab}>radiating wire</text>
      <line x1="38" y1="94" x2="38" y2="108" stroke="var(--text-2)" strokeWidth="3" /><text x="50" y="106" {...lab}>coax</text>
    </svg>
  );
}

function AntennaTool() {
  const s = useSettings();
  const [mhz, setMhz] = useState('146.52');
  const [type, setType] = useState<string>('dipole');
  const [k, setK] = useState('0.95');
  const [vf, setVf] = useState('0.95');
  const [metric, setMetric] = useState(s.units !== 'imperial');
  const a = safe(() => C.antenna({ mhz: Number(mhz), type, k: Number(k), vf: Number(vf) }));
  const len = (p: any) => (metric ? (p.m >= 1 ? `${r(p.m, 3)} m` : `${r(p.cm, 1)} cm`) : p.ft >= 2 ? `${Math.floor(p.ft)} ft ${r((p.ft % 1) * 12, 1)} in (${r(p.in, 1)} in)` : `${r(p.in, 2)} in`);
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="card col" style={{ gap: 14 }}>
        <div className="form-grid">
          <Num label="Frequency" value={mhz} onChange={setMhz} suffix="MHz" hint="Use the middle of the band or the channel you use most" />
          <div className="field"><label>Antenna</label>
            <select className="select" value={type} onChange={(e) => setType(e.target.value)}>{Object.entries(C.ANTENNA_TYPES).map(([k2, l]) => <option key={k2} value={k2}>{l as string}</option>)}</select></div>
        </div>
        <div className="chips">{PRESETS.map(([l, f]) => <button key={l} className={`chip ${Number(mhz) === f ? 'on' : ''}`} onClick={() => setMhz(String(f))}>{l}</button>)}</div>
        <div className="form-grid">
          <Num label="End-effect factor (k)" value={k} onChange={setK} hint="0.95 for thin wire, 0.96–0.97 for tubing" />
          {type === 'j_pole' ? <Num label="Stub velocity factor" value={vf} onChange={setVf} hint="0.95 copper pipe · 0.82 for 300 Ω twin-lead · 0.91 window line" /> : <div className="field"><label>Units</label><Seg value={metric ? 'm' : 'ft'} onChange={(x) => setMetric(x === 'm')} options={[{ value: 'm', label: 'Metric' }, { value: 'ft', label: 'Feet & inches' }]} /></div>}
        </div>
        {type === 'j_pole' && <Seg value={metric ? 'm' : 'ft'} onChange={(x) => setMetric(x === 'm')} options={[{ value: 'm', label: 'Metric' }, { value: 'ft', label: 'Feet & inches' }]} />}
      </div>
      <Err e={a.e} />
      {a.v && <div className="split">
        <div className="card col" style={{ gap: 12 }}>
          <div className="row wrap"><h2 className="grow">{a.v.label}</h2><span className="badge">λ = {metric ? `${r(a.v.wavelength_m, 3)} m` : `${r(a.v.wavelength_m / C.M_PER_FT, 2)} ft`}</span></div>
          <AntennaDiagram type={type} />
          <div className="table-wrap"><table className="table"><tbody>
            {a.v.parts.map((p: any) => <tr key={p.name}><td><div className="strong">{p.name}</div>{p.note && <div className="tiny muted">{p.note}</div>}</td><td className="right num strong" style={{ whiteSpace: 'nowrap' }}>{len(p)}</td></tr>)}
          </tbody></table></div>
          <p className="small" style={{ color: 'var(--accent)' }}>Cut each piece about {a.v.trim_margin_pct} % longer than shown, then trim while measuring SWR.</p>
          {a.v.notes.map((x: string) => <p key={x} className="small muted">{x}</p>)}
        </div>
        <div className="col" style={{ gap: 16 }}>
          <div className="card col" style={{ gap: 8 }}>
            <h2>How to build it</h2>
            <ol className="small" style={{ paddingLeft: 18, margin: 0 }}>{a.v.steps.map((x: string) => <li key={x} style={{ marginBottom: 6 }}>{x}</li>)}</ol>
          </div>
          <div className="card col" style={{ gap: 6, borderColor: 'var(--yellow)' }}>
            <h3><AlertTriangle size={15} style={{ verticalAlign: -2 }} color="var(--yellow)" /> Safety and licensing</h3>
            {a.v.safety.map((x: string) => <div key={x} className="small">• {x}</div>)}
          </div>
        </div>
      </div>}
    </div>
  );
}

// ---------------------------------------------------------------- coordinates

function useGps() {
  const [busy, setBusy] = useState(false);
  const get = () => new Promise<{ lat: number; lon: number; acc: number }>((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('This browser has no location access'));
    if (!window.isSecureContext) return reject(new Error('Location needs a secure connection (https or localhost). Open Ready over https, e.g. through Home Assistant with SSL.'));
    setBusy(true);
    navigator.geolocation.getCurrentPosition((p) => { setBusy(false); resolve({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }); },
      (e) => { setBusy(false); reject(new Error(e.code === 1 ? (BASE ? 'Location was refused. The Home Assistant app does not share GPS with Ready: open Home Assistant in your browser for this.' : 'Location was refused. Allow it for this site in your browser and phone settings.') : 'Could not get a position (try outdoors)')); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
  });
  return { get, busy };
}
export { useGps };

function CoordsTool() {
  const s = useSettings();
  const points = useRows('meeting_points');
  const wps = useRows('waypoints');
  const gps = useGps();
  const [mode, setMode] = useState<'latlon' | 'mgrs' | 'utm'>('latlon');
  const [text, setText] = useState(s.home_lat != null ? `${s.home_lat}, ${s.home_lon}` : '');
  const [mgrs, setMgrs] = useState('');
  const [utm, setUtm] = useState({ zone: '', hem: 'N', e: '', n: '' });
  const [bearing, setBearing] = useState('90');
  const [decl, setDecl] = useState(s.magnetic_declination != null ? String(s.magnetic_declination) : '');
  const pos = useMemo(() => {
    if (mode === 'latlon') return safe(() => C.parseLatLon(text));
    if (mode === 'mgrs') return safe(() => C.fromMgrs({ mgrs }));
    return safe(() => C.fromUtm({ zone: Number(utm.zone), hemisphere: utm.hem, easting: Number(utm.e), northing: Number(utm.n) }));
  }, [mode, text, mgrs, utm]);
  const p = pos.v;
  const u = p ? safe(() => C.toUtm(p)).v : null;
  const m = p ? safe(() => C.toMgrs(p)).v : null;
  const dms = (v: number, pos: string, neg: string) => { const a = Math.abs(v); const d = Math.floor(a); const mm = (a - d) * 60; return `${d}° ${Math.floor(mm)}′ ${fmtNum((mm % 1) * 60, 1)}″ ${v >= 0 ? pos : neg}`; };
  const targets = [...(s.home_lat != null ? [{ name: 'Home', lat: s.home_lat, lon: s.home_lon }] : []), ...points.filter((x: any) => x.lat != null), ...wps];
  const mb = decl !== '' ? safe(() => C.magneticBearing({ bearing: Number(bearing), declination: Number(decl), from: 'true' })).v : null;
  const imp = s.units === 'imperial';
  return (
    <div className="split">
      <div className="card col" style={{ gap: 14 }}>
        <div className="row wrap"><Seg value={mode} onChange={(v) => setMode(v as any)} options={[{ value: 'latlon', label: 'Lat / long' }, { value: 'mgrs', label: 'MGRS' }, { value: 'utm', label: 'UTM' }]} />
          <span className="spacer" />
          <button className="btn sm" disabled={gps.busy} onClick={() => gps.get().then((g) => { setMode('latlon'); setText(`${g.lat.toFixed(6)}, ${g.lon.toFixed(6)}`); toast(`Position found (±${Math.round(g.acc)} m)`); }).catch(toastError)}><LocateFixed size={14} /> {gps.busy ? 'Locating…' : 'My position'}</button>
        </div>
        {mode === 'latlon' && <div className="field"><label htmlFor="ll">Latitude, longitude</label><input id="ll" className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="45.5017, -73.5673 or 45°30′N 73°34′W" /></div>}
        {mode === 'mgrs' && <div className="field"><label htmlFor="mg">MGRS / USNG</label><input id="mg" className="input" value={mgrs} onChange={(e) => setMgrs(e.target.value)} placeholder="18T XR 11541 39852" /></div>}
        {mode === 'utm' && <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))' }}>
          <Num label="Zone" value={utm.zone} onChange={(z) => setUtm({ ...utm, zone: z })} />
          <div className="field"><label>Hemisphere</label><Seg value={utm.hem} onChange={(h) => setUtm({ ...utm, hem: h })} options={[{ value: 'N', label: 'N' }, { value: 'S', label: 'S' }]} /></div>
          <Num label="Easting" value={utm.e} onChange={(e) => setUtm({ ...utm, e })} suffix="m" />
          <Num label="Northing" value={utm.n} onChange={(n) => setUtm({ ...utm, n })} suffix="m" />
        </div>}
        {pos.e && (text || mgrs || utm.zone) ? <Err e={pos.e} /> : null}
        {p && <div className="grid c2" style={{ gap: 10 }}>
          <Out k="Decimal degrees" v={`${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`} />
          <Out k="Degrees, minutes, seconds" v={`${dms(p.lat, 'N', 'S')} ${dms(p.lon, 'E', 'W')}`} />
          <Out k="MGRS" v={m?.mgrs || '—'} />
          <Out k="UTM (WGS 84)" v={u ? `${u.zone}${u.band} ${u.easting} E ${u.northing} N` : '—'} />
        </div>}
        {p && <div className="row wrap">
          <button className="btn sm" onClick={() => saveSettings({ home_lat: p.lat, home_lon: p.lon }).then(({ batch }) => toast('Home location saved', { batch })).catch(toastError)}>Set as home</button>
          <Link className="btn sm ghost" to={`/maps?lat=${p.lat}&lon=${p.lon}`}>Show on map</Link>
        </div>}
        {p && targets.length > 0 && <>
          <h3 className="mt-8">Distance and bearing from here</h3>
          <div className="table-wrap"><table className="table"><tbody>
            {targets.map((t: any) => { const d = C.distanceBearing({ lat1: p.lat, lon1: p.lon, lat2: t.lat, lon2: t.lon }); return <tr key={`${t.name}${t.id || ''}`}><td>{t.name}</td><td className="right num">{imp ? `${r(d.miles, 2)} mi` : `${r(d.km, 2)} km`}</td><td className="right num">{d.bearing_true}° true{s.magnetic_declination != null ? ` · ${C.magneticBearing({ bearing: d.bearing_true, declination: s.magnetic_declination }).result}° mag` : ''}</td></tr>; })}
          </tbody></table></div>
          <p className="tiny muted">Straight-line distances; roads are usually 20–40 % longer.</p>
        </>}
      </div>
      <div className="card col" style={{ gap: 12 }}>
        <h2>Compass and map bearings</h2>
        <p className="small muted">Maps use true north; a compass points to magnetic north. Your declination is printed on topographic maps (or look it up on NOAA's magnetic field calculator while you have internet). East is positive, west negative.</p>
        <div className="form-grid">
          <Num label="Declination" value={decl} onChange={setDecl} suffix="° (W = −)" />
          <Num label="True bearing (from the map)" value={bearing} onChange={setBearing} suffix="°" />
        </div>
        {mb && <Out big k="Set your compass to" v={`${mb.result}° magnetic`} />}
        {decl !== '' && Number(decl) !== s.magnetic_declination && <button className="btn sm" onClick={() => saveSettings({ magnetic_declination: Number(decl) }).then(({ batch }) => toast('Declination saved', { batch })).catch(toastError)}>Save as my declination</button>}
        <p className="tiny muted">Declination changes slowly (a few tenths of a degree a year): check it every few years.</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- sun & moon

const localTime = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—');

function SunTool() {
  const s = useSettings();
  const gps = useGps();
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [here, setHere] = useState<{ lat: number; lon: number } | null>(s.home_lat != null ? { lat: s.home_lat, lon: s.home_lon } : null);
  const sun = here ? safe(() => C.sunTimes({ ...here, date })).v : null;
  const moon = C.moonPhase({ date });
  const week = here ? Array.from({ length: 7 }, (_, i) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + i); const ds = d.toISOString().slice(0, 10); return { ds, sun: C.sunTimes({ ...here, date: ds }), moon: C.moonPhase({ date: ds }) }; }) : [];
  return (
    <div className="split">
      <div className="card col" style={{ gap: 14 }}>
        <div className="row wrap" style={{ gap: 10 }}>
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ maxWidth: 180 }} aria-label="Date" />
          <span className="small muted grow">{here ? `${here.lat.toFixed(3)}, ${here.lon.toFixed(3)}` : 'No location yet'}</span>
          <button className="btn sm" disabled={gps.busy} onClick={() => gps.get().then(setHere).catch(toastError)}><LocateFixed size={14} /> Here</button>
        </div>
        {!here && <p className="small muted">Set your home location (Coordinates tab or Settings) or use your position.</p>}
        {sun && <div className="grid c3" style={{ gap: 10 }}>
          <Out k="First light (civil dawn)" v={localTime(sun.civil_dawn)} />
          <Out big k="Sunrise" v={localTime(sun.sunrise)} />
          <Out k="Solar noon" v={localTime(sun.solar_noon)} />
          <Out big k="Sunset" v={localTime(sun.sunset)} />
          <Out k="Last light (civil dusk)" v={localTime(sun.civil_dusk)} />
          <Out k="Daylight" v={sun.polar ? (sun.polar === 'up' ? 'Sun up all day' : 'Sun down all day') : `${Math.floor(sun.daylight_hours)} h ${Math.round((sun.daylight_hours % 1) * 60)} min`} />
        </div>}
        {week.length > 0 && <div className="table-wrap"><table className="table"><thead><tr><th>Day</th><th>Sunrise</th><th>Sunset</th><th>Moon</th></tr></thead><tbody>
          {week.map((w) => <tr key={w.ds}><td>{new Date(`${w.ds}T12:00:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}</td><td className="num">{localTime(w.sun.sunrise)}</td><td className="num">{localTime(w.sun.sunset)}</td><td>{w.moon.illumination_pct} %</td></tr>)}
        </tbody></table></div>}
        <p className="tiny muted">Times are for flat ground in your device's time zone, accurate to a minute or two.</p>
      </div>
      <div className="card col" style={{ gap: 12 }}>
        <h2>Moon</h2>
        <div className="row" style={{ gap: 14 }}>
          <MoonIcon age={moon.age_days} />
          <div><div className="strong" style={{ fontSize: 18 }}>{moon.phase}</div><div className="small muted">{moon.illumination_pct} % lit · day {moon.age_days} of 29.5</div></div>
        </div>
        <Out k="Next full moon" v={`in ${r(moon.days_to_full, 1)} days`} />
        <Out k="Next new moon" v={`in ${r(moon.days_to_new, 1)} days`} />
        <p className="small muted">A full moon gives enough light to move without a torch in the open; a new moon is darkest. Plan night travel and watches with it.</p>
      </div>
    </div>
  );
}

function MoonIcon({ age }: { age: number }) {
  const f = age / 29.530588853;
  const lit = (1 - Math.cos(2 * Math.PI * f)) / 2;
  const rx = Math.abs(1 - 2 * lit) * 30;
  const waxing = f < 0.5;
  return (
    <svg width="64" height="64" viewBox="-32 -32 64 64" aria-hidden="true">
      <circle r="30" fill="var(--surface-3)" stroke="var(--border-strong)" />
      <path d={`M0 -30 A30 30 0 0 ${waxing ? 1 : 0} 0 30 A${rx} 30 0 0 ${(lit > 0.5) === waxing ? 0 : 1} 0 -30`} fill="var(--yellow)" />
    </svg>
  );
}

// ---------------------------------------------------------------- weather

function WeatherTool() {
  const s = useSettings();
  const imp = s.units === 'imperial';
  const [t, setT] = useState(imp ? '95' : '35'); const [rh, setRh] = useState('60');
  const [tc, setTc] = useState(imp ? '5' : '-15'); const [w, setW] = useState(imp ? '20' : '30');
  const toC = (v: string) => (imp ? ((Number(v) - 32) * 5) / 9 : Number(v));
  const hi = safe(() => C.heatIndex({ temp_c: toC(t), humidity: Number(rh) })).v;
  const wc = safe(() => C.windChill({ temp_c: toC(tc), wind_kmh: Number(w) * (imp ? 1.609344 : 1) })).v;
  const tone: Record<string, string> = { low: 'var(--green)', caution: 'var(--yellow)', 'extreme caution': 'var(--accent)', danger: 'var(--red)', 'extreme danger': 'var(--red)' };
  return (
    <div className="col" style={{ gap: 16 }}>
    <OfficialAlerts />
    <Masonry className="c2">
      <div className="card col" style={{ gap: 12 }}>
        <h2>Heat index (feels like)</h2>
        <div className="form-grid"><Num label="Air temperature" value={t} onChange={setT} suffix={imp ? '°F' : '°C'} /><Num label="Relative humidity" value={rh} onChange={setRh} suffix="%" /></div>
        {hi && <><Out big k="Feels like" v={<span style={{ color: tone[hi.level] }}>{imp ? `${r(hi.heat_index_f, 0)} °F` : `${r(hi.heat_index_c, 0)} °C`}</span>} />
          <div className="small"><b style={{ color: tone[hi.level], textTransform: 'capitalize' }}>{hi.level}.</b> {hi.advice}</div></>}
        <p className="tiny muted">In full sun it can feel up to 8 °C (15 °F) hotter. See Reference → heat illness.</p>
      </div>
      <div className="card col" style={{ gap: 12 }}>
        <h2>Wind chill</h2>
        <div className="form-grid"><Num label="Air temperature" value={tc} onChange={setTc} suffix={imp ? '°F' : '°C'} /><Num label="Wind speed" value={w} onChange={setW} suffix={imp ? 'mph' : 'km/h'} /></div>
        {wc && <><Out big k="Feels like" v={<span style={{ color: wc.frostbite_minutes ? 'var(--blue)' : undefined }}>{imp ? `${r(wc.wind_chill_f, 0)} °F` : `${r(wc.wind_chill_c, 0)} °C`}</span>} />
          <div className="small">{wc.advice}</div></>}
      </div>
    </Masonry>
    </div>
  );
}

function OfficialAlerts() {
  const s = useSettings();
  const ha = useHa();
  const dash = useDashboard();
  const [st, setSt] = useState<any>(null);
  const [open, setOpen] = useState<string | null>(null);
  const readKeys = useReadAlerts();
  useEffect(() => { api('/official-alerts').then(setSt).catch(() => {}); }, [dash]);
  const baros = (ha?.links || []).filter((l: any) => l.kind === 'pressure');
  const on = s.official_alerts && s.official_alerts !== 'off';
  const when = (iso?: string) => (iso ? new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  return (
    <div className="card col" style={{ gap: 12 }}>
      <div className="row wrap"><h2 className="grow"><AlertTriangle size={18} style={{ verticalAlign: -3 }} /> Official alerts</h2>
        {on && st?.at && <span className="tiny muted">{st.sources?.[st.source]} · checked {new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>}</div>
      {!on && <p className="small muted">Turn on alerts from the National Weather Service (US) or Environment Canada for your home location in <Link to="/settings#alerts" style={{ color: 'var(--accent)' }}>Settings</Link>. They then show here and on the dashboard.</p>}
      {on && st?.error && <p className="small" style={{ color: 'var(--yellow)' }}>{st.error}</p>}
      {on && st && !st.error && st.items.length === 0 && <p className="small muted">No alerts for your home location right now.</p>}
      {on && [...(st?.items || [])].map((a: any) => ({ ...a, read: readKeys.includes(officialKey(a)) })).sort((a, b) => Number(a.read) - Number(b.read)).map((a: any) => (
        <div key={a.id} className="card tight col" style={{ gap: 6, boxShadow: 'none', background: 'var(--surface-2)', opacity: a.read ? 0.7 : undefined, borderColor: a.read ? undefined : a.level === 'danger' ? 'var(--red)' : a.level === 'warn' ? 'var(--yellow)' : undefined, cursor: 'pointer' }} onClick={() => setOpen(open === a.id ? null : a.id)}>
          <div className="row wrap"><b className="grow" style={{ textTransform: 'capitalize' }}>{a.event}</b>{a.ends && <span className="tiny muted">until {when(a.ends)}</span>}</div>
          {a.area && <div className="tiny muted">{a.area}</div>}
          {open === a.id ? <div className="small" style={{ whiteSpace: 'pre-wrap' }}>{a.text || a.headline}<div className="tiny muted mt-8">Source: {a.url}</div></div> : <div className="tiny muted">Tap for details</div>}
          <div><button type="button" className="btn ghost sm" onClick={(e) => { e.stopPropagation(); markRead(officialKey(a), !a.read); }}>{a.read ? 'Mark as unread' : 'Mark as read'}</button></div>
        </div>
      ))}
      {baros.length > 0 && <div className="col" style={{ gap: 4 }}>
        <h3>Barometer</h3>
        {baros.map((l: any) => { const tr = l.reading?.trend; return (
          <div key={l.id} className="small">{l.label || l.reading?.name || l.entity_id}: <b>{l.reading?.value != null ? `${Math.round(l.reading.value * 10) / 10} ${l.reading.unit || ''}` : '—'}</b>
            {tr ? <> · {tr.change > 0 ? 'rising' : tr.change < 0 ? 'falling' : 'steady'} {Math.abs(tr.change)} hPa in {tr.hours} h{tr.change <= -(l.drop ?? 4) ? <b style={{ color: 'var(--red)' }}> · storm likely</b> : ''}</> : <span className="muted"> · trend after 1.5 h of readings</span>}</div>); })}
        <p className="tiny muted">A fall of 3–4 hPa in 3 hours often means wind and rain within a day; 6 hPa or more, a strong storm.</p>
      </div>}
    </div>
  );
}

// ---------------------------------------------------------------- rainwater

function RainTool() {
  const s = useSettings();
  const imp = s.units === 'imperial';
  const [area, setArea] = useState(imp ? '1000' : '100'); const [rain, setRain] = useState(imp ? '1' : '25'); const [eff, setEff] = useState('0.8');
  const res = safe(() => C.rainwater({ area_m2: Number(area) * (imp ? C.M_PER_FT ** 2 : 1), rain_mm: Number(rain) * (imp ? 25.4 : 1), efficiency: Number(eff) }));
  const dash = useDashboard();
  const perDay = dash?.readiness?.needs?.water?.perDayL;
  return (
    <div className="card col" style={{ gap: 14, maxWidth: 760 }}>
      <h2>Rain you could collect</h2>
      <div className="form-grid">
        <Num label="Roof area (footprint, not slope)" value={area} onChange={setArea} suffix={imp ? 'ft²' : 'm²'} />
        <Num label="Rainfall" value={rain} onChange={setRain} suffix={imp ? 'in' : 'mm'} />
        <div className="field"><label>Roof</label><select className="select" value={eff} onChange={(e) => setEff(e.target.value)}><option value="0.9">Metal (0.9)</option><option value="0.8">Tile / asphalt shingle (0.8)</option><option value="0.6">Gravel / flat (0.6)</option></select></div>
      </div>
      <Err e={res.e} />
      {res.v && <div className="grid c3" style={{ gap: 10 }}>
        <Out big k="Collected" v={imp ? `${fmtNum(res.v.gallons, 0)} gal` : `${fmtNum(res.v.liters, 0)} L`} />
        {perDay ? <Out big k="Household days of water" v={r(res.v.liters / perDay, 1)} /> : null}
      </div>}
      <p className="small muted">{res.v?.note} Use food-grade barrels with a screen and lid; keep them out of sunlight to slow algae.</p>
    </div>
  );
}

// ---------------------------------------------------------------- bug-out range

function RangeTool() {
  const s = useSettings();
  const vehicles = useRows('vehicles');
  const points = useRows('meeting_points');
  const [edit, setEdit] = useState<any>(null);
  const imp = s.units === 'imperial';
  const dist = (p: any) => {
    if (p.distance_km != null) return { km: p.distance_km, est: false };
    if (p.lat != null && s.home_lat != null) return { km: C.distanceBearing({ lat1: s.home_lat, lon1: s.home_lon, lat2: p.lat, lon2: p.lon }).km * 1.3, est: true };
    return null;
  };
  const km = (x: number) => (imp ? `${fmtNum(x / 1.609344, 0)} mi` : `${fmtNum(x, 0)} km`);
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="card flush">
        <div className="card-head" style={{ padding: '16px 16px 4px' }}><h2>Vehicles</h2><button className="btn sm" onClick={() => setEdit({})}><Plus size={14} /> Add vehicle</button></div>
        {vehicles.length === 0 ? <Empty icon="🚙" title="No vehicles" text="Add the vehicles you could leave in: tank size and highway consumption when loaded." /> : (
          <div className="rows">{vehicles.map((v: any) => {
            const rr = safe(() => C.vehicleRange({ tank_l: v.tank_l || 0, fuel_pct: v.fuel_pct ?? 100, l_per_100km: v.l_per_100km || 0, extra_l: v.extra_l || 0 })).v;
            return <div key={v.id} className="item-row" style={{ cursor: 'pointer' }} onClick={() => setEdit(v)}>
              <span style={{ fontSize: 22 }}>{v.fuel === 'electric' ? '🔌' : '🚙'}</span>
              <div className="grow"><div className="title">{v.name}</div><div className="meta"><span>{v.tank_l || '?'} {v.fuel === 'electric' ? 'kWh' : 'L'} · {v.l_per_100km || '?'} /100 km</span><span>usually {v.fuel_pct ?? 100}% full</span>{v.extra_l ? <span>+{v.extra_l} L in cans</span> : null}</div></div>
              <div className="right"><div className="strong num">{rr ? km(rr.km) : '—'}</div><div className="tiny muted">range, 10 % reserve</div></div>
            </div>;
          })}</div>
        )}
      </div>
      <div className="card flush">
        <div className="card-head" style={{ padding: '16px 16px 4px' }}><h2>Can you reach your meeting points?</h2></div>
        {points.length === 0 ? <p className="small muted" style={{ padding: 16 }}>Add meeting points on the <Link to="/comms" style={{ color: 'var(--accent)' }}>Comms</Link> page.</p> : (
          <div className="table-wrap"><table className="table"><thead><tr><th>Meeting point</th><th className="right">Distance</th>{vehicles.map((v: any) => <th key={v.id} className="right">{v.name}</th>)}</tr></thead><tbody>
            {points.map((p: any) => { const d = dist(p); return <tr key={p.id}><td>{p.name}</td><td className="right num">{d ? `${d.est ? '≈ ' : ''}${km(d.km)}` : '—'}</td>
              {vehicles.map((v: any) => { const rr = safe(() => C.vehicleRange({ tank_l: v.tank_l || 0, fuel_pct: v.fuel_pct ?? 100, l_per_100km: v.l_per_100km || 0, extra_l: v.extra_l || 0 })).v;
                const ok = rr && d ? rr.km >= d.km : null; const back = rr && d ? rr.km >= d.km * 2 : null;
                return <td key={v.id} className="right">{ok == null ? '—' : ok ? <span className="badge green">{back ? 'there and back' : 'one way'}</span> : <span className="badge red">short {km(d!.km - rr!.km)}</span>}</td>; })}
            </tr>; })}
          </tbody></table></div>
        )}
        <p className="tiny muted" style={{ padding: '8px 16px 14px' }}>≈ = estimated from coordinates as the straight line × 1.3. Evacuation traffic, detours and idling can double fuel use: keep tanks above half and carry fuel if your destination is near the limit.</p>
      </div>
      {edit && <RecordForm collection="vehicles" record={edit.id ? edit : undefined} onClose={() => setEdit(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------- reference

function RefCardView({ k, icon, title, body, open, onToggle, onEdit }: { k: string; icon: string; title: string; body: string; open: boolean; onToggle: (k: string) => void; onEdit?: () => void }) {
  return (
    <div className="card col" style={{ gap: 8, cursor: 'pointer' }} onClick={() => onToggle(k)}>
      <div className="row"><span style={{ fontSize: 22 }}>{icon}</span><h3 className="grow">{title}</h3>
        {onEdit && <button className="btn ghost sm" aria-label={`Edit ${title}`} onClick={(e) => { e.stopPropagation(); onEdit(); }}><Pencil size={14} /></button>}</div>
      {open ? <div className="md small" onClick={(e) => e.stopPropagation()} dangerouslySetInnerHTML={{ __html: refHtml(body || '') }} /> : <div className="tiny muted">Tap to open</div>}
    </div>
  );
}

function ReferenceTool() {
  const [open, setOpen] = useState<string | null>(null);
  const [edit, setEdit] = useState<any>(null);
  const own = useRows('reference_cards');
  const toggle = (k: string) => setOpen(open === k ? null : k);
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row wrap"><p className="small muted grow">Reminders from public health and emergency agencies (CDC, EPA, USDA, FEMA, Red Cross), plus your own cards. They work offline and print with the binder. They do not replace training.</p>
        <button className="btn sm" onClick={() => setEdit({})}><Plus size={14} /> Add card</button><Link className="btn sm" to="/binder"><Printer size={14} /> Print</Link></div>
      {own.length > 0 && (<>
        <h3 className="small muted">Your cards</h3>
        <Masonry className="auto">
          {own.map((c: any) => <RefCardView key={c.id} k={`own${c.id}`} icon={c.icon || '📘'} title={c.title} body={c.body} open={open === `own${c.id}`} onToggle={toggle} onEdit={() => setEdit(c)} />)}
        </Masonry>
        <h3 className="small muted">Built-in</h3>
      </>)}
      <Masonry className="auto">
        {REFERENCE.map((c) => <RefCardView key={c.key} k={c.key} icon={c.icon} title={c.title} body={c.body} open={open === c.key} onToggle={toggle} />)}
      </Masonry>
      {edit && <RecordForm collection="reference_cards" record={edit.id ? edit : undefined} onClose={() => setEdit(null)}
        fields={['icon', 'title', 'body']}
        hints={{ body: 'Short markdown: **bold**, lines starting with "- " for bullets or "1. " for numbered steps.', icon: 'One emoji.' }} />}
    </div>
  );
}

const VIEWS: Record<string, () => ReactNode> = {
  water: () => <WaterTool />, convert: () => <ConvertTool />, power: () => <PowerTool />, ration: () => <RationTool />, antenna: () => <AntennaTool />,
  coords: () => <CoordsTool />, sun: () => <SunTool />, weather: () => <WeatherTool />, rain: () => <RainTool />, range: () => <RangeTool />, reference: () => <ReferenceTool />,
};

export default function ToolsPage() {
  const [sp, setSp] = useSearchParams();
  const tab = VIEWS[sp.get('t') || ''] ? sp.get('t')! : 'water';
  const label = TABS.find((t) => t.k === tab)!.label;
  usePageContext(`Field tools page, "${label}" calculator`);
  return (
    <div className="page">
      <PageHead eyebrow={<><Calculator size={14} /> Tools</>} title="Field tools" sub="Calculators and reference that work offline: water treatment, unit conversions, power and wire sizing, rationing, antenna building, coordinates, sun and moon, heat and cold, rainwater and vehicle range." />
      <div className="chips" style={{ marginBottom: 16 }}>
        {TABS.map((t) => <button key={t.k} className={`chip ${tab === t.k ? 'on' : ''}`} onClick={() => setSp({ t: t.k }, { replace: true })}><t.icon size={14} /> {t.label}</button>)}
      </div>
      {VIEWS[tab]()}
    </div>
  );
}

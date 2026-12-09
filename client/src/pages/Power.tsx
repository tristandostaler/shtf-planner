import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, BatteryCharging, Sparkles, Fuel, Zap } from 'lucide-react';
import { useRows, useSettings, createRow, updateRow, refresh, useDashboard } from '../lib/store';
import { api, uid } from '../lib/api';
import { PageHead, Empty, Bar, toast, toastError } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { SettingField } from './Household';
import { fmtNum, fmtVolume, scoreBar } from '../lib/format';
import { askAssistant, usePageContext } from '../App';
import PowerStations from './PowerStations';
import GeneratorSection from './Generator';
import { fmtWh } from '../lib/powerStations';

const FIELDS = ['name', 'battery_type', 'batteries_per_set', 'runtime_hours', 'hours_per_day', 'quantity', 'rechargeable', 'notes'];

export default function Power() {
  const devices = useRows('power_devices');
  const stations = useRows('power_stations');
  const loads = useRows('power_loads');
  const generators = useRows('generators');
  const inventory = useRows('inventory');
  const s = useSettings();
  const dash = useDashboard();
  const [days, setDays] = useState<number>(s.target_days || 14);
  const [needs, setNeeds] = useState<any>(null);
  const [edit, setEdit] = useState<any>(null);
  usePageContext(`Power & batteries page (${devices.length} battery devices, ${stations.length} power stations, ${loads.length} things to run from them; calculating for ${days} days)`);
  useEffect(() => { api(`/needs?days=${days}`).then(setNeeds).catch(() => {}); }, [days, devices, inventory, dash, stations, loads, generators, s.solar_sun_hours, s.generator_l_per_kwh]);
  // "What if I add more panels": the same numbers with extra solar watts, not saved.
  const [extraSolar, setExtraSolar] = useState(0);
  const [sim, setSim] = useState<any>(null);
  useEffect(() => {
    if (!extraSolar) { setSim(null); return; }
    const t = setTimeout(() => api(`/needs?days=${days}&extra_solar_w=${extraSolar}`).then(setSim).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [extraSolar, needs]);

  const addStock = async (type: string, qty: number) => {
    try {
      const batch = uid();
      const existing = inventory.find((i: any) => i.category === 'Batteries' && i.battery_type === type);
      if (existing) await updateRow('inventory', existing.id, { qty: (existing.qty || 0) + qty }, batch);
      else await createRow('inventory', { name: `${type} batteries`, category: 'Batteries', battery_type: type, qty, unit: 'pcs' }, batch);
      toast(`Recorded ${qty} × ${type} in stock`, { batch });
    } catch (e) { toastError(e); }
  };
  const setTarget = async (type: string, need: number) => {
    try {
      const batch = uid();
      const existing = inventory.find((i: any) => i.category === 'Batteries' && i.battery_type === type);
      if (existing) await updateRow('inventory', existing.id, { target_qty: need }, batch);
      else await createRow('inventory', { name: `${type} batteries`, category: 'Batteries', battery_type: type, qty: 0, target_qty: need, unit: 'pcs' }, batch);
      toast(`Target for ${type} set to ${need}`, { batch });
    } catch (e) { toastError(e); }
  };
  const starter = async () => {
    try { const b = uid(); const r = await api('/templates/apply', { body: { type: 'bundle', key: 'devices' }, batch: b }); await refresh(['power_devices']); toast(`Added ${r.created} common devices`, { batch: b }); } catch (e) { toastError(e); }
  };

  return (
    <div className="page">
      <PageHead eyebrow={<><BatteryCharging size={14} /> Stock</>} title="Power & batteries" sub="List what runs on batteries, and any power stations or home batteries with what you’d run from them. Ready works out how many batteries to store and how many days your stored power lasts."
        actions={<>
          <button className="btn" onClick={() => askAssistant(`Help me plan power for ${days} days without the grid: batteries, power banks, power stations, solar and generator. Add any devices or appliances I'm missing.`)}><Sparkles size={16} /> Plan power</button>
          <button className="btn primary" onClick={() => setEdit({})}><Plus size={16} /> Add device</button>
        </>} />

      <div className="card row wrap" style={{ marginBottom: 16, gap: 12 }}>
        <span className="strong">Calculate for</span>
        <div className="chips">
          {[3, 7, 14, 30, 90].map((d) => <button key={d} className={`chip ${days === d ? 'on' : ''}`} onClick={() => setDays(d)}>{d} days</button>)}
        </div>
        <input className="input sm" type="number" min={1} value={days} onChange={(e) => setDays(Math.max(1, Number(e.target.value) || 1))} style={{ width: 80 }} aria-label="Days" />
      </div>

      <div className="split">
        <div className="col" style={{ gap: 16 }}>
          <div className="card flush">
            <div className="card-head" style={{ padding: '16px 16px 0' }}><h2>Batteries needed</h2></div>
            {!needs || needs.batteries.length === 0 ? <p className="muted small" style={{ padding: 16 }}>Add devices to see how many batteries you need.</p> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Type</th><th className="right">Need</th><th className="right">Have</th><th style={{ width: '30%' }}>Coverage</th><th /></tr></thead>
                  <tbody>
                    {needs.batteries.map((b: any) => (
                      <tr key={b.type}>
                        <td><span className="badge">{b.type}</span></td>
                        <td className="right num strong">{b.need}</td>
                        <td className="right num">{b.have}</td>
                        <td><Bar value={b.need ? b.have / b.need : 1} cls={scoreBar(b.need ? b.have / b.need : 1)} />{b.short > 0 && <div className="tiny" style={{ color: 'var(--accent)', marginTop: 3 }}>{b.short} short</div>}</td>
                        <td className="right" style={{ whiteSpace: 'nowrap' }}>
                          <button className="btn sm ghost" title="Set inventory target to this need" onClick={() => setTarget(b.type, b.need)}>Set target</button>
                          {b.short > 0 && <button className="btn sm" onClick={() => addStock(b.type, b.short)}>+{b.short} bought</button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card flush">
            <div className="card-head" style={{ padding: '16px 16px 0' }}><h2>Battery devices</h2></div>
            {devices.length === 0 ? <Empty icon="🔦" title="No devices yet" text="Headlamps, radios, lanterns, smoke alarms…" action={<button className="btn primary" onClick={starter}><Sparkles size={16} /> Add common devices</button>} /> : (
              <div className="rows">
                {devices.map((d: any) => {
                  const sets = d.rechargeable ? 1 : Math.max(1, Math.ceil((d.hours_per_day * days) / Math.max(0.1, d.runtime_hours)));
                  return (
                    <div key={d.id} className="item-row" style={{ cursor: 'pointer' }} onClick={() => setEdit(d)}>
                      <div className="icon-tile" style={{ width: 34, height: 34 }}><Zap size={16} /></div>
                      <div className="grow">
                        <div className="title">{d.quantity > 1 ? `${d.quantity}× ` : ''}{d.name}</div>
                        <div className="meta"><span>{d.batteries_per_set}× {d.battery_type} per set</span><span>{fmtNum(d.runtime_hours, 0)} h/set</span><span>{fmtNum(d.hours_per_day, 1)} h/day</span>{d.rechargeable && <span className="badge green">rechargeable</span>}</div>
                      </div>
                      <div className="num strong" title="Batteries for the period">{sets * d.batteries_per_set * d.quantity}<span className="tiny muted"> {d.battery_type}</span></div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="col" style={{ gap: 16 }}>
          <div className="card">
            <div className="card-head"><h2>Generator &amp; fuel</h2><Fuel size={18} className="muted" /></div>
            <GeneratorSection plan={needs?.generator} />
            <div className="col mt-16" style={{ gap: 12, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
              {needs?.fuel.byLoads ? (
                <>
                  <p className="small muted" style={{ margin: 0 }}>Sized from the appliances you set to run from the generator, plus recharging the power stations you set to charge from it, for whatever solar can’t cover.</p>
                  <div className="col" style={{ gap: 6 }}>
                    <div className="row small"><span className="grow">{needs.stored.generatorLoads} appliance{needs.stored.generatorLoads === 1 ? '' : 's'}, per day</span><b className="num">{fmtWh(needs.stored.generatorDailyWh)}</b></div>
                    <div className="row small"><span className="grow">All at once</span><b className="num">{fmtNum(needs.stored.generatorAllAtOnceW, 0)} W</b></div>
                  </div>
                  <SettingField k="generator_l_per_kwh" label="Fuel per kWh (liters)" type="number" hint="About 0.3–0.5 L/kWh for a small gasoline generator at moderate load." />
                </>
              ) : (
                <>
                  <SettingField k="generator_l_per_hour" label="Fuel burn (liters / hour)" type="number" hint="0 if you have no generator. Typical 3–5 kW: 1–1.5 L/h at half load. Or set appliances to run from the generator." />
                  <SettingField k="generator_hours_per_day" label="Run time per day" type="number" suffix="hours" hint="Running 6 h/day keeps a fridge/freezer cold." />
                </>
              )}
            </div>
            {needs?.fuel.generator && (
              <div className="mt-16">
                {needs.fuel.stationL > 0 && (
                  <>
                    <div className="row small"><span className="grow">Running appliances</span><b className="num">{fmtVolume(needs.fuel.applianceL, s.units, 0)}</b></div>
                    <div className="row small"><span className="grow">Recharging power stations (what solar can't cover)</span><b className="num">{fmtVolume(needs.fuel.stationL, s.units, 0)}</b></div>
                  </>
                )}
                <div className="row small"><span className="grow">Fuel for {days} days</span><b className="num">{fmtVolume(needs.fuel.needL, s.units, 0)}</b></div>
                <Link to="/supplies?kind=fuel" className="row small" title="Edit your stored fuel on Supplies"><span className="grow">Stored fuel <span className="muted">(edit on Supplies →)</span></span><b className="num">{fmtVolume(needs.fuel.haveL, s.units, 0)}</b></Link>
                <Bar value={needs.fuel.needL ? needs.fuel.haveL / needs.fuel.needL : 1} cls={scoreBar(needs.fuel.needL ? needs.fuel.haveL / needs.fuel.needL : 1)} />
              </div>
            )}
          </div>
          <div className="card small">
            <h3>Power tips</h3>
            <ul className="muted" style={{ paddingLeft: 18, margin: '8px 0 0' }}>
              <li>Standardize on AA/AAA and use the same type across devices.</li>
              <li>Lithium AA batteries store 10–20 years and work in the cold.</li>
              <li>Keep one power bank per person charged; recharge every 2 months.</li>
              <li><b>Never</b> run a generator indoors or in a garage — CO kills.</li>
              <li>Add a small solar panel to recharge power banks in long outages.</li>
            </ul>
          </div>
        </div>
      </div>
      <PowerStations stored={needs?.stored} sim={sim?.stored} extraSolar={extraSolar} setExtraSolar={setExtraSolar} target={days} units={s.units} />
      {edit && <RecordForm collection="power_devices" record={edit.id ? edit : undefined} fields={FIELDS} onClose={() => setEdit(null)} />}
    </div>
  );
}

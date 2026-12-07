import { useState } from 'react';
import { Plus, BatteryFull, Sun, Plug, Fuel, Sparkles, AlertTriangle, Check as CheckIcon } from 'lucide-react';
import { useRows, updateRow, refresh } from '../lib/store';
import { api, uid } from '../lib/api';
import { Empty, Bar, Modal, toast, toastError } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { SettingField } from './Household';
import { fmtNum, scoreBar, relDate, todayStr } from '../lib/format';
import { STATION_PRESETS, APPLIANCE_PRESETS, fmtWh } from '../lib/powerStations';

const STATION_FIELDS = ['name', 'model', 'capacity_wh', 'output_w', 'surge_w', 'chemistry', 'quantity', 'usable_percent', 'charge_percent', 'solar_input_w', 'solar_panel_w', 'last_charged', 'recharge_every_days', 'location', 'notes'];
const LOAD_FIELDS = ['name', 'watts', 'hours_per_day', 'quantity', 'source', 'essential', 'notes'];
const HINTS = {
  capacity_wh: 'On the label or in the app, in Wh. Add extra batteries you plug in.',
  usable_percent: 'About 85% when running things from the AC outlets, 90–95% from USB/DC.',
  solar_panel_w: 'Total rated watts of the panels you would use with it.',
  source: 'Battery: a power station, power bank or home battery. Generator: runs on fuel and counts toward your fuel need.',
  watts: 'On the label or measured with a plug-in meter. Fridge or freezer: use about a third of the label and 24 h.',
};

function days(n: number | null | undefined, solar: boolean) {
  if (solar) return '∞';
  return n == null ? '—' : n >= 100 ? '100+' : fmtNum(n, 1);
}

function PresetPicker({ onPick, onClose }: { onPick: (defaults: any) => void; onClose: () => void }) {
  const brands = [...new Set(STATION_PRESETS.map((p) => p.brand))];
  return (
    <Modal title="Add a power station" onClose={onClose}>
      <div className="col" style={{ gap: 12 }}>
        <p className="small muted">Pick your model to fill in its specs, then check them against the label on your unit. Specs are approximate.</p>
        {brands.map((b) => (
          <div key={b} className="col" style={{ gap: 6 }}>
            <div className="label">{b}</div>
            <div className="chips">
              {STATION_PRESETS.filter((p) => p.brand === b).map((p) => (
                <button key={p.model} className="chip" onClick={() => onPick({ name: `${b} ${p.model}`, model: `${b} ${p.model}`, capacity_wh: p.capacity_wh, output_w: p.output_w, surge_w: p.surge_w, solar_input_w: p.solar_input_w, chemistry: p.chemistry, last_charged: todayStr() })}>
                  {p.model} <span className="muted">· {fmtWh(p.capacity_wh)}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
        <div className="row"><button className="btn" onClick={() => onPick({ last_charged: todayStr() })}><Plus size={16} /> Other / home battery</button></div>
      </div>
    </Modal>
  );
}

function AppliancePicker({ onPick, onClose }: { onPick: (defaults: any) => void; onClose: () => void }) {
  const [source, setSource] = useState<'battery' | 'generator'>('battery');
  return (
    <Modal title="Add an appliance" onClose={onClose}>
      <div className="col" style={{ gap: 12 }}>
        <div className="col" style={{ gap: 6 }}>
          <div className="label">Run it from</div>
          <div className="chips">
            <button className={`chip${source === 'battery' ? ' on' : ''}`} onClick={() => setSource('battery')}><BatteryFull size={14} style={{ verticalAlign: -2 }} /> Power station / battery</button>
            <button className={`chip${source === 'generator' ? ' on' : ''}`} onClick={() => setSource('generator')}><Fuel size={14} style={{ verticalAlign: -2 }} /> Generator (fuel)</button>
          </div>
        </div>
        <p className="small muted">Pick an appliance to fill in typical watts and hours, then adjust to match yours.</p>
        <div className="chips">
          {APPLIANCE_PRESETS.map((a) => (
            <button key={a.name} className="chip" onClick={() => onPick({ name: a.name, watts: a.watts, hours_per_day: a.hours_per_day, essential: a.essential, notes: a.notes, source })}>
              {a.name} <span className="muted">· {fmtNum(a.watts, 0)} W</span>
            </button>
          ))}
        </div>
        <div className="row"><button className="btn" onClick={() => onPick({ source })}><Plus size={16} /> Other appliance</button></div>
      </div>
    </Modal>
  );
}

export default function PowerStations({ stored, target }: { stored: any; target: number }) {
  const stations = useRows('power_stations');
  const loads = useRows('power_loads');
  const [picking, setPicking] = useState(false);
  const [pickingLoad, setPickingLoad] = useState(false);
  const [edit, setEdit] = useState<{ collection: string; record?: any; defaults?: any } | null>(null);

  const charged = (s: any) => updateRow('power_stations', s.id, { charge_percent: 100, last_charged: todayStr() }).then(() => toast(`${s.name}: charged today`)).catch(toastError);
  const commonLoads = async () => {
    try { const b = uid(); const r = await api('/templates/apply', { body: { type: 'bundle', key: 'loads' }, batch: b }); await refresh(['power_loads']); toast(r.created ? `Added ${r.created} common appliances` : 'You already have them all', { batch: r.created ? b : undefined }); } catch (e) { toastError(e); }
  };

  const st = stored;
  const essentialSolar = !!st?.solarCoversEssential;
  const allSolar = !!st?.solarCovers;
  const shownDays = st?.essentialDaysFull ?? st?.daysFull;
  const ratio = essentialSolar ? 1 : shownDays != null ? shownDays / target : 0;
  const overOutput = st && st.maxOutputW > 0 && st.allAtOnceW > st.maxOutputW;

  return (
    <div className="split" style={{ marginTop: 16 }}>
      <div className="col" style={{ gap: 16 }}>
        <div className="card flush">
          <div className="card-head" style={{ padding: '16px 16px 0' }}>
            <h2>Power stations &amp; home batteries</h2>
            <button className="btn sm" onClick={() => setPicking(true)}><Plus size={14} /> Add</button>
          </div>
          {stations.length === 0 ? (
            <Empty icon="🔋" title="No power stations yet" text="Portable power stations (EcoFlow, Jackery, Bluetti, Anker SOLIX…) and home batteries run a fridge, CPAP, lights and chargers through an outage."
              action={<button className="btn primary" onClick={() => setPicking(true)}><Plus size={16} /> Add a power station</button>} />
          ) : (
            <div className="rows">
              {stations.map((s: any) => {
                const due = s.last_charged ? s.last_charged < new Date(Date.now() - (s.recharge_every_days || 90) * 864e5).toISOString().slice(0, 10) : true;
                return (
                  <div key={s.id} className="item-row" style={{ cursor: 'pointer', flexWrap: 'wrap' }} onClick={() => setEdit({ collection: 'power_stations', record: s })}>
                    <div className="icon-tile" style={{ width: 34, height: 34 }}><BatteryFull size={16} /></div>
                    <div className="grow" style={{ minWidth: 180 }}>
                      <div className="title">{s.quantity > 1 ? `${s.quantity}× ` : ''}{s.name}</div>
                      <div className="meta">
                        <span>{fmtWh(s.capacity_wh * (s.quantity || 1))}</span>
                        {s.output_w > 0 && <span>{fmtNum(s.output_w, 0)} W out</span>}
                        {s.solar_panel_w > 0 && <span><Sun size={12} style={{ verticalAlign: -1 }} /> {fmtNum(s.solar_panel_w, 0)} W panels</span>}
                        <span>{s.chemistry}</span>
                        <span style={due ? { color: 'var(--accent)' } : undefined}>{s.last_charged ? `Charged ${relDate(s.last_charged)}` : 'Charge date unknown'}</span>
                      </div>
                    </div>
                    <div className="col" style={{ gap: 4, width: 90 }} title="Charge now">
                      <div className="num strong small right">{s.charge_percent}%</div>
                      <Bar thin value={s.charge_percent / 100} cls={s.charge_percent < 50 ? 'red' : s.charge_percent < 80 ? 'yellow' : 'green'} />
                    </div>
                    <button className="btn sm ghost" title="Mark as fully charged today" onClick={(e) => { e.stopPropagation(); charged(s); }}><CheckIcon size={14} /> Charged</button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="card flush">
          <div className="card-head" style={{ padding: '16px 16px 0' }}>
            <h2>What you’d run from it</h2>
            <button className="btn sm" onClick={() => setPickingLoad(true)}><Plus size={14} /> Add</button>
          </div>
          {loads.length === 0 ? (
            <Empty icon="🔌" title="Nothing to run yet" text="Add the fridge, router, lights, phone chargers, medical devices… to see how many days your stored power lasts."
              action={<button className="btn primary" onClick={commonLoads}><Sparkles size={16} /> Add common appliances</button>} />
          ) : (
            <div className="rows">
              {loads.map((l: any) => {
                const wh = (l.watts || 0) * (l.hours_per_day || 0) * (l.quantity || 1);
                const tooBig = l.source !== 'generator' && st?.tooBig?.some((t: any) => t.id === l.id);
                return (
                  <div key={l.id} className="item-row" style={{ cursor: 'pointer' }} onClick={() => setEdit({ collection: 'power_loads', record: l })}>
                    <div className="icon-tile" style={{ width: 34, height: 34 }}><Plug size={16} /></div>
                    <div className="grow">
                      <div className="title">{l.quantity > 1 ? `${l.quantity}× ` : ''}{l.name} {!l.essential && <span className="badge" style={{ marginLeft: 4 }}>optional</span>}</div>
                      <div className="meta">
                        <span>{fmtNum(l.watts, 0)} W</span><span>{fmtNum(l.hours_per_day, 1)} h/day</span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>{l.source === 'generator' ? <><Fuel size={12} /> Generator</> : <><BatteryFull size={12} /> Battery</>}</span>
                        {tooBig && <span style={{ color: 'var(--red)' }}><AlertTriangle size={12} style={{ verticalAlign: -1 }} /> More than any station’s {fmtNum(st.maxOutputW, 0)} W output</span>}
                      </div>
                    </div>
                    <div className="num strong" title="Energy per day">{fmtWh(wh)}<span className="tiny muted">/day</span></div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="col" style={{ gap: 16 }}>
        <div className="card">
          <div className="card-head"><h2>Stored power</h2><BatteryFull size={18} className="muted" /></div>
          {!st || !st.stations ? <p className="small muted">Add a power station to see how long it lasts.</p> : !st.loads ? <p className="small muted">Add what you’d run from it (set to Battery) to see how many days it lasts.</p> : (
            <div className="col" style={{ gap: 10 }}>
              <div className="row" style={{ alignItems: 'baseline' }}>
                <span className="grow small">Essentials last</span>
                <b className="num" style={{ fontSize: 22 }}>{days(st.essentialDaysFull, essentialSolar)}</b><span className="small muted">&nbsp;of {target} days</span>
              </div>
              <Bar value={ratio} cls={scoreBar(Math.min(1, ratio))} />
              <div className="row small"><span className="grow">Everything (incl. optional)</span><b className="num">{days(st.daysFull, allSolar)} days</b></div>
              <div className="row small"><span className="grow">From today’s charge</span><b className="num">{days(st.daysNow, allSolar)} days</b></div>
              <div className="row small muted" style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}><span className="grow">Usable capacity</span><span className="num">{fmtWh(st.usableWh)}</span></div>
              <div className="row small muted"><span className="grow">Use per day (essentials / all)</span><span className="num">{fmtWh(st.essentialDailyWh)} / {fmtWh(st.dailyWh)}</span></div>
              <div className="row small muted"><span className="grow">Solar back per day</span><span className="num">{fmtWh(st.solarWhPerDay)}</span></div>
              {essentialSolar && <div className="small" style={{ color: 'var(--green)' }}><Sun size={14} style={{ verticalAlign: -2 }} /> Your panels recharge more than the essentials use on an average day. Cloudy days still drain it.</div>}
              {overOutput && <div className="small" style={{ color: 'var(--accent)' }}><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> Everything at once draws {fmtNum(st.allAtOnceW, 0)} W, more than the {fmtNum(st.maxOutputW, 0)} W outlet limit. Stagger big loads.</div>}
            </div>
          )}
          <div className="mt-16">
            <SettingField k="solar_sun_hours" label="Peak sun hours per day" type="number" suffix="hours" hint="About 2 in a northern winter, 4 on average, 5–6 in a sunny summer. Panels give roughly 75% of their rating." />
          </div>
        </div>
        {st?.generatorLoads > 0 && (
          <div className="card">
            <div className="card-head"><h2>Run from the generator</h2><Fuel size={18} className="muted" /></div>
            <div className="col" style={{ gap: 6 }}>
              <div className="row small"><span className="grow">{st.generatorLoads} appliance{st.generatorLoads === 1 ? '' : 's'}, per day</span><b className="num">{fmtWh(st.generatorDailyWh)}</b></div>
              <div className="row small"><span className="grow">All at once</span><b className="num">{fmtNum(st.generatorAllAtOnceW, 0)} W</b></div>
              <p className="small muted" style={{ margin: 0 }}>Fuel is sized from these on the Power page, using your generator’s liters per kWh.</p>
              <SettingField k="generator_l_per_kwh" label="Fuel per kWh (liters)" type="number" hint="About 0.3–0.5 L/kWh for a small gasoline generator at moderate load." />
            </div>
          </div>
        )}
        <div className="card small">
          <h3>Power station tips</h3>
          <ul className="muted" style={{ paddingLeft: 18, margin: '8px 0 0' }}>
            <li>Store them at 60–80% and top up every 3 months; charge to 100% when a storm is forecast.</li>
            <li>LiFePO4 units last 3000+ cycles and are the safer choice indoors.</li>
            <li>Fridges and pumps need surge power to start: check the surge rating.</li>
            <li>Run DC/USB devices from the DC ports: the AC inverter wastes 10–15%.</li>
            <li>Many units can be charged from a car’s 12 V socket while driving.</li>
          </ul>
        </div>
      </div>

      {pickingLoad && <AppliancePicker onClose={() => setPickingLoad(false)} onPick={(defaults) => { setPickingLoad(false); setEdit({ collection: 'power_loads', defaults }); }} />}
      {picking && <PresetPicker onClose={() => setPicking(false)} onPick={(defaults) => { setPicking(false); setEdit({ collection: 'power_stations', defaults }); }} />}
      {edit && <RecordForm collection={edit.collection} record={edit.record} defaults={edit.defaults} hints={HINTS}
        title={`${edit.record ? 'Edit' : 'New'} ${edit.collection === 'power_stations' ? 'power station' : 'appliance'}`}
        fields={edit.collection === 'power_stations' ? STATION_FIELDS : LOAD_FIELDS} onClose={() => setEdit(null)} />}
    </div>
  );
}

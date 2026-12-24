import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Fuel, Package, Play } from 'lucide-react';
import { useRows, updateRow } from '../lib/store';
import { uid } from '../lib/api';
import { Modal, toast, toastError } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { fmtNum, todayStr } from '../lib/format';
import { GENERATOR_PRESETS } from '../lib/powerStations';
import { generatorRuns } from '../../../shared/generatorruns.mjs';

const GEN_FIELDS = ['name', 'model', 'kind', 'fuel', 'runs_on', 'running_w', 'surge_w', 'running_w_propane', 'surge_w_propane', 'inventory_id', 'last_run', 'run_every_days', 'notes'];
const GEN_HINTS = {
  kind: 'Inverter: clean power that power stations and electronics accept, and it throttles down at light load. Conventional: constant speed.',
  runs_on: 'The fuel you plan to use in an outage. On propane, output is about 10% lower.',
  running_w: 'Running (rated) watts on gasoline, on the label or in the manual.',
  running_w_propane: 'Leave empty to use 90% of the gasoline rating.',
  last_run: 'Run it under load for 15–30 minutes. Ready reminds you when a run is due.',
  run_every_days: 'Leave empty to follow your recurring task for it (Tasks page), or every 30 days without one. 0 = no reminders.',
};

async function logRun(g: any) {
  try {
    const batch = uid();
    await updateRow('generators', g.id, { last_run: todayStr() }, batch);
    toast(`Logged a test run of ${g.name}`, { batch });
  } catch (e) { toastError(e); }
}

/** Picks the Supplies item that is the same unit, so it is not tracked twice without a link. */
export function SupplyLink({ value, onChange }: { value: any; onChange: (v: number | null) => void }) {
  const inventory = useRows('inventory');
  const items = [...inventory].sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));
  return (
    <>
      <select className="select" value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
        <option value="">Not linked</option>
        {items.map((i: any) => <option key={i.id} value={i.id}>{i.name}{i.category ? ` · ${i.category}` : ''}</option>)}
      </select>
    </>
  );
}

export const supplyLinkCustom = { inventory_id: (d: any, set: (k: string, v: any) => void) => <SupplyLink value={d.inventory_id} onChange={(v) => set('inventory_id', v)} /> };

function PresetPicker({ onPick, onClose }: { onPick: (d: any) => void; onClose: () => void }) {
  return (
    <Modal title="Add your generator" onClose={onClose}>
      <div className="col" style={{ gap: 12 }}>
        <p className="small muted">Pick your model to fill in its specs, then check them against your generator’s label. Specs are approximate. Not listed? Pick Other, or ask the assistant to look it up and fill it in.</p>
        <div className="chips">
          {GENERATOR_PRESETS.map((p) => (
            <button key={p.model} className="chip" onClick={() => onPick({ name: `${p.brand} ${p.model}`, model: `${p.brand} ${p.model}`, kind: p.kind, fuel: p.fuel, runs_on: 'gasoline', running_w: p.running_w, surge_w: p.surge_w, running_w_propane: p.running_w_propane, surge_w_propane: p.surge_w_propane })}>
              {p.brand} {p.model} <span className="muted">· {fmtNum(p.running_w, 0)} W</span>
            </button>
          ))}
        </div>
        <div className="row"><button className="btn" onClick={() => onPick({})}><Plus size={16} /> Other</button></div>
      </div>
    </Modal>
  );
}

/** The generator(s) and the plan for what to run and charge from it. */
export default function GeneratorSection({ plan }: { plan: any }) {
  const gens = useRows('generators');
  const inventory = useRows('inventory');
  const tasks = useRows('tasks');
  const [picking, setPicking] = useState(false);
  const [edit, setEdit] = useState<{ record?: any; defaults?: any } | null>(null);
  return (
    <div className="col" style={{ gap: 10 }}>
      {gens.length === 0 ? (
        <div className="row small"><span className="grow muted">Add your generator to check what it can run at once and get a charging plan.</span><button className="btn sm" onClick={() => setPicking(true)}><Plus size={14} /> Add generator</button></div>
      ) : (
        <div className="rows">
          {gens.map((g: any) => {
            const runs = generatorRuns(g, tasks, todayStr());
            const item = g.inventory_id ? inventory.find((i: any) => i.id === g.inventory_id) : null;
            return (
              <div key={g.id} className="item-row" style={{ cursor: 'pointer' }} onClick={() => setEdit({ record: g })}>
                <div className="icon-tile" style={{ width: 34, height: 34 }}><Fuel size={16} /></div>
                <div className="grow">
                  <div className="title">{g.name}</div>
                  <div className="meta">
                    <span>{g.kind === 'inverter' ? 'Inverter' : 'Conventional'}</span>
                    <span>{g.fuel}{(g.fuel === 'dual-fuel' || g.fuel === 'tri-fuel') ? `, runs on ${g.runs_on}` : ''}</span>
                    {plan?.id === g.id && plan.runningW > 0 && <span>{fmtNum(plan.runningW, 0)} W running · {fmtNum(plan.surgeW, 0)} W starting</span>}
                    {item && <Link to="/supplies" onClick={(e) => e.stopPropagation()}><Package size={11} style={{ verticalAlign: -1 }} /> {item.name} in Supplies</Link>}
                  </div>
                  <div className="meta">
                    <span className={`badge ${runs.late ? 'red' : runs.isDue || !runs.last ? 'yellow' : 'green'}`}>{runs.last ? `Last run ${runs.last}` : 'Never test-run'}</span>
                    {runs.every > 0
                      ? <span title={runs.task ? `From the task "${runs.task.title}"` : undefined}>Test every {runs.every} days{runs.task ? ' (from your task)' : ''}{runs.due ? ` · ${runs.isDue ? 'due' : 'next'} ${runs.due}` : ''}</span>
                      : <span>No test-run reminders</span>}
                  </div>
                </div>
                <button className="btn sm" title="Record a test run today" onClick={(e) => { e.stopPropagation(); logRun(g); }}><Play size={14} /> Log run</button>
              </div>
            );
          })}
        </div>
      )}
      {plan?.configured && plan.tips.length > 0 && (
        <div className="col" style={{ gap: 6 }}>
          <div className="small strong">Running and charging plan{plan.count > 1 ? ` (for ${plan.name})` : ''}</div>
          {plan.runningW > 0 && (
            <div className="row small muted"><span className="grow">Generator appliances / left for charging (at 80%)</span><span className="num">{fmtNum(plan.applianceW, 0)} W / {fmtNum(plan.spareW, 0)} W</span></div>
          )}
          <ol className="small" style={{ paddingLeft: 18, margin: 0, display: 'grid', gap: 4 }}>
            {plan.tips.map((t: string, i: number) => <li key={i}>{t}</li>)}
          </ol>
        </div>
      )}
      {picking && <PresetPicker onClose={() => setPicking(false)} onPick={(d) => { setPicking(false); setEdit({ defaults: d }); }} />}
      {edit && <RecordForm collection="generators" record={edit.record} defaults={edit.defaults} fields={GEN_FIELDS} hints={GEN_HINTS} custom={supplyLinkCustom} onClose={() => setEdit(null)} />}
    </div>
  );
}

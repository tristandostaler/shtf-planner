import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Plus, Siren, Pencil, Trash2, Sparkles, ShieldAlert, ListChecks, Printer, HandCoins, Link2, BookmarkPlus, SlidersHorizontal } from 'lucide-react';
import { TemplateEditor } from './Customize';
import { useRows, useDashboard, useMeta, createRow, updateRow, deleteRow, refresh, useSettings } from '../lib/store';
import { api, uid } from '../lib/api';
import { PageHead, Empty, Modal, Bar, Check, PrioDot, InlineEdit, Switch, toast, toastError, confirmDialog, Ring, Masonry } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { CrisisLog } from '../components/CrisisLog';
import { StayOrGo } from '../components/StayOrGo';
import { pct, scoreColor, scoreBar, fmtNum } from '../lib/format';
import { askAssistant, usePageContext } from '../App';
import { printOrSave, pdfName } from '../lib/print';

const PHASES = [
  { key: 'prepare', label: 'Prepare now', sub: 'Do these before anything happens' },
  { key: 'trigger', label: 'When it hits', sub: 'First minutes and hours' },
  { key: 'during', label: 'During', sub: 'Living through it' },
  { key: 'after', label: 'Recovery', sub: 'After it passes' },
];
const STRATEGY: Record<string, string> = { 'shelter-in-place': '🏠 Shelter in place', evacuate: '🚗 Evacuate', either: '🔀 Either' };

function riskColor(r: number) {
  return r >= 15 ? 'var(--red-soft)' : r >= 8 ? 'var(--yellow-soft)' : 'var(--green-soft)';
}

export function AddScenario({ onClose }: { onClose: () => void }) {
  const meta = useMeta();
  const nav = useNavigate();
  const existing = new Set(useRows('scenarios').map((s: any) => s.name));
  const [blank, setBlank] = useState(false);
  const apply = async (key: string) => {
    try {
      const batch = uid();
      const r = await api('/templates/apply', { body: { type: 'scenario', key }, batch });
      await refresh(['scenarios', 'scenario_steps']);
      toast(`Added ${r.scenario.name}`, { batch });
      onClose();
      nav(`/scenarios/${r.scenario.id}`);
    } catch (e) { toastError(e); }
  };
  if (blank) return <RecordForm collection="scenarios" onClose={onClose} onSaved={(r) => nav(`/scenarios/${r.id}`)} fields={['name', 'icon', 'category', 'description', 'likelihood', 'impact', 'duration_days', 'water_days', 'strategy', 'triggers', 'notes']} hints={WATER_HINT} />;
  return (
    <Modal title="Add a scenario" onClose={onClose} size="wide" footer={<>
      <Link className="btn ghost" style={{ marginRight: 'auto' }} to="/customize#templates" onClick={onClose}><SlidersHorizontal size={16} /> Edit templates</Link>
      <button className="btn" onClick={() => setBlank(true)}><Plus size={16} /> Start from blank</button>
    </>}>
      <p className="muted small" style={{ marginBottom: 14 }}>Each template comes with a step-by-step action plan you can edit.</p>
      <div className="grid auto-sm" style={{ gap: 10 }}>
        {meta.templates.scenarios.filter((t: any) => !t.hidden).map((t: any) => (
          <button key={t.key} className="card link" style={{ textAlign: 'left', boxShadow: 'none', background: 'var(--surface-2)', padding: 14 }} onClick={() => apply(t.key)} disabled={existing.has(t.name)}>
            <div className="row"><span style={{ fontSize: 26 }}>{t.icon}</span>{existing.has(t.name) && <span className="badge green" style={{ marginLeft: 'auto' }}>Added</span>}</div>
            <div className="strong mt-8">{t.name}</div>
            <div className="tiny muted" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{t.description}</div>
            <div className="tiny muted mt-8">{t.steps} steps</div>
          </button>
        ))}
      </div>
    </Modal>
  );
}

const WATER_HINT = { water_days: 'Leave empty to store water for the whole duration. Set fewer days if you will switch to a sustainable source (well, rain catchment, filter) after that.' };

export default function Scenarios() {
  const scenarios = useRows('scenarios');
  const dash = useDashboard();
  const [adding, setAdding] = useState(false);
  usePageContext(`Scenarios list (${scenarios.length} scenarios)`);
  const stats = Object.fromEntries((dash?.scenarios || []).map((s: any) => [s.id, s]));
  const sorted = [...scenarios].sort((a: any, b: any) => b.likelihood * b.impact - a.likelihood * a.impact);

  return (
    <div className="page">
      <PageHead eyebrow={<><Siren size={14} /> Plan</>} title="Scenarios" sub="What could realistically happen to you, how bad it would be, and the plan for each."
        actions={<><Link className="btn" to="/recovery"><HandCoins size={16} /> Recovery & claims</Link><button className="btn" onClick={() => askAssistant('Based on my location and household, which emergency scenarios should I plan for? Add the most relevant ones with tailored steps.')}><Sparkles size={16} /> Suggest for me</button>
          <button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} /> Add scenario</button></>} />

      {scenarios.length === 0 ? (
        <div className="card"><Empty icon="🌪️" title="No scenarios yet" text="Start with the most likely: an extended power outage. Templates include ready-made action plans." action={<button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} /> Add scenario</button>} /></div>
      ) : (
        <div className="split">
          <Masonry className="auto">
            {sorted.map((s: any) => {
              const st = stats[s.id] || {};
              return (
                <Link key={s.id} to={`/scenarios/${s.id}`} className="card link col" style={{ gap: 12, ...(s.active ? { borderColor: 'var(--red)' } : {}) }}>
                  <div className="row">
                    <div className="icon-tile lg" style={{ background: riskColor(s.likelihood * s.impact) }}>{s.icon}</div>
                    <div className="grow"><h3 className="ellipsis">{s.name}</h3><div className="tiny muted">{STRATEGY[s.strategy]} · {s.duration_days} days</div></div>
                    {s.active && <span className="badge red">Active</span>}
                  </div>
                  <div className="row small">
                    <span className="badge">Likelihood {s.likelihood}/5</span><span className="badge">Impact {s.impact}/5</span>
                  </div>
                  <div>
                    <div className="row tiny muted" style={{ marginBottom: 5 }}><span className="grow">{st.prepDone ?? 0}/{st.prepSteps ?? 0} prep steps · supplies {pct(st.supply)}</span><b style={{ color: scoreColor(st.score) }}>{pct(st.score)}</b></div>
                    <Bar value={st.score ?? 0} cls={scoreBar(st.score)} thin />
                  </div>
                </Link>
              );
            })}
          </Masonry>
          <div className="card">
            <h2>Risk matrix</h2>
            <p className="tiny muted" style={{ margin: '4px 0 14px' }}>Top-right = plan for this first.</p>
            <div className="risk-matrix">
              {[5, 4, 3, 2, 1].map((imp) => [
                <div key={`y${imp}`} className="risk-axis">{imp}</div>,
                ...[1, 2, 3, 4, 5].map((lik) => (
                  <div key={`${lik}-${imp}`} className="risk-cell" style={{ background: riskColor(lik * imp) }}>
                    {scenarios.filter((s: any) => s.likelihood === lik && s.impact === imp).map((s: any) => <Link key={s.id} to={`/scenarios/${s.id}`} title={s.name}>{s.icon}</Link>)}
                  </div>
                )),
              ])}
              <div />
              {[1, 2, 3, 4, 5].map((l) => <div key={`x${l}`} className="risk-axis">{l}</div>)}
            </div>
            <div className="row tiny muted mt-8" style={{ justifyContent: 'space-between' }}><span>↑ Impact</span><span>Likelihood →</span></div>
          </div>
        </div>
      )}
      <StayOrGo />
      {adding && <AddScenario onClose={() => setAdding(false)} />}
    </div>
  );
}

export function StepRow({ st }: { st: any }) {
  return (
    <div className={`item-row ${st.done ? 'done' : ''}`}>
      <Check on={st.done} onChange={(v) => updateRow('scenario_steps', st.id, { done: v }).catch(toastError)} label={st.text} />
      <div className="grow">
        <InlineEdit className="title" value={st.text} onSave={(v) => updateRow('scenario_steps', st.id, { text: v }).catch(toastError)} />
        {st.assignee && <div className="meta"><span>👤 {st.assignee}</span></div>}
      </div>
      {st.priority !== 'normal' && <span className={`badge ${st.priority === 'critical' ? 'red' : st.priority === 'high' ? 'accent' : ''}`}>{st.priority}</span>}
      <div className="actions">
        <select className="input sm" style={{ width: 92 }} value={st.priority} onChange={(e) => updateRow('scenario_steps', st.id, { priority: e.target.value }).catch(toastError)} aria-label="Priority">
          {['critical', 'high', 'normal', 'low'].map((p) => <option key={p}>{p}</option>)}
        </select>
        <button className="icon-btn danger" aria-label="Delete step" onClick={async () => { try { const { batch } = await deleteRow('scenario_steps', st.id); toast('Step deleted', { batch }); } catch (e) { toastError(e); } }}><Trash2 size={15} /></button>
      </div>
    </div>
  );
}

function QuickAdd({ placeholder, onAdd }: { placeholder: string; onAdd: (text: string) => Promise<any> }) {
  const [v, setV] = useState('');
  return (
    <form className="quick-add" onSubmit={async (e) => { e.preventDefault(); if (!v.trim()) return; try { await onAdd(v.trim()); setV(''); } catch (x) { toastError(x); } }}>
      <input className="input sm" value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      <button className="btn sm" disabled={!v.trim()}><Plus size={14} /> Add</button>
    </form>
  );
}
export { QuickAdd };

export function ScenarioDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const logCount = useRows('crisis_log').filter((r: any) => r.scenario_id === Number(id)).length;
  const s = useRows('scenarios').find((x: any) => x.id === Number(id));
  const allSteps = useRows('scenario_steps');
  const lists = useRows('lists');
  const dash = useDashboard();
  const settings = useSettings();
  const [editing, setEditing] = useState(false);
  const [asTemplate, setAsTemplate] = useState(false);
  const [phase, setPhase] = useState<string>('all');
  const steps = useMemo(() => allSteps.filter((x: any) => x.scenario_id === Number(id)), [allSteps, id]);
  usePageContext(s ? `Scenario "${s.name}" (scenario id ${s.id}) with ${steps.length} plan steps` : 'Scenario');
  if (!s) return <div className="page"><Empty icon="🤷" title="Scenario not found" action={<Link className="btn" to="/scenarios">Back to scenarios</Link>} /></div>;
  const st = dash?.scenarios.find((x: any) => x.id === s.id) || {};
  const needs = dash?.readiness.needs;
  const waterDays: number = s.water_days > 0 ? Math.min(s.water_days, s.duration_days) : s.duration_days;
  const linked = lists.filter((l: any) => l.scenario_id === s.id);
  const unlinked = lists.filter((l: any) => l.scenario_id !== s.id);

  const remove = async () => {
    if (!(await confirmDialog(`Delete "${s.name}" and its ${steps.length} steps?`, { danger: true, ok: 'Delete', detail: 'You can undo right after.' }))) return;
    try { const { batch } = await deleteRow('scenarios', s.id); refresh(['scenario_steps', 'lists']); toast(`Deleted ${s.name}`, { batch }); nav('/scenarios'); } catch (e) { toastError(e); }
  };

  return (
    <div className="page">
      <PageHead back={{ to: '/scenarios', label: 'Scenarios' }} title={<span className="row" style={{ gap: 12 }}><span style={{ fontSize: 34 }}>{s.icon}</span>{s.name}</span>}
        sub={s.description}
        actions={<>
          <button className="btn" onClick={() => askAssistant(`Review my "${s.name}" plan (scenario id ${s.id}). Add any important missing steps for my household and location, and point out what I should do first.`)}><Sparkles size={16} /> Improve plan</button>
          <button className="btn icon" onClick={() => printOrSave(null, pdfName(s.name))} aria-label="Print"><Printer size={16} /></button>
          <button className="btn icon" onClick={() => setAsTemplate(true)} aria-label="Save as template" title="Save as template for new scenarios"><BookmarkPlus size={16} /></button>
          <button className="btn icon" onClick={() => setEditing(true)} aria-label="Edit"><Pencil size={16} /></button>
          <button className="btn icon danger" onClick={remove} aria-label="Delete"><Trash2 size={16} /></button>
        </>} />
      {asTemplate && <TemplateEditor type="scenario" onClose={() => setAsTemplate(false)} initial={{
        name: s.name, icon: s.icon, description: s.description || '',
        data: {
          category: s.category, likelihood: s.likelihood, impact: s.impact, duration_days: s.duration_days, water_days: s.water_days ?? undefined, strategy: s.strategy, triggers: s.triggers || '',
          steps: Object.fromEntries(PHASES.map((p) => [p.key, steps.filter((x: any) => x.phase === p.key).sort((a: any, b: any) => a.sort - b.sort).map((x: any) => ({ text: x.text, priority: x.priority }))])),
        },
      }} />}

      <div className={`card row wrap no-print`} style={{ marginBottom: 16, gap: 16, ...(s.active ? { borderColor: 'var(--red)', background: 'var(--red-soft)' } : {}) }}>
        <ShieldAlert color={s.active ? 'var(--red)' : 'var(--muted)'} />
        <div className="grow" style={{ minWidth: 200 }}>
          <div className="strong">{s.active ? 'Crisis mode is ON' : 'Crisis mode'}</div>
          <div className="small muted">{s.active ? 'This scenario is shown on the dashboard. Work through “When it hits” and “During”.' : 'Turn on when this is actually happening to pin the plan to your dashboard.'}</div>
        </div>
        <Switch on={s.active} onChange={(v) => updateRow('scenarios', s.id, { active: v }).then(() => toast(v ? 'Crisis mode on' : 'Crisis mode off')).catch(toastError)} label="Crisis mode" />
      </div>

      <div className="grid c4" style={{ marginBottom: 16 }}>
        <div className="card row" style={{ gap: 14 }}>
          <Ring value={st.score ?? 0} size={64} stroke={7} color={scoreColor(st.score)}><span className="num strong small">{pct(st.score)}</span></Ring>
          <div className="stat"><div className="k">Readiness</div><div className="s">{st.prepDone}/{st.prepSteps} prep done</div></div>
        </div>
        <div className="card stat"><div className="k">Duration</div><div className="v">{s.duration_days}<small>days</small></div><div className="s">{STRATEGY[s.strategy]}</div></div>
        <div className="card stat"><div className="k">Water for this</div><div className="v">{fmtNum(Math.min(needs?.water.daysCovered ?? 0, 999), 1)}<small>/ {waterDays} d</small></div><Bar thin value={(needs?.water.daysCovered ?? 0) / waterDays} cls={scoreBar((needs?.water.daysCovered ?? 0) / waterDays)} />{waterDays < s.duration_days && <div className="s">Stored water only · sustainable source after</div>}</div>
        <div className="card stat"><div className="k">Food for this</div><div className="v">{fmtNum(Math.min(needs?.food.daysCovered ?? 0, 999), 1)}<small>/ {s.duration_days} d</small></div><Bar thin value={(needs?.food.daysCovered ?? 0) / s.duration_days} cls={scoreBar((needs?.food.daysCovered ?? 0) / s.duration_days)} /></div>
      </div>

      {s.triggers && <div className="card tight" style={{ marginBottom: 16 }}><span className="strong small">⚡ Act when: </span><span className="small">{s.triggers}</span></div>}

      <div className="split">
        <div className="card flush">
          <div className="row" style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', overflowX: 'auto' }}>
            <div className="seg">
              <button className={phase === 'all' ? 'on' : ''} onClick={() => setPhase('all')}>All</button>
              {PHASES.map((p) => <button key={p.key} className={phase === p.key ? 'on' : ''} onClick={() => setPhase(p.key)}>{p.label} <span className="muted tiny">{steps.filter((x: any) => x.phase === p.key && x.done).length}/{steps.filter((x: any) => x.phase === p.key).length}</span></button>)}
            </div>
          </div>
          {PHASES.filter((p) => phase === 'all' || phase === p.key).map((p) => {
            const ps = steps.filter((x: any) => x.phase === p.key);
            return (
              <div key={p.key}>
                <div className="group-head">{p.label}<span className="n">{p.sub}</span></div>
                {ps.map((x: any) => <StepRow key={x.id} st={x} />)}
                <QuickAdd placeholder={`Add a "${p.label.toLowerCase()}" step…`} onAdd={(text) => createRow('scenario_steps', { scenario_id: s.id, phase: p.key, text })} />
              </div>
            );
          })}
        </div>

        <div className="col" style={{ gap: 16 }}>
          {(s.active || logCount > 0) && <CrisisLog scenarioId={s.id} />}
          <div className="card">
            <div className="card-head"><h3>Kits & lists for this</h3><ListChecks size={16} className="muted" /></div>
            {linked.length === 0 && <p className="small muted">Link the go-bags or checklists you’d use.</p>}
            {linked.map((l: any) => (
              <div key={l.id} className="row" style={{ padding: '6px 0' }}>
                <span>{l.icon}</span><Link to={`/lists/${l.id}`} className="grow small strong">{l.name}</Link>
                <button className="icon-btn" aria-label="Unlink" onClick={() => updateRow('lists', l.id, { scenario_id: null }).catch(toastError)}><Trash2 size={14} /></button>
              </div>
            ))}
            {unlinked.length > 0 && (
              <select className="select mt-8" value="" onChange={(e) => e.target.value && updateRow('lists', Number(e.target.value), { scenario_id: s.id }).catch(toastError)} aria-label="Link a list">
                <option value="">＋ Link a list…</option>
                {unlinked.map((l: any) => <option key={l.id} value={l.id}>{l.icon} {l.name}</option>)}
              </select>
            )}
          </div>
          {s.notes && <div className="card"><h3>Notes</h3><p className="small mt-8" style={{ whiteSpace: 'pre-wrap' }}>{s.notes}</p></div>}
          <div className="card small muted"><Link2 size={14} /> Supply coverage uses your whole inventory against this scenario’s {s.duration_days}-day duration{waterDays < s.duration_days ? `, with stored water counted for ${waterDays} days` : ''} ({settings.units}).</div>
        </div>
      </div>
      {editing && <RecordForm collection="scenarios" record={s} onClose={() => setEditing(false)} fields={['name', 'icon', 'category', 'description', 'likelihood', 'impact', 'duration_days', 'water_days', 'strategy', 'triggers', 'notes']} hints={WATER_HINT} />}
    </div>
  );
}

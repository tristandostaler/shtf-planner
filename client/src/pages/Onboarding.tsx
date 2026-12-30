import { useState } from 'react';
import { ArrowLeft, ArrowRight, Plus, X, Check as CheckIcon, Loader2 } from 'lucide-react';
import { getState, useMeta, useRows, useSettings, saveSettings, bootstrap } from '../lib/store';
import { api } from '../lib/api';
import { toastError, Seg } from '../components/ui';
import { DeepSeekCard } from './Settings';
import { KIND_EMOJI } from '../lib/format';

const KINDS = ['adult', 'senior', 'teen', 'child', 'infant', 'dog', 'cat', 'other_pet'];
const STEPS = ['Welcome', 'Household', 'Goals', 'Scenarios', 'Kits', 'Assistant', 'Tonight'];

const TONIGHT = ['Fill clean bottles with tap water', 'Write key phone numbers on paper', 'Choose an out-of-area contact', 'Agree on two meeting places', 'Find the water, gas and power shut-offs', 'Test every smoke and CO alarm', 'Put shoes and a light by every bed', 'Photograph rooms, ID and insurance papers'];

function Pick({ on, onClick, icon, title, sub }: { on: boolean; onClick: () => void; icon: string; title: string; sub?: string }) {
  return (
    <button type="button" onClick={onClick} className="card link row" style={{ textAlign: 'left', padding: 12, boxShadow: 'none', borderColor: on ? 'var(--accent)' : undefined, background: on ? 'var(--accent-soft)' : 'var(--surface-2)' }} aria-pressed={on}>
      <span style={{ fontSize: 24 }}>{icon}</span>
      <div className="grow"><div className="strong small">{title}</div>{sub && <div className="tiny muted" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{sub}</div>}</div>
      <span className={`check ${on ? 'on' : ''}`} style={{ pointerEvents: 'none' }}><CheckIcon size={15} strokeWidth={3.2} /></span>
    </button>
  );
}

export default function Onboarding() {
  const meta = useMeta();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  // Run again from Settings: it starts from the plan as it is, and only adds what is chosen here.
  const current = useSettings();
  const already = useRows('members');
  const [again] = useState(() => ['members', 'lists', 'inventory', 'scenarios'].some((n) => getState().data[n]?.length));
  const [settings, setSettings] = useState<any>(again ? Object.fromEntries(['household_name', 'units', 'location', 'climate', 'housing', 'target_days', 'cash_target', 'monthly_expenses', 'currency'].map((k) => [k, current[k] ?? ''])) : { household_name: 'My Household', units: navigator.language === 'en-US' ? 'imperial' : 'metric', location: '', climate: 'temperate', housing: 'house', target_days: 14, cash_target: 500, monthly_expenses: 0, currency: navigator.language === 'en-US' ? 'USD' : 'USD' });
  const [members, setMembers] = useState<any[]>(again ? [] : [{ name: 'Me', kind: 'adult' }]);
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState('adult');
  const [scen, setScen] = useState<Set<string>>(new Set(again ? [] : ['power_outage', 'winter_storm', 'economic']));
  const [perPersonBag, setPerPersonBag] = useState(!again);
  const [lists, setLists] = useState<Set<string>>(new Set(again ? [] : ['car', 'first_aid', 'grab_and_go', 'power_kit']));
  const [tonight, setTonight] = useState(!again);
  const [bundles, setBundles] = useState<Set<string>>(new Set(again ? [] : ['documents', 'tasks', 'skills', 'inventory', 'devices']));
  const S = (k: string, v: any) => setSettings((s: any) => ({ ...s, [k]: v }));
  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, k: string) => { const n = new Set(set); n.has(k) ? n.delete(k) : n.add(k); setter(n); };
  const everyone = [...already, ...members];
  const isPet = (m: any) => ['dog', 'cat', 'other_pet'].includes(m.kind);
  const people = everyone.filter((m) => !isPet(m));
  const hasPets = members.some(isPet);
  const hasInfant = members.some((m) => m.kind === 'infant');

  const finish = async () => {
    setBusy(true);
    try {
      const l = [...lists].filter((k) => k !== 'bob72').map((key) => ({ key }));
      if (perPersonBag) for (const p of people) l.unshift({ key: 'bob72', owner: p.name } as any);
      if (tonight && !lists.has('tonight')) l.unshift({ key: 'tonight' });
      if (hasPets && !lists.has('pet')) l.push({ key: 'pet' });
      if (hasInfant && !lists.has('baby')) l.push({ key: 'baby' });
      await api('/onboarding', { body: { settings, members, scenarios: [...scen], lists: l, bundles: [...bundles] } });
      await bootstrap();
    } catch (e) { toastError(e); setBusy(false); }
  };

  const addMember = () => { if (!newName.trim()) return; setMembers([...members, { name: newName.trim(), kind: newKind }]); setNewName(''); };

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '24px 14px 40px' }}>
      <div style={{ width: 'min(760px, 100%)' }}>
        <div className="row" style={{ marginBottom: 18 }}>
          <img src="icon.svg" width="36" height="36" alt="" />
          <div className="brand-name">Ready</div>
          <span className="spacer" />
          <span className="small muted">Step {step + 1} of {STEPS.length}</span>
        </div>
        <div className="row" style={{ gap: 6, marginBottom: 18 }}>
          {STEPS.map((s, i) => <div key={s} style={{ flex: 1, height: 4, borderRadius: 99, background: i <= step ? 'var(--accent)' : 'var(--surface-3)', transition: 'background .3s' }} />)}
        </div>
        <div className="card" style={{ padding: 'clamp(18px, 4vw, 32px)' }} key={step}>
          {step === 0 && (
            <div className="col" style={{ gap: 18 }}>
              <div>
                <h1>Let’s get you ready.</h1>
                <p className="muted mt-8">In a few steps Ready will build your plan: scenarios with action plans, go-bags, a documents-to-print checklist, supply targets sized to your household, and a maintenance schedule. You can change everything later — or ask the assistant to.</p>
                {again && <p className="small mt-8">You already have a plan. Nothing in it is removed: your answers here change the settings shown, and what you pick is added to it.</p>}
              </div>
              <div className="form-grid">
                <div className="field full"><label htmlFor="o-name">Household name</label><input id="o-name" className="input" value={settings.household_name} onChange={(e) => S('household_name', e.target.value)} /></div>
                <div className="field"><label htmlFor="o-loc">City / region</label><input id="o-loc" className="input" placeholder="e.g. Montréal, QC" value={settings.location} onChange={(e) => S('location', e.target.value)} /><span className="hint">Used to tailor hazards and advice.</span></div>
                <div className="field"><label>Units</label><Seg value={settings.units} onChange={(v) => S('units', v)} options={[{ value: 'imperial', label: 'Imperial' }, { value: 'metric', label: 'Metric' }]} /></div>
                <div className="field"><label htmlFor="o-cli">Climate</label><select id="o-cli" className="select" value={settings.climate} onChange={(e) => S('climate', e.target.value)}>{['temperate', 'hot', 'cold', 'arid', 'tropical'].map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}</select></div>
                <div className="field"><label htmlFor="o-h">Housing</label><select id="o-h" className="select" value={settings.housing} onChange={(e) => S('housing', e.target.value)}>{['house', 'apartment', 'rural', 'mobile', 'other'].map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}</select></div>
              </div>
            </div>
          )}
          {step === 1 && (
            <div className="col" style={{ gap: 16 }}>
              <div><h1>Who are you planning for?</h1><p className="muted mt-8">Everyone in the household, including pets. This sizes your food, water and kits.</p></div>
              <div className="col" style={{ gap: 8 }}>
                {already.map((m: any) => (
                  <div key={`a${m.id}`} className="row card tight" style={{ boxShadow: 'none', background: 'var(--surface-2)' }}>
                    <span style={{ fontSize: 22 }}>{KIND_EMOJI[m.kind]}</span><span className="grow">{m.name}</span><span className="tiny muted">already in your plan</span>
                  </div>
                ))}
                {members.map((m, i) => (
                  <div key={i} className="row card tight" style={{ boxShadow: 'none', background: 'var(--surface-2)' }}>
                    <span style={{ fontSize: 22 }}>{KIND_EMOJI[m.kind]}</span>
                    <input className="input sm grow" value={m.name} onChange={(e) => setMembers(members.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} aria-label="Name" />
                    <select className="input sm" style={{ width: 120 }} value={m.kind} onChange={(e) => setMembers(members.map((x, j) => (j === i ? { ...x, kind: e.target.value } : x)))} aria-label="Type">{KINDS.map((k) => <option key={k} value={k}>{k.replace('_', ' ')}</option>)}</select>
                    <button className="icon-btn" onClick={() => setMembers(members.filter((_, j) => j !== i))} aria-label="Remove"><X size={16} /></button>
                  </div>
                ))}
              </div>
              <form className="row" onSubmit={(e) => { e.preventDefault(); addMember(); }}>
                <input className="input grow" placeholder="Name (e.g. Sam, Rex)" value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="New member name" />
                <select className="select" style={{ width: 130 }} value={newKind} onChange={(e) => setNewKind(e.target.value)} aria-label="New member type">{KINDS.map((k) => <option key={k} value={k}>{KIND_EMOJI[k]} {k.replace('_', ' ')}</option>)}</select>
                <button className="btn" disabled={!newName.trim()}><Plus size={16} /> Add</button>
              </form>
            </div>
          )}
          {step === 2 && (
            <div className="col" style={{ gap: 18 }}>
              <div><h1>Set your goals</h1><p className="muted mt-8">How long should your household be able to live without stores, power or running water?</p></div>
              <div className="chips">{[3, 7, 14, 30, 90].map((d) => <button key={d} className={`chip ${settings.target_days === d ? 'on' : ''}`} onClick={() => S('target_days', d)} style={{ height: 40, padding: '0 16px' }}>{d} days{d === 3 ? ' · minimum' : d === 14 ? ' · recommended' : ''}</button>)}</div>
              <div className="form-grid">
                <div className="field"><label htmlFor="o-cash">Emergency cash goal</label><input id="o-cash" className="input" type="number" value={settings.cash_target} onChange={(e) => S('cash_target', Number(e.target.value))} /></div>
                <div className="field"><label htmlFor="o-cur">Currency</label><input id="o-cur" className="input" value={settings.currency} onChange={(e) => S('currency', e.target.value.toUpperCase().slice(0, 3))} /></div>
                <div className="field full"><label htmlFor="o-exp">Essential monthly spending (optional)</label><input id="o-exp" className="input" type="number" value={settings.monthly_expenses} onChange={(e) => S('monthly_expenses', Number(e.target.value))} /><span className="hint">Used for economic-crisis planning.</span></div>
              </div>
            </div>
          )}
          {step === 3 && (
            <div className="col" style={{ gap: 16 }}>
              <div><h1>What are you preparing for?</h1><p className="muted mt-8">Pick the scenarios that matter where you live. Each comes with a before / during / after action plan.</p></div>
              <div className="grid c2" style={{ gap: 8 }}>
                {meta.templates.scenarios.filter((t: any) => !t.hidden).map((t: any) => <Pick key={t.key} on={scen.has(t.key)} onClick={() => toggle(scen, setScen, t.key)} icon={t.icon} title={t.name} sub={t.description} />)}
              </div>
            </div>
          )}
          {step === 4 && (
            <div className="col" style={{ gap: 16 }}>
              <div><h1>Kits & checklists</h1><p className="muted mt-8">Starter lists you can check off as you pack. Everything is editable.</p></div>
              <Pick on={perPersonBag} onClick={() => setPerPersonBag(!perPersonBag)} icon="🎒" title={`72-hour go-bag for each person (${people.length})`} sub="The single most important kit." />
              <div className="grid c2" style={{ gap: 8 }}>
                {meta.templates.lists.filter((t: any) => !t.hidden && t.key !== 'bob72' && t.key !== 'tonight' && t.key !== 'recovery' && (t.key !== 'pet' || everyone.some(isPet)) && (t.key !== 'baby' || everyone.some((m) => m.kind === 'infant'))).map((t: any) => <Pick key={t.key} on={lists.has(t.key) || (t.key === 'pet' && hasPets) || (t.key === 'baby' && hasInfant)} onClick={() => toggle(lists, setLists, t.key)} icon={t.icon} title={t.name} sub={`${t.items} items`} />)}
              </div>
              <h3 className="mt-8">Also set up</h3>
              <div className="grid c2" style={{ gap: 8 }}>
                {meta.templates.bundles.map((b: any) => <Pick key={b.key} on={bundles.has(b.key)} onClick={() => toggle(bundles, setBundles, b.key)} icon={({ documents: '📄', tasks: '🗓️', skills: '🎓', inventory: '🥫', devices: '🔦' } as any)[b.key]} title={b.label} sub={b.desc} />)}
              </div>
            </div>
          )}
          {step === 5 && (
            <div className="col" style={{ gap: 16 }}>
              <div><h1>Your AI assistant <span className="badge">optional</span></h1><p className="muted mt-8">Connect DeepSeek and the assistant can read and change everything in Ready: “add 30 gallons of water”, “what documents am I missing?”, “check off Sam’s go-bag”. You can do this later in Settings.</p></div>
              <DeepSeekCard />
            </div>
          )}
          {step === 6 && (
            <div className="col" style={{ gap: 16 }}>
              <div><h1>Start tonight</h1><p className="muted mt-8">Eight things that cost nothing and take one evening. They fix what goes wrong first in most emergencies.</p></div>
              <ol className="small" style={{ margin: 0, paddingLeft: 22, display: 'grid', gap: 7 }}>
                {TONIGHT.map((x) => <li key={x}>{x}</li>)}
              </ol>
              <Pick on={tonight} onClick={() => setTonight(!tonight)} icon="🌙" title="Add this as a checklist" sub="You will find it under Lists & kits, ready to check off." />
            </div>
          )}
        </div>
        <div className="row" style={{ marginTop: 16 }}>
          {step > 0 && <button className="btn ghost" onClick={() => setStep(step - 1)}><ArrowLeft size={16} /> Back</button>}
          {again && <button className="btn ghost" disabled={busy} onClick={() => saveSettings({ onboarded: true }).catch(toastError)}>Cancel, keep my plan as it is</button>}
          <span className="spacer" />
          {step < STEPS.length - 1
            ? <button className="btn primary lg" onClick={() => setStep(step + 1)} disabled={step === 1 && everyone.length === 0}>Continue <ArrowRight size={16} /></button>
            : <button className="btn primary lg" onClick={finish} disabled={busy}>{busy ? <Loader2 className="spin" size={16} /> : <CheckIcon size={16} />} Build my plan</button>}
        </div>
      </div>
    </div>
  );
}

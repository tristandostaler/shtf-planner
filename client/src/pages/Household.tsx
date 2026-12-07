import { useEffect, useState } from 'react';
import { Plus, Pencil, Users, Sparkles, Pill } from 'lucide-react';
import { useRows, useSettings, useMeta, saveSettings, useDashboard } from '../lib/store';
import { PageHead, Empty, toast, toastError } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { KIND_EMOJI, fmtNum, fmtVolume } from '../lib/format';
import { askAssistant, usePageContext } from '../App';

export function SettingField({ k, label, type = 'text', options, hint, suffix, normalize }: { k: string; label: string; type?: string; options?: string[]; hint?: string; suffix?: string; normalize?: (v: string) => string }) {
  const s = useSettings();
  const [v, setV] = useState<any>(s[k] ?? '');
  useEffect(() => { if (document.activeElement?.id !== `s-${k}`) setV(s[k] ?? ''); }, [s[k]]);
  const commit = async (val: any) => {
    if (val === s[k]) return;
    try { const { batch } = await saveSettings({ [k]: val }); toast(`${label} updated`, { batch }); } catch (e) { toastError(e); }
  };
  return (
    <div className="field">
      <label htmlFor={`s-${k}`}>{label}</label>
      {options ? (
        <select id={`s-${k}`} className="select" value={s[k] ?? ''} onChange={(e) => commit(e.target.value)}>
          {options.map((o) => <option key={o} value={o}>{o[0].toUpperCase() + o.slice(1)}</option>)}
        </select>
      ) : (
        <div className="row" style={{ gap: 6 }}>
          <input id={`s-${k}`} className="input" type={type} inputMode={type === 'number' ? 'decimal' : undefined} value={v}
            onChange={(e) => setV(e.target.value)} onBlur={() => { const val = type === 'number' ? Number(v) || 0 : normalize ? normalize(String(v)) : v; setV(val); commit(val); }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
          {suffix && <span className="muted small">{suffix}</span>}
        </div>
      )}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export default function Household() {
  const members = useRows('members');
  const meta = useMeta();
  const s = useSettings();
  const dash = useDashboard();
  const [edit, setEdit] = useState<any>(null);
  usePageContext(`Household page: ${members.length} members`);
  const climate = ['hot', 'arid', 'tropical'].includes(s.climate) ? 1.5 : 1;
  const n = dash?.readiness.needs;

  return (
    <div className="page">
      <PageHead eyebrow={<><Users size={14} /> Plan</>} title="Household" sub="Everyone your plan must support. Each person and pet sets how much food and water you need."
        actions={<><button className="btn" onClick={() => askAssistant('Look at my household members and suggest special supplies for each (medications, infant, elderly, pets). Add anything missing to my lists.')}><Sparkles size={16} /> Tailor supplies</button>
          <button className="btn primary" onClick={() => setEdit({})}><Plus size={16} /> Add member</button></>} />

      {n && (
        <div className="grid c4" style={{ marginBottom: 16 }}>
          <div className="card stat"><div className="k">People</div><div className="v">{n.household.people}</div></div>
          <div className="card stat"><div className="k">Pets</div><div className="v">{n.household.pets}</div></div>
          <div className="card stat"><div className="k">Calories / day</div><div className="v">{fmtNum(n.household.kcalPerDay, 0)}</div></div>
          <div className="card stat"><div className="k">Water / day</div><div className="v" style={{ fontSize: 24 }}>{fmtVolume(n.household.waterLPerDay, s.units)}</div><div className="s">{climate > 1 ? `×${climate} for ${s.climate} climate` : 'Drinking + basic hygiene'}</div></div>
        </div>
      )}

      {members.length === 0 ? (
        <div className="card"><Empty icon="👪" title="No members yet" text="Add the people and pets in your household so Ready can size your water, food and kits." action={<button className="btn primary" onClick={() => setEdit({})}><Plus size={16} /> Add member</button>} /></div>
      ) : (
        <div className="grid auto">
          {members.map((m: any) => {
            const d = meta.kindDefaults[m.kind] || meta.kindDefaults.adult;
            return (
              <div key={m.id} className="card link" onClick={() => setEdit(m)}>
                <div className="row">
                  <div className="icon-tile lg">{KIND_EMOJI[m.kind] || '🧑'}</div>
                  <div className="grow">
                    <h3>{m.name}</h3>
                    <div className="small muted">{m.kind.replace('_', ' ')}{m.age ? ` · ${m.age} yrs` : ''}{m.blood_type ? ` · ${m.blood_type}` : ''}</div>
                  </div>
                  <button className="icon-btn" aria-label="Edit"><Pencil size={16} /></button>
                </div>
                <div className="row mt-16" style={{ gap: 18 }}>
                  <div className="stat"><div className="k">kcal/day</div><div className="num strong">{fmtNum(m.calories_per_day || d.kcal, 0)}</div></div>
                  <div className="stat"><div className="k">water/day</div><div className="num strong">{fmtVolume(m.water_l_per_day || d.water * climate, s.units)}</div></div>
                </div>
                {(m.medications || m.medical || m.allergies) && (
                  <div className="col mt-16" style={{ gap: 4 }}>
                    {m.medications && <div className="small row" style={{ alignItems: 'flex-start', gap: 6 }}><Pill size={14} style={{ marginTop: 3 }} color="var(--accent)" /><span>{m.medications}</span></div>}
                    {m.medical && <div className="small muted">⚕️ {m.medical}</div>}
                    {m.allergies && <div className="small muted">⚠️ Allergies: {m.allergies}</div>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="card mt-24">
        <div className="card-head"><h2>Household profile</h2></div>
        <div className="form-grid">
          <SettingField k="household_name" label="Household name" />
          <SettingField k="location" label="Location / region" hint="Helps the assistant tailor advice to local hazards." />
          <SettingField k="climate" label="Climate" options={['temperate', 'hot', 'cold', 'arid', 'tropical']} hint="Hot climates need ~1.5× water." />
          <SettingField k="housing" label="Housing" options={['house', 'apartment', 'rural', 'mobile', 'other']} />
          <SettingField k="target_days" label="Self-sufficiency goal" type="number" suffix="days" hint="FEMA suggests 3 days minimum; 14+ days is a robust goal." />
          <SettingField k="units" label="Units" options={['imperial', 'metric']} />
        </div>
      </div>

      {edit && <RecordForm collection="members" record={edit.id ? edit : undefined} onClose={() => setEdit(null)}
        fields={['name', 'kind', 'age', 'blood_type', 'medications', 'medical', 'allergies', 'calories_per_day', 'water_l_per_day', 'notes']} />}
    </div>
  );
}

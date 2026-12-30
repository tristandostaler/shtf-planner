import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Pencil, Users, Sparkles, Pill, Car } from 'lucide-react';
import { useRows, useSettings, useMeta, saveSettings, useDashboard } from '../lib/store';
import { PageHead, Empty, toast, toastError, Masonry } from '../components/ui';
import { RecordForm, RecordView } from '../components/RecordForm';
import { MemberPhoto } from '../components/MemberPhoto';
import { KIND_EMOJI, fmtNum, fmtVolume, ageLabel, daysUntil, medicationOnHand, todayStr, cardContacts, contactIds, CARD_CONTACTS_MAX } from '../lib/format';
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

/** Medications of one member: what is on hand and how many days it lasts. Clicks here edit the medication, not the member. */
function MedicationList({ meds, goalDays, onEdit, onAdd }: { meds: any[]; goalDays: number; onEdit: (m: any) => void; onAdd: () => void }) {
  return (
    <div className="mt-16" onClick={(e) => e.stopPropagation()}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 2 }}>
        <div className="k small strong"><Pill size={14} style={{ verticalAlign: -2, marginRight: 4 }} color="var(--accent)" />Medications</div>
        <button className="btn ghost sm" onClick={onAdd}><Plus size={14} /> Add</button>
      </div>
      {meds.length === 0 && <div className="small muted">None listed yet.</div>}
      {meds.map((x) => {
        const onHand = medicationOnHand(x);
        const days = x.per_day > 0 ? onHand / x.per_day : null;
        const left = daysUntil(x.expiry_date);
        const cls = days == null ? '' : days < 7 ? 'red' : days < goalDays ? 'yellow' : 'green';
        return (
          <div key={x.id} className="item-row" style={{ cursor: 'pointer', padding: '8px 0' }} onClick={() => onEdit(x)}>
            <div className="grow">
              <div className="title">{x.name}{x.dose ? <span className="muted small" style={{ fontWeight: 400 }}> · {x.dose}</span> : null}</div>
              <div className="meta">
                <span title={x.counted_on ? `${fmtNum(x.qty, 2)} counted on ${x.counted_on}` : undefined}>{fmtNum(onHand, 1)} {x.unit || ''} on hand</span>
                {x.per_day > 0 && <span>{fmtNum(x.per_day, 2)}/day</span>}
                {left != null && left < 0 && <span className="badge red">expired</span>}
                {left != null && left >= 0 && left <= 30 && <span className="badge yellow">expires in {left} d</span>}
              </div>
            </div>
            {days != null && <span className={`badge ${cls}`} title={`${goalDays}-day goal`}>{fmtNum(days, 0)} d</span>}
          </div>
        );
      })}
    </div>
  );
}

const PET_KINDS = ['dog', 'cat', 'other_pet'];

// Tap contacts to put them on wallet cards, in the order tapped. `fixed` are already on every card (household defaults).
function ContactPicker({ value, onChange, contacts, fixed = [], hint }: { value: number[]; onChange: (ids: number[]) => void; contacts: any[]; fixed?: number[]; hint: string }) {
  if (!contacts.length) return <div className="small muted">Add contacts on the <Link to="/comms" style={{ color: 'var(--accent)' }}>Comms</Link> page first.</div>;
  const order = [...fixed, ...value.filter((id) => !fixed.includes(id))];
  const full = order.length >= CARD_CONTACTS_MAX;
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="chips">
        {contacts.map((c) => {
          const isFixed = fixed.includes(c.id);
          const i = order.indexOf(c.id);
          const on = i >= 0;
          const off = isFixed || (!on && full);
          const cut = i >= CARD_CONTACTS_MAX;
          return (
            <button key={c.id} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} disabled={off}
              title={isFixed ? 'On every card: change this under Wallet cards on the Household page' : undefined}
              style={off ? { opacity: isFixed ? 0.75 : 0.5, cursor: 'default' } : cut ? { opacity: 0.6, textDecoration: 'line-through' } : undefined}
              onClick={() => onChange(on ? value.filter((x) => x !== c.id) : [...value, c.id])}>
              {on && !cut && <span className="n">{i + 1}.</span>}{c.is_ice ? '★ ' : ''}{c.name}{c.relation ? ` (${c.relation})` : ''}{isFixed && <span className="n">everyone</span>}{cut && <span className="n">not printed</span>}
            </button>
          );
        })}
      </div>
      <div className="tiny muted">{hint}</div>
    </div>
  );
}

function autoHint(contacts: any[], s: any) {
  return `Automatic: ${cardContacts({}, contacts, { ...s, card_contacts_all: [] }).map((c) => c.name).join(', ')} (ICE contacts first, then A to Z).`;
}

function CardContactsEditor({ draft, set, contacts, s }: { draft: any; set: (k: string, v: any) => void; contacts: any[]; s: any }) {
  const fixed = contactIds(s.card_contacts_all, contacts);
  const own = contactIds(draft.card_contacts, contacts).filter((id) => !fixed.includes(id));
  const hint = !fixed.length && !own.length ? `${autoHint(contacts, s)} Tap contacts to choose your own.`
    : `Printed in this order, up to ${CARD_CONTACTS_MAX}.${fixed.length ? ' Contacts marked "everyone" are on every card.' : ''} Tap again to remove.`;
  return <ContactPicker value={own} onChange={(ids) => set('card_contacts', ids)} contacts={contacts} fixed={fixed} hint={hint} />;
}

function HouseholdCardContacts({ contacts, s }: { contacts: any[]; s: any }) {
  const value = contactIds(s.card_contacts_all, contacts);
  const save = async (ids: number[]) => {
    try { const { batch } = await saveSettings({ card_contacts_all: ids }); toast('Saved', { batch }); } catch (e) { toastError(e); }
  };
  return <ContactPicker value={value} onChange={save} contacts={contacts}
    hint={value.length ? `Printed first on every person's card, in this order. Add more per person by editing them above (up to ${CARD_CONTACTS_MAX} in all).` : `${autoHint(contacts, s)} Tap contacts to put them on every person's card.`} />;
}

/** The form of a medication shows what is left today. Saving keeps the count of the day it was made, unless the quantity, its day or the pace changed. */
function recount(m: any) {
  if (!m?.id || !(m.per_day > 0) || !m.counted_on) return {};
  const left = medicationOnHand(m);
  return {
    shown: { qty: left },
    beforeSave: async (payload: any) => {
      if (payload.counted_on !== m.counted_on) return payload;
      if (payload.qty === left && payload.per_day === m.per_day) return { ...payload, qty: m.qty };
      return { ...payload, counted_on: todayStr() };
    },
  };
}

export default function Household() {
  const contacts = useRows('contacts');
  const members = useRows('members');
  const medications = useRows('medications');
  const [medEdit, setMedEdit] = useState<any>(null);
  const [params, setParams] = useSearchParams();
  const medId = Number(params.get('med')) || null;
  useEffect(() => {
    if (!medId) return;
    const med = medications.find((x: any) => x.id === medId);
    if (!med) return;
    setMedEdit({ record: med });
    setParams({}, { replace: true });
  }, [medId, medications]);
  const vehicles = useRows('vehicles');
  const [vehEdit, setVehEdit] = useState<any>(null);
  const meta = useMeta();
  const s = useSettings();
  const dash = useDashboard();
  const [edit, setEdit] = useState<any>(null);
  const [view, setView] = useState<any>(null);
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
        <Masonry className="auto">
          {members.map((m: any) => {
            const d = meta.kindDefaults[m.kind] || meta.kindDefaults.adult;
            const mn = n?.household.memberNeeds?.[m.id];
            const kind: string = mn?.kind || m.kind;
            const kcal = mn?.kcal ?? (m.calories_per_day || d.kcal);
            const water = mn?.waterL ?? (m.water_l_per_day || d.water * climate);
            return (
              <div key={m.id} className="card link" onClick={() => setView(m)}>
                <div className="row">
                  <div className="icon-tile lg">{KIND_EMOJI[kind] || '🧑'}</div>
                  <div className="grow">
                    <h3>{m.name}</h3>
                    <div className="small muted">{kind.replace('_', ' ')}{ageLabel(m) ? ` · ${ageLabel(m)}` : ''}{m.weight_kg ? ` · ${fmtNum(m.weight_kg, 1)} kg` : ''}{m.blood_type ? ` · ${m.blood_type}` : ''}</div>
                  </div>
                  <button className="icon-btn" aria-label="Edit" onClick={(e) => { e.stopPropagation(); setEdit(m); }}><Pencil size={16} /></button>
                </div>
                <div className="row mt-16" style={{ gap: 18 }}>
                  <div className="stat"><div className="k">kcal/day</div><div className="num strong">{fmtNum(kcal, 0)}</div>{mn && <div className="small muted">{mn.kcalBasis === 'formula' ? 'from weight' : mn.kcalBasis === 'override' ? 'set by hand' : 'add a weight'}</div>}</div>
                  <div className="stat"><div className="k">water/day</div><div className="num strong">{fmtVolume(water, s.units)}</div></div>
                </div>
                <MedicationList meds={medications.filter((x: any) => x.member_id === m.id)} goalDays={n?.days ?? s.target_days ?? 14}
                  onEdit={(x) => setMedEdit({ record: x })} onAdd={() => setMedEdit({ defaults: { member_id: m.id, counted_on: todayStr() } })} />
                {(m.medications || m.medical || m.allergies) && (
                  <div className="col mt-16" style={{ gap: 4 }}>
                    {m.medications && <div className="small muted">💊 {m.medications}</div>}
                    {m.medical && <div className="small muted">⚕️ {m.medical}</div>}
                    {m.allergies && <div className="small muted">⚠️ Allergies: {m.allergies}</div>}
                  </div>
                )}
              </div>
            );
          })}
        </Masonry>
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

      <div className="card mt-24">
        <div className="card-head"><h2>Wallet cards</h2><Link to="/binder" className="btn sm">Print binder</Link></div>
        <p className="small muted" style={{ marginTop: 0 }}>Contacts listed under "If found or hurt, call" on everyone's wallet card.</p>
        <HouseholdCardContacts contacts={contacts} s={s} />
      </div>

      <div className="card flush mt-24">
        <div className="card-head" style={{ padding: '16px 16px 4px' }}><h2>Vehicles</h2><button className="btn sm" onClick={() => setVehEdit({})}><Plus size={14} /> Add vehicle</button></div>
        {vehicles.length === 0 ? <p className="small muted" style={{ padding: '4px 16px 16px' }}>Add the vehicles you could evacuate in: fuel type, tank size and consumption.</p> : (
          <div className="rows">{vehicles.map((v: any) => (
            <div key={v.id} className="item-row" style={{ cursor: 'pointer' }} onClick={() => setVehEdit(v)}>
              <span style={{ fontSize: 22 }}>{v.fuel === 'electric' ? '🔌' : '🚙'}</span>
              <div className="grow"><div className="title">{v.name}</div><div className="meta"><span>{v.fuel}</span><span>{v.tank_l || '?'} {v.fuel === 'electric' ? 'kWh' : 'L'} · {v.l_per_100km || '?'} /100 km</span></div></div>
              <Pencil size={14} className="muted" />
            </div>
          ))}</div>
        )}
        <p className="tiny muted" style={{ padding: '8px 16px 14px' }}><Car size={12} style={{ verticalAlign: -1 }} /> See how far each one gets you in <Link to="/tools?t=range" style={{ color: 'var(--accent)' }}>Field tools → Bug-out range</Link>.</p>
      </div>

      {view && <RecordView collection="members" record={view} onClose={() => setView(null)}
        fields={['kind', 'birth_date', 'age', 'sex', 'weight_kg', 'activity', 'blood_type', 'medications', 'medical', 'allergies', 'calories_per_day', 'water_l_per_day', 'notes']}
        top={<MemberPhoto memberId={view.id} />} onEdit={() => { setEdit(view); setView(null); }} />}

      {edit && <RecordForm collection="members" record={edit.id ? edit : undefined} onClose={() => setEdit(null)}
        fields={['name', 'kind', 'birth_date', ...(edit.age && !edit.birth_date ? ['age'] : []), 'sex', 'weight_kg', 'activity', 'blood_type', ...(edit.medications ? ['medications'] : []), 'medical', 'allergies', 'card_contacts', 'calories_per_day', 'water_l_per_day', 'notes']}
        visible={(f, draft) => !['sex', 'card_contacts'].includes(f) || !PET_KINDS.includes(draft.kind)}
        custom={{ card_contacts: (draft, set) => <CardContactsEditor draft={draft} set={set} contacts={contacts} s={s} /> }}
        hints={{ medications: 'Old free-text note. Add each medication with how much you have using Add on the member card, then clear this.', weight_kg: 'Daily calories are calculated from weight, age and activity. Leave empty to use a typical value.', birth_date: 'Age is worked out from this. An estimate is fine for a rescue pet.', calories_per_day: 'Only to override the calculated value.', card_contacts: 'Who is listed under "If found or hurt, call" on this person\'s wallet card in the binder, after the contacts set for everyone.' }} />}

      {vehEdit && <RecordForm collection="vehicles" record={vehEdit.id ? vehEdit : undefined} onClose={() => setVehEdit(null)} />}

      {medEdit && <RecordForm collection="medications" record={medEdit.record} {...recount(medEdit.record)} defaults={medEdit.defaults || {}} onClose={() => setMedEdit(null)}
        fields={['name', 'dose', 'qty', 'unit', 'per_day', 'counted_on', 'expiry_date', 'notes']}
        hints={{
          qty: medEdit.record?.id && medEdit.record.per_day > 0 && medEdit.record.counted_on
            ? 'What should be left today. Correct it if you count something else.'
            : 'How much you have now. It goes down by the amount taken per day.',
          per_day: 'Fractions work: 0.5 = one every 2 days.',
          counted_on: 'The quantity counts down from this day. Set to today when you change the quantity.',
        }} />}
    </div>
  );
}

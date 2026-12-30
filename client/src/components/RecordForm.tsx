import { useMemo, useState } from 'react';
import { Trash2, Sparkles, Loader2, Pencil } from 'lucide-react';
import { api, uid } from '../lib/api';
import { Modal, Switch, toast, toastError, confirmDialog } from './ui';
import { createRow, updateRow, deleteRow, useMeta, useRows } from '../lib/store';
import { relDate } from '../lib/format';
import { PositionInput } from './PositionInput';

const LABELS: Record<string, string> = {
  follow_up: 'Follow up on', reference: 'Claim / receipt number', resolved: 'Settled, reimbursed or done', at: 'When',
  photo_id: 'Photo', qty: 'Quantity', target_qty: 'Target quantity', calories_per_unit: 'Calories per unit (kcal)', volume_l: 'Liters per unit',
  battery_type: 'Battery type', expiry_date: 'Expiry date', purchased_date: 'Purchased', cost_per_unit: 'Cost per unit',
  birth_date: 'Date of birth', weight_kg: 'Weight (kg)', calories_per_day: 'Calories / day (override)', water_l_per_day: 'Water / day (L)', blood_type: 'Blood type', duration_days: 'Self-sufficient for (days)', water_days: 'Stored water for (days)',
  in_go_bag: 'Copy in go-bag', digital_backup: 'Encrypted digital backup', in_safe: 'Kept in a safe', not_needed: 'Checks that apply', last_reviewed: 'Last reviewed', is_ice: 'ICE contact (in case of emergency)', card_contacts: 'Wallet card contacts',
  alt_phone: 'Alternate phone', waypoint_id: 'Map place', distance_km: 'Distance (km)', interval_days: 'Repeat every (days)', due_date: 'Due date', last_done: 'Last done',
  target_level: 'Target level (0–5)', level: 'Current level (0–5)', last_practiced: 'Last practiced', batteries_per_set: 'Batteries per set',
  capacity_wh: 'Capacity (Wh)', output_w: 'AC output (W)', surge_w: 'Surge / peak (W)', usable_percent: 'Usable after losses (%)',
  charge_percent: 'Charge now (%)', solar_input_w: 'Max solar input (W)', solar_panel_w: 'Solar panels you own (W)', generator_charging: 'Recharge from the generator', ac_charge_w: 'AC charging (W)', inventory_id: 'Same item in Supplies', running_w: 'Running watts', running_w_propane: 'Running watts on propane', surge_w_propane: 'Starting watts on propane', runs_on: 'Runs on', kind: 'Type', last_charged: 'Last charged',
  recharge_every_days: 'Top up every (days)', run_every_days: 'Test run every (days)', watts: 'Power (W)', essential: 'Essential (must keep running)',
  runtime_hours: 'Runtime per set (hours)', per_day: 'Taken per day', counted_on: 'Counted on', medications: 'Medications (old note)', hours_per_day: 'Use per day (hours)', last_checked: 'Last inspected', why: 'Why it matters',
};
export const humanize = (k: string) => LABELS[k] || k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
// Built-in machine values (out-of-area, shelter-in-place) read better spaced out; the household's own values are shown as typed.
const pretty = (v: string) => (/[A-Z]/.test(v) ? v : v.replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase()));
const FULL = new Set(['text']);

export function RecordForm({ collection, record, shown, fields, title, onClose, onSaved, visible, defaults = {}, hints = {}, custom = {}, beforeSave, extra }: {
  collection: string; record?: any; fields?: string[]; title?: string; onClose: () => void;
  /** Values to start an existing record from in place of the stored ones. They are saved unless beforeSave puts the stored ones back. */
  shown?: Record<string, any>;
  onSaved?: (row: any) => void;
  visible?: (field: string, draft: any) => boolean; defaults?: Record<string, any>; hints?: Record<string, string>;
  /** Own editor for a field (e.g. a JSON value): gets the draft and a setter. */
  custom?: Record<string, (draft: any, set: (k: string, v: any) => void) => React.ReactNode>;
  /** Runs before the record is written and may change what is sent; writes it makes with `batch` undo together with the record. */
  beforeSave?: (payload: any, o: { draft: any; isNew: boolean; batch: string }) => Promise<any>;
  /** Shown below the fields (e.g. a supply item's manuals and warranties). */
  extra?: React.ReactNode;
}) {
  const meta = useMeta();
  const def = meta.collections[collection];
  const isNew = !record?.id;
  const keys = useMemo(() => fields || Object.keys(def.fields).filter((k) => k !== 'sort' && !(def.parent && def.parent.field === k)), [fields, def]);
  const [draft, setDraft] = useState<any>(() => {
    if (!isNew) return { ...record, ...shown };
    const d: any = {};
    for (const [k, f] of Object.entries<any>(def.fields)) if (f.default !== undefined) d[k] = f.default;
    return { ...d, ...defaults, ...(record || {}) };
  });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => setDraft((d: any) => ({ ...d, [k]: v }));

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (draft._posError) { toastError(new Error(draft._posError)); return; }
    setBusy(true);
    try {
      let payload: any = {};
      for (const k of [...keys, ...Object.keys(defaults), ...(def.parent ? [def.parent.field] : [])]) if (k in draft) payload[k] = draft[k] === '' ? null : draft[k];
      const batch = uid();
      if (beforeSave) payload = await beforeSave(payload, { draft, isNew, batch });
      if (isNew) {
        const { row } = await createRow(collection, payload, batch);
        toast(`Added ${row.name || row.title || row.text || row.location || ''}`.trim(), { batch });
        onSaved?.(row);
      } else {
        const changed: any = {};
        for (const k of Object.keys(payload)) if (payload[k] !== record[k]) changed[k] = payload[k];
        if (Object.keys(changed).length) { const { row } = await updateRow(collection, record.id, changed, batch); toast('Saved', { batch }); onSaved?.(row); }
      }
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  // Ask the assistant to fill the empty fields from what is already typed (e.g. calories for "Canned chili").
  const [suggesting, setSuggesting] = useState(false);
  const [suggested, setSuggested] = useState<Set<string>>(new Set());
  const suggest = async () => {
    setSuggesting(true);
    try {
      const shown = keys.filter((k) => !visible || visible(k, draft) || ['calories_per_unit', 'volume_l', 'battery_type'].includes(k));
      const { values } = await api('/ai/fill', { body: { collection, draft, fields: shown } });
      const n = Object.keys(values).length;
      if (!n) toast('No suggestions for the empty fields');
      else {
        setDraft((d: any) => ({ ...d, ...values }));
        setSuggested(new Set(Object.keys(values)));
        toast(`Filled ${n} field${n === 1 ? '' : 's'}: check them, then save`);
      }
    } catch (e) { toastError(e); }
    setSuggesting(false);
  };

  const remove = async () => {
    const name = record.name || record.title || record.text || record.location;
    if (!(await confirmDialog(`Delete "${name}"?`, { danger: true, ok: 'Delete', detail: def.parent ? undefined : 'You can undo this right after.' }))) return;
    try { const { batch } = await deleteRow(collection, record.id); toast(`Deleted ${name}`, { batch }); onClose(); } catch (e) { toastError(e); }
  };

  return (
    <Modal title={title || `${isNew ? 'New' : 'Edit'} ${def.label.replace(/s$/, '').toLowerCase()}`} onClose={onClose} footer={<>
      {!isNew && <button className="btn ghost danger" onClick={remove} style={{ marginRight: 'auto' }} aria-label="Delete" title="Delete"><Trash2 size={16} /><span className="btn-label">Delete</span></button>}
      <button className="btn ghost" onClick={suggest} disabled={suggesting} aria-label="Suggest" title="Ask the assistant to fill in the empty fields from what you typed" style={isNew ? { marginRight: 'auto' } : undefined}>
        {suggesting ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}<span className="btn-label">Suggest</span>
      </button>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" onClick={() => save()} disabled={busy}>{isNew ? 'Add' : 'Save'}</button>
    </>}>
      <form className="form-grid" onSubmit={save}>
        {keys.filter((k) => !visible || visible(k, draft)).map((k, i) => {
          const f = def.fields[k];
          if (!f) return null;
          const id = `f-${k}`;
          const v = draft[k] ?? '';
          const hint = hints[k] || (f.desc && !['name', 'title'].includes(k) ? f.desc : '');
          // Latitude and longitude are one field, which reads any common form.
          if (k === 'lon' && def.fields.lat && keys.includes('lat')) return null;
          if (k === 'lat' && def.fields.lon && keys.includes('lon')) {
            return (
              <div key={k} className="field full">
                <label htmlFor={id}>Position{f.required && ' *'}{suggested.has(k) && <span className="badge accent" style={{ marginLeft: 6 }}>suggested</span>}</label>
                <PositionInput id={id} draft={draft} set={set} />
              </div>
            );
          }
          if (custom[k]) {
            return (
              <div key={k} className="field full">
                <label>{humanize(k)}</label>
                {custom[k](draft, set)}
                {hint && <span className="hint">{hint}</span>}
              </div>
            );
          }
          if (f.type === 'bool') {
            return (
              <div key={k} className="full row" style={{ justifyContent: 'space-between', padding: '4px 0' }}>
                <div><div className="strong small">{humanize(k)}</div>{hint && <div className="tiny muted">{hint}</div>}</div>
                <Switch on={!!draft[k]} onChange={(x) => set(k, x)} label={humanize(k)} />
              </div>
            );
          }
          return (
            <div key={k} className={`field ${FULL.has(f.type) || k === 'name' || k === 'title' || k === 'text' ? 'full' : ''}`}>
              <label htmlFor={id}>{humanize(k)}{f.required && ' *'}{suggested.has(k) && <span className="badge accent" style={{ marginLeft: 6 }}>suggested</span>}</label>
              {f.type === 'enum' ? (
                <select id={id} className="select" value={v} onChange={(e) => set(k, e.target.value)}>
                  {(f.default === undefined || !f.required) && <option value="">—</option>}
                  {f.values.map((o: string) => <option key={o} value={o}>{pretty(o)}</option>)}
                </select>
              ) : f.type === 'text' ? (
                <textarea id={id} className="textarea" value={v} onChange={(e) => set(k, e.target.value)} rows={3} />
              ) : (
                <input id={id} className="input" autoFocus={isNew && i === 0}
                  type={f.type === 'date' ? 'date' : f.type === 'int' || f.type === 'number' ? 'number' : 'text'}
                  step={f.type === 'number' ? 'any' : undefined} min={f.min} max={f.max} inputMode={f.type === 'int' || f.type === 'number' ? 'decimal' : undefined}
                  value={v} onChange={(e) => set(k, f.type === 'int' || f.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />
              )}
              {hint && f.type !== 'enum' && <span className="hint">{hint}</span>}
            </div>
          );
        })}
        <button type="submit" hidden />
      </form>
      {extra}
    </Modal>
  );
}

/**
 * Read-only view of one record: every filled-in field, notes in full. "Edit" switches to the RecordForm with the same
 * fields. Reads the live row by id, so it follows edits made meanwhile (by the assistant, another tab) and closes if the
 * record is deleted.
 */
export function RecordView({ collection, record, fields, title, onClose, formFields, top, onEdit }: {
  collection: string; record: any; fields?: string[]; title?: React.ReactNode; onClose: () => void;
  /** Fields for the edit form, when they differ from those shown. */
  formFields?: string[];
  /** Shown above the fields (e.g. a member's photo). */
  top?: React.ReactNode;
  /** Opens the page's own edit form instead of the plain one. */
  onEdit?: () => void;
}) {
  const meta = useMeta();
  const def = meta.collections[collection];
  const live = useRows(collection).find((r: any) => r.id === record.id);
  const [editing, setEditing] = useState(false);
  const row = live || record;
  const keys = fields || Object.keys(def.fields).filter((k) => k !== 'sort' && !(def.parent && def.parent.field === k));
  if (editing) return <RecordForm collection={collection} record={row} fields={formFields || fields} onClose={() => setEditing(false)} />;
  const name = row.name || row.title || row.text || row.location || def.label.replace(/s$/, '');
  const show = (k: string, f: any) => {
    const v = row[k];
    if (f.type === 'bool') return v ? 'Yes' : 'No';
    if (f.type === 'enum') return pretty(String(v));
    if (f.type === 'date') return `${v} (${relDate(v)})`;
    return String(v);
  };
  const shown = keys.filter((k) => k !== 'name' && k !== 'title' && def.fields[k] && row[k] != null && row[k] !== '');
  return (
    <Modal title={title || name} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Close</button>
      <button className="btn primary" onClick={() => (onEdit ? onEdit() : setEditing(true))} autoFocus><Pencil size={16} /> Edit</button>
    </>}>
      {top}
      {shown.length === 0 ? <div className="small muted">No details yet. Use Edit to add notes, a quantity or a category.</div> : (
        <div className="form-grid">
          {shown.map((k) => {
            const f = def.fields[k];
            const wide = f.type === 'text';
            return (
              <div key={k} className={`field ${wide ? 'full' : ''}`}>
                <span className="label">{humanize(k)}</span>
                <div style={wide ? { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } : { overflowWrap: 'anywhere' }}>{show(k, f)}</div>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

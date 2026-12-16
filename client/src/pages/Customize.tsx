import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { SlidersHorizontal, Plus, Trash2, ArrowUp, ArrowDown, RotateCcw, Pencil, Eye, EyeOff, Sparkles, Loader2 } from 'lucide-react';
import { useMeta, useStore, useSettings, refresh, createRow, updateRow, deleteRow } from '../lib/store';
import { api, uid } from '../lib/api';
import type { ChoiceGroup } from '../lib/choices';
import { PageHead, Modal, Seg, InlineEdit, toast, toastError, confirmDialog, Masonry } from '../components/ui';
import { humanize } from '../components/RecordForm';
import { askAssistant, usePageContext } from '../App';

const COUNTS_LABEL: Record<string, string> = { '': 'No total', water: 'Water total', food: 'Food total', fuel: 'Fuel total', batteries: 'Battery total' };
// Built-in machine values (out-of-area, shelter-in-place) read better spaced out; the household's own values are shown as typed.
const pretty = (v: string) => (/[A-Z]/.test(v) ? v : v.replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase()));

export default function Customize() {
  const meta = useMeta();
  const { hash } = useLocation();
  usePageContext('Customize page: dropdown values (supply categories, battery types…), defaults for new records, and kit/scenario templates');
  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }); }, [hash]);
  return (
    <div className="page">
      <PageHead eyebrow={<><SlidersHorizontal size={14} /> Tools</>} title="Customize"
        sub="Make Ready fit your household: your own categories and dropdown values, what new records start with, and the templates used for new kits and scenarios. Every change can be undone."
        actions={<button className="btn" onClick={() => askAssistant('Help me customize the app for my household. Look at my plan, then suggest supply categories (and what each counts toward), defaults for new supplies such as storage locations and units, and changes to the kit templates. Ask me what you need to know, then make the changes.')}><Sparkles size={16} /> Set up with AI</button>} />

      <h2 id="choices" className="section-title">Dropdown values</h2>
      <p className="small muted" style={{ marginBottom: 12 }}>Add, rename, reorder or remove values. Renaming moves every record that uses the old name; removing a value that is in use asks where to move those records.</p>
      <Masonry className="c2" style={{ marginBottom: 28 }}>
        {Object.entries<ChoiceGroup>(meta.choices).map(([k, g]) => <ChoiceCard key={k} name={k} g={g} />)}
      </Masonry>

      <h2 id="defaults" className="section-title">Defaults for new records</h2>
      <p className="small muted" style={{ marginBottom: 12 }}>What the add forms start with, and what the assistant and templates use when they leave a field out.</p>
      <DefaultsCard />

      <h2 id="templates" className="section-title" style={{ marginTop: 28 }}>Templates</h2>
      <p className="small muted" style={{ marginBottom: 12 }}>The kits, checklists and scenario plans offered by “New list” and “Add scenario”. Change the built-in ones, hide those you don’t need, or add your own. Lists and scenarios you already made are not changed.</p>
      <TemplatesCard />
    </div>
  );
}

// ---------------- dropdown values ----------------

function ChoiceCard({ name, g }: { name: string; g: ChoiceGroup }) {
  const data = useStore((s) => s.data);
  const [adding, setAdding] = useState({ value: '', icon: '', counts: '' });
  const [removing, setRemoving] = useState<string | null>(null);
  const usage = useMemo(() => {
    const u: Record<string, number> = {};
    for (const [c, f] of g.fields) for (const r of data[c] || []) if (r[f]) u[r[f]] = (u[r[f]] || 0) + 1;
    return u;
  }, [data, g.fields]);

  const edit = async (op: any, done: string) => {
    try {
      const batch = uid();
      await api(`/choices/${name}`, { body: op, batch });
      await refresh(['settings', ...g.fields.map(([c]) => c)]);
      toast(done, { batch });
      return true;
    } catch (e) { toastError(e); return false; }
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = adding.value.trim();
    if (!value) return;
    if (await edit({ action: 'add', value, ...(g.icons ? { icon: adding.icon } : {}), ...(g.counts ? { counts: adding.counts } : {}) }, `Added “${value}”`)) setAdding({ value: '', icon: '', counts: '' });
  };
  const move = (i: number, d: number) => {
    const v = [...g.values];
    [v[i], v[i + d]] = [v[i + d], v[i]];
    edit({ action: 'reorder', values: v }, 'Order saved');
  };
  const remove = async (v: string) => {
    if (usage[v]) { setRemoving(v); return; }
    if (await confirmDialog(`Remove “${v}”?`, { ok: 'Remove', detail: 'You can undo this right after.' })) edit({ action: 'remove', value: v }, `Removed “${v}”`);
  };
  const reset = async () => {
    if (await confirmDialog(`Reset ${g.label.toLowerCase()} to the built-in list?`, { detail: 'Values you added are removed (records must not use them). You can undo.' })) edit({ action: 'reset' }, `${g.label} reset`);
  };

  return (
    <div className="card flush" style={g.counts ? { gridColumn: '1 / -1' } : undefined}>
      <div className="row" style={{ padding: '14px 16px 6px', alignItems: 'flex-start' }}>
        <div className="grow"><h3>{g.label}</h3><div className="tiny muted">{g.desc}</div></div>
        {g.customized && <button className="btn sm ghost" onClick={reset} title="Back to the built-in list"><RotateCcw size={14} /> Reset</button>}
      </div>
      {g.values.map((v, i) => (
        <div key={v} className="item-row" style={{ gap: 8 }}>
          {g.icons && <input className="input" style={{ width: 46, textAlign: 'center', padding: 4 }} defaultValue={g.icons[v] || ''} key={`${v}-${g.icons[v] || ''}`} aria-label={`Icon for ${v}`} maxLength={8}
            onBlur={(e) => { if (e.target.value !== (g.icons && g.icons[v] || '')) edit({ action: 'set', value: v, icon: e.target.value }, 'Icon saved'); }} />}
          <div className="grow" style={{ minWidth: 0 }}>
            <InlineEdit className="title" value={v} onSave={(to) => { if (to.trim() && to.trim() !== v) edit({ action: 'rename', value: v, to: to.trim() }, `Renamed to “${to.trim()}”${usage[v] ? ` (${usage[v]} record${usage[v] === 1 ? '' : 's'} moved)` : ''}`); }} />
            <div className="meta">{usage[v] ? <span>{usage[v]} in use</span> : <span>not used</span>}{!g.builtin.includes(v) && <span className="badge">added</span>}</div>
          </div>
          {g.counts && (
            <select className="select" style={{ width: 136 }} value={g.counts[v] || ''} aria-label={`What ${v} counts toward`} title="Which readiness total it adds to"
              onChange={(e) => edit({ action: 'set', value: v, counts: e.target.value }, 'Saved')}>
              {Object.entries(COUNTS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          )}
          <div className="row" style={{ gap: 2 }}>
            <button className="icon-btn" aria-label={`Move ${v} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={15} /></button>
            <button className="icon-btn" aria-label={`Move ${v} down`} disabled={i === g.values.length - 1} onClick={() => move(i, 1)}><ArrowDown size={15} /></button>
            <button className="icon-btn danger" aria-label={`Remove ${v}`} onClick={() => remove(v)}><Trash2 size={15} /></button>
          </div>
        </div>
      ))}
      <form className="row" style={{ padding: '10px 16px 14px', gap: 8 }} onSubmit={add}>
        {g.icons && <input className="input" style={{ width: 46, textAlign: 'center', padding: 4 }} value={adding.icon} onChange={(e) => setAdding({ ...adding, icon: e.target.value })} placeholder="🙂" aria-label="Icon" maxLength={8} />}
        <input className="input grow" value={adding.value} onChange={(e) => setAdding({ ...adding, value: e.target.value })} placeholder={`Add to ${g.label.toLowerCase()}…`} aria-label={`New value for ${g.label}`} />
        {g.counts && <select className="select" style={{ width: 136 }} value={adding.counts} onChange={(e) => setAdding({ ...adding, counts: e.target.value })} aria-label="Counts toward">
          {Object.entries(COUNTS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>}
        <button className="btn" type="submit" disabled={!adding.value.trim()}><Plus size={16} /> Add</button>
      </form>
      {removing && <MoveModal value={removing} n={usage[removing]} others={g.values.filter((x) => x !== removing)} onClose={() => setRemoving(null)}
        onMove={async (to) => { if (await edit({ action: 'remove', value: removing, move_to: to }, `Removed “${removing}”, ${usage[removing]} moved to “${to}”`)) setRemoving(null); }} />}
    </div>
  );
}

function MoveModal({ value, n, others, onClose, onMove }: { value: string; n: number; others: string[]; onClose: () => void; onMove: (to: string) => void }) {
  const [to, setTo] = useState(others.includes('Other') ? 'Other' : others[0]);
  return (
    <Modal title={`Remove “${value}”`} size="narrow" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary danger" onClick={() => onMove(to)}>Move and remove</button></>}>
      <div className="field">
        <label htmlFor="move-to">{n} record{n === 1 ? ' uses' : 's use'} it. Move {n === 1 ? 'it' : 'them'} to:</label>
        <select id="move-to" className="select" value={to} onChange={(e) => setTo(e.target.value)}>{others.map((o) => <option key={o} value={o}>{o}</option>)}</select>
      </div>
    </Modal>
  );
}

// ---------------- defaults ----------------

const SKIP_DEFAULT = new Set(['name', 'title', 'text', 'sort', 'notes', 'description', 'why', 'medical', 'allergies', 'medications', 'resources', 'address', 'route', 'triggers']);

function DefaultsCard() {
  const meta = useMeta();
  const settings = useSettings();
  const options = Object.entries<any>(meta.collections).filter(([k]) => k !== 'custom_templates');
  const [col, setCol] = useState('inventory');
  const def = meta.collections[col];
  const own: Record<string, any> = settings.field_defaults || {};
  const fields = Object.entries<any>(def.fields).filter(([k, f]) => !SKIP_DEFAULT.has(k) && f.type !== 'json' && f.type !== 'date' && def.parent?.field !== k && !k.endsWith('_id'));
  const set = async (k: string, v: any) => {
    try {
      const batch = uid();
      await api(`/defaults/${col}`, { method: 'PUT', body: { [k]: v === '' ? null : v }, batch });
      await refresh(['settings']);
      toast(v === '' || v == null ? `${humanize(k)}: back to the built-in default` : `New ${def.label.toLowerCase()} start with ${humanize(k).toLowerCase()} “${v === true ? 'yes' : v === false ? 'no' : v}”`, { batch });
    } catch (e) { toastError(e); }
  };
  return (
    <div className="card">
      <div className="field" style={{ maxWidth: 320, marginBottom: 14 }}>
        <label htmlFor="def-col">Section</label>
        <select id="def-col" className="select" value={col} onChange={(e) => setCol(e.target.value)}>{options.map(([k, c]) => <option key={k} value={k}>{c.label}</option>)}</select>
      </div>
      <div className="form-grid">
        {fields.map(([k, f]) => {
          const key = `${col}.${k}`;
          const has = key in own;
          const id = `def-${k}`;
          const builtinHint = has ? '' : f.default != null && f.default !== '' ? `Now: ${f.type === 'bool' ? (f.default ? 'yes' : 'no') : f.default}` : 'Now: empty';
          return (
            <div key={key} className="field">
              <label htmlFor={id}>{humanize(k)}{has && <button type="button" className="badge" style={{ marginLeft: 6, cursor: 'pointer', border: 0 }} onClick={() => set(k, '')} title="Back to the built-in default"><RotateCcw size={11} /> reset</button>}</label>
              {f.type === 'enum' || f.type === 'bool' ? (
                <select id={id} className="select" value={has ? String(own[key]) : ''} onChange={(e) => set(k, f.type === 'bool' ? (e.target.value === '' ? '' : e.target.value === 'true') : e.target.value)}>
                  <option value="">{f.type === 'bool' ? `Built-in (${f.default ? 'yes' : 'no'})` : `Built-in${f.default ? ` (${pretty(String(f.default))})` : ''}`}</option>
                  {f.type === 'bool' ? <><option value="true">Yes</option><option value="false">No</option></> : f.values.map((o: string) => <option key={o} value={o}>{pretty(o)}</option>)}
                </select>
              ) : (
                <input id={id} key={`${key}-${own[key] ?? ''}`} className="input" defaultValue={has ? own[key] : ''} placeholder={f.default != null ? String(f.default) : ''}
                  type={f.type === 'int' || f.type === 'number' ? 'number' : 'text'} step={f.type === 'number' ? 'any' : undefined}
                  onBlur={(e) => { const v = e.target.value.trim(); if (v !== (has ? String(own[key]) : '')) set(k, v === '' ? '' : f.type === 'int' || f.type === 'number' ? Number(v) : v); }} />
              )}
              {builtinHint && f.type !== 'enum' && f.type !== 'bool' && <span className="hint">{builtinHint}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------- templates ----------------

function TemplatesCard() {
  const meta = useMeta();
  const [type, setType] = useState<'list' | 'scenario'>('list');
  const [editing, setEditing] = useState<{ key?: string } | null>(null);
  const rows: any[] = type === 'list' ? meta.templates.lists : meta.templates.scenarios;
  const run = async (fn: (batch: string) => Promise<any>, msg: string) => {
    try { const batch = uid(); await fn(batch); await refresh(['custom_templates']); toast(msg, { batch }); } catch (e) { toastError(e); }
  };
  const toggleHidden = (t: any) => run((batch) => t.custom_id
    ? updateRow('custom_templates', t.custom_id, { hidden: !t.hidden }, batch)
    : createRow('custom_templates', { type, base_key: t.key, name: t.name, icon: t.icon, hidden: true }, batch), t.hidden ? `“${t.name}” is offered again` : `“${t.name}” hidden`);
  const reset = async (t: any) => {
    if (await confirmDialog(`Reset “${t.name}” to the built-in version?`, { detail: 'Your changes to this template are removed. You can undo.' })) run((batch) => deleteRow('custom_templates', t.custom_id, batch), `“${t.name}” reset`);
  };
  const remove = async (t: any) => {
    if (await confirmDialog(`Delete the template “${t.name}”?`, { danger: true, ok: 'Delete', detail: 'Lists and scenarios made from it stay. You can undo.' })) run((batch) => deleteRow('custom_templates', t.custom_id, batch), `Deleted “${t.name}”`);
  };
  return (
    <div className="card flush">
      <div className="row wrap" style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
        <Seg value={type} onChange={(v) => setType(v)} options={[{ value: 'list', label: 'Kits & checklists' }, { value: 'scenario', label: 'Scenario plans' }]} />
        <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => setEditing({})}><Plus size={14} /> New template</button>
      </div>
      {rows.map((t) => (
        <div key={t.key} className="item-row" style={{ opacity: t.hidden ? 0.55 : 1 }}>
          <span style={{ fontSize: 22, width: 30, textAlign: 'center' }}>{t.icon}</span>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="title ellipsis">{t.name}</div>
            <div className="meta">
              <span>{type === 'list' ? `${t.items} items · ${t.kind}` : `${t.steps} steps`}</span>
              {t.builtin ? (t.customized ? <span className="badge accent">Changed</span> : <span className="badge">Built-in</span>) : <span className="badge green">Yours</span>}
              {t.hidden && <span className="badge">Hidden</span>}
            </div>
          </div>
          <div className="actions" style={{ opacity: 1 }}>
            <button className="icon-btn" aria-label={`Edit ${t.name}`} title="Edit" onClick={() => setEditing({ key: t.key })}><Pencil size={15} /></button>
            <button className="icon-btn" aria-label={t.hidden ? `Show ${t.name}` : `Hide ${t.name}`} title={t.hidden ? 'Offer it again' : 'Hide'} onClick={() => toggleHidden(t)}>{t.hidden ? <Eye size={15} /> : <EyeOff size={15} />}</button>
            {t.builtin && t.customized && <button className="icon-btn" aria-label={`Reset ${t.name}`} title="Reset to built-in" onClick={() => reset(t)}><RotateCcw size={15} /></button>}
            {!t.builtin && <button className="icon-btn danger" aria-label={`Delete ${t.name}`} title="Delete" onClick={() => remove(t)}><Trash2 size={15} /></button>}
          </div>
        </div>
      ))}
      {editing && <TemplateEditor type={type} tkey={editing.key} onClose={() => setEditing(null)} />}
    </div>
  );
}

type Item = { name: string; qty?: number; unit?: string; category?: string; priority?: string; notes?: string };
type Step = { text: string; priority?: string };
const PHASES = [['prepare', 'Prepare now'], ['trigger', 'When it hits'], ['during', 'During'], ['after', 'Recovery']] as const;
const PRIORITIES = ['critical', 'high', 'normal', 'low'];

/**
 * Edit a template's name and content. tkey = template key to edit; without it a new template is made,
 * starting from `initial` when given (e.g. "Save as template" on a list).
 */
export function TemplateEditor({ type, tkey, initial, onClose }: { type: 'list' | 'scenario'; tkey?: string; initial?: any; onClose: () => void }) {
  const meta = useMeta();
  const [t, setT] = useState<any>(initial || (tkey ? null : { name: '', icon: type === 'list' ? '🎒' : '⚠️', description: '', data: type === 'list' ? { kind: 'kit', items: [] } : { steps: {} } }));
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (tkey) api(`/templates/${type}/${encodeURIComponent(tkey)}`).then(setT).catch((e) => { toastError(e); onClose(); }); }, [tkey]);
  if (!t) return <Modal title="Template" onClose={onClose}><div className="row"><Loader2 className="spin" size={18} /> Loading…</div></Modal>;
  const data = t.data;
  const setData = (patch: any) => setT({ ...t, data: { ...data, ...patch } });
  const items: Item[] = data.items || [];
  const setItem = (i: number, patch: Partial<Item>) => setData({ items: items.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const steps: Record<string, Step[]> = data.steps || {};
  const setSteps = (ph: string, arr: Step[]) => setData({ steps: { ...steps, [ph]: arr } });

  const save = async () => {
    if (!t.name?.trim()) { toast('Give the template a name', { kind: 'error' }); return; }
    setBusy(true);
    try {
      const batch = uid();
      const clean = type === 'list' ? { ...data, items: items.filter((i) => i.name?.trim()) } : { ...data, steps: Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, v.filter((s) => s.text?.trim())])) };
      const r = await api('/templates/save', { body: { type, ...(tkey ? { key: tkey } : {}), name: t.name.trim(), icon: t.icon, description: t.description, data: clean }, batch });
      await refresh(['custom_templates']);
      toast(`Template “${r.template.name}” saved`, { batch });
      onClose();
    } catch (e) { toastError(e); }
    setBusy(false);
  };
  const improve = () => {
    askAssistant(`Improve my ${type} template "${t.name}"${tkey ? ` (key ${tkey})` : ''} for my household: read it with get_template, then add what is missing and fix quantities with save_template. Tell me what you changed.`);
    onClose();
  };

  return (
    <Modal title={tkey ? `Edit template: ${t.name}` : 'New template'} size="wide" onClose={onClose} footer={<>
      {tkey && <button className="btn ghost" style={{ marginRight: 'auto' }} onClick={improve} aria-label="Improve with AI" title="Close this and ask the assistant to improve the saved template"><Sparkles size={16} /><span className="btn-label">Improve with AI</span></button>}
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" onClick={save} disabled={busy}>Save template</button>
    </>}>
      {t.builtin && <p className="small muted" style={{ marginTop: 0 }}>This is a built-in template. Saving keeps your version in its place; you can reset it to the original later.</p>}
      <div className="form-grid" style={{ marginBottom: 16 }}>
        <div className="field" style={{ maxWidth: 90 }}><label htmlFor="tpl-icon">Icon</label><input id="tpl-icon" className="input" value={t.icon || ''} onChange={(e) => setT({ ...t, icon: e.target.value })} maxLength={8} /></div>
        <div className="field"><label htmlFor="tpl-name">Name *</label><input id="tpl-name" className="input" value={t.name || ''} onChange={(e) => setT({ ...t, name: e.target.value })} autoFocus={!tkey} /></div>
        <div className="field full"><label htmlFor="tpl-desc">Description</label><textarea id="tpl-desc" className="textarea" rows={2} value={t.description || ''} onChange={(e) => setT({ ...t, description: e.target.value })} /></div>
        {type === 'list' ? (
          <div className="field"><label htmlFor="tpl-kind">Kind</label>
            <select id="tpl-kind" className="select" value={data.kind || 'kit'} onChange={(e) => setData({ kind: e.target.value })}>{['kit', 'checklist', 'packing', 'other'].map((k) => <option key={k} value={k}>{pretty(k)}</option>)}</select>
          </div>
        ) : <>
          <div className="field"><label htmlFor="tpl-cat">Category</label>
            <select id="tpl-cat" className="select" value={data.category || ''} onChange={(e) => setData({ category: e.target.value || undefined })}><option value="">—</option>{meta.collections.scenarios.fields.category.values.map((k: string) => <option key={k} value={k}>{pretty(k)}</option>)}</select>
          </div>
          <div className="field"><label htmlFor="tpl-strat">Strategy</label>
            <select id="tpl-strat" className="select" value={data.strategy || ''} onChange={(e) => setData({ strategy: e.target.value || undefined })}><option value="">—</option>{meta.collections.scenarios.fields.strategy.values.map((k: string) => <option key={k} value={k}>{pretty(k)}</option>)}</select>
          </div>
          {(['likelihood', 'impact', 'duration_days', 'water_days'] as const).map((k) => (
            <div key={k} className="field"><label htmlFor={`tpl-${k}`}>{humanize(k)}</label>
              <input id={`tpl-${k}`} className="input" type="number" min={1} max={k === 'duration_days' || k === 'water_days' ? undefined : 5} value={data[k] ?? ''} onChange={(e) => setData({ [k]: e.target.value === '' ? undefined : Number(e.target.value) })} />
            </div>
          ))}
          <div className="field full"><label htmlFor="tpl-trig">Triggers</label><textarea id="tpl-trig" className="textarea" rows={2} value={data.triggers || ''} onChange={(e) => setData({ triggers: e.target.value })} /></div>
        </>}
      </div>

      {type === 'list' ? (
        <>
          <h3 style={{ marginBottom: 8 }}>Items ({items.filter((i) => i.name?.trim()).length})</h3>
          <div className="tpl-rows">
            {items.map((it, i) => (
              <div key={i} className="row tpl-item" style={{ gap: 6, marginBottom: 6 }}>
                <input className="input grow tpl-name" style={{ minWidth: 140 }} value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} placeholder="Item" aria-label="Item name" />
                <input className="input" style={{ width: 64 }} type="number" step="any" value={it.qty ?? 1} onChange={(e) => setItem(i, { qty: e.target.value === '' ? undefined : Number(e.target.value) })} aria-label="Quantity" />
                <input className="input" style={{ width: 70 }} value={it.unit || ''} onChange={(e) => setItem(i, { unit: e.target.value })} placeholder="unit" aria-label="Unit" />
                <input className="input" style={{ width: 110 }} value={it.category || ''} onChange={(e) => setItem(i, { category: e.target.value })} placeholder="group" aria-label="Group" list="tpl-groups" />
                <select className="select" style={{ width: 96 }} value={it.priority || 'normal'} onChange={(e) => setItem(i, { priority: e.target.value })} aria-label="Priority">{PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}</select>
                <button className="icon-btn danger" aria-label={`Remove ${it.name || 'item'}`} onClick={() => setData({ items: items.filter((_, j) => j !== i) })}><Trash2 size={15} /></button>
              </div>
            ))}
            <datalist id="tpl-groups">{[...new Set(items.map((i) => i.category).filter(Boolean))].map((c) => <option key={c} value={c} />)}</datalist>
          </div>
          <button className="btn sm" onClick={() => setData({ items: [...items, { name: '', qty: 1 }] })}><Plus size={14} /> Add item</button>
        </>
      ) : PHASES.map(([ph, label]) => (
        <div key={ph} style={{ marginBottom: 14 }}>
          <h3 style={{ marginBottom: 6 }}>{label}</h3>
          {(steps[ph] || []).map((st, i) => (
            <div key={i} className="row tpl-step" style={{ gap: 6, marginBottom: 6 }}>
              <input className="input grow" value={st.text} onChange={(e) => setSteps(ph, (steps[ph] || []).map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} aria-label="Step" placeholder="Step" />
              <select className="select" style={{ width: 96 }} value={st.priority || 'normal'} onChange={(e) => setSteps(ph, (steps[ph] || []).map((x, j) => (j === i ? { ...x, priority: e.target.value } : x)))} aria-label="Priority">{PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}</select>
              <button className="icon-btn danger" aria-label="Remove step" onClick={() => setSteps(ph, (steps[ph] || []).filter((_, j) => j !== i))}><Trash2 size={15} /></button>
            </div>
          ))}
          <button className="btn sm ghost" onClick={() => setSteps(ph, [...(steps[ph] || []), { text: '' }])}><Plus size={14} /> Add step</button>
        </div>
      ))}
    </Modal>
  );
}

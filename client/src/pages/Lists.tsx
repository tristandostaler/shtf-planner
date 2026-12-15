import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Plus, ListChecks, Pencil, Trash2, Sparkles, Printer, RotateCcw, CalendarCheck, Copy, BookmarkPlus, SlidersHorizontal } from 'lucide-react';
import { TemplateEditor } from './Customize';
import { useRows, useMeta, createRow, updateRow, deleteRow, refresh, bulk } from '../lib/store';
import { api, uid } from '../lib/api';
import { PageHead, Empty, Modal, Bar, Check, InlineEdit, Seg, toast, toastError, confirmDialog, Ring, Masonry } from '../components/ui';
import { RecordForm, RecordView } from '../components/RecordForm';
import { QuickAdd } from './Scenarios';
import { groupBy, relDate, todayStr, scoreColor, PRIORITY_ORDER } from '../lib/format';
import { askAssistant, usePageContext } from '../App';
import { printOrSave, pdfName } from '../lib/print';

const KIND_LABEL: Record<string, string> = { kit: 'Kits & bags', checklist: 'Checklists', packing: 'Packing lists', shopping: 'Shopping', other: 'Other' };
const LIST_FIELDS = ['name', 'icon', 'kind', 'description', 'owner', 'location', 'last_checked'];

export function NewList({ onClose }: { onClose: () => void }) {
  const meta = useMeta();
  const nav = useNavigate();
  const members = useRows('members').filter((m: any) => !['dog', 'cat', 'other_pet'].includes(m.kind));
  const [blank, setBlank] = useState(false);
  const [owner, setOwner] = useState('');
  const apply = async (key: string, name: string) => {
    try {
      const batch = uid();
      const r = await api('/templates/apply', { body: { type: 'list', key, overrides: owner ? { name: `${name} — ${owner}`, owner } : {} }, batch });
      await refresh(['lists', 'list_items']);
      toast(`Created ${r.list.name}`, { batch });
      onClose();
      nav(`/lists/${r.list.id}`);
    } catch (e) { toastError(e); }
  };
  if (blank) return <RecordForm collection="lists" onClose={onClose} fields={LIST_FIELDS} onSaved={(r) => nav(`/lists/${r.id}`)} />;
  return (
    <Modal title="New list or kit" onClose={onClose} size="wide" footer={<>
      <Link className="btn ghost" style={{ marginRight: 'auto' }} to="/customize#templates" onClick={onClose}><SlidersHorizontal size={16} /> Edit templates</Link>
      <button className="btn" onClick={() => setBlank(true)}><Plus size={16} /> Blank list</button>
    </>}>
      {members.length > 0 && (
        <div className="row wrap" style={{ marginBottom: 14 }}>
          <span className="small muted">For:</span>
          <div className="chips">
            <button className={`chip ${!owner ? 'on' : ''}`} onClick={() => setOwner('')}>Household</button>
            {members.map((m: any) => <button key={m.id} className={`chip ${owner === m.name ? 'on' : ''}`} onClick={() => setOwner(m.name)}>{m.name}</button>)}
          </div>
        </div>
      )}
      <div className="grid auto-sm" style={{ gap: 10 }}>
        {meta.templates.lists.filter((t: any) => !t.hidden).map((t: any) => (
          <button key={t.key} className="card link" style={{ textAlign: 'left', boxShadow: 'none', background: 'var(--surface-2)', padding: 14 }} onClick={() => apply(t.key, t.name)}>
            <span style={{ fontSize: 26 }}>{t.icon}</span>
            <div className="strong mt-8">{t.name}</div>
            <div className="tiny muted">{t.description}</div>
            <div className="tiny muted mt-8">{t.items} items · {t.kind}</div>
          </button>
        ))}
      </div>
    </Modal>
  );
}

export default function Lists() {
  const lists = useRows('lists');
  const items = useRows('list_items');
  const [adding, setAdding] = useState(false);
  usePageContext(`Lists & kits overview (${lists.length} lists)`);
  const stats = useMemo(() => {
    const m: Record<number, { n: number; c: number }> = {};
    for (const i of items) { m[i.list_id] ||= { n: 0, c: 0 }; m[i.list_id].n++; if (i.checked) m[i.list_id].c++; }
    return m;
  }, [items]);
  const groups = groupBy(lists, (l: any) => KIND_LABEL[l.kind] || 'Other');

  return (
    <div className="page">
      <PageHead eyebrow={<><ListChecks size={14} /> Stock</>} title="Lists & kits" sub="Go-bags, vehicle kits, checklists and packing lists. Check items off as you pack them."
        actions={<><button className="btn" onClick={() => askAssistant('Which go-bags and kits should my household have? Create the missing ones, one per person where it makes sense.')}><Sparkles size={16} /> Suggest kits</button>
          <button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} /> New list</button></>} />
      {lists.length === 0 ? (
        <div className="card"><Empty icon="🎒" title="No lists yet" text="Start with a 72-hour go-bag for each person — it’s the single most useful kit." action={<button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} /> New list</button>} /></div>
      ) : [...groups.entries()].map(([g, ls]) => (
        <div key={g} style={{ marginBottom: 24 }}>
          <h3 className="muted small" style={{ textTransform: 'uppercase', letterSpacing: '.07em', marginBottom: 10 }}>{g}</h3>
          <Masonry className="auto">
            {ls.map((l: any) => {
              const st = stats[l.id] || { n: 0, c: 0 };
              const p = st.n ? st.c / st.n : 0;
              return (
                <Link key={l.id} to={l.kind === 'shopping' ? '/shopping' : `/lists/${l.id}`} className="card link row" style={{ gap: 14 }}>
                  <Ring value={p} size={58} stroke={6} color={scoreColor(p)}><span style={{ fontSize: 22 }}>{l.icon}</span></Ring>
                  <div className="grow">
                    <h3 className="ellipsis">{l.name}</h3>
                    <div className="small muted">{st.c}/{st.n} {l.kind === 'shopping' ? 'bought' : l.kind === 'checklist' ? 'done' : 'packed'}{l.owner ? ` · ${l.owner}` : ''}</div>
                    {l.kind === 'kit' && <div className="tiny muted">{l.last_checked ? `Inspected ${relDate(l.last_checked)}` : 'Never inspected'}{l.location ? ` · ${l.location}` : ''}</div>}
                  </div>
                </Link>
              );
            })}
          </Masonry>
        </div>
      ))}
      {adding && <NewList onClose={() => setAdding(false)} />}
    </div>
  );
}

const ITEM_FIELDS = ['name', 'qty', 'unit', 'category', 'priority', 'checked', 'notes'];

export function ItemRow({ it }: { it: any }) {
  const [viewing, setViewing] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  // A click anywhere on the row (outside its buttons) shows the details. On the name it waits a moment, so a
  // double-click still renames in place instead.
  const open = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    clearTimeout(timer.current);
    if (e.detail > 1 || t.closest('button, a, input, textarea, select') || window.getSelection()?.toString()) return;
    if (t.closest('.title')) timer.current = window.setTimeout(() => setViewing(true), 250);
    else setViewing(true);
  };
  return (
    <div className={`item-row clickable ${it.checked ? 'done' : ''}`} onClick={open}>
      <Check on={it.checked} onChange={(v) => updateRow('list_items', it.id, { checked: v }).catch(toastError)} label={it.name} />
      <div className="grow" tabIndex={0} role="button" aria-label={`Details for ${it.name}`}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); setViewing(true); } }}>
        <InlineEdit className="title" value={it.name} onSave={(v) => updateRow('list_items', it.id, { name: v }).catch(toastError)} />
        {(it.notes || it.qty > 1 || it.unit) && <div className="meta">{(it.qty !== 1 || it.unit) && <span>× {it.qty}{it.unit ? ` ${it.unit}` : ''}</span>}{it.notes && <span className="ellipsis" style={{ maxWidth: 360 }}>{it.notes}</span>}</div>}
      </div>
      {it.priority !== 'normal' && it.priority && <span className={`badge ${it.priority === 'critical' ? 'red' : it.priority === 'high' ? 'accent' : ''}`}>{it.priority}</span>}
      <div className="actions">
        <EditItemButton it={it} />
        <button className="icon-btn danger" aria-label="Delete item" onClick={async () => { try { const { batch } = await deleteRow('list_items', it.id); toast(`Removed ${it.name}`, { batch }); } catch (e) { toastError(e); } }}><Trash2 size={15} /></button>
      </div>
      {viewing && <div onClick={(e) => e.stopPropagation()}><RecordView collection="list_items" record={it} fields={ITEM_FIELDS} onClose={() => setViewing(false)} /></div>}
    </div>
  );
}

function EditItemButton({ it }: { it: any }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className="icon-btn" aria-label="Edit item" onClick={() => setOpen(true)}><Pencil size={15} /></button>
    {open && <div onClick={(e) => e.stopPropagation()}><RecordForm collection="list_items" record={it} onClose={() => setOpen(false)} fields={ITEM_FIELDS} /></div>}
  </>;
}

export function ListBody({ list, groupMode = 'category' }: { list: any; groupMode?: string }) {
  const all = useRows('list_items');
  const [filter, setFilter] = useState<'all' | 'todo' | 'done'>('all');
  const items = all.filter((i: any) => i.list_id === list.id && (filter === 'all' || (filter === 'todo' ? !i.checked : i.checked)));
  const sorted = [...items].sort((a: any, b: any) => (PRIORITY_ORDER[a.priority] ?? 2) - (PRIORITY_ORDER[b.priority] ?? 2) || a.sort - b.sort);
  const groups = groupMode === 'category' ? groupBy(sorted, (i: any) => i.category || 'Items') : new Map([['Items', sorted]]);
  return (
    <div className="card flush">
      <div className="row" style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
        <Seg value={filter} onChange={(v) => setFilter(v as any)} options={[{ value: 'all', label: 'All' }, { value: 'todo', label: 'To do' }, { value: 'done', label: 'Done' }]} />
      </div>
      {items.length === 0 && <div className="empty small">{filter === 'all' ? 'No items yet — add some below.' : 'Nothing here.'}</div>}
      {[...groups.entries()].map(([g, rows]) => (
        <div key={g}>
          {groups.size > 1 && <div className="group-head">{g}<span className="n">{rows.filter((r: any) => r.checked).length}/{rows.length}</span></div>}
          {rows.map((it: any) => <ItemRow key={it.id} it={it} />)}
        </div>
      ))}
      <QuickAdd placeholder="Add item… (e.g. “Spare socks”)" onAdd={(name) => createRow('list_items', { list_id: list.id, name })} />
    </div>
  );
}

export function ListDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const list = useRows('lists').find((l: any) => l.id === Number(id));
  const items = useRows('list_items').filter((i: any) => i.list_id === Number(id));
  const scenarios = useRows('scenarios');
  const [editing, setEditing] = useState(false);
  const [asTemplate, setAsTemplate] = useState(false);
  usePageContext(list ? `List "${list.name}" (list id ${list.id}, kind ${list.kind}) with ${items.length} items` : 'List');
  if (!list) return <div className="page"><Empty icon="🤷" title="List not found" action={<Link className="btn" to="/lists">Back to lists</Link>} /></div>;
  const done = items.filter((i: any) => i.checked).length;
  const scen = scenarios.find((s: any) => s.id === list.scenario_id);

  const resetAll = async () => {
    if (!(await confirmDialog('Uncheck every item?', { detail: 'Useful when you re-inspect a kit. You can undo.' }))) return;
    try { const r = await bulk('list_items', { update: items.filter((i: any) => i.checked).map((i: any) => ({ id: i.id, changes: { checked: false } })) }); toast('All items unchecked', { batch: r.batch }); } catch (e) { toastError(e); }
  };
  const inspected = async () => { try { const { batch } = await updateRow('lists', list.id, { last_checked: todayStr() }); toast('Marked as inspected today', { batch }); } catch (e) { toastError(e); } };
  const duplicate = async () => {
    try {
      const batch = uid();
      const { row } = await createRow('lists', { ...Object.fromEntries(LIST_FIELDS.map((k) => [k, list[k]])), name: `${list.name} (copy)`, kind: list.kind, last_checked: null }, batch);
      await bulk('list_items', { create: items.map((i: any) => ({ list_id: row.id, name: i.name, qty: i.qty, unit: i.unit, category: i.category, priority: i.priority, notes: i.notes })) }, batch);
      toast('List duplicated', { batch });
      nav(`/lists/${row.id}`);
    } catch (e) { toastError(e); }
  };
  const remove = async () => {
    if (!(await confirmDialog(`Delete "${list.name}" and its ${items.length} items?`, { danger: true, ok: 'Delete', detail: 'You can undo right after.' }))) return;
    try { const { batch } = await deleteRow('lists', list.id); refresh(['list_items']); toast(`Deleted ${list.name}`, { batch }); nav('/lists'); } catch (e) { toastError(e); }
  };

  return (
    <div className="page">
      <PageHead back={{ to: '/lists', label: 'Lists & kits' }} title={<span className="row" style={{ gap: 12 }}><span style={{ fontSize: 32 }}>{list.icon}</span>{list.name}</span>}
        sub={list.description}
        actions={<>
          <button className="btn" onClick={() => askAssistant(`Review my list "${list.name}" (list id ${list.id}). Add anything important that is missing for my household, and remove duplicates.`)}><Sparkles size={16} /> Complete it</button>
          <button className="btn icon" onClick={() => printOrSave(null, pdfName(list.name))} aria-label="Print"><Printer size={16} /></button>
          <button className="btn icon" onClick={duplicate} aria-label="Duplicate" title="Duplicate"><Copy size={16} /></button>
          {list.kind !== 'shopping' && <button className="btn icon" onClick={() => setAsTemplate(true)} aria-label="Save as template" title="Save as template for new lists"><BookmarkPlus size={16} /></button>}
          <button className="btn icon" onClick={() => setEditing(true)} aria-label="Edit"><Pencil size={16} /></button>
          <button className="btn icon danger" onClick={remove} aria-label="Delete"><Trash2 size={16} /></button>
        </>} />
      <div className="card row wrap" style={{ marginBottom: 16, gap: 18 }}>
        <Ring value={items.length ? done / items.length : 0} size={70} stroke={7} color={scoreColor(items.length ? done / items.length : 0)}><span className="num strong">{items.length ? Math.round(done / items.length * 100) : 0}%</span></Ring>
        <div className="grow" style={{ minWidth: 180 }}>
          <div className="strong">{done} of {items.length} {list.kind === 'checklist' ? 'done' : 'packed'}</div>
          <div className="small muted">{[list.owner && `👤 ${list.owner}`, list.location && `📍 ${list.location}`, list.kind === 'kit' && (list.last_checked ? `Inspected ${relDate(list.last_checked)}` : 'Never inspected'), scen && `${scen.icon} ${scen.name}`].filter(Boolean).join(' · ')}</div>
          <Bar value={items.length ? done / items.length : 0} cls="green" thin />
        </div>
        <div className="row wrap no-print">
          {list.kind === 'kit' && <button className="btn sm" onClick={inspected}><CalendarCheck size={14} /> Inspected today</button>}
          <button className="btn sm" onClick={resetAll} disabled={!done}><RotateCcw size={14} /> Uncheck all</button>
        </div>
      </div>
      <ListBody list={list} />
      {editing && <RecordForm collection="lists" record={list} onClose={() => setEditing(false)} fields={LIST_FIELDS} />}
      {asTemplate && <TemplateEditor type="list" onClose={() => setAsTemplate(false)} initial={{
        name: list.name.replace(/ — .*$/, ''), icon: list.icon, description: list.description || '',
        data: { kind: ['kit', 'checklist', 'packing', 'other'].includes(list.kind) ? list.kind : 'other', items: items.map((i: any) => ({ name: i.name, qty: i.qty, unit: i.unit || undefined, category: i.category || undefined, priority: i.priority, notes: i.notes || undefined })) },
      }} />}
    </div>
  );
}

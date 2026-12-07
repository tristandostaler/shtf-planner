import { useState } from 'react';
import { Plus, CalendarCheck, Sparkles, Repeat, Trash2 } from 'lucide-react';
import { useRows, updateRow, deleteRow, refresh } from '../lib/store';
import { api, uid } from '../lib/api';
import { PageHead, Empty, Check, toast, toastError } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { daysUntil, relDate } from '../lib/format';
import { askAssistant, usePageContext } from '../App';

const FIELDS = ['title', 'category', 'due_date', 'interval_days', 'priority', 'notes', 'last_done'];

function TaskRow({ t, onEdit }: { t: any; onEdit: () => void }) {
  const d = daysUntil(t.due_date);
  const complete = async (v: boolean) => {
    try {
      const { row, batch } = await updateRow('tasks', t.id, { done: v });
      if (v && t.interval_days) toast(`Done — next due ${relDate(row.due_date)}`, { batch });
      else if (v) toast('Task completed', { batch });
    } catch (e) { toastError(e); }
  };
  return (
    <div className={`item-row ${t.done ? 'done' : ''}`} style={{ cursor: 'pointer' }} onClick={onEdit}>
      <Check on={t.done} onChange={complete} label={t.title} />
      <div className="grow">
        <div className="title">{t.title}</div>
        <div className="meta">
          <span>{t.category}</span>
          {t.interval_days && <span><Repeat size={11} /> every {t.interval_days} d</span>}
          {t.last_done && <span>last {relDate(t.last_done)}</span>}
        </div>
      </div>
      {t.due_date && !t.done && <span className={`badge ${d! < 0 ? 'red' : d! <= 7 ? 'yellow' : ''}`}>{d! < 0 ? `${-d!} d overdue` : relDate(t.due_date)}</span>}
      <div className="actions">
        <button className="icon-btn danger" aria-label="Delete task" onClick={async (e) => { e.stopPropagation(); try { const { batch } = await deleteRow('tasks', t.id); toast('Task deleted', { batch }); } catch (x) { toastError(x); } }}><Trash2 size={15} /></button>
      </div>
    </div>
  );
}

export default function Tasks() {
  const tasks = useRows('tasks');
  const [edit, setEdit] = useState<any>(null);
  usePageContext(`Tasks & maintenance (${tasks.length} tasks)`);
  const open = tasks.filter((t: any) => !t.done);
  const sections = [
    { k: 'Overdue', rows: open.filter((t: any) => t.due_date && daysUntil(t.due_date)! < 0) },
    { k: 'This week', rows: open.filter((t: any) => t.due_date && daysUntil(t.due_date)! >= 0 && daysUntil(t.due_date)! <= 7) },
    { k: 'This month', rows: open.filter((t: any) => t.due_date && daysUntil(t.due_date)! > 7 && daysUntil(t.due_date)! <= 31) },
    { k: 'Later', rows: open.filter((t: any) => !t.due_date || daysUntil(t.due_date)! > 31) },
    { k: 'Done', rows: tasks.filter((t: any) => t.done) },
  ];
  const addSchedule = async () => {
    try { const b = uid(); const r = await api('/templates/apply', { body: { type: 'bundle', key: 'tasks' }, batch: b }); await refresh(['tasks']); toast(r.created ? `Added ${r.created} recurring checks` : 'Schedule already added', { batch: r.created ? b : undefined }); } catch (e) { toastError(e); }
  };
  return (
    <div className="page">
      <PageHead eyebrow={<><CalendarCheck size={14} /> Maintain</>} title="Tasks & maintenance" sub="Preparedness decays: water goes stale, batteries drain, kids outgrow clothes. Recurring checks reschedule themselves when you complete them."
        actions={<>
          <button className="btn" onClick={() => askAssistant('Create a preparedness to-do list for the next 30 days based on my biggest gaps, with due dates spread out.')}><Sparkles size={16} /> Plan my month</button>
          <button className="btn primary" onClick={() => setEdit({})}><Plus size={16} /> Add task</button>
        </>} />
      {tasks.length === 0 ? (
        <div className="card"><Empty icon="🗓️" title="No tasks yet" text="Add a maintenance schedule: rotate water, test alarms, inspect go-bags, run the generator…" action={<button className="btn primary" onClick={addSchedule}><Sparkles size={16} /> Add maintenance schedule</button>} /></div>
      ) : (
        <div className="col" style={{ gap: 16 }}>
          {sections.filter((s) => s.rows.length).map((s) => (
            <div key={s.k} className="card flush">
              <div className="group-head" style={s.k === 'Overdue' ? { color: 'var(--red)' } : {}}>{s.k}<span className="n">{s.rows.length}</span></div>
              {s.rows.map((t: any) => <TaskRow key={t.id} t={t} onEdit={() => setEdit(t)} />)}
            </div>
          ))}
          <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={addSchedule}><Plus size={14} /> Add standard maintenance schedule</button>
        </div>
      )}
      {edit && <RecordForm collection="tasks" record={edit.id ? edit : undefined} fields={FIELDS} onClose={() => setEdit(null)} />}
    </div>
  );
}

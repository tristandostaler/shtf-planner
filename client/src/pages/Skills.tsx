import { useState } from 'react';
import { Plus, GraduationCap, Sparkles } from 'lucide-react';
import { useRows, updateRow, refresh } from '../lib/store';
import { api, uid } from '../lib/api';
import { PageHead, Empty, toast, toastError, Masonry } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { groupBy, relDate } from '../lib/format';
import { askAssistant, usePageContext } from '../App';

const LEVELS = ['None', 'Aware', 'Beginner', 'Competent', 'Proficient', 'Expert'];

function Dots({ level, target, onSet }: { level: number; target: number; onSet: (n: number) => void }) {
  return (
    <div className="row" style={{ gap: 4 }} onClick={(e) => e.stopPropagation()}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} title={LEVELS[n]} aria-label={`Set level ${n}`} onClick={() => onSet(level === n ? n - 1 : n)}
          style={{ width: 22, height: 22, borderRadius: 6, cursor: 'pointer', border: `1.5px solid ${n <= target ? 'var(--border-strong)' : 'var(--border)'}`, borderStyle: n <= target ? 'solid' : 'dashed', background: n <= level ? (level >= target ? 'var(--green)' : 'var(--accent)') : 'transparent', padding: 0 }} />
      ))}
    </div>
  );
}

export default function Skills() {
  const skills = useRows('skills');
  const [edit, setEdit] = useState<any>(null);
  usePageContext(`Skills tracker (${skills.length} skills)`);
  const groups = groupBy(skills, (s: any) => s.category);
  const atTarget = skills.filter((s: any) => s.level >= s.target_level).length;
  const add = async () => { try { const b = uid(); const r = await api('/templates/apply', { body: { type: 'bundle', key: 'skills' }, batch: b }); await refresh(['skills']); toast(`Added ${r.created} skills`, { batch: b }); } catch (e) { toastError(e); } };
  return (
    <div className="page">
      <PageHead eyebrow={<><GraduationCap size={14} /> Maintain</>} title="Skills" sub={skills.length ? `${atTarget} of ${skills.length} skills at target. Knowledge weighs nothing and can’t be stolen.` : 'Knowledge weighs nothing and can’t be stolen.'}
        actions={<>
          <button className="btn" onClick={() => askAssistant('Which survival skills should my household prioritize learning, and what are good free resources? Make a practice plan as tasks.')}><Sparkles size={16} /> Learning plan</button>
          <button className="btn primary" onClick={() => setEdit({})}><Plus size={16} /> Add skill</button>
        </>} />
      {skills.length === 0 ? (
        <div className="card"><Empty icon="🎓" title="No skills tracked" text="Track first aid, water purification, navigation, food preservation and more." action={<button className="btn primary" onClick={add}><Sparkles size={16} /> Add core skills</button>} /></div>
      ) : (
        <Masonry className="c2">
          {[...groups.entries()].map(([g, rows]) => (
            <div key={g} className="card flush">
              <div className="group-head">{g}<span className="n">{rows.filter((r: any) => r.level >= r.target_level).length}/{rows.length}</span></div>
              {rows.map((s: any) => (
                <div key={s.id} className="item-row" style={{ cursor: 'pointer' }} onClick={() => setEdit(s)}>
                  <div className="grow">
                    <div className="title">{s.name}</div>
                    <div className="meta"><span>{LEVELS[s.level]} → {LEVELS[s.target_level]}</span>{s.who && <span>👤 {s.who}</span>}{s.last_practiced && <span>practiced {relDate(s.last_practiced)}</span>}</div>
                  </div>
                  <Dots level={s.level} target={s.target_level} onSet={(n) => updateRow('skills', s.id, { level: n }).catch(toastError)} />
                </div>
              ))}
            </div>
          ))}
        </Masonry>
      )}
      {edit && <RecordForm collection="skills" record={edit.id ? edit : undefined} onClose={() => setEdit(null)} />}
    </div>
  );
}

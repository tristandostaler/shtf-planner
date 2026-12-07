import { useEffect, useState } from 'react';
import { History as HistoryIcon, Undo2, Sparkles, User, RotateCcw } from 'lucide-react';
import { api } from '../lib/api';
import { undo, useStore } from '../lib/store';
import { PageHead, Empty, toast, toastError } from '../components/ui';
import { usePageContext } from '../App';

const SRC: Record<string, { icon: any; label: string; cls: string }> = {
  ai: { icon: Sparkles, label: 'Assistant', cls: 'accent' },
  user: { icon: User, label: 'You', cls: '' },
  undo: { icon: RotateCcw, label: 'Undo', cls: 'blue' },
};

export default function HistoryPage() {
  const [rows, setRows] = useState<any[] | null>(null);
  const data = useStore((s) => s.data);
  usePageContext('Activity history');
  const load = () => api('/history').then(setRows).catch(toastError);
  useEffect(() => { load(); }, [data]);
  return (
    <div className="page">
      <PageHead eyebrow={<><HistoryIcon size={14} /> Tools</>} title="Activity & undo" sub="Every change — yours and the assistant’s — is recorded. Undo any of them, including a whole assistant turn." />
      {!rows ? null : rows.length === 0 ? <div className="card"><Empty icon="🕰️" title="No activity yet" /></div> : (
        <div className="card flush">
          {rows.map((r) => {
            const src = SRC[r.source] || { icon: User, label: r.source, cls: '' };
            const Icon = src.icon;
            return (
              <div key={r.batch} className={`item-row ${r.undone ? 'done' : ''}`}>
                <div className={`icon-tile ${src.cls}`} style={{ width: 34, height: 34 }}><Icon size={16} /></div>
                <div className="grow">
                  <div className="title small" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{r.summary}</div>
                  <div className="meta"><span>{src.label}</span><span>{new Date(r.at).toLocaleString()}</span><span>{r.n} change{r.n === 1 ? '' : 's'}</span>{r.undone ? <span className="badge">undone</span> : null}</div>
                </div>
                {!r.undone && r.source !== 'undo' && r.source !== 'import' && (
                  <button className="btn sm" onClick={async () => { try { await undo(r.batch); toast('Undone'); load(); } catch (e) { toastError(e); } }}><Undo2 size={14} /> Undo</button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

import { Link } from 'react-router-dom';
import { useState } from 'react';
import { Check, ChevronRight, Plus } from 'lucide-react';
import { useRows, refresh } from '../lib/store';
import { api, uid } from '../lib/api';
import { fmtNum } from '../lib/format';
import { shortfallHref } from '../lib/shortfalls';
import { toast, toastError } from './ui';

/** Shortfall rows: the name links to where it is fixed, the + adds just that one to the shopping list. */
export function ShortfallList({ shortfalls, limit, reasons }: { shortfalls: any[]; limit?: number; reasons?: boolean }) {
  const list = useRows('lists').find((l: any) => l.kind === 'shopping');
  const onList = new Set(useRows('list_items').filter((i: any) => list && i.list_id === list.id && !i.checked).map((i: any) => String(i.name).toLowerCase()));
  const [busy, setBusy] = useState<string | null>(null);
  const shown = limit ? shortfalls.slice(0, limit) : shortfalls;

  const addOne = async (x: any) => {
    setBusy(x.name);
    try {
      const b = uid();
      const r = await api('/shopping/from-shortfalls', { body: { names: [x.name] }, batch: b });
      await refresh(['lists', 'list_items']);
      toast(r.added ? `Added ${x.name} to the shopping list` : `${x.name} is already on the shopping list`, { batch: r.added ? b : undefined });
    } catch (e) { toastError(e); }
    setBusy(null);
  };

  return (
    <div className="col" style={{ gap: 0 }}>
      {shown.map((x: any, i: number) => {
        const has = onList.has(String(x.name).toLowerCase());
        return (
          <div key={i} className="row shortfall-row">
            <Link to={shortfallHref(x)} className="row grow" style={{ color: 'inherit', minWidth: 0 }} title={reasons ? undefined : x.reason}>
              {reasons
                ? <div className="grow" style={{ minWidth: 0 }}><div className="small strong ellipsis">{x.name}</div><div className="tiny muted">{x.reason}</div></div>
                : <span className="grow small ellipsis">{x.name}</span>}
              <span className={`num small ${reasons ? '' : 'strong'}`}>{fmtNum(x.qty, 1)} {x.unit}</span>
              <ChevronRight size={14} className="muted" />
            </Link>
            <button className="btn icon sm ghost" disabled={has || busy === x.name} onClick={() => addOne(x)}
              aria-label={has ? `${x.name} is on the shopping list` : `Add ${x.name} to the shopping list`}
              title={has ? 'On the shopping list' : 'Add to shopping list'}>
              {has ? <Check size={14} color="var(--green)" /> : <Plus size={14} />}
            </button>
          </div>
        );
      })}
      {limit && shortfalls.length > limit && <Link to="/shopping" className="tiny muted mt-8" style={{ display: 'block' }}>+{shortfalls.length - limit} more</Link>}
    </div>
  );
}

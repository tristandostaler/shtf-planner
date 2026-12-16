import { Link } from 'react-router-dom';
import { ShoppingCart, Sparkles, Plus, PackageCheck, ChevronRight } from 'lucide-react';
import { shortfallHref } from '../lib/shortfalls';
import { useRows, useDashboard, refresh, bulk, createRow } from '../lib/store';
import { api, uid } from '../lib/api';
import { PageHead, Empty, toast, toastError, confirmDialog } from '../components/ui';
import { ListBody } from './Lists';
import { fmtNum } from '../lib/format';
import { askAssistant, usePageContext } from '../App';

export default function Shopping() {
  const list = useRows('lists').find((l: any) => l.kind === 'shopping');
  const items = useRows('list_items').filter((i: any) => list && i.list_id === list.id);
  const dash = useDashboard();
  usePageContext(list ? `Shopping list (list id ${list.id}, ${items.length} items)` : 'Shopping list (not created yet)');
  const shortfalls = dash?.shortfalls || [];
  const bought = items.filter((i: any) => i.checked);

  const fromShortfalls = async () => {
    try {
      const b = uid();
      const r = await api('/shopping/from-shortfalls', { body: {}, batch: b });
      await refresh(['lists', 'list_items']);
      toast(r.added ? `Added ${r.added} items` : 'Nothing new to add', { batch: r.added ? b : undefined });
    } catch (e) { toastError(e); }
  };
  const clearBought = async () => {
    if (!(await confirmDialog(`Remove ${bought.length} bought items from the list?`, { detail: 'Remember to update quantities in Supplies. You can undo.' }))) return;
    try { const r = await bulk('list_items', { delete: bought.map((i: any) => i.id) }); toast('Cleared bought items', { batch: r.batch }); } catch (e) { toastError(e); }
  };
  const create = async () => { try { await createRow('lists', { name: 'Shopping list', kind: 'shopping', icon: '🛒' }); } catch (e) { toastError(e); } };

  return (
    <div className="page">
      <PageHead eyebrow={<><ShoppingCart size={14} /> Stock</>} title="Shopping" sub="Buy a little each trip. Shortfalls from your targets, batteries, water, food and cash goals can be added in one tap."
        actions={<>
          <button className="btn" onClick={() => askAssistant('Organize my shopping list by store section and priority, and suggest a budget-friendly order to buy things in over the next few weeks.')}><Sparkles size={16} /> Prioritize</button>
          <button className="btn primary" onClick={fromShortfalls}><Plus size={16} /> Add shortfalls ({shortfalls.length})</button>
        </>} />
      <div className="split">
        {list ? (
          <div className="col" style={{ gap: 12 }}>
            <ListBody list={list} />
            {bought.length > 0 && <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={clearBought}><PackageCheck size={14} /> Clear {bought.length} bought</button>}
          </div>
        ) : (
          <div className="card"><Empty icon="🛒" title="No shopping list yet" action={<div className="row"><button className="btn primary" onClick={fromShortfalls}>Create from shortfalls</button><button className="btn" onClick={create}>Empty list</button></div>} /></div>
        )}
        <div className="card">
          <h3>Current shortfalls</h3>
          {shortfalls.length === 0 ? <p className="small muted mt-8">Nothing missing against your targets.</p> : (
            <div className="col mt-8" style={{ gap: 0 }}>
              {shortfalls.map((x: any, i: number) => (
                <Link key={i} to={shortfallHref(x)} className="row shortfall-row">
                  <div className="grow"><div className="small strong">{x.name}</div><div className="tiny muted">{x.reason}</div></div>
                  <span className="num small">{fmtNum(x.qty, 1)} {x.unit}</span>
                  <ChevronRight size={14} className="muted" />
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

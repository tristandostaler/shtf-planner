import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Package, Download, Sparkles, MapPin, CalendarClock, Camera, Loader2, SlidersHorizontal, BookOpen, Receipt } from 'lucide-react';
import { IMAGE_ACCEPT } from '../lib/images';
import { photosToDataUrls } from '../lib/photos';
import { useRows, useSettings, useDashboard, updateRow, refresh, useMeta } from '../lib/store';
import { api, uid } from '../lib/api';
import { PageHead, Empty, SearchBox, Stepper, Bar, PrioDot, toast, toastError, useMedia } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { expiryBadge, fmtNum, fmtVolume, groupBy, daysUntil, fmtKcal, scoreBar } from '../lib/format';
import { askAssistant, usePageContext, useAiOpen } from '../App';
import { countsAs, useChoiceIcon } from '../lib/choices';
import { ItemPhotoField, Thumb } from '../components/ItemPhoto';
import { EquipmentLinksPanel } from './EquipmentDocs';
import { groupHref, groupWarranty, useSupplyDocs, type Group } from '../lib/equipment';

const plural = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

/** Links from a Supplies item to its manuals and to its receipts & warranties. */
function DocBadges({ groups }: { groups?: Group[] }) {
  if (!groups?.length) return null;
  const stop = (e: any) => e.stopPropagation();
  const withManuals = groups.filter((g) => g.manuals.length);
  const withDocs = groups.filter((g) => g.docs.length);
  const manuals = withManuals.reduce((n, g) => n + g.manuals.length, 0);
  const docs = withDocs.flatMap((g) => g.docs);
  const w = withDocs.map(groupWarranty).find(Boolean);
  const hasWarranty = docs.some((d) => /warranty/i.test(d.kind || '') || d.warranty_until);
  return (
    <>
      {manuals > 0 && <Link to={groupHref(withManuals[0], 'manuals')} className="badge blue" onClick={stop} title="Open the manual"><BookOpen size={11} /> {plural(manuals, 'Manual', 'manuals')}</Link>}
      {docs.length > 0 && <Link to={groupHref(withDocs[0], 'docs')} className={`badge ${w?.cls || ''}`} onClick={stop} title={w?.text || 'Open the receipt or warranty'}><Receipt size={11} /> {docs.length === 1 ? (hasWarranty ? 'Warranty' : docs[0].kind || 'Receipt') : `${docs.length} ${hasWarranty ? 'receipts & warranties' : 'receipts'}`}</Link>}
    </>
  );
}

const FIELDS = ['name', 'photo_id', 'category', 'qty', 'unit', 'target_qty', 'calories_per_unit', 'volume_l', 'battery_type', 'location', 'expiry_date', 'purchased_date', 'cost_per_unit', 'priority', 'notes'];
export const inventoryVisible = (k: string, d: any) => {
  const as = countsAs(d.category);
  if (k === 'calories_per_unit') return as === 'food' || d.category === 'Pets' || !!d.calories_per_unit;
  if (k === 'volume_l') return as === 'water' || as === 'fuel' || !!d.volume_l;
  if (k === 'battery_type') return as === 'batteries' || !!d.battery_type;
  return true;
};

export default function Supplies() {
  const items = useRows('inventory');
  // Supplies items that are also a power station or generator on Power & batteries.
  const powerStations = useRows('power_stations');
  const generators = useRows('generators');
  const inPower = new Map<number, string>([...powerStations, ...generators].filter((r: any) => r.inventory_id).map((r: any) => [r.inventory_id, r.name]));
  const powerBadge = (i: any) => inPower.has(i.id) ? <Link to="/power" className="badge" onClick={(e) => e.stopPropagation()} title={`Set up on Power & batteries as ${inPower.get(i.id)}`}>⚡ On Power</Link> : null;
  const supplyDocs = useSupplyDocs();
  const meta = useMeta();
  const icon = useChoiceIcon('inventory_category');
  const s = useSettings();
  const dash = useDashboard();
  const [params, setParams] = useSearchParams();
  const cat = params.get('cat') || 'All';
  const expiringOnly = params.get('expiring') === '1';
  const belowOnly = params.get('below') === '1';
  const kind = params.get('kind') || '';
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<any>(null);
  const editId = Number(params.get('edit')) || null;
  useEffect(() => {
    if (!editId) return;
    const item = items.find((i: any) => i.id === editId);
    if (!item) return;
    setEdit(item);
    const p = new URLSearchParams(params); p.delete('edit'); setParams(p, { replace: true });
  }, [editId, items]);
  const aiOpen = useAiOpen();
  const narrowWithPanel = useMedia('(max-width: 1599px)');
  const mobile = useMedia('(max-width: 860px)') || (aiOpen && narrowWithPanel);
  usePageContext(`Supplies inventory${cat !== 'All' ? ` filtered to ${cat}` : ''} (${items.length} items)`);

  const cats = meta.collections.inventory.fields.category.values as string[];
  const counts = useMemo(() => { const c: Record<string, number> = {}; for (const i of items) c[i.category] = (c[i.category] || 0) + 1; return c; }, [items]);
  const filtered = items.filter((i: any) => (cat === 'All' || i.category === cat)
    && (!belowOnly || (i.target_qty != null && i.qty < i.target_qty))
    && (!kind || countsAs(i.category) === kind)
    && (!expiringOnly || (i.expiry_date && (daysUntil(i.expiry_date) ?? 999) <= 60))
    && (!q || `${i.name} ${i.location || ''} ${i.notes || ''}`.toLowerCase().includes(q.toLowerCase())));
  const groups = groupBy(filtered, (i: any) => i.category);
  const expiring = items.filter((i: any) => i.expiry_date && (daysUntil(i.expiry_date) ?? 999) <= 30).length;
  const below = items.filter((i: any) => i.target_qty != null && i.qty < i.target_qty).length;
  const value = items.reduce((a: number, i: any) => a + (i.qty || 0) * (i.cost_per_unit || 0), 0);
  const n = dash?.readiness.needs;
  const toggle = (key: string, val: string) => setParams(params.get(key) === val ? {} : { [key]: val }, { replace: true });
  const setCat = (c: string) => { const p = new URLSearchParams(params); if (c === 'All') p.delete('cat'); else p.set('cat', c); p.delete('expiring'); p.delete('below'); p.delete('kind'); setParams(p, { replace: true }); };

  const starter = async () => {
    try {
      const b = uid();
      const r = await api('/templates/apply', { body: { type: 'bundle', key: 'inventory' }, batch: b });
      await refresh(['inventory']);
      toast(`Added ${r.created} starter items with targets for your household`, { batch: b });
    } catch (e) { toastError(e); }
  };

  const qtyChange = (i: any, v: number) => updateRow('inventory', i.id, { qty: v }).catch(toastError);
  const photoRef = useRef<HTMLInputElement>(null);
  const [scanning, setScanning] = useState(false);
  const scanPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    setScanning(true);
    try {
      const images = await photosToDataUrls(files);
      askAssistant('Here are photos of supplies I have. Identify every item (with counts and any expiry dates you can read), update my inventory — add to existing items rather than duplicating — and tell me what is missing or needs attention.', images);
    } catch (e) { toastError(e); }
    setScanning(false);
  };

  return (
    <div className="page">
      <PageHead eyebrow={<><Package size={14} /> Stock</>} title="Supplies" sub="Everything you have on hand. Set targets to see shortfalls; add calories, liters and battery types so readiness math stays accurate."
        actions={<>
          <a className="btn icon hide-mobile" href="api/export/inventory.csv" aria-label="Export CSV" title="Export CSV"><Download size={16} /></a>
          <input ref={photoRef} type="file" accept={IMAGE_ACCEPT} multiple hidden onChange={(e) => { scanPhotos(e.target.files); e.target.value = ''; }} />
          <button className="btn" onClick={() => photoRef.current?.click()} disabled={scanning} title="Take or pick photos; the assistant identifies the items and adds them">{scanning ? <Loader2 size={16} className="spin" /> : <Camera size={16} />} Scan photo</button>
          <button className="btn" onClick={() => askAssistant('Look at my supplies inventory. What important items am I missing for my household and scenarios? Add them with sensible targets.')}><Sparkles size={16} /> Find gaps</button>
          <Link className="btn icon hide-mobile" to="/customize#choices" aria-label="Edit categories and defaults" title="Edit categories and defaults"><SlidersHorizontal size={16} /></Link>
          <button className="btn primary" onClick={() => setEdit(cat !== 'All' ? { category: cat } : {})}><Plus size={16} /> Add item</button>
        </>} />

      {n && (
        <div className="grid c4" style={{ marginBottom: 16 }}>
          <button className={`card stat link ${kind === 'water' ? 'on' : ''}`} style={{ textAlign: 'left' }} onClick={() => toggle('kind', 'water')}><div className="k">💧 Water</div><div className="v">{fmtNum(n.water.daysCovered)}<small>days</small></div><Bar thin value={n.water.daysCovered / n.days} cls={scoreBar(n.water.daysCovered / n.days)} /><div className="s">{fmtVolume(n.water.haveL, s.units, 0)} stored</div></button>
          <button className={`card stat link ${kind === 'food' ? 'on' : ''}`} style={{ textAlign: 'left' }} onClick={() => toggle('kind', 'food')}><div className="k">🥫 Food</div><div className="v">{fmtNum(n.food.daysCovered)}<small>days</small></div><Bar thin value={n.food.daysCovered / n.days} cls={scoreBar(n.food.daysCovered / n.days)} /><div className="s">{fmtKcal(n.food.haveKcal)}</div></button>
          <button className={`card stat link ${expiringOnly ? 'on' : ''}`} style={{ textAlign: 'left' }} onClick={() => toggle('expiring', '1')}><div className="k"><CalendarClock size={14} /> Expiring ≤ 30 d</div><div className="v" style={{ color: expiring ? 'var(--yellow)' : undefined }}>{expiring}</div><div className="s">{expiringOnly ? 'Showing ≤ 60 days — tap to clear' : 'Tap to filter'}</div></button>
          <button className={`card stat link ${belowOnly ? 'on' : ''}`} style={{ textAlign: 'left' }} onClick={() => toggle('below', '1')}><div className="k">Below target</div><div className="v" style={{ color: below ? 'var(--accent)' : undefined }}>{below}</div><div className="s">{value > 0 ? `Stock value ≈ ${fmtNum(value, 0)} ${s.currency}` : `${items.length} items tracked`}{belowOnly ? ' · tap to clear' : ' · tap to filter'}</div></button>
        </div>
      )}

      <div className="row wrap" style={{ marginBottom: 14, gap: 10 }}>
        <SearchBox value={q} onChange={setQ} placeholder="Search supplies…" />
      </div>
      <div className="chips" style={{ marginBottom: 16 }}>
        <button className={`chip ${cat === 'All' ? 'on' : ''}`} onClick={() => setCat('All')}>All <span className="n">{items.length}</span></button>
        {cats.filter((c) => counts[c]).map((c) => <button key={c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{icon(c)} {c} <span className="n">{counts[c]}</span></button>)}
      </div>

      {items.length === 0 ? (
        <div className="card"><Empty icon="🥫" title="Your inventory is empty" text="Start with a starter pantry sized for your household and goal, then adjust quantities as you count what you have." action={<div className="row"><button className="btn primary" onClick={starter}><Sparkles size={16} /> Add starter pantry</button><button className="btn" onClick={() => setEdit({})}>Add one item</button></div>} /></div>
      ) : filtered.length === 0 ? (
        <div className="card"><Empty icon="🔍" title="Nothing matches" text="Try another category or search." /></div>
      ) : (
        <div className="card flush">
          {[...groups.entries()].map(([g, rows]) => (
            <div key={g}>
              <div className="group-head">{icon(g)} {g}<span className="n">{rows.length} items</span></div>
              {mobile ? rows.map((i: any) => {
                const exp = expiryBadge(i.expiry_date);
                return (
                  <div key={i.id} className="item-row" onClick={() => setEdit(i)} style={{ cursor: 'pointer' }}>
                    <PrioDot p={i.priority} />
                    <Thumb id={i.photo_id} size={40} />
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="title ellipsis">{i.name} {powerBadge(i)} <DocBadges groups={supplyDocs.get(i.id)} /></div>
                      <div className="meta">
                        {i.target_qty != null && <span style={{ color: i.qty < i.target_qty ? 'var(--accent)' : 'var(--green)' }}>target {fmtNum(i.target_qty)}</span>}
                        {i.location && <span><MapPin size={11} /> {i.location}</span>}
                        {exp && <span className={`badge ${exp.cls}`}>{exp.text}</span>}
                      </div>
                    </div>
                    <div className="col" style={{ alignItems: 'flex-end', gap: 2 }}><Stepper value={i.qty} onChange={(v) => qtyChange(i, v)} /><span className="tiny muted">{i.unit}</span></div>
                  </div>
                );
              }) : (
                <table className="table">
                  <tbody>
                    {rows.map((i: any) => {
                      const exp = expiryBadge(i.expiry_date);
                      const ratio = i.target_qty ? i.qty / i.target_qty : null;
                      return (
                        <tr key={i.id} className="clickable" onClick={() => setEdit(i)}>
                          <td style={{ width: 18 }}><PrioDot p={i.priority} /></td>
                          <td><div className="row" style={{ gap: 10 }}><Thumb id={i.photo_id} /><div style={{ minWidth: 0 }}><div className="strong">{i.name} {powerBadge(i)} <DocBadges groups={supplyDocs.get(i.id)} /></div>{i.notes && <div className="tiny muted ellipsis" style={{ maxWidth: 340 }}>{i.notes}</div>}</div></div></td>
                          <td style={{ width: 150 }} onClick={(e) => e.stopPropagation()}><Stepper value={i.qty} onChange={(v) => qtyChange(i, v)} /></td>
                          <td style={{ width: 150 }}>
                            <div className="small"><span className="num">{fmtNum(i.qty)}</span>{i.target_qty != null && <span className="muted"> / {fmtNum(i.target_qty)}</span>} <span className="muted">{i.unit}</span></div>
                            {ratio != null && <Bar thin value={ratio} cls={scoreBar(ratio)} />}
                          </td>
                          <td className="small muted" style={{ width: 160 }}>
                            {i.calories_per_unit ? `${fmtKcal(i.qty * i.calories_per_unit)}` : i.volume_l ? fmtVolume(i.qty * i.volume_l, s.units) : i.battery_type ? `${i.battery_type}` : ''}
                          </td>
                          <td className="small muted" style={{ width: 130 }}>{i.location}</td>
                          <td style={{ width: 160 }}>{exp && <span className={`badge ${exp.cls}`}>{exp.text}</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </div>
      )}
      {edit && <RecordForm collection="inventory" record={edit.id ? edit : undefined} defaults={edit.id ? {} : edit} fields={FIELDS} visible={inventoryVisible} onClose={() => setEdit(null)}
        extra={edit.id ? <EquipmentLinksPanel groups={supplyDocs.get(edit.id)} link={{ item_collection: 'inventory', item_id: edit.id }} name={edit.name} /> : null}
        custom={{ photo_id: (draft, set) => <ItemPhotoField value={draft.photo_id} onChange={(id) => set('photo_id', id)} /> }}
        hints={{ photo_id: 'Kept without a password, like the rest of your supplies', volume_l: s.units === 'imperial' ? '1 gallon = 3.785 L' : '', calories_per_unit: 'Check the label: kcal per package × packages per unit' }} />}
    </div>
  );
}

import { useMemo } from 'react';
import { useStore, type Row } from './store';
import { daysUntil, relDate } from './format';

/** Collections whose records are equipment a manual, receipt or warranty can belong to (server/schema.mjs). */
export const ITEM_LABEL: Record<string, string> = { inventory: 'Supplies', power_stations: 'Power stations', generators: 'Generators', power_devices: 'Battery devices', vehicles: 'Vehicles' };

/** What a manual or a receipt / warranty is linked to, as upload parameters and record fields. */
export type Link = { item_collection?: string; item_id?: number; manual_id?: number };

/**
 * Manuals and receipts / warranties of one piece of equipment. A record belongs to the equipment it names
 * (item_collection + item_id); a receipt that names only a manual follows that manual; a manual that names no equipment
 * is a group of its own. Receipts that name nothing are in the "not linked" group (key "none").
 */
export type Group = { key: string; title: string; kind: string; item: Row | null; manuals: Row[]; docs: Row[]; link: Link };

const itemKey = (r: any) => (r?.item_collection && r?.item_id ? `${r.item_collection}:${r.item_id}` : null);

export function useEquipmentGroups(): Group[] {
  const data = useStore((s) => s.data);
  return useMemo(() => {
    const manuals = data.manuals || [];
    const docs = data.equipment_docs || [];
    const byId = new Map(manuals.map((m) => [m.id, m]));
    const groups = new Map<string, Group>();
    const itemOf = (r: any): Row | null => (itemKey(r) ? (data[r.item_collection] || []).find((x) => x.id === r.item_id) || null : null);
    const get = (key: string, from: any): Group => {
      let g = groups.get(key);
      if (g) return g;
      const item = key.startsWith('manual:') || key === 'none' ? null : itemOf(from);
      g = key === 'none'
        ? { key, title: 'Not linked to equipment', kind: '', item: null, manuals: [], docs: [], link: {} }
        : key.startsWith('manual:')
          ? { key, title: [from.brand, from.model].filter(Boolean).join(' ') || from.name, kind: 'Manual only', item: null, manuals: [], docs: [], link: { manual_id: from.id } }
          : { key, title: item?.name || 'Equipment no longer in the plan', kind: ITEM_LABEL[from.item_collection] || from.item_collection, item, manuals: [], docs: [], link: { item_collection: from.item_collection, item_id: from.item_id } };
      groups.set(key, g);
      return g;
    };
    const manualKey = (m: Row) => itemKey(m) || `manual:${m.id}`;
    for (const m of manuals) get(manualKey(m), m).manuals.push(m);
    for (const d of docs) {
      const k = itemKey(d);
      if (k) { get(k, d).docs.push(d); continue; }
      const m = d.manual_id ? byId.get(d.manual_id) : null;
      if (m) { get(manualKey(m), m).docs.push(d); continue; }
      get('none', d).docs.push(d);
    }
    return [...groups.values()].sort((a, b) => (a.key === 'none' ? 1 : b.key === 'none' ? -1 : a.title.localeCompare(b.title)));
  }, [data]);
}

/** The group a manual or receipt belongs to. */
export function groupOf(groups: Group[], collection: 'manuals' | 'equipment_docs', id: number) {
  return groups.find((g) => (collection === 'manuals' ? g.manuals : g.docs).some((r) => r.id === id)) || null;
}

/** Warranty state of a receipt / warranty, for a badge. */
export function warrantyBadge(d: any): { cls: string; text: string } | null {
  const left = daysUntil(d?.warranty_until);
  if (left == null) return null;
  if (left < 0) return { cls: '', text: `Warranty ended ${d.warranty_until}` };
  if (left <= 30) return { cls: 'yellow', text: `Warranty ends ${relDate(d.warranty_until)}` };
  return { cls: 'green', text: `Under warranty until ${d.warranty_until}` };
}

/** The longest warranty of a group, for its heading. */
export function groupWarranty(g: Group) {
  const best = g.docs.filter((d) => d.warranty_until).sort((a, b) => (a.warranty_until < b.warranty_until ? 1 : -1))[0];
  return best ? warrantyBadge(best) : null;
}

/**
 * Manual and receipt / warranty groups of each Supplies item: groups of the item itself, and of a power station or
 * generator that is that item (its inventory_id).
 */
export function useSupplyDocs(): Map<number, Group[]> {
  const groups = useEquipmentGroups();
  return useMemo(() => {
    const out = new Map<number, Group[]>();
    for (const g of groups) {
      if (!g.item || (!g.manuals.length && !g.docs.length)) continue;
      const id = g.link.item_collection === 'inventory' ? g.item.id
        : (g.link.item_collection === 'power_stations' || g.link.item_collection === 'generators') ? (g.item as any).inventory_id : null;
      if (!id) continue;
      out.set(id, [...(out.get(id) || []), g]);
    }
    return out;
  }, [groups]);
}

/** Where to open a group's records from elsewhere: the record itself when there is only one, else the group on the Manuals page. */
export function groupHref(g: Group, kind: 'manuals' | 'docs') {
  const list = kind === 'manuals' ? g.manuals : g.docs;
  if (list.length === 1) return kind === 'manuals' ? `/manuals/${list[0].id}` : `/manuals/doc/${list[0].id}`;
  return `/manuals?open=${encodeURIComponent(g.key)}`;
}

/**
 * Where a group's equipment lives in the plan, for an "open it" link: a supply item opens in Supplies (so does a power
 * station or generator that is also a supply item); other equipment opens its page.
 */
export function itemHref(g: Group): { to: string; label: string } | null {
  const item: any = g.item;
  if (!item) return null;
  const c = g.link.item_collection;
  if (c === 'inventory') return { to: `/supplies?edit=${item.id}`, label: 'Supplies' };
  if ((c === 'power_stations' || c === 'generators') && item.inventory_id) return { to: `/supplies?edit=${item.inventory_id}`, label: 'Supplies' };
  if (c === 'power_stations' || c === 'generators' || c === 'power_devices') return { to: '/power', label: 'Power & batteries' };
  if (c === 'vehicles') return { to: '/household', label: 'Household' };
  return null;
}

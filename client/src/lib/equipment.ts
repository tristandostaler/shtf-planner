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

import * as crud from './crud.mjs';
import { shortfalls } from './calc.mjs';
import { tx } from './db.mjs';

export function shoppingList(ctx) {
  const existing = crud.list('lists', { filter: { kind: 'shopping' } })[0];
  return existing || crud.create('lists', { name: 'Shopping list', kind: 'shopping', icon: '🛒', description: 'Things to buy. Shortfalls can be added automatically.' }, ctx);
}

/** Adds shortfalls to the shopping list, skipping names already on it. `names` limits it to those shortfalls (case-insensitive). */
export function addShortfallsToShopping(ctx, names) {
  return tx(() => {
    const list = shoppingList(ctx);
    const have = new Set(crud.list('list_items', { filter: { list_id: list.id } }).filter((i) => !i.checked).map((i) => i.name.toLowerCase()));
    const only = Array.isArray(names) ? new Set(names.map((n) => String(n).toLowerCase())) : null;
    let added = 0;
    for (const s of shortfalls()) {
      if (only && !only.has(s.name.toLowerCase())) continue;
      if (have.has(s.name.toLowerCase())) continue;
      crud.create('list_items', { list_id: list.id, name: s.name, qty: s.qty, unit: s.unit, category: s.category, notes: s.reason, priority: s.category === 'Water' || s.category === 'Food' ? 'high' : 'normal' }, ctx);
      added++;
    }
    return { list_id: list.id, added };
  });
}

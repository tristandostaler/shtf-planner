// Household-editable dropdown values ("choices") and pre-filled defaults for new records.
// Both live in settings (choices, field_defaults) and are applied onto the shared `collections`
// definitions in memory, so validation, the REST meta, the client forms and the assistant's
// schema all see the household's own values without further plumbing.
import { collections } from './schema.mjs';
import * as crud from './crud.mjs';
import { tx, getDb } from './db.mjs';

/** What a supply category counts toward in the readiness math. */
export const COUNTS = ['water', 'food', 'fuel', 'batteries'];

export const CHOICE_GROUPS = {
  inventory_category: {
    label: 'Supply categories', desc: 'Categories on the Supplies page. "Counts as" decides which readiness totals a category feeds (water liters, food calories, fuel liters, batteries).',
    fields: [['inventory', 'category']], icons: true, counts: true,
    builtinIcons: {
      Water: '💧', Food: '🥫', Medical: '🩹', 'Hygiene & Sanitation': '🧼', Batteries: '🔋', 'Power & Lighting': '🔦', Fuel: '⛽', Cooking: '🔥',
      'Shelter & Warmth': '⛺', Tools: '🛠️', Communication: '📻', Security: '🛡️', Clothing: '🧥', Pets: '🐾', Baby: '🍼', 'Documents & Money': '💵', Barter: '🤝', Other: '📦',
    },
    builtinCounts: { Water: 'water', Food: 'food', Baby: 'food', Fuel: 'fuel', Batteries: 'batteries' },
  },
  battery_type: { label: 'Battery types', desc: 'Used by supplies and battery-powered devices to match stock against need.', fields: [['inventory', 'battery_type'], ['power_devices', 'battery_type']] },
  document_category: {
    label: 'Document categories', desc: 'Groups on the Documents page and in the print binder.', fields: [['documents', 'category']], icons: true,
    builtinIcons: { Identity: '🪪', Financial: '🏦', Medical: '⚕️', 'Property & Insurance': '🏠', Legal: '⚖️', Contacts: '📇', 'Maps & Routes': '🗺️', 'Reference & Manuals': '📘', 'Family & Pets': '👪' },
  },
  scenario_category: { label: 'Scenario categories', desc: 'Kinds of emergency on the Scenarios page.', fields: [['scenarios', 'category']] },
  contact_role: { label: 'Contact roles', desc: 'Roles on the Comms & contacts page.', fields: [['contacts', 'role']] },
  meeting_point_kind: { label: 'Meeting point kinds', desc: 'Kinds of rally point and destination.', fields: [['meeting_points', 'kind']] },
};

// Snapshot the built-in values and defaults before anything is applied.
const BUILTIN = Object.fromEntries(Object.entries(CHOICE_GROUPS).map(([g, d]) => {
  const [c, f] = d.fields[0];
  return [g, [...collections[c].fields[f].values]];
}));
const ORIGINAL_DEFAULTS = Object.fromEntries(Object.entries(collections).map(([c, def]) =>
  [c, Object.fromEntries(Object.entries(def.fields).map(([k, f]) => [k, f.default]))]));

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

function group(name) {
  const g = CHOICE_GROUPS[name];
  if (!g) throw new crud.ValidationError(`Unknown choice group "${name}". Valid: ${Object.keys(CHOICE_GROUPS).join(', ')}`);
  return g;
}

/** Effective values, icons and counts for one group. */
export function effective(name, stored = crud.getSettings().choices) {
  const g = group(name);
  const own = (stored && stored[name]) || {};
  const values = Array.isArray(own.values) && own.values.length ? own.values : BUILTIN[name];
  return {
    values,
    ...(g.icons ? { icons: { ...(g.builtinIcons || {}), ...(own.icons || {}) } } : {}),
    ...(g.counts ? { counts: own.counts || g.builtinCounts || {} } : {}),
    customized: !!own.values,
  };
}

/** Everything the client needs to show and edit choices. */
export function choicesMeta() {
  const stored = crud.getSettings().choices;
  return Object.fromEntries(Object.entries(CHOICE_GROUPS).map(([name, g]) => [name, {
    label: g.label, desc: g.desc, fields: g.fields, icons: !!g.icons, counts: !!g.counts, builtin: BUILTIN[name], ...effective(name, stored),
  }]));
}

/** What a supply category counts toward ('water' | 'food' | 'fuel' | 'batteries' | undefined). */
export function countsAs(category) {
  return effective('inventory_category').counts[category];
}

/** Copy settings onto the in-memory schema. Called at start-up and after every settings change. */
export function applyCustomizations() {
  const s = crud.getSettings();
  for (const [c, defs] of Object.entries(ORIGINAL_DEFAULTS)) for (const [k, d] of Object.entries(defs)) collections[c].fields[k].default = d;
  for (const [name, g] of Object.entries(CHOICE_GROUPS)) {
    const { values } = effective(name, s.choices);
    for (const [c, f] of g.fields) {
      const field = collections[c].fields[f];
      field.values = [...values];
      if (field.default !== undefined && !values.includes(field.default)) field.default = values.find((v) => v === 'Other') || values[0];
    }
  }
  for (const [key, v] of Object.entries(s.field_defaults || {})) {
    const [c, k] = key.split('.');
    const f = collections[c]?.fields[k];
    if (!f || !defaultable(c, k)) continue;
    if (f.type === 'enum' && !f.values.includes(v)) continue;
    f.default = v;
  }
}

export function defaultable(c, k) {
  const def = collections[c];
  const f = def?.fields[k];
  return !!f && !f.appOnly && k !== 'sort' && f.type !== 'json' && def.parent?.field !== k && c !== 'custom_templates';
}

crud.bus.on('change', (e) => { if (e.collections?.includes('settings')) applyCustomizations(); });

function usage(name, value) {
  let n = 0;
  for (const [c, f] of CHOICE_GROUPS[name].fields) n += getDb().prepare(`SELECT COUNT(*) n FROM ${c} WHERE ${f} = ?`).get(value).n;
  return n;
}

function moveRows(name, from, to, ctx) {
  let n = 0;
  for (const [c, f] of CHOICE_GROUPS[name].fields) {
    for (const r of getDb().prepare(`SELECT id FROM ${c} WHERE ${f} = ?`).all(from)) { crud.update(c, r.id, { [f]: to }, ctx); n++; }
  }
  return n;
}

/**
 * Change one choice group. op.action:
 *  add {value, icon?, counts?} · rename {value, to} (records follow) · remove {value, move_to?} ·
 *  set {value, icon?, counts?} · reorder {values} · reset (back to the built-in list).
 */
export function editChoices(name, op, ctx = { source: 'user', batch: crud.newBatch() }) {
  const g = group(name);
  try {
    return tx(() => {
      const all = { ...(crud.getSettings().choices || {}) };
      const cur = effective(name, all);
      const own = { values: [...cur.values], ...(g.icons ? { icons: { ...((all[name] || {}).icons || {}) } } : {}), ...(g.counts ? { counts: { ...cur.counts } } : {}) };
      const value = clean(op.value);
      const find = (v) => own.values.find((x) => same(x, v));
      const setExtras = (v) => {
        if (g.icons && op.icon !== undefined) { if (op.icon) own.icons[v] = clean(op.icon).slice(0, 8); else delete own.icons[v]; }
        if (g.counts && op.counts !== undefined) {
          if (op.counts && !COUNTS.includes(op.counts)) throw new crud.ValidationError(`counts must be one of: ${COUNTS.join(', ')} (or empty)`);
          if (op.counts) own.counts[v] = op.counts; else delete own.counts[v];
        }
      };
      let moved = 0;
      const save = () => {
        crud.setSettings({ choices: { ...all, [name]: own } }, ctx);
        applyCustomizations();
      };
      switch (op.action) {
        case 'add': {
          if (!value) throw new crud.ValidationError('value is required');
          if (find(value)) throw new crud.ValidationError(`"${find(value)}" already exists`);
          own.values.push(value);
          setExtras(value);
          save();
          break;
        }
        case 'set': {
          const v = find(value);
          if (!v) throw new crud.ValidationError(`"${value}" is not one of: ${own.values.join(', ')}`);
          setExtras(v);
          save();
          break;
        }
        case 'rename': {
          const v = find(value);
          const to = clean(op.to);
          if (!v) throw new crud.ValidationError(`"${value}" is not one of: ${own.values.join(', ')}`);
          if (!to) throw new crud.ValidationError('to is required');
          const clash = find(to);
          if (clash && clash !== v) throw new crud.ValidationError(`"${clash}" already exists; remove "${v}" with move_to "${clash}" to merge them`);
          own.values = own.values.map((x) => (x === v ? to : x));
          if (g.icons && own.icons[v] === undefined && cur.icons[v]) own.icons[to] = cur.icons[v];
          if (g.icons && own.icons[v] !== undefined) { own.icons[to] = own.icons[v]; delete own.icons[v]; }
          if (g.counts && own.counts[v]) { own.counts[to] = own.counts[v]; delete own.counts[v]; }
          // Keep the old value valid until its records have moved.
          const keep = { ...own, values: [...own.values, v] };
          crud.setSettings({ choices: { ...all, [name]: keep } }, ctx);
          applyCustomizations();
          moved = moveRows(name, v, to, ctx);
          save();
          // New records that start with it follow too.
          const defaults = { ...(crud.getSettings().field_defaults || {}) };
          const mine = g.fields.map(([c, f]) => `${c}.${f}`).filter((k) => defaults[k] === v);
          if (mine.length) { for (const k of mine) defaults[k] = to; crud.setSettings({ field_defaults: defaults }, ctx); applyCustomizations(); }
          break;
        }
        case 'remove': {
          const v = find(value);
          if (!v) throw new crud.ValidationError(`"${value}" is not one of: ${own.values.join(', ')}`);
          if (own.values.length <= 1) throw new crud.ValidationError('Keep at least one value');
          const n = usage(name, v);
          if (n) {
            const to = op.move_to && find(clean(op.move_to));
            if (!to || to === v) throw new crud.ValidationError(`${n} record${n === 1 ? ' uses' : 's use'} "${v}". Pass move_to with another value to move them first.`);
            moved = moveRows(name, v, to, ctx);
          }
          own.values = own.values.filter((x) => x !== v);
          if (g.icons) delete own.icons[v];
          if (g.counts) delete own.counts[v];
          save();
          break;
        }
        case 'reorder': {
          const vals = (op.values || []).map((x) => find(clean(x))).filter(Boolean);
          if (new Set(vals).size !== own.values.length) throw new crud.ValidationError(`values must list every current value once: ${own.values.join(', ')}`);
          own.values = vals;
          save();
          break;
        }
        case 'reset': {
          const extra = own.values.filter((v) => !BUILTIN[name].includes(v) && usage(name, v));
          if (extra.length) throw new crud.ValidationError(`Records still use ${extra.map((v) => `"${v}"`).join(', ')}. Rename or remove them (with move_to) first.`);
          const { [name]: _, ...rest } = all;
          crud.setSettings({ choices: rest }, ctx);
          applyCustomizations();
          break;
        }
        default:
          throw new crud.ValidationError('action must be add, set, rename, remove, reorder or reset');
      }
      return { ...effective(name), moved };
    });
  } catch (e) {
    applyCustomizations(); // the transaction rolled back; bring the schema back in line with the database
    throw e;
  }
}

/** Set or clear (null / '') pre-filled values for new records of a collection. */
export function setDefaults(collection, values, ctx = { source: 'user', batch: crud.newBatch() }) {
  const def = collections[collection];
  if (!def) throw new crud.ValidationError(`Unknown collection "${collection}"`);
  const next = { ...(crud.getSettings().field_defaults || {}) };
  for (const [k, raw] of Object.entries(values || {})) {
    if (!defaultable(collection, k)) throw new crud.ValidationError(`${collection}.${k} cannot have a default`);
    const key = `${collection}.${k}`;
    if (raw === null || raw === '' || raw === undefined) { delete next[key]; continue; }
    const v = crud.coerce(collection, { [k]: raw }, { partial: true })[k];
    next[key] = def.fields[k].type === 'bool' ? !!v : v;
  }
  crud.setSettings({ field_defaults: next }, ctx);
  applyCustomizations();
  return Object.fromEntries(Object.entries(next).filter(([k]) => k.startsWith(`${collection}.`)));
}

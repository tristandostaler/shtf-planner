// Single source of truth for every collection the app stores.
// The same definitions drive: SQLite tables (auto-migrated), REST validation,
// and the tool schema the AI assistant sees. Add a field here and it shows up everywhere.

export const INVENTORY_CATEGORIES = [
  'Water', 'Food', 'Medical', 'Hygiene & Sanitation', 'Batteries', 'Power & Lighting', 'Fuel',
  'Cooking', 'Shelter & Warmth', 'Tools', 'Communication', 'Security', 'Clothing', 'Pets', 'Baby',
  'Documents & Money', 'Barter', 'Other',
];

export const BATTERY_TYPES = ['AA', 'AAA', 'C', 'D', '9V', 'CR123A', 'CR2032', '18650', 'USB power bank', 'Other'];

const priority = { type: 'enum', values: ['critical', 'high', 'normal', 'low'], default: 'normal', desc: 'How important this is' };

export const collections = {
  members: {
    label: 'Household members',
    desc: 'People and pets the plan must support. Drives food, water and supply calculations.',
    fields: {
      name: { type: 'string', required: true },
      kind: { type: 'enum', values: ['adult', 'senior', 'teen', 'child', 'infant', 'dog', 'cat', 'other_pet'], default: 'adult' },
      birth_date: { type: 'date', desc: 'Date of birth (an estimate is fine for a rescue pet). Age and, for people, the life stage are worked out from it; never store an age by hand when you know this.' },
      age: { type: 'int', desc: 'Legacy whole years. Only used when birth_date is empty.' },
      sex: { type: 'enum', values: ['female', 'male'], desc: 'People only, for the calorie formula. Empty = average of both.' },
      weight_kg: { type: 'number', desc: 'Weight in kilograms. Daily calories are calculated from it (with age and sex for people; species and age for pets) unless calories_per_day is set.' },
      activity: { type: 'enum', values: ['low', 'moderate', 'high'], default: 'moderate', desc: 'Activity level for the calorie formula. Empty = moderate.' },
      calories_per_day: { type: 'int', desc: 'Manual override of daily calories. Empty = calculated from weight, or the default for the kind when there is no weight.' },
      water_l_per_day: { type: 'number', desc: 'Override daily water in liters. Empty = default for kind.' },
      blood_type: { type: 'string' },
      medical: { type: 'text', desc: 'Conditions, mobility needs, devices (CPAP, glasses...)' },
      medications: { type: 'text', desc: 'Legacy free-text note about medications. Do not write new medications here: add one row per medication to the "medications" collection (with the quantity on hand) instead.' },
      allergies: { type: 'text' },
      notes: { type: 'text' },
    },
  },

  medications: {
    label: 'Medications',
    desc: 'One row per medication a household member takes, with how much is on hand and how much is used per day. Days of supply = qty / per_day, compared with the self-sufficiency goal.',
    parent: { field: 'member_id', collection: 'members' },
    fields: {
      member_id: { type: 'int', required: true },
      name: { type: 'string', required: true, desc: 'Medication name, e.g. Metformin' },
      dose: { type: 'string', desc: 'Strength and schedule, e.g. "500 mg twice a day"' },
      qty: { type: 'number', default: 0, desc: 'How much is on hand, in the unit below (e.g. 60 tablets)' },
      unit: { type: 'string', default: 'tablets', desc: 'e.g. tablets, capsules, mL, doses, pens' },
      per_day: { type: 'number', default: 1, desc: 'How many units are taken per day. Empty or 0 = not taken daily (as needed), so no days-of-supply is worked out' },
      expiry_date: { type: 'date', desc: 'YYYY-MM-DD, of the bottle you will use first' },
      notes: { type: 'text' },
    },
  },

  scenarios: {
    label: 'Scenarios',
    desc: 'Emergency scenarios being planned for, each with an action plan (scenario_steps).',
    fields: {
      name: { type: 'string', required: true },
      icon: { type: 'string', desc: 'Emoji icon', default: '⚠️' },
      category: { type: 'enum', values: ['natural', 'infrastructure', 'health', 'economic', 'security', 'personal'], default: 'natural' },
      description: { type: 'text' },
      likelihood: { type: 'int', min: 1, max: 5, default: 3, desc: '1 = rare, 5 = almost certain' },
      impact: { type: 'int', min: 1, max: 5, default: 3, desc: '1 = minor, 5 = catastrophic' },
      duration_days: { type: 'int', default: 3, desc: 'How long you must be self-sufficient' },
      strategy: { type: 'enum', values: ['shelter-in-place', 'evacuate', 'either'], default: 'either' },
      triggers: { type: 'text', desc: 'Signals that mean it is time to act / leave' },
      notes: { type: 'text' },
      active: { type: 'bool', default: false, desc: 'True while this scenario is actually happening (crisis mode)' },
      sort: { type: 'number', default: 0 },
    },
  },

  scenario_steps: {
    label: 'Scenario plan steps',
    desc: 'Action-plan steps belonging to a scenario, grouped by phase.',
    parent: { field: 'scenario_id', collection: 'scenarios' },
    fields: {
      scenario_id: { type: 'int', required: true },
      phase: { type: 'enum', values: ['prepare', 'trigger', 'during', 'after'], default: 'prepare', desc: 'prepare = do now; trigger = the moment it hits; during; after = recovery' },
      text: { type: 'string', required: true },
      done: { type: 'bool', default: false },
      priority,
      assignee: { type: 'string' },
      sort: { type: 'number', default: 0 },
    },
  },

  inventory: {
    label: 'Supplies inventory',
    desc: 'Physical stock on hand: food, water, meds, batteries, fuel, gear. Quantities feed the readiness calculations.',
    fields: {
      name: { type: 'string', required: true },
      category: { type: 'enum', values: INVENTORY_CATEGORIES, default: 'Other' },
      qty: { type: 'number', default: 0, desc: 'Quantity on hand' },
      unit: { type: 'string', default: 'pcs', desc: 'e.g. pcs, cans, kg, lb, L, gal, pack' },
      target_qty: { type: 'number', desc: 'Desired quantity; below this it shows up as a shortfall' },
      calories_per_unit: { type: 'number', desc: 'Food only: kcal per one unit' },
      volume_l: { type: 'number', desc: 'Water or fuel only: liters per one unit' },
      battery_type: { type: 'enum', values: BATTERY_TYPES, desc: 'Batteries only' },
      location: { type: 'string', desc: 'Where it is stored (pantry, garage, go-bag...)' },
      expiry_date: { type: 'date', desc: 'YYYY-MM-DD' },
      purchased_date: { type: 'date' },
      cost_per_unit: { type: 'number' },
      priority,
      notes: { type: 'text' },
    },
  },

  lists: {
    label: 'Lists & kits',
    desc: 'Checklists, go-bags, vehicle kits, packing lists, shopping list. Items live in list_items.',
    fields: {
      name: { type: 'string', required: true },
      kind: { type: 'enum', values: ['kit', 'checklist', 'packing', 'shopping', 'other'], default: 'checklist', desc: 'kit = a physical bag/box you keep packed' },
      icon: { type: 'string', default: '🎒' },
      description: { type: 'text' },
      owner: { type: 'string', desc: 'Whose bag / who is responsible' },
      location: { type: 'string', desc: 'Where the kit lives' },
      scenario_id: { type: 'int', desc: 'Optional scenario this list belongs to' },
      last_checked: { type: 'date', desc: 'Last time the kit was inspected' },
      sort: { type: 'number', default: 0 },
    },
  },

  list_items: {
    label: 'List items',
    desc: 'Items inside a list.',
    parent: { field: 'list_id', collection: 'lists' },
    fields: {
      list_id: { type: 'int', required: true },
      name: { type: 'string', required: true },
      qty: { type: 'number', default: 1 },
      unit: { type: 'string' },
      category: { type: 'string' },
      checked: { type: 'bool', default: false, desc: 'Packed / done / bought' },
      priority,
      notes: { type: 'text' },
      sort: { type: 'number', default: 0 },
    },
  },

  documents: {
    label: 'Documents',
    desc: 'Important documents to have printed copies of, in the go-bag and backed up digitally.',
    fields: {
      name: { type: 'string', required: true },
      category: { type: 'enum', values: ['Identity', 'Financial', 'Medical', 'Property & Insurance', 'Legal', 'Contacts', 'Maps & Routes', 'Reference & Manuals', 'Family & Pets'], default: 'Identity' },
      priority,
      why: { type: 'text', desc: 'Why you need it in an emergency' },
      printed: { type: 'bool', default: false, desc: 'A paper copy has been printed' },
      copies: { type: 'int', default: 0 },
      in_go_bag: { type: 'bool', default: false },
      digital_backup: { type: 'bool', default: false, desc: 'Encrypted USB / offline digital copy exists' },
      location: { type: 'string', desc: 'Where the original/copies are kept' },
      last_reviewed: { type: 'date' },
      notes: { type: 'text' },
    },
  },

  power_devices: {
    label: 'Battery-powered devices',
    desc: 'Devices that need batteries; used to calculate how many batteries to store.',
    fields: {
      name: { type: 'string', required: true },
      battery_type: { type: 'enum', values: BATTERY_TYPES, default: 'AA' },
      batteries_per_set: { type: 'int', default: 2, desc: 'Batteries needed to run the device once' },
      runtime_hours: { type: 'number', default: 10, desc: 'Hours one set lasts' },
      hours_per_day: { type: 'number', default: 2, desc: 'Expected use per day during an emergency' },
      quantity: { type: 'int', default: 1, desc: 'How many of this device' },
      rechargeable: { type: 'bool', default: false },
      notes: { type: 'text' },
    },
  },

  power_stations: {
    label: 'Power stations & home batteries',
    desc: 'Large rechargeable batteries with outlets: portable power stations (EcoFlow, Jackery, Bluetti, Anker SOLIX…) and home backup batteries. Capacity in watt-hours drives how many days the "power_loads" can run.',
    fields: {
      name: { type: 'string', required: true, desc: 'What you call it, e.g. "Kitchen power station"' },
      model: { type: 'string', desc: 'Make and model, e.g. EcoFlow DELTA 2 Max' },
      capacity_wh: { type: 'number', required: true, desc: 'Battery capacity in watt-hours (Wh), including extra batteries attached' },
      output_w: { type: 'number', desc: 'Continuous AC output in watts' },
      surge_w: { type: 'number', desc: 'Peak / surge watts for motor start-up' },
      chemistry: { type: 'enum', values: ['LiFePO4', 'NMC', 'lead-acid', 'other'], default: 'LiFePO4', desc: 'LiFePO4 (LFP) lasts thousands of cycles and keeps charge longer' },
      quantity: { type: 'int', default: 1 },
      usable_percent: { type: 'int', min: 50, max: 100, default: 85, desc: 'Share of capacity you actually get after inverter losses (about 85% on AC)' },
      charge_percent: { type: 'int', min: 0, max: 100, default: 100, desc: 'Charge level right now' },
      solar_input_w: { type: 'number', desc: 'Maximum solar input the unit accepts, in watts' },
      solar_panel_w: { type: 'number', default: 0, desc: 'Watts of solar panels you own for it (0 = none)' },
      last_charged: { type: 'date', desc: 'Last time it was topped up (they slowly self-discharge)' },
      recharge_every_days: { type: 'int', default: 90, desc: 'Top it up at least this often while in storage' },
      location: { type: 'string' },
      notes: { type: 'text' },
    },
  },

  power_loads: {
    label: 'Things to run from stored power',
    desc: 'Appliances and devices you would run from the power stations during an outage, with watts and hours per day. Used to work out how many days the stations last.',
    fields: {
      name: { type: 'string', required: true },
      watts: { type: 'number', required: true, desc: 'Power while running, in watts. For fridges and freezers use the average (about a third of the label) and 24 h/day' },
      hours_per_day: { type: 'number', default: 4, desc: 'Hours per day you would run it' },
      quantity: { type: 'int', default: 1 },
      source: { type: 'enum', values: ['battery', 'generator'], default: 'battery', desc: 'What powers it: "battery" = a power station / power bank / home battery (counts against stored power), "generator" = run from the generator (counts toward fuel)' },
      essential: { type: 'bool', default: true, desc: 'Must run (medical devices, fridge, phone, router) vs nice to have' },
      notes: { type: 'text' },
    },
  },

  cash_stashes: {
    label: 'Cash reserves',
    desc: 'Emergency cash and where it is kept.',
    fields: {
      location: { type: 'string', required: true },
      amount: { type: 'number', default: 0 },
      currency: { type: 'string', default: 'USD' },
      denominations: { type: 'string', desc: 'e.g. "20×$1, 10×$5, 10×$20" — small bills are best' },
      notes: { type: 'text' },
    },
  },

  contacts: {
    label: 'Contacts',
    desc: 'Emergency contacts and the communication plan.',
    fields: {
      name: { type: 'string', required: true },
      role: { type: 'enum', values: ['family', 'out-of-area', 'neighbor', 'friend', 'medical', 'utility', 'emergency-service', 'work', 'school', 'other'], default: 'family' },
      relation: { type: 'string' },
      phone: { type: 'string' },
      alt_phone: { type: 'string' },
      email: { type: 'string' },
      address: { type: 'text' },
      radio: { type: 'string', desc: 'Call sign / GMRS / FRS channel' },
      is_ice: { type: 'bool', default: false, desc: 'In-case-of-emergency contact' },
      notes: { type: 'text' },
    },
  },

  meeting_points: {
    label: 'Meeting points & destinations',
    desc: 'Rally points and evacuation destinations with routes.',
    fields: {
      name: { type: 'string', required: true },
      kind: { type: 'enum', values: ['home', 'neighborhood', 'town', 'out-of-area', 'evacuation-destination'], default: 'neighborhood' },
      address: { type: 'text' },
      route: { type: 'text', desc: 'Primary route and alternates' },
      distance_km: { type: 'number' },
      notes: { type: 'text' },
      sort: { type: 'number', default: 0 },
    },
  },

  tasks: {
    label: 'Tasks & maintenance',
    desc: 'To-dos and recurring maintenance (rotate water, test generator...). Recurring tasks reschedule when completed.',
    fields: {
      title: { type: 'string', required: true },
      category: { type: 'string', default: 'General' },
      due_date: { type: 'date' },
      interval_days: { type: 'int', desc: 'Repeat every N days; empty = one-off' },
      done: { type: 'bool', default: false },
      last_done: { type: 'date' },
      priority,
      notes: { type: 'text' },
    },
  },

  custom_templates: {
    label: 'Custom templates',
    desc: 'The household\'s own kit/checklist and scenario templates, used by "New list" and "Add scenario" next to the built-in ones. A row with base_key replaces that built-in template (same key); with hidden=true and no data it just hides the built-in. Use get_template / save_template to read and write them; data holds the content.',
    fields: {
      type: { type: 'enum', values: ['list', 'scenario'], required: true, default: 'list' },
      base_key: { type: 'string', desc: 'Key of the built-in template this replaces or hides (from list_templates). Empty = a new template of its own' },
      name: { type: 'string', required: true },
      icon: { type: 'string', default: '📋', desc: 'Emoji icon' },
      description: { type: 'text' },
      hidden: { type: 'bool', default: false, desc: 'true = do not offer this template (or the built-in base_key) when creating lists or scenarios' },
      data: { type: 'json', desc: 'Content. type=list: {"kind": "kit|checklist|packing|other", "items": [{"name", "qty", "unit", "category", "priority", "notes"}]}. type=scenario: {"category", "likelihood", "impact", "duration_days", "strategy", "triggers", "steps": {"prepare": [{"text", "priority"}], "trigger": [...], "during": [...], "after": [...]}}' },
      sort: { type: 'number', default: 0 },
    },
  },

  skills: {
    label: 'Skills',
    desc: 'Survival skills to learn and practice.',
    fields: {
      name: { type: 'string', required: true },
      category: { type: 'string', default: 'General' },
      level: { type: 'int', min: 0, max: 5, default: 0, desc: '0 = none, 5 = expert' },
      target_level: { type: 'int', min: 0, max: 5, default: 3 },
      who: { type: 'string', desc: 'Household member(s) with this skill' },
      resources: { type: 'text', desc: 'Courses, books, videos' },
      last_practiced: { type: 'date' },
      notes: { type: 'text' },
    },
  },
};

export const COLLECTION_NAMES = Object.keys(collections);

/** Settings are a key/value store; these are the known keys with defaults. */
export const SETTINGS = {
  household_name: { type: 'string', default: 'My Household' },
  units: { type: 'enum', values: ['imperial', 'metric'], default: 'imperial' },
  currency: { type: 'string', default: 'USD' },
  location: { type: 'string', default: '', desc: 'City / region, helps tailor advice' },
  climate: { type: 'enum', values: ['temperate', 'hot', 'cold', 'arid', 'tropical'], default: 'temperate' },
  housing: { type: 'enum', values: ['house', 'apartment', 'rural', 'mobile', 'other'], default: 'house' },
  target_days: { type: 'int', default: 14, desc: 'Self-sufficiency goal in days' },
  monthly_expenses: { type: 'number', default: 0, desc: 'Essential monthly spending' },
  cash_target: { type: 'number', default: 1000, desc: 'Emergency cash goal' },
  generator_l_per_hour: { type: 'number', default: 0, desc: 'Generator fuel burn; 0 = no generator' },
  generator_hours_per_day: { type: 'number', default: 6 },
  generator_l_per_kwh: { type: 'number', default: 0.5, desc: 'Fuel used per kWh of appliances run from the generator (about 0.3–0.5 L/kWh for a small gasoline unit at moderate load). Used when appliances are set to run from the generator' },
  solar_sun_hours: { type: 'number', default: 4, desc: 'Peak sun hours per day where you live (2 in winter up north, 5–6 in sunny summers)' },
  pace_primary: { type: 'string', default: 'Cell phone call / SMS' },
  pace_alternate: { type: 'string', default: 'Messaging apps / email' },
  pace_contingency: { type: 'string', default: 'Out-of-area contact relays messages' },
  pace_emergency: { type: 'string', default: 'GMRS/FRS radio · note at home · meet at rally point' },
  comms_notes: { type: 'text', default: '' },
  theme: { type: 'enum', values: ['dark', 'light', 'system'], default: 'system' },
  ai_model: { type: 'string', default: '' },
  ai_thinking: { type: 'bool', default: false },
  ai_vision_model: { type: 'string', default: '' },
  ai_web: { type: 'bool', default: true },
  onboarded: { type: 'bool', default: false },
  choices: { type: 'json', default: {}, desc: 'Customized dropdown values (supply categories, battery types…), keyed by choice group. Change with the customize_choices tool, not directly' },
  field_defaults: { type: 'json', default: {}, desc: 'Pre-filled values for new records, keyed "collection.field". Change with the set_default_values tool' },
};

export function sqlType(t) {
  return t === 'int' || t === 'bool' ? 'INTEGER' : t === 'number' ? 'REAL' : 'TEXT';
}

/** JSON schema for one collection's fields (used for AI tool descriptions). */
export function fieldsJsonSchema(name, { forUpdate = false } = {}) {
  const c = collections[name];
  const props = {};
  for (const [k, f] of Object.entries(c.fields)) {
    const p = {};
    if (f.type === 'enum') { p.type = 'string'; p.enum = f.values; }
    else if (f.type === 'int') p.type = 'integer';
    else if (f.type === 'number') p.type = 'number';
    else if (f.type === 'bool') p.type = 'boolean';
    else if (f.type === 'json') p.type = 'object';
    else p.type = 'string';
    const d = [f.desc, f.type === 'date' ? 'YYYY-MM-DD' : null, f.min != null ? `${f.min}-${f.max}` : null].filter(Boolean).join(' ');
    if (d) p.description = d;
    props[k] = p;
  }
  return { type: 'object', properties: props, ...(forUpdate ? {} : { required: Object.entries(c.fields).filter(([, f]) => f.required).map(([k]) => k) }) };
}

// Single source of truth for every collection the app stores.
// The same definitions drive: SQLite tables (auto-migrated), REST validation,
// and the tool schema the AI assistant sees. Add a field here and it shows up everywhere.

export const INVENTORY_CATEGORIES = [
  'Water', 'Food', 'Medical', 'Hygiene & Sanitation', 'Batteries', 'Power & Lighting', 'Fuel',
  'Cooking', 'Shelter & Warmth', 'Tools', 'Communication', 'Security', 'Clothing', 'Pets', 'Baby',
  'Documents & Money', 'Barter', 'Other',
];

export const BATTERY_TYPES = ['AA', 'AAA', 'C', 'D', '9V', 'CR123A', 'CR2032', '18650', 'USB power bank', 'Other'];

/** Collections that hold equipment a manual, receipt or warranty can belong to. */
export const EQUIPMENT_COLLECTIONS = ['inventory', 'power_stations', 'generators', 'power_devices', 'vehicles'];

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
      photo_id: { type: 'int', appOnly: true, desc: 'Photo anyone using Ready can see, uploaded in the app. Set by the app: never set or change it yourself' },
      photo_vault_id: { type: 'int', appOnly: true, desc: 'Vault file holding a photo that only shows after the vault password is entered. Set by the app: never set or change it yourself, and you cannot read it' },
      card_contacts: { type: 'json', desc: 'Extra contacts printed under "If found or hurt, call" on this person\'s wallet card in the binder, after the household\'s card_contacts_all: an array of contact ids, in order, e.g. [4, 2]. At most 5 contacts are printed in all. Nothing here and in card_contacts_all = automatic (ICE contacts first, then A to Z)' },
      notes: { type: 'text' },
    },
  },

  medications: {
    label: 'Medications',
    desc: 'One row per medication a household member takes, with how much was on hand on a given day (qty, counted_on) and how much is used per day. What is left today = qty - per_day × days since counted_on (never below 0); days of supply = that / per_day, compared with the self-sufficiency goal. When you change qty, counted_on is set to today unless you give it.',
    parent: { field: 'member_id', collection: 'members' },
    fields: {
      member_id: { type: 'int', required: true },
      name: { type: 'string', required: true, desc: 'Medication name, e.g. Metformin' },
      dose: { type: 'string', desc: 'Strength and schedule, e.g. "500 mg twice a day"' },
      qty: { type: 'number', default: 0, desc: 'How much was on hand on counted_on, in the unit below (e.g. 60 tablets). It counts down by per_day each day after that' },
      unit: { type: 'string', default: 'tablets', desc: 'e.g. tablets, capsules, mL, doses, pens' },
      per_day: { type: 'number', default: 1, desc: 'How many units are taken per day; fractions allowed (0.5 = one every 2 days). Empty or 0 = not taken daily (as needed), so nothing counts down and no days-of-supply is worked out' },
      counted_on: { type: 'date', desc: 'YYYY-MM-DD the qty was counted. Set to today automatically when qty is entered or changed. Empty = qty does not count down' },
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
      water_days: { type: 'int', min: 1, desc: 'Days of stored water to plan for. Empty = the full duration_days. Set it lower when the household will rely on a sustainable source (well, rain catchment, filter) for the rest of a long scenario.' },
      strategy: { type: 'enum', values: ['shelter-in-place', 'evacuate', 'either'], default: 'either' },
      triggers: { type: 'text', desc: 'Signals that mean it is time to act / leave' },
      notes: { type: 'text' },
      active: { type: 'bool', default: false, desc: 'True while this scenario is actually happening (crisis mode)' },
      activated_at: { type: 'string', desc: 'When crisis mode was last turned on (ISO date-time). Set automatically when active becomes true; drives the crisis clock' },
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
      photo_id: { type: 'int', appOnly: true, desc: 'Photo of the item, uploaded in the app. Set by the app: never set or change it yourself' },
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
    desc: 'Important documents to have printed copies of, in the go-bag, in a safe and backed up digitally. Each document only counts the checks that apply to it (see not_needed).',
    fields: {
      name: { type: 'string', required: true },
      category: { type: 'enum', values: ['Identity', 'Financial', 'Medical', 'Property & Insurance', 'Legal', 'Contacts', 'Maps & Routes', 'Reference & Manuals', 'Family & Pets'], default: 'Identity' },
      priority,
      why: { type: 'text', desc: 'Why you need it in an emergency' },
      printed: { type: 'bool', default: false, desc: 'A paper copy has been printed' },
      copies: { type: 'int', default: 0 },
      in_go_bag: { type: 'bool', default: false },
      digital_backup: { type: 'bool', default: false, desc: 'Encrypted USB / offline digital copy exists' },
      in_safe: { type: 'bool', default: false, desc: 'The original or a copy is kept in a physical safe (fireproof / waterproof)' },
      not_needed: { type: 'json', default: ['in_safe'], desc: 'Checks that do not apply to this document and are left out of its score, as an array of: "printed", "in_go_bag", "digital_backup", "in_safe". Example: a spare house key kept in the safe is ["printed", "digital_backup"]. Not set = ["in_safe"] (the safe is opt-in); [] = every check applies' },
      location: { type: 'string', desc: 'Where the original/copies are kept' },
      last_reviewed: { type: 'date' },
      notes: { type: 'text' },
    },
  },

  manuals: {
    label: 'Manuals',
    desc: 'User manuals for the household\'s equipment (generator, power station, radio, water filter, stove, vehicle…), kept as PDFs in the app so they can be read offline. The text of each PDF is indexed: use search_manuals and read_manual to answer questions from it, save_manual_from_url to download one, and write summary and toc yourself after reading it.',
    fields: {
      name: { type: 'string', required: true, desc: 'What the manual is, e.g. "Honda EU2200i owner\'s manual"' },
      brand: { type: 'string', desc: 'Manufacturer' },
      model: { type: 'string', desc: 'Model name / number the manual covers' },
      item_collection: { type: 'enum', values: EQUIPMENT_COLLECTIONS, desc: 'Collection of the piece of equipment this manual is for (with item_id)' },
      item_id: { type: 'int', desc: 'id of that equipment record in item_collection' },
      source_url: { type: 'string', desc: 'Where the PDF came from (manufacturer page or PDF address)' },
      summary: { type: 'text', desc: 'Short summary written after reading the manual (Markdown): what it covers, key specs, maintenance schedule, safety warnings, troubleshooting highlights' },
      toc: { type: 'json', desc: 'Table of contents: [{"title": "Oil change", "page": 34, "level": 1}], page = page number in the PDF (1 = first page of the file, not the printed number), level 1-3. Leave empty when the PDF has its own bookmarks (read_manual shows them as outline)' },
      notes: { type: 'text' },
      file_id: { type: 'int', appOnly: true, desc: 'The stored PDF. Set by the app: never set or change it yourself' },
    },
  },

  equipment_docs: {
    label: 'Receipts & warranties',
    desc: 'Proof of purchase and warranty papers for the household\'s equipment: receipts, invoices, warranty cards, extended-warranty confirmations (often an email), registrations. Each can hold one file (photo, PDF, saved email or text file) kept with the manuals, not encrypted. Link it to the same equipment as its manual (item_collection + item_id) so they show together; manual_id links it to a manual when the equipment is not in the plan. Read the file with read_equipment_document; a photo attached in chat can be saved with save_chat_photo. Fill in purchase and warranty fields from what the document says, never guess dates.',
    fields: {
      name: { type: 'string', required: true, desc: 'What it is, e.g. "Receipt: Honda EU2200i, Home Depot" or "Extended warranty: Jackery 1000 Plus"' },
      kind: { type: 'enum', values: ['Receipt', 'Warranty', 'Extended warranty', 'Registration', 'Other'], default: 'Receipt' },
      item_collection: { type: 'enum', values: EQUIPMENT_COLLECTIONS, desc: 'Collection of the piece of equipment this is for (with item_id)' },
      item_id: { type: 'int', desc: 'id of that equipment record in item_collection' },
      manual_id: { type: 'int', desc: 'id of the manual of the same equipment, when the equipment itself is not in the plan' },
      purchase_date: { type: 'date' },
      store: { type: 'string', desc: 'Where it was bought (shop or website)' },
      price: { type: 'number', desc: 'Price paid' },
      order_number: { type: 'string', desc: 'Order, invoice or receipt number' },
      serial_number: { type: 'string', desc: 'Serial number of the unit, often needed for a claim' },
      warranty_provider: { type: 'string', desc: 'Who honours the warranty: the manufacturer, the store or an insurer' },
      warranty_until: { type: 'date', desc: 'Last day of cover (purchase date + warranty length when only the length is given)' },
      coverage: { type: 'text', desc: 'What the warranty covers and excludes, and conditions (registration, keeping the receipt, maintenance records)' },
      claim_contact: { type: 'string', desc: 'How to make a claim: phone, website or email' },
      details: { type: 'text', desc: 'Text of the document when there is no file, e.g. a pasted confirmation email' },
      notes: { type: 'text' },
      file_id: { type: 'int', appOnly: true, desc: 'The stored file. Set by the app: never set or change it yourself' },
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
      generator_charging: { type: 'bool', default: false, desc: 'Can be recharged from the generator: what solar and its stored charge cannot cover over the target days counts toward generator fuel' },
      ac_charge_w: { type: 'number', desc: 'Watts it draws when charging from an outlet or the generator (AC charging input; many units let you lower it in their app)' },
      inventory_id: { type: 'int', desc: 'The Supplies (inventory) item that is this unit, if it is also listed there. Empty = not linked' },
      last_charged: { type: 'date', desc: 'Last time it was topped up (they slowly self-discharge)' },
      recharge_every_days: { type: 'int', default: 90, desc: 'Top it up at least this often while in storage' },
      location: { type: 'string' },
      notes: { type: 'text' },
    },
  },

  generators: {
    label: 'Generators',
    desc: 'Fuel generators. Running and surge watts set what it can power at once; the fuel it runs on and whether it is an inverter shape the charging plan for power stations. Fuel use comes from the generator settings (generator_l_per_kwh, or burn rate and run time).',
    fields: {
      name: { type: 'string', required: true, desc: 'What you call it, e.g. "Firman dual-fuel"' },
      model: { type: 'string', desc: 'Make and model, e.g. Firman WH3300iE' },
      kind: { type: 'enum', values: ['inverter', 'conventional'], default: 'inverter', desc: 'Inverter generators give clean power that electronics and power stations accept, and throttle down at light load (less fuel). Conventional ones run at constant speed' },
      fuel: { type: 'enum', values: ['gasoline', 'dual-fuel', 'tri-fuel', 'propane', 'diesel'], default: 'gasoline', desc: 'Fuels it can run on: dual-fuel = gasoline or propane; tri-fuel adds natural gas' },
      runs_on: { type: 'enum', values: ['gasoline', 'propane', 'natural gas', 'diesel'], default: 'gasoline', desc: 'The fuel you plan to run it on during an outage (for dual- and tri-fuel)' },
      running_w: { type: 'number', desc: 'Rated (running) watts on gasoline (or on its only fuel)' },
      surge_w: { type: 'number', desc: 'Starting / peak watts on gasoline (or on its only fuel)' },
      running_w_propane: { type: 'number', desc: 'Rated watts on propane (usually about 10% less). Empty = 90% of the gasoline rating' },
      surge_w_propane: { type: 'number', desc: 'Starting watts on propane. Empty = 90% of the gasoline rating' },
      inventory_id: { type: 'int', desc: 'The Supplies (inventory) item that is this generator, if it is also listed there. Empty = not linked' },
      last_run: { type: 'date', desc: 'YYYY-MM-DD of the last test run (start it and run it under load for 15–30 minutes from time to time, so the fuel system and battery stay ready). Set it to today when the user says they ran it. Empty = never recorded' },
      run_every_days: { type: 'int', desc: 'Remind about a test run every N days; 0 = no reminders. Empty = follow the recurring task that test-runs the generator (its interval_days), or 30 days without one' },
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
      distance_km: { type: 'number', desc: 'Road distance from home. Empty = estimated from the coordinates' },
      lat: { type: 'number', desc: 'Latitude in decimal degrees (WGS-84), shown on the offline map' },
      lon: { type: 'number', desc: 'Longitude in decimal degrees (WGS-84)' },
      waypoint_id: { type: 'int', desc: 'The map waypoint (waypoints id) this meeting point is at. Linked, they share coordinates: setting it copies the waypoint\'s lat/lon, and moving either one moves the other. Empty = not linked' },
      notes: { type: 'text' },
      sort: { type: 'number', default: 0 },
    },
  },

  waypoints: {
    label: 'Map waypoints',
    desc: 'Places marked on the offline map: water sources, caches, shelters, hazards, fuel, medical help, routes\' turning points, and the places meeting points are at (a meeting point links one with waypoint_id).',
    fields: {
      name: { type: 'string', required: true },
      kind: { type: 'enum', values: ['water', 'cache', 'shelter', 'medical', 'fuel', 'food', 'hazard', 'checkpoint', 'other'], default: 'other' },
      lat: { type: 'number', required: true, desc: 'Latitude in decimal degrees (WGS-84)' },
      lon: { type: 'number', required: true, desc: 'Longitude in decimal degrees (WGS-84)' },
      notes: { type: 'text' },
    },
  },

  routes: {
    label: 'Map routes',
    desc: 'Routes planned on the offline map, by car or on foot. The line itself is drawn by the user on the Maps page (it follows the roads in the map picture): you can rename a route, edit its notes or delete it, but not draw or change its line, so do not create routes.',
    fields: {
      name: { type: 'string', required: true },
      mode: { type: 'enum', values: ['drive', 'walk'], default: 'drive' },
      distance_km: { type: 'number', desc: 'Length of the route. Set by the app from the line' },
      notes: { type: 'text' },
      shape: { type: 'json', appOnly: true, desc: 'The line on the map. Set by the app: never set or change it yourself' },
    },
  },

  vehicles: {
    label: 'Vehicles',
    desc: 'Vehicles you could evacuate in, for the bug-out range check against meeting points.',
    fields: {
      name: { type: 'string', required: true },
      fuel: { type: 'enum', values: ['gasoline', 'diesel', 'electric', 'other'], default: 'gasoline' },
      tank_l: { type: 'number', desc: 'Tank size in liters (battery: usable kWh for electric)' },
      l_per_100km: { type: 'number', desc: 'Consumption in L/100 km (kWh/100 km for electric), loaded and on the highway' },
      fuel_pct: { type: 'int', min: 0, max: 100, default: 100, desc: 'How full it usually is (keep it above half)' },
      extra_l: { type: 'number', default: 0, desc: 'Fuel carried in cans, in liters' },
      seats: { type: 'int', default: 5 },
      notes: { type: 'text' },
    },
  },

  crisis_log: {
    label: 'Crisis log',
    desc: 'Timestamped log kept during an emergency: what happened, decisions, check-ins (who and where), radio traffic, supplies used, injuries. Newest first. Add entries when the user reports events during a crisis. After it passes, claims and expenses go here too (kind claim / expense, with amount, reference and follow_up); the Recovery & claims page totals them.',
    fields: {
      at: { type: 'string', desc: 'When it happened, ISO date-time (e.g. 2026-12-08T15:30:00Z). Leave empty for now.' },
      kind: { type: 'enum', values: ['note', 'decision', 'checkin', 'radio', 'supplies', 'medical', 'damage', 'claim', 'expense', 'other'], default: 'note', desc: 'claim = an insurance, government or aid claim; expense = money spent because of the emergency (receipt kept)' },
      text: { type: 'text', required: true },
      who: { type: 'string', desc: 'Who it is about or who reported it (checked in: the person; radio: the station or call sign)' },
      place: { type: 'string', desc: 'Where, e.g. a meeting point name or an MGRS grid reference' },
      channel: { type: 'string', desc: 'Radio channel or frequency, for radio and check-in entries' },
      scenario_id: { type: 'int', desc: 'The scenario in crisis mode when this happened' },
      amount: { type: 'number', desc: 'claim: amount claimed; expense: amount spent; damage: estimated cost' },
      reference: { type: 'string', desc: 'Claim, file or receipt number' },
      follow_up: { type: 'date', desc: 'When to call back or the deadline; shows an alert on the dashboard until resolved' },
      resolved: { type: 'bool', default: false, desc: 'Claim settled, expense reimbursed, or follow-up done' },
    },
  },

  radio_channels: {
    label: 'Radio channels',
    desc: 'The household\'s radio channel plan (FRS/GMRS, MURS, ham repeaters, NOAA, CB). Exports to CHIRP CSV for programming radios.',
    fields: {
      name: { type: 'string', required: true, desc: 'Short name shown on the radio (CHIRP allows about 6–8 characters)' },
      mhz: { type: 'number', required: true, desc: 'Receive frequency in MHz' },
      duplex: { type: 'enum', values: ['', '+', '-', 'split', 'off'], default: '', desc: 'Repeater offset direction: + or -, split = transmit on offset_mhz exactly, off = receive only' },
      offset_mhz: { type: 'number', default: 0, desc: 'Repeater offset in MHz (or the transmit frequency when duplex is split)' },
      tone_mode: { type: 'enum', values: ['', 'Tone', 'TSQL', 'DTCS'], default: '', desc: 'Tone = CTCSS on transmit; TSQL = on transmit and receive' },
      tone: { type: 'number', desc: 'CTCSS tone in Hz, e.g. 141.3' },
      dtcs: { type: 'int', desc: 'DCS code, e.g. 23' },
      mode: { type: 'enum', values: ['FM', 'NFM', 'AM', 'USB', 'LSB', 'CW', 'DIG'], default: 'FM' },
      service: { type: 'enum', values: ['FRS', 'GMRS', 'MURS', 'Amateur', 'NOAA', 'CB', 'Marine', 'Scanner', 'Other'], default: 'Other' },
      purpose: { type: 'string', desc: 'What the household uses it for, e.g. "family check-in", "local repeater"' },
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
      data: { type: 'json', desc: 'Content. type=list: {"kind": "kit|checklist|packing|other", "items": [{"name", "qty", "unit", "category", "priority", "notes"}]}. type=scenario: {"category", "likelihood", "impact", "duration_days", "water_days", "strategy", "triggers", "steps": {"prepare": [{"text", "priority"}], "trigger": [...], "during": [...], "after": [...]}}' },
      sort: { type: 'number', default: 0 },
    },
  },

  reference_cards: {
    label: 'Reference cards',
    desc: 'The household\'s own offline reference cards, shown on Field tools → Reference after the built-in ones and printed with the binder (e.g. how to shut off the gas, the well pump reset, a neighbor\'s generator). Body is short markdown: **bold**, "- " bullet lines and "1. " numbered lines.',
    fields: {
      title: { type: 'string', required: true },
      icon: { type: 'string', default: '📘', desc: 'Emoji icon' },
      body: { type: 'text', required: true, desc: 'Card text in short markdown: **bold**, "- " bullets, "1. " numbered steps' },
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
  default_map: { type: 'string', default: '', desc: 'Map the Maps page opens on: "" = automatic (the first offline tile map, or one covering the place being shown), an online map (each browser keeps the areas it has viewed for offline use): "online" = OpenStreetMap street map, "opentopo" = OpenTopoMap topographic map, "esri-dark" = dark map, "esri-satellite" = satellite pictures, or the id of an offline map (as text). Set by the user on the Maps page or in Settings' },
  solar_sun_hours: { type: 'number', default: 4, desc: 'Peak sun hours per day where you live (2 in winter up north, 5–6 in sunny summers)' },
  pace_primary: { type: 'string', default: 'Cell phone call / SMS' },
  pace_alternate: { type: 'string', default: 'Messaging apps / email' },
  pace_contingency: { type: 'string', default: 'Out-of-area contact relays messages' },
  pace_emergency: { type: 'string', default: 'GMRS/FRS radio · note at home · meet at rally point' },
  comms_notes: { type: 'text', default: '' },
  emergency_number: { type: 'string', default: '911 / 112', desc: 'Emergency number printed at the top of the binder and on wallet cards' },
  poison_control: { type: 'string', default: '', desc: 'Poison control phone number, printed in the binder' },
  utility_outage_line: { type: 'string', default: '', desc: 'Power/utility outage phone line, printed in the binder' },
  water_shutoff: { type: 'string', default: '', desc: 'Where the water main shut-off is (and what tool it needs), printed in the binder' },
  gas_shutoff: { type: 'string', default: '', desc: 'Where the gas meter shut-off is (and what tool it needs), printed in the binder' },
  electric_panel: { type: 'string', default: '', desc: 'Where the electrical panel / main breaker is, printed in the binder' },
  go_trigger: { type: 'text', default: '', desc: 'Stay-or-go plan: what makes the household leave, decided in advance (e.g. evacuation order, water at the curb, no heat for 12 h). Otherwise stay' },
  go_decider: { type: 'string', default: '', desc: 'Stay-or-go plan: who decides when the household cannot all talk' },
  go_phrase: { type: 'string', default: '', desc: 'Stay-or-go plan: family phrase that means "leave now", also asked of anyone who comes to pick up a child' },
  go_primary_point: { type: 'int', default: null, desc: 'Stay-or-go plan: id of the meeting_points record to go to first' },
  go_backup_point: { type: 'int', default: null, desc: 'Stay-or-go plan: id of the meeting_points record to go to when the first is out of reach (in another direction)' },
  go_route_driven: { type: 'date', default: null, desc: 'Stay-or-go plan: last date the evacuation route was actually driven' },
  shelter_room: { type: 'string', default: '', desc: 'Stay-or-go plan: the room to shelter in (inside, few windows, lowest floor for storms)' },
  radio_primary_channel: { type: 'int', default: null, desc: 'id of the radio_channels record the family uses first (printed on wallet cards and marked in the binder). Empty = the first channel whose purpose or name mentions family/check-in' },
  radio_backup_channel: { type: 'int', default: null, desc: 'id of the radio_channels record to switch to when the primary channel is busy or jammed (printed on wallet cards). Empty = none' },
  card_contacts_all: { type: 'json', default: [], desc: 'Contact ids printed first under "If found or hurt, call" on every household member\'s wallet card, in order, e.g. [1, 3]. Each member\'s own card_contacts follow, up to 5 in all' },
  checkins: { type: 'json', default: [], desc: 'Radio check-in schedule, exactly these keys: [{"every": "hour"|"day", "minute": 0-59, "hour": 0-23 (daily only), "duration_min": 5, "channel": "GMRS 20", "notes": "what to report"}]. Daily 08:00 = {"every": "day", "hour": 8, "minute": 0}. Put labels and instructions in notes' },
  home_lat: { type: 'number', default: null, desc: 'Home latitude (decimal degrees): centers the offline map, sunrise times, distances to meeting points' },
  home_lon: { type: 'number', default: null, desc: 'Home longitude (decimal degrees)' },
  magnetic_declination: { type: 'number', default: null, desc: 'Local magnetic declination in degrees, east positive (14°W = -14), from a topographic map or NOAA' },
  official_alerts: { type: 'enum', values: ['off', 'us', 'ca'], default: 'off', desc: 'Official weather/emergency alerts for the home location: us = National Weather Service, ca = Environment Canada. Sends rounded home coordinates to that service.' },
  ha_links: { type: 'json', default: [], desc: 'Home Assistant sensors linked to the plan (set up on the Settings page)' },
  theme: { type: 'enum', values: ['dark', 'light', 'system'], default: 'system' },
  ai_model: { type: 'string', default: '' },
  ai_thinking: { type: 'bool', default: false },
  ai_reasoning_effort: { type: 'enum', values: ['low', 'high', 'max'], default: 'high', desc: 'How hard the assistant thinks when thinking mode is on: low is fastest and cheapest, max is the most thorough' },
  ai_vision_model: { type: 'string', default: '' },
  ai_web: { type: 'bool', default: true },
  ai_instructions: { type: 'text', default: '', desc: 'Custom instructions the household wrote for the assistant, added to every chat. Synced with the Android app' },
  onboarded: { type: 'bool', default: false },
  choices: { type: 'json', default: {}, desc: 'Customized dropdown values (supply categories, battery types…), keyed by choice group. Change with the customize_choices tool, not directly' },
  field_defaults: { type: 'json', default: {}, desc: 'Pre-filled values for new records, keyed "collection.field". Change with the set_default_values tool' },
};

export function sqlType(t) {
  return t === 'int' || t === 'bool' ? 'INTEGER' : t === 'number' ? 'REAL' : 'TEXT';
}

/** Drops fields only the app itself may set (photo links), from a record the assistant wants to write. */
export function withoutAppOnly(name, data) {
  if (!data || typeof data !== 'object') return data;
  const out = { ...data };
  for (const [k, f] of Object.entries(collections[name]?.fields || {})) if (f.appOnly) delete out[k];
  return out;
}

/** JSON schema for one collection's fields (used for AI tool descriptions). App-only fields are left out. */
export function fieldsJsonSchema(name, { forUpdate = false } = {}) {
  const c = collections[name];
  const props = {};
  for (const [k, f] of Object.entries(c.fields)) {
    if (f.appOnly) continue;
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

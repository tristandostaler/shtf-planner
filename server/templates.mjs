// Curated starter content. Sources of inspiration: FEMA/Ready.gov kit lists, Red Cross,
// MSB "If crisis or war comes", community prepper checklists (BugOutBag, HomePrep, Tik).
import { create, update, list, get, today, addDays, coerce, normalizers, ValidationError } from './crud.mjs';
import { householdProfile, L_PER_GAL } from './calc.mjs';
import { collections } from './schema.mjs';
import { effective, CHOICE_GROUPS } from './choices.mjs';

/**
 * Built-in starter content uses the built-in dropdown values. When the household renamed or removed one,
 * use its counterpart (a supply category that counts the same way) or the field's default instead of failing.
 */
function fitChoices(collection, data) {
  const out = { ...data };
  for (const [k, f] of Object.entries(collections[collection].fields)) {
    if (f.type !== 'enum' || out[k] == null || f.values.some((v) => v.toLowerCase() === String(out[k]).toLowerCase())) continue;
    let alt;
    if (collection === 'inventory' && k === 'category') {
      const kind = CHOICE_GROUPS.inventory_category.builtinCounts[out[k]];
      const { counts } = effective('inventory_category');
      alt = kind && f.values.find((v) => counts[v] === kind);
    }
    if (alt) out[k] = alt; else delete out[k];
  }
  return out;
}

const P = (text, priority = 'normal') => ({ text, priority });

export const SCENARIO_TEMPLATES = {
  power_outage: {
    name: 'Extended power outage', icon: '🔌', category: 'infrastructure', likelihood: 4, impact: 3, duration_days: 7, strategy: 'shelter-in-place',
    description: 'Grid down for days to weeks due to storms, heat waves or grid failure. No lights, refrigeration, pumps, internet or card payments.',
    triggers: 'Power out > 4h with no restoration estimate; utility announces multi-day outage.',
    steps: {
      prepare: [P('Store water for the full duration (well pumps stop without power)', 'critical'), P('Stock flashlights/headlamps + batteries for every person', 'high'), P('Keep a battery/crank NOAA weather radio', 'high'), P('Get a power bank per phone and a solar panel or car charger'), P('Have a no-power cooking method (camp stove + fuel) used outdoors only', 'high'), P('Keep cash in small bills — card terminals go down'), P('Install battery CO alarms if using generator / heaters', 'critical'), P('Know how to manually open the garage door')],
      trigger: [P('Unplug sensitive electronics to avoid surge damage'), P('Note the time — start the fridge/freezer clock (fridge 4h, full freezer 48h)', 'high'), P('Check on elderly neighbors'), P('Report the outage to the utility')],
      during: [P('Eat fridge food first, then freezer, then pantry'), P('Run generator 6+ m (20 ft) from windows — never indoors', 'critical'), P('Keep phones in low power mode; set radio check-in times'), P('Layer up / consolidate family in one room to stay warm or cool')],
      after: [P('Discard perishable food held above 4°C / 40°F for 2+ hours', 'high'), P('Restock batteries, fuel and water used'), P('Write down what was missing for next time')],
    },
  },
  winter_storm: {
    name: 'Winter storm / ice storm', icon: '🌨️', category: 'natural', likelihood: 3, impact: 3, duration_days: 5, strategy: 'shelter-in-place',
    description: 'Heavy snow, ice and extreme cold. Roads closed, power lines down, frozen pipes.',
    triggers: 'Winter storm warning issued; forecast of freezing rain or blizzard.',
    steps: {
      prepare: [P('Have a safe backup heat source and fuel (indoor-rated only)', 'critical'), P('Sleeping bags / wool blankets rated for cold for each person', 'high'), P('Insulate pipes and know where the water main shutoff is', 'high'), P('Winter car kit: blanket, shovel, traction, scraper', 'normal'), P('Rock salt / sand and snow shovel')],
      trigger: [P('Fill bathtubs for flushing water'), P('Fill up the car fuel tank'), P('Let faucets drip to prevent freezing'), P('Bring pets inside')],
      during: [P('Close off unused rooms; hang blankets over doors'), P('Watch for frostbite and hypothermia signs', 'high'), P('Avoid travel; if stranded, stay in the car and run engine 10 min/hour with window cracked')],
      after: [P('Check pipes for cracks before turning water back on'), P('Clear vents and exhaust pipes of snow', 'high'), P('Check roof for snow load'), P('Work through the "Recovery after an emergency" list; log damage, expenses and claims', 'high')],
    },
  },
  hurricane: {
    name: 'Hurricane / tropical storm', icon: '🌀', category: 'natural', likelihood: 3, impact: 4, duration_days: 14, strategy: 'either',
    description: 'High winds, storm surge and flooding followed by long outages and supply disruption.',
    triggers: 'Hurricane watch (48h) / warning (36h); mandatory evacuation order for your zone.',
    steps: {
      prepare: [P('Know your evacuation zone and route', 'critical'), P('Plywood or shutters for windows'), P('2 weeks of water and food', 'critical'), P('Waterproof bag for documents', 'high'), P('Flood insurance (30-day waiting period!)', 'high'), P('Photograph home and belongings for insurance')],
      trigger: [P('Fill vehicles and gas cans'), P('Bring in outdoor furniture and anything that can fly'), P('Turn fridge/freezer to coldest settings'), P('Fill bathtubs and containers with water'), P('Leave early if ordered — traffic jams kill', 'critical')],
      during: [P('Stay in an interior room away from windows'), P('Do not go out in the eye of the storm'), P('Monitor NOAA radio')],
      after: [P('Avoid floodwater — contamination and live wires', 'critical'), P('Document damage with photos before cleanup'), P('Check on neighbors'), P('Boil water until advisory lifted'), P('Work through the "Recovery after an emergency" list; log damage, expenses and claims', 'high')],
    },
  },
  earthquake: {
    name: 'Major earthquake', icon: '🌋', category: 'natural', likelihood: 2, impact: 5, duration_days: 14, strategy: 'either',
    description: 'Sudden severe shaking; collapsed structures, gas leaks, fires, water mains broken, no services for weeks.',
    triggers: 'Shaking starts — Drop, Cover, Hold On. Afterwards: gas smell, structural damage, tsunami warning (coast).',
    steps: {
      prepare: [P('Secure tall furniture and water heater to studs', 'high'), P('Know how to shut off gas — keep a wrench at the meter', 'critical'), P('Shoes and flashlight under every bed', 'high'), P('2 weeks of water — mains will break', 'critical'), P('Practice Drop, Cover, Hold On with the family'), P('Pick an out-of-area contact (local lines jam)')],
      trigger: [P('Drop, Cover, Hold On until shaking stops', 'critical'), P('If coastal and shaking is long/strong, walk to high ground immediately', 'critical')],
      during: [P('Check for injuries; apply first aid'), P('Smell for gas — shut off only if leaking', 'high'), P('Expect aftershocks; stay out of damaged buildings'), P('Text, do not call — keep lines free')],
      after: [P('Inspect home for structural damage before re-entering'), P('Photograph damage'), P('Purify water if supply is suspect'), P('Work through the "Recovery after an emergency" list; log damage, expenses and claims', 'high')],
    },
  },
  wildfire: {
    name: 'Wildfire evacuation', icon: '🔥', category: 'natural', likelihood: 3, impact: 4, duration_days: 7, strategy: 'evacuate',
    description: 'Fast-moving fire forcing evacuation with minutes of notice; smoke and air quality hazards.',
    triggers: 'Evacuation warning (get set) / order (go now); visible smoke column nearby; red-flag warning.',
    steps: {
      prepare: [P('Create 30 m / 100 ft defensible space around the home', 'high'), P('Go-bags packed and by the door', 'critical'), P('N95 masks for everyone', 'high'), P('Plan 2 routes out of the neighborhood'), P('Keep car fuel above half during fire season', 'high'), P('Pre-arrange where pets/livestock go')],
      trigger: [P('Grab the 5 Ps: People/pets, Papers, Prescriptions, Pictures, Personal computer', 'critical'), P('Close all windows and doors, leave lights on, unlock door'), P('Move flammable furniture away from windows'), P('Leave early — do not wait for an order if conditions look bad', 'critical')],
      during: [P('Drive with headlights on, windows up, recirculate air'), P('Check in at the evacuation center / with out-of-area contact')],
      after: [P('Return only when officials say it is safe'), P('Wear N95 and gloves during cleanup — ash is toxic'), P('Contact insurer, document losses'), P('Work through the "Recovery after an emergency" list; log damage, expenses and claims', 'high')],
    },
  },
  flood: {
    name: 'Flood', icon: '🌊', category: 'natural', likelihood: 3, impact: 4, duration_days: 5, strategy: 'evacuate',
    description: 'River, flash or coastal flooding. Roads cut off, contaminated water, damaged homes.',
    triggers: 'Flood warning; water rising on your street; flash flood emergency.',
    steps: {
      prepare: [P('Know if you are in a flood zone; buy flood insurance', 'high'), P('Elevate utilities and valuables'), P('Keep documents in waterproof containers', 'high'), P('Sandbags / flood barriers if prone')],
      trigger: [P('Move to higher ground — never wait to be told', 'critical'), P('Turn off utilities at main switches if instructed'), P('Never drive or walk through floodwater — turn around, don\'t drown', 'critical')],
      during: [P('Get to the highest level (not a closed attic)'), P('Signal for help from the roof if trapped')],
      after: [P('Throw away food that touched floodwater'), P('Boil or treat water until declared safe', 'high'), P('Dry out within 48h to prevent mold'), P('Work through the "Recovery after an emergency" list; log damage, expenses and claims', 'high')],
    },
  },
  pandemic: {
    name: 'Pandemic / quarantine', icon: '🦠', category: 'health', likelihood: 3, impact: 3, duration_days: 30, strategy: 'shelter-in-place',
    description: 'Contagious disease outbreak with quarantine, supply-chain disruption and overwhelmed healthcare.',
    triggers: 'Local health authority advisory; rapid case growth; school closures.',
    steps: {
      prepare: [P('30+ days of food and household supplies', 'high'), P('90-day supply of prescription meds', 'critical'), P('Masks (N95), gloves, disinfectant, thermometer', 'high'), P('Pulse oximeter and OTC fever/cold medicine'), P('Plan for caring for a sick person in an isolated room')],
      trigger: [P('Limit trips; shop once for 2+ weeks'), P('Set up a sick room and isolation routine')],
      during: [P('Track symptoms and temperatures daily in a log'), P('Keep kids learning and routines stable'), P('Check on vulnerable relatives by phone')],
      after: [P('Rebuild depleted stock'), P('Review what ran out first')],
    },
  },
  economic: {
    name: 'Job loss / economic crisis', icon: '📉', category: 'economic', likelihood: 3, impact: 3, duration_days: 90, strategy: 'shelter-in-place',
    description: 'Loss of income, inflation, bank holidays or recession. The most common "SHTF".',
    triggers: 'Layoff notice; bank failure news; card payments failing.',
    steps: {
      prepare: [P('Build an emergency fund of 3–6 months of expenses', 'critical'), P('Keep 2 weeks of cash at home in small bills', 'high'), P('Deep pantry of foods you normally eat (rotate)', 'high'), P('Reduce debt and recurring subscriptions'), P('Build skills that save money: gardening, repairs, cooking from scratch')],
      trigger: [P('Cut discretionary spending immediately'), P('Apply for unemployment / assistance programs'), P('Call lenders before you miss a payment')],
      during: [P('Eat from the pantry to stretch cash'), P('Barter skills and goods within community')],
      after: [P('Rebuild the emergency fund first')],
    },
  },
  civil_unrest: {
    name: 'Civil unrest', icon: '🚨', category: 'security', likelihood: 2, impact: 3, duration_days: 7, strategy: 'shelter-in-place',
    description: 'Riots, curfews and disrupted services in or near your area.',
    triggers: 'Curfew announced; protests turning violent within a few km; store closures.',
    steps: {
      prepare: [P('Keep a low profile — avoid advertising supplies'), P('Harden entry doors (long strike-plate screws, door bar)'), P('Have 1 week of supplies so you need not go out', 'high'), P('Know alternate routes home from work/school', 'high')],
      trigger: [P('Get everyone home before curfew', 'critical'), P('Fill car fuel early'), P('Avoid crowds and protests')],
      during: [P('Stay indoors, lights low, away from windows'), P('Monitor local news and scanner apps')],
      after: [P('Assess neighborhood damage; check on neighbors')],
    },
  },
  nuclear: {
    name: 'Nuclear / radiological event', icon: '☢️', category: 'security', likelihood: 1, impact: 5, duration_days: 14, strategy: 'shelter-in-place',
    description: 'Nuclear detonation or power-plant accident with fallout. Get inside, stay inside, stay tuned.',
    triggers: 'Emergency alert; bright flash; reported plant accident within ~80 km.',
    steps: {
      prepare: [P('Identify the best shelter spot: basement center or interior room of large building', 'critical'), P('Potassium iodide (KI) for those under 40 near reactors — only on official advice'), P('Plastic sheeting + duct tape'), P('2 weeks of water/food stored in shelter area', 'high'), P('Battery/crank radio for instructions', 'high')],
      trigger: [P('Get inside the nearest solid building immediately', 'critical'), P('Shut off ventilation; close windows and doors'), P('Remove outer clothing and shower or wipe exposed skin')],
      during: [P('Stay sheltered at least 24h unless told otherwise — fallout decays fast', 'critical'), P('Eat only sealed food/water')],
      after: [P('Follow official evacuation instructions'), P('Bag contaminated clothing away from people')],
    },
  },
  grid_down: {
    name: 'Long-term grid down (months)', icon: '🏚️', category: 'infrastructure', likelihood: 1, impact: 5, duration_days: 90, water_days: 14, strategy: 'either',
    description: 'Prolonged collapse of power, fuel, and supply chains (EMP, solar storm, cyberattack). True SHTF.',
    triggers: 'Region-wide outage > 72h with no restoration plan; fuel deliveries stop.',
    steps: {
      prepare: [P('Sustainable water source + filtration (well hand pump, rain catchment, gravity filter)', 'critical'), P('3+ months of long-term food (rice, beans, oats, freeze-dried)', 'critical'), P('Solar power + battery bank'), P('Heirloom seeds and gardening skills'), P('Community: know neighbors and their skills', 'high'), P('Medical skills and extended first aid supplies', 'high'), P('Paper maps and printed reference manuals', 'high')],
      trigger: [P('Top off water storage immediately while taps still run', 'critical'), P('Consolidate household; decide bug-in vs bug-out'), P('Organize neighborhood watch and resource sharing')],
      during: [P('Ration food and water against the plan'), P('Strict sanitation: latrine, handwashing, boil water', 'critical'), P('Daily routine: security, water, food, hygiene, rest')],
      after: [P('Rebuild and document lessons learned')],
    },
  },
  home_fire: {
    name: 'House fire', icon: '🚒', category: 'personal', likelihood: 2, impact: 5, duration_days: 3, strategy: 'evacuate',
    description: 'Fire in the home. You have ~2 minutes to get out.',
    triggers: 'Smoke alarm; smell of smoke; visible fire.',
    steps: {
      prepare: [P('Smoke alarms on every level and bedroom; test monthly', 'critical'), P('Fire extinguisher in kitchen and garage', 'high'), P('Escape ladder for upper floors'), P('Practice a home fire drill twice a year', 'high'), P('Fireproof safe or off-site copies of documents')],
      trigger: [P('Get out, stay out, call emergency services', 'critical'), P('Feel doors before opening; crawl low under smoke')],
      during: [P('Meet at the designated spot outside'), P('Never go back in for belongings or pets')],
      after: [P('Call insurer; arrange temporary housing'), P('Replace documents using your off-site copies'), P('Work through the "Recovery after an emergency" list; log damage, expenses and claims', 'high')],
    },
  },
  heatwave: {
    name: 'Extreme heat wave', icon: '🌡️', category: 'natural', likelihood: 4, impact: 2, duration_days: 5, strategy: 'shelter-in-place',
    description: 'Several days above 35°C / 95°F, often with brownouts.',
    triggers: 'Excessive heat warning; indoor temps above 30°C / 86°F.',
    steps: {
      prepare: [P('Extra water — double per-person amounts', 'high'), P('Battery fans and cooling towels'), P('Reflective window film / blackout curtains'), P('Know nearest cooling center')],
      trigger: [P('Check on elderly and those living alone', 'high'), P('Move activity to early morning')],
      during: [P('Watch for heat exhaustion / heat stroke signs', 'critical'), P('Never leave kids or pets in cars')],
      after: [P('Restock electrolytes and water')],
    },
  },
  cyber: {
    name: 'Cyberattack / payment outage', icon: '💳', category: 'infrastructure', likelihood: 3, impact: 3, duration_days: 5, water_days: 2, strategy: 'shelter-in-place',
    description: 'Card payments, banking apps, phone networks or whole services down for days because of an attack or a failed update. Power and roads still work, but shops take cash only and pharmacies cannot see prescriptions.',
    triggers: 'Cards refused in several shops; your bank or phone network confirms an outage; an account of yours is taken over.',
    steps: {
      prepare: [P('Keep a week of essential spending at home in small bills', 'critical'), P('Keep an account and card at a second bank, on another card network', 'high'), P('Print account numbers and the phone numbers of your banks and insurers', 'high'), P('Print recovery codes for email, bank and password manager; keep them in a safe', 'high'), P('Keep half a tank of fuel: pumps need the payment network'), P('Refill prescriptions early and keep a printed list with doses', 'high'), P('Save offline maps and the documents you need on your phone'), P('Back up important files to a drive that stays unplugged')],
      trigger: [P('Check another card, another shop and the news before assuming it is only you'), P('Withdraw some cash early if machines still work; do not wait in a crowd for it'), P('Pay for what you need now: medication, fuel, food for a few days', 'high'), P('Do not click links or call numbers in messages about the outage; use the number on your card', 'critical')],
      during: [P('Spend cash slowly and ask for change; keep receipts'), P('Note payments you could not make, with date and amount'), P('Use the phone, radio or a visit instead of apps to reach family'), P('Never give a code, password or remote access to someone who contacts you', 'critical')],
      after: [P('Check bank and card statements line by line for two months', 'high'), P('Change passwords of affected accounts, starting with email', 'high'), P('Ask for late fees caused by the outage to be cancelled'), P('Refill the cash you used'), P('Write down what was missing for next time')],
    },
  },
  stranded: {
    name: 'Stranded or lost', icon: '🧭', category: 'personal', likelihood: 3, impact: 4, duration_days: 2, strategy: 'shelter-in-place',
    description: 'Car stuck in snow or on an empty road, lost on a hike, or stuck far from home with no transport. Most people are found within a day or two if someone knows where to look.',
    triggers: 'You cannot continue safely, or you no longer know where you are.',
    steps: {
      prepare: [P('Tell someone where you go, by which route and when to raise the alarm', 'critical'), P('Keep a winter / breakdown kit in the car all year', 'high'), P('On any hike carry water, a warm layer, a rain shell, a light, a whistle and a map', 'high'), P('Download the map of the area before you leave'), P('Teach children: stay in one place, hug a tree, answer searchers', 'high'), P('Know how to send your position by text, or from your phone\'s satellite SOS if it has one')],
      trigger: [P('Stop. Sit down, drink, think about how you got here before you walk', 'critical'), P('Call or text for help with your coordinates while the battery lasts; a text can get through when a call cannot', 'critical'), P('Stay with the vehicle: it is shelter and far easier to find than a person', 'critical'), P('Put on dry, warm layers before you feel cold', 'high')],
      during: [P('In snow: clear the exhaust pipe first, then run the engine about 10 minutes an hour with a window slightly open', 'critical'), P('Make yourself visible: hood up, bright cloth, light at night, three whistle blasts', 'high'), P('Insulate yourself from the ground; huddle together'), P('Drink water; do not eat snow without melting it'), P('Keep the phone warm and off between tries'), P('If you must move, leave a note with the time and direction, and mark your way')],
      after: [P('Tell everyone who was looking that you are safe', 'high'), P('Get checked for frostbite, dehydration or injuries'), P('Refill the car kit and pack'), P('Write down what was missing for next time')],
    },
  },
};

const I = (name, qty = 1, extra = {}) => ({ name, qty, ...extra });

export const LIST_TEMPLATES = {
  bob72: {
    name: '72-hour go-bag', icon: '🎒', kind: 'kit', description: 'One per person. Everything needed to survive 3 days away from home.',
    items: [
      I('Water bottles (1 L each)', 3, { category: 'Water', priority: 'critical' }), I('Water filter (Sawyer/LifeStraw)', 1, { category: 'Water', priority: 'critical' }), I('Water purification tablets', 1, { unit: 'pack', category: 'Water' }),
      I('High-calorie food bars / MREs (3 days)', 9, { category: 'Food', priority: 'high' }), I('Metal cup / pot', 1, { category: 'Food' }), I('Spork', 1, { category: 'Food' }),
      I('Change of clothes + socks', 1, { category: 'Clothing' }), I('Rain jacket / poncho', 1, { category: 'Clothing' }), I('Warm hat & gloves', 1, { category: 'Clothing' }), I('Sturdy shoes', 1, { category: 'Clothing' }),
      I('Emergency blanket / bivy', 1, { category: 'Shelter', priority: 'high' }), I('Tarp + paracord', 1, { category: 'Shelter' }),
      I('Headlamp + spare batteries', 1, { category: 'Light', priority: 'high' }), I('Lighter + ferro rod + tinder', 1, { category: 'Fire', priority: 'high' }),
      I('First aid kit', 1, { category: 'Medical', priority: 'critical' }), I('7-day supply of prescription meds', 1, { category: 'Medical', priority: 'critical' }), I('Spare glasses / contacts', 1, { category: 'Medical' }),
      I('N95 masks', 2, { category: 'Medical' }), I('Hygiene kit (toothbrush, soap, wipes, TP)', 1, { category: 'Hygiene' }),
      I('Multi-tool / knife', 1, { category: 'Tools', priority: 'high' }), I('Duct tape', 1, { category: 'Tools' }), I('Work gloves', 1, { category: 'Tools' }),
      I('Whistle', 1, { category: 'Signal' }), I('Hand-crank / battery radio', 1, { category: 'Comms' }), I('Phone charger + power bank', 1, { category: 'Comms', priority: 'high' }),
      I('Cash in small bills', 1, { category: 'Money', priority: 'high' }), I('Copies of ID & key documents (waterproof bag)', 1, { category: 'Documents', priority: 'critical' }), I('Printed contact list & local map', 1, { category: 'Documents', priority: 'high' }),
      I('Notepad + pencil', 1, { category: 'Misc' }), I('Spare house & car keys', 1, { category: 'Misc' }),
    ],
  },
  car: {
    name: 'Vehicle emergency kit', icon: '🚗', kind: 'kit', description: 'Stays in the car year-round.',
    items: [I('Jumper cables / jump starter', 1, { priority: 'high' }), I('Tire inflator + plug kit'), I('Water (4 L)', 1, { priority: 'high' }), I('Food bars', 6), I('First aid kit', 1, { priority: 'high' }), I('Flashlight + batteries'), I('Reflective triangles / flares'), I('Blanket'), I('Folding shovel'), I('Tow strap'), I('Seatbelt cutter / window breaker'), I('Paper road map', 1, { priority: 'high' }), I('Phone charging cable'), I('Rain poncho'), I('Fire extinguisher (car)'), I('Ice scraper (winter)'), I('Traction mats / cat litter (winter)'), I('Hand warmers (winter)', 6)],
  },
  get_home: {
    name: 'Get-home bag', icon: '🥾', kind: 'kit', description: 'Small bag at work or in the car to walk home if roads are closed.',
    items: [I('Comfortable walking shoes + socks', 1, { priority: 'critical' }), I('Water bottle + filter', 1, { priority: 'critical' }), I('Snacks for 1–2 days', 4), I('Headlamp'), I('Rain poncho'), I('Small first aid kit'), I('Printed map with 2 routes home', 1, { priority: 'high' }), I('Power bank'), I('Cash', 1, { priority: 'high' }), I('Multi-tool'), I('Hat, sunglasses, sunscreen'), I('Emergency blanket'), I('Dust mask')],
  },
  first_aid: {
    name: 'Home first aid kit', icon: '⛑️', kind: 'kit', description: 'Household medical kit beyond the basics.',
    items: [I('Adhesive bandages (assorted)', 50), I('Gauze pads 4×4', 20), I('Roller gauze', 4), I('Medical tape', 2), I('Elastic bandage', 2), I('Tourniquet (CAT)', 2, { priority: 'critical' }), I('Israeli / pressure bandage', 2, { priority: 'high' }), I('Hemostatic gauze', 1, { priority: 'high' }), I('Nitrile gloves', 20), I('Trauma shears'), I('Tweezers'), I('Digital thermometer'), I('Pulse oximeter'), I('Burn gel / dressings'), I('Antiseptic wipes', 20), I('Antibiotic ointment'), I('Pain relievers (ibuprofen, acetaminophen)', 2), I('Antihistamine (diphenhydramine)'), I('Anti-diarrheal (loperamide)'), I('Oral rehydration salts', 10), I('SAM splint'), I('Eye wash'), I('CPR face shield'), I('First aid manual (printed)', 1, { priority: 'high' })],
  },
  edc: {
    name: 'Everyday carry (EDC)', icon: '🔑', kind: 'kit', description: 'What you carry every day.',
    items: [I('Phone (charged)'), I('Small flashlight'), I('Pocket knife / multi-tool'), I('Lighter'), I('Cash ($50+)'), I('ID & insurance card'), I('Mini first aid / bandages'), I('Personal meds (1 day)'), I('Pen'), I('Bandana')],
  },
  pet: {
    name: 'Pet go-bag', icon: '🐕', kind: 'kit', description: 'Supplies for each pet.',
    items: [I('Food for 7 days', 1, { priority: 'critical' }), I('Water + collapsible bowl'), I('Leash, harness, collar with ID tag', 1, { priority: 'high' }), I('Carrier / crate'), I('Medications'), I('Vaccination records & photo of pet', 1, { priority: 'high' }), I('Waste bags / litter + pan'), I('Blanket / toy for comfort'), I('Muzzle (if needed)')],
  },
  baby: {
    name: 'Infant / toddler kit', icon: '🍼', kind: 'kit', description: 'For babies and small children.',
    items: [I('Formula / baby food (7 days)', 1, { priority: 'critical' }), I('Bottles + cleaning supplies'), I('Diapers (100)', 1, { priority: 'critical' }), I('Wipes', 3), I('Diaper rash cream'), I('Infant fever reducer'), I('Change of clothes ×3'), I('Blanket & sleep sack'), I('Baby carrier'), I('Comfort toy / pacifier'), I('Copies of birth certificate & vaccine records')],
  },
  grab_and_go: {
    name: 'Evacuation grab list (5 Ps)', icon: '🏃', kind: 'checklist', description: 'What to grab in the last 5–15 minutes before leaving.',
    items: [I('People & pets accounted for', 1, { priority: 'critical' }), I('Papers: document binder / USB', 1, { priority: 'critical' }), I('Prescriptions & glasses', 1, { priority: 'critical' }), I('Pictures & irreplaceable memories'), I('Personal computer / phones / chargers'), I('Go-bags from by the door', 1, { priority: 'critical' }), I('Cash & cards'), I('Keys (house, car, safe)'), I('Turn off gas / water if instructed'), I('Lock doors, leave note of destination'), I('Text out-of-area contact: leaving + destination')],
  },
  shelter_room: {
    name: 'Shelter-in-place room', icon: '🏠', kind: 'checklist', description: 'Stock an interior room for sheltering (storms, fallout, chemical).',
    items: [I('Water for 3 days'), I('Food for 3 days'), I('Battery / crank radio', 1, { priority: 'high' }), I('Flashlights + batteries'), I('Plastic sheeting + duct tape'), I('Bucket toilet + bags + cat litter'), I('Sleeping bags / blankets'), I('First aid kit'), I('Games / books for kids'), I('Phone chargers / power bank')],
  },
  power_kit: {
    name: 'Blackout box', icon: '🔦', kind: 'kit', description: 'One box you can find in the dark.',
    items: [I('Headlamps (1 per person)', 4, { priority: 'high' }), I('LED lantern', 2), I('Spare batteries (AA/AAA)', 24), I('Candles + matches'), I('Power banks (charged)', 2, { priority: 'high' }), I('Battery radio'), I('Extension cord (generator)'), I('Glow sticks', 10), I('List of what to unplug')],
  },
  tonight: {
    name: 'Tonight: 8 free things', icon: '🌙', kind: 'checklist', description: 'One evening, nothing to buy. Each takes 5 to 15 minutes.',
    items: [
      I('Fill clean bottles and jugs with tap water: 4 L (1 gal) per person per day, for 3 days', 1, { priority: 'critical' }),
      I('Write the phone numbers you need on paper, one copy per wallet', 1, { priority: 'critical' }),
      I('Choose someone who lives far away as the contact everyone texts', 1, { priority: 'high' }),
      I('Agree on two meeting places: outside the home and outside the neighborhood', 1, { priority: 'high' }),
      I('Find the water, gas and electricity shut-offs; note where they are in Ready', 1, { priority: 'high' }),
      I('Press the test button on every smoke and CO alarm', 1, { priority: 'critical' }),
      I('Put shoes and a light beside every bed'),
      I('Photograph each room, your ID and insurance papers; keep a copy off the phone', 1, { priority: 'high' }),
    ],
  },
  recovery: {
    name: 'Recovery after an emergency', icon: '🏗️', kind: 'checklist', description: 'What to do after it passes, by phase. Log damage, expenses and claims under Recovery & claims on the Scenarios page.',
    items: [
      I('Everyone accounted for, injuries treated, family told', 1, { category: '1. First 24 hours', priority: 'critical' }),
      I('Do not enter until it is safe: check for gas smell, sagging ceilings, downed lines, water near outlets', 1, { category: '1. First 24 hours', priority: 'critical' }),
      I('Photograph and film all damage before you move or clean anything', 1, { category: '1. First 24 hours', priority: 'critical' }),
      I('Prevent further damage: cover openings, shut off water, move things to a dry place; keep the receipts', 1, { category: '1. First 24 hours', priority: 'high' }),
      I('Call your insurer and write down the claim number, the name and the time', 1, { category: '1. First 24 hours', priority: 'high' }),
      I('Throw out food that got warm or touched floodwater; use safe water only', 1, { category: '1. First 24 hours', priority: 'high' }),
      I('Start drying within 24 to 48 hours: mold grows fast', 1, { category: '2. First week', priority: 'high' }),
      I('List what was lost or damaged: item, age, price, photo', 1, { category: '2. First week', priority: 'high' }),
      I('Keep every receipt: lodging, meals, fuel, repairs, tools', 1, { category: '2. First week', priority: 'high' }),
      I('Apply for government and Red Cross help; note the deadlines', 1, { category: '2. First week', priority: 'high' }),
      I('Ask your bank, landlord and utilities to postpone payments before you miss one', 1, { category: '2. First week' }),
      I('Ask your insurer what it pays for living elsewhere', 1, { category: '2. First week' }),
      I('Replace lost medication, glasses and medical devices', 1, { category: '2. First week', priority: 'high' }),
      I('Beware of door-to-door contractors: no full payment up front, check license and insurance', 1, { category: '2. First week', priority: 'high' }),
      I('Get two or three written repair quotes', 1, { category: '3. First month' }),
      I('Read the insurer\'s offer line by line; dispute in writing what is missing', 1, { category: '3. First month', priority: 'high' }),
      I('Replace ID, titles and other lost documents', 1, { category: '3. First month' }),
      I('Check statements for fraud: scams follow disasters', 1, { category: '3. First month' }),
      I('Watch how everyone sleeps, eats and copes, children too; ask for help early', 1, { category: '3. First month', priority: 'high' }),
      I('Restock water, food, batteries, fuel and first aid', 1, { category: '3. First month', priority: 'high' }),
      I('Ask about tax relief for losses and keep the papers', 1, { category: '4. First year' }),
      I('Close the claims still open; note the legal deadline to contest', 1, { category: '4. First year', priority: 'high' }),
      I('Rebuild stronger: valves, vents, roof, drainage', 1, { category: '4. First year' }),
      I('Review insurance: was the cover enough? Was flood or earthquake included?', 1, { category: '4. First year', priority: 'high' }),
      I('Update the plan with what you learned and run a drill', 1, { category: '4. First year' }),
    ],
  },
  digital: {
    name: 'Digital hardening', icon: '🔐', kind: 'checklist', description: 'An hour that makes account takeover and identity theft much harder. All free.',
    items: [
      I('Unique password and two-step sign-in on your main email: it resets everything else', 1, { priority: 'critical' }),
      I('Two-step sign-in on bank, phone company and social accounts; an app or key rather than SMS where offered', 1, { priority: 'high' }),
      I('Use a password manager; write its main password on paper in a safe place', 1, { priority: 'high' }),
      I('Print recovery codes and keep them with your documents', 1, { priority: 'high' }),
      I('Set a SIM PIN, and a port-out / number-transfer lock with your phone company', 1, { priority: 'high' }),
      I('Freeze your credit files, or set a fraud alert where a freeze does not exist', 1, { priority: 'high' }),
      I('Turn on alerts for every card and bank transaction'),
      I('Turn on automatic updates for phones, computers and the router'),
      I('Turn on "find my device" and remote erase'),
      I('Back up photos and documents to a drive you unplug, and test one restore', 1, { priority: 'high' }),
      I('Choose who can reach your accounts if you cannot (legacy contact)'),
      I('Agree on a family code word for calls or messages asking for money', 1, { priority: 'high' }),
    ],
  },
  renter: {
    name: 'Renter / apartment kit', icon: '🏢', kind: 'kit', description: 'For homes you do not own: little storage, no drilling, neighbors above and below.',
    items: [
      I('Stackable water containers that fit in a closet or under the bed', 2, { category: 'Water', priority: 'critical' }), I('Food that needs no cooking (3 days)', 1, { category: 'Food', priority: 'high' }), I('Headlamp for dark stairwells', 1, { category: 'Light', priority: 'high' }), I('Lanterns instead of candles', 2, { category: 'Light' }),
      I('Battery smoke and CO alarms you can take with you', 1, { category: 'Safety', priority: 'critical' }), I('Small fire extinguisher (ABC)', 1, { category: 'Safety', priority: 'high' }), I('Two stairwell routes walked and known; never the elevator in a fire', 1, { category: 'Safety', priority: 'critical' }), I('Removable straps or putty for tall furniture', 1, { category: 'Safety' }),
      I('Bucket toilet, bags and litter (no water means no flush)', 1, { category: 'Sanitation', priority: 'high' }), I('Doorstop alarm or door wedge', 1, { category: 'Security' }), I('Power bank instead of a generator', 1, { category: 'Power', priority: 'high' }),
      I('Tenant insurance: the landlord\'s does not cover your things', 1, { category: 'Documents', priority: 'high' }), I('Copy of the lease, landlord and superintendent numbers', 1, { category: 'Documents' }), I('Move-in photos of every room', 1, { category: 'Documents' }), I('Names of two neighbors you can count on', 1, { category: 'People', priority: 'high' }),
    ],
  },
  access: {
    name: 'Disability & medical needs kit', icon: '♿', kind: 'kit', description: 'For anyone who depends on equipment, medication, power or another person. Delete what does not apply.',
    items: [
      I('Two weeks of medication and a printed list with doses', 1, { category: 'Medical', priority: 'critical' }), I('Spare supplies: catheters, dressings, test strips, tubing', 1, { category: 'Medical', priority: 'critical' }), I('Cool pouch for medication that must stay cold', 1, { category: 'Medical', priority: 'high' }), I('Medical alert bracelet or card', 1, { category: 'Medical', priority: 'high' }),
      I('Backup battery for each powered device, tested for hours', 1, { category: 'Power', priority: 'critical' }), I('Registered as a medical-priority customer with the power company', 1, { category: 'Power', priority: 'high' }), I('Written plan of where to go if power is out longer than the battery', 1, { category: 'Power', priority: 'critical' }),
      I('Manual wheelchair, cane or walker as a backup', 1, { category: 'Mobility', priority: 'high' }), I('Tire patch kit, gloves, tools for the chair', 1, { category: 'Mobility' }), I('Evacuation chair or carrying method practiced', 1, { category: 'Mobility', priority: 'high' }),
      I('Spare hearing-aid batteries, glasses, magnifier', 1, { category: 'Communication', priority: 'high' }), I('Picture or text board, pen and paper', 1, { category: 'Communication' }), I('Alerts that flash or vibrate', 1, { category: 'Communication' }), I('Card explaining how to help me', 1, { category: 'Communication', priority: 'high' }),
      I('Three helpers with a key who know the equipment', 1, { category: 'People', priority: 'critical' }), I('Registered with the local list for evacuation help, if there is one', 1, { category: 'People' }), I('Food, leash and papers for the service animal', 1, { category: 'People' }),
    ],
  },
  senior_alone: {
    name: 'Older adult living alone', icon: '👵', kind: 'checklist', description: 'Fill it in together during one visit.',
    items: [
      I('A daily check-in: who calls, at what time, and what happens with no answer', 1, { priority: 'critical' }), I('Two people nearby have a key', 1, { priority: 'critical' }), I('Large-print contact list by the phone and on the fridge', 1, { priority: 'high' }),
      I('Medication list on the fridge, two weeks in reserve', 1, { priority: 'critical' }), I('Way to call for help from the floor: pendant, watch or phone in a pocket', 1, { priority: 'high' }), I('A phone that works in an outage', 1, { priority: 'high' }),
      I('Lights that turn on by themselves in the hall, stairs and bathroom'), I('Loose rugs removed, grab bars in the bathroom', 1, { priority: 'high' }), I('Smoke and CO alarms tested, loud enough to wake them', 1, { priority: 'critical' }),
      I('Safe heating, and somewhere cool to go in a heat wave', 1, { priority: 'high' }), I('Water in small bottles they can lift', 1, { priority: 'high' }), I('Food they can open and prepare without power'),
      I('Go-bag by the door: glasses, hearing aids, medication, papers', 1, { priority: 'high' }), I('Scam rule: hang up, then call family on the usual number', 1, { priority: 'high' }), I('Who drives them if they must leave', 1, { priority: 'critical' }),
    ],
  },
};

export const DOCUMENT_TEMPLATES = [
  ['Passports', 'Identity', 'critical', 'Proof of identity & citizenship; needed to cross borders.'],
  ["Driver's licenses / ID cards", 'Identity', 'critical', 'Everyday ID for shelters, aid and banks.'],
  ['Birth certificates', 'Identity', 'high', 'Needed to replace other IDs and to prove kinship of children.'],
  ['Social security / national ID numbers', 'Identity', 'high', 'Aid applications, benefits and employment.'],
  ['Marriage / divorce / custody papers', 'Family & Pets', 'high', 'Prove legal guardianship and family relationships.'],
  ['Recent family photos (each person)', 'Family & Pets', 'high', 'To help locate missing family members.'],
  ['Pet vaccination records + photos', 'Family & Pets', 'normal', 'Shelters and boarding require proof of vaccination.'],
  ['Emergency contact list (printed)', 'Contacts', 'critical', 'Phones die — you will not remember numbers.'],
  ['Communication plan & meeting points', 'Contacts', 'critical', 'Where to meet and how to reach each other when networks fail.'],
  ['Health insurance cards', 'Medical', 'critical', 'Treatment and prescription refills.'],
  ['Medication list with doses & prescriptions', 'Medical', 'critical', 'Refill prescriptions away from home; avoid dangerous interactions.'],
  ['Medical records / allergies / blood types', 'Medical', 'high', 'Critical for treatment if you cannot speak for yourself.'],
  ['Vaccination records', 'Medical', 'normal', 'Schools, shelters and travel.'],
  ['Advance directives / medical power of attorney', 'Legal', 'normal', 'Medical decisions if incapacitated.'],
  ['Wills & power of attorney', 'Legal', 'normal', 'Legal authority to act for family.'],
  ['Property deed / lease / mortgage', 'Property & Insurance', 'high', 'Prove ownership/residence to re-enter evacuated areas and claim aid.'],
  ['Home insurance policy + agent contact', 'Property & Insurance', 'critical', 'File claims quickly.'],
  ['Car titles, registration & insurance', 'Property & Insurance', 'high', 'Prove vehicle ownership; claims.'],
  ['Home inventory (photos/video of belongings)', 'Property & Insurance', 'high', 'Insurance claims after loss.'],
  ['Bank & credit card account numbers + phone numbers', 'Financial', 'high', 'Report losses, access funds.'],
  ['Recent tax returns', 'Financial', 'normal', 'Proof of income for disaster loans and aid.'],
  ['Pay stubs / employment info', 'Financial', 'normal', 'Unemployment and assistance applications.'],
  ['Investment / retirement account statements', 'Financial', 'low', 'Account access and proof of assets.'],
  ['Utility account numbers & shutoff instructions', 'Reference & Manuals', 'normal', 'Report outages; know how to shut off gas/water/power.'],
  ['Local paper maps with evacuation routes marked', 'Maps & Routes', 'critical', 'GPS and cell data may be unavailable.'],
  ['Regional / state road map', 'Maps & Routes', 'high', 'Detours to out-of-area destinations.'],
  ['First aid & CPR quick reference', 'Reference & Manuals', 'high', 'Step-by-step help when no internet.'],
  ['Water purification & food safety guide', 'Reference & Manuals', 'normal', 'Treat water and judge food safely.'],
  ['Generator / equipment manuals', 'Reference & Manuals', 'normal', 'Operate and troubleshoot gear safely.'],
  ['Radio frequencies & channel plan', 'Reference & Manuals', 'normal', 'NOAA, GMRS/FRS channels, local emergency frequencies.'],
  ['Copies of keys (house, car, safe) — list', 'Property & Insurance', 'low', 'Know where spares are.'],
  ['Password / account recovery list (secured)', 'Financial', 'normal', 'Regain access to accounts; store securely.'],
  ['School / daycare release forms', 'Family & Pets', 'normal', 'Authorize who can pick up children.'],
  ['Professional licenses & diplomas', 'Identity', 'low', 'Work in a new location after displacement.'],
];

export const TASK_TEMPLATES = [
  ['Rotate stored water', 'Water', 180, 'high'],
  ['Check food expiry dates & rotate (FIFO)', 'Food', 90, 'high'],
  ['Test smoke & CO alarms', 'Safety', 30, 'critical'],
  ['Replace smoke alarm batteries', 'Safety', 365, 'high'],
  ['Inspect go-bags; update clothes for season', 'Kits', 180, 'high'],
  ['Check battery stock & test flashlights/radio', 'Power', 90, 'normal'],
  ['Run generator under load for 20 min', 'Power', 30, 'normal'],
  ['Stabilize / rotate stored fuel', 'Fuel', 180, 'normal'],
  ['Refresh printed contact list & documents', 'Documents', 180, 'normal'],
  ['Family emergency drill (fire / evacuation)', 'Drills', 180, 'high'],
  ['Check fire extinguisher pressure', 'Safety', 90, 'normal'],
  ['Review and update meds & first aid kit', 'Medical', 90, 'high'],
  ['Recharge power banks', 'Power', 60, 'normal'],
  ['Test radios / comms check with family', 'Comms', 90, 'normal'],
  ['Review insurance coverage', 'Financial', 365, 'normal'],
  ['Offline drill: internet off, find 3 answers in Ready, the binder and the library', 'Drills', 90, 'normal'],
  ['Digital check-up: recovery codes, SIM PIN, credit freeze, backup restore', 'Security', 365, 'high'],
];

export const SKILL_TEMPLATES = [
  ['First aid & CPR', 'Medical', 4], ['Stop the bleed (tourniquet use)', 'Medical', 4], ['Water purification', 'Water', 3], ['Fire starting', 'Fieldcraft', 3],
  ['Shelter building', 'Fieldcraft', 2], ['Land navigation (map & compass)', 'Navigation', 3], ['Food preservation & canning', 'Food', 2], ['Gardening', 'Food', 3],
  ['Cooking from pantry staples', 'Food', 3], ['Basic car repair', 'Mechanical', 2], ['Home repairs & utilities shutoff', 'Mechanical', 3], ['Radio communication (GMRS/HAM)', 'Comms', 2],
  ['Self-defense', 'Security', 2], ['Knot tying', 'Fieldcraft', 2], ['Sewing & mending', 'Crafts', 2], ['Foraging (local plants)', 'Food', 1],
  ['Hunting / fishing', 'Food', 1], ['Sanitation & hygiene in the field', 'Health', 3],
];

/** Starter inventory; targets scaled to the household when applied. */
function inventoryStarter() {
  const { people, pets, waterLPerDay, kcalPerDay, settings } = householdProfile();
  const days = settings.target_days || 14;
  const n = Math.max(1, people);
  const imperial = settings.units === 'imperial';
  const waterTarget = Math.ceil((waterLPerDay || 3.8 * n) * days / (imperial ? L_PER_GAL : 1));
  const kcalTotal = (kcalPerDay || 2200 * n) * days;
  const items = [
    { name: imperial ? 'Water (1-gal jugs)' : 'Water (bottled, liters)', category: 'Water', unit: imperial ? 'gal' : 'L', target_qty: waterTarget, volume_l: imperial ? L_PER_GAL : 1, priority: 'critical', location: 'Basement' },
    { name: 'Water purification tablets', category: 'Water', unit: 'tabs', target_qty: 50 * n, priority: 'high' },
    { name: 'White rice', category: 'Food', unit: 'kg', target_qty: Math.ceil(kcalTotal * 0.25 / 3600), calories_per_unit: 3600, location: 'Pantry' },
    { name: 'Dried beans / lentils', category: 'Food', unit: 'kg', target_qty: Math.ceil(kcalTotal * 0.1 / 3400), calories_per_unit: 3400, location: 'Pantry' },
    { name: 'Rolled oats', category: 'Food', unit: 'kg', target_qty: Math.ceil(kcalTotal * 0.1 / 3800), calories_per_unit: 3800, location: 'Pantry' },
    { name: 'Canned meat / fish', category: 'Food', unit: 'cans', target_qty: 2 * n * Math.ceil(days / 2), calories_per_unit: 300, location: 'Pantry' },
    { name: 'Canned vegetables & fruit', category: 'Food', unit: 'cans', target_qty: n * days, calories_per_unit: 200, location: 'Pantry' },
    { name: 'Peanut butter', category: 'Food', unit: 'jars (1 kg)', target_qty: Math.ceil(n * days / 7), calories_per_unit: 5900, location: 'Pantry' },
    { name: 'Cooking oil', category: 'Food', unit: 'L', target_qty: Math.ceil(n * days / 14), calories_per_unit: 8000 },
    { name: 'Honey / sugar', category: 'Food', unit: 'kg', target_qty: Math.ceil(n * days / 14), calories_per_unit: 3900 },
    { name: 'Salt', category: 'Food', unit: 'kg', target_qty: 1 },
    { name: 'Multivitamins', category: 'Medical', unit: 'tabs', target_qty: n * days },
    { name: 'Pain relievers', category: 'Medical', unit: 'bottles', target_qty: 2 },
    { name: 'Toilet paper', category: 'Hygiene & Sanitation', unit: 'rolls', target_qty: Math.ceil(n * days / 3) },
    { name: 'Heavy-duty trash bags', category: 'Hygiene & Sanitation', unit: 'bags', target_qty: 40 },
    { name: 'Unscented bleach', category: 'Hygiene & Sanitation', unit: 'L', target_qty: 2, notes: '8 drops (0.5 ml) per gallon / 4 L to disinfect clear water' },
    { name: 'Bucket toilet kit', category: 'Hygiene & Sanitation', unit: 'pcs', target_qty: 1 },
    { name: 'AA batteries', category: 'Batteries', battery_type: 'AA', unit: 'pcs', target_qty: null },
    { name: 'AAA batteries', category: 'Batteries', battery_type: 'AAA', unit: 'pcs', target_qty: null },
    { name: 'Camp stove fuel canisters', category: 'Cooking', unit: 'canisters', target_qty: Math.ceil(days / 3) },
    { name: 'Matches / lighters', category: 'Cooking', unit: 'pcs', target_qty: 5 },
    { name: 'N95 masks', category: 'Medical', unit: 'pcs', target_qty: 5 * n },
  ];
  if (pets) items.push({ name: 'Pet food', category: 'Pets', unit: 'kg', target_qty: Math.ceil(pets * days * 0.3) });
  return items.map((i) => ({ qty: 0, ...i }));
}

const DEVICE_TEMPLATES = [
  { name: 'Headlamp', battery_type: 'AAA', batteries_per_set: 3, runtime_hours: 20, hours_per_day: 3, quantity: 2 },
  { name: 'Flashlight', battery_type: 'AA', batteries_per_set: 2, runtime_hours: 10, hours_per_day: 1, quantity: 2 },
  { name: 'LED lantern', battery_type: 'D', batteries_per_set: 3, runtime_hours: 60, hours_per_day: 5, quantity: 1 },
  { name: 'Emergency radio', battery_type: 'AA', batteries_per_set: 3, runtime_hours: 30, hours_per_day: 2, quantity: 1 },
  { name: 'Smoke / CO alarms', battery_type: '9V', batteries_per_set: 1, runtime_hours: 8760, hours_per_day: 24, quantity: 3 },
];

// ---------- appliers ----------

// ---------- household templates (custom_templates) ----------

const LIST_ITEM_KEYS = ['name', 'qty', 'unit', 'category', 'priority', 'notes'];
const SCENARIO_KEYS = ['category', 'likelihood', 'impact', 'duration_days', 'water_days', 'strategy', 'triggers'];
const PHASES = ['prepare', 'trigger', 'during', 'after'];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] != null && o[k] !== '').map((k) => [k, o[k]]));

/** Check and tidy a template's content so applying it later cannot fail. */
export function normalizeTemplateData(type, data) {
  if (data == null) return null;
  if (type === 'list') {
    const items = (Array.isArray(data) ? data : data.items || []).filter((i) => i && String(i.name || '').trim());
    const kind = ['kit', 'checklist', 'packing', 'other'].includes(data.kind) ? data.kind : 'kit';
    return { kind, items: items.map((i) => pick(coerce('list_items', { ...pick(i, LIST_ITEM_KEYS), list_id: 0 }), LIST_ITEM_KEYS)).map((i) => (i.priority === 'normal' ? (({ priority, ...r }) => r)(i) : i)) };
  }
  const fields = pick(coerce('scenarios', { name: 'x', ...pick(data, SCENARIO_KEYS) }, { partial: true }), SCENARIO_KEYS);
  const steps = {};
  for (const ph of PHASES) {
    const arr = (data.steps?.[ph] || []).map((st) => (typeof st === 'string' ? { text: st } : st)).filter((st) => st && String(st.text || '').trim());
    if (arr.length) steps[ph] = arr.map((st) => pick(coerce('scenario_steps', { scenario_id: 0, phase: ph, text: st.text, priority: st.priority }), ['text', 'priority']));
  }
  return { ...fields, steps };
}

normalizers.custom_templates = (row, before) => {
  const type = row.type || before?.type;
  if (row.data !== undefined) row.data = row.data == null ? null : JSON.stringify(normalizeTemplateData(type, JSON.parse(row.data)));
  if (row.base_key) {
    const known = type === 'scenario' ? SCENARIO_TEMPLATES : LIST_TEMPLATES;
    if (!known[row.base_key]) throw new ValidationError(`base_key "${row.base_key}" is not a built-in ${type} template. Valid: ${Object.keys(known).join(', ')}`);
  }
  return row;
};

const customRows = (type) => list('custom_templates', { filter: { type } });

function builtinContent(type, key) {
  if (type === 'scenario') {
    const t = SCENARIO_TEMPLATES[key];
    return t && { name: t.name, icon: t.icon, description: t.description, data: { ...pick(t, SCENARIO_KEYS), steps: t.steps } };
  }
  const t = LIST_TEMPLATES[key];
  return t && { name: t.name, icon: t.icon, description: t.description, data: { kind: t.kind, items: t.items } };
}

/**
 * Full content of a template: key is a built-in key (the household's replacement wins when there is one)
 * or "custom:<id>". Returns { key, type, name, icon, description, data, builtin, custom_id, hidden }.
 */
export function templateContent(type, key) {
  if (!['list', 'scenario'].includes(type)) throw new ValidationError('type must be list or scenario');
  const m = /^custom:(\d+)$/.exec(String(key));
  if (m) {
    const r = get('custom_templates', Number(m[1]));
    if (r.type !== type) throw new ValidationError(`Template ${key} is a ${r.type} template`);
    if (r.base_key) return templateContent(type, r.base_key);
    return { key, type, name: r.name, icon: r.icon, description: r.description, data: normalizeTemplateData(type, r.data || {}), builtin: false, custom_id: r.id, hidden: r.hidden };
  }
  const b = builtinContent(type, key);
  if (!b) throw new ValidationError(`Unknown ${type} template "${key}"`);
  const own = customRows(type).find((r) => r.base_key === key);
  if (own?.data) return { key, type, name: own.name, icon: own.icon, description: own.description, data: normalizeTemplateData(type, own.data), builtin: true, customized: true, custom_id: own.id, hidden: own.hidden };
  return { key, type, ...b, builtin: true, customized: false, custom_id: own?.id ?? null, hidden: !!own?.hidden };
}

/** Every template of a type, built-in ones first, with the household's changes applied. */
function catalogFor(type, includeHidden) {
  const builtins = Object.keys(type === 'scenario' ? SCENARIO_TEMPLATES : LIST_TEMPLATES);
  const own = customRows(type).filter((r) => !r.base_key).map((r) => `custom:${r.id}`);
  return [...builtins, ...own].map((k) => templateContent(type, k)).filter((t) => includeHidden || !t.hidden).map((t) => {
    const base = { key: t.key, name: t.name, icon: t.icon, description: t.description, builtin: t.builtin, customized: !!t.customized, custom_id: t.custom_id, hidden: !!t.hidden };
    return type === 'scenario'
      ? { ...base, steps: Object.values(t.data.steps || {}).flat().length }
      : { ...base, kind: t.data.kind, items: t.data.items.length };
  });
}

export function applyScenario(key, ctx, overrides = {}) {
  const t0 = templateContent('scenario', key);
  const { steps, ...rest } = t0.data;
  const t = { name: t0.name, icon: t0.icon, description: t0.description, ...rest, steps: steps || {} };
  const { steps: _s, ...fields } = t;
  const s = create('scenarios', fitChoices('scenarios', { ...fields, ...overrides }), ctx);
  for (const [phase, arr] of Object.entries(t.steps)) for (const st of arr) create('scenario_steps', { scenario_id: s.id, phase, ...st }, ctx);
  return s;
}

export function applyList(key, ctx, overrides = {}) {
  const t0 = templateContent('list', key);
  const { items } = t0.data;
  const fields = { name: t0.name, icon: t0.icon, description: t0.description, kind: t0.data.kind };
  const l = create('lists', { ...fields, ...overrides }, ctx);
  for (const it of items) create('list_items', { list_id: l.id, ...it }, ctx);
  return l;
}

function existingNames(collection, field = 'name') {
  return new Set(list(collection).map((r) => String(r[field]).toLowerCase()));
}

export function applyDocuments(ctx) {
  const have = existingNames('documents');
  return DOCUMENT_TEMPLATES.filter(([n]) => !have.has(n.toLowerCase())).map(([name, category, priority, why]) => create('documents', fitChoices('documents', { name, category, priority, why }), ctx));
}

export function applyTasks(ctx) {
  const have = existingNames('tasks', 'title');
  return TASK_TEMPLATES.filter(([n]) => !have.has(n.toLowerCase())).map(([title, category, interval_days, priority], i) =>
    create('tasks', { title, category, interval_days, priority, due_date: addDays(today(), Math.min(interval_days, 7 + i * 3)) }, ctx));
}

export function applySkills(ctx) {
  const have = existingNames('skills');
  return SKILL_TEMPLATES.filter(([n]) => !have.has(n.toLowerCase())).map(([name, category, target_level]) => create('skills', { name, category, target_level, level: 0 }, ctx));
}

export function applyInventory(ctx) {
  const have = existingNames('inventory');
  return inventoryStarter().filter((i) => !have.has(i.name.toLowerCase())).map((i) => create('inventory', fitChoices('inventory', i), ctx));
}

// Typical draws; fridges and freezers are averages over a day (the compressor cycles), not the label rating.
export const LOAD_TEMPLATES = [
  { name: 'Refrigerator', watts: 60, hours_per_day: 24, essential: true, notes: 'Average draw; check yours with a plug-in meter' },
  { name: 'Chest freezer', watts: 35, hours_per_day: 24, essential: false },
  { name: 'Wi-Fi router + modem', watts: 15, hours_per_day: 24, essential: true },
  { name: 'Phone charging', watts: 10, hours_per_day: 2, quantity: 2, essential: true },
  { name: 'LED lights', watts: 10, hours_per_day: 5, quantity: 2, essential: true },
  { name: 'Laptop', watts: 50, hours_per_day: 3, essential: false },
  { name: 'CPAP (no humidifier)', watts: 40, hours_per_day: 8, essential: true, notes: 'Delete if nobody uses one. Humidifier on: about 2–3× the draw' },
  { name: 'Box fan', watts: 50, hours_per_day: 6, essential: false },
];
export function applyLoads(ctx) {
  const have = existingNames('power_loads');
  return LOAD_TEMPLATES.filter((d) => !have.has(d.name.toLowerCase())).map((d) => create('power_loads', d, ctx));
}

export function applyDevices(ctx) {
  const have = existingNames('power_devices');
  return DEVICE_TEMPLATES.filter((d) => !have.has(d.name.toLowerCase())).map((d) => create('power_devices', fitChoices('power_devices', d), ctx));
}

export const BUNDLES = {
  documents: { label: 'Documents to print', desc: `${DOCUMENT_TEMPLATES.length} essential documents`, apply: applyDocuments },
  tasks: { label: 'Maintenance schedule', desc: `${TASK_TEMPLATES.length} recurring checks`, apply: applyTasks },
  skills: { label: 'Skills tracker', desc: `${SKILL_TEMPLATES.length} core skills`, apply: applySkills },
  inventory: { label: 'Starter pantry & supplies', desc: 'Targets sized to your household', apply: applyInventory },
  devices: { label: 'Battery devices', desc: 'Lights, radio and alarms', apply: applyDevices },
  loads: { label: 'Things to run from a power station', desc: `${LOAD_TEMPLATES.length} common appliances with typical watts`, apply: applyLoads },
};

export function templateCatalog({ includeHidden = false } = {}) {
  return {
    scenarios: catalogFor('scenario', includeHidden),
    lists: catalogFor('list', includeHidden),
    bundles: Object.entries(BUNDLES).map(([key, b]) => ({ key, label: b.label, desc: b.desc })),
  };
}

/**
 * Create or replace a household template. A built-in key (base_key) is customized in place: the next
 * "New list" / "Add scenario" uses this content instead. Returns the template as templateContent gives it.
 */
export function saveTemplate(t, ctx) {
  const type = t.type;
  if (!['list', 'scenario'].includes(type)) throw new ValidationError('type must be list or scenario');
  // Without content (e.g. only hiding a template) the stored content is left as it is.
  const hasContent = t.data != null || t.items != null || t.steps != null;
  const data = hasContent ? normalizeTemplateData(type, t.data || (type === 'list' ? { kind: t.kind, items: t.items } : { ...pick(t, SCENARIO_KEYS), steps: t.steps })) : undefined;
  const fields = Object.fromEntries(Object.entries({ type, name: t.name, icon: t.icon, description: t.description, data, hidden: t.hidden }).filter(([, v]) => v !== undefined));
  const ck = /^custom:(\d+)$/.exec(String(t.key || ''));
  let id = t.id ?? (ck ? Number(ck[1]) : null);
  const baseKey = t.base_key || (t.key && !String(t.key).startsWith('custom:') ? t.key : null);
  if (!id && baseKey) id = customRows(type).find((r) => r.base_key === baseKey)?.id ?? null;
  if (baseKey) {
    const b = builtinContent(type, baseKey);
    if (!b) throw new ValidationError(`Unknown built-in ${type} template "${baseKey}"`);
    if (!id) for (const k of ['name', 'icon', 'description']) if (fields[k] == null) fields[k] = b[k];
    fields.base_key = baseKey;
  }
  if (!id && !baseKey && !hasContent) fields.data = normalizeTemplateData(type, {});
  const row = id ? update('custom_templates', id, fields, ctx) : create('custom_templates', fields, ctx);
  return templateContent(type, row.base_key || `custom:${row.id}`);
}

export function applyTemplate(type, key, ctx, overrides = {}) {
  if (type === 'scenario') return { scenario: applyScenario(key, ctx, overrides) };
  if (type === 'list') return { list: applyList(key, ctx, overrides) };
  if (type === 'bundle') {
    const b = BUNDLES[key];
    if (!b) throw new Error(`Unknown bundle "${key}"`);
    return { created: b.apply(ctx).length };
  }
  throw new Error(`Unknown template type "${type}"`);
}

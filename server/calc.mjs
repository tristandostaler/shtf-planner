import { getDb } from './db.mjs';
import { getSettings, list, today, addDays } from './crud.mjs';
import { filesByDocument } from './vault.mjs';
import { memberKcal } from './nutrition.mjs';
import { effective } from './choices.mjs';
import { haAlerts } from './ha.mjs';
import { officialAlerts } from './official-alerts.mjs';
import { generatorRuns } from '../shared/generatorruns.mjs';

/** A document has a digital backup when it is ticked, or when a copy is stored in the vault. */
export const hasDigitalBackup = (d, inVault = filesByDocument()) => !!d.digital_backup || (inVault[d.id] || 0) > 0;

/** The storage checks a document can have, with their weight in its score (a physical copy counts most). */
export const DOC_CHECKS = { printed: 0.5, in_safe: 0.5, in_go_bag: 0.25, digital_backup: 0.25 };
/** Checks that apply to a document: all of them except those it marks as not needed (the safe is opt-in by default). */
export function docChecks(d) {
  const skip = Array.isArray(d.not_needed) ? d.not_needed : ['in_safe'];
  return Object.keys(DOC_CHECKS).filter((k) => !skip.includes(k));
}
const docCheckDone = (d, k, inVault) => (k === 'digital_backup' ? hasDigitalBackup(d, inVault) : !!d[k]);
/** Share (0–1) of a document's applicable checks that are done, or null when none apply. */
export function docScore(d, inVault = filesByDocument()) {
  const ks = docChecks(d);
  const tot = ks.reduce((s, k) => s + DOC_CHECKS[k], 0);
  return tot ? ks.reduce((s, k) => s + (docCheckDone(d, k, inVault) ? DOC_CHECKS[k] : 0), 0) / tot : null;
}

export const KIND_DEFAULTS = {
  adult: { kcal: 2200, water: 3.8, person: true },
  senior: { kcal: 1900, water: 3.8, person: true },
  teen: { kcal: 2400, water: 3.8, person: true },
  child: { kcal: 1600, water: 3.0, person: true },
  infant: { kcal: 800, water: 1.5, person: true },
  dog: { kcal: 900, water: 1.5, person: false },
  cat: { kcal: 250, water: 0.3, person: false },
  other_pet: { kcal: 200, water: 0.3, person: false },
};

const CLIMATE_WATER = { temperate: 1, cold: 1, hot: 1.5, arid: 1.5, tropical: 1.5 };
export const L_PER_GAL = 3.78541;

export function itemLiters(it) {
  if (it.volume_l) return (it.qty || 0) * it.volume_l;
  const u = String(it.unit || '').toLowerCase().trim();
  if (['l', 'liter', 'liters', 'litre', 'litres'].includes(u)) return it.qty || 0;
  if (['gal', 'gallon', 'gallons'].includes(u)) return (it.qty || 0) * L_PER_GAL;
  if (['ml'].includes(u)) return (it.qty || 0) / 1000;
  return 0;
}

const isExpired = (it, at = today()) => it.expiry_date && it.expiry_date < at;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;

/** Whole days from date a to date b (YYYY-MM-DD). */
const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86400000);

/** What is left of a medication today: qty counted on counted_on, less per_day for every day since (never below 0). */
export function medicationOnHand(x, at = today()) {
  const qty = x.qty || 0;
  const perDay = x.per_day || 0;
  if (!(perDay > 0) || !x.counted_on || x.counted_on >= at) return qty;
  return Math.max(0, round(qty - perDay * daysBetween(x.counted_on, at), 2));
}

/** How long a medication on hand lasts at its daily use. daysCovered is null when it is not taken daily. */
export function medicationSupply(x, goalDays) {
  const qty = medicationOnHand(x);
  const perDay = x.per_day || 0;
  const daysCovered = perDay > 0 ? round(qty / perDay) : null;
  const short = perDay > 0 ? Math.max(0, Math.ceil(perDay * goalDays - qty)) : 0;
  return { id: x.id, name: x.name, dose: x.dose, qty, counted: x.qty || 0, countedOn: x.counted_on || null, unit: x.unit, perDay, daysCovered, short, expiry_date: x.expiry_date || null, expired: !!isExpired(x) };
}

export function householdProfile() {
  const settings = getSettings();
  const members = list('members');
  const climate = CLIMATE_WATER[settings.climate] ?? 1;
  const at = today();
  let kcal = 0, water = 0, people = 0, pets = 0;
  const memberNeeds = {};
  for (const m of members) {
    // A person's life stage follows their birth date; pets keep their kind.
    const base = KIND_DEFAULTS[m.kind] || KIND_DEFAULTS.adult;
    const k = memberKcal(m, base.kcal, at);
    const d = base.person ? KIND_DEFAULTS[k.kind] || base : base;
    const w = round((m.water_l_per_day || d.water) * (m.water_l_per_day ? 1 : climate), 2);
    kcal += k.kcal;
    water += w;
    base.person ? people++ : pets++;
    memberNeeds[m.id] = { kind: k.kind, ageMonths: k.ageMonths, kcal: k.kcal, kcalBasis: k.basis, waterL: w };
  }
  return { settings, members, memberNeeds, people, pets, kcalPerDay: kcal, waterLPerDay: round(water, 2) };
}

/** Compute supply needs for N days versus what is on hand. */
export function computeNeeds(days, opts = {}) {
  const hp = householdProfile();
  const { settings } = hp;
  days = Number(days) || settings.target_days || 14;
  const inv = list('inventory');
  const now = today();
  const fresh = inv.filter((i) => !isExpired(i, now));
  const counts = effective('inventory_category').counts;
  const as = (kind) => (i) => counts[i.category] === kind;

  const waterStock = fresh.filter(as('water')).reduce((s, i) => s + itemLiters(i), 0);
  const foodItems = fresh.filter(as('food'));
  const foodStock = foodItems.reduce((s, i) => s + (i.qty || 0) * (i.calories_per_unit || 0), 0);
  const foodUncounted = foodItems.filter((i) => !i.calories_per_unit && i.qty > 0).length;

  // Batteries per type
  const devices = list('power_devices');
  const battNeed = {};
  for (const d of devices) {
    if (!d.battery_type) continue;
    const sets = d.rechargeable ? 1 : Math.ceil(((d.hours_per_day || 0) * days) / Math.max(0.1, d.runtime_hours || 1));
    battNeed[d.battery_type] = (battNeed[d.battery_type] || 0) + Math.max(1, sets) * (d.batteries_per_set || 1) * (d.quantity || 1);
  }
  const battStock = {};
  for (const i of fresh.filter((i) => as('batteries')(i) && i.battery_type)) battStock[i.battery_type] = (battStock[i.battery_type] || 0) + (i.qty || 0);
  const batteries = [...new Set([...Object.keys(battNeed), ...Object.keys(battStock)])].sort().map((type) => ({
    type, need: battNeed[type] || 0, have: battStock[type] || 0, short: Math.max(0, (battNeed[type] || 0) - (battStock[type] || 0)),
  }));

  const stored = storedPower(days, settings, opts);

  // Appliances assigned to the generator size the fuel by energy; otherwise fall back to burn rate x run time.
  const fuelByLoads = stored.generatorLoads > 0;
  let fuelNeed = fuelByLoads
    ? (stored.generatorDailyWh / 1000) * Math.max(0, settings.generator_l_per_kwh ?? 0.5) * days
    : (settings.generator_l_per_hour || 0) * (settings.generator_hours_per_day || 0) * days;
  // Power stations set to recharge from the generator: what solar and the stored charge can't supply over the period.
  const stationFuel = stored.energy.generatorFuelL;
  const applianceFuel = fuelNeed;
  fuelNeed += stationFuel;
  const fuelStock = fresh.filter(as('fuel')).reduce((s, i) => s + itemLiters(i), 0);

  const cash = list('cash_stashes');
  const cashStock = cash.filter((c) => !c.currency || c.currency === settings.currency).reduce((s, c) => s + (c.amount || 0), 0);
  const cashTarget = Math.max(settings.cash_target || 0, 0);

  const medsByMember = list('medications');
  const medications = hp.members.map((m) => ({
    memberId: m.id, member: m.name,
    note: (m.medications || '').trim(),
    items: medsByMember.filter((x) => x.member_id === m.id).map((x) => medicationSupply(x, days)),
  })).filter((m) => m.items.length || m.note);

  return {
    days,
    household: { people: hp.people, pets: hp.pets, members: hp.members.length, kcalPerDay: hp.kcalPerDay, waterLPerDay: hp.waterLPerDay, memberNeeds: hp.memberNeeds },
    water: { perDayL: hp.waterLPerDay, needL: round(hp.waterLPerDay * days), haveL: round(waterStock), daysCovered: hp.waterLPerDay ? round(waterStock / hp.waterLPerDay) : 0 },
    food: { perDayKcal: hp.kcalPerDay, needKcal: Math.round(hp.kcalPerDay * days), haveKcal: Math.round(foodStock), daysCovered: hp.kcalPerDay ? round(foodStock / hp.kcalPerDay) : 0, uncountedItems: foodUncounted },
    batteries,
    stored,
    fuel: { needL: round(fuelNeed), haveL: round(fuelStock), generator: fuelByLoads || (settings.generator_l_per_hour || 0) > 0 || stored.generatorCharging > 0 || list('generators').length > 0, byLoads: fuelByLoads, applianceL: round(applianceFuel), stationL: round(stationFuel), perDayL: round(fuelNeed / Math.max(1, days)) },
    generator: generatorPlan(stored, days),
    cash: { target: cashTarget, have: cashStock, currency: settings.currency, monthlyExpenses: settings.monthly_expenses || 0 },
    medications,
  };
}

/**
 * What the generator can run at once on the fuel you plan to use, and a plan for charging the power stations
 * set to recharge from it: what fits together, in which order, and how long it runs each day. The first
 * generator is the one planned for; tips are plain sentences for the Power page and the assistant.
 */
export function generatorPlan(stored, days) {
  const gens = list('generators');
  const g = gens[0];
  const loads = list('power_loads').filter((l) => l.source === 'generator');
  const applianceW = loads.reduce((t, l) => t + (l.watts || 0) * Math.max(1, l.quantity || 1), 0);
  const stations = list('power_stations').filter((s) => s.generator_charging).map((s) => ({
    id: s.id, name: s.name, chargeW: s.ac_charge_w ? s.ac_charge_w * Math.max(1, s.quantity || 1) : null, chargePercent: s.charge_percent ?? 100,
  }));
  const rechargeWhPerDay = stored.energy.fromGeneratorWh / Math.max(1, days);
  if (!g) return { configured: false, count: 0, applianceW, stations, rechargeWhPerDay: Math.round(rechargeWhPerDay), tips: [] };

  const propane = g.runs_on === 'propane';
  const runningW = propane ? (g.running_w_propane || (g.running_w || 0) * 0.9) : (g.running_w || 0);
  const surgeW = propane ? (g.surge_w_propane || (g.surge_w || 0) * 0.9) : (g.surge_w || 0);
  // Keep long runs at or below 80% of the rating.
  const comfortW = runningW * 0.8;
  const spareW = Math.max(0, comfortW - applianceW);
  const knownChargeW = stations.reduce((t, s) => t + (s.chargeW || 0), 0);
  // Charge the emptiest first; between equals, the one that charges fastest.
  const order = [...stations].sort((a, b) => a.chargePercent - b.chargePercent || (b.chargeW || 0) - (a.chargeW || 0));
  const chargeRateW = stations.length ? Math.min(knownChargeW || spareW, applianceW ? spareW : comfortW) : 0;
  const rechargeHours = rechargeWhPerDay > 0 && chargeRateW > 0 ? round(rechargeWhPerDay / chargeRateW) : null;

  const tips = [];
  const fmtW = (w) => `${Math.round(w).toLocaleString('en-US')} W`;
  if (!runningW) tips.push('Add your generator’s running watts to check what it can power at once.');
  else {
    if (propane || g.fuel === 'dual-fuel' || g.fuel === 'tri-fuel') {
      const gasW = g.running_w || 0, lpW = g.running_w_propane || gasW * 0.9;
      if (g.fuel !== 'propane' && gasW && lpW) tips.push(propane
        ? `On propane it gives about ${fmtW(lpW)} instead of ${fmtW(gasW)} on gasoline. Propane keeps for years without stabilizer.`
        : `If gasoline runs out, switch to propane: about ${fmtW(lpW)} instead of ${fmtW(gasW)}. Propane keeps for years; gasoline needs stabilizer and rotation every 6–12 months.`);
    }
    const tooBig = loads.filter((l) => (l.watts || 0) > runningW);
    for (const l of tooBig) tips.push(`${l.name} (${fmtW(l.watts)}) is more than the ${fmtW(runningW)} it can run.`);
    if (applianceW > comfortW) tips.push(`Your generator appliances together draw ${fmtW(applianceW)}, more than 80% of ${fmtW(runningW)}. Stagger them, biggest first, and start motors (pump, fridge) one at a time.`);
    if (order.length) {
      const totalCharge = applianceW + knownChargeW;
      if (knownChargeW && totalCharge <= comfortW) tips.push(`Everything fits at once (${fmtW(totalCharge)} of ${fmtW(runningW)}): run the appliances and charge the stations together so it runs fewer hours.`);
      else if (spareW > 0) {
        const names = order.map((s) => `${s.name}${s.chargePercent < 100 ? ` (${s.chargePercent}%)` : ''}`).join(', then ');
        tips.push(`${applianceW ? `With the appliances running, about ${fmtW(spareW)} is left for charging. ` : ''}Charge one station at a time: ${names}.`);
        for (const s of order) if (s.chargeW && s.chargeW > spareW) tips.push(`Lower ${s.name}’s AC charging to about ${fmtW(spareW)} in its app or settings, or charge it while the appliances are off.`);
      } else tips.push('Charge the stations while the generator appliances are off: there is no spare output while they run.');
      if (stations.some((s) => !s.chargeW)) tips.push('Add each station’s AC charging watts to plan charging time more precisely.');
      if (rechargeHours) tips.push(`Recharging the stations takes about ${rechargeHours} h of generator time a day.`);
    }
    tips.push(g.kind === 'inverter'
      ? 'Use eco mode while charging to save fuel; turn it off before starting a motor such as a pump or fridge.'
      : 'A conventional generator burns nearly as much fuel at light load: group loads so it runs fewer hours near half to three-quarter load. Check that your power stations accept its power, and use a surge protector.');
  }
  return {
    configured: true, count: gens.length, id: g.id, name: g.name, model: g.model, kind: g.kind, fuel: g.fuel, runsOn: g.runs_on,
    runningW: Math.round(runningW), surgeW: Math.round(surgeW), applianceW, spareW: Math.round(spareW),
    stations: order, chargeRateW: Math.round(chargeRateW), rechargeWhPerDay: Math.round(rechargeWhPerDay), rechargeHours, tips,
  };
}

// Real-world solar output: panel rating × peak sun hours × this (heat, angle, dust, charge losses).
export const SOLAR_DERATE = 0.75;

/**
 * Power stations (EcoFlow-style) against what you'd run from them. Days are null when there is nothing to
 * run, and Infinity when solar recharging covers the daily use.
 */
export function storedPower(days, settings, { extraSolarW = 0 } = {}) {
  const stations = list('power_stations');
  const allLoads = list('power_loads');
  const loads = allLoads.filter((l) => l.source !== 'generator');
  const genLoads = allLoads.filter((l) => l.source === 'generator');
  const sun = Math.max(0, Number(settings.solar_sun_hours ?? 4));
  let usableWh = 0, nowWh = 0, solarWhPerDay = 0, maxOutputW = 0;
  for (const s of stations) {
    const q = Math.max(1, s.quantity || 1);
    const usable = (s.capacity_wh || 0) * q * ((s.usable_percent ?? 85) / 100);
    usableWh += usable;
    nowWh += usable * ((s.charge_percent ?? 100) / 100);
    const panel = s.solar_panel_w || 0;
    const cap = s.solar_input_w ? s.solar_input_w * q : panel;
    solarWhPerDay += Math.min(panel, cap) * sun * SOLAR_DERATE;
    maxOutputW = Math.max(maxOutputW, s.output_w || 0);
  }
  // "What if I added more panels": extra watts, not saved, to compare fuel use.
  const extraW = stations.length ? Math.max(0, Number(extraSolarW) || 0) : 0;
  solarWhPerDay += extraW * sun * SOLAR_DERATE;
  const generatorCharging = stations.filter((s) => s.generator_charging).length;
  const lPerKwh = Math.max(0, settings.generator_l_per_kwh ?? 0.5);
  const daily = (rows) => rows.reduce((t, l) => t + (l.watts || 0) * Math.min(24, l.hours_per_day || 0) * Math.max(1, l.quantity || 1), 0);
  const dailyWh = daily(loads);
  const essentialWh = daily(loads.filter((l) => l.essential));
  const lasts = (wh, use) => {
    if (!use) return null;
    const net = use - solarWhPerDay;
    return net <= 0 ? Infinity : round(wh / net);
  };
  // Where the energy for everything (all battery loads, every day of the period) comes from, pooled across
  // stations. Solar is used as it comes in (never more than the day's use), the stored charge covers the rest,
  // then the generator recharges stations that allow it; anything left is not covered.
  const needWh = dailyWh * days;
  const fromSolarWh = Math.min(dailyWh, solarWhPerDay) * days;
  const fromStoredWh = Math.min(needWh - fromSolarWh, usableWh);
  const rest = Math.max(0, needWh - fromSolarWh - fromStoredWh);
  const fromGeneratorWh = generatorCharging ? rest : 0;
  const withoutSolarWh = generatorCharging ? Math.max(0, needWh - usableWh) : 0;
  const energy = {
    needWh: Math.round(needWh),
    fromSolarWh: Math.round(fromSolarWh),
    fromStoredWh: Math.round(fromStoredWh),
    fromGeneratorWh: Math.round(fromGeneratorWh),
    unmetWh: Math.round(rest - fromGeneratorWh),
    generatorFuelL: round((fromGeneratorWh / 1000) * lPerKwh),
    // Fuel the panels save compared with recharging everything from the generator.
    solarSavesL: round(((withoutSolarWh - fromGeneratorWh) / 1000) * lPerKwh),
  };
  return {
    stations: stations.length,
    generatorCharging,
    extraSolarW: extraW,
    energy,
    loads: loads.length,
    generatorLoads: genLoads.length,
    generatorDailyWh: Math.round(daily(genLoads)),
    generatorAllAtOnceW: Math.round(genLoads.reduce((t, l) => t + (l.watts || 0) * Math.max(1, l.quantity || 1), 0)),
    usableWh: Math.round(usableWh),
    nowWh: Math.round(nowWh),
    dailyWh: Math.round(dailyWh),
    essentialDailyWh: Math.round(essentialWh),
    solarWhPerDay: Math.round(solarWhPerDay),
    sunHours: sun,
    daysFull: lasts(usableWh, dailyWh),
    daysNow: lasts(nowWh, dailyWh),
    essentialDaysFull: lasts(usableWh, essentialWh),
    // Infinity does not survive JSON: these say "solar recharging keeps up" explicitly.
    solarCovers: dailyWh > 0 && solarWhPerDay >= dailyWh,
    solarCoversEssential: essentialWh > 0 && solarWhPerDay >= essentialWh,
    maxOutputW,
    allAtOnceW: Math.round(loads.reduce((t, l) => t + (l.watts || 0) * Math.max(1, l.quantity || 1), 0)),
    // A single appliance no station can run (output in watts).
    tooBig: maxOutputW ? loads.filter((l) => (l.watts || 0) > maxOutputW).map((l) => ({ id: l.id, name: l.name, watts: l.watts })) : [],
    targetDays: days,
  };
}

const WEIGHTS = { water: 2, food: 2, plans: 1.5, kits: 1.5, documents: 1, comms: 1, power: 1, cash: 1, maintenance: 0.5, skills: 0.5 };
const PRIORITY_W = { critical: 3, high: 2, normal: 1, low: 0.5 };

export function readiness() {
  const needs = computeNeeds();
  const { settings } = householdProfile();
  const target = needs.days;
  const db = getDb();
  const areas = {};

  areas.water = needs.household.members ? { score: clamp01(needs.water.daysCovered / target), detail: `${needs.water.daysCovered} of ${target} days` } : { score: null, detail: 'Add household members' };
  areas.food = needs.household.members ? { score: clamp01(needs.food.daysCovered / target), detail: `${needs.food.daysCovered} of ${target} days` } : { score: null, detail: 'Add household members' };

  const bt = needs.batteries.filter((b) => b.need > 0);
  const st = needs.stored;
  const parts = [];
  if (bt.length) parts.push({ score: bt.reduce((s, b) => s + clamp01(b.have / b.need), 0) / bt.length, detail: `${bt.filter((b) => b.have >= b.need).length}/${bt.length} battery types covered` });
  // Power stations count by how many of the target days they keep the essentials running.
  const stDays = st.essentialDaysFull ?? st.daysFull;
  if (st.stations && stDays != null) {
    let d = stDays, how = '';
    // Stations that recharge from the generator last longer by the fuel left after the generator appliances.
    if (d !== Infinity && st.generatorCharging) {
      const spareL = Math.max(0, needs.fuel.haveL - needs.fuel.applianceL);
      const net = (st.essentialDailyWh || st.dailyWh) - st.solarWhPerDay;
      const lPerKwh = settings.generator_l_per_kwh ?? 0.5;
      d = net > 0 && lPerKwh > 0 ? round(d + (spareL / lPerKwh) * 1000 / net) : Infinity;
      how = ' with generator recharging';
    }
    parts.push({ score: d === Infinity ? 1 : clamp01(d / target), detail: d === Infinity ? `power stations kept up by solar${how ? ' and the generator' : ''}` : `power stations last ${Math.min(d, 999)} of ${target} days${how}` });
  }
  areas.power = parts.length
    ? { score: parts.reduce((s, p) => s + p.score, 0) / parts.length, detail: parts.map((p) => p.detail).join(' · ') }
    : { score: null, detail: st.stations ? 'Add what you would run from your power station' : 'Add your battery devices' };

  areas.cash = needs.cash.target > 0 ? { score: clamp01(needs.cash.have / needs.cash.target), detail: `${needs.cash.have} / ${needs.cash.target} ${needs.cash.currency}` } : { score: null, detail: 'Set a cash goal' };

  const docs = list('documents');
  if (docs.length) {
    let got = 0, tot = 0, complete = 0, counted = 0;
    const inVault = filesByDocument();
    for (const d of docs) {
      const sc = docScore(d, inVault);
      if (sc == null) continue;
      const w = PRIORITY_W[d.priority] || 1;
      tot += w;
      got += w * sc;
      counted++;
      if (sc === 1) complete++;
    }
    areas.documents = tot ? { score: got / tot, detail: `${complete}/${counted} complete` } : { score: null, detail: 'No checks apply to your documents' };
  } else areas.documents = { score: null, detail: 'Add documents to print' };

  const kit = db.prepare(`SELECT COUNT(*) n, SUM(li.checked) c FROM list_items li JOIN lists l ON l.id = li.list_id WHERE l.kind IN ('kit','packing')`).get();
  areas.kits = kit.n ? { score: (kit.c || 0) / kit.n, detail: `${kit.c || 0}/${kit.n} items packed` } : { score: null, detail: 'Build a go-bag' };

  const steps = db.prepare(`SELECT COUNT(*) n, SUM(done) c FROM scenario_steps WHERE phase = 'prepare'`).get();
  areas.plans = steps.n ? { score: (steps.c || 0) / steps.n, detail: `${steps.c || 0}/${steps.n} prep steps done` } : { score: null, detail: 'Add a scenario plan' };

  const contacts = list('contacts');
  const mps = list('meeting_points');
  const pace = ['pace_primary', 'pace_alternate', 'pace_contingency', 'pace_emergency'].filter((k) => (settings[k] || '').trim()).length;
  const comms = 0.4 * clamp01(contacts.length / 3) + 0.2 * (contacts.some((c) => c.role === 'out-of-area') ? 1 : 0) + 0.2 * clamp01(mps.length / 2) + 0.2 * (pace / 4);
  areas.comms = { score: comms, detail: `${contacts.length} contacts · ${mps.length} meeting points` };

  const tasks = list('tasks');
  const open = tasks.filter((t) => !t.done);
  const overdue = open.filter((t) => t.due_date && t.due_date < today());
  areas.maintenance = open.length ? { score: 1 - overdue.length / open.length, detail: overdue.length ? `${overdue.length} overdue` : 'Nothing overdue' } : { score: null, detail: 'No tasks yet' };

  const skills = list('skills');
  areas.skills = skills.length
    ? { score: skills.reduce((s, k) => s + clamp01((k.level || 0) / Math.max(1, k.target_level || 3)), 0) / skills.length, detail: `${skills.filter((k) => k.level >= k.target_level).length}/${skills.length} at target` }
    : { score: null, detail: 'Track your skills' };

  let num = 0, den = 0;
  for (const [k, a] of Object.entries(areas)) {
    a.weight = WEIGHTS[k];
    if (a.score == null) continue;
    a.score = round(a.score, 3);
    num += a.score * WEIGHTS[k];
    den += WEIGHTS[k];
  }
  return { overall: den ? round(num / den, 3) : 0, areas, needs };
}

export function alerts() {
  const now = today();
  const soon = addDays(now, 30);
  const inv = list('inventory');
  const out = [];
  for (const i of inv) {
    if (i.expiry_date && i.expiry_date < now) out.push({ level: 'danger', type: 'expired', collection: 'inventory', id: i.id, text: `${i.name} expired ${i.expiry_date}` });
    else if (i.expiry_date && i.expiry_date <= soon) out.push({ level: 'warn', type: 'expiring', collection: 'inventory', id: i.id, text: `${i.name} expires ${i.expiry_date}` });
  }
  const memberName = Object.fromEntries(list('members').map((m) => [m.id, m.name]));
  for (const x of list('medications')) {
    const who = memberName[x.member_id] ? ` (${memberName[x.member_id]})` : '';
    if (x.expiry_date && x.expiry_date < now) out.push({ level: 'danger', type: 'expired', collection: 'medications', id: x.id, text: `${x.name}${who} expired ${x.expiry_date}` });
    else if (x.expiry_date && x.expiry_date <= soon) out.push({ level: 'warn', type: 'expiring', collection: 'medications', id: x.id, text: `${x.name}${who} expires ${x.expiry_date}` });
    const days = x.per_day > 0 ? medicationOnHand(x, now) / x.per_day : null;
    if (days != null && days < 7) out.push({ level: 'warn', type: 'medication-low', collection: 'medications', id: x.id, text: `${x.name}${who}: only ${round(days)} day${round(days) === 1 ? '' : 's'} left, refill soon` });
  }
  // Warranties: a reminder in the month before cover ends, while a claim is still possible. Per piece of equipment, only
  // the cover that lasts longest counts (an extended warranty takes over from the manufacturer's).
  const lastCover = new Map();
  for (const d of list('equipment_docs').filter((d) => d.warranty_until)) {
    const key = d.item_collection && d.item_id ? `${d.item_collection}:${d.item_id}` : d.manual_id ? `manual:${d.manual_id}` : `doc:${d.id}`;
    if (!lastCover.has(key) || lastCover.get(key).warranty_until < d.warranty_until) lastCover.set(key, d);
  }
  for (const d of lastCover.values()) {
    if (d.warranty_until >= now && d.warranty_until <= soon) out.push({ level: 'info', type: 'warranty-ending', collection: 'equipment_docs', id: d.id, to: `/manuals/doc/${d.id}`, text: `Warranty ends ${d.warranty_until}: ${d.name}` });
  }
  for (const t of list('tasks').filter((t) => !t.done && t.due_date)) {
    if (t.due_date < now) out.push({ level: 'danger', type: 'overdue', collection: 'tasks', id: t.id, text: `Overdue: ${t.title} (${t.due_date})` });
    else if (t.due_date <= addDays(now, 7)) out.push({ level: 'info', type: 'due', collection: 'tasks', id: t.id, text: `Due ${t.due_date}: ${t.title}` });
  }
  const stale = addDays(now, -180);
  for (const l of list('lists').filter((l) => l.kind === 'kit')) {
    const created = String(l.created_at || '').slice(0, 10);
    const neverButNew = !l.last_checked && created && created > addDays(now, -14);
    if (neverButNew) continue;
    if (!l.last_checked || l.last_checked < stale) out.push({ level: 'info', type: 'kit-check', collection: 'lists', id: l.id, text: `Inspect kit "${l.name}" (${l.last_checked ? `last ${l.last_checked}` : 'never checked'})` });
  }
  for (const s of list('power_stations')) {
    const created = String(s.created_at || '').slice(0, 10);
    const due = s.last_charged ? addDays(s.last_charged, s.recharge_every_days || 90) : created && created < addDays(now, -14) ? created : null;
    if ((s.charge_percent ?? 100) < 50) out.push({ level: 'warn', type: 'station-low', collection: 'power_stations', id: s.id, text: `${s.name} is at ${s.charge_percent}%: charge it while you have power` });
    else if (due && due <= now) out.push({ level: 'info', type: 'station-charge', collection: 'power_stations', id: s.id, text: `Top up ${s.name} (${s.last_charged ? `last charged ${s.last_charged}` : 'no charge date recorded'})` });
  }
  // Generators: test runs as often as the household chose (shared/generatorruns.mjs).
  for (const g of list('generators')) {
    const r = generatorRuns(g, list('tasks'), now);
    if (!r.isDue) continue;
    out.push({ level: r.late ? 'warn' : 'info', type: 'generator-run', collection: 'generators', id: g.id, to: '/power', text: r.last ? `Test-run ${g.name} (last run ${r.last})` : `Test-run ${g.name} (no run recorded)` });
  }
  // Recovery: claims, expenses and damage with a date to follow up on (Scenarios → Recovery & claims).
  for (const r of list('crisis_log')) {
    if (r.resolved || !r.follow_up || r.follow_up > addDays(now, 3)) continue;
    const what = String(r.text || '').replace(/\s+/g, ' ').trim();
    out.push({ level: r.follow_up <= now ? 'warn' : 'info', type: 'claim-follow-up', collection: 'crisis_log', id: r.id, to: '/recovery', text: `Follow up ${r.follow_up}: ${what.length > 80 ? `${what.slice(0, 79)}…` : what}` });
  }
  out.push(...officialAlerts());
  out.push(...haAlerts());
  const active = list('scenarios').filter((s) => s.active);
  for (const s of active) out.unshift({ level: 'danger', type: 'active', collection: 'scenarios', id: s.id, text: `ACTIVE: ${s.name}` });
  return out;
}

/** Everything that is missing, as shopping-list-ready rows. */
export function shortfalls() {
  const needs = computeNeeds();
  const { settings } = householdProfile();
  const imperial = settings.units === 'imperial';
  const out = [];
  for (const i of list('inventory')) {
    if (i.target_qty != null && i.target_qty > (i.qty || 0)) out.push({ name: i.name, qty: round(i.target_qty - (i.qty || 0), 2), unit: i.unit, category: i.category, reason: 'Below target', source: { collection: 'inventory', id: i.id } });
    if (i.expiry_date && i.expiry_date < today() && i.qty > 0) out.push({ name: `${i.name} (replace expired)`, qty: i.qty, unit: i.unit, category: i.category, reason: `Expired ${i.expiry_date}`, source: { collection: 'inventory', id: i.id } });
  }
  for (const m of needs.medications) {
    for (const x of m.items.filter((x) => x.short > 0)) out.push({ name: `${x.name} (${m.member})`, qty: x.short, unit: x.unit, category: 'Medical', reason: `${needs.days}-day supply`, source: { collection: 'medications', id: x.id } });
  }
  const wShort = needs.water.needL - needs.water.haveL;
  if (wShort > 0.5) out.push({ name: 'Drinking water', qty: imperial ? Math.ceil(wShort / L_PER_GAL) : Math.ceil(wShort), unit: imperial ? 'gal' : 'L', category: 'Water', kind: 'water', reason: `${needs.days}-day goal` });
  const fShort = needs.food.needKcal - needs.food.haveKcal;
  if (fShort > 500) out.push({ name: 'Shelf-stable food', qty: Math.ceil(fShort / 1000) * 1000, unit: 'kcal', category: 'Food', kind: 'food', reason: `${needs.days}-day goal (~${Math.ceil(fShort / needs.food.perDayKcal || 0)} household-days)` });
  for (const b of needs.batteries.filter((b) => b.short > 0)) out.push({ name: `${b.type} batteries`, qty: b.short, unit: 'pcs', category: 'Batteries', kind: 'batteries', reason: `${needs.days}-day device runtime` });
  const fuelShort = needs.fuel.needL - needs.fuel.haveL;
  if (needs.fuel.generator && fuelShort > 0.5) out.push({ name: 'Generator fuel (stabilized)', qty: imperial ? Math.ceil(fuelShort / L_PER_GAL) : Math.ceil(fuelShort), unit: imperial ? 'gal' : 'L', category: 'Fuel', kind: 'fuel', reason: `${needs.days}-day generator use` });
  const cShort = needs.cash.target - needs.cash.have;
  if (cShort > 0) out.push({ name: 'Emergency cash (small bills)', qty: cShort, unit: needs.cash.currency, category: 'Documents & Money', kind: 'cash', reason: 'Cash goal' });
  return out;
}

/** Days of stored water a scenario plans for: water_days when set (capped at the duration), else the full duration. */
export function scenarioWaterDays(s) {
  const d = Math.max(1, s.duration_days || 3);
  return s.water_days > 0 ? Math.min(s.water_days, d) : d;
}

export function scenarioReadiness() {
  const needs = computeNeeds();
  const rows = getDb().prepare(`SELECT s.id, COUNT(st.id) n, SUM(CASE WHEN st.done THEN 1 ELSE 0 END) c,
      SUM(CASE WHEN st.phase='prepare' THEN 1 ELSE 0 END) pn, SUM(CASE WHEN st.phase='prepare' AND st.done THEN 1 ELSE 0 END) pc
    FROM scenarios s LEFT JOIN scenario_steps st ON st.scenario_id = s.id GROUP BY s.id`).all();
  const scen = Object.fromEntries(list('scenarios').map((s) => [s.id, s]));
  return rows.map((r) => {
    const s = scen[r.id];
    const d = Math.max(1, s.duration_days || 3);
    const wd = scenarioWaterDays(s);
    const supply = needs.household.members ? (clamp01(needs.water.daysCovered / wd) + clamp01(needs.food.daysCovered / d)) / 2 : 0;
    const prep = r.pn ? (r.pc || 0) / r.pn : 0;
    return { id: r.id, steps: r.n, done: r.c || 0, prepSteps: r.pn || 0, prepDone: r.pc || 0, waterDays: wd, supply: round(supply, 3), score: round(r.pn ? prep * 0.6 + supply * 0.4 : supply, 3), risk: (s.likelihood || 3) * (s.impact || 3) };
  });
}

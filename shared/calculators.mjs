// Calculators shared by the Tools page (client) and the assistant (server/ai/tools.mjs).
// Pure functions, no I/O, so they work offline in the browser and give the assistant exact numbers.
// Lengths in meters, volumes in liters, temperatures in °C, unless a name says otherwise.

const round = (x, d = 2) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : x);
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const num = (v, name) => {
  const n = Number(v);
  if (v === '' || v == null || !Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
};

export const L_PER_GAL = 3.785411784;
export const M_PER_FT = 0.3048;
export const C_LIGHT = 299.792458; // m·MHz

// ---------------------------------------------------------------- unit conversion

/** Linear units: factor to the category's base unit. */
export const UNITS = {
  length: { label: 'Length', base: 'm', units: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: M_PER_FT, yd: 0.9144, mi: 1609.344, nmi: 1852 } },
  mass: { label: 'Weight', base: 'kg', units: { g: 0.001, kg: 1, t: 1000, oz: 0.028349523125, lb: 0.45359237 } },
  volume: { label: 'Volume', base: 'L', units: { mL: 0.001, L: 1, 'm³': 1000, tsp: 0.00492892159375, tbsp: 0.01478676478125, 'fl oz': 0.0295735295625, cup: 0.2365882365, pt: 0.473176473, qt: 0.946352946, gal: L_PER_GAL, 'imp gal': 4.54609, 'bbl (oil)': 158.987294928 } },
  temperature: { label: 'Temperature', base: '°C', units: { '°C': null, '°F': null, K: null } },
  energy: { label: 'Energy', base: 'Wh', units: { Wh: 1, kWh: 1000, J: 1 / 3600, kJ: 1000 / 3600, MJ: 1e6 / 3600, kcal: 4184 / 3600, BTU: 1055.05585 / 3600 } },
  power: { label: 'Power', base: 'W', units: { W: 1, kW: 1000, hp: 745.699872, 'BTU/h': 0.29307107 } },
  speed: { label: 'Speed', base: 'm/s', units: { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, kn: 1852 / 3600 } },
  pressure: { label: 'Pressure', base: 'kPa', units: { kPa: 1, hPa: 0.1, bar: 100, psi: 6.894757293168, inHg: 3.386389, mmHg: 0.133322387415 } },
  area: { label: 'Area', base: 'm²', units: { 'm²': 1, 'ft²': M_PER_FT ** 2, 'yd²': 0.83612736, acre: 4046.8564224, ha: 10000, 'km²': 1e6, 'mi²': 2589988.110336 } },
  fuel_economy: { label: 'Fuel economy', base: 'L/100 km', units: { 'L/100 km': null, 'km/L': null, mpg: null, 'mpg (imp)': null } },
};

function tempToC(v, u) { return u === '°F' ? ((v - 32) * 5) / 9 : u === 'K' ? v - 273.15 : v; }
function tempFromC(c, u) { return u === '°F' ? (c * 9) / 5 + 32 : u === 'K' ? c + 273.15 : c; }
function fuelToL100(v, u) {
  if (u === 'L/100 km') return v;
  if (u === 'km/L') return 100 / v;
  if (u === 'mpg') return 235.214583 / v;
  return 282.480936 / v; // imperial mpg
}
function fuelFromL100(l, u) {
  if (u === 'L/100 km') return l;
  if (u === 'km/L') return 100 / l;
  if (u === 'mpg') return 235.214583 / l;
  return 282.480936 / l;
}

/** Convert a value between two units of a category (see UNITS). */
export function convert({ category, value, from, to }) {
  const c = UNITS[category];
  if (!c) throw new Error(`Unknown category ${category}. Use one of: ${Object.keys(UNITS).join(', ')}`);
  if (!(from in c.units) || !(to in c.units)) throw new Error(`Units for ${category}: ${Object.keys(c.units).join(', ')}`);
  const v = num(value, 'value');
  let out;
  if (category === 'temperature') out = tempFromC(tempToC(v, from), to);
  else if (category === 'fuel_economy') { if (v <= 0) throw new Error('value must be above 0'); out = fuelFromL100(fuelToL100(v, from), to); }
  else out = (v * c.units[from]) / c.units[to];
  return { category, value: v, from, to, result: round(out, 6) };
}

/** Every unit of the category at once (for the converter page). */
export function convertAll({ category, value, from }) {
  return Object.keys(UNITS[category].units).map((to) => ({ unit: to, value: convert({ category, value, from, to }).result }));
}

// ---------------------------------------------------------------- water treatment

/**
 * Household bleach to disinfect water, following the US EPA table: 8 drops per gallon of 6% bleach, 6 drops of
 * 8.25%, double for cloudy or very cold water; other strengths scale from 6%. One drop ≈ 0.05 mL.
 */
export function waterTreatment({ liters, concentration = 6, cloudy = false }) {
  const L = num(liters, 'liters');
  const c = num(concentration, 'concentration');
  if (c <= 0 || c > 15) throw new Error('Bleach strength must be between 0 and 15 %');
  const perGal = Math.abs(c - 8.25) < 0.01 ? 6 : Math.abs(c - 6) < 0.01 ? 8 : (8 * 6) / c;
  const drops = (L / L_PER_GAL) * perGal * (cloudy ? 2 : 1);
  const ml = drops * 0.05;
  return {
    liters: L, concentration: c, cloudy,
    drops: Math.max(1, Math.round(drops)),
    ml: round(ml, 2),
    teaspoons: round(ml / 4.92892, 2),
    tablespoons: round(ml / 14.7868, 2),
    wait_minutes: 30,
    steps: [
      cloudy ? 'Let cloudy water settle, then filter it through a clean cloth, paper towel or coffee filter.' : 'Use the clearest water you have.',
      `Add ${Math.max(1, Math.round(drops))} drops (${round(ml, 2)} mL) of plain unscented ${c}% bleach.`,
      'Stir well and let it stand for at least 30 minutes.',
      'It should smell slightly of chlorine. If not, add the same dose again and wait another 15 minutes.',
    ],
    warnings: [
      'Only plain, unscented bleach with no additives (not "splash-less", scented or color-safe). Check the strength on the label.',
      'Bleach does not remove chemicals, fuel or heavy metals. Do not drink floodwater that may hold them.',
      'Bleach loses strength with age: a bottle older than about a year may be too weak.',
    ],
  };
}

/** Boiling time per CDC: a rolling boil for 1 minute, 3 minutes above 2,000 m (6,500 ft). */
export function boilTime({ altitude_m = 0 }) {
  const alt = num(altitude_m || 0, 'altitude_m');
  return { altitude_m: alt, minutes: alt > 2000 ? 3 : 1, note: 'Bring to a full rolling boil, keep it there for the time shown, then let it cool. Store in clean, covered containers.' };
}

// ---------------------------------------------------------------- electrical

export const AWG = ['4/0', '3/0', '2/0', '1/0', '1', '2', '4', '6', '8', '10', '12', '14', '16', '18', '20', '22'];
const awgNumber = (g) => (String(g).includes('/') ? 1 - Number(String(g).split('/')[0]) : Number(g));
/** Cross-section of an AWG gauge in mm². */
export const awgToMm2 = (g) => { const d = 0.127 * 92 ** ((36 - awgNumber(g)) / 39); return (Math.PI * d * d) / 4; };
const RHO_CU = 0.0172; // Ω·mm²/m, copper at 20 °C

/**
 * Voltage drop of a two-wire DC (or single-phase AC) run. length_m is ONE way; the current flows out and back.
 * Gives the drop for the chosen wire and the thinnest common gauge that stays within max_drop_pct.
 */
export function voltageDrop({ volts, amps, length_m, awg = undefined, mm2 = undefined, max_drop_pct = 3 }) {
  const V = num(volts, 'volts'), I = num(amps, 'amps'), L = num(length_m, 'length_m');
  const area = mm2 ? num(mm2, 'mm2') : awg != null && awg !== '' ? awgToMm2(awg) : null;
  const dropFor = (a) => (2 * L * I * RHO_CU) / a;
  const out = { volts: V, amps: I, length_m: L, max_drop_pct };
  if (area) {
    const d = dropFor(area);
    Object.assign(out, { wire_mm2: round(area, 2), drop_v: round(d, 3), drop_pct: round((d / V) * 100, 2), volts_at_load: round(V - d, 2), loss_w: round(d * I, 1) });
  }
  const ok = [...AWG].reverse().find((g) => (dropFor(awgToMm2(g)) / V) * 100 <= max_drop_pct);
  out.recommended_awg = ok || null;
  out.recommended_mm2 = ok ? round(awgToMm2(ok), 2) : null;
  out.note = 'Voltage drop is not the only limit: the wire must also be rated for the current (ampacity) and protected by a fuse or breaker sized for the wire, close to the battery.';
  if (!ok) out.note = `No common gauge keeps the drop under ${max_drop_pct}%: shorten the run or use a higher voltage. ${out.note}`;
  return out;
}

/** Watt-hours and amp-hours at a battery voltage. Give wh or ah. */
export function energy({ volts = 12, wh = undefined, ah = undefined }) {
  const V = num(volts, 'volts');
  if (wh != null && wh !== '') { const W = num(wh, 'wh'); return { volts: V, wh: W, ah: round(W / V, 2) }; }
  const A = num(ah, 'ah');
  return { volts: V, ah: A, wh: round(A * V, 1) };
}

/** How long a battery runs a load. usable_pct ≈ 85 for a power station on AC, 50 for lead-acid you want to keep healthy. */
export function runtime({ wh, load_w, usable_pct = 85 }) {
  const W = num(wh, 'wh'), P = num(load_w, 'load_w'), u = num(usable_pct, 'usable_pct');
  if (P <= 0) throw new Error('load_w must be above 0');
  const h = (W * u) / 100 / P;
  return { wh: W, load_w: P, usable_pct: u, hours: round(h, 2), days_at_24h: round(h / 24, 2) };
}

/** Inverter size: 25 % headroom over everything running at once, and enough surge for the biggest motor start. */
export function inverterSize({ running_w, surge_w = 0 }) {
  const R = num(running_w, 'running_w'), S = num(surge_w || 0, 'surge_w');
  const cont = Math.ceil((R * 1.25) / 100) * 100;
  return {
    running_w: R, surge_w: S, continuous_w: cont, peak_w: Math.max(cont, Math.ceil(Math.max(S, R) / 100) * 100),
    note: 'Fridges, freezers, pumps and power tools draw 2–7× their running watts for a second when they start; check the label or use a plug-in meter.',
  };
}

/** Solar panel watts to refill a battery in one day (or a share of it). Real output ≈ 75 % of the rating. */
export function solarSizing({ capacity_wh, sun_hours = 4, share_pct = 100, derate = 0.75, daily_use_wh = undefined }) {
  const C = num(capacity_wh || 0, 'capacity_wh'), H = num(sun_hours, 'sun_hours'), s = num(share_pct, 'share_pct');
  if (H <= 0) throw new Error('sun_hours must be above 0');
  const needWh = daily_use_wh != null && daily_use_wh !== '' ? num(daily_use_wh, 'daily_use_wh') : (C * s) / 100;
  const panel = needWh / (H * derate);
  return { capacity_wh: C, sun_hours: H, energy_wh: round(needWh, 0), panel_w: Math.ceil(panel / 10) * 10, per_100w_panel_wh: round(100 * H * derate, 0) };
}

// ---------------------------------------------------------------- food & water

/** How long food and water last when rationed. ration_pct of normal calories; water is not rationed by default. */
export function ration({ have_kcal, kcal_per_day, ration_pct = 100, have_water_l = 0, water_l_per_day = 0, water_pct = 100, people = 1 }) {
  const K = num(have_kcal || 0, 'have_kcal'), d = num(kcal_per_day, 'kcal_per_day'), p = num(ration_pct, 'ration_pct');
  const Wl = num(have_water_l || 0, 'have_water_l'), wd = num(water_l_per_day || 0, 'water_l_per_day'), wp = num(water_pct, 'water_pct');
  const kcal = (d * p) / 100;
  const water = (wd * wp) / 100;
  const perPerson = people > 0 ? kcal / people : kcal;
  const warnings = [];
  if (p < 100 && perPerson < 1200) warnings.push('Under about 1,200 kcal a day per adult you lose strength and focus quickly; keep this short and eat more when working hard.');
  if (wp < 100) warnings.push('Do not ration drinking water: drink what you need today and look for more tomorrow. Cut washing and cooking water first.');
  return {
    kcal_per_day: Math.round(kcal), food_days: kcal ? round(K / kcal, 1) : null,
    water_l_per_day: round(water, 2), water_days: water ? round(Wl / water, 1) : null,
    extra_food_days: kcal && p < 100 ? round(K / kcal - K / d, 1) : 0,
    warnings,
  };
}

/** Rain collected from a roof: area × rainfall × runoff efficiency (≈ 0.8 for metal or tile, 0.6 for gravel roofs). */
export function rainwater({ area_m2, rain_mm, efficiency = 0.8 }) {
  const A = num(area_m2, 'area_m2'), R = num(rain_mm, 'rain_mm'), e = num(efficiency, 'efficiency');
  const L = A * R * e;
  return { area_m2: A, rain_mm: R, efficiency: e, liters: Math.round(L), gallons: Math.round(L / L_PER_GAL), note: 'Let the first few liters run off (first flush) and treat roof water before drinking it.' };
}

// ---------------------------------------------------------------- weather

/** Heat index (NWS Rothfusz regression with its adjustments), with the NWS danger category. */
export function heatIndex({ temp_c, humidity }) {
  const T = (num(temp_c, 'temp_c') * 9) / 5 + 32, RH = num(humidity, 'humidity');
  let HI = 0.5 * (T + 61 + (T - 68) * 1.2 + RH * 0.094);
  if ((HI + T) / 2 >= 80) {
    HI = -42.379 + 2.04901523 * T + 10.14333127 * RH - 0.22475541 * T * RH - 0.00683783 * T * T - 0.05481717 * RH * RH
      + 0.00122874 * T * T * RH + 0.00085282 * T * RH * RH - 0.00000199 * T * T * RH * RH;
    if (RH < 13 && T >= 80 && T <= 112) HI -= ((13 - RH) / 4) * Math.sqrt((17 - Math.abs(T - 95)) / 17);
    else if (RH > 85 && T >= 80 && T <= 87) HI += ((RH - 85) / 10) * ((87 - T) / 5);
  }
  const level = HI >= 125 ? ['extreme danger', 'Heat stroke is likely. Stop activity, get to a cooler place.']
    : HI >= 103 ? ['danger', 'Heat cramps and exhaustion are likely, heat stroke possible with long exposure or activity.']
      : HI >= 90 ? ['extreme caution', 'Heat cramps and exhaustion possible with long exposure or activity.']
        : HI >= 80 ? ['caution', 'Fatigue possible with long exposure or activity.'] : ['low', 'No added heat risk for most people at rest.'];
  return { heat_index_c: round(((HI - 32) * 5) / 9, 1), heat_index_f: round(HI, 1), level: level[0], advice: level[1] };
}

/** Wind chill (NWS 2001 formula). Defined for 10 °C (50 °F) or colder and wind of at least 4.8 km/h (3 mph). */
export function windChill({ temp_c, wind_kmh }) {
  const T = (num(temp_c, 'temp_c') * 9) / 5 + 32, V = num(wind_kmh, 'wind_kmh') / 1.609344;
  if (T > 50 || V < 3) return { wind_chill_c: round(num(temp_c, 'temp_c'), 1), wind_chill_f: round(T, 1), applies: false, advice: 'Wind chill only applies at 10 °C (50 °F) or colder with some wind.' };
  const v = V ** 0.16;
  const WC = 35.74 + 0.6215 * T - 35.75 * v + 0.4275 * T * v;
  const frost = WC <= -55 ? 5 : WC <= -35 ? 10 : WC <= -18 ? 30 : null;
  return {
    wind_chill_c: round(((WC - 32) * 5) / 9, 1), wind_chill_f: round(WC, 1), applies: true,
    frostbite_minutes: frost,
    advice: frost ? `Exposed skin can get frostbite in about ${frost} minutes. Cover all skin, stay dry, limit time outside.` : 'Dress in layers and cover your head and hands.',
  };
}

// ---------------------------------------------------------------- sun & moon

const JD_UNIX = 2440587.5;
const toJd = (ms) => ms / 86400000 + JD_UNIX;
const fromJd = (jd) => new Date((jd - JD_UNIX) * 86400000);

/**
 * Sunrise, sunset, solar noon and twilight for a date and place (sunrise equation, about a minute of accuracy).
 * date is YYYY-MM-DD; times are returned as ISO strings (UTC) and as local HH:MM if tz_offset_min is given.
 */
export function sunTimes({ lat, lon, date = undefined }) {
  const φ = num(lat, 'lat'), L = num(lon, 'lon');
  const day = date ? new Date(`${String(date).slice(0, 10)}T12:00:00Z`) : new Date();
  const n = Math.round(toJd(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 12)) - 2451545.0 + 0.0008);
  const Js = n - L / 360;
  const M = (357.5291 + 0.98560028 * Js) % 360;
  const C = 1.9148 * Math.sin(rad(M)) + 0.02 * Math.sin(rad(2 * M)) + 0.0003 * Math.sin(rad(3 * M));
  const λ = (M + C + 180 + 102.9372) % 360;
  const Jt = 2451545.0 + Js + 0.0053 * Math.sin(rad(M)) - 0.0069 * Math.sin(rad(2 * λ));
  const δ = Math.asin(Math.sin(rad(λ)) * Math.sin(rad(23.4397)));
  const at = (h0) => {
    const c = (Math.sin(rad(h0)) - Math.sin(rad(φ)) * Math.sin(δ)) / (Math.cos(rad(φ)) * Math.cos(δ));
    if (c > 1) return { always: 'down' };
    if (c < -1) return { always: 'up' };
    const ω = deg(Math.acos(c));
    return { rise: fromJd(Jt - ω / 360).toISOString(), set: fromJd(Jt + ω / 360).toISOString(), hours: round((2 * ω) / 15, 2) };
  };
  const sun = at(-0.833), civil = at(-6);
  return {
    lat: φ, lon: L, date: day.toISOString().slice(0, 10),
    solar_noon: fromJd(Jt).toISOString(),
    sunrise: sun.rise || null, sunset: sun.set || null, daylight_hours: sun.hours ?? (sun.always === 'up' ? 24 : 0),
    polar: sun.always || null,
    civil_dawn: civil.rise || null, civil_dusk: civil.set || null,
  };
}

const SYNODIC = 29.530588853;
/** Moon phase from the mean synodic month (good to about a day). */
export function moonPhase({ date } = {}) {
  const t = date ? Date.parse(String(date).length <= 10 ? `${date}T12:00:00Z` : date) : Date.now();
  const age = (((toJd(t) - 2451550.1) % SYNODIC) + SYNODIC) % SYNODIC;
  const illum = (1 - Math.cos((2 * Math.PI * age) / SYNODIC)) / 2;
  const names = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
  const i = Math.floor(((age / SYNODIC) * 8 + 0.5)) % 8;
  const toFull = ((SYNODIC / 2 - age) % SYNODIC + SYNODIC) % SYNODIC;
  const toNew = SYNODIC - age;
  return { age_days: round(age, 1), illumination_pct: Math.round(illum * 100), phase: names[i], days_to_full: round(toFull, 1), days_to_new: round(toNew, 1) };
}

// ---------------------------------------------------------------- coordinates (WGS-84)

const WGS = { a: 6378137, f: 1 / 298.257223563 };
const K0 = 0.9996;
const E = Math.sqrt(WGS.f * (2 - WGS.f));
const N_ = WGS.f / (2 - WGS.f);
const n2 = N_ ** 2, n3 = N_ ** 3, n4 = N_ ** 4, n5 = N_ ** 5, n6 = N_ ** 6;
const A_ = (WGS.a / (1 + N_)) * (1 + n2 / 4 + n4 / 64 + n6 / 256);
const ALPHA = [0,
  N_ / 2 - (2 / 3) * n2 + (5 / 16) * n3 + (41 / 180) * n4 - (127 / 288) * n5 + (7891 / 37800) * n6,
  (13 / 48) * n2 - (3 / 5) * n3 + (557 / 1440) * n4 + (281 / 630) * n5 - (1983433 / 1935360) * n6,
  (61 / 240) * n3 - (103 / 140) * n4 + (15061 / 26880) * n5 + (167603 / 181440) * n6,
  (49561 / 161280) * n4 - (179 / 168) * n5 + (6601661 / 7257600) * n6,
  (34729 / 80640) * n5 - (3418889 / 1995840) * n6,
  (212378941 / 319334400) * n6];
const BETA = [0,
  N_ / 2 - (2 / 3) * n2 + (37 / 96) * n3 - (1 / 360) * n4 - (81 / 512) * n5 + (96199 / 604800) * n6,
  (1 / 48) * n2 + (1 / 15) * n3 - (437 / 1440) * n4 + (46 / 105) * n5 - (1118711 / 3870720) * n6,
  (17 / 480) * n3 - (37 / 840) * n4 - (209 / 4480) * n5 + (5569 / 90720) * n6,
  (4397 / 161280) * n4 - (11 / 504) * n5 - (830251 / 7257600) * n6,
  (4583 / 161280) * n5 - (108847 / 3991680) * n6,
  (20648693 / 638668800) * n6];

function utmZone(lat, lon) {
  let zone = Math.floor((lon + 180) / 6) + 1;
  if (zone > 60) zone = 60;
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32; // Norway
  if (lat >= 72 && lat < 84) { // Svalbard
    if (lon >= 0 && lon < 9) zone = 31; else if (lon >= 9 && lon < 21) zone = 33; else if (lon >= 21 && lon < 33) zone = 35; else if (lon >= 33 && lon < 42) zone = 37;
  }
  return zone;
}

/** Latitude/longitude (decimal degrees) to UTM. */
export function toUtm({ lat, lon, zone: forceZone = undefined }) {
  const la = num(lat, 'lat'), lo = num(lon, 'lon');
  if (la < -80 || la > 84) throw new Error('UTM covers latitudes 80°S to 84°N');
  const zone = forceZone || utmZone(la, lo);
  const λ0 = rad((zone - 1) * 6 - 180 + 3);
  const φ = rad(la), λ = rad(lo) - λ0;
  const τ = Math.tan(φ);
  const σ = Math.sinh(E * Math.atanh((E * τ) / Math.sqrt(1 + τ * τ)));
  const τp = τ * Math.sqrt(1 + σ * σ) - σ * Math.sqrt(1 + τ * τ);
  const ξp = Math.atan2(τp, Math.cos(λ));
  const ηp = Math.asinh(Math.sin(λ) / Math.sqrt(τp * τp + Math.cos(λ) ** 2));
  let ξ = ξp, η = ηp;
  for (let j = 1; j <= 6; j++) {
    ξ += ALPHA[j] * Math.sin(2 * j * ξp) * Math.cosh(2 * j * ηp);
    η += ALPHA[j] * Math.cos(2 * j * ξp) * Math.sinh(2 * j * ηp);
  }
  const easting = K0 * A_ * η + 500000;
  let northing = K0 * A_ * ξ;
  if (la < 0) northing += 10000000;
  return { zone, hemisphere: la < 0 ? 'S' : 'N', band: latBand(la), easting: round(easting, 0), northing: round(northing, 0), _e: easting, _n: northing };
}

/** UTM to latitude/longitude. */
export function fromUtm({ zone, hemisphere = 'N', easting, northing }) {
  const z = num(zone, 'zone');
  const x = num(easting, 'easting') - 500000;
  const y = String(hemisphere).toUpperCase().startsWith('S') ? num(northing, 'northing') - 10000000 : num(northing, 'northing');
  const η = x / (K0 * A_), ξ = y / (K0 * A_);
  let ξp = ξ, ηp = η;
  for (let j = 1; j <= 6; j++) {
    ξp -= BETA[j] * Math.sin(2 * j * ξ) * Math.cosh(2 * j * η);
    ηp -= BETA[j] * Math.cos(2 * j * ξ) * Math.sinh(2 * j * η);
  }
  const sh = Math.sinh(ηp), sξ = Math.sin(ξp), cξ = Math.cos(ξp);
  const τp = sξ / Math.sqrt(sh * sh + cξ * cξ);
  let τ = τp;
  for (let i = 0; i < 20; i++) {
    const σ = Math.sinh(E * Math.atanh((E * τ) / Math.sqrt(1 + τ * τ)));
    const τi = τ * Math.sqrt(1 + σ * σ) - σ * Math.sqrt(1 + τ * τ);
    const d = ((τp - τi) / Math.sqrt(1 + τi * τi)) * ((1 + (1 - E * E) * τ * τ) / ((1 - E * E) * Math.sqrt(1 + τ * τ)));
    τ += d;
    if (Math.abs(d) < 1e-12) break;
  }
  const λ0 = rad((z - 1) * 6 - 180 + 3);
  return { lat: round(deg(Math.atan(τ)), 6), lon: round(deg(Math.atan2(sh, cξ) + λ0), 6) };
}

const BANDS = 'CDEFGHJKLMNPQRSTUVWXX';
const latBand = (lat) => BANDS[Math.max(0, Math.min(20, Math.floor(lat / 8 + 10)))];
const E100K = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'];
const N100K = ['ABCDEFGHJKLMNPQRSTUV', 'FGHJKLMNPQRSTUVABCDE'];

/** Latitude/longitude to an MGRS grid reference (1 m precision by default; digits 1–5 per axis). */
export function toMgrs({ lat, lon, digits = 5 }) {
  const u = toUtm({ lat, lon });
  const col = Math.floor(u._e / 100000), row = Math.floor(u._n / 100000) % 20;
  const sq = E100K[(u.zone - 1) % 3][col - 1] + N100K[(u.zone - 1) % 2][row];
  const p = Math.max(1, Math.min(5, digits));
  const cut = (v) => String(Math.floor((v % 100000) / 10 ** (5 - p))).padStart(p, '0');
  return { mgrs: `${u.zone}${u.band} ${sq} ${cut(u._e)} ${cut(u._n)}`, zone: u.zone, band: u.band, square: sq };
}

/** MGRS grid reference (e.g. "31U DQ 48251 11932") to latitude/longitude (south-west corner of the cell). */
export function fromMgrs({ mgrs }) {
  const s = String(mgrs).toUpperCase().replace(/\s+/g, '');
  const m = s.match(/^(\d{1,2})([C-HJ-NP-X])([A-HJ-NP-Z])([A-HJ-NP-V])(\d*)$/);
  if (!m || m[5].length % 2) throw new Error('Not an MGRS reference, e.g. 18T WL 80654 06348');
  const zone = Number(m[1]), band = m[2];
  const half = m[5].length / 2;
  const scale = 10 ** (5 - half);
  const e100 = E100K[(zone - 1) % 3].indexOf(m[3]) + 1;
  const n100 = N100K[(zone - 1) % 2].indexOf(m[4]);
  if (e100 < 1 || n100 < 0) throw new Error('Unknown 100 km square letters for this zone');
  const easting = e100 * 100000 + (half ? Number(m[5].slice(0, half)) * scale : 0);
  let northing = n100 * 100000 + (half ? Number(m[5].slice(half)) * scale : 0);
  const bandLat = (BANDS.indexOf(band) - 10) * 8;
  const south = bandLat < 0;
  const bandN = Math.floor(toUtm({ lat: bandLat, lon: (zone - 1) * 6 - 180 + 3, zone })._n / 100000) * 100000;
  while (northing < bandN) northing += 2000000;
  return { ...fromUtm({ zone, hemisphere: south ? 'S' : 'N', easting, northing }), zone, band };
}

// Reading a typed position. Ported to the Android app (ReadyCalc.kt): change both, and keep the cases in
// test/positions.test.mjs and PositionParsingTest.kt the same.

const LATLON_ERR = 'Enter latitude and longitude, e.g. 45.5017, -73.5673 or 45°30′N 73°34′W';
export const POSITION_HELP = 'Not a position Ready can read. Latitude comes first: 45.5017, -73.5673 · 45.5017N 73.5673W · 45°30′06″N 73°34′02″W · 18T XR 11928 39683';
const POS_WORDS = {
  NORTH: 'N', NORD: 'N', SOUTH: 'S', SUD: 'S', EAST: 'E', EST: 'E', WEST: 'W', OUEST: 'W',
  DEG: '°', DEGREE: '°', DEGREES: '°', MIN: "'", MINUTE: "'", MINUTES: "'", SEC: '"', SECOND: '"', SECONDS: '"',
  LATITUDE: 'LAT', LONGITUDE: 'LON', LONG: 'LON', LNG: 'LON',
};

/** One spelling for the signs, quotes and words people type or paste. */
const cleanPosition = (text) => String(text ?? '').toUpperCase()
  .replace(/[−–—‐‑‒]/g, '-').replace(/[′’‘`´ʹ]/g, "'").replace(/[″”“ʺ]|''/g, '"').replace(/[º˚]/g, '°')
  .replace(/[()[\]]/g, ' ').replace(/[A-Z]+/g, (w) => POS_WORDS[w] ?? w).replace(/\s+/g, ' ').trim().replace(/\s*[.,;]$/, '');

/** One angle: decimal degrees, degrees and minutes, or degrees, minutes and seconds, with a sign or N/S/E/W. */
function parseAngle(text) {
  let p = text.trim();
  if (/[NSEW]/.test(p)) p = p.replace(/(\d)-(?=\d)/g, '$1 '); // 45-30-06N
  const m = p.match(/^([NSEW])?\s*([+-])?\s*(\d{1,3}(?:\.\d+)?)(?:\s*°)?(?:(?:\s*[°:]\s*|\s+)(\d{1,2}(?:\.\d+)?)(?:\s*')?(?:(?:\s*[':]\s*|\s+)(\d{1,2}(?:\.\d+)?)(?:\s*")?)?)?\s*([NSEW])?$/);
  if (!m) throw new Error(LATLON_ERR);
  const [, before, sign, d, mi, sec, after] = m;
  const hemi = before || after || '';
  if ((before && after) || (sign === '-' && /[NE]/.test(hemi)) || (mi && d.includes('.')) || (sec && mi.includes('.')) || Number(mi || 0) > 60 || Number(sec || 0) > 60) throw new Error(LATLON_ERR);
  const v = Number(d) + Number(mi || 0) / 60 + Number(sec || 0) / 3600;
  return { v: sign === '-' || hemi === 'S' || hemi === 'W' ? -v : v, axis: !hemi ? '' : /[NS]/.test(hemi) ? 'lat' : 'lon' };
}

/** The two angles of a position, where the text says they part. */
function splitLatLon(s) {
  let m;
  if ((m = s.match(/^LAT\s*[:=]?\s*(.+?)\s*[,;]?\s*LON\s*[:=]?\s*(.+)$/))) return [m[1], m[2]];
  if ((m = s.match(/^LON\s*[:=]?\s*(.+?)\s*[,;]?\s*LAT\s*[:=]?\s*(.+)$/))) return [m[2], m[1]];
  if ((s.match(/\d,\d/g) || []).length === 2) s = s.replace(/(\d),(?=\d)/g, '$1.'); // decimal commas: 45,5017 -73,5673
  const parts = s.split(/[,;/]/);
  if (parts.length > 1) return parts;
  const letters = [...s.matchAll(/[NSEW]/g)].map((x) => x.index);
  // "N45 30 W73 34" parts at the second letter, "45 30 N 73 34 W" after the first.
  if (letters.length === 2) { const at = letters[0] === 0 ? letters[1] : letters[0] + 1; return [s.slice(0, at), s.slice(at)]; }
  if (letters.length) return []; // one letter: which angle it belongs to is a guess
  const degrees = [...s.matchAll(/[+-]?\d+(?:\.\d+)?\s*°/g)].map((x) => x.index);
  if (degrees.length === 2) return [s.slice(0, degrees[1]), s.slice(degrees[1])];
  const nums = [...s.matchAll(/[+-]?\d+(?:\.\d+)?/g)].map((x) => x.index);
  if (nums.length % 2 || nums.length < 2 || nums.length > 6) return [];
  return [s.slice(0, nums[nums.length / 2]), s.slice(nums[nums.length / 2])];
}

/** Parse "45.5, -73.6", "45.5N 73.6W", "45°30'N 73°36'W", "N45 30.5 W73 36.2" and similar into decimal degrees. */
export function parseLatLon(text) {
  const parts = splitLatLon(cleanPosition(text));
  if (parts.length !== 2) throw new Error(LATLON_ERR);
  let [a, b] = parts.map(parseAngle);
  if (a.axis && a.axis === b.axis) throw new Error(LATLON_ERR);
  if (a.axis === 'lon' || b.axis === 'lat') [a, b] = [b, a]; // the letters say longitude came first
  if (Math.abs(a.v) > 90 || Math.abs(b.v) > 180) throw new Error('Latitude must be within ±90 and longitude within ±180');
  return { lat: round(a.v, 6), lon: round(b.v, 6) };
}

/** UTM such as "18T 611929 5039684" or "18T 611929 E 5039684 N"; null when it is not. */
function parseUtm(s) {
  const m = s.match(/^(?:UTM\s*)?(?:ZONE\s*)?(\d{1,2})\s*([C-HJ-NP-X])[\s,]+(\d{6}(?:\.\d+)?)\s*(?:M?E)?[\s,;]+(\d{1,8}(?:\.\d+)?)\s*(?:M?N)?$/);
  if (!m || m[1] < 1 || m[1] > 60) return null;
  const at = (hemisphere) => fromUtm({ zone: Number(m[1]), hemisphere, easting: Number(m[3]), northing: Number(m[4]) });
  const south = (BANDS.indexOf(m[2]) - 10) * 8;
  const inBand = (p) => p.lat >= south - 0.5 && p.lat <= south + (m[2] === 'X' ? 12 : 8) + 0.5;
  // After the zone, N and S are latitude bands or, as many write it, the hemisphere.
  const p = at(m[2] < 'N' ? 'S' : 'N');
  if (m[2] === 'N' || inBand(p)) return p;
  return m[2] === 'S' ? at('S') : null;
}

/** A typed position in any common form (latitude/longitude, MGRS, UTM), or null when the text is not one, such as an address. */
export function parsePosition(text) {
  const raw = String(text ?? '').trim().toUpperCase();
  const grid = raw.match(/^(?:(?:MGRS|USNG)\s*:?\s*)?((\d{1,2})(\s*)[C-HJ-NP-X]\s*[A-HJ-NP-Z]\s?[A-HJ-NP-V]([\d\s]*))$/);
  try {
    // "10 ELM 55" is a street: with a space after the zone, it takes a real grid reference.
    if (grid && grid[2] >= 1 && grid[2] <= 60 && (!grid[3] || grid[4].replace(/\s/g, '').length >= 4)) { const { lat, lon } = fromMgrs({ mgrs: grid[1] }); return { lat, lon }; }
    const p = parseUtm(cleanPosition(raw)) || parseLatLon(raw);
    return Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 ? { lat: p.lat, lon: p.lon } : null;
  } catch { return null; }
}

/** Whether the text was meant as a position, readable or not: such a text is never sent to the address search. */
export function looksLikePosition(text) {
  const s = cleanPosition(text).replace(/LAT|LON/g, ' ');
  return /^[\d\s.,;:/°'"+=\-NSEW]+$/.test(s) && /[.,;:°']/.test(s) && (s.match(/\d+(?:\.\d+)?/g) || []).length >= 2;
}

const R_EARTH = 6371008.8;
/** Great-circle distance and initial bearing (true) between two points. */
export function distanceBearing({ lat1, lon1, lat2, lon2 }) {
  const φ1 = rad(num(lat1, 'lat1')), φ2 = rad(num(lat2, 'lat2')), Δφ = φ2 - φ1, Δλ = rad(num(lon2, 'lon2') - num(lon1, 'lon1'));
  const a = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  const d = 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
  const θ = Math.atan2(Math.sin(Δλ) * Math.cos(φ2), Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ));
  return { km: round(d / 1000, 3), miles: round(d / 1609.344, 3), bearing_true: round((deg(θ) + 360) % 360, 1) };
}

/**
 * True ↔ magnetic bearing. declination is east-positive (e.g. 14°W = -14), as printed on topographic maps.
 * Magnetic = true − declination.
 */
export function magneticBearing({ bearing, declination, from = 'true' }) {
  const b = num(bearing, 'bearing'), d = num(declination, 'declination');
  const out = from === 'true' ? b - d : b + d;
  return { from, bearing: b, declination: d, result: round(((out % 360) + 360) % 360, 1), to: from === 'true' ? 'magnetic' : 'true' };
}

// ---------------------------------------------------------------- antennas

/** Wavelength in meters for a frequency in MHz. */
export const wavelength = (mhz) => C_LIGHT / num(mhz, 'mhz');

export const ANTENNA_TYPES = {
  dipole: 'Half-wave dipole (or inverted V)',
  ground_plane: 'Quarter-wave ground plane (vertical + radials)',
  j_pole: 'J-pole (copper pipe, wire or twin-lead "roll-up")',
  efhw: 'End-fed half-wave (with a 49:1 transformer)',
};

/**
 * Element lengths for common home-built antennas. k is the end-effect (shortening) factor of the radiator: about
 * 0.95 for thin wire, 0.96–0.97 for pipe. vf is the velocity factor of the J-pole matching stub (0.95 copper pipe,
 * 0.82 for 300 Ω twin-lead, 0.91 for 450 Ω window line). Always cut a little long and trim while measuring SWR.
 */
export function antenna({ mhz, type = 'dipole', k = 0.95, vf = undefined }) {
  const f = num(mhz, 'mhz');
  if (f <= 0.1 || f > 3000) throw new Error('Frequency must be between 0.1 and 3000 MHz');
  const K = num(k, 'k');
  const λ = C_LIGHT / f;
  const part = (name, m, note) => ({ name, m: round(m, 4), cm: round(m * 100, 1), ft: round(m / M_PER_FT, 3), in: round(m / 0.0254, 2), ...(note ? { note } : {}) });
  const out = { mhz: f, type, label: ANTENNA_TYPES[type], wavelength_m: round(λ, 4), k: K, trim_margin_pct: 3, parts: [], notes: [] };
  if (type === 'dipole') {
    const total = (λ / 2) * K;
    out.parts.push(part('Total length (tip to tip)', total), part('Each leg (cut 2)', total / 2, 'Measured from the center insulator to the tip'));
    out.notes.push('Feed with 50 Ω coax at the center; a 1:1 choke (6–8 turns of coax) at the feed point keeps the coax from radiating.',
      'As an inverted V (center high, ends down at 90–120°) the feed point is close to 50 Ω and it may need to be about 2–3 % shorter.');
  } else if (type === 'ground_plane') {
    const vert = (λ / 4) * K;
    out.parts.push(part('Vertical element', vert), part('Radials (3–4, each)', (λ / 4) * 1.0, 'About 5 % longer than the vertical'));
    out.notes.push('Bend the radials down about 45° from horizontal to bring the feed point from about 36 Ω up to about 50 Ω.',
      'Center conductor of the coax to the vertical; the shield to all radials.');
  } else if (type === 'j_pole') {
    const V = vf != null && vf !== '' ? num(vf, 'vf') : 0.95;
    const half = (λ / 2) * K, stub = (λ / 4) * V;
    out.vf = V;
    out.parts.push(
      part('Long element (radiator + stub)', half + stub),
      part('Short element (matching stub)', stub),
      part('Radiator above the stub', half),
      part('Spacing between the elements', Math.min(0.05, Math.max(0.012, λ * 0.02)), 'Center to center; not critical'),
      part('Feed point, start above the shorted bottom', stub * 0.12, 'Move it up or down for the lowest SWR'),
    );
    out.notes.push('The two elements are joined (shorted) at the bottom. Center conductor to the long element, shield to the short one.',
      'A choke (a few turns of coax or ferrite beads) just below the feed point keeps it from detuning when you touch the coax.');
  } else if (type === 'efhw') {
    const wire = (λ / 2) * K;
    out.parts.push(part('Radiating wire', wire), part('Counterpoise (optional)', λ * 0.05, 'Short wire on the transformer ground, or let the coax shield act as one'));
    out.notes.push('Needs a 49:1 (or 64:1) impedance transformer at the feed end; without it the very high impedance will not match 50 Ω coax.',
      'Cut for the lowest band you want: a half wave on 40 m is also roughly a full wave on 20 m and 1½ waves on 15 m.');
  } else throw new Error(`Unknown antenna type. Use: ${Object.keys(ANTENNA_TYPES).join(', ')}`);
  out.steps = antennaSteps(type);
  out.safety = [
    'Stay well clear of power lines: never put up an antenna where it could fall onto, or be thrown over, an overhead line.',
    'Transmitting needs the right license: amateur bands need a ham license; GMRS needs a license in the US; FRS radios may not use external or modified antennas. Receive-only antennas (NOAA weather, broadcast, scanners) need none.',
    'Disconnect and ground the coax during thunderstorms, and keep outdoor antennas away from where people walk.',
  ];
  return out;
}

function antennaSteps(type) {
  const tune = [
    'Connect an SWR meter or antenna analyzer (a NanoVNA works well) between the radio and the antenna, and check the SWR across the band at low power.',
    'If the lowest SWR is BELOW your target frequency, the antenna is too long: trim a little (about 1 % of the length at a time). If it is above, it is too short: add length (that is why you start long).',
    'Aim for an SWR under 1.5:1 at your frequency; under 2:1 is usable for most radios.',
    'Seal coax connections against water (self-amalgamating tape) and secure the coax so it does not pull on the feed point.',
  ];
  if (type === 'dipole') return [
    'Materials: insulated stranded copper wire (14–18 AWG), a center insulator or 1:1 balun, two end insulators, 50 Ω coax with a connector for your radio, rope.',
    'Cut two legs of the "each leg" length plus about 3 % extra, and strip the inner ends.',
    'Attach the legs to the center insulator: one to the coax center conductor, the other to the shield. Solder and weatherproof the joint.',
    'Tie each far end to an end insulator, then rope. Hang it as high and in the clear as you can: flat between two supports, or as an inverted V from one mast.',
    'Bring the coax away from the antenna at a right angle for at least a quarter wavelength.',
    ...tune,
  ];
  if (type === 'ground_plane') return [
    'Materials: an SO-239 chassis connector (or a small metal plate with one), stiff wire or brass/aluminum rod for the vertical and 4 radials, small screws and nuts, 50 Ω coax.',
    'Solder the vertical element (cut 3 % long) to the center pin of the connector.',
    'Fasten the four radials to the four mounting holes of the connector (they connect to the shield). Bend them down about 45°.',
    'Mount it on a non-metal mast as high as practical, with the vertical straight up.',
    ...tune,
    'To retune a ground plane, trim only the vertical element.',
  ];
  if (type === 'j_pole') return [
    'Materials: ½" (12–15 mm) copper pipe, a 90° elbow and short spacer pipe, end caps, two hose clamps for the feed, or 300 Ω twin-lead for a roll-up J-pole. 50 Ω coax.',
    'Cut the long and short elements a little long. Join them at the bottom with the elbow and spacer so they stand parallel at the spacing shown.',
    'Clamp the coax at the feed-point height: center conductor to the long element, shield to the short element.',
    'Hold or mount it clear of metal (on a wooden or PVC mast) while you tune; move the feed clamps up or down for the lowest SWR, then trim the top of the long element for frequency.',
    ...tune,
    'Twin-lead version: the short element is the twin-lead stub (both wires) shorted at the bottom; one wire continues up as the radiator. Leave a 1 cm notch cut in that wire at the top of the stub.',
  ];
  return [
    'Materials: a 49:1 transformer in a small box (bought, or wound on an FT140-43 toroid), insulated wire, an end insulator, rope, 50 Ω coax.',
    'Cut the wire about 3 % longer than shown and connect it to the transformer\'s high-impedance terminal.',
    'Raise the far end as high as you can; the wire can slope down to the transformer near the ground or a window.',
    'Use a 1:1 choke a short distance down the coax from the transformer.',
    ...tune,
    'Fold the far end back on itself to tune instead of cutting, until you are sure of the length.',
  ];
}

// ---------------------------------------------------------------- vehicles

/** How far a vehicle gets on what is in the tank plus carried fuel, keeping a reserve. */
export function vehicleRange({ tank_l, fuel_pct = 100, l_per_100km, extra_l = 0, reserve_pct = 10 }) {
  const T = num(tank_l, 'tank_l'), p = num(fuel_pct, 'fuel_pct'), c = num(l_per_100km, 'l_per_100km'), x = num(extra_l || 0, 'extra_l'), r = num(reserve_pct, 'reserve_pct');
  if (c <= 0) throw new Error('l_per_100km must be above 0');
  const liters = (T * p) / 100 + x;
  const km = (liters / c) * 100 * (1 - r / 100);
  return { liters: round(liters, 1), km: Math.round(km), miles: Math.round(km / 1.609344), reserve_pct: r };
}

// ---------------------------------------------------------------- radio reference (US-centric)

const ch = (service, channel, mhz, extra = {}) => ({ service, channel: String(channel), mhz, ...extra });
const FRS_GMRS_MHZ = [462.5625, 462.5875, 462.6125, 462.6375, 462.6625, 462.6875, 462.7125, 467.5625, 467.5875, 467.6125, 467.6375, 467.6625, 467.6875, 467.7125,
  462.55, 462.575, 462.6, 462.625, 462.65, 462.675, 462.7, 462.725];
const CB_MHZ = [26.965, 26.975, 26.985, 27.005, 27.015, 27.025, 27.035, 27.055, 27.065, 27.075, 27.085, 27.105, 27.115, 27.125, 27.135, 27.155, 27.165, 27.175, 27.185, 27.205,
  27.215, 27.225, 27.255, 27.235, 27.245, 27.265, 27.275, 27.285, 27.295, 27.305, 27.315, 27.325, 27.335, 27.345, 27.355, 27.365, 27.375, 27.385, 27.395, 27.405];

export const RADIO_CHANNELS = [
  ...FRS_GMRS_MHZ.map((f, i) => {
    const c = i + 1;
    const frsW = c >= 8 && c <= 14 ? 0.5 : 2;
    const gmrsW = c >= 15 ? 50 : c <= 7 ? 5 : 0.5;
    return ch('FRS/GMRS', c, f, { mode: 'NFM', note: `FRS ${frsW} W · GMRS ${gmrsW} W${c === 20 ? ' · often used as a travel / emergency channel (tone 141.3)' : ''}${c >= 15 ? ' · GMRS repeater output' : ''}` });
  }),
  ...[15, 16, 17, 18, 19, 20, 21, 22].map((c) => ch('GMRS repeater', `RP${c}`, FRS_GMRS_MHZ[c - 1], { mode: 'FM', duplex: '+', offset: 5, note: 'Listen on the output, transmit 5 MHz up; needs the repeater\'s tone. GMRS license required.' })),
  ...[[1, 151.82, 'NFM'], [2, 151.88, 'NFM'], [3, 151.94, 'NFM'], [4, 154.57, 'FM'], [5, 154.6, 'FM']].map(([c, f, m]) => ch('MURS', c, f, { mode: m, note: 'No license in the US, 2 W' })),
  ...[162.4, 162.425, 162.45, 162.475, 162.5, 162.525, 162.55].map((f, i) => ch('NOAA weather', `WX${i + 1}`, f, { mode: 'FM', rx_only: true, note: 'Receive only; find your local transmitter on weather.gov/nwr' })),
  ...CB_MHZ.map((f, i) => ch('CB', i + 1, f, { mode: 'AM', note: i + 1 === 9 ? 'Emergency channel' : i + 1 === 19 ? 'Highway / trucker channel' : '' })),
  ch('Marine VHF', 16, 156.8, { mode: 'FM', note: 'Distress, safety and calling' }),
  ch('Marine VHF', 9, 156.45, { mode: 'FM', note: 'Recreational calling' }),
  ch('Amateur', '2 m calling', 146.52, { mode: 'FM', note: 'National simplex calling frequency (license required)' }),
  ch('Amateur', '70 cm calling', 446.0, { mode: 'FM', note: 'National simplex calling frequency (license required)' }),
  ch('Amateur', '6 m calling', 52.525, { mode: 'FM', note: 'FM simplex calling (license required)' }),
  ch('Amateur', '1.25 m calling', 223.5, { mode: 'FM', note: 'Simplex calling (license required)' }),
  ch('Amateur', '10 m FM calling', 29.6, { mode: 'FM', note: 'License required' }),
];

/** Run a calculator by name (the assistant's "calculate" tool). */
export const CALCULATORS = {
  convert, water_treatment: waterTreatment, boil_time: boilTime, voltage_drop: voltageDrop, energy, runtime, inverter_size: inverterSize,
  solar_sizing: solarSizing, ration, rainwater, heat_index: heatIndex, wind_chill: windChill, sun_times: sunTimes, moon_phase: moonPhase,
  to_utm: toUtm, from_utm: fromUtm, to_mgrs: toMgrs, from_mgrs: fromMgrs, parse_lat_lon: ({ text }) => parsePosition(text) || parseLatLon(text),
  distance_bearing: distanceBearing, magnetic_bearing: magneticBearing, antenna, vehicle_range: vehicleRange,
  radio_channels: ({ service } = {}) => RADIO_CHANNELS.filter((c) => !service || c.service.toLowerCase().includes(String(service).toLowerCase())),
};

export function runCalculator(name, params = {}) {
  const fn = CALCULATORS[name];
  if (!fn) throw new Error(`Unknown calculator ${name}. Available: ${Object.keys(CALCULATORS).join(', ')}`);
  const r = fn(params || {});
  if (r && typeof r === 'object' && !Array.isArray(r)) { delete r._e; delete r._n; }
  return r;
}

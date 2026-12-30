// Field tools for the offline copy of the plan (lib/snapshot.ts). A plain browser script, inlined into the HTML file
// after the shared calculators (as `C`), that rebuilds the Field tools calculators without React or the server.
// Plan data comes from the <script type="application/json" id="ft-data"> block. It must not fetch anything:
// the file's Content-Security-Policy blocks every connection.
(function () {
  const root = document.getElementById('ft');
  if (!root) return;
  let D = {};
  try { D = JSON.parse(document.getElementById('ft-data').textContent || '{}'); } catch { /* keep defaults */ }
  const imp = D.units === 'imperial';
  const needs = D.needs || null;

  // ---------------------------------------------------------------- tiny DOM helpers
  const h = (tag, attrs, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
    return el;
  };
  const fmt = (n, d = 1) => {
    if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
    return (Math.round(n * 10 ** d) / 10 ** d).toLocaleString(undefined, { maximumFractionDigits: d });
  };
  const safe = (fn) => { try { return { v: fn(), e: null }; } catch (x) { return { v: null, e: x && x.message }; } };
  let uid = 0;
  /** A form field. Returns [element, getter]; `on` reruns the tool's output. */
  const num = (label, value, on, suffix, hint) => {
    const id = `ft${++uid}`;
    const input = h('input', { id, type: 'number', inputmode: 'decimal', step: 'any', value: String(value), oninput: on });
    return [h('div', { class: 'ft-field' }, h('label', { for: id }, label), h('div', { class: 'ft-in' }, input, suffix ? h('span', { class: 'muted small' }, suffix) : null), hint ? h('div', { class: 'tiny muted' }, hint) : null), () => input.value];
  };
  const text = (label, value, on, placeholder) => {
    const id = `ft${++uid}`;
    const input = h('input', { id, type: 'text', value, placeholder, oninput: on, autocomplete: 'off', autocapitalize: 'characters' });
    return [h('div', { class: 'ft-field' }, h('label', { for: id }, label), input), () => input.value, input];
  };
  const select = (label, options, value, on) => {
    const id = `ft${++uid}`;
    const sel = h('select', { id, onchange: on }, options.map(([v, l]) => h('option', { value: v }, l)));
    sel.value = value;
    return [h('div', { class: 'ft-field' }, h('label', { for: id }, label), sel), () => sel.value, sel];
  };
  const check = (label, on) => {
    const box = h('input', { type: 'checkbox', onchange: on });
    return [h('label', { class: 'ft-check' }, box, ' ', label), () => box.checked];
  };
  const out = (k, v, big) => h('div', { class: 'ft-out' }, h('div', { class: 'tiny muted' }, k), h('div', { class: big ? 'ft-big' : 'strong' }, v));
  const err = (e) => (e ? h('p', { class: 'small muted' }, e) : null);
  const grid = (...kids) => h('div', { class: 'ft-grid' }, kids);
  const card = (title, ...kids) => h('div', { class: 'ft-card' }, title ? h('h3', null, title) : null, kids);
  /** A block of output that is rebuilt from scratch on every change. */
  const live = (render) => { const box = h('div', { class: 'ft-live' }); const run = () => box.replaceChildren(...[render()].flat(Infinity).filter(Boolean)); return [box, run]; };
  const list = (items, ordered) => h(ordered ? 'ol' : 'ul', { class: 'small' }, items.map((x) => h('li', null, x)));
  const gps = (onPos, btnLabel) => {
    if (!('geolocation' in navigator)) return null;
    const msg = h('span', { class: 'tiny muted' });
    const btn = h('button', { type: 'button', class: 'ft-btn', onclick: () => {
      btn.disabled = true; msg.textContent = 'Locating…';
      navigator.geolocation.getCurrentPosition((p) => { btn.disabled = false; msg.textContent = `±${Math.round(p.coords.accuracy)} m`; onPos({ lat: p.coords.latitude, lon: p.coords.longitude }); },
        (e) => { btn.disabled = false; msg.textContent = e.code === 1 ? 'Location permission was denied (or this browser blocks it for saved files).' : 'Could not get a position (try outdoors).'; },
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
    } }, btnLabel || '📍 My position');
    return h('span', { class: 'ft-row' }, btn, msg);
  };
  const km = (x) => (imp ? `${fmt(x / 1.609344, 0)} mi` : `${fmt(x, 0)} km`);

  // ---------------------------------------------------------------- tools

  function water() {
    let unit = imp ? 'gal' : 'L';
    const [amtEl, amt] = num('Amount of water', imp ? 1 : 4, () => run(), null);
    const [unitEl, unitV] = select('Unit', [['L', 'liters'], ['gal', 'US gallons']], unit, () => run());
    const [concEl, conc] = select('Bleach strength (on the label)', ['5.25', '6', '8.25'].map((c) => [c, `${c} % sodium hypochlorite`]), '6', () => run());
    const [cloudyEl, cloudy] = check('Cloudy, colored or very cold water', () => run());
    const [altEl, alt] = num('Altitude', 0, () => run(), imp ? 'ft' : 'm');
    const [box, run] = live(() => {
      unit = unitV();
      const liters = Number(amt()) * (unit === 'gal' ? C.L_PER_GAL : 1);
      const w = safe(() => C.waterTreatment({ liters, concentration: Number(conc()), cloudy: cloudy() }));
      const boil = C.boilTime({ altitude_m: imp ? Number(alt()) * C.M_PER_FT : Number(alt()) || 0 });
      return [
        err(w.e),
        w.v && [grid(out('Drops', w.v.drops > 400 ? '—' : w.v.drops, true), out('Milliliters', fmt(w.v.ml, 1), true), out(w.v.tablespoons >= 1 ? 'Tablespoons' : 'Teaspoons', fmt(w.v.tablespoons >= 1 ? w.v.tablespoons : w.v.teaspoons, 2), true)),
          list(w.v.steps, true), h('div', { class: 'small muted' }, w.v.warnings.map((x) => h('div', null, `• ${x}`)))],
        h('h3', null, 'Boil'), out('Rolling boil for', `${boil.minutes} minute${boil.minutes > 1 ? 's' : ''}`, true), h('p', { class: 'small muted' }, boil.note),
      ];
    });
    const presets = needs && needs.water && needs.water.needL ? h('p', { class: 'small muted' }, `Your ${needs.days}-day water: ${fmt(needs.water.needL, 0)} L (${fmt(needs.water.needL / C.L_PER_GAL, 0)} gal).`) : null;
    return [card('Disinfect with bleach', grid(amtEl, unitEl, concEl), cloudyEl, presets, grid(altEl), box,
      h('p', { class: 'small muted' }, 'Boiling kills germs but does not remove chemicals. Filters remove bacteria and parasites; most do not stop viruses unless the label says so.')), run];
  }

  function convert() {
    const cats = Object.entries(C.UNITS);
    const [catEl, cat] = select('What', cats.map(([k, c]) => [k, c.label]), 'length', () => { fillFrom(); run(); });
    const [valEl, val] = num('Value', 1, () => run());
    const [fromEl, from, fromSel] = select('From', [], '', () => run());
    const fillFrom = () => {
      const units = Object.keys(C.UNITS[cat()].units);
      fromSel.replaceChildren(...units.map((u) => h('option', { value: u }, u)));
      fromSel.value = units[cat() === 'temperature' && imp ? 1 : 0];
    };
    fillFrom();
    const [box, run] = live(() => {
      if (val() === '') return null;
      const res = safe(() => C.convertAll({ category: cat(), value: Number(val()), from: from() }));
      return [err(res.e), res.v && grid(res.v.filter((x) => x.unit !== from()).map((x) => out(x.unit, fmt(x.value, Math.abs(x.value) < 1 ? 5 : 3))))];
    });
    return [card('Unit converter', grid(catEl, valEl, fromEl), box), run];
  }

  function power() {
    const [whEl, wh] = num('Battery capacity', D.stationWh || 1000, () => run(), 'Wh', D.stationWh ? `Your power stations: ${fmt(D.stationWh, 0)} Wh` : null);
    const [loadEl, load] = num('Load', 60, () => run(), 'W');
    const [useEl, usable] = num('Usable', 85, () => run(), '%', '≈85 % from an inverter, 50 % for lead-acid');
    const [ahEl, ah] = num('Amp-hours', 100, () => run(), 'Ah');
    const [vEl, v] = num('Voltage', 12, () => run(), 'V');
    const [sunEl, sun] = num('Peak sun hours', D.sunHours ?? 4, () => run(), 'h/day');
    const [shareEl, share] = num('Refill per day', 100, () => run(), '% of capacity');
    const [runEl, running] = num('Running at once', D.loadW || 500, () => run(), 'W');
    const [surgeEl, surge] = num('Biggest start-up surge', 1200, () => run(), 'W');
    const [dvEl, dv] = num('System voltage', 12, () => run(), 'V');
    const [ampsEl, amps] = num('Current', 20, () => run(), 'A');
    const [lenEl, len] = num('Length, one way', imp ? 15 : 5, () => run(), imp ? 'ft' : 'm');
    const [awgEl, awg] = select('Wire', C.AWG.map((g) => [g, `${g} AWG (${fmt(C.awgToMm2(g), 1)} mm²)`]), '10', () => run());
    const [box, run] = live(() => {
      const rt = safe(() => C.runtime({ wh: Number(wh()), load_w: Number(load()), usable_pct: Number(usable()) }));
      const e1 = safe(() => C.energy({ volts: Number(v()), ah: Number(ah()) }));
      const sol = safe(() => C.solarSizing({ capacity_wh: Number(wh()), sun_hours: Number(sun()), share_pct: Number(share()) }));
      const inv = safe(() => C.inverterSize({ running_w: Number(running()), surge_w: Number(surge()) }));
      const vd = safe(() => C.voltageDrop({ volts: Number(dv()), amps: Number(amps()), length_m: Number(len()) * (imp ? C.M_PER_FT : 1), awg: awg() }));
      return [
        h('h3', null, 'Battery runtime'), err(rt.e), rt.v && grid(out('Hours', fmt(rt.v.hours, 1), true), out('Days (24 h)', fmt(rt.v.days_at_24h, 1), true)),
        e1.v && grid(out(`${ah()} Ah at ${v()} V`, `${fmt(e1.v.wh, 0)} Wh`)),
        h('h3', null, 'Solar panels to refill it'), err(sol.e), sol.v && grid(out('Panels needed', `${sol.v.panel_w} W`, true), out('Each 100 W panel gives', `≈ ${sol.v.per_100w_panel_wh} Wh/day`)),
        h('h3', null, 'Inverter size'), err(inv.e), inv.v && grid(out('Continuous rating', `≥ ${inv.v.continuous_w} W`), out('Surge rating', `≥ ${inv.v.peak_w} W`)),
        h('h3', null, 'DC wire size (voltage drop)'), err(vd.e), vd.v && [grid(out('Voltage drop', h('span', { class: vd.v.drop_pct > 3 ? 'ft-bad' : 'ft-good' }, `${fmt(vd.v.drop_v, 2)} V (${fmt(vd.v.drop_pct, 1)} %)`)),
          out('At the load', `${fmt(vd.v.volts_at_load, 2)} V`), out('Lost as heat', `${fmt(vd.v.loss_w, 1)} W`),
          out('Thinnest wire for ≤3 %', vd.v.recommended_awg ? `${vd.v.recommended_awg} AWG (${vd.v.recommended_mm2} mm²)` : 'none')), h('p', { class: 'tiny muted' }, vd.v.note)],
      ];
    });
    return [card('Power', h('div', { class: 'tiny muted' }, 'Battery, solar and inverter'), grid(whEl, loadEl, useEl, ahEl, vEl, sunEl, shareEl, runEl, surgeEl),
      h('div', { class: 'tiny muted' }, 'DC wiring'), grid(dvEl, ampsEl, lenEl, awgEl), box), run];
  }

  function ration() {
    if (!needs || !needs.household || !needs.household.members) return [card('Rationing', h('p', { class: 'small muted' }, 'No household in the plan when this copy was saved.')), () => {}];
    const id = `ft${++uid}`;
    const range = h('input', { id, type: 'range', min: 50, max: 100, step: 5, value: '75', oninput: () => run() });
    const label = h('label', { for: id });
    const [box, run] = live(() => {
      const pct = Number(range.value);
      const res = C.ration({ have_kcal: needs.food.haveKcal, kcal_per_day: needs.food.perDayKcal, ration_pct: pct, have_water_l: needs.water.haveL, water_l_per_day: needs.water.perDayL, people: needs.household.people || 1 });
      label.textContent = `Eat ${pct} % of normal (${fmt(res.kcal_per_day, 0)} kcal/day for the household, ≈ ${fmt(res.kcal_per_day / Math.max(1, needs.household.people + needs.household.pets * 0.3), 0)} per person)`;
      return [grid(out('Food lasts', `${fmt(res.food_days, 1)} days`, true), out('Extra days', `+${fmt(res.extra_food_days, 1)}`, true), out('Water lasts', `${fmt(res.water_days, 1)} days`, true)),
        res.warnings.map((w) => h('p', { class: 'small' }, `⚠️ ${w}`))];
    });
    return [card('If you ration food', h('div', { class: 'ft-field' }, label, range), box,
      h('p', { class: 'small muted' }, `From ${fmt(needs.food.haveKcal, 0)} kcal of food and ${imp ? `${fmt(needs.water.haveL / C.L_PER_GAL, 0)} gal` : `${fmt(needs.water.haveL, 0)} L`} of water in Supplies when this copy was saved.`),
      h('p', { class: 'small muted' }, 'Water is not rationed here: drink what you need. Children, pregnant or nursing women, the sick and anyone working hard should not have food cut.'),
      list(['Eat perishables first (fridge, then freezer), then pantry.', 'Cut activity rather than calories when you can: rest in the heat of the day.', 'Salty food makes you thirsty: if water is short, eat less of it.', 'Keep a written log of what you eat and drink each day.'])), run];
  }

  const PRESETS = [['GMRS 462.6', 462.6], ['2 m 146.52', 146.52], ['70 cm 446.0', 446], ['MURS 151.9', 151.88], ['NOAA 162.475 (rx)', 162.475], ['CB 27.185', 27.185], ['10 m 28.4', 28.4], ['20 m 14.2', 14.2], ['40 m 7.2', 7.2], ['FM radio 98 (rx)', 98]];
  function antenna() {
    const [mhzEl, mhz] = num('Frequency', 146.52, () => run(), 'MHz', 'Use the middle of the band or the channel you use most');
    const mhzIn = mhzEl.querySelector('input');
    const [typeEl, type] = select('Antenna', Object.entries(C.ANTENNA_TYPES), 'dipole', () => run());
    const [kEl, k] = num('End-effect factor (k)', 0.95, () => run(), null, '0.95 for thin wire, 0.96–0.97 for tubing');
    const [vfEl, vf] = num('J-pole stub velocity factor', 0.95, () => run(), null, '0.95 copper pipe · 0.82 for 300 Ω twin-lead · 0.91 window line');
    const [unitEl, unitV] = select('Units', [['m', 'Metric'], ['ft', 'Feet & inches']], imp ? 'ft' : 'm', () => run());
    const chips = h('div', { class: 'ft-chips' }, PRESETS.map(([l, f]) => h('button', { type: 'button', class: 'ft-chip', onclick: () => { mhzIn.value = String(f); run(); } }, l)));
    const [box, run] = live(() => {
      const metric = unitV() === 'm';
      const a = safe(() => C.antenna({ mhz: Number(mhz()), type: type(), k: Number(k()), vf: Number(vf()) }));
      if (!a.v) return err(a.e);
      const len = (p) => (metric ? (p.m >= 1 ? `${fmt(p.m, 3)} m` : `${fmt(p.cm, 1)} cm`) : p.ft >= 2 ? `${Math.floor(p.ft)} ft ${fmt((p.ft % 1) * 12, 1)} in (${fmt(p.in, 1)} in)` : `${fmt(p.in, 2)} in`);
      return [
        h('h3', null, `${a.v.label} · λ = ${metric ? `${fmt(a.v.wavelength_m, 3)} m` : `${fmt(a.v.wavelength_m / C.M_PER_FT, 2)} ft`}`),
        h('table', null, h('tbody', null, a.v.parts.map((p) => h('tr', null, h('td', null, h('b', null, p.name), p.note ? h('div', { class: 'tiny muted' }, p.note) : null), h('td', { class: 'ft-num' }, len(p)))))),
        h('p', { class: 'small strong' }, `Cut each piece about ${a.v.trim_margin_pct} % longer than shown, then trim while measuring SWR.`),
        a.v.notes.map((x) => h('p', { class: 'small muted' }, x)),
        h('h3', null, 'How to build it'), list(a.v.steps, true),
        h('h3', null, '⚠️ Safety and licensing'), list(a.v.safety),
      ];
    });
    return [card('Antenna builder', grid(mhzEl, typeEl), chips, grid(kEl, vfEl, unitEl), box), run];
  }

  function coords() {
    const [modeEl, mode] = select('Enter as', [['latlon', 'Latitude / longitude'], ['mgrs', 'MGRS / USNG'], ['utm', 'UTM']], 'latlon', () => { show(); run(); });
    const [llEl, ll, llIn] = text('Latitude, longitude', D.home ? `${D.home.lat}, ${D.home.lon}` : '', () => run(), '45.5017, -73.5673 or 45°30′N 73°34′W');
    const [mgEl, mg] = text('MGRS / USNG', '', () => run(), '18T XR 11541 39852');
    const [zEl, z] = num('Zone', '', () => run());
    const [hemEl, hem] = select('Hemisphere', [['N', 'N'], ['S', 'S']], 'N', () => run());
    const [eEl, e] = num('Easting', '', () => run(), 'm');
    const [nEl, n] = num('Northing', '', () => run(), 'm');
    const utmBox = grid(zEl, hemEl, eEl, nEl);
    const show = () => { llEl.hidden = mode() !== 'latlon'; mgEl.hidden = mode() !== 'mgrs'; utmBox.hidden = mode() !== 'utm'; };
    show();
    const here = gps((g) => { llIn.value = `${g.lat.toFixed(6)}, ${g.lon.toFixed(6)}`; modeSel.value = 'latlon'; show(); run(); });
    const modeSel = modeEl.querySelector('select');
    const dms = (v, p, q) => { const a = Math.abs(v); const d = Math.floor(a); const mm = (a - d) * 60; return `${d}° ${Math.floor(mm)}′ ${fmt((mm % 1) * 60, 1)}″ ${v >= 0 ? p : q}`; };
    const targets = [...(D.home ? [{ name: 'Home', lat: D.home.lat, lon: D.home.lon }] : []), ...(D.points || []).filter((x) => x.lat != null), ...(D.waypoints || [])];
    const [box, run] = live(() => {
      const m = mode();
      const pos = m === 'latlon' ? safe(() => C.parseLatLon(ll())) : m === 'mgrs' ? safe(() => C.fromMgrs({ mgrs: mg() })) : safe(() => C.fromUtm({ zone: Number(z()), hemisphere: hem(), easting: Number(e()), northing: Number(n()) }));
      const typed = m === 'latlon' ? ll() : m === 'mgrs' ? mg() : z();
      const p = pos.v;
      if (!p) return typed ? err(pos.e) : null;
      const u = safe(() => C.toUtm(p)).v;
      const mg2 = safe(() => C.toMgrs(p)).v;
      return [
        grid(out('Decimal degrees', `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`), out('Degrees, minutes, seconds', `${dms(p.lat, 'N', 'S')} ${dms(p.lon, 'E', 'W')}`),
          out('MGRS', mg2 ? mg2.mgrs : '—'), out('UTM (WGS 84)', u ? `${u.zone}${u.band} ${u.easting} E ${u.northing} N` : '—')),
        targets.length ? [h('h3', null, 'Distance and bearing from here'), h('table', null, h('tbody', null, targets.map((t) => {
          const d = C.distanceBearing({ lat1: p.lat, lon1: p.lon, lat2: t.lat, lon2: t.lon });
          return h('tr', null, h('td', null, t.name), h('td', { class: 'ft-num' }, imp ? `${fmt(d.miles, 2)} mi` : `${fmt(d.km, 2)} km`),
            h('td', { class: 'ft-num' }, `${d.bearing_true}° true${D.declination != null ? ` · ${C.magneticBearing({ bearing: d.bearing_true, declination: D.declination }).result}° mag` : ''}`));
        }))), h('p', { class: 'tiny muted' }, 'Straight-line distances; roads are usually 20–40 % longer.')] : null,
      ];
    });
    const [declEl, decl] = num('Declination', D.declination ?? '', () => run2(), '° (W = −)');
    const [brgEl, brg] = num('True bearing (from the map)', 90, () => run2(), '°');
    const [box2, run2] = live(() => {
      if (decl() === '') return null;
      const mb = safe(() => C.magneticBearing({ bearing: Number(brg()), declination: Number(decl()), from: 'true' }));
      return mb.v ? out('Set your compass to', `${mb.v.result}° magnetic`, true) : err(mb.e);
    });
    return [[card('Coordinates', grid(modeEl), here, llEl, mgEl, utmBox, box),
      card('Compass and map bearings', h('p', { class: 'small muted' }, 'Maps use true north; a compass points to magnetic north. Your declination is printed on topographic maps. East is positive, west negative.'), grid(declEl, brgEl), box2)], () => { run(); run2(); }];
  }

  function sun() {
    let here = D.home ? { lat: D.home.lat, lon: D.home.lon } : null;
    const id = `ft${++uid}`;
    const today = new Date(); const pad = (x) => String(x).padStart(2, '0');
    const dateIn = h('input', { id, type: 'date', value: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`, oninput: () => run() });
    const where = h('span', { class: 'small muted' });
    const btn = gps((g) => { here = g; run(); }, '📍 Here');
    const t = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—');
    const [box, run] = live(() => {
      const date = dateIn.value || `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
      where.textContent = here ? `${here.lat.toFixed(3)}, ${here.lon.toFixed(3)}` : 'No location: use “Here”.';
      const moon = C.moonPhase({ date });
      const s = here ? safe(() => C.sunTimes({ ...here, date })).v : null;
      const week = here ? Array.from({ length: 7 }, (_, i) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + i); const ds = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; return { d, s: C.sunTimes({ ...here, date: ds }), m: C.moonPhase({ date: ds }) }; }) : [];
      return [
        s && grid(out('First light (civil dawn)', t(s.civil_dawn)), out('Sunrise', t(s.sunrise), true), out('Solar noon', t(s.solar_noon)), out('Sunset', t(s.sunset), true), out('Last light (civil dusk)', t(s.civil_dusk)),
          out('Daylight', s.polar ? (s.polar === 'up' ? 'Sun up all day' : 'Sun down all day') : `${Math.floor(s.daylight_hours)} h ${Math.round((s.daylight_hours % 1) * 60)} min`)),
        week.length ? h('table', null, h('thead', null, h('tr', null, h('th', null, 'Day'), h('th', null, 'Sunrise'), h('th', null, 'Sunset'), h('th', null, 'Moon'))),
          h('tbody', null, week.map((w) => h('tr', null, h('td', null, w.d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })), h('td', null, t(w.s.sunrise)), h('td', null, t(w.s.sunset)), h('td', null, `${w.m.illumination_pct} %`))))) : null,
        h('h3', null, 'Moon'), grid(out(moon.phase, `${moon.illumination_pct} % lit · day ${moon.age_days} of 29.5`), out('Next full moon', `in ${fmt(moon.days_to_full, 1)} days`), out('Next new moon', `in ${fmt(moon.days_to_new, 1)} days`)),
        h('p', { class: 'tiny muted' }, "Times are for flat ground in this device's time zone, accurate to a minute or two. A full moon gives enough light to move without a torch in the open; a new moon is darkest."),
      ];
    });
    return [card('Sun & moon', h('div', { class: 'ft-row' }, dateIn, where, btn), box), run];
  }

  function weather() {
    const [tEl, tv] = num('Air temperature', imp ? 95 : 35, () => run(), imp ? '°F' : '°C');
    const [rhEl, rh] = num('Relative humidity', 60, () => run(), '%');
    const [tcEl, tc] = num('Air temperature', imp ? 5 : -15, () => run(), imp ? '°F' : '°C');
    const [wEl, w] = num('Wind speed', imp ? 20 : 30, () => run(), imp ? 'mph' : 'km/h');
    const toC = (v) => (imp ? ((Number(v) - 32) * 5) / 9 : Number(v));
    const [box1, run1] = live(() => {
      const hi = safe(() => C.heatIndex({ temp_c: toC(tv()), humidity: Number(rh()) })).v;
      return hi && [out('Feels like', imp ? `${fmt(hi.heat_index_f, 0)} °F` : `${fmt(hi.heat_index_c, 0)} °C`, true), h('p', { class: 'small' }, h('b', null, `${hi.level[0].toUpperCase()}${hi.level.slice(1)}. `), hi.advice)];
    });
    const [box2, run2] = live(() => {
      const wc = safe(() => C.windChill({ temp_c: toC(tc()), wind_kmh: Number(w()) * (imp ? 1.609344 : 1) })).v;
      return wc && [out('Feels like', imp ? `${fmt(wc.wind_chill_f, 0)} °F` : `${fmt(wc.wind_chill_c, 0)} °C`, true), h('p', { class: 'small' }, wc.advice)];
    });
    const run = () => { run1(); run2(); };
    return [[card('Heat index (feels like)', grid(tEl, rhEl), box1, h('p', { class: 'tiny muted' }, 'In full sun it can feel up to 8 °C (15 °F) hotter.')), card('Wind chill', grid(tcEl, wEl), box2)], run];
  }

  function rain() {
    const [aEl, area] = num('Roof area (footprint, not slope)', imp ? 1000 : 100, () => run(), imp ? 'ft²' : 'm²');
    const [rEl, rainV] = num('Rainfall', imp ? 1 : 25, () => run(), imp ? 'in' : 'mm');
    const [eEl, eff] = select('Roof', [['0.9', 'Metal (0.9)'], ['0.8', 'Tile / asphalt shingle (0.8)'], ['0.6', 'Gravel / flat (0.6)']], '0.8', () => run());
    const perDay = needs && needs.water && needs.water.perDayL;
    const [box, run] = live(() => {
      const res = safe(() => C.rainwater({ area_m2: Number(area()) * (imp ? C.M_PER_FT ** 2 : 1), rain_mm: Number(rainV()) * (imp ? 25.4 : 1), efficiency: Number(eff()) }));
      return [err(res.e), res.v && [grid(out('Collected', imp ? `${fmt(res.v.gallons, 0)} gal` : `${fmt(res.v.liters, 0)} L`, true), perDay ? out('Household days of water', fmt(res.v.liters / perDay, 1), true) : null), h('p', { class: 'small muted' }, res.v.note)]];
    });
    return [card('Rain you could collect', grid(aEl, rEl, eEl), box, h('p', { class: 'small muted' }, 'Use food-grade barrels with a screen and lid; keep them out of sunlight to slow algae.')), run];
  }

  function range() {
    const vehicles = D.vehicles || [];
    const points = D.points || [];
    const rng = (v) => safe(() => C.vehicleRange({ tank_l: v.tank_l || 0, fuel_pct: v.fuel_pct ?? 100, l_per_100km: v.l_per_100km || 0, extra_l: v.extra_l || 0 })).v;
    const dist = (p) => {
      if (p.distance_km != null) return { km: p.distance_km, est: false };
      if (p.lat != null && D.home) return { km: C.distanceBearing({ lat1: D.home.lat, lon1: D.home.lon, lat2: p.lat, lon2: p.lon }).km * 1.3, est: true };
      return null;
    };
    if (!vehicles.length) return [card('Bug-out range', h('p', { class: 'small muted' }, 'No vehicles in the plan when this copy was saved.')), () => {}];
    const [fuelEl, fuel] = num('Fuel in the tank now', 100, () => run(), '%', 'Applies to every vehicle below; leave at 100 for the usual level saved in the plan.');
    const [box, run] = live(() => {
      const f = Number(fuel());
      const vs = vehicles.map((v) => ({ ...v, r: rng(f === 100 || !Number.isFinite(f) ? v : { ...v, fuel_pct: f }) }));
      return [
        h('table', null, h('tbody', null, vs.map((v) => h('tr', null, h('td', null, `${v.fuel === 'electric' ? '🔌' : '🚙'} ${v.name}`, h('div', { class: 'tiny muted' }, `${v.tank_l || '?'} ${v.fuel === 'electric' ? 'kWh' : 'L'} · ${v.l_per_100km || '?'} /100 km${v.extra_l ? ` · +${v.extra_l} L in cans` : ''}`)),
          h('td', { class: 'ft-num' }, h('b', null, v.r ? km(v.r.km) : '—'), h('div', { class: 'tiny muted' }, 'range, 10 % reserve')))))),
        points.length ? [h('h3', null, 'Can you reach your meeting points?'), h('table', null, h('thead', null, h('tr', null, h('th', null, 'Meeting point'), h('th', null, 'Distance'), vs.map((v) => h('th', null, v.name)))),
          h('tbody', null, points.map((p) => { const d = dist(p); return h('tr', null, h('td', null, p.name), h('td', { class: 'ft-num' }, d ? `${d.est ? '≈ ' : ''}${km(d.km)}` : '—'),
            vs.map((v) => h('td', null, !v.r || !d ? '—' : v.r.km >= d.km ? h('span', { class: 'ft-good' }, v.r.km >= d.km * 2 ? 'there and back' : 'one way') : h('span', { class: 'ft-bad' }, `short ${km(d.km - v.r.km)}`)))); })))] : null,
        h('p', { class: 'tiny muted' }, '≈ = estimated from coordinates as the straight line × 1.3. Evacuation traffic, detours and idling can double fuel use.'),
      ];
    });
    return [card('Bug-out range', grid(fuelEl), box), run];
  }

  // ---------------------------------------------------------------- tabs
  const TOOLS = [['water', '💧 Water', water], ['convert', '↔️ Converter', convert], ['power', '⚡ Power', power], ['ration', '🍲 Rationing', ration], ['antenna', '📡 Antenna', antenna],
    ['coords', '🧭 Coordinates', coords], ['sun', '☀️ Sun & moon', sun], ['weather', '🌡️ Heat & cold', weather], ['rain', '🌧️ Rainwater', rain], ['range', '🚙 Bug-out range', range]];
  const built = {};
  const view = h('div');
  const tabs = h('div', { class: 'ft-chips', role: 'tablist' });
  const open = (k) => {
    if (!built[k]) { const [el, run] = TOOLS.find((t) => t[0] === k)[2](); built[k] = h('div', null, el); run(); }
    view.replaceChildren(built[k]);
    for (const b of tabs.children) b.classList.toggle('on', b.dataset.k === k);
  };
  for (const [k, label] of TOOLS) tabs.append(h('button', { type: 'button', class: 'ft-chip', 'data-k': k, onclick: () => open(k) }, label));
  root.replaceChildren(tabs, view);
  open('water');
})();

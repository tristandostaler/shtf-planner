// Finds a route along the roads drawn in a map picture, for the route planner on the Maps page. No road data is
// used: road-coloured pixels are cheap to travel, everything else is expensive, and the cheapest way wins.
// The Android app has the same algorithm in PictureRouter.kt: keep the two alike.

/** What a pixel is. Everything from MOTORWAY to MINOR is road; GAP is a road hidden by lettering or a road number. */
export const KIND = { OTHER: 0, MOTORWAY: 1, TRUNK: 2, PRIMARY: 3, SECONDARY: 4, MINOR: 5, PATH: 6, GAP: 7, WATER: 8 };
const { OTHER, MOTORWAY, TRUNK, PRIMARY, SECONDARY, MINOR, PATH, GAP, WATER } = KIND;

/** Fill colours of OpenStreetMap's main roads. Smaller roads are white. */
const FILL = [[MOTORWAY, 232, 146, 162], [TRUNK, 249, 178, 156], [PRIMARY, 252, 214, 164], [SECONDARY, 247, 250, 191]];
/** Fill colours of OpenStreetMap's road-number boxes. */
const SHIELD = [[246, 228, 207], [241, 242, 214], [246, 208, 214], [248, 219, 209]];

/** Cost of one pixel by kind, in the order of KIND. Bigger roads are cheaper, so they are preferred. */
const COST = {
  drive: [30, 0.5, 0.55, 0.65, 0.75, 1, 30, 1.6, 60],
  walk: [12, 12, 3, 1.2, 1, 1, 0.9, 1.6, 60],
};
/** Above this a pixel is not on anything recognised as a road (or path, when walking). */
const OFF_ROAD = 2.6;
/** Pixels at the edge of a road cost a little more, so the route keeps to the middle. */
const EDGE = 1.35;

const near = (px, p, c, tol) => Math.abs(px[p] - c[0]) + Math.abs(px[p + 1] - c[1]) + Math.abs(px[p + 2] - c[2]) <= tol;
const isRoad = (k) => k >= MOTORWAY && k <= MINOR;

/** Grows the marked pixels by r in every direction. */
function grow(src, w, h, r) {
  const a = new Uint8Array(src.length), out = new Uint8Array(src.length);
  const line = (from, to, start, step, n) => {
    for (let k = 0, i = start, last = -Infinity; k < n; k++, i += step) { if (from[i]) last = k; if (k - last <= r) to[i] = 1; }
    for (let k = n - 1, i = start + step * (n - 1), last = Infinity; k >= 0; k--, i -= step) { if (from[i]) last = k; if (last - k <= r) to[i] = 1; }
  };
  for (let y = 0; y < h; y++) line(src, a, y * w, 1, w);
  for (let x = 0; x < w; x++) line(a, out, x, w, h);
  return out;
}
/** Closes holes and breaks up to 2r wide in the marked pixels. */
function close(src, w, h, r) {
  const flip = (a) => { for (let i = 0; i < a.length; i++) a[i] = a[i] ? 0 : 1; return a; };
  return flip(grow(flip(grow(src, w, h, r)), w, h, r));
}

/** Marks road-number boxes as GAP: they cover the road they stand on. */
function markShields(px, kind, w, h) {
  const seen = new Uint8Array(kind.length);
  const is = (i) => SHIELD.some((c) => near(px, i * 4, c, 9));
  for (let s = 0; s < kind.length; s++) {
    if (seen[s] || !is(s)) continue;
    const todo = [s];
    seen[s] = 1;
    let x0 = w, x1 = 0, y0 = h, y1 = 0, n = 0;
    const visit = (j) => { if (!seen[j] && is(j)) { seen[j] = 1; todo.push(j); } };
    while (todo.length) {
      const i = todo.pop(), x = i % w, y = (i / w) | 0;
      n++;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w);
      if (y < h - 1) visit(i + w);
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw < 10 || bw > 70 || bh < 10 || bh > 40 || n < bw * bh * 0.45) continue;
    for (let y = Math.max(0, y0 - 3); y <= Math.min(h - 1, y1 + 3); y++) {
      for (let x = Math.max(0, x0 - 3); x <= Math.min(w - 1, x1 + 3); x++) if (!isRoad(kind[y * w + x])) kind[y * w + x] = GAP;
    }
  }
}

/** Drops bits of road colour too small to be a road: letter halos, icons, white buildings. */
function dropSpecks(kind, w, h, min) {
  const seen = new Uint8Array(kind.length), todo = new Int32Array(kind.length);
  const road = (k) => isRoad(k) || k === GAP;
  for (let s = 0; s < kind.length; s++) {
    if (seen[s] || !road(kind[s])) continue;
    let head = 0, tail = 0, count = 0;
    todo[tail++] = s;
    seen[s] = 1;
    while (head < tail) {
      const i = todo[head++], x = i % w, y = (i / w) | 0;
      if (kind[i] !== GAP) count++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (!seen[j] && road(kind[j])) { seen[j] = 1; todo[tail++] = j; }
      }
    }
    if (count < min) for (let i = 0; i < tail; i++) kind[todo[i]] = OTHER;
  }
}

/**
 * Works out what each pixel of a picture is. `px` is RGBA. `colors` are the road colours the user showed on this
 * map ([[r, g, b], …]); without them OpenStreetMap's colours are looked for. `known` says the picture is
 * OpenStreetMap's own style; for other maps a "road" colour covering much of the picture is its background.
 */
export function analyse(px, w, h, { colors = [], known = false } = {}) {
  const n = w * h, kind = new Uint8Array(n), text = new Uint8Array(n), taught = colors.length > 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = px[p], g = px[p + 1], b = px[p + 2], hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    if (taught) {
      if (colors.some((c) => near(px, p, c, 36))) { kind[i] = MINOR; continue; }
    } else {
      if (lo >= 253) { kind[i] = MINOR; continue; }
      const f = FILL.find((c) => Math.abs(r - c[1]) + Math.abs(g - c[2]) + Math.abs(b - c[3]) <= 14);
      if (f) { kind[i] = f[0]; continue; }
      if (r > 215 && g > 100 && g < 175 && b > 90 && b < 165 && r - g > 70 && Math.abs(g - b) < 25) { kind[i] = PATH; continue; } // the dots of a footpath
      if (Math.abs(r - 170) < 14 && Math.abs(g - 211) < 14 && Math.abs(b - 223) < 14) { kind[i] = WATER; continue; }
    }
    if (hi < 150 && hi - lo < 45) text[i] = 1; // lettering
  }
  if (!taught) {
    // Thin roads are blurred, so not pure white. Take near-white too, away from lettering, whose halo looks the same.
    const byText = grow(text, w, h, 3);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      if (kind[i] || byText[i]) continue;
      const lo = Math.min(px[p], px[p + 1], px[p + 2]);
      if (lo >= 244 && Math.max(px[p], px[p + 1], px[p + 2]) - lo < 9) kind[i] = MINOR;
    }
    if (!known) {
      const count = new Array(9).fill(0);
      for (let i = 0; i < n; i++) count[kind[i]]++;
      for (let i = 0; i < n; i++) if (isRoad(kind[i]) && count[kind[i]] > n * 0.3) kind[i] = OTHER;
    }
  }
  // Lettering drawn over a road hides it: fill it in where the road goes on around it.
  const closed = close(kind.map((k) => (isRoad(k) ? 1 : 0)), w, h, 6), byText = grow(text, w, h, 2);
  for (let i = 0; i < n; i++) if (closed[i] && byText[i] && !isRoad(kind[i])) kind[i] = GAP;
  if (!taught) {
    markShields(px, kind, w, h);
    const path = close(kind.map((k) => (k === PATH ? 1 : 0)), w, h, 3); // join the dots
    for (let i = 0; i < n; i++) if (path[i] && kind[i] === OTHER) kind[i] = PATH;
  }
  dropSpecks(kind, w, h, 120);
  let roads = 0;
  for (let i = 0; i < n; i++) if (isRoad(kind[i])) roads++;
  return { kind, w, h, roads };
}

/** The closest road pixel within `max`, so a tap beside a road starts on it. */
export function snap(map, mode, x, y, max = 40) {
  const { kind, w, h } = map, cost = COST[mode];
  let best = null, bd = max * max + 1;
  for (let ny = Math.max(0, Math.round(y) - max); ny <= Math.min(h - 1, Math.round(y) + max); ny++) {
    for (let nx = Math.max(0, Math.round(x) - max); nx <= Math.min(w - 1, Math.round(x) + max); nx++) {
      const d = (nx - x) ** 2 + (ny - y) ** 2;
      if (d < bd && cost[kind[ny * w + nx]] < OFF_ROAD) { bd = d; best = { x: nx, y: ny }; }
    }
  }
  return best;
}

const DX = [-1, 0, 1, -1, 1, -1, 0, 1], DY = [-1, -1, -1, 0, 0, 1, 1, 1];

/** The cheapest way from pixel a to pixel b (A*), as every pixel on it. */
function cheapest(map, mode, a, b) {
  const { kind, w, h } = map, cost = COST[mode], least = Math.min(...cost);
  const price = (i, x, y) => {
    const k = kind[i];
    if (isRoad(k) && x > 0 && y > 0 && x < w - 1 && y < h - 1 && (!kind[i - 1] || !kind[i + 1] || !kind[i - w] || !kind[i + w])) return cost[k] * EDGE;
    return cost[k];
  };
  const best = new Float32Array(w * h).fill(Infinity), from = new Uint8Array(w * h); // from: 0 = not reached, 1–8 = direction, 9 = start; +16 = done
  let node = new Int32Array(1 << 16), key = new Float32Array(1 << 16), size = 0;
  const push = (i, f) => {
    if (size === node.length) {
      const n2 = new Int32Array(size * 2), k2 = new Float32Array(size * 2);
      n2.set(node); k2.set(key);
      node = n2; key = k2;
    }
    let k = size++;
    while (k) { const p = (k - 1) >> 1; if (key[p] <= f) break; node[k] = node[p]; key[k] = key[p]; k = p; }
    node[k] = i; key[k] = f;
  };
  const pop = () => {
    const top = node[0], i = node[--size], f = key[size];
    let k = 0;
    for (;;) {
      let c = 2 * k + 1;
      if (c >= size) break;
      if (c + 1 < size && key[c + 1] < key[c]) c++;
      if (key[c] >= f) break;
      node[k] = node[c]; key[k] = key[c];
      k = c;
    }
    node[k] = i; key[k] = f;
    return top;
  };
  const left = (x, y) => { const dx = Math.abs(x - b.x), dy = Math.abs(y - b.y); return least * (Math.max(dx, dy) + 0.4142 * Math.min(dx, dy)); };
  const start = a.y * w + a.x, end = b.y * w + b.x;
  best[start] = 0; from[start] = 9;
  push(start, left(a.x, a.y));
  while (size) {
    const i = pop();
    if (from[i] & 16) continue;
    from[i] |= 16;
    if (i === end) break;
    const x = i % w, y = (i / w) | 0, here = price(i, x, y);
    for (let d = 0; d < 8; d++) {
      const nx = x + DX[d], ny = y + DY[d];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (from[j] & 16) continue;
      const v = best[i] + ((DX[d] && DY[d] ? 1.4142 : 1) * (here + price(j, nx, ny))) / 2;
      if (v < best[j]) { best[j] = v; from[j] = d + 1; push(j, v + left(nx, ny)); }
    }
  }
  const out = [];
  for (let x = b.x, y = b.y; ;) {
    out.push({ x, y });
    const d = (from[y * w + x] & 15) - 1;
    if (d === 8) break;
    x -= DX[d]; y -= DY[d];
  }
  return out.reverse();
}

/** Straightens the staircase of pixels (Douglas–Peucker). */
export function simplify(p, tol = 1.5) {
  if (p.length < 3) return p;
  const keep = new Uint8Array(p.length), todo = [[0, p.length - 1]];
  keep[0] = keep[p.length - 1] = 1;
  while (todo.length) {
    const [a, b] = todo.pop(), A = p[a], dx = p[b].x - A.x, dy = p[b].y - A.y, len = Math.hypot(dx, dy);
    let most = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const ex = p[i].x - A.x, ey = p[i].y - A.y, d = len ? Math.abs(ex * dy - ey * dx) / len : Math.hypot(ex, ey);
      if (d > most) { most = d; at = i; }
    }
    if (most > tol) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  return p.filter((_, i) => keep[i]);
}

/**
 * The route between two pixels: `path` to draw, and `off`, the stretches of it that are not on anything recognised
 * as a road, for the user to check. Both ends are joined to the closest road.
 */
export function routeBetween(map, mode, a, b) {
  const inside = (p) => ({ x: Math.max(0, Math.min(map.w - 1, Math.round(p.x))), y: Math.max(0, Math.min(map.h - 1, Math.round(p.y))) });
  const A = snap(map, mode, a.x, a.y) || inside(a), B = snap(map, mode, b.x, b.y) || inside(b);
  const raw = cheapest(map, mode, A, B), off = [];
  let run = [];
  const end = () => { if (run.length > 12) off.push(simplify(run)); run = []; };
  for (const p of raw) if (COST[mode][map.kind[p.y * map.w + p.x]] > OFF_ROAD) run.push(p); else end();
  end();
  const path = simplify(raw);
  if (Math.hypot(A.x - a.x, A.y - a.y) > 1) path.unshift(a);
  if (Math.hypot(B.x - b.x, B.y - b.y) > 1) path.push(b);
  return { path, off };
}

/**
 * The road colour under a tap, for maps with their own style: of the colours right there, the one that is
 * rarest around it (the land around a road is common, the road is not).
 */
export function roadColorAt(px, w, h, x, y) {
  const count = (r) => {
    const m = new Map();
    for (let ny = Math.max(0, y - r); ny <= Math.min(h - 1, y + r); ny++) for (let nx = Math.max(0, x - r); nx <= Math.min(w - 1, x + r); nx++) {
      const p = (ny * w + nx) * 4, k = ((px[p] >> 4) << 8) | ((px[p + 1] >> 4) << 4) | (px[p + 2] >> 4);
      const e = m.get(k) || [0, 0, 0, 0];
      e[0]++; e[1] += px[p]; e[2] += px[p + 1]; e[3] += px[p + 2];
      m.set(k, e);
    }
    return m;
  };
  x = Math.round(x); y = Math.round(y);
  const here = count(3), around = count(24);
  let best = null, top = 0;
  for (const [k, e] of here) {
    const score = e[0] / Math.sqrt(around.get(k)[0]);
    if (e[0] >= 5 && score > top) { top = score; best = [e[1], e[2], e[3]].map((v) => Math.round(v / e[0])); }
  }
  return best;
}

// ---------------------------------------------------------------- which part of a tile map to read

const mercX = (lon) => (lon + 180) / 360;
const mercY = (lat) => { const r = (Math.max(-85.05112878, Math.min(85.05112878, lat)) * Math.PI) / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2; };

/** Most tiles read for one leg: enough for about 20 km, and small enough for a phone's memory. */
export const LEG_TILES = 100;
/** The zooms roads can be followed at: closer adds nothing, and further out small roads are not drawn. */
const BEST_ZOOM = 16, LEAST_ZOOM = 13;

/** The blocks of tiles that cover a leg with room around it, closest zoom first. Empty when it is too long. */
export function legTiles(a, b, minzoom = 0, maxzoom = 19) {
  const out = [];
  const x0 = Math.min(mercX(a.lon), mercX(b.lon)), x1 = Math.max(mercX(a.lon), mercX(b.lon));
  const y0 = Math.min(mercY(a.lat), mercY(b.lat)), y1 = Math.max(mercY(a.lat), mercY(b.lat));
  for (let z = Math.min(BEST_ZOOM, maxzoom); z >= Math.max(minzoom, Math.min(LEAST_ZOOM, maxzoom)); z--) {
    const n = 2 ** z, room = Math.max(1, Math.max(x1 - x0, y1 - y0) * n * 0.25);
    const x = Math.max(0, Math.floor(x0 * n - room)), y = Math.max(0, Math.floor(y0 * n - room));
    const cols = Math.min(n - 1, Math.floor(x1 * n + room)) - x + 1, rows = Math.min(n - 1, Math.floor(y1 * n + room)) - y + 1;
    if (cols * rows <= LEG_TILES) out.push({ z, x, y, cols, rows });
  }
  return out;
}
/** Between a position and a pixel of such a block of tiles. */
export const tilePixel = (t, p) => ({ x: (mercX(p.lon) * 2 ** t.z - t.x) * 256, y: (mercY(p.lat) * 2 ** t.z - t.y) * 256 });
export const tilePosition = (t, p) => {
  const n = 2 ** t.z;
  return { lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * (t.y + p.y / 256)) / n))) * 180) / Math.PI, lon: ((t.x + p.x / 256) / n) * 360 - 180 };
};

// ---------------------------------------------------------------- the route itself

/** Metres along a line of positions. */
export function lineLength(line) {
  let m = 0;
  const r = Math.PI / 180;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    const k = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
    m += 12742017.6 * Math.asin(Math.min(1, Math.sqrt(k)));
  }
  return m;
}

/** A line of positions as text (Google's encoded polyline format, 5 decimals: about a metre). */
export function encodeLine(line) {
  let out = '', lat = 0, lon = 0;
  const add = (v) => { let n = v < 0 ? ~(v << 1) : v << 1; while (n >= 32) { out += String.fromCharCode((32 | (n & 31)) + 63); n >>>= 5; } out += String.fromCharCode(n + 63); };
  for (const p of line) { const a = Math.round(p.lat * 1e5), o = Math.round(p.lon * 1e5); add(a - lat); add(o - lon); lat = a; lon = o; }
  return out;
}
export function decodeLine(text) {
  const out = [];
  let i = 0, lat = 0, lon = 0;
  const next = () => { let v = 0, s = 0, c; do { c = text.charCodeAt(i++) - 63; v |= (c & 31) << s; s += 5; } while (c >= 32); return v & 1 ? ~(v >> 1) : v >> 1; };
  while (i < text.length) { lat += next(); lon += next(); if (!Number.isFinite(lat + lon)) break; out.push({ lat: lat / 1e5, lon: lon / 1e5 }); }
  return out;
}

/** A route is { stops: [position], legs: [{ line, drawn, off }] }, legs[i] joining stops i and i + 1. As saved: */
export const packRoute = (r) => ({ v: 1, stops: encodeLine(r.stops), legs: r.legs.map((l) => ({ line: encodeLine(l.line), drawn: !!l.drawn, off: l.off.map(encodeLine) })) });
export function unpackRoute(s) {
  if (!s || typeof s.stops !== 'string' || !Array.isArray(s.legs)) return null;
  const stops = decodeLine(s.stops), legs = s.legs.map((l) => ({ line: decodeLine(String(l?.line || '')), drawn: !!l?.drawn, off: (Array.isArray(l?.off) ? l.off : []).map((o) => decodeLine(String(o))) }));
  return stops.length > 1 && legs.length === stops.length - 1 && legs.every((l) => l.line.length > 1) ? { stops, legs } : null;
}
export const routeLength = (r) => r.legs.reduce((m, l) => m + lineLength(l.line), 0);
export const offRoadLength = (r) => r.legs.reduce((m, l) => m + l.off.reduce((n, o) => n + lineLength(o), 0), 0);

/** The place on the route closest to a position: which leg, how far along its points (2.5 = halfway from point 2 to 3). */
export function nearestOnRoute(r, p) {
  const k = Math.cos((p.lat * Math.PI) / 180);
  let best = null, bd = Infinity;
  r.legs.forEach((leg, i) => {
    for (let j = 1; j < leg.line.length; j++) {
      const a = leg.line[j - 1], b = leg.line[j], bx = (b.lon - a.lon) * k, by = b.lat - a.lat, px = (p.lon - a.lon) * k, py = p.lat - a.lat;
      const len = bx * bx + by * by, t = len ? Math.max(0, Math.min(1, (px * bx + py * by) / len)) : 0, d = Math.hypot(px - t * bx, py - t * by);
      if (d < bd) { bd = d; best = { leg: i, at: j - 1 + t, lat: a.lat + t * by, lon: a.lon + (t * bx) / k }; }
    }
  });
  return best;
}

/** Part of a leg between two places along it. Its off-road stretches are left out: the red would no longer line up. */
function part(leg, from, to, first, last) {
  return { line: [first, ...leg.line.filter((_, i) => i > from && i < to), last], drawn: leg.drawn, off: [] };
}

/** Replaces the part of the route between the ends of a hand-drawn line with that line. */
export function drawInto(r, line) {
  if (line.length < 2) return r;
  let a = nearestOnRoute(r, line[0]), b = nearestOnRoute(r, line[line.length - 1]), mid = line;
  if (a.leg > b.leg || (a.leg === b.leg && a.at > b.at)) { [a, b] = [b, a]; mid = [...line].reverse(); }
  const A = { lat: a.lat, lon: a.lon }, B = { lat: b.lat, lon: b.lon }, stops = [...r.stops], legs = [...r.legs], tail = legs[b.leg];
  stops.splice(a.leg + 1, b.leg - a.leg, A, B);
  legs.splice(a.leg, b.leg - a.leg + 1,
    part(legs[a.leg], 0, a.at, legs[a.leg].line[0], A),
    { line: [A, ...mid, B], drawn: true, off: [] },
    part(tail, b.at, tail.line.length - 1, B, tail.line[tail.line.length - 1]));
  return { stops, legs };
}

/** The route as a GPX track, for other navigation apps. */
export function toGpx(name, r) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const pts = r.legs.flatMap((l, i) => (i ? l.line.slice(1) : l.line)).map((p) => `<trkpt lat="${p.lat.toFixed(5)}" lon="${p.lon.toFixed(5)}"/>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Ready" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(name)}</name><trkseg>${pts}</trkseg></trk></gpx>\n`;
}

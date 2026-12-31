import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre loads its worker from a separate file; let Vite bundle it and hand over the URL.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
maplibregl.setWorkerUrl(workerUrl);
import { Map as MapIcon, Star, Upload, Trash2, LocateFixed, Plus, Home, ZoomIn, ZoomOut, Globe, FileText, Layers, X, Send, Crosshair, Maximize2, Minimize2, GripHorizontal, GripVertical, Download, Route as RouteIcon, Library as LibraryIcon } from 'lucide-react';
import * as C from '../../../shared/calculators.mjs';
import { BASE } from '../lib/api';
import { sizeLabel, uploadInPieces } from '../lib/upload';
import { streetStyle, keepFilled, useStreetMap, loadStreetMapSize, savedTileKeys, clearStreetMap, saveTiles, cancelSaving, shareSavedTiles, clearHubTiles } from '../lib/streetMap';
import { AREA_TILE_LIMIT, ONLINE_MAPS, VIEW_MAX_ZOOM, ancestorPart, onlineMap, countTiles, defaultRange, listTiles, zoomDetail } from '../../../shared/maptiles.mjs';
import { useMaps, useRows, useSettings, saveSettings, loadMaps, updateRow, deleteRow } from '../lib/store';
import { Modal, PageHead, Empty, toast, toastError, confirmDialog, InlineEdit, Bar } from '../components/ui';
import { RecordForm } from '../components/RecordForm';
import { MeetingPointForm } from '../components/MeetingPointForm';
import { MapSearch } from '../components/PositionInput';
import { fmtNum } from '../lib/format';
import { usePageContext } from '../App';
import { useGps } from './Tools';
import { ago } from '../components/CrisisLog';
import { usePlanner, RouteLayer, RouteBar, RoutesCard, type Planner } from '../components/RoutePlanner';
import { mapSource, pdfSource, streetSource } from '../lib/routes';
import { api } from '../lib/api';
import { ageText, isStale, myDevice, personColor, initials, usePeople, usePeopleUpdates, useSharing, watchMe, type Person } from '../lib/people';
import { PeopleCard } from '../components/PeopleCard';

const WP_ICON: Record<string, string> = { water: '💧', cache: '📦', shelter: '⛺', medical: '⛑️', fuel: '⛽', food: '🍞', hazard: '⚠️', checkpoint: '🚩', other: '📍' };
const MP_ICON: Record<string, string> = { home: '🏠', neighborhood: '🌳', town: '🏛️', 'out-of-area': '🛣️', 'evacuation-destination': '🏕️' };
const personDetail = (p: Person) => [ageText(p), p.acc != null && `±${fmtNum((window as any).__units === 'imperial' ? p.acc * 3.28084 : p.acc, p.acc < 10 ? 1 : 0)} ${(window as any).__units === 'imperial' ? 'ft' : 'm'}`].filter(Boolean).join(' · ');
/** An online map is shown by its id (ONLINE_MAPS); the household's own maps by their record. */
const isOnline = (source: any): source is string => typeof source === 'string';
/** Where the online maps open around home: the town and its surroundings. */
const HOME_ZOOM = 12;
/** And around this device: the streets nearby. */
const ME_ZOOM = 14;
/** The map opens on this device only when its position is at most this old (Home Assistant may give an old one). */
const OPEN_ON_FIX_MS = 3_600_000;
const recent = (me: any) => (me && Date.now() - me.at <= OPEN_ON_FIX_MS ? me : null);
/** On this device: '1' when "Show my position" was left on, '0' when it was turned off. */
const FOLLOW_KEY = 'ready.show-position';
const HEIGHT_KEY = 'ready.map-height';
const WIDTH_KEY = 'ready.map-width';

type Place = { key: string; name: string; lat: number; lon: number; icon: string; collection?: string; row?: any; person?: Person };
const tileUrl = (id: number) => `${location.origin}${BASE}/api/maps/${id}/tiles/{z}/{x}/{y}`;
/** Picture tiles: where the map has none at a zoom, the closest zoomed-out one, enlarged. */
const pictureUrl = (id: number) => `ready-map://${id}/{z}/{x}/{y}`;
maplibregl.addProtocol('ready-map', async (req, ctl) => {
  const [id, z, x, y] = req.url.split('://')[1].split('/').map(Number);
  const r = await fetch(`${BASE}/api/maps/${id}/tiles/${z}/${x}/${y}?closest=1`, { credentials: 'same-origin', signal: ctl.signal });
  if (!r.ok) throw new Error(`The map answered ${r.status}`);
  if (r.status === 204) return { data: null as any };
  const up = Number(r.headers.get('x-tile-up') || 0);
  if (!up) return { data: await r.arrayBuffer() };
  const whole = await createImageBitmap(await r.blob());
  const p = ancestorPart(x, y, up, whole.width);
  const part = await createImageBitmap(whole, p.sx, p.sy, p.s, p.s, { resizeWidth: 256, resizeHeight: 256, resizeQuality: 'medium' });
  whole.close();
  return { data: part as any };
});

/** A Kiwix map brings its own style, with labels and icons. Without it, the map is drawn like any other vector map. */
const ownStyles = new Map<string, any>();
maplibregl.addProtocol('ready-style', async (req, ctl) => {
  const id = req.url.split('://')[1].split('?')[0];
  try {
    const r = await fetch(`${BASE}/api/maps/${id}/style${req.url.endsWith('?dark') ? '?dark=1' : ''}`, { credentials: 'same-origin', signal: ctl.signal });
    if (!r.ok) throw new Error(`The map answered ${r.status}`);
    const style = await r.json();
    const abs = (u: string) => `${location.origin}${BASE}/api/maps/${id}/${u}`;
    for (const k of ['glyphs', 'sprite']) if (style[k]) style[k] = abs(style[k]);
    for (const src of Object.values<any>(style.sources)) src.tiles = src.tiles.map(abs);
    return { data: style };
  } catch (e) {
    if (ctl.signal.aborted) throw e;
    console.error(e);
    return { data: vectorStyle(ownStyles.get(id)) };
  }
});

function classify(id: string) {
  const s = id.toLowerCase();
  if (/water|ocean|lake|river|sea/.test(s)) return 'water';
  if (/landuse|landcover|park|wood|forest|grass|nature|vegetation/.test(s)) return 'land';
  if (/building/.test(s)) return 'building';
  if (/road|transport|street|highway|rail|path/.test(s)) return 'road';
  if (/boundar|admin/.test(s)) return 'boundary';
  if (/place|poi|label|name|housenumber|mountain_peak/.test(s)) return 'point';
  return 'other';
}

/** A readable generic style for vector tiles (no fonts are available offline, so no text labels). */
function vectorStyle(m: any): any {
  const dark = document.documentElement.dataset.theme === 'dark';
  const col: Record<string, string> = dark
    ? { bg: '#1b211d', water: '#24435a', land: '#22331f', building: '#3a3f3b', road: '#8a8f86', boundary: '#9b7fc1', point: '#f5a524', other: '#4b544d' }
    : { bg: '#f1efe8', water: '#a9cbe3', land: '#d6e6c8', building: '#d8d3c8', road: '#ffffff', boundary: '#8e6fb8', point: '#d97d06', other: '#c9c4b6' };
  const layers: any[] = [{ id: 'bg', type: 'background', paint: { 'background-color': col.bg } }];
  const poly = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false];
  const line = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false];
  const pt = ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false];
  const vl = (m.vector_layers || []).map((l: any) => l.id);
  const order = ['land', 'other', 'water', 'building', 'boundary', 'road', 'point'];
  for (const kind of order) for (const id of vl.filter((x: string) => classify(x) === kind)) {
    const c = col[kind];
    if (kind !== 'road' && kind !== 'boundary' && kind !== 'point') layers.push({ id: `${id}-fill`, type: 'fill', source: 'base', 'source-layer': id, filter: poly, paint: { 'fill-color': c, 'fill-opacity': kind === 'other' ? 0.35 : 0.9 } });
    layers.push({ id: `${id}-line`, type: 'line', source: 'base', 'source-layer': id, filter: line, paint: kind === 'boundary'
      ? { 'line-color': c, 'line-width': 1.2, 'line-dasharray': [3, 2] }
      : { 'line-color': kind === 'water' ? col.water : kind === 'road' ? (dark ? '#9aa095' : '#b5aa90') : c, 'line-width': kind === 'road' ? ['interpolate', ['linear'], ['zoom'], 8, 0.5, 16, 5] : 1 } });
    if (kind === 'road' && !dark) layers.splice(layers.length - 1, 0, { id: `${id}-casing`, type: 'line', source: 'base', 'source-layer': id, filter: line, paint: { 'line-color': '#c9bfa6', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1, 16, 7] } });
    if (kind === 'point') layers.push({ id: `${id}-pt`, type: 'circle', source: 'base', 'source-layer': id, filter: pt, minzoom: 12, paint: { 'circle-radius': 2.5, 'circle-color': c } });
  }
  return { version: 8, sources: { base: { type: 'vector', tiles: [tileUrl(m.id)], minzoom: m.minzoom, maxzoom: m.maxzoom, ...(m.bounds ? { bounds: m.bounds } : {}) } }, layers };
}

const lon2x = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat: number, z: number) => { const r = (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z); };

/**
 * How many zoom levels below its lowest one a raster map can still be drawn, smaller. MapLibre cannot do that
 * by itself, so the same tiles are drawn as smaller tiles (tileSize 128, 64…) at each level below. Each level
 * loads every lowest-zoom tile in the map's area, so large areas get fewer levels.
 */
function underzoomLevels(m: any): number {
  const lo = Number(m.minzoom) || 0;
  if (isOnline(m) || m.format === 'pbf' || lo <= 0 || !m.bounds) return 0;
  const [w, so, e, n] = m.bounds;
  const tiles = (lon2x(e, lo) - lon2x(w, lo) + 1) * (lat2y(so, lo) - lat2y(n, lo) + 1);
  const levels = tiles <= 1024 ? 5 : tiles <= 4096 ? 3 : tiles <= 16384 ? 1 : 0;
  return Math.min(lo, levels);
}

/**
 * Below the zoom levels a map can be drawn at, it would be empty. Draw the area it covers there instead,
 * so you can zoom out freely and still see where the map is.
 */
function withCoverage(style: any, m: any): any {
  const below = (Number(m.minzoom) || 0) - underzoomLevels(m);
  if (!m.bounds || !(below > 0)) return style;
  const [w, so, e, n] = m.bounds;
  style.sources.coverage = { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[w, so], [e, so], [e, n], [w, n], [w, so]]] } } };
  const c = '#d97d06';
  style.layers.push(
    { id: 'coverage-fill', type: 'fill', source: 'coverage', maxzoom: below, paint: { 'fill-color': c, 'fill-opacity': 0.25 } },
    { id: 'coverage-line', type: 'line', source: 'coverage', maxzoom: below, paint: { 'line-color': c, 'line-width': 2 } },
  );
  return style;
}

function styleFor(m: any): any {
  const background = document.documentElement.dataset.theme === 'dark' ? '#151a17' : '#ece9e1';
  if (isOnline(m)) return streetStyle(m, background);
  if (m.styled) { ownStyles.set(String(m.id), m); return `ready-style://${m.id}${document.documentElement.dataset.theme === 'dark' ? '?dark' : ''}`; }
  if (m.format === 'pbf') return withCoverage(vectorStyle(m), m);
  const extra = { ...(m.bounds ? { bounds: m.bounds } : {}), ...(m.attribution ? { attribution: m.attribution } : {}) };
  const sources: any = { base: { type: 'raster', tiles: [pictureUrl(m.id)], tileSize: 256, minzoom: m.minzoom, maxzoom: m.maxzoom, ...extra } };
  const layers: any[] = [{ id: 'bg', type: 'background', paint: { 'background-color': background } }, { id: 'base', type: 'raster', source: 'base', minzoom: m.minzoom }];
  // k levels below the lowest zoom: the lowest-zoom tiles again, drawn at 256/2^k pixels (same URLs, so cached).
  for (let k = 1; k <= underzoomLevels(m); k++) {
    sources[`under${k}`] = { type: 'raster', tiles: [pictureUrl(m.id)], tileSize: 256 / 2 ** k, minzoom: m.minzoom, maxzoom: m.minzoom, ...extra };
    layers.push({ id: `under${k}`, type: 'raster', source: `under${k}`, minzoom: m.minzoom - k, maxzoom: m.minzoom - k + 1 });
  }
  return withCoverage({ version: 8, sources, layers }, m);
}

function markerEl(icon: string, label: string, cls = '') {
  const el = document.createElement('div');
  el.className = `map-marker ${cls}`;
  const i = document.createElement('span'); i.textContent = icon;
  const l = document.createElement('b'); l.textContent = label;
  el.append(i, l);
  return el;
}

/** Somebody who shares their position: their initials on their colour, grey when it is old news. */
function drawPerson(el: HTMLElement, p: Person) {
  const old = isStale(p);
  el.classList.add('map-marker', 'map-person');
  el.classList.toggle('old', old);
  el.style.setProperty('--who', personColor(p.id));
  const i = document.createElement('span'); i.textContent = initials(p.name);
  const l = document.createElement('b'); l.textContent = old ? `${p.name} · ${ageText(p)}` : p.name;
  el.replaceChildren(i, l);
  el.title = `${p.name}, ${ageText(p)}`;
}

/** The small window shown when you tap a person on the map. */
function personMenu(p: Person, onRoute: () => void, close: () => void) {
  const el = document.createElement('div');
  el.className = 'map-menu map-place';
  const line = (cls: string, text: string) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; el.append(d); };
  line('strong', p.name);
  line('tiny muted', personDetail(p));
  line('tiny muted num', `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`);
  const row = document.createElement('div');
  row.className = 'map-place-actions';
  for (const [text, cls, fn] of [['Route to here', 'primary', onRoute], ['Close', 'ghost', () => {}]] as const) {
    const b = document.createElement('button');
    b.className = `btn sm ${cls}`; b.textContent = text;
    b.addEventListener('click', (e) => { e.stopPropagation(); close(); fn(); });
    row.append(b);
  }
  el.append(row);
  return el;
}

/** The circles in which people are, as sure as their devices are of it. */
function accuracyCircles(people: Person[]) {
  return { type: 'FeatureCollection', features: people.filter((p) => p.acc).map((p) => {
    const dLat = p.acc! / 111_320, dLon = dLat / Math.max(0.01, Math.cos((p.lat * Math.PI) / 180));
    const ring = Array.from({ length: 49 }, (_, i) => { const a = ((i % 48) / 48) * 2 * Math.PI; return [p.lon + dLon * Math.cos(a), p.lat + dLat * Math.sin(a)]; });
    return { type: 'Feature', properties: { color: isStale(p) ? '#6b7280' : personColor(p.id) }, geometry: { type: 'Polygon', coordinates: [ring] } };
  }) } as any;
}

type AddKind = 'waypoint' | 'meeting' | 'home' | 'route' | 'send';
const ADD_LABEL: Record<AddKind, string> = { waypoint: '+ Waypoint here', meeting: 'Meeting point here', home: 'Set home here', route: 'Route to here', send: 'Send in Messages' };

/** The menu shown where you click or right-click the map. */
function addMenu(p: { lat: number; lon: number }, onAdd: (k: AddKind, p: { lat: number; lon: number }) => void, close: () => void) {
  const el = document.createElement('div');
  el.className = 'map-menu';
  const head = document.createElement('div');
  head.className = 'tiny muted num';
  head.textContent = `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;
  el.append(head);
  (Object.keys(ADD_LABEL) as AddKind[]).forEach((k, i) => {
    const b = document.createElement('button');
    b.className = `btn sm ${i === 0 ? 'primary' : ''}`;
    b.textContent = ADD_LABEL[k];
    b.addEventListener('click', (e) => { e.stopPropagation(); close(); onAdd(k, p); });
    el.append(b);
  });
  return el;
}

type PlaceAction = 'edit' | 'delete' | 'route' | 'send';

/** The small window shown when you tap a place on the map. */
function placeMenu(p: Place, onPlace: (a: PlaceAction | 'move', p: Place) => void, close: () => void) {
  const el = document.createElement('div');
  el.className = 'map-menu map-place';
  const head = document.createElement('div');
  head.className = 'strong';
  head.textContent = `${p.icon} ${p.name}`;
  const at = document.createElement('div');
  at.className = 'tiny muted num';
  at.textContent = `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;
  const row = document.createElement('div');
  row.className = 'map-place-actions';
  const button = (text: string, cls: string, fn: () => void) => {
    const b = document.createElement('button');
    b.className = `btn sm ${cls}`;
    b.textContent = text;
    b.addEventListener('click', (e) => { e.stopPropagation(); close(); fn(); });
    row.append(b);
  };
  button('Route to here', '', () => onPlace('route', p));
  button('Send in Messages', '', () => onPlace('send', p));
  // Home is a setting, not a record: it can be moved or removed, not edited.
  if (p.row) button('Edit', 'primary', () => onPlace('edit', p));
  button(p.row ? 'Delete' : 'Remove home', 'danger', () => onPlace('delete', p));
  button('Move', '', () => onPlace('move', p));
  button('Close', 'ghost', () => {});
  el.append(head, at, row);
  return el;
}

type Area = { west: number; south: number; east: number; north: number; z: number };

/** Saves the online map of the area on screen on this device, for the zoom levels picked. */
function SaveAreaDialog({ map, area, onClose }: { map: string; area: Area; onClose: () => void }) {
  const { name, maxzoom, tileBytes } = onlineMap(map)!;
  const [[lo, hi], setRange] = useState<number[]>(() => defaultRange(area, area.z, AREA_TILE_LIMIT, maxzoom));
  const [have, setHave] = useState<Set<string> | null>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => { savedTileKeys(map).then(setHave).catch(() => setBlocked(true)); }, []);
  const total = countTiles(area, lo, hi);
  // Tiles already saved are not downloaded again and don't count toward the limit. Far over it, they are not listed.
  const fresh = useMemo(() => (!have || total > 50_000 ? null : listTiles(area, lo, hi).filter((t) => !have.has(t.join('/')))) as [number, number, number][] | null, [have, area, lo, hi]);
  const count = fresh ? fresh.length : total;
  const tooMany = count > AREA_TILE_LIMIT;
  const save = async () => {
    onClose();
    try {
      const r = await saveTiles(map, fresh!);
      const n = `${r.saved} map tile${r.saved === 1 ? '' : 's'} saved`;
      if (r.stopped === 'offline') toastError(new Error(`${n}, then the connection was lost. Save the area again to get the rest.`));
      else if (r.stopped === 'refused') toastError(new Error(`${n}, then stopped: the map service is refusing more for now. Wait a few hours, then save the area again to get the rest.`));
      else if (r.stopped === 'storage') toastError(new Error(`${n}, then this browser ran out of space for them.`));
      else if (r.failed) toastError(new Error(`${n}; ${r.failed} could not be downloaded. Save the area again to retry them.`));
      else toast(r.stopped ? `Stopped: ${n}` : `${n} on this device`);
    } catch (e) { toastError(e); }
  };
  return (
    <Modal title="Save this area offline" size="narrow" onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!fresh || !count || tooMany} onClick={save}><Download size={15} /> Save</button>
    </>}>
      <div className="col" style={{ gap: 12 }}>
        <p className="small muted">Saves the area on screen of the map you are viewing ({name}), on this device, with a copy on Ready for the phones. Pick the zoom levels: lower ones cover a big area with little detail, higher ones add detail but many more tiles.</p>
        <div className="field"><label htmlFor="area-lo">From zoom <b className="num">{lo}</b></label>
          <input id="area-lo" type="range" min={0} max={maxzoom} value={lo} onChange={(e) => { const v = Number(e.target.value); setRange([v, Math.max(v, hi)]); }} /></div>
        <div className="field"><label htmlFor="area-hi">To zoom <b className="num">{hi}</b></label>
          <input id="area-hi" type="range" min={0} max={maxzoom} value={hi} onChange={(e) => { const v = Number(e.target.value); setRange([Math.min(v, lo), v]); }} /></div>
        <div className="small muted">{zoomDetail(lo, hi)}</div>
        <div className="small strong" style={tooMany ? { color: 'var(--red)' } : undefined} role="status">
          {blocked ? 'This browser does not let Ready save maps (private window, or storage is blocked).'
            : !have ? 'Checking what is already saved…'
              : !count ? 'Everything in this range is already saved.'
                : `${fmtNum(count, 0)} tiles to download, about ${sizeLabel(count * tileBytes)}${fresh && total > count ? ` (${fmtNum(total - count, 0)} already saved)` : ''}`}
        </div>
        {tooMany && <div className="small" style={{ color: 'var(--red)' }}>More than the {fmtNum(AREA_TILE_LIMIT, 0)} tiles allowed at once (the map services do not allow bulk downloads). Lower the top zoom, or zoom in on the map to save a smaller area.</div>}
      </div>
    </Modal>
  );
}

function TileMap({ planner, picker, source, home, places, people, me, pin, focus, onPick, onSelect, onAdd, onMove, onPlace }: { planner: Planner; picker: React.ReactNode; source: any; home: { lat: number; lon: number } | null; places: Place[]; people: Person[]; me: any; /** The point searched for or opened by its coordinates. */ pin: { lat: number; lon: number } | null; focus: { lat: number; lon: number; z?: number; menu?: boolean; fit?: [[number, number], [number, number]] } | null; onPick: (p: { lat: number; lon: number }) => void; onSelect: (p: Place) => void; onAdd: (k: AddKind, p: { lat: number; lon: number }) => void; onMove: (place: Place, p: { lat: number; lon: number }) => void; onPlace: (a: PlaceAction, p: Place) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const styled = useRef<maplibregl.Map | null>(null); // the map whose style is ready for more layers
  const marks = useRef<maplibregl.Marker[]>([]);
  const meMark = useRef<maplibregl.Marker | null>(null);
  const pick = useRef(onPick); pick.current = onPick;
  const add = useRef(onAdd); add.current = onAdd;
  const move = useRef(onMove); move.current = onMove;
  const [below, setBelow] = useState(false);
  // While a route is planned, taps add stops instead of opening the menu.
  const plan = useRef(planner); plan.current = planner;
  const [, setDrawn] = useState(0); // the route is redrawn as the map moves
  const street = useStreetMap();
  const [area, setArea] = useState<Area | null>(null);
  const saveArea = () => {
    const m = map.current; if (!m) return;
    const b = m.getBounds();
    // MapLibre counts zoom for 512 px tiles; the online maps' are 256 px, so one level more.
    setArea({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth(), z: Math.max(0, Math.min(onlineMap(source)!.maxzoom, Math.round(m.getZoom() + 1))) });
  };
  // Places stay put until you choose Move in a place's window; then that one can be dragged.
  const [moving, setMoving] = useState<Place | null>(null);
  const movingRef = useRef(moving); movingRef.current = moving;
  const act = useRef(onPlace); act.current = onPlace;
  const popup = useRef<maplibregl.Popup | null>(null);
  /** The menu at a spot of the map: add a waypoint, a meeting point or home there. */
  const openMenu = (p: { lat: number; lon: number }, offset = 0) => {
    const m = map.current; if (!m) return;
    popup.current?.remove();
    const pop = new maplibregl.Popup({ closeButton: true, closeOnClick: true, maxWidth: '220px', offset, className: 'map-menu-popup' });
    pop.setLngLat([p.lon, p.lat]).setDOMContent(addMenu(p, (k, q) => add.current(k, q), () => pop.remove())).addTo(m);
    popup.current = pop;
  };
  const fit = () => { const m = map.current; if (m && source.bounds) m.fitBounds([[source.bounds[0], source.bounds[1]], [source.bounds[2], source.bounds[3]]], { padding: 20, maxZoom: source.maxzoom }); };
  // Going from one online map to another stays at the same place.
  const last = useRef<{ center: [number, number]; zoom: number } | null>(null);
  /** Where a map opens: on this device when its position is known and on the map, else on home. */
  const openingAt = () => {
    const on = (p: any) => p && (isOnline(source) || !source.bounds || (p.lon >= source.bounds[0] && p.lon <= source.bounds[2] && p.lat >= source.bounds[1] && p.lat <= source.bounds[3]));
    const you = recent(me), p = on(you) ? you : on(home) ? home : null;
    if (!p) return null;
    const zoom = p === you ? ME_ZOOM : HOME_ZOOM;
    return { center: [p.lon, p.lat] as [number, number], zoom: isOnline(source) ? zoom : Math.max(Number(source.minzoom || 0), Math.min(zoom, Number(source.maxzoom ?? zoom))) };
  };
  // Until the map is touched or asked to show something, it goes to this device's first position.
  const settled = useRef(false);
  useEffect(() => { if (focus || planner.open) settled.current = true; }, [focus, planner.open]);
  useEffect(() => {
    if (settled.current || !map.current || !recent(me)) return;
    settled.current = true;
    const at = openingAt();
    if (at) map.current.jumpTo(at);
  }, [me]);
  useEffect(() => {
    // Start around this device or home when they are on the map.
    const opening = openingAt();
    const start: { center: [number, number]; zoom: number } = isOnline(source) && last.current ? last.current : opening
      ?? { center: source.center ? [source.center[0], source.center[1]] : [0, 20], zoom: source.center?.[2] ?? 2 };
    const m = new maplibregl.Map({
      container: box.current!, style: styleFor(source), ...start,
      // Zoom 0 shows the whole world; MapLibre's default allows -2, where nothing lines up any more.
      // It counts zoom for 512 px tiles, one less than for the maps' 256 px ones.
      minZoom: 0, maxZoom: VIEW_MAX_ZOOM - 1, attributionControl: { compact: true },
    });
    // Tiles that can't be downloaded are expected offline: saved ones show instead, and a note says so.
    if (isOnline(source)) m.on('error', (e: any) => { if (e.sourceId !== 'base') console.error(e.error); });
    const stopTrying = isOnline(source) ? keepFilled(m, source) : null;
    m.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'top-right');
    m.addControl(new maplibregl.ScaleControl({ unit: (window as any).__units === 'imperial' ? 'imperial' : 'metric' }), 'bottom-left');
    // Click or right-click (long-press on touch screens) a spot: a menu there adds a waypoint, a meeting point or home.
    const menu = (e: maplibregl.MapMouseEvent) => {
      if (movingRef.current) return;
      const p = { lat: e.lngLat.lat, lon: e.lngLat.lng };
      if (plan.current.open) { if (e.type === 'click') plan.current.tap(p); return; }
      pick.current(p);
      openMenu(p);
    };
    m.on('click', menu);
    m.on('contextmenu', (e) => { e.preventDefault(); menu(e); });
    const zoomed = () => setBelow(!isOnline(source) && m.getZoom() < Number(source.minzoom || 0) - underzoomLevels(source) - 0.01);
    m.on('zoomend', zoomed);
    m.on('load', zoomed);
    const redraw = () => { if (plan.current.open) setDrawn((n) => n + 1); };
    m.on('move', redraw);
    m.on('resize', redraw);
    if (!isOnline(source) && source.bounds && !focus && !opening) m.fitBounds([[source.bounds[0], source.bounds[1]], [source.bounds[2], source.bounds[3]]], { padding: 20, duration: 0, maxZoom: source.maxzoom });
    m.once('style.load', () => { styled.current = m; });
    map.current = m;
    return () => { const c = m.getCenter(); last.current = isOnline(source) ? { center: [c.lng, c.lat], zoom: m.getZoom() } : null; stopTrying?.(); m.remove(); map.current = null; };
  }, [source]);
  useEffect(() => {
    const m = map.current; if (!m) return;
    marks.current.forEach((x) => x.remove());
    marks.current = places.map((p) => {
      const el = markerEl(p.icon, p.name);
      el.title = p.name;
      let dragged = false;
      el.addEventListener('click', (e) => { e.stopPropagation(); if (dragged) { dragged = false; return; }
        if (movingRef.current) return;
        if (plan.current.open) { plan.current.tap({ lat: p.lat, lon: p.lon }); return; }
        onSelect(p);
        popup.current?.remove();
        const pop = new maplibregl.Popup({ closeButton: false, closeOnClick: true, maxWidth: '300px', offset: 44, className: 'map-menu-popup' });
        pop.setLngLat([p.lon, p.lat]).setDOMContent(placeMenu(p, (a, q) => (a === 'move' ? setMoving(q) : act.current(a, q)), () => pop.remove())).addTo(m);
        popup.current = pop;
      });
      // After Move, drag it: it is saved when you let go (and can be undone from the toast).
      const mk = new maplibregl.Marker({ element: el, anchor: 'bottom', draggable: false }).setLngLat([p.lon, p.lat]).addTo(m);
      mk.on('dragstart', () => { dragged = true; });
      mk.on('dragend', () => {
        const ll = mk.getLngLat();
        move.current(p, { lat: ll.lat, lon: ll.lng });
        setMoving(null);
        setTimeout(() => { dragged = false; }, 50);
      });
      return mk;
    });
  }, [places, source]);
  // The place being moved, by key: its row is a new object after every change.
  const movingMark = () => marks.current[places.findIndex((p) => p.key === movingRef.current?.key)];
  useEffect(() => {
    const mk = movingMark();
    if (moving && !mk) { setMoving(null); return; }
    mk?.setDraggable(true); mk?.getElement().classList.add('moving');
    return () => { mk?.setDraggable(false); mk?.getElement().classList.remove('moving'); };
  }, [moving, places, source]);
  useEffect(() => {
    if (!moving) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoving(null); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [moving]);
  // People move all the time: their markers are moved, not made again.
  const who = useRef(new Map<string, { mark: maplibregl.Marker; person: Person }>());
  const whoPopup = useRef<{ id: string; popup: maplibregl.Popup } | null>(null);
  useEffect(() => () => { who.current.clear(); whoPopup.current = null; }, [source]);
  useEffect(() => {
    const m = map.current; if (!m) return;
    const menuOf = (p: Person, pop: maplibregl.Popup) => personMenu(p, () => act.current('route', { key: p.id, name: p.name, lat: p.lat, lon: p.lon, icon: '', person: p }), () => pop.remove());
    for (const [id, w] of who.current) if (!people.some((p) => p.id === id)) { w.mark.remove(); who.current.delete(id); if (whoPopup.current?.id === id) whoPopup.current.popup.remove(); }
    for (const p of people) {
      const w = who.current.get(p.id);
      if (w) { w.person = p; w.mark.setLngLat([p.lon, p.lat]); drawPerson(w.mark.getElement(), p); } else {
        const el = document.createElement('div');
        drawPerson(el, p);
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          const now = who.current.get(p.id)?.person;
          if (!now || movingRef.current) return;
          if (plan.current.open) { plan.current.tap({ lat: now.lat, lon: now.lon }); return; }
          onSelect({ key: now.id, name: now.name, lat: now.lat, lon: now.lon, icon: '', person: now });
          popup.current?.remove();
          const pop = new maplibregl.Popup({ closeButton: false, closeOnClick: true, maxWidth: '300px', offset: 20, className: 'map-menu-popup' });
          pop.setLngLat([now.lon, now.lat]).setDOMContent(menuOf(now, pop)).addTo(m);
          pop.on('close', () => { if (whoPopup.current?.popup === pop) whoPopup.current = null; });
          popup.current = pop; whoPopup.current = { id: now.id, popup: pop };
        });
        who.current.set(p.id, { person: p, mark: new maplibregl.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(m) });
      }
      const open = whoPopup.current;
      if (open?.id === p.id) open.popup.setLngLat([p.lon, p.lat]).setDOMContent(menuOf(p, open.popup));
    }
    const circles = () => {
      const data = accuracyCircles(people), src = m.getSource('people') as maplibregl.GeoJSONSource | undefined;
      if (src) { src.setData(data); return; }
      m.addSource('people', { type: 'geojson', data });
      m.addLayer({ id: 'people-fill', type: 'fill', source: 'people', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.15 } });
      m.addLayer({ id: 'people-line', type: 'line', source: 'people', paint: { 'line-color': ['get', 'color'], 'line-width': 1.5 } });
    };
    // The style takes a moment to be ready; tiles still loading do not matter.
    if (styled.current === m) { circles(); return; }
    m.once('style.load', circles);
    return () => { m.off('style.load', circles); };
  }, [people, source]);
  useEffect(() => {
    const m = map.current; if (!m) return;
    if (!me) { meMark.current?.remove(); meMark.current = null; return; }
    if (!meMark.current) { const el = document.createElement('div'); el.className = 'map-me'; meMark.current = new maplibregl.Marker({ element: el }).setLngLat([me.lon, me.lat]).addTo(m); }
    else meMark.current.setLngLat([me.lon, me.lat]);
  }, [me, source]);
  useEffect(() => {
    const m = map.current; if (!m || !pin) return;
    const mk = new maplibregl.Marker({ color: '#dc2626' }).setLngLat([pin.lon, pin.lat]).addTo(m);
    mk.getElement().classList.add('map-pin');
    mk.getElement().addEventListener('click', (e) => { e.stopPropagation(); if (plan.current.open) plan.current.tap(pin); else if (!movingRef.current) openMenu(pin, 38); });
    return () => { mk.remove(); };
  }, [pin, source]);
  useEffect(() => { if (planner.open) { popup.current?.remove(); setMoving(null); } setDrawn((n) => n + 1); }, [planner.open]);
  useEffect(() => { if (focus?.fit && map.current) { map.current.fitBounds(focus.fit, { padding: 50, duration: 0, maxZoom: 16 }); return; }
    if (focus && map.current) map.current.jumpTo({ center: [focus.lon, focus.lat], zoom: Math.max(map.current.getZoom(), focus.z ?? 13) });
    if (focus?.menu && !plan.current.open) openMenu(focus, 38);
  }, [focus, source]);
  return (
    <div className="map-box-wrap" onPointerDownCapture={() => { settled.current = true; }} onWheelCapture={() => { settled.current = true; }} onKeyDownCapture={() => { settled.current = true; }}>
      <div ref={box} className="map-box" />
      {!moving && <div className="map-pick">{picker}</div>}
      {planner.open && map.current && <RouteLayer planner={planner} toPx={(p) => map.current!.project([p.lon, p.lat])} toPos={(q) => { const l = map.current!.unproject([q.x, q.y]); return { lat: l.lat, lon: l.lng }; }}
        wheel={(e) => map.current?.getCanvas().dispatchEvent(new WheelEvent('wheel', e))} />}
      {!planner.open && <button className={`btn sm map-route-btn ${isOnline(source) ? 'low' : ''}`} onClick={planner.start} title="Plan a route" aria-label="Plan a route"><RouteIcon size={15} /></button>}
      {moving && <div className="map-moving" role="status"><span>Drag <b>{moving.name}</b> to its new place</span><button className="btn sm" onClick={() => setMoving(null)}>Cancel</button></div>}
      {isOnline(source) && <button className="btn sm map-save-btn" onClick={saveArea} disabled={!!street.saving} title="Save this area offline" aria-label="Save this area offline"><Download size={15} /></button>}
      {isOnline(source) && street.offline[source] && <div className="badge map-hint" role="status">Offline: saved areas only, blurry where enlarged</div>}
      {area && <SaveAreaDialog map={source} area={area} onClose={() => setArea(null)} />}
      {below && <button className="btn sm map-hint" onClick={fit}><ZoomIn size={14} /> This map starts at zoom {source.minzoom}: zoom in to see it</button>}
    </div>
  );
}

/** How far a map PDF can be zoomed in, against the width of the page. */
const PDF_MAX_ZOOM = 100;

/** A map PDF rendered with pdf.js. GeoPDFs place markers and your GPS position on the page. */
function PdfMap({ planner, picker, page, m, places, people, home, me, pin, focus, onPick }: { planner: Planner; picker: React.ReactNode; home: { lat: number; lon: number } | null; page: { current: (() => Promise<any>) | null }; m: any; places: Place[]; people: Person[]; me: any; pin: { lat: number; lon: number } | null; focus: any; onPick: (p: { lat: number; lon: number } | null) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(1);
  const [vp, setVp] = useState<any>(null);
  const [err, setErr] = useState('');
  const [loaded, setLoaded] = useState(0);
  const doc = useRef<any>(null);
  const drawing = useRef<any>(null);
  const width = useRef(0);
  const g = m.georef;
  useEffect(() => {
    let dead = false;
    drawing.current = null; width.current = 0;
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
        pdfjs.GlobalWorkerOptions.workerSrc = worker;
        doc.current = await pdfjs.getDocument({ url: `${BASE}/api/maps/${m.id}/file`, withCredentials: true }).promise;
        page.current = () => doc.current.getPage(1);
        if (!dead) setLoaded((n) => n + 1);
      } catch (e: any) { if (!dead) setErr(e.message || 'Could not open the PDF'); }
    })();
    return () => { dead = true; doc.current?.destroy?.(); };
  }, [m.id]);
  const render = async (z: number) => {
    if (!doc.current || !wrap.current || !canvas.current) return;
    const page = await doc.current.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const fit = (wrap.current.clientWidth - 2) / base.width;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const v = page.getViewport({ scale: fit * z });
    // The page is drawn up to this many pixels across; zoomed in further, that picture is enlarged.
    const maxPx = 8192;
    const hi = page.getViewport({ scale: Math.min(fit * z * dpr, maxPx / Math.max(base.width, base.height)) });
    const c = canvas.current;
    if (!c) return;
    const w = Math.floor(hi.width), h = Math.floor(hi.height);
    c.style.width = `${Math.floor(v.width)}px`; c.style.height = `${Math.floor(v.height)}px`;
    setVp(v);
    if (drawing.current && c.width === w && c.height === h) return; // the same picture, only larger
    drawing.current?.cancel();
    c.width = w; c.height = h;
    const task = drawing.current = page.render({ canvasContext: c.getContext('2d'), viewport: hi, canvas: c });
    try { await task.promise; } catch (e: any) { if (e?.name !== 'RenderingCancelledException') throw e; }
  };
  // Zooming keeps the middle of the view where it is.
  useLayoutEffect(() => {
    const w = wrap.current;
    if (!vp || !w) return;
    const k = width.current ? vp.width / width.current : 1;
    width.current = vp.width;
    if (k !== 1) w.scrollTo({ left: (w.scrollLeft + w.clientWidth / 2) * k - w.clientWidth / 2, top: (w.scrollTop + w.clientHeight / 2) * k - w.clientHeight / 2 });
  }, [vp]);
  useEffect(() => { render(zoom); }, [zoom, loaded]);
  const toPx = (lat: number, lon: number) => {
    if (!g || !vp) return null;
    const [a, b, c] = g.affine.x, [d, e, f] = g.affine.y;
    const [px, py] = vp.convertToViewportPoint(a * lon + b * lat + c, d * lon + e * lat + f);
    return { x: px, y: py };
  };
  const inside = (lat: number, lon: number) => g && lon >= g.bounds[0] - 0.02 && lon <= g.bounds[2] + 0.02 && lat >= g.bounds[1] - 0.02 && lat <= g.bounds[3] + 0.02;
  const toPos = (q: { x: number; y: number }) => {
    const [x, y] = vp.convertToPdfPoint(q.x, q.y);
    const [a, b, c] = g.affine.x, [d, ee, f] = g.affine.y;
    const det = a * ee - b * d;
    return { lon: (ee * (x - c) - b * (y - f)) / det, lat: (a * (y - f) - d * (x - c)) / det };
  };
  const click = (e: React.MouseEvent) => {
    if (!g || !vp) return;
    const rect = canvas.current!.getBoundingClientRect(), p = toPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    if (!Number.isFinite(p.lat + p.lon)) return;
    if (planner.open) planner.tap(p); else onPick(p);
  };
  // Scroll to a place once, not again at every zoom.
  const shown = useRef<any>(null);
  useEffect(() => {
    if (!vp || !focus || focus.lat == null || shown.current === focus || !inside(focus.lat, focus.lon)) return;
    shown.current = focus;
    const q = toPx(focus.lat, focus.lon)!, w = wrap.current!;
    w.scrollTo({ left: q.x - w.clientWidth / 2, top: q.y - w.clientHeight / 2 });
  }, [focus, vp]);
  // Opens on this device when its position is known and on the map, else on home, until the map is touched.
  const settled = useRef(false);
  const touched = () => { settled.current = true; };
  useEffect(() => { settled.current = false; }, [m.id]);
  useEffect(() => {
    if (focus || planner.open || zoom !== 1) settled.current = true;
    if (settled.current || !vp || !g) return;
    const you = recent(me), p = you && inside(you.lat, you.lon) ? you : home && inside(home.lat, home.lon) ? home : null;
    if (you) settled.current = true;
    if (!p) return;
    const q = toPx(p.lat, p.lon)!, w = wrap.current!;
    w.scrollTo({ left: q.x - w.clientWidth / 2, top: q.y - w.clientHeight / 2 });
  }, [me, vp, focus, planner.open]);
  const pinPx = pin && inside(pin.lat, pin.lon) ? toPx(pin.lat, pin.lon) : null;
  const mePx = me && inside(me.lat, me.lon) ? toPx(me.lat, me.lon) : null;
  const meNear = () => { if (mePx && wrap.current) wrap.current.scrollTo({ left: mePx.x - wrap.current.clientWidth / 2, top: mePx.y - wrap.current.clientHeight / 2, behavior: 'smooth' }); };
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="row wrap" style={{ gap: 6 }}>
        {picker}
        <button className="btn sm" onClick={() => setZoom((z) => Math.max(0.5, z / 1.5))} aria-label="Zoom out"><ZoomOut size={15} /></button>
        <button className="btn sm" onClick={() => setZoom((z) => Math.min(PDF_MAX_ZOOM, z * 1.5))} aria-label="Zoom in"><ZoomIn size={15} /></button>
        <span className="small muted">{Math.round(zoom * 100)} %</span>
        <span className="spacer" />
        {g ? <span className="badge green"><Crosshair size={12} /> Georeferenced</span> : <span className="badge">Not georeferenced: no GPS position</span>}
        {g && !planner.open && <button className="btn sm" onClick={planner.start}><RouteIcon size={14} /> Plan a route</button>}
        {mePx && <button className="btn sm" onClick={meNear}><LocateFixed size={14} /> Find me</button>}
        {me && g && !inside(me.lat, me.lon) && <span className="small muted">You are outside this map</span>}
      </div>
      {err && <div className="small" style={{ color: 'var(--red)' }}>{err}</div>}
      <div ref={wrap} className="pdf-map" onClick={click} onPointerDownCapture={touched} onWheelCapture={touched} onKeyDownCapture={touched}>
        <div style={{ position: 'relative', width: vp ? Math.floor(vp.width) : '100%' }}>
          <canvas ref={canvas} />
          {g && vp && places.filter((p) => inside(p.lat, p.lon)).map((p) => { const q = toPx(p.lat, p.lon)!; return <div key={p.key} className="map-marker pdf" style={{ left: q.x, top: q.y }}><span>{p.icon}</span><b>{p.name}</b></div>; })}
          {g && vp && people.filter((p) => inside(p.lat, p.lon)).map((p) => { const q = toPx(p.lat, p.lon)!; return <div key={p.id} className="map-person-at" style={{ left: q.x, top: q.y }}><div ref={(el) => { if (el) drawPerson(el, p); }} /></div>; })}
          {pinPx && <div className="map-marker pdf" style={{ left: pinPx.x, top: pinPx.y }}><span>📍</span><b>{pin!.lat.toFixed(5)}, {pin!.lon.toFixed(5)}</b></div>}
          {g && vp && planner.open && <RouteLayer planner={planner} toPx={(p) => toPx(p.lat, p.lon)!} toPos={toPos} />}
          {mePx && <div className="map-me pdf" style={{ left: mePx.x, top: mePx.y }} />}
        </div>
      </div>
    </div>
  );
}

const PAGE_MAX = 1180; // .page in styles.css
const SIDE_MIN = 260 + 16; // the side column and the gap
/** The room for a page, between the menu and the edge of the window (or the chat). */
function pageRoom(page: HTMLElement) {
  const box = page.parentElement!, c = getComputedStyle(box), left = parseFloat(c.paddingLeft);
  return { left: box.getBoundingClientRect().left + box.clientLeft + left, width: box.clientWidth - left - parseFloat(c.paddingRight) };
}

/**
 * Holds a map: fullscreen button, and handles to drag its height (below), its width (right) or both (corner).
 * Sizes are remembered on this device. The width is that of the map column; the side column takes the rest, and moves
 * below the map when less than SIDE_MIN is left for it. The map can then get as wide as the window, wider than other pages.
 */
function MapFrame({ children, above, below }: { children: React.ReactNode; above?: React.ReactNode; below?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [height, setHeight] = useState<number | null>(() => Number(localStorage.getItem(HEIGHT_KEY)) || null);
  const [width, setWidth] = useState<number | null>(() => Number(localStorage.getItem(WIDTH_KEY)) || null);
  useEffect(() => {
    const layout = ref.current?.closest('.maps-layout') as HTMLElement | null;
    if (!layout) return;
    const page = layout.closest('.page') as HTMLElement;
    layout.classList.toggle('sized', !!width);
    if (width) page.style.setProperty('--map-w', `${width}px`); else page.style.removeProperty('--map-w');
    const place = () => layout.classList.toggle('stacked', !!width && width > Math.min(PAGE_MAX, pageRoom(page).width) - SIDE_MIN + 1);
    place();
    const ro = new ResizeObserver(place);
    ro.observe(page.parentElement!);
    return () => { ro.disconnect(); layout.classList.remove('sized', 'stacked'); page.style.removeProperty('--map-w'); };
  }, [width]);
  const exit = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); setFull(false); };
  const enter = () => {
    setFull(true);
    // Real fullscreen where the browser allows it; otherwise (e.g. inside the Home Assistant frame) the map fills the window.
    ref.current?.requestFullscreen?.().catch(() => {});
  };
  useEffect(() => {
    const on = () => { if (!document.fullscreenElement) setFull(false); };
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  useEffect(() => {
    if (!full) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') exit(); };
    window.addEventListener('keydown', key);
    document.body.classList.add('map-full-open');
    return () => { window.removeEventListener('keydown', key); document.body.classList.remove('map-full-open'); };
  }, [full]);
  const drag = (dir: 'x' | 'y' | 'xy') => (e: React.PointerEvent) => {
    e.preventDefault();
    const frame = ref.current, box = frame?.querySelector('.map-box, .pdf-map') as HTMLElement | null;
    const page = frame?.closest('.page') as HTMLElement | null;
    if (!frame || !box || !page) return;
    const x0 = e.clientX, y0 = e.clientY, h0 = box.getBoundingClientRect().height, { right, width: w0 } = frame.getBoundingClientRect();
    // The width that puts the map's right edge at x. Past PAGE_MAX the page grows on both sides, as it is centred.
    const widthTo = (x: number) => {
      const room = pageRoom(page), usual = Math.min(PAGE_MAX, room.width), at = x - room.left;
      const w = at - (room.width - usual) / 2;
      return Math.round(Math.max(320, Math.min(room.width, w <= usual ? w : 2 * at - room.width)));
    };
    let h = h0, w = w0;
    const move = (ev: PointerEvent) => {
      if (dir !== 'x') { h = Math.round(Math.max(240, Math.min(window.innerHeight * 2, h0 + ev.clientY - y0))); setHeight(h); }
      if (dir !== 'y') { w = widthTo(right + ev.clientX - x0); setWidth(w); }
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      if (dir !== 'x') localStorage.setItem(HEIGHT_KEY, String(h));
      if (dir !== 'y') localStorage.setItem(WIDTH_KEY, String(w));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const resetH = () => { setHeight(null); localStorage.removeItem(HEIGHT_KEY); };
  const resetW = () => { setWidth(null); localStorage.removeItem(WIDTH_KEY); };
  return (
    <div ref={ref} className={`map-frame ${full ? 'full' : ''}`} style={height && !full ? ({ '--map-h': `${height}px` } as any) : undefined}>
      <div className="map-frame-body">{above}<div className="map-frame-map">
        <button className="btn sm map-full-btn" onClick={full ? exit : enter} title={full ? 'Exit fullscreen (Esc)' : 'Fullscreen'} aria-label={full ? 'Exit fullscreen' : 'Fullscreen'}>
          {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
        {children}
      </div>{below}</div>
      {!full && <>
        <div className="map-resize x" onPointerDown={drag('x')} onDoubleClick={resetW} title="Drag to change the width; double-click to reset" role="separator" aria-orientation="vertical" aria-label="Resize map width"><GripVertical size={16} /></div>
        <div className="map-resize y" onPointerDown={drag('y')} onDoubleClick={resetH} title="Drag to change the height; double-click to reset" role="separator" aria-orientation="horizontal" aria-label="Resize map height"><GripHorizontal size={16} /></div>
        <div className="map-resize xy" onPointerDown={drag('xy')} onDoubleClick={() => { resetW(); resetH(); }} title="Drag to resize; double-click to reset" aria-hidden="true" />
      </>}
    </div>
  );
}

export default function MapsPage() {
  const maps = useMaps();
  const s = useSettings();
  const points = useRows('meeting_points');
  const wps = useRows('waypoints');
  const [sp] = useSearchParams();
  const go = useNavigate();
  /** Puts a place in a new message, in the conversation this page was opened from when there is one. */
  const send = (p: { lat: number; lon: number }, label = '') => go(`/messages?${new URLSearchParams({ lat: p.lat.toFixed(6), lon: p.lon.toFixed(6), label, ...(sp.get('chat') ? { chat: sp.get('chat')! } : {}) })}`);
  const gps = useGps();
  const [sel, setSel] = useState<any>(null);
  const [online, setOnline] = useState(''); // the online map shown, if any
  const [progress, setProgress] = useState<number | null>(null);
  const [picked, setPicked] = useState<{ lat: number; lon: number; pin?: boolean; label?: string } | null>(null);
  const [selected, setSelected] = useState<Place | null>(null);
  const [me, setMe] = useState<any>(null);
  const [follow, setFollow] = useState(() => { try { return localStorage.getItem(FOLLOW_KEY) === '1'; } catch { return false; } });
  const asked = useRef(false); // by the button, now: only then is a missing position worth a message
  const showMe = (on: boolean) => { asked.current = on; setFollow(on); try { localStorage.setItem(FOLLOW_KEY, on ? '1' : '0'); } catch { /* not remembered */ } };
  // Where this device may be located already, the page shows it and opens on it without asking anything.
  const sharing = useSharing();
  useEffect(() => {
    let left = false;
    try { if (localStorage.getItem(FOLLOW_KEY)) return; } catch { /* as if never chosen */ }
    if (sharing.on) { setFollow(true); return; }
    navigator.permissions?.query({ name: 'geolocation' }).then((p) => { if (!left && p.state === 'granted') setFollow(true); }).catch(() => {});
    return () => { left = true; };
  }, []);
  const [edit, setEdit] = useState<any>(null);
  const [focus, setFocus] = useState<any>(null);
  const street = useStreetMap();
  useEffect(() => { loadStreetMapSize(); shareSavedTiles(); }, []);
  const savedSize = (map: string) => street.sizes[map]?.bytes || 0;
  const clearStreet = async (map: string) => {
    const { name } = onlineMap(map)!;
    if (!(await confirmDialog(`Clear what is saved of “${name}”?`, { danger: true, ok: 'Clear', detail: `Deletes the ${sizeLabel(savedSize(map))} of this map saved in this browser, from browsing and from saved areas. It downloads again when you view the map online. Your other maps and places are kept.` }))) return;
    try { await clearStreetMap(map); toast(`${name}: saved areas cleared`); } catch (e) { toastError(e); }
  };
  const clearHub = async (map: string) => {
    const { name } = onlineMap(map)!;
    if (!(await confirmDialog(`Clear Ready’s copy of “${name}”?`, { danger: true, ok: 'Clear', detail: `Deletes the ${sizeLabel(street.hub[map]?.bytes || 0)} of this map kept on Ready for the phones. What is saved in browsers and on phones stays. Areas saved or refreshed from now on are copied to Ready again.` }))) return;
    try { await clearHubTiles(map); toast(`${name}: Ready’s copy cleared`); } catch (e) { toastError(e); }
  };
  const fileRef = useRef<HTMLInputElement>(null);
  usePageContext(`Offline maps page (${maps.length} maps, ${wps.length} waypoints${online || sel ? `, viewing "${online ? onlineMap(online)!.name : sel.name}"` : ''})`);
  (window as any).__units = s.units;

  useEffect(() => {
    const lat = Number(sp.get('lat')), lon = Number(sp.get('lon'));
    if (sp.get('lat') && Number.isFinite(lat) && Number.isFinite(lon)) { setFocus({ lat, lon, z: Number(sp.get('z')) || 14 }); if (!sp.get('place')) setPicked({ lat, lon, pin: true, label: sp.get('label') || undefined }); }
  }, [sp]);
  // The map to open on: the default map (Settings), unless it doesn't reach the place being shown; then an offline map
  // that covers the place, else the first tile map.
  const defaultMap = String(s.default_map ?? '');
  const opened = useRef(false);
  useEffect(() => {
    if (sel && !maps.some((m: any) => m.id === sel.id)) setSel(null);
    if (!sel && maps.length) {
      const tile = maps.filter((m: any) => m.kind !== 'pdf');
      const lat = Number(sp.get('lat')), lon = Number(sp.get('lon'));
      const inside = (b: any) => !!b && lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3];
      const covering = sp.get('lat') ? tile.find((m: any) => inside(m.bounds)) : null;
      const chosen = maps.find((m: any) => String(m.id) === defaultMap);
      const reaches = chosen && (!sp.get('lat') || (chosen.kind === 'pdf' ? inside(chosen.georef?.bounds) : !chosen.bounds || inside(chosen.bounds)));
      setSel((reaches && chosen) || covering || chosen || tile.find((m) => !m.library_id) || tile[0] || maps[0]);
      if (!opened.current && onlineMap(defaultMap)) setOnline(defaultMap);
    }
    if (!opened.current && !maps.length && onlineMap(defaultMap)) setOnline(defaultMap);
    if (maps.length || onlineMap(defaultMap)) opened.current = true;
  }, [maps]);
  // Opened from the Library: the map asked for, as soon as it is in the list.
  const askedMap = useRef<URLSearchParams | null>(null);
  useEffect(() => { if (sp.get('map')) loadMaps(); }, [sp]);
  useEffect(() => {
    const m = askedMap.current !== sp && sp.get('map') && maps.find((x: any) => String(x.id) === sp.get('map'));
    if (m) { askedMap.current = sp; setSel(m); setOnline(''); }
  }, [sp, maps]);
  const makeDefault = (v: string, label: string) =>
    saveSettings({ default_map: v }).then(({ batch }) => toast(v ? `${label} is now the default map` : 'Default map: automatic', { batch })).catch(toastError);
  const DefaultStar = ({ v, label }: { v: string; label: string }) => {
    const on = defaultMap === v;
    return (
      <button className="icon-btn" aria-pressed={on} aria-label={on ? `${label} is the default map (click for automatic)` : `Open ${label} by default`} title={on ? 'Default map: click to go back to automatic' : 'Open this map by default'}
        onClick={(e) => { e.stopPropagation(); makeDefault(on ? '' : v, label); }}>
        <Star size={15} fill={on ? 'currentColor' : 'none'} color={on ? 'var(--accent)' : undefined} />
      </button>
    );
  };
  useEffect(() => {
    if (!follow) return;
    let found = false;
    return watchMe({
      onFix: (p) => { if (p.ha && !found && asked.current) toast('This app does not share live GPS, so this is where Home Assistant last saw your phone', { ms: 6000 }); found = true; setMe(p); },
      onWaiting: (reason) => { if (asked.current) toastError(new Error(reason)); },
      onFail: (reason) => { if (asked.current) toastError(new Error(reason)); setFollow(false); },
    });
  }, [follow]);

  const isHome = (p: { key: string; lat: number; lon: number }) => p.key !== 'home' && s.home_lat != null && Math.abs(p.lat - s.home_lat) < 1e-6 && Math.abs(p.lon - s.home_lon) < 1e-6;
  // A waypoint that a meeting point is linked to shows once, as the meeting point (they share coordinates).
  const places: Place[] = useMemo(() => {
    const linked = new Set(points.map((p: any) => p.waypoint_id).filter((x: any) => x != null));
    const rows: Place[] = [
      ...points.filter((p: any) => p.lat != null && p.lon != null).map((p: any) => ({ key: `mp${p.id}`, name: p.name, lat: p.lat, lon: p.lon, icon: MP_ICON[p.kind] || '📍', collection: 'meeting_points', row: p })),
      ...wps.filter((w: any) => !linked.has(w.id)).map((w: any) => ({ key: `wp${w.id}`, name: w.name, lat: w.lat, lon: w.lon, icon: WP_ICON[w.kind] || '📍', collection: 'waypoints', row: w })),
    ];
    // Home set at a meeting point or waypoint shows once, as that place.
    const atHome = s.home_lat != null && rows.some((p) => isHome(p));
    return [...(s.home_lat != null && !atHome ? [{ key: 'home', name: 'Home', lat: s.home_lat, lon: s.home_lon, icon: '🏠' }] : []), ...rows];
  }, [points, wps, s.home_lat, s.home_lon]);
  const people = usePeople();
  const others = useMemo(() => people.filter((p) => p.id !== myDevice()), [people]);
  usePeopleUpdates();
  useEffect(() => {
    if (!selected?.person) return;
    const p = others.find((x) => x.id === selected.key);
    if (!p) setSelected(null);
    else if (p !== selected.person) setSelected({ ...selected, name: p.name, lat: p.lat, lon: p.lon, person: p });
  }, [others]);
  const setHome = (p: { lat: number; lon: number } | null, msg: string) =>
    saveSettings({ home_lat: p ? Number(p.lat.toFixed(6)) : null, home_lon: p ? Number(p.lon.toFixed(6)) : null }).then(({ batch }) => toast(msg, { batch })).catch(toastError);
  const linkedWp = (p: Place) => (p.collection === 'meeting_points' && p.row.waypoint_id != null ? wps.find((x: any) => x.id === p.row.waypoint_id) : null);
  // Opened from a meeting point (Comms page): select it once it is loaded.
  const shownPlace = useRef('');
  useEffect(() => {
    const key = sp.get('place');
    if (!key || shownPlace.current === sp.toString()) return;
    const p = places.find((x) => x.key === key);
    if (p) { shownPlace.current = sp.toString(); setSelected(p); setPicked(null); }
  }, [sp, places]);
  // Keep the selected place's card current; close it when the place is deleted. A linked waypoint is not in
  // places (it shows as its meeting point), so it stays selected while its waypoint row exists.
  useEffect(() => {
    if (!selected?.row) return;
    const p = places.find((x) => x.key === selected.key);
    if (p) { if (p !== selected) setSelected(p); return; }
    const w = selected.collection === 'waypoints' && wps.find((x: any) => x.id === selected.row.id);
    if (!w) setSelected(null);
  }, [places]);

  const onFiles = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    setProgress(0);
    try {
      const m = await uploadInPieces('/maps/uploads', f, setProgress);
      await loadMaps();
      setSel(m);
      toast(m.kind === 'pdf' ? (m.georef ? `Added "${m.name}" (georeferenced: your position shows on it)` : `Added "${m.name}" (not georeferenced: no GPS position on it)`) : `Added "${m.name}"`);
    } catch (e) { toastError(e); } finally { setProgress(null); if (fileRef.current) fileRef.current.value = ''; }
  };
  const remove = async (m: any) => {
    if (!(await confirmDialog(`Delete the map "${m.name}"?`, { danger: true, ok: 'Delete', detail: `The ${sizeLabel(m.size)} file is removed from the server${m.library_id ? ', and from the Library' : ''}. This cannot be undone.` }))) return;
    try { await api(`/maps/${m.id}`, { method: 'DELETE' }); await loadMaps(); toast('Map deleted'); } catch (e) { toastError(e); }
  };
  const view = online || sel;
  const pin = useMemo(() => (picked?.pin ? picked : null), [picked]);
  /** Shows a searched position with a pin, on a map that covers it. */
  const goTo = (p: { lat: number; lon: number }) => {
    const covers = (m: any) => { const b = m.kind === 'pdf' ? m.georef?.bounds : m.bounds; return m.kind === 'pdf' && !b ? false : !b || (p.lon >= b[0] && p.lon <= b[2] && p.lat >= b[1] && p.lat <= b[3]); };
    if (!isOnline(view) && !covers(view)) {
      const other = maps.find((m: any) => m.kind !== 'pdf' && m.bounds && covers(m));
      show(other ? String(other.id) : ONLINE_MAPS[0].id);
      toast(`Not on “${view.name}”: shown on “${other ? other.name : ONLINE_MAPS[0].name}”`);
    }
    setSelected(null); setPicked({ ...p, pin: true }); setFocus({ ...p, z: 14, menu: true });
  };
  const show = (v: string) => { const m = maps.find((x: any) => String(x.id) === v); if (m) setSel(m); setOnline(m ? '' : v); setFocus(null); };
  // Also on the map itself, so it can be changed in fullscreen and on a phone, where the list is far below.
  const picker = <>
    <select className="select map-select" aria-label="Map shown" title="Choose the map" value={online || String(sel?.id ?? '')} onChange={(e) => show(e.target.value)}>
      <optgroup label="Online, saved as you browse">{ONLINE_MAPS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</optgroup>
      {maps.length > 0 && <optgroup label="Your maps">{maps.map((m: any) => <option key={m.id} value={String(m.id)}>{m.name}</option>)}</optgroup>}
    </select>
    <MapSearch onFound={(p) => goTo(p)} />
  </>;
  const round = (p: { lat: number; lon: number }) => ({ lat: Number(p.lat.toFixed(6)), lon: Number(p.lon.toFixed(6)) });
  const homeAt = s.home_lat != null && s.home_lon != null ? { lat: s.home_lat, lon: s.home_lon } : null;
  const pdfPage = useRef<(() => Promise<any>) | null>(null);
  const src = useMemo(() => {
    if (!view) return null;
    if (isOnline(view)) return streetSource(view);
    if (view.kind === 'pdf') return view.georef ? pdfSource(view, () => { if (!pdfPage.current) throw new Error('The PDF is still loading.'); return pdfPage.current(); }) : null;
    return mapSource(view, (l) => classify(l) === 'road' && !/rail|name|label/i.test(l));
  }, [isOnline(view) ? view : view?.id]);
  const planner = usePlanner(src);
  /** From my position when it is shown, else from home (unless that is where it goes), else it asks. */
  const routeTo = (p: { lat: number; lon: number }) => {
    const from = me ? { lat: me.lat, lon: me.lon } : homeAt && Math.abs(homeAt.lat - p.lat) + Math.abs(homeAt.lon - p.lon) > 1e-5 ? homeAt : null;
    planner.routeTo({ lat: p.lat, lon: p.lon }, from);
    setPicked(null); setSelected(null);
  };
  const showLine = (line: { lat: number; lon: number }[]) => {
    const la = line.map((q) => q.lat), lo = line.map((q) => q.lon);
    setFocus({ fit: [[Math.min(...lo), Math.min(...la)], [Math.max(...lo), Math.max(...la)]] });
  };
  const addAt = (k: AddKind, p: { lat: number; lon: number }) => {
    if (k === 'route') { routeTo(p); return; }
    if (k === 'send') { send(p, pin && pin.lat === p.lat && pin.lon === p.lon ? pin.label : ''); return; }
    if (k === 'home') { saveSettings({ home_lat: round(p).lat, home_lon: round(p).lon }).then(({ batch }) => { toast('Home set', { batch }); setPicked(null); }).catch(toastError); return; }
    setEdit({ c: k === 'waypoint' ? 'waypoints' : 'meeting_points', r: round(p) });
  };
  const moveTo = (place: Place, p: { lat: number; lon: number }) => {
    const q = round(p);
    // A place used as home takes home along, so they stay one place.
    const done = place.key === 'home' ? saveSettings({ home_lat: q.lat, home_lon: q.lon })
      : isHome(place) ? updateRow(place.collection!, place.row.id, q).then(({ batch }) => saveSettings({ home_lat: q.lat, home_lon: q.lon }, batch))
      : updateRow(place.collection!, place.row.id, q);
    done.then(({ batch }: any) => { toast(`Moved ${place.name}`, { batch }); if (selected?.key === place.key) setSelected({ ...place, ...q }); }).catch(toastError);
  };
  const onPlace = (a: PlaceAction, p: Place) => {
    if (a === 'route') { routeTo(p); return; }
    if (a === 'send') { send(p, p.name); return; }
    if (a === 'edit') { setEdit({ c: p.collection, r: p.row }); return; }
    setSelected(null);
    if (!p.row) { setHome(null, 'Home removed from the map'); return; }
    deleteRow(p.collection!, p.row.id).then(({ batch }) => toast(`Deleted ${p.name}`, { batch })).catch(toastError);
  };
  // Rendered inside the map frame, so the form also shows over a fullscreen map.
  const form = edit && (edit.c === 'meeting_points'
    ? <MeetingPointForm record={edit.r.id ? edit.r : undefined} defaults={edit.r.id ? {} : edit.r} onClose={() => setEdit(null)} onSaved={() => { setPicked(null); }} />
    : <RecordForm collection={edit.c} record={edit.r.id ? edit.r : undefined} defaults={edit.r.id ? {} : edit.r} onClose={() => setEdit(null)} onSaved={() => { setPicked(null); }} />);
  const pt = picked || (selected ? { lat: selected.lat, lon: selected.lon } : null);
  const ptMgrs = pt ? (() => { try { return C.toMgrs(pt).mgrs; } catch { return null; } })() : null;
  const fromHome = pt && s.home_lat != null && selected?.key !== 'home' && !(selected && isHome(selected)) ? C.distanceBearing({ lat1: s.home_lat, lon1: s.home_lon, lat2: pt.lat, lon2: pt.lon }) : null;
  const imp = s.units === 'imperial';

  const savingBar = street.saving && (
    <div className="card tight map-progress">
      <div className="row small"><span className="grow">Saving {onlineMap(street.saving.map)!.name}: {street.saving.done} of {street.saving.total} tiles…</span><button className="btn sm ghost" onClick={cancelSaving}>Stop</button></div>
      <Bar value={street.saving.done / street.saving.total} />
    </div>
  );

  return (
    <div className="page">
      <PageHead eyebrow={<><MapIcon size={14} /> Plan</>} title="Offline maps" sub="Maps that work without internet: street, topographic, dark and satellite maps, saved as you browse them, maps from the Library, and your own MBTiles, PMTiles and map PDFs, served by Ready. Meeting points and waypoints show on them, and so does your GPS position."
        actions={<>
          <button className={`btn ${follow ? 'primary' : ''}`} onClick={() => showMe(!follow)}><LocateFixed size={16} /> {follow ? (me ? [me.acc != null && `±${Math.round(me.acc)} m`, me.ha && me.at && ago(new Date(me.at).toISOString())].filter(Boolean).join(' · ') || 'Position shown' : 'Locating…') : 'Show my position'}</button>
          <button className="btn primary" onClick={() => fileRef.current?.click()} disabled={progress != null}><Upload size={16} /> Add map</button>
          <input ref={fileRef} type="file" accept=".mbtiles,.pmtiles,.pdf,application/pdf" hidden onChange={(e) => onFiles(e.target.files)} />
        </>} />
      {progress != null && <div className="card tight" style={{ marginBottom: 16 }}><div className="small">Uploading… {Math.round(progress * 100)} %{progress >= 1 ? ' — checking the file' : ''}</div><Bar value={progress} /></div>}

      {sp.get('chat') && <div className="card tight row" role="status" style={{ marginBottom: 16, gap: 8 }}><Send size={16} /><span className="grow">Tap a place or any spot on the map, then <b>Send in Messages</b>.</span><Link className="btn sm ghost" to={`/messages?chat=${encodeURIComponent(sp.get('chat')!)}`}>Cancel</Link></div>}

      <div className="maps-layout">
        <div className="col" style={{ gap: 16, minWidth: 0 }}>
          {!view && savingBar}
          {view ? <MapFrame above={savingBar} below={planner.open && src && <RouteBar planner={planner} me={me ? { lat: me.lat, lon: me.lon } : null} home={homeAt} />}>{isOnline(view) || view.kind !== 'pdf'
            ? <TileMap planner={planner} picker={picker} source={view} home={homeAt} places={places} people={others} me={me} pin={pin} focus={focus} onPick={(p) => { setPicked(p); setSelected(null); }} onSelect={(p) => { setSelected(p); setPicked(null); }} onAdd={addAt} onMove={moveTo} onPlace={onPlace} />
            : <PdfMap planner={planner} picker={picker} page={pdfPage} m={view} places={places} people={others} home={homeAt} me={me} pin={pin} focus={focus} onPick={(p) => { setPicked(p); setSelected(null); }} />}
            {form}</MapFrame>
            : <div className="card"><Empty icon="🗺️" title="No offline maps yet" text="Add an .mbtiles or .pmtiles tile set or a map PDF (GeoPDFs from USGS, Avenza or QGIS show your position). See “Where to get maps” for free sources." action={<div className="row wrap"><button className="btn primary" onClick={() => fileRef.current?.click()}><Upload size={16} /> Add map</button><button className="btn" onClick={() => show('online')}><Globe size={16} /> Use the street map</button></div>} /></div>}
        </div>

        <div className="col" style={{ gap: 16, minWidth: 0 }}>
          {pt && (
            <div className="card col" style={{ gap: 8 }}>
              <div className="row"><h3 className="grow">{selected ? <>{selected.icon} {selected.name}</> : picked?.label || (picked?.pin ? 'Position' : 'Picked point')}</h3><button className="icon-btn" aria-label="Close" onClick={() => { setPicked(null); setSelected(null); }}><X size={16} /></button></div>
              <div className="small num">{pt.lat.toFixed(6)}, {pt.lon.toFixed(6)}</div>
              {ptMgrs && <div className="small num">MGRS {ptMgrs}</div>}
              {selected?.person && <div className="small muted">{personDetail(selected.person)}{selected.person.alt != null ? ` · altitude ${fmtNum(imp ? selected.person.alt * 3.28084 : selected.person.alt, 0)} ${imp ? 'ft' : 'm'}` : ''}</div>}
              {fromHome && <div className="small muted">{imp ? `${fmtNum(fromHome.miles, 2)} mi` : `${fmtNum(fromHome.km, 2)} km`} from home, bearing {fromHome.bearing_true}° true{s.magnetic_declination != null ? ` (${C.magneticBearing({ bearing: fromHome.bearing_true, declination: s.magnetic_declination }).result}° magnetic)` : ''}</div>}
              <div className="row wrap" style={{ gap: 6 }}>
                {selected?.person ? null : selected?.key === 'home' ? <>
                  <span className="tiny muted" style={{ width: '100%' }}>Home is your home location (Settings), not a waypoint. Tap it on the map and choose Move to move it, or use a meeting point or waypoint as home instead.</span>
                  <button className="btn sm ghost danger" onClick={() => { setHome(null, 'Home removed from the map'); setSelected(null); }} title="Clear the home location; distances from home and sunrise times need it">Remove home</button>
                </> : selected?.row ? <>
                  <button className="btn sm" onClick={() => setEdit({ c: selected.collection, r: selected.row })}>Edit</button>
                  {isHome(selected) ? <span className="badge">🏠 Home</span> : <button className="btn sm ghost" onClick={() => setHome(selected, `${selected.name} is now home`)}><Home size={14} /> Use as home</button>}
                  {selected.collection === 'meeting_points' && selected.row.waypoint_id != null && (() => { const w = wps.find((x: any) => x.id === selected.row.waypoint_id); return w ? <button className="btn sm ghost" onClick={() => setEdit({ c: 'waypoints', r: w })}>{WP_ICON[w.kind] || '📍'} Edit waypoint</button> : null; })()}
                  {selected.collection === 'waypoints' && <button className="btn sm ghost" onClick={() => setEdit({ c: 'meeting_points', r: { name: selected.row.name, waypoint_id: selected.row.id } })} title="Make this waypoint a meeting point (they stay linked)">Make meeting point</button>}
                </> : <>
                  <button className="btn sm primary" onClick={() => setEdit({ c: 'waypoints', r: { lat: Number(pt.lat.toFixed(6)), lon: Number(pt.lon.toFixed(6)), ...(picked?.label ? { name: picked.label } : {}) } })}><Plus size={14} /> Waypoint here</button>
                  <button className="btn sm" onClick={() => setEdit({ c: 'meeting_points', r: { lat: Number(pt.lat.toFixed(6)), lon: Number(pt.lon.toFixed(6)) } })}>Meeting point here</button>
                  <button className="btn sm ghost" onClick={() => setHome(pt, 'Home set')}><Home size={14} /> Set home</button>
                </>}
                {src && <button className="btn sm" onClick={() => routeTo(pt)}><RouteIcon size={14} /> Route to here</button>}
                {!selected?.person && <button className="btn sm" onClick={() => send(pt, selected?.name || picked?.label)}><Send size={14} /> Send in Messages</button>}
              </div>
            </div>
          )}

          <PeopleCard me={me} detail={personDetail} onShare={() => setFollow(true)} onShow={(p) => { setSelected({ key: p.id, name: p.name, lat: p.lat, lon: p.lon, icon: '', person: p }); setPicked(null); setFocus({ lat: p.lat, lon: p.lon, z: 15 }); }} />

          <div className="card flush">
            <div className="card-head" style={{ padding: '16px 16px 4px' }}><h2><Layers size={17} style={{ verticalAlign: -3 }} /> Maps</h2></div>
            <div className="rows">
              {maps.map((m: any) => (
                <div key={m.id} role="button" tabIndex={0} aria-pressed={!online && sel?.id === m.id} className={`item-row ${!online && sel?.id === m.id ? 'active' : ''}`} style={{ cursor: 'pointer', ...(!online && sel?.id === m.id ? { background: 'var(--accent-soft)' } : {}) }}
                  onClick={() => { show(String(m.id)); }} onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); show(String(m.id)); } }}>
                  <div className="icon-tile" style={{ width: 34, height: 34 }}>{m.kind === 'pdf' ? <FileText size={16} /> : <MapIcon size={16} />}</div>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="title ellipsis" title="Double-click the name to rename"><InlineEdit value={m.name} onSave={(v) => api(`/maps/${m.id}`, { method: 'PATCH', body: { name: v } }).then(loadMaps).catch(toastError)} /></div>
                    <div className="meta"><span>{m.kind === 'pdf' ? (m.georef ? 'GeoPDF' : 'PDF') : `${m.kind === 'zim' ? 'Kiwix' : m.kind} · ${m.format === 'pbf' ? 'vector' : m.format}`}</span>{m.kind !== 'pdf' && <span>zoom {m.minzoom}–{m.maxzoom}</span>}<span>{sizeLabel(m.size)}</span></div>
                  </div>
                  {m.library_id && <Link className="icon-btn" to={`/library/${m.library_id}?details=1`} onClick={(e) => e.stopPropagation()} aria-label={`${m.name} in the Library`} title="From the Library: see its details"><LibraryIcon size={15} /></Link>}
                  <DefaultStar v={String(m.id)} label={`"${m.name}"`} />
                  <button className="icon-btn" aria-label={`Delete ${m.name}`} onClick={(e) => { e.stopPropagation(); remove(m); }}><Trash2 size={15} /></button>
                </div>
              ))}
              {ONLINE_MAPS.map((m) => (
                <div key={m.id} role="button" tabIndex={0} aria-pressed={online === m.id} className="item-row" style={{ cursor: 'pointer', ...(online === m.id ? { background: 'var(--accent-soft)' } : {}) }}
                  onClick={() => show(m.id)} onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); show(m.id); } }}>
                  <div className="icon-tile" style={{ width: 34, height: 34 }}><Globe size={16} /></div>
                  <div className="grow"><div className="title">{m.name} ({m.by})</div><div className="meta"><span>{m.about[0].toUpperCase() + m.about.slice(1)}</span><span>{savedSize(m.id) ? `${sizeLabel(savedSize(m.id))} saved here` : 'Saved here as you browse'}</span></div></div>
                  <DefaultStar v={m.id} label={`"${m.name}"`} />
                </div>
              ))}
              {online && <div className="col small" style={{ gap: 8, padding: '4px 16px 14px' }}>
                <span className="muted">Areas you view stay available without internet, and are refreshed monthly. To save more at once, use the <Download size={13} style={{ verticalAlign: -2 }} aria-label="download" /> button on the map. New areas come from {onlineMap(online)!.by}, which sees the area you look at. Each map is saved separately. What is saved here is also copied to Ready{street.hub[online]?.count ? ` (${sizeLabel(street.hub[online].bytes)} from all browsers)` : ''}, where the Android app can take it, without internet too.</span>
                <div><button className="btn sm ghost danger" onClick={() => clearStreet(online)} disabled={!!street.saving || !street.sizes[online]?.count}><Trash2 size={14} /> Clear saved areas of this map</button>
                  {!!street.hub[online]?.count && <button className="btn sm ghost danger" onClick={() => clearHub(online)}><Trash2 size={14} /> Clear Ready’s copy</button>}</div>
              </div>}
            </div>
          </div>

          <div className="card flush">
            <div className="card-head" style={{ padding: '16px 16px 4px' }}><h2>Places</h2><button className="btn sm" onClick={() => setEdit({ c: 'waypoints', r: {} })}><Plus size={14} /> Waypoint</button></div>
            {places.length === 0 ? <p className="small muted" style={{ padding: '4px 16px 16px' }}>Tap the map to add a waypoint (water source, cache, shelter…) or give your meeting points coordinates.</p> : (
              <div className="rows">{places.map((p) => (
                <div key={p.key} className="item-row" style={{ cursor: 'pointer' }} onClick={() => { setSelected(p); setPicked(null); setFocus({ lat: p.lat, lon: p.lon, z: 14 }); }}>
                  <span style={{ fontSize: 20 }}>{p.icon}</span>
                  <div className="grow"><div className="title">{p.name}{isHome(p) && <span className="badge" style={{ marginLeft: 6 }}>🏠 Home</span>}</div><div className="meta num"><span>{(() => { try { return C.toMgrs({ ...p, digits: 4 }).mgrs; } catch { return `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`; } })()}</span>{linkedWp(p) && <span>waypoint: {linkedWp(p).name}</span>}</div></div>
                  {linkedWp(p) && <button className="btn sm ghost" onClick={(e) => { e.stopPropagation(); setEdit({ c: 'waypoints', r: linkedWp(p) }); }} title="Edit or delete the waypoint this meeting point is linked to">{WP_ICON[linkedWp(p).kind] || '📍'} Waypoint</button>}
                </div>
              ))}</div>
            )}
            {points.some((p: any) => p.lat == null) && <p className="tiny muted" style={{ padding: '4px 16px 14px' }}>{points.filter((p: any) => p.lat == null).length} meeting point(s) are not on the map yet: give them an address or link a waypoint on the Comms page, or pick a waypoint here and use “Make meeting point”.</p>}
          </div>

          <RoutesCard planner={planner} canPlan={!!src} onShow={showLine} />

          <details className="card small">
            <summary className="strong" style={{ cursor: 'pointer' }}>Where to get maps</summary>
            <div className="col mt-8" style={{ gap: 8 }}>
              <div><b>Maps of whole countries:</b> in the <Link to="/library">Library</Link>, tap <b>Add</b>, open <b>Kiwix catalog</b> and search for “map” and the country. Once downloaded, it is listed here, with street and place names. Some countries take several GB.</div>
              <div><b>Topographic map PDFs (US):</b> USGS US Topo and historical maps are free GeoPDFs from the USGS National Map / TopoView. Many park, forest and county evacuation maps are PDFs too.</div>
              <div><b>PMTiles extracts:</b> the Protomaps project offers a free daily OpenStreetMap build; the <code>pmtiles extract</code> command cuts out just your region (vector tiles).</div>
              <div><b>MBTiles:</b> QGIS (Processing → “Generate XYZ tiles (MBTiles)”) turns any map layer into a raster tile set; MOBAC and similar tools also export .mbtiles. Respect each tile provider's terms.</div>
              <div><b>Your own scans:</b> georeference a scanned paper map in QGIS and export it as a GeoPDF or MBTiles.</div>
              <div className="muted">Vector tiles are drawn with a simple built-in style and no text labels (there are no fonts offline), except those of Kiwix maps, which bring their own. Raster tiles and PDFs keep their own labels. Maps are stored in Ready's data folder ({maps.length ? sizeLabel(maps.reduce((t: number, m: any) => t + m.size, 0)) : '0 MB'} now) and are not in the JSON backup; under Home Assistant they are part of its backups, so mind their size.</div>
              <div className="muted">Your position needs a secure connection (https or localhost) and location permission. It stays on your device unless you turn on <b>Share my position</b>.</div>
            </div>
          </details>
        </div>
      </div>
      {!view && form}
    </div>
  );
}

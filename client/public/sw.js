// App-shell cache so the planner opens instantly (and the last-loaded data stays readable) when offline.
// Offline-map tiles and map PDFs go in their own cache-first store: map ids are never reused, so a cached
// tile can't belong to a different map, and viewed areas keep working with the server unreachable.
const CACHE = 'ready-shell-v3';
const TILES = 'ready-tiles-v1';
// Library files and pages can be huge, and the reader shows them in a frame: they never go through the caches here.
const LIBRARY_RE = /\/api\/library\/(\d+\/(file|content|cover|titles|text)|search|kiwix)(\/|$)/;
const MAP_RE = /\/api\/maps\/\d+\/(tiles|file|part)(\/|$)/;
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/icon.svg', '/manifest.webmanifest'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== TILES).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (/\/api\/(events|changes|people)$/.test(url.pathname) || url.pathname.startsWith('/oauth') || url.pathname.startsWith('/api/tiles')) return;
  // The vault and backups never stay in the browser: these answers are readable, whatever the vault does on the server.
  if (/^\/api\/(vault|export)(\/|$)/.test(url.pathname)) return;
  if (LIBRARY_RE.test(url.pathname) || /\/get-app(\/|$)/.test(url.pathname)) return;
  if (MAP_RE.test(url.pathname) && !e.request.headers.has('range')) {
    e.respondWith(caches.open(TILES).then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
      if (r.status === 200) c.put(e.request, r.clone()).catch(() => {});
      return r;
    }))));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    // Network first; fall back to the last good response for read-only data.
    e.respondWith(fetch(e.request).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request).then((r) => r || new Response(JSON.stringify({ error: 'Offline' }), { status: 503, headers: { 'content-type': 'application/json' } }))));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; })));
    return;
  }
  // Navigations: network first, cached shell when offline.
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put('/', copy)); } return r; }).catch(() => caches.match('/')));
  }
});

// A message came while Ready may be closed (server/push.mjs). With Ready on screen, the page decides (client/src/lib/notify.ts).
self.addEventListener('push', (e) => {
  let n;
  try { n = e.data.json(); } catch { return; }
  e.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (pages.some((p) => p.visibilityState === 'visible')) return;
    const tag = `ready-message-${n.chat}`;
    const old = await self.registration.getNotifications({ tag });
    // An open page was first: shown again without a sound, as browsers want something shown for each push.
    const known = old.some((o) => o.data && o.data.uid === n.uid);
    await self.registration.showNotification(n.title, { body: n.body, tag, data: n, renotify: !known, silent: known, icon: '/icon-192.png' });
  })());
});
self.addEventListener('notificationclick', (e) => {
  const n = e.notification.data;
  e.notification.close();
  if (!n || !n.chat) return;
  e.waitUntil((async () => {
    const [page] = await self.clients.matchAll({ type: 'window' });
    if (!page) return self.clients.openWindow(`/messages?chat=${encodeURIComponent(n.chat)}`);
    page.postMessage({ type: 'ready-open-chat', chat: n.chat });
    return page.focus();
  })());
});

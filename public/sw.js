// Customer app (the website installed on a phone). Keeps the website's pages, scripts, styles and images on the
// device so the app opens without internet (prices, hours, the team, the last booking). Booking and paying still
// need internet. The staff dashboard has its own worker (r3al-hq-7m2k/sw.js) and is never touched here.
//  - pages: from the internet first, the saved copy when offline
//  - versioned files (?v=...): the saved copy (a new version has a new address)
//  - other files, fonts and the Firebase library: the saved copy right away, refreshed in the background
const CACHE = 'rb-site-v1';
const SHELL = ['./', 'booking.html', 'account.html', 'receipt.html', 'app.webmanifest', 'assets/icons/app-192.png', 'assets/logo.png', 'assets/logo-192.png'];
const DASH = '/r3al-hq-7m2k/';
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL).catch(() => {}))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('rb-site-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
const keep = (req, res) => { if (res && (res.ok || res.type === 'opaque')) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {}); } return res; };
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url), same = url.origin === location.origin;
  if (same && url.pathname.includes(DASH)) return; // the dashboard looks after itself
  // only our own files, the Firebase library and fonts; never the database, payments or sign-in traffic
  if (!same && !/^(www\.gstatic\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(url.hostname)) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => keep(req, r)).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./'))));
    return;
  }
  if (same && url.searchParams.has('v')) { e.respondWith(caches.match(req).then(r => r || fetch(req).then(x => keep(req, x)))); return; }
  e.respondWith(caches.match(req).then(hit => { const net = fetch(req).then(x => keep(req, x)).catch(() => hit); return hit || net; }));
});

// Phone notifications for clients (booking confirmed, reminders, changes, "you're next" in the walk-in queue).
// Tapping one opens the booking.
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_) { d = { notification: { title: 'REAL Barbers', body: e.data ? e.data.text() : '' } }; }
  const n = d.notification || d.data || {}, link = (d.data && d.data.link) || (d.fcmOptions && d.fcmOptions.link) || './';
  e.waitUntil(self.registration.showNotification(n.title || 'REAL Barbers', { body: n.body || '', icon: 'assets/icons/app-192.png', badge: 'assets/favicon-64.png', tag: (d.data && d.data.tag) || undefined, data: { link } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const link = new URL((e.notification.data && e.notification.data.link) || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => { const w = ws.find(x => x.url.startsWith(self.registration.scope) && !x.url.includes(DASH)); if (w) { w.navigate(link).catch(() => {}); return w.focus(); } return self.clients.openWindow(link); }));
});

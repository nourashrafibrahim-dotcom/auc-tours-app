// Guide app offline shell: the app's own files are kept on the phone, so it opens without signal.
// Network first: with signal the phone always gets the latest files (and refreshes its copy); without signal it uses the copy.
// Only the guide app's files are handled. API calls are never cached here: the app keeps its own saved copy of the trip.
const CACHE = 'auc-guide-shell-v1';
const SHELL = ['/guide.html', '/assets/app.css', '/assets/guide.js', '/assets/common.js', '/assets/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('auc-guide-shell-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  const key = u.pathname === '/guide' ? '/guide.html' : u.pathname;
  if (!SHELL.includes(key)) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
    return r;
  }).catch(() => caches.match(key).then((hit) => hit || Response.error())));
});

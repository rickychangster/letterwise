// Letterwise service worker: lets the installed app open fast and work offline.
// - The page itself: network first, so updates arrive when you're online, but
//   after 3 seconds without an answer the saved copy is used, so a weak
//   connection doesn't leave you staring at a blank screen.
// - Word lists and icons (large, rarely change): the saved copy right away,
//   refreshed in the background.
// - Google Fonts: saved copy, refreshed in the background.
const CACHE = 'letterwise-v1';
const FONTS = 'letterwise-fonts-v1';
const CORE = ['./', './index.html', './dict.json', './hyphen.json', './hyphen-gb.json', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png',
  './privacy.html', './support.html', './licenses.html'];
const PAGE_TIMEOUT = 3000;

self.addEventListener('install', e => {
  // Cache what we can; one missing file shouldn't stop the app working offline.
  e.waitUntil(caches.open(CACHE)
    .then(c => Promise.allSettled(CORE.map(u => c.add(u))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('letterwise') && k !== CACHE && k !== FONTS).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function fromCache(req) {
  return caches.match(req, { ignoreSearch: true })
    .then(hit => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined));
}

function networkFirst(req, timeout) {
  return new Promise(resolve => {
    let settled = false;
    const finish = res => { if (!settled && res) { settled = true; clearTimeout(timer); resolve(res); } };
    const timer = timeout ? setTimeout(() => fromCache(req).then(finish), timeout) : 0;
    fetch(req)
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        finish(res);
      })
      .catch(() => fromCache(req).then(hit => finish(hit || Response.error())));
  });
}

async function cacheThenRefresh(e, req, cacheName) {
  const c = await caches.open(cacheName);
  const hit = await c.match(req, { ignoreSearch: true });
  const net = fetch(req)
    .then(res => { if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res; })
    .catch(() => hit || Response.error());
  if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
  return net;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (/\/(dict|hyphen|hyphen-gb)\.json$|\/icons\//.test(url.pathname)) e.respondWith(cacheThenRefresh(e, req, CACHE));
    else e.respondWith(networkFirst(req, req.mode === 'navigate' ? PAGE_TIMEOUT : 0));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(cacheThenRefresh(e, req, FONTS));
  }
});

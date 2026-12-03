'use strict';
// Keeps Rightly Dividing working offline. The cache name changes with every release.
const CACHE = 'sts-1.7.29-d785bc2183';
const SHELL = ["./", "CHANGELOG.html", "data/basemap.json", "data/brand-bg.jpg", "data/gospel.json", "data/lex-greek.json", "data/lex-hebrew.json", "data/journeys.json", "data/landmarks.json", "data/phrases.json", "data/relief.jpg", "data/tidwell.json", "data/votd.json", "features.js", "home.js", "icon-180.png", "icon-192.png", "icon-512.png", "index.html", "lib/cjs-shim.js", "lib/db.js", "lib/docx.js", "lib/jszip.min.js", "lib/sql-wasm-browser.js", "lib/sql-wasm-browser.wasm", "listen.js", "marks.js", "manifest.webmanifest", "maps.js", "reader.js", "refparse.js", "robots.txt", "study.js", "styles.css", "tools.js", "tsk-web.js", "walk.js", "web.css", "web.js"];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('sts-') && k !== CACHE && k !== 'sts-db' && k !== 'sts-audio' && k !== 'sts-media').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const u = new URL(e.request.url);
  // only this app's own files; the chapter audio lives on sister sites and keeps its own cache
  if (!u.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  if (u.pathname.includes('/media/')) return; // the full tour video streams from the site and is not kept offline
  // the page itself and its manifest come fresh from the site when online (so the Home Screen name and icon are
  // always the current ones), and from the phone when offline
  // (1.7.7: only the app's own page is kept as the start page; opening another file, such as What's New, keeps it
  // under its own name instead of in the app's place)
  const scope = new URL(self.registration.scope).pathname;
  const appPage = u.pathname === scope || u.pathname === `${scope}index.html`;
  if (appPage || /\/manifest\.webmanifest$/.test(u.pathname)) {
    const key = appPage ? './' : e.request;
    e.respondWith(fetch(e.request, { cache: 'no-store' }).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(key, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(key, { ignoreSearch: true })));
    return;
  }
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await caches.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(e.request);
    if (res.ok && !/tsk-db-/.test(e.request.url)) c.put(e.request, res.clone());
    return res;
  }));
});

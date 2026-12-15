// Offline support: the app shell is cached; data lives in IndexedDB.
// __CACHE__ is set by build.mjs from the shell's contents, so every build replaces the old copy.
declare const self: ServiceWorkerGlobalScope;
declare const __CACHE__: string;

const CACHE = __CACHE__;
const SHELL = ['/', '/index.html', '/style.css', '/app.js', '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Network first (so updates show up right away when the PC is reachable), cache as fallback.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname === '/mcp') return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 2500);
      const res = await fetch(e.request, { signal: ctl.signal });
      clearTimeout(t);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cache.match(e.request, { ignoreSearch: true })) || (await cache.match('/index.html')) || Response.error();
    }
  })());
});

// Push notifications from the PC (budget alerts, the log reminder): see internal/server/notify.go.
interface PushMsg { title: string; body?: string; tag?: string; url?: string }
self.addEventListener('push', e => {
  let m: PushMsg;
  try { m = e.data?.json() as PushMsg; } catch { m = { title: 'Pennylope', body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(m?.title || 'Pennylope', {
    body: m?.body, tag: m?.tag, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', data: { url: m?.url || '/#/' },
  }));
});
// Tapping one opens the app (or the open window) on the page it is about.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data as { url?: string } | null)?.url || '/#/', location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins.find(c => new URL(c.url).origin === location.origin) as WindowClient | undefined;
    if (w) { await w.focus(); return void w.navigate(url).catch(() => {}); }
    await self.clients.openWindow(url);
  })());
});

export {};

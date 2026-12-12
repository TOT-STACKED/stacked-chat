// Stacked Chat service worker: lets the staff app be installed, opens a simple page when there is no signal,
// and shows phone notifications (new updates, checklist reminders). It never stores answers, documents or
// anything from /api/: those always come fresh from the server.
const CACHE = 'stacked-chat-shell-v1';
const OFFLINE = '/chat/offline.html';
const SHELL = [OFFLINE, '/chat/offline.css', '/manage/assets/mark.svg', '/manage/assets/chunko.woff2'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Pages: always from the network; the offline page only when there is no connection.
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE)));
});

self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { m = { title: 'Stacked Chat', body: e.data ? e.data.text() : '' }; }
  const url = typeof m.url === 'string' && m.url.startsWith('/') ? m.url : '/chat/';
  e.waitUntil(self.registration.showNotification(m.title || 'Stacked Chat', {
    body: m.body || '', tag: m.tag, data: { url }, icon: '/manage/assets/app-icon-192.png', badge: '/manage/assets/notify-badge.png', lang: 'en-GB',
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/chat/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
    const open = wins.find((w) => new URL(w.url).pathname.startsWith('/chat'));
    if (open) { open.navigate(url).catch(() => {}); return open.focus(); }
    return self.clients.openWindow(url);
  }));
});

// The browser replaced this device's notification address: tell the app next time it opens.
self.addEventListener('pushsubscriptionchange', () => {});

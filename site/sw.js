// Service worker: abre o painel e a página de agendamento mesmo sem internet.
// Os dados continuam vindo do Firebase (que tem cache offline próprio).
const VERSION = 'jz-v3.3.0-marca';
const SHELL = [
  './', './index.html', './agendar.html', './manifest.webmanifest', './agendar.webmanifest',
  './assets/css/base.css', './assets/css/app.css', './assets/css/agendar.css',
  './assets/img/icon.svg', './assets/img/icon-192.png', './assets/img/icon-512.png',
  './assets/img/favicon.svg', './assets/img/apple-touch-icon.png', './assets/img/badge-96.png',
  './assets/img/brand/simbolo-justo.svg', './assets/img/brand/logo.svg',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  const fonts = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  const sdk = url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/');
  if (!same && !fonts && !sdk) return; // Firestore, Auth etc. nunca passam pelo cache
  // páginas e código: rede primeiro (sempre a versão nova), cache se estiver offline
  if (same) {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then((r) => r || caches.match('./index.html'))));
    return;
  }
  // fontes e SDK versionado: cache primeiro
  e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => {
    if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
    return res;
  })));
});

// Notificações (push): novo agendamento, cancelamento e comprovante de Pix
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data?.text() || '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Salão', {
    body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag, data: { url: d.url || './index.html' },
    icon: './assets/img/icon-192.png', badge: './assets/img/badge-96.png', vibrate: [80, 40, 80],
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './index.html', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const w = list.find((c) => c.url.startsWith(self.registration.scope) && !c.url.includes('agendar'));
    if (w) { w.navigate(url).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});

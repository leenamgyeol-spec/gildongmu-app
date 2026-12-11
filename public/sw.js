// 길동무 서비스 워커: 화면 파일과 글꼴을 저장해 두고 인터넷이 없어도 열리게 한다.
// 집합 알림(웹 푸시)도 여기서 받아 띄운다.
// 일정과 메모는 화면(app.js)이 localStorage 에 따로 저장한다. /api/* 는 저장하지 않는다.
const BUILD = 2;
const CACHE = `gd-${BUILD}`;
const FONTS = 'gd-fonts';
const SHELL = ['/', '/app.css?v=2', '/app.js?v=2', '/book.js?v=2', '/manifest.webmanifest', '/icon-180.png', '/icon-512.png'];

// 화면이 "몇 번째 버전이야?" 하고 물으면 대답한다 (알림 문제 찾을 때 씀)
self.addEventListener('message', (e) => {
  if (e.data === 'build' && e.ports && e.ports[0]) e.ports[0].postMessage(BUILD);
});

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('gd-') && k !== CACHE && k !== FONTS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function timeout(ms) {
  return new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // 글꼴: 한 번 받으면 계속 쓴다
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(FONTS).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok || r.type === 'opaque') c.put(req, r.clone());
      return r;
    }));
    return;
  }
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // 첫 화면: 인터넷이 되면 새것, 안 되거나 느리면 저장해 둔 것
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      try {
        const r = await Promise.race([fetch(req), timeout(4000)]);
        if (r.ok) c.put('/', r.clone());
        return r;
      } catch {
        return (await c.match('/')) || Response.error();
      }
    })());
    return;
  }

  // 나머지 화면 파일: 저장해 둔 것 먼저 (주소에 ?v= 가 붙어 있어 새 버전은 주소가 다르다)
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(req);
    if (hit) return hit;
    const r = await fetch(req);
    if (r.ok) c.put(req, r.clone());
    return r;
  })());
});

// 집합 알림: 서버(src/push.js)가 집합 10분 전에 보낸다. 받으면 꼭 알림을 띄워야 한다 (아이폰 규칙).
self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { title: '길동무', body: e.data ? e.data.text() : '' };
  }
  e.waitUntil(self.registration.showNotification(d.title || '길동무', {
    body: d.body || '',
    tag: d.tag || 'gildongmu',
    renotify: true,
    icon: '/icon-180.png',
    badge: '/icon-180.png',
    data: { url: '/' },
  }));
});

// 알림을 누르면 앱을 연다 (이미 열려 있으면 그 창으로)
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if ('focus' in c) return c.focus();
    }
    return self.clients.openWindow('/');
  })());
});

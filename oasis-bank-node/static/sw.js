/* Service worker - بنك الواحة
 * الهدف: جعل التطبيق قابلًا للتثبيت وسريع الفتح، مع شاشة مفهومة عند انقطاع الإنترنت.
 * قاعدة أمنية: لا يُخزَّن أي رد من /api/ إطلاقًا (بيانات الحسابات لا تُحفظ على الجهاز). */
const VERSION = 'v2';
const CACHE = `oasis-shell-${VERSION}`;
const SHELL = [
  '/online',
  '/static/css/style.css',
  '/static/js/common.js',
  '/static/js/portal.js',
  '/static/js/pwa.js',
  '/static/icons/icon-192.png',
  '/static/icons/icon-512.png',
  '/static/icons/apple-touch-icon.png',
  '/manifest.webmanifest',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('oasis-shell-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;                 // الشبكة فقط، بدون تخزين

  // التنقل بين الصفحات: الشبكة أولًا، وعند الانقطاع نعرض هيكل التطبيق المخزَّن
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(() => caches.match('/online')));
    return;
  }

  // الملفات الثابتة: من الشبكة مع تحديث النسخة المخزَّنة، ومن المخزَّن عند الانقطاع
  if (url.pathname.startsWith('/static/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
          return res;
        })
        .catch(() => caches.match(req)),
    );
  }
});

// Сервис-воркер: приложение открывается и без интернета.
// Свои файлы — «сначала сеть, потом кэш», чтобы обновления приходили сразу.
const CACHE = 'anime-english-v2';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/db.js', 'js/text.js', 'js/srs.js', 'js/lookup.js', 'js/tts.js', 'js/store.js', 'js/ui.js',
  'js/wordsheet.js', 'js/interactive.js', 'js/subs.js', 'js/anime.js', 'js/youtube.js', 'js/bookparse.js', 'js/books.js',
  'js/stats.js', 'js/practice.js', 'js/wordsview.js', 'js/backup.js', 'js/settings.js',
  'vendor/ts-fsrs.mjs', 'vendor/jszip.min.js', 'worker/proxy.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // внешние сервисы — без кэша здесь
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(req, { cache: 'no-cache' });
      if (fresh.ok) cache.put(req, fresh.clone());
      return fresh;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') return cache.match('index.html');
      throw err;
    }
  })());
});

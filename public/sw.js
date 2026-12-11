const cacheName = 'organize-mate-shell-v1';
self.addEventListener('install', event => event.waitUntil(
  caches.open(cacheName).then(cache => cache.addAll(['/offline.html','/icon-192.png','/icon-512.png'])),
));
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('organize-mate-shell-') && key !== cacheName).map(key => caches.delete(key))))
    .then(() => self.clients.claim()),
));
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => caches.match('/offline.html')));
});

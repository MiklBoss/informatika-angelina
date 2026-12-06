const CACHE = 'informatika-angelina-pages-v1';
const BASE = new URL('./', self.location.href);
const FILES = ['./', './index.html', './Angelina_Informatik_5_offline.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', event => {event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)));});
self.addEventListener('activate', event => {event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('informatika-angelina-pages-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));});
self.addEventListener('fetch', event => {
 const url = new URL(event.request.url);
 if (event.request.method !== 'GET' || url.origin !== BASE.origin || !url.pathname.startsWith(BASE.pathname)) return;
 if (event.request.mode === 'navigate') {
  event.respondWith(fetch(event.request).then(response => {if(response.ok){const copy=response.clone();event.waitUntil(caches.open(CACHE).then(cache=>cache.put(event.request,copy)));}return response;}).catch(async () => (await caches.match(event.request)) || caches.match(new URL('index.html',BASE))));
 } else {event.respondWith(caches.match(event.request).then(cached=>cached || fetch(event.request)));}
});

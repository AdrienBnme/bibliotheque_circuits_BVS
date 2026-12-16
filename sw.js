// Service worker minimal : rend l'appli installable et garde une copie des pages déjà vues
// pour un usage hors connexion. Toujours le réseau d'abord, pour avoir les derniers circuits.
var CACHE = 'bvs-v3';
self.addEventListener('install', function (e) { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (cles) {
    return Promise.all(cles.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(fetch(req).then(function (rep) {
    if (rep && rep.ok) { var copie = rep.clone(); caches.open(CACHE).then(function (c) { c.put(req.url.split('?')[0], copie); }); }
    return rep;
  }).catch(function () {
    return caches.match(req.url.split('?')[0]).then(function (r) { return r || (req.mode === 'navigate' ? caches.match('./') : Response.error()); });
  }));
});

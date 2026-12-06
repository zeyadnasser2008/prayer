var CACHE = 'prayer-v3';
var FILES = ['./', './index.html', './manifest.webmanifest', './alerts.js', './quran-part1.json', './quran-part2.json', './reciters.json'];
self.addEventListener('install', function (e) {
    e.waitUntil(caches.open(CACHE).then(function (c) {
        return Promise.all(FILES.map(function (f) { return c.add(f).catch(function () {}); }));
    }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
    e.waitUntil(caches.keys().then(function (ks) {
        return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
    var req = e.request;
    if (req.method !== 'GET') return;
    var url = new URL(req.url);
    if (url.origin !== location.origin) return;
    // Pages are fetched fresh so a new version shows on the first reload; the
    // cached copy is the offline fallback.
    if (req.mode === 'navigate') {
        e.respondWith(fetch(req).then(function (res) {
            if (res && res.ok) {
                var copy = res.clone();
                caches.open(CACHE).then(function (c) { c.put('./index.html', copy); });
            }
            return res;
        }).catch(function () {
            return caches.match('./index.html').then(function (hit) { return hit || caches.match('./'); });
        }));
        return;
    }
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(function (hit) {
        var net = fetch(req).then(function (res) {
            if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
            return res;
        }).catch(function () { return hit; });
        return hit || net;
    }));
});
// Tapping a prayer alert brings the app back to the front.
self.addEventListener('notificationclick', function (e) {
    e.notification.close();
    e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
        for (var i = 0; i < list.length; i += 1) {
            if ('focus' in list[i]) return list[i].focus();
        }
        if (self.clients.openWindow) return self.clients.openWindow('./');
        return undefined;
    }));
});

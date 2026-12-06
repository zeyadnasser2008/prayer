var CACHE = 'prayer-v4';
var AUDIO = 'prayer-audio';   // التلاوات اللي اتسمعت بتتحفظ هنا
var NET = 'prayer-net';       // تفسير الوسيط والبغوي بيتحفظ أول ما يفتح
var FILES = [
    './',
    './index.html',
    './manifest.webmanifest',
    './alerts.js',
    './quran-part1.json',
    './quran-part2.json',
    './reciters.json',
    './tafsir.json'
];

self.addEventListener('install', function (e) {
    e.waitUntil(caches.open(CACHE).then(function (c) {
        return Promise.all(FILES.map(function (f) { return c.add(f).catch(function () {}); }));
    }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
    var keep = {};
    keep[CACHE] = 1;
    keep[AUDIO] = 1;
    keep[NET] = 1;
    e.waitUntil(caches.keys().then(function (ks) {
        return Promise.all(ks.filter(function (k) { return !keep[k]; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); }));
});

function isAudio(url) { return /(^|\.)mp3quran\.net$/i.test(url.hostname); }
function isTafsirApi(url) { return /(^|\.)alquran\.cloud$/i.test(url.hostname); }

self.addEventListener('fetch', function (e) {
    var req = e.request;
    if (req.method !== 'GET') return;
    var url = new URL(req.url);

    // التلاوات: لو السورة محفوظة نشغّلها من الكاش من غير نت، وإلا نجيبها من النت عادي.
    if (isAudio(url)) {
        var akey = url.origin + url.pathname;
        e.respondWith(caches.open(AUDIO).then(function (c) {
            return c.match(akey).then(function (hit) { return hit || fetch(req); });
        }));
        return;
    }

    // تفسير الوسيط والبغوي: أول فتح من النت، وبعد كده من الكاش.
    if (isTafsirApi(url)) {
        e.respondWith(caches.open(NET).then(function (c) {
            return c.match(req.url).then(function (hit) {
                if (hit) return hit;
                return fetch(req).then(function (res) {
                    if (res && res.ok) c.put(req.url, res.clone());
                    return res;
                });
            });
        }));
        return;
    }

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

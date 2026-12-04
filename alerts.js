/* Prayer-time alerts. Loaded after the main script: it reads window.PrayerApp
   (published by index.html) and rings at every prayer while the app is open,
   plus a system notification when the browser allows one.
   Plain JavaScript, no libraries, no network calls. */
(function () {
    'use strict';

    var KEY_ON = 'pray.alerts';
    var KEY_FIRED = 'pray.fired';
    var CATCHUP = 5 * 60 * 1000;   /* ring up to 5 min late (frozen or throttled tab) */
    var TICK = 15000;
    var HIDE_AFTER = 10 * 60 * 1000;

    function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function write(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
    function byId(id) { return document.getElementById(id); }

    var on = read(KEY_ON) === 'on';
    var fired = {};
    try { fired = JSON.parse(read(KEY_FIRED) || '{}') || {}; } catch (e) { fired = {}; }

    var actx = null;
    var iconUrl = null;
    var hideTimer = null;

    /* ---------- styles (kept here so index.html stays untouched) ---------- */
    var CSS = [
        '.al-card{margin-top:0}',
        '.al-row{display:flex;gap:8px;flex-wrap:wrap}',
        '.al-row .btn{flex:1 1 150px}',
        '#alToggle.solid{background:var(--green);border-color:var(--green);color:#fdf5e4}',
        '.al-note{margin:10px 2px 0;font-size:12.5px;line-height:1.8;color:var(--ink-3)}',
        '.al-note b{color:var(--green-2)}',
        '.al-veil{position:fixed;inset:0;z-index:90;display:flex;align-items:center;justify-content:center;padding:20px;background:rgb(11 63 55 / 0.72)}',
        '.al-box{position:relative;width:100%;max-width:360px;padding:28px 20px 22px;border-radius:24px;background:linear-gradient(150deg,#0b3f37 0%,#14594c 52%,#1d7259 100%);box-shadow:0 18px 40px rgb(0 0 0 / 0.35);text-align:center;color:#fdf8ec}',
        '.al-box::after{content:"";position:absolute;inset:7px;border:1px solid rgb(228 201 141 / 0.4);border-radius:18px;pointer-events:none}',
        '.al-orn{font-family:var(--naskh);font-size:30px;line-height:1;color:var(--gold-2)}',
        '.al-kicker{margin:10px 0 0;font-size:13px;letter-spacing:0.04em;color:rgb(253 248 236 / 0.8)}',
        '.al-name{margin:4px 0 0;font-size:34px;font-weight:700;line-height:1.3;color:#fff6e2}',
        '.al-time{margin:2px 0 0;font-family:var(--naskh);font-size:19px;color:var(--gold-2)}',
        '.al-stop{min-height:48px;margin-top:20px;padding:0 24px;border:1px solid rgb(228 201 141 / 0.55);border-radius:12px;background:rgb(253 248 236 / 0.12);font:inherit;font-size:15px;font-weight:700;color:#fdf8ec;cursor:pointer}'
    ].join('');

    /* ---------- date key in Cairo time, so a prayer rings once per day ---------- */
    function dateKey(ms) {
        try {
            return new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
            }).format(new Date(ms));
        } catch (e) {
            return new Date(ms).toDateString();
        }
    }

    /* ---------- sound ---------- */
    function unlockAudio() {
        try {
            var AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            if (!actx) actx = new AC();
            if (actx.state === 'suspended' && actx.resume) actx.resume();
            return actx;
        } catch (e) { return null; }
    }

    function note(ctx, freq, start, dur, level) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        var top = ctx.createOscillator();
        var topGain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        top.type = 'sine';
        top.frequency.value = freq * 2;
        topGain.gain.value = 0.16;
        osc.connect(gain);
        top.connect(topGain);
        topGain.connect(gain);
        gain.connect(ctx.destination);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(level, start + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.start(start);
        top.start(start);
        osc.stop(start + dur + 0.05);
        top.stop(start + dur + 0.05);
    }

    function chime() {
        var ctx = unlockAudio();
        if (!ctx) return;
        var t0 = ctx.currentTime + 0.06;
        var notes = [523.25, 659.25, 783.99, 1046.50];
        for (var round = 0; round < 3; round += 1) {
            for (var i = 0; i < notes.length; i += 1) {
                note(ctx, notes[i], t0 + round * 1.9 + i * 0.28, 1.6, 0.16);
            }
        }
    }

    function buzz() {
        try { if (navigator.vibrate) navigator.vibrate([500, 250, 500, 250, 800]); } catch (e) { /* ignore */ }
    }

    /* ---------- the in-app bell ---------- */
    function hideBell() {
        clearTimeout(hideTimer);
        var veil = byId('alVeil');
        if (veil && veil.parentNode) veil.parentNode.removeChild(veil);
    }

    function showBell(label, timeText) {
        hideBell();
        var veil = document.createElement('div');
        veil.id = 'alVeil';
        veil.className = 'al-veil';
        veil.setAttribute('role', 'alertdialog');
        veil.innerHTML = '<div class="al-box"><span class="al-orn">\u06DE</span>' +
            '<p class="al-kicker">حان الآن وقت صلاة</p>' +
            '<p class="al-name">' + label + '</p>' +
            '<p class="al-time">' + (timeText || '') + '</p>' +
            '<button class="al-stop" type="button" id="alStop">أوقف التنبيه</button></div>';
        document.body.appendChild(veil);
        var stop = byId('alStop');
        if (stop) stop.addEventListener('click', hideBell);
        hideTimer = setTimeout(hideBell, HIDE_AFTER);
    }

    /* ---------- system notification ---------- */
    function notify(label, timeText, tag) {
        if (!('Notification' in window) || Notification.permission !== 'granted') return;
        var opts = {
            body: 'حان الآن وقت صلاة ' + label + (timeText ? ' — ' + timeText : ''),
            tag: 'salah-' + tag,
            renotify: true,
            requireInteraction: true,
            dir: 'rtl',
            lang: 'ar',
            vibrate: [500, 250, 500, 250, 800],
            data: { url: './' }
        };
        if (iconUrl) { opts.icon = iconUrl; opts.badge = iconUrl; }
        try {
            if (navigator.serviceWorker && navigator.serviceWorker.ready) {
                navigator.serviceWorker.ready.then(function (reg) {
                    return reg.showNotification('وقت صلاة ' + label, opts);
                }).catch(function () { /* notification refused */ });
                return;
            }
        } catch (e) { /* fall through */ }
        try { new Notification('وقت صلاة ' + label, opts); } catch (e2) { /* ignore */ }
    }

    /* ---------- ringing ---------- */
    function ring(key, label, atMs) {
        var timeText = '';
        var app = window.PrayerApp;
        if (app && app.clockTime) timeText = app.clockTime(new Date(atMs));
        showBell(label, timeText);
        chime();
        buzz();
        notify(label, timeText, key);
    }

    function trimFired() {
        var keys = Object.keys(fired);
        if (keys.length <= 30) return;
        keys.sort();
        for (var i = 0; i < keys.length - 30; i += 1) delete fired[keys[i]];
    }

    function tick() {
        var app = window.PrayerApp;
        if (!on || !app || !app.times || !app.PRAYERS) return;
        var now = Date.now();
        for (var i = 0; i < app.PRAYERS.length; i += 1) {
            var p = app.PRAYERS[i];
            if (!p.counted) continue;
            var at = app.times[p.key];
            if (!at || !at.getTime) continue;
            var atMs = at.getTime();
            var late = now - atMs;
            if (late < 0 || late > CATCHUP) continue;
            var stamp = dateKey(atMs) + ' ' + p.key + ' ' + atMs;
            if (fired[stamp]) continue;
            fired[stamp] = 1;
            trimFired();
            write(KEY_FIRED, JSON.stringify(fired));
            ring(p.key, p.label, atMs);
        }
    }

    /* ---------- panel ---------- */
    function nextAlert() {
        var app = window.PrayerApp;
        if (!app || !app.times || !app.PRAYERS) return null;
        var now = Date.now();
        for (var i = 0; i < app.PRAYERS.length; i += 1) {
            var p = app.PRAYERS[i];
            if (!p.counted) continue;
            var at = app.times[p.key];
            if (at && at.getTime() > now) return { key: p.key, label: p.label, at: at };
        }
        return null;
    }

    function clockText(date) {
        var app = window.PrayerApp;
        if (!date) return '';
        if (app && app.clockTime) return app.clockTime(date);
        return '';
    }

    function update() {
        var btn = byId('alToggle');
        var note = byId('alNote');
        if (!btn || !note) return;
        btn.textContent = on ? 'التنبيه شغال — إيقاف' : 'شغّل تنبيه الصلاة';
        btn.className = on ? 'btn solid' : 'btn';

        var perm = ('Notification' in window) ? Notification.permission : 'unsupported';
        var lines = [];
        if (!on) {
            lines.push('التنبيه مقفول. شغّله وهينبّهك مع كل صلاة من الخمس.');
        } else {
            var n = nextAlert();
            if (n) lines.push('الجاي: <b>' + n.label + '</b> ' + clockText(n.at));
            if (perm === 'granted') lines.push('هيوصلك إشعار على الموبايل كمان.');
            else if (perm === 'denied') lines.push('الإشعارات مرفوضة من المتصفح، فهينبّهك جوه التطبيق بس. لو عايز الإشعارات: من إعدادات الموقع في Chrome.');
            else if (perm === 'default') lines.push('لسه محتاج توافق على الإشعارات عشان توصلك بره التطبيق.');
            else lines.push('المتصفح ده مش بيدعم الإشعارات — التنبيه هيشتغل جوه التطبيق.');
        }
        if (isIOS() && !isStandalone()) lines.push('على الآيفون: ضيف التطبيق للشاشة الرئيسية الأول، بعدها الإشعارات بتشتغل.');
        lines.push('مهم: التنبيه بيشتغل والتطبيق <b>مفتوح</b> — حتى لو في الخلفية. لو قفلته خالص، أندرويد بيوقف تنبيه المواقع، وده قيد المتصفح نفسه مش التطبيق.');
        note.innerHTML = lines.join('<br>');
    }

    function isIOS() {
        return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
            (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    }

    function isStandalone() {
        try {
            return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
                navigator.standalone === true;
        } catch (e) { return false; }
    }

    function toggle() {
        unlockAudio();
        on = !on;
        write(KEY_ON, on ? 'on' : 'off');
        if (on) {
            if ('Notification' in window && Notification.permission === 'default') {
                try {
                    var asked = Notification.requestPermission(function () { update(); });
                    if (asked && asked.then) asked.then(function () { update(); });
                } catch (e) { /* older callback style */ }
            }
        } else {
            hideBell();
        }
        update();
    }

    function test() {
        unlockAudio();
        var n = nextAlert();
        var label = n ? n.label : 'الصلاة';
        var timeText = n ? clockText(n.at) : '';
        showBell(label, timeText);
        chime();
        buzz();
        if ('Notification' in window && Notification.permission === 'granted') {
            notify(label, 'تجربة التنبيه', 'test');
        }
    }

    function build() {
        var card = document.createElement('div');
        card.className = 'card al-card';
        card.id = 'alCard';
        card.innerHTML = '<h2>تنبيه الصلاة<small>منبّه مع كل صلاة</small></h2>' +
            '<div class="al-row">' +
            '<button class="btn" id="alToggle" type="button"></button>' +
            '<button class="btn" id="alTest" type="button">جرّب التنبيه</button>' +
            '</div>' +
            '<p class="al-note" id="alNote"></p>';
        var t = card.querySelector('#alToggle');
        var s = card.querySelector('#alTest');
        if (t) t.addEventListener('click', toggle);
        if (s) s.addEventListener('click', test);
        return card;
    }

    function ensurePanel() {
        var view = byId('view');
        if (!view) return;
        var anchor = view.querySelector('.next');
        var card = byId('alCard');
        if (!anchor) {
            if (card && card.parentNode) card.parentNode.removeChild(card);
            return;
        }
        if (!card) card = build();
        if (card.parentNode !== view || anchor.nextSibling !== card) {
            view.insertBefore(card, anchor.nextSibling);
        }
        update();
    }

    /* ---------- boot ---------- */
    function boot() {
        var style = document.createElement('style');
        style.textContent = CSS;
        document.head.appendChild(style);

        ensurePanel();

        var view = byId('view');
        if (view && window.MutationObserver) {
            var pending = false;
            var observer = new MutationObserver(function () {
                if (pending) return;
                pending = true;
                setTimeout(function () { pending = false; ensurePanel(); }, 60);
            });
            observer.observe(view, { childList: true });
        }

        try {
            fetch('./manifest.webmanifest').then(function (r) { return r.json(); }).then(function (m) {
                if (m && m.icons && m.icons.length && m.icons[0].src) iconUrl = m.icons[0].src;
            }).catch(function () { /* no icon */ });
        } catch (e) { /* no fetch */ }

        if (on) tick();
        setInterval(tick, TICK);
        document.addEventListener('visibilitychange', function () {
            if (!document.hidden) { tick(); update(); }
        });
        window.addEventListener('pageshow', function () { tick(); update(); });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
}());

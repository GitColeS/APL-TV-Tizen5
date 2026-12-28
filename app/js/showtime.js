/* ============================================================
   showtime.js (2.6): Showtime (Supporter). A movie as at the cinema.

   On a title's page, Showtime: the lights go down in a cinema, the title
   is on its curtain, three bells, the curtain opens, a trailer, a countdown,
   and the movie starts (3.1, #197: js/showhall.js, js/beforemovie.js).
   For a long movie, an intermission if you want one:
   at the calmest place near the middle (the longest silence between two
   lines of its subtitles, js/findline.js, or a chapter; else the middle)
   the picture pauses, the curtain closes, five minutes go by (less or more
   with the arrows), and it goes on. At the end, a cinema ticket: the title,
   the date, who watched with you (Watch Together), your seat. The tickets
   are kept in an album, the profile's own, synced with the account.

   Everything is drawn and played here: the velvet of the intermission, its
   gold, the ticket on canvases, the bells and the cloth with Web Audio
   (Settings > Sounds rules them). No picture, no sound file.

   Smooth on a TV: each piece is drawn once while the screen is black, then
   only moved and faded by the graphics chip (transform and opacity, the
   screen's own animations: a busy page does not stop them). The video is
   loaded behind the curtain and waits, paused; once it shows, nothing of
   this is left on the page (on a Samsung the video is under the page).
   Light Mode and Reduce Motion: a plain fade, the title, the movie.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t, D = TV.data, el = TV.el, esc = TV.esc;
    var LONG = 105, BREAK_MIN = 5, MAX_TICKETS = 200;
    function fan() { return !!(TV.supporter && TV.supporter()); }
    function plain() { return !!(TV.SMALL || TV.pref("reduceMotion")); }
    function film() { return TV.osd.film; }
    function rtl() { return !!TV.RTL; }

    /* ---------- the sounds, made here ---------- */
    var au = null, out = null, hiss = null;
    function sound() {
        if (!TV.pref("sounds")) return null;
        if (au) return au;
        var AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return null;
        try {
            au = new AC();
            if (au.state === "suspended" && au.resume) au.resume();
            out = au.createGain(); out.gain.value = 0.55; out.connect(au.destination);
            hiss = au.createBuffer(1, au.sampleRate * 2, au.sampleRate);
            for (var d = hiss.getChannelData(0), i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        } catch (e) { au = null; }
        return au;
    }
    function hush() { var a = au; au = out = hiss = null; if (a) setTimeout(function () { try { a.close(); } catch (e) {} }, 60); }
    // a loudness that goes through [time, value] points
    function shape(g, t, pts) { g.setValueAtTime(0.0001, t); pts.forEach(function (p) { g.linearRampToValueAtTime(Math.max(0.0001, p[1]), t + p[0]); }); }
    function noise(at, len, kind, f0, f1, q, pts, flutter) {
        if (!sound()) return;
        try {
            var t = au.currentTime + at, s = au.createBufferSource(), f = au.createBiquadFilter(), g = au.createGain();
            s.buffer = hiss; s.loop = true; f.type = kind; f.Q.value = q;
            f.frequency.setValueAtTime(f0, t); f.frequency.linearRampToValueAtTime(f1, t + len);
            shape(g.gain, t, pts); s.connect(f); f.connect(g);
            if (flutter) { var o = au.createOscillator(), m = au.createGain(), v = au.createGain(); o.type = "triangle"; o.frequency.value = flutter; m.gain.value = 0.5; v.gain.value = 0.5; o.connect(m); m.connect(v.gain); g.connect(v); v.connect(out); o.start(t); o.stop(t + len); }
            else g.connect(out);
            s.start(t); s.stop(t + len);
        } catch (e) {}
    }
    function tone(at, f, len, vol, type, to) {
        if (!sound()) return;
        try {
            var t = au.currentTime + at, o = au.createOscillator(), g = au.createGain();
            o.type = type || "sine"; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
            g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
            o.connect(g); g.connect(out); o.start(t); o.stop(t + len + 0.05);
        } catch (e) {}
    }
    // a bell: its note and the higher ones that ring with it
    function bell(at, f, vol) { [[1, 1, 2.2], [2.01, 0.42, 1.4], [2.76, 0.26, 0.9], [5.4, 0.1, 0.35]].forEach(function (p) { tone(at, f * p[0], p[2], vol * p[1]); }); }
    function chime(at, low) { [440, 587.33, 739.99].forEach(function (f, i) { bell(at + i * 0.42, low ? f / 1.5 : f, 0.2); }); }
    function cloth(at, len) { noise(at, len, "bandpass", 620, 1150, 0.7, [[len * 0.12, 0.2], [len * 0.7, 0.14], [len, 0]], 8.5); noise(at, len, "lowpass", 180, 120, 0.6, [[len * 0.2, 0.3], [len, 0]]); }
    function printer(at) { for (var i = 0; i < 16; i++) noise(at + i * 0.052, 0.034, "bandpass", 2600, 2300, 2.4, [[0.004, 0.16], [0.034, 0]]); }
    function tear(at) { noise(at, 0.42, "highpass", 1400, 4200, 0.8, [[0.05, 0.16], [0.24, 0.1], [0.42, 0]], 46); }

    /* ---------- what moves: the screen's own animations ---------- */
    function anim(e, frames, ms, delay, ease) {
        var last = frames[frames.length - 1];
        if (e.animate) { try { return e.animate(frames, { duration: ms, delay: delay || 0, easing: ease || "ease", fill: "both" }); } catch (x) {} }
        Object.keys(frames[0]).forEach(function (k) { if (k !== "offset") e.style[k] = frames[0][k]; });
        void e.offsetWidth;
        e.style.transition = "transform " + ms + "ms " + (delay || 0) + "ms, opacity " + ms + "ms " + (delay || 0) + "ms";
        Object.keys(last).forEach(function (k) { if (k !== "offset") e.style[k] = last[k]; });
        return null;
    }
    function fade(e, from, to, ms, delay) { return anim(e, [{ opacity: from }, { opacity: to }], ms, delay, "ease-in-out"); }

    /* ---------- what is drawn ---------- */
    function canvas(cls, w, h, q) {
        var c = document.createElement("canvas");
        c.className = cls; c.width = Math.round(w * q); c.height = Math.round(h * q);
        c.style.width = w + "px"; c.style.height = h + "px";
        c._g = c.getContext("2d"); c._g.scale(c.width / w, c.height / h);
        return c;
    }
    function velvet(v, gold) {                       // v: the light on it, 0 in a fold to 1 on its edge
        var a = Math.pow(v, 1.55), hot = Math.max(0, v - 0.82) * 5.5;
        return gold ? "rgb(" + Math.round(92 + 150 * a) + "," + Math.round(58 + 112 * a) + "," + Math.round(16 + 58 * a) + ")"
                    : "rgb(" + Math.round(34 + 138 * a + 34 * hot) + "," + Math.round(3 + 13 * a + 20 * hot) + "," + Math.round(10 + 22 * a + 18 * hot) + ")";
    }
    // one piece of the curtain, two folds wide; the folds meet from one piece to the next
    function strip(w, h, k, q) {
        var c = canvas("st__strip", w + 2, h, q), g = c._g, step = 1 / q, x, big = 0.84 + 0.16 * Math.abs(Math.sin(k * 2.3 + 1)), hem = h - 74;
        g.fillStyle = "#260409"; g.fillRect(0, 0, w + 2, h);              // no light from behind between two threads
        for (x = 0; x < w + 2; x += step) {
            var u = (x / w) % 1, v = 0.5 + 0.5 * big * (0.8 * Math.sin(4 * Math.PI * u) + 0.2 * Math.sin(10 * Math.PI * u + 0) * (k % 2 ? 1 : -0.8));
            g.fillStyle = velvet(v); g.fillRect(x, 0, step + 0.6, h - 34);
            g.fillStyle = velvet(v, true); g.fillRect(x, hem, step + 0.6, 22);
        }
        g.fillStyle = "#140205"; g.fillRect(0, h - 36, w + 2, 36);
        for (x = 1; x < w + 2; x += 5) {              // its fringe
            var u2 = x / w % 1, v2 = 0.5 + 0.42 * Math.sin(4 * Math.PI * u2);
            g.fillStyle = velvet(v2, true); g.fillRect(x, h - 38, 3, 32 + 4 * Math.sin(4 * Math.PI * u2));
        }
        var s = g.createLinearGradient(0, 0, 0, h);
        s.addColorStop(0, "rgba(0,0,0,0.78)"); s.addColorStop(0.2, "rgba(0,0,0,0.42)"); s.addColorStop(0.5, "rgba(0,0,0,0.1)"); s.addColorStop(0.8, "rgba(0,0,0,0.2)"); s.addColorStop(1, "rgba(0,0,0,0.34)");
        g.globalCompositeOperation = "source-atop"; g.fillStyle = s; g.fillRect(0, 0, w + 2, h);
        s = g.createLinearGradient(0, h * 0.72, 0, h); s.addColorStop(0, "rgba(255,150,70,0)"); s.addColorStop(1, "rgba(255,160,80,0.26)");
        g.fillStyle = s; g.fillRect(0, h * 0.72, w + 2, h * 0.28);
        return c;
    }
    // the drape at the top: swags with their folds, and a gold fringe
    function valance(W, q) {
        var H = 236, c = canvas("st__valance", W, H, q), g = c._g, n = Math.max(3, Math.round(W / 330)), w = W / n, i, j, t;
        function y(d, u) { return 26 + 4 * d * u * (1 - u); }
        function swag(x, d) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 26); g.quadraticCurveTo(x + w / 2, 26 + 2 * d, x + w, 26); g.lineTo(x + w, 0); g.closePath(); }
        for (i = 0; i < n; i++) {
            var x = i * w;
            for (t = 0.012; t < 1; t += 0.018) { g.fillStyle = velvet(0.45 + 0.4 * Math.sin(t * 40), true); g.fillRect(x + w * t, y(150, t) - 4, 3, 30); }
            swag(x, 146); g.fillStyle = velvet(0.66, true); g.fill();
            for (j = 46; j >= 0; j--) { swag(x, 3 * j + 2); g.fillStyle = velvet(0.45 + 0.4 * Math.sin(j * 0.62 + i % 2) * (0.45 + j / 84)); g.fill(); }
        }
        // the tails between two swags: pleats, longer toward their middle, a gold edge
        for (i = 0; i <= n; i++) for (j = -42; j <= 42; j++) {
            var tx = i * w + j, len = 196 - Math.abs(j) * 2.5 - 7 * Math.abs(Math.sin(j * 0.15)), v = 0.5 + 0.44 * Math.cos(j * 0.3);
            g.fillStyle = velvet(v); g.fillRect(tx, 16, 1.6, len);
            g.fillStyle = velvet(0.25 + 0.6 * v, true); g.fillRect(tx, 16 + len - 9, 1.6, 9);
        }
        var s = g.createLinearGradient(0, 0, 0, H); s.addColorStop(0, "rgba(0,0,0,0.55)"); s.addColorStop(0.35, "rgba(0,0,0,0.16)"); s.addColorStop(1, "rgba(0,0,0,0.1)");
        g.globalCompositeOperation = "source-atop"; g.fillStyle = s; g.fillRect(0, 0, W, H);
        g.globalCompositeOperation = "source-over";
        s = g.createLinearGradient(0, 0, 0, 22); s.addColorStop(0, "#5f3d10"); s.addColorStop(0.45, "#f0cc7a"); s.addColorStop(1, "#7a5118"); g.fillStyle = s; g.fillRect(0, 0, W, 20);
        return c;
    }
    // the stage's boards, its edge and the footlights with their glow on the velvet
    function floor(W, q) {
        var H = 290, c = canvas("st__floor", W, H, q), g = c._g, top = H - 92, i, s = g.createLinearGradient(0, top, 0, H);
        s.addColorStop(0, "#2a1008"); s.addColorStop(0.2, "#5a2c17"); s.addColorStop(0.7, "#2a130a"); s.addColorStop(1, "#0b0402");
        g.fillStyle = s; g.fillRect(0, top, W, 92);
        s = g.createLinearGradient(0, 0, W, 0); s.addColorStop(0, "rgba(0,0,0,0.6)"); s.addColorStop(0.5, "rgba(255,190,110,0.16)"); s.addColorStop(1, "rgba(0,0,0,0.6)"); g.fillStyle = s; g.fillRect(0, top, W, 92);
        g.strokeStyle = "rgba(0,0,0,0.4)"; g.lineWidth = 2;
        for (i = -20; i <= 20; i++) { g.beginPath(); g.moveTo(W / 2 + i * W / 26, top); g.lineTo(W / 2 + i * W / 17, H - 24); g.stroke(); }
        g.fillStyle = "#070302"; g.fillRect(0, H - 24, W, 24);
        s = g.createLinearGradient(0, H - 28, 0, H - 20); s.addColorStop(0, "#f0cc7a"); s.addColorStop(1, "#5f3d10"); g.fillStyle = s; g.fillRect(0, H - 27, W, 5);
        var n = Math.max(5, Math.round(W / 176));
        for (i = 0; i < n; i++) {
            var x = (i + 0.5) * W / n, y = H - 34;
            s = g.createRadialGradient(x, y, 2, x, y, 200); s.addColorStop(0, "rgba(255,206,130,0.62)"); s.addColorStop(0.18, "rgba(255,170,90,0.2)"); s.addColorStop(1, "rgba(255,150,70,0)");
            g.fillStyle = s; g.fillRect(x - 200, 0, 400, H - 24);
            // the back of a brass shell, its light on the other side
            g.fillStyle = "rgba(255,236,190,0.95)"; g.beginPath(); g.arc(x, H - 24, 27, Math.PI * 1.12, Math.PI * 1.88); g.fill();
            s = g.createLinearGradient(x - 26, 0, x + 26, 0); s.addColorStop(0, "#2b1806"); s.addColorStop(0.35, "#9a6d2b"); s.addColorStop(0.5, "#c9974a"); s.addColorStop(1, "#2b1806");
            g.fillStyle = s; g.beginPath(); g.arc(x, H - 23, 26, Math.PI, 0); g.fill();
        }
        return c;
    }
    function spot() { var c = canvas("st__spot", 1300, 820, 0.4), g = c._g; g.scale(1, 820 / 1300); var s = g.createRadialGradient(650, 650, 40, 650, 650, 640); s.addColorStop(0, "rgba(255,228,176,0.44)"); s.addColorStop(0.45, "rgba(255,196,120,0.2)"); s.addColorStop(1, "rgba(255,170,90,0)"); g.fillStyle = s; g.fillRect(0, 0, 1300, 1300); return c; }

    /* ---------- the stage: one at a time, over everything ---------- */
    var S = null;
    /* o: { kind, onKey(code), onOk(), onBack() }. Whatever it holds goes with stop(): its timers, its sounds, its layers */
    function stage(o) {
        stop();
        var root = el("div", "st st--" + o.kind);
        root.setAttribute("data-own-touch", "");
        var s = S = { root: root, o: o, timers: [], over: false, W: 0, H: 0 };
        s.house = el("i", "st__house");
        root.appendChild(s.house);
        document.body.appendChild(root);
        s.W = root.clientWidth || 1920; s.H = root.clientHeight || 1080;
        s.nav = { key: function (code) { if (S !== s) return; if (TV.isBack(code)) { o.onBack(); return; } if (o.onKey) o.onKey(code); }, ok: function () { if (S === s && o.onOk) o.onOk(); }, backPress: function () { if (S === s) o.onBack(); } };
        TV.pushNav(s.nav);
        root.addEventListener("click", function (e) { if (S === s && !(o.onTap && o.onTap(e.target)) && o.onOk) o.onOk(); });
        return s;
    }
    function later(ms, fn) { var s = S; s.timers.push(setTimeout(function () { if (S === s) fn(); }, ms)); }
    function every(ms, fn) { var s = S; s.timers.push(setInterval(function () { if (S === s) fn(); }, ms)); }
    // once what was just drawn has reached the graphics chip (four frames shown), so a movement starts without a jolt
    function settled(fn) { var s = S, n = 0; (function f() { if (S !== s) return; if (++n > 4) { later(20, fn); return; } requestAnimationFrame(f); })(); }
    function onTop() { if (S) TV.pushNav(S.nav); }
    function stop() {
        var s = S;
        if (!s) return;
        S = null;
        s.timers.forEach(function (t) { clearTimeout(t); clearInterval(t); });
        TV.popNav(s.nav);
        if (s.films) s.films.stop();
        if (s.drop) s.drop();
        [].forEach.call(s.root.querySelectorAll("canvas"), function (c) { if (!c._keep) c.width = c.height = 0; });      // their memory at once (a TV)
        if (s.root.parentNode) s.root.parentNode.removeChild(s.root);
        hush();
    }

    /* The curtain: two halves of pieces, the ones at the middle gather first and push the others. P: where the edge of a
       half is, from its side of the screen */
    var FOLD = 0.24;
    function curtain(s, closed, done) {
        var W = s.W / 2, n = Math.max(3, Math.round(W / 137)), w = W / n, h = s.H - 86, q = TV.TIZEN || TV.WEBOS || TV.ANDROID ? 0.6 : Math.min(1.5, Math.max(1, global.devicePixelRatio || 1)), jobs = [], i;
        s.cur = { n: n, w: w, W: W, half: [] };
        ["l", "r"].forEach(function (side) { var b = el("div", "st__half st__half--" + side); b._s = []; s.cur.half.push(b); s.scene.appendChild(b); });
        // one piece a turn: the black of the lights going down plays meanwhile
        for (i = 0; i < n; i++) (function (k) {
            jobs.push(function () {
                var c = strip(w, h, k, q), d = canvas("st__strip", w + 2, h, q);
                d._g.setTransform(1, 0, 0, 1, 0, 0); d._g.drawImage(c, 0, 0);
                [c, d].forEach(function (x, j) { s.cur.half[j]._s[k] = x; s.cur.half[j].appendChild(x); });
            });
        })(i);
        jobs.push(function () { s.scene.appendChild(s.val = valance(s.W, q)); });
        jobs.push(function () { s.scene.appendChild(s.fl = floor(s.W, q)); });
        (function next() {
            if (S !== s) return;
            var j = jobs.shift();
            if (j) { j(); setTimeout(next, 4); return; }
            put(s, closed ? s.cur.W : -40);
            if (!closed) { s.val.style.transform = "translate3d(0,-250px,0)"; s.fl.style.transform = "translate3d(0,300px,0)"; }
            done();
        })();
    }
    function places(c, P) {
        var cw = c.w * FOLD, e = (P - c.n * cw) / (c.w - cw), x = Math.min(0, P - c.n * cw), out = [];
        for (var i = 0; i < c.n; i++) { var k = Math.max(0, Math.min(1, e - i)), wd = cw + (c.w - cw) * k; out.push("translate3d(" + x.toFixed(2) + "px,0,0) scaleX(" + (wd / c.w).toFixed(4) + ")"); x += wd; }
        return out;
    }
    function put(s, P) { var p = places(s.cur, P); s.cur.at = P; s.cur.half.forEach(function (h) { h._s.forEach(function (c, i) { c.style.transform = p[i]; }); }); }
    function draw(s, to, ms) {
        var c = s.cur, from = c.at, K = 26, fr = [], i, f;
        for (f = 0; f <= K; f++) { var t = f / K, e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; fr.push(places(c, from + (to - from) * e)); }
        c.half.forEach(function (h) { h._s.forEach(function (x, k) { anim(x, fr.map(function (p) { return { transform: p[k] }; }), ms, 0, "linear"); }); });
        c.at = to;
    }
    /* A phone turns sideways for the video (js/core.js videoTurn): what is drawn waits for its new size (the same for 0.4 s) */
    function sized(fn) {
        var s = S, same = 0, tries = 0;
        if (!TV.PHONE) { fn(); return; }
        (function look() {
            var w = s.root.clientWidth, h = s.root.clientHeight;
            same = w === s.W && h === s.H ? same + 1 : 0;
            s.W = w; s.H = h;
            if (same >= 5 || ++tries > 25) { fn(); } else later(80, look);
        })();
    }
    // turned once it is drawn (a phone, a window): it would be cut
    function turned(fn) { var s = S; every(300, function () { if (s.scene && Math.abs(s.root.clientWidth - s.W) + Math.abs(s.root.clientHeight - s.H) > 60) fn(); }); }
    function sceneBox(s) { s.scene = el("div", "st__scene"); s.root.insertBefore(s.scene, s.house); }

    /* ---------- the title in the spotlight ---------- */
    function card(s, o) {
        var c = el("div", "st__card"), h = "<div class='st__over'>" + esc(o.over) + "</div>";
        c.innerHTML = h + "<div class='st__name'>" + esc(o.title) + "</div>" + (o.sub ? "<div class='st__sub'>" + esc(o.sub) + "</div>" : "") + (o.more || "");
        // its logo, once it is there (the name until then)
        if (o.logo) { var im = new Image(); im.className = "st__logo"; im.onload = function () { var n = c.querySelector(".st__name"); if (n && im.naturalWidth > 40) n.parentNode.replaceChild(im, n); }; im.src = o.logo; }
        return c;
    }

    /* ---------- the show ---------- */
    var show = null;       // the movie of this Showtime: { vod, item, ep, title, sub, poster, at, brk, pos, dur, who }
    /* start(o): o: { item, ep, title, sub, logo, poster, runtime, brk, play(more) }: play opens the player from the start.
       The opening is js/showhall.js; here, the player under it, and the plain one (a fade, the title) */
    function start(o) {
        var simple = plain(), party = !!(TV.party && TV.party.active()), begun = false, ready = false, ending = false, held = false, hall = null, art = null, films = null, s;
        TV.sound.select();
        show = null;
        function key(c) { if (hall && !ending) hall.skip(c); else finale(); }
        s = stage({ kind: "show", onOk: function () { key(TV.KEY.OK); }, onKey: key, onTap: function (e) { return !!(hall && !ending && hall.tap(e)); },
            // straight to the film; once more: the film too is left
            onBack: function () { if (!ending) { finale(); return; } stop(); show = null; if (begun) TV.osd.close(); } });
        if (TV.preview) TV.preview.leave("detail");
        fade(s.house, 0, 1, simple ? 500 : 850);
        noise(0, 1.3, "lowpass", 420, 90, 0.7, [[0.25, 0.2], [1.3, 0]]);
        // the player opened under the curtain; the video paused as soon as it moves, at its first picture
        function open() {
            if (begun) return;
            begun = true;
            o.play({ external: false });
            onTop();
            var v = film().now();
            if (!v) { stop(); return; }                                     // it did not open (nothing to play): its message is on the page
            show = { vod: v, item: o.item, ep: o.ep, title: o.title, sub: o.sub, poster: o.poster, at: Date.now(), brk: !!o.brk, pos: 0, dur: 0, who: [] };
            every(80, function () {
                if (film().now() !== v) { stop(); return; }
                if (film().error()) { stop(); return; }                      // the player's own message, not the curtain over it
                if (ready || TV.player.state() !== "PLAYING" || !(TV.player.position() > 0)) return;
                ready = true;
                if (!ending || !gone) { held = true; TV.player.pause(); }
            });
            every(900, function () { film().quiet(); });                     // no bar, no "You're watching" under the curtain
        }
        var gone = false;
        function finale() {
            if (ending) return;
            ending = true;
            if (hall) hall.quit();
            if (!begun) open();
            if (S !== s) return;
            if (s.scene) { fade(s.house, 0, 1, 380); tone(0, 92, 0.7, 0.4, "sine", 38); }
            else fade(s.house, 1, 1, 10);
            later(s.scene ? 400 : 20, function () {
                if (s.scene) s.root.removeChild(s.scene);
                var pc = s.root.querySelector(".st__card"); if (pc) s.root.removeChild(pc);
                s.scene = null; gone = true;
                var wait = el("div", "st__wait", TV.spinner(70)), t1 = Date.now(), n = 0;
                every(60, function () {
                    if (n) return;
                    if (!ready) { if (Date.now() - t1 > 900 && !wait.parentNode) s.root.appendChild(wait); return; }
                    n = 1;
                    if (held) TV.player.resume();
                    if (wait.parentNode) s.root.removeChild(wait);
                    film().quiet();
                    fade(s.house, 1, 0, simple ? 600 : 1100, 60);
                    later(simple ? 700 : 1250, function () { film().quiet(); stop(); });
                });
            });
        }
        // the plain one: the title, on black
        function quiet() {
            if (!party && !begun) open();
            if (S !== s || ending) return;
            var c = card(s, { over: T("Now Showing"), title: o.title, sub: o.sub, logo: o.logo });
            c.classList.add("st__card--plain");
            s.root.appendChild(c); fade(c, 0, 1, 600); chime(0.2); fade(c, 1, 0, 500, 2900);
            later(3300, finale);
        }
        if (simple || !TV.showhall) { later(simple ? 520 : 880, quiet); return; }
        /* everything heavy once the screen is black (the player opened, the hall put in place): the lights go down without a
           jolt. The hall's pictures not there after 3 s (an update came without them, no network): the plain one */
        var t0 = Date.now(), fine = null, n = TV.beforeMovie ? TV.beforeMovie.wanted() : 0;
        TV.showhall.load().then(TV.showhall.pictures).then(function (P) { art = P; fine = true; if (S !== s) P.drop(); else s.drop = P.drop; }, function (e) { fine = false; TV.log("showtime: no hall (" + (e && e.message) + ")"); });
        later(880, function () {
            if (n) films = TV.beforeMovie.reel(s.root, o.item, n);
            s.films = films;
            if (!party && !n) open();                                       // (a trailer first: one video decoder on a TV)
            if (S !== s || ending) return;
            turned(finale);
            sized(function () {
                (function wait() {
                    if (ending) return;
                    if (fine === null && Date.now() - t0 < 3900) { later(50, wait); return; }
                    if (!fine) { if (films) films.stop(); quiet(); return; }
                    sceneBox(s);
                    fade(s.house, 0.985, 0.985, 20);                        // under a black of 100 % nothing is sent to the chip: as black to the eye
                    var ends = o.runtime ? T("ends at {t}", { t: TV.hhmm(Date.now() + (o.runtime + (o.brk ? BREAK_MIN : 0)) * 60000 + 16000 + n * 140000) }) : "";
                    hall = TV.showhall.run({ s: s, o: o, more: [o.sub, o.brk ? T("with an intermission") : "", ends].filter(Boolean).join("  ·  "), later: later, every: every, settled: settled, anim: anim,
                        sound: { ctx: sound, out: function () { return out; }, tone: tone, noise: noise, chime: chime, cloth: cloth }, trailers: films,
                        open: function () { if (!begun) open(); }, ready: function () { return ready; },
                        play: function () { gone = true; if (held) TV.player.resume(); film().quiet(); }, done: function () { film().quiet(); stop(); } }, art);
                    hall.begin();
                })();
            });
        });
    }

    /* ---------- the intermission ---------- */
    // the calmest place near the middle: { at (s), why }. cues: [{ s, e }] in seconds
    function calm(cues, dur, chapters) {
        var mid = dur / 2, lo = dur * 0.42, hi = dur * 0.6, best = null, end = 0, chs = (chapters || []).map(function (c) { return c.at; }).filter(function (a) { return a > lo && a < hi; });
        (cues || []).forEach(function (c) {
            var len = c.s - end, a = end, m = a + len / 2;
            end = Math.max(end, c.e);
            if (len < 4 || !a || m < lo || m > hi) return;
            var ch = chs.filter(function (x) { return x > a - 2 && x < c.s + 2; })[0], score = Math.min(len, 45) - Math.abs(m - mid) / dur * 130 + (ch ? 25 : 0);
            // not on the last word: three seconds into the silence, or half of a short one
            if (!best || score > best.score) best = { at: ch ? Math.max(a, ch) : a + Math.min(len / 2, 3.5), score: score, why: "a silence of " + Math.round(len) + " s" + (ch ? ", a chapter" : "") };
        });
        if (!best && chs.length) { chs.sort(function (a, b) { return Math.abs(a - mid) - Math.abs(b - mid); }); best = { at: chs[0], why: "a chapter" }; }
        return best || { at: mid, why: "the middle" };
    }
    function intermission() {
        var sh = show, simple = plain(), left = BREAK_MIN * 60, closed = false, ending = false, s, num, cd, tick = 0;
        sh.brk = false;
        TV.player.pause();
        film().quiet();
        TV.log("showtime: the intermission");
        s = stage({ kind: "break", onOk: function () { over(false); }, onBack: function () { over(true); }, onKey: function (c) {
            var K = TV.KEY;
            if (c === K.LEFT || c === K.RIGHT) { left = Math.max(5, Math.min(1800, left + (c === K.LEFT ? -60 : 60))); TV.sound.tick(); paint(); }
            else if (c === K.PLAY || c === K.PLAYPAUSE) over(false);
        } });
        function paint() { if (num) num.textContent = TV.duration(left); }
        function build() {
            cd = card(s, { over: sh.title, title: T("Intermission"), more: "<div class='st__left'></div><div class='st__keys'>" + esc(TV.PHONE ? T("Tap to go on now") : T("OK: go on now · ◀ ▶ one minute less or more")) + "</div>" });
            cd.style.opacity = 0;
            num = cd.querySelector(".st__left");
            paint();
        }
        // now: Back: at once, nothing more to look at
        function over(now) {
            if (ending) return;
            ending = true;
            if (film().now() !== sh.vod) { stop(); return; }
            if (now || !closed) { TV.player.resume(); stop(); film().quiet(); return; }
            if (cd) fade(cd, 1, 0, 350);
            if (simple) { TV.player.resume(); fade(s.house, 1, 0, 700, 200); later(950, stop); return; }
            fade(s.spot, 1, 0, 500);
            cloth(0.2, 2.6);
            later(250, function () { draw(s, -40, 2700); anim(s.val, [{ transform: "translate3d(0,0,0)" }, { transform: "translate3d(0,-250px,0)" }], 1500, 1000, "ease-in"); anim(s.fl, [{ transform: "translate3d(0,0,0)" }, { transform: "translate3d(0,300px,0)" }], 1500, 1000, "ease-in"); });
            later(1300, function () { TV.player.resume(); });
            later(3000, function () { stop(); film().quiet(); });
        }
        function count() {
            closed = true;
            if (cd) fade(cd, 0, 1, 700);
            every(1000, function () {
                if (film().now() !== sh.vod) { stop(); return; }
                if (ending) return;
                film().quiet();
                // played again from elsewhere (a friend of the party, a phone): the curtain opens
                if (TV.player.state() === "PLAYING" && ++tick > 1) { over(false); return; }
                left--;
                paint();
                if (left === 20) { bell(0, 440, 0.16); bell(0.7, 440, 0.16); }
                if (left <= 0) over(false);
            });
        }
        every(400, function () { if (film().now() !== sh.vod) stop(); });
        if (simple) { fade(s.house, 0, 1, 600); later(620, function () { build(); cd.classList.add("st__card--plain"); s.root.appendChild(cd); chime(0, true); count(); }); return; }
        sceneBox(s);
        turned(function () { if (ending) return; s.root.removeChild(s.scene); s.scene = null; simple = true; fade(s.house, 1, 1, 10); if (cd) { cd.classList.add("st__card--plain"); s.root.appendChild(cd); fade(cd, 1, 1, 10); } if (!closed) { if (!cd) { build(); s.root.appendChild(cd); } count(); } });
        curtain(s, false, function () {
            if (!s.scene) return;
            if (ending) return;
            s.spot = spot(); s.spot.style.opacity = 0; s.scene.insertBefore(s.spot, s.val);
            build(); s.scene.appendChild(cd);
            settled(function () {
            if (ending || !s.scene) return;
            anim(s.val, [{ transform: "translate3d(0,-250px,0)" }, { transform: "translate3d(0,0,0)" }], 1500, 300, "cubic-bezier(0.2,0.8,0.3,1)");
            anim(s.fl, [{ transform: "translate3d(0,300px,0)" }, { transform: "translate3d(0,0,0)" }], 1500, 300, "cubic-bezier(0.2,0.8,0.3,1)");
            draw(s, s.cur.W, 2700); cloth(0, 2.6); chime(2.4, true);
            fade(s.spot, 0, 1, 900, 2500);
            later(2700, function () { if (!closed) count(); });
            });
        });
    }

    /* ---------- while the movie plays: its place, who is there, the intermission's moment, its end ---------- */
    setInterval(function () {
        var sh = show;
        if (!sh || !film()) return;
        if (film().now() !== sh.vod) { show = null; if (!S || S.o.kind !== "ticket") ended(sh); return; }
        var p = TV.player.position(), d = TV.player.duration(), was = sh.pos;
        if (!(d > 0)) return;
        sh.dur = d;
        if (p > 0) sh.pos = p;
        if (TV.party && TV.party.active() && TV.party.names) TV.party.names().forEach(function (n) { if (n && sh.who.indexOf(n) < 0 && sh.who.length < 6) sh.who.push(n); });
        if (!sh.brk || S) return;
        if (d < 60 * 60 && !TV.DEV && !sh.test) { sh.brk = false; return; }
        if (!sh.pick) {
            sh.pick = { at: d / 2, why: "the middle" };
            // a little later: the movie starts first
            setTimeout(function () {
                if (show !== sh) return;
                function chosen(c) { if (show !== sh) return; sh.pick = calm(c, d, film().chapters()); TV.log("showtime: intermission at " + TV.duration(Math.round(sh.pick.at)) + " of " + TV.duration(Math.round(d)) + " (" + sh.pick.why + ")"); }
                if (TV.findLine) TV.findLine.lines(chosen); else chosen(null);
            }, sh.test ? 200 : 25000);
        }
        // gone through while it plays; jumped over by hand: no intermission
        if (was < sh.pick.at && p >= sh.pick.at) { if (p - was < 4) intermission(); else if (p > sh.pick.at + 60) sh.brk = false; }
    }, 500);
    function ended(sh) {
        var done = sh.vod.ended || (D.finished && D.finished(sh.pos, sh.dur, !sh.ep));
        if (!done) return;
        var t = keep(sh);
        TV.log("showtime: a ticket for " + TV.folders.inLog(sh.vod.item || { title: t.t }));
        // the next episode already on its way: a word only
        setTimeout(function () { if (TV.osd.isOpen() || S) TV.toast(T("Your ticket is in your album.")); else ticketShow(t, true); }, 450);
    }

    /* ---------- the tickets ---------- */
    function all() { var l = TV.load("tickets", []); return Array.isArray(l) ? l.filter(function (t) { return t && t.id && t.t; }) : []; }
    function posterOf(url) { var m = /image\.tmdb\.org\/t\/p\/[^\/]+\/([A-Za-z0-9]{10,40})\.jpg/.exec(String(url || "")); return m ? m[1] : ""; }     // TMDB's only: a playlist's address never leaves the screen
    function keep(sh) {
        var l = all(), n = l.reduce(function (a, t) { return Math.max(a, +t.n || 0); }, 0) + 1;
        var t = { id: "t" + sh.at.toString(36) + Math.floor(Math.random() * 1296).toString(36), t: String(sh.title || "").slice(0, 90), p: posterOf(sh.poster), at: sh.at, n: n,
                  seat: "ABCDEFGHJKLM".charAt(Math.floor(Math.random() * 12)) + (1 + Math.floor(Math.random() * 24)) };
        if (sh.ep) { t.s = +sh.ep.season; t.e = +sh.ep.episode; }
        if (sh.who.length) t.w = sh.who.map(function (x) { return String(x).slice(0, 24); });
        // (3.1) a video of this device: under TMDB's name, else its ticket stays on this screen (js/account.js noOwn)
        if (TV.folders.own(sh.vod.item)) { var nm = TV.folders.named(sh.vod.item); if (nm) t.t = nm.slice(0, 90); else t.src = sh.vod.item.src; }
        l.push(t);
        TV.save("tickets", l.slice(-MAX_TICKETS));
        return t;
    }
    function drop(t) { TV.save("tickets", all().filter(function (x) { return x.id !== t.id; })); }

    /*TICKET*/
    // the same lines in tools/account/worker.js (TICKET_PAGE), without a backslash nor a backquote: sup/b/ticket-same.js
    // g: a canvas's context, W 1200 by H 500; d: the ticket; pic: its poster or null; w: the words; font; rtl; part: "all", "body" or "stub"
    function drawTicket(g, d, pic, w, font, rtl, part) {
        var W = 1200, H = 500, CUT = 884, h = 7, i, x, INK = "#2a1d12", FAT = rtl ? "700 " : "800 ";       // (no Arabic extra bold in the systems' fonts: a serif came)
        for (i = 0; i < d.t.length; i++) h = (h * 31 + d.t.charCodeAt(i)) % 65521;
        var ACC = ["#8c1c2b", "#14506b", "#2f5d3a", "#8a4312", "#4a2f6b", "#1f2f55", "#7a1f4b"][h % 7];
        function X(a, len) { return rtl ? W - a - (len || 0) : a; }
        function box(a, b, c, e, r) { a = X(a, c); g.beginPath(); g.moveTo(a + r, b); g.arcTo(a + c, b, a + c, b + e, r); g.arcTo(a + c, b + e, a, b + e, r); g.arcTo(a, b + e, a, b, r); g.arcTo(a, b, a + c, b, r); g.closePath(); }
        function text(s, a, b, size, weight, color, max, mid) {
            g.font = weight + " " + size + "px " + font; g.fillStyle = color; g.textBaseline = "alphabetic"; g.textAlign = mid ? "center" : rtl ? "right" : "left";
            s = String(s);
            while (max && s.length > 1 && g.measureText(s).width > max) s = s.slice(0, -2) + "…";
            g.fillText(s, X(a), b);
        }
        g.save();
        try { g.direction = rtl ? "rtl" : "ltr"; } catch (e) {}
        // its shape: round corners, a row of small bites on both sides, two bigger ones where the stub comes off
        g.beginPath();
        if (part === "body") g.rect(X(0, CUT), 0, CUT, H); else if (part === "stub") g.rect(X(CUT, W - CUT), 0, W - CUT, H); else g.rect(0, 0, W, H);
        g.clip();
        box(0, 0, W, H, 28);
        var s = g.createLinearGradient(0, 0, W, H); s.addColorStop(0, "#fbf2dd"); s.addColorStop(0.5, "#f1e3c4"); s.addColorStop(1, "#e8d6b0");
        g.fillStyle = part === "stub" ? ACC : s; g.fill();
        g.save(); g.clip();
        for (i = 0; i < 240; i++) { h = (h * 171 + 13) % 30269; x = h % W; h = (h * 171 + 13) % 30269; g.fillStyle = i % 2 ? "rgba(120,84,40,0.07)" : "rgba(255,255,255,0.3)"; g.fillRect(x, h % H, 3, 2); }
        g.fillStyle = ACC; if (part !== "body") g.fillRect(X(CUT, W - CUT), 0, W - CUT, H);
        g.fillRect(X(340, CUT - 340), 0, CUT - 340, 14); g.fillRect(X(340, CUT - 340), H - 14, CUT - 340, 14);
        g.restore();
        g.globalCompositeOperation = "destination-out"; g.fillStyle = "#000";
        for (i = 0; i < 12; i++) { [0, W].forEach(function (a) { g.beginPath(); g.arc(a, 52 + i * 36, 9, 0, 7); g.fill(); }); }
        [0, H].forEach(function (b) { g.beginPath(); g.arc(X(CUT), b, 24, 0, 7); g.fill(); });
        for (i = 0; i < 15; i++) { g.beginPath(); g.arc(X(CUT), 43 + i * 29.5, 4.5, 0, 7); g.fill(); }
        g.globalCompositeOperation = "source-over";
        // the poster
        box(40, 40, 280, 420, 12); g.save(); g.clip();
        g.fillStyle = ACC; g.fillRect(X(40, 280), 40, 280, 420);
        if (pic) { var k = Math.max(280 / pic.width, 420 / pic.height), pw = pic.width * k, ph = pic.height * k; g.drawImage(pic, X(40, 280) + (280 - pw) / 2, 40 + (420 - ph) / 2, pw, ph); }
        else { g.translate(X(180), 250); g.fillStyle = "rgba(255,244,214,0.9)"; g.beginPath(); for (i = 0; i < 10; i++) { var r = i % 2 ? 42 : 100, a = Math.PI * i / 5 - Math.PI / 2; g.lineTo(r * Math.cos(a), r * Math.sin(a)); } g.fill(); }
        g.restore();
        // the words: the title on two lines at most, smaller when it is long
        text("APL TV", 362, 66, 25, FAT, ACC); text(w.admit, CUT - 40 - (g.font = "700 21px " + font, g.measureText(w.admit).width), 65, 21, "700", "rgba(42,29,18,0.6)");
        var size = 74, lines = [];
        for (; size >= 32; size -= 4) {
            g.font = FAT + size + "px " + font; lines = [""];
            d.t.split(" ").forEach(function (q) { var l = lines[lines.length - 1], n = l ? l + " " + q : q; if (l && g.measureText(n).width > 480) lines.push(q); else lines[lines.length - 1] = n; });
            if (lines.length <= 2 && lines.every(function (l) { return g.measureText(l).width <= 480; })) break;
        }
        var y = 100 + size * 0.86;
        lines.slice(0, 2).forEach(function (l, n) { text(n === 1 && lines.length > 2 ? l + "…" : l, 362, y, size, FAT, INK, 484); y += size * 1.08; });
        if (d.s) text(w.ep, 362, y - size * 1.08 + 40, 26, "600", "rgba(42,29,18,0.72)", 480);
        g.strokeStyle = "rgba(42,29,18,0.28)"; g.lineWidth = 2; g.beginPath(); for (i = 0; i < 32; i++) { g.moveTo(X(362 + i * 15), 296); g.lineTo(X(370 + i * 15), 296); } g.stroke();
        [[w.date, w.day, 362, 292], [w.time, w.hour, 680, 170]].forEach(function (q) { text(q[0], q[2], 332, 18, "700", ACC, q[3]); text(q[1], q[2], 367, 29, "700", INK, q[3]); });
        if (w.names) { text(w.withe, 362, 406, 18, "700", ACC, 480); text(w.names, 362, 440, 27, "700", INK, 484); }
        else { for (i = 0, x = 362; x < 840; i++) { h = (h * 171 + 13) % 30269; k = 2 + h % 6; g.fillStyle = INK; g.fillRect(X(x, k), 396, k, 50); x += k + 3 + h % 5; } }
        // the stub
        var m = CUT + (W - CUT) / 2, L = "#fbf2dd";
        text(w.seat, m, 96, 24, "700", "rgba(251,242,221,0.75)", 260, 1); text(d.seat, m, 218, 118, FAT, L, 280, 1);
        g.strokeStyle = "rgba(251,242,221,0.35)"; g.beginPath(); g.moveTo(m - 90, 262); g.lineTo(m + 90, 262); if (!rtl) g.stroke();
        text(w.day, m, 312, 23, "600", L, 270, 1); text(w.hour, m, 346, 23, "600", L, 270, 1);
        for (i = 0, x = m - 100; x < m + 92; i++) { h = (h * 171 + 13) % 30269; k = 2 + h % 5; g.fillStyle = L; g.fillRect(X(x, k), 378, k, 46); x += k + 3 + h % 4; }
        text(w.no, m, 458, 21, "700", "rgba(251,242,221,0.8)", 270, 1);
        g.restore();
    }
    // the picture to keep or to send: the ticket on the dark red of the hall, 2720 by 1320
    function ticketPicture(d, pic, w, font, rtl) {
        var c = document.createElement("canvas"), k = document.createElement("canvas"), g = c.getContext("2d"), t = k.getContext("2d"), s;
        k.width = 2400; k.height = 1000; t.scale(2, 2); drawTicket(t, d, pic, w, font, rtl, "all");
        c.width = 2720; c.height = 1320;
        s = g.createRadialGradient(1360, 400, 60, 1360, 660, 1600); s.addColorStop(0, "#4a1b25"); s.addColorStop(0.55, "#1d0b11"); s.addColorStop(1, "#0a0608");
        g.fillStyle = s; g.fillRect(0, 0, 2720, 1320);
        g.shadowColor = "rgba(0,0,0,0.6)"; g.shadowBlur = 60; g.shadowOffsetY = 24;
        g.translate(1360, 660); g.rotate(-0.022); g.drawImage(k, -1200, -500);
        return c;
    }
    /*END*/
    function labels(t) {
        var d = new Date(t.at), names = (t.w || []).join(", ");
        function f(o) { try { return d.toLocaleDateString(TV.locale, o); } catch (e) { return d.toLocaleDateString(); } }
        return { admit: T("Admit One"), date: T("ticket|Date"), time: T("ticket|Time"), seat: T("ticket|Seat"), withe: T("ticket|With"), names: names, no: T("No. {n}", { n: ("000" + t.n).slice(-Math.max(4, String(t.n).length)) }),
                 day: f({ day: "numeric", month: "short", year: "numeric" }), hour: TV.hhmm(d), ep: t.s ? T("S{s} E{e}", { s: t.s, e: t.e }) : "" };
    }
    // the ticket in canvases of w pixels: ready(canvases) once its poster is there (or not); parts: ["all"] or ["body", "stub"]
    function paper(t, w, parts, ready) {
        var q = Math.min(2, w / 1200 * (TV.TIZEN || TV.WEBOS || TV.ANDROID ? 1 : Math.max(1, global.devicePixelRatio || 1)));
        var cs = parts.map(function (p) { var c = canvas("tkt__c", 1200, 500, q); c.style.width = w + "px"; c.style.height = Math.round(w * 500 / 1200) + "px"; c._part = p; c._keep = 1; return c; });
        function paint(pic) {
            var f = global.getComputedStyle(document.body).fontFamily, l = labels(t);
            cs.forEach(function (c) { c._g.clearRect(0, 0, 1200, 500); drawTicket(c._g, t, pic, l, f, rtl(), c._part); });
            if (ready) { var r = ready; ready = null; r(cs); }
        }
        poster(t, w > 700 ? "w342" : "w185", paint);
        return cs;
    }
    // its poster, or null (none, or not there in 2.5 s: drawn again with it if it comes later)
    function poster(t, size, cb) {
        if (!t.p) { cb(null); return; }
        var im = new Image(), gave = setTimeout(function () { cb(null); }, 2500);
        im.crossOrigin = "anonymous";                       // (a picture of the canvas can be saved then)
        im.onload = function () { clearTimeout(gave); cb(im); };
        im.onerror = function () { clearTimeout(gave); cb(null); };
        im.src = "https://image.tmdb.org/t/p/" + size + "/" + t.p + ".jpg";
    }
    /* The ticket's page for a phone: what it says is in the address after "#", which a browser never sends to a server */
    function link(t) {
        var base = (TV.account && TV.account.server ? TV.account.server() : "https://apl-tv-account.apl-tv.workers.dev") + "/ticket#", title = t.t, who = (t.w || []).join(", "), u;
        function pack() {
            var j = JSON.stringify([title, t.p || "", Math.round(t.at / 60000), who, t.seat, t.n, t.s || 0, t.e || 0, TV.lang]), b = unescape(encodeURIComponent(j));
            return base + global.btoa(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        }
        // a QR code of js/qr.js holds 213 letters
        while ((u = pack()).length > 210) { if (who.length > 12) who = who.slice(0, -3) + "…"; else if (title.length > 8) title = title.slice(0, -3) + "…"; else break; }
        return u;
    }
    function savePic(t, pic) {
        try {
            ticketPicture(t, pic, labels(t), global.getComputedStyle(document.body).fontFamily, rtl()).toBlob(function (b) {
                if (!b) { TV.toast(T("The picture could not be saved.")); return; }
                var a = document.createElement("a");
                a.href = global.URL.createObjectURL(b); a.download = ("APL TV - " + t.t).replace(/[\/:*?"<>|]+/g, " ").slice(0, 80) + ".png";
                document.body.appendChild(a); a.click(); document.body.removeChild(a);
                setTimeout(function () { global.URL.revokeObjectURL(a.href); }, 20000);
                TV.toast(T("Picture saved in your downloads."));
            }, "image/png");
        } catch (e) { TV.toast(T("The picture could not be saved.")); }
    }
    function phonePage(t, back) {
        var u = link(t), box = el("div", "fadd");
        box.appendChild(TV.qr.canvas(u, 300));
        TV.alert({ title: T("Your Ticket on Your Phone"), message: T("Scan the code: your ticket opens on your phone, to keep or to share. Nothing is stored on a server."), node: box, buttons: [{ label: T("Done"), run: back }], onCancel: back });
    }

    /* A ticket on the screen: at the end of a show it is printed, then its stub comes off; from the album it is just there */
    function ticketShow(t, fresh, back) {
        var s = stage({ kind: "ticket", onBack: function () { stop(); if (back) back(); }, onOk: function () { if (nav.current()) nav.onSelect(nav.index); },
            onKey: function (c) { nav.key(c); }, onTap: function (x) { var i = tiles.indexOf(tiles.filter(function (b) { return b.contains(x); })[0]); if (i >= 0) { nav.focus(i); nav.onSelect(i); } return true; } });
        if (rtl()) s.root.style.direction = "rtl";
        var w = Math.min(1080, s.W - 110), h = Math.round(w * 500 / 1200), box = el("div", "tkt"), row = el("div", "tkt__btns"), tiles = [], acts = [], move = !plain();
        function btn(label, icon, run) { var b = el("div", "btn", (icon ? TV.icon(icon, 28) : "") + esc(label)); row.appendChild(b); tiles.push(b); acts.push(run); }
        btn(fresh ? T("Keep It") : T("Close"), "check", function () { s.o.onBack(); });
        if (TV.PHONE) btn(T("Save or Share"), "upload", function () { if (!TV.openSite(link(t))) TV.toast(T("It did not open.")); });
        else btn(T("On Your Phone"), "phone", function () { phonePage(t); });
        if (TV.DESKTOP || (TV.WEB && !TV.PHONE)) btn(T("Save the Picture"), "download", function () { poster(t, "w342", function (pic) { savePic(t, pic); }); });
        if (fresh) btn(T("My Tickets"), "ticket", function () { stop(); album(); });
        else btn(T("Remove"), "trash", function () { TV.alert({ title: T("Remove this ticket?"), message: t.t, buttons: [{ label: T("Cancel") }, { label: T("Remove"), danger: true, run: function () { drop(t); stop(); if (back) back(); } }] }); });
        var nav = new TV.Nav({ onSelect: function (i) { acts[i](); } });
        s.nav.tiles = tiles; s.nav.focus = function (i) { nav.focus(i); };
        fade(s.house, 0, 1, 350); s.house.classList.add("st__house--soft");
        if (fresh) box.appendChild(el("div", "tkt__top", "<b>" + esc(T("That's the end!")) + "</b><span>" + esc(T("Here is your ticket. It is in your album too.")) + "</span>"));
        var slot = el("div", "tkt__slot"); slot.style.width = w + "px"; slot.style.height = h + "px";
        box.appendChild(slot); box.appendChild(row); s.root.appendChild(box);
        nav.setTiles(tiles, 0);
        fade(box, 0, 1, 400, 100);
        paper(t, w, fresh && move ? ["body", "stub"] : ["all"], function (cs) {
            if (S !== s) return;
            var in2 = el("div", "tkt__in"); cs.forEach(function (c) { in2.appendChild(c); }); slot.appendChild(in2);
            if (!fresh || !move) { anim(in2, [{ opacity: 0, transform: "scale(0.96)" }, { opacity: 1, transform: "scale(1)" }], 420, 0, "cubic-bezier(0.2,0.8,0.3,1)"); if (fresh) printer(0.1); return; }
            // printed: it comes out of the top of its slot by small steps, then the stub is torn off
            var fr = [], K = 16; for (var i = 0; i <= K; i++) { fr.push({ transform: "translate3d(0," + (-h * 1.02 * (1 - i / K)).toFixed(1) + "px,0)", offset: i / K }); if (i < K) fr.push({ transform: "translate3d(0," + (-h * 1.02 * (1 - i / K)).toFixed(1) + "px,0)", offset: (i + 0.45) / K }); }
            slot.classList.add("is-printing");
            anim(in2, fr, 900, 350, "linear"); printer(0.36);
            later(1500, function () {
                slot.classList.remove("is-printing"); tear(0);
                var d = rtl() ? -1 : 1;
                anim(cs[1], [{ transform: "translate3d(0,0,0) rotate(0deg)" }, { transform: "translate3d(" + 28 * d + "px,2px,0) rotate(" + 4 * d + "deg)" }], 520, 0, "cubic-bezier(0.2,0.9,0.3,1.2)");
                anim(cs[0], [{ transform: "rotate(0deg)" }, { transform: "rotate(" + -1.2 * d + "deg)" }], 520, 0, "cubic-bezier(0.2,0.9,0.3,1.2)");
            });
        });
        return s;
    }

    /* ---------- the album: every ticket, the last one first ---------- */
    function album() {
        if (!fan() && !all().length) { TV.becomeSupporter(T("Showtime")); return; }
        var l = all().sort(function (a, b) { return b.at - a.at; }), root = el("div", "tk"), W, cols, w, h, rows = [], col = 0, list, queue = [], busy = false, gone = false;
        root.setAttribute("data-own-touch", "");
        root.innerHTML = "<div class='tk__head'><div class='tk__title'>" + esc(T("My Tickets")) + "</div><div class='tk__n'>" + esc(l.length === 1 ? T("1 ticket") : l.length ? T("{n} tickets", { n: l.length }) : "") + "</div></div><div class='tk__clip'></div>";
        document.body.appendChild(root);
        W = root.clientWidth; cols = W < 1100 ? 1 : 3; var side = W < 1100 ? 34 : 96; w = Math.floor((W - 2 * side - (cols - 1) * 36) / cols); h = Math.round(w * 500 / 1200);
        for (var i = 0; i < l.length; i += cols) rows.push(l.slice(i, i + cols));
        // the tickets in sight drawn one at a time (each has its poster)
        function next() { if (busy || gone) return; var j = queue.shift(); if (!j) return; if (!root.contains(j.b)) { next(); return; } busy = true; paper(j.t, w, ["all"], function (cs) { j.b.appendChild(cs[0]); cs[0].style.opacity = 0; void cs[0].offsetWidth; cs[0].style.opacity = 1; busy = false; setTimeout(next, 16); }); }
        list = new TV.VList({ clip: root.querySelector(".tk__clip"), rowH: h + 44, viewH: root.querySelector(".tk__clip").clientHeight, top: 14, render: function (r) {
            var d = el("div", "tk__row"); d.style.paddingLeft = d.style.paddingRight = side + "px";       // (inside the clip: the one in focus grows)
            r.forEach(function (t) { var b = el("div", "tk__t"); b.style.width = w + "px"; b.style.height = h + "px"; b._t = t; d.appendChild(b); queue.push({ t: t, b: b }); });
            setTimeout(next, 0);
            return d;
        } });
        if (!l.length) root.querySelector(".tk__clip").appendChild(el("div", "tk__none", esc(T("No ticket yet. Start a movie with Showtime, on its page: your ticket is here once you have watched it."))));
        function mark() {
            [].forEach.call(root.querySelectorAll(".tk__t.is-focused"), function (x) { x.classList.remove("is-focused"); });
            var r = list.rowOf(list.index); if (!r) return;
            col = Math.min(col, r.children.length - 1); r.children[col].classList.add("is-focused");
        }
        function openOne(t) { if (t) ticketShow(t, false, function () { if (all().length !== l.length) { close(); album(); } }); }
        function close() { gone = true; TV.popNav(nav); if (root.parentNode) root.parentNode.removeChild(root); TV.shell && TV.shell.refreshView && TV.shell.refreshView(); }
        var nav = { backPress: close, key: function (c) {
            var K = TV.KEY, r = rows[list.index] || [];
            if (TV.isBack(c)) { close(); return; }
            if (c === K.UP || c === K.DOWN) { if (!list.move(c === K.UP ? -1 : 1)) TV.sound.edge(); mark(); }
            else if (c === K.LEFT || c === K.RIGHT) { var n = col + (c === K.LEFT ? -1 : 1); if (n < 0 || n >= r.length) TV.sound.edge(); else { col = n; TV.sound.tick(); mark(); } }
        }, ok: function () { openOne((rows[list.index] || [])[col]); } };
        root.addEventListener("click", function (e) { var b = e.target.closest(".tk__t"); if (b) openOne(b._t); });
        root.addEventListener("wheel", function (e) { if (!TV.NATIVE) { var ts = list.inner._tscroll; if (ts && ts.max() > 0) { ts.set(ts.get() + e.deltaY); mark(); } } });
        TV.pushNav(nav);
        list.set(rows, 0); mark();
        void root.offsetWidth; root.classList.add("is-on");
    }

    /* ---------- the button of a title's page (js/detail.js) ---------- */
    // add(cls, html, run); ep: the episode Play starts (a series); go(more): plays it from its start
    function offer(add, it, m, ep, go) {
        if (!it || (it.kind === "series" && !ep)) return;
        add("", TV.icon(fan() ? "ticket" : "lock", 28) + esc(T("Showtime")), function () {
            if (!fan()) { TV.becomeSupporter(T("Showtime")); return; }
            var len = it.kind === "movie" ? m.runtime || Math.round((it._dur || 0) / 60) : 0, mine = all().length;
            function run(brk) {
                start({ item: it, ep: ep, title: m.title || it.title || it.name, logo: m.logo ? TV.sized(m.logo, "w500") : "", poster: m.poster || it.poster, runtime: len, brk: brk, play: go,
                        sub: ep ? T("S{s} E{e}", { s: ep.season, e: ep.episode }) + (ep._name || ep.title ? " · " + (ep._name || ep.title) : "") : [m.year || it.year || "", len ? TV.runtime(len) : ""].filter(Boolean).join("  ·  ") });
            }
            if (len < LONG) { run(false); return; }
            var was = TV.load("showBreak", 0), bm = TV.beforeMovie;
            TV.menu(T("Showtime"), function () {
                var tr = bm && bm.item();
                return [
                    { label: T("In One Go"), icon: "play", focus: !was, run: function () { TV.save("showBreak", 0); run(false); } },
                    { label: T("With an Intermission"), sub: T("{n} minutes, at a quiet moment near the middle", { n: BREAK_MIN }), icon: "pause", focus: !!was, run: function () { TV.save("showBreak", 1); run(true); } }
                ].concat(tr ? [{ label: tr.label, icon: tr.icon, keep: true, run: tr.next }] : [], mine ? [{ label: T("My Tickets") + "  ·  " + mine, icon: "ticket", run: album }] : []);
            });
        });
        if (fan() && !plain() && TV.showhall) TV.showhall.warm();
    }
    // Settings (js/settings.js): the album, once there is one or for a Supporter
    function row() { var n = all().length; return n || fan() ? { label: T("My Tickets"), acc: "chevron", icon: "ticket", value: n ? String(n) : "", desc: T("The tickets of the movies you watched with Showtime, with their date, your seat and who was there."), run: album } : null; }

    TV.showtime = { offer: offer, start: start, album: album, row: row, isOn: function () { return !!S; }, stop: stop,
        _: { calm: calm, link: link, keep: keep, ticket: ticketShow, paper: paper, draw: drawTicket, labels: labels, stage: function () { return S; }, show: function () { return show; }, intermission: intermission } };
})(window);

/* ============================================================
   thememusic.js: (2.6) a series' own music on its page (Supporter).
   For the series of your Jellyfin, Emby or Plex server: the theme music
   the server keeps with them, once, low, a moment after the page opens.
   It fades away as soon as something plays or the page goes. TVs and
   computers. Settings > Playback > Theme Music.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, LOUD = 0.32, now = null;

    function can() { return !TV.PHONE && !!TV.data && TV.data.sources().some(function (s) { return (s.type === "jellyfin" || s.type === "plex") && !s.off; }); }
    function on() { return TV.pref("themeMusic") && !!TV.supporter && TV.supporter() && can(); }
    function fade(n, to, ms, then) {
        clearInterval(n.f);
        var a = n.a, from = a.volume, t0 = Date.now();
        n.f = setInterval(function () {
            var k = Math.min(1, (Date.now() - t0) / ms);
            try { a.volume = Math.max(0, Math.min(1, from + (to - from) * k)); } catch (e) {}
            if (k === 1) { clearInterval(n.f); if (then) then(); }
        }, 50);
    }
    function end(n) { clearInterval(n.f); clearInterval(n.w); clearTimeout(n.t); try { if (n.a) { n.a.pause(); n.a.removeAttribute("src"); n.a.load(); } } catch (e) {} n.a = null; }
    function stop() {
        var n = now; now = null;
        if (!n) return;
        clearInterval(n.w); clearTimeout(n.t);
        if (n.a && !n.a.paused) fade(n, 0, 450, function () { end(n); }); else end(n);
    }
    // the page is still in front, and nothing else is heard
    function quiet(n) {
        return TV.detail.isOpen() && now === n && !document.hidden && !(TV.osd && (TV.osd.isOpen() || TV.osd.info())) && !document.querySelector(".ytp.is-open") &&
            !(TV.preview && TV.preview.busy() && TV.pref("previewSound") === "on");
    }
    function start(it) {
        if (now && now.id === it.id) return;
        stop();
        if (it.kind !== "series" || !on() || !TV.media.themeOf) return;
        var n = now = { id: it.id };
        n.t = setTimeout(function () {
            TV.media.themeOf(it).then(function (url) {
                if (!url || !quiet(n)) return;
                var a = n.a = new Audio();
                a.preload = "auto"; a.volume = 0; a.src = url;
                a.onended = a.onerror = function () { if (now === n) now = null; end(n); };
                var p = a.play();
                if (p && p.then) p.then(null, function (e) { TV.log("theme music: " + (e && e.message)); end(n); });
                fade(n, LOUD, 1800);
                n.w = setInterval(function () { if (!quiet(n)) { if (now === n) stop(); else end(n); } }, 200);
            }, function () {});
        }, 900);
    }
    TV.themeMusic = { start: start, stop: stop, can: can, state: function () { return now ? { id: now.id, on: !!(now.a && !now.a.paused), v: now.a ? now.a.volume : 0 } : null; } };
})(window);

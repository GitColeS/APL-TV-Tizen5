/* ============================================================
   APL TV: pictures while you move in a title (2.5).
   Moving in a movie or an episode from your own Plex, Jellyfin or Emby server (the remote held or pressed, a finger, the mouse):
   the picture of that moment shows above the bar with its time, as on the server's own apps. The server makes the pictures
   (js/media.js scrub says which kind it has); this file asks for them, draws them and gives up quietly.
   - Nothing is asked before you start to move; one sheet (or the next pictures) is kept ahead, in the direction you go.
   - A server that has none, answers an error or answers too slowly: no picture, the bubble is what it was.
   - Nothing is stored: the pictures stay in the page's memory until the title closes.
   - Light Mode and small screens: a smaller picture and nothing kept ahead.
   - Playlists' movies have none (their providers don't make such pictures).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV;
    var st = null;                       // the title now: { v, state, prov, cache, order, last, shown, bad, dir, onReady }
    var MAXC = 6;

    function key(x) { return String(x); }
    function size(barW) {
        var w = TV.SMALL ? Math.max(120, Math.min(176, barW * 0.1)) : Math.max(150, Math.min(300, barW * 0.17));
        return Math.round(w);
    }
    function drop(c) {
        if (c.img) { c.img.onload = c.img.onerror = null; }
        if (c.blob) { try { global.URL.revokeObjectURL(c.blob); } catch (e) {} }
    }
    function close() {
        if (!st) return;
        st.dead = true;
        Object.keys(st.cache).forEach(function (k) { drop(st.cache[k]); });
        st = null;
    }
    function open(v, onReady) {
        close();
        if (!v || !TV.media || !TV.media.scrub || !/^media:/.test(String(v.url || ""))) return;
        st = { v: v, state: "idle", prov: null, cache: {}, order: [], last: 0, shown: null, bad: 0, dir: 1, onReady: onReady };
    }
    /* the first move: the server is asked what it has (once; 6 s at most) */
    function prepare(s) {
        s.state = "asking";
        TV.media.scrub(s.v).then(function (p) {
            if (st !== s) return;
            if (!p) { s.state = "none"; TV.log("scrub pictures: none on this server for this title"); return; }
            s.prov = p; s.state = "ready";
            TV.log("scrub pictures: " + p.kind + ", one every " + p.step + " s");
            if (s.onReady) s.onReady();
        }, function () { if (st === s) s.state = "none"; });
    }
    function give(s, why) {
        if (s.state === "gone") return;
        s.state = "gone";
        TV.log("scrub pictures: given up (" + why + ")");
        if (s.shown && s.shown.parentNode) s.shown.parentNode.removeChild(s.shown);
        if (s.onReady) s.onReady();
    }
    /* a picture asked for: kept in memory (6 at most; a sheet holds many moments) */
    function want(s, d) {
        var k = key(d.key), c = s.cache[k];
        if (c) return c;
        c = s.cache[k] = { ok: false, bad: false, img: null, blob: "" };
        s.order.push(k);
        while (s.order.length > MAXC) { var old = s.order.shift(); if (old !== k) { drop(s.cache[old]); delete s.cache[old]; } }
        function go(url) {
            if (s.dead || !s.cache[k] || s.cache[k] !== c) { if (url && url.indexOf("blob:") === 0) { try { global.URL.revokeObjectURL(url); } catch (e) {} } return; }
            if (!url) { c.bad = true; fail(s); return; }
            if (url.indexOf("blob:") === 0) c.blob = url;
            var im = new global.Image();
            c.img = im;
            im.onload = function () { c.ok = true; c.w = im.naturalWidth; c.h = im.naturalHeight; if (st === s && s.onReady) s.onReady(); };
            im.onerror = function () { c.bad = true; fail(s); };
            im.src = url;
            c.url = url;
        }
        // a slow server: given up after 12 s (the bubble goes on without)
        c.t = setTimeout(function () { if (!c.ok && !c.bad) { c.bad = true; fail(s); } }, 12000);
        if (d.fetch) d.fetch(go); else go(d.url);
        return c;
    }
    function fail(s) { if (st === s && ++s.bad >= 2) give(s, "two pictures did not come"); }
    function mk(bubble) {
        var el = bubble.querySelector(".osd__thumb");
        if (!el) {
            el = global.document.createElement("i");
            el.className = "osd__thumb";
            bubble.insertBefore(el, bubble.firstChild);
        }
        return el;
    }
    /* the buttons of the bar step aside while a picture is up (it would stand over them) */
    function host(bubble, on) {
        var pv = bubble;
        while (pv && !/(^| )pv( |$)/.test(pv.className || "")) pv = pv.parentNode;
        if (pv && pv.classList) pv.classList.toggle("thumb-on", on);
    }
    function clear(bubble) {
        var el = bubble && bubble.querySelector(".osd__thumb");
        if (el) el.parentNode.removeChild(el);
        if (bubble) { bubble.classList.remove("has-thumb"); host(bubble, false); }
        if (st) st.shown = null;
    }
    /* Called each time the cursor moves (js/osd.js drawVod): puts the picture of `sec` in the bubble and returns where the bubble's
       middle goes: x (where the cursor is) kept inside the bar, so the picture never goes out near its ends. */
    function draw(bubble, sec, x, barW) {
        var s = st;
        if (!s || s.state === "gone" || s.state === "none") { if (bubble.firstChild && bubble.querySelector(".osd__thumb")) clear(bubble); return x; }
        if (s.state === "idle") { prepare(s); return x; }
        if (s.state !== "ready" || !s.prov) return x;
        var d = s.prov.desc(Math.max(0, sec)), c = s.cache[key(d.key)], W = size(barW), el, k = key(d.key);
        if (!c) {
            // a picture of its own (Plex, Emby): asked for when the cursor rests for a moment, not for each press of a held key
            if (d.whole && s.moved && Date.now() - s.moved < 120) {
                clearTimeout(s.dt);
                s.dt = setTimeout(function () { if (st === s && s.onReady) s.onReady(); }, 130);
            } else c = want(s, d);
            s.moved = Date.now();
            if (!c) { if (s.had) { el = mk(bubble); s.shown = el; el.classList.add("is-wait"); bubble.classList.add("has-thumb"); host(bubble, true); return clampX(bubble, x, barW, W); } clear(bubble); return x; }
        }
        s.moved = Date.now();
        if (sec !== s.last) s.dir = sec >= s.last ? 1 : -1;
        s.last = sec;
        // one more kept ahead, where you are going (not on a small screen)
        if (!TV.SMALL && c) { var nd = s.prov.desc(Math.max(0, sec + s.dir * s.prov.span)); if (key(nd.key) !== k) want(s, nd); }
        el = mk(bubble);
        s.shown = el;
        if (c.bad) { if (s.state === "gone") return x; }
        if (c.ok) {
            var w0 = d.whole ? c.w : d.w, h0 = d.whole ? c.h : d.h, sc = W / w0, H = Math.round(h0 * sc);
            el.style.width = W + "px"; el.style.height = H + "px";
            el.style.backgroundImage = "url(\"" + c.url + "\")";
            el.style.backgroundSize = Math.round(c.w * sc) + "px " + Math.round(c.h * sc) + "px";
            el.style.backgroundPosition = "-" + Math.round((d.x || 0) * sc) + "px -" + Math.round((d.y || 0) * sc) + "px";
            el.classList.remove("is-wait");
            s.had = { W: W, H: H };
            bubble.classList.add("has-thumb"); host(bubble, true);
        } else if (s.had) {
            // the next sheet is on its way: the last picture, dimmed
            el.classList.add("is-wait");
            bubble.classList.add("has-thumb"); host(bubble, true);
        } else { clear(bubble); return x; }
        return clampX(bubble, x, barW, W);
    }
    function clampX(bubble, x, barW, W) {
        var bw = bubble.offsetWidth || W + 40, half = bw / 2, lo = half, hi = barW - half;
        return hi < lo ? barW / 2 : Math.max(lo, Math.min(hi, x));
    }
    TV.thumbs = { open: open, close: close, draw: draw, clear: clear, on: function () { return !!st && st.state !== "gone" && st.state !== "none"; } };
})(window);

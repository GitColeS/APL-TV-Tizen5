/* ============================================================
   worlds.js: (2.6) the themes that change the whole app, not only its
   colors (Settings > Display > Appearance > Theme).

   A world is a place built and lit in 3D (tools/looks/, Blender), given to
   the app in layers so they move over each other: its scenery behind the
   pages, its frames around the covers, its buttons, its sign for the tabs,
   its typefaces, its sounds. css/worlds.css dresses the app; this file
   brings the pictures and moves the scenery.

   Grand Cinema: a 1930s movie palace. The banner of Home is the hall: its
   film on the screen, between velvet drapes, and the hall takes its light.
   Everywhere you choose (the rows, the other pages) is the lobby, still
   behind the covers: lobby posters whose lamps chase when you are on them.
   The curtain moves for a reason only: it opens when the app starts, it
   closes at Play and opens on the film. Nothing else of the scenery moves.

   Space Station: your film in the big window of the cabin, over the desk; the
   other pages look at the Earth by night, which turns very slowly. At Play
   the two doors of the airlock shut, their wheel turns, they open on the film.

   The pictures (about 700 KB) come in one file, looks/<world>.json: with the
   app when its package has it, else from the same place as the updates, once,
   and kept on the screen. Until they are there the plain look stays.
   Light Mode: one still picture instead of the layers, and nothing moves.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el;
    var LIST = [
        { id: "cinema", name: T("Grand Cinema"), v: 1, desc: T("A 1930s movie palace: your film on its screen, between velvet curtains."),
          hall: "<i class='wld__beam'></i><i class='wld__dust'></i><i class='wld__stage'></i><i class='wld__tied is-l'></i><i class='wld__tied is-r'></i><i class='wld__val'></i><i class='wld__seats'></i>",
          lobby: "", front: "<i class='wld__cur is-l'></i><i class='wld__cur is-r'></i><i class='wld__val'></i>" },
        { id: "station", name: T("Space Station"), v: 1, desc: T("A cabin in orbit: your film in its window, the Earth by night behind your movies."),
          hall: "<i class='wld__stage'></i><i class='wld__val'></i>",
          lobby: "<i class='wld__earth'></i><i class='wld__sill'></i>",
          front: "<i class='wld__door is-r'></i><i class='wld__door is-l'><i class='wld__ring'></i><i class='wld__ring is-go'></i><i class='wld__lock'></i></i>" }
    ];
    var html = document.documentElement, now = null, asked = null, layer = null, front = null, urls = [], faces = [], tries = 0;

    // what it is drawn with: variables in the styles, pictures from memory (LG since webOS 4, Samsung since 2018)
    var can = !!(global.CSS && CSS.supports && CSS.supports("--a", "0") && global.Blob && global.URL && URL.createObjectURL && global.atob);
    function find(id) { for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return LIST[i]; return null; }
    function still() { return !!TV.pref("reduceMotion") || TV.SMALL; }
    // they come with Supporter. The choice stays on the profile without it, and comes back with it: the plain look meanwhile
    function fan() { return !!(TV.supporter && TV.supporter()); }

    /* ---------- its file ---------- */
    function bytes(b) { var s = global.atob(b), a = new Uint8Array(s.length), i; for (i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
    function get(url) {
        return new Promise(function (ok, no) {
            var x = new XMLHttpRequest();
            x.open("GET", url, true); x.timeout = 60000;
            x.onload = function () { var p = null; try { p = JSON.parse(x.responseText); } catch (e) {} if (p && p.look && p.art) ok(p); else no(new Error("no theme there")); };
            x.onerror = x.ontimeout = function () { no(new Error("not loaded")); };
            x.send();
        });
    }
    // key: where it is kept (3.1: js/showhall.js keeps its hall apart from the theme's pictures)
    function load(w, key) {
        var file = "looks/" + w.id + ".json";
        return TV.idb.get(key || "look").then(function (k) {
            if (k && k.look === w.id && k.v >= w.v) return k;
            var old = null;
            return get(file).then(function (p) { if (p.v >= w.v) return p; old = p; throw 0; }).then(null, function () {
                var up = global.TV_UPDATE;
                if (TV.WEB || !up) { if (old) return old; throw new Error("not here"); }
                // the scripts came by an update, the package has no picture or older ones
                return get((up.channel === "beta" ? up.BETA : up.RAW) + file).then(null, function (e) { if (old) return old; throw e; });
            }).then(function (p) { TV.idb.set(key || "look", p); return p; });
        });
    }

    /* ---------- put on, taken off ---------- */
    function url(b, type) { var u = URL.createObjectURL(new Blob([bytes(b)], { type: type })); urls.push(u); return u; }
    function off() {
        if (!now) return;
        html.classList.remove("w-on"); html.classList.remove("w-" + now.id); html.classList.remove("w-still");
        urls.forEach(function (u) { URL.revokeObjectURL(u); }); urls = [];
        faces.forEach(function (f) { try { document.fonts["delete"](f); } catch (e) {} }); faces = [];
        if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
        if (front && front.parentNode) front.parentNode.removeChild(front);
        layer = front = null; now = null;
        TV.sound.own(null);
        if (TV.look) TV.look.apply();
    }
    function on(w, p) {
        off();
        now = w;
        var calm = still(), k, name;
        for (k in p.art) html.style.setProperty("--w-" + k, "url(" + url(p.art[k], "image/webp") + ")");
        if (calm) for (k in p.small) html.style.setProperty("--w-" + k, "url(" + url(p.small[k], "image/webp") + ")");
        if (global.FontFace && document.fonts) for (k in p.fonts) {
            name = "World " + k;
            try { var f = new global.FontFace(name, "url(" + url(p.fonts[k], "font/woff2") + ")"); document.fonts.add(f); faces.push(f); f.load(); } catch (e) {}
        }
        var snd = {};
        for (k in p.snd) snd[k] = bytes(p.snd[k]).buffer;
        TV.sound.own(snd);
        layer = el("div", "wld");
        // the lobby lies over the hall: from one to the other, only it fades
        layer.innerHTML = "<div class='wld__hall'>" + (calm ? "<i class='wld__flat'></i>" :
            w.hall + "<i class='wld__tint'></i>") + "</div><div class='wld__lobby'>" + (calm || TV.PHONE ? "" : w.lobby) + "</div>";
        TV.$("bg").appendChild(layer);
        if (!calm && !TV.PHONE) {                       // (a phone turns sideways for a film: js/motion.js goes into the picture there)
            front = el("div", "wldf", w.front + "<div class='wldf__wait'><i class='osd__spin'></i></div>");
            // the app starts: the curtain is closed behind its logo, and opens on Home (begin)
            if (document.body.classList.contains("is-booting")) front.className = "wldf is-there is-down is-set";
            document.body.appendChild(front);
        }
        html.classList.add("w-on"); html.classList.add("w-" + w.id); html.classList.toggle("w-still", calm);
        if (TV.look) TV.look.apply();                 // its own color for the ticks and the bars, unless you chose one
        TV.log("theme " + w.id + (calm ? ", still" : ""));
    }
    function apply() {
        var w = can && fan() ? find(TV.pref("theme")) : null;
        asked = w;
        if (!w) { off(); return; }
        if (now === w && html.classList.contains("w-still") === still()) return;
        load(w).then(function (p) { tries = 0; if (asked === w) on(w, p); }, function (e) {
            TV.log("theme " + w.id + " " + e.message);
            // no network yet at start: asked again, three times
            if (tries++ < 3) setTimeout(function () { if (asked === w && now !== w) apply(); }, 15000 * tries);
        });
    }

    /* ---------- the light of the film on the hall ---------- */
    var inkOf = {}, lit = "";
    function light(u) {
        if (!layer || still() || u === lit) return;
        lit = u;
        var tint = layer.querySelector(".wld__tint");
        if (!u) { tint.classList.remove("is-on"); return; }
        if (inkOf[u]) { paint(inkOf[u]); return; }
        var im = new global.Image();
        im.crossOrigin = "anonymous";
        im.onload = function () {
            try {
                var c = document.createElement("canvas"), x, d, r = 0, g = 0, b = 0, n = 0, i, w;
                c.width = 16; c.height = 9;
                x = c.getContext("2d"); x.drawImage(im, 0, 0, 16, 9);
                d = x.getImageData(0, 0, 16, 9).data;
                // the bright and colored parts count more: they are what lights a room
                for (i = 0; i < d.length; i += 4) { w = 8 + Math.max(d[i], d[i + 1], d[i + 2]) + 2 * (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2])); r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; n += w; }
                var top = Math.max(r, g, b) / n || 1, up = Math.min(3, 235 / top);
                inkOf[u] = [r, g, b].map(function (v) { return Math.round(Math.min(255, v / n * up)); }).join(",");
                if (lit === u) paint(inkOf[u]);
            } catch (e) {}
        };
        im.src = u.replace(/(image\.tmdb\.org\/t\/p\/)[^\/]+/, "$1w92");
        function paint(c) { if (!layer) return; layer.style.setProperty("--film", c); tint.classList.add("is-on"); }
    }

    /* ---------- the curtain, or the doors, in front of everything (js/motion.js play) ----------
       CLOSE and OPEN: the times of css/worlds.css .wldf. HOLD: it is seen closed a moment, even for a film there at once */
    var CLOSE = 640, OPEN = 1000, HOLD = 260, upTimer = null, waitTimer = null, downAt = 0;
    function down() { return !!front && front.classList.contains("is-down"); }
    function raise(now) {
        if (!down()) return;
        clearTimeout(upTimer); clearTimeout(waitTimer);
        var early = now ? 0 : downAt + CLOSE + HOLD - Date.now();
        if (early > 0) { upTimer = setTimeout(raise, early); return; }
        front.classList.remove("is-set"); front.classList.remove("is-slow");
        front.classList.toggle("is-page", !!now);          // a page behind, not a film: its own valance is there already, at the same place
        void front.offsetWidth;
        front.classList.remove("is-down");
        upTimer = setTimeout(function () { if (front) front.classList.remove("is-there"); }, OPEN + 100);
    }
    // it opens already, on a page instead of a film (Back at that moment)
    function aside() { if (!front || down() || !front.classList.contains("is-there")) return false; front.classList.add("is-page"); return true; }
    // closes it; the time it takes
    function drop() {
        if (!front || still()) return 0;
        clearTimeout(upTimer); clearTimeout(waitTimer);
        if (down()) return 0;
        front.classList.remove("is-page"); front.classList.add("is-there");
        void front.offsetWidth;                       // drawn open first, or it would not move
        front.classList.add("is-down");
        downAt = Date.now();
        TV.sound.play("curtain");
        waitTimer = setTimeout(function () { if (down()) front.classList.add("is-slow"); }, CLOSE + 1400);      // a slow film: something turns
        upTimer = setTimeout(function () { raise(true); }, 8000);            // one that does not come: its message is behind
        return CLOSE;
    }
    // js/app.js: the logo of the start goes
    function begin() { if (down()) setTimeout(function () { raise(true); }, 260); }

    TV.onPref(function (k) { if (k === "theme" || k === "reduceMotion" || k === "light") apply(); });
    TV.worlds = { load: load, url: function (b, type) { return URL.createObjectURL(new Blob([bytes(b)], { type: type })); }, list: LIST, can: can, fan: fan, find: find, apply: apply, on: function () { return now ? now.id : ""; }, light: light, raise: raise, drop: drop, down: down, aside: aside, begin: begin, curtain: function () { return !!front && !still(); } };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply); else apply();
})(window);

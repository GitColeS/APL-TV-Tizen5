/* ============================================================
   whois.js (2.6): Who Is That? (Supporter), on the player's pause screen.

   "You're watching" shows six actors of the title to everyone (js/osd.js).
   For a Supporter: the people of this very episode, its guests included,
   each with the name of the character, and where you saw them before:
   "You saw them in Breaking Bad", from this profile's own history. Down
   goes to them, OK opens a person's page (js/person.js) with the video
   waiting in the corner; Back comes back to it.

   Who plays in an episode comes from TMDB, through APL TV's data server
   (/v1/cast), else from TMDB itself, else the series' own cast.
   Where you saw them is worked out here, on the screen: the casts of the
   titles you watched, already kept for their pages, then the person's own
   filmography, kept too. What you watched is told to nobody.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t, D = TV.data, el = TV.el, esc = TV.esc;
    var MAX = 24, STEP = 262, SHOWN = 6;
    var W = null;                     // { v (the video), box, row, people, cards, i (the one in focus, -1: none) }
    function fan() { return !!(TV.supporter && TV.supporter()); }

    /* ---------- where this profile saw them ----------
       seen: { of: the profile and its history's mark, by: { person: [the titles] }, titles: { "tv:1396": the title } } */
    var seen = null, building = null;
    function watched() {
        var by = {}, out = [];
        function add(x) { if (x && x.item && x.item.id && !by[x.item.id]) { by[x.item.id] = 1; out.push({ item: x.item, at: x.at || 0, done: x.done !== false, n: x.n || 0 }); } }
        D.watchedTitles(200).forEach(add);
        // begun and not finished: a movie of which half an hour was seen counts too, a series with an episode seen
        D.history().forEach(function (h) { var r = h.item.kind === "movie" && !h.done ? D.resumeOf(h.item.id) : null; if (h.done || h.item.kind === "series" || (r && r.pos > 1800)) add({ item: h.item, at: h.at, done: h.done }); });
        return out.sort(function (a, b) { return b.at - a.at; }).slice(0, 200);
    }
    function index() {
        var l = watched(), of = [TV.profiles.current().id, l.length, l.length ? l[0].at : 0].join("|");
        if (seen && seen.of === of) return Promise.resolve(seen);
        if (building && building.of === of) return building.p;
        var x = { of: of, by: {}, titles: {} }, i = 0;
        // three at a time, from what is kept on the screen (a title never opened is asked to TMDB once)
        function one() {
            var t = l[i++];
            if (!t) return Promise.resolve();
            return TV.meta.lookup(t.item).then(function (m) {
                if (!m || !m.tmdbId) return;
                var o = { t: m.title || t.item.title || t.item.name, id: m.tmdbId, kind: t.item.kind === "series" ? "tv" : "movie", at: t.at };
                x.titles[o.kind + ":" + o.id] = o;
                (m.cast || []).forEach(function (c) { if (c && c.id) (x.by[c.id] = x.by[c.id] || []).push(o); });
            }, function () {}).then(one);
        }
        building = { of: of, p: Promise.all([one(), one(), one()]).then(function () { building = null; return (seen = x); }) };
        return building.p;
    }
    // the titles this person was seen in, but this one, the last watched first
    function where(x, id, not) { return (x.by[id] || []).filter(function (o) { return o.kind + ":" + o.id !== not; }).sort(function (a, b) { return b.at - a.at; }); }
    /* Not in the casts kept (twenty names a title): in the person's own filmography. A series only when they are in many
       of its episodes: a guest of one episode you may not have seen is not claimed */
    function filmography(x, p, not) {
        return TV.meta.person(p.id).then(function (info) {
            var out = [];
            ((info && info.credits) || []).forEach(function (c) {
                var o = x.titles[c.kind + ":" + c.id];
                if (!o || c.kind + ":" + c.id === not || /^(Director|Creator)$/.test(c.role) || /\b(self|himself|herself)\b/i.test(c.role) || (c.kind === "tv" && c.eps < 8) || out.indexOf(o) >= 0) return;
                out.push(o);
            });
            return out.sort(function (a, b) { return b.at - a.at; });
        }, function () { return []; });
    }

    /* ---------- on the pause screen ---------- */
    function initials(n) { return String(n || "").split(/\s+/).map(function (w) { return w.charAt(0); }).join("").slice(0, 2).toUpperCase(); }
    function card(p) {
        var c = el("div", "wh__p", "<i>" + esc(initials(p.name)) + "</i><b>" + esc(p.name) + "</b><span>" + esc(p.role || (p.guest ? T("Guest") : "")) + "</span><em></em>"), im;
        if (p.photo) { im = new Image(); im.onload = function () { var i = c.firstChild; i.textContent = ""; i.style.backgroundImage = TV.cssUrl(im.src); }; im.src = TV.sized(p.photo, "w185"); }
        c._p = p;
        return c;
    }
    function tellSeen(c, l) {
        if (!l.length) return;
        var e = c.querySelector("em");
        e.innerHTML = "<small>" + esc(T("You saw them in")) + "</small><u>" + esc(l[0].t) + "</u>" + (l.length > 1 ? "<small>" + esc(l.length === 2 ? T("and 1 more title") : T("and {n} more titles", { n: l.length - 1 })) + "</small>" : "");
        e.classList.add("is-on");
    }
    /* draw: the pause screen was just drawn (js/osd.js showPause): the people under it */
    function draw(box, v, m) {
        var old = W && W.v === v && W.box === box ? W : null;
        box.classList.remove("has-wh");
        if (!fan() || !v || !v.item) { W = null; return; }
        if (!m || !m.tmdbId) return;
        var w = old && old.people && old.id === m.tmdbId ? old : { v: v, box: box, id: m.tmdbId, people: null, cards: [], i: -1, x: 0 };
        W = w; w.i = -1;
        box.classList.add("has-wh");
        if (w.root) { box.appendChild(w.root); paint(); return; }
        w.root = el("div", "wh", "<div class='wh__head'><b>" + esc(v.ep ? T("In This Episode") : T("In This Movie")) + "</b>" + (TV.PHONE ? "" : "<span>▼ " + esc(T("Who is that?")) + "</span>") + "</div><div class='wh__clip'><div class='wh__row'></div></div>");
        w.row = w.root.querySelector(".wh__row");
        ["pointerdown", "pointerup", "pointermove"].forEach(function (n) { w.root.addEventListener(n, function (e) { if (e.target.closest(".wh__p, .wh__clip")) e.stopPropagation(); }); });
        w.root.addEventListener("click", function (e) { var c = e.target.closest(".wh__p"); if (c && W === w) { w.i = w.cards.indexOf(c); paint(); openPerson(); } });
        // a mouse's wheel
        w.root.addEventListener("wheel", function (e) { if (W !== w || TV.NATIVE || !w.cards.length) return; e.stopPropagation(); slide(w, w.x + (e.deltaY > 0 || e.deltaX > 0 ? 1 : -1)); if (w.idle && w.more) w.more(); });
        box.appendChild(w.root);
        var cast = (m.cast || []).filter(function (c) { return c && c.id; }), not = (v.ep ? "tv:" : "movie:") + m.tmdbId;
        (v.ep && TV.meta.episodeCast ? TV.meta.episodeCast(m.tmdbId, v.ep.season, v.ep.episode) : Promise.resolve(null)).then(function (l) {
            // nothing on this episode: the series' own cast, as today, with the characters
            put((l && l.length ? l : cast).slice(0, MAX));
        }, function () { put(cast.slice(0, MAX)); });
        function put(l) {
            if (W !== w) return;
            w.people = l;
            if (!l.length) { box.classList.remove("has-wh"); box.removeChild(w.root); W = null; return; }
            l.forEach(function (p) { var c = card(p); w.cards.push(c); w.row.appendChild(c); });
            paint();
            index().then(function (x) {
                if (W !== w) return;
                var todo = [];
                w.cards.forEach(function (c) { var s = where(x, c._p.id, not); if (s.length) tellSeen(c, s); else todo.push(c); });
                // the others, one after the other while it stays paused: the ones in sight first
                w.more = function () {
                    if (W !== w || !Object.keys(x.titles).length || !shown()) { w.more = null; return; }
                    var c = todo.filter(function (q) { var n = w.cards.indexOf(q); return n >= w.x && n < w.x + SHOWN + 1; })[0];
                    if (!c) { w.idle = true; return; }
                    todo.splice(todo.indexOf(c), 1); w.idle = false;
                    filmography(x, c._p, not).then(function (s) { if (W === w) { tellSeen(c, s); setTimeout(function () { if (w.more) w.more(); }, 60); } });
                };
                w.more();
            });
        }
    }
    function shown() { return !!W && W.box.parentNode && W.box.parentNode.classList.contains("is-pausing"); }
    function paint() {
        var w = W;
        if (!w || !w.cards.length) return;
        w.cards.forEach(function (c, k) { c.classList.toggle("is-focused", k === w.i); });
        w.root.classList.toggle("is-in", w.i >= 0);
        var x = Math.max(0, Math.min(w.i - 2, w.cards.length - SHOWN));
        if (w.i < 0) x = 0;
        // (a phone: the row follows the finger by itself)
        if (!TV.NATIVE) slide(w, x);
        if (w.idle && w.more) w.more();
    }
    function slide(w, x) { w.x = Math.max(0, Math.min(x, w.cards.length - SHOWN)); w.row.style.transform = "translateX(" + -w.x * STEP + "px)"; }
    // the remote on the pause screen (js/osd.js asks here first): true when it was for the people
    function key(code) {
        var K = TV.KEY, w = W;
        if (!w || !w.cards.length || !shown()) return false;
        if (w.i < 0) { if (code !== K.DOWN) return false; w.i = 0; TV.sound.tick(); paint(); return true; }
        if (code === K.LEFT || code === K.RIGHT) { var n = w.i + (code === K.LEFT ? -1 : 1); if (n < 0 || n >= w.cards.length) TV.sound.edge(); else { w.i = n; TV.sound.tick(); paint(); } return true; }
        if (code === K.UP || TV.isBack(code)) { w.i = -1; TV.sound.tick(); paint(); return true; }
        if (code === K.DOWN) { TV.sound.edge(); return true; }
        return false;
    }
    function ok() { if (!W || W.i < 0 || !shown()) return false; openPerson(); return true; }
    /* Their page. The video waits in the corner where the screen can (else the player closes, its place kept); Back from
       the page: the video again, where it was. A title chosen on the page: it stays in the corner */
    function openPerson() {
        var w = W, p = w && w.cards[w.i] && w.cards[w.i]._p, v = w && w.v;
        if (!p) return;
        TV.osd.film.quiet();
        var corner = TV.osd.pip.start();
        if (!corner) TV.osd.close();
        TV.person.open({ id: p.id, name: p.name, role: p.role, photo: p.photo }, v.item);
        var nav = TV.topNav(), was = nav && nav.key;
        if (!corner || !was) return;
        nav.key = function (c) {
            was.apply(nav, arguments);
            if (TV.person.isOpen()) return;
            nav.key = was;
            if (TV.isBack(c) && TV.osd.pip.on() && TV.osd.film.now() === v) TV.osd.pip.full();
        };
        var t = setInterval(function () { if (!TV.person.isOpen()) { clearInterval(t); if (nav.key !== was) nav.key = was; } }, 500);
    }

    TV.whois = { draw: draw, key: key, ok: ok, _: { index: index, watched: watched, state: function () { return W; } } };
})(window);

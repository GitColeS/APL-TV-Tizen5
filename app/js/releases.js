/* ============================================================
   releases.js: (2.6) Movies > Calendar, the movies to come.

   Yours first in mind: the ones you wait for, and the next movie of each
   saga you watched or keep in My List. Then the ones your country waits
   for most in the coming three months. In the order of their dates, all
   from TMDB (kept 12 hours).

   OK on one that is not in your playlists: what it is, when it comes to
   theaters and home, its trailer, and "Tell Me When It's Here": the day
   one of your playlists (or addons) has it, APL TV says so and puts it
   in My List. "waiting": [{ id, k, t, o, y, p, d, at, here }], per profile
   (k: "tv" for a series).

   (3.1, #209) Series > Calendar: after the next episodes of your own series
   (js/vod.js), the new series most waited for in the coming three months,
   with the same window and the same "Tell Me When It's Here".
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data, DAY = 86400000;
    var st = { at: 0, sig: "", items: [], info: {}, asking: null, cbs: [], again: false }, tries = 0, failed = false;

    function can() { return TV.meta.enabled() && !(TV.profiles && TV.profiles.isKid()); }
    function waiting() { var l = TV.load("waiting", []); return Array.isArray(l) ? l.filter(function (x) { return x && x.id; }) : []; }
    function sameOne(x, r) { return +x.id === +r.id && (x.k || "") === (r.k || ""); }
    function films() { return waiting().filter(function (x) { return x.k !== "tv"; }); }
    // r: { id, k }
    function isWaiting(r) { return waiting().some(function (x) { return sameOne(x, r) && !x.here; }); }
    function noon(d) { return d ? Date.parse(d + "T12:00:00") : 0; }

    function load(done) {
        var seen = {}, mine = D.recentlyWatched("movies").slice(0, 60).concat(D.itemsIn("movies", "mylist").slice(0, 60)).filter(function (x) { if (!x || seen[x.id]) return false; seen[x.id] = 1; return true; });
        var sig = mine.map(function (x) { return x.id; }).join(",") + "|" + films().map(function (x) { return x.id; }).join(",") + "|" + TV.langKey;
        if (st.sig === sig && Date.now() - st.at < 30 * 60000) return false;
        if (st.asking === sig) { st.cbs.push(done); return true; }
        st.asking = sig; st.cbs = [done]; failed = false;
        var sagas = {}, i = 0, from = Date.now() - 3 * DAY, by = {};
        function next() {
            if (i >= mine.length) return Promise.resolve();
            return TV.meta.lookup(mine[i++]).then(function (m) { if (m && m.collection) sagas[m.collection.id] = m.collection.name || ""; }, function () {}).then(next);
        }
        // why: "wait" (asked for), "saga", "" (the country's); the first reason said stays
        function add(r, why, saga) {
            var w = noon(r.d);
            if (r.id && by[r.id] && !why && w) { by[r.id].when = w; return; }           // your country's own day
            if (!r.id || by[r.id] || !w || w < from || w - Date.now() > (why ? 900 : 95) * DAY) return;
            by[r.id] = { ref: r, when: w, why: why, saga: saga || "" };
        }
        Promise.all([next(), next(), next()]).then(function () {
            films().forEach(function (x) { if (!x.here) add(x, "wait"); });
            return Promise.all(Object.keys(sagas).slice(0, 24).map(function (id) { return TV.meta.coming(id).then(function (l) { if (l.failed) failed = true; l.forEach(function (r) { add(r, "saga", sagas[id]); }); }); }).concat(
                [TV.meta.coming("").then(function (l) { if (l.failed) failed = true; by._ = l; })]));
        }).then(function () {
            var l = by._ || []; delete by._;
            l.forEach(function (r) { add(r, ""); });
            var refs = Object.keys(by).map(function (k) { return by[k].ref; });
            return D.findTitles("movies", refs, true).then(function (found) { found.forEach(function (it) { var f = it._ref && by[it._ref.id]; if (f && !f.it) f.it = it; }); }, function () {});
        }).then(function () {
            var info = {}, l = Object.keys(by).map(function (k) { var f = by[k]; if (!f.it) f.it = item(f.ref); info[f.it.id] = f; return f; })
                .filter(function (f) { return !D.isHidden(f.it); }).sort(function (a, b) { return a.when - b.when; });
            finish(l.map(function (f) { return f.it; }), info);
        }, function (e) { TV.log("movies to come: " + (e && e.message)); finish([], {}); });
        function finish(items, info) {
            var cbs = st.cbs;
            /* TMDB busy (a first start asks it hundreds of things, and it then pauses for 30 s) or no network: what came is
               shown, and the rest is asked again by itself, four times at most */
            var again = failed && tries < 4;
            st = { at: Date.now() - (items.length && !failed ? 0 : 29 * 60000), sig: sig, items: items, info: info, asking: null, cbs: [], again: again };
            if (again) { tries++; setTimeout(function () { if (st.asking || !st.again) return; st.at = 0; if (!load(function () { cbs.forEach(function (cb) { try { cb(); } catch (e) {} }); })) st.again = false; }, (TV.meta.pause() || 8000) + 700); }
            else if (!failed) tries = 0;
            cbs.forEach(function (cb) { try { cb(); } catch (e) {} });
        }
        return true;
    }
    // a movie or a series no playlist has yet, for the grid (js/vod.js opens it with open() below, never as a title to play)
    var made = {};
    function item(r) { var k = (r.k || "") + r.id; return made[k] || (made[k] = { id: "soon:" + k, kind: r.k === "tv" ? "series" : "movie", title: r.t, name: r.t, year: r.y || 0, poster: r.p || "", tmdb: r.id, rating: 0, added: 0, soon: r }); }

    /* ---------- (3.1, #209) the new series to come ---------- */
    var tv = { at: 0, sig: "", items: [], info: {}, asking: null, cbs: [] };
    function loadSeries(done) {
        if (!can()) return false;
        var mine = waiting().filter(function (x) { return x.k === "tv"; }), sig = mine.map(function (x) { return x.id; }).join(",") + "|" + TV.langKey;
        if (tv.sig === sig && Date.now() - tv.at < 30 * 60000) return false;
        if (tv.asking === sig) { tv.cbs.push(done); return true; }
        tv.asking = sig; tv.cbs = [done];
        var by = {}, from = Date.now() - 3 * DAY, bad = false;
        function add(r, why) { var w = noon(r.d); if (r.id && !by[r.id] && w && w >= from) by[r.id] = { ref: r, when: w, why: why, saga: "", tv: true }; }
        mine.forEach(function (x) { if (!x.here) add(x, "wait"); });
        TV.meta.comingSeries().then(function (l) {
            bad = !!l.failed;
            l.forEach(function (r) { add(r, ""); });
            return D.findTitles("series", Object.keys(by).map(function (k) { return by[k].ref; }), true).then(function (found) { found.forEach(function (it) { var f = it._ref && by[it._ref.id]; if (f && !f.it) f.it = it; }); }, function () {});
        }).then(function () {
            var info = {}, l = Object.keys(by).map(function (k) { var f = by[k]; if (!f.it) f.it = item(f.ref); return f; }).filter(function (f) { return !D.isHidden(f.it); }).sort(function (a, b) { return a.when - b.when; });
            l.forEach(function (f) { info[f.it.id] = f; });
            over(l.map(function (f) { return f.it; }), info);
        }, function (e) { TV.log("series to come: " + (e && e.message)); bad = true; over([], {}); });
        function over(items, info) {
            var cbs = tv.cbs;
            // no answer: asked again a minute later, when the page is opened
            tv = { at: Date.now() - (bad ? 29 * 60000 : 0), sig: sig, items: items, info: info, asking: null, cbs: [] };
            cbs.forEach(function (cb) { try { cb(); } catch (e) {} });
        }
        return true;
    }
    function infoOf(it) { return st.info[it.id] || tv.info[it.id]; }

    function dayOf(w) {
        var d = new Date(w), n = new Date(), days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / DAY);
        var s = days === 0 ? T("Today") : days === 1 ? T("Tomorrow") : days === -1 ? T("Yesterday") : days > 1 && days < 7 ? d.toLocaleDateString(TV.locale, { weekday: "long" })
              : d.toLocaleDateString(TV.locale, d.getFullYear() === n.getFullYear() || days < 200 ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
        return s.charAt(0).toUpperCase() + s.slice(1);
    }
    // (3.6, #209) a new series' day is the one of its own country, said when it isn't yours: "12 Dec (US) · New Series"
    function label(it) { var f = infoOf(it); return f ? dayOf(f.when) + (f.tv && f.ref && f.ref.c && f.ref.c !== TV.meta.watchRegion() ? " (" + f.ref.c + ")" : "") + (f.why === "saga" ? " · " + T("Your Saga") : f.tv ? " · " + (TV.PORTRAIT ? T("S{s} E{e}", { s: 1, e: 1 }) : T("New Series")) : "") : ""; }

    /* ---------- a movie to come, opened ---------- */
    function open(it, after) {
        var r = it.soon, f = infoOf(it) || { why: "" }, node = el("div", "soon"), pic = el("div", "soon__pic"), words = el("div", "soon__t"), shut = null, my = {};
        open.now = my;
        if (r.p) pic.style.backgroundImage = "url('" + r.p + "')";
        node.appendChild(pic); node.appendChild(words);
        function draw(m, when) {
            var dates = [];
            if (when && when.theater) dates.push([T("In Theaters"), when.theater]);
            if (when && when.home) dates.push([T("At Home"), when.home]);
            if (!dates.length) dates.push([r.k === "tv" ? T("First Episode") : T("Release"), r.d]);
            words.innerHTML = "<div class='soon__dates'>" + dates.map(function (d) { return "<span><small>" + esc(d[0]) + "</small><b>" + esc(new Date(noon(d[1])).toLocaleDateString(TV.locale, { day: "numeric", month: "long", year: "numeric" })) + "</b></span>"; }).join("") + "</div>" +
                (f.why === "saga" && f.saga ? "<p class='soon__saga'>" + esc(f.saga) + "</p>" : "") + "<p class='soon__plot'>" + esc((m && m.overview) || r.v || T("No summary yet.")) + "</p>" +
                (m && m.director && m.director.length ? "<p class='soon__by'>" + esc(m.genres.concat(m.director).join(" · ")) + "</p>" : "");
        }
        draw(null, null);
        function show(m) {
            var b = [], on = isWaiting(r);
            b.push(on ? { label: T("Stop Waiting for It"), run: function () { wait(r, false); if (after) after(); } } : { label: T("Tell Me When It's Here"), run: function () { wait(r, true); if (after) after(); } });
            if (m && m.trailer && TV.video && !TV.STORE) b.push({ label: T("Trailer"), run: function () { TV.video.play({ id: m.trailer, title: r.t, channel: T("Trailer"), noRefuse: true, hint: T("OK pause · ◀ ▶ 10 s · Back to the title") }); } });
            b.push({ label: T("Close") });
            shut = TV.alert({ title: r.t, cls: "is-soon", node: node, buttons: b });
        }
        var given = false;
        // its trailer is known in a moment: the window comes with it, or without it after 0.7 s
        var late = setTimeout(function () { given = true; show(null); }, 700);
        TV.meta.lookup(it, r.id).then(function (m) {
            if (open.now !== my) return;
            draw(m, my.when); my.m = m;
            if (!given) { clearTimeout(late); given = true; show(m); }
        }, function () {});
        if (r.k !== "tv") TV.meta.releaseDays(r.id).then(function (w) { my.when = w; if (open.now === my) draw(my.m, w); }, function () {});
        return shut;
    }

    /* ---------- the ones you wait for ---------- */
    function wait(r, on) {
        var l = waiting().filter(function (x) { return !sameOne(x, r); });
        if (on) l.push({ id: r.id, k: r.k || undefined, t: r.t, o: r.o || "", y: r.y || 0, p: r.p || "", d: r.d || "", at: Date.now() });
        TV.save("waiting", l.slice(-60));
        st.at = 0; tv.at = 0;
        TV.toast(on ? T("APL TV tells you when “{name}” is in your playlists", { name: r.t }) : T("“{name}” is no longer waited for", { name: r.t }));
    }
    // each time the playlists are read: is one of them there?
    var checked = 0;
    function check() {
        var l = waiting().filter(function (x) { return !x.here; });
        if (!l.length || !D.catalog() || Date.now() - checked < 10 * 60000) return;
        checked = Date.now();
        // before its day, a playlist's copy only by its TMDB number or its very name and year; an addon is asked once it is out
        var out = l.filter(function (x) { return noon(x.d) < Date.now(); }), soon = l.filter(function (x) { return out.indexOf(x) < 0; });
        function of(l, k) { return l.filter(function (x) { return (x.k === "tv") === (k === "series"); }); }
        Promise.all([D.findTitles("movies", of(out, "movies")), D.findTitles("movies", of(soon, "movies"), true), D.findTitles("series", of(out, "series")), D.findTitles("series", of(soon, "series"), true)]).then(function (r) {
            var here = {}, keyOf = function (x) { return (x.k || "") + x.id; };
            r[0].concat(r[1], r[2], r[3]).forEach(function (it) { var k = it._ref && keyOf(it._ref); if (k && !here[k] && !D.isHidden(it)) here[k] = it; });
            var ids = Object.keys(here);
            if (!ids.length) return;
            TV.save("waiting", waiting().map(function (x) { if (here[keyOf(x)]) x.here = Date.now(); return x; }).filter(function (x) { return !x.here || Date.now() - x.here < 30 * DAY; }));
            ids.forEach(function (id) { if (!D.inMyList(here[id].id)) D.toggleMyList(here[id].id); });
            st.at = 0; tv.at = 0;
            var first = here[ids[0]];
            TV.log("titles waited for: " + ids.length + " here");
            TV.toast(ids.length === 1 ? T("“{name}” is here: it is in My List", { name: first.title || first.name }) : T("{n} titles you waited for are here: they are in My List", { n: ids.length }));
        }, function () {});
    }
    var timer = null;
    function later(ms) { clearTimeout(timer); timer = setTimeout(check, ms); }
    D.onChange(function (w) { if (w === "catalog") later(20000); });
    setInterval(function () { later(0); }, 6 * 3600000);

    TV.releases = { can: can, load: load, items: function () { return st.items.slice(); }, asking: function () { return !!st.asking || !!st.again; }, info: infoOf,
                    loadSeries: loadSeries, series: function () { return can() ? tv.items.slice() : []; }, askingSeries: function () { return !!tv.asking; }, label: label, open: open, wait: wait, waiting: waiting, isWaiting: isWaiting,
                    check: function () { checked = 0; check(); } };
})(window);

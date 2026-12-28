/* ============================================================
   year.js (3.0): Your Year. What you watched this year told in seven to
   nine full pictures, one thing said in each, and a card to share at the
   end. Free, for everyone.

   It comes to Home from December 15 to January 31 (one row, gone once it
   was seen or hidden in Settings > Home); the rest of the time it is in
   Settings, beside the Cinema Passport.

   Where the numbers come from: the minutes noted by js/watchlog.js (year),
   and for the time before they were noted, your watch history (js/data.js,
   the resume points: an episode or a movie seen to its end counts its
   length, else the place where you stopped). All of it is on the screen
   already, worked out here, and goes nowhere. Nothing is ever guessed: a
   scene without enough to say is left out, and what depends on the titles'
   details (genre, countries, actor) is only said when they are known.
   A kids profile: its own titles that it may see, no hours, no channel.

   How it moves: one camera going through one place. Each scene is made of
   layers, each at its distance; from a scene to the next they all follow
   the same move on the same curve, the near ones more than the far ones
   (go). Only transform and opacity, the next scene drawn before it is
   needed. Light Mode and Reduce Motion: the same scenes, still, one fading
   into the other.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data, W = TV.watchlog;
    var FEW = 5, MOST = 240;                                  // fewer titles: no year to tell; the details of MOST titles are read
    var MOVE = 1250, CURVE = "cubic-bezier(0.62, 0, 0.16, 1)", REST = "cubic-bezier(0.25, 1, 0.5, 1)";

    /* ---------- the year's figures ---------- */
    function num(n) { return Number(n).toLocaleString(TV.locale); }
    function cap(t) { t = String(t); return t.charAt(0).toUpperCase() + t.slice(1); }
    function sum(l) { return l.reduce(function (a, b) { return a + b; }, 0); }
    function idOf(it) { return +((it._ref && it._ref.id) || it.tmdb) || 0; }
    function nameKey(k, name, y) { return k + W.fold(name) + "|" + (y || ""); }
    // the year Home offers now: this one from December 15, the last one in January (0: none)
    function season(ms) { var d = new Date(ms), m = d.getMonth(); return m === 11 && d.getDate() >= 15 ? d.getFullYear() : m === 0 ? d.getFullYear() - 1 : 0; }
    function shown(it) { return !!it && !it._yt && !(D.catOf(it) || {}).adult && !D.isHidden(it); }
    // seen enough to be one of the year's titles: as the passport counts them (js/passport.js collect)
    function counts(t) { return !!t.from || t.n > 0 || t.min === null || t.min >= (t.k === "m" ? 20 : 10) || (t.old && t.k === "s"); }

    function figures(year) {
        var yy = String(year).slice(2), L = W.year(yy), r = TV.load("resume", {}) || {}, have = {}, items = {}, days = {};
        var F = { year: year, kid: TV.profiles.isKid(), min: L.min, months: L.months, hours: L.hours, week: L.week, eps: L.eps, days: L.days, more: L.more, list: [], channel: null };
        L.titles.forEach(function (t) {
            if (t.k === "l") { if (t.min && (!F.channel || t.min > F.channel.min)) F.channel = { name: t.name, min: t.min }; return; }
            have[t.key] = have[nameKey(t.k, t.name, t.y)] = t;
            F.list.push(t);
        });
        Object.keys(r).forEach(function (key) {
            var e = r[key], it, day, k, id, t, first, secs, min;
            if (!e || !e.item || !e.at || e.manual || e.upNext) return;
            day = W.dayOf(e.at);
            if (day.slice(0, 2) !== yy) return;
            it = items[e.item];
            if (it === undefined) { it = D.titleById(e.item); it = items[e.item] = shown(it) ? it : null; }
            if (!it) return;
            k = it.kind === "series" ? "s" : "m"; id = idOf(it);
            t = (id && have[k + id]) || have[nameKey(k, it.title || it.name, it.year)] || have[nameKey(k, it.title || it.name, 0)];
            first = !L.since || day < L.since;                  // before the minutes were noted
            if (t && !t.old && !first) { t.item = it; return; } // (the log has it)
            if (!t) {
                t = { k: k, key: id ? k + id : nameKey(k, it.title || it.name, it.year), id: id, name: it.title || it.name || "", y: +it.year || 0, c: [], g: [], min: 0, first: day, last: day, n: 0, best: 0, from: "", old: true };
                have[t.key] = have[nameKey(k, t.name, t.y)] = t;
                F.list.push(t);
            }
            t.item = it;
            if (day < t.first || !t.first) t.first = day;
            if (day > t.last) t.last = day;
            if (e.series) return;                               // the series' own line: its episodes have theirs
            if (e.done) { t.n++; if (k === "s") F.eps++; }
            secs = e.done ? e.dur : e.pos;
            min = secs >= 60 && secs <= 36000 ? Math.round(secs / 60) : 0;
            if (first && !days[day]) { days[day] = 1; F.days++; }
            if (!min) return;
            if (t.min !== null) t.min += min;
            F.min[k === "m" ? 1 : 2] += min; F.months[+day.slice(2, 4) - 1] += min;
            W.clock(e.at - min * 60000, min, F.hours, F.week);
        });
        return count(F);
    }
    function count(F) {
        F.list = F.list.filter(counts).sort(function (a, b) { return (b.min || 0) - (a.min || 0) || b.n - a.n || (a.last < b.last ? 1 : a.last > b.last ? -1 : 0) || (a.name < b.name ? -1 : 1); });
        F.movies = F.more.m + F.list.filter(function (t) { return t.k === "m"; }).length;
        F.series = F.more.s + F.list.filter(function (t) { return t.k === "s"; }).length;
        F.titles = F.movies + F.series;
        F.minutes = sum(F.min);
        return F;
    }
    /* The titles known by their name only, found in your playlists: a title you hid is not told, and a kids profile only has
       those it may see */
    function find(F) {
        if (!D.catalog() || !D.findTitles) return Promise.resolve(F);
        return Promise.all([["m", "movies"], ["s", "series"]].map(function (p) {
            var ask = F.list.filter(function (t) { return t.k === p[0] && !t.item; }).slice(0, 400).map(function (t) { return { t: t.name, y: t.y, id: t.id || 0, _t: t }; }), refs = [];
            if (!ask.length) return null;
            return D.findTitles(p[1], ask, true, refs).then(function (l) { refs.forEach(function (q, i) { if (!q._t.item) q._t.item = l[i]; }); }, function () {});
        })).then(function () {
            if (F.kid) F.more = { m: 0, s: 0, c: {}, y: {}, g: {} };
            F.list = F.list.filter(function (t) { return t.item ? shown(t.item) : !F.kid; });
            return count(F);
        });
    }
    /* The titles' details, as their pages have them (js/meta.js keeps them): the most watched first, wide of them at once.
       ms: the time it may take; what is known by then says what can be told (tally) */
    function details(F, wide, ms) {
        var l = F.list.slice(0, MOST), i = 0, end = Date.now() + ms;
        if (!TV.meta || !TV.meta.enabled()) return Promise.resolve(F);
        function next() {
            var t = l[i++];
            if (!t || Date.now() > end) return null;
            if (t.m) return next();
            var it = t.item || { id: "pp:" + t.key, kind: t.k === "s" ? "series" : "movie", title: t.name, name: t.name, year: t.y || 0 };
            return TV.meta.lookup(it, t.id || 0).then(function (m) { t.m = m && m.tmdbId ? m : null; }, function () {}).then(next);
        }
        var all = [];
        while (all.length < wide) all.push(Promise.resolve().then(next));
        return Promise.race([Promise.all(all), new Promise(function (r) { setTimeout(r, ms); })]).then(function () { return F; });
    }

    /* The genres, countries, people and years of those titles. TMDB has other numbers for some genres of series */
    var AS = { 10759: 28, 10765: 878, 10768: 10752, 10762: 10751 };
    function tally(F) {
        var g = {}, c = {}, p = {}, known = 0, names = {}, old = 0, dated = 0;
        function up(o, k, t, more) { var x = o[k] || (o[k] = { id: k, n: 0, min: 0, list: [] }); x.n += more || 1; if (t) { x.min += t.min || 0; x.list.push(t); } return x; }
        F.list.forEach(function (t) {
            var m = t.m || null, ids = m && m.genreIds && m.genreIds.length ? m.genreIds : t.g, seen = {}, y = t.y || (m && m.year) || 0, cs = t.c.length ? t.c : (m && m.countries) || [];
            if (m) known++;
            if (m) (m.genres || []).forEach(function (n, i) { var id = m.genreIds && m.genreIds[i]; if (id && (AS[id] ? !names[AS[id]] : true)) names[AS[id] || id] = n; });
            ids.slice(0, 2).forEach(function (id) { id = AS[id] || id; if (!seen[id]) { seen[id] = 1; up(g, id, t); } });
            cs.forEach(function (k) { up(c, k, t); });
            if (y) { dated++; if (y < 1980) old++; }
            ((m && m.cast) || []).slice(0, 6).forEach(function (q) { if (q.id && q.photo && !seen["p" + q.id]) { seen["p" + q.id] = 1; var o = up(p, q.id, t); o.name = q.name; o.photo = q.photo; } });
        });
        Object.keys(F.more.g).forEach(function (k) { up(g, AS[k] || k, null, F.more.g[k]); });
        Object.keys(F.more.c).forEach(function (k) { up(c, k, null, F.more.c[k]); });
        Object.keys(F.more.y).forEach(function (k) { var n = F.more.y[k]; dated += n; if (+k < 198) old += n; });       // (by decade: 195)
        function top(o) { return Object.keys(o).map(function (k) { return o[k]; }).sort(function (a, b) { return b.n - a.n || b.min - a.min || (a.id < b.id ? -1 : 1); }); }
        F.sure = F.list.length ? known / F.list.length : 0;
        F.genres = top(g).filter(function (x) { x.name = names[x.id]; return !!x.name; });
        F.countries = top(c);
        F.people = top(p);
        F.old = old; F.dated = dated;
        F.covered = sum(F.hours);
        return F;
    }
    // the hours of the day say something when most of the year's minutes are in them
    function clockSure(F) { return F.minutes >= 600 && F.covered >= F.minutes * 0.6; }
    function peak(l) { var b = 0; l.forEach(function (n, i) { if (n > l[b]) b = i; }); return b; }
    function percent(a, b) { return b ? Math.round(a / b * 100) : 0; }

    /* The one comparison. Apollo 11 was in the Moon's orbit 76 hours after it left (July 16 to 19, 1969); a plane from Paris
       to New York takes 8 hours and a half */
    function compare(F) {
        var h = Math.floor(F.minutes / 60), n = Math.floor(h / 76);
        if (n >= 2) return T("Long enough to fly to the Moon {n} times.", { n: num(n) });
        if (n === 1) return T("Long enough to fly to the Moon.");
        n = Math.floor(h / 8.5);
        if (n >= 2) return T("Long enough to fly from Paris to New York {n} times.", { n: num(n) });
        return F.days > 1 ? T("On {n} different days.", { n: num(F.days) }) : "";
    }

    /* What kind of viewer: each one is earned by a figure, which is said under it. The one furthest over its mark is taken */
    function kind(F) {
        var l = [], best = null, h = F.hours, all = F.covered, sure = clockSure(F), hero = F.list[0], runs = 0, g = F.genres.filter(function (x) { return x.n >= 2; }).length, late, w;
        function add(id, power, name, why) { if (power >= 1) l.push({ id: id, power: Math.min(power, 3), name: name, why: why }); }
        F.list.forEach(function (t) { if (t.k === "s" && t.best > runs) runs = t.best; });
        if (sure) {
            late = h[23] + h[0] + h[1] + h[2] + h[3] + h[4];
            add("night", late / all / 0.25, T("Night Owl"), T("{n}% of your time was after {time}.", { n: percent(late, all), time: hour(23) }));
            w = h[5] + h[6] + h[7] + h[8];
            add("early", w / all / 0.2, T("Early Bird"), T("{n}% of your time was between {from} and {time}.", { n: percent(w, all), from: hour(5), time: hour(9) }));
            w = F.week[0] + F.week[6];
            add("weekend", w / all / 0.45, T("Weekend Dreamer"), T("{n}% of your time was on a weekend.", { n: percent(w, all) }));
        }
        if (F.old >= 5) add("time", F.old / F.dated / 0.3, T("Time Traveler"), T("{n} titles from before {year}.", { n: num(F.old), year: 1980 }));
        if (F.sure >= 0.8) add("globe", F.countries.length / 8, T("Globetrotter"), T("Titles from {n} countries.", { n: F.countries.length }));
        if (hero && hero.k === "s" && F.minutes >= 1200) add("fan", (hero.min || 0) / F.minutes / 0.35, T("Loyal Fan"), T("{n} hours with {name}.", { n: num(Math.floor(hero.min / 60)), name: title(hero) }));
        if (F.minutes >= 1200) add("live", F.min[0] / F.minutes / 0.6, T("Always Live"), T("{n} hours of live TV.", { n: num(Math.floor(F.min[0] / 60)) }));
        add("run", runs / 6, T("Marathoner"), T("{n} episodes in a single day.", { n: runs }));
        if (F.movies >= 20) add("movies", F.min[1] / (F.minutes || 1) / 0.65, T("Movie Lover"), T("{n} movies in one year.", { n: num(F.movies) }));
        if (F.eps >= 40) add("series", F.min[2] / (F.minutes || 1) / 0.65, T("Story Lover"), T("{n} episodes in one year.", { n: num(F.eps) }));
        if (F.sure >= 0.8) add("curious", g / 8, T("Curious Mind"), T("{n} genres in one year.", { n: g }));
        l.forEach(function (x) { if (!best || x.power > best.power) best = x; });
        return best || (F.movies >= F.series ? { id: "movies", name: T("Movie Lover"), why: F.movies > 1 ? T("{n} movies in one year.", { n: num(F.movies) }) : "" } : { id: "series", name: T("Story Lover"), why: F.eps > 1 ? T("{n} episodes in one year.", { n: num(F.eps) }) : "" });
    }

    /* Which scenes this year has, seven to nine */
    function plan(F) {
        var l = [], extra = [], h = Math.floor(F.minutes / 60), room, w;
        F.kind = F.kid ? null : kind(F);
        if (!F.kid && h >= 2) l.push("time");
        if (F.list.length) l.push("one");
        if (F.list.length >= 5) l.push("five");
        if (F.genres.length && F.genres[0].n >= 3 && F.sure >= 0.8) l.push("genre");
        if (!F.kid && F.people.length && F.people[0].n >= 3 && F.sure >= 0.8) l.push("person");
        if (!F.kid && clockSure(F)) { w = F.week[peak(F.week)] / F.covered; extra.push([/^(night|early|weekend)$/.test(F.kind.id) ? 0.4 : w / 0.2, "when"]); }
        if (F.countries.length >= 4 && F.sure >= 0.8) extra.push([F.kind && F.kind.id === "globe" ? 0.4 : F.countries.length / 8, "places"]);
        if (!F.kid && F.channel && F.channel.min >= 180) extra.push([F.channel.min / F.minutes / 0.15, "channel"]);
        room = 9 - 3 - l.length;                              // the opening, the kind and the card are always there
        extra.sort(function (a, b) { return b[0] - a[0]; }).slice(0, Math.max(0, room)).forEach(function (x) { l.push(x[1]); });
        return ["open"].concat(l, F.kind ? ["kind"] : [], ["card"]);
    }

    /* ---------- a year, ready to be shown ---------- */
    var made = {};
    function keyOf(year) { return year + "@" + TV.profiles.current().id; }
    // (kept a quarter of an hour: Home counts it, then the scenes use it)
    function base(year) {
        var k = keyOf(year), m = made[k];
        if (m && Date.now() - m.at < 15 * 60000) return m.p;
        m = made[k] = { at: Date.now(), p: null };
        m.p = Promise.resolve().then(function () { return find(figures(year)); });
        m.p.then(function (F) { m.F = F; }, function (e) { TV.log("your year: " + e.message); delete made[k]; });
        return m.p;
    }
    function enough(F) { return !!F && F.titles >= FEW; }
    function years() { var y = new Date(W.now()).getFullYear(); return Promise.all([base(y), base(y - 1)]).then(function (l) { return l.filter(enough); }); }

    /* ---------- pictures, and the light they give ---------- */
    var pics = {}, tones = {};
    function pic(url) {
        if (!url) return Promise.resolve(null);
        return pics[url] || (pics[url] = new Promise(function (done) {
            var im = new global.Image(), t = setTimeout(function () { done(null); }, 9000), again = /image\.tmdb\.org/.test(url);
            if (again) im.crossOrigin = "anonymous";                              // (drawn on the card too)
            im.onload = function () { clearTimeout(t); done(im.naturalWidth > 40 ? im : null); };
            /* TMDB only says a picture may be drawn when it is asked so. One the app has shown before is in the browser without
               those words, and is refused here: asked once more, under another address */
            im.onerror = function () { if (again) { again = false; im.src = url + "?card"; return; } clearTimeout(t); done(null); };
            im.src = url;
        }));
    }
    function at(url, w) { return url ? String(url).replace(/(image\.tmdb\.org\/t\/p\/)[^\/]+\//, "$1" + w + "/") : ""; }
    function posterOf(t) { return (t.m && t.m.poster) || (t.item && (TV.meta.cover ? TV.meta.cover(t.item) : t.item.poster)) || ""; }
    function backOf(t) { return (t.m && t.m.backdrop) || (t.item && t.item.backdrop) || ""; }
    function title(t) { return (t.m && t.m.title) || t.name; }
    function hue(r, g, b) {
        r /= 255; g /= 255; b /= 255;
        var hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2, h = 0;
        if (d) h = hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
        return [Math.round(h * 60), d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
    }
    /* The color of a picture: its bright and colored parts count more, they are what lights a room (as js/worlds.js light).
       -> { h, s, l: how bright it is, see } */
    function tone(url) {
        var u = at(url, "w92");
        if (!u) return Promise.resolve(null);
        return tones[u] || (tones[u] = pic(u).then(function (im) {
            var c, x, d, r = 0, g = 0, b = 0, n = 0, lum = 0, sq = 0, dark = 0, i, w, q, y;
            if (!im) return null;
            try {
                c = document.createElement("canvas"); c.width = 16; c.height = 9;
                x = c.getContext("2d"); x.drawImage(im, 0, 0, 16, 9);
                d = x.getImageData(0, 0, 16, 9).data;
                for (i = 0; i < d.length; i += 4) { w = 8 + Math.max(d[i], d[i + 1], d[i + 2]) + 3 * (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2])); r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; n += w; y = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255; lum += y; sq += y * y; if (y < 0.16) dark++; }
                q = hue(r / n, g / n, b / n);
                n = d.length / 4; lum /= n;
                // see: how much there is to see in letters cut out of it. Not a white page, not the night, and rather in color
                return { h: q[0], s: q[1], l: lum, see: 1.6 * Math.sqrt(Math.max(0, sq / n - lum * lum)) + 0.7 * q[1] - 2.2 * Math.max(0, lum - 0.6) - 3 * Math.max(0, 0.3 - lum) - 1.2 * dark / n };
            } catch (e) { return null; }
        }));
    }
    function windows(l, n) { return l.slice().sort(function (a, b) { return b.c.see - a.c.see; }).slice(0, n); }
    // the light of a scene that shows several pictures: the most colored one's, as one lamp in a room
    function vivid(l) { return l.filter(Boolean).sort(function (a, b) { return b.s * (1 - Math.abs(b.l - 0.5)) - a.s * (1 - Math.abs(a.l - 0.5)); })[0] || plain(); }
    function plain() { var c = /^#(..)(..)(..)$/.exec(TV.profiles.current().color || "#0a84ff") || [0, "0a", "84", "ff"], q = hue(parseInt(c[1], 16), parseInt(c[2], 16), parseInt(c[3], 16)); return { h: q[0], s: 0.5, l: 0.5 }; }
    // a gray picture (an old film) keeps a cool gray light: no color it does not have
    function ink(c, s, l) { var gray = c.s < 0.1; return "hsl(" + (gray ? 218 : c.h) + "," + Math.round((gray ? 0.1 : Math.min(1, s)) * 100) + "%," + Math.round(l * 100) + "%)"; }
    function deep(c) { return ink(c, Math.min(0.62, c.s * 1.1 + 0.12), 0.085); }
    function glow(c) { return ink(c, Math.min(0.66, c.s * 1.1 + 0.15), 0.235); }
    function pale(c) { return ink(c, Math.min(0.9, c.s + 0.25), 0.8); }

    /* ---------- the stage ---------- */
    var S = null;
    function still() { return !!TV.pref("reduceMotion") || TV.SMALL || TV.pref("motion") === false || !Element.prototype.animate; }
    function rtl(x) { return TV.RTL ? -x : x; }
    // ten units a hundred and ninety-second of the page: the styles are in em (css/year.css)
    function measure() {
        var w = S.root.offsetWidth || 1920, h = S.root.offsetHeight || 1080, tall = h > w;
        S.W = w; S.H = h; S.tall = tall;
        S.em = tall ? w / 76 : Math.min(w / 192, h / 108);
        S.root.style.fontSize = S.em.toFixed(3) + "px";
        S.root.classList.toggle("is-tall", tall);
        S.root.classList.toggle("is-short", tall && h / S.em < 152);        // (a phone of 16 by 9)
    }
    function anim(e, frames, ms, o) {
        o = o || {};
        if (!e || !e.animate) return null;
        try { return e.animate(frames, { duration: ms, delay: o.wait || 0, easing: o.ease || REST, fill: o.fill || "backwards" }); } catch (x) { return null; }
    }

    /* A scene: { id, bg: its background (they are all under everything), root: its layers, l: [[layer, how near]], secs: how long
       it stays }. MOVES: how the camera comes to it, z: towards it or back, x: sideways */
    var MOVES = { open: { z: 0.5 }, time: { z: 1 }, one: { x: 1 }, five: { z: 0.62 }, genre: { x: 1 }, person: { z: -0.55 }, when: { x: 1 }, places: { z: 0.7 }, channel: { x: 1 }, kind: { z: 0.9 }, card: { z: -0.85 } };
    function scene(id, secs) {
        var s = { id: id, secs: secs || 6.5, l: [], drift: [], bg: el("div", "yr__bg"), root: el("div", "yr__sc yr__sc--" + id) };
        s.lay = function (near, cls, html) { var e = el("div", "yr__l " + cls, html || ""); s.root.appendChild(e); s.l.push([e, near]); return e; };
        return s;
    }
    function lightOf(s, c, x, y) { s.tone = c; s.bg.style.background = "radial-gradient(ellipse 95% 95% at " + (TV.RTL ? 100 - x : x) + "% " + y + "%, " + glow(c) + " 0%, " + deep(c) + " 72%)"; s.root.style.color = "#fff"; }
    function img(url, cls) { return "<img class='" + cls + "' alt='' src='" + esc(url) + "'>"; }
    function posterImg(t, w, cls) { var u = posterOf(t); return "<div class='yr__po " + (cls || "") + "'>" + (u ? img(at(u, w), "") : "<span>" + esc(title(t)) + "</span>") + "</div>"; }
    // letters that are windows: the pictures of the year seen through them
    function through(e, urls) {
        var n = urls.length;
        if (!n) return;
        e.classList.add("is-win");
        e.style.backgroundImage = "linear-gradient(rgba(255,255,255,0.24),rgba(255,255,255,0.24))," + urls.map(function (u) { return "url('" + u.replace(/'/g, "%27") + "')"; }).join(",");
        e.style.backgroundSize = "100% 100%," + urls.map(function () { return n < 2 ? "cover" : (100 / n + 0.4).toFixed(2) + "% 100%"; }).join(",");
        e.style.backgroundPosition = "0 0," + urls.map(function (u, i) { return n < 2 ? "center" : (100 * i / (n - 1)).toFixed(2) + "% 0"; }).join(",");
        e.style.backgroundRepeat = "no-repeat";
    }
    // a word as big as its place allows: max in em of the stage; lines: how many it may take
    function fit(e, w, h, max) {
        var z = max, i;
        e.style.maxWidth = Math.round(w * S.em) + "px";
        for (i = 0; i < 26; i++) {
            e.style.fontSize = z.toFixed(2) + "em";
            if (e.scrollWidth <= Math.min(w * S.em, e.clientWidth || 1e5) + 1 && e.offsetHeight <= h * S.em + 1) break;
            z *= 0.94;
        }
        return z;
    }
    // two lines about as long as each other
    function halves(t) {
        var w = String(t).split(" "), best = t, len = 1e5, i, a, b;
        for (i = 1; i < w.length; i++) { a = w.slice(0, i).join(" "); b = w.slice(i).join(" "); if (Math.max(a.length, b.length) < len) { len = Math.max(a.length, b.length); best = [a, b]; } }
        return best.join ? esc(best[0]) + "<br>" + esc(best[1]) : esc(t);
    }
    /* A number whose digits turn and stop, one after the other */
    function wheel(n) {
        return "<span class='yr__num'>" + num(n).split("").map(function (c) {
            if (!/\d/.test(c)) return "<b class='is-dot'>" + esc(c) + "</b>";
            var out = "", i;
            for (i = 4; i >= 0; i--) out += "<i>" + ((+c + 10 - i) % 10) + "</i>";
            return "<b><u>" + out + "</u></b>";
        }).join("") + "</span>";
    }
    function turnWheel(box, wait) {
        if (still()) return;                                // (its last figures are already there)
        [].forEach.call(box.querySelectorAll(".yr__num u"), function (u, i) { anim(u, [{ transform: "translateY(0%)" }, { transform: "translateY(-80%)" }], 1100 + i * 170, { wait: wait, ease: "cubic-bezier(0.2, 0.7, 0.2, 1)" }); });
    }
    function slow(s, e, from, to, ms) { s.drift.push([e, [{ transform: from }, { transform: to }], ms || 16000]); }
    function hour(h) { return TV.hhmm(new Date(2001, 0, 1, h, 0)); }

    /* ---------- the scenes ---------- */
    var MAKE = {
        // the year, and your titles seen through its figures
        open: function (F) {
            var s = scene("open", 5.2), q = String(F.year).split(""), box = s.lay(1.25, "yr__open", "<div class='yr__year'>" + q.map(function (c) { return "<b>" + c + "</b>"; }).join("") + "</div>"), says = s.lay(0.8, "yr__hello", esc(F.few ? T("Your year is just starting.") : T("This was your year.")));
            var l = windows(F.stills, 4);
            lightOf(s, F.stills.length ? F.stills[0].c : plain(), 50, 46);
            if (l.length) [].forEach.call(box.querySelectorAll("b"), function (b, i) { through(b, [at(l[i % l.length].u, TV.SMALL ? "w300" : "w780")]); });
            // (in its season there is no later to wait for)
            if (F.few && !season(W.now())) says.innerHTML += "<small>" + esc(T("Come back in December.")) + "</small>";
            s.enter = function (first) {
                if (!first) return;
                [].forEach.call(box.querySelectorAll("b"), function (b, i) { anim(b, [{ opacity: 0, transform: "translateY(" + (S.em * (i % 2 ? 9 : 14)).toFixed(0) + "px) scale(0.94)" }, { opacity: 1, transform: "none" }], 1500, { wait: 160 + i * 130 }); });
                anim(says, [{ opacity: 0 }, { opacity: 1 }], 900, { wait: 1150, ease: "ease" });
            };
            slow(s, box.firstChild, "scale(1)", "scale(1.045)", 9000);
            return s;
        },
        // the hours, in front of all you watched
        time: function (F) {
            var s = scene("time", 7), wall = s.lay(0.45, "yr__reel"), text = s.lay(1, "yr__time", wheel(Math.floor(F.minutes / 60)) + "<div class='yr__unit'>" + esc(T("hours")) + "</div><p>" + esc(compare(F)) + "</p>");
            var l = F.stills.length ? F.stills : [], rows = Math.ceil(S.H / S.em / 29.1), per = Math.ceil((S.W / S.em + 27) / 50.7), i, k, row, n = 0;
            lightOf(s, vivid(l.slice(1, 9).map(function (x) { return x.c; })), 20, 50);
            wall.style.height = rows * 29.1 - 1.3 + "em"; wall.style.marginTop = (1.3 - rows * 29.1) / 2 + "em";
            for (i = 0; i < rows && l.length > 3; i++) {
                row = el("div", "yr__row");
                for (k = 0; k < per; k++) row.innerHTML += img(at(l[(n++ + i) % l.length].u, "w300"), "");
                wall.appendChild(row);
                slow(s, row, TV.tx(i % 2 ? -S.em * 26 : 0), TV.tx(i % 2 ? 0 : -S.em * 26), 15000);
            }
            s.enter = function () { turnWheel(text, MOVE * 0.3); };
            return s;
        },
        // the title watched most
        one: function (F) {
            var t = F.list[0], s = scene("one", 7), u = S.tall && t.m && posterOf(t) ? "" : backOf(t), c = t.c1 || plain(), facts = [];
            if (t.min >= 120) facts.push(T("{n} hours", { n: num(Math.floor(t.min / 60)) })); else if (t.min >= 20) facts.push(T("{n} minutes", { n: t.min }));
            if (F.kid) facts = [];
            if (t.k === "s" && t.n > 1) facts.push(T("{n} episodes", { n: num(t.n) })); else if (t.k === "m" && t.n > 1) facts.push(T("{n} times", { n: num(t.n) }));
            lightOf(s, c, 68, 40);
            if (u) { s.bg.innerHTML = "<div class='yr__shot'>" + img(at(u, TV.SMALL ? "w780" : "w1280"), "") + "</div><i style='background:" + side(c) + "'></i>"; slow(s, s.bg.firstChild, "scale(1.01)", "scale(1.07)"); }
            else if (posterOf(t)) { var po = s.lay(1.3, "yr__big", posterImg(t, "w500")); slow(s, po.firstChild, "scale(1)", "scale(1.035)"); }
            var logo = t.m && t.m.logo;
            s.lay(1, "yr__one" + (u ? "" : " is-side"), "<div class='yr__say'>" + esc(F.kid ? T("Your Favorite") : T("Your Number One")) + "</div>" + (logo ? img(logo, "yr__logo") : "<h2></h2>") + (facts.length ? "<p>" + esc(facts.join("  \u00b7  ")) + "</p>" : ""));
            s.ready = function () {
                var h = s.root.querySelector("h2"), im = s.root.querySelector(".yr__logo");
                if (h) { h.textContent = title(t); fit(h, S.tall ? 66 : u ? 100 : 84, S.tall ? 34 : 34, S.tall ? 11 : 14); }
                // a logo that does not come: its name
                if (im) im.onerror = function () { var b = el("h2", "", esc(title(t))); im.parentNode.replaceChild(b, im); fit(b, S.tall ? 66 : 84, 34, S.tall ? 11 : 14); };
            };
            return s;
        },
        // five posters going away from you
        five: function (F) {
            var s = scene("five", 7), l = F.list.slice(0, 5);
            lightOf(s, vivid(l.map(function (t) { return t.c1; })), 16, 52);
            s.lay(0.9, "yr__head", esc(T("Your Top Five")));
            l.forEach(function (t, i) {
                var e = s.lay(1.75 - i * 0.26, "yr__rank is-" + (i + 1), posterImg(t, i < 2 && !TV.SMALL ? "w500" : "w342") + "<em>" + (i + 1) + "</em>");
                e._i = i;
            });
            s.enter = function () {
                if (still()) return;
                l.forEach(function (t, i) { var e = s.l[i + 1][0].firstChild; anim(e, [{ transform: "translateY(" + Math.round(S.em * (10 + i * 5)) + "px)", opacity: 0 }, { transform: "none", opacity: 1 }], 900, { wait: MOVE * 0.28 + i * 90 }); });
            };
            return s;
        },
        // a wall of the genre's posters, seen from the side
        genre: function (F) {
            var g = F.genres[0], s = scene("genre", 6.5), own = g.list.filter(posterOf), all = own.concat(F.list.filter(function (t) { return own.indexOf(t) < 0 && posterOf(t); })), cols = S.tall ? 3 : 4, rows = 4, i, k, col, wall, n = 0;
            // twelve of the genre: only its own; fewer: they come back, never another genre's
            all = own.length ? own : all;
            lightOf(s, vivid(own.map(function (t) { return t.c1; })), 74, 50);
            wall = s.lay(0.75, "yr__wall", "<div class='yr__tilt'></div>");
            for (i = 0; i < cols && all.length > 2; i++) {
                col = el("div", "yr__col");
                n = Math.round(i * all.length / cols);           // (the same one is never beside itself)
                for (k = 0; k < rows; k++) col.innerHTML += posterImg(all[(n + k) % all.length], "w342");
                wall.firstChild.appendChild(col);
                slow(s, col, "translateY(" + Math.round(S.em * (i % 2 ? -13 : 0)) + "px)", "translateY(" + Math.round(S.em * (i % 2 ? 0 : -13)) + "px)", 15000);
            }
            s.lay(1.05, "yr__text", "<div class='yr__say'>" + esc(T("Your Favorite Genre")) + "</div><h2>" + esc(cap(g.name)) + "</h2><p>" + esc(T("{n} titles", { n: num(g.n) })) + "</p>");
            s.ready = function () { fit(s.root.querySelector("h2"), S.tall ? 66 : 88, S.tall ? 26 : 38, S.tall ? 12.5 : 18); };
            return s;
        },
        // the face seen most
        person: function (F) {
            var p = F.people[0], s = scene("person", 6.5), c = p.c || plain();
            s.bg.style.background = deep(c);                  // (one dark: the photo fades into it)
            var e = s.lay(1.2, "yr__face", img(at(p.photo, TV.SMALL ? "w185" : "h632"), "") + "<i style='background:" + foot(c) + "'></i>" + (S.tall ? "" : "<i class='is-side' style='background:" + foot(c, true) + "'></i>"));
            slow(s, e.firstChild, "scale(1)", "scale(1.05)");
            s.lay(1, "yr__text", "<div class='yr__say'>" + esc(T("The Face of Your Year")) + "</div><h2>" + esc(p.name) + "</h2><p>" + esc(T("In {n} of your titles", { n: p.n })) + "</p>");
            var l = p.list.filter(posterOf).slice(0, S.tall ? 4 : 5);
            if (l.length > 1) s.lay(1.4, "yr__few", l.map(function (t) { return posterImg(t, "w185"); }).join(""));
            s.ready = function () { fit(s.root.querySelector("h2"), S.tall ? 66 : 92, S.tall ? 27 : 32, S.tall ? 12 : 15); };
            return s;
        },
        // the day and the hour
        when: function (F) {
            var s = scene("when", 6.5), d = peak(F.week), h = peak(F.hours), max = F.hours[h] || 1, c = (F.stills[3] || F.stills[0] || { c: plain() }).c, out = "", i, a, r;
            lightOf(s, c, 72, 50);
            for (i = 0; i < 24; i++) {
                a = i * 15 * Math.PI / 180; r = 262 + Math.max(4, 200 * F.hours[i] / max);
                out += "<path d='M" + (500 + 262 * Math.sin(a)).toFixed(1) + " " + (500 - 262 * Math.cos(a)).toFixed(1) + "L" + (500 + r * Math.sin(a)).toFixed(1) + " " + (500 - r * Math.cos(a)).toFixed(1) + "'" + (i === h ? " stroke='#fff'" : "") + "/>";
            }
            var ring = s.lay(1.2, "yr__ring", "<svg viewBox='0 0 1000 1000' fill='none' stroke='" + ink(c, Math.min(0.7, c.s + 0.1), 0.52) + "' stroke-width='34' stroke-linecap='round'>" + out + "</svg><b>" + esc(hour(h)) + "</b>");
            s.lay(1, "yr__text", "<div class='yr__say'>" + esc(T("Your Favorite Moment")) + "</div><h2>" + esc(cap(new Date(2023, 0, 1 + d, 12).toLocaleDateString(TV.locale, { weekday: "long" }))) + "</h2><p>" + esc(T("{n}% of your time, most often around {time}.", { n: percent(F.week[d], F.covered), time: hour(h) })) + "</p>");
            s.enter = function () { if (!still()) anim(ring.firstChild, [{ transform: "rotate(-70deg)" }, { transform: "rotate(0deg)" }], 1900, { wait: 120, ease: "cubic-bezier(0.3, 0, 0.1, 1)" }); };
            s.ready = function () { fit(s.root.querySelector("h2"), S.tall ? 66 : 84, 20, S.tall ? 14 : 18); fit(ring.querySelector("b"), 42 * (S.tall ? 0.62 : 0.86), 20, S.tall ? 8 : 11.5); };
            return s;
        },
        // the countries, on the passport's map
        places: function (F) {
            var s = scene("places", 7), l = F.countries, c = (F.stills[3] || F.stills[0] || { c: plain() }).c, P = TV.passport;
            lightOf(s, c, 50, 40);
            var m = s.lay(0.7, "yr__map", P.map(l.map(function (x) { return { c: x.id, n: x.n }; }), { land: ink(c, 0.3, 0.24), line: "none", edge: deep(c), ink: function (n) { return n >= 5 ? "#fff" : pale(c); } }));
            // a phone standing: the map is too wide for it, the camera goes along it, from west to east in Arabic too
            if (S.tall && !still()) { m.classList.add("is-pan"); slow(s, m.firstChild, TV.tx(TV.RTL ? -S.em * 94 : 0), TV.tx(TV.RTL ? 0 : -S.em * 94), 7200); } else slow(s, m.firstChild, "scale(1)", "scale(1.04)");
            s.lay(1.1, "yr__world", "<div class='yr__line'>" + wheel(l.length) + "<span>" + esc(T("countries")) + "</span></div><p>" + esc(l.slice(0, 5).map(function (x) { return P.country(x.id); }).join(TV.comma)) + "</p>");
            s.enter = function () { turnWheel(s.root, MOVE * 0.3); };
            return s;
        },
        // live TV's own
        channel: function (F) {
            var s = scene("channel", 6), ch = null, cat = D.catalog(), c = plain();
            if (cat) (cat.live.chans || []).some(function (x) { if (x.name === F.channel.name) { ch = x; return true; } return false; });
            lightOf(s, c, 72, 50);
            if (ch && ch.logo) { var b = s.lay(1.25, "yr__chan", "<i></i>"); TV.logoBox(b.firstChild, ch); }
            s.lay(1, "yr__text", "<div class='yr__say'>" + esc(T("Your Channel")) + "</div><h2>" + esc(F.channel.name) + "</h2><p>" + esc(T("{n} hours of live TV.", { n: num(Math.floor(F.channel.min / 60)) })) + "</p>");
            s.ready = function () { fit(s.root.querySelector("h2"), S.tall ? 66 : 84, S.tall ? 27 : 34, S.tall ? 12 : 16); };
            return s;
        },
        // what kind of viewer, its letters open on your titles
        kind: function (F) {
            var s = scene("kind", 6.5), l = windows(F.stills, 3), e = s.lay(1.15, "yr__kind", "<h2>" + halves(F.kind.name) + "</h2>");
            lightOf(s, l.length ? l[0].c : plain(), 50, 50);
            var why = s.lay(0.8, "yr__why", esc(F.kind.why));
            if (TV.RTL) e.firstChild.style.paddingBottom = "0.36em";           // (the tails of its letters)
            s.ready = function () { var h = e.firstChild; fit(h, S.tall ? 68 : 172, S.tall ? 50 : 66, S.tall ? 21 : 36); if (l.length) through(h, l.map(function (x) { return at(x.u, TV.SMALL ? "w300" : "w780"); })); why.style.top = Math.round(e.offsetTop + h.offsetTop + h.offsetHeight + S.em * (TV.RTL ? 1 : 3.4)) + "px"; };
            slow(s, e.firstChild, "scale(1)", "scale(1.035)");
            return s;
        },
        // the card to share
        card: function (F) {
            var s = scene("card", 0), here = TV.PHONE || TV.DESKTOP || TV.WEB, pics2 = {}, wide = false, url = "", P = TV.passport.card;
            lightOf(s, F.stills.length ? F.stills[0].c : plain(), S.tall ? 50 : 30, 45);
            var box = s.lay(1.15, "yr__card"), side = s.lay(0.9, "yr__side", "<h2>" + esc(T("Yours to Keep")) + "</h2><div class='yr__how'></div><div class='yr__btns'></div>"), how = side.querySelector(".yr__how"), bar = side.querySelector(".yr__btns"), btns = [];
            function btn(icon, label, run) { var b = el("div", "btn", TV.icon(icon, 30) + "<span>" + esc(label) + "</span>"); b._run = run; bar.appendChild(b); btns.push(b); return b; }
            if (here) btn("upload", TV.PHONE ? T("Share or Save") : T("Save the Picture"), function () { if (url) P.save(url, "apl-tv-" + F.year + (wide ? "-wide" : "") + ".jpg"); });
            var turn = btn("restart", T("Landscape"), function () { show(!wide); });
            btn("play", T("Watch Again"), function () { go(0); });
            btn("close", T("Close"), close);
            function show(w) {
                wide = w;
                turn.lastChild.textContent = w ? T("Portrait") : T("Landscape");
                (pics2[w] || (pics2[w] = drawCard(F, w))).then(function (cv) {
                    if (!S || wide !== w) return;
                    try { url = cv.toDataURL("image/jpeg", 0.9); } catch (e) { TV.log("your year: card: " + e.message); }
                    cv.className = w ? "is-wide" : "";
                    box.innerHTML = ""; box.appendChild(cv);
                    box.classList.toggle("is-land", w); side.classList.toggle("is-land", w);
                    place(s);
                    if (here || !url) return;
                    if (TV.NO_HELPER) how.innerHTML = P.photo(); else { how.innerHTML = "<div class='yr__qr'>" + TV.spinner(60) + "</div><p>" + esc(T("Scan the code with your phone, on the same Wi-Fi: the picture opens there, to save or to share.").replace("Wi-Fi", "Wi\u2011Fi")) + "</p>"; P.phone(url, how, ".yr__qr"); }
                });
            }
            s.btns = btns;
            s.ready = function () { show(false); };
            return s;
        }
    };
    // the shade under words over a picture: the scene's own dark, not black
    function side(c) { var d = deep(c), z = d.replace("hsl", "hsla").replace(")", ",0)"), m = d.replace("hsl", "hsla").replace(")", ",0.72)"); return S.tall ? "linear-gradient(0deg," + d + " 12%," + m + " 40%," + z + " 72%)" : "linear-gradient(" + (TV.RTL ? 270 : 90) + "deg," + d + " 0%," + m + " 34%," + z + " 70%),linear-gradient(0deg," + m + " 0%," + z + " 40%)"; }
    function foot(c, side) { var d = deep(c); return "linear-gradient(" + (!side ? 0 : TV.RTL ? 270 : 90) + "deg," + d + " 0%," + d.replace("hsl", "hsla").replace(")", ",0)") + " 100%)"; }

    /* ---------- the camera ---------- */
    // every layer turns and grows around the middle of the screen, wherever it is
    function place(s) { s.l.forEach(function (x) { var e = x[0]; e.style.transformOrigin = Math.round(S.W / 2 - e.offsetLeft) + "px " + Math.round(S.H / 2 - e.offsetTop) + "px"; }); }
    function build(i) {
        var x = S.list[i];
        if (x.s) return x.s;
        var s = x.s = MAKE[x.id](S.F);
        s.root.style.opacity = s.bg.style.opacity = "0.002";       // drawn already, not seen: the move finds it ready
        S.bgs.appendChild(s.bg); S.fg.appendChild(s.root);
        if (s.ready) s.ready();
        place(s);
        return s;
    }
    // the photo of the face fills its side of the page: from there the camera only goes forward, its edges stay outside
    function moveTo(i) { var p = S.list[i - 1]; return p && p.id === "person" ? { z: 0.8 } : MOVES[S.list[Math.max(0, i)].id]; }
    function drop(i) { var x = S.list[i], s = x && x.s; if (!s) return; x.s = null; [s.bg, s.root].forEach(function (e) { if (e.parentNode) e.parentNode.removeChild(e); }); }
    function where(m, near, out, dir) {
        // out: where a layer of the scene we leave ends; else where one of the scene that comes starts. Sideways a layer goes
        // the whole width of the page: what leaves and what comes are side by side, never one over the other
        var way = out ? -1 : 1, z = (m.z || 0) * near * dir, x = rtl((m.x || 0) * (near < 0.6 ? near : Math.max(1, near)) * S.W) * way * dir;
        var k = out ? (z >= 0 ? 1 + z * 1.15 : 1 / (1 - z * 0.9)) : (z >= 0 ? 1 / (1 + z * 0.9) : 1 - z * 1.15);
        return "translate(" + x.toFixed(1) + "px,0px) scale(" + k.toFixed(3) + ")";
    }
    // a background follows a little, and never shows its edge
    function ground(m, out, dir) { var z = (m.z || 0) * dir; return m.x ? "translate(" + (rtl(4) * (out ? -1 : 1) * dir) + "%,0px) scale(1.1)" : (z > 0) === out ? "translate(0%,0px) scale(1.12)" : "translate(0%,0px) scale(1)"; }
    function go(i, first) {
        var n = S.list.length, was = S.at, dir, a, b, m, calm = still(), kill = [], mine;
        if (i < 0 || i >= n || (i === was && !first)) { TV.sound.edge(); return; }
        settle();
        dir = i > was ? 1 : -1;
        b = build(i); a = was >= 0 && S.list[was].s; m = moveTo(dir > 0 ? i : was);
        S.at = i; mine = S.turn = {};
        if (S.wait) { clearTimeout(S.wait); S.wait = null; }
        S.fg.appendChild(b.root);
        b.root.style.opacity = b.bg.style.opacity = "1";
        S.bgs.appendChild(b.bg);
        dots();
        S.nav.setTiles(b.btns || [], 0);
        S.root.classList.toggle("is-end", !!b.btns);
        if (TV.TOUCH || TV.DESKTOP) { if (b.btns) S.root.removeAttribute("data-own-touch"); else S.root.setAttribute("data-own-touch", ""); }
        if (calm) {
            kill.push(anim(b.bg, [{ opacity: 0 }, { opacity: 1 }], 420, { ease: "ease" }), anim(b.root, [{ opacity: 0 }, { opacity: 1 }], 420, { ease: "ease" }));
            if (a) kill.push(anim(a.root, [{ opacity: 1 }, { opacity: 0 }], 260, { ease: "ease", fill: "both" }));
        } else if (first) kill.push(anim(b.bg, [{ opacity: 0 }, { opacity: 1 }], 900, { ease: "ease" }));
        else {
            kill.push(anim(b.bg, [{ opacity: 0, transform: ground(m, false, dir) }, { opacity: 1, transform: "translate(0%,0px) scale(1)" }], MOVE, { ease: CURVE }));
            b.l.forEach(function (x) {
                kill.push(anim(x[0], [{ transform: where(m, x[1], false, dir) }, { transform: "translate(0px,0px) scale(1)" }], MOVE, { ease: CURVE }));
                kill.push(anim(x[0], [{ opacity: 0 }, { opacity: 0, offset: m.z ? 0.38 : 0.1 }, { opacity: 1, offset: m.z ? 0.74 : 0.5 }, { opacity: 1 }], MOVE, { ease: "linear" }));
            });
            if (a) kill.push(anim(a.bg, [{ transform: "translate(0%,0px) scale(1)" }, { transform: ground(m, true, dir) }], MOVE, { ease: CURVE, fill: "both" }));
            if (a) a.l.forEach(function (x) {
                kill.push(anim(x[0], [{ transform: "translate(0px,0px) scale(1)" }, { transform: where(m, x[1], true, dir) }], MOVE, { ease: CURVE, fill: "both" }));
                kill.push(anim(x[0], [{ opacity: 1 }, { opacity: 1, offset: m.z ? 0.14 : 0.4 }, { opacity: 0, offset: m.z ? 0.46 : 0.75 }, { opacity: 0 }], MOVE, { ease: "linear", fill: "both" }));
            });
        }
        if (b.enter) b.enter(first);
        S.end = function () { S.end = null; if (was >= 0) drop(was); kill.forEach(function (x) { if (x) try { x.cancel(); } catch (e) {} }); };
        // the slow move of a scene at rest: it goes on under the next move
        S.slow = calm ? [] : b.drift.map(function (d) { return anim(d[0], d[1], d[2], { ease: "linear", fill: "both" }); });
        S.wait = setTimeout(function () {
            if (!S || S.turn !== mine) return;
            settle();
            // the scenes around: only the next one is kept ready
            S.list.forEach(function (x, k) { if (x.s && k !== i && k !== i + 1) drop(k); });
            S.wait = setTimeout(function () { if (S && S.turn === mine && i + 1 < n) build(i + 1); }, calm ? 60 : 700);
        }, calm ? 440 : (first ? 1500 : MOVE + 40));
        clock(b.secs);
        if (i >= Math.min(3, n - 1)) seen();
    }
    function settle() { if (S.end) S.end(); }

    /* ---------- the time it stays: a dot that fills, and OK holds it ---------- */
    function dots() {
        S.dots.innerHTML = S.list.map(function (x, i) { return "<i class='" + (i === S.at ? "is-on" : i < S.at ? "is-past" : "") + "'><u></u></i>"; }).join("");
        S.dots.style.display = S.list.length > 1 ? "" : "none";
    }
    function clock(secs) {
        clearTimeout(S.timer); S.timer = null; S.left = secs * 1000; S.fill = null;
        if (!secs || S.list.length < 2) return;
        var u = S.dots.querySelector(".is-on u");
        if (!still()) S.fill = anim(u, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], S.left, { ease: "linear", fill: "both" });
        if (S.held) hold(true); else run();
    }
    function run() {
        S.from = Date.now();
        S.timer = setTimeout(function () {
            if (!S || S.held) return;
            // the next scene's pictures first (three seconds at most)
            var i = S.at + 1, mine = S.turn;
            if (i >= S.list.length) return;
            Promise.race([loaded(build(i)), new Promise(function (r) { setTimeout(r, 3000); })]).then(function () { if (S && S.turn === mine && !S.held) go(i); });
        }, Math.max(60, S.left));
    }
    function loaded(s) { return Promise.all([].map.call(s.root.querySelectorAll("img"), function (im) { return im.complete ? null : new Promise(function (r) { im.addEventListener("load", r); im.addEventListener("error", r); }); }).concat([].map.call(s.bg.querySelectorAll("img"), function (im) { return im.complete ? null : new Promise(function (r) { im.addEventListener("load", r); im.addEventListener("error", r); }); }))); }
    // quiet: the finger is down or the page hidden, no sign on the screen
    function hold(on, quiet) {
        if (!S) return;
        S.held = !!on;
        S.root.classList.toggle("is-held", S.held && !quiet);
        (S.slow || []).concat([S.fill]).forEach(function (a) { if (a) try { if (on) a.pause(); else if (a.playState !== "finished") a.play(); } catch (e) {} });
        if (on) { clearTimeout(S.timer); if (S.timer) S.left -= Date.now() - S.from; S.timer = null; }
        else if (S.list[S.at] && S.list[S.at].s && S.list[S.at].s.secs) run();
    }
    // (only in its season: a look at it in June, or at the year before, does not keep it from coming to Home)
    function seen() { if (S && S.F && !S.F.few && season(W.now()) === S.F.year && !(TV.pref("yearSeen") >= S.F.year)) { TV.setPref("yearSeen", S.F.year); if (TV.homeRows) TV.homeRows.changed(); } }

    /* ---------- open, close ---------- */
    function open(year) {
        if (S) return;
        var root = el("div", "yr" + (still() ? " is-still" : ""), "<div class='yr__bgs'></div><div class='yr__fg'></div><div class='yr__dots'></div><div class='yr__pause'>" + TV.icon("pause", 46) + "</div>"), my;
        document.body.appendChild(root);
        my = S = { root: root, bgs: root.children[0], fg: root.children[1], dots: root.children[2], at: -1, list: [], slow: [], nav: null };
        measure();
        if (TV.preview && TV.preview.leave) TV.preview.leave("home");
        S.nav = new TV.Nav({
            onSelect: function (i, t) { if (t._run) t._run(); },
            onBack: close,
            onKey: function (code) {
                var K = TV.KEY, end = S.nav.tiles.length;
                if (code === K.RIGHT || code === K.FF || code === K.NEXT) { if (end) return code === K.RIGHT ? false : true; step(1); return true; }
                if (code === K.LEFT || code === K.RW || code === K.PREV) { if (end && code === K.LEFT && S.nav.index > 0) return false; step(-1); return true; }
                if (code === K.PLAY || code === K.PAUSE || code === K.PLAYPAUSE) { if (!end) hold(!S.held); return true; }
                return !end && (code === K.UP || code === K.DOWN);
            }
        });
        S.nav.ok = function () { if (S.nav.tiles.length) TV.Nav.prototype.ok.call(S.nav); else if (S.list.length) hold(!S.held); };
        TV.pushNav(S.nav);
        touch(root);
        void root.offsetWidth;
        root.classList.add("is-on");
        setTimeout(function () { if (S === my) document.body.classList.add("in-year"); }, 340);
        var spin = setTimeout(function () { if (S === my) S.fg.innerHTML = "<div class='yr__spin'>" + TV.spinner(64) + "</div>"; }, 500);
        base(year).then(function (F) { return details(F, 6, 12000); }).then(tally).then(lights).then(function (F) {
            clearTimeout(spin);
            if (S !== my) return;
            S.fg.innerHTML = "";
            F.few = F.titles < FEW;
            S.F = F;
            S.list = (F.few ? ["open"] : plan(F)).map(function (id) { return { id: id }; });
            TV.log("your year " + year + ": " + F.titles + " titles, " + Math.round(F.minutes / 60) + " h, " + S.list.map(function (x) { return x.id; }).join(" "));
            go(0, true);
        }).then(null, function (e) { clearTimeout(spin); TV.log("your year: " + (e && e.stack || e)); if (S === my) { close(); TV.toast(T("Your year can't be shown right now."), true); } });
    }
    function step(d) {
        if (!S || !S.list.length) return;
        var i = S.at + d;
        if (i < 0 || i >= S.list.length) { TV.sound.edge(); return; }
        TV.sound.tick();
        if (S.held) { S.held = false; S.root.classList.remove("is-held"); }
        go(i);
    }
    // the pictures of the most watched titles, their light and the light of what comes up later
    function lights(F) {
        var l = F.list.filter(backOf).slice(0, 24), five = F.list.slice(0, 5).concat(F.genres.length ? F.genres[0].list.slice(0, 8) : []), p = F.people[0];
        return Promise.all(l.map(function (t) { return tone(backOf(t)).then(function (c) { return c && { u: backOf(t), c: c }; }); })).then(function (r) {
            F.stills = r.filter(Boolean);
            return Promise.all(five.map(function (t) { return tone(posterOf(t)).then(function (c) { t.c1 = c; }); }).concat(p ? [tone(p.photo).then(function (c) { p.c = c; })] : []));
        }).then(function () { return Promise.race([Promise.all(windows(F.stills, 4).map(function (x) { return pic(at(x.u, TV.SMALL ? "w300" : "w780")); })), new Promise(function (r) { setTimeout(r, 4000); })]); }).then(function () { return F; });
    }
    function close() {
        if (!S) return;
        var v = S;
        if (v.at > 1) seen();
        S = null;
        clearTimeout(v.timer); clearTimeout(v.wait);
        document.body.classList.remove("in-year");
        TV.popNav(v.nav);
        v.root.classList.remove("is-on");
        pics = {};
        setTimeout(function () { if (v.root.parentNode) v.root.parentNode.removeChild(v.root); }, 320);
    }
    /* A finger or the mouse, as in the stories of a phone: the side of the page goes on or back, a finger left on it holds the
       scene, a slide too; a computer's click the same */
    function touch(root) {
        var d = null;
        if (!(TV.TOUCH || TV.DESKTOP) || !global.PointerEvent) return;
        root.setAttribute("data-own-touch", "");
        root.addEventListener("pointerdown", function (e) {
            if (!S || !S.list.length || S.nav.tiles.length || (e.button && e.button !== 0)) return;
            d = { x: e.clientX, y: e.clientY, at: Date.now(), held: S.held };
            if (!S.held) hold(true, true);
        });
        root.addEventListener("pointerup", function (e) {
            var q = d, r = root.getBoundingClientRect(), dx, back;
            d = null;
            if (!q || !S) return;
            dx = e.clientX - q.x;
            if (e.clientY - q.y > r.height * 0.16 && Math.abs(dx) < r.height * 0.12) { close(); return; }
            if (Math.abs(dx) > 40) { S.held = false; step(rtl(dx) < 0 ? 1 : -1); return; }
            if (Date.now() - q.at > 350 && !q.held) { hold(false); return; }
            back = rtl(e.clientX - r.left - r.width / 2) < -r.width * 0.2;
            S.held = false; S.root.classList.remove("is-held");
            if (back && S.at === 0) { hold(false); return; }
            step(back ? -1 : 1);
        });
        root.addEventListener("pointercancel", function () { if (d && S && !d.held) hold(false); d = null; });
    }
    document.addEventListener("visibilitychange", function () { if (S && S.list.length && !S.held && document.hidden) { hold(true, true); S.away = true; } else if (S && S.away && !document.hidden) { S.away = false; hold(false); } });
    // the page has another size (a phone turned, a window): the scene made again for it
    function again() { if (!S || !S.list.length) return; settle(); measure(); S.list.forEach(function (x, i) { drop(i); }); var i = S.at; S.at = -1; go(i, true); }
    if (TV.turned) TV.turned(again);
    global.addEventListener("resize", TV.debounce(function () { if (S && !TV.PHONE && (S.root.offsetWidth !== S.W || S.root.offsetHeight !== S.H)) again(); }, 250));

    /* ---------- the card: 1080 x 1920, or 1920 x 1080 ----------
       The year's figures open on its pictures, three numbers, the five titles, the genre and the kind of viewer. No name of
       yours, no channel, no provider. Only TMDB's pictures can be drawn (js/meta.js); another title is written */
    function drawCard(F, wide) {
        var X = wide ? 1920 : 1080, Y = wide ? 1080 : 1920, cv = document.createElement("canvas"), x = cv.getContext("2d"), face = getComputedStyle(document.body).fontFamily || "sans-serif", l = F.list.slice(0, 5), c = (F.stills[0] || { c: plain() }).c, soft = pale(c);
        cv.width = X; cv.height = Y;
        var win = windows(F.stills, 4);
        function tmdb(u) { return /image\.tmdb\.org/.test(u) ? u : ""; }
        function font(px, w) { x.font = (w || 700) + " " + px + "px " + face; }
        function text(t, a, y, px, color, max, align, w) {
            t = String(t);
            x.fillStyle = color; x.textAlign = align || "left"; try { x.direction = TV.RTL ? "rtl" : "ltr"; } catch (e) {}
            for (font(px, w); max && px > 20 && x.measureText(t).width > max; font(px, w)) px -= 2;
            if (max && x.measureText(t).width > max) { while (t.length > 3 && x.measureText(t + "\u2026").width > max) t = t.slice(0, -1); t += "\u2026"; }
            x.fillText(t, a, y);
            return px;
        }
        function cover(im, a, b, w, h) { var k = Math.max(w / im.naturalWidth, h / im.naturalHeight), sw = w / k, sh = h / k; x.drawImage(im, (im.naturalWidth - sw) / 2, (im.naturalHeight - sh) / 2, sw, sh, a, b, w, h); }
        function round(a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }
        // from the left, or from the right in Arabic
        function side(a, w) { return TV.RTL ? X - a - (w || 0) : a; }
        return Promise.all([Promise.all(win.map(function (s) { return pic(at(s.u, "w780")); })), Promise.all(l.map(function (t, i) { var u = tmdb(posterOf(t)); return u ? pic(at(u, i ? "w342" : "w500")) : null; }))]).then(function (r) {
            var g = x.createRadialGradient(X * 0.5, Y * 0.2, 0, X * 0.5, Y * 0.2, Math.max(X, Y) * 0.9);
            g.addColorStop(0, glow(c)); g.addColorStop(0.75, deep(c));
            x.fillStyle = g; x.fillRect(0, 0, X, Y);
            /* the year: each figure cut out of its picture */
            var q = String(F.year).split(""), left = wide ? 110 : 80, broad = wide ? 640 : 920, px = 400, i, w = 0, ws, pad = 0.045;
            font(px); ws = q.map(function (d) { return x.measureText(d).width; }); w = sum(ws) - 3 * px * pad; px = Math.floor(px * broad / w);
            font(px); ws = q.map(function (d) { return x.measureText(d).width; });
            var top = wide ? 180 : 130, high = Math.round(px * 0.727), a = side(left, broad);
            q.forEach(function (d, k) {
                var t = document.createElement("canvas"), y = t.getContext("2d"), im = r[0][k % Math.max(1, r[0].length)];
                t.width = Math.ceil(ws[k]) + 8; t.height = high + 16;
                y.font = "700 " + px + "px " + face; y.textAlign = "left"; y.fillStyle = "#fff"; y.fillText(d, 4, high + 6);
                if (im) { y.globalCompositeOperation = "source-in"; var z = Math.max(t.width / im.naturalWidth, t.height / im.naturalHeight); y.drawImage(im, (t.width - im.naturalWidth * z) / 2, (t.height - im.naturalHeight * z) / 2, im.naturalWidth * z, im.naturalHeight * z); y.globalCompositeOperation = "source-atop"; y.fillStyle = "rgba(255,255,255,0.24)"; y.fillRect(0, 0, t.width, t.height); }
                x.drawImage(t, a - 4, top - 6);
                a += ws[k] - px * pad;
            });
            var al = TV.RTL ? "right" : "left", y0 = top + high + (wide ? 70 : 104);
            text(T("My Year in Movies and Series"), side(left), y0, wide ? 40 : 54, "#fff", broad, al, 500);
            /* three numbers: a kid's card has no hours */
            var n = [[Math.floor(F.minutes / 60), T("hours")], [F.movies, T("Movies")], [F.eps, T("Episodes")]].filter(function (b, k) { return b[0] > 0 && !(F.kid && k === 0); }), cw = broad / 3, y1 = y0 + (wide ? 138 : 200);
            n.forEach(function (b, k) { text(num(b[0]), side(left + k * cw), y1, wide ? 84 : 124, "#fff", cw - 24, al); text(cap(b[1]), side(left + k * cw), y1 + (wide ? 42 : 56), wide ? 30 : 40, soft, cw - 24, al, 500); });
            /* the five */
            var H1 = wide ? 720 : 672, W1 = Math.round(H1 / 1.5), gap = 18, h2 = (H1 - gap) / 2, w2 = Math.round(h2 / 1.5), px0 = wide ? X - 110 - (W1 + 2 * (gap + w2)) : left, py = wide ? 180 : y1 + 130;
            l.forEach(function (t, k) {
                var big = !k, bw = big ? W1 : w2, bh = big ? H1 : h2, bx = side(big ? px0 : px0 + W1 + gap + ((k - 1) % 2) * (w2 + gap), bw), by = big ? py : py + (k > 2 ? h2 + gap : 0), im = r[1][k];
                x.save(); round(bx, by, bw, bh, big ? 26 : 18); x.clip();
                if (im) cover(im, bx, by, bw, bh);
                else { x.fillStyle = glow(c); x.fillRect(bx, by, bw, bh); wrap(title(t), bx + bw / 2, by + bh / 2, bw - 40, big ? 52 : 30); }
                x.restore();
            });
            function wrap(t, mx, my, mw, size) {
                var ws2 = String(t).split(" "), lines = [], line = "";
                font(size);
                ws2.forEach(function (o) { if (line && x.measureText(line + " " + o).width > mw) { lines.push(line); line = o; } else line = line ? line + " " + o : o; });
                lines.push(line);
                lines.slice(0, 5).forEach(function (o, k) { text(o, mx, my + (k - (Math.min(5, lines.length) - 1) / 2) * size * 1.2 + size * 0.35, size, "#fff", mw, "center"); });
            }
            /* the genre, the kind of viewer */
            var y2 = wide ? y1 + 132 : py + H1 + 118, f = [], half = wide ? broad : broad / 2, z = wide ? 46 : 58;
            if (F.kind) f.push([T("Viewer Type"), F.kind.name]);
            if (F.genres.length && F.genres[0].n >= 3 && F.sure >= 0.8) f.push([T("Favorite Genre"), cap(F.genres[0].name)]);
            // (both in the same size, the one the longer fits in)
            f.forEach(function (b) { for (font(z); z > 24 && x.measureText(b[1]).width > half - 30; font(z)) z -= 2; });
            f.forEach(function (b, k) { var bx = side(left + (wide ? 0 : k * half)), by = y2 + (wide ? k * 116 : 0); text(b[0], bx, by, wide ? 30 : 36, soft, half - 30, al, 500); text(b[1], bx, by + (wide ? 52 : 68), z, "#fff", half - 30, al); });
            text("APL TV", side(left), Y - (wide ? 90 : 100), wide ? 32 : 36, soft, 0, al);
            return cv;
        });
    }

    /* ---------- Home and Settings ---------- */
    /* Home's row: only in its season, for a profile that notes what it watches, once its titles are counted (a while after
       Home is there, nothing playing) and until it was seen */
    var asked = {};
    function offered() {
        var y = season(W.now());
        return y && W.on() && !(TV.pref("yearSeen") >= y) && !(TV.simple && TV.simple.on()) ? y : 0;
    }
    function items() {
        var y = offered(), k = y && keyOf(y), m = k && made[k];
        if (!y) return [];
        if (m && m.F) return enough(m.F) ? [{ id: "year:" + y, kind: "year", year: y, name: T("Your Year") }] : [];
        if (!asked[k]) { asked[k] = 1; setTimeout(function () { ahead(y); }, 9000); }
        return [];
    }
    function busy() { return document.hidden || !D.catalog() || (TV.player && TV.player.current && TV.player.current()); }
    function ahead(y) {
        if (offered() !== y) return;
        if (busy()) { setTimeout(function () { ahead(y); }, 60000); return; }
        TV.calm(function () {
            base(y).then(function (F) {
                if (!enough(F)) return;
                if (TV.homeRows) TV.homeRows.changed();
                // its titles' details, slowly: the scenes are there at once when it is opened
                setTimeout(function () { if (!S && !busy()) details(F, 2, 90000); }, 6000);
            }, function () {});
        }, 1500);
    }
    function card(x) {
        var c = el("div", "card card--wide card--year"), art = el("div", "card__art", "<div class='yrc__y'>" + String(x.year).split("").map(function (d) { return "<b>" + d + "</b>"; }).join("") + "</div><div class='yrc__p'>" + TV.icon("play", 40) + "</div>"), m = made[keyOf(x.year)];
        c.appendChild(art);
        c._item = x;
        c._art = function () {
            var l = m && m.F ? m.F.list.slice(0, 10) : [];
            Promise.all(l.map(function (t) { return t.item && TV.meta.enabled() ? TV.meta.lookup(t.item, t.id || 0).then(function (q) { return (q && q.backdrop) || t.item.backdrop || ""; }, function () { return ""; }) : ""; })).then(function (u) {
                return Promise.all(u.filter(Boolean).map(function (a) { return tone(a).then(function (t) { return t && { u: a, c: t }; }); }));
            }).then(function (r) {
                r = windows(r.filter(Boolean), 4);
                if (!r.length) return;
                art.style.background = "radial-gradient(ellipse 90% 120% at 26% 40%, " + glow(r[0].c) + " 0%, " + deep(r[0].c) + " 100%)";
                [].forEach.call(art.querySelectorAll("b"), function (b, i) { through(b, [at(r[i % r.length].u, "w300")]); });
            });
        };
        return c;
    }
    // two years to tell: which one. One, or none yet: it opens
    function choose() {
        years().then(function (l) {
            if (l.length < 2) { open(l.length ? l[0].year : new Date(W.now()).getFullYear()); return; }
            TV.menu(T("Your Year"), l.map(function (F) { return { label: String(F.year), icon: "calendar", run: function () { open(F.year); } }; }));
        });
    }
    function row() { return { label: T("Your Year"), acc: "chevron", icon: "calendar", desc: T("What you watched this year, told in a minute, with a card to share. It is worked out on this screen and goes nowhere."), run: choose }; }

    TV.year = { open: open, close: close, choose: choose, row: row, items: items, card: card, offered: function () { return !!offered(); }, isOpen: function () { return !!S; },
                // tests
                _figures: figures, _tally: tally, _kind: kind, _plan: plan, _compare: compare, _season: season, _card: drawCard, _go: go, _hold: hold, _state: function () { return S; }, _base: base, _ahead: ahead, _lights: lights, _details: details };
})(window);

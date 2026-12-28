/* ============================================================
   passport.js (2.5): the Cinema Passport (Settings > Cinema Passport, and
   a child's My Space). A small booklet: the world map colored by the
   countries of what you watched, an entry stamp for each one, your
   decades, the actors and directors you met most, your hours, your
   longest run of episodes, and stamps to earn. Each month a card to
   share, a picture made here.
   It is drawn from js/watchlog.js (the minutes noted on your screens) and
   the titles you watched before it (js/data.js history): it fills up with
   time, and its first page says so. Two ways not to start from zero: your
   Trakt account when it is linked (js/trakt.js), and the file Netflix
   gives of your history, read on the screen itself (its titles are found
   by their name in your playlists; the file goes nowhere).
   Free: the number of titles and countries. Supporter: all of it.
   The countries and people of a title come from its details, as on its
   page (js/meta.js), and are kept in the screen's IndexedDB. The map:
   js/worldmap.js, from Natural Earth (public domain).
   The card on your phone: the helper's page (service.js, /edit) shows it,
   sealed on the Wi-Fi like the playlists; a computer saves it, a phone
   opens its share sheet.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data, W = TV.watchlog;
    var INKS = ["#8c1c2c", "#23305e", "#1f6b4f", "#7a4b12", "#5a2d79", "#0f6480"];
    function supporter() { return !!(TV.supporter && TV.supporter()); }

    /* ---------- countries: their name, their continent ---------- */
    var LANDS = { EU: "AD AL AT BA BE BG BY CH CY CZ DE DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM UA VA XK", AS: "AE AF AM AZ BD BH BN BT CN GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE", NA: "AW BB BS BZ CA CR CU CW DO GL GT HN HT JM MX NI PA PR SV TT US", SA: "AR BO BR CL CO EC FK GF GY PE PY SR UY VE", OC: "AU FJ NC NZ PG SB VU WS" };
    var names = null, dn = null;
    function country(c) {
        function mk(s) { return new global.Intl.DisplayNames([TV.locale], { type: "region", style: s }); }
        if (dn === null) try { dn = [mk("long"), mk("short")]; } catch (e) { dn = false; }
        // (Hong Kong, not "Hong Kong SAR China")
        try { if (dn) return dn[/^(HK|MO|PS)$/.test(c) ? 1 : 0].of(c); } catch (e) {}
        // a TV from before 2021 knows no names: those of js/worldmap.js
        if (!names) { names = {}; var N = global.TV_WORLD.n, l = (N[TV.lang] || N.en).split(","); N[""].split(" ").forEach(function (k, i) { names[k] = TV.toHant ? TV.toHant(l[i]) : l[i]; }); }
        return names[c] || c;
    }
    function land(c) { for (var k in LANDS) if (LANDS[k].indexOf(c) >= 0) return k; return "AF"; }

    /* ---------- your titles, from every place that knows them ---------- */
    function idOf(it) { return +((it._ref && it._ref.id) || it.tmdb) || 0; }
    function nameKey(k, name, y) { return k + W.fold(name) + "|" + (y || ""); }
    function collect() {
        var r = W.read(), list = [], have = {};
        r.titles.forEach(function (t) {
            if (t.k === "l" || !(t.from || t.n > 0 || t.min >= (t.k === "m" ? 20 : 10))) return;
            list.push(t); have[t.key] = 1; have[nameKey(t.k, t.name, t.y)] = 1;
        });
        // the titles watched before the minutes were noted: what Continue Watching and the ticks remember
        (D.history ? D.history() : []).forEach(function (h) {
            var it = h.item, k = it.kind === "series" ? "s" : "m", id = idOf(it), name = it.title || it.name || "", nk = nameKey(k, name, it.year), nk0 = nameKey(k, name, 0);
            if (!(h.done || k === "s") || (id && have[k + id]) || have[nk] || have[nk0] || it._yt) return;
            have[nk] = 1; if (id) have[k + id] = 1;
            list.push({ k: k, key: id ? k + id : nk, id: id, name: name, y: +it.year || 0, c: [], g: [], min: 0, first: W.dayOf(h.at), last: W.dayOf(h.at), n: 1, best: 0, item: it });
        });
        list.sort(function (a, b) { return a.last < b.last ? 1 : a.last > b.last ? -1 : 0; });
        list.forEach(function (t) { var f = facts && facts[t.key]; if (f) { if (!t.c.length && f.c) t.c = f.c; if (!t.y && f.y) t.y = f.y; } });
        return { list: list, log: r };
    }

    /* A title's countries and people, kept on this screen: { key: { c, y, g: [genre names], d: [[id, name]], p: [[id, name, photo]] } } */
    var IDB = "passport:facts", facts = null, busy = null, progress = null;
    function loadFacts() { return facts ? Promise.resolve(facts) : TV.idb.get(IDB).then(function (x) { facts = facts || (x && typeof x === "object" ? x : {}); return facts; }, function () { facts = facts || {}; return facts; }); }
    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function learn(t) {
        var it = t.item || { id: "pp:" + t.key, kind: t.k === "s" ? "series" : "movie", title: t.name, name: t.name, year: t.y || 0 };
        return W.learn(it, t.id || 0).then(function (f) {
            var m = TV.meta.known(it) || {};
            if (!f) { facts[t.key] = { no: 1, at: Date.now() }; return; }
            facts[t.key] = { c: f.c || [], y: f.y, id: f.id, g: (m.genres || []).slice(0, 2), d: (m.directors || []).slice(0, 2).map(function (p) { return [p.id, p.name]; }),
                p: (m.cast || []).slice(0, 5).map(function (p) { return [p.id, p.name, p.photo || ""]; }) };
        });
    }
    // those not known yet, twenty at a time and not too fast (the details' server takes 240 questions a minute)
    function enrich(list, step) {
        if (busy) return busy;
        var todo = list.filter(function (t) { var f = facts[t.key]; return !f || (f.no && Date.now() - f.at > 7 * 86400000); }).slice(0, 600), all = todo.length;
        if (!all || !TV.meta || !TV.meta.enabled()) return Promise.resolve(0);
        progress = { n: 0, of: all };
        busy = (function next() {
            var part = todo.splice(0, 20), t0 = Date.now();
            return Promise.all(part.map(function (t) { return learn(t).catch(function () {}); })).then(function () {
                progress.n += part.length;
                TV.idb.set(IDB, facts);
                if (step) step();
                return todo.length ? wait(Math.max(200, 5500 - (Date.now() - t0))).then(next) : null;
            });
        })().then(function () {
            // the faces of the directors met most: their own pages have them
            var s = stats();
            return Promise.all(s.directors.filter(function (q) { return !q.photo && q.n; }).map(function (q) {
                return TV.meta.person(q.id).then(function (i) { (facts.faces = facts.faces || {})[q.id] = (i && i.photo) || "-"; }, function () {});
            }));
        }).then(function () {
            TV.idb.set(IDB, facts);
            busy = null; progress = null;
            var found = {};
            list.forEach(function (t) { if (facts[t.key] && facts[t.key].c && facts[t.key].c.length) found[t.key] = facts[t.key]; });
            W.complete(found);
            if (step) step();
            return all;
        });
        return busy;
    }

    /* ---------- the numbers ---------- */
    function top(o, max) { return Object.keys(o).map(function (k) { return o[k]; }).sort(function (a, b) { return b.n - a.n; }).slice(0, max || 999); }
    function stats() {
        var x = collect(), log = x.log, s = { list: x.list, movies: log.more.m, series: log.more.s, min: 0, run: null, since: log.since }, c = {}, y = {}, d = {}, p = {}, g = {}, lands = {}, months = {}, faces = (facts && facts.faces) || {};
        x.list.forEach(function (t) {
            var f = (facts && facts[t.key]) || {};
            s[t.k === "m" ? "movies" : "series"]++;
            t.c.forEach(function (k) { var o = c[k] || (c[k] = { c: k, n: 0, first: "" }); o.n++; if (t.first && (!o.first || t.first < o.first)) o.first = t.first; });
            if (t.y > 1880) { var k = Math.floor(t.y / 10); (y[k] = y[k] || { y: k, n: 0 }).n++; if (!s.oldest || t.y < s.oldest) s.oldest = t.y; }
            (f.g || []).forEach(function (n) { (g[n] = g[n] || { name: n, n: 0 }).n++; });
            (f.d || []).forEach(function (q) { if (t.k === "m") (d[q[0]] = d[q[0]] || { id: q[0], name: q[1], photo: faces[q[0]] || "", n: 0 }).n++; });
            (f.p || []).forEach(function (q) { var o = p[q[0]] || (p[q[0]] = { id: q[0], name: q[1], photo: q[2], n: 0 }); o.n++; });
            if (t.k === "s" && t.best > 1 && (!s.run || t.best > s.run.n)) s.run = { n: t.best, name: t.name };
        });
        Object.keys(log.more.c).forEach(function (k) { (c[k] = c[k] || { c: k, n: 0, first: "" }).n += log.more.c[k]; });
        Object.keys(log.more.y).forEach(function (k) { (y[k] = y[k] || { y: +k, n: 0 }).n += log.more.y[k]; });
        Object.keys(log.months).forEach(function (m) { var a = log.months[m]; months[m] = (months[m] || 0) + a[0] + a[1] + a[2]; });
        Object.keys(log.days).forEach(function (k) { var n = log.days[k].all; if (n) months[k.slice(0, 4)] = (months[k.slice(0, 4)] || 0) + n; });
        Object.keys(months).forEach(function (m) { s.min += months[m]; });
        s.months = months;
        s.countries = top(c); s.decades = Object.keys(y).map(function (k) { return y[k]; }).sort(function (a, b) { return a.y - b.y; });
        s.directors = top(d, 3); s.actors = top(p, 6); s.genres = top(g, 3);
        s.countries.forEach(function (o) { lands[land(o.c)] = 1; });
        s.lands = Object.keys(lands).length;
        s.titles = s.movies + s.series;
        // days one after the other
        var run = 0, prev = 0;
        s.streak = 0;
        Object.keys(log.days).filter(function (k) { return log.days[k].all > 0; }).sort().forEach(function (k) { var n = Math.round(W.dateOf(k).getTime() / 86400000); run = n === prev + 1 ? run + 1 : 1; prev = n; if (run > s.streak) s.streak = run; });
        return s;
    }
    // the stamps to earn: [name, what for, how far (0 to 1)]
    function awards(s) {
        function far(n, of) { return Math.min(1, n / of); }
        return [
            [T("First Trip"), T("Your first title"), far(s.titles, 1)], [T("Regular"), T("50 titles"), far(s.titles, 50)],
            [T("Traveler"), T("5 countries"), far(s.countries.length, 5)], [T("Globetrotter"), T("15 countries"), far(s.countries.length, 15)],
            [T("All Around the World"), T("5 continents"), far(s.lands, 5)], [T("Time Machine"), T("5 decades"), far(s.decades.length, 5)],
            [T("Old Reel"), T("A title from before 1960"), s.oldest && s.oldest < 1960 ? 1 : 0], [T("Marathon"), T("5 episodes of a series in a day"), far(s.run ? s.run.n : 0, 5)],
            [T("Loyal Fan"), T("3 movies of one director"), far(s.directors.length ? s.directors[0].n : 0, 3)], [T("100 Hours on Board"), T("100 hours watched"), far(s.min, 6000)]
        ];
    }
    function monthName(yymm, long) { return new Date(2000 + (+yymm.slice(0, 2)), +yymm.slice(2) - 1, 15).toLocaleDateString(TV.locale, long ? { month: "long", year: "numeric" } : { month: "narrow" }); }
    function dateText(day) { return day ? W.dateOf(day).toLocaleDateString(TV.locale, { day: "2-digit", month: "short", year: "numeric" }) : ""; }
    function cap(t) { t = String(t); return t.charAt(0).toUpperCase() + t.slice(1); }
    function num(n) { return Number(n).toLocaleString(TV.locale); }
    function times(n) { return "× " + num(n); }

    /* ---------- drawing: the map, a stamp ---------- */
    function letter(s, i) { var c = s.charCodeAt(i); return c - 35 - (c > 92 ? 1 : 0); }
    function shape(line) {
        return line.split(" ").map(function (r) {
            var d = "M" + (letter(r, 0) * 91 + letter(r, 1)) + " " + (letter(r, 2) * 91 + letter(r, 3)) + "l";
            for (var i = 4; i + 1 < r.length; i += 2) d += (letter(r, i) - 45) + " " + (letter(r, i + 1) - 45) + " ";
            return d + "z";
        }).join("");
    }
    function tint(n) { return n >= 5 ? "#8c1c2c" : n >= 2 ? "#b8503f" : "#d58f78"; }
    /* The routes of an airline's map: from the country you watch most to the others */
    function middle(k) {
        var M = global.TV_WORLD, best = null;
        if (M.d[k]) return M.d[k];
        if (!M.p[k]) return null;
        M.p[k].split(" ").forEach(function (r) {
            var x = letter(r, 0) * 91 + letter(r, 1), y = letter(r, 2) * 91 + letter(r, 3), a = [x, x, y, y];
            for (var i = 4; i + 1 < r.length; i += 2) { x += letter(r, i) - 45; y += letter(r, i + 1) - 45; a = [Math.min(a[0], x), Math.max(a[1], x), Math.min(a[2], y), Math.max(a[3], y)]; }
            var size = (a[1] - a[0]) * (a[3] - a[2]);
            if (!best || size > best.size) best = { size: size, x: (a[0] + a[1]) / 2, y: (a[2] + a[3]) / 2 };
        });
        return best && [best.x, best.y];
    }
    function routes(l, o) {
        var from = l.length > 1 && middle(l[0].c), out = "", dots = "";
        if (!from) return "";
        l.slice(1, 14).forEach(function (c) {
            var to = middle(c.c), dx, dy, far;
            if (!to) return;
            dx = to[0] - from[0]; dy = to[1] - from[1]; far = Math.sqrt(dx * dx + dy * dy);
            out += "<path d='M" + from[0].toFixed(0) + " " + from[1].toFixed(0) + "Q" + (from[0] + dx / 2).toFixed(0) + " " + (from[1] + dy / 2 - far * 0.26).toFixed(0) + " " + to[0].toFixed(0) + " " + to[1].toFixed(0) + "'/>";
            dots += "<circle cx='" + to[0].toFixed(0) + "' cy='" + to[1].toFixed(0) + "' r='5'/>";
        });
        return "<g fill='none' stroke='" + o.route + "' stroke-width='2' stroke-dasharray='7 6' stroke-linecap='round' opacity='.8'>" + out + "</g><g fill='" + o.route + "' stroke='#fff' stroke-width='1.6'>" + dots + "<circle cx='" + from[0].toFixed(0) + "' cy='" + from[1].toFixed(0) + "' r='8'/></g>";
    }
    // o: { land, line, edge, ink(n), route }: the colors on paper, or on the card
    function map(countries, o) {
        var M = global.TV_WORLD, by = {}, rest = "", on = "";
        if (!M) return "";
        countries.forEach(function (c) { by[c.c] = c.n; });
        Object.keys(M.p).forEach(function (k) { var d = shape(M.p[k]); if (by[k]) on += "<path d='" + d + "' fill='" + o.ink(by[k]) + "' stroke='" + o.edge + "' stroke-width='1'/>"; else rest += d; });
        Object.keys(M.d).forEach(function (k) { if (by[k]) on += "<circle cx='" + M.d[k][0] + "' cy='" + M.d[k][1] + "' r='5' fill='" + o.ink(by[k]) + "' stroke='" + o.edge + "' stroke-width='1.5'/>"; });
        if (o.route) on += routes(countries, o);
        return "<svg class='ppt__map' xmlns='http://www.w3.org/2000/svg' viewBox='0 0 " + M.w + " " + M.h + "' width='" + M.w + "' height='" + M.h + "'><path d='" + rest + "' fill='" + o.land + "' stroke='" + o.line + "' stroke-width='0.8'/>" + on + "</svg>";
    }
    /* ---------- the printed look ----------
       A passport is printed, not displayed: engraved titles (Cormorant Garamond), what is typed and stamped (Barlow Condensed;
       both in js/inkfonts.js), the two lines of the machine in letters drawn here, a tinted paper full of fine lines, inks. */
    var ENG = "'APL Engraved'", INK = "'APL Stamp'", dressed = null, pen = null;
    // Cormorant's copy here has no Polish nor Turkish letters, and neither face writes Arabic nor Chinese
    function plainTitles() { return /^(pl|tr|ar|zh)$/.test(TV.lang); }
    function dress() {
        return dressed || (dressed = new Promise(function (done) {
            var st = document.createElement("style"), F = global.TV_INK, all = [];
            st.textContent = ".ppt__page { background-image: url(\"" + paper() + "\"); }";
            document.head.appendChild(st);
            setTimeout(done, 1500);                        // never waits for a face
            if (!F || !global.FontFace || !document.fonts) { done(); return; }
            [["APL Engraved", F.engraved], ["APL Stamp", F.stamped]].forEach(function (a) {
                try { var x = new global.FontFace(a[0], "url(data:font/woff2;base64," + a[1] + ")"); document.fonts.add(x); all.push(x.load()); } catch (e) { TV.log("passport: " + e.message); }
            });
            Promise.all(all).then(done, function (e) { TV.log("passport: a face was not read: " + (e && e.message)); done(); });
        }));
    }
    /* The paper: rose, sand and green running into each other, waves of fine lines that never cross the same way twice, and a
       rosette, as on a banknote. Drawn once, a few KB, one picture for the screen */
    function paper() {
        var i, x, d, out = "", n = TV.SMALL ? 14 : 30;
        for (i = -2; i < n + 2; i++) {
            d = "";
            for (x = 0; x <= 800; x += 32) d += (x ? "L" : "M") + x + " " + (880 * i / n + 17 * Math.sin(x / 74 + i * 0.31) + 9 * Math.sin(x / 31 - i * 0.47)).toFixed(1);
            out += "<path d='" + d + "' stroke='" + (i % 2 ? "#b0596a" : "#3d7f7a") + "' stroke-opacity='.19'/>";
        }
        if (!TV.SMALL) for (i = 0; i < 13; i++) {
            d = "";
            for (x = 0; x < 300; x++) {
                var a = x * Math.PI / 150, r = 268 - i * 14 + 26 * Math.cos(16 * a + i * 0.62);
                d += (x ? "L" : "M") + (400 + r * Math.cos(a)).toFixed(1) + " " + (470 + r * Math.sin(a)).toFixed(1);
            }
            out += "<path d='" + d + "Z' stroke='#7a5a9a' stroke-opacity='.16'/>";
        }
        return "data:image/svg+xml;charset=utf-8," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='800' height='880' viewBox='0 0 800 880' preserveAspectRatio='none'><defs><linearGradient id='p' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#f3dfe0'/><stop offset='.45' stop-color='#f6efe0'/><stop offset='1' stop-color='#d6e6df'/></linearGradient></defs><rect width='800' height='880' fill='url(#p)'/><g fill='none' stroke-width='1.1'>" + out + "</g></svg>").replace(/'/g, "%27");
    }
    // how wide a text is in the stamps' face (in ems): measured, so a country's name never leaves its stamp
    function wide(t) {
        if (!pen) pen = document.createElement("canvas").getContext("2d");
        pen.font = "700 100px " + INK + ", " + (getComputedStyle(document.body).fontFamily || "sans-serif");
        return Math.max(0.1, pen.measureText(String(t)).width / 100);
    }
    function sized(t, w, max, gap) { return Math.max(9, Math.min(max, w / (wide(t) + (gap || 0) * String(t).length))); }

    /* The machine's letters, drawn here with one line, as OCR-B's are: 10 wide, 14 high */
    var OCR = {
        A: "M.5 14L5 0L9.5 14M2.2 9.2H7.8", B: "M1 0V14H5.6C8.2 14 9.2 12.4 9.2 10.3C9.2 8 7.8 6.8 5.6 6.8H1M1 0H5.2C7.4 0 8.5 1.3 8.5 3.3C8.5 5.5 7.2 6.8 5.2 6.8",
        C: "M9.2 2.2C8.4 .8 7 0 5.4 0C2.5 0 .8 2.6 .8 7C.8 11.4 2.5 14 5.4 14C7 14 8.4 13.2 9.2 11.8", D: "M1 0V14H4.4C7.6 14 9.2 11.4 9.2 7C9.2 2.6 7.6 0 4.4 0Z",
        E: "M9 0H1V14H9M1 6.8H7.6", F: "M9 0H1V14M1 6.8H7.6", G: "M9.1 2.4C8.3 .9 7 0 5.4 0C2.5 0 .8 2.6 .8 7C.8 11.4 2.5 14 5.4 14C7.6 14 9.2 12.6 9.2 10V7.4H5.6",
        H: "M1 0V14M9 0V14M1 6.8H9", I: "M2 0H8M5 0V14M2 14H8", J: "M3 0H8.4V9.6C8.4 12.4 7 14 4.8 14C2.6 14 1.2 12.6 1.2 10.4", K: "M1 0V14M9 0L1 8.4M4 5.6L9.2 14", L: "M1 0V14H9",
        M: "M.6 14V0L5 8.6L9.4 0V14", N: "M1 14V0L9 14V0", O: "M5 0C2.3 0 .7 2.6 .7 7C.7 11.4 2.3 14 5 14C7.7 14 9.3 11.4 9.3 7C9.3 2.6 7.7 0 5 0Z", P: "M1 14V0H5.4C7.8 0 9.1 1.5 9.1 3.9C9.1 6.3 7.8 7.8 5.4 7.8H1",
        Q: "M5 0C2.3 0 .7 2.6 .7 7C.7 11.4 2.3 14 5 14C7.7 14 9.3 11.4 9.3 7C9.3 2.6 7.7 0 5 0ZM5.8 10.4L9.4 14.4", R: "M1 14V0H5.4C7.8 0 9.1 1.5 9.1 3.9C9.1 6.3 7.8 7.8 5.4 7.8H1M5.2 7.8L9.2 14",
        S: "M8.8 2.2C8 .8 6.7 0 5 0C2.8 0 1.2 1.4 1.2 3.4C1.2 5.4 2.6 6.2 5 6.8C7.6 7.4 9.1 8.4 9.1 10.5C9.1 12.6 7.4 14 5 14C3 14 1.5 13 .8 11.4", T: "M.6 0H9.4M5 0V14", U: "M1 0V9.4C1 12.3 2.5 14 5 14C7.5 14 9 12.3 9 9.4V0",
        V: "M.6 0L5 14L9.4 0", W: "M.4 0L2.6 14L5 5L7.4 14L9.6 0", X: "M.9 0L9.1 14M9.1 0L.9 14", Y: "M.6 0L5 7.2L9.4 0M5 7.2V14", Z: "M1 0H9L1 14H9.2", "<": "M9 2.4L1.4 7L9 11.6",
        0: "M5 0C2.6 0 1.1 2.4 1.1 7C1.1 11.6 2.6 14 5 14C7.4 14 8.9 11.6 8.9 7C8.9 2.4 7.4 0 5 0Z", 1: "M2.2 3L5.2 0V14M2 14H8.4", 2: "M1.2 3.4C1.4 1.2 2.9 0 5 0C7.3 0 8.7 1.4 8.7 3.6C8.7 7 1 9.4 1 14H9",
        3: "M1.4 0H8.6L4.6 5.4C7.4 5.2 9 7 9 9.6C9 12.3 7.4 14 4.8 14C2.9 14 1.6 13.1 .9 11.6", 4: "M6.8 14V0L.8 9.8H9.2", 5: "M8.4 0H2L1.5 6.2C2.4 5.5 3.6 5.1 4.8 5.1C7.4 5.1 9 6.9 9 9.5C9 12.2 7.3 14 4.7 14C2.9 14 1.6 13.1 .9 11.8",
        6: "M7.6 0C3.6 1.6 1 5 1 9.4C1 12.2 2.5 14 5 14C7.4 14 9 12.2 9 9.8C9 7.4 7.5 5.7 5.2 5.7C3.2 5.7 1.6 6.9 1.1 8.8", 7: "M1 0H9L3.6 14",
        8: "M5 6.4C2.9 6.4 1.6 5.2 1.6 3.3C1.6 1.3 2.9 0 5 0C7.1 0 8.4 1.3 8.4 3.3C8.4 5.2 7.1 6.4 5 6.4ZM5 6.4C2.5 6.4 .9 7.9 .9 10.2C.9 12.5 2.5 14 5 14C7.5 14 9.1 12.5 9.1 10.2C9.1 7.9 7.5 6.4 5 6.4Z",
        9: "M2.4 14C6.4 12.4 9 9 9 4.6C9 1.8 7.5 0 5 0C2.6 0 1 1.8 1 4.2C1 6.6 2.5 8.3 4.8 8.3C6.8 8.3 8.4 7.1 8.9 5.2"
    };
    function typed(lines, cls) {
        var n = 0, h = 14 + (lines.length - 1) * 25, out = "";
        lines.forEach(function (t, y) {
            n = Math.max(n, t.length);
            for (var i = 0; i < t.length; i++) if (OCR[t.charAt(i)]) out += "<path transform='translate(" + (i * 13.4).toFixed(1) + " " + y * 25 + ")' d='" + OCR[t.charAt(i)] + "'/>";
        });
        return "<svg class='" + cls + "' viewBox='-1 -1 " + (n * 13.4 - 1.4).toFixed(1) + " " + (h + 2) + "' fill='none' stroke='currentColor' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'>" + out + "</svg>";
    }

    // the little film camera of the entry stamps (where a real one has a plane, a train or a car), 40 x 28
    var CAMERA = "<path d='M2 11h23v15H2zM26 16l11-5v14l-11-5zM7 9a4.4 4.4 0 1 1 .1 0zM18.5 9a5.2 5.2 0 1 1 .1 0z'/>";
    /* An entry stamp. Its shape, its ink and its angle come from the country, always the same; its words are measured. Six
       shapes, as borders have them: round, banded, six-sided, oval with a bar, ticket, and the one with four corners.
       o: { seed, code, name, n: titles, day: first seen, ink } */
    var stampNo = 0;
    function stamp(o) {
        var n = 0, i, s = o.seed, id = "ps" + (++stampNo), name = String(o.name).toUpperCase(), day = o.day ? W.dateOf(o.day) : null, body = "", words = "", mask = "";
        for (i = 0; i < s.length; i++) n = (n * 31 + s.charCodeAt(i)) % 9973;
        var sh = o.shape === undefined ? n % 6 : o.shape;
        if (TV.RTL && (sh === 0 || sh === 3)) sh = sh ? 4 : 1;          // letters that hold hands don't walk along a circle
        function up(t) { return String(t).toUpperCase().replace(/\./g, ""); }
        var dm = day ? up(day.toLocaleDateString(TV.locale, { day: "2-digit", month: "short" })) : "", yr = day ? day.toLocaleDateString(TV.locale, { year: "numeric" }).replace(/[^\d\u0660-\u0669]/g, "") : "", full = day ? dm + " " + yr : "", count = times(o.n);
        if (full && TV.RTL) full = "\u202b" + full + "\u202c";          // the day, the month, the year, from the right
        function txt(t, x, y, size, a, gap) { return "<text x='" + x + "' y='" + y.toFixed(1) + "' font-size='" + size.toFixed(1) + "' text-anchor='" + (a || "middle") + "'" + (gap ? " letter-spacing='" + (gap * size).toFixed(2) + "'" : "") + ">" + esc(t) + "</text>"; }
        function cam(x, y, k) { return "<g transform='translate(" + x + " " + y + ") scale(" + k + ")'>" + CAMERA + "</g>"; }
        // a long name goes on two lines
        function lines(t, w, max) {
            var one = sized(t, w, max), k, best = null;
            if (one >= max * 0.7 || t.indexOf(" ") < 0) return { l: [t], size: one };
            for (k = t.indexOf(" "); k > 0; k = t.indexOf(" ", k + 1)) {
                var a = t.slice(0, k), b = t.slice(k + 1), z = Math.min(sized(a, w, max * 0.74), sized(b, w, max * 0.74));
                if (!best || z > best.size) best = { l: [a, b], size: z };
            }
            return best && best.size > one ? best : { l: [t], size: one };
        }
        // centered on y
        function block(t, x, y, w, max) {
            var b = lines(t, w, max), top = y - (b.l.length - 1) * b.size * 0.49;
            return b.l.map(function (q, k) { return txt(q, x, top + k * b.size * 0.98 + b.size * 0.355, b.size); }).join("");
        }
        // along the circle's top, or its bottom (low)
        function arc(t, r, w, max, low) {
            var z = sized(t, w, max, 0.07), R = low ? r + z * 0.72 : r, k = id + (low ? "b" : "a");
            return "<path id='" + k + "' d='M" + (150 - R).toFixed(1) + " 100A" + R.toFixed(1) + " " + R.toFixed(1) + " 0 0 " + (low ? 0 : 1) + " " + (150 + R).toFixed(1) + " 100' stroke='none' fill='none'/><text font-size='" + z.toFixed(1) + "' letter-spacing='" + (0.07 * z).toFixed(2) + "' text-anchor='middle'><textPath href='#" + k + "' xlink:href='#" + k + "' startOffset='50%'>" + esc(t) + "</textPath></text>";
        }
        if (sh === 0) {
            body = "<circle cx='150' cy='100' r='95' stroke-width='4.5'/><circle cx='150' cy='100' r='88' stroke-width='1.5'/><circle cx='150' cy='100' r='58' stroke-width='2.5'/>";
            words = arc(name, 65, 176, 25) + arc("APL TV  " + count, 65, 130, 17, true) + cam(133, 53, 0.84) + (day ? txt(dm, 150, 110, sized(dm, 98, 38)) + txt(yr, 150, 135, 21, "", 0.1) : txt(count, 150, 120, 40));
        } else if (sh === 1) {
            mask = "<mask id='" + id + "m'><rect width='300' height='200' fill='#fff'/><g fill='#000' stroke='none'>" + block(name, 150, 48, 240, 36) + "</g></mask>";
            body = "<rect x='14' y='22' width='272' height='156' rx='7' stroke-width='4.5'/><path d='M14 74V29a7 7 0 0 1 7-7H279a7 7 0 0 1 7 7V74Z' fill='" + o.ink + "' stroke='none' mask='url(#" + id + "m)'/><path d='M30 144H270' stroke-width='1.5'/>";
            words = (full ? txt(full, 150, 126, sized(full, 236, 46)) : cam(118, 88, 1.6)) + txt("APL TV", 32, 166, 18, "start", 0.1) + txt(count, 268, 166, 20, "end");
        } else if (sh === 2) {
            body = "<path d='M66 12H234L288 100L234 188H66L12 100Z' stroke-width='4.5'/><path d='M71 21H229L277.5 100L229 179H71L22.5 100Z' stroke-width='1.5'/><path d='M44 122H256' stroke-width='1.5'/>";
            words = cam(131, 29, 0.95) + block(name, 150, 90, 206, 42) + txt(full || "APL TV", 150, 147, sized(full || "APL TV", 176, 24), "", 0.02) + txt(count, 150, 170, 18);
        } else if (sh === 3) {
            body = "<ellipse cx='150' cy='100' rx='141' ry='92' stroke-width='4.5'/><ellipse cx='150' cy='100' rx='133' ry='84' stroke-width='1.5'/><path d='M15 78H285M15 122H285' stroke-width='2.5'/>";
            words = txt(full || count, 150, 114, sized(full || count, 226, 40), "", 0.02) + block(name, 150, 51, 184, 28) + cam(98, 133, 0.8) + txt(count, 176, 155, 23);
        } else if (sh === 4) {
            body = "<path d='M20 26H280V82a18 18 0 0 0 0 36V174H20V118a18 18 0 0 0 0-36Z' stroke-width='4.5'/><path d='M94 36V164' stroke-width='2.5' stroke-dasharray='7 6'/>";
            words = cam(41, 50, 1) + txt(count, 62, 119, sized(count, 38, 26)) + txt("APL TV", 62, 150, 14, "", 0.04) + block(name, 180, full ? 76 : 100, 144, 40) + (full ? txt(full, 181, 147, sized(full, 146, 27), "", 0.02) : "");
        } else {
            body = "<rect x='14' y='18' width='272' height='164' rx='16' stroke-width='4.5'/><path d='M14 60H286M14 134H286' stroke-width='1.5'/><path d='M116 39.500H178M166 29.500L180 39.500L166 49.5' stroke-width='5' stroke-linecap='round'/>";
            words = txt(o.code, 30, 50, 30, "start", 0.06) + cam(232, 25, 1) + (full ? txt(full, 150, 113, sized(full, 236, 45)) : txt(count, 150, 114, 46)) + block(name, day ? 124 : 150, 158, day ? 190 : 244, 28) + (day ? txt(count, 270, 166, 22, "end") : "");
        }
        return "<svg class='ppt__stamp' xmlns:xlink='http://www.w3.org/1999/xlink' viewBox='0 0 300 200' style='transform:rotate(" + ((n % 21) - 10) + "deg)'>" + (mask ? "<defs>" + mask + "</defs>" : "") + "<g" + (TV.SMALL ? "" : " filter='url(#ppt-ink)'") + "><g fill='none' stroke='" + o.ink + "' stroke-linejoin='round'>" + body + "</g><g fill='" + o.ink + "'>" + words + "</g></g></svg>";
    }
    // ink on paper: it takes unevenly, and misses a few grains
    var INKED = "<svg width='0' height='0' style='position:absolute'><defs><filter id='ppt-ink' x='-4%' y='-4%' width='108%' height='108%'><feTurbulence type='fractalNoise' baseFrequency='.5' numOctaves='3' seed='7' result='n'/><feColorMatrix in='n' type='matrix' values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -5.5 0 0 3.95' result='a'/><feComposite in='SourceGraphic' in2='a' operator='in'/></filter></defs></svg>";

    /* The crest: a reel for a globe, between two laurels, as a festival gives them */
    function crest() {
        var l = "", h = "", a, q;
        function leaf(deg, side) {
            var r = deg * Math.PI / 180, x = 150 + side * 112 * Math.cos(r), y = 142 + 112 * Math.sin(r), turn = side > 0 ? deg - 90 : 270 - deg;
            [-34, 34].forEach(function (open, k) { l += "<path transform='translate(" + x.toFixed(1) + " " + y.toFixed(1) + ") rotate(" + (turn + open * (side > 0 ? 1 : 1)).toFixed(1) + ") scale(" + (k ? 0.92 : 1) + ")' d='M0 0C8-8 22-10 36 0C22 10 8 8 0 0Z'/>"; });
        }
        for (a = 72; a >= -52; a -= 15.5) { leaf(a, 1); leaf(a, -1); }
        for (a = 0; a < 5; a++) { q = (a * 72 - 90) * Math.PI / 180; h += "<circle cx='" + (150 + 40 * Math.cos(q)).toFixed(1) + "' cy='" + (142 + 40 * Math.sin(q)).toFixed(1) + "' r='15.5'/>"; }
        return "<svg class='ppt__crest' viewBox='0 0 300 290'><g fill='currentColor'>" + l + "</g><g fill='none' stroke='currentColor'><path d='M150 262C114 258 78 236 56 202M150 262C186 258 222 236 244 202' stroke-width='3'/><circle cx='150' cy='142' r='72' stroke-width='5'/><circle cx='150' cy='142' r='64' stroke-width='1.5'/><g stroke-width='3'>" + h +
            "</g><g stroke-width='1.3' opacity='.75'><path d='M78 142H222M150 70V214M90 102C125 118 175 118 210 102M90 182C125 166 175 166 210 182'/><ellipse cx='150' cy='142' rx='36' ry='72'/></g></g><circle cx='150' cy='142' r='8' fill='currentColor'/></svg>";
    }

    /* ---------- the pages ---------- */
    // a passport says everything in two languages: yours, then English when there is room for it (room: in ems of the label)
    function both(t, en, room) { return esc(t) + (TV.lang !== "en" && t !== en && (!room || wide(t + " / " + en) < room) ? "<i> / " + esc(en) + "</i>" : ""); }
    function field(label, en, value, cls) { return "<div class='ppt__f" + (cls ? " " + cls : "") + "'><small>" + both(label, en, /is-wide/.test(cls || "") ? 15.5 : /is-long/.test(cls || "") ? 13 : TV.PORTRAIT ? 6.6 : 7.8) + "</small><b>" + esc(value) + "</b></div>"; }
    function head(t, en, sub) { return "<div class='ppt__h'><h2>" + esc(t) + "</h2>" + (TV.lang !== "en" && t !== en && (!TV.PORTRAIT || t.length + en.length < 38) ? "<span>" + esc(en) + "</span>" : "") + "</div>" + (sub ? "<p class='ppt__say'>" + esc(sub) + "</p>" : ""); }
    // the booklet's number, and the two lines a passport machine reads
    function number(s) { return ((s.since || "26").slice(0, 2) + W._sid.toUpperCase().replace(/[^A-Z0-9]/g, "") + "0000000").slice(0, 9); }
    function mrz(s, name) {
        var a = String(name).toUpperCase(), n = a.normalize ? a.normalize("NFD").replace(/[^A-Z0-9 ]/g, "").trim().replace(/ +/g, "<") : "", pad = new Array(45).join("<");
        function line(t) { return (t + pad).slice(0, 36); }
        return [line("P<APL" + (n || "CINEMA") + "<<CINEMA"), line(number(s) + "<" + (s.since || "000000") + "<" + ("0000" + s.titles).slice(-4) + "<" + ("000" + s.countries.length).slice(-3))];
    }
    function pageId(s, full) {
        var p = TV.profiles.current(), name = p.name || T("Me");
        return "<div class='ppt__h is-id'><h2>" + esc(T("Cinema Passport")) + "</h2>" + typed([number(s)], "ppt__num") + "</div><div class='ppt__id'><div class='ppt__photo'>" + TV.profileBadge(p, 480) + "<u></u></div><div class='ppt__fs'>" +
            field(T("Name"), "Name", name, "is-wide is-name") + field(T("Nationality"), "Nationality", T("Movie Lover"), "is-wide") + field(T("Issued On"), "Issued On", dateText(s.since || W.dayOf(Date.now())), "is-wide") +
            field(T("Titles Seen"), "Titles Seen", num(s.titles)) + field(T("Countries"), "Countries", num(s.countries.length)) + field(T("Hours on Board"), "Hours on Board", full ? num(Math.round(s.min / 60)) : "\u2022 \u2022 \u2022", "is-wide") + "</div></div>" +
            "<div class='ppt__ghost'>" + TV.profileBadge(p, 160) + "</div><div class='ppt__mrz'>" + typed(mrz(s, name), "") + "</div>";
    }
    function pageHello() {
        return "<div class='ppt__hello'>" + crest() + "<h2>" + esc(T("Welcome Aboard")) + "</h2><p>" + esc(T("This passport fills up by itself as you watch: countries, decades, actors, hours. Come back from time to time, it grows with you.")) + "</p>" +
            "<p class='is-soft'>" + esc(progress ? T("Stamping your titles: {n} of {t}.", { n: progress.n, t: progress.of }) : W.on() ? T("Already watched a lot elsewhere? Import your Trakt or Netflix history below.") : T("My Watching Time is off (Settings > Privacy): your new titles are not noted.")) + "</p></div>";
    }
    function pageMap(s) {
        return head(T("The World on Your Screen"), "The World on Your Screen", s.countries.length ? "" : T("Watch a movie, and its country takes its color here.")) + "<div class='ppt__world'>" + map(s.countries, { land: "rgba(255,255,255,0.5)", line: "rgba(35,48,94,0.4)", edge: "#fbf3e8", ink: tint, route: "#1d2a4d" }) + "</div>" +
            "<div class='ppt__lands'>" + s.countries.slice(0, 12).map(function (c) { return "<span><em>" + esc(country(c.c)) + "</em><i></i><b>" + c.n + "</b></span>"; }).join("") + "</div>";
    }
    function pageStamps(s, from) {
        var l = s.countries.slice(from, from + 6), more = s.countries.length - from - 6, last = -1, out = (from ? head(T("Entries"), "Entries") : head(T("Entry Stamps"), "Entry Stamps", !l.length ? T("Each country you visit from your couch leaves its stamp here.") : "")) + "<div class='ppt__cells'>";
        for (var i = 0; i < 6; i++) out += "<div class='ppt__cell'>" + (l[i] ? stamp({ seed: l[i].c, code: l[i].c, name: country(l[i].c), n: l[i].n, day: l[i].first, ink: INKS[(l[i].c.charCodeAt(0) * 7 + l[i].c.charCodeAt(1)) % INKS.length], shape: turnShape(from + i) }) : "") + "</div>";
        return out + "</div>" + (from && more > 0 ? "<div class='ppt__foot'>" + esc(T("and {n} more", { n: more })) + "</div>" : "");
    }
    // side by side, never the same shape twice: the six of a page are the six shapes
    function turnShape(i) { return [5, 0, 2, 1, 3, 4, 0, 4, 1, 2, 5, 3][i % 12]; }
    /* A decade is a strip of film: one frame a title (or two, or ten, when there are many: the longest strip has 11) */
    function pageDecades(s) {
        var l = s.decades, max;
        if (l.length > 8) { var old = l.slice(0, l.length - 7), n = 0; old.forEach(function (d) { n += d.n; }); l = [{ y: old[old.length - 1].y, n: n, old: true }].concat(l.slice(-7)); }
        max = Math.max.apply(null, l.map(function (d) { return d.n; }).concat([1]));
        var per = Math.max(1, max / 11);
        return head(T("Your Decades"), "Your Decades", l.length ? "" : T("From silent movies to this year's: each title finds its decade.")) + "<div class='ppt__decs'>" + l.map(function (d) {
            var fr = Math.max(1, Math.round(d.n / per)), out = "";
            for (var k = 0; k < fr; k++) out += "<i></i>";
            return "<div class='ppt__dec'><b>" + esc(d.old ? "\u2039 " + (d.y * 10 + 10) : String(d.y * 10)) + "</b><span>" + out + "</span><em>" + d.n + "</em></div>";
        }).join("") + "</div>" + (s.genres.length ? "<div class='ppt__foot'>" + esc(T("Most of all: {list}", { list: s.genres.map(function (g) { return g.name; }).join(TV.comma) })) + "</div>" : "");
    }
    function people(l) {
        return "<div class='ppt__ppl'>" + l.map(function (p) {
            var ini = String(p.name).split(/\s+/).map(function (w) { return w.charAt(0); }).join("").slice(0, 2).toUpperCase();
            return "<div class='ppt__p'><div class='ppt__pic'><span>" + esc(ini) + "</span>" + (/^http/.test(p.photo) ? "<img alt='' src='" + esc(p.photo) + "'>" : "") + "</div><b" + (p.name.length > 18 ? " class='is-long'" : "") + ">" + esc(p.name) + "</b><small>" + times(p.n) + "</small></div>";
        }).join("") + "</div>";
    }
    function pagePeople(s) {
        return head(T("Met on the Way"), "Met on the Way", s.actors.length ? "" : T("The actors and directors you see most often will sign here.")) + (s.directors.length ? "<h3>" + both(T("Directors"), "Directors") + "</h3>" + people(s.directors) : "") + (s.actors.length ? "<h3>" + both(T("Actors"), "Actors") + "</h3>" + people(s.actors) : "");
    }
    function pageHours(s) {
        var now = new Date(W.now()), l = [], max = 60, i;
        for (i = 11; i >= 0; i--) { var k = W.dayOf(new Date(now.getFullYear(), now.getMonth() - i, 15).getTime()).slice(0, 4), m = s.months[k] || 0; l.push({ k: k, m: m }); max = Math.max(max, m); }
        return head(T("Hours on Board"), "Hours on Board") + "<div class='ppt__hrs'><b>" + num(Math.round(s.min / 60)) + "</b><span>" + esc(T("hours")) + "</span></div><div class='ppt__mon'>" +
            l.map(function (x) { return "<span><u style='height:" + (x.m ? Math.max(8, Math.round(x.m / max * 170)) : 3) + "px'></u><em>" + esc(monthName(x.k)) + "</em></span>"; }).join("") + "</div><div class='ppt__facts'>" +
            field(T("Longest Run in a Day"), "Longest Run in a Day", s.run ? T("{n} episodes of {name}", { n: s.run.n, name: s.run.name }) : T("Still to come"), "is-wide") + field(T("Days in a Row"), "Days in a Row", num(s.streak), "is-long") + field(T("Movies"), "Movies", num(s.movies)) + field(T("Series"), "Series", num(s.series)) + "</div>";
    }
    function pageAwards(s) {
        return head(T("Stamps to Earn"), "Stamps to Earn") + "<div class='ppt__aws'>" + awards(s).map(function (a, i) {
            var got = a[2] >= 1;
            return "<div class='ppt__aw" + (got ? " is-got" : "") + "'><i style='color:" + INKS[i % INKS.length] + "'>" + TV.icon(got ? "check" : "star", 40) + "</i><div><b>" + esc(a[0]) + "</b><small>" + esc(a[1]) + "</small>" + (got ? "" : "<u><s style='width:" + Math.round(a[2] * 100) + "%'></s></u>") + "</div></div>";
        }).join("") + "</div>";
    }
    function pageLocked() {
        return "<div class='ppt__lock'>" + TV.icon("lock", 110) + "<h2>" + esc(T("The Rest of Your Trip")) + "</h2><p>" + esc(T("The world map, the entry stamps, your decades, your actors and directors, your hours, the stamps to earn and a card to share each month come with Supporter.")) + "</p></div>";
    }
    // the openings of the booklet: two pages, or one drawing across both
    function openings(s, full) {
        if (!full) return [[pageId(s, false), pageHello()], [pageLocked()]];
        return [[pageId(s, true), pageHello()], [pageMap(s)], [pageStamps(s, 0), pageStamps(s, 6)], [pageDecades(s), pagePeople(s)], [pageHours(s), pageAwards(s)]];
    }

    /* ---------- the booklet ----------
       On a TV and a computer: its cover, then two pages at a time (the arrows turn them). On a phone: page under page. */
    var view = null;
    function open() {
        if (view) return;
        var tall = !!TV.PORTRAIT, root = el("div", "ppt" + (tall ? " is-list" : "") + (plainTitles() ? " is-plain" : ""), INKED), book = el("div", "ppt__book" + (tall && TV.NATIVE ? " nat-y" : ""));
        root.appendChild(book);
        view = { root: root, book: book, tall: tall, at: tall ? 0 : -1, n: 0, btns: [], arrows: [], s: null };
        if (!tall) ["prev", "next"].forEach(function (k) { var a = el("div", "ppt__go is-" + k, TV.icon("right", 40)); root.appendChild(a); view.arrows.push(a); });
        view.bar = el("div", "ppt__bar");
        root.appendChild(view.bar);
        document.body.appendChild(root);
        view.nav = new TV.Nav({
            onSelect: function (i, t) { if (t === view.arrows[0]) turn(-1); else if (t === view.arrows[1]) turn(1); else if (t._run) t._run(); },
            onBack: close,
            onKey: function (code) {
                var K = TV.KEY, inBook = !tall && view.nav.index < 2;
                if (inBook && (code === K.LEFT || code === K.RIGHT)) { turn(code === K.LEFT ? -1 : 1); return true; }
                if (inBook && code === K.DOWN) { if (view.btns.length) { view.nav.focus(2); TV.sound.tick(); } return true; }
                if (!tall && !inBook && code === K.UP) { view.nav.focus(view.at >= view.n - 1 ? 0 : 1); TV.sound.tick(); return true; }
                return false;
            }
        });
        TV.pushNav(view.nav);
        void root.offsetWidth;
        root.classList.add("is-on");
        book.innerHTML = "<div class='ppt__wait'>" + TV.spinner(64) + "</div>";
        var my = view;
        Promise.all([loadFacts(), dress()]).then(function () {
            if (view !== my) return;
            view.s = stats();
            TV.log("passport: " + view.s.titles + " titles, " + view.s.countries.length + " countries, " + Math.round(view.s.min / 60) + " h");
            buttons(); draw(0);
            more();
        });
    }
    // the details still missing, the booklet drawn again as they come
    function more() {
        var my = view, known = [], ask = { m: [], s: [] };
        if (!my) return;
        // a title of a file is looked for in your playlists only: one they don't have is never asked anywhere
        my.s.list.forEach(function (t) { if (t.from !== "file" || t.id || t.here) known.push(t); else if (ask[t.k].length < 300) ask[t.k].push({ t: t.name, y: t.y || 0, _t: t }); });
        function find(k, kind) {
            var refs = [];
            if (!ask[k].length || !(D.catalog && D.catalog())) return Promise.resolve();
            return D.findTitles(kind, ask[k], true, refs).then(function (l) { refs.forEach(function (r, n) { if (!r._t.item) { r._t.item = l[n]; known.push(r._t); } }); }, function () {});
        }
        find("m", "movies").then(function () { return find("s", "series"); }).then(function () {
            if (view === my) enrich(known, function () { if (view === my) { my.s = stats(); draw(0, true); } });
        });
    }
    function close() {
        if (!view) return;
        var v = view;
        view = null;
        TV.popNav(v.nav);
        v.root.classList.remove("is-on");
        setTimeout(function () { if (v.root.parentNode) v.root.parentNode.removeChild(v.root); }, 300);
    }
    function buttons() {
        var full = supporter(), l = [];
        if (full) l.push(["upload", T("This Month's Card"), function () { shareCard(); }]);
        else l.push(["lock", T("See All of It"), function () { TV.becomeSupporter(T("The Cinema Passport"), function () { if (view) { buttons(); draw(0, true); } }); }]);
        l.push(["download", T("Import"), importMenu]);
        if (!(TV.PORTRAIT && TV.TOUCH)) l.push(["close", T("Close"), close]);        // (a phone has its Back arrow at the top: three buttons ran out of the screen)
        view.bar.innerHTML = "";
        view.btns = l.map(function (b) { var d = el("div", "btn", TV.icon(b[0], 30) + "<span>" + esc(b[1]) + "</span>"); d._run = b[2]; view.bar.appendChild(d); return d; });
        view.nav.setTiles(view.arrows.concat(view.btns), view.tall ? 0 : 1);
        if (view.tall) view.nav.blur();
    }
    function pages(l, at) {
        var n = at * 2 + 2;
        return l.length === 1 ? "<div class='ppt__page is-both'>" + l[0] + "<s>" + n + "</s><s class='is-2'>" + (n + 1) + "</s></div>" : "<div class='ppt__page is-l'>" + l[0] + "<s>" + n + "</s></div><div class='ppt__page is-r'>" + l[1] + "<s class='is-2'>" + (n + 1) + "</s></div>";
    }
    function draw(dir, keep) {
        var v = view, all = openings(v.s, supporter());
        v.n = all.length;
        if (v.at >= v.n) v.at = v.n - 1;
        if (v.tall) {
            var y = v.book.scrollTop;
            // (a phone: no empty second page of stamps)
            v.book.innerHTML = cover() + all.map(function (l, i) { return i === 2 && l.length > 1 && v.s.countries.length < 7 ? "<div class='ppt__page'>" + l[0] + "</div>" : pages(l, i); }).join("");
            if (keep) v.book.scrollTop = y;
        } else {
            v.book.innerHTML = v.at < 0 ? cover() : "<div class='ppt__open'>" + pages(all[v.at], v.at) + "</div>";
            v.arrows[0].classList.toggle("is-off", v.at < 0); v.arrows[1].classList.toggle("is-off", v.at >= v.n - 1);
            if (dir) { var o = v.book.firstChild; o.classList.add(dir > 0 ? "is-next" : "is-prev"); void o.offsetWidth; o.classList.add("is-in"); }
        }
        [].forEach.call(v.book.querySelectorAll(".ppt__pic img"), function (im) { im.onerror = function () { im.style.display = "none"; }; });
    }
    function cover() {
        // its title on two lines, as covers have it
        var w = T("Cinema Passport").split(" "), k = Math.ceil(w.length / 2), two = w.length > 1 ? [w.slice(0, k).join(" "), w.slice(k).join(" ")] : w;
        return "<div class='ppt__cover'><span>APL TV</span>" + crest() + "<h1>" + two.map(function (t) { return "<b" + (t.length > 9 ? " class='is-long'" : "") + ">" + esc(t) + "</b>"; }).join("") + "</h1><i class='ppt__chip'></i></div>";
    }
    function turn(d) {
        var v = view;
        if (!v || !v.s) return;
        if (v.at + d < -1 || v.at + d >= v.n) { TV.sound.edge(); return; }
        v.at += d;
        TV.sound.tick();
        draw(d);
        v.nav.focus(v.at < 0 ? 1 : v.at >= v.n - 1 ? 0 : d < 0 ? 0 : 1);
    }

    /* ---------- the month's card: a picture of 1080 x 1350 ---------- */
    function monthStats(yymm) {
        var x = collect(), by = {}, seen = {}, lands = {}, o = { min: 0, movies: 0, eps: 0, best: null };
        x.log.titles.concat(x.list).forEach(function (t) { by[t.key] = t; });
        Object.keys(x.log.days).forEach(function (d) {
            if (d.slice(0, 4) !== yymm) return;
            var day = x.log.days[d];
            o.min += day.all;
            Object.keys(day.t).forEach(function (k) {
                var t = by[k], e = day.t[k];
                if (!t || t.k === "l") return;
                var q = seen[k] || (seen[k] = { t: t, min: 0 });
                q.min += e[0];
                if (t.k === "m") o.movies += e[1] ? 1 : 0; else o.eps += e[1] || 0;
            });
        });
        Object.keys(seen).forEach(function (k) { var q = seen[k]; q.t.c.forEach(function (c) { (lands[c] = lands[c] || { c: c, n: 0 }).n++; }); if (!o.best || q.min > o.best.min) o.best = q; });
        o.countries = top(lands);
        return o;
    }
    function drawCard(yymm) {
        var s = monthStats(yymm), W0 = 1080, H0 = 1350, cv = document.createElement("canvas"), x = cv.getContext("2d"), app = getComputedStyle(document.body).fontFamily || "sans-serif", type = INK + ", " + app, title = plainTitles() ? type : ENG + ", " + app;
        cv.width = W0; cv.height = H0;
        if (TV.RTL) x.direction = "rtl";
        function text(t, cx, y, size, color, face, max) {
            t = String(t);
            x.fillStyle = color; x.textAlign = "center";
            for (var n = size; n > 16; n -= 2) { x.font = "700 " + n + "px " + face; if (!max || x.measureText(t).width <= max) break; }
            if (max && x.measureText(t).width > max) { while (t.length > 3 && x.measureText(t + "\u2026").width > max) t = t.slice(0, -1); t += "\u2026"; }
            x.fillText(t, cx, y);
        }
        // the cover's cloth and its gold
        var g = x.createLinearGradient(0, 0, W0, H0), gold = x.createLinearGradient(200, 0, 880, 420), i;
        g.addColorStop(0, "#6b1428"); g.addColorStop(0.6, "#4c0d1c"); g.addColorStop(1, "#310711");
        x.fillStyle = g; x.fillRect(0, 0, W0, H0);
        x.strokeStyle = "rgba(0,0,0,0.13)"; x.lineWidth = 1;
        for (i = -H0; i < W0; i += 7) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + H0 * 0.7, H0); x.stroke(); }
        gold.addColorStop(0, "#f6e3ae"); gold.addColorStop(0.45, "#d6ab58"); gold.addColorStop(1, "#eccf8c");
        x.strokeStyle = "#cfa455"; x.lineWidth = 4; x.strokeRect(38, 38, W0 - 76, H0 - 76); x.lineWidth = 1.5; x.strokeRect(52, 52, W0 - 104, H0 - 104);
        text(T("Cinema Passport").toUpperCase(), W0 / 2, 352, 60, gold, title, 880);
        text(cap(monthName(yymm, true)), W0 / 2, 448, 96, "#fff8ea", title, 880);
        var h = s.min / 60, big = [[h >= 10 ? Math.round(h) : Math.round(h * 10) / 10, T("hours")], [s.movies, T("Movies")], [s.eps, T("Episodes")], [s.countries.length, T("Countries")]];
        if (TV.RTL) big.reverse();
        big.forEach(function (b, n) {
            var cx = 75 + 116 + n * 232;
            text(num(b[0]), cx, 990, 118, "#fff8ea", title, 210);
            text(cap(b[1]).toUpperCase(), cx, 1036, 32, "#e2c07a", type, 205);
        });
        if (s.best) { text(T("Watched Most").toUpperCase(), W0 / 2, 1124, 30, "#e2c07a", type, 860); text(s.best.t.name, W0 / 2, 1192, 68, "#fff8ea", title, 880); }
        text("APL TV", W0 / 2, 1268, 34, gold, type);
        function put(svg, px, py, w, hh) {
            return new Promise(function (done) {
                var im = new Image();
                im.onload = function () { try { x.drawImage(im, px, py, w, hh); } catch (e) {} done(); };
                im.onerror = function () { done(); };
                im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
            });
        }
        var top0 = crest().replace("<svg ", "<svg xmlns='http://www.w3.org/2000/svg' width='300' height='290' ").replace(/currentColor/g, "#dcb566");
        return put(top0, 435, 80, 210, 203).then(function () {
            return put(map(s.countries, { land: "#7a2a40", line: "#a2586c", edge: "#4c0d1c", ink: function (n) { return n >= 3 ? "#ffd98a" : "#e3b25c"; }, route: "#fff1cf" }), 85, 486, 910, 385);
        }).then(function () { return { canvas: cv, s: s }; });
    }
    function monthsWith() { var log = W.read(), o = {}; Object.keys(log.days).forEach(function (d) { if (log.days[d].all) o[d.slice(0, 4)] = 1; }); return Object.keys(o).sort().reverse(); }
    function shareCard(yymm) {
        var ms = monthsWith(), m = yymm || ms[0];
        if (!m) { TV.alert({ title: T("This Month's Card"), message: T("Nothing to put on it yet: watch something, and come back.") }); return; }
        drawCard(m).then(function (r) {
            var url = "", node = el("div", "ppt__share"), side = el("div", "ppt__side"), here = TV.PHONE || TV.DESKTOP || TV.WEB, btns = [], name = "apl-tv-" + monthName(m, true).replace(/\s+/g, "-").toLowerCase() + ".jpg";
            try { url = r.canvas.toDataURL("image/jpeg", 0.88); } catch (e) { TV.log("passport: card: " + e.message); }
            r.canvas.className = "ppt__card";
            node.appendChild(r.canvas);
            if (here) btns.push({ label: TV.PHONE ? T("Share or Save") : T("Save the Picture"), run: function () { saveCard(url, name); } });
            else if (TV.NO_HELPER) { node.appendChild(side); side.innerHTML = photo(); }
            else { node.appendChild(side); side.innerHTML = "<div class='ppt__qr'>" + TV.spinner(60) + "</div><p>" + esc(T("Scan the code with your phone, on the same Wi-Fi: the picture opens there, to save or to share.").replace("Wi-Fi", "Wi\u2011Fi")) + "</p>"; }
            if (ms.length > 1) btns.push({ label: cap(monthName(m === ms[0] ? ms[1] : ms[0], true)), run: function () { shareCard(m === ms[0] ? ms[1] : ms[0]); } });
            btns.push({ label: T("Close") });
            TV.alert({ title: T("This Month's Card"), node: node, buttons: btns });
            if (!here && url && !TV.NO_HELPER) toPhone(url, side);
        });
    }
    function photo() { return "<p>" + esc(T("Take a photo of the card with your phone: this screen can't send it.")) + "</p>"; }
    function saveCard(url, name) {
        var b = atob(url.split(",")[1]), a = new Uint8Array(b.length), i, f = null, blob;
        for (i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
        blob = new Blob([a], { type: "image/jpeg" });
        try { f = new File([blob], name, { type: "image/jpeg" }); } catch (e) {}
        try { if (TV.PHONE && f && navigator.canShare && navigator.canShare({ files: [f] })) { navigator.share({ files: [f] }).catch(function () {}); return; } } catch (e) {}
        // the Android app has no downloads of its own: its helper's page, in the phone's browser
        if (TV.ANDROID && !TV.IOS) { viaHelper(url).then(function (s) { if (!TV.openSite(s.urls[0].replace(/^http:\/\/[^:\/]+/, "http://127.0.0.1"))) throw new Error("no browser"); }).catch(function () { TV.toast(T("The picture could not be saved here."), true); }); return; }
        var l = document.createElement("a"), u = URL.createObjectURL(blob);
        l.href = u; l.download = name; document.body.appendChild(l); l.click(); document.body.removeChild(l);
        setTimeout(function () { URL.revokeObjectURL(u); }, 60000);
        TV.toast(T("Picture saved"));
    }
    function viaHelper(url) {
        if (!TV.helper || !TV.helper.cards) return Promise.reject(new Error("no helper"));
        return TV.helper.ready().then(function () {
            if (!TV.helper.cards()) throw new Error("an older helper");
            return TV.helper.editStart({ card: url });
        }).then(function (s) { if (!s || !s.urls || !s.urls.length) throw new Error("no address"); return s; });
    }
    function toPhone(url, side, box) {
        viaHelper(url).then(function (s) {
            var q = side.querySelector(box || ".ppt__qr");
            if (!q) return;
            q.innerHTML = ""; q.appendChild(TV.qr.canvas(s.urls[0], 300));
        }).catch(function (e) {
            TV.log("passport: the card's page: " + e.message);
            side.innerHTML = photo();
        });
    }

    /* ---------- import ---------- */
    function importMenu() {
        var K = TV.trakt, items = [];
        if (K) items.push({ label: T("From Trakt"), icon: "link", sub: K.linked() ? T("What your Trakt account says you watched.") : T("Link your account first: Settings > Trakt."), run: function () { if (K.linked()) fromTrakt(); else TV.toast(T("Link your account first: Settings > Trakt.")); } });
        if (TV.imports && TV.imports.available()) items.push({ label: T("From a File"), icon: "download", sub: T("Netflix, Letterboxd or IMDb"), run: function () { TV.imports.open(); } });
        ["trakt", "file"].forEach(function (k) { if (W.has(k)) items.push({ label: k === "trakt" ? T("Remove What Came From Trakt") : T("Remove What Came From Files"), icon: "trash", danger: true, run: function () { W.imported(k, []); refresh(); } }); });
        TV.menu(T("Import"), items);
    }
    function refresh() { if (!view) return; view.s = stats(); draw(0, true); more(); }
    function fromTrakt() {
        TV.toast(T("Reading your Trakt history…"));
        TV.trakt.watched().then(function (r) {
            var list = [];
            function add(k, x, o) { if (x && x.title) list.push({ k: k, id: (x.ids && +x.ids.tmdb) || 0, name: x.title, y: +x.year || 0, c: x.country ? [String(x.country).toUpperCase()] : [], g: [], n: k === "s" ? +o.plays || 1 : 1, last: Date.parse(o.last_watched_at || "") || 0 }); }
            r[0].forEach(function (o) { if (o) add("m", o.movie, o); });
            r[1].forEach(function (o) { if (o) add("s", o.show, o); });
            W.imported("trakt", list.sort(function (a, b) { return b.last - a.last; }));
            TV.toast(T("{n} titles from {from}", { n: list.length, from: "Trakt" }));
            refresh();
        }).catch(function (e) { TV.log("passport: trakt: " + e.message); TV.toast(T("Trakt does not answer right now ({e}).", { e: e.message }), true); });
    }
    /* What a file of Netflix, Letterboxd or IMDb said (js/imports.js, Bring Your History), once it was accepted there: its titles
       are counted here too. movies, series: [{ t: name, y: year, n: episodes }]. Several files one after the other add up */
    function took(movies, series) {
        if (!W.on()) return;
        function one(k) { return function (x) { return { k: k, id: 0, name: x.t, y: x.y || 0, c: [], g: [], n: k === "s" ? x.n || 1 : 1, last: 0 }; }; }
        W.imported("file", movies.map(one("m")).concat(series.map(one("s"))), true);
        refresh();
    }

    // Settings, and a child's My Space (js/settings.js)
    function row() {
        return { label: T("Cinema Passport"), acc: "chevron", icon: "film", desc: T("Your movies and series on a world map, your decades, your actors, your hours, and stamps to earn. It fills up as you watch."), run: open };
    }
    TV.passport = { took: took, open: open, close: close, row: row, isOpen: function () { return !!view; },
                    map: map, country: country, card: { save: saveCard, phone: toPhone, photo: photo },          // (3.0) js/year.js
                    // tests
                    _stamp: stamp, _country: country, _stats: function () { return loadFacts().then(stats); }, _card: drawCard, _turn: turn, _trakt: fromTrakt, _share: shareCard, _view: function () { return view; } };
})(window);

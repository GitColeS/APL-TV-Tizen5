/* ============================================================
   watchlog.js (2.5): the minutes really watched, noted on the screen.
   For each profile and each day: which minutes a video played (never
   paused, waiting or stopped), live TV, movies and series apart, and for
   each title its name, kind, year, genres, countries, minutes and
   episodes. The Cinema Passport (js/passport.js) and Family Mode
   (js/family.js) read it. Free, for everyone, so that the passport has
   something to show later; Settings > Privacy turns it off.
   It stays on the screen, and goes to the account's other screens with
   the rest, encrypted there (js/account.js). Nothing in a private
   session; gone with its profile.

   How it is kept ("watchlog", "watchlog@p2"): one part per screen, which
   only that screen writes, so two screens never add the same minutes
   twice: { "<screen>": { at, e, i, d, t, m, a } }
     at  when that part last changed: the newer copy of a part is taken
         whole (js/account.js m4)
     e   the last minute noted (minutes since 1970, less BASE)
     i   { "261222": "123456+45,..." }  the minutes themselves, for 90 days:
         a minute watched on two screens at once counts once
     d   { "261222": { "m603": [minutes, episodes ended] } }, for 45 days
     t   { "m603": [name, year, countries, genres, minutes, first day,
         last day, times or episodes ended, most episodes in a day,
         the last episode counted, or the day a movie's end was seen,
         (3.0) "27:340/6": 340 minutes and 6 times before its first day of 2027] }
     m   { "2612": "live,movies,series,days,movies ended,episodes" }: the
         months older than that, packed
     a   what no longer fits: how many titles, by country, decade, genre
     b   (3.0) the same for each year ("26"), this one and the last: js/year.js
     h   (3.0) { "26": "minutes of each hour;of each day of the week" }: the
         days whose minutes (i) went, this year's and the last's
   A title is named by TMDB's number (m603, s1396), else by its name; a
   channel "l" and its name. What another app was asked for (Trakt,
   a file) is a part of its own ("+trakt").
   An older APL TV does not know this key: it leaves it as it is.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, D = TV.data;
    var MIN = 60000, BASE = 29000000, DAYS = 45, SLOT_MAX = 16000, ALL_MAX = 60000, STEP = 10000;

    /* ---------- the right time ----------
       A child must not win an evening by changing the TV's clock: the server's time when it is known (js/family.js asks
       it), and a clock put back never gives the minutes back */
    var off = 0, sure = false, base = Date.now() - perf(), jumps = [];
    function perf() { try { return global.performance.now(); } catch (e) { return Date.now(); } }
    function ls(k) { try { return global.localStorage.getItem("apltv." + k); } catch (e) { return null; } }
    function lsSet(k, v) { try { global.localStorage.setItem("apltv." + k, v); } catch (e) {} }
    function now() { return Date.now() + off; }
    function setTime(ms) {
        var d = ms - Date.now(), was = off;
        off = Math.abs(d) > 45000 ? Math.round(d) : 0;
        sure = true;
        base = Date.now() - perf();
        if (Math.abs(off - was) > MIN) TV.log("watch log: this screen's clock is " + Math.round(-off / MIN) + " min off the server's");
        lsSet("lastTime", String(now()));
    }
    (function () { var last = +ls("lastTime") || 0; if (last > Date.now() + 2 * MIN && last < Date.now() + 40 * 86400000) off = last - Date.now(); })();
    function drift() {
        var b = Date.now() - perf(), d = b - base;
        if (Math.abs(d) < 90000) return;
        base = b;
        if (d < 0) off -= d;                       // put back: the time goes on from where it was
        sure = false;
        jumps.forEach(function (f) { try { f(); } catch (e) {} });
    }

    /* ---------- where it is kept ---------- */
    function pad(n) { return n < 10 ? "0" + n : String(n); }
    function dayOf(ms) { var d = new Date(ms); return String(d.getFullYear()).slice(2) + pad(d.getMonth() + 1) + pad(d.getDate()); }
    function dateOf(day) { return new Date(2000 + (+day.slice(0, 2)), +day.slice(2, 4) - 1, +day.slice(4, 6), 12); }
    var sid = ls("sid") || "";
    if (!/^[a-z0-9]{6}$/.test(sid)) { sid = ""; while (sid.length < 6) sid += "abcdefghijkmnpqrstuvwxyz23456789".charAt(Math.floor(Math.random() * 32)); lsSet("sid", sid); }
    function pid0() { return TV.profiles.current().id; }
    function keyOf(pid) { pid = pid || pid0(); return pid === "main" ? "watchlog" : "watchlog@" + pid; }
    function load(pid) { var w = TV.load(keyOf(pid), null); return w && typeof w === "object" && !Array.isArray(w) ? w : {}; }
    function mine(w) { var s = w[sid]; if (!s) s = w[sid] = { at: 0, e: 0, i: {}, d: {}, t: {}, m: {} }; ["i", "d", "t", "m"].forEach(function (k) { if (!s[k]) s[k] = {}; }); return s; }
    function on() { return TV.pref("watchLog") !== false; }
    function limited() { return !!(TV.family && TV.family.on()); }

    /* ---------- what a title is ---------- */
    function short(s, n) { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n).trim() : s; }
    function fold(s) { return TV.smart && TV.smart.fold ? TV.smart.fold(s) : String(s).toLowerCase(); }
    var OLD = { SU: "RU", YU: "RS", CS: "CZ", XC: "CZ", XG: "DE", DD: "DE", AN: "NL", ZR: "CD", BU: "MM", TP: "TL", UK: "GB" };
    // a title's countries from TMDB's page: its own first, else its producers' (three at most)
    function countries(d) {
        var l = d && d.origin_country && d.origin_country.length ? d.origin_country : ((d && d.production_countries) || []).map(function (c) { return c.iso_3166_1; }), out = [];
        l.forEach(function (c) { c = String(c || "").toUpperCase(); c = OLD[c] || c; if (/^[A-Z]{2}$/.test(c) && out.indexOf(c) < 0) out.push(c); });
        return out.slice(0, 3);
    }
    /* What TMDB says of a title, from what the app already read for its page; only the countries, when that page did not
       have them, are asked (one small answer). -> { id, name, y, c, g } or null */
    var facts = {}, asking = {};
    function learn(item, id) {
        var k = item.kind + ":" + item.id;
        if (facts[k] !== undefined || asking[k] || !TV.meta || !TV.meta.enabled()) return asking[k] || Promise.resolve(facts[k] || null);
        asking[k] = TV.meta.lookup(item, id).then(function (m) {
            if (!m || !m.tmdbId) return null;
            var f = { id: m.tmdbId, name: m.title || "", y: m.year || 0, c: m.countries || null, g: (m.genreIds || []).slice(0, 3) };
            if (f.c || !TV.meta.ask) return f;
            return TV.meta.ask("/" + (m.kind === "tv" ? "tv" : "movie") + "/" + m.tmdbId, "language=en-US").then(function (d) {
                f.c = m.countries = countries(d);
                if (!f.y) f.y = parseInt(String(d.release_date || d.first_air_date || "").slice(0, 4), 10) || 0;
                return f;
            }, function () { return f; });
        }).then(function (f) { delete asking[k]; facts[k] = f; return f; }, function () { delete asking[k]; return null; });
        return asking[k];
    }
    function idOf(it) { return +((it._ref && it._ref.id) || it.tmdb) || 0; }
    // what plays: { k: "l" | "m" | "s" | "" (counted, not named), item, ep, name }
    function describe(v, ch) {
        if (v && v.item) {
            var it = v.item, id = String(it.id || "");
            if (it.kind === "trailer") return null;
            if (/^(rec|replay|tsh):/.test(id)) return { k: "l", name: short(it.title || it.name, 34) };
            if (it._yt || (it.kind !== "movie" && it.kind !== "series")) return { k: "" };
            if ((D.catOf(it) || {}).adult) return { k: "" };
            if (TV.folders.own(it) && !TV.folders.named(it)) return { k: "" };          // (3.1) a file of this device: under TMDB's name, never its own
            return { k: it.kind === "series" ? "s" : "m", item: it, ep: v.ep || null };
        }
        if (ch) return (D.catOf(ch) || {}).adult ? { k: "" } : { k: "l", name: short(ch.name, 34) };
        return { k: "" };
    }
    function known(w) {
        if (!w.item) return null;
        var k = w.item.kind + ":" + w.item.id;
        if (facts[k] === undefined) learn(w.item, idOf(w.item));
        return facts[k] || null;
    }
    function titleKey(w) {
        if (w.k === "l") return "l" + w.name;
        var f = known(w), id = f ? f.id : idOf(w.item);
        return id ? w.k + id : w.k + ":" + short(fold(w.item.title || w.item.name), 40) + (w.item.year ? "|" + w.item.year : "");
    }

    /* ---------- noting: the minutes wait in memory, then go to the profile's log together ---------- */
    var wait = [], waitOf = "", carry = 0, lastTick = 0, savedAt = 0, playingNow = null, ended = {};
    function playing() {
        var cur = TV.player && TV.player.current && TV.player.current();
        // (3.0) a child whose minutes are counted: those of a story listened to are too, without its title
        if (limited() && TV.podcasts && TV.podcasts.playing()) return { k: "" };
        if (!cur || !cur.opts || TV.player.state() !== "PLAYING" || TV.player.isBuffering()) return null;
        var v = TV.osd && TV.osd.vodNow && TV.osd.vodNow();
        if (v) return describe(v, null);
        if (TV.multiview && TV.multiview.isOpen()) return { k: "" };
        var ch = (TV.osd && TV.osd.playing() && TV.osd.current()) || (TV.live && TV.live.playingNow && TV.live.playingNow());
        return ch || cur.opts.live ? describe(null, ch || null) : null;
    }
    function allowed() { return limited() || (on() && !TV.privateSession); }
    function tick() {
        var t = perf(), gone = Math.max(0, Math.min(STEP * 1.6, t - lastTick));
        lastTick = t;
        drift();
        var w = allowed() ? playing() : null;
        if (!w) { if (playingNow) { playingNow = null; flush(); } return; }
        if (waitOf && waitOf !== pid0()) flush();
        playingNow = w;
        carry += gone;
        if (w.item) {
            known(w);
            // the end credits: seen (an episode's own once, a movie's once a day)
            var dur = TV.player.duration(), pos = TV.player.position();
            if (dur > 240 && pos / dur > 0.85) end(w);
        }
        if (carry >= MIN / 2) { carry -= MIN; add(w, now()); }
        if (wait.length && t - savedAt > (limited() ? MIN * 0.9 : 3 * MIN)) flush();
    }
    function epNo(ep) { return ep && ep.season !== undefined ? +ep.season + "." + (+ep.episode) : ep ? "e" + ep.id : ""; }
    function end(w) {
        var n = w.item.id + "|" + epNo(w.ep) + "|" + dayOf(now());
        if (ended[n]) return;
        ended[n] = 1;
        waitOf = pid0();
        wait.push({ at: now(), w: w, end: epNo(w.ep) || "1" });
    }
    function add(w, at) { waitOf = pid0(); wait.push({ at: at, w: w }); }

    /* A minute (or an end) into this screen's part */
    function put(s, x) {
        var w = x.w, em = Math.floor(x.at / MIN) - BASE, day;
        if (!x.end) {
            if (em <= (s.e || 0)) {
                // already noted: the clock went back. The server's time known, what was noted ahead of it was wrong
                if (sure && s.e - em > 10) unwind(s, em); else em = s.e + 1;
            }
            day = dayOf((em + BASE) * MIN);
            var l = String(s.i[day] || ""), m = /(\d+)\+(\d+)$/.exec(l);
            s.i[day] = m && +m[1] + (+m[2]) === em ? l.slice(0, m.index) + m[1] + "+" + (+m[2] + 1) : (l ? l + "," : "") + em + "+1";
            s.e = em;
        } else day = dayOf(x.at);
        if (!w.k || !on() || TV.privateSession) return;
        var k = titleKey(w), f = w.item ? known(w) : null, dd = s.d[day] || (s.d[day] = {});
        if (f && !s.t[k]) rename(s, w.k + ":" + short(fold(w.item.title || w.item.name), 40) + (w.item.year ? "|" + w.item.year : ""), k);
        var r = s.t[k] || (s.t[k] = [w.name || short((f && f.name) || w.item.title || w.item.name, 44), (f && f.y) || (w.item && +w.item.year) || 0, "", "", 0, day, day, 0, 0, ""]), e = dd[k] || (dd[k] = [0]);
        if (f) { if (f.name) r[0] = short(f.name, 44); if (f.y) r[1] = f.y; if (f.c) r[2] = f.c.join("."); r[3] = f.g.join("."); }
        // (3.0) its first day of another year: what it had until then, so that each year has its own (js/year.js)
        if (r[6] && r[6].slice(0, 2) < day.slice(0, 2)) r[10] = (r[10] ? r[10] + "," : "") + day.slice(0, 2) + ":" + before(s, k, r, day.slice(0, 2)).join("/");
        r[6] = day;
        if (!x.end) { r[4]++; e[0]++; return; }
        // the same episode, or a movie whose end was seen yesterday already
        if (w.k === "s" ? r[9] === x.end : r[9] && dateOf(day) - dateOf(r[9]) < 2.5 * 86400000) return;
        r[7]++; r[9] = w.k === "s" ? x.end : day;
        e[1] = (e[1] || 0) + 1;
        if (e[1] > r[8]) r[8] = e[1];
    }
    /* (3.0) What a title had before the year yy: [minutes, times]. Noted when that year began for it (r[10]); in a part of
       an older APL TV that did not note it, from its days when they still go back to January 1st; else null: not known */
    function before(s, k, r, yy) {
        var own = String(r[10] || "").split(",").filter(Boolean).map(function (x) { var p = x.split(/[:\/]/); return [p[0], +p[1] || 0, +p[2] || 0]; }).filter(function (p) { return p[0] >= yy; })[0];
        if (String(r[5]).slice(0, 2) >= yy) return [0, 0];
        if (own) return [own[1], own[2]];
        if (String(r[6]).slice(0, 2) < yy) return [r[4] || 0, r[7] || 0];
        if (yy + "0101" < dayOf((s.at || now()) - (DAYS - 1) * 86400000)) return null;
        var m = 0, n = 0;
        Object.keys(s.d || {}).forEach(function (d) { var x = d.slice(0, 2) >= yy && s.d[d][k]; if (x) { m += x[0] || 0; n += x[1] || 0; } });
        return [Math.max(0, (r[4] || 0) - m), Math.max(0, (r[7] || 0) - n)];
    }
    // a title noted by its name before TMDB's number was known
    function rename(s, a, b) {
        if (!s.t[a] || a === b) return;
        s.t[b] = s.t[a]; delete s.t[a];
        Object.keys(s.d).forEach(function (d) { var x = s.d[d][a]; if (x) { delete s.d[d][a]; s.d[d][b] = x; } });
    }
    function unwind(s, em) {
        var today = dayOf((em + BASE) * MIN);
        Object.keys(s.i).forEach(function (d) {
            if (d < today) return;
            if (d > today) { delete s.i[d]; delete s.d[d]; return; }
            s.i[d] = spans(s.i[d]).filter(function (p) { return p[0] < em; }).map(function (p) { return p[0] + "+" + Math.min(p[1], em - p[0]); }).join(",");
        });
        s.e = em - 1;
    }
    function spans(l) { return String(l || "").split(",").map(function (x) { var p = x.split("+"); return [+p[0], +p[1]]; }).filter(function (p) { return p[0] > 0 && p[1] > 0; }); }

    var packedOn = "";
    function flush() {
        savedAt = perf();
        if (!wait.length) return;
        var pid = waitOf, list = wait, w = load(pid), s = mine(w), today = dayOf(now());
        wait = []; waitOf = "";
        list.forEach(function (x) { put(s, x); });
        s.at = Math.max(now(), (s.at || 0) + 1);
        if (packedOn !== pid + today) { packedOn = pid + today; pack(w, s); }
        fit(w, s);
        TV.save(keyOf(pid), w);
        lsSet("lastTime", String(now()));
        fns.forEach(function (f) { try { f(pid); } catch (e) {} });
    }

    /* ---------- packed: the days older than 45 into their month, then the oldest titles into numbers ----------
       (their minutes stay 90 days: the account's other screens pack theirs later, and read them) */
    function kindOf(k) { return k.charAt(0) === "l" ? 0 : k.charAt(0) === "m" ? 1 : 2; }
    function minuteSet(slots, day) { var o = {}; slots.forEach(function (s) { spans(s.i && s.i[day]).forEach(function (p) { for (var n = 0; n < p[1] && n < 1500; n++) o[p[0] + n] = 1; }); }); return o; }
    function pack(w, s) {
        var old = dayOf(now() - DAYS * 86400000), older = dayOf(now() - 2 * DAYS * 86400000);
        // (3.0) begun last year, gone on with this year in an older APL TV: noted while its days still say it (before)
        Object.keys(s.t).forEach(function (k) {
            var r = s.t[k], y = String(r[6]).slice(0, 2), b = !r[10] && r[5] && String(r[5]).slice(0, 2) < y && before(s, k, r, y);
            if (b) r[10] = y + ":" + b.join("/");
        });
        // (3.0) at what hours, which days of the week: kept in numbers for the year, this one and the last
        var last = pad(+dayOf(now()).slice(0, 2) - 1);
        Object.keys(s.i).forEach(function (d) {
            if (d >= older) return;
            var y = d.slice(0, 2), c = clockOf((s.h || (s.h = {}))[y]);
            hours(spans(s.i[d]), c);
            s.h[y] = c[0].join(",") + ";" + c[1].join(",");
            delete s.i[d];
        });
        ["h", "b"].forEach(function (k) { Object.keys(s[k] || {}).forEach(function (y) { if (y < last) delete s[k][y]; }); });
        Object.keys(s.d).filter(function (d) { return d < old; }).sort().forEach(function (d) {
            // the minutes another screen had too are counted by the one whose name comes first
            var own = minuteSet([s], d), all = Object.keys(own).length, others = minuteSet(Object.keys(w).filter(function (k) { return k < sid && k.charAt(0) !== "+"; }).map(function (k) { return w[k]; }), d), both = 0;
            Object.keys(own).forEach(function (n) { if (others[n]) both++; });
            var part = all ? (all - both) / all : 1, m = monthOf(s.m[d.slice(0, 4)]), dd = s.d[d] || {};
            Object.keys(dd).forEach(function (k) { var i = kindOf(k); m[i] += Math.round((dd[k][0] || 0) * part); if (i) m[3 + i] += dd[k][1] || 0; });
            if (all > both) m[3]++;
            s.m[d.slice(0, 4)] = m.join(",");
            delete s.d[d];
        });
    }
    function clockOf(t) { var p = String(t || "").split(";"); return [[p[0], 24], [p[1], 7]].map(function (x) { var l = String(x[0] || "").split(","), o = []; for (var i = 0; i < x[1]; i++) o.push(+l[i] || 0); return o; }); }
    /* The minutes of these spans by hour and by day of the week, Sunday first. A day ends at 5 in the morning: a film that goes
       on after midnight is Friday evening's, as people say it */
    function hours(l, c) {
        l.forEach(function (p) {
            var a = p[0], end = p[0] + Math.min(p[1], 1500);
            while (a < end) {
                var ms = (a + BASE) * MIN, d = new Date(ms), n = Math.min(end - a, 60 - d.getMinutes());
                c[0][d.getHours()] += n; c[1][new Date(ms - 5 * 3600000).getDay()] += n;
                a += n;
            }
        });
    }
    function monthOf(t) { var l = String(t || "").split(",").map(Number), out = []; for (var i = 0; i < 6; i++) out.push(l[i] || 0); return out; }
    // a title into numbers: { m: movies, s: series, c: { US: 12 }, y: { 199: 3 }, g: { 28: 4 } }
    function fold1(s, k) {
        var r = s.t[k];
        delete s.t[k];
        if (!r || k.charAt(0) === "l") return;
        function into(o, n) { return o[n] || (o[n] = { m: 0, s: 0, c: {}, y: {}, g: {} }); }
        [into(s, "a"), into(s.b || (s.b = {}), String(r[6]).slice(0, 2))].forEach(function (a) {
            a[k.charAt(0)]++;
            String(r[2] || "").split(".").forEach(function (c) { if (c) a.c[c] = (a.c[c] || 0) + 1; });
            if (r[1]) { var y = Math.floor(r[1] / 10); a.y[y] = (a.y[y] || 0) + 1; }
            String(r[3] || "").split(".").forEach(function (g) { if (g) a.g[g] = (a.g[g] || 0) + 1; });
        });
    }
    // (3.0) what was watched most these last twelve months stays named to the end of the year: ten titles, two channels
    function best(s) {
        var from = dayOf(now() - 396 * 86400000), n = { l: 0, m: 0 }, o = {};
        Object.keys(s.t).filter(function (k) { return s.t[k][6] >= from; }).sort(function (a, b) { return s.t[b][4] - s.t[a][4]; }).forEach(function (k) { var q = k.charAt(0) === "l" ? "l" : "m"; if (n[q]++ < (q === "l" ? 2 : 10)) o[k] = 1; });
        return o;
    }
    function trim(s, max) {
        var n = JSON.stringify(s).length, recent;
        if (n <= max) return n;
        recent = best(s);
        Object.keys(s.d || {}).forEach(function (d) { Object.keys(s.d[d]).forEach(function (k) { recent[k] = 1; }); });
        // the oldest first, the channels before the titles
        var ks = Object.keys(s.t).filter(function (k) { return !recent[k]; }).sort(function (x, y) { return (x.charAt(0) === "l" ? 0 : 1) - (y.charAt(0) === "l" ? 0 : 1) || (s.t[x][6] < s.t[y][6] ? -1 : 1); });
        for (var i = 0; i < ks.length && n > max * 0.85; i++) { n -= JSON.stringify(s.t[ks[i]]).length + ks[i].length + 4; fold1(s, ks[i]); }
        return JSON.stringify(s).length;
    }
    /* All the parts together: a screen gone for months (a browser that forgets who it is) is made small too. Every screen
       does it the same way and gives it the same time, so they all agree on the result */
    function fit(w, s) {
        var sizes = {}, all = 0;
        trim(s, SLOT_MAX);
        Object.keys(w).forEach(function (k) { sizes[k] = JSON.stringify(w[k]).length; all += sizes[k]; });
        if (all <= ALL_MAX) return;
        Object.keys(w).filter(function (k) { return k !== sid; }).sort(function (a, b) { return (w[a].at || 0) - (w[b].at || 0); }).forEach(function (k) {
            var x = w[k];
            if (all <= ALL_MAX || !x || !x.t || sizes[k] < 3000 || now() - (x.at || 0) < 60 * 86400000) return;
            all -= sizes[k] - trim(x, 2500);
            x.at++;
        });
    }

    /* ---------- reading ---------- */
    /* Every screen's part together: { days: { "261222": { min: [live, movies, series], all: minutes, t: { key: [min, eps] } } },
       months: { "2612": [6 numbers] }, titles: [ { k, id, name, y, c, g, min, first, last, n, best, from } ], more, since } */
    function read(pid) {
        flush();
        var w = load(pid), out = { days: {}, months: {}, titles: [], more: { m: 0, s: 0, c: {}, y: {}, g: {} }, since: "" }, by = {}, names = {}, slots = Object.keys(w).filter(function (k) { return w[k] && typeof w[k] === "object"; });
        slots.forEach(function (k) {
            var s = w[k];
            Object.keys(s.d || {}).forEach(function (d) {
                var o = out.days[d] || (out.days[d] = { min: [0, 0, 0], all: 0, t: {} });
                Object.keys(s.d[d]).forEach(function (t) { var e = s.d[d][t], x = o.t[t] || (o.t[t] = [0, 0]); x[0] += e[0] || 0; x[1] += e[1] || 0; });
            });
            Object.keys(s.m || {}).forEach(function (m) { var a = monthOf(s.m[m]), b = out.months[m] || (out.months[m] = [0, 0, 0, 0, 0, 0]); a.forEach(function (n, i) { b[i] += n; }); });
            if (s.a) { out.more.m += s.a.m || 0; out.more.s += s.a.s || 0; ["c", "y", "g"].forEach(function (f) { Object.keys(s.a[f] || {}).forEach(function (x) { out.more[f][x] = (out.more[f][x] || 0) + s.a[f][x]; }); }); }
            Object.keys(s.t || {}).forEach(function (t) {
                var r = s.t[t], kind = t.charAt(0), n2 = kind + fold(r[0]) + "|" + (r[1] || ""), o = by[t] || (kind !== "l" && names[n2]) || null;
                if (!o) { o = { k: kind, key: t, id: /^[ms]\d+$/.test(t) ? +t.slice(1) : 0, name: r[0], y: r[1] || 0, c: [], g: [], min: 0, first: "", last: "", n: 0, best: 0, from: "" }; out.titles.push(o); names[n2] = o; }
                by[t] = o;
                if (!o.id && /^[ms]\d+$/.test(t)) { o.id = +t.slice(1); o.key = t; }
                if (!o.c.length && r[2]) o.c = String(r[2]).split(".");
                if (!o.g.length && r[3]) o.g = String(r[3]).split(".").map(Number);
                o.min += r[4] || 0; o.n = k.charAt(0) === "+" ? Math.max(o.n, r[7] || 0) : o.n + (r[7] || 0); o.best = Math.max(o.best, r[8] || 0);
                if (r[5] && (!o.first || r[5] < o.first)) o.first = r[5];
                if (r[6] && r[6] > o.last) o.last = r[6];
                if (k.charAt(0) === "+") o.from = k.slice(1); else o.here = true;
            });
        });
        Object.keys(out.days).forEach(function (d) {
            var o = out.days[d], n = 0;
            Object.keys(o.t).forEach(function (t) { o.min[kindOf(t)] += o.t[t][0]; if (by[t] && o.t[t][1] > by[t].best) by[t].best = o.t[t][1]; });
            // two screens at once: the minutes of the day are counted once
            n = Object.keys(minuteSet(slots.map(function (k) { return w[k]; }), d)).length;
            var sum = o.min[0] + o.min[1] + o.min[2];
            if (sum > n && n > 0) o.min = o.min.map(function (x) { return Math.round(x * n / sum); });
            o.all = o.min[0] + o.min[1] + o.min[2];
        });
        var f = Object.keys(out.months).map(function (m) { return m + "01"; }).concat(Object.keys(out.days)).sort()[0];
        out.since = f || "";
        return out;
    }
    /* (3.0) A year of a profile, "26" (js/year.js): { min: [live, movies, series], days, months: [12 numbers], movies, eps, hours: [24], week: [7,
       Sunday first], titles: as read()'s, with that year's own minutes and times (min is null: not known), more, since: the first day noted } */
    function yearOf(yy, pid) {
        var r = read(pid), w = load(pid), next = pad(+yy + 1), by = {}, names = {}, seen = {}, c = clockOf("");
        var out = { min: [0, 0, 0], days: 0, months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], movies: 0, eps: 0, hours: c[0], week: c[1], titles: [], more: { m: 0, s: 0, c: {}, y: {}, g: {} }, since: r.since };
        function add(m, a, days) { out.min[0] += a[0]; out.min[1] += a[1]; out.min[2] += a[2]; out.months[+m - 1] += a[0] + a[1] + a[2]; out.days += days; }
        Object.keys(r.months).forEach(function (m) { var a = r.months[m]; if (m.slice(0, 2) !== yy) return; add(m.slice(2), a, a[3]); out.movies += a[4]; out.eps += a[5]; });
        Object.keys(r.days).forEach(function (d) {
            var o = r.days[d];
            if (d.slice(0, 2) !== yy) return;
            add(d.slice(2, 4), o.min, o.all > 0 ? 1 : 0);
            Object.keys(o.t).forEach(function (t) { var q = kindOf(t); if (q) out[q === 1 ? "movies" : "eps"] += o.t[t][1]; });
        });
        Object.keys(w).forEach(function (k) {
            var s = w[k];
            if (!s || typeof s !== "object") return;
            var h = clockOf((s.h || {})[yy]), b = (s.b || {})[yy];
            h[0].forEach(function (n, i) { c[0][i] += n; }); h[1].forEach(function (n, i) { c[1][i] += n; });
            Object.keys(s.i || {}).forEach(function (d) { if (d.slice(0, 2) === yy) (seen[d] = seen[d] || []).push(s); });
            if (b) { out.more.m += b.m || 0; out.more.s += b.s || 0; ["c", "y", "g"].forEach(function (f) { Object.keys(b[f] || {}).forEach(function (x) { out.more[f][x] = (out.more[f][x] || 0) + b[f][x]; }); }); }
            Object.keys(s.t || {}).forEach(function (t) {
                var x = s.t[t], kind = t.charAt(0), yF = String(x[5]).slice(0, 2), yL = String(x[6]).slice(0, 2);
                if (!x[6] || yF > yy || yL < yy) return;
                var a = before(s, t, x, yy), z = before(s, t, x, next), min = a && z ? z[0] - a[0] : null, n = a && z ? z[1] - a[1] : null;
                // begun before and gone on with after: not watched in that year
                if (min !== null && !(min > 0 || n > 0) && k.charAt(0) !== "+") return;
                var n2 = kind + fold(x[0]) + "|" + (x[1] || ""), o = by[t] || (kind !== "l" && names[n2]);
                if (!o) { o = { k: kind, key: t, id: 0, name: x[0], y: x[1] || 0, c: [], g: [], min: 0, first: "", last: "", n: 0, best: 0, from: "" }; out.titles.push(o); names[n2] = o; }
                by[t] = o;
                if (!o.id && /^[ms]\d+$/.test(t)) { o.id = +t.slice(1); o.key = t; }
                if (!o.c.length && x[2]) o.c = String(x[2]).split(".");
                if (!o.g.length && x[3]) o.g = String(x[3]).split(".").map(Number);
                o.min = o.min === null || min === null ? null : o.min + min;
                if (k.charAt(0) === "+") { o.n = Math.max(o.n, x[7] || 0); o.from = k.slice(1); } else { o.n += n || 0; o.here = true; }
                if (yF === yy && yL === yy) o.best = Math.max(o.best, x[8] || 0);
                if (x[5] && yF === yy && (!o.first || x[5] < o.first)) o.first = x[5];
                if (yL === yy && x[6] > o.last) o.last = x[6];
            });
        });
        // two screens at once: those minutes are counted once
        Object.keys(seen).forEach(function (d) { hours(seen[d].length < 2 ? spans(seen[d][0].i[d]) : Object.keys(minuteSet(seen[d], d)).map(function (n) { return [+n, 1]; }), c); });
        return out;
    }
    // the minutes watched between two moments, on every screen, each once (js/family.js)
    function minutes(pid, from, to) {
        pid = pid || pid0();
        var w = load(pid), a = Math.floor(from / MIN) - BASE, b = Math.floor(to / MIN) - BASE, o = {}, d0 = dayOf(from - 86400000), d1 = dayOf(to + 86400000);
        Object.keys(w).forEach(function (k) {
            var i = (w[k] && w[k].i) || {};
            Object.keys(i).forEach(function (d) { if (d >= d0 && d <= d1) spans(i[d]).forEach(function (p) { for (var n = Math.max(p[0], a); n < p[0] + p[1] && n <= b; n++) o[n] = 1; }); });
        });
        if (waitOf === pid) wait.forEach(function (x) { if (!x.end) o[Math.floor(x.at / MIN) - BASE] = 1; });
        return Object.keys(o).length;
    }

    /* ---------- another player of this screen (js/external.js): the time between it opened and it closed ---------- */
    function outside(v, secs) {
        var w = allowed() ? describe(v, null) : null, n = Math.min(300, Math.round(secs / 60)), t = now();
        if (!w || n < 1) return;
        while (n--) add(w, t - n * MIN);
        flush();
    }
    /* What another app was asked for (js/passport.js): list of { k: "m" | "s", id, name, y, c, g, n, last: ms } */
    // more: added to what came from there before (a second file)
    function imported(from, list, more) {
        var w = load(), was = more && w["+" + from], s = { at: now(), t: (was && was.t) || {} };
        list.forEach(function (x) {
            var day = x.last ? dayOf(x.last) : "";
            s.t[x.id ? x.k + x.id : x.k + ":" + short(fold(x.name), 40) + (x.y ? "|" + x.y : "")] = [short(x.name, 44), x.y || 0, (x.c || []).join("."), (x.g || []).slice(0, 3).join("."), 0, day, day, x.n || 1, 0, ""];
        });
        if (list.length) { trim(s, SLOT_MAX); w["+" + from] = s; } else delete w["+" + from];
        TV.save(keyOf(), w);
        fns.forEach(function (f) { try { f(pid0()); } catch (e) {} });
    }
    // countries and genres found later (js/passport.js): into the part that lacks them
    function complete(found) {
        var w = load(), any = false;
        Object.keys(w).forEach(function (k) {
            var s = w[k], did = false;
            // another screen's part is its own to write
            if (!s.t || (k !== sid && k.charAt(0) !== "+")) return;
            Object.keys(found).forEach(function (t) { var r = s.t[t], f = found[t]; if (r && !r[2] && f.c && f.c.length) { r[2] = f.c.join("."); if (!r[3] && f.g) r[3] = f.g.slice(0, 3).join("."); if (!r[1] && f.y) r[1] = f.y; did = true; } });
            if (did) { s.at = Math.max(now(), s.at + 1); any = true; }
        });
        if (any) TV.save(keyOf(), w);
    }
    function erase(pid) { if (!pid || pid === pid0()) { wait = []; waitOf = ""; } TV.drop(keyOf(pid)); }
    var fns = [];

    lastTick = perf();
    setInterval(tick, STEP);
    document.addEventListener("visibilitychange", function () { if (document.hidden) { tick(); flush(); } else lastTick = perf(); });
    global.addEventListener("pagehide", function () { tick(); flush(); });

    /* Settings > Privacy (js/settings.js) */
    function row(redraw) {
        var T = TV.t;
        return { label: T("My Watching Time"), value: on() ? T("On") : T("Off"),
            desc: T("What you watch and for how long, for your Cinema Passport. It stays on your screens, encrypted when it goes from one to another: nobody else can read it."),
            run: function () {
                if (!on()) { TV.setPref("watchLog", true); redraw(); return; }
                TV.alert({ title: T("Stop Noting What You Watch?"), message: T("Your Cinema Passport stops filling up. A child's limits keep working."), buttons: [{ label: T("Cancel") },
                    { label: T("Stop and Keep It"), run: function () { flush(); TV.setPref("watchLog", false); redraw(); } },
                    { label: T("Stop and Erase It"), danger: true, run: function () { erase(); TV.setPref("watchLog", false); redraw(); } }] });
            } };
    }

    TV.watchlog = {
        on: on, now: now, setTime: setTime, sure: function () { return sure; }, onJump: function (f) { jumps.push(f); }, onChange: function (f) { fns.push(f); },
        dayOf: dayOf, dateOf: dateOf, read: read, year: yearOf, clock: function (from, n, h, w) { hours([[Math.floor(from / MIN) - BASE, n]], [h, w]); }, minutes: minutes, flush: flush, playing: playing, outside: outside, imported: imported, complete: complete, erase: erase,
        has: function (from) { return !!load()["+" + from]; }, learn: learn, countries: countries, row: row, fold: fold,
        // tests: a tick at once, a minute at a given time
        _tick: tick, _add: function (w, at, end) { waitOf = pid0(); wait.push({ at: at, w: w, end: end }); }, _sid: sid, _pack: function () { packedOn = ""; }
    };
})(window);

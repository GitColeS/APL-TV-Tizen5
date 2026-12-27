/* ============================================================
   home.js: Home, Apple TV / Netflix style.
   A large featured title at the top (backdrop, logo, IMDb rating, plot,
   Play / More Info; a new one every 10 s), then rows: Continue Watching,
   Favorite Channels (what's on now), My List, Trending (this week),
   New Movies and Series (out this year or last year), Top Rated.
   The backdrop follows the title you are on.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data;
    var HOME_GENRES = [{ kind: "movies", id: 28 }, { kind: "movies", id: 35 }, { kind: "series", id: 18 }, { kind: "series", id: "x:anime" }, { kind: "movies", id: 53 },
                       { kind: "movies", id: 878 }, { kind: "series", id: "x:kdrama" }, { kind: "movies", id: 16 }, { kind: "series", id: 35 }, { kind: "movies", id: 27 },
                       { kind: "series", id: "x:netflix" }, { kind: "movies", id: "x:anime" }, { kind: "movies", id: "x:classic" }];
    var genreNames = {}, genresAsked = false;
    /* (2.0) Home looks new every day: the genre rows come in another order each day */
    function genresOfToday() { var n = HOME_GENRES.length, d = Math.floor(Date.now() / 86400000) % n; return HOME_GENRES.slice(d).concat(HOME_GENRES.slice(0, d)); }
    // one card per title, none of the hidden ones (a kids profile's limits, the titles and themes you hid)
    function oneEach(list) { var seen = {}, out = []; list.forEach(function (x) { var k = (x._ref && x._ref.id) || D.versionKey(x); if (!seen[k] && !D.isHidden(x)) { seen[k] = 1; out.push(x); } }); return out; }
    /* (2.0) "Because You Watched X": TMDB's recommendations for the last title you watched, the ones your catalog has
       and you haven't watched; asked once per title, Home drawn again when they come */
    // (2.0) one title per saga, well rated ones only (meta.js goodOnes)
    function saga(t) { return TV.meta.sagaWord(t); }
    function goodOnes(list, not) { return TV.meta.goodOnes(list, 8, not); }
    var becauseBy = {};
    function becauseRow(slot, last) {
        if (!last || TV.SMALL || !TV.meta.enabled()) return null;
        var because = becauseBy[slot] || { id: null };
        if (because.id === last.id) return because.items ? because : null;
        because = becauseBy[slot] = { id: last.id };
        var mine = because, kind = last.kind === "series" ? "series" : "movies";
        TV.meta.lookup(last).then(function (m) {
            if (!m) return [];
            mine.title = m.title || last.title || last.name;
            return TV.meta.similar(kind === "series" ? "tv" : "movie", m).then(function (list) { list = goodOnes(list, m.title); return list.length ? D.findTitles(kind, list.slice(0, 60)) : []; });
        }).then(function (found) {
            if (becauseBy[slot] !== mine) return;
            mine.items = oneEach(found || []).filter(function (x) { return x !== last && !D.watched(x) && !(TV.likes.of(x.id) < 0); }).slice(0, 30);
            if (mine.items.length) view.invalidate();
        }, function () {});
        return null;
    }
    /* (2.0) "Top Picks for You": what you liked (I Love It counts double), what you watched, and what you didn't
       like, crossed. TMDB's recommendations for each of them, a title met from several of them first; the genres
       and the language you like lift a title, the genres you didn't like lower it; only well rated ones (enough
       votes, 5.8 at least); never what you watched, are watching, or rated down. Worked out again when your
       ratings or your last title change: each title's recommendations are kept a week, so it is quick. */
    var picks = { sig: null };
    function picksSig() { var l = TV.likes.all(), w = D.recentlyWatched()[0], wt = D.watchedTitles(12); return (TV.pref("autoLike") === false ? "" : "a") + wt.map(function (x) { return x.id; }).join(",") + Object.keys(l).map(function (k) { return k + l[k].v; }).join(",").length + ":" + (TV.likes.last() || "") + ":" + (w ? w.id : "") + ":" + traktHist.sig.length; }
    /* (2.3, #123) Trakt (js/trakt.js): what it says you watched lately, here or in another app, and its recommendations
       for you, the titles your playlists have; Home drawn again when they come or change */
    var traktHist = { sig: "", items: [] }, traktRec = { sig: "", items: [] };
    function traktOn() { return !!(TV.trakt && TV.trakt.titles && TV.trakt.linked()); }
    function traktSeen() {
        if (!traktOn()) return [];
        TV.trakt.titles("hist").then(function (l) {
            var items = l.map(function (x) { return { it: x.it, at: x.ref.at || 0 }; }).filter(function (x) { return !D.isHidden(x.it); });
            var sig = items.map(function (x) { return x.it.id; }).join(",");
            if (sig === traktHist.sig) return;
            traktHist = { sig: sig, items: items };
            view.invalidate();
        });
        return traktHist.items;
    }
    function traktRow() {
        if (!traktOn()) return null;
        TV.trakt.titles("recs").then(function (l) {
            var items = oneEach(l.map(function (x) { return x.it; })).filter(function (x) { return !D.watched(x) && !(TV.likes.of(x.id) < 0); }).slice(0, 30);
            var sig = items.map(function (x) { return x.id; }).join(",");
            if (sig === traktRec.sig) return;
            traktRec = { sig: sig, items: items };
            view.invalidate();
        });
        return traktRec.items.length >= 3 ? traktRec : null;
    }
    function seenAt(it) { var r = D.resumeOf(it.id); return (r && r.at) || 0; }
    function pool(list, n, fn) {
        var i = 0;
        function next() { if (i >= list.length) return Promise.resolve(); var x = list[i++]; return Promise.resolve().then(function () { return fn(x); }).catch(function () {}).then(next); }
        var all = [];
        for (var k = 0; k < n; k++) all.push(next());
        return Promise.all(all);
    }
    /* (2.4.3, #158) What you say you like (Settings > Home > Top Picks for You): your genres, the first one counts the
       most, and from which year. TMDB numbers some genres of its series apart (Sci-Fi & Fantasy, Action & Adventure…) */
    var TV_GENRE = { 28: 10759, 12: 10759, 14: 10765, 878: 10765, 10752: 10768 };
    function taste() {
        var g = TV.pref("picksGenres"), up = {}, any = false;
        (Array.isArray(g) ? g : []).forEach(function (id, i) {
            var w = Math.max(0.35, 1 - i * 0.18);
            [id, TV_GENRE[id]].forEach(function (x) { if (x && !(up[x] >= w)) up[x] = w; });
            any = true;
        });
        return { up: up, any: any, from: +TV.pref("picksFrom") || 0 };
    }
    function smartPicks() {
        var tst = taste();
        var cat = D.catalog(), l = TV.likes.all();
        if (!cat) return Promise.resolve([]);
        function itemOf(id) { return D.titleById(id); }
        var seeds = [], pos = 0, neg = 0, mine = {};
        Object.keys(l).sort(function (a, b) { return l[b].at - l[a].at; }).forEach(function (id) {
            var it = itemOf(id), v = l[id].v;
            if (!it) return;
            if (v > 0 ? pos >= 10 : neg >= 6) return;
            if (v > 0) pos++; else neg++;
            seeds.push({ it: it, w: v > 1 ? 2 : v > 0 ? 1 : -1.3 });
            mine[it.id] = 1;
        });
        // watched lately: a smaller yes (a movie seen to the end more than a series begun)
        var watching = {};
        D.recentlyWatched().slice(0, 30).forEach(function (it, i) {
            watching[it.id] = 1;
            if (mine[it.id] || i >= 10) return;
            var w = it.kind === "movie" ? (D.watched(it) ? 0.7 : 0.3) : 0.5;
            seeds.push({ it: it, w: w }); mine[it.id] = 1; pos++;
        });
        // (2.3, #123) and what Trakt says you watched elsewhere: the same small yes, 8 of them at most
        var fromTrakt = 0;
        traktHist.items.slice(0, 30).forEach(function (x) {
            var it = x.it;
            watching[it.id] = 1;
            if (mine[it.id] || fromTrakt >= 8) return;
            seeds.push({ it: it, w: it.kind === "movie" ? 0.7 : 0.5 }); mine[it.id] = 1; pos++; fromTrakt++;
        });
        /* (2.4.7, #170) what you watched to the end, ticked by hand too (it counted for nothing): liked, unless you rated it or
           turned that off (then the small yes above); never suggested again */
        var autoLike = TV.pref("autoLike") !== false, more = 0;
        D.watchedTitles(60).forEach(function (x) {
            var it = x.item;
            watching[it.id] = 1;
            if (mine[it.id]) {
                if (autoLike) seeds.forEach(function (s) { if (s.it === it && s.w > 0 && s.w < 1) s.w = 1; });
                return;
            }
            if (more >= 12) return;
            more++; pos++; mine[it.id] = 1;
            seeds.push({ it: it, w: autoLike ? 1 : it.kind === "movie" ? 0.7 : 0.5 });
        });
        // (2.4.9, #172) a kids profile that watched and liked nothing yet: the best rated of its age (the row was missing)
        if (!pos) return Promise.resolve(TV.profiles.isKid() ? kidFill([], {}, function (x) { return !mine[x.id] && !watching[x.id] && !D.watched(x) && !(TV.likes.of(x.id) < 0); }, 30) : []);
        var score = {}, brief = {}, hits = {}, genre = {}, lang = {}, own = {}, share = { movie: 0, tv: 0 }, from = {}, best = {};
        return pool(seeds, 2, function (s) {
            return TV.meta.lookup(s.it).then(function (m) {
                if (!m || !m.tmdbId) return;
                var kind = s.it.kind === "series" ? "tv" : "movie";
                own[kind + ":" + m.tmdbId] = 1;
                (m.genreIds || []).forEach(function (g) { genre[g] = (genre[g] || 0) + s.w; });
                if (s.w > 0) { share[kind] += s.w; if (m.lang) lang[m.lang] = (lang[m.lang] || 0) + s.w; }
                return TV.meta.similar(kind, m).then(function (list) {
                    list.slice(0, 40).forEach(function (b, i) {
                        var k = kind + ":" + b.id;
                        brief[k] = b;
                        var add = s.w * 20 / (8 + i);
                        score[k] = (score[k] || 0) + add;
                        if (s.w > 0) hits[k] = (hits[k] || 0) + 1;
                        if (add > (best[k] || 0)) { best[k] = add; from[k] = s.it.id; }
                    });
                });
            });
        }).then(function () {
            var gMax = 1;
            Object.keys(genre).forEach(function (g) { gMax = Math.max(gMax, Math.abs(genre[g])); });
            var out = [];
            Object.keys(score).forEach(function (k) {
                var b = brief[k], s = score[k], g = 0;
                if (s <= 0 || own[k]) return;
                if (tst.from && b.y && b.y < tst.from) return;
                (b.g || []).forEach(function (x) { g += (genre[x] || 0) / gMax; });
                s *= 1 + 0.25 * Math.max(-2, Math.min(3, g));
                if (tst.any) {
                    var tg = (b.g || []).map(function (x) { return tst.up[x] || 0; }).sort(function (x, y) { return y - x; });
                    s *= tg[0] ? 1 + 1.4 * tg[0] + 0.5 * (tg[1] || 0) : 0.4;
                }
                if (hits[k] >= 2) s *= 1 + 0.35 * (hits[k] - 1);
                if (b.l && lang[b.l]) s *= 1.1;
                // good ones: well rated by many, a little lift for the best
                if (b.n >= 300) { if (b.v < 6.5) return; s *= 1 + (b.v - 6.8) * 0.22; }
                else if (b.n >= 60) { if (b.v < 6.3) return; s *= 1 + (b.v - 6.8) * 0.12; }
                else s *= 0.55;
                if (s > 0) out.push({ k: k, s: s });
            });
            /* Varied: one title per saga (Twilight once, not its five), and fewer and fewer from the same title you
               liked, so each of them brings some */
            function of(kind) {
                var left = out.filter(function (x) { return x.k.indexOf(kind + ":") === 0; }).sort(function (a, b) { return b.s - a.s; }).slice(0, 160);
                var res = [], sagas = {}, taken = {};
                while (left.length && res.length < 70) {
                    var bi = -1, bs = 0;
                    for (var i = 0; i < left.length; i++) {
                        var x = left[i], adj = x.s / (1 + 0.45 * (taken[from[x.k]] || 0));
                        if (adj > bs) { bs = adj; bi = i; }
                    }
                    if (bi < 0) break;
                    var pick = left.splice(bi, 1)[0], b = brief[pick.k], sg = saga(b.t || b.o);
                    if (sagas[sg]) continue;
                    sagas[sg] = 1;
                    taken[from[pick.k]] = (taken[from[pick.k]] || 0) + 1;
                    res.push(b);
                }
                return res;
            }
            var mv = of("movie"), tv = of("tv");
            return Promise.all([mv.length ? D.findTitles("movies", mv) : [], tv.length ? D.findTitles("series", tv) : []]).then(function (f) {
                function ok(x) { return !mine[x.id] && !watching[x.id] && !D.watched(x) && !(TV.likes.of(x.id) < 0); }
                var a = oneEach(f[0]).filter(ok), b = oneEach(f[1]).filter(ok), res = [], ia = 0, ib = 0;
                // movies and series mixed as much as each counts in what you liked
                var ra = share.movie / ((share.movie + share.tv) || 1);
                while (res.length < 30 && (ia < a.length || ib < b.length)) {
                    var wantA = ia < a.length && (ib >= b.length || ia / (res.length + 1) <= ra);
                    res.push(wantA ? a[ia++] : b[ib++]);
                }
                // (2.4.7, #167) a kids profile: the rest from the titles of its age, the genres it watches and the best rated first
                if (TV.profiles.isKid() && res.length < 30) res = res.concat(kidFill(res, genre, ok, 30 - res.length));
                TV.log("top picks: " + seeds.length + " titles crossed, " + out.length + " found, " + res.length + " in your catalog");
                return res;
            });
        });
    }
    /* (2.4.7, #167) A kids profile: few of TMDB's recommendations are both of its age and in your playlists. Its own titles
       (TMDB's for its age, data.js) complete them: those of the genres it watches first, then the best rated */
    function kidFill(have, genre, ok, n) {
        var age = TV.profiles.kidAge(), at = {}, gMax = 1, all = [];
        ["g:x:kids", "g:x:age"].forEach(function (g) { ["movies", "series"].forEach(function (k) { all = all.concat(D.itemsIn(k, g + age).slice(0, 250)); }); });
        have.forEach(function (x) { at[x.id] = 1; });
        Object.keys(genre).forEach(function (g) { gMax = Math.max(gMax, Math.abs(genre[g])); });
        var l = oneEach(all).filter(function (x) { return !at[x.id] && ok(x); }).map(function (x, i) {
            var m = TV.meta.known ? TV.meta.known(x) : null, r = x._ref || {}, g = 0;
            ((m && m.genreIds) || []).forEach(function (k) { g += (genre[k] || 0) / gMax; });
            return { x: x, s: (r.n >= 100 ? (r.v || 0) - 6 : 0) + 2 * Math.max(-1, Math.min(2, g)) - i / 400 };
        });
        l.sort(function (a, b) { return b.s - a.s; });
        // movies and series in turn, whichever list is longer
        var a = l.filter(function (e) { return e.x.kind === "movie"; }), b = l.filter(function (e) { return e.x.kind !== "movie"; }), out = [];
        for (var i = 0; out.length < n && (i < a.length || i < b.length); i++) { if (a[i]) out.push(a[i].x); if (b[i] && out.length < n) out.push(b[i].x); }
        return out;
    }
    /* (2.4.7, #169) A series you had finished has a new season or episode in your playlist: it comes back to Continue
       Watching by itself. TMDB says whether something came out after your last episode (kept 12 hours, js/meta.js airing),
       and only then the playlist is asked for the series; without TMDB, when the playlist says the series changed.
       Started 40 s after Home, one series at a time, nothing playing; then every 6 hours */
    var backAt = 0, backTimer = null;
    function lookBack() {
        if (Date.now() - backAt < 6 * 3600000) return;
        if (!visible || !D.catalog() || (TV.player && TV.player.current && TV.player.current())) { backTimer = setTimeout(lookBack, 120000); return; }
        backAt = Date.now();
        var seen = TV.load("cameBack", {}) || {}, now = Date.now(), any = 0, told = 0, keep = {}, list = D.finishedSeries().slice(0, TV.SMALL ? 15 : 50);
        list.forEach(function (x) { if (seen[x.id]) keep[x.id] = seen[x.id]; });
        pool(list, 1, function (x) {
            var k = keep[x.id];
            if (k && k.v === 2 && k.at > now - (k.end ? 14 * 86400000 : 12 * 3600000) && k.w === x.at) return;
            function done(end) { keep[x.id] = { at: now, w: x.at, end: end ? 1 : 0, v: 2 }; }
            function ask(fresh) { return D.comeBack(x, fresh).then(function (ok) { if (ok) { any++; TV.log("continue watching: " + TV.folders.inLog(x.item) + " is back, after S" + x.s + " E" + x.e + (fresh ? " (new)" : "")); } else if (told++ < 8) TV.log("continue watching: " + (x.item.title || x.item.name) + ", nothing after S" + x.s + " E" + x.e + " in the playlist"); done(false); }); }
            var changed = x.item.added * 1000 > x.at;
            return (TV.meta.enabled() ? TV.meta.lookup(x.item).then(function (m) { return m && m.tmdbId ? TV.meta.airing(m.tmdbId) : null; }, function () { return null; }) : Promise.resolve(null)).then(function (a) {
                var l = a && a.last;
                // (2.5, #181) TMDB behind what you watched: another series' page (FBI, FBI: International...), the playlist says it
                if (!l || !l.s || l.s < x.s) return changed || (l && l.s) ? ask(changed) : done(false);
                if (!(l.s > x.s || (l.s === x.s && l.e > x.e))) return changed ? ask(true) : done(/^(ended|canceled)$/i.test(a.status || ""));
                var fresh = Date.parse(l.date + "T12:00:00") > x.at;
                // out before you stopped there (ticked by hand, or a playlist that lacked it): only if you watched it these last two months
                return fresh || x.at > now - 60 * 86400000 ? ask(fresh) : done(false);
            });
        }).then(function () { TV.save("cameBack", keep); if (any) view.invalidate(); });
    }
    /* (2.0) "New Episodes": the series you watch or keep in My List whose new episode came out these last 10 days
       (newest first), or comes in the next 14 days (soonest first); TMDB's dates, asked every 12 hours per series */
    var airRow = { at: 0 }, airInfo = {};
    function newEpisodesRow() {
        if (TV.SMALL || !TV.meta.enabled()) return null;
        var ready = airRow.items && airRow.items.length ? airRow : null;
        // asked again when the series you follow change (My List, a series watched), else every 30 minutes
        var series = oneEach(D.recentlyWatched("series").slice(0, 25).concat(D.itemsIn("series", "mylist").slice(0, 25))), found = [];
        var sig = series.map(function (x) { return x.id; }).join(",");
        if ((airRow.sig === sig && Date.now() - airRow.at < 30 * 60000) || airRow.asking === sig) return ready;
        airRow.asking = sig;
        pool(series, 2, function (it) {
            return TV.meta.lookup(it).then(function (m) {
                if (!m || !m.tmdbId) return;
                return TV.meta.airing(m.tmdbId).then(function (a) {
                    if (!a) return;
                    var now = Date.now(), day = 86400000;
                    var lt = a.last && a.last.date ? Date.parse(a.last.date + "T12:00:00") : 0, nt = a.next && a.next.date ? Date.parse(a.next.date + "T12:00:00") : 0;
                    if (nt && nt - now <= 14 * day && nt >= now - day) found.push({ it: it, when: nt, ep: a.next, isNew: false });
                    if (lt && now - lt <= 10 * day && now >= lt - day) found.push({ it: it, when: lt, ep: a.last, isNew: true });
                });
            });
        }).then(function () {
            var seen = {}, info = {};
            found.sort(function (a, b) { return a.isNew !== b.isNew ? (a.isNew ? -1 : 1) : (a.isNew ? b.when - a.when : a.when - b.when); });
            found = found.filter(function (f) { if (seen[f.it.id]) return false; seen[f.it.id] = 1; info[f.it.id] = f; return true; });
            airInfo = info;
            airRow = { at: Date.now(), sig: sig, items: found.map(function (f) { return f.it; }) };
            if (found.length) view.invalidate();
        }, function () { airRow.asking = null; });
        return ready;
    }
    // (2.0, n°79) a series' new episode, for its covers anywhere (js/ui.js TV.card.tags)
    TV.airing = function (id) { return airInfo[id] || null; };
    function airLabel(f) {
        var ep = T("S{s} E{e}", { s: f.ep.s, e: f.ep.e });
        if (f.isNew) return T("New · {ep}", { ep: ep });
        var d = new Date(f.when), now = new Date(), a = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), days = Math.floor((f.when - a) / 86400000);
        var when = days <= 0 ? T("Today") : days === 1 ? T("Tomorrow") : days < 7 ? d.toLocaleDateString(TV.locale, { weekday: "long" }) : d.toLocaleDateString(TV.locale, { day: "numeric", month: "short" });
        return when + " · " + ep;
    }
    // (2.4.9, #172) a kids profile's titles come a little after Home: its picks worked out again with them
    function kidSig() {
        if (!TV.profiles.isKid()) return "";
        var age = TV.profiles.kidAge();
        return "|k" + ["g:x:kids", "g:x:age"].map(function (g) { return D.itemsIn("movies", g + age).length + "," + D.itemsIn("series", g + age).length; }).join(",");
    }
    function picksRow() {
        if (TV.SMALL || !TV.meta.enabled()) return null;
        var sig = picksSig() + "|" + (Array.isArray(TV.pref("picksGenres")) ? TV.pref("picksGenres").join(",") : "") + "|" + (TV.pref("picksFrom") || 0) + kidSig(), ready = picks.items && picks.items.length >= 4 ? picks : null;
        if (picks.sig === sig || picks.asking) return ready;
        picks.asking = sig;
        smartPicks().then(function (items) {
            var shown = picks.items && picks.items.length >= 4;
            picks = { sig: sig, items: items };
            if (items.length >= 4 || shown) view.invalidate();      // (a row that goes, too: another account's picks)
        }, function () { picks.asking = null; });
        return ready;
    }
    TV.topPicks = function () { return picks.items || []; };          // (3.1) js/beforemovie.js
    /* (2.0) "Top 10 Today": TMDB's trending of the day, movies and series together, the first ten your catalog has,
       with their big rank number */
    var top10 = { at: 0 };
    function top10Row() {
        if (TV.SMALL || !TV.meta.enabled()) return null;
        if (top10.items && Date.now() - top10.at < 3 * 3600 * 1000) return top10;
        if (top10.asking) return top10.items ? top10 : null;
        top10.asking = true;
        Promise.all([TV.meta.trendingToday("movie"), TV.meta.trendingToday("tv")]).then(function (r) {
            return Promise.all([r[0].length ? D.findTitles("movies", r[0].slice(0, 30)) : [], r[1].length ? D.findTitles("series", r[1].slice(0, 30)) : []]).then(function (f) {
                var a = oneEach(f[0]), b = oneEach(f[1]), out = [];
                for (var i = 0; out.length < 10 && (i < a.length || i < b.length); i++) { if (a[i]) out.push(a[i]); if (b[i] && out.length < 10) out.push(b[i]); }
                top10 = { at: Date.now(), items: out };
                if (out.length >= 3) view.invalidate();
            });
        }).catch(function () { top10.asking = false; });
        return top10.items ? top10 : null;
    }
    var root, page, picsEl, headEl, heroEl, rowsEl, heroNav, strips = [], zone = -1, featured = [], heroIndex = 0, heroTimer = null, visible = false, dirty = true;

    function build() {
        root = TV.$("v-home");
        root.innerHTML = "";
        page = el("div", "home" + (TV.NATIVE ? " nat-y nat-page" : ""));                // (2.1) a phone: the page scrolls itself (css/tv2.css .nat-page)
        heroEl = el("div", "hero");
        rowsEl = el("div", "rows");
        /* (iPhone 08/12) a phone: the page's name, the trailer's sound and your profile above the banner, as the Apple TV
           app has them (the corner with the clock and the profile is hidden on a phone: Home began with a row, like any
           IPTV app). Touching the profile: Who's Watching; the sound: on or off (js/touch.js). On phones only (css/tv2.css) */
        headEl = el("div", "home__head", "<span class='home__title'>" + esc(T("Home")) + "</span><span class='home__right'><span class='home__sound'></span><span id='homeMe' class='home__me'></span></span>");
        picsEl = el("div", "home__pics", "<i class='home__pic'></i><i class='home__pic'></i><div class='home__vidbox'></div>");
        page.appendChild(picsEl); page.appendChild(headEl); page.appendChild(heroEl); page.appendChild(rowsEl);
        root.appendChild(page);
        if (TV.paintProfile) TV.paintProfile();
    }

    function empty() {
        page.innerHTML = "";
        var e = el("div", "empty");
        e.style.top = "300px";
        /* (2.0) a phone or a computer types the playlist itself: no QR code to scan, no remote */
        var here = TV.PHONE || TV.DESKTOP || TV.WEB;
        e.innerHTML = "<div class='empty__title'>" + esc(T("Welcome to APL TV")) + "</div><div class='empty__text'>" +
            esc(here ? T("Add your M3U playlist or your Xtream account, or your own media server: Jellyfin, Emby, Plex.") :
                T("Add your M3U playlist or your Xtream account: scan a QR code with your phone, or type it with the remote. Or your own media server: Jellyfin, Emby, Plex.")) + "</div>";
        var acts = here ? [["plus", T("Add a Playlist"), TV.setup.remote]] : [["phone", T("Add from Your Phone"), TV.setup.phone], ["keyboard", T("Use the Remote"), TV.setup.remote]];
        acts.push(["film", T("Your Media Server"), function () { TV.setup.media(); }]);
        // (2.0, n°128) a new TV: everything of the old one, with a code
        if (TV.account && TV.account.moveIn) acts.push(["download", T("From Another Screen"), TV.setup.move]);
        // a store's package: something to watch in one press, for those who come with no playlist (its reviewers too)
        if (TV.STORE && TV.setup.free) { acts.push(["play", T("Public Domain Movies"), TV.setup.free]); e.className += " empty--more"; }
        var tiles = acts.map(function (a, i) { var b = el("div", i ? "btn" : "btn btn--primary", TV.icon(a[0], 30) + esc(a[1])); e.appendChild(b); return b; });
        page.appendChild(e);
        heroNav = new TV.Nav({ onSelect: function (i) { acts[i][2](); } });
        heroNav.setTiles(tiles);
        heroNav.blur();
        strips = [];
        TV.bg("");
    }

    /* ---------- featured ----------
       What everyone watches this week (TMDB's trending titles found in your catalog), two movies for one
       series. Until that list is known (or without a TMDB key): the new releases of your catalog. The
       label says which, so a 2015 movie is never called new. Hidden categories, themes, titles and adult
       content are left out (data.js). */
    var why = {}, BANNER = 12;
    /* (2.5, a mail about an LG) A title that may not be in the banner left it when its turn came, and nothing took its place: on
       LG, where the banner only has titles for all audiences, it lost its titles one after the other, then vanished. The ones
       behind it (reserve) now take the place, and the banner's titles are looked at ahead, one at a time, when nothing moves */
    var reserve = [], vetting = null, vetAsked = {};
    // alone: the movies' row is hidden, so the series one after the other
    function interleave(m, s, tag, alone) {
        var out = [];
        for (var i = 0; i < Math.max(m.length, s.length); i++) { if (m[i]) out.push(m[i]); if (s[i] && (alone || out.length % 3 === 2)) out.push(s[i]); }
        out.forEach(function (x) { why[x.id] = tag; });
        return out;
    }
    /* (3.1, #196) Other titles, in another order, each time APL TV opens (and again after 4 hours): the banner began with the
       same film every time. The order stays the same all along (Home is drawn again many times), and the ones that opened
       the banner last time go to the end. Among them: three of Top Picks for You, and three of My List not watched yet when
       Settings > Home says so (#57 asked for a banner without what is already in My List) */
    var mixSeed = 0, mixAt = 0, mixLast = [];
    function mixed(list) {
        if (!mixSeed || Date.now() - mixAt > 4 * 3600000) { mixSeed = 1 + Math.floor(Math.random() * 2147483000); mixAt = Date.now(); mixLast = TV.load("bannerLast", []) || []; }
        return list.map(function (x) {
            var s = String(x.id), h = mixSeed, i;
            for (i = 0; i < s.length; i++) h = ((h ^ s.charCodeAt(i)) * 16777619 + (h >>> 7)) % 4294967296 >>> 0;
            return { x: x, k: h + (mixLast.indexOf(x.id) >= 0 ? 4294967296 : 0) };
        }).sort(function (a, b) { return a.k - b.k; }).map(function (r) { return r.x; });
    }
    function yours(out) {
        var add = [], seen = function (x) { if (x.kind === "movie") return D.watched(x); var s = D.seriesState(x); return !!s && s.st === "done"; };
        var pk = picks.items && picks.items.length >= 4 && !rowHidden("picks") ? mixed(picks.items.filter(function (x) { return !D.inMyList(x.id) && !seen(x); })).slice(0, 3) : [];
        var ml = TV.pref("bannerMine") ? mixed(D.itemsIn("movies", "mylist").concat(D.itemsIn("series", "mylist")).filter(function (x) { return !seen(x); })).slice(0, 3) : [];
        for (var i = 0; i < 3; i++) { if (ml[i]) { add.push(ml[i]); why[ml[i].id] = "mine"; } if (pk[i]) { add.push(pk[i]); why[pk[i].id] = "picks"; } }
        if (!add.length || !out.length) return out;
        out = out.filter(function (x) { return add.indexOf(x) < 0; });
        // every other title from the third one
        add.forEach(function (x, n) { out.splice(Math.min(out.length, 2 + n * 2), 0, x); });
        return out;
    }
    /* (3.6.2, #159) A row hidden from Home (Settings > Home) stays out of the banner too, as Top Picks for You did: with
       New Movies hidden, the banner of a TV stick (new titles only, below) went on showing them, "New Movie" written over
       each. Nor under another name: the last titles added leave out the new ones of a hidden row. */
    var ROW_OF = { trendmovies: "trendmovies", trendseries: "trendseries", newmovies: "newmovies", newseries: "newshows" };
    function forBanner(kind, g) {
        if (ROW_OF[g + kind] && rowHidden(ROW_OF[g + kind])) return [];
        var l = D.itemsIn(kind, g), since = new Date().getFullYear() - 1;
        return g === "recent" && rowHidden(ROW_OF["new" + kind]) ? l.filter(function (x) { return !(x.year >= since); }) : l;
    }
    function pickFeatured() {
        why = {};
        // little memory (core.js TV.SMALL): the new releases only (the trending titles need the whole catalog indexed)
        var out = TV.SMALL ? [] : interleave(mixed(forBanner("movies", "trend").slice(0, 24)).slice(0, 12), mixed(forBanner("series", "trend").slice(0, 14)).slice(0, 8), "trend", rowHidden("trendmovies"));
        if (out.length < 6) out = out.concat(interleave(mixed(forBanner("movies", "new").slice(0, 24)).slice(0, 12), mixed(forBanner("series", "new").slice(0, 14)).slice(0, 8), "new", rowHidden("newmovies")).filter(function (x) { return out.indexOf(x) < 0; }));
        // (iPhone 08/12) nothing new nor trending (an M3U without dates, a catalog of old films): the best rated titles, else
        // the last ones added, called Featured. The banner was hidden and Home began with a row
        if (!out.length && !TV.SMALL) out = interleave(mixed(D.itemsIn("movies", "top").slice(0, 24)).slice(0, 12), mixed(D.itemsIn("series", "top").slice(0, 14)).slice(0, 8), "pick");
        if (!out.length) out = interleave(forBanner("movies", "recent").slice(0, 12), forBanner("series", "recent").slice(0, 8), "pick");
        if (!out.length) out = interleave(D.itemsIn("movies", "recent").slice(0, 12), D.itemsIn("series", "recent").slice(0, 8), "pick");      // nothing else: never an empty top
        var known = TV.meta.bannerKnown || function () {};
        [["trend", "trend"], ["new", "new"], ["top", "pick"], ["recent", "pick"]].forEach(function (g) {
            if (TV.SMALL && g[0] !== "new" && g[0] !== "recent") return;
            var m = forBanner("movies", g[0]).slice(0, 40), s = forBanner("series", g[0]).slice(0, 24), i;
            for (i = 0; i < Math.max(m.length, s.length); i++) [m[i], s[i]].forEach(function (x) { if (x && out.indexOf(x) < 0) { out.push(x); if (!why[x.id]) why[x.id] = g[1]; } });
        });
        // titles already known to have an adult rating stay out of the banner (see TV.meta.bannerSafe)
        // and not what you already watched or put in My List (#57): the banner is for what you haven't seen
        var fresh = out.filter(function (x) { return !D.inMyList(x.id) && !(x.kind === "movie" && D.watched(x)); });
        if (fresh.length >= 3) out = fresh;
        out = out.filter(function (x) { return !hideWatched(x, ""); });          // (2.4) Hide Watched of Movies or Series
        out = yours(out);
        out = out.filter(function (x) { return known(x) !== false; });
        // on LG the ones already known to be fine come first: nothing to wait for
        if (TV.meta.bannerStrict && TV.meta.bannerStrict()) out = out.filter(function (x) { return known(x); }).concat(out.filter(function (x) { return !known(x); }));
        reserve = out.slice(BANNER);
        if (out.length > 6) TV.save("bannerLast", out.slice(0, 4).map(function (x) { return x.id; }));
        return out.slice(0, BANNER);
    }
    /* The backdrop of a banner title, only once its rating is known to be fine; an adult-rated one leaves */
    function heroBg(item, url) {
        if (!TV.meta.bannerSafe) { if (upright()) tallPic(item, url); else if (url) TV.bg(url, "", true); return; }
        TV.meta.bannerSafe(item).then(function (ok) {
            if (ok === false) { dropFeatured(item); return; }
            if (featured[heroIndex] === item) heroEl.classList.remove("is-checking");
            if (!ok) return;                                                             // no answer: the title stays, without its picture
            if (upright()) { if (featured[heroIndex] === item) tallPic(item, url); return; }
            if (url && visible && zone === -1 && featured[heroIndex] === item) TV.bg(url, "", true);
        });
    }
    /* (iPhone 08/12) A phone held upright, as the Apple TV app: the featured title's picture is the top of Home itself,
       tall, under the status bar and going up with the page (css/tv2.css .home__pics), its words centred over its foot.
       Its poster without words when TMDB has one (js/meta.js tallArt), else its backdrop's middle. The page's own
       backdrop stays plain. A TV, a computer, a phone on its side: the backdrop behind the page (TV.bg), as before. */
    function upright() { return !!(TV.PORTRAIT && !TV.WIDE); }
    var picFlip = false, picUrl = "";
    function tallPic(item, url) {
        if (visible) TV.bg("");
        var art = TV.meta.tallArt ? TV.meta.tallArt(item) : Promise.resolve("");
        art.then(function (p) {
            if (featured[heroIndex] !== item || !upright()) return;
            if (p || url) showPic(p || TV.sized(url, "w1280"));
        });
    }
    function showPic(url) {
        if (!picsEl || url === picUrl) return;
        picUrl = url;
        var a = picsEl.children[picFlip ? 0 : 1], o = picsEl.children[picFlip ? 1 : 0];
        if (!url) { a.classList.remove("is-on"); o.classList.remove("is-on"); return; }
        var im = new Image();
        im.onload = function () {
            if (picUrl !== url) return;
            a.style.backgroundImage = TV.cssUrl(url);
            a.classList.add("is-on"); o.classList.remove("is-on");
            picFlip = !picFlip;
        };
        im.src = url;
    }
    // turned upright or on its side: the picture moves to the page or back behind it
    if (TV.turned) TV.turned(function () {
        if (!upright()) showPic("");
        // the trailer starts again in the new layout (upright: across the picture; sideways: the whole screen)
        trStop();
        if (visible) { heroPicture(); if (featured[heroIndex]) trailerSoon(featured[heroIndex]); }
    });

    /* (iPhone 08/12) The featured title's trailer over its picture, as the Apple TV app: a phone held upright, Home on screen
       with nothing over it and its top in sight, 3 s after the title comes. Without sound until the button at the top
       gives it (given, it stays for the next ones). YouTube's player on the helper's page (service/service.js /yt): asked
       with mute=1 it starts muted and says so, and only then is it told to play (an older helper never says it: no
       trailer, never a sound). Shown once it plays; when it ends, the next title. Settings > Playback > Trailers on Home.
       Its size (08/12): it fills the picture as the poster does, upright (the tall picture) and sideways (the whole
       screen), cut to that shape, and 20 % bigger so that YouTube's title (top left) and logo (bottom right) are off
       the screen (trFit; css/tv2.css .home__vidbox). */
    var tr = null, trSound = false, trTimer = null, trWatch = null;
    function trOk() { return !!TV.PORTRAIT && visible && !document.hidden && TV.pref("homeTrailers") !== false && !!TV.ytPage() && TV.topNav() === TV.shell.screen && heroInSight(); }
    function heroInSight() { var r = heroEl && heroEl.getBoundingClientRect(); return !!r && r.bottom > (global.innerHeight || 800) * 0.4; }
    function trailerSoon(item) {
        clearTimeout(trTimer); trStop();
        if (!TV.PORTRAIT) return;
        trTimer = setTimeout(function () { trStart(item); }, 3000);
    }
    function trStart(item) {
        if (!trOk() || featured[heroIndex] !== item) return;
        TV.meta.lookup(item).then(function (m) { return m && m.trailer ? TV.meta.trailerOk(m).then(function (ok) { return ok ? m : null; }) : null; }).then(function (m) {
            if (!m || !m.trailer || tr || featured[heroIndex] !== item || !trOk()) return;
            var f = document.createElement("iframe");
            f.className = "home__vid"; f.tabIndex = -1; f.setAttribute("allow", "autoplay; encrypted-media");
            f.src = TV.ytPage() + "?v=" + encodeURIComponent(m.trailer) + "&cue=1&mute=1";
            tr = { item: item, f: f, at: Date.now(), playing: false, told: false };
            // sideways the box is the screen: from the top of the screen, whatever the page's own offset
            if (TV.WIDE) { var vr = page.parentNode.getBoundingClientRect(); picsEl.style.top = -(vr.top + page.offsetTop) + "px"; }
            else picsEl.style.top = "";
            picsEl.querySelector(".home__vidbox").appendChild(f);
            trFit();
            clearInterval(trWatch);
            trWatch = setInterval(function () {
                if (!tr) return;
                // the page left, covered, scrolled away, the app in the background; or no picture after 12 s
                if (!trOk() || (!tr.playing && Date.now() - tr.at > 12000)) { trStop(); rotate(); }
            }, 1000);
            TV.log("home: trailer of " + TV.folders.inLog(item) + " getting ready");
        });
    }
    /* the trailer over its box as a picture with "cover": 16:9, as big as the box needs in both ways, then 20 % more.
       (2.1.2) Most film trailers are in the cinema's wide shape, 2.39:1, with black bands above and below inside
       YouTube's 16:9 picture: the band showed as a black bar across the top of the screen (an iPhone). The picture is
       now as tall as the box even for that shape (16 / 2.39 = 6.7 of its 9 parts), and 8 % more for YouTube's marks */
    function trFit() {
        var box = picsEl && picsEl.querySelector(".home__vidbox");
        if (!tr || !box || !box.offsetWidth || !box.offsetHeight) return;
        var k = Math.max(box.offsetWidth / 16 * 1.2, box.offsetHeight / 6.7 * 1.08);
        tr.f.style.width = Math.round(16 * k) + "px"; tr.f.style.height = Math.round(9 * k) + "px";
    }
    function trCmd(c) { try { if (tr && tr.f.contentWindow) tr.f.contentWindow.postMessage(JSON.stringify({ apltvCmd: c }), "*"); } catch (e) {} }
    function trStop() {
        clearInterval(trWatch); trWatch = null;
        if (!tr) return;
        var f = tr.f; tr = null;
        f.classList.remove("is-on"); picsEl.classList.remove("is-video"); soundBtn(false);
        setTimeout(function () { try { f.src = "about:blank"; } catch (e) {} if (f.parentNode) f.parentNode.removeChild(f); }, 700);
    }
    global.addEventListener("message", function (ev) {
        if (!tr || ev.source !== tr.f.contentWindow) return;
        var m; try { m = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data; } catch (e) { return; }
        if (!m || !m.apltvYt) return;
        if (m.error !== undefined) { TV.log("home: trailer error " + m.error); trStop(); rotate(); return; }
        if (m.q) TV.log("home: trailer playing in " + m.q);
        // muted, it may play (an older helper never says so before playing: it is never told to)
        if (m.muted === 1 && !tr.told) { tr.told = true; trCmd("play"); return; }
        if (m.state === 1 && tr.told && !tr.playing) {
            tr.playing = true;
            if (trSound) trCmd("unmute");
            // YouTube's own words over its first seconds (its title, its channel) are left out
            setTimeout(function () { if (tr && tr.playing && !tr.ending) { trFit(); tr.f.classList.add("is-on"); picsEl.classList.add("is-video"); soundBtn(true); } }, 2000);
            return;
        }
        // (08/12) gone before its last second: YouTube draws its own end over the last picture (a pause sign over the
        // words, seen on an iPhone held sideways); the title's picture comes back while it ends
        if (tr.playing && !tr.ending && m.d > 0 && m.t > 0 && m.d - m.t < 1.6) {
            tr.ending = true;
            tr.f.classList.remove("is-on"); picsEl.classList.remove("is-video"); soundBtn(false);
        }
        if (m.state === 0 && tr.playing) {
            trStop();
            if (visible && featured.length > 1) { heroIndex = (heroIndex + 1) % featured.length; drawHero(featured[heroIndex]); if (zone === -1 && heroNav) heroNav.refocus(); rotate(); }
        }
    });
    /* the button at the top: the sound on or off, kept for the next trailers */
    function soundBtn(on) {
        var b = headEl && headEl.querySelector(".home__sound");
        if (!b) return;
        b.classList.toggle("is-on", !!on);
        b.innerHTML = TV.icon(trSound ? "speaker" : "speakerOff", 40);
    }
    TV.homeSound = function () {
        if (!tr || !tr.playing) return;
        trSound = !trSound;
        trCmd(trSound ? "unmute" : "mute");
        soundBtn(true);
        TV.sound.tick();
    };
    /* (iPhone 08/12) The featured title's picture again (Home shown again, the focus back on the featured title): the
       playlist's own picture at once, else TMDB's. Before, a title whose playlist gives no picture (most M3U films) left
       the page black behind it when you came back to Home. */
    function heroPicture() {
        var fi = featured[heroIndex];
        if (!visible || !fi) return;
        if (fi.backdrop) heroBg(fi, fi.backdrop);
        TV.meta.lookup(fi).then(function (m) { var u = (m && m.backdrop) || fi.backdrop; if (u && visible && featured[heroIndex] === fi) heroBg(fi, u); });
    }
    function dropFeatured(item) {
        var i = featured.indexOf(item), next = null;
        if (i < 0) return;
        featured.splice(i, 1);
        while (!next && reserve.length) { next = reserve.shift(); if (TV.meta.bannerKnown(next) === false) next = null; }
        if (next) featured.push(next);
        else if (featured.length < 3 && TV.meta.bannerStrict()) { TV.log("banner: " + featured.length + " titles for all audiences, the usual rule instead"); TV.meta.bannerLoose(); vetAsked = {}; dirty = true; if (visible) redraw(); return; }
        // (2.4.2, #126) made again where you are (render() alone made the first 3 rows: from a row further down, the top)
        if (!featured.length) { dirty = true; if (visible) redraw(); return; }
        if (i < heroIndex) { heroIndex--; heroDots(); }
        else if (i === heroIndex) { if (heroIndex >= featured.length) heroIndex = 0; drawHero(featured[heroIndex]); }
        else heroDots();
        vet();
    }
    function heroDots() {
        var d = heroEl && heroEl.querySelector(".hero__dots");
        if (!d) return;
        d.innerHTML = "";
        featured.forEach(function (f, i) { d.appendChild(el("i", i === heroIndex ? "is-on" : "")); });
        heroSig = heroSigOf(featured[heroIndex]);
    }
    // the banner's titles looked at before their turn, one at a time
    function vet() {
        if (vetting || TV.SMALL || !visible || !TV.meta.bannerSafe) return;
        var x = featured.filter(function (f) { return TV.meta.bannerKnown(f) === undefined && !vetAsked[f.id]; })[0];
        if (!x) return;
        vetAsked[x.id] = 1;
        vetting = TV.calm(function () {
            function done(ok) { vetting = null; if (ok === false) dropFeatured(x); vet(); }
            TV.meta.bannerSafe(x).then(done, done);
        }, 350);
    }
    function kickerOf(item) {
        var s = item.kind === "series";
        if (why[item.id] === "trend") return s ? T("Trending Show") : T("Trending Movie");
        if (why[item.id] === "mine") return T("My List");
        if (why[item.id] === "picks") return T("Top Picks for You");
        if (why[item.id] === "pick") return T("Featured");
        return s ? T("New Series") : T("New Movie");
    }
    // (2.4, #126) what the banner shows: drawn again only when it changes (js/home.js render)
    var heroSig = "";
    function heroSigOf(item) { return item ? homeGen + "|" + stateOf(item) + "|" + featured.length + "|" + heroIndex + "|" + D.inMyList(item.id) : ""; }
    // (2.4.7) the banner's words come up when it turns to another title, not each time it is drawn (css/motion.css)
    var turnTimer = null, checkTimer = null;
    function turning() { heroEl.classList.add("is-turning"); clearTimeout(turnTimer); turnTimer = setTimeout(function () { heroEl.classList.remove("is-turning"); }, 900); }
    function drawHero(item) {
        heroEl.innerHTML = "";
        heroSig = heroSigOf(item);
        if (!item) return;
        // on LG, a title whose rating is not known yet: its words wait for it too (a second at most, js/meta.js)
        clearTimeout(checkTimer);
        heroEl.classList.toggle("is-checking", TV.meta.bannerStrict() && TV.meta.bannerKnown(item) === undefined);
        checkTimer = setTimeout(function () { heroEl.classList.remove("is-checking"); }, 5000);
        var kicker = el("div", "hero__kicker", esc(kickerOf(item)));
        var title = el("div", "hero__title", esc(item.title || item.name));
        var meta = el("div", "hero__meta", item.year ? "<span>" + item.year + "</span>" : "");
        var desc = el("div", "hero__desc", esc(item.plot || ""));
        var btns = el("div", "hero__btns");
        var r = D.resumeOf(item.id);
        var play = el("div", "btn btn--primary", TV.icon("play", 28) + esc(r && r.pos > D.BEGUN ? T("Resume") : (item.kind === "series" ? T("Episodes") : T("Play"))));
        var more = el("div", "btn", TV.icon("info", 28) + esc(T("More Info")));
        btns.appendChild(play); btns.appendChild(more);
        [kicker, title, meta, desc, btns].forEach(function (n) { heroEl.appendChild(n); });
        var dots = el("div", "hero__dots");
        featured.forEach(function (f, i) { dots.appendChild(el("i", i === heroIndex ? "is-on" : "")); });
        heroEl.appendChild(dots);
        // Left before Play and Right after More Info: the previous or next title, the rotation going on (#57)
        heroNav = new TV.Nav({ onSelect: function (i) { if (i === 0 && item.kind === "movie") TV.detail.play(item); else TV.detail.open(item); },
                               onEdge: function (dir) { if ((dir !== "left" && dir !== "right") || featured.length < 2) return false; heroStep(dir === "left" ? -1 : 1); return true; } });
        heroNav.setTiles([play, more], heroNav && zone === -1 ? 0 : 0);
        if (zone !== -1) heroNav.blur();
        heroBg(item, item.backdrop);
        trailerSoon(item);
        if (zone === -1) previewSoon();
        TV.meta.lookup(item).then(function (m) {
            if (!m || featured[heroIndex] !== item) return;
            if (m.logo) { var im = el("img", "hero__logo"); im.src = m.logo; im.onload = function () { if (title.parentNode) title.parentNode.replaceChild(im, title); }; }
            var bits = [];
            if (m.imdb) bits.push(TV.meta.imdbBadge(m.imdb));
            if (m.year || item.year) bits.push("<span>" + (m.year || item.year) + "</span>");
            if (m.genres.length) bits.push("<span>" + esc(m.genres.slice(0, 2).join(TV.comma)) + "</span>");
            if (m.runtime && item.kind === "movie") bits.push("<span>" + esc(TV.runtime(m.runtime)) + "</span>");
            if (m.seasons) bits.push("<span>" + esc(m.seasons > 1 ? T("{n} seasons", { n: m.seasons }) : T("1 season")) + "</span>");
            meta.innerHTML = bits.join("<span class='dot'></span>");
            TV.trimDots(meta);
            TV.meta.certs(item.kind === "series" ? "tv" : "movie", m.tmdbId).then(function (c) {
                var age = TV.meta.certBadge(c);
                if (age && featured[heroIndex] === item) { meta.innerHTML = [age].concat(bits).join("<span class='dot'></span>"); TV.trimDots(meta); }
            });
            if (m.overview) desc.textContent = m.overview;
            if (m.backdrop) heroBg(item, m.backdrop);
        });
    }
    function heroStep(d) {
        heroIndex = (heroIndex + d + featured.length) % featured.length; turning();
        TV.sound.tick();
        drawHero(featured[heroIndex]);
        heroNav.refocus();
        rotate();                                               // the next one 10 s after your choice, not sooner
    }
    function rotate() {
        clearInterval(heroTimer);
        heroTimer = setInterval(function () {
            // (iPhone 08/12) a phone held upright: by itself while the top is in sight (a finger has no focus), never over a trailer;
            // (2.1.4) never over a trailer held sideways either (it went to the next title every 10 s, the trailer cut)
            if (tr || (TV.preview && TV.preview.busy())) return;     // (2.4.2, #154) nor over a trailer preview (js/preview.js)
            if (upright() ? (!visible || !featured.length || TV.topNav() !== TV.shell.screen || !heroInSight())
                          : (!visible || zone !== -1 || !featured.length || TV.topNav() !== TV.shell.screen || TV.shell.focusOn() !== "view")) return;
            heroIndex = (heroIndex + 1) % featured.length; turning();
            drawHero(featured[heroIndex]);
            if (zone === -1) heroNav.refocus();
        }, 10000);
    }

    /* ---------- (2.0, #76) the streaming services: a big tile each, opening its page (js/person.js openPlatform) ----------
       The genres of the same name (meta.js: a series' network, a movie's service in your country) fill the page.
       OK held on a tile: move it, or hide it (Settings > Streaming Services brings them back). */
    var PLATFORMS = [
        { id: "netflix", name: "Netflix", bg: "#000", fg: "#e50914" },
        { id: "prime", name: "Prime Video", bg: "#0f171e", fg: "#1399ff" },
        { id: "disneyplus", name: "Disney+", bg: "linear-gradient(135deg,#091447,#1a3fb8)", fg: "#fff" },
        { id: "hbo", name: "HBO Max", bg: "linear-gradient(135deg,#130a4a,#4b1fc8)", fg: "#fff" },
        { id: "appletv", name: "Apple TV", bg: "linear-gradient(135deg,#1c1c1e,#3a3a3c)", fg: "#fff" },
        { id: "paramount", name: "Paramount+", bg: "linear-gradient(135deg,#002a8a,#0064ff)", fg: "#fff" },
        { id: "canal", name: "Canal+", bg: "#000", fg: "#fff" }
    ];
    /* (#159) The services your playlists have and APL TV did not list: found by the names of their categories ("|DE| JOYN",
       "HULU SERIES"), each a tile like the others with those categories in it, there while your playlists have them.
       Settings > Streaming Services hides one, or all of them. re: the category's name; mine: no list of TMDB's asked */
    var MORE = [
        ["hulu", "Hulu", /\bhulu\b/i, "#0b0c0f", "#1ce783"], ["peacock", "Peacock", /\bpeacock\b/i, "#000", "#fff"], ["crunchyroll", "Crunchyroll", /\bcrunchy ?roll\b/i, "#17181c", "#f47521"],
        ["discovery", "Discovery+", /\bdiscovery ?(\+|plus)/i, "linear-gradient(135deg,#0a1a6b,#2175d9)", "#fff"], ["starzplay", "STARZPLAY", /\bstarz ?play\b/i, "#001b2b", "#fff"], ["starz", "Starz", /\bstarz\b(?! ?play)/i, "#000", "#fff"],
        ["skyshowtime", "SkyShowtime", /\bsky ?show ?time\b/i, "linear-gradient(135deg,#1a0b2e,#5a2a9c)", "#fff"], ["showtime", "Showtime", /(^|[^y ]|[^y] )\bshowtime\b/i, "#3a0205", "#ff3b3b"], ["skygo", "Sky", /\bsky ?(go|store|cinema|atlantic|max|original)/i, "linear-gradient(135deg,#001e5a,#0a5cc8)", "#fff"],
        ["mgm", "MGM+", /\bmgm ?(\+|plus)/i, "#0d0d0d", "#d9b45b"], ["amcplus", "AMC+", /\bamc ?(\+|plus)/i, "#0c0c0c", "#fff"], ["britbox", "BritBox", /\bbrit ?box\b/i, "#0f2c4c", "#fff"], ["mubi", "MUBI", /\bmubi\b/i, "#001489", "#fff"],
        ["tf1plus", "TF1+", /\btf1 ?(\+|plus)/i, "linear-gradient(135deg,#0a1a8a,#d3122e)", "#fff"], ["francetv", "france.tv", /\bfrance ?\.? ?tv\b/i, "#14202e", "#fff"], ["ocs", "OCS", /\bocs\b/i, "#111", "#ff7900"],
        ["rtlplus", "RTL+", /\brtl ?(\+|plus|now)/i, "linear-gradient(135deg,#2a0f5a,#e4003a)", "#fff"], ["joyn", "Joyn", /\bjoyn\b/i, "#0f1a3c", "#fff"], ["wow", "WOW", /(^|[|: -])wow($|[|: -])/i, "#12002f", "#ff3ea5"], ["magenta", "MagentaTV", /\bmagenta ?(tv|sport)?\b/i, "#2b0017", "#e20074"],
        ["movistar", "Movistar Plus+", /\bmovistar\b/i, "#001a33", "#5bc5f2"], ["atres", "atresplayer", /\batres ?player\b/i, "#16110d", "#ff6a1a"], ["filmin", "Filmin", /\bfilmin\b/i, "#00211d", "#00e0b0"], ["rtveplay", "RTVE Play", /\brtve\b/i, "#1c0f00", "#ff9100"],
        ["raiplay", "RaiPlay", /\brai ?play\b/i, "#0b1330", "#fff"], ["infinity", "Mediaset Infinity", /\b(mediaset|infinity)\b/i, "#0a0f2b", "#fff"], ["nowtv", "NOW", /\bnow ?tv\b/i, "#00140f", "#00e5a8"], ["timvision", "TIMVISION", /\btim ?vision\b/i, "#00184a", "#fff"],
        ["viaplay", "Viaplay", /\bviaplay\b/i, "#16121c", "#ff3d5a"], ["videoland", "Videoland", /\bvideoland\b/i, "#1b0a0a", "#ff3b30"], ["streamz", "Streamz", /\bstreamz\b/i, "#13072e", "#fff"], ["ziggo", "Ziggo Go", /\bziggo ?go\b/i, "#2b1300", "#f48c00"],
        ["globoplay", "Globoplay", /\bglobo ?play\b/i, "linear-gradient(135deg,#260a3c,#fb0234)", "#fff"], ["telecine", "Telecine", /\btelecine\b/i, "#1a0006", "#ff2d55"], ["vix", "ViX", /(^|[^a-z])vix([^a-z]|$)/i, "#1c0b00", "#ff5a1f"], ["claro", "Claro video", /\bclaro ?(video|tv)\b/i, "#2a0402", "#ff3b2f"], ["starplus", "Star+", /\bstar ?\+/i, "linear-gradient(135deg,#2a0a2f,#c8102e)", "#fff"],
        ["exxen", "Exxen", /\bexxen\b/i, "#191400", "#ffd200"], ["gain", "GAİN", /(^|[^a-z])ga[iİ]n($|[^a-z])/i, "#17001c", "#ff4fd8"], ["blutv", "BluTV", /\bblu ?tv\b/i, "#001830", "#29b6f6"], ["tabii", "tabii", /\btabii\b/i, "#02251b", "#22e3a0"], ["todtv", "TOD", /(^|[|: -])tod($|[|: -])/i, "#120024", "#fff"], ["puhu", "puhutv", /\bpuhu ?(tv)?\b/i, "#1a1200", "#ffc107"],
        ["shahid", "Shahid", /\bshahid\b|شاهد/i, "#031a22", "#1fd6c1"], ["osn", "OSN+", /\bosn\b/i, "#0b0b14", "#fff"], ["watchit", "WATCH IT", /\bwatch ?it\b/i, "#1b0508", "#ff3347"],
        ["hotstar", "JioHotstar", /\bhot ?star\b/i, "linear-gradient(135deg,#0c0f3c,#7a1fa2)", "#fff"], ["sonyliv", "SonyLIV", /\bsony ?liv\b/i, "#12131a", "#fff"], ["zee5", "ZEE5", /\bzee ?5\b/i, "#1a0b2e", "#c86bff"], ["jiocinema", "JioCinema", /\bjio ?cinema\b/i, "#1c0410", "#ff2d7a"], ["aha", "aha", /(^|[|: -])aha($|[|: -])/i, "#1c0b00", "#ff6b1a"],
        ["viki", "Viki", /\bviki\b/i, "#07172b", "#1fb6ff"], ["viu", "Viu", /(^|[^a-z])viu([^a-z]|$)/i, "#1a1400", "#ffc400"], ["iqiyi", "iQIYI", /\biqiyi\b/i, "#02200d", "#1fd15f"], ["wetv", "WeTV", /\bwe ?tv\b/i, "#1c0d00", "#ff7a1a"],
        ["stan", "Stan", /(^|[|: -])stan($|[|: -])/i, "#001a3d", "#2f9bff"], ["binge", "BINGE", /\bbinge\b/i, "#1a0024", "#ff4fb0"], ["crave", "Crave", /\bcrave\b/i, "#00202b", "#1ec8ff"], ["rakuten", "Rakuten TV", /\brakuten\b(?! ?viki)/i, "#1c0003", "#ff2b3c"], ["pluto", "Pluto TV", /\bpluto ?tv\b/i, "#12121c", "#ffe600"], ["tubi", "Tubi", /\btubi\b/i, "#19003a", "#fcf000"],
        ["lionsgate", "Lionsgate+", /\blionsgate\b/i, "#101010", "#fff"], ["allblk", "ALLBLK", /\ball ?blk\b/i, "#0e0e0e", "#ffb52e"], ["megogo", "MEGOGO", /\bmegogo\b/i, "#04181f", "#1fd6ff"], ["kinopoisk", "Kinopoisk", /\bkino ?poisk\b|кинопоиск/i, "#140a00", "#ff6a1a"], ["okko", "Okko", /\bokko\b/i, "#0e0626", "#a46bff"], ["player", "Player.pl", /\bplayer ?\.? ?pl\b/i, "#1a0b00", "#ff8a1f"], ["polsatbox", "Polsat Box Go", /\bpolsat ?box\b/i, "#1b1500", "#ffcc00"]
    ].map(function (m) { return { id: m[0], name: m[1], re: m[2], bg: m[3], fg: m[4], mine: true }; });
    var moreMemo = { cat: null, sig: "", list: [] };
    function platformsMore() {
        var cat = D.catalog(), sig;
        if (!cat || TV.pref("platformMore") === false) return [];
        sig = [cat.movies.cats.length, cat.series.cats.length, JSON.stringify(TV.pref("hiddenCats") || {}).length, (TV.pref("hiddenGroups") || []).length, !!TV.pref("showAdult")].join("|");
        if (moreMemo.cat === cat && moreMemo.sig === sig) return moreMemo.list;
        var n = {};
        ["movies", "series"].forEach(function (k) { cat[k].cats.forEach(function (c) {
            if (!c.name || c.off || c.adult || !c.count) return;
            MORE.forEach(function (p) { if (p.re.test(c.name)) n[p.id] = (n[p.id] || 0) + c.count; });
        }); });
        // the ones with the most titles first; a handful of titles is a category's name that only looks like it
        var list = MORE.filter(function (p) { return n[p.id] >= 5; }).sort(function (a, b) { return n[b.id] - n[a.id]; });
        moreMemo = { cat: cat, sig: sig, list: list };
        return list;
    }
    function platformsAll() {
        var order = TV.pref("platformOrder"), list = PLATFORMS.concat(platformsMore());
        if (Array.isArray(order)) list.sort(function (a, b) { var ia = order.indexOf(a.id), ib = order.indexOf(b.id); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); });
        return list;
    }
    function platformsShown() { var off = TV.pref("platformOff") || {}; return platformsAll().filter(function (p) { return !off[p.id]; }); }
    function platformCard(p) {
        var c = el("div", "card card--wide card--platform"), art = el("div", "card__art");
        art.style.background = p.bg;
        // (2.3) the service's own logo (js/platforms.js), its name in letters where there is none
        var logo = TV.PLATFORM_ART && TV.PLATFORM_ART[p.id];
        if (logo) { art.style.backgroundImage = "url(" + logo + ")"; art.className += " card__art--logo"; art.setAttribute("aria-label", p.name); }
        else {
            var name = el("div", "card__pname", esc(p.name));
            name.style.color = p.fg;
            art.appendChild(name);
        }
        c.appendChild(art);
        c._item = p;
        c._art = function () {};
        return c;
    }
    function platformMenu(p) {
        var all = platformsAll(), i = all.indexOf(p);
        function order(l) { TV.setPref("platformOrder", l.map(function (x) { return x.id; })); view.invalidate(true); }
        TV.menu(p.name, [
            i > 0 ? { label: T("Move Left"), run: function () { var l = platformsAll(); l.splice(i - 1, 0, l.splice(i, 1)[0]); order(l); } } : null,
            i < all.length - 1 ? { label: T("Move Right"), run: function () { var l = platformsAll(); l.splice(i + 1, 0, l.splice(i, 1)[0]); order(l); } } : null,
            { label: T("Hide This Service"), icon: "eyeOff", run: function () { var off = TV.pref("platformOff") || {}, o = {}, k; for (k in off) o[k] = off[k]; o[p.id] = 1; TV.setPref("platformOff", o); view.invalidate(true); } }
        ].filter(Boolean));
    }

    /* ---------- rows ---------- */
    var rowQueue = [], rowTimer = null;
    /* (2.0, #65) Home as you arrange it (Settings > Home): each row has an id; hidden ones are not made, renamed ones
       take your name, and buildRows() makes them in your order (the rows that come later, genres and collections
       found in the background, go after the others) */
    function homePrefs() { var p = TV.pref("homeRows"); return p && typeof p === "object" ? p : {}; }
    // (2.5, #147) a streaming service's row ("svc:netflix:movies") only once you turned it on (homeRows.shown)
    function rowHidden(rid) { var h = homePrefs().hidden || {}; return !!rid && (!!h[rid] || (/^(movies|series)/.test(rid) && !!h.genres) || (/^live:/.test(rid) && !!h.live) || (/^svc:/.test(rid) && !(homePrefs().shown || {})[rid])); }
    function rowName(rid, title) { var n = homePrefs().names || {}; return rid && n[rid] ? n[rid] : title; }
    /* (2.5, #147) a genre row that is a service's ("x:netflix" series): left out while that service's own row of the same
       kind is on (Netflix Series), the same titles twice otherwise; kept for the other services */
    function svcTwin(g) {
        var m = /^x:([a-z0-9]+)$/.exec(String(g.id));
        return !!m && !!TV.catalog && !rowHidden("svc:" + m[1] + ":" + g.kind) && platformsAll().some(function (p) { return p.id === m[1]; });
    }
    function collections() { var l = TV.pref("collections"); return Array.isArray(l) ? l.filter(function (c) { return c && c.id && c.kind; }) : []; }
    /* (Reddit, kyle1up) Your Plex servers' collections (js/media.js plexCollections), after yours: open only, the server
       keeps them (no cover to choose, no move, no delete, nothing added from APL TV) */
    function serverCollections() {
        var out = [];
        D.sources().forEach(function (s) {
            if (!s || s.type !== "plex" || s.off || !D.forProfile(s)) return;
            var l = TV.load("plexColl:" + s.id, []);
            (Array.isArray(l) ? l : []).forEach(function (c) {
                if (c && c.rk && c.name && Array.isArray(c.picks)) out.push({ id: "px:" + s.id + ":" + c.rk, name: c.name, kind: "server", server: true, picks: c.picks, cover: null });
            });
        });
        return out;
    }
    /* (2.0, n°5) A collection's titles: the ones you added yourself first (a title's menu, Add to a Collection), then the
       ones its choices find (a collection of yours only: none) */
    function collectionItems(c, all) {
        var seen = {}, out = [];
        (c.picks || []).forEach(function (p) { var it = D.fromRef(p); if (it && !seen[it.id] && !D.isHidden(it)) { seen[it.id] = 1; out.push(it); } });
        if (!c.server && !c.manual && c.kind !== "mixed" && TV.meta.enabled()) {
            var items = D.itemsIn(c.kind, "g:u:" + c.id);
            if (c.sort === "added") items = items.slice().sort(function (a, b) { return (b.added || 0) - (a.added || 0); });
            items.forEach(function (it) { if (!seen[it.id]) { seen[it.id] = 1; out.push(it); } });
        }
        return all ? out : out.slice(0, 30);
    }
    /* Its cover: the title you chose (its TMDB backdrop), else the first four covers side by side */
    function collectionCard(c) {
        var card = el("div", "card card--wide card--coll"), art = el("div", "card__art"), items = collectionItems(c, true);
        var mosaic = el("div", "coll__mosaic");
        items.slice(0, 4).forEach(function () { mosaic.appendChild(el("i")); });
        art.appendChild(mosaic);
        art.appendChild(el("div", "coll__shade"));
        art.appendChild(el("div", "coll__name", "<b>" + esc(c.name) + "</b><span>" + esc(items.length === 1 ? T("1 title") : T("{n} titles", { n: items.length })) + "</span>"));
        card.appendChild(art);
        card._item = c;
        card._art = function () {
            var tiles = mosaic.children;
            // the provider's cover, else TMDB's (a missing or broken one, like the cards)
            items.slice(0, 4).forEach(function (it, i) {
                function show(u) { tiles[i].style.backgroundImage = "url('" + u + "')"; }
                function tmdb() { if (TV.meta.enabled()) TV.meta.want(it, function (m) { if (m && m.poster) show(TV.sized(m.poster, "w342")); }); }
                var u = TV.sized(TV.meta.cover(it), "w342");
                if (!u) { tmdb(); return; }
                var im = new Image();
                im.onload = function () { if (im.naturalWidth < 60 || im.naturalHeight < 60) tmdb(); else show(u); };
                im.onerror = tmdb;
                im.src = u;
            });
            var cov = c.cover && D.fromRef(c.cover);
            if (cov && TV.meta.enabled()) TV.meta.lookup(cov).then(function (m) {
                if (!m || !m.backdrop) return;
                var im = new Image();
                im.onload = function () { mosaic.style.backgroundImage = "url('" + TV.sized(m.backdrop, "w780") + "')"; mosaic.classList.add("is-cover"); };
                im.src = TV.sized(m.backdrop, "w780");
            });
        };
        return card;
    }
    function collectionMenu(c) {
        if (c.server) { TV.menu(c.name, [{ label: T("Open"), icon: "grid", run: function () { TV.person.openCollection(c); } }]); return; }
        var all = collections(), i = -1;
        all.forEach(function (x, j) { if (x.id === c.id) i = j; });
        function order(l) { TV.setPref("collections", l); view.invalidate(true); }
        TV.menu(c.name, [
            { label: T("Open"), icon: "grid", run: function () { TV.person.openCollection(c); } },
            { label: T("Choose the Cover"), icon: "film", run: function () { coverMenu(c); } },
            i > 0 ? { label: T("Move Left"), run: function () { var l = collections(); l.splice(i - 1, 0, l.splice(i, 1)[0]); order(l); } } : null,
            i < all.length - 1 ? { label: T("Move Right"), run: function () { var l = collections(); l.splice(i + 1, 0, l.splice(i, 1)[0]); order(l); } } : null,
            { label: T("Delete the Collection"), icon: "trash", danger: true, run: function () { removeCollection(c); } }
        ].filter(Boolean));
    }
    function saveCollection(c) {
        var l = TV.pref("collections"), out = [], found = false;
        (Array.isArray(l) ? l : []).forEach(function (x) { if (x && x.id === c.id) { out.push(c); found = true; } else if (x) out.push(x); });
        if (!found) out.push(c);
        TV.setPref("collections", out);
        view.invalidate(true);
    }
    function removeCollection(c) {
        TV.alert({ title: T("Delete “{name}”?", { name: c.name }), message: T("Only the row goes: your playlists don't change."), buttons: [{ label: T("Cancel") },
            { label: T("Delete"), danger: true, run: function () {
                var l = TV.pref("collections");
                TV.setPref("collections", (Array.isArray(l) ? l : []).filter(function (x) { return x && x.id !== c.id; }));
                view.invalidate(true);
                TV.toast(T("“{name}” deleted", { name: c.name }));
            } }] });
    }
    function coverMenu(c, after) {
        var items = collectionItems(c, true).slice(0, 20), cur = c.cover && D.fromRef(c.cover);
        TV.menu(T("Choose the Cover"), [{ label: T("The First Four Covers"), check: !cur, focus: !cur, run: function () { c = Object.assign({}, c, { cover: null }); saveCollection(c); if (after) after(c); } }].concat(items.map(function (it) {
            return { label: (it.title || it.name) + (it.year ? "  ·  " + it.year : ""), check: cur === it, focus: cur === it, run: function () { c = Object.assign({}, c, { cover: D.titleRef(it) }); saveCollection(c); if (after) after(c); } };
        })));
    }
    /* A title's menu (js/ui.js TV.titleMenu): in or out of a collection, or a new one made with it */
    function addMenu(it, done) {
        var ref = D.titleRef(it), kind = ref.kind, name = it.title || it.name;
        function has(c) { return (c.picks || []).some(function (p) { var x = D.fromRef(p); return x && x.id === it.id; }); }
        var list = collections().filter(function (c) { return c.manual || c.kind === "mixed" || c.kind === kind; });
        TV.menu(T("Add to a Collection"), list.map(function (c) {
            var on = has(c);
            return { label: c.name, check: on, run: function () {
                var picks = (c.picks || []).filter(function (p) { var x = D.fromRef(p); return !(x && x.id === it.id); });
                if (!on) picks.unshift(ref);
                saveCollection(Object.assign({}, c, { picks: picks }));
                TV.toast(on ? T("“{name}” removed from “{list}”", { name: name, list: c.name }) : T("“{name}” added to “{list}”", { name: name, list: c.name }));
                if (done) done();
            } };
        }).concat([{ label: T("New Collection"), icon: "plus", run: function () {
            TV.prompt({ title: T("Name of the Collection"), value: "", placeholder: T("Movie Night"), onDone: function (v) {
                var n = String(v || "").trim().slice(0, 60);
                if (!n) return;
                saveCollection({ id: Date.now().toString(36), name: n, kind: "mixed", manual: true, picks: [ref], cover: null });
                TV.toast(T("“{name}” is on Home", { name: n }));
                if (done) done();
            } });
        } }]));
    }
    var plan = null;                              // the rows of buildRows(), made at its end in your order
    var KEEPS_WATCHED = { "continue": 1, watched: 1, mylist: 1, recordings: 1, kidschosen: 1, episodes: 1, trakthist: 1 };
    function hideWatched(x, rid) {
        if (!x || KEEPS_WATCHED[rid] || (x.kind !== "movie" && x.kind !== "series")) return false;
        return !!TV.pref((x.kind === "movie" ? "movies" : "series") + "HideWatched") && D.watched(x);
    }
    function addRow(title, items, kind, opts) {
        var rid = opts && opts.rid || opts && opts.genreKey;
        if (rowHidden(rid)) return;
        title = rowName(rid, title);
        if (plan) { plan.push([title, items, kind, opts]); return; }
        // (2.0) a kids profile: whatever a row was made from, nothing it may not see
        if (TV.profiles.isKid() && kind !== "channel") items = items.filter(function (x) { return !D.isHidden(x.item || x); });
        /* (2.4, Reddit 12/12: "you turn off the watched ones and they keep showing") Hide Watched of Movies or Series (their
           Sort menu) leaves them out of Home's rows too; never from what you watch now or chose to keep */
        if (kind !== "channel") items = items.filter(function (x) { return !hideWatched(x.item || x, rid); });
        if (!items.length) return;
        /* (2.4, #126) the rows up to the one you are on are made at once when Home is drawn again (keepKey); the rows
           after a waiting one wait too, so that they keep their order */
        // (2.4.2) keepKey: the keys of those rows (yours, and on a phone the last one in sight), all made before any waits
        if (keepKey && !rowQueue.length) { makeRow(title, items, kind, opts); var kk = rowKey(title, kind, opts); if (keepKey[kk]) { delete keepKey[kk]; if (!Object.keys(keepKey).length) keepKey = null; } return; }
        if ((strips.length >= 3 || rowQueue.length) && !(opts && opts.now)) {             // below the fold: a moment later
            rowQueue.push([title, items, kind, opts]);
            if (!rowTimer) rowTimer = setTimeout(nextRow, 30);
            return;
        }
        makeRow(title, items, kind, opts);
    }
    /* (2.4, #126 #84) Home drawn again (a row that came late, a cover's details, Continue Watching, a sync…) never moves
       you. Each row has a key (its id, else its kind and title) and a signature (its titles and what its cards show):
       a row whose signature did not change is kept as it is, its cards, their pictures and the place it was scrolled to;
       the focus stays on the row and the title you are on, wherever that row now is. Before, Home was made again from
       the top with its first 3 rows only (the others a moment later) and the focus went to the third row: "when I go
       down, it goes up again by itself". */
    var oldRows = null, keepKey = null, homeGen = 0, uniAsked = false;
    function rowKey(title, kind, opts) { return (opts && (opts.rid || opts.genreKey)) || kind + ":" + title; }
    function stateOf(x) {
        if (!x) return "";
        if (x.u && x.list) return x.u.id + ":" + x.list.map(function (t) { return t.item.id; }).join("+");      // (2.4) a universe
        if (x.item && x.resume) { var q = x.resume; return x.item.id + "@" + Math.round((q.pos || 0) / 30) + (q.upNext ? "n" : "") + (q.epLabel || ""); }
        if (x.id === undefined) return String(x.name || "");
        if (x.kind !== "movie" && x.kind !== "series") return String(x.id);
        var r = D.resumeOf(x.id);
        var st = x.kind === "series" && D.seriesState ? D.seriesState(x) : null;
        return x.id + (st ? "#" + st.st + st.n + "/" + st.of + (st.ended ? "e" : "") : "") + (r ? "@" + Math.round((r.pos || 0) / 60) + (r.done ? "d" : "") + (r.epLabel || "") : "") + (D.watched(x) ? "w" : "");
    }
    function rowSig(title, items, kind) { return homeGen + "|" + kind + (TV.pref("cardShape") === "landscape" ? "L" : "") + "|" + title + "|" + items.map(stateOf).join(","); }
    function nextRow() {
        rowTimer = null;
        var r = rowQueue.shift();
        if (!r) return;
        makeRow(r[0], r[1], r[2], r[3]);
        if (rowQueue.length) rowTimer = setTimeout(nextRow, 30);
        else oldRows = null;                         // (2.4) the rows that went are let go
    }
    function historyCard(it, land) {
        var c = el("div", "card card--" + (land ? "wide" : "poster") + " card--nav", "<div class='card__art'>" + TV.icon("clock", 84) + (land ? "<span>" + esc(it.name) + "</span></div>" : "</div><div class='card__cap'>" + esc(it.name) + "</div>"));
        c._item = it;
        return c;
    }
    function makeRow(title, items, kind, opts) {
        opts = opts || {};
        // (2.4, #126) the same row as before: kept as it is (see oldRows)
        var key = rowKey(title, kind, opts), sig = rowSig(title, items, kind) + (opts.height || ""), old = oldRows && oldRows[key];
        if (old && old.sig === sig) {
            delete oldRows[key];
            old.opts = opts;
            strips.push(old);
            rowsEl.appendChild(old.root);
            return;
        }
        // (2.0) js/look.js: the rows of movies and series in wide pictures (the rows that draw their own covers keep them)
        var land = kind === "poster" && !opts.make && TV.card.land();
        var rowH = opts.height ? opts.height : kind === "poster" && !land ? 440 : kind === "channel" ? 290 : kind === "platform" ? 256 : kind === "ytchannel" ? 250 : kind === "podcast" ? 236 : 300;
        var s = new TV.Strip({
            // (08/12) the streaming services' tiles have no caption under them: no room kept for one
            title: title, sub: opts.sub, items: items, kind: kind, height: rowH,
            make: opts.make || function (it) { return kind === "channel" ? TV.card.channel(it) : it.kind === "history" ? historyCard(it, land) : TV.card.title(it); },
            onFocus: function (i, it) { focusItem(it, kind); }
        });
        s.kindOf = kind; s.opts = opts; s.rowKey = key; s.sig = sig;
        /* (2.4.2, #126) its size until it is first drawn (out of sight, css/tv.css content-visibility): its own, not the
           506 px of a poster row. A new Continue Watching row above yours counted 140 px too tall, and once drawn your
           row was 140 px higher than its place */
        if (titleH) s.root.style.setProperty("contain-intrinsic-size", "auto " + (titleH + rowH) + "px");
        // (2.5, #147) a service's row: its wordmark, as tall as the title's capitals, then "Movies" (unless you renamed it)
        if (opts.logo && TV.catalog) {
            var tt = s.root.querySelector(".row__title"), sp = tt && tt.firstChild, lg = el("i", "row__brand");
            if (sp) { TV.catalog.markInto(lg, opts.logo); tt.insertBefore(lg, sp); if (opts.short && title === opts.full) sp.textContent = opts.short; }
        }
        strips.push(s);
        rowsEl.appendChild(s.root);
    }
    var bgSoon = TV.debounce(function (it) {
        // (3.0) a card is opening (js/opencard.js): the page's picture just after, never the two movements at once
        if (TV.openCard && TV.openCard.moving()) setTimeout(function () { if (rowTitle() === it) bgOf(it); }, 420); else bgOf(it);
    }, 800);
    function bgOf(it) {
        if (!visible || !it || upright()) return;              // (iPhone) upright, the page's backdrop stays plain
        if (it.kind === "movie" || it.kind === "series") {
            if (it.backdrop) TV.bg(it.backdrop);
            TV.meta.lookup(it).then(function (m) { if (m && m.backdrop && visible && rowTitle() === it) TV.bg(m.backdrop); });
        }
    }
    function rowTitle() { var it = zone >= 0 && strips[zone] ? strips[zone].current() : null; return it ? it.item || it : null; }
    /* (2.6) Back from a title opened from a row: the picture of the title you are on, at once (the page went to its plain
       background, and the picture came back more than a second later) */
    function rowPicture() {
        var it = upright() ? null : rowTitle(), known = false;
        if (!it || (it.kind !== "movie" && it.kind !== "series")) { TV.bg(""); return; }
        TV.meta.lookup(it).then(function (m) { known = true; if (visible && rowTitle() === it) TV.bg((m && m.backdrop) || it.backdrop || "", "", true); });
        setTimeout(function () { if (!known && visible && rowTitle() === it) TV.bg(it.backdrop || ""); }, 150);
    }
    function focusItem(it, kind) {
        readySoon();
        if (kind === "channel" || kind === "platform" || kind === "ytchannel" || kind === "podcast") return;
        if (kind === "universe") { var u0 = it.list && it.list[0]; if (u0) bgSoon(u0.item); return; }      // (2.4) js/universes.js
        if (kind === "collection") { var c0 = it.cover && D.fromRef(it.cover) || collectionItems(it)[0]; if (c0) bgSoon(c0); return; }
        bgSoon(it.item || it);
        previewSoon();
    }
    /* (2.4.2, #154) js/preview.js: the title you stay on plays its trailer in the backdrop (a movie or a series: the banner's,
       a row's, Continue Watching's); any move stops it */
    function previewNow() {
        if (!visible || upright() || TV.shell.focusOn() !== "view" || TV.topNav() !== TV.shell.screen) return null;
        if (zone === -1) return featured[heroIndex] || null;
        var s = strips[zone], it = s && s.current();
        return it && s.kindOf !== "channel" && s.kindOf !== "platform" ? it.item || it : null;
    }
    function previewSoon() {
        if (!TV.preview) return;
        var it = previewNow(), s = strips[zone], still = function () { return previewNow() === it; };
        // (3.0) js/opencard.js: a poster opens into a wide card, its trailer plays in it
        if (TV.openCard && TV.openCard.want("home", it, still, s && s.cards[s.index], s)) { TV.preview.leave("home"); return; }
        TV.preview.want("home", it, still);
    }

    /* (3.0) js/instant.js: what OK plays from here (a channel, a movie, Continue Watching) made ready once you stay on it */
    function readySoon() {
        if (!TV.instant || TV.PHONE) return;
        function now() { return visible && TV.shell.focusOn() === "view" && TV.topNav() === TV.shell.screen ? zone === -1 ? featured[heroIndex] : (strips[zone] && strips[zone].current()) : null; }
        var it = now(), ch = it && zone >= 0 && strips[zone].kindOf === "channel", of = it && (it.item || it), se = it && it.item && of.kind === "series";
        TV.instant.want("home", !it ? "" : ch ? it.id : se ? of.id + "|page" : of.kind === "movie" && (it.item || zone === -1) ? of.id : "", function () {
            return ch ? { url: D.streamUrl(it), item: it } : se ? { series: of } : { url: TV.detail.urlOf(D.ownCopy(of)), item: of, begun: !!it.item, home: true };
        }, function () { return now() === it; });
    }

    var titleH = 0;
    function buildRows() {
        // (2.4.2, #126) a row's title and the room under it, read on a row already drawn (makeRow)
        titleH = 0;
        for (var t = 0; t < strips.length && !titleH; t++) if (strips[t].clipEl && strips[t].root.parentNode === rowsEl) titleH = strips[t].clipEl.offsetTop;
        // (2.4, #126) the rows on screen, to be kept if they did not change (made again after a catalog change)
        oldRows = {};
        strips.forEach(function (s) { if (s.rowKey && s.sig) oldRows[s.rowKey] = s; });
        rowsEl.innerHTML = "";
        strips = []; rowQueue = []; clearTimeout(rowTimer); rowTimer = null;
        plan = [];
        try { buildPlan(); } finally {
            var made = plan, order = homePrefs().order || [];
            plan = null;
            made.forEach(function (r, i) { r[4] = i; });
            made.sort(function (a, b) {
                var ia = order.indexOf(a[3] && (a[3].rid || a[3].genreKey)), ib = order.indexOf(b[3] && (b[3].rid || b[3].genreKey));
                return (ia < 0 ? 1000 + a[4] : ia) - (ib < 0 ? 1000 + b[4] : ib);
            });
            made.forEach(function (r) { addRow(r[0], r[1], r[2], r[3]); });
            keepKey = null;
            if (!rowQueue.length) oldRows = null;
        }
    }
    /* (2.0) One series under two names in a playlist ("JoJo's Bizarre Adventure" and "STEEL BALL RUN JoJo's…"): only TMDB
       says they are one (data.js firstOfTitle), and at start-up it is not known yet. Once it is, for every card of the row,
       Home is drawn again if a card goes (M8, 06/12: the same episode twice in Continue Watching). */
    var cwChecked = "";
    function cwCheck(cw) {
        var ids = cw.map(function (x) { return x.item.id; }).join(",");
        if (ids === cwChecked || !TV.meta.enabled()) return;
        cwChecked = ids;
        Promise.all(cw.slice(0, 30).map(function (x) { return TV.meta.lookup(x.item).catch(function () {}); })).then(function () {
            var now = D.continueWatching().map(function (x) { return x.item.id; }).join(",");
            if (now !== ids && ids === cwChecked) view.invalidate();
        });
    }
    function buildPlan() {
        var cw = D.continueWatching();
        var cwTall = TV.pref("cwCards") === "poster";               // (2.4.7, Reddit) Settings > Display > Appearance
        addRow(T("Continue Watching"), cw, "wide", { rid: "continue", height: cwTall ? 440 : 0,
            make: cwTall ? TV.card.resumePoster : TV.card.resume
        });
        cwCheck(cw);
        // (3.0) js/year.js: your year, from December 15 to January 31, until you have seen it
        if (TV.year && !rowHidden("year")) addRow(T("Your Year"), TV.year.items(), "year", { rid: "year", make: TV.year.card });
        var favs = D.favChannels();
        if (favs.length) addRow(T("Favorite Channels"), favs.slice(0, 40), "channel", { sub: T("Live now"), rid: "channels" });
        else {
            var rec = D.recentChannels();
            if (rec.length) addRow(T("Recently Watched Channels"), rec.slice(0, 20), "channel", { rid: "channels", make: function (it) { return TV.card.channel(it, { shot: true }); } });

        }
        // (2.3) Tonight (js/tonight.js): what those channels show this evening, the films first
        if (TV.tonight && !rowHidden("tonight")) addRow(TV.tonight.title(), TV.tonight.items(), "tonight", { rid: "tonight", height: 290, make: TV.tonight.card });
        // (2.6) js/learn.js: the words to review today, only when there are some
        if (TV.learn && !rowHidden("words")) addRow(T("My Words"), TV.learn.due().slice(0, 20), "word", { rid: "words", height: 290, make: TV.learn.card });
        var ml = D.itemsIn("movies", "mylist").concat(D.itemsIn("series", "mylist"));
        addRow(T("My List"), ml, "poster", { rid: "mylist" });
        // (3.0, #209) the whole Watch History (Settings > Privacy) one press away, at the end of the row (not on a kids profile, whose Settings are closed)
        var rw = D.recentlyWatched().slice(0, 30);
        addRow(T("Recently Watched"), rw.length && !TV.profiles.isKid() ? rw.concat([{ id: "nav:history", kind: "history", name: T("Watch History") }]) : rw, "poster", { rid: "watched" });
        // (2.0, #80) your recordings, the newest first (on the drive plugged into this screen)
        if (TV.rec) addRow(T("Recordings"), TV.rec.shown().slice(0, 30), "recording", { rid: "recordings", make: function (r) {
            return TV.card.wide({ id: "rec:" + r.id, title: r.title, name: r.title, kind: "recording" }, { title: r.title, sub: TV.rec.label(r) });
        } });
        // (2.5) js/downloads.js: what is kept on this device, only when something is
        if (TV.downloads && TV.downloads.shown()) addRow(T("Downloads"), TV.downloads.homeItems(), "download", { rid: "downloads", height: 440, make: TV.downloads.card });
        // (2.0) a kids profile: TMDB's films and series for its age that your playlists have
        if (TV.profiles.isKid()) {
            var kg = "g:x:kids" + TV.profiles.kidAge();
            // (2.0, #82) the titles a grown-up chose for the kids profiles first
            if (D.kidsChosen) addRow(T("Chosen for You"), D.kidsChosen().slice(0, 40), "poster", { rid: "kidschosen" });
            addRow(T("For Kids"), D.itemsIn("movies", kg).slice(0, 30).concat(D.itemsIn("series", kg).slice(0, 20)), "poster", { rid: "kids" });
        }
        var ne = newEpisodesRow();
        if (ne) addRow(T("New Episodes in Your Series"), ne.items, "poster", { rid: "episodes", make: function (it) {
            var c = TV.card.poster(it), f = airInfo[it.id], art = c.querySelector(".card__art");
            if (f && art) { var old = art.querySelector(".card__seen"); if (old) art.removeChild(old); art.appendChild(el("div", "card__air" + (f.isNew ? " is-new" : ""), esc(airLabel(f)))); }
            return c;
        } });
        var lastSeen = D.recentlyWatched()[0], th = traktSeen()[0];
        // (2.3, #123) the last title Trakt says you watched, when it is newer than the last one watched here
        if (th && (!lastSeen || th.at > seenAt(lastSeen))) lastSeen = th.it;
        var bw = becauseRow("watched", lastSeen);
        if (bw) addRow(T("Because You Watched {title}", { title: bw.title }), bw.items, "poster", { rid: "because" });
        // (2.0) the title you liked last (a title's page, Rate), when it is not the one you watched last
        var lid = TV.likes.last(), cat = D.catalog(), liked = lid && cat && D.titleById(lid);
        var bl = liked && liked !== lastSeen ? becauseRow("liked", liked) : null;
        if (bl) addRow(T("Because You Liked {title}", { title: bl.title }), bl.items, "poster", { rid: "liked" });
        var pk = picksRow();
        if (pk) addRow(T("Top Picks for You"), pk.items, "poster", { sub: D.recentlyWatched().length || TV.likes.last() || !TV.profiles.isKid() ? T("From what you liked and watched") : "", rid: "picks" });
        var tk = traktRow();
        if (tk) addRow(T("Recommended by Trakt"), tk.items, "poster", { rid: "trakt" });
        var t10 = top10Row();
        // the big rank beside the cover, partly behind it (Netflix's Top 10): nothing written over the picture
        if (t10 && t10.items.length >= 3) addRow(T("Top 10 Today"), t10.items, "poster", { rid: "top10", make: function (it, i) {
            // the rank and the title on one line under the cover (they move together when the cover grows)
            var c = TV.card.poster(it), cap = c.querySelector(".card__cap"), sub = c.querySelector(".card__sub");
            c.classList.add("card--top");
            var line = el("div", "card__line"), txt = el("div", "card__linetxt");
            line.appendChild(el("b", "card__rank" + (i >= 9 ? " is-two" : ""), String(i + 1)));
            if (cap) txt.appendChild(cap);
            if (sub) txt.appendChild(sub);
            line.appendChild(txt);
            c.appendChild(line);
            return c;
        } });
        /* A device with little memory (core.js TV.SMALL): 2 catalogs, New Movies and New Shows, 20 covers each; no
           trending, top rated nor genre rows (each one is TMDB's list matched against the whole catalog, and its covers) */
        var small = TV.SMALL, N = small ? 20 : 30;
        if (!small) addRow(T("Trending Movies"), D.itemsIn("movies", "trend").slice(0, 30), "poster", { sub: T("This week"), rid: "trendmovies" });
        if (!small) addRow(T("Trending Series"), D.itemsIn("series", "trend").slice(0, 30), "poster", { sub: T("This week"), rid: "trendseries" });
        // (2.4, Reddit) in Light Mode too: logos only, nothing to load (js/platforms.js)
        if (TV.meta.enabled() && TV.pref("platformRow") !== false) addRow(T("Streaming Services"), platformsShown(), "platform", { make: platformCard, rid: "platforms" });
        // (2.4.3, #128) your YouTube channels (js/ytchannels.js), once you added one
        if (TV.ytChannels) { var yts = TV.ytChannels.mine(); if (yts.length) addRow(T("YouTube Channels"), yts, "ytchannel", { make: TV.ytChannels.card, rid: "youtube" }); }
        // (3.0) podcasts: begun, and the new episodes of the shows followed (js/podcastpages.js)
        if (TV.podcastPages) addRow(T("Podcasts"), TV.podcastPages.home(), "podcast", { make: TV.podcastPages.epCard, rid: "podcasts" });
        /* (2.5, #147) a row of a service's movies or of its series ("Netflix Movies"), each one you turned on (Settings >
           Streaming Services; none at first): the first titles of its catalog (js/catalog.js), drawn once they are found */
        if (TV.catalog && TV.meta.enabled()) platformsAll().forEach(function (p) {
            ["movies", "series"].forEach(function (k) {
                var rid = "svc:" + p.id + ":" + k, full = TV.catalog.rowName(p, k), l;
                if (rowHidden(rid)) return;
                if (!(l = TV.catalog.titles(p, k))) { TV.catalog.load(p, k).then(function (r) { if (r.length) view.invalidate(); }); return; }
                addRow(full, l.slice(0, N), "poster", { rid: rid, logo: p, full: full, short: k === "movies" ? T("Movies") : T("Series") });
            });
        });
        // (2.4) the universes your playlists have (2 titles or more), their titles in the story's order (js/universes.js)
        if (TV.universes) {
            var unis = TV.universes.available();
            if (unis.length) addRow(T("Universes"), unis, "universe", { make: TV.universes.card, rid: "universes", sub: T("In Story Order") });
            if (!TV.universes.fresh() && !uniAsked) { uniAsked = true; TV.universes.ready(function () { uniAsked = false; view.invalidate(); }); }
        }
        // (2.0, #65) your collections: their titles found in the background, then Home drawn again (addGenreRows)
        var cols = collections().filter(function (c) { return collectionItems(c).length || !c.manual; })
            .concat(serverCollections().filter(function (c) { return collectionItems(c).length; }));
        if (cols.length) addRow(T("Your Collections"), cols, "collection", { make: collectionCard, rid: "collections" });
        collections().forEach(function (c) { if (!c.manual && c.kind !== "mixed" && !TV.meta.enabled()) return; var it = collectionItems(c); if (it.length) addRow(c.name, it, "poster", { genreKey: "u:" + c.id }); });
        addRow(T("New Movies"), D.itemsIn("movies", "new").slice(0, N), "poster", { rid: "newmovies" });
        addRow(T("New Shows"), D.itemsIn("series", "new").slice(0, N), "poster", { rid: "newshows" });
        if (!small) addRow(T("Top Rated Movies"), D.itemsIn("movies", "top").slice(0, 30), "poster", { genreKey: "topmovies" });
        if (!small) addRow(T("Top Rated Series"), D.itemsIn("series", "top").slice(0, 30), "poster", { genreKey: "topseries" });
        var cat2 = D.catalog();
        if (cat2) {
            var liveCats = cat2.live.cats.filter(function (c) { return !c.adult && !c.off && c.count >= 3; }).slice(0, small ? 1 : favs.length ? 2 : 4);
            liveCats.forEach(function (c) { addRow(c.name, D.channelsIn(c.id).slice(0, 24), "channel", { sub: T("Live now"), rid: "live:" + c.id }); });
            // Genre rows (TMDB genres found in your catalog): loaded once, then Home is drawn again
            if (!small) genresOfToday().forEach(function (g) {
                if (svcTwin(g)) return;
                var items = D.itemsIn(g.kind, "g:" + g.id).slice(0, 30);
                if (items.length && genreNames[g.kind + g.id]) addRow(genreNames[g.kind + g.id], items, "poster", { sub: g.kind === "series" ? T("Series") : "", genreKey: g.kind + g.id });
            });
            if (!genresAsked && !small) {
                genresAsked = true;
                Promise.all([TV.meta.genres("movie"), TV.meta.genres("tv")]).then(function (r) {
                    r[0].forEach(function (g) { genreNames["movies" + g.id] = g.name; });
                    r[1].forEach(function (g) { genreNames["series" + g.id] = g.name; });
                    return Promise.all(HOME_GENRES.map(function (g) { return D.genreItems(g.kind, g.id, true); }));
                }).then(function () { addGenreRows(); });
            }
        }
    }

    function addGenreRows() {
        if (!rowsEl || !D.catalog()) return;
        var have = {};
        strips.forEach(function (s) { if (s.opts && s.opts.genreKey) have[s.opts.genreKey] = 1; });
        // the rows still waiting to be made (below the fold, a moment later) count too: they came twice
        rowQueue.forEach(function (r) { if (r[3] && r[3].genreKey) have[r[3].genreKey] = 1; });
        [["movies", T("Top Rated Movies")], ["series", T("Top Rated Series")]].forEach(function (t) {
            if (have["top" + t[0]]) return;
            var items = D.itemsIn(t[0], "top").slice(0, 30);
            if (items.length) addRow(t[1], items, "poster", { genreKey: "top" + t[0] });
        });
        HOME_GENRES.forEach(function (g) {
            var k = g.kind + g.id;
            if (have[k] || !genreNames[k] || svcTwin(g)) return;
            var items = D.itemsIn(g.kind, "g:" + g.id).slice(0, 30);
            if (items.length) addRow(genreNames[k], items, "poster", { sub: g.kind === "series" ? T("Series") : "", genreKey: k });
        });
        if (TV.meta.enabled()) collections().forEach(function (c) {
            if (have["u:" + c.id] || c.manual || c.kind === "mixed") return;
            var items = collectionItems(c);
            if (items.length) addRow(c.name, items, "poster", { genreKey: "u:" + c.id });
        });
        if (visible) paint();
    }
    function render() {
        dirty = false;
        var cat = D.catalog();
        if (!D.sources().length || !cat) { empty(); return; }
        page.innerHTML = ""; page.appendChild(picsEl); page.appendChild(headEl); page.appendChild(heroEl); page.appendChild(rowsEl);
        var had = featured.length, was = featured[heroIndex];
        featured = pickFeatured();
        if (featured.length && !had) zone = -1;
        // (2.4, #126) the title the banner showed stays the one shown, and is not drawn again when nothing changed
        var at = -1;
        if (was) for (var i = 0; i < featured.length; i++) if (featured[i].id === was.id) { at = i; break; }
        heroIndex = at >= 0 ? at : Math.min(heroIndex, Math.max(0, featured.length - 1));
        if (featured.length) { heroEl.style.display = ""; rowsEl.style.paddingTop = "0"; if (heroSigOf(featured[heroIndex]) !== heroSig || !heroNav) drawHero(featured[heroIndex]); }
        else { heroSig = ""; heroEl.style.display = "none"; rowsEl.style.paddingTop = "170px"; heroNav = null; showPic(""); }
        buildRows();
        vet();
        if (!featured.length && zone === -1) zone = 0;
        // (2.0) drawn again with the focus on the tabs (a playlist just added, a catalog refreshed): Home shows its top,
        // not the row you were on before (the featured card stayed hidden, the top of the screen empty)
        if (!(visible && TV.shell && TV.shell.focusOn() === "view")) zone = featured.length ? -1 : 0;
        rotate();
        paint();
    }

    function scrollTo() {
        var inRows = zone >= 0 && !!strips[zone];
        page.classList.toggle("is-rows", inRows && featured.length > 0);
        /* The top bar hides only while you are in the rows: with the focus on the tabs it stays (#37, #36: a Home with no
           featured title yet, a big catalog still loading, kept the rows' zone and hid the bar over the tabs) */
        // and with no featured title, the first row stays under the bar (the start lands there)
        document.body.classList.toggle("in-rows", inRows && visible && !!TV.shell && TV.shell.focusOn() === "view" && (featured.length > 0 || zone > 0));
        if (!inRows) { page.style.transform = "translateY(0)"; return; }
        var top = strips[zone].root.offsetTop;
        page.style.transform = "translateY(" + Math.min(0, -(top - (TV.PORTRAIT ? 120 : featured.length ? TV.rowTop() : 170))) + "px)";   // (iPhone) under the status bar
    }
    function paint(active) {
        if (active === undefined) active = TV.shell && TV.shell.focusOn() === "view" && visible;
        strips.forEach(function (s, i) { s.setActive(active && i === zone); });
        if (heroNav) { if (active && zone === -1) heroNav.refocus(); else heroNav.blur(); }
        scrollTo();
        previewSoon(); readySoon();
        if (active && zone === -1 && featured[heroIndex]) { var fi = featured[heroIndex]; TV.meta.lookup(fi).then(function (m) { if (m && m.backdrop) heroBg(fi, m.backdrop); }); }
    }

    function activate(it, kind) {
        if (!it) return;
        if (kind === "channel") { TV.live.play(it, strips[zone].items); return; }
        if (kind === "platform") { TV.person.openPlatform(it); return; }
        if (kind === "ytchannel") { TV.ytChannels.channel(it); return; }          // (2.4.3)
        if (kind === "podcast") { TV.podcastPages.open(it); return; }          // (3.0)
        if (kind === "universe") { TV.universes.open(it.u); return; }      // (2.4) a universe's page, in story order
        if (kind === "collection") { TV.person.openCollection(it); return; }
        if (kind === "recording") { TV.rec.play(it); return; }
        if (kind === "download") { TV.downloads.activate(it); return; }          // (2.5) js/downloads.js
        if (kind === "tonight") { TV.tonight.open(it); return; }          // (2.3) js/tonight.js
        if (kind === "word") { TV.learn.open(it); return; }               // (2.6) js/learn.js
        if (kind === "year") { TV.year.open(it.year); return; }           // (3.0) js/year.js
        if (it.kind === "history") { TV.views.settings.openPage("history"); TV.shell.go("settings"); TV.shell.toView(); return; }      // (3.0, #209)
        if (it.item) {                                // continue watching
            if (it.item.kind === "movie") TV.detail.play(it.item, it.resume.pos);
            else TV.detail.open(it.item, { resume: true });
            return;
        }
        TV.detail.open(it);
    }

    var view = {
        show: function () {
            if (!root) build();
            visible = true;
            // (2.4, #126) made again where you were (back from a title's page that changed something)
            if (!strips.length) render(); else if (dirty) redraw(); else { strips.forEach(function (s) { s.cards.forEach(function (c) { if (c._update) c._update(); }); }); paint(); }
            rowPicture();
            heroPicture();
            vet();
            if (!backTimer) backTimer = setTimeout(lookBack, 40000);                    // (2.4.7, #169)
            else if (backAt) lookBack();
            // what you watched on your Jellyfin or Emby server from another device: the rows are drawn again when it comes
            if (TV.media && TV.media.fresh) TV.media.fresh();
            // (2.1.1) and in your Stremio account's library (js/stremio.js libFresh)
            if (TV.stremio && TV.stremio.libFresh) TV.stremio.libFresh();
            // (2.4) and in your Nuvio account (js/nuvio.js)
            if (TV.nuvio && TV.nuvio.fresh) TV.nuvio.fresh();
        },
        hide: function () { visible = false; clearInterval(heroTimer); clearTimeout(trTimer); trStop(); if (TV.openCard) TV.openCard.leave("home"); if (TV.preview) TV.preview.leave("home"); TV.meta.clearQueue(); document.body.classList.remove("in-rows"); },
        enter: function () { paint(true); },
        pointAt: function (el) {
            // Setup buttons have no strip. Pick the touched tile even if Home lost focus on a tab change.
            if (heroNav && el && el.closest && el.closest(".empty")) {
                var i = heroNav.tiles.indexOf(el);
                if (i >= 0) { zone = -1; heroNav.focus(i); return true; }
            }
            return TV.pointStrips(strips, el, function (i) { if (zone !== i) { zone = i; paint(true); } });
        },
        /* (iPhone 08/12) back on the featured title: its picture too (Home left from a row by a tab, then come back to by
           a tab: show() asked for it while a row still had the focus, and the page stayed black behind the title) */
        blur: function () {
            zone = featured.length ? -1 : 0; paint(false);
            heroPicture();
        },
        key: function (code) {
            var K = TV.KEY;
            if (!D.sources().length || !D.catalog()) { if (code === K.UP) return false; return heroNav ? (heroNav.key(code), true) : false; }
            if (code === K.UP) {
                if (zone === -1 || (zone === 0 && !featured.length)) return false;
                zone--; TV.sound.tick(); paint(true); return true;
            }
            if (code === K.DOWN) {
                if (zone < strips.length - 1) { zone++; TV.sound.tick(); paint(true); } else TV.sound.edge();
                return true;
            }
            if (code === K.LEFT || code === K.RIGHT) {
                var d = code === K.LEFT ? -1 : 1;
                if (zone === -1) { if (heroNav) heroNav.move(d < 0 ? "left" : "right"); return true; }
                // a row that went while it was chosen (the rows changed after a refresh): back to one that is there
                if (!strips[zone]) { zone = strips.length ? Math.min(zone, strips.length - 1) : -1; paint(true); return true; }
                if (!strips[zone].move(d)) TV.sound.edge();
                return true;
            }
            return false;
        },
        ok: function () {
            if (!D.sources().length || !D.catalog()) { if (heroNav) heroNav.ok(); return; }
            if (zone === -1) { if (heroNav) heroNav.ok(); return; }
            var s = strips[zone];
            if (!s) { zone = strips.length ? Math.min(zone, strips.length - 1) : -1; paint(true); return; }
            activate(s.current(), s.kindOf);
        },
        canHold: function () { return zone >= 0 && strips[zone] && (strips[zone].kindOf === "channel" || strips[zone].kindOf === "podcast" || strips[zone].kindOf === "poster" || strips[zone].kindOf === "wide" || strips[zone].kindOf === "platform" || strips[zone].kindOf === "ytchannel" || strips[zone].kindOf === "recording" || strips[zone].kindOf === "collection"); },
        longOk: function () {
            var s = strips[zone], it = s && s.current();
            if (!it) return;
            if (s.kindOf === "platform") { platformMenu(it); return; }
            if (s.kindOf === "ytchannel") { TV.ytChannels.menu(it, function () { view.invalidate(true); }); return; }
            if (s.kindOf === "podcast") { TV.podcastPages.epMenu(it); return; }
            if (s.kindOf === "collection") { collectionMenu(it); return; }
            if (s.kindOf === "recording") { TV.rec.menu(it, function () { view.invalidate(true); }); return; }
            if (s.kindOf === "channel") {
                // (#206) one of Your Channels among the favorites: its own menu
                if (it.own && TV.own) { TV.own.menu(it, { after: function () { view.invalidate(true); }, back: function () { TV.live.play(it, s.items); } }); return; }
                var fav = D.isFav(it.id);
                TV.menu(it.name, [
                    { label: fav ? T("Remove from Favorites") : T("Add to Favorites"), icon: fav ? "starLine" : "star", run: function () { D.toggleFav(it.id); } }
                ].concat(TV.multiview.items(it)).concat([TV.channelHideItem(it)]));
            } else {
                if (it.kind === "history") { activate(it); return true; }
                TV.titleMenu(it.item || it, function () { view.invalidate(true); }, { continueRow: !!it.item, resume: it.resume });
            }
        },
        // (2.0) made again the next time Home shows, never under the person's eyes (a recording's list changed meanwhile)
        later: function () { dirty = true; },
        /* (2.4, #126 #84) now: a change you made yourself (a row moved, a service hidden); else once the remote has been
           still for a moment, so that Home never changes during a press */
        invalidate: function (now) {
            dirty = true;
            if (!visible) return;
            if (TV.topNav() === TV.shell.screen) {
                clearTimeout(redrawTimer); TV.uncalm(redrawJob);
                if (now === true || !strips.length) { redraw(); return; }
                // a finger or a mouse scrolling the page: once it is still too
                redrawJob = TV.calm(function () { if (dirty && visible) view.invalidate(Date.now() - ptrAt > 900 ? true : undefined); }, 900);
                return;
            }
            // Something is open over Home (the "Pick up where you left off?" question…): drawn again once it closes
            clearTimeout(redrawTimer);
            redrawTimer = setTimeout(function again() {
                if (!dirty || !visible) return;
                if (TV.topNav() === TV.shell.screen) view.invalidate(); else redrawTimer = setTimeout(again, 700);
            }, 700);
        }
    };
    var redrawTimer = null, redrawJob = null, ptrAt = 0;
    ["pointerdown", "wheel", "touchstart", "touchmove"].forEach(function (n) { global.addEventListener(n, function () { ptrAt = Date.now(); }, true); });
    /* (2.4, #126) Home made again where you are: the same row and the same title keep the focus (by the row's key and the
       title's id), the banner keeps its title; a row that went: the one now at its place */
    function redraw() {
        TV.uncalm(redrawJob);
        var s = zone >= 0 ? strips[zone] : null, cur = s && s.current();
        var keep = s ? { key: s.rowKey, id: cur && (cur.id !== undefined ? cur.id : cur.item && cur.item.id), index: s.index, zone: zone } : null;
        var y = TV.NATIVE && page ? page.scrollTop : 0;             // a phone: the page scrolls itself
        /* (2.4.2, #126) a phone: the first row in sight stays where it is on the screen, whatever came or went above it
           (the rows are made again from nothing: the browser's own scroll anchoring has nothing to hold, and Safari has
           none); every row down to the last one in sight is made at once for that */
        var anchor = y ? natAnchor() : null;
        keepKey = null;
        if (keep || anchor) { keepKey = {}; if (keep) keepKey[keep.key] = 1; if (anchor) keepKey[anchor.last] = 1; }
        /* (2.4.2, #126) and the page goes to its new place at once (still). A row that came or went above yours moved the
           page by its height; the page's slide (220 ms, css/tv2.css .home) played that move under your eyes: the rows
           above yours slid by, as if the page went up by itself, then came back (a TV of 2021, the remote still for a
           second between presses). Without the slide your row never leaves its place on the screen. */
        still(function () { remake(keep, anchor, y, s); });
    }
    function remake(keep, anchor, y, s) {
        render();
        keepKey = null;
        if (y && page.scrollTop !== y) page.scrollTop = y;
        if (anchor) natHold(anchor);
        /* (2.4.2, #126) back on your row even when render() put the focus on the banner (a banner that came while you
           were in the rows: the page went back to its top) */
        if (keep && (zone >= 0 || (visible && TV.shell && TV.shell.focusOn() === "view"))) {
            var at = -1;
            for (var i = 0; i < strips.length; i++) if (strips[i].rowKey === keep.key) { at = i; break; }
            zone = at >= 0 ? at : Math.min(keep.zone, strips.length - 1);
            var ns = strips[zone];
            if (ns && ns !== s) {
                var j = -1;
                if (keep.id !== undefined) for (var k = 0; k < ns.items.length; k++) { var x = ns.items[k]; if (x && (x.id === keep.id || (x.item && x.item.id === keep.id))) { j = k; break; } }
                ns.focus(j >= 0 ? j : Math.min(keep.index, ns.items.length - 1), true);
            }
        }
        paint();
    }
    function still(fn) {
        if (!page) { fn(); return; }
        page.style.transition = "none";
        try { fn(); } finally { void page.offsetHeight; page.style.transition = ""; }
    }
    // (2.4.2, #126) a phone: the first row in sight (its key, its place on the screen) and the last one in sight
    function natAnchor() {
        var top = page.getBoundingClientRect().top, h = global.innerHeight || 800, first = null, last = null;
        for (var i = 0; i < strips.length; i++) {
            var r = strips[i].root.getBoundingClientRect();
            if (r.bottom <= top + 1) continue;
            if (r.top >= h) break;
            if (!first) first = { key: strips[i].rowKey, y: r.top };
            last = strips[i].rowKey;
        }
        return first ? { key: first.key, y: first.y, last: last } : null;
    }
    function natHold(a) {
        for (var i = 0; i < strips.length; i++) if (strips[i].rowKey === a.key) {
            var d = strips[i].root.getBoundingClientRect().top - a.y;
            if (Math.abs(d) > 1) page.scrollTop += d;
            return;
        }
    }

    D.onChange(function (w) {
        if (w === "top" || w === "genre") { if (visible) addGenreRows(); else dirty = true; return; }
        if (w === "catalog" || w === "hidden") homeGen++;            // (2.4) the rows made again with the new titles
        view.invalidate();
    });
    TV.epg.onUpdate(function () { if (visible && !TV.osd.isOpen()) strips.forEach(function (s) { s.cards.forEach(function (c) { if (c._update) c._update(); }); }); });
    TV.views = TV.views || {};
    TV.views.home = view;
    TV.platforms = { all: platformsAll };          // Settings > Streaming Services
    TV.collections = { list: collections, items: collectionItems, addMenu: addMenu, coverMenu: coverMenu, save: saveCollection };   // (2.0, n°5)
    // Settings > Home: the rows Home can show, in your order (id, name), and a change to see at once
    TV.homeRows = {
        list: function () {
            var base = [["continue", T("Continue Watching")], ["channels", T("Favorite Channels")], ["tonight", T("Tonight")], ["mylist", T("My List")], ["watched", T("Recently Watched")], ["recordings", T("Recordings")],
                        ["episodes", T("New Episodes in Your Series")], ["because", T("Because You Watched…")], ["liked", T("Because You Liked…")],
                        ["picks", T("Top Picks for You")], ["trakt", T("Recommended by Trakt")], ["top10", T("Top 10 Today")], ["trendmovies", T("Trending Movies")], ["trendseries", T("Trending Series")],
                        ["platforms", T("Streaming Services")], ["universes", T("Universes")], ["collections", T("Your Collections")], ["newmovies", T("New Movies")], ["newshows", T("New Shows")], ["topmovies", T("Top Rated Movies")],
                        ["topseries", T("Top Rated Series")], ["live", T("Live Channels")], ["genres", T("Genres")]];
            if (!traktOn()) base = base.filter(function (r) { return r[0] !== "trakt"; });      // (2.3) only with Trakt linked
            if (TV.learn && TV.learn.count()) base.splice(3, 0, ["words", T("My Words")]);      // (2.6) once a word is kept
            if (TV.year && TV.year.offered()) base.splice(1, 0, ["year", T("Your Year")]);      // (3.0) in its season
            if (TV.downloads && TV.downloads.shown()) base.splice(6, 0, ["downloads", T("Downloads")]);     // (2.5) once something is downloaded
            if (TV.ytChannels && TV.ytChannels.mine().length) base.forEach(function (r, i) { if (r[0] === "platforms" && base[i + 1][0] !== "youtube") base.splice(i + 1, 0, ["youtube", T("YouTube Channels")]); });
            if (TV.podcastPages && TV.podcastPages.home().length) base.forEach(function (r, i) { if (r[0] === "universes" && base[i - 1][0] !== "podcasts") base.splice(i, 0, ["podcasts", T("Podcasts")]); });      // (3.0)
            // (2.4.9, #172) a kids profile arranges its own Home: its two rows too, and of the grown-ups' collections and of
            // the genres only those with something for it (their names said more than a child should read)
            var kid = TV.profiles.isKid();
            if (kid) base.forEach(function (r, i) { if (r[0] === "recordings" && base[i + 1][0] !== "kidschosen") base.splice(i + 1, 0, ["kidschosen", T("Chosen for You")], ["kids", T("For Kids")]); });
            if (TV.NO_HELPER) base = base.filter(function (r) { return r[0] !== "recordings"; });      // (2.5.9) nothing is recorded there
            collections().forEach(function (c) { if (!kid || collectionItems(c).length) base.splice(base.length - 2, 0, ["u:" + c.id, c.name]); });
            // (2.5, #147) the services' rows you turned on, after the Streaming Services row
            var shown = homePrefs().shown || {}, at = base.length;
            base.forEach(function (r, i) { if (r[0] === "platforms") at = i + 1; });
            if (TV.catalog) platformsAll().forEach(function (p) {
                ["movies", "series"].forEach(function (k) { var id = "svc:" + p.id + ":" + k; if (shown[id]) base.splice(at++, 0, [id, TV.catalog.rowName(p, k)]); });
            });
            // each genre row on its own too (Anime, Action…), after the switch for all of them
            HOME_GENRES.forEach(function (g) { var k = g.kind + g.id; if (genreNames[k] && !svcTwin(g) && (!kid || D.itemsIn(g.kind, "g:" + g.id).length)) base.push([k, genreNames[k] + (g.kind === "series" ? " · " + T("Series") : "")]); });
            var order = homePrefs().order || [];
            return base.map(function (r, i) { return { id: r[0], name: r[1], i: i }; })
                .sort(function (a, b) { var ia = order.indexOf(a.id), ib = order.indexOf(b.id); return (ia < 0 ? 1000 + a.i : ia) - (ib < 0 ? 1000 + b.i : ib); });
        },
        changed: function () { view.invalidate(); },
        later: function () { view.later(); }         // (2.3) js/tonight.js: made again the next time Home shows
    };
    // (iPhone 08/12) a phone turned: the rows laid out again for the page's new width (js/ui.js Strip)
    if (TV.turned) TV.turned(function () { if (root) { homeGen++; view.invalidate(); } });       // (2.4) no row kept: new widths
})(window);

/* ============================================================
   ownchannels.js (Supporter): YOUR OWN CHANNELS.
   Your movies and series become TV channels in a group "Your Channels" of Live TV and the Guide: you open one and something
   is already playing, at the minute where it "is" now; ▲ ▼ go to the next channel; the Guide shows what is on, what comes next
   and tonight.
   - A few channels are made by themselves from what you really have (a series you love, Comedy, 80s and 90s Movies, Family,
     Saturday Night Movie, a universe, Because You Watched). You make your own too (name, what goes in it), up to 20; each can
     be renamed, hidden or deleted. Only the definitions are kept (the pref ownChans, synced with the account as all prefs are).
   - (3.1, #200) Also: titles you choose, an actor or a director, a universe; ready themes (stand-up, reality, cooking, sports)
     and seasons (Christmas, Halloween…) that come and go by themselves. js/ownfind.js finds their titles, js/ownedit.js is the
     page where a channel is made and changed, and its menus.
   - (3.2, #200) A channel of documentaries: src "doc", tp { wild: 1, space: 2 (more often)… }.
   - The programme is WORKED OUT, never stored: from the channel, the day and a seed, the same for the same day on every screen
     that has the same playlists. A title is the n-th of a walk through the playlist's own lists (a "permutation" with a stride
     coprime to their size: no repeat, no list of 100,000 titles made or kept, a title found by its place). Starts are on
     5 minutes. A day is made when it is asked (today, tomorrow), a few hundred bytes a channel.
     (3.1) A definition with v: 2 (the ones made from now on, the themes and the seasons) has its day from 5 in the morning to
     5 the next (makeDay2): no movie stops at midnight, and a title added to its list moves the rest of the day very little.
     A definition without it keeps the programme it always had (makeDay), to the minute.
   - The channel looks like a live one to the rest of the app (the same fields, ch.own = true): js/epg.js asks list(ch) here,
     js/data.js channelsIn("own") gives the group, js/live.js plays it as a movie opened at the minute (begin, then the player's
     own start), js/osd.js gives it a menu of its own. Recording, timeshift, replay, backup channels and multiview never see it
     (no source, no address). One stream at a time, nothing opened ahead.
   - Between two titles: a black card with the next title's name for a few seconds. No advertisement.
   - What plays here fills neither Continue Watching nor "watched": only Watch From the Start does (an ordinary play).
   Not a Supporter: the group has the one channel of the day to try, and its menu shows what the rest is.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, D = TV.data, el = TV.el, esc = TV.esc;
    var MAX = 20, GRID = 5, TRIES = 60, SINCE = 20089;      // SINCE: the day (1 January 2025) a series in order began, if its definition says no other

    /* ---------- small tools ---------- */
    function hash(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; } return h >>> 0; }
    function rng(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0); }; }
    function gcd(a, b) { while (b) { var t = a % b; a = b; b = t; } return a; }
    function mix(h, s) { h = Math.imul(h ^ s, 2654435761); h ^= h >>> 15; h = Math.imul(h, 2246822519); return (h ^ (h >>> 13)) >>> 0; }
    function ceil5(m) { return Math.max(GRID, Math.ceil(m / GRID) * GRID); }
    function pad2(n) { return (n < 10 ? "0" : "") + n; }
    function dayStart(ms) { var d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
    function dayNext(t0) { var d = new Date(t0); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(); }
    function dayKey(t0) { var d = new Date(t0); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
    function dayNum(t0) { var d = new Date(t0); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000); }
    function kids() { return !!(TV.profiles && TV.profiles.isKid()); }
    function nameOf(x) { return (x && (x.title || x.name)) || ""; }

    /* ---------- what the definitions are ---------- */
    /* ownChans: { u: [definitions of yours], a: { "<auto id>": { name, off, ref } } }, hide: the whole group hidden (ownHide) */
    var GENRES = [
        ["comedy", "Comedy", /com[eé]d|humou?r|comic|kom[oö]d|commedia|komedi|كوميد|ضحك/i],
        ["action", "Action", /action|aventure|adventure|azione|aksiyon|acci[oó]n|أكشن|اكشن/i],
        ["drama", "Drama", /dram|drame|دراما/i],
        ["family", "Family", /famil|enfant|kids?\b|junior|jeunesse|ni[nñ]os|infantil|bambini|dzieci|aile|عائل|أطفال/i],
        ["animation", "Animation", /anim|cartoon|dessin|pixar|disney|çizgi|رسوم/i],
        ["scifi", "Science Fiction", /sci-?fi|science|fantas|s-f\b|bilim|خيال/i],
        ["thriller", "Thriller", /thrill|polic|crime|krimi|suspense|gerilim|جريمة|إثارة/i],
        ["romance", "Romance", /romanc|romant|amour|liebe|aşk|رومانس/i],
        ["doc", "Documentary", /docu|doc\b|belgesel|وثائق/i],
        ["classic", "Classics", /classi|cl[aá]sic|klasik|كلاسيك/i]
    ];
    function genreRe(g) { for (var i = 0; i < GENRES.length; i++) if (GENRES[i][0] === g) return GENRES[i][2]; return null; }
    function genreName(g) { for (var i = 0; i < GENRES.length; i++) if (GENRES[i][0] === g) return T(GENRES[i][1]); return ""; }

    function state() { var s = TV.pref("ownChans"); return s && typeof s === "object" && !Array.isArray(s) ? s : { u: [], a: {} }; }
    function saveState(s) { TV.setPref("ownChans", s); bump(); }
    function mine() { var u = state().u; return Array.isArray(u) ? u.filter(function (d) { return d && d.id && d.name; }) : []; }

    /* the channels made by themselves: [id, name, rule]; a rule needs the catalog, so they are made when it is there */
    var autoMemo = null;
    function autos() {
        var cat = D.catalog();
        if (!cat) return [];
        var today = dayKey(Date.now()), F = TV.ownFind, look = !!F && (TV.supporter() || !!autos.wanted);
        if (autoMemo && autoMemo.m === cat && autoMemo.k === kids() && autoMemo.d === today && autoMemo.look === look) return autoMemo.list;
        var st = state(), out = [], a = st.a || {};
        function add(id, name, rule) { var o = a[id] || {}; rule.id = "a:" + id; rule.name = o.name || name; rule.auto = true; rule.off = !!o.off; if (o.no) rule.no = o.no; out.push(rule); }
        /* (3.1, #200) the seasons first, only in theirs (or kept all year: keep), then the themes your playlists really have.
           Not looked for without Supporter, unless its page is opened (wanted): the one of the day stays among the others */
        if (look) Object.keys(F.SEASONS).forEach(function (id) { if (!(a[id] && a[id].off) && ((a[id] && a[id].keep) || F.inSeason(id, Date.now()))) add(id, T(F.SEASONS[id].n), { k: "", src: "theme", th: id, v: 2, fresh: true, season: true }); });
        // a series you love: the one you watched most lately, kept once chosen
        var loved = lovedSeries(a.love && a.love.ref);
        if (loved) add("love", T("{show} All Day", { show: nameOf(loved) }), { k: "s", src: "series", ref: D.titleRef(loved), ord: "seq", love: true });
        add("comedy", T("Comedy"), { k: "ms", g: "comedy" });
        add("retro", T("80s and 90s Movies"), { k: "m", y: [1980, 1999] });
        add("family", T("Family"), { k: "ms", g: "family" });
        add("saturday", T("Saturday Night Movie"), { k: "m", prime: { d: [6], a: 20, b: 24 } });
        var uni = firstUniverse();
        if (uni) add("uni", uni.u.name, { k: "ms", src: "uni", uni: uni.u.id, ord: "seq" });
        var last = lastWatchedMovie();
        if (last) add("byw", T("Because You Watched"), { k: "m", src: "cat", cat: last.cat, from: last.id });
        if (look) Object.keys(F.THEMES).forEach(function (id) { add(id, T(F.THEMES[id].n), { k: "", src: "theme", th: id, v: 2, fresh: true }); });
        autoMemo = { m: cat, k: kids(), d: today, look: look, list: out.filter(viable) };
        return autoMemo.list;
    }
    function lovedSeries(ref) {
        var it = ref && D.fromRef ? D.fromRef(ref) : null;
        if (it && !D.isHidden(it)) return it;
        var l = D.recentlyWatched ? D.recentlyWatched("series") : [];
        for (var i = 0; i < (l || []).length; i++) if (l[i] && !D.isHidden(l[i])) {
            var s = state(); s.a = s.a || {}; s.a.love = s.a.love || {}; s.a.love.ref = D.titleRef(l[i]);
            try { TV.setPref("ownChans", s); } catch (e) {}
            return l[i];
        }
        return null;
    }
    function lastWatchedMovie() {
        var l = D.recentlyWatched ? D.recentlyWatched("movies") : [];
        for (var i = 0; i < (l || []).length; i++) if (l[i] && l[i].cat !== undefined && !D.isHidden(l[i])) return l[i];
        return null;
    }
    function firstUniverse() {
        var U = TV.universes;
        if (!U) return null;
        if (!U.fresh()) { if (!autos.asked) { autos.asked = true; U.ready(function () { autos.asked = false; autoMemo = null; bump(); }); } return null; }
        var l = U.available() || [];
        for (var i = 0; i < l.length; i++) if (l[i].list.length >= 4) return l[i];
        return null;
    }
    /* never an empty channel: a rule that finds fewer than 6 titles of its own is not offered */
    function viable(def) { var p = pools(def); return !!p && enough(def, p); }

    /* ---------- the pools: a way to find the n-th title, without ever making the list ---------- */
    var spaceMemo = { m: null, by: {} };
    // near (3.1): your language's categories and the ones that say none, when they have enough; a channel of before keeps them all
    function space(kind, g, kidMode, near) {
        var cat = D.catalog(), key = kind + "|" + g + "|" + (kidMode ? "k" + TV.profiles.kidAge() : "") + "|" + (TV.pref("showAdult") ? "a" : "") + (near ? "|n" : "");
        if (spaceMemo.m !== cat) spaceMemo = { m: cat, by: {} };
        if (spaceMemo.by[key]) return spaceMemo.by[key];
        var arrays = [], re = g ? genreRe(g) : null, part = cat && cat[kind], adult = TV.pref("showAdult");
        if (kidMode) {
            var age = TV.profiles.kidAge();
            ["x:kids", "x:age"].forEach(function (gid) { var l = D.itemsIn(kind, "g:" + gid + age); if (l && l.length) arrays.push(l); });
        } else if (part) {
            var ours = [], nOurs = 0;
            part.cats.forEach(function (c) {
                if (c.off || (c.adult && !adult) || (re && !re.test((c.name || "") + " " + (c.raw || "")))) return;
                var a = part.byCat[c.id];
                if (!a || !a.length) return;
                arrays.push(a);
                if (near && (!c.lang || c.lang === "multi" || c.lang === TV.lang)) { ours.push(a); nOurs += a.length; }
            });
            if (nOurs >= 60) arrays = ours;
        }
        var cum = [], n = 0;
        arrays.forEach(function (a) { n += a.length; cum.push(n); });
        var sp = { n: n, at: function (i) {
            var lo = 0, hi = cum.length - 1;
            while (lo < hi) { var mid = (lo + hi) >> 1; if (cum[mid] > i) hi = mid; else lo = mid + 1; }
            return arrays[lo][i - (lo ? cum[lo - 1] : 0)];
        } };
        // a kids profile finds the genre by its words only in the titles' names it is allowed: kept as it is (its lists are TMDB's)
        return (spaceMemo.by[key] = sp);
    }
    function listPool(items) { return { n: items.length, at: function (i) { return items[i]; }, list: true, items: items }; }
    var uniWas = {};
    function picked(l) { return l._two || (l._two = { all: l, m: l.filter(function (x) { return x.kind !== "series"; }), s: l.filter(function (x) { return x.kind === "series"; }) }); }
    function pools(def) {
        var cat = D.catalog();
        if (!cat) return null;
        var o = { m: null, s: null }, kid = kids();
        if (def.src === "series" && def.ref) {
            var s = D.fromRef(def.ref);
            if (!s) return null;
            o.s = listPool([s]); o.single = true;
        } else if (def.src === "mylist") {
            var ms = [], ss = [];
            (D.myList() || []).forEach(function (id) { var t = D.titleById(id); if (!t) return; (t.kind === "series" ? ss : ms).push(t); });
            if (ms.length) o.m = listPool(ms);
            if (ss.length) o.s = listPool(ss);
        } else if (def.src === "pick" || def.src === "who" || def.src === "theme" || def.src === "doc") {       // (3.1, #200) js/ownfind.js
            var F = TV.ownFind, got = def.src === "pick" ? picked(F.picks(def.p)) : def.src === "who" ? F.who(def.who) : def.src === "doc" ? F.docs(def.tp) : F.titles(def.th);
            if (!got) return null;
            if (got.m.length) o.m = listPool(got.m);
            if (got.s.length) o.s = listPool(got.s);
            o.story = got.all || got.m.concat(got.s);
            if (got.lanes) o.lanes = got.lanes;
        } else if (def.src === "uni") {
            var u = TV.universes && TV.universes.fresh() ? (TV.universes.available() || []).filter(function (x) { return x.u.id === def.uni; })[0] : null;
            // (3.1) the catalog was refreshed and its universes are being found again: the ones of before, never an empty channel
            if (u) uniWas[def.uni] = u; else if (def.v >= 2) u = uniWas[def.uni];
            if (!u) return null;
            var um = [], us = [];
            u.list.forEach(function (t) { (t.item.kind === "series" ? us : um).push(t.item); });
            if (um.length) o.m = listPool(um);
            if (us.length) o.s = listPool(us);
            o.story = u.list.map(function (t) { return t.item; });
        } else if (def.src === "cat") {
            var arr = cat.movies.byCat[def.cat] || [];
            if (arr.length) o.m = listPool(arr);
        } else {
            if (def.k.indexOf("m") >= 0) { var a = space("movies", def.g || "", kid, def.v >= 2); if (a.n) o.m = a; }
            if (def.k.indexOf("s") >= 0) { var b = space("series", def.g || "", kid, def.v >= 2); if (b.n) o.s = b; }
        }
        return o.m || o.s ? o : null;
    }

    /* what a title may be on this screen, for this profile (the app's own checks: adult categories, hidden titles, kids rules) */
    var bad = {};
    function allowed(x, def, strict) {
        if (!x || bad[x.id]) return false;
        if (!TV.pref("showAdult") && D.catOf(x).adult) return false;
        if (D.isHidden(x)) return false;
        // (3.1) a series of another time, or whose year is not known, has no place in a channel of a decade (the older channels keep theirs)
        if (def.y && (def.v || x.kind !== "series") && !(x.year >= def.y[0] && x.year <= def.y[1])) return false;
        if (def.from && x.id === def.from) return false;
        if (def.no && TV.ownFind && TV.ownFind.pickOf(def.no, x)) return false;           // (3.1) taken out of this channel by you
        if (strict && !(+x.rating >= 6.5)) return false;
        return true;
    }
    function enough(def, p) {
        // (3.1) a list is counted: yours has one title or more; a theme's 12 movies, or 4 series (they have episodes)
        if (def.v >= 2 && p.story && !p.single) {
            var need = def.src === "theme" ? 12 : 1, sum = 0;
            for (var j = 0; j < p.story.length && sum < need; j++) if (allowed(p.story[j], def, false)) sum += p.story[j].kind === "series" ? 3 : 1;
            return sum >= need;
        }
        // probe a few places: a pool that gives 6 different titles in 240 probes is real
        var r = rng(hash(def.id + "|probe")), seen = {}, n = 0;
        var kinds = [p.m, p.s].filter(Boolean);
        for (var i = 0; i < 240 && n < 6; i++) {
            var q = kinds[i % kinds.length], x = q.at(r() % q.n);
            if (x && !seen[x.id] && allowed(x, def, false)) { seen[x.id] = 1; n++; }
        }
        return n >= (p.single ? 1 : 6);
    }

    /* ---------- lengths ---------- */
    var learnt = null;
    function lens() { return learnt || (learnt = TV.load("ownLens", {}) || {}); }
    function lenKey(x) { return x.kind === "series" ? "s" + x.id : String(x.id); }
    function lenOf(x) {
        var L = lens()[lenKey(x)];
        if (L) return ceil5(L);
        var h = hash(x.id);
        return x.kind === "series" ? 45 : ceil5(90 + h % 35);
    }
    function learn(x, minutes) {
        if (!(minutes >= 5 && minutes < 600)) return false;
        var m = lens(), k = lenKey(x), was = m[k];
        minutes = Math.round(minutes);
        if (was === minutes) return false;
        var keys = Object.keys(m);
        if (keys.length > 1500) delete m[keys[0]];
        delete m[k]; m[k] = minutes;
        TV.save("ownLens", m);
        return ceil5(was || 0) !== ceil5(minutes);
    }

    /* ---------- one day of one channel ---------- */
    var days = {}, memoAll = {}, okMemo = {}, version = 0;
    function bump() { days = {}; memoAll = {}; okMemo = {}; version++; chans = null; if (TV.epg && TV.epg.touch) TV.epg.touch(); fireChange(); }
    var listeners = [];
    function fireChange() { listeners.forEach(function (f) { try { f(); } catch (e) {} }); }
    function inPrime(def, ms) {
        var pr = def.prime;
        if (!pr) return false;
        var d = new Date(ms);
        return pr.d.indexOf(d.getDay()) >= 0 && d.getHours() >= pr.a && d.getHours() < pr.b;
    }
    function makeDay(def, t0) {
        var t1 = dayNext(t0), total = Math.round((t1 - t0) / 60000), p = pools(def), out = [];
        if (!p) return out;
        var r = rng(hash(def.id + "|" + dayKey(t0) + "|" + (def.seed || 0))), st = { m: null, s: null }, t = 0, dn = dayNum(t0);
        // the walk through a pool belongs to the channel (its start and its stride), and a day takes the next 96 places of it: the
        // same title is never twice in a day, nor close to itself the day after
        var cr = rng(hash(def.id + "|walk|" + (def.seed || 0)));
        ["m", "s"].forEach(function (k) {
            var q = p[k];
            if (!q) return;
            var n = q.n, stride = 1;
            if (n > 2) { for (var tr = 0; tr < 16; tr++) { stride = 1 + cr() % (n - 1); if (gcd(stride, n) === 1) break; stride = 1; } }
            st[k] = { q: q, s: cr() % n, stride: stride, k: (dn % 100000) * (k === "m" ? 96 : 48) };
        });
        // a series in order, or a universe in its story's order: each place follows the one before, from a start of the day's own
        var seqOf = def.ord === "seq", since = def.since || SINCE;
        // the episodes a day holds, the same for every day: the next day goes on where this one would end (one episode less on a day of 23 hours)
        var per = p.single ? Math.max(1, Math.floor(1440 / lenOf(D.fromRef(def.ref)))) : 0;
        while (total - t >= GRID) {
            var rem = total - t, pick = null, kind;
            for (var tries = 0; tries < TRIES && !pick; tries++) {
                var x, sq = null;
                if (p.single) x = p.s.at(0);
                else if (seqOf && p.story) x = p.story[(Math.max(0, dn - since) * 12 + out.length) % p.story.length];
                else { kind = st.m && st.s ? (r() % 3 ? "m" : "s") : st.m ? "m" : "s"; sq = st[kind]; x = sq.q.at((sq.s + sq.k * sq.stride) % sq.q.n); sq.k++; }
                if (!x || !allowed(x, def, tries < 30 && inPrime(def, t0 + t * 60000))) continue;
                var len = lenOf(x);
                if (len > rem) continue;
                pick = x;
            }
            if (!pick) break;
            var L = Math.min(lenOf(pick), rem);
            var e = p.single ? (seqOf ? Math.max(0, dn - since) * per + out.length : r()) : seqOf && p.story ? Math.max(0, dn - since) * 12 + out.length : (pick.kind === "series" ? r() : 0);
            out.push(prog(def, pick, t0 + t * 60000, t0 + (t + L) * 60000, e));
            t += L;
        }
        // the last minutes (less than a title's length): the last programme keeps them, so the day is whole
        if (out.length && t < total) out[out.length - 1][1] = t1;
        return out;
    }

    /* ---------- (3.1, #200) one day of a channel of version 2: from 5 in the morning to 5 the next ----------
       Shuffled: each title has a number of its own for each week (made from its name), the lowest ones come first, and each day
       goes on from where the day before ends. So the day is the same on every screen that has the same titles, a title added
       or taken out of a long list moves the others very little, and none comes again soon. In order: from the day the channel was made, each day going on where the one before
       ends; a series in the list gives its next episode at each turn. */
    function start5(ms) { var d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getHours() < 5 ? 1 : 0), 5).getTime(); }
    function next5(t0) { var d = new Date(t0); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 5).getTime(); }
    // a title's own number, from its name and year: the playlist may give it another id tomorrow, the day stays
    function own(x) { return hash(TV.smart.fold(nameOf(x)) + (x.year || "")); }
    // the titles of a list this profile may see (kept until something changes)
    function okOf(def, k, items) {
        var key = def.id + "|" + k, m = okMemo[key];
        if (m && m.of === items && m.no === def.no) return m.l;
        m = okMemo[key] = { of: items, no: def.no, l: items.filter(function (x) { return allowed(x, def, false); }) };
        m.l._h = m.l.map(own);
        return m.l;
    }
    function order(l, seed) {
        return l.map(function (x, i) { return [mix(l._h[i], seed), x]; }).sort(function (a, b) { return a[0] - b[0] || (a[1].id < b[1].id ? -1 : 1); }).map(function (x) { return x[1]; });
    }
    function makeDay2(def, t0) {
        var t1 = next5(t0), total = Math.round((t1 - t0) / 60000), p = pools(def), out = [], t = 0, last = null;
        if (!p) return out;
        var dn = dayNum(t0), sd = hash(def.id + "|" + (def.seed || 0)), r = rng(mix(sd, dn)), seq = def.ord === "seq";
        function put(x, e) { var L = lenOf(x); out.push(prog(def, x, t0 + t * 60000, t0 + (t + L) * 60000, e)); t += L; last = x; }
        if (p.single || (seq && p.story)) {
            var line = p.single ? [p.s.at(0)].filter(function (x) { return allowed(x, def, false); }) : okOf(def, "all", p.story), n = line.length, sum = 0, i;
            for (i = 0; i < n; i++) sum += p.single ? lenOf(line[i]) : line[i].kind === "series" ? 45 : 107;
            // how many a day holds, the same every day (never from the lengths learnt: the days to come would all move)
            var from = Math.max(0, dn - (def.since || SINCE)) * Math.max(1, Math.round(1440 * n / Math.max(1, sum)));
            while (n && total - t >= GRID) {
                i = from + out.length;
                if (lenOf(line[i % n]) > total - t) break;
                put(line[i % n], p.single && !seq ? r() : Math.floor(i / n));
            }
        } else {
            var st = {}, both, share, keys;
            // (3.2, #200) documentaries: each topic has its own lists and its own part of the day, a small one less than its part
            if (p.lanes) topics(); else ["m", "s"].forEach(function (k) {
                var q = p[k], ql = q && q.list ? okOf(def, k, q.items) : null, w;
                if (!q || (ql && !ql.length)) return;
                if (ql) { st[k] = { l: ql, n: ql.length, now: null, more: 0 }; return; }
                w = rng(hash(def.id + "|walk|" + k + (def.seed || 0)));
                st[k] = { q: q, n: q.n, s: w() % q.n, stride: 1, k: dn % 100000 * (def.y ? 300 : 96) };
                for (var tr = 0; tr < 16 && q.n > 2; tr++) { st[k].stride = 1 + w() % (q.n - 1); if (gcd(st[k].stride, q.n) === 1) break; st[k].stride = 1; }
            });
            keys = Object.keys(st); both = keys.length > 1;
            // movies and series together: by how many there are, a series counting for four (it has episodes)
            share = both && !p.lanes ? (st.m.q ? 2 / 3 : Math.max(0.05, Math.min(0.9, st.m.n / (st.m.n + 4 * st.s.n)))) : 0;
            if (!p.lanes) keys.forEach(function (k) { st[k].kd = k; st[k].w = both ? k === "m" ? share : 1 - share : 1; });
            // how many of each a day holds, about, and a little more; never a whole number of times the list (each day would be the same)
            var slots = 1440 / (keys.reduce(function (a, k) { return a + st[k].w * (st[k].kd === "m" ? 112 : 45); }, 0) || 45);
            keys.forEach(function (k) {
                var s = st[k];
                if (s.q) return;
                s.step = Math.round(slots * s.w) + (both ? 4 : 2);
                if (s.n > 1 && s.step % s.n === 0) s.step++;
                for (s.days = 7; s.days * s.step < s.n && s.days < 200; s.days *= 2) {}
            });
            while (total - t >= GRID && keys.length) {
                var at = 0, u = both ? r() / 4294967296 : 0, prime = inPrime(def, t0 + t * 60000), rem = total - t;
                while (at < keys.length - 1 && u >= st[keys[at]].w) u -= st[keys[at++]].w;
                var x = (prime && any(at, rem, true)) || any(at, rem, false);
                if (!x) break;
                put(x, x.kind === "series" ? r() : 0);
            }
        }
        // the end of the night (less than a title's length): the last programme keeps it
        if (out.length && t < total) out[out.length - 1][1] = t1;
        return out;
        // a title of the list whose turn it is, else of the next ones
        function any(at, rem, strict) {
            for (var i = 0, x; i < keys.length; i++) { x = take(keys[(at + i) % keys.length], rem, strict); if (x) return x; }
            return null;
        }
        /* a topic's part: 1, or 3 when you want it more often; less when it has under 12 titles (they would come round and round).
           Its movies and its series share it by how many there are, as in the other channels */
        function topics() {
            var sum = 0;
            p.lanes.forEach(function (l, i) {
                var a = okOf(def, "m" + i, l.m), b = okOf(def, "s" + i, l.s), have = a.length + 4 * b.length, w = l.w * Math.min(1, have / 12);
                var half = a.length && b.length ? Math.max(0.05, Math.min(0.9, a.length / have)) : a.length ? 1 : 0;
                if (!have) return;
                sum += w;
                if (a.length) st["m" + i] = { l: a, n: a.length, now: null, more: 0, kd: "m", w: w * half };
                if (b.length) st["s" + i] = { l: b, n: b.length, now: null, more: 0, kd: "s", w: w * (1 - half) };
            });
            for (var k in st) st[k].w /= sum;
        }
        /* the list in the order of a block of days (a week; more for a long list, so that all of it comes): what the end of the
           block before had comes last. Kept with the list */
        function blockOf(s, k, w, back) {
            var memo = s.l._ord || (s.l._ord = {}), key = k + w + ":" + back + ":" + s.step, o = memo[key], before, last, i, x;
            if (o) return o;
            o = order(s.l, mix(mix(sd, s.kd === "s" ? 7 : 3), w));
            if (back) {
                before = blockOf(s, k, w - 1, back - 1); last = [];
                for (i = s.days * s.step - 1; i >= 0 && last.length < Math.floor(s.n / 2) && last.length < 60; i--) { x = before[i % s.n]; if (last.indexOf(x) < 0) last.unshift(x); else break; }
                o = o.filter(function (x) { return last.indexOf(x) < 0; }).concat(last);
            }
            return (memo[key] = o);
        }
        /* a day's own titles, a few more than it holds: the ones of the day after are others. A short list (under 60) turns
           always, a third of it shuffled at a time: none comes again before a third of the list at least */
        function dayOf(s, k, more) {
            var out = [], len = Math.max(s.step, def.prime ? s.n : 0), short = s.n < 60, i, from, o, c, part, seen = -1;
            if (!short) {
                o = blockOf(s, k, Math.floor(dn / s.days), 2); from = dn % s.days * s.step + more;
                for (i = 0; i < len; i++) out.push(o[(from + i) % s.n]);
                return out;
            }
            o = s.l._turn || (s.l._turn = order(s.l, mix(sd, 11))); c = Math.max(1, Math.floor(s.n / 3)); from = dn * s.step + more;
            for (i = from; i < from + len; i++) {
                if (Math.floor(i / c) !== seen) { seen = Math.floor(i / c); part = shuffled(o, seen * c, c, mix(sd, seen)); }
                out.push(part[i % c]);
            }
            return out;
        }
        function shuffled(o, at, c, seed) {
            var l = [], i;
            for (i = 0; i < c; i++) l.push(o[(at + i) % o.length]);
            return l.map(function (x) { return [mix(own(x), seed), x]; }).sort(function (a, b) { return a[0] - b[0]; }).map(function (x) { return x[1]; });
        }
        function take(k, rem, strict) {
            var s = st[k], alone = s && !both && s.n < 2, i, x, best, turn;
            if (!s) return null;
            function fits(x) { return x && (x !== last || alone) && lenOf(x) <= rem && allowed(x, def, strict); }
            if (s.q) {
                for (i = 0; i < TRIES; i++) { x = s.q.at((s.s + s.k * s.stride) % s.n); s.k++; if (fits(x)) return x; }
                return null;
            }
            for (turn = 0; turn < 3; turn++) {
                // none left that fits: from far in the list, the titles right after are the ones of tomorrow morning
                if (!s.now) { s.now = dayOf(s, k, s.more); s.more += s.n >= 2 * s.step + 8 ? Math.floor(s.n / 2) : s.now.length; }
                // the last hours before 5: the title that fills them best
                for (i = 0, best = -1; i < s.now.length; i++) { if (!fits(s.now[i])) continue; if (best < 0 || lenOf(s.now[i]) > lenOf(s.now[best])) best = i; if (rem >= 240) break; }
                if (best >= 0) { x = s.now.splice(best, 1)[0]; if (!s.now.length) s.now = null; return x; }
                if (strict) return null;                       // nothing well rated left today: the others keep their place
                s.now = null;
            }
            return null;
        }
    }
    function prog(def, x, a, b, e) {
        var title = nameOf(x), lab = x.kind === "series" && x._ownEps && x._ownEps.length ? label(x._ownEps[e % x._ownEps.length]) : "";
        var cat = D.catOf(x), bits = [];
        if (x.kind === "series" && lab) title += " · " + lab;
        if (x.year) bits.push(x.year);
        if (cat && cat.name) bits.push(cat.name);
        var tm = x.tmdb ? "tmdb:" + (x.kind === "series" ? "tv" : "movie") + "/" + x.tmdb : "";
        return [a, b, title, bits.join(" · "), 0, "\n" + tm, undefined, undefined, { x: x, e: e, def: def }];
    }
    function dayList(def, t0) {
        var k = def.id + "|" + dayKey(t0) + "|" + version;
        return days[k] || (days[k] = def.v >= 2 ? makeDay2(def, t0) : makeDay(def, t0));
    }
    function listOf(ch) {
        var def = ch.own, now = Date.now(), t0 = dayStart(now), k = def.id + "|" + dayKey(t0) + "|" + version + "|" + (kids() ? "k" : "") + "|" + Math.floor(now / 3600000);
        if (memoAll[k]) return memoAll[k];
        var l = [], b0;
        if (def.v >= 2) {
            b0 = start5(now);
            if (now - b0 < 3 * 3600000) l = l.concat(dayList(def, start5(b0 - 3600000)));
            l = l.concat(dayList(def, b0), dayList(def, next5(b0)));
        } else {
            if (new Date(now).getHours() < 3) l = l.concat(dayList(def, dayStart(t0 - 3600000)));
            l = l.concat(dayList(def, t0), dayList(def, dayNext(t0)));
        }
        wantEps(l, now);
        return (memoAll[k] = l);
    }
    /* the episodes of the series that come on in the next 6 hours, asked one series at a time (their names and lengths), then the days are worked out again once */
    var epQueue = [], epBusy = false, epTimer = null;
    function wantEps(l, now) {
        l.forEach(function (p) { var x = p[8] && p[8].x; if (x && x.kind === "series" && !x._ownEps && !x._ownAsked && p[0] < now + 6 * 3600000 && p[1] > now) { x._ownAsked = 1; epQueue.push(x); } });
        if (epQueue.length && !epBusy) { epBusy = true; setTimeout(nextEps, 400); }
    }
    function nextEps() {
        var x = epQueue.shift();
        if (!x) { epBusy = false; clearTimeout(epTimer); epTimer = setTimeout(bump, 300); return; }
        episodes(x).then(nextEps, nextEps);
    }

    /* ---------- the channels, as the rest of the app sees them ---------- */
    var chans = null, chansDay = "";
    /* its logo: the name in one, two or three lines, as large as the tile lets it be. An SVG in an <img> only has the
       screen's own fonts: the same ones are measured here, on a canvas, so nothing goes past the tile's edge */
    var FONT = "-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif", pen = null;
    function wide(t) {                                       // in ems
        if (!pen) { pen = global.document.createElement("canvas").getContext("2d"); }
        if (!pen) return t.length * 0.75;
        pen.font = "800 100px " + FONT;
        return pen.measureText(t).width / 100;
    }
    function logo(name, seed) {
        var h = hash(seed) % 360, best = null, n, W = 266, H = 128;
        // a long word with a hyphen may be cut there ("Samstagabend-Film"), a short one stays whole ("Stand-Up")
        var words = String(name || "").toUpperCase().replace(/\S{10,}/g, function (w) { return w.replace(/(\S)-(?=\S)/g, "$1-\u0001 "); }).split(/\s+/).filter(Boolean).slice(0, 10);
        function line(l) { return l.join(" ").replace(/\u0001 ?/g, ""); }
        function cut(k) {                                    // in k lines, the widest one as narrow as can be
            var out = null;
            (function go(from, lines) {
                if (lines.length === k - 1) {
                    if (from >= words.length) return;
                    var l = lines.concat([line(words.slice(from))]), w = Math.max.apply(null, l.map(wide));
                    if (!out || w < out.w) out = { l: l, w: w };
                    return;
                }
                for (var to = from + 1; to < words.length; to++) go(to, lines.concat([line(words.slice(from, to))]));
            })(0, []);
            return out;
        }
        for (n = 1; n <= Math.min(3, words.length); n++) {
            var c = cut(n);
            if (!c) continue;
            c.size = Math.floor(Math.min(W / Math.max(0.1, c.w), H / (n * 1.1), 60));
            if (!best || c.size > best.size * 1.06) best = c;
        }
        if (!best) best = { l: [""], size: 40 };
        var step = best.size * 1.1, y = 90 - step * (best.l.length - 1) / 2 + best.size * 0.355;
        var text = best.l.map(function (t, i) { return "<text x='160' y='" + Math.round(y + step * i) + "'>" + esc(t) + "</text>"; }).join("");
        var svg = "<svg xmlns='http://www.w3.org/2000/svg' width='320' height='180' viewBox='0 0 320 180'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='hsl(" + h + ",70%,46%)'/><stop offset='1' stop-color='hsl(" + ((h + 40) % 360) + ",70%,26%)'/></linearGradient></defs><rect width='320' height='180' rx='22' fill='url(#g)'/><g fill='#fff' font-family=\"" + FONT + "\" font-weight='800' font-size='" + best.size + "' text-anchor='middle'>" + text + "</g></svg>";
        return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    }
    function chanOf(def, i) { return { id: "own:" + def.id, name: def.name, num: i + 1, logo: logo(def.name, def.id), q: "", cat: "own", src: "own", own: def, kind: "live" }; }
    function shown(all) {
        // a Supporter: all of them; not one: the one of the day, to try
        if (TV.supporter()) return all;
        var open = all.filter(function (d) { return !d.off && !d.fresh; });
        if (!open.length) return [];
        return [open[dayNum(dayStart(Date.now())) % open.length]];
    }
    function channels() {
        if (chans && chansDay === dayKey(Date.now())) return chans;
        chansDay = dayKey(Date.now());          // (3.1) a season begins and ends by itself on a screen left on
        var all = mine().concat(autos()).filter(function (d) { return !d.off; });
        var list = shown(all).map(function (d, i) { return chanOf(d, i); });
        // never an empty channel: one whose day has nothing is not in the group
        chans = list.filter(function (c) { return listOf(c).length > 0; });
        chans.forEach(function (c, i) { c.num = i + 1; });
        return chans;
    }
    function offList() { return mine().concat(autos()).filter(function (d) { return d.off; }); }
    function show() { return !TV.pref("ownHide") && channels().length > 0; }
    function trying() { return !TV.supporter(); }
    /* (#206) one of them kept in your Favorites: found by its number, while it is shown */
    function byId(id) { if (!show()) return null; var l = channels(); for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }

    /* ---------- playing ---------- */
    var endedAt = {}, fails = 0, lastRect = {}, timers = {}, cutT = null, held = false;
    function curOf(ch) { var n = TV.epg.now(ch); return n && n.cur; }
    function episodes(x) {
        if (x._ownEps) return Promise.resolve(x._ownEps);
        return D.seriesInfo(x).then(function (info) {
            var out = [], ss = (info && info.seasons) || {};
            Object.keys(ss).map(Number).sort(function (a, b) { return a - b; }).forEach(function (s) { (ss[s] || []).forEach(function (e) { if (e && e.id !== undefined) out.push(e); }); });
            x._ownEps = out;
            var secs = out.filter(function (e) { return e.dur > 0; }).map(function (e) { return e.dur; }).sort(function (a, b) { return a - b; });
            if (secs.length && learn(x, Math.round(secs[secs.length >> 1] / 60))) x._ownLearn = true;
            return out;
        });
    }
    // ("Episode 3", "Épisode 3": the provider has no name for it, and the number is already said)
    function label(e) { return T("S{s} E{e}", { s: e.season, e: e.episode }) + (e.title && !/^\s*(e|ep|eps|episodio|episódio|odcinek|folge|b[oö]l[uü]m|[eé]pisode|الحلقة)?[ .:_-]*\d+\s*$/i.test(e.title) ? " · " + e.title : ""); }
    /* Opens what is on now: go({ url, start, p, x, ep }) when there is a file to play; else a card and a wait (the end of a
       programme whose file is shorter than its slot) */
    function begin(ch, rect, go, idle) {
        lastRect[ch.id] = rect; held = false; hideCard();
        clearTimeout(timers[ch.id]); clearTimeout(cutT);
        var p = curOf(ch), now = Date.now();
        if (!p) { idle(); wait(ch, 60000, null); return; }
        var m = p[8], x = m.x;
        if (endedAt[ch.id] === p[0]) { idle(); wait(ch, Math.max(1000, p[1] - now), nextOf(ch)); return; }
        function launch(url, ep, dur) {
            var off = Math.max(0, (Date.now() - p[0]) / 1000);
            if (dur && off > dur - 20) { idle(); endedAt[ch.id] = p[0]; wait(ch, Math.max(1000, p[1] - Date.now()), nextOf(ch)); return; }
            var tune = off > 25;
            go({ url: url, start: tune ? off : 0, p: p, x: x, ep: ep, fresh: !tune });
            arm(ch, p);
        }
        if (x.kind === "series") {
            episodes(x).then(function (eps) {
                if (!eps.length) { skip(ch, x); return; }
                if (x._ownLearn) { x._ownLearn = false; bump(); begin(ch, rect, go, idle); return; }
                var e = eps[m.e % eps.length], q = curOf(ch);      // the day may have been made again meanwhile (the length learnt)
                if (q && q[8] && q[8].x === x) { p = q; m = q[8]; e = eps[m.e % eps.length]; }
                p[2] = nameOf(x) + " · " + label(e);
                var url = D.vodUrl(x, e);
                if (!url) { skip(ch, x); return; }
                launch(url, e, e.dur || 0);
            }, function () { skip(ch, x); });
            return;
        }
        var url = D.vodUrl(x);
        if (!url) { skip(ch, x); return; }
        // a movie whose length is not known: asked once (the provider's own info), a second at most, before it starts
        if (!lens()[lenKey(x)] && D.vodInfo) {
            var done = false, t = setTimeout(function () { if (!done) { done = true; launch(url, null, 0); } }, 1500);
            D.vodInfo(x).then(function (inf) {
                if (done) return; done = true; clearTimeout(t);
                var i = inf && (inf.info || inf), secs = i && (parseInt(i.duration_secs, 10) || parseInt(i.dur, 10) || (+i.runtime > 0 ? +i.runtime * 60 : 0));
                // a length that changes the day (the guess was 5 minutes or more off): what is on now is worked out again, once
                if (secs && learn(x, secs / 60)) { begin(ch, rect, go, idle); return; }
                launch(url, null, secs || 0);
            }, function () { if (!done) { done = true; clearTimeout(t); launch(url, null, 0); } });
            return;
        }
        launch(url, null, 0);
    }
    // the programme's own end: the channel goes on to the next one when the clock says so, whatever the file does
    function arm(ch, p) {
        clearTimeout(cutT);
        var ms = p[1] - Date.now();
        if (ms < 500 || ms > 36 * 3600000) return;
        cutT = setTimeout(function () {
            if (held || TV.live.playingNow() !== ch) return;
            TV.live.playChannel(ch, lastRect[ch.id] || TV.player.FULL);
        }, ms + 400);
    }
    function nextOf(ch) { var n = TV.epg.now(ch); return n && n.next ? n.next : null; }
    function wait(ch, ms, next) {
        TV.player.stop();
        card(next ? T("Next") : "", next ? next[2] : nameOf(ch), next ? TV.hhmm(next[0]) : "", ms + 600);
        clearTimeout(timers[ch.id]);
        timers[ch.id] = setTimeout(function () { if (!held && TV.live.playingNow() === ch) TV.live.playChannel(ch, lastRect[ch.id] || TV.player.FULL); }, Math.min(ms, 3600000));
    }
    function skip(ch, x) { bad[x.id] = 1; bump(); retry(ch); }
    function retry(ch) {
        if (++fails > 4) { fails = 0; TV.toast(T("Nothing plays on this channel right now. Try again in a moment."), true); return; }
        setTimeout(function () { if (TV.live.playingNow() === ch) TV.live.playChannel(ch, lastRect[ch.id] || TV.player.FULL); }, 50);
    }
    /* the player's callbacks, for js/live.js */
    function started(ch, r) {
        endedAt[ch.id] = 0;
        if (r.fresh && TV.osd.playing()) card(T("Now"), r.ep ? nameOf(r.x) + " · " + label(r.ep) : nameOf(r.x), TV.hhmm(r.p[0]), 3200);
    }
    function ended(ch, r) {
        if (TV.live.playingNow() !== ch) return;
        endedAt[ch.id] = r.p[0];
        var now = Date.now(), n = TV.epg.now(ch), cur = n && n.cur;
        if (cur && cur[0] !== r.p[0]) { TV.live.playChannel(ch, lastRect[ch.id] || TV.player.FULL); return; }
        wait(ch, Math.max(800, r.p[1] - now), n && n.next);
    }
    function failed(ch, r, e) {
        if (TV.live.playingNow() !== ch) return true;
        TV.log("own channel " + ch.name + ": " + (r && r.x ? nameOf(r.x) : "?") + " failed (" + e + "), the next one");
        if (r && r.x) skip(ch, r.x); else retry(ch);
        return true;
    }
    function timeTick(ch, r) {
        fails = 0;
        if (r.learnt) return;
        var d = TV.player.duration();
        if (!(d > 60)) return;
        r.learnt = true;
        if (learn(r.x, d / 60)) {
            var q = curOf(ch);
            if (q && q[8] && q[8].x === r.x) { r.p = q; arm(ch, q); }
        }
    }

    /* the card between two titles: black, the next title's name */
    var cardEl = null, cardT = null;
    function card(kicker, title, time, ms) {
        if (!TV.osd.playing()) return;
        if (!cardEl) { cardEl = el("div", "ownc"); document.body.appendChild(cardEl); }
        cardEl.innerHTML = (kicker ? "<div class='ownc__k'>" + esc(kicker) + (time ? "  ·  " + esc(time) : "") + "</div>" : "") + "<div class='ownc__t'>" + esc(title) + "</div>";
        cardEl.classList.add("is-on");
        clearTimeout(cardT);
        cardT = setTimeout(function () { if (cardEl) cardEl.classList.remove("is-on"); }, Math.min(ms || 3000, 8000));
    }
    function hideCard() { clearTimeout(cardT); if (cardEl) cardEl.classList.remove("is-on"); }

    /* ---------- Watch From the Start: an ordinary play (Continue Watching and watched count) ---------- */
    function fromStart(ch, back) {
        var p = curOf(ch), m = p && p[8];
        if (!m) return;
        var x = m.x;
        held = true; clearTimeout(cutT); clearTimeout(timers[ch.id]); hideCard();
        function open(url, ep) {
            if (!url) { TV.toast(T("This title isn't available right now.")); return; }
            var o = { url: url, item: x, title: nameOf(x), sub: ep ? label(ep) : (x.year ? String(x.year) : ""), resumeKey: ep ? x.id + "|" + ep.id : x.id, start: 0, onClose: function () { if (back) back(); } };
            if (ep) o.ep = ep;
            TV.osd.vod(o);
        }
        if (x.kind === "series") episodes(x).then(function (eps) { var e = eps.length ? eps[m.e % eps.length] : null; open(e ? D.vodUrl(x, e) : "", e); }, function () { open("", null); });
        else open(D.vodUrl(x), null);
    }

    /* ---------- the definitions changed (js/ownedit.js, the page and the menus) ---------- */
    function add(def) {
        var s = state(), u = mine();
        if (u.length >= MAX) { TV.toast(T("You can have up to {n} channels.", { n: MAX }), true); return false; }
        s.u = u.concat([def]); s.a = s.a || {};
        saveState(s);
        return true;
    }
    // a new definition, its number and its order of the day drawn now: what its page shows is what it will play
    function draft(def) {
        def.id = "u" + (hash((def.name || def.src || "") + Date.now()) % 1679616).toString(36);
        def.seed = hash(def.id) % 1000; def.since = dayNum(start5(Date.now())); def.v = 2;
        return def;
    }
    /* v: what changes ({ name }, { off }, { p }…; undefined takes the field away), in one of yours or in one made by itself */
    function change(d, v) {
        var s = state(), k;
        if (d.auto) {
            var id = d.id.replace(/^a:/, "");
            s.a = s.a || {}; s.a[id] = s.a[id] || {};
            for (k in v) if (v[k] === undefined) delete s.a[id][k]; else s.a[id][k] = v[k];
        } else s.u = mine().map(function (x) { if (x.id === d.id) for (k in v) if (v[k] === undefined) delete x[k]; else x[k] = v[k]; return x; });
        autoMemo = null;
        saveState(s);
    }
    function remove(d) {
        if (d.auto) { change(d, { off: true }); return; }
        var s = state();
        s.u = mine().filter(function (x) { return x.id !== d.id; });
        saveState(s);
    }
    function defOf(id) { return mine().concat(autos()).filter(function (d) { return d.id === id; })[0] || null; }
    // true: it has something to play; false: nothing fits it; null: its titles are still being found
    function fits(def) {
        var p = pools(def), F = TV.ownFind;
        if (p) return enough(def, p);
        if (def.src === "who") return F.who(def.who) ? false : null;
        if (def.src === "theme") return F.titles(def.th) ? false : null;
        if (def.src === "doc") return F.docs(def.tp) ? false : null;
        return def.src === "uni" && !(TV.universes && TV.universes.fresh()) ? null : false;
    }
    /* what a channel would play from now on, for its page: its programmes (js/ownedit.js), nothing kept */
    function coming(def, n) {
        var now = Date.now(), b0 = def.v >= 2 ? start5(now) : dayStart(now);
        var l = def.v >= 2 ? makeDay2(def, b0).concat(makeDay2(def, next5(b0))) : makeDay(def, b0).concat(makeDay(def, dayNext(b0)));
        return l.filter(function (p) { return p[1] > now; }).slice(0, n || 12);
    }

    D.onChange(function (w) { if (w === "catalog" || w === "hidden" || w === "groups") { autoMemo = null; spaceMemo = { m: null, by: {} }; bump(); } });
    if (TV.profiles && TV.profiles.onChange) TV.profiles.onChange(function () { autoMemo = null; bump(); });
    if (TV.ownFind) TV.ownFind.onReady(function () { autoMemo = null; bump(); });          // (3.1) a theme, an actor, titles found again

    TV.own = {
        channels: channels, show: show, byId: byId, version: function () { return version; }, count: function () { return channels().length; }, trying: trying,
        list: listOf, begin: begin, started: started, ended: ended, failed: failed, time: timeTick, hideCard: hideCard,
        fromStart: fromStart, onChange: function (f) { listeners.push(f); },
        // (3.1) js/ownedit.js: the page where a channel is made and changed, the menus (TV.own.menu, manage, make, addMenu)
        MAX: MAX, GENRES: GENRES, genreName: genreName, state: state, mine: mine, autos: autos, defOf: defOf, add: add, draft: draft, change: change, remove: remove,
        coming: coming, fits: fits, logo: logo, episodes: episodes, nameOf: nameOf, curOf: curOf, label: label,
        want: function () { if (!autos.wanted) { autos.wanted = true; autoMemo = null; } },
        _t: { makeDay2: makeDay2, okOf: okOf, reset: function () { autoMemo = null; spaceMemo = { m: null, by: {} }; bump(); }, hash: hash, makeDay: makeDay, pools: pools, bump: bump, lenOf: lenOf, autos: autos, mine: mine, bad: bad, dayList: dayList }
    };
})(window);

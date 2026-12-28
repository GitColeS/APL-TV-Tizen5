/* ============================================================
   trakt.js (2.0): your Trakt account (trakt.tv), linked to a profile of this screen with a code.
   - What you watch is told while you watch it (Trakt's scrobble): your Trakt history, "watching now", and where you
     stopped, for Trakt's other apps;
   - My List and your Trakt watchlist are one list, both ways (movies and series);
   - what Trakt says you watched, here or in another app, gets its tick here; Mark as Watched or Unwatched goes there.
   Only titles with a TMDB id are told: the playlist's own, or the one js/meta.js found.
   The link: a code on the screen, typed on Trakt's activation page (its device flow, which needs no secret since
   2026). APL TV's public id on Trakt comes from APL TV's account server (/v1/trakt/info), then this screen talks to
   Trakt itself: the tokens never go anywhere else. They stay on this screen, in this profile ("trakt" is kept for each
   profile, js/core.js), never in the APL TV account's data (js/account.js sends only the keys it names).
   Trakt's rules (developer.trakt.tv, 2026): at most one change a second; lists read 250 at a time; a token lasts
   what Trakt says (7 days now) and its renewal token works once.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t;
    var API = "https://api.trakt.tv", AUTH = "https://auth.trakt.tv";
    // (2.5) js/tracker.js (the public id, a title's TMDB id, My List as such ids)
    var C = TV.tracker, ls = C.ls, tmdbNow = C.tmdbNow, tmdbOf = C.tmdbOf, isSeries = C.isSeries, keyOf = C.keyOf;
    // (tests: another Trakt)
    function api() { return ls("apltv.traktApi") || API; }
    function auth() { return ls("apltv.traktAuth") || AUTH; }
    function D() { return TV.data; }
    var REDIRECT = "urn:ietf:wg:oauth:2.0:oob";

    /* ---------- this profile's link ----------
       { id: APL TV's public id when linked, access, refresh, exp (ms), user: { username, name }, opts: { list, scrobble,
         ticks }, wl: { "m603": 1, "s1399": 1 } the watchlist as both sides last agreed, map: { itemId: "m603" | "" } what
         each title of My List is on Trakt, acts: Trakt's last changes already read } */
    function state() { return TV.load("trakt", null); }
    function setState(s) { TV.save("trakt", s); }
    function linked() { var s = state(); return !!(s && s.access); }
    function opt(k) { var s = state(); return !!(s && s.access && !(s.opts && s.opts[k] === false)); }
    function setOpt(k, v) { var s = state(); if (!s) return; s.opts = s.opts || {}; s.opts[k] = !!v; setState(s); if (v) { dirty = true; later(2000); } }

    function post(url, body) {
        return TV.http(url, { method: "POST", timeout: 20000, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(function (r) {
            var j = null;
            try { j = r.text ? JSON.parse(r.text) : null; } catch (e) {}
            return { status: r.status, j: j || {} };
        });
    }
    function appId() { return C.appId("trakt", T("Trakt is not ready in APL TV yet.")); }
    function expOf(t) { return ((+t.created_at || Date.now() / 1000) + (+t.expires_in || 86400)) * 1000; }

    /* ---------- the link: a code to type on Trakt's page ----------
       -> { code, url, expires (ms), wait() (ms), check() -> this profile's link once approved, null while waiting } */
    function startLink() {
        return appId().then(function (id) {
            return post(auth() + "/oauth/device/code", { client_id: id }).then(function (r) {
                if (r.status !== 200 || !r.j.device_code) throw new Error(T("Trakt does not answer right now ({e}).", { e: "HTTP " + r.status }));
                var c = r.j, wait = Math.max(5, +c.interval || 5) * 1000;
                return {
                    code: c.user_code, url: c.verification_url || "https://trakt.tv/activate", expires: Date.now() + (+c.expires_in || 600) * 1000,
                    wait: function () { return wait; },
                    check: function () {
                        return post(auth() + "/oauth/device/token", { code: c.device_code, client_id: id }).then(function (t) {
                            if (t.status === 400) return null;                               // not typed yet
                            if (t.status === 429) { wait += 1000; return null; }             // asked too often
                            if (t.status === 418) throw Object.assign(new Error(T("Trakt refused: APL TV's Trakt app does not take new accounts yet.")), { end: true });
                            if (t.status === 410 || t.status === 404 || t.status === 409) throw Object.assign(new Error(T("The code has expired. A new one is coming.")), { again: true });
                            if (t.status !== 200 || !t.j.access_token) throw new Error("HTTP " + t.status);
                            setState({ id: id, access: t.j.access_token, refresh: t.j.refresh_token, exp: expOf(t.j), opts: { list: true, scrobble: true, ticks: true }, wl: {}, map: {}, acts: {} });
                            return call("GET", "/users/settings").then(function (u) {
                                var who = u.j && u.j.user, n = state();
                                if (who && n) { n.user = { username: who.username, name: who.name || "" }; setState(n); }
                                TV.log("trakt: linked" + (who ? " as " + who.username : ""));
                            }, function () {}).then(function () { dirty = true; later(1500); return state(); });
                        });
                    }
                };
            });
        });
    }
    function unlink() {
        var s = state();
        setState(null);
        TV.save("traktSeen", null);
        TV.save("traktMore", null);                 // (2.3) its recommendations, calendar and history too
        finds = {};
        if (D() && D().ticksChanged) D().ticksChanged();
        if (s && s.access) post(auth() + "/oauth/revoke", { token: s.access, client_id: s.id }).catch(function () {});
    }
    // Trakt took the access back (the app removed on trakt.tv, or a renewal refused): this profile is no longer linked
    function lost() {
        if (!linked()) return;
        setState(null);
        TV.save("traktSeen", null);
        TV.save("traktMore", null);
        finds = {};
        if (D() && D().ticksChanged) D().ticksChanged();
        TV.toast(T("Trakt is no longer linked. Link it again in Settings."), true);
    }

    /* ---------- Trakt itself, with this profile's token (renewed a day before it ends; its renewal works once) ---------- */
    var renewing = null;
    function fresh() {
        var s = state();
        if (!s || !s.access) return Promise.reject(new Error("not linked"));
        if (s.exp - Date.now() > 86400000) return Promise.resolve(s);
        if (renewing) return renewing;
        renewing = post(auth() + "/oauth/token", { grant_type: "refresh_token", refresh_token: s.refresh, client_id: s.id, redirect_uri: REDIRECT }).then(function (r) {
            renewing = null;
            if (r.status === 200 && r.j.access_token) {
                var n = state();
                if (!n) throw new Error("not linked");
                n.access = r.j.access_token; n.refresh = r.j.refresh_token || n.refresh; n.exp = expOf(r.j);
                setState(n);
                return n;
            }
            if (r.status === 400 || r.status === 401) { lost(); throw new Error("trakt: renewal refused"); }
            if (s.exp > Date.now()) return s;                  // Trakt away: the old token still works for now
            throw new Error("trakt: renewal HTTP " + r.status);
        }, function (e) { renewing = null; if (s.exp > Date.now()) return s; throw e; });
        return renewing;
    }
    /* One change a second at most (Trakt's rule): the changes wait their turn */
    var queue = Promise.resolve(), lastPost = 0;
    function call(method, path, body, again) {
        var go = function () {
            return fresh().then(function (s) {
                return TV.http(api() + path, { method: method, timeout: 25000, body: body ? JSON.stringify(body) : null,
                    headers: { "Content-Type": "application/json", "trakt-api-version": "2", "trakt-api-key": s.id, "Authorization": "Bearer " + s.access } });
            }).then(function (r) {
                if (r.status === 401 && !again) { var s = state(); if (s) { s.exp = 0; setState(s); } return { retry: true }; }
                if (r.status === 401 || r.status === 403 || r.status === 423) { if (r.status !== 423) lost(); throw Object.assign(new Error("trakt " + r.status), { status: r.status }); }
                var j = null;
                try { j = r.text ? JSON.parse(r.text) : null; } catch (e) {}
                if (r.status >= 400 && r.status !== 404 && r.status !== 409) throw Object.assign(new Error("trakt " + r.status), { status: r.status, j: j });
                return { status: r.status, j: j };
            });
        };
        var p;
        if (method === "GET") p = go();
        else {
            p = queue.then(function () {
                var w = Math.max(0, lastPost + 1100 - Date.now());
                return new Promise(function (res) { setTimeout(res, w); });
            }).then(function () { lastPost = Date.now(); return go(); });
            queue = p.then(null, function () {});
        }
        return p.then(function (r) { return r && r.retry ? call(method, path, body, true) : r; });
    }
    // a list read 250 at a time, to its end
    function all(path) {
        var out = [];
        function page(n) {
            return call("GET", path + (path.indexOf("?") < 0 ? "?" : "&") + "page=" + n + "&limit=250").then(function (r) {
                var got = Array.isArray(r.j) ? r.j : [];
                out = out.concat(got);
                return got.length >= 250 && n < 40 ? page(n + 1) : out;
            });
        }
        return page(1);
    }

    /* A movie or an episode: { req: as Trakt's scrobble names it, tick: as the ticks keep it } */
    function what(item, ep) {
        if (!item || item.kind === "replay") return Promise.resolve(null);
        return tmdbOf(item).then(function (id) {
            if (!id) return null;
            if (ep) {
                if (ep.season == null || ep.episode == null) return null;
                var tick = { show: { ids: { tmdb: id } }, episode: { season: +ep.season, number: +ep.episode } };
                return { req: +ep.tmdb ? { episode: { ids: { tmdb: +ep.tmdb } } } : tick, tick: tick };
            }
            return isSeries(item) ? null : { req: { movie: { ids: { tmdb: id } } }, tick: { movie: { ids: { tmdb: id } } } };
        });
    }

    /* ---------- what you watch, while you watch it (js/osd.js: start, pause, stop) ----------
       Trakt counts a title watched when it stops past 80 %; between 1 and 80 % it keeps where you were */
    function watch(o, event, pos, dur) {
        if (!o || o.noResume || !opt("scrobble")) return;
        var t = o._trakt || (o._trakt = { state: "", what: what(o.item, o.ep) });
        var to = event === "stop" ? (t.state === "start" || t.state === "pause" ? "stop" : "") :
                 event === "pause" ? (t.state === "start" ? "pause" : "") : (t.state === "" || t.state === "pause" ? "start" : "");
        if (!to) return;
        var progress = o.ended ? 100 : dur > 0 ? Math.max(0, Math.min(100, pos / dur * 100)) : 0;
        if (to !== "start" && progress < 1) { if (to === "stop") t.state = "stop"; return; }     // under 1 %: Trakt refuses it
        t.state = to;
        t.what.then(function (w) {
            if (!w) return;
            var b = { progress: Math.round(progress * 100) / 100, app_version: String(TV.VERSION || "") }, k;
            for (k in w.req) b[k] = w.req[k];
            return call("POST", "/scrobble/" + to, b).then(function (r) {
                TV.log("trakt: " + to + " at " + Math.round(progress) + "% (" + r.status + ")");
                if (to === "stop" && progress >= 80 && r.status !== 404) { seenSet(w.tick, true); if (D() && D().ticksChanged) D().ticksChanged(); }
            });
        }).catch(function (e) { TV.log("trakt " + to + ": " + e.message); });
    }

    /* ---------- the ticks: what Trakt says you watched { m: { tmdb: 1 }, s: { tmdb: { "1:2": 1 } } } ---------- */
    function seen(item, ep) {
        if (!item || !opt("ticks")) return false;
        var s = TV.load("traktSeen", null), id;
        if (!s) return false;
        id = tmdbNow(item);
        if (!id) return false;
        if (ep) { var x = s.s && s.s[id]; return !!(x && x[ep.season + ":" + ep.episode]); }
        return !isSeries(item) && !!(s.m && s.m[id]);
    }
    // (2.5.5, #189) the episodes of a series watched on Trakt, { "season:episode": 1 }, or null
    function seenEps(item) {
        var s = item && opt("ticks") ? TV.load("traktSeen", null) : null, id = s && s.s ? tmdbNow(item) : null, x = id ? s.s[id] : null;
        return x && Object.keys(x).length ? x : null;
    }
    function seenSet(w, on) {
        var s = TV.load("traktSeen", null) || { m: {}, s: {} };
        if (w.movie) { if (on) s.m[w.movie.ids.tmdb] = 1; else delete s.m[w.movie.ids.tmdb]; }
        else if (w.show && w.episode) {
            var x = s.s[w.show.ids.tmdb] || (s.s[w.show.ids.tmdb] = {}), k = w.episode.season + ":" + w.episode.number;
            if (on) x[k] = 1; else delete x[k];
        }
        TV.save("traktSeen", s);
    }
    function pullSeen() {
        // the series with their seasons (extended=progress since July 2026; without it, or from an older Trakt, as it comes)
        var shows = all("/sync/watched/shows?extended=progress").catch(function (e) { if (e.status === 400) return all("/sync/watched/shows"); throw e; });
        return Promise.all([all("/sync/watched/movies"), shows]).then(function (rs) {
            var out = { m: {}, s: {} }, noSeasons = 0;
            rs[0].forEach(function (x) { var id = x && x.movie && x.movie.ids && x.movie.ids.tmdb; if (id) out.m[id] = 1; });
            rs[1].forEach(function (x) {
                var id = x && x.show && x.show.ids && x.show.ids.tmdb;
                if (!id) return;
                var e = out.s[id] = {};
                if (!x.seasons) noSeasons++;
                (x.seasons || []).forEach(function (se) { (se.episodes || []).forEach(function (ep) { e[se.number + ":" + ep.number] = 1; }); });
            });
            TV.save("traktSeen", out);
            if (D() && D().ticksChanged) D().ticksChanged();
            TV.log("trakt: " + Object.keys(out.m).length + " movies and " + Object.keys(out.s).length + " series watched" + (noSeasons ? " (" + noSeasons + " without their seasons)" : ""));
        });
    }
    /* Mark as Watched or Unwatched (js/data.js markWatched): the same on Trakt */
    function mark(item, eps, on) {
        if (!linked() || !opt("ticks") || !item) return;
        tmdbOf(item).then(function (id) {
            if (!id) return;
            var b = {}, at = on ? new Date().toISOString() : undefined, seasons = {}, ticks = [];
            if (eps && eps.length) {
                eps.forEach(function (ep) {
                    if (!ep || ep.season == null || ep.episode == null) return;
                    (seasons[ep.season] = seasons[ep.season] || []).push({ number: +ep.episode, watched_at: at });
                    ticks.push({ show: { ids: { tmdb: id } }, episode: { season: +ep.season, number: +ep.episode } });
                });
                if (!ticks.length) return;
                b.shows = [{ ids: { tmdb: id }, seasons: Object.keys(seasons).map(function (n) { return { number: +n, episodes: seasons[n] }; }) }];
            } else {
                if (isSeries(item)) return;
                b.movies = [{ ids: { tmdb: id }, watched_at: at }];
                ticks.push({ movie: { ids: { tmdb: id } } });
            }
            ticks.forEach(function (w) { seenSet(w, on); });
            if (D() && D().ticksChanged) D().ticksChanged();
            return call("POST", on ? "/sync/history" : "/sync/history/remove", b).then(function (r) { TV.log("trakt: " + (on ? "watched" : "unwatched") + " (" + r.status + ")"); });
        }).catch(function (e) { TV.log("trakt mark: " + e.message); });
    }

    /* ---------- My List and the watchlist ----------
       Both sides against what they last agreed (wl): a title new on one side goes to the other, a title taken out of
       one side goes from the other. A title of the watchlist found in no playlist is not added (looked for again next
       time); a title of My List with no TMDB id stays here only. */
    var applying = false;
    /* (3.0, #209) Trakt names a title in English only. A playlist in French has it under its French name: the only copy
       found was another language's, kept under the English one (the Arabic "Harry Potter and the..." on a French profile, its
       Arabic cover in My List), or none at all. The titles not found in your language are looked for again by the name
       TMDB gives them in it; the copies found that way come first. */
    function findMine(kind, list, only) {
        var M = TV.meta;
        return D().findTitles(kind, list, only).then(function (first) {
            var good = {};
            first.forEach(function (x) { if (x._ref && !x.virtual && !(D().foreign && D().foreign(x))) good[+x._ref.id] = 1; });
            var ask = TV.lang === "en" || !M || !M.enabled() || !M.want ? [] : list.filter(function (r) { return r.id && r.t && !good[+r.id]; }).slice(0, TV.SMALL ? 40 : 100);
            if (!ask.length) return first;
            return Promise.all(ask.map(function (r) {
                return new Promise(function (done) {
                    setTimeout(function () { done(null); }, 25000);
                    M.want({ kind: kind === "series" ? "series" : "movie", name: r.t, title: r.t, year: r.y, _ref: { id: r.id } }, function (m) {
                        if (!m || !m.title || +m.tmdbId !== +r.id || TV.smart.fold(m.title) === TV.smart.fold(r.t)) { done(null); return; }
                        var o = {}, k; for (k in r) o[k] = r[k];
                        o.t = m.title; o.o = r.t;
                        done(o);
                    });
                });
            })).then(function (named) {
                named = named.filter(Boolean);
                if (!named.length) return first;
                return D().findTitles(kind, named, true).then(function (more) {
                    // the copies in your language first (findTitles ranks them), the others of the same title after
                    var got = {};
                    more.forEach(function (x) { got[x.id] = 1; });
                    TV.log("trakt: " + more.length + " copies found by their names in " + TV.lang);
                    return more.concat(first.filter(function (x) { return !got[x.id]; }));
                });
            });
        });
    }
    function pullList() {
        return Promise.all([all("/sync/watchlist/movies"), all("/sync/watchlist/shows")]).then(function (rs) {
            var R = {};
            rs[0].forEach(function (x) { var m = x && x.movie; if (m && m.ids && m.ids.tmdb) R["m" + m.ids.tmdb] = { kind: "movies", id: m.ids.tmdb, t: m.title, y: m.year }; });
            rs[1].forEach(function (x) { var m = x && x.show; if (m && m.ids && m.ids.tmdb) R["s" + m.ids.tmdb] = { kind: "series", id: m.ids.tmdb, t: m.title, y: m.year }; });
            return R;
        });
    }
    function syncList() {
        if (!opt("list") || !D() || !D().myList) return Promise.resolve();
        return Promise.all([pullList(), C.localKeys((state() || {}).map)]).then(function (got) {
            var R = got[0], L = got[1].keys, map = got[1].map, s = state(), B = (s && s.wl) || {}, k, adds = [], outs = [], push = { movies: [], shows: [] }, drop = { movies: [], shows: [] };
            if (!s) return;
            for (k in R) if (!B[k] && !L[k]) adds.push(R[k]);                                                           // new on Trakt
            var gone = 0, had = 0;
            for (k in B) had++;
            for (k in B) if (!R[k] && L[k]) { outs = outs.concat(L[k]); gone++; }                                       // taken out on Trakt
            // (2.5) most of a big list gone at once (a Trakt that answered badly, an account emptied): believed when the next sync says it too
            var many = gone > 20 && gone * 2 > had && !s.many;
            if (many) { TV.log("trakt: " + gone + " titles gone from Trakt at once: looked at again before they leave My List"); outs = []; }
            // (2.5) a title Trakt answered "not_found" is not asked again for 30 days, and is never taken as agreed (s.nf)
            var NF = s.nf || {}, nowMs = Date.now();
            for (k in L) if (!B[k] && !R[k] && !(NF[k] && nowMs - NF[k] < 30 * 86400000)) (k.charAt(0) === "s" ? push.shows : push.movies).push({ ids: { tmdb: +k.slice(1) } });   // new here
            for (k in B) if (!L[k] && R[k]) (k.charAt(0) === "s" ? drop.shows : drop.movies).push({ ids: { tmdb: +k.slice(1) } });   // taken out here
            var finds = ["movies", "series"].map(function (kind) {
                var want = adds.filter(function (a) { return a.kind === kind; });
                return want.length ? findMine(kind, want.map(function (a) { return { id: a.id, t: a.t, y: a.y }; })) : Promise.resolve([]);
            });
            return Promise.all(finds).then(function (found) {
                var added = {};
                applying = true;
                try {
                    found[0].concat(found[1]).forEach(function (it) {
                        var r = it._ref || {}, tm = +r.id || +it.tmdb, key = keyOf(it.kind === "series" ? "series" : "movies", tm);
                        if (!tm || added[key] || L[key]) return;
                        added[key] = 1;
                        if (!D().inMyList(it.id)) D().toggleMyList(it.id);
                        map[it.id] = key; L[key] = [it.id];
                    });
                    outs.forEach(function (id) { if (D().inMyList(id)) D().toggleMyList(id); var kk = map[id]; if (kk) delete L[kk]; delete map[id]; });
                } finally { applying = false; }
                var sends = [], pushed = {};
                push.movies.forEach(function (x) { pushed["m" + x.ids.tmdb] = 1; });
                push.shows.forEach(function (x) { pushed["s" + x.ids.tmdb] = 1; });
                var unknown = {};
                if (push.movies.length || push.shows.length) sends.push(call("POST", "/sync/watchlist", push).then(function (r) {
                    var no = (r && r.j && r.j.not_found) || {};
                    (no.movies || []).forEach(function (x) { if (x && x.ids && x.ids.tmdb) unknown["m" + x.ids.tmdb] = 1; });
                    (no.shows || []).forEach(function (x) { if (x && x.ids && x.ids.tmdb) unknown["s" + x.ids.tmdb] = 1; });
                    for (var u in unknown) delete pushed[u];                // Trakt does not have it: not agreed
                }, function (e) {
                    if (e.status === 420) { TV.toast(T("Your Trakt watchlist is full: Trakt's free accounts keep a limited number of titles."), true); pushed = {}; return; }
                    throw e;
                }));
                if (drop.movies.length || drop.shows.length) sends.push(call("POST", "/sync/watchlist/remove", drop));
                return Promise.all(sends).then(function () {
                    var n = state(), wl = {};
                    if (!n) return;
                    for (k in L) if (R[k] || pushed[k]) wl[k] = 1;                          // agreed now: on both sides
                    for (k in B) if (!L[k] && !R[k]) delete wl[k];
                    // a title still in the old agreement but missing there (kept here while a bulk loss waits) stays agreed
                    if (many) for (k in B) if (L[k] && !R[k]) wl[k] = 1;
                    var nf = {};
                    for (k in NF) if (nowMs - NF[k] < 30 * 86400000 && L[k]) nf[k] = NF[k];
                    for (k in unknown) nf[k] = nowMs;
                    n.nf = nf;
                    if (many) n.many = 1; else delete n.many;
                    n.wl = wl; n.map = map;
                    setState(n);
                    TV.log("trakt: My List: " + adds.length + " new on Trakt (" + Object.keys(added).length + " found here), " + outs.length + " taken out, " +
                           (push.movies.length + push.shows.length) + " sent, " + (drop.movies.length + drop.shows.length) + " taken out there");
                });
            });
        });
    }

    /* ---------- (2.3, #123) more of Trakt: its recommendations, its calendar, your history elsewhere, where you stopped ----------
       Read with the rest (run below): the history when Trakt says you watched something, the pauses when you paused
       something, the recommendations and the calendar every 12 hours. Kept for this profile ("traktMore", js/core.js),
       as Trakt's TMDB ids, titles and years; the titles your playlists have are found when Home or Series asks (titles). */
    var MORE_MS = 12 * 3600000;
    function more() { return TV.load("traktMore", null) || {}; }
    function setMore(k, v) { var m = more(); m[k] = v; TV.save("traktMore", m); }
    function refOf(k, x) { return x && x.ids && +x.ids.tmdb ? { k: k, id: +x.ids.tmdb, t: x.title || "", y: +x.year || 0 } : null; }
    function arr(r) { return r && Array.isArray(r.j) ? r.j : []; }
    // Trakt's recommendations for this account, movies and series one after the other (what you watched and keep left out)
    function pullRecs() {
        var q = "?limit=50&ignore_collected=true&ignore_watchlisted=true";
        return Promise.all([call("GET", "/recommendations/movies" + q), call("GET", "/recommendations/shows" + q)]).then(function (rs) {
            var a = arr(rs[0]).map(function (x) { return refOf("m", x && x.movie || x); }).filter(Boolean), b = arr(rs[1]).map(function (x) { return refOf("s", x && x.show || x); }).filter(Boolean), out = [];
            for (var i = 0; i < a.length || i < b.length; i++) { if (a[i]) out.push(a[i]); if (b[i]) out.push(b[i]); }
            setMore("recs", { at: Date.now(), list: out });
            TV.log("trakt: " + out.length + " recommendations");
        });
    }
    // the episodes of your series from 7 days ago to 59 days ahead (Trakt gives 33 days at most per question)
    function pullCal() {
        function day(d) { return new Date(Date.now() + d * 86400000).toISOString().slice(0, 10); }
        return Promise.all([call("GET", "/calendars/my/shows/" + day(-7) + "/33"), call("GET", "/calendars/my/shows/" + day(26) + "/33")]).then(function (rs) {
            var out = [], seen = {};
            arr(rs[0]).concat(arr(rs[1])).forEach(function (x) {
                var s = refOf("s", x && x.show), e = x && x.episode, when = Date.parse((x && x.first_aired) || "");
                if (!s || !e || !when || seen[s.id + ":" + e.season + ":" + e.number]) return;
                seen[s.id + ":" + e.season + ":" + e.number] = 1;
                s.s = +e.season; s.e = +e.number; s.when = when;
                out.push(s);
            });
            setMore("cal", { at: Date.now(), list: out });
            TV.log("trakt: " + out.length + " episodes in the calendar");
        });
    }
    // what you watched lately, here or anywhere else: each title once, the latest first
    function pullHist() {
        return call("GET", "/sync/history?page=1&limit=100").then(function (r) {
            var out = [], seen = {};
            arr(r).forEach(function (x) {
                var at = Date.parse((x && x.watched_at) || ""), t = x && (x.type === "movie" ? refOf("m", x.movie) : x.type === "episode" ? refOf("s", x.show) : null);
                if (!t || !at || seen[t.k + t.id]) return;
                seen[t.k + t.id] = 1; t.at = at;
                out.push(t);
            });
            setMore("hist", { at: Date.now(), list: out.slice(0, 30) });
            TV.log("trakt: " + out.length + " titles in the history");
        });
    }
    /* Where Trakt says you stopped in another app: Continue Watching takes it, for the titles your playlists have. Each
       pause once (its id and time are kept), so a title you took out of Continue Watching does not come back. APL TV's
       own pauses are no newer than its own resume point: left. A media server's titles are left to it (js/media.js).
       Its length from Trakt (extended=full), else the title has none here and is left too (no guessed resume point). */
    function pullPlayback() {
        return call("GET", "/sync/playback?extended=full&limit=40").then(function (r) {
            var m = more(), used = m.pbUsed || {}, keep = {}, todo = [], d = D();
            arr(r).forEach(function (x) {
                var k = x && x.id + "@" + x.paused_at;
                if (!x || !x.paused_at || !(+x.progress > 0)) return;
                keep[k] = 1;
                if (!used[k] && todo.length < 12) todo.push(x);
            });
            setMore("pbUsed", keep);
            if (!todo.length || !d || !d.findTitles || !d.syncResumes) return;
            function refs(type) { return todo.filter(function (x) { return x.type === type; }).map(function (x) { return refOf("", type === "movie" ? x.movie : x.show); }).filter(Boolean); }
            return Promise.all([findMine("movies", refs("movie"), true), findMine("series", refs("episode"), true)]).then(function (f) {
                var out = [], eps = 0;
                function mine(list, id) { for (var i = 0; i < list.length; i++) { var it = list[i], s = d.sourceOf && d.sourceOf(it); if (+(it._ref && it._ref.id) === id && !(s && (s.type === "jellyfin" || s.type === "plex"))) return it; } return null; }
                function newer(key, at) { var e = d.resumeOf(key); return !e || e.at < at - 300000; }
                return Promise.all(todo.map(function (x) {
                    var at = Date.parse(x.paused_at), p = +x.progress / 100;
                    if (x.type === "movie" && x.movie && x.movie.ids) {
                        var it = mine(f[0], +x.movie.ids.tmdb), dur = (+x.movie.runtime || 0) * 60, pos = Math.round(dur * p);
                        if (it && dur && pos >= d.BEGUN && !d.finished(pos, dur, true) && newer(it.id, at)) out.push({ key: it.id, at: at, item: it.id, pos: pos, dur: dur });
                        return null;
                    }
                    var sh = x.type === "episode" && x.show && x.show.ids && mine(f[1], +x.show.ids.tmdb), e = x.episode;
                    if (!sh || !e || eps >= 5 || !newer(sh.id, at)) return null;
                    eps++;                                          // (each one asks the provider for the series' episodes)
                    return d.seriesInfo(sh).then(function (info) {
                        var list = (info && info.seasons && info.seasons[e.season]) || [], ep = null;
                        list.forEach(function (y) { if (+y.episode === +e.number) ep = ep || y; });
                        var len = (+e.runtime || 0) * 60 || +(ep && ep.dur) || 0, at2 = Math.round(len * p);
                        if (!ep || !len || at2 < d.BEGUN || d.finished(at2, len, false)) return;
                        var label = T("S{s} E{e}", { s: e.season, e: e.number }) + ((ep.title || e.title) ? " · " + (ep.title || e.title) : "");
                        out.push({ key: sh.id + "|" + ep.id, at: at, item: sh.id, ep: ep.id, pos: at2, dur: len, epLabel: label });
                        out.push({ key: sh.id, at: at, item: sh.id, ep: ep.id, pos: at2, dur: len, epLabel: label, series: true });
                    }, function () {});
                })).then(function () {
                    if (out.length) d.syncResumes(out);
                    TV.log("trakt: " + todo.length + " pauses read, " + out.length + " resume points taken");
                });
            });
        });
    }
    /* The titles of one of these lists your playlists have, in Trakt's order: [{ it, ref }] (ref: its date, its episode).
       Found once per list and per catalog. "recs" also takes what your Stremio addons play (as TMDB's rows do). */
    var finds = {}, catGen = 0;
    function titles(name) {
        var m = more()[name], d = D();
        if (!linked() || (name === "hist" && !opt("history")) || !m || !m.list || !m.list.length || !d || !d.findTitles || !d.catalog || !d.catalog()) return Promise.resolve([]);
        var f = finds[name];
        if (f && f.at === m.at && f.gen === catGen) return f.p;
        var only = name !== "recs", refs = m.list.map(function (x) { var r = {}, k; for (k in x) r[k] = x[k]; return r; });
        var p = Promise.all([findMine("movies", refs.filter(function (x) { return x.k === "m"; }), only), findMine("series", refs.filter(function (x) { return x.k === "s"; }), only)]).then(function (rs) {
            var by = {}, out = [];
            rs[0].forEach(function (it) { var id = it._ref && +it._ref.id; if (id && !by["m" + id]) by["m" + id] = it; });
            rs[1].forEach(function (it) { var id = it._ref && +it._ref.id; if (id && !by["s" + id]) by["s" + id] = it; });
            refs.forEach(function (x) { var it = by[x.k + x.id]; if (it) out.push({ it: it, ref: x }); });
            return out;
        }, function () { return []; });
        finds[name] = { at: m.at, gen: catGen, p: p };
        return p;
    }
    function listOf(name) { var m = more()[name]; return linked() && m && m.list ? m : null; }
    function doneAct(k, v) { var n = state(); if (n) { n.acts = n.acts || {}; n.acts[k] = v; setState(n); } }

    /* ---------- when: at start, every 15 minutes, back on screen, a moment after My List changes ----------
       Trakt's last changes are read first: the lists are read again only when they changed there (or here) */
    var timer = null, busy = null, again = false, lastRun = 0, dirty = false, catalogReady = false;
    function later(ms) { clearTimeout(timer); timer = setTimeout(run, ms); }
    function run() {
        clearTimeout(timer); timer = null;
        if (!linked()) return Promise.resolve();
        if (busy) { again = true; return busy; }
        lastRun = Date.now();
        var s = state(), acts = s.acts || {}, local = dirty;
        dirty = false;
        busy = call("GET", "/sync/last_activities").then(function (r) {
            var a = r.j || {}, jobs = [],
                wlAt = [a.watchlist && a.watchlist.updated_at, a.movies && a.movies.watchlisted_at, a.shows && a.shows.watchlisted_at].join("|"),
                seenAt = [a.movies && a.movies.watched_at, a.episodes && a.episodes.watched_at].join("|");
            // My List waits for the playlists: a list read before them would look empty
            if (opt("list") && catalogReady && (local || wlAt !== acts.wl)) jobs.push(syncList().then(function () { var n = state(); if (n) { n.acts = n.acts || {}; n.acts.wl = wlAt; setState(n); } }));
            else if (local && !catalogReady) dirty = true;
            if (opt("ticks") && seenAt !== acts.seen) jobs.push(pullSeen().then(function () { var n = state(); if (n) { n.acts = n.acts || {}; n.acts.seen = seenAt; setState(n); } }));
            // (2.3, #123) each on its own: one Trakt refuses does not stop the others
            var pbAt = [a.movies && a.movies.paused_at, a.episodes && a.episodes.paused_at].join("|"), m = more(), mine = [];
            function job(p, k, v) { mine.push(p.then(function () { if (k) doneAct(k, v); }, function (e) { TV.log("trakt " + (k || "more") + ": " + e.message); })); }
            if (opt("history") && seenAt !== acts.hist) job(pullHist(), "hist", seenAt);
            if (opt("history") && catalogReady && pbAt !== acts.pb) job(pullPlayback(), "pb", pbAt);
            if (!m.recs || Date.now() - m.recs.at > MORE_MS || seenAt !== acts.recs) job(pullRecs(), "recs", seenAt);
            if (!m.cal || Date.now() - m.cal.at > MORE_MS) job(pullCal());
            if (mine.length) jobs.push(Promise.all(mine).then(function () { if (D() && D().ticksChanged) D().ticksChanged(); }));
            return Promise.all(jobs);
        }).catch(function (e) { TV.log("trakt sync: " + e.message); dirty = dirty || local; }).then(function () {
            busy = null;
            if (again) { again = false; later(3000); }
            else if (linked()) later(15 * 60000);
        });
        return busy;
    }
    function start() {
        if (!D() || !D().onChange) return;
        catalogReady = !!(D().catalog && D().catalog());
        D().onChange(function (what) {
            if (what === "mylist" && !applying && linked() && opt("list")) { dirty = true; later(3000); }
            if (what === "catalog" && !catalogReady) { catalogReady = true; if (linked()) later(6000); }
            if (what === "catalog") catGen++;                 // (2.3) the lists' titles found again in the new catalog
        });
        document.addEventListener("visibilitychange", function () { if (!document.hidden && linked() && Date.now() - lastRun > 5 * 60000) later(1500); });
        if (linked()) later(10000);
    }

    TV.trakt = {
        linked: linked, opt: opt, setOpt: setOpt, user: function () { var s = state(); return (s && s.user) || null; },
        startLink: startLink, unlink: unlink, syncNow: function () { dirty = true; return run(); },
        watch: watch, seen: seen, seenEps: seenEps, mark: mark,
        // (2.3, #123) Home's "Recommended by Trakt", Series > Calendar, Because You Watched and Top Picks (js/home.js, js/vod.js)
        titles: titles, list: listOf,
        // (2.5) js/passport.js: all you watched, [movies, series], with their year and country
        watched: function () { return Promise.all([all("/sync/watched/movies?extended=full"), all("/sync/watched/shows?extended=full")]); }
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else setTimeout(start, 0);
})(window);

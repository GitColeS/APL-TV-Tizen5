/* ============================================================
   data.js: your playlists, turned into one tidy catalog.
   Sources: M3U playlists, Xtream accounts, Stalker portals and media
   servers: Jellyfin, Emby, Plex (several allowed).
   An M3U address that is really an Xtream one (get.php?username=…)
   becomes an Xtream source: you get covers, plots and the TV guide.
   Catalog (kept in IndexedDB, refreshed every 6 hours in the background):
     live:   categories + channels (number, logo, guide id, quality,
             variants of one channel put together)
     movies: categories + movies (cover, year, rating, date added)
     series: categories + series (M3U episodes grouped into shows)
   Also here: favorites, "My List", recent channels, resume points.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, S = TV.smart, T = TV.t;
    var MAX_AGE = (TV.SMALL ? 24 : 6) * 3600 * 1000;    // a device with little memory: once a day (core.js TV.SMALL)
    /* (#179) Each playlist: how often it is read again by itself (every: hours; 0 only when asked), Automatic when not
       chosen; and what is not taken from it at all (skip: { live, movies, series }): neither asked, nor kept, nor shown */
    function maxAge(s) { return typeof s.every === "number" ? (s.every > 0 ? s.every * 3600000 : Infinity) : MAX_AGE; }
    function skipped(s, k) { return !!(s && s.skip && s.skip[k]); }
    function none(k) { return k === "live" ? { cats: [], chans: [] } : { cats: [], items: [] }; }
    var CATALOG_V = 2;          // raise it when smart.js reads names differently: catalogs are then refreshed

    /* ---------- sources ---------- */
    // (3.0) a store's package has no debrid service: one the account brings from another screen is kept, never shown
    function notDebrid(s) { return !s || s.type !== "debrid"; }
    function sources() { var l = TV.load("sources", []) || []; return TV.NO_TORRENTS ? l.filter(notDebrid) : l; }
    /* Watched: 94 % of an episode; a movie in its last 10 minutes or past 90 % (#42: leaving a movie in its end credits,
       9 minutes long, kept it in Continue Watching) */
    function finished(pos, dur, movie) { return !!dur && (pos > dur * (movie ? 0.9 : 0.94) || (movie && dur > 40 * 60 && dur - pos <= 10 * 60)); }
    function saveSources(list) { TV.save("sources", TV.NO_TORRENTS ? list.concat((TV.load("sources", []) || []).filter(function (s) { return !notDebrid(s); })) : list); }
    /* (2.4, #119, Reddit 19/12: two subscriptions, two profiles) A profile's own playlists: "srcs" on the profile (Manage
       Profiles > Playlists, or a playlist's Profiles), synced with the profiles. None: every playlist, as before. Only
       those are read, shown and searched on that profile, with its own hidden categories and their order (core.js); a
       profile none of whose playlists is on this screen sees them all, never an empty APL TV. */
    function profileSrcs(p) { p = p || (TV.profiles && TV.profiles.current()); return p && Array.isArray(p.srcs) && p.srcs.length ? p.srcs : null; }
    // the same, for this screen: null when none of them is here (it sees them all here)
    function profileSrcsHere(p) { var l = profileSrcs(p); return l && sources().some(function (x) { return l.indexOf(x.id) >= 0; }) ? l : null; }
    function forProfile(src, p) {
        var l = profileSrcs(p);
        if (!l || !src) return true;
        if (l.indexOf(src.id) >= 0) return true;
        return !sources().some(function (x) { return l.indexOf(x.id) >= 0; });
    }
    /* ids: the playlists that profile sees here (null or all of them: every playlist, the field goes). The ones of
       another screen this one does not have (their mark, js/account.js) stay: chosen there, they count there */
    function setProfileSrcs(pid, ids) {
        var all = sources().map(function (x) { return x.id; }), p = TV.profiles.list().filter(function (x) { return x.id === pid; })[0];
        var away = ((p && p.srcs) || []).filter(function (id) { return all.indexOf(id) < 0; });
        ids = (ids || []).filter(function (id, i, l) { return all.indexOf(id) >= 0 && l.indexOf(id) === i; });
        TV.profiles.update(pid, { srcs: ids.length && (ids.length < all.length || away.length) ? ids.concat(away) : null });
    }

    function normServer(s) {
        s = String(s || "").trim().replace(/\s+/g, "");
        if (!s) return "";
        if (!/^https?:\/\//i.test(s)) s = "http://" + s;
        s = s.replace(/\/(player_api\.php|get\.php|xmltv\.php|panel_api\.php|c\/?)(\?.*)?$/i, "").replace(/\/+$/, "");
        return s;
    }
    /* An M3U address from an Xtream panel: get.php?username=U&password=P */
    function xtreamFromUrl(url) {
        var m = String(url || "").match(/^(https?:\/\/[^\/?#]+(?:\/[^?#]*?)?)\/get\.php\?(.*)$/i);
        if (!m) return null;
        var q = {};
        m[2].split("&").forEach(function (kv) { var p = kv.split("="); q[decodeURIComponent(p[0] || "").toLowerCase()] = decodeURIComponent((p[1] || "").replace(/\+/g, " ")); });
        if (!q.username || !q.password) return null;
        return { server: m[1], user: q.username, pass: q.password };
    }

    /* (2.5.5, #191) An M3U playlist from a file, not from an address: its text is kept on this screen ("m3ufile:<id>"),
       read again when the lists are made again; src.file is the file's name. It stays on this screen (js/account.js). */
    var fileText = {};
    function keepFile(id, text) { fileText[id] = text; return TV.idb.set("m3ufile:" + id, text).then(function (ok) { if (ok === true) delete fileText[id]; }, function () {}); }      // (not kept: until APL TV closes)
    function readFile(src) {
        return (fileText[src.id] !== undefined ? Promise.resolve(fileText[src.id]) : TV.idb.get("m3ufile:" + src.id)).then(function (t) {
            if (typeof t !== "string" || !t) throw new Error(T("The file of this playlist is no longer on this screen. Choose it again in the playlist's page."));
            return t;
        });
    }
    // another file for the same playlist: its favorites, order and names stay
    function changeFile(id, name, text) { updateSource(id, { file: name, error: "" }); return keepFile(id, text); }
    function addSource(src) {
        var list = sources(), text = src.text;
        delete src.text;
        if (src.type === "m3u" && !src.file) {
            var x = xtreamFromUrl(src.url);
            var ua = src.ua;                    // (2.5, #130) its User Agent kept
            if (x) { src = { type: "xtream", name: src.name, server: x.server, user: x.user, pass: x.pass, epg: src.epg || "" }; if (ua) src.ua = ua; }
        }
        if (src.type === "xtream") src.server = normServer(src.server);
        if (src.type === "m3u") src.url = String(src.url || "").trim();
        if (src.type === "stalker" && TV.stalker) { src.portal = TV.stalker.normPortal(src.portal); src.mac = TV.stalker.normMac(src.mac) || String(src.mac || "").trim(); }
        if (src.type === "jellyfin" && TV.media) { src.server = TV.media.normServer(src.server); if (!String(src.name || "").trim()) src.autoName = true; }
        src.id = src.id || TV.uid();
        if (src.file) { src.url = ""; keepFile(src.id, text); if (!String(src.name || "").trim()) src.name = String(src.file).replace(/\.[a-z0-9]{2,5}$/i, ""); }
        // (2.4) added on a profile with its own playlists: one of them
        var mine = profileSrcsHere();
        if (mine && TV.profiles) TV.profiles.update(TV.profiles.current().id, { srcs: mine.concat([src.id]) });
        if (src.type === "stremio" && !String(src.name || "").trim()) src.name = "Stremio";
        if (src.type === "free" && !String(src.name || "").trim()) src.name = T("Public Domain Movies");
        src.name = String(src.name || "").trim() || hostName(src.type === "xtream" || src.type === "jellyfin" ? src.server : src.type === "stalker" ? src.portal : src.url) || T("My playlist");
        list.push(src);
        saveSources(list);
        return src;
    }
    function hostName(u) { var m = String(u || "").match(/^https?:\/\/([^\/:?#]+)/i); return m ? m[1].replace(/^www\./, "") : ""; }
    function removeSource(id) {
        keepAllNames();                         // (2.3) the names of what you keep, while its channels and titles are still here
        /* (2.4) in a profile's own playlists, its mark takes its place: deleted on this screen only, the other screens
           keep it (js/account.js marks); here, a profile with none of its playlists left sees them all */
        var gone = sources().filter(function (s) { return s.id === id; })[0], mk = gone && gone.type !== "folder" && TV.account && TV.account.markOf ? TV.account.markOf(gone) : null;
        if (TV.profiles) TV.profiles.list().forEach(function (p) {
            if (!p.srcs || p.srcs.indexOf(id) < 0) return;
            var l = p.srcs.map(function (x) { return x === id ? mk : x; }).filter(function (x, i, a) { return !!x && a.indexOf(x) === i; });
            TV.profiles.update(p.id, { srcs: l.length ? l : null });
        });
        saveSources(sources().filter(function (s) { return s.id !== id; }));
        // (2.4.2) and the copy its helper kept of its movies and series
        ["movies", "series"].forEach(function (k) { var p = cats[id] && cats[id][k]; if (p && p.capped && p.capped.helper && TV.helper && TV.helper.xq) TV.helper.xq({ store: p.capped.helper, op: "drop" }, k); });
        TV.idb.del("cat:" + id); dropVod("catm:" + id); dropVod("cats:" + id); TV.idb.del("epg:" + id);
        if (gone && gone.file) TV.idb.del("m3ufile:" + id);
        delete cats[id];
        if (gone && gone.folder && TV.folders) TV.folders.drop(gone.folder);          // (3.1) js/folders.js
        rebuild();
    }
    function updateSource(id, patch) {
        var list = sources();
        list.forEach(function (s) { if (s.id === id) Object.keys(patch).forEach(function (k) { s[k] = patch[k]; }); });
        saveSources(list);
    }

    /* ---------- Xtream ---------- */
    /* A channel's logo as the server gives it: some give "/images/x.png" or "//host/x.png", read against the server
       (#66: no logo at all on an Xtream source that other apps show with logos) */
    function absLogo(u, server) {
        u = String(u || "").trim();
        if (!u || /^(https?:|data:)/i.test(u)) return u;
        if (/^\/\//.test(u)) return "http:" + u;
        var o = /^(https?:\/\/[^\/?#]+)/i.exec(server || "");
        return o ? o[1] + (u.charAt(0) === "/" ? "" : "/") + u : u;
    }
    /* (2.1.3, Reddit) Backup servers: the other addresses a provider gives for the same account (Settings > the playlist >
       Backup Servers). The one that answered last is used first, on this screen only; when it doesn't answer (the lists,
       or a channel or a video that cuts out), the next one, then the next. An M3U playlist: its other addresses, for the list */
    var srvNow = null;
    function servers(src) { return [src.type === "m3u" ? src.url : src.server].concat((src.backups || []).filter(Boolean)); }
    function baseOf(src) {
        if (!src || !src.backups || !src.backups.length) return src && (src.type === "m3u" ? src.url : src.server);
        srvNow = srvNow || TV.load("srvNow", {}) || {};
        var b = srvNow[src.id], all = servers(src);
        return b && all.indexOf(b) >= 0 ? b : all[0];
    }
    function useServer(src, b) {
        srvNow = srvNow || TV.load("srvNow", {}) || {};
        if (b === servers(src)[0]) delete srvNow[src.id]; else srvNow[src.id] = b;
        TV.save("srvNow", srvNow);
    }
    /* the next server after the one in use that tried{} doesn't have, now in use; null when none is left */
    function nextServer(src, tried) {
        if (!src || (src.type !== "xtream" && src.type !== "m3u") || !src.backups || !src.backups.length) return null;
        var all = servers(src), now = baseOf(src), at = Math.max(0, all.indexOf(now));
        tried[now] = 1;
        for (var i = 1; i < all.length; i++) {
            var b = all[(at + i) % all.length];
            if (!tried[b]) { tried[b] = 1; useServer(src, b); TV.log("playlist " + src.name + ": server " + (all.indexOf(b) ? "backup " + all.indexOf(b) : "main") + " tried"); return b; }
        }
        return null;
    }
    /* a stream that cut out: its address on the next server, when the playlist has backups (live.js, osd.js); null when
       it isn't one of the server's addresses or none is left */
    function urlAgain(item, url, tried) {
        var src = item && sourceOf(item);
        if (!src || src.type !== "xtream" || !src.backups || !src.backups.length) return null;
        var now = baseOf(src);
        if (String(url || "").indexOf(now + "/") !== 0) return null;
        var b = nextServer(src, tried);
        return b ? b + String(url).slice(now.length) : null;
    }
    function xApiUrl(src, action, extra) {
        var u = baseOf(src) + "/player_api.php?username=" + encodeURIComponent(src.user) + "&password=" + encodeURIComponent(src.pass);
        if (action) u += "&action=" + action;
        if (extra) u += "&" + extra;
        return u;
    }
    function xApi(src, action, extra) {
        // the full lists of a big account (100,000 movies) can take minutes to arrive on a TV
        return TV.fetchJSON(xApiUrl(src, action, extra), { provider: true, timeout: !action ? 20000 : /_streams$|^get_series$/.test(action) ? 240000 : 90000 });
    }
    /* (2.0.3) A big list (channels, movies, series) read by the helper, which keeps only the fields used here (a fifth of
       the text, never all of it in the page at once); the page asks itself as before when the helper cannot */
    /* noPage (2.1): a big playlist's movies or series on a Samsung or LG TV are never read by the page itself (300,000
       titles closed APL TV, crash reports of 2.0.2 and 2.0.3): the helper failing, the ones from before stay (took()) */
    function xBig(src, action, kind, how, noPage, each, keep) {
        var h = TV.helper && TV.helper.xlist ? TV.helper.xlist(xApiUrl(src, action), kind, each, keep) : Promise.resolve(null);
        return h.then(function (j) {
            // (2.1) why the helper did not read it (js/helper.js xlistMiss): "old" (no /xlist), "down", "error"
            var miss = j ? "" : TV.helper && TV.helper.xlistMiss ? TV.helper.xlistMiss() : "none";
            if (how) how.miss = miss;
            if (j) TV.log("list " + kind + " through the helper: " + (j.streamed !== undefined ? j.streamed + ", made into titles as they came" : j.rows.length));
            if (!j && noPage) throw new Error("the helper could not read it (" + miss + ")");
            return j || xApi(src, action);
        });
    }
    function isList(x) { return Array.isArray(x) || !!(x && Array.isArray(x.rows)); }
    /* (2.0.3) A list's items one by one, in slices of about 15 ms (200,000 movies at once: seconds without an answer to
       the remote); a list from the helper read through one object filled again for each row (fn keeps nothing of it).
       (2.4.2) free: each item let go once read (the list is read for the last time): not all of them held to the end */
    function eachSliced(list, fn, free) {
        var rows = list && list.rows, keys = list && list.fields, arr = rows || (Array.isArray(list) ? list : []), i = 0, o = {};
        return new Promise(function (done) {
            (function part() {
                var t0 = Date.now();
                for (; i < arr.length; i++) {
                    if ((i & 255) === 255 && Date.now() - t0 > 15) break;
                    if (rows) { var r = arr[i]; for (var k = 0; k < keys.length; k++) o[keys[k]] = r[k]; fn(o); }
                    else fn(arr[i]);
                    if (free) arr[i] = null;
                }
                if (i < arr.length) setTimeout(part, 0); else done();
            })();
        });
    }
    /* The account from the server in use, else from its backups one after the other (not when the server refused the
       account itself: the backups would say the same) */
    function xAuth(src, tried) {
        tried = tried || {};
        return xAuth1(src).then(null, function (e) {
            if (e && e.account) throw e;
            if (!nextServer(src, tried)) { if (src.backups && src.backups.length) useServer(src, servers(src)[0]); throw e; }
            TV.toast(T("{name}: its server doesn't answer, a backup server is tried", { name: src.name }), true);
            return xAuth(src, tried);
        });
    }
    function xAuth1(src) {
        return xApi(src, "").then(function (j) {
            var ui = j && j.user_info;
            var no;
            if (!ui || String(ui.auth) !== "1") { no = new Error(T("The server refused this username or password.")); no.account = true; throw no; }
            if (ui.status && !/^active$/i.test(ui.status)) {
                var exp = ui.exp_date ? new Date(ui.exp_date * 1000).toLocaleDateString(TV.locale) : "";
                // (3.8.1) ended: in the page's own words, not the server's "Expired"
                no = new Error(exp && ui.exp_date * 1000 < Date.now() ? T("Subscription ended {d}", { d: exp }) + "." : exp ? T("This subscription is {status} (end: {date}).", { status: ui.status, date: exp }) : T("This subscription is {status}.", { status: ui.status }));
                no.account = true; throw no;
            }
            return j;
        });
    }
    /* (2.4.4) A movie its provider refuses under every player's name: what the account itself says now, in a sentence with
       what to do. "": nothing to say (not an Xtream account) */
    function whyRefused(item) {
        var src = sourceOf(item);
        if (!src || src.type !== "xtream") return Promise.resolve("");
        return xAuth1(src).then(function (j) {
            var u = j.user_info || {}, max = +u.max_connections || 0, on = parseInt(u.active_cons, 10) || 0;
            TV.log("the account now: active, " + on + " of " + (max || "?") + " connections in use");
            return max && on >= max ? T("Too many screens are using this account right now. Close it on another screen, wait a minute, then try again.")
                : T("Your subscription is active and no other screen uses it, but your provider's movie server refuses APL TV. Ask your provider, and try without a VPN if you use one.");
        }, function (e) { TV.log("the account now: " + (e && e.message)); return e && e.account ? e.message + " " + T("Ask your provider about it.") : ""; });
    }
    /* (3.8.1) A channel that doesn't start: the account itself has ended, or was stopped? Asked at its first failure and kept two
       minutes. The sentence to show, or "" (it is fine, it didn't answer, not an Xtream account) */
    var endedAt = {};
    function accountEnded(item) {
        var src = sourceOf(item), k = src && src.id, was = endedAt[k];
        if (!src || src.type !== "xtream") return Promise.resolve("");
        if (was && Date.now() - was.at < 120000) return was.p;
        endedAt[k] = { at: Date.now(), p: xAuth1(src).then(function () { return ""; }, function (e) { if (!(e && e.account)) return ""; TV.log("the account now: " + e.message); return e.message; }) };
        return endedAt[k].p;
    }
    function xUrl(src, kind, id, ext) {
        var p = baseOf(src) + "/" + kind + "/" + encodeURIComponent(src.user) + "/" + encodeURIComponent(src.pass) + "/" + id;
        return p + "." + (ext || "ts");
    }

    function catList(raw, srcId, kind) {
        return (raw || []).map(function (c) {
            var info = S.category(c.category_name || c.name || "");
            return { id: srcId + ":" + c.category_id, name: info.name, raw: info.raw, tag: info.tag, lang: info.lang, adult: info.adult, kind: kind, count: 0 };
        });
    }

    /* (2.4.2) An Xtream playlist's titles made from its rows: at its loading (loadXtream), and for the ones the helper
       keeps, when a category or Search asks for them (rowTitles) */
    function xTitleFns(src, shared) {
        /* (2.0.3) one string for each category and each file type, shared by all their items: 300,000 items had as many
           copies of "<source>:<category>" (about 10 MB of a big account's memory) */
        shared = shared || {};
        function catKey(id) { var k = "c" + id; return shared[k] || (shared[k] = src.id + ":" + id); }
        function one(v) { if (!v) return v; var k = "x" + v; return shared[k] || (shared[k] = String(v)); }
        /* A movie (a series) from the provider's item: the provider's year first, then one in the name (#60); its TMDB id
           kept, to tell a remake of the same name (#61). (2.1.2) the provider's year said for every film (dropY): the
           name's own year, if it has one, instead */
        function movieY(m) { return yearOf(m.year || m.releaseDate || m.release_date); }
        function movieOf(m, dropY) {
            if (!m || S.isSeparator(m.name)) return null;
            var t = S.title(m.name), tm = parseInt(m.tmdb || m.tmdb_id, 10), py = movieY(m);
            return {
                id: src.id + "|m" + m.stream_id, src: src.id, sid: m.stream_id, kind: "movie", name: m.name, title: t.title !== m.name ? t.title : undefined, year: (py !== dropY ? py : 0) || t.year,
                tmdb: tm > 0 ? tm : undefined,
                poster: m.stream_icon || "", cat: catKey(m.category_id), rating: parseFloat(m.rating) || 0, added: parseInt(m.added, 10) || 0, ext: one(m.container_extension) || "mp4"
            };
        }
        // (2.1.2) a year from the provider (none in the name) said for every series (dropY): left out
        function seriesY(s) { var py = parseInt(String(s.releaseDate || s.release_date || "").slice(0, 4), 10) || 0; return py && !S.title(s.name).year ? py : 0; }
        function seriesOf(s, dropY) {
            if (!s || S.isSeparator(s.name)) return null;
            var t = S.title(s.name), py = parseInt(String(s.releaseDate || s.release_date || "").slice(0, 4), 10) || 0;
            return {
                id: src.id + "|s" + s.series_id, src: src.id, seriesId: s.series_id, kind: "series", name: s.name, title: t.title !== s.name ? t.title : undefined, year: t.year || (py !== dropY ? py : 0),
                poster: s.cover || "", cat: catKey(s.category_id), rating: parseFloat(s.rating) || 0,
                added: parseInt(s.last_modified, 10) || 0,
                // the helper sends the first picture alone (2.0.3), the provider a list
                backdrop: (Array.isArray(s.backdrop_path) ? s.backdrop_path[0] : s.backdrop_path) || undefined
            };
        }
        return { catKey: catKey, one: one, movieY: movieY, movieOf: movieOf, seriesY: seriesY, seriesOf: seriesOf };
    }
    /* liveOnly (a device with little memory, the automatic refresh): its channels only, the movies and series from before
       stay. Reading 100,000 movies again while the old ones are still in memory is what Android stopped the page for. */
    function loadXtream(src, progress, liveOnly) {
        var prevC = cats[src.id], hadVod = !!(prevC && prevC.movies && prevC.series && (prevC.movies.items.length || prevC.series.items.length)), keepVod = !!(liveOnly && hadVod);
        var out = { id: src.id, v: CATALOG_V, at: Date.now(), type: "xtream", live: { cats: [], chans: [] }, movies: { cats: [], items: [] }, series: { cats: [], items: [] }, failed: {} };
        var liveHow = {}, keptWhy = "", noPage = hadVod && (TV.TIZEN || TV.WEBOS) && !prevC.unfinished && big(prevC);
        function lists(what) {
            return function (r) {
                if (!isList(r[1])) throw new Error(r[1] && r[1].error ? String(r[1].error) : T("no list"));
                if (!Array.isArray(r[0])) r[0] = [];
                return r;
            };
        }
        function lost(what) { return function (e) { TV.log(what + ": " + e.message); out.failed[what] = e.message; return [[], []]; }; }
        var xf = xTitleFns(src), catKey = xf.catKey, one = xf.one, movieY = xf.movieY, movieOf = xf.movieOf, seriesY = xf.seriesY, seriesOf = xf.seriesOf;
        /* (2.4.2) A refresh: a movie or a series that came again unchanged keeps its object from before, instead of a
           second one held next to it until the end. Crash reports #300 #275 #246 #242 #268 #227: Samsung and LG TVs
           closed while a refresh read 190,000 to 250,000 movies and series again ("list movies / series through the
           helper"), the ones on screen still in memory (the page at 242 of its 347 MB). A new object only for what
           changed (its year already final: addedYear, below). */
        /* (2.4.2) and a new one made small (js/titles.js): about 150 bytes instead of 420 (crash reports #152 to #307) */
        function reuser(kind) {
            var by = merged && merged[kind] && merged[kind].byId, F = FIELDS[kind], n = 0, all = 0, make = TV.titles.maker(src.id, kind);
            function fn(x) {
                all++;
                var o = by && by.get(x.id);
                if (o && o.src === src.id && sameItem(o, x, F)) { n++; return o; }
                return make(x);
            }
            fn.said = function () { if (n) TV.log(kind + " of " + src.name + ": " + n + " of " + all + " as before, kept (not made again)"); };
            return fn;
        }
        /* (2.4.2) The helper's rows made into titles as they come (js/helper.js xlist): not all of them in memory first, then
           the titles (a million movies: some 400 MB of rows; the first load and the daily refresh of a big playlist closed
           Samsung TVs, crash reports #152 to #307). The year the provider gives every title (dropY, above) is the one the
           last load found; checked at the end, and the titles of that year put right if it changed. */
        var mSink = null, sSink = null;
        out.dropY = {};
        /* (2.4.2) Past what this device holds (capBudget), with a helper that keeps the rows on its own storage (service.js
           catStore): the titles made so far let go, and of each row only its category, its date and whether you keep it
           (8 bytes). At the end the newest of each category and the ones you keep are chosen (as capItems does), and the
           helper sends those rows again (xq "rows"): the page never holds all of them, the helper answers for the others. */
        var keepAsk = !liveOnly && !!(TV.helper && TV.helper.xq) && isFinite(capBudget());
        function sink(kind, make, yearFn, action, noLight) {
            var reuse = reuser(kind), list = out[kind].items, assumed = (prevC && prevC.dropY && prevC.dropY[kind]) || 0, count = {}, n = 0, o = {};
            var B = keepAsk && !noLight ? capBudget() : Infinity, rowsN = 0, real = 0, light = "", sm = null;
            // a refresh of one already bigger than that: the titles not made at all, from the first row
            var lightNow = isFinite(B) && prevC && nOf(prevC[kind]) > B;
            if (isFinite(B)) sm = { ci: new Int32Array(65536), ad: new Uint32Array(65536), cats: {}, list: [], pin: {}, pins: pinsOf(src.id, kind) };
            function note(o, sep) {
                var i = rowsN++;
                if (!sm) return;
                if (i >= sm.ci.length) {
                    var c2 = new Int32Array(sm.ci.length * 2), a2 = new Uint32Array(sm.ci.length * 2);
                    c2.set(sm.ci); a2.set(sm.ad); sm.ci = c2; sm.ad = a2;
                }
                if (sep) { sm.ci[i] = -1; return; }
                real++;
                var c = o.category_id, k = c === null || c === undefined ? "" : String(c), x = sm.cats[k];
                if (x === undefined) { x = sm.cats[k] = sm.list.length; sm.list.push(k); }
                sm.ci[i] = x;
                var a = parseInt(kind === "movies" ? o.added : o.last_modified, 10);
                sm.ad[i] = a > 0 && a < 4294967296 ? a : 0;
                if (sm.pins[kind === "movies" ? o.stream_id : o.series_id]) sm.pin[i] = 1;
            }
            // the rows chosen: a bit each, in the order the helper keeps them
            function pick() {
                var Q = partQuota(src.id, kind, real, kind === "series" ? nOf(out.movies) : undefined), nc = sm.list.length, cnt = [], i, adds = {};
                for (i = 0; i < nc; i++) cnt[i] = 0;
                for (i = 0; i < rowsN; i++) if (sm.ci[i] >= 0) cnt[sm.ci[i]]++;
                var q = fillTo(cnt, Q);
                for (i = 0; i < rowsN; i++) { var c = sm.ci[i]; if (c >= 0 && cnt[c] > q) (adds[c] = adds[c] || []).push(sm.ad[i]); }
                var keep = cutter(cnt, q, adds), bits = new Uint8Array((rowsN + 7) >> 3), kept = 0, total = {};
                adds = null;
                for (i = 0; i < rowsN; i++) if (sm.ci[i] >= 0 && keep(sm.ci[i], sm.ad[i], sm.pin[i])) { bits[i >> 3] |= 1 << (i & 7); kept++; }
                sm.list.forEach(function (k, j) { total[catKey(k)] = cnt[j]; });
                return { bits: bits, kept: kept, q: q, total: total };
            }
            return {
                each: function (rows, keys, head) {
                    for (var i = 0; i < rows.length; i++) {
                        var r = rows[i];
                        for (var k = 0; k < keys.length; k++) o[keys[k]] = r[k];
                        rows[i] = null;
                        var sep = S.isSeparator(o.name), y = sep ? 0 : yearFn(o);
                        if (y) { n++; count[y] = (count[y] || 0) + 1; }
                        note(o, sep);
                        if (light) continue;
                        var x = sep ? null : make(o, assumed);
                        if (x) list.push(reuse(x));
                        if (sm && (list.length > B || lightNow) && head && head.store) {
                            light = head.store; list.length = 0;
                            TV.log(kind + " of " + src.name + ": more than this device holds (" + B + "), the helper keeps them, the page only what it needs");
                        }
                    }
                },
                end: function (what, j) {
                    var best = 0, bestY = 0, dropY = 0;
                    Object.keys(count).forEach(function (y) { if (count[y] > best) { best = count[y]; bestY = +y; } });
                    if (n >= 50 && best > n * 0.6 && bestY >= new Date().getFullYear() - 1) { dropY = bestY; TV.log(what + ": " + best + " of " + n + " say " + bestY + " (the day they were added, not their own year): left out"); }
                    out.dropY[kind] = dropY;
                    if (dropY && dropY !== assumed) list.forEach(function (x) { if (x.year === dropY) x.year = S.title(x.name).year || 0; });
                    else if (assumed && !dropY) TV.log(what + ": " + assumed + " no longer said for all of them: their years from the provider again at the next refresh");
                    reuse.said();
                    // all of them here: the helper's copy, if any, for capItems (kept when the device can't hold them all)
                    if (!light) { if (j && j.store && j.stored) out[kind]._store = j.store; sm = null; return true; }
                    var again = function (why) {
                        TV.log(what + ": " + why + ", read again the usual way");
                        list.length = 0;
                        var s2 = sink(kind, make, yearFn, action, true);
                        return xBig(src, action, kind, null, noPage, s2.each, false).then(function (r2) { return s2.end(what, r2); })
                            .then(null, function (e) { list.length = 0; out.failed[kind] = e && e.message || "error"; return true; });
                    };
                    if (!(j && j.stored)) { sm = null; return again("the helper could not keep them"); }
                    var p = pick(), t0 = Date.now(), reuse2 = reuser(kind), o2 = {}, store = light, nAll = real;
                    sm = null;
                    return TV.helper.xq({ store: store, op: "rows", bits: b64(p.bits) }, kind, function (rows, keys) {
                        for (var i = 0; i < rows.length; i++) {
                            var r = rows[i];
                            for (var k = 0; k < keys.length; k++) o2[keys[k]] = r[k];
                            rows[i] = null;
                            var x = make(o2, dropY);
                            if (x) list.push(reuse2(x));
                        }
                    }).then(function () {
                        out[kind].capped = { n: nAll, helper: store, total: p.total, key: (kind === "movies" ? "catm:" : "cats:") + src.id };
                        capNote(src.id, kind, nAll, list.length, p.q);
                        TV.log(what + ": the " + list.length + " kept taken from the helper in " + (Date.now() - t0) + " ms");
                        reuse2.said();
                        return true;
                    }, function (e) { return again("the helper's copy: " + (e && e.message)); });
                }
            };
        }
        progress(T("Connecting to {name}…", { name: src.name }));
        return xAuth(src).then(function (auth) {
            out.account = { exp: auth.user_info.exp_date ? auth.user_info.exp_date * 1000 : 0, max: auth.user_info.max_connections, active: parseInt(auth.user_info.active_cons, 10) || 0, formats: auth.user_info.allowed_output_formats || [] };
            // the server's clock against UTC (its replay addresses are in its own time): "2026-11-13 18:00:00" and the moment
            var si = auth.server_info || {}, m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/.exec(si.time_now || "");
            if (m && si.timestamp_now) out.account.tzOff = Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - si.timestamp_now * 1000) / 900000) * 900000;
            progress(T("Loading channels…"));
            return skipped(src, "live") ? [[], []] : Promise.all([xApi(src, "get_live_categories"), xBig(src, "get_live_streams", "live", liveHow)]);
        }).then(function (r) {
            out.live.cats = catList(r[0], src.id, "live");
            var num = 0;
            return eachSliced(r[1], function (c) {
                if (!c || S.isSeparator(c.name)) return;
                var info = S.channel(c.name);
                num++;
                out.live.chans.push({
                    id: src.id + "|" + c.stream_id, src: src.id, sid: c.stream_id, num: num, name: info.name, raw: c.name !== info.name ? c.name : undefined, q: info.quality, key: info.key,
                    logo: absLogo(c.stream_icon, src.server), cat: catKey(c.category_id), epg: c.epg_channel_id || "", arch: parseInt(c.tv_archive, 10) ? (parseInt(c.tv_archive_duration, 10) || 1) : 0
                });
            });
        }).then(function () {
            // what the logos look like, for a report: how many channels have one, and the first one's kind of address (#66)
            var withLogo = out.live.chans.filter(function (c) { return c.logo; }), l0 = withLogo[0] && withLogo[0].logo;
            TV.log("logos: " + withLogo.length + " of " + out.live.chans.length + " channels" + (l0 ? ", like " + String(l0).replace(/^(https?:\/\/)[^\/]+/i, "$1…").replace(/[?#].*$/, "").slice(0, 60) : ""));
            /* (2.1, B1) Samsung and LG: a big playlist refreshed while the helper can't read its lists (one from before
               2.0.3, without /xlist: a TV updated from 1.4.x and never installed again; or the helper down) would have
               the page read its 300,000 titles itself, which closed APL TV (crash reports, 2.0.3): its channels only
               then, its movies and series stay as they are */
            if (!keepVod && hadVod && (TV.TIZEN || TV.WEBOS) && !prevC.unfinished && big(prevC) && (liveHow.miss === "old" || liveHow.miss === "down" || liveHow.miss === "error")) {
                keepVod = true;
                keptWhy = liveHow.miss === "old" ? "its helper, from before 2.0.3, can't read big lists" : "its helper does not answer";
            }
            if (keepVod) { out.keptVod = true; TV.log("refresh of " + src.name + ": its channels only (" + (keptWhy || (TV.SMALL ? "little memory" : "a big playlist, its movies once a day")) + "), its movies and series stay"); return null; }
            if (skipped(src, "movies")) return [[], []];
            progress(T("Loading movies…"));
            mSink = sink("movies", movieOf, movieY, "get_vod_streams");
            return Promise.all([xApi(src, "get_vod_categories"), xBig(src, "get_vod_streams", "movies", null, noPage, mSink.each, keepAsk)]).then(lists("movies")).catch(lost("movies"));
        }).then(function (r) {
            if (!r) return null;
            out.movies.cats = catList(r[0], src.id, "movie");
            if (r[1].streamed !== undefined) return mSink.end("xtream movies", r[1]);
            return addedYear(r[1], function (m) { return !m || S.isSeparator(m.name) ? 0 : movieY(m); }, "xtream movies").then(function (dropY) {
                var reuse = reuser("movies");
                return eachSliced(r[1], function (m) {
                    var x = movieOf(m, dropY);
                    if (x) out.movies.items.push(reuse(x));
                }, true).then(function () { reuse.said(); return true; });
            });
        }).then(function (go) {
            if (!go) return null;
            if (skipped(src, "series")) return [[], []];
            progress(T("Loading series…"));
            sSink = sink("series", seriesOf, seriesY, "get_series");
            return Promise.all([xApi(src, "get_series_categories"), xBig(src, "get_series", "series", null, noPage, sSink.each, keepAsk)]).then(lists("series")).catch(lost("series"));
        }).then(function (r) {
            if (!r) return out;
            out.series.cats = catList(r[0], src.id, "series");
            if (r[1].streamed !== undefined) return Promise.resolve(sSink.end("xtream series", r[1])).then(function () { return out; });
            // (2.1.2) a year from the provider (none in the name) said for every series (dropY): left out
            return addedYear(r[1], function (s) { return !s || S.isSeparator(s.name) ? 0 : seriesY(s); }, "xtream series").then(function (dropY) {
                var reuse = reuser("series");
                return eachSliced(r[1], function (s) {
                    var x = seriesOf(s, dropY);
                    if (x) out.series.items.push(reuse(x));
                }, true).then(function () { reuse.said(); return out; });
            });
        });
    }

    /* ---------- Stalker portal (MAG): js/stalker.js, in the same catalog shape ---------- */
    /* A big portal takes minutes (#19; #30: 5,400 pages after the first ones), and closed before the end, nothing was
       kept: each start began again with no movies at all. What has come in is now saved as it goes (once the first
       pages are in, then every 3 minutes when it grew by a third), marked unfinished: the next start shows it at
       once and loads the portal again. Never over a fuller copy from before (a refresh keeps the old one until the
       end). */
    var loading = {};            // source id -> { text, share } while a Stalker portal loads
    // (2.4.2) a part made to fit this device (capItems): all of its titles, the ones in memory or not
    function nOf(part) { return !part ? 0 : part.capped ? part.capped.n : part.items ? part.items.length : 0; }
    function count(c) { return c ? nOf(c.movies) + nOf(c.series) : 0; }
    function loadStalker(src, progress, onFirst, liveOnly, prev, old) {
        if (!TV.stalker) return Promise.reject(new Error("no Stalker support"));
        var out = { id: src.id, v: CATALOG_V, at: Date.now(), type: "stalker", live: { cats: [], chans: [] }, movies: { cats: [], items: [] }, series: { cats: [], items: [] }, failed: {} };
        var before = count(cats[src.id]), savedN = 0, timer = null;
        // how far the loading has got, for Settings (#36): the message, and the share of the background pages
        var info = loading[src.id] = { text: "", share: 0, at: Date.now() };
        var shown = progress;
        progress = function (m) { info.text = m || info.text; shown(m); };
        progress.share = function (r) { info.share = r; };
        /* (2.1.3) Each copy is the whole catalog so far, packed and written again: a Samsung saved one every 3 minutes,
           up to 183,000 titles, its storage full ("QuotaExceededError"), and closed at 55 minutes (crash report #115).
           From 50,000 titles (and in Light Mode) a copy once the catalog doubled; in Light Mode every 6 minutes at most;
           none after a copy the TV had no room for (the last one, at the end, still tries) */
        var snapFull = false, snapped = null, snapBusy = false, grow = prev ? grower(src, prev, out) : null;
        function snap() {
            var n = count(out);
            if (grow) { if (stillThere(src.id)) grow.flush(); return; }
            /* (2.4.8, #84) after the first copy, only what came since is added to it: a copy each time the catalog doubled
               lost half of an hour's loading when APL TV closed */
            if (snapped) {
                if (snapFull || snapBusy || !stillThere(src.id) || n < savedN + 500) return;
                savedN = n; snapBusy = true;
                sequence(["movies", "series"], function (k) {
                    var l = out[k].items.slice(snapped[k]);
                    if (!l.length) return null;
                    return appendVod((k === "movies" ? "catm:" : "cats:") + src.id, k, src.id, l, out[k].cats).then(function (r) { if (r) snapped[k] += l.length; else snapFull = true; });
                }).then(function () { snapBusy = false; TV.log("unfinished catalog of " + src.name + ": " + n + " titles so far" + (snapFull ? ", not all saved" : "")); });
                return;
            }
            if (snapFull || !stillThere(src.id) || n <= before || n < savedN * (TV.SMALL || savedN >= 50000 ? 2 : 1.3)) return;
            savedN = n;
            var lens = { movies: out.movies.items.length, series: out.series.items.length };
            saveCatalog({ id: out.id, v: out.v, at: out.at, type: out.type, account: out.account || null, live: out.live, unfinished: true,
                          movies: { cats: out.movies.cats.slice(), items: out.movies.items.slice() }, series: { cats: out.series.cats.slice(), items: out.series.items.slice() } })
                .then(function (r) {
                    if (r && (!r.movies || !r.series)) { snapFull = true; TV.log("unfinished catalog of " + src.name + ": not saved whole (" + n + " titles so far), no other copy until the end"); }
                    else { snapped = lens; TV.log("unfinished catalog of " + src.name + " saved: " + n + " titles so far"); }
                });
        }
        var p = TV.stalker.load(src, progress, out, function (c) {
            if (onFirst) onFirst(c);
            snap();
            timer = setInterval(snap, +TV.load("snapTest", 0) || 3 * 60000);
        }, liveOnly, prev, old);
        if (grow && !liveOnly) {
            timer = setInterval(snap, +TV.load("snapTest", 0) || 2 * 60000);
            p = p.then(function (c) { return grow.end(c); });
        }
        p.then(function () { clearInterval(timer); delete loading[src.id]; }, function () { clearInterval(timer); delete loading[src.id]; });
        return p;
    }

    /* (2.4.8, #84) A portal's new titles, and the ones it never gave before (js/stalker.js tailPages), put with the ones from
       before: added to the saved copy as they come (a loading cut in the middle goes on from there), whether that copy is in
       memory whole or not (capItems). Before, a portal of more than 100,000 titles was read again whole at each refresh. */
    function grower(src, prev, out) {
        var fresh = { movies: [], series: [] }, ok = { movies: true, series: true }, n = {}, cs = {}, chain = Promise.resolve();
        function keyOf(k) { return (k === "movies" ? "catm:" : "cats:") + src.id; }
        function flush() {
            chain = chain.then(function () { return sequence(["movies", "series"], function (k) {
                var batch = out[k].items.splice(0), idx = [], i;
                if (!batch.length) return null;
                for (i = 0; i < batch.length; i++) if (batch[i].year && batch[i]._yp) idx.push(i);
                dropAddedYear(batch, idx, "stalker " + k);
                for (i = 0; i < batch.length; i++) if (batch[i]._yp) batch[i]._yp = undefined;
                if (!ok[k]) { fresh[k] = fresh[k].concat(batch); return null; }
                return appendVod(keyOf(k), k, src.id, batch, out[k].cats).then(function (r) {
                    if (!r) { ok[k] = false; TV.log("stalker: the saved " + k + " could not take " + batch.length + " new ones"); }
                    else { n[k] = r.n; cs[k] = r.cats; }
                    fresh[k] = fresh[k].concat(r ? r.added : batch);
                });
            }); }).catch(function (e) { TV.log("stalker: " + (e && e.message)); });
            return chain;
        }
        function end(c) {
            c.grown = {};
            return flush().then(function () { return sequence(["movies", "series"], function (k) {
                var was = prev[k], cap = was.capped, l = fresh[k], tot;
                if (!l.length) { c[k] = was; c.grown[k] = true; return null; }
                var part = { cats: cs[k] || (c[k].cats.length ? c[k].cats : was.cats), items: l.concat(was.items) };
                TV.log("stalker: " + l.length + " " + k + " added to the " + nOf(was) + " from before");
                if (cap) {
                    tot = {};
                    Object.keys(cap.total || {}).forEach(function (id) { tot[id] = cap.total[id]; });
                    l.forEach(function (x) { tot[x.cat] = (tot[x.cat] || 0) + 1; });
                    part.capped = { n: n[k] || cap.n, key: cap.key, total: tot };
                }
                c[k] = part;
                c.grown[k] = ok[k] || !!cap;                                    // (a copy in memory in part is never written over the whole one)
                if (cap || !ok[k] || !smallSrc(src.id) || part.items.length <= partQuota(src.id, k, part.items.length)) return null;
                // more than this device holds now: read again from the saved copy, to fit
                return readVodPart(keyOf(k), k, src.id).then(function (p) { if (p && p.items.length) c[k] = p; });
            }); }).then(function () { return c; });
        }
        return { flush: flush, end: end };
    }

    /* ---------- media servers (Jellyfin, Emby, Plex: js/media.js), Stremio (js/stremio.js) and the Public Domain
       Movies (js/freefilms.js): libraries of their own, in the same catalog shape ---------- */
    function isMedia(src) { return !!src && (src.type === "jellyfin" || src.type === "plex" || src.type === "stremio" || src.type === "free" || src.type === "debrid" || src.type === "folder"); }
    function modOf(src) { return src.type === "stremio" ? TV.stremio : src.type === "free" ? TV.freeFilms : src.type === "debrid" ? TV.debrid : src.type === "folder" ? TV.folders : TV.media; }
    function loadMedia(src, progress) {
        if (!modOf(src)) return Promise.reject(new Error("no media server support"));
        return modOf(src).load(src, progress, { id: src.id, v: CATALOG_V, at: Date.now(), type: src.type, live: { cats: [], chans: [] }, movies: { cats: [], items: [] }, series: { cats: [], items: [] }, failed: {} });
    }

    /* ---------- M3U ---------- */
    function attr(line, name) {
        var re = new RegExp(name + '="([^"]*)"', "i"), m = line.match(re);
        return m ? m[1] : "";
    }
    /* The title of an #EXTINF line: after the first comma that is not inside an attribute's quotes */
    function afterComma(l) {
        var q = false;
        for (var i = 8; i < l.length; i++) {
            var c = l.charCodeAt(i);
            if (c === 34) q = !q;
            else if (c === 44 && !q) return l.slice(i + 1);
        }
        return "";
    }
    function hash(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }

    function parseM3U(text, src, progress) {
        return new Promise(function (resolve, reject) {
            if (!/#EXTM3U|#EXTINF/i.test(String(text).slice(0, 4096))) { reject(new Error(src.file ? T("This file is not an M3U playlist.") : T("This address does not give an M3U playlist."))); return; }
            var lines = String(text).split(/\r?\n/), i = 0, n = lines.length;
            var out = { id: src.id, v: CATALOG_V, at: Date.now(), type: "m3u", live: { cats: [], chans: [] }, movies: { cats: [], items: [] }, series: { cats: [], items: [] }, epgUrl: "" };
            var head = lines[0] || "";
            out.epgUrl = attr(head, "url-tvg") || attr(head, "x-tvg-url") || "";
            if (out.epgUrl.indexOf(",") > 0) out.epgUrl = out.epgUrl.split(",")[0];
            var catIndex = { live: {}, movie: {}, series: {} }, shows = {}, num = 0, cur = null, grp = "";
            // Two channels on one address but under two names ("News 2", "Cinema 4") were one channel to the app:
            // a star on one showed the other. The first keeps the id it always had; another name gets its own.
            var liveSeen = Object.create(null);
            function liveId(url, title) {
                var first = liveSeen[url];
                if (first === undefined) { liveSeen[url] = title; return src.id + "|" + hash(url); }
                return src.id + "|" + hash(first === title ? url : url + "\n" + title);
            }
            function cat(kind, name) {
                var idx = catIndex[kind], key = name || T("Other");
                if (!idx[key]) {
                    var info = S.category(key);
                    idx[key] = { id: src.id + ":" + kind[0] + hash(key), name: info.name, raw: key, tag: info.tag, lang: info.lang, adult: info.adult, kind: kind, count: 0 };
                    out[kind === "live" ? "live" : kind === "movie" ? "movies" : "series"].cats.push(idx[key]);
                }
                return idx[key].id;
            }
            var head = {};
            function step() {
                var stop = Math.min(n, i + 6000);
                for (; i < stop; i++) {
                    var l = lines[i];
                    if (!l) continue;
                    if (l.charCodeAt(0) === 35) {                         // '#'
                        if (/^#EXTINF/i.test(l)) {
                            var title = afterComma(l);
                            cur = { title: title.trim() || attr(l, "tvg-name"), id: attr(l, "tvg-id"), logo: attr(l, "tvg-logo"), group: attr(l, "group-title"),
                                    chno: attr(l, "tvg-chno"), type: attr(l, "tvg-type"), catchup: attr(l, "catchup-days") || attr(l, "tvg-rec") || attr(l, "timeshift") || head.days,
                                    cx: attr(l, "catchup") || attr(l, "catchup-type") || head.cx, cs: attr(l, "catchup-source") || head.cs, sh: attr(l, "tvg-shift") || head.sh };
                            grp = "";
                        } else if (/^#EXTGRP:/i.test(l)) grp = l.slice(8).trim();
                        // the playlist's own line: a replay for every channel ("catchup", "catchup-source", "catchup-days")
                        else if (/^#EXTM3U/i.test(l)) head = { cx: attr(l, "catchup") || attr(l, "catchup-type"), cs: attr(l, "catchup-source"), days: attr(l, "catchup-days") || attr(l, "tvg-rec") || attr(l, "timeshift"), sh: attr(l, "tvg-shift") };
                        continue;
                    }
                    if (!cur) continue;
                    var url = l.trim(), group = cur.group || grp, gk = S.category(group).kind;
                    var file = /\.(mp4|mkv|avi|mov|wmv|m4v|webm)(\?|$)/i.test(url);
                    var kind = /\/movie\//i.test(url) || cur.type === "movie" ? "movie"
                             : /\/series\//i.test(url) || cur.type === "series" ? "series"
                             : file ? (gk === "series" ? "series" : "movie") : "live";
                    if (kind === "series" && !S.episode(cur.title)) kind = "movie";
                    if (S.isSeparator(cur.title)) { cur = null; continue; }
                    if (kind === "live") {
                        var info = S.channel(cur.title);
                        num++;
                        out.live.chans.push({ id: liveId(url, cur.title), src: src.id, url: url, num: parseInt(cur.chno, 10) || num, name: info.name, raw: cur.title, q: info.quality,
                                              key: info.key, logo: cur.logo, cat: cat("live", group), epg: cur.id || "", arch: parseInt(cur.catchup, 10) || (cur.cx && cur.cx !== "none" ? 7 : 0),
                                              cx: cur.cx || undefined, cs: cur.cs || undefined, tsh: shiftHours(cur.sh) });
                    } else if (kind === "movie") {
                        var t = S.title(cur.title);
                        out.movies.items.push({ id: src.id + "|" + hash(url), src: src.id, kind: "movie", url: url, name: cur.title, title: t.title, year: t.year,
                                                poster: cur.logo, cat: cat("movie", group), rating: 0, added: out.movies.items.length });
                    } else {
                        var ep = S.episode(cur.title), cid = cat("series", group), sk = cid + "|" + S.fold(ep.show);
                        var show = shows[sk];
                        if (!show) {
                            var tt = S.title(ep.show);
                            show = shows[sk] = { id: src.id + "|" + hash(sk), src: src.id, kind: "series", name: ep.show, title: tt.title, year: tt.year, poster: cur.logo, cat: cid, rating: 0, added: out.series.items.length, eps: [] };
                            out.series.items.push(show);
                        }
                        show.eps.push({ id: src.id + "|" + hash(url), season: ep.season, episode: ep.episode, name: cur.title, url: url, image: cur.logo });
                    }
                    cur = null;
                }
                if (i < n) { progress(T("Reading the playlist… {p} %", { p: Math.round(i * 100 / n) })); setTimeout(step, 0); return; }
                lines = null;
                resolve(out);
            }
            step();
        });
    }

    function loadM3U(src, progress) {
        if (src.file) { progress(T("Reading the playlist…")); return readFile(src).then(function (text) { return parseM3U(text, src, progress); }); }
        progress(T("Downloading {name}…", { name: src.name }));
        var tried = {};
        function get() {
            return TV.fetchText(baseOf(src), { provider: true, timeout: 180000 }).then(null, function (e) {
                if (!nextServer(src, tried)) { if (src.backups && src.backups.length) useServer(src, servers(src)[0]); throw e; }
                TV.toast(T("{name}: its server doesn't answer, a backup server is tried", { name: src.name }), true);
                return get();
            });
        }
        return get().then(function (text) { return parseM3U(text, src, progress); });
    }

    /* ---------- the merged catalog ---------- */
    var cats = {};               // source id -> catalog
    var merged = null;
    /* (2.1.2) which catalog the lists are made from: a list asked before the catalog changed (a playlist added, refreshed)
       and found after it is thrown away and made again. Top 100, the genres and the trends of the series stayed empty
       after a playlist was added (an iPhone, the Android phone emulator): made from the index of before, then kept */
    var listGen = 0;
    var listeners = [];
    function onChange(fn) { listeners.push(fn); }
    var listGen = 0;                 // bumped when the catalog or what is hidden changes: the kept lists (newest) are made again
    function fire(what) { if (!what || what === "catalog" || what === "hidden") listGen++; if (TV.mark) TV.mark("data:" + (what || "catalog")); listeners.forEach(function (fn) { try { fn(what || "catalog"); } catch (e) { TV.log("listener: " + e.message); } }); }

    /* (2.1.3) What the movies and series of the lists were made from: each playlist's own lists (the very objects), and
       what changes their categories (the sorting, the names, your order). The same as last time (a refresh of the channels
       only, a playlist that brought the same titles, the steps of the start): the merged movies and series, the index of
       titles, Top 100, the genres and the trends stay. Made again, the index of 400,000 titles took up to 45 s on a small
       Android TV, the old one still in memory (crash reports #119, #123, #114), and the TV closed APL TV. */
    // Keep provider titles intact on disk; only their displayed form is changed.
    var portalSuffixSources = {}, portalSuffixCats = {};
    function suffixWords(s) { return S.fold(s).replace(/[^a-z0-9\u00c0-\u024f]+/g, " ").trim().split(" ").sort().join(" "); }
    function tidyPortalTitle(srcId, title, force) {
        if (!title || !portalSuffixSources[srcId] || (!force && TV.pref("tidyVodSuffix") === false)) return title;
        var m = /^(.*\S)\s+[-|]\s+([^-]+?)(\s+(?:s|season\s*)\d{1,2})?$/i.exec(title);
        if (!m) return title;
        var names = portalSuffixCats[srcId];
        if (!names) {
            names = portalSuffixCats[srcId] = {};
            var c = cats[srcId];
            ["movies", "series"].forEach(function (k) {
                ((c && c[k] && c[k].cats) || []).forEach(function (ct) {
                    [ct.raw, ct.name].forEach(function (n) { var w = n ? suffixWords(n) : ""; if (w.indexOf(" ") > 0) names[w] = true; });
                });
            });
        }
        var end = m[2].replace(/\s*\(\d{4}\)$/, "");
        if (!names[suffixWords(end)] && !/^(?!the\s)(?:[a-z+]+\s+){1,3}(?:shows|movies|web series|tv series)$/i.test(end) && !/^(?:tv shows|web series|tv series)$/i.test(end)) return title;
        return m[1] + (m[3] || "");
    }
    var vodWas = null, vodGen = 0;
    function vodOf(list, many, tidyNames, tidyCats) {
        var refs = [], key = [many, tidyNames, tidyCats, TV.pref("tidyVodSuffix") !== false];
        list.forEach(function (src) {
            var c = cats[src.id];
            if (!c || src.off) return;
            refs.push(c.movies, c.series);
            key.push(src.id + "|" + src.type + "|" + (many ? src.name : ""));
        });
        return { key: key.join("\n"), ord: vodOrd(), refs: refs };
    }
    function vodOrd() { var ord = TV.pref("catOrder") || {}; return JSON.stringify([ord.movies || null, ord.series || null]); }
    function sameVod(a, b) {
        if (!a || !b || a.key !== b.key || a.ord !== b.ord || a.refs.length !== b.refs.length) return false;
        for (var i = 0; i < a.refs.length; i++) if (!a.refs[i] || a.refs[i] !== b.refs[i]) return false;
        return true;
    }
    /* A channel's name and logo: the provider's (tidied or not), or yours */
    function dress(x, tidyNames, myNames, myLogos) {
        if (x.cname === undefined) x.cname = x.name;               // cname: the clean name, for the guide (never yours)
        x.name = tidyNames ? x.cname : (x.raw || x.cname);
        // your name for it (Edit on Your Phone, or its menu): shown everywhere, the provider's kept in orig
        if (myNames[x.id]) { x.orig = x.name; x.name = myNames[x.id]; } else if (x.orig) delete x.orig;
        // (Reddit) your logo for it (its menu, Change Logo): the provider's kept in ologo
        if (myLogos[x.id]) { if (x.ologo === undefined) x.ologo = x.glogo ? "" : x.logo || ""; if (x.glogo) delete x.glogo; x.logo = myLogos[x.id]; }      // (2.5.7: one found in the guides is not the provider's; yours stays when the channel is renamed)
        else if (x.ologo !== undefined) { x.logo = x.ologo; delete x.ologo; }
    }
    // your own order (set on the phone): the categories you placed first, the others after as they were
    function inOrder(list, o) {
        if (!o || !o.length) return list;
        var pos = {};
        o.forEach(function (key, i) { if (!(key in pos)) pos[key] = i; });
        return list.map(function (c, i) { var p = pos[catKey(c)]; return [p === undefined ? 1e9 + i : p, i, c]; })
            .sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).map(function (r) { return r[2]; });
    }
    /* (2.5.2, report #357; 3.5, report #445) Your own changes (Edit on Your Phone, a channel's name or logo): put on the
       lists as they are. Each one made every list again: 6 seconds on a TV with 31 MB free and 314,888 channels, and on
       another, with 401,724 and its playlists being read again in the same minute, APL TV closed. The first order sent by
       the phone made the index of all the movies again too.
       names: a channel's name or logo; order: the categories' order. Neither: what is hidden */
    function retouch(names, order) {
        if (!merged) { rebuild(); return; }
        if (names) {
            var tidyNames = TV.pref("tidyNames") !== false, myNames = TV.pref("chanNames") || {}, myLogos = TV.pref("chanLogos") || {};
            merged.live.chans.forEach(function (x) { dress(x, tidyNames, myNames, myLogos); });
        }
        if (order) {
            var ord = TV.pref("catOrder") || {};
            ["live", "movies", "series"].forEach(function (k) { merged[k].cats = inOrder(merged[k].cats, ord[k]); });
            if (vodWas) vodWas.ord = vodOrd();
        }
        applyOff();
        groupCache = {};
        if (names && TV.epg && TV.epg.namesChanged) TV.epg.namesChanged();
        fire(names || order ? "catalog" : "hidden");
        clearTimeout(namesT); namesT = setTimeout(keepAllNames, 8000);
    }
    function rebuild() {
        var list = sources(), many = list.filter(notDebrid).length > 1;
        portalSuffixSources = {}; portalSuffixCats = {};
        list.forEach(function (src) { if (src.type === "stalker") portalSuffixSources[src.id] = true; });           // (My Cloud is one tab of its own: no other name changes for it)
        // Settings > Sort the Categories / Tidy the Names (asked at the first start): off = your playlist as it is
        var tidyNames = TV.pref("tidyNames") !== false, tidyCats = TV.pref("tidyCats") !== false;
        var vod = vodOf(list, many, tidyNames, tidyCats), keep = !!merged && sameVod(vod, vodWas), kinds = keep ? ["live"] : ["live", "movies", "series"];
        /* (2.4.2) the movies and series by id: byId.get(id), from each playlist's own list (js/titles.js), not an object
           with every id as a key (each id a text of its own: 58 bytes a title) */
        var m = { live: { cats: [], chans: [], byId: {}, byCat: {} }, movies: keep ? merged.movies : { cats: [], items: [], byId: new TV.titles.IdIndex(), byCat: {} }, series: keep ? merged.series : { cats: [], items: [], byId: new TV.titles.IdIndex(), byCat: {} }, epg: [] };
        var myNames = TV.pref("chanNames") || {}, myLogos = TV.pref("chanLogos") || {};
        // (3.5, report #445) a big list: the ones from before go first (both at once weigh 50 MB with 400,000 channels)
        if (merged && merged.live.chans.length > 60000) { merged.live.chans = []; merged.live.byId = {}; merged.live.byCat = {}; keyIdx = chanIdx = null; groupCache = {}; }
        list.forEach(function (src) {
            var c = cats[src.id];
            if (!c || src.off || !forProfile(src)) return;                 // a playlist turned off: its catalog is kept, not shown (#36); (2.4) another profile's
            // the Public Domain Movies are shown like a playlist's: in Movies, with the other categories
            var media = isMedia(src) && src.type !== "free";
            kinds.forEach(function (k) {
                var part = c[k], counts = {};
                (k === "live" ? part.chans : part.items).forEach(function (x) { counts[x.cat] = (counts[x.cat] || 0) + 1; });
                var capT = part.capped && part.capped.total;              // (2.4.2) a part read to fit: its categories' totals
                part.cats.forEach(function (ct) {
                    /* A media server's libraries are yours: their own group, named after the server, and their names as
                       they are. Hiding a country or Other Categories of an IPTV playlist left a Jellyfin tab empty (#21). */
                    if (media) { ct.media = src.id; ct.name = src.type === "debrid" ? (list.length - list.filter(notDebrid).length > 1 ? src.name : T("My Cloud")) : src.type === "folder" ? src.name : ct.raw || ct.name; ct.tag = ""; ct.lang = ""; ct.adult = false; ct.group = "srv:" + src.id; }
                    else if (ct.raw) { var info = S.category(ct.raw); ct.name = info.name; ct.tag = info.tag; ct.lang = info.lang; ct.adult = info.adult; ct.group = info.group; }
                    ct.ctag = ct.tag;                                  // the country, for the guides, whatever is shown
                    if (!tidyNames && ct.raw && src.type !== "folder") { ct.name = ct.raw; ct.tag = ""; }
                    ct.count = capT && capT[ct.id] > (counts[ct.id] || 0) ? capT[ct.id] : counts[ct.id] || 0;
                    ct.srcName = many ? src.name : "";
                    if (ct.count) m[k].cats.push(ct);
                });
                if (k !== "live") m[k].byId.add(src.id, part);
                (k === "live" ? part.chans : part.items).forEach(function (x) {
                    if (k === "live") dress(x, tidyNames, myNames, myLogos);
                    else if (src.type === "stalker") { x._vk = undefined; x._vs = null; }
                    (k === "live" ? m.live.chans : m[k].items).push(x);
                    if (k === "live") m.live.byId[x.id] = x;
                    (m[k].byCat[x.cat] = m[k].byCat[x.cat] || []).push(x);
                });
            });
            var epg = src.epg || c.epgUrl || (src.type === "xtream" ? baseOf(src) + "/xmltv.php?username=" + encodeURIComponent(src.user) + "&password=" + encodeURIComponent(src.pass) : "");
            if (epg) m.epg.push({ src: src.id, url: epg, xtream: src.type === "xtream" });
        });
        if (tidyCats) kinds.forEach(function (k) { m[k].cats = S.sortCategories(m[k].cats); });
        var ord = TV.pref("catOrder") || {};
        kinds.forEach(function (k) { m[k].cats = inOrder(m[k].cats, ord[k]); });
        merged = m;
        vodWas = vod;
        applyOff();
        groupCache = {};
        listGen++;
        if (keep) TV.log("catalog: " + m.live.chans.length + " channels again; the " + m.movies.items.length + " movies and " + m.series.items.length + " series as they were (their index and lists kept)");
        else {
            idxCache = {}; topLists = {}; genreLists = {}; trendLists = {}; oldMovies = null; refIndex = null; moreCats = {}; moreOrder = []; moreFound = { q: null };
            extra = { movies: null, series: null }; extraAsked = { movies: {}, series: {} }; idsAsked = {};
            vodGen++; idxWaiting = {}; topLoading = {}; trendLoading = {}; genreLoading = {};
            verIndex = null; TV.uncalm(verWarm); verWarm = TV.calm(function () { warmVersions(m); }, 4000);
        }
        if (TV.epg && TV.epg.namesChanged) TV.epg.namesChanged();      // (2.5.7, #84) channels renamed, here or from your phone: their logos looked for with these names
        fire("catalog");
        clearTimeout(namesT); namesT = setTimeout(keepAllNames, 8000);        // (2.3)
    }
    var namesT = 0;
    var retryTimers = {};
    var behind = {};             // source id -> the end of a Stalker portal's titles still coming in the background
    function stillThere(id) { return sources().some(function (s) { return s.id === id; }); }
    /* (2.4) Reddit: a playlist being read again is said on screen (app.js: a wheel by the clock; Sports' Where to Watch).
       Counted here, told to onBusy's listeners (not through onChange: Sports would look for its channels again) */
    var busyN = 0, busyFns = [];
    function busyNow(d) { busyN = Math.max(0, busyN + d); busyFns.forEach(function (fn) { try { fn(busyN > 0); } catch (e) {} }); }
    /* early: for a screen that waits (adding a playlist, Refresh, the first start). A Stalker portal gives its
       titles 14 at a time and a big one took minutes (#19): the screen can be used once the channels and the
       newest titles of every category are in, and the rest arrives in the background. */
    function loadSource(src, progress, early, liveOnly) {
        if (behind[src.id]) return behind[src.id];
        if (diskMoves[src.id]) return diskMoves[src.id].then(function () { return loadSource(src, progress, early, liveOnly); });
        if (usesDisk("catm:" + src.id) && !(cats[src.id] && cats[src.id].diskReady) && !liveOnly)
            return Promise.reject(new Error(T("Catalog storage is unavailable.")));
        busyNow(1);
        var p;
        try { p = loadSource0(src, progress, early, liveOnly); } catch (e) { busyNow(-1); throw e; }
        p.then(function () { busyNow(-1); }, function () { busyNow(-1); });
        return p;
    }
    function loadSource0(src, progress, early, liveOnly) {
        if (behind[src.id]) return behind[src.id];
        if (src.type === "stalker" && !liveOnly && newOnly(src)) return loadFull(src, progress, false, true);
        if (!early || src.type !== "stalker") return loadFull(src, progress, liveOnly);
        return new Promise(function (resolve, reject) {
            var first = false, done = null;
            var full = loadStalker(src, function (m) { if (!first) progress(m); }, function (c) {
                try {
                    var prev = cats[src.id], part = {};
                    Object.keys(c).forEach(function (k) { if (k !== "failed") part[k] = c[k]; });
                    ["movies", "series"].forEach(function (k) {
                        var had = prev && prev[k] && prev[k].items && prev[k].items.length || 0;
                        // a refresh: the whole list from before stays until the new one is all here
                        part[k] = had > c[k].items.length ? prev[k] : { cats: c[k].cats.slice(), items: c[k].items.slice() };
                    });
                    // not saved: closed before the end, the next start loads it again
                    cats[src.id] = part;
                    updateSource(src.id, { error: "", at: part.at, counts: { live: part.live.chans.length, movies: part.movies.items.length, series: part.series.items.length }, account: part.account || null });
                } catch (e) { TV.log("first part of " + src.name + ": " + e.message); return; }
                first = true;
                behind[src.id] = done;
                resolve(part);
            });
            done = full.then(function (c) {
                if (!first) return took(src, c);
                if (!stillThere(src.id)) return null;
                return took(src, c).then(function (c2) {
                    rebuild();
                    TV.toast(T("“{name}”: all its movies and series are here ({movies} movies, {series} series)", { name: src.name, movies: c2.movies.items.length, series: c2.series.items.length }), true);
                    return c2;
                });
            }, function (e) {
                if (!first) { if (TV.whyFailed) TV.whyFailed(e, src); updateSource(src.id, { error: e.message }); throw e; }      // (2.3) said clearly (js/whyfailed.js)
                TV.log("background " + src.name + ": " + e.message);
                return cats[src.id] || null;
            });
            done.then(function (c) { delete behind[src.id]; if (!first) resolve(c); }, function (e) { delete behind[src.id]; reject(e); });
        });
    }
    /* (2.1.1, #84) A big Stalker portal whose movies and series all came before: Refresh Now and the refreshes bring its
       new titles only (js/stalker.js newPages), in a few hundred pages instead of thousands, the ones from before kept.
       Read in full again only when unfinished or of an older shape. */
    function newOnly(src) {
        var c = cats[src.id];
        // (2.4.8, #84) also when read to fit this device, and when its loading was cut: it goes on from there (js/stalker.js tailPages)
        function here(p) { return !p.capped || (!p.capped.helper && !!p.capped.key); }
        return hasVod(c) && (c.v || 1) >= CATALOG_V && count(c) >= (c.unfinished ? 2000 : 20000) && here(c.movies) && here(c.series);
    }
    function loadFull(src, progress, liveOnly, upd) {
        return (src.type === "xtream" ? loadXtream(src, progress, liveOnly) : src.type === "stalker" ? loadStalker(src, progress, null, liveOnly && (hasVod(cats[src.id]) || usesDisk("catm:" + src.id)), upd ? cats[src.id] : null, cats[src.id]) : isMedia(src) ? loadMedia(src, progress) : loadM3U(src, progress)).then(function (c) { return took(src, c); }, function (e) {
            if (TV.whyFailed) TV.whyFailed(e, src);          // (2.3) what is wrong and what to do (js/whyfailed.js)
            updateSource(src.id, { error: e.message });
            throw e;
        });
    }
    /* (2.4.2) A Stalker portal's or an M3U's movies and series made small too (js/titles.js), as an Xtream's are as they
       come: a few thousand at a time, the screen answering in between */
    function smallen(src, c) {
        if (isMedia(src) || !TV.titles) return Promise.resolve();
        return sequence(["movies", "series"], function (k) {
            var l = c[k] && c[k].items, make = TV.titles.maker(src.id, k), i = 0;
            if (!l || !l.length) return null;
            return new Promise(function (done) {
                (function part() {
                    var t0 = Date.now();
                    for (; i < l.length; i++) {
                        if ((i & 255) === 255 && Date.now() - t0 > 15) break;
                        if (!TV.titles.isSmall(l[i])) l[i] = make.any(l[i]);
                    }
                    if (i < l.length) setTimeout(part, 0); else done();
                })();
            });
        });
    }
    /* A catalog that came: kept, counted and saved */
    function took(src, c) {
        return smallen(src, c).then(function () { return took0(src, c); });
    }
    function took0(src, c) {
        /* The movies or the series did not come (the provider too slow, an error): the ones from before stay,
           instead of an empty Movies tab until the next refresh, and APL TV asks again in 10 minutes. */
        var prev = cats[src.id], failed = c.failed || {}, missed = [];
        delete c.failed;
        // (as the playlist's settings say now: src may be the one the loading began with)
        var now = sources().filter(function (s) { return s.id === src.id; })[0] || src;
        var vodKept = !!(c.keptVod && prev);
        if (vodKept) { c.movies = prev.movies; c.series = prev.series; }      // a refresh of the channels only (liveOnly)
        delete c.keptVod;
        delete c.newOnly;
        ["live", "movies", "series"].forEach(function (k) { if (skipped(now, k)) { c[k] = none(k); if (c.grown) delete c.grown[k]; } });
        ["movies", "series"].forEach(function (k) {
            if (skipped(now, k)) return;
            var had = prev && prev[k] && prev[k].items && prev[k].items.length || 0;
            if (failed[k] || (had >= 50 && !c[k].items.length && src.type !== "stremio" && src.type !== "debrid" && src.type !== "folder")) {
                missed.push(k);
                // (2.4.8) grown (grower): the ones from before are in it, with the new ones
                // (or as many came all the same: a portal's series found among its movies, its series section refused)
                if (had && ((c.grown && c.grown[k]) || nOf(c[k]) >= had)) TV.log(k + " of " + src.name + " not all received (" + (failed[k] || "empty") + ")");
                else if (had) { c[k] = prev[k]; TV.log(k + " of " + src.name + " not received (" + (failed[k] || "empty") + "): the " + had + " from before stay"); }
                // nothing from before either: saved as unfinished, so the next start asks again instead of keeping an
                // empty Movies tab for 6 hours (#30: an empty list was saved and showed until a Refresh by hand)
                else c.unfinished = true;
            }
        });
        if (missed.length) {
            if (!retryTimers[src.id]) retryTimers[src.id] = setTimeout(function () { whenQuiet(function () { delete retryTimers[src.id]; refresh([src]); }); }, 10 * 60000);
            if (missed.indexOf("movies") >= 0 && !c.movies.items.length) TV.toast(T("{name}: the movies did not arrive ({error}). APL TV tries again in 10 minutes.", { name: src.name, error: failed.movies || T("no list") }), true);
            if (missed.indexOf("series") >= 0 && !c.series.items.length) TV.toast(T("{name}: the series did not arrive ({error}). APL TV tries again in 10 minutes.", { name: src.name, error: failed.series || T("no list") }), true);
        }
        /* (2.1.3) the very same movies or series as before (a refresh that brought nothing new): the ones from before
           stay, and with them the index of titles, the lists made from it and their saved copy (js/data.js rebuild) */
        var ask = vodKept || !prev ? [] : ["movies", "series"].filter(function (k) { return missed.indexOf(k) < 0 && prev[k] && c[k] && c[k] !== prev[k]; }), same = {};
        return sequence(ask, function (k) { return sameItems(prev[k], c[k], k).then(function (yes) { if (yes) { c[k] = prev[k]; same[k] = true; } }); }).then(function () {
            // (2.4.8) grown: its new titles are in the saved copy already (grower)
            var gr = c.grown || {};
            delete c.grown;
            var kept = vodKept || (same.movies || same.series || gr.movies || gr.series ? { movies: !!(same.movies || gr.movies), series: !!(same.series || gr.series) } : false);
            if ((same.movies || same.series) && kept !== true) TV.log(src.name + ": " + [same.movies ? "the same " + c.movies.items.length + " movies" : "", same.series ? "the same " + c.series.items.length + " series" : ""].filter(Boolean).join(" and ") + " as before: kept as they were");
            if (usesDisk("catm:" + src.id)) c.diskReady = !!(prev && prev.diskReady);
            cats[src.id] = c;
            updateSource(src.id, { error: "", at: c.at, counts: { live: c.live.chans.length, movies: nOf(c.movies), series: nOf(c.series) }, account: c.account || null });
            // (2.4.2) a part the helper keeps whole: made to fit first, only what stays in memory saved here
            if (c.movies && c.movies._store) c.movies = capItems(src.id, "movies", c.movies, "catm:" + src.id);
            if (c.series && c.series._store) c.series = capItems(src.id, "series", c.series, "cats:" + src.id);
            return saveCatalog(c, kept).then(function () {
                // (2.4.2) then made to fit this device (its saved copy has all of it)
                c.movies = capItems(src.id, "movies", c.movies, "catm:" + src.id);
                c.series = capItems(src.id, "series", c.series, "cats:" + src.id);
                return c;
            });
        });
    }
    /* (2.1.3) Two lists of movies (or series) with the same titles, in the same order, with the same details (the fields
       a catalog is saved with), and the same categories. A slice at a time: 400,000 titles held a slow TV for seconds */
    function sameItems(a, b, kind) {
        var A = a && a.items, B = b && b.items, F = FIELDS[kind];
        if (!A || !B || !a.cats || !b.cats || !F || !A.length || A.length !== B.length || a.cats.length !== b.cats.length) return Promise.resolve(false);
        for (var j = 0; j < a.cats.length; j++) {
            var ca = a.cats[j], cb = b.cats[j];
            if (!ca || !cb || ca.id !== cb.id || (ca.raw != null ? ca.raw : ca.name) !== (cb.raw != null ? cb.raw : cb.name)) return Promise.resolve(false);
        }
        return new Promise(function (done) {
            var i = 0;
            (function part() {
                var t0 = Date.now();
                for (; i < A.length; i++) {
                    if ((i & 1023) === 1023 && Date.now() - t0 > 12) { setTimeout(part, 0); return; }
                    var x = A[i], y = B[i];
                    if (x === y) continue;
                    if (!x || !y || !sameItem(x, y, F)) { done(false); return; }
                }
                done(true);
            })();
        });
    }
    // the same details, the fields a catalog is saved with (nothing and "" alike)
    function val(v) { return v === undefined || v === null || v === "" ? null : v; }
    function sameItem(x, y, F) {
        for (var f = 0; f < F.length; f++) {
            var p = val(x[F[f]]), q = val(y[F[f]]);
            if (p !== q && !(typeof p === "object" && typeof q === "object" && p && q && JSON.stringify(p) === JSON.stringify(q))) return false;
        }
        return true;
    }

    /* Saved in parts (channels, movies, series) and packed: rows of values instead of objects that repeat
       every field name, the source and the category written once. The screen gives the app 80 MB in all:
       a big Xtream account (27,000 channels, 100,000 movies) fits only this way. */
    var FIELDS = {
        live: ["id", "sid", "url", "num", "name", "raw", "q", "key", "logo", "cat", "epg", "arch", "cx", "cs", "tsh"],
        // srvDone (watched on your Jellyfin or Emby server) last: the other sources' rows end before it, no bigger
        movies: ["id", "sid", "url", "name", "title", "year", "poster", "cat", "rating", "added", "ext", "srvDone", "tmdb"],
        series: ["id", "seriesId", "name", "title", "year", "poster", "cat", "rating", "added", "backdrop", "eps"]
    };
    var PICS = { logo: 1, poster: 1, backdrop: 1 };
    // (2.3) an M3U's tvg-shift ("+1", "-2", "1.5"): the hours its guide is off, -12 to +12; nothing when 0
    function shiftHours(v) { var h = parseFloat(v); return h && h >= -12 && h <= 12 ? h : undefined; }
    var KEYS = 2;               // (3.8.1, #247) how the channels' keys are made (js/smart.js): saved with another number, they are made again
    function pack(part, kind, srcId) {
        var list = kind === "live" ? part.chans : part.items, idx = {}, F = FIELDS[kind], cut = srcId.length + 1, dirs = [], dirIdx = {};
        part.cats.forEach(function (c, i) { idx[c.id] = i; });
        function pic(v) {
            if (!v) return null;
            var k = v.lastIndexOf("/") + 1, d = v.slice(0, k);
            if (dirIdx[d] === undefined) { dirIdx[d] = dirs.length; dirs.push(d); }
            return dirIdx[d] + "|" + v.slice(k);
        }
        var rows = list.map(function (x) {
            var r = [];
            for (var i = 0; i < F.length; i++) {
                var f = F[i], v = x[f];
                r.push(f === "id" ? String(v).slice(cut) : f === "cat" ? idx[v] : PICS[f] ? pic(v) : (v === undefined || v === "" ? null : v));
            }
            while (r.length && r[r.length - 1] === null) r.pop();
            return r;
        });
        return { packed: 2, k: KEYS, cats: part.cats, dirs: dirs, rows: rows };
    }
    /* (2.4.2) The movies or series packed a slice at a time (rows of version 3): a picture is two values there, its
       folder's place in dirs and its file, read back as they are (a small title keeps them so, js/titles.js) */
    // dirs0: (2.4.8) the folders of a saved copy these rows are added to (appendVod)
    function packer(part, kind, srcId, dirs0) {
        var idx = {}, F = FIELDS[kind], cut = srcId.length + 1, dirs = (dirs0 || []).slice(), dirIdx = {}, d = -1, file = null;
        dirs.forEach(function (s, i) { dirIdx[s] = i; });
        part.cats.forEach(function (c, i) { idx[c.id] = i; });
        function dirOf(s) { var i = dirIdx[s]; if (i === undefined) { i = dirIdx[s] = dirs.length; dirs.push(s); } return i; }
        // the picture f of x: d (its folder's place, -1 for none) and file
        function split(x, f) {
            var v, pd = -1;
            if (TV.titles.isSmall(x) && (f === "poster" || f === "backdrop" && x.kind === "series")) {
                pd = f === "poster" ? x._pd : x._bd; v = f === "poster" ? x._pf : x._bf;
                if (pd >= 0) { d = dirOf(x._b.dirs[pd]); file = v; return; }
            } else v = x[f];
            d = -1; file = v ? String(v) : null;
            var k = file ? file.lastIndexOf("/") + 1 : 0;
            if (k >= 8 && k < file.length) { d = dirOf(file.slice(0, k)); file = file.slice(k); }
        }
        var cc = part.cats.map(function () { return 0; });         // (2.4.2) how many in each category (capRead)
        cc.push(0);                                                    // and in none
        function row(x) {
            var r = [];
            for (var i = 0; i < F.length; i++) {
                var f = F[i], v;
                if (PICS[f]) { split(x, f); r.push(d < 0 || !file ? null : d, file || null); continue; }
                v = f === "title" && TV.titles && TV.titles.isSmall(x) ? TV.titles.rawTitle(x) : x[f];
                if (f === "cat") { v = idx[v]; cc[v === undefined ? cc.length - 1 : v]++; r.push(v); continue; }
                r.push(f === "id" ? String(v).slice(cut) : (v === undefined || v === "" ? null : v));
            }
            while (r.length && r[r.length - 1] === null) r.pop();
            return r;
        }
        return { dirs: dirs, row: row, cc: cc };
    }
    // the titles of a playlist that are kept small (js/titles.js): not a media server's, Stremio's or the free films'
    function smallSrc(srcId) { var s = sourceOf({ src: srcId }); return !!TV.titles && !(s && isMedia(s)); }
    function unrow(p, kind, srcId) {
        var F = FIELDS[kind], cats = p.cats, dirs = p.dirs || [], k = kind === "movies" ? "movie" : kind === "series" ? "series" : null, exts = {}, v3 = p.packed === 3;
        var make = k && smallSrc(srcId) ? TV.titles.maker(srcId, kind) : null, dmap = [];
        return function (r) {
            var o = { src: srcId }, j = 0, pics = null;
            if (k) o.kind = k;
            for (var i = 0; i < F.length; i++, j++) {
                var f = F[i], v = r[j];
                if (v3 && PICS[f]) {
                    var file = r[++j];
                    if (file === null || file === undefined) continue;
                    if (v === null || v === undefined) o[f] = file;
                    else if (make) (pics || (pics = [])).push(f, v, file);
                    else o[f] = [dirs[v], file].join("");
                    continue;
                }
                if (v === null || v === undefined) continue;
                // (2.0.3) joined: one flat address, not the folder, a piece of the saved row and the row's own text
                if (PICS[f] && p.packed === 2) { var bar = v.indexOf("|"); v = [dirs[+v.slice(0, bar)], v.slice(bar + 1)].join(""); }
                // (2.0.3) "mkv" once for all the movies, not 130,000 times
                o[f] = f === "id" ? srcId + "|" + v : f === "cat" ? (cats[v] && cats[v].id) : f === "ext" ? (exts[v] || (exts[v] = v)) : v;
            }
            if (!make) return o;
            var x = make(o);
            // (2.4.2) its picture as saved: the folder kept once, the file as it came
            if (pics) for (var q = 0; q < pics.length; q += 3) {
                var di = pics[q + 1], bd = dmap[di];
                if (bd === undefined) bd = dmap[di] = make.dir(dirs[di]);
                if (bd >= 0) make.pic(x, pics[q], bd, pics[q + 2]); else x[pics[q]] = dirs[di] + pics[q + 2];
            }
            return x;
        };
    }
    function unpack(p, kind, srcId) {
        if (!p || !p.packed) return p;
        var list = p.rows.map(unrow(p, kind, srcId));
        if (kind === "live" && p.k !== KEYS) list.forEach(function (c) { S.rekey(c); });
        return kind === "live" ? { cats: p.cats, chans: list } : { cats: p.cats, items: list };
    }
    // rows read into list in slices of about 15 ms, each row let go once read
    function rowsLater(rows, fn, list) {
        var i = 0;
        return new Promise(function (done) {
            (function part() {
                var t0 = Date.now();
                for (; i < rows.length; i++) {
                    if ((i & 511) === 511 && Date.now() - t0 > 15) break;
                    list.push(fn(rows[i])); rows[i] = null;
                }
                if (i < rows.length) { setTimeout(part, 0); return; }
                done(list);
            })();
        });
    }
    /* (2.0.3) The same in slices of about 15 ms, each saved row let go once read: 300,000 movies and series read back at
       start held the screen for seconds, with both copies in memory */
    function unpackLater(p, kind, srcId) {
        if (!p || !p.packed) return Promise.resolve(p);
        var rows = p.rows;
        p.rows = null;
        return rowsLater(rows, unrow(p, kind, srcId), []).then(function (list) {
            return kind === "live" ? { cats: p.cats, chans: list } : { cats: p.cats, items: list };
        });
    }
    /* (2.4.2) A playlist's movies (or series) saved in parts of 20,000 rows, then their head (key): the whole list packed
       at once, then read back at once, was a second copy of a big catalog in memory at each save and each start (a
       million titles: some 250 MB more; crash reports #152 to #307, Samsung TVs closed 1 to 5 minutes after start) */
    var CHUNK = 20000;
    function diskFlag(id) { return "stalkerDisk:" + id; }
    function usesDisk(key) { return TV.TIZEN && /^cat[ms]:/.test(key) && !!TV.load(diskFlag(key.slice(5)), false); }
    var diskWrites = {}, diskMoves = {};
    function diskCall(key, op, id, part, value, copy) {
        return TV.helper.stalkerDisk({ key: key, op: op, id: id, part: part, value: value, copy: copy });
    }
    function vodGet(key, part, header) {
        return usesDisk(key) ? diskCall(key, "read", header && header.diskGeneration, part) :
            TV.idb.get(part === undefined ? key : key + "/" + part);
    }
    function diskWrite(key, fn) {
        var p = (diskWrites[key] || Promise.resolve()).then(fn, fn);
        diskWrites[key] = p;
        function done() { if (diskWrites[key] === p) delete diskWrites[key]; }
        p.then(done, done);
        return p;
    }
    function dropBrowserVod(key) { return Promise.all([TV.idb.del(key), TV.idb.drop(key + "/")]); }
    function moveStalkerToDisk(srcId) {
        var source = sourceOf({ src: srcId }), c = cats[srcId], keys = ["catm:" + srcId, "cats:" + srcId];
        if (!TV.TIZEN || !source || source.type !== "stalker" || !c || c.vodSaved || !TV.helper || !TV.helper.stalkerDisk)
            return Promise.reject(new Error(T("Catalog storage is unavailable.")));
        if (usesDisk(keys[0])) return Promise.resolve();
        if (diskMoves[srcId]) return diskMoves[srcId];
        if (busyN || saving[srcId] || behind[srcId]) return Promise.reject(new Error(T("Wait for the playlist to finish loading.")));
        var p = sequence(keys, function (key) {
            return vodGet(key).then(function (h) {
                if (!h || (h.capped && h.capped.helper)) throw new Error(T("Catalog storage is unavailable."));
                return diskWrite(key, function () {
                    return diskCall(key, "begin").then(function (draft) {
                        var count = 0, part = 0;
                        function next() {
                            if (h.packed !== 3 || part >= h.parts) {
                                if (h.packed === 3 && count !== h.n) throw new Error(T("Catalog storage is unavailable."));
                                return diskCall(key, "commit", draft.id, undefined, h).then(function () {
                                    return diskCall(key, "read").then(function (copy) {
                                        if (!copy || copy.diskGeneration !== draft.id || (h.packed === 3 && copy.n !== count))
                                            throw new Error(T("Catalog storage is unavailable."));
                                    });
                                });
                            }
                            var i = part++;
                            return TV.idb.get(key + "/" + i).then(function (rows) {
                                if (!Array.isArray(rows)) throw new Error(T("Catalog storage is unavailable."));
                                count += rows.length;
                                return diskCall(key, "put", draft.id, i, rows);
                            }).then(next);
                        }
                        return next();
                    });
                });
            });
        }).then(function () {
            if (!stillThere(srcId)) throw new Error(T("Catalog storage is unavailable."));
            if (!TV.save(diskFlag(srcId), true)) {
                TV.save(diskFlag(srcId), false);
                throw new Error(T("Catalog storage is unavailable."));
            }
            return Promise.all(keys.map(dropBrowserVod)).then(function () {
                c.diskReady = true;
                TV.log("stalker: saved movies and series moved to TV files; no provider requests");
            });
        });
        diskMoves[srcId] = p;
        function done() { delete diskMoves[srcId]; }
        p.then(done, done);
        return p;
    }
    function dropVod(key) {
        return usesDisk(key) ? diskWrite(key, function () { return diskCall(key, "drop"); }) : dropBrowserVod(key);
    }
    function saveDiskVod(key, part, kind, srcId) {
        return diskWrite(key, function () {
            return diskCall(key, "begin").then(function (draft) {
                var list = part.items, pk = packer(part, kind, srcId), i = 0, n = Math.ceil(list.length / CHUNK);
                function next() {
                    if (i >= n) return diskCall(key, "commit", draft.id, undefined,
                        { packed: 3, cats: part.cats, dirs: pk.dirs, n: list.length, parts: n, cc: pk.cc });
                    var k = i++;
                    return diskCall(key, "put", draft.id, k, list.slice(k * CHUNK, (k + 1) * CHUNK).map(pk.row)).then(next);
                }
                return next();
            });
        }).then(function () { return true; }, function (e) { TV.log("stalker catalog files: " + e.message); return false; });
    }
    function saveVod(key, part, kind, srcId) {
        if (diskMoves[srcId]) return diskMoves[srcId].then(function () { return saveVod(key, part, kind, srcId); }, function () { return false; });
        if (usesDisk(key)) return saveDiskVod(key, part, kind, srcId);
        var list = part.items, pk = packer(part, kind, srcId), n = Math.ceil(list.length / CHUNK), i = 0;
        function next(ok) {
            if (ok === false) return dropVod(key).then(function () { return false; });
            // (2.4.2) capped: the newest of a playlist the helper keeps whole (service.js catStore), its totals
            var ch = part.capped && part.capped.helper ? { n: part.capped.n, helper: part.capped.helper, total: part.capped.total } : undefined;
            if (i >= n) return TV.idb.set(key, { packed: 3, cats: part.cats, dirs: pk.dirs, n: list.length, parts: n, cc: pk.cc, capped: ch }).then(function (r) { return r === false ? next(false) : r; });
            var rows = list.slice(i * CHUNK, (i + 1) * CHUNK).map(pk.row);
            return TV.idb.set(key + "/" + i++, rows).then(next);
        }
        return dropVod(key).then(function () { return next(); });
    }
    /* (2.4.8, #84) Titles added to a saved copy, in parts of their own, the others not read into memory: the ones it has
       already are left out. Its categories keep their places, new ones after them. Promise of { n, cats, added }, or null
       when there is no such copy (or no room): the copy stays as it was. */
    function appendVod(key, kind, srcId, items, cats0) {
        if (diskMoves[srcId]) return diskMoves[srcId].then(function () { return appendVod(key, kind, srcId, items, cats0); }, function () { return null; });
        if (usesDisk(key)) return diskWrite(key, function () { return appendVodPart(key, kind, srcId, items, cats0); });
        return appendVodPart(key, kind, srcId, items, cats0);
    }
    function appendVodPart(key, kind, srcId, items, cats0) {
        var disk = usesDisk(key);
        return vodGet(key).then(function (h) {
            if (!h || h.packed !== 3 || h.capped || !h.cc) return null;
            var cut = srcId.length + 1, mine = {}, left = items.length;
            items.forEach(function (x) { mine[String(x.id).slice(cut)] = 1; });
            return eachRow(key, h, function (r) { if (left && mine[r[0]] === 1) { mine[r[0]] = 0; left--; } }).then(function (ok) {
                if (!ok) return null;
                var add = items.filter(function (x) { var i = String(x.id).slice(cut); if (mine[i] !== 1) return false; mine[i] = 0; return true; });
                if (!add.length) return { n: h.n, cats: h.cats, added: [] };
                var cs = h.cats.slice(), have = {}, i = 0, parts = h.parts, cc;
                cs.forEach(function (c) { have[c.id] = 1; });
                (cats0 || []).forEach(function (c) { if (!have[c.id]) { have[c.id] = 1; cs.push(c); } });
                var pk = packer({ cats: cs }, kind, srcId, h.dirs);
                return (disk ? diskCall(key, "begin", undefined, undefined, undefined, true) : Promise.resolve(null)).then(function (draft) {
                    return (function next() {
                    if (i >= add.length) {
                        cc = pk.cc.slice();
                        h.cats.forEach(function (c, j) { cc[j] += h.cc[j] || 0; });
                        cc[cc.length - 1] += h.cc[h.cats.length] || 0;
                        var head = { packed: 3, cats: cs, dirs: pk.dirs, n: h.n + add.length, parts: parts, cc: cc };
                        return (disk ? diskCall(key, "commit", draft.id, undefined, head) : TV.idb.set(key, head))
                            .then(function (r) { return r === false ? null : { n: h.n + add.length, cats: cs, added: add }; });
                    }
                    var rows = add.slice(i, i + CHUNK).map(pk.row);
                    i += CHUNK;
                    var part = parts++;
                    return (disk ? diskCall(key, "put", draft.id, part, rows) : TV.idb.set(key + "/" + part, rows))
                        .then(function (r) { return r === false ? null : next(); });
                    })();
                });
            });
        }).catch(function (e) { TV.log("saved copy of " + kind + ": " + (e && e.message)); return null; });
    }
    function readVodPart(key, kind, id) {
        return vodGet(key).then(function (h) {
            if (!h) return null;
            if (h.packed !== 3) { if (h.packed) resaveSoon[key] = kind; return unpackLater(h, kind, id).then(function (p) { return p && capItems(id, kind, p, key); }); }
            if (h.cc && !h.capped && smallSrc(id) && h.n > partQuota(id, kind, h.n)) return capRead(key, kind, id, h);
            var fn = unrow(h, kind, id), list = [], k = 0;
            return (function next() {
                if (k >= h.parts) {
                    if (list.length !== h.n) return null;
                    // (2.4.2) the newest of a playlist its helper keeps whole: the helper answers for the others
                    if (h.capped && h.capped.helper) { capOn = true; return { cats: h.cats, items: list, capped: { n: h.capped.n, helper: h.capped.helper, total: h.capped.total || {}, key: key } }; }
                    return { cats: h.cats, items: list };
                }
                return vodGet(key, k++, h).then(function (rows) { return rows ? rowsLater(rows, fn, list).then(next) : null; });     // a part missing: loaded again
            })();
        });
    }
    // (2.4.2) a copy saved by an earlier version (in one piece): saved again in parts once the screen is calm
    var resaveSoon = {};
    function resaveOld() {
        Object.keys(resaveSoon).forEach(function (key) {
            var kind = resaveSoon[key], id = key.slice(key.indexOf(":") + 1), c = cats[id];
            delete resaveSoon[key];
            if (c && c[kind] && c[kind].items && c[kind].items.length && !c[kind].capped && !saving[id]) whenQuiet(function () {
                saveVod(key, c[kind], kind, id).then(function (ok) { TV.log("saved copy of " + kind + " in parts: " + (ok !== false)); });
            });
        });
    }
    /* ---------- (2.4.2) a catalog bigger than this device can hold ----------
       Crash reports #152 to #307: TVs and sticks of 1 to 3 GB closed with 200,000 to 1,270,000 titles. Past what this
       device holds (capBudget), each category keeps its newest titles in memory (the same number for each, as many as
       fit) and the titles you keep (My List, Continue Watching, the ones you liked) always; the others stay in the saved
       copy, all of it: a category's page reads them there when it opens (moreOf), Search looks there too (searchMore).
       Said once in the playlist's line in Settings (js/settings.js, D.cappedOf). */
    var capOn = false;
    function capBudget() {
        var t = +TV.load("titleCapTest", 0);           // a number of titles, to try it on a computer
        if (t > 0) return t;
        /* Samsung, LG and Android TV: their helper keeps the others on the device's storage (service.js catStore,
           CatStore.java) and answers for them, the page holds the newest 200,000 (100,000 with little memory). A helper
           from before: the others in the page's saved copy, read when asked. */
        /* (3.6, crash report #455) a box of 0.45 GB, half the memory of the smallest one seen before: closed during a film,
           with 93,564 titles held. 30,000 there, the helper answers for the others as above */
        if (TV.ANDROID && !TV.TOUCH && TV.RAM_EXACT && TV.RAM_MB < 700) return 30000;
        if (TV.LOW_RAM) return 100000;
        /* (3.6, crash report #448) an Android phone or tablet of 4 GB or less: 303,000 titles were all held there, with no
           limit, and Android stopped the page half a minute after the start. 120,000: 110 MB less for 400,000 titles */
        if (TV.ANDROID && TV.TOUCH && TV.RAM_EXACT && TV.RAM_MB < 4300) return 120000;
        if (TV.TOUCH || !TV.LIGHT_HERE) return Infinity;
        return 200000;
    }
    // this playlist's movies (or series) share of it: as many as its share of all the titles of the playlists in use (n:
    // this part's own, as it is now; other: its series' (movies') number when known here, as at its first loading)
    function partQuota(srcId, kind, n, other) {
        var B = capBudget(), all = 0;
        if (!isFinite(B)) return Infinity;
        sources().forEach(function (s) {
            if (s.off || !forProfile(s)) return;
            var ct = s.counts || {}, o = other !== undefined ? other : kind === "movies" ? ct.series : ct.movies;
            // not known yet (its first loading, the movies first): a playlist has about a third as many series as movies
            if (s.id === srcId) all += n + (o !== undefined ? o : kind === "movies" ? n / 3 : n * 3);
            else all += (ct.movies || 0) + (ct.series || 0);
        });
        return Math.floor(B * n / Math.max(all, n));
    }
    // the ids of the titles you keep of this playlist's movies (series): their stream (series) numbers
    function pinsOf(srcId, kind) {
        var p = srcId + (kind === "movies" ? "|m" : "|s"), out = {};
        Object.keys(keptIds()).forEach(function (id) { if (id.indexOf(p) === 0) out[id.slice(p.length)] = 1; });
        return out;
    }
    function b64(bytes) {
        var s = "";
        for (var i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        return global.btoa(s);
    }
    // the same number q for every category, as big as fits in Q (a category under q keeps all of it); 24 at least
    function fillTo(cnt, Q) {
        var lo = 0, hi = 0, i, sum;
        for (i = 0; i < cnt.length; i++) if (cnt[i] > hi) hi = cnt[i];
        while (lo < hi) {
            var mid = Math.ceil((lo + hi) / 2);
            for (sum = 0, i = 0; i < cnt.length; i++) sum += Math.min(cnt[i], mid);
            if (sum <= Q) lo = mid; else hi = mid - 1;
        }
        return Math.max(lo, 24);
    }
    // the ids of the titles you keep, every profile's (js/data.js keepNames)
    function keptIds() {
        var ids = {};
        try {
            for (var i = 0; i < global.localStorage.length; i++) {
                var k = global.localStorage.key(i), base = k && k.indexOf("apltv.") === 0 ? k.slice(6).replace(/@.*$/, "") : "", v;
                if (!/^(mylist|resume|likes|lastWatch|kidsPick)$/.test(base)) continue;
                try { v = JSON.parse(global.localStorage.getItem(k)); } catch (e) { continue; }
                if (!v) continue;
                if (base === "mylist" && v.forEach) v.forEach(function (id) { ids[id] = 1; });
                else if (base === "likes") Object.keys(v).forEach(function (id) { ids[id] = 1; });
                else if (base === "resume") Object.keys(v).forEach(function (k2) { if (v[k2] && v[k2].item) ids[v[k2].item] = 1; });
                else if (base === "lastWatch" && v.item) ids[v.item] = 1;
                else if (base === "kidsPick") Object.keys(v).forEach(function (k2) { if (v[k2] && v[k2].id) ids[v[k2].id] = 1; });     // a kids profile's chosen titles
            }
        } catch (e) {}
        Object.keys(nameMap()).forEach(function (id) { ids[id] = 1; });
        return ids;
    }
    /* Which to keep: per category, the q newest (by when the provider added them; the same date: the first ones) */
    function cutter(cnt, q, addsOf) {
        var thr = {}, tie = {};
        Object.keys(addsOf).forEach(function (c) {
            var a = addsOf[c].sort(function (x, y) { return y - x; }), t = a[q - 1], above = 0;
            for (var i = 0; i < q && a[i] > t; i++) above++;
            thr[c] = t; tie[c] = q - above;
        });
        return function (c, added, pinned) {
            if (cnt[c] <= q) return true;
            var a = +added || 0;
            if (a > thr[c]) return true;
            if (a === thr[c] && tie[c] > 0) { tie[c]--; return true; }
            return !!pinned;
        };
    }
    function capNote(srcId, kind, n, kept, q) {
        capOn = true;
        TV.log("catalog bigger than this device holds (" + capBudget() + " titles): " + kept + " of the " + n + " " + kind + " of a playlist in memory, the " + q + " newest of each category; the others read from the saved copy when asked");
    }
    // the totals of each category (its page says them, its titles come when it opens)
    function totalsOf(cats0, cnt) { var t = {}; cats0.forEach(function (c, i) { t[c.id] = cnt[i] || 0; }); return t; }
    /* A list in memory (just loaded, or saved by an earlier version) made to fit */
    function capItems(srcId, kind, part, key) {
        if (part && part.capped) return part;                         // chosen as it came (loadXtream sink)
        var l = part && part.items, Q = l && smallSrc(srcId) ? partQuota(srcId, kind, l.length) : Infinity, st = part && part._store;
        if (part) delete part._store;
        // the helper kept them for nothing (all of them fit): its copy goes
        if (st && !(l && l.length > Q)) TV.helper.xq({ store: st, op: "drop" }, kind);
        if (!l || !(l.length > Q)) return part;
        var idx = {}, nc = part.cats.length, cnt = [], i, ci = new Array(l.length);
        part.cats.forEach(function (c, j) { idx[c.id] = j; cnt[j] = 0; });
        cnt[nc] = 0;
        for (i = 0; i < l.length; i++) { var j = idx[l[i].cat]; ci[i] = j === undefined ? nc : j; cnt[ci[i]]++; }
        var q = fillTo(cnt, Q), adds = {};
        for (i = 0; i < l.length; i++) if (cnt[ci[i]] > q) (adds[ci[i]] = adds[ci[i]] || []).push(+l[i].added || 0);
        var keep = cutter(cnt, q, adds), pin = keptIds(), out = [];
        for (i = 0; i < l.length; i++) if (keep(ci[i], l[i].added, pin[l[i].id])) out.push(l[i]);
        capNote(srcId, kind, l.length, out.length, q);
        // (the helper's copy, when it kept them, answers for the others; else the saved copy)
        return { cats: part.cats, items: out, capped: { n: l.length, key: key, helper: st || undefined, total: totalsOf(part.cats, cnt) } };
    }
    // where a saved row (version 3) has its category and its date
    function rowAt(kind, f) {
        var F = FIELDS[kind], j = 0;
        for (var i = 0; i < F.length; i++) { if (F[i] === f) return j; j += PICS[F[i]] ? 2 : 1; }
        return -1;
    }
    // every saved row of key, a part after the other (one part in memory at a time), each given to fn
    function eachRow(key, h, fn) {
        var k = 0;
        return (function next() {
            if (k >= h.parts) return true;
            var i0 = k * CHUNK;
            return vodGet(key, k++, h).then(function (rows) {
                if (!rows) return false;
                return new Promise(function (done) {
                    var i = 0;
                    (function part() {
                        var t0 = Date.now();
                        for (; i < rows.length; i++) {
                            if ((i & 511) === 511 && Date.now() - t0 > 15) { setTimeout(part, 0); return; }
                            fn(rows[i], i0 + i, k - 1);
                        }
                        done();
                    })();
                }).then(next);
            });
        })();
    }
    /* A saved copy read to fit: the dates of the biggest categories first, then the titles kept (two readings of the
       saved copy, one part of it in memory at a time) */
    function capRead(key, kind, id, h) {
        var cnt = h.cc, q = fillTo(cnt, partQuota(id, kind, h.n)), cp = rowAt(kind, "cat"), ap = rowAt(kind, "added"), nc = h.cats.length, adds = {}, t0 = Date.now();
        function catOfRow(r) { var c = r[cp]; return c === null || c === undefined ? nc : c; }
        return eachRow(key, h, function (r) { var c = catOfRow(r); if (cnt[c] > q) (adds[c] = adds[c] || []).push(+r[ap] || 0); }).then(function (ok) {
            if (!ok) return null;                                            // a part missing: loaded again
            var keep = cutter(cnt, q, adds), pin = keptIds(), fn = unrow(h, kind, id), out = [];
            adds = null;
            return eachRow(key, h, function (r) { if (keep(catOfRow(r), r[ap], pin[id + "|" + r[0]])) out.push(fn(r)); }).then(function (ok2) {
                if (!ok2) return null;
                capNote(id, kind, h.n, out.length, q);
                TV.log("saved " + kind + " read to fit in " + (Date.now() - t0) + " ms");
                return { cats: h.cats, items: out, capped: { n: h.n, key: key, total: totalsOf(h.cats, cnt) } };
            });
        });
    }
    /* A category's titles that are not in memory, from the saved copy, when its page asks for them (itemsInRaw): the
       last 2 categories asked are kept */
    var moreCats = {}, moreBusy = {}, moreOrder = [], moreNext = null;
    function moreOf(kind, catId) {
        var k = kind + "|" + catId;
        if (moreCats[k] || moreBusy[k]) return moreCats[k] || null;
        // one reading at a time (a page of several rows asks for several categories): the last one asked next
        for (var b in moreBusy) { moreNext = [kind, catId]; return null; }
        var kept = merged[kind].byCat[catId] || [], srcId = kept.length ? kept[0].src : null, c = srcId && cats[srcId], part = c && c[kind];
        if (!part || !part.capped || !part.capped.total[catId] || part.capped.total[catId] <= kept.length) return null;
        moreBusy[k] = true;
        var have = {}, key = part.capped.key, out = [], t0 = Date.now(), lim = Math.max(5000, Math.floor(capBudget() / 5)), hp = part.capped.helper;
        kept.forEach(function (x) { have[x.id] = 1; });
        (hp ? helperRows(srcId, kind, hp, { op: "cat", cat: catId.slice(String(srcId).length + 1), max: lim + kept.length }, function (x) { if (!have[x.id] && out.length < lim) out.push(x); }) : vodGet(key).then(function (h) {
            if (!h || h.packed !== 3) return null;
            var ci = -1, cp = rowAt(kind, "cat"), fn = unrow(h, kind, srcId);
            h.cats.forEach(function (ct, i) { if (ct.id === catId) ci = i; });
            // a fifth of what the device holds at most (a category of 300,000 titles would not fit either)
            return eachRow(key, h, function (r) { if (r[cp] === ci && out.length < lim && !have[srcId + "|" + r[0]]) out.push(fn(r)); });
        })).then(function () {
            delete moreBusy[k];
            moreCats[k] = out; moreOrder.push(k);
            while (moreOrder.length > 2) delete moreCats[moreOrder.shift()];
            TV.log("a category's other " + out.length + " titles read from " + (hp ? "the helper" : "the saved copy") + " in " + (Date.now() - t0) + " ms");
            fire("more");
            var nx = moreNext; moreNext = null;
            if (nx && merged) moreOf(nx[0], nx[1]);
        }, function (e) { delete moreBusy[k]; moreNext = null; TV.log("a category's other titles: " + (e && e.message)); });
        return null;
    }
    // a title read that way, found by its id while its category is kept (js/data.js titleById)
    function moreById(id) {
        for (var k in moreCats) { var l = moreCats[k]; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; }
        var x = (extra.movies && extra.movies.byId[id]) || (extra.series && extra.series.byId[id]);
        if (x) return x;
        wantId(id);
        return null;
    }
    /* ---------- (3.6, #226) an addon's catalog, page after page ----------
       Only the first page of each was read (20 titles with AIOStreams), whatever the addon has. The next ones are asked
       as the grid's end comes near (js/vod.js askMore): the category's own; in All, those of three catalogs at a time,
       the least read first. Kept while APL TV is open, after the titles of the catalog itself, never in its saved copy.
       A title already in one of your lists stays there, as at the loading (js/stremio.js addonCatalogs). */
    var PAGED_CAT = 2000, PAGED_ALL = TV.LOW_RAM ? 4000 : 10000, pagedN = 0;
    var paged = { movies: { by: {}, ids: {}, busy: false }, series: { by: {}, ids: {}, busy: false } };
    function pagedOf(kind, catId) {
        var P = paged[kind], part = merged[kind], out = [];
        function add(id) { if (P.by[id]) P.by[id].items.forEach(function (x) { if (!part.byId.get(x.id)) out.push(x); }); }
        if (!pagedN) return out;
        if (catId === "all") part.cats.forEach(function (c) { add(c.id); }); else add(catId);
        return out;
    }
    /* The next page asked: true, and done(titles added) once it came. false: nothing more, or one is on its way */
    function nextPage(kind, catId, done) {
        var part = merged && merged[kind], P = paged[kind];
        if (!part || !TV.stremio || P.busy || pagedN >= PAGED_ALL || (catId === "all" && part.items.length >= 5000)) return false;
        var srcs = {};
        sources().forEach(function (s) { if (s.type === "stremio" && !s.off) srcs[s.id] = s; });
        var l = part.cats.filter(function (c) {
            var p = P.by[c.id];
            return (catId === "all" || c.id === catId) && !c.off && srcs[c.id.slice(0, c.id.indexOf(":"))] && (!p || (!p.end && Date.now() >= p.wait));
        });
        l.forEach(function (c) { if (!P.by[c.id]) P.by[c.id] = { items: [], next: c.next || (part.byCat[c.id] || []).length, pages: 0, dry: 0, wait: 0, end: false }; });
        l = l.sort(function (a, b) { return P.by[a.id].pages - P.by[b.id].pages; }).slice(0, 3);
        if (!l.length) return false;
        P.busy = true;
        var n = 0;
        Promise.all(l.map(function (c) {
            var p = P.by[c.id], from = p.next;
            return TV.stremio.page(srcs[c.id.slice(0, c.id.indexOf(":"))], c.id, from).then(function (r) {
                var had = p.items.length;
                p.pages++;
                if (!r || !r.got) { p.end = true; return; }
                p.next += r.got;
                r.items.forEach(function (x) {
                    if (P.ids[x.id] || (merged && merged[kind].byId.get(x.id))) return;
                    P.ids[x.id] = 1; pagedN++; n++;
                    p.items.push(addVirtual(x));           // found again by its id: My List, Continue Watching
                });
                // an addon that gives the same page again and again (skip not read): stopped after two without a new title
                p.dry = p.items.length > had ? 0 : p.dry + 1;
                if (p.dry >= 2 || p.items.length >= PAGED_CAT) p.end = true;
                c.count = (c.count || 0) + p.items.length - had;
                TV.log("addon catalog " + c.name + ": " + (p.items.length - had) + " more titles (from " + from + ")" + (p.end ? ", the last" : ""));
            }, function (e) { p.wait = Date.now() + 15000; TV.log("addon catalog " + c.name + ": its titles from " + from + " not read (" + ((e && e.message) || e) + ")"); });
        })).then(function () { P.busy = false; if (done) done(n); });
        return true;
    }
    /* (2.4.2) Titles of a playlist its helper keeps that are not in memory, found there by name (TMDB's lists: Home's
       rows, View Catalog, Universes, a title's More Like This, findTitles) or by number (a title kept on another
       screen, titleById): kept here while the catalog stays, 20,000 at most. Each title asked once; the ones asked within
       40 ms together, in one request to each helper copy (service.js catMatch, Helper.java the same). */
    var extra = { movies: null, series: null }, extraAsked = { movies: {}, series: {} }, idsAsked = {};
    function extraOf(kind) { return extra[kind] || (extra[kind] = { byId: {}, idx: new Map(), n: 0 }); }
    function extraAdd(kind, x) {
        var e = extraOf(kind);
        if (e.byId[x.id] || (merged && merged[kind].byId.get(x.id))) return;
        if (e.n >= 20000) { extra[kind] = null; e = extraOf(kind); }
        e.byId[x.id] = x; e.n++;
        var k = titleKey(x.title || x.name);
        if (k.length < 2) return;
        var h = keyHash(k), v = e.idx.get(h);
        if (v === undefined) e.idx.set(h, x); else if (Array.isArray(v)) v.push(x); else e.idx.set(h, [v, x]);
    }
    function extraFind(kind, k) { var e = extra[kind]; return e ? idxFind(e.idx, k) : []; }
    // the parts of this kind the helper keeps: { id, store }
    function helperParts(kind) {
        var out = [];
        if (capOn) Object.keys(cats).forEach(function (id) { var p = cats[id] && cats[id][kind]; if (p && p.capped && p.capped.helper) out.push({ id: id, store: p.capped.helper }); });
        return out;
    }
    var matchQ = { movies: null, series: null };
    function extraMatch(kind, idx, list) {
        var parts = helperParts(kind), asked = extraAsked[kind], q = matchQ[kind];
        if (!parts.length) return Promise.resolve();
        var mine = [];
        list.forEach(function (r) {
            [r.t, r.o].forEach(function (t) {
                var k = titleKey(t);
                if (k.length < 2 || asked[k] || idxFind(idx, k).length || extraFind(kind, k).length) return;
                asked[k] = 1;
                var w = S.fold(t).split(" ").filter(Boolean);
                if (w.length) mine.push(w);
            });
        });
        if (!mine.length) return q ? soon(q.done) : Promise.resolve();      // asked already: its answer (when still coming)
        if (!q) {
            q = matchQ[kind] = { titles: [] };
            q.done = new Promise(function (resolve) {
                setTimeout(function () {
                    matchQ[kind] = null;
                    var t0 = Date.now(), n = 0, titles = q.titles;
                    sequence(parts, function (p) {
                        return helperRows(p.id, kind, p.store, { op: "match", titles: titles, per: 10, max: 20000 }, function (x) { n++; extraAdd(kind, x); });
                    }).then(function () {
                        TV.log("titles looked for in the helper's copy of " + kind + ": " + titles.length + " asked, " + n + " rows that may be them, in " + (Date.now() - t0) + " ms");
                        resolve();
                    }, function () { resolve(); });
                }, 40);
            });
        }
        Array.prototype.push.apply(q.titles, mine);
        return soon(q.done);
    }
    // a row waits 1.5 s at most for the helper (a TV's helper is slower): what comes later is there the next time
    function soon(p) { return Promise.race([p, new Promise(function (r) { setTimeout(r, 1500); })]); }
    // a title asked by its number and not in memory: the helper's copy asked (once), "more" said when it came
    var idsQ = null;
    function wantId(id) {
        if (!capOn || idsAsked[id] || typeof id !== "string") return;
        var bar = id.indexOf("|"), srcId = id.slice(0, bar), t = id.charAt(bar + 1), kind = t === "m" ? "movies" : t === "s" ? "series" : "";
        var p = kind && cats[srcId] && cats[srcId][kind];
        if (bar < 0 || !p || !p.capped || !p.capped.helper) return;
        idsAsked[id] = 1;
        var sid = id.slice(bar + 2), k = srcId + "|" + kind;
        if (!idsQ) {
            idsQ = {};
            setTimeout(function () {
                var all = idsQ; idsQ = null;
                sequence(Object.keys(all), function (k2) {
                    var a = all[k2], n = 0;
                    return helperRows(a.src, a.kind, a.store, { op: "ids", ids: a.ids }, function (x) { n++; extraAdd(a.kind, x); }).then(function () {
                        TV.log("titles asked by their number from the helper's copy: " + n + " of " + a.ids.length);
                    });
                }).then(function () { fire("more"); });
            }, 50);
        }
        (idsQ[k] = idsQ[k] || { src: srcId, kind: kind, store: p.capped.helper, ids: [] }).ids.push(/^\d+$/.test(sid) ? +sid : sid);
    }
    /* Search in the saved copy too (js/search.js after its first results): the titles' searchable forms of each part of
       it are made the first time and saved with it (a line each), the next searches read those only */
    var moreFound = { q: null };
    // Put only the few newly found titles into the live catalog. Rebuilding both
    // complete VOD lists after every search page can exhaust memory on older TVs.
    function mergePortalItems(srcId, kind, part, rows) {
        var src = sourceOf({ src: srcId }), m = merged && merged[kind];
        if (!src || src.off || !forProfile(src) || !m || m.byId.parts[srcId] !== part) return 0;
        var wanted = {}, inPart = {}, inMerged = {}, catMap = {}, catAdded = false, start = m.items.length;
        rows.forEach(function (x) { wanted[x.id] = 1; });
        part.items.forEach(function (x) { if (wanted[x.id]) inPart[x.id] = 1; });
        m.items.forEach(function (x) { if (wanted[x.id]) inMerged[x.id] = 1; });
        m.cats.forEach(function (ct) { catMap[ct.id] = ct; });
        var partCats = {};
        part.cats.forEach(function (ct) { partCats[ct.id] = ct; });
        rows.forEach(function (x) {
            if (inMerged[x.id]) return;
            inMerged[x.id] = 1;
            var ct = catMap[x.cat] || partCats[x.cat];
            if (!ct) return;
            if (!catMap[x.cat]) {
                if (ct.raw) { var info = S.category(ct.raw); ct.name = info.name; ct.tag = info.tag; ct.lang = info.lang; ct.adult = info.adult; ct.group = info.group; }
                ct.ctag = ct.tag;
                if (TV.pref("tidyNames") === false && ct.raw) { ct.name = ct.raw; ct.tag = ""; }
                ct.srcName = sources().filter(notDebrid).length > 1 ? src.name : "";
                ct.count = 0; catMap[x.cat] = ct; m.cats.push(ct); catAdded = true;
            }
            if (!inPart[x.id]) { part.items.push(x); inPart[x.id] = 1; }
            m.items.push(x);
            (m.byCat[x.cat] = m.byCat[x.cat] || []).push(x);
            ct.count = part.capped && part.capped.total && part.capped.total[x.cat] ? Math.max(ct.count || 0, part.capped.total[x.cat], m.byCat[x.cat].length) : (ct.count || 0) + 1;
        });
        var n = m.items.length - start;
        part.cats = part.cats.map(function (ct) { return catMap[ct.id] || ct; });
        if (!n) return 0;
        if (catAdded) {
            merged._catMap = null;
            if (TV.pref("tidyCats") !== false) m.cats = S.sortCategories(m.cats);
            var ord = TV.pref("catOrder") || {}; m.cats = inOrder(m.cats, ord[kind]);
            applyOff();
        }
        // The last searchable block may have been made before these items arrived.
        prefolding = null;
        if (forms[kind] && start % BLK && forms[kind].blocks.length) forms[kind].blocks.pop();
        idxCache = {}; topLists = {}; genreLists = {}; trendLists = {}; oldMovies = null; refIndex = null;
        moreCats = {}; moreOrder = []; moreFound = { q: null }; groupCache = {}; verIndex = null;
        vodGen++; idxWaiting = {}; topLoading = {}; trendLoading = {}; genreLoading = {};
        portalSuffixCats[srcId] = null;
        return n;
    }
    function keepPortalFound(srcId, found) {
        var c = cats[srcId];
        if (!c || !stillThere(srcId)) return Promise.resolve(0);
        var added = 0, visible = 0;
        return sequence(["movies", "series"], function (kind) {
            var rows = found[kind].items, part = c[kind];
            if (!rows.length) return;
            var extra = found[kind].cats || [];
            var key = (kind === "movies" ? "catm:" : "cats:") + srcId;
            function append() { return appendVod(key, kind, srcId, rows, extra); }
            return append().then(function (result) {
                if (result || !usesDisk(key) || part.capped || busyN) return result;
                return vodGet(key).then(function (head) {
                    if (!head || head.packed === 3 || cats[srcId] !== c) return null;
                    return saveDiskVod(key, part, kind, srcId).then(function (ok) { return ok ? append() : null; });
                });
            }).then(function (result) {
                if (!result || cats[srcId] !== c) return;
                part.cats = result.cats;
                added += result.added.length;
                if (part.capped) {
                    part.capped.n = result.n;
                    result.added.forEach(function (x) { if (part.capped.total) part.capped.total[x.cat] = (part.capped.total[x.cat] || 0) + 1; });
                }
                var n = mergePortalItems(srcId, kind, part, rows);
                visible += n;
                // A disabled source or a different profile is kept on disk and will be
                // read when enabled, rather than appearing in the current profile.
            });
        }).then(function () {
            TV.log("portal search: " + added + " new titles saved, " + visible + " added to the current catalog");
            if (added || visible) updateSource(srcId, { counts: { live: c.live.chans.length, movies: nOf(c.movies), series: nOf(c.series) } });
            if (visible) fire("catalog");
            return visible;
        });
    }
    function searchMore(q0, done) {
        var q = S.fold(q0);
        if (!capOn || !q || moreFound.q === q) return;
        var me = moreFound = { q: q, movies: [], series: [] }, words = q.split(" ").sort(function (a, b) { return b.length - a.length; }), t0 = Date.now(), n = 0;
        var parts = [];
        Object.keys(cats).forEach(function (id) { ["movies", "series"].forEach(function (k) { var p = cats[id] && cats[id][k]; if (p && p.capped) parts.push({ id: id, kind: k, key: p.capped.key, helper: p.capped.helper }); }); });
        sequence(parts, function (p) {
            if (moreFound !== me) return null;
            // (the helper looks in its copy: only what it finds comes here)
            if (p.helper) return helperRows(p.id, p.kind, p.helper, { op: "find", words: words, max: 80 }, function (x) {
                var got = me[p.kind];
                if (moreFound === me && got.length < 40 && !merged[p.kind].byId.get(x.id)) got.push(x);
            }).then(function (j) { n += j && j.n || 0; });
            return vodGet(p.key).then(function (h) {
                if (!h || h.packed !== 3 || moreFound !== me) return null;
                var fn = unrow(h, p.kind, p.id), np = rowAt(p.kind, "name"), tp = rowAt(p.kind, "title"), k = 0, got = me[p.kind];
                return (function next() {
                    if (k >= h.parts || got.length >= 40 || moreFound !== me) return null;
                    var part = k++, fkey = p.key + "/f" + part, rows = null;
                    return TV.idb.get(fkey).then(function (text) {
                        if (typeof text === "string") return text;
                        return vodGet(p.key, part, h).then(function (r) {
                            rows = r || [];
                            var t = rows.map(function (x) { return S.fold(x[tp] || x[np] || "").replace(/\n/g, " "); }).join("\n");
                            TV.idb.set(fkey, t);
                            return t;
                        });
                    }).then(function (text) {
                        var lines = text.split("\n"), hits = [];
                        for (var i = 0; i < lines.length; i++) {
                            var ok = true;
                            for (var w = 0; w < words.length && ok; w++) if (lines[i].indexOf(words[w]) === -1) ok = false;
                            if (ok) hits.push(i);
                        }
                        n += lines.length;
                        if (!hits.length) return null;
                        return (rows ? Promise.resolve(rows) : TV.idb.get(p.key + "/" + part)).then(function (r) {
                            hits.forEach(function (i) {
                                var x = r && r[i], id = x && p.id + "|" + x[0];
                                if (!x || got.length >= 40 || merged[p.kind].byId.get(id)) return;
                                got.push(fn(x));
                            });
                        });
                    }).then(next);
                })();
            });
        }).then(function () {
            if (moreFound !== me) return;
            TV.log("search in the helper's or saved copies: " + (me.movies.length + me.series.length) + " more titles among " + n + " in " + (Date.now() - t0) + " ms");
            if (me.movies.length || me.series.length) done();
        }, function (e) { TV.log("search in the saved copies: " + (e && e.message)); });
    }
    /* (2.4.2) Rows the helper keeps (service.js catQuery) made into titles, each given to fn. The helper no longer having
       them (its storage emptied): the playlist loaded again, once */
    var reloadAsked = {};
    function helperRows(srcId, kind, store, q, fn) {
        var src = sourceOf({ src: srcId }), c = cats[srcId], dropY = (c && c.dropY && c.dropY[kind]) || 0, o = {};
        if (!src || !TV.helper || !TV.helper.xq) return Promise.resolve(null);
        var xf = xTitleFns(src), make = TV.titles.maker(srcId, kind), mk = kind === "movies" ? xf.movieOf : xf.seriesOf;
        q.store = store;
        return TV.helper.xq(q, kind, function (rows, keys) {
            for (var i = 0; i < rows.length; i++) {
                var r = rows[i];
                for (var k = 0; k < keys.length; k++) o[keys[k]] = r[k];
                var x = mk(o, dropY);
                if (x) fn(make(x));
            }
        }).then(null, function (e) {
            TV.log("the helper's copy of " + kind + ": " + (e && e.message));
            if (e && e.gone && !reloadAsked[srcId]) { reloadAsked[srcId] = true; whenQuiet(function () { refresh([src]); }); }
            return null;
        });
    }
    function cappedOf(srcId) {
        var c = cats[srcId];
        if (!c) return null;
        var m = c.movies && c.movies.capped, s = c.series && c.series.capped;
        return m || s ? { kept: (c.movies ? c.movies.items.length : 0) + (c.series ? c.series.items.length : 0), all: (m ? m.n : c.movies ? c.movies.items.length : 0) + (s ? s.n : c.series ? c.series.items.length : 0) } : null;
    }
    /* One save at a time per source: an unfinished copy still being written can't land after the finished one */
    var saving = {};
    function saveCatalog(c, vodKept) {
        var id = c.id, p = (saving[id] || Promise.resolve()).then(function () { return saveNow(c, vodKept); }, function () { return saveNow(c, vodKept); });
        saving[id] = p;
        p.then(function () { if (saving[id] === p) delete saving[id]; }, function () { if (saving[id] === p) delete saving[id]; });
        return p;
    }
    function saveNow(c, vodKept) {
        var id = c.id, saved = { movies: false, series: false };
        /* the movies and series did not change (a refresh of the channels only): their saved copies stay as they are.
           (2.1.3) vodKept: true (both), or { movies, series } (the very same ones came again: js/data.js took) */
        var keep = vodKept === true ? { movies: true, series: true } : vodKept || {};
        if (keep.movies && keep.series) { saved = { movies: true, series: true }; return saveHead(); }
        function part(k, key) {
            // (2.4.2) a catalog read to fit (capItems): its saved copy has all of it
            if (keep[k] || (c[k] && c[k].capped && !c[k].capped.helper)) { saved[k] = true; return Promise.resolve(); }
            return saveVod(key, c[k], k, id).then(function (r) { saved[k] = r !== false; });
        }
        // Room first: the previous copy goes before the new one is written
        function fitted(k) { return c[k] && c[k].capped && !c[k].capped.helper; }
        return Promise.all([keep.movies || fitted("movies") || usesDisk("catm:" + id) ? null : dropVod("catm:" + id), keep.series || fitted("series") || usesDisk("cats:" + id) ? null : dropVod("cats:" + id)]).then(function () {
            return part("movies", "catm:" + id);
        }).then(function () { return part("series", "cats:" + id); }).then(saveHead);
        function saveHead() {
            var head = { id: id, v: c.v || 1, at: c.at, type: c.type, account: c.account || null, epgUrl: c.epgUrl || "", live: pack(c.live, "live", id), parts: 3, saved: saved };
            if (c.unfinished) head.unfinished = true;
            if (c.addonCats) head.addonCats = true;          // (2.2, #106) a Stremio source's catalogs: read back at the next start
            if (c.tail) head.tail = c.tail;                  // (2.4.8) a portal's categories read to their end (js/stalker.js tailPages)
            if (c.dropY) head.dropY = c.dropY;               // (2.4.2) the year a provider gives all its titles (loadXtream sink)
            return TV.idb.set("cat:" + id, head).then(function (r) {
                if (TV.tidy) TV.tidy("the lists read again", 12000);
                TV.log("catalog saved: channels " + (r !== false) + ", movies " + saved.movies + ", series " + saved.series + (keep.movies && keep.series ? " (as they were)" : keep.movies ? " (the movies as they were)" : keep.series ? " (the series as they were)" : "") + (c.unfinished ? ", unfinished" : ""));
                return { live: r !== false, movies: saved.movies, series: saved.series };      // (2.1.3) what was saved (snap)
            });
        }
    }
    /* (3.4, reports #401 #440) The saved copies no list shows took the room of the ones that are: a playlist deleted on
       another screen (js/account.js takes it out of the list only) left its copy here for good, and one turned off keeps
       its own. The storage full, the playlist you watch was never saved, and came whole from the provider at each start.
       The copies of the ones gone go after each start; full: also those of the ones turned off, once a catalog finds no
       room (turned on again, it is read from the provider: readSaved). Promise of how many went. */
    function spareCopies(full) {
        return Promise.all(["cat:", "catm:", "cats:"].map(TV.idb.names)).then(function (l) {
            var list = TV.load("sources", null), by = {}, ids = {}, listed = false, gone = [], off = [];
            if (!Array.isArray(list) || !list.length) return 0;          // no playlist at all: maybe a list not read, nothing touched
            list.forEach(function (s) { if (s && s.id) by[s.id] = s; });
            l.forEach(function (keys) { keys.forEach(function (k) { listed = true; ids[k.replace(/^cat[ms]?:/, "").replace(/\/.*$/, "")] = 1; }); });
            Object.keys(listed ? ids : by).forEach(function (id) {
                if (saving[id]) return;
                if (!by[id]) { if (!cats[id]) gone.push(id); }
                else if (full && by[id].off && !usesDisk("catm:" + id)) off.push(id);
            });
            if (!gone.length && !off.length) return 0;
            return Promise.all(gone.concat(off).map(function (id) {
                if (by[id]) delete cats[id];                             // as after a start: a playlist turned off is not in memory
                return Promise.all([TV.idb.del("cat:" + id), dropVod("catm:" + id), dropVod("cats:" + id), by[id] ? null : TV.idb.del("epg:" + id)]);
            })).then(function () {
                if (gone.length) TV.log("saved copies of " + gone.length + " playlists that are gone: removed");
                if (off.length) TV.log("storage full: the saved copies of " + off.length + " playlists turned off removed (read from the provider when turned on again)");
                return gone.length + off.length;
            });
        });
    }
    TV.idb.spare = function () { return spareCopies(true); };
    /* (2.1, #84) A saved catalog is read in two steps: its head and its channels (a moment), then its movies and series.
       A big Stalker portal's 155,000 movies and 41,000 series took more than 20 s to read on an LG UR7500: boot.js took
       the update for a broken one and went back to the version installed, and installed by hand it sat on the APL TV
       screen for minutes. The screen now comes once they are read, or after 6 s at the latest, and they follow. */
    function readHead(id) {
        return TV.idb.get("cat:" + id).then(function (c) {
            if (!c || !c.live) {
                if (!usesDisk("catm:" + id)) return null;
                return { id: id, type: "stalker", v: CATALOG_V, live: { chans: [], cats: [] }, vodSaved: true };
            }
            if (!c.parts) return c;                         // an older shape: all in one
            c.live = unpack(c.live, "live", id);
            c.movies = null; c.series = null; c.vodSaved = true;
            return c;
        });
    }
    // (the movies, then the series: never both saved copies in memory at once, 2.0.3)
    function readVod(id, c) {
        return readVodPart("catm:" + id, "movies", id).then(function (movies) {
            c.movies = movies;
            if (c.type === "free" && TV.freeFilms) c.movies = TV.freeFilms.trim(c).movies;      // a store's package: its own films only
            return readVodPart("cats:" + id, "series", id);
        }).then(function (series) {
            c.series = series;
            if (usesDisk("catm:" + id)) c.diskReady = !!(c.movies && series);
            delete c.vodSaved;
            // a refresh of its channels came in the meantime (it kept the empty lists of the moment): these go with it
            var now = cats[id];
            if (now && now !== c && !hasVod(now) && (c.movies || series)) {
                now.movies = c.movies || now.movies; now.series = series || now.series; now.diskReady = c.diskReady;
            }
            return c;
        });
    }
    function emptyVod(c) { c.movies = c.movies || { cats: [], items: [] }; c.series = c.series || { cats: [], items: [] }; }

    /* At start-up: what is saved shows at once, sources older than 6 hours are refreshed after */
    function readNote(t0) {
        var n = 0, mem = global.performance && global.performance.memory;
        Object.keys(cats).forEach(function (k) { var c = cats[k]; n += (c.live && c.live.chans.length || 0) + (c.movies && c.movies.items && c.movies.items.length || 0) + (c.series && c.series.items && c.series.items.length || 0); });
        return " (" + n + " titles in " + (Date.now() - t0) + " ms since start" + (TV.SMALL ? ", little memory" : "") + (mem ? ", heap " + Math.round(mem.usedJSHeapSize / 1048576) + " MB" : "") + ")";
    }
    // a Stremio catalog saved by an earlier version of APL TV is left out; (2.2, #106) the addons' catalogs are kept
    function oldStremio(s, c) {
        if (s.type !== "stremio" || c.addonCats) return false;
        c.movies = { cats: [], items: [] }; c.series = { cats: [], items: [] }; delete c.vodSaved;
        return true;
    }
    /* (2.4.2) A playlist turned on again (Settings > a playlist > Use This Playlist): its saved catalog, read then.
       null when nothing was saved (it is loaded from the provider instead). */
    function readSaved(id) {
        var s = sources().filter(function (x) { return x.id === id; })[0];
        if (!s) return Promise.resolve(null);
        if (cats[id]) return Promise.resolve(cats[id]);
        return readHead(id).then(function (c) {
            if (!c) return null;
            return (!oldStremio(s, c) && c.vodSaved ? readVod(id, c) : Promise.resolve(c)).then(function () {
                emptyVod(c);
                if (!cats[id]) cats[id] = c;
                TV.log("saved catalog of a playlist turned on again: " + (c.live && c.live.chans ? c.live.chans.length : 0) + " channels, " + count(c) + " movies and series");
                return cats[id];
            });
        });
    }
    /* (2.5, #182) the same Plex server many times (added again at each sync while its computer was off): the first one stays,
       what a profile kept of the others is its own */
    function plexOnce() {
        var first = {}, out = [], twin = {}, n = 0;
        sources().forEach(function (s) {
            var k = s && s.type === "plex" && s.serverId;
            if (k && first[k]) { twin[s.id] = first[k]; n++; return; }
            if (k) first[k] = s.id;
            out.push(s);
        });
        if (!n) return;
        TV.log("playlists: the same Plex server " + (n + 1) + " times, kept once");
        if (TV.profiles) TV.profiles.list().forEach(function (p) {
            if (p.srcs && p.srcs.some(function (x) { return twin[x]; })) TV.profiles.update(p.id, { srcs: p.srcs.map(function (x) { return twin[x] || x; }).filter(function (x, i, a) { return a.indexOf(x) === i; }) });
        });
        saveSources(out);
        Object.keys(twin).forEach(function (id) { TV.idb.del("cat:" + id); dropVod("catm:" + id); dropVod("cats:" + id); TV.idb.del("epg:" + id); });
    }
    function start(progress) {
        plexOnce();
        var list = sources().filter(function (s) { return forProfile(s); }), reads = [], gaps = {}, t00 = Date.now();      // (2.4) this profile's
        /* a playlist turned off keeps its saved catalog, but is never loaded nor refreshed (#36).
           (2.4.2) Nor read: its titles were read into memory at each start all the same, never shown. Crash reports #249
           (a Samsung of 1.5 GB: 11 saved playlists, 791,344 titles read for none shown, then closed), #217 #299 (a
           Realtek box: 263,000 read for 30,000 shown). Read when it is turned on again (readSaved). */
        var offN = list.filter(function (s) { return s.off; }).length;
        if (offN) TV.log("playlists turned off: " + offN + ", their saved catalogs not read");
        return (TV.epg && TV.epg.prune ? TV.epg.prune() : Promise.resolve()).then(function () { return Promise.all(list.map(function (s) {
            if (s.off) return null;
            return readHead(s.id).then(function (c) {
                if (!c) return;
                if (!oldStremio(s, c) && c.vodSaved) reads.push({ s: s, c: c });
                cats[s.id] = c;
            });
        })); }).then(function () {
            var missing = list.filter(function (s) { return !s.off && !cats[s.id]; });
            var vod = sequence(reads, function (r) {
                return readVod(r.s.id, r.c).then(function (c) {
                    if (!c.movies || !c.series) gaps[r.s.id] = 1;
                }, function (e) { gaps[r.s.id] = 1; TV.log("saved movies and series of " + r.s.name + ": " + e.message); });
            });
            var inTime = false;
            function gotVod() {
                // the ones whose movies or series were not saved (or not read): loaded again in the background
                var partial = list.filter(function (s) { return !s.off && !usesDisk("catm:" + s.id) && cats[s.id] && (gaps[s.id] || !cats[s.id].movies || !cats[s.id].series); });
                list.forEach(function (s) { if (cats[s.id]) emptyVod(cats[s.id]); });
                /* (2.2.1) not right after APL TV stopped within minutes of its start: with the TV's storage full (nothing
                   saved), every start loaded all of it again and closed again 1 to 5 min later (crash report #181: 7
                   playlists, 580,000 titles, 10 stops in 1 h 30). Their channels now, the rest at the next start. */
                var bb = TV.blackbox && TV.blackbox.prev, quick = !!(bb && bb.v === 1 && bb.shown && !bb.end && bb.at && bb.started && bb.at - bb.started < 5 * 60000);
                if (partial.length && quick) { TV.log("movies and series: not loaded again (" + partial.length + "): APL TV stopped soon after its last start"); partial = []; }
                setTimeout(resaveOld, 30000);
                spareCopies(false).then(null, function () {});
                /* (3.6, #448) with a lot of titles shown already, not on top of the start's own work (the indexes, the public
                   guides, whose slices took 16 s on that phone): once they are done, 90 s at the latest */
                var since = Date.now(), lots = Object.keys(cats).reduce(function (n, k) { return n + count(cats[k]); }, 0) > 80000;
                if (partial.length) setTimeout(function go() {
                    if (lots && Date.now() - since < 90000 && (Date.now() - since < 12000 || idxWaiting.movies || idxWaiting.series || (TV.epg && TV.epg.busy && TV.epg.busy()))) { setTimeout(go, 1500); return; }
                    TV.log("movies and series: loading again in the background (" + partial.length + ")");
                    sequence(partial, function (s) { return loadSource(s, function () {}).catch(function (e) { TV.log("background " + s.name + ": " + e.message); }); }).then(rebuild);
                }, 4000);
            }
            return Promise.race([vod.then(function () { inTime = true; }), new Promise(function (ok) { setTimeout(ok, 6000); })]).then(function () {
                if (inTime) { gotVod(); if (reads.length) TV.log("saved catalog read" + readNote(t00)); if (TV.tidy) TV.tidy("after the start", 35000); }
                else {
                    TV.log("movies and series: still reading their saved copies (" + reads.length + "), the screen first");
                    list.forEach(function (s) { if (cats[s.id]) emptyVod(cats[s.id]); });
                    vod.then(function () { TV.log("movies and series: saved copies read" + readNote(t00)); gotVod(); rebuild(); });
                }
                rebuild();
                if (!missing.length) return;
                return sequence(missing, function (s) { return loadSource(s, progress, true).catch(function (e) { TV.log("load " + s.name + ": " + e.message); TV.toast(s.name + " : " + e.message, true); }); })
                    .then(rebuild);
            }).then(function () {
                // and the ones saved unfinished (closed while a big portal was loading, or its movies did not come),
                // once their saved movies and series are in
                (inTime ? Promise.resolve() : vod).then(function () {
                    staleRefresh(list);
                });
            });
        });
    }
    /* The playlists that are due, read again once nothing plays: at the start, and (#179) every so many hours while
       APL TV stays open, for the ones you gave a delay of your own */
    var staleWait = false;
    function due(s) { var c = cats[s.id]; return !s.off && !!c && (c.unfinished || (!s.file && s.type !== "folder" && Date.now() - (c.at || 0) > maxAge(s)) || (c.v || 1) < CATALOG_V); }
    function staleRefresh(list) {
        var old = list.filter(due);
        if (!old.length || staleWait) return;
        staleWait = true;
        var heavy = old.some(function (s) { return medium(cats[s.id]); }), mark = TV.load("bigRefresh", null);
        if (mark && Date.now() - mark.at < bigWait(mark)) TV.log("the last full refresh of a big playlist closed APL TV" + (mark.n > 1 ? " (" + mark.n + " times in a row)" : "") + ": its channels only, its movies and series again after " + new Date(mark.at + bigWait(mark)).toISOString().slice(0, 16).replace("T", " ") + " UTC");
        whenQuiet(function () { staleWait = false; refresh(old, function () {}, function (s) { return s.type === "stalker" ? (usesDisk("catm:" + s.id) && !cats[s.id].diskReady) || !stalkerFull(s) : TV.SMALL || (big(cats[s.id]) && !fullDue(s)); }); }, heavy);
    }
    setInterval(function () {
        if (!merged || busyN > 0) return;
        staleRefresh(sources().filter(function (s) { return typeof s.every === "number" && forProfile(s) && !(cats[s.id] || {}).unfinished; }));
    }, 10 * 60000);
    /* (#179) What a playlist brings. Taken off: gone at once, here and from the saved copy; put back: read again (true) */
    function setSkip(id, skip) {
        if (diskMoves[id]) return diskMoves[id].then(function () { return setSkip(id, skip); });
        var s = sources().filter(function (x) { return x.id === id; })[0], c = cats[id], was = s && s.skip || {}, more = false, keep = {}, any = false;
        if (!s) return Promise.resolve(false);
        ["live", "movies", "series"].forEach(function (k) {
            if (was[k] && !skip[k]) more = true;
            if (skip[k]) any = true;
            if (k !== "live") keep[k] = !skip[k];
            if (c && skip[k]) c[k] = none(k);
        });
        updateSource(id, { skip: any ? { live: skip.live ? 1 : undefined, movies: skip.movies ? 1 : undefined, series: skip.series ? 1 : undefined } : undefined });
        if (!c) return Promise.resolve(more);
        updateSource(id, { counts: { live: c.live.chans.length, movies: nOf(c.movies), series: nOf(c.series) } });
        rebuild();
        return saveCatalog(c, keep).then(function () { return more; }, function () { return more; });
    }
    /* Refreshing a big account is seconds of heavy work for the TV (reading and saving 200,000 titles: up
       to 12 s on the LG G5, the first channel then took 12 s to show). It waits for a quiet moment: the
       remote unused for 45 s (counted from the start too) and no channel starting, so zapping and moving
       around stay quick. After 20 minutes it goes ahead anyway. */
    var bootAt = Date.now(), DAY = 24 * 3600 * 1000;
    /* A big account (crash reports from Samsung TVs: 40,000 channels and 185,000 movies, or 10,000 and 66,000): its
       automatic refresh read every movie and series again while the ones from before were still in memory, a minute
       or two after the start, with a channel playing and the public guides loading, and the TV closed APL TV. Closed
       before the save, the catalog stayed old and the next start did the same: 8 closings in an hour on one TV.
       Now its refresh brings its channels, its movies and series once a day only, never while a video plays nor with
       the public guides loading; and after a full refresh that closed APL TV, its channels only for a day. */
    function hasVod(c) { return !!(c && c.movies && c.series && (c.movies.items.length || c.series.items.length)); }
    /* (2.1, #84) A Stalker portal gives its movies and series 14 at a time: thousands of pages for a big one (30 to 60
       minutes on an LG TV, and APL TV closed in the middle, then started over at the next start). Its automatic refresh
       brings its channels only; its movies and series are read again by Refresh Now (Settings, the playlist), or when
       they never all came (unfinished), or for a catalog of an older shape. Not after one that closed APL TV today. */
    function stalkerFull(s) {
        var c = cats[s.id], mark = TV.load("bigRefresh", null);
        if (!hasVod(c)) return true;
        if (mark && mark.id === s.id && Date.now() - mark.at < bigWait(mark)) return false;
        return !!c.unfinished || (c.v || 1) < CATALOG_V;
    }
    /* (2.4.2) After a full refresh that closed APL TV: 1 day of its channels only, 3 days after two in a row, 7 after three.
       Crash reports #300 #275 #246 #242: Samsung TVs closed by the refresh of a playlist of 250,000 titles, which came
       back each day. Refresh Now (Settings, the playlist) still reads it all. */
    function bigWait(mark) { var n = mark && mark.n || 1; return (n >= 3 ? 7 : n === 2 ? 3 : 1) * DAY; }
    function big(c) { return !!c && ((c.live && c.live.chans.length || 0) > 20000 || count(c) > 80000); }
    function fullDue(s) {
        var c = cats[s.id], mark = TV.load("bigRefresh", null);
        if (mark && mark.id === s.id && Date.now() - mark.at < bigWait(mark)) return false;
        return !c || !!c.unfinished || Date.now() - (c.at || 0) > DAY || (c.v || 1) < CATALOG_V;
    }
    function whenQuiet(fn, heavy) {
        var since = Date.now();
        (function check() {
            var still = Date.now() - Math.max(TV.keyAt || 0, bootAt) > 45000 && !(TV.player && TV.player.isBuffering());
            /* A device with little memory, or a big account: never while a video plays, nor in the background (the
               refresh on top of a channel was what Android stopped the page for, on a Fire TV Stick), nor while the
               public guides load, and not after 20 minutes either */
            if ((TV.SMALL || heavy) && (document.hidden || (heavy && TV.epg && TV.epg.busy && TV.epg.busy()))) { setTimeout(check, 5000); return; }
            // nor under the screen saver, which loads big pictures (two reports closed with both at once)
            if (heavy && TV.saver && TV.saver.isShown && TV.saver.isShown()) { setTimeout(check, 5000); return; }
            /* Any TV: never while a video plays, even after 20 minutes (the crash reports: Samsung TVs closed APL TV
               with a refresh started on top of a movie or a channel, on accounts of every size) */
            if (TV.player && TV.player.current && TV.player.current()) { setTimeout(check, 5000); return; }
            /* (3.5, report #445) nor while your phone edits the lists: the remote does not move then, and the refresh started
               right in the middle of it, 45 s after Edit on Your Phone was opened */
            if (TV.phoneEdits && TV.phoneEdits()) { setTimeout(check, 5000); return; }
            if (still || Date.now() - since > 20 * 60000) { TV.log("catalog refresh: starting (" + Math.round((Date.now() - bootAt) / 1000) + " s after start)"); fn(); }
            else setTimeout(check, 5000);
        })();
    }
    /* A list that weighs (crash reports of 29/11: Samsung TVs still closed at "catalog refresh: starting", in 1.4.16 and
       1.4.17, often right after thousands of public guide channels had loaded): its refresh starts with less in memory.
       The public guides and the search forms go first (made again afterwards and when Search opens). */
    function medium(c) { return !!c && ((c.live && c.live.chans.length || 0) > 8000 || count(c) > 40000); }
    function refresh(list, progress, liveOnly) {
        list = (list || sources().filter(function (s) { return forProfile(s); })).filter(function (s) { return !s.off; });
        var light = false;
        return sequence(list, function (s) {
            var only = typeof liveOnly === "function" ? liveOnly(s) : liveOnly, watch = !only && big(cats[s.id]);
            if (watch) {
                // still there at the next start: it closed APL TV; (2.4.2) n: how many times in a row
                var was = TV.load("bigRefresh", null);
                TV.save("bigRefresh", { id: s.id, at: Date.now(), n: was && was.id === s.id ? (was.n || 1) + 1 : 1 });
            }
            if (medium(cats[s.id])) {
                unfold();                           // ~15 MB less at the refresh's peak; made again when Search opens
                if (!light && TV.epg && TV.epg.lighten) { light = true; TV.epg.lighten(); }
            }
            return loadSource(s, progress || function () {}, false, only).then(function () { if (watch) TV.drop("bigRefresh"); }, function (e) { if (watch) TV.drop("bigRefresh"); TV.log("refresh " + s.name + ": " + e.message); });
        }).then(function () {
            rebuild();
            if (light && TV.epg && TV.epg.reExtra) setTimeout(TV.epg.reExtra, 20000);    // the public guides back, once it has settled
        });
    }
    function sequence(items, fn) {
        return items.reduce(function (p, it) { return p.then(function () { return fn(it); }); }, Promise.resolve());
    }

    /* ---------- channels: variants of one channel together ---------- */
    var groupCache = {};
    /* (3.8, #247) All Channels: a playlist often keeps its HD, FHD and 4K channels in categories of their own, and each version
       stayed a line. Two channels of one name are one when they have the same guide id, or the same country (their categories'
       code, or their own): "National Geographic" of two countries stays two channels, and so does another playlist's */
    function twins(a, b) {
        if (a.src !== b.src) return false;
        if (a.epg && b.epg && String(a.epg).toLowerCase() === String(b.epg).toLowerCase()) return true;
        var ta = catOf(a).tag, tb = catOf(b).tag;
        if (ta && ta === tb) return true;                       // (first: reading 40,000 names again took a TV a second)
        ta = (a.raw && S.channel(a.raw).tag) || ta; tb = (b.raw && S.channel(b.raw).tag) || tb;
        return !!ta && ta === tb;
    }
    function channelsIn(catId) {
        if (catId === "own") return TV.own ? TV.own.channels() : [];         // (Supporter) Your Channels
        if (groupCache[catId]) return groupCache[catId];
        var src;
        if (catId === "fav") src = favChannels();
        else if (catId === "recent") src = recentChannels();
        else if (String(catId).indexOf("grp:") === 0) { var cg = chanGroupOf(catId); src = cg ? uniqueChans(cg.ids) : []; }
        else if (catId === "all") src = merged ? merged.live.chans.filter(function (c) { var ct = catOf(c); return (TV.pref("showAdult") || !ct.adult) && !ct.off; }) : [];
        else src = merged && !catOf({ cat: catId }).off && merged.live.byCat[catId] || [];
        // a channel you hid: out of every list but your favorites and your own groups (you put it there)
        if (catId !== "fav" && String(catId).indexOf("grp:") !== 0 && chanHiddenIds()) { var hc = chanHiddenIds(); src = src.filter(function (c) { return !hc[c.id]; }); }
        var out = src;
        if (TV.pref("mergeQuality") && catId !== "fav" && catId !== "recent" && String(catId).indexOf("grp:") !== 0) {
            var seen = {};
            out = [];
            src.forEach(function (c) {
                var gs = seen[c.key] || (seen[c.key] = []), g = null;
                for (var i = gs.length - 1; i >= 0 && !g; i--) if (gs[i].cat === c.cat || (catId === "all" && twins(gs[i].self, c))) g = gs[i];
                if (g) {
                    g.variants = g.variants || [g.self];
                    g.variants.push(c);
                    return;
                }
                var e = { id: c.id, self: c, cat: c.cat };
                gs.push(e);
                out.push(e);
            });
            // 4K first only where it plays (TV.canUhd: a Fire TV Stick froze the picture of TF1 4K); else after HD
            var order = S.versionOrder(!TV.canUhd || TV.canUhd()), clean = TV.pref("tidyNames") !== false;
            out = out.map(function (e) {
                if (!e.variants) return e.self;
                var v = e.variants.slice().sort(order);
                var best = v[0], copy = {};
                Object.keys(best).forEach(function (k) { copy[k] = best[k]; });
                copy.variants = v; copy.num = Math.min.apply(null, v.map(function (x) { return x.num; }));
                if (!copy.logo) for (var i = 0; i < v.length; i++) if (v[i].logo) { copy.logo = v[i].logo; break; }
                // (3.8.1, #247) the line says "CANAL+ SPORT" even when its best version is "CANAL+ SPORT DOLBY"
                if (clean && !best.orig) { var sh = v.reduce(function (a, b) { return (b.cname || b.name).length < (a.cname || a.name).length ? b : a; }); if ((sh.cname || sh.name).length < (best.cname || best.name).length) copy.name = sh.name; }
                return copy;
            });
        }
        // A to Z (Settings > Channel Order, issue #18): by the name you see, "Canal+ 2" before "Canal+ 10"; Recent stays by time
        if (TV.pref("chanOrder") === "az" && catId !== "recent") out = byName(out);
        if (catId !== "fav" && catId !== "recent") groupCache[catId] = out;
        return out;
    }
    /* (2.4, #132, thanks heeeedi) The other versions (HD, FHD, 4K) of a channel shown alone (Favorites, Recent, your
       groups, Home's row): the channels of its name in its own category, then those of your other categories (#44), the
       best first ([] when it has none). Asked for each row of the guide (the replay of a favorite whose HD version keeps
       the archive): an index by name, made once for each playlist's catalog. */
    var keyIdx = null;
    function chansByKey(key) {
        if (!keyIdx || keyIdx.m !== merged) {
            keyIdx = { m: merged, by: {} };
            (merged ? merged.live.chans : []).forEach(function (x) { if (x.key) (keyIdx.by[x.key] = keyIdx.by[x.key] || []).push(x); });
        }
        return keyIdx.by[key] || [];
    }
    function variantsOf(c) {
        if (!c) return [];
        if (c.variants && c.variants.length > 1) return c.variants;
        if (!c.key || !merged) return [];
        var own = [], other = [];
        chansByKey(c.key).forEach(function (x) {
            if (x.id === c.id) return;
            var ct = catOf(x);
            if (ct.off || (ct.adult && !TV.pref("showAdult")) || isChanHidden(x)) return;
            (x.cat === c.cat ? own : other).push(x);
        });
        if (!own.length && !other.length) return [];
        // 4K first only where it plays, as in a category's row (channelsIn)
        return [c].concat(own, other).sort(S.versionOrder(!TV.canUhd || TV.canUhd()));
    }
    function byName(list) {
        return list.map(function (c) { return { c: c, k: S.fold(c.name || "").replace(/\d+/g, function (n) { return ("0000000000" + n).slice(-10); }) }; })
            .sort(function (a, b) { return a.k < b.k ? -1 : a.k > b.k ? 1 : 0; }).map(function (x) { return x.c; });
    }
    /* (2.4, #84) one map a kind: a Stalker portal or an Xtream server numbers its live, movie and series categories
       each from 1, so "src:7" can be a live genre AND a movie category. One map for all let the movie one take the
       live one's place: the live category showed its count, then "No channels here." when that movie category was
       hidden. A movie or a series looks in its own kind first, a channel (or a bare {cat}) in the live ones. */
    function catOf(ch) {
        if (!merged) return {};
        if (!merged._catMap) {
            merged._catMap = { live: {}, movie: {}, series: {} };
            [["live", "live"], ["movies", "movie"], ["series", "series"]].forEach(function (k) { merged[k[0]].cats.forEach(function (c) { merged._catMap[k[1]][c.id] = c; }); });
        }
        var m = merged._catMap, id = ch.cat, first = ch.kind === "movie" ? m.movie : ch.kind === "series" ? m.series : m.live;
        return first[id] || m.live[id] || m.movie[id] || m.series[id] || {};
    }
    function channel(id) {
        if (typeof id === "string" && id.indexOf("own:") === 0) return merged && TV.own ? TV.own.byId(id) : null;      // (#206) one of Your Channels
        var c = merged && merged.live.byId[id] || null, rec;
        if (!merged || id === undefined || id === null) return c;
        rec = nameMap()[id];
        if (!rec || !rec.c || (c && bareKey(c.key) === bareKey(rec.c))) return c;
        return chanByName(rec) || c;
    }

    /* ---------- (2.3) what you keep, found again by its name ----------
       Your favorites, groups, Recent, My List, likes, reminders and where you stopped are kept by the number each playlist
       gives a channel or a title. Another provider (another Xtream, another M3U) and every number changes, but TF1 stays
       TF1 and Breaking Bad stays Breaking Bad. So beside each number APL TV keeps the name it stood for ("names", synced
       with your account: { c: channel key, q: quality } or { k: title key, d: TMDB id }), and a number this playlist does
       not have (or that is now another channel) is read as the channel or the title of that name. Nothing is rewritten:
       a screen with the other provider still finds its own, and the old playlist back finds everything as it was. */
    var NOMAP = {}, namesSaveT = 0, chanIdx = null, titleIdx = null, epNums = {};
    function nameMap() { return TV.load("names", null) || NOMAP; }
    function remember(id, rec) {
        if (id === undefined || id === null || TV.privateSession) return;
        var m = TV.load("names", null), old;
        if (!m) { m = {}; TV.save("names", m); }
        old = m[id];
        if (old && old.c === rec.c && old.k === rec.k && old.q === rec.q && old.d === rec.d) return;
        delete m[id]; m[id] = rec;                      // the latest last: the oldest go first when there are too many
        if (!namesSaveT) namesSaveT = setTimeout(function () {
            namesSaveT = 0;
            var cur = TV.load("names", null) || {}, keys = Object.keys(cur);
            // (2.4) never the names of your favorites, groups and My List: they find them again when a playlist's numbers change
            if (keys.length > 6000) { var keep = keptIds(); keys.filter(function (k) { return !keep[k]; }).slice(0, keys.length - 6000).forEach(function (k) { delete cur[k]; }); }
            TV.save("names", cur);
        }, 3000);
    }
    function keptIds() {
        var o = {};
        function add(l) { (Array.isArray(l) ? l : []).forEach(function (id) { o[id] = 1; }); }
        add(favIds()); add(TV.load("mylist", [])); (chanGroups() || []).forEach(function (g) { add(g.ids); });
        try { for (var i = 0; i < global.localStorage.length; i++) { var k = global.localStorage.key(i); if (/^apltv\.(favs|mylist)@/.test(k)) add(JSON.parse(global.localStorage.getItem(k))); } } catch (e) {}
        return o;
    }
    function keepChan(c) { if (c && c.key) remember(c.id, c.q ? { c: c.key, q: c.q } : { c: c.key }); }
    function keepTitle(x) {
        if (!x || x.virtual || (x.kind !== "movie" && x.kind !== "series")) return;
        var r = { k: hideKey(x) };
        if (x.tmdb) r.d = String(x.tmdb);
        remember(x.id, r);
    }
    function bareKey(k) { k = String(k || ""); return k.slice(k.indexOf(":") + 1); }
    // the channel of that name here: the same quality if there is one, the same country first ("fr:tf1", then "tf1")
    function chanByName(rec) {
        if (!chanIdx || chanIdx.m !== merged) {
            chanIdx = { m: merged, full: {}, bare: {} };
            merged.live.chans.forEach(function (c) {
                if (!c.key) return;
                (chanIdx.full[c.key] = chanIdx.full[c.key] || []).push(c);
                var b = bareKey(c.key);
                if (b.length > 1) (chanIdx.bare[b] = chanIdx.bare[b] || []).push(c);
            });
        }
        var l = chanIdx.full[rec.c], i;
        if (!l) {
            l = chanIdx.bare[bareKey(rec.c)];
            var lang = rec.c.slice(0, Math.max(0, rec.c.indexOf(":")));
            if (l && lang) { var same = l.filter(function (c) { return c.key.indexOf(lang + ":") === 0; }); if (same.length) l = same; }
        }
        if (!l || !l.length) return null;
        for (i = 0; i < l.length; i++) if (l[i].q === rec.q) return l[i];
        return l[0];
    }
    /* A movie or a series by its number, or else by the name and year (or TMDB id) it stood for. The titles looked for
       are the few whose number this playlist does not have: one pass over the catalog finds them all (no index of
       400,000 names kept in the screen's memory) */
    function titleById(id) {
        if (!merged || id === undefined || id === null) return null;
        var x = merged.movies.byId.get(id) || merged.series.byId.get(id), rec = nameMap()[id];
        // its own number, unless that number is now another title here (a provider that numbered its list again)
        if (x && (!rec || !rec.k || hideKey(x) === rec.k)) return x;
        if (!x && (x = virtualById(id))) return x;
        if (!x && capOn && (x = moreById(id))) return x;        // (2.4.2) read from the saved copy (moreOf)
        return (rec && rec.k && titleByName(rec)) || x || null;
    }
    function yearless(vk) { return vk.slice(0, vk.lastIndexOf(":")); }
    function titleByName(rec) {
        var m = nameMap();
        if (!titleIdx || titleIdx.m !== merged || titleIdx.ref !== m) {
            var want = { m: {}, s: {} }, n = 0;
            Object.keys(m).forEach(function (id) {
                var r = m[id];
                var x0 = merged.movies.byId.get(id) || merged.series.byId.get(id);
                if (!r || !r.k || (x0 && hideKey(x0) === r.k)) return;
                var w = want[r.k.charAt(0)];
                if (!w) return;
                w[r.k.slice(2)] = 1; w["t:" + yearless(r.k.slice(2))] = 1; if (r.d) w["d:" + r.d] = 1; n++;
            });
            titleIdx = { m: merged, ref: m, m_: {}, s_: {} };
            if (n) [["movies", "m"], ["series", "s"]].forEach(function (p) {
                var w = want[p[1]], out = titleIdx[p[1] + "_"];
                merged[p[0]].items.forEach(function (x) {
                    var vk = vkNow(x), t;
                    if (w[vk] && !out[vk]) out[vk] = x;
                    if (x.tmdb && w["d:" + x.tmdb] && !out["d:" + x.tmdb]) out["d:" + x.tmdb] = x;
                    t = "t:" + yearless(vk);
                    if (w[t]) (out[t] = out[t] || []).length < 4 && out[t].push(x);
                });
            });
        }
        var kind = rec.k.charAt(0), ix = titleIdx[kind + "_"], vk = rec.k.slice(2), y = vk.slice(vk.lastIndexOf(":") + 1), l, i;
        if (!ix) return null;
        if (ix[vk]) return ix[vk];
        if (rec.d && ix["d:" + rec.d]) return ix["d:" + rec.d];
        // the same name, a year on one side only (a playlist without years); two different years: another film (a remake)
        l = ix["t:" + yearless(vk)] || [];
        for (i = 0; i < l.length; i++) { var ly = vkOf(l[i]).slice(vkOf(l[i]).lastIndexOf(":") + 1); if (!y || !ly || ly === y) return l[i]; }
        return null;
    }
    /* Everything you keep, its name noted while this playlist still has it (at each start, and before a playlist goes):
       the favorites, groups and the rest of every profile, the last channel and the one to start on, the reminders */
    function keepAllNames() {
        try { keepNames(); } catch (e) { TV.log("names: " + e.message); }
    }
    function keepNames() {
        if (!merged) return;
        var ids = {}, chans = {};
        function add(o, id) { if (id !== undefined && id !== null && id !== "") o[id] = 1; }
        try {
            for (var i = 0; i < global.localStorage.length; i++) {
                var k = global.localStorage.key(i), base = k && k.indexOf("apltv.") === 0 ? k.slice(6).replace(/@.*$/, "") : "", v;
                if (!/^(favs|recent|mylist|resume|likes|reminders|chanGroups|lastWatch)$/.test(base)) continue;
                try { v = JSON.parse(global.localStorage.getItem(k)); } catch (e) { continue; }
                if (!v) continue;
                if (base === "favs" || base === "recent") v.forEach(function (id) { add(chans, id); });
                else if (base === "chanGroups") v.forEach(function (g) { (g && g.ids || []).forEach(function (id) { add(chans, id); }); });
                else if (base === "reminders") v.forEach(function (r) { add(chans, r && r.id); });
                else if (base === "mylist") v.forEach(function (id) { add(ids, id); });
                else if (base === "likes") Object.keys(v).forEach(function (id) { add(ids, id); });
                else if (base === "resume") Object.keys(v).forEach(function (k2) { add(ids, v[k2] && v[k2].item); });
                else if (base === "lastWatch") { if (v.kind === "live") add(chans, v.id); else add(ids, v.item); }
            }
        } catch (e) {}
        add(chans, TV.pref("lastChannel")); add(chans, TV.pref("startPlay"));
        add(ids, (/^title:(.+)$/.exec(TV.pref("startPlay") || "") || [])[1]);
        var m = nameMap();
        Object.keys(chans).forEach(function (id) { var c = merged.live.byId[id]; if (c && !m[id]) keepChan(c); });
        Object.keys(ids).forEach(function (id) { var x = merged.movies.byId.get(id) || merged.series.byId.get(id); if (x && !m[id]) keepTitle(x); });
    }
    /* Resume points of a title this playlist knows by another number (the old provider's, or another screen's): the
       same movie, or the same episode of the same series (its season and number) */
    var aliasIx = null;
    function epOf(e) {
        if (!e || !e.ep) return "";
        if (e.sn !== undefined) return e.sn + "x" + e.en;
        var m = /(\d+)\D+(\d+)/.exec(e.epLabel || "");
        return m ? (+m[1]) + "x" + (+m[2]) : "?";
    }
    function aliases() {
        var r = resumes(), m = nameMap();
        if (aliasIx && aliasIx.r === r && aliasIx.m === merged && aliasIx.n === m && aliasIx.v === resumeVer) return aliasIx.by;
        var by = {};
        Object.keys(r).forEach(function (k) {
            var e = r[k], rec, it;
            if (!e || !e.item || merged.movies.byId.get(e.item) || merged.series.byId.get(e.item)) return;
            rec = m[e.item];
            // the title it is here (its name, a year on one side only, its TMDB id: titleById)
            if (!rec || !rec.k || !(it = titleByName(rec))) return;
            var a = it.id + "|" + (k === e.item ? "" : e.ep ? epOf(e) : "?");
            if (!by[a] || by[a].at < e.at) by[a] = { key: k, at: e.at || 0 };
        });
        aliasIx = { r: r, m: merged, n: m, v: resumeVer, by: by };
        return by;
    }
    // the key of the resume point of "item" (or of its episode "ep") kept under another number, if any
    function aliasKey(item, ep) {
        if (!merged || !item || item.virtual) return null;
        var by = aliases(), any = false, a;
        for (a in by) { any = true; break; }
        if (!any) return null;
        var n = ep ? epNums[item.id + "|" + ep.id] || (ep.season !== undefined ? [ep.season, ep.episode] : null) : null;
        if (ep && !n) return null;
        a = by[item.id + "|" + (ep ? n[0] + "x" + n[1] : "")];
        return a ? a.key : null;
    }
    /* That resume point, as this playlist's: its title's number here, and the episode's season and number (the page
       finds the episode by them: its number was the other playlist's) */
    function aliasResume(item, ep) {
        var k = aliasKey(item, ep);
        return k ? asHere(resumes()[k], item) : null;
    }
    function asHere(e, item) {
        var out, m;
        if (!e) return null;
        out = {};
        Object.keys(e).forEach(function (f) { out[f] = e[f]; });
        out.item = item.id; out.alias = true;
        if (e.ep && out.sn === undefined && (m = /(\d+)\D+(\d+)/.exec(e.epLabel || ""))) { out.sn = +m[1]; out.en = +m[2]; }
        return out;
    }
    // every key kept for this title under another number (taken out with it: Continue Watching, the history, unticked)
    function aliasKeys(item) {
        if (!merged || !item || item.virtual) return [];
        var r = resumes(), m = nameMap(), it;
        return Object.keys(r).filter(function (k) {
            var e = r[k], rec = e && e.item && e.item !== item.id && m[e.item];
            return !!rec && !!rec.k && !(merged.movies.byId.get(e.item) || merged.series.byId.get(e.item)) && !!(it = titleByName(rec)) && it.id === item.id;
        });
    }
    /* (2.4, #127) The live format of an Xtream playlist's channels: its own choice (Settings › Playlists › the playlist ›
       Live Stream Format), then the one you chose for all of them (Settings › Playback), then what this screen found for
       this playlist by itself (HLS for channels that froze or stuttered, MPEG-TS when HLS did not play: js/live.js), then
       the screen's default. mine: chosen by you, never changed by APL TV. */
    function liveFormatOf(src) {
        var g = TV.pref("liveFormat") === "m3u8" ? "m3u8" : "ts";
        if (!src) return { f: g, mine: false };
        if (src.liveFmt === "m3u8" || src.liveFmt === "ts") return { f: src.liveFmt, mine: true, own: true };
        if (TV.pref("liveFormatMine")) return { f: g, mine: true };
        var a = (TV.load("liveFmtAuto", {}) || {})[src.id];
        if (a === "m3u8" || a === "ts") return { f: a, mine: false, auto: true };
        return { f: g, mine: false };
    }
    // what this screen found for a playlist ("" forgets it); kept on this screen only (a TV and a phone differ)
    function setLiveFormatAuto(src, f) {
        var m = TV.load("liveFmtAuto", {}) || {};
        if (f) m[src.id] = f; else delete m[src.id];
        TV.save("liveFmtAuto", m);
    }
    function streamUrl(ch) {
        if (ch.url) return ch.url;
        var src = sourceOf(ch);
        if (!src) return "";
        var lf = liveFormatOf(src), f = lf.f, fm = src.account && src.account.formats;
        // HLS by default (a Fire TV, core.js) for an account that doesn't offer it: MPEG-TS; your own choice stays as it is
        if (f === "m3u8" && !lf.mine && fm && fm.length && fm.indexOf("m3u8") < 0) f = "ts";
        return xUrl(src, "live", ch.sid, f);
    }
    function sourceOf(x) { var id = x.src; var list = sources(); for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
    // (2.2, #104) a title of an Xtream playlist set to Playlist Information First (js/detail.js withOwn)
    function ownInfo(x) { var s = x && x.src ? sourceOf(x) : null; return !!(s && s.type === "xtream" && s.ownInfo); }

    /* ---------- favorites, recents, My List, resume points ---------- */
    function favIds() { return TV.load("favs", []) || []; }
    /* (2.3) Which kept number stands for each channel here: its own, or another playlist's of the same name (above) */
    var favMemo = null, listMemo = null;
    function favHere() {
        var f = favIds(), nm = nameMap(), ov = TV.own ? TV.own.version() : 0;
        if (favMemo && favMemo.f === f && favMemo.n === f.length && favMemo.m === merged && favMemo.nm === nm && favMemo.ov === ov) return favMemo.by;
        var by = {};
        f.forEach(function (id) { var c = channel(id); if (c && by[c.id] === undefined) by[c.id] = id; });
        favMemo = { f: f, n: f.length, m: merged, nm: nm, ov: ov, by: by };
        return by;
    }
    function favOf(id) { return merged ? favHere()[id] : (favIds().indexOf(id) !== -1 ? id : undefined); }
    function isFav(id) { return favOf(id) !== undefined; }
    // the kept numbers that are this channel here (its own, and another playlist's of the same name)
    function sameChan(id) { var c0 = channel(id); return function (x) { if (x === id) return true; var c = c0 && channel(x); return !!c && c.id === c0.id; }; }
    function toggleFav(id) {
        var f = favIds(), on = favOf(id) === undefined, same;
        if (on) { f.push(id); keepChan(channel(id)); }
        else { same = sameChan(id); f = f.filter(function (x) { return !same(x); }); }
        TV.save("favs", f);
        delete groupCache.fav;
        fire("favs");
        return on;
    }
    /* (3.8, #247) a line that stands for several versions (channelsIn): your favorite may be one of the others (its HD, kept
       before the FHD came first): its star shows, and taking it out takes that one */
    function favKey(ch) {
        if (!ch) return undefined;
        if (ch.variants && !isFav(ch.id)) for (var i = 0; i < ch.variants.length; i++) if (isFav(ch.variants[i].id)) return ch.variants[i].id;
        return ch.id;
    }
    function toggleFavOf(ch) {
        var on = toggleFav(favKey(ch)), n = 0;
        while (!on && isFav(favKey(ch)) && n++ < 20) toggleFav(favKey(ch));
        return on;
    }
    function uniqueChans(ids) {
        var seen = {};
        return ids.map(channel).filter(function (c) { if (!c || seen[c.id]) return false; seen[c.id] = 1; return true; });
    }
    function favChannels() { return uniqueChans(favIds()); }
    /* (2.2.1) a whole category at once (OK held on it in Live TV): on adds the ones missing at the end, in the
       category's order; off takes them all out. Returns how many changed. */
    function setFavs(ids, on) {
        var f = favIds(), n = 0, drop = [];
        ids.forEach(function (id) {
            var had = favOf(id) !== undefined;
            if (on && !had) { f.push(id); keepChan(channel(id)); n++; }
            else if (!on && had) { drop.push(sameChan(id)); n++; }
        });
        if (drop.length) f = f.filter(function (x) { return !drop.some(function (same) { return same(x); }); });
        if (n) { TV.save("favs", f); delete groupCache.fav; fire("favs"); }
        return n;
    }
    function moveFav(id, delta) {
        var f = favIds(), i = f.indexOf(favOf(id)), j = i + delta;
        if (i < 0 || j < 0 || j >= f.length) return false;
        f.splice(j, 0, f.splice(i, 1)[0]);
        TV.save("favs", f);
        return true;
    }
    /* Your own groups of channels (hold OK on a channel > Add to a Group): [{ id, name, ids }], shown in
       Live TV and the Guide after Favorites, in the order you add their channels */
    function chanGroups() { return TV.load("chanGroups", []) || []; }
    function saveGroups(g) {
        TV.save("chanGroups", g);
        Object.keys(groupCache).forEach(function (k) { if (k.indexOf("grp:") === 0) delete groupCache[k]; });
        fire("groups");
    }
    function addChanGroup(name) { var g = chanGroups(), id = TV.uid(); g.push({ id: id, name: String(name).slice(0, 40), ids: [] }); saveGroups(g); return id; }
    function renameChanGroup(id, name) { var g = chanGroups(); g.forEach(function (x) { if (x.id === id) x.name = String(name).slice(0, 40); }); saveGroups(g); }
    function deleteChanGroup(id) { saveGroups(chanGroups().filter(function (x) { return x.id !== id; })); }
    // (2.3) where this channel is in a group: its own number, or another playlist's of the same name
    function posIn(ids, chId) {
        var i = ids.indexOf(chId), same;
        if (i >= 0 || !merged) return i;
        same = sameChan(chId);
        for (i = 0; i < ids.length; i++) if (same(ids[i])) return i;
        return -1;
    }
    function toggleChanGroup(id, chId) {
        var g = chanGroups(), on = false;
        g.forEach(function (x) {
            if (x.id !== id) return;
            var i = posIn(x.ids, chId);
            if (i < 0) { x.ids.push(chId); keepChan(channel(chId)); on = true; } else { var same = sameChan(chId); x.ids = x.ids.filter(function (y) { return !same(y); }); }
        });
        saveGroups(g);
        return on;
    }
    function moveInChanGroup(id, chId, delta) {
        var g = chanGroups(), moved = false;
        g.forEach(function (x) {
            if (x.id !== id) return;
            var i = posIn(x.ids, chId), j = i + delta;
            if (i < 0 || j < 0 || j >= x.ids.length) return;
            x.ids.splice(j, 0, x.ids.splice(i, 1)[0]); moved = true;
        });
        if (moved) saveGroups(g);
        return moved;
    }
    function chanGroupOf(catId) { var id = String(catId).replace(/^grp:/, ""); return chanGroups().filter(function (x) { return x.id === id; })[0] || null; }
    function pushRecent(id) {
        if (TV.privateSession) return;
        var same = sameChan(id), r = (TV.load("recent", []) || []).filter(function (x) { return !same(x); });
        r.unshift(id);
        keepChan(channel(id));
        TV.save("recent", r.slice(0, 30));
    }
    function recentChannels() { return uniqueChans(TV.load("recent", []) || []).filter(function (c) { return !TV.profiles.isKid() || kidOK(c); }); }

    function myList() { return TV.load("mylist", []) || []; }
    // (2.3) which kept number stands for each title here (as favHere)
    function listHere() {
        var l = myList(), nm = nameMap();
        if (listMemo && listMemo.l === l && listMemo.n === l.length && listMemo.m === merged && listMemo.nm === nm) return listMemo.by;
        var by = {};
        l.forEach(function (id) { var t = titleById(id); if (t && by[t.id] === undefined) by[t.id] = id; });
        listMemo = { l: l, n: l.length, m: merged, nm: nm, by: by };
        return by;
    }
    function inMyList(id) { return merged ? listHere()[id] !== undefined : myList().indexOf(id) !== -1; }
    function toggleMyList(id) {
        keepVirtual(id);
        var l = myList(), on = !inMyList(id), t0;
        if (on) { l.unshift(id); keepTitle(titleById(id)); }
        else { t0 = titleById(id); l = l.filter(function (x) { if (x === id) return false; var t = t0 && titleById(x); return !(t && t.id === t0.id); }); }
        TV.save("mylist", l);
        fire("mylist");
        return on;
    }

    /* Channels hidden by you (OK held on a channel > Hide This Channel): every quality of it, out of the channel lists,
       the guide, Home, Recent and search. Your favorites and your own groups keep it. Settings > Hidden Channels. */
    var chanIdsMemo = null;
    function hiddenChans() { return TV.load("hiddenChans", {}) || {}; }
    function chanHiddenIds() {
        if (chanIdsMemo === null) {
            var h = hiddenChans(), ids = {}, n = 0;
            Object.keys(h).forEach(function (k) { (h[k].ids || [k]).forEach(function (id) { ids[id] = 1; n++; }); });
            chanIdsMemo = n ? ids : false;
        }
        return chanIdsMemo;
    }
    function isChanHidden(ch) {
        var ids = ch && chanHiddenIds();
        return !!ids && (!!ids[ch.id] || !!(ch.variants && ch.variants.some(function (v) { return ids[v.id]; })));
    }
    function setChanHidden(ch, on) {
        var h = hiddenChans(), ids = ch.variants ? ch.variants.map(function (v) { return v.id; }) : [ch.id];
        Object.keys(h).forEach(function (k) { if ((h[k].ids || [k]).some(function (id) { return ids.indexOf(id) >= 0; })) delete h[k]; });
        if (on) h[ch.id] = { t: ch.name, at: Date.now(), ids: ids };
        TV.save("hiddenChans", h);
        chanIdsMemo = null; groupCache = {};
        fire("hidden");
    }
    function hiddenChanList() { var h = hiddenChans(); return Object.keys(h).map(function (k) { return { key: k, t: h[k].t, at: h[k].at }; }).sort(function (a, b) { return b.at - a.at; }); }
    function unhideChan(key) { var h = hiddenChans(); delete h[key]; TV.save("hiddenChans", h); chanIdsMemo = null; groupCache = {}; fire("hidden"); }

    /* Titles hidden by you: every version of the title (same name and year) disappears everywhere */
    function hiddenMap() { return TV.load("hidden", {}) || {}; }
    /* (2.0, #82) Titles a grown-up chose for the kids profiles (1) or hid from them (-1), every version alike:
       { key: { v, id, kind, t } }. A chosen one shows on a kids profile whatever its age; a kids profile set to "Only
       Titles You Choose" shows only those. */
    function kidsPicks() { return TV.load("kidsPick", {}) || {}; }
    function kidsPick(x) { var p = x && x.kind && kidsPicks()[hideKey(x)]; return p ? p.v : 0; }
    function setKidsPick(x, v) {
        var m = kidsPicks(), k = hideKey(x);
        if (v) m[k] = { v: v, id: x.id, kind: x.kind === "series" ? "series" : "movies", t: x.title || x.name || "" }; else delete m[k];
        TV.save("kidsPick", m);
        groupCache = {};
        fire("hidden");
    }
    function kidsChosen() {
        var m = kidsPicks(), c = merged, out = [];
        Object.keys(m).forEach(function (k) {
            var p = m[k]; if (p.v !== 1 || !c) return;
            var it = (c[p.kind] && c[p.kind].byId && c[p.kind].byId.get(p.id)) || null;
            if (it && hideKey(it) === k) out.push(it);                         // the same title (a playlist may give two one number)
        });
        return out;
    }
    /* (2.0, n°5) A title you keep (a collection of yours): its number in the playlist, and its name and year to find it
       again when the playlist gives it another number */
    /* (3.1) A file of this device is marked by its playlist (src): what keeps it (a collection, a multiview, a channel of
       yours) stays on this screen (js/account.js isOwn). away: told to someone, by its title alone */
    function titleRef(x, away) {
        var own = TV.folders && TV.folders.own(x), r = { id: own && away ? "" : x.id, kind: x.kind === "series" ? "series" : "movies", k: hideKey(x), t: x.title || x.name || "" };
        if (own && !away) r.src = x.src;
        return r;
    }
    var refIndex = null;
    function fromRef(p) {
        var c = merged;
        if (!c || !p || !c[p.kind]) return null;
        var it = c[p.kind].byId.get(p.id);
        if (it && (!p.k || hideKey(it) === p.k)) return it;
        if (!p.k) return null;
        /* (2.4.2) the first title of that name and year, from the index of versions (js/data.js versionIndex): an object of
           every title's key (refIndex) was some 100 bytes a title, a big playlist's tens of megabytes */
        var vk = p.k.slice(2), l = versionIndex(p.k.charAt(0) === "s" ? "series" : "movie").get(keyHash(vk));
        l = l === undefined ? [] : Array.isArray(l) ? l : [l];
        for (var i = 0; i < l.length; i++) if (hideKey(l[i]) === p.k) return l[i];
        return null;
    }
    // (2.4.2) a small title (js/titles.js) keeps its name and year once (_vk), not this text too
    function hideKey(x) { if (x._hk) return x._hk; var k = (x.kind === "series" ? "s:" : "m:") + vkOf(x); if (!TV.titles.isSmall(x)) x._hk = k; return k; }
    /* (2.6) Settings > Hidden Words: a title or a channel with one of these words in its name is hidden like the others.
       Whole words, whatever their accents and capitals; the name in the playlist counts too ("XMAS| Elf") */
    var wordRe = null, wordFrom = "";
    function wordsOn() { var l = TV.pref("hiddenWords"); return Array.isArray(l) ? l : []; }
    function wordTest() {
        var l = wordsOn(), sig = l.join("\n");
        if (sig === wordFrom) return wordRe;
        wordFrom = sig;
        var safe = l.map(function (w) { return S.fold(w).trim(); }).filter(Boolean).map(function (w) { return w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "[\\s:._-]+"); });
        // no spaces between words in Chinese, Japanese, Thai: found anywhere there
        wordRe = safe.length ? new RegExp(safe.map(function (w) { return /[\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(w) ? w : "(?:^|[^a-z0-9\u00df-\u024f\u0370-\u06ff])" + w + "(?![a-z0-9\u00df-\u024f\u0370-\u06ff])"; }).join("|"), "i") : null;
        return wordRe;
    }
    function wordHit(x) {
        var re = wordTest();
        if (!re) return false;
        return re.test(x.kind ? vkNow(x) : S.fold(x.name || "")) || re.test(x.raw || x.name || "");
    }
    // how many titles and channels these words hide (for Settings)
    function wordCount() {
        var n = 0;
        if (merged && wordTest()) [merged.live.chans, merged.movies.items, merged.series.items].forEach(function (l) { (l || []).forEach(function (x) { if (wordHit(x)) n++; }); });
        return n;
    }
    function setWords(l) { TV.setPref("hiddenWords", l); groupCache = {}; fire("hidden"); }
    function anyTitleHidden() { if (themeCount || themesOn().length || wordTest()) return true; for (var k in hiddenMap()) return true; return false; }
    function anyHidden() { return TV.profiles.isKid() || offCount > 0 || anyTitleHidden() || !!chanHiddenIds(); }
    function isHidden(x, ignoreCategory) {
        if (!x) return false;
        // (2.0) a kids profile: its films and series are TMDB's for its age wherever they are (their categories are shut),
        // still not the ones you hid; its channels go on to the usual checks
        if (TV.profiles.isKid()) {
            if (x.kind) {
                var kk = hideKey(x), pk = kidsPicks()[kk];
                if ((pk && pk.v === -1) || hiddenMap()[kk]) return true;
                if (pk && pk.v === 1) return !!catOf(x).adult;                    // chosen by a grown-up
                if (TV.profiles.current().only) return true;                     // "Only Titles You Choose"
                return !kidOK(x);
            }
            if (!kidOK(x)) return true;
        }
        if (ignoreCategory !== true && offCount && catOf(x).off) return true;
        if (!x.kind && chanHiddenIds() && chanHiddenIds()[x.id]) return true;      // a channel you hid
        if (!anyTitleHidden()) return false;
        if (wordHit(x)) return true;
        var k = hideKey(x); return !!(hiddenMap()[k] || themeKeys[k] || catHidden(x));
    }

    /* ---------- countries and categories you hide (Settings > Countries and Categories) ----------
       A hidden category takes its channels, movies and series away from everywhere: the category rows,
       All Channels, Home, the genres, search, More Like This and voice. Your favorites stay.
       hiddenGroups: the countries or regions hidden ("AF"), hiddenCats: one category hidden (1) or
       shown again inside a hidden country (0), by its name in the playlist, so it stays after a refresh. */
    var offCount = 0;
    // (3.1) a folder of this device by its number: two of them have the same words, and it stays out of the account (js/account.js)
    function catKey(c) { return c.kind + ":" + (/^fold/.test(c.media || "") ? c.media : c.raw || c.name); }
    function applyOff() {
        offCount = 0;
        if (!merged) return;
        var one = TV.pref("hiddenCats") || {}, groups = TV.pref("hiddenGroups") || [], n = {}, all = [];
        ["live", "movies", "series"].forEach(function (k) { merged[k].cats.forEach(function (c) { all.push(c); n[c.group || ""] = (n[c.group || ""] || 0) + 1; }); });
        all.forEach(function (c) {
            // a code APL TV does not know, seen on a single category ("TNT| Sport"), is not a country: Other Categories
            c.grp = c.media ? c.group : c.group && (S.groupName(c.group) !== c.group || n[c.group] > 1) ? c.group : "";
            var key = catKey(c);
            c.off = key in one ? one[key] === 1 : groups.indexOf(c.grp) >= 0;
            // (2.0) a kids profile: the children's channels only; films and series only the ones TMDB rates for its age
            // (kidOK): a provider's "Kids" category of films had Family Guy in it
            if (TV.profiles.isKid() && (c.kind !== "live" || !kidCat(c))) c.off = true;
            if (c.off) offCount++;
        });
    }
    /* (2.0) Kids profiles: a children's category by its name (any language the playlists use), never an adult one */
    var KID_RE = /\b(kids?|enfants?|jeunesse|junior|cartoons?|dessins? anim[ée]s?|animation|disney|pixar|dreamworks|nickelodeon|nick ?jr|gulli|tiji|boomerang|piwi|canal ?j|toons?|family|famille|baby|b[ée]b[ée]s?|ni[ñn]os|infantil|bambini|dzieci|bajki)\b/i;
    var NOT_KID_RE = /\b(sports?|news|info|actualit[ée]s?|xxx|adult[eos]*|18\+|horror|horreur|ppv)\b/i;          // "Disney Sports" is not for children
    // kept apart from the category (a category is saved with the catalog: an answer kept on it would stay)
    var kidMemo = {};
    function kidCat(c) {
        var k = (c.kind || "") + ":" + (c.id || c.name), v = kidMemo[k];
        if (v === undefined) { var t = (c.name || "") + " " + (c.raw || ""); v = kidMemo[k] = !c.adult && KID_RE.test(t) && !NOT_KID_RE.test(t); }
        return v;
    }
    var kidKeys = {};
    function kidOK(x) {
        var c = catOf(x);
        if (c.adult) return false;
        if (!x.kind) return kidCat(c);                  // a channel: in a children's category
        return !!kidKeys[hideKey(x)];                   // a film or series: one of TMDB's for this age
    }
    /* TMDB's films and series for the kids profile's age (meta.js x:kids7 / kids12 / kids15), found in the catalog:
       allowed wherever they are */
    function loadKidTitles() {
        if (!TV.profiles.isKid()) return;
        // (2.1.3, #115) TMDB's children's and family titles, and every title rated up to the profile's age in your country
        // found now or kept from before (a kept list doesn't go through findTitles again): marked either way
        ["x:kids", "x:age"].forEach(function (g) { g += TV.profiles.kidAge(); ["movies", "series"].forEach(function (kind) { genreItems(kind, g, true).then(function (list) {
            (list || []).forEach(function (x) { (x.versions || [x]).forEach(function (v) { kidKeys[hideKey(v)] = 1; }); });
            TV.log("kids profile: " + (list || []).length + " " + kind + " for up to " + TV.profiles.kidAge() + " (" + g + ")");
            kidsCame();
        }); }); });
    }
    /* (2.4.2, #149) the four lists come one after the other: Home is made again once for them, a moment after the last
       one. It was made again four times, every cover with it */
    var kidsTimer = null;
    function kidsCame() {
        clearTimeout(kidsTimer);
        kidsTimer = setTimeout(function () { kidsTimer = null; fire("hidden"); }, 300);
    }
    function offChanged() { applyOff(); groupCache = {}; fire("hidden"); }
    /* A group's name in Settings and in the category lists: a country, Other Categories, or a media server */
    function groupLabel(g) {
        if (!g) return T("Other Categories");
        if (g.indexOf("srv:") === 0) { var s = sourceOf({ src: g.slice(4) }); return s ? s.name || (s.type === "plex" ? "Plex" : s.type === "stremio" ? "Stremio" : s.type === "free" ? T("Public Domain Movies") : s.kind === "emby" ? "Emby" : "Jellyfin") : g.slice(4); }
        return S.groupName(g);
    }
    function setCatOff(c, on) {
        var one = TV.pref("hiddenCats") || {}, copy = {}, k;
        for (k in one) copy[k] = one[k];
        var inGroup = (TV.pref("hiddenGroups") || []).indexOf(c.grp) >= 0;
        if (on === inGroup) delete copy[catKey(c)]; else copy[catKey(c)] = on ? 1 : 0;
        TV.setPref("hiddenCats", copy);
        offChanged();
    }
    function setGroupOff(g, on) { setGroupsOff(offGroups().filter(function (x) { return x.id === g; }), on, [g]); }
    /* (3.5) every country and category at once: hidden, then only what you want shown again. What was chosen before is
       kept aside first (Settings > Restore Favorites and Hidden Categories) */
    function setAllOff(on) { if (TV.safety) TV.safety.keep("hide"); setGroupsOff(offGroups(), on); }
    function setGroupsOff(list, on, ids) {
        ids = ids || list.map(function (x) { return x.id; });
        var groups = (TV.pref("hiddenGroups") || []).filter(function (x) { return ids.indexOf(x) < 0; }), one = TV.pref("hiddenCats") || {}, copy = {}, k;
        if (on) groups = groups.concat(ids);
        var mine = {};
        list.forEach(function (x) { x.cats.forEach(function (c) { mine[catKey(c)] = 1; }); });
        for (k in one) if (!mine[k]) copy[k] = one[k];          // the whole country now: its own exceptions go
        TV.setPref("hiddenGroups", groups);
        TV.setPref("hiddenCats", copy);
        offChanged();
    }
    /* The countries and regions of your playlists, each with its categories (adult ones only when shown) */
    function offGroups() {
        if (!merged) return [];
        var adult = TV.pref("showAdult"), by = {}, list = [];
        [["live", "live"], ["movies", "movie"], ["series", "series"]].forEach(function (k) {
            merged[k[0]].cats.forEach(function (c) {
                if (c.adult && !adult) return;
                var g = by[c.grp];
                if (!g) { g = by[c.grp] = { id: c.grp, name: groupLabel(c.grp), cats: [], off: 0, items: 0 }; list.push(g); }
                g.cats.push(c); g.items += c.count || 0; if (c.off) g.off++;
            });
        });
        return list.sort(function (a, b) { return (!a.id) - (!b.id) || b.items - a.items; });
    }
    function offCats() { return offCount; }

    /* ---------- edited on the phone (Settings > Edit on Your Phone, js/settings.js; the page: service.js) ----------
       What the phone gets: the categories of each kind in their order (hidden or not), your groups, your favorites
       and the channels' names to find them. What comes back: the same, changed. */
    function editData() {
        var out = { v: 1, kinds: {}, groups: chanGroups(), favs: favIds(), chans: [], names: TV.pref("chanNames") || {}, hidden: Object.keys(chanHiddenIds() || {}) };
        if (!merged) return out;
        var adult = TV.pref("showAdult");
        ["live", "movies", "series"].forEach(function (k) {
            out.kinds[k] = merged[k].cats.filter(function (c) { return adult || !c.adult; }).map(function (c) {
                return { key: catKey(c), name: c.name + (c.srcName ? " (" + c.srcName + ")" : ""), count: c.count || 0, off: !!c.off };
            });
        });
        var chans = merged.live.chans;
        for (var i = 0; i < chans.length && out.chans.length < 40000; i++) {
            var c = chans[i], ct = catOf(c);
            if (!adult && ct.adult) continue;
            out.chans.push([c.id, c.name + (c.q ? " " + c.q : ""), ct.name || "", c.orig || c.name]);
        }
        /* (2.4) a favorite or a group's channel kept under another playlist's number (found here by its name): its name on
           the phone, not the number ("a": not offered twice in its lists) */
        // (3.1) and the ones past the 40,000 sent: a favorite there was only its number on the phone
        var known = merged.live.byId, more = {}, sent = null;
        if (i < chans.length) { sent = {}; out.chans.forEach(function (c) { sent[c[0]] = 1; }); }
        out.favs.concat.apply(out.favs, out.groups.map(function (g) { return g.ids || []; }).concat(sent ? [out.hidden, Object.keys(out.names)] : [])).forEach(function (id) {
            if ((sent ? sent[id] : known[id]) || more[id]) return;
            var c = channel(id);
            if (!c) return;
            more[id] = 1;
            out.chans.push([id, c.name + (c.q ? " " + c.q : ""), catOf(c).name || "", c.orig || c.name, "a"]);
        });
        return out;
    }
    function applyPhoneEdit(d) {
        if (TV.safety) TV.safety.keep("phone");          // (2.4) what it was, kept first (Settings > Restore Favorites and Hidden Categories)
        if (!d || typeof d !== "object") return false;
        var was = [JSON.stringify(TV.pref("chanNames") || {}), JSON.stringify(TV.pref("catOrder") || {})];
        var kinds = d.kinds || {}, one = TV.pref("hiddenCats") || {}, copy = {}, k, groups = TV.pref("hiddenGroups") || [], byKey = {};
        for (k in one) copy[k] = one[k];
        if (merged) ["live", "movies", "series"].forEach(function (x) { merged[x].cats.forEach(function (c) { byKey[catKey(c)] = c; }); });
        var order = {};
        ["live", "movies", "series"].forEach(function (x) {
            var list = Array.isArray(kinds[x]) ? kinds[x] : null;
            if (!list) return;
            order[x] = [];
            list.forEach(function (it) {
                if (!it || typeof it.key !== "string") return;
                order[x].push(it.key);
                var c = byKey[it.key];
                if (!c) return;
                var off = !!it.off, inGroup = groups.indexOf(c.grp) >= 0;
                if (off === inGroup) delete copy[it.key]; else copy[it.key] = off ? 1 : 0;
            });
        });
        TV.setPref("hiddenCats", copy);
        var ord = TV.pref("catOrder") || {}, newOrd = {};
        ["live", "movies", "series"].forEach(function (x) { newOrd[x] = order[x] ? keepUnseen(order[x], ord[x] || []) : ord[x] || []; });
        TV.setPref("catOrder", newOrd);
        if (Array.isArray(d.groups)) {
            saveGroups(d.groups.filter(function (g) { return g && String(g.name || "").trim(); }).map(function (g) {
                return { id: g.id ? String(g.id) : TV.uid(), name: String(g.name).trim().slice(0, 40), ids: (Array.isArray(g.ids) ? g.ids : []).map(String).slice(0, 2000) };
            }));
        }
        if (Array.isArray(d.favs)) { TV.save("favs", d.favs.map(String).slice(0, 2000)); fire("favs"); }
        if (d.names && typeof d.names === "object") TV.setPref("chanNames", cleanNames(d.names));
        // the channels hidden on the phone (each quality is its own line there): the TV's list follows it
        if (Array.isArray(d.hidden)) {
            var want = {}, h = hiddenChans(), kept = {};
            d.hidden.slice(0, 20000).forEach(function (id) { want[String(id)] = 1; });
            Object.keys(h).forEach(function (key) {
                var ids = (h[key].ids || [key]).filter(function (id) { return want[id]; });
                if (ids.length) { kept[key] = { t: h[key].t, at: h[key].at, ids: ids }; ids.forEach(function (id) { delete want[id]; }); }
            });
            Object.keys(want).forEach(function (id) { var c = channel(id); kept[id] = { t: c ? c.name + (c.q ? " " + c.q : "") : id, at: Date.now(), ids: [id] }; });
            TV.save("hiddenChans", kept); chanIdsMemo = null;
        }
        retouch(JSON.stringify(TV.pref("chanNames") || {}) !== was[0], JSON.stringify(TV.pref("catOrder") || {}) !== was[1]);
        return true;
    }
    /* (2.4, mail of 17/12) The phone's order holds only the categories the TV had loaded when the phone opened (a playlist
       still loading, a server that did not answer): the others keep their place in the order you gave them before, right
       after every category that came before them, instead of being dropped from it (they came back at the end, unordered). */
    function keepUnseen(now, before) {
        var out = now.slice(), last = -1;
        before.forEach(function (k) {
            var i = out.indexOf(k);
            if (i >= 0) { if (i > last) last = i; return; }
            out.splice(++last, 0, k);
        });
        return out;
    }
    /* Your channel names: an id to a name, 60 characters at most; an empty one gives the provider's back */
    function cleanNames(o) {
        var out = {}, n = 0;
        Object.keys(o || {}).forEach(function (id) {
            var v = String(o[id] === null || o[id] === undefined ? "" : o[id]).replace(/\s+/g, " ").trim().slice(0, 60);
            if (v && n < 5000) { out[String(id)] = v; n++; }
        });
        return out;
    }
    /* ids: one channel, or its qualities together (HD, FHD...: one card in Live TV) */
    function renameChannel(ids, name) {
        var names = TV.pref("chanNames") || {}, copy = {};
        Object.keys(names).forEach(function (k) { copy[k] = names[k]; });
        [].concat(ids).forEach(function (id) { copy[id] = name; });
        TV.setPref("chanNames", cleanNames(copy));
        retouch(true);
    }
    /* (Reddit) Your channel logos: an id to an image's address (http or https), 2,000 at most; none gives the provider's back */
    function cleanLogos(o) {
        var out = {}, n = 0;
        Object.keys(o || {}).forEach(function (id) {
            var v = String(o[id] || "").trim();
            if (/^https?:\/\/\S{3,500}$/i.test(v) && n < 2000) { out[String(id)] = v; n++; }
        });
        return out;
    }
    function setChannelLogo(ids, url) {
        var logos = TV.pref("chanLogos") || {}, copy = {};
        Object.keys(logos).forEach(function (k) { copy[k] = logos[k]; });
        [].concat(ids).forEach(function (id) { if (url) copy[id] = url; else delete copy[id]; });
        TV.setPref("chanLogos", cleanLogos(copy));
        retouch(true);
    }
    /* A provider category whose name carries a hidden theme ("FR| LGBT", "Horreur"): everything in it is hidden */
    var catThemeCache = {};
    function catNameHidden(name) {
        if (!name) return false;
        if (catThemeCache[name] !== undefined) return catThemeCache[name];
        var on = themesOn(), hit = false;
        for (var i = 0; i < on.length && !hit; i++) { var re = TV.meta && TV.meta.themeWords(on[i]); if (re && re.test(name)) hit = true; }
        catThemeCache[name] = hit;
        return hit;
    }
    function catHidden(x) { var c = catOf(x); return !!(c && catNameHidden(c.name)); }

    /* Hidden themes (Settings > Hidden Themes): titles TMDB tags with a theme you hide disappear like hidden
       titles. Found at start-up from TMDB's lists, and as each title's information arrives (remembered). */
    var themeKeys = {}, themeCount = 0, themeTimer = null;
    function themesOn() { return TV.pref("hiddenThemes") || []; }
    function setThemeKey(k, t) { if (!themeKeys[k]) themeCount++; themeKeys[k] = t; }
    function restoreThemes() {
        var on = themesOn(), hits = TV.load("themeHits", {}) || {};
        themeKeys = {}; themeCount = 0;
        Object.keys(hits).forEach(function (k) { if (on.indexOf(hits[k]) >= 0) setThemeKey(k, hits[k]); });
    }
    var themesWere = "";
    function buildThemes() {
        var on = themesOn(), was = themeCount;
        catThemeCache = {};
        restoreThemes();
        groupCache = {};
        // (2.4.2, #149) only when something changed: at every start (1.5 s after the playlist, no theme hidden) Home
        // was made again, every cover with it
        if (themeCount !== was || on.join(",") !== themesWere) fire("hidden");
        themesWere = on.join(",");
        if (!on.length || !merged || !TV.meta || !TV.meta.enabled()) return Promise.resolve();
        var t0 = Date.now();
        return Promise.all(on.map(function (t) {
            return Promise.all([TV.meta.themeTitles(t, "movie"), TV.meta.themeTitles(t, "tv")]).then(function (l) {
                var both = l[0].concat(l[1]);
                return Promise.all([findTitles("movies", both, true), findTitles("series", both, true)]);
            }).then(function (r) { r[0].concat(r[1]).forEach(function (x) { setThemeKey(hideKey(x), t); }); });
        })).then(function () {
            groupCache = {};
            TV.log("hidden themes " + on.join(",") + ": " + themeCount + " titles hidden in " + (Date.now() - t0) + " ms");
            fire("hidden");
        });
    }
    function checkTheme(item, m) {
        var on = themesOn();
        if (!on.length || !m || !item || !item.kind) return;
        for (var i = 0; i < on.length; i++) if (TV.meta.themeMatch(on[i], m)) {
            var k = hideKey(item);
            if (themeKeys[k]) return;
            setThemeKey(k, on[i]);
            var hits = TV.load("themeHits", {}) || {}, keys = Object.keys(hits);
            if (keys.length > 6000) keys.slice(0, keys.length - 6000).forEach(function (x) { delete hits[x]; });
            hits[k] = on[i];
            TV.save("themeHits", hits);
            clearTimeout(themeTimer);
            themeTimer = setTimeout(function () { groupCache = {}; fire("hidden"); }, 1500);
            return;
        }
    }
    function setHidden(x, on) {
        var h = hiddenMap(), k = hideKey(x);
        if (on) { h[k] = { t: x.title || x.name, kind: x.kind, at: Date.now() }; if (TV.folders && TV.folders.own(x)) h[k].src = x.src; } else delete h[k];
        TV.save("hidden", h);
        groupCache = {};
        fire("hidden");
    }
    function hiddenList() { var h = hiddenMap(); return Object.keys(h).map(function (k) { return { key: k, t: h[k].t, kind: h[k].kind, at: h[k].at }; }).sort(function (a, b) { return b.at - a.at; }); }
    function unhide(key) { var h = hiddenMap(); delete h[key]; TV.save("hidden", h); fire("hidden"); }

    /* Resume points: id -> { pos, dur, at, item id, series episode } (seconds) */
    function resumes() { return TV.load("resume", {}) || {}; }
    var resumeVer = 0;
    function saveResume(r) { resumeVer++; TV.save("resume", r); }
    function setResume(id, info) {
        if (TV.privateSession) return;                 // (2.0) Private Session: nothing kept until APL TV closes
        if (info && info.item) keepVirtual(info.item);
        var r = resumes(), en;
        if (!info) delete r[id];
        else {
            info.at = Date.now(); r[id] = info;
            // (2.3) its title's name, and the episode's season and number: found again with another playlist
            keepTitle(titleById(info.item || id));
            en = info.ep ? epNums[(info.item || id) + "|" + info.ep] : null;
            if (en) { info.sn = en[0]; info.en = en[1]; }
        }
        trimResumes(r);
        saveResume(r);
    }
    function trimResumes(r) {
        var keys = Object.keys(r);
        if (keys.length > 1500) keys.sort(function (a, b) { return r[a].at - r[b].at; }).slice(0, keys.length - 1500).forEach(function (k) { delete r[k]; });
    }
    function resumeOf(id) {
        var r = resumes()[id], it, en;
        if (r || !merged) return r || null;
        // (2.3) kept under another playlist's number: the same movie, or the same episode of the same series
        it = merged.movies.byId.get(id) || merged.series.byId.get(id);
        if (it) return aliasResume(it, null);
        en = epNums[id];
        return en && (it = merged.series.byId.get(en[2])) ? aliasResume(it, { season: en[0], episode: en[1] }) : null;
    }
    /* (2.5, #181) the season a series' resume point is in (0: none) */
    function seasonAt(item) {
        var e = resumeOf(item.id), m;
        if (!e || !e.ep) return 0;
        if (e.sn !== undefined) return +e.sn || 0;
        m = epNums[item.id + "|" + e.ep];
        return +(m ? m[0] : (/(\d+)\D+\d+/.exec(e.epLabel || "") || [])[1]) || 0;
    }
    function isDone(id) { var e = resumes()[id]; return !!(e && e.done); }
    /* A movie's or an episode's tick: APL TV's own resume point when it has one, else what the media server
       said (js/media.js srvDone: the catalog and the movie's page for a movie, the series page for an episode) */
    function watched(item, ep) {
        var r = resumes(), e = r[ep ? item.id + "|" + ep.id : item.id] || aliasResume(item, ep);
        if (e ? e.done : (ep || item).srvDone) return true;
        // a movie watched in one of its versions (HD, FHD, 4K) is watched: Home's banner no longer offers it (#57)
        if (!ep && item.kind === "movie" && item.versions && item.versions.length > 1 &&
            item.versions.some(function (v) { if (!v || v === item) return false; var x = r[v.id]; return x ? !!x.done : !!v.srvDone; })) return true;
        // (2.0) what your Trakt account says you watched, here or in another app (js/trakt.js; js/imports.js:
        // what a file from another service said); not what you unticked here
        return !e && !!((TV.trakt && TV.trakt.seen(item, ep)) || (TV.imports && TV.imports.seen(item, ep)));
    }
    /* (2.5.5, #189) Where you are in a series, for its covers: { st: "new" | "on" | "done", season (new: a season, not an
       episode), ended, n, of, ep }; null: nothing watched. n: the episodes watched, here and on your Trakt account; of: those
       your playlist has, known once it gave them (seriesInfo). A new season is one your playlist really has (comeOn). */
    var serIdx = null, serRef = null, serVer = -1, epCount = null, epCountT = 0;
    function countEps(item, ss) {
        if (item.kind !== "series") return;
        var seen = {}, n = 0;
        Object.keys(ss).forEach(function (k) { (ss[k] || []).forEach(function (e) { var x = e && +e.season > 0 && e.season + ":" + e.episode; if (x && !seen[x]) { seen[x] = 1; n++; } }); });
        epCount = epCount || TV.load("epCount", {}) || {};
        if (!n || (epCount[item.id] || [])[0] === n) return;
        epCount[item.id] = [n, Date.now()];
        clearTimeout(epCountT);
        epCountT = setTimeout(function () {
            var l = Object.keys(epCount);
            if (l.length > 800) l.sort(function (a, b) { return epCount[a][1] - epCount[b][1]; }).slice(0, l.length - 600).forEach(function (k) { delete epCount[k]; });
            TV.save("epCount", epCount);
        }, 2000);
    }
    function seriesState(item) {
        var r = resumes(), e, mine, trakt, set, n = 0, of, best = null, back;
        if (serRef !== r || serVer !== resumeVer) {
            serRef = r; serVer = resumeVer; serIdx = {};
            Object.keys(r).forEach(function (k) {
                var x = r[k], m;
                if (!x || !x.ep || !x.done || x.series) return;
                m = x.sn !== undefined ? [x.sn, x.en] : epNums[x.item + "|" + x.ep] || (m = /(\d+)\D+(\d+)/.exec(x.epLabel || "")) && [+m[1], +m[2]];
                if (m && +m[0] > 0) (serIdx[x.item] = serIdx[x.item] || {})[+m[0] + ":" + +m[1]] = 1;
            });
        }
        e = resumeOf(item.id);
        mine = serIdx[item.id]; trakt = TV.trakt && TV.trakt.seenEps ? TV.trakt.seenEps(item) : null;
        if (!e && !mine && !trakt) return null;
        set = Object.assign({}, trakt, mine);
        Object.keys(set).forEach(function (k) { var p = k.split(":"), s = +p[0], x = +p[1]; if (!(s > 0)) return; n++; if (!best || s > best[0] || (s === best[0] && x > best[1])) best = [s, x]; });
        epCount = epCount || TV.load("epCount", {}) || {};
        of = item.eps ? item.eps.filter(function (x) { return +x.season > 0; }).length : (epCount[item.id] || [])[0] || 0;
        if (e && e.series && e.upNext && e.isNew) return { st: "new", season: e.isNew === "season", n: n, of: of };
        if (e && e.series && (!e.done || e.upNext)) return { st: "on", n: n, of: of, next: !!e.upNext, ep: (/^\S{1,2}\d+\s*\S{1,2}\d+/.exec(e.epLabel || "") || [""])[0] };
        if ((e && e.series && e.done) || (of && n >= of)) { back = (TV.load("cameBack", {}) || {})[item.id]; return { st: "done", ended: !!(back && back.end), n: n, of: of }; }
        return n ? { st: "on", n: n, of: of, ep: T("S{s} E{e}", { s: best[0], e: best[1] }) } : null;
    }
    /* Marked by hand (OK held): watched or not, a movie, an episode, or many episodes at once */
    function markWatched(item, eps, on) {
        var r = resumes(), list = eps && eps.length ? eps : [null], keys = [];
        if (on) keepTitle(item);
        // a movie ticked from the server's answer (js/media.js srvDone, kept in the saved catalog): unticked
        // there too, so it does not come back when the app starts again
        var resave = !on && !(eps && eps.length) && item.srvDone && cats[item.src];
        list.forEach(function (ep) {
            var k = ep ? item.id + "|" + ep.id : item.id;
            keys.push(k);
            if (on) {
                r[k] = { pos: 1, dur: 1, item: item.id, ep: ep ? ep.id : null, done: true, manual: true, at: Date.now() };
                if (ep && ep.season !== undefined) { r[k].sn = +ep.season; r[k].en = +ep.episode; }    // (2.3) found again with another playlist
            }
            else { delete r[k]; (ep || item).srvDone = false; var ak = aliasKey(item, ep); if (ak) delete r[ak]; }
        });
        trimResumes(r);
        saveResume(r);
        fire("resume");
        if (resave) saveVod("catm:" + item.src, cats[item.src].movies, "movies", item.src);
        // the same on your Jellyfin or Emby server (js/media.js; other sources: nothing)
        if (TV.media && TV.media.played) TV.media.played(item, eps, on).then(function (ok) { if (ok && on) serverHas(keys); });
        // and on Trakt, when linked (js/trakt.js)
        if (TV.trakt) TV.trakt.mark(item, eps, on);
        if (!on && TV.imports) TV.imports.untick(item, eps);          // (2.5) a tick brought from a file goes too
    }
    /* Your media server took these (it answered): if it drops one later (marked unwatched there), so does APL TV */
    function serverHas(keys) {
        var r = resumes(), any = false;
        keys.forEach(function (k) { if (r[k] && !r[k].srv) { r[k].srv = true; any = true; } });
        if (any) saveResume(r);
    }
    /* Out of "Continue Watching" (OK held): where you were is forgotten, what you finished stays ticked */
    /* (2.4, #84) Taken out, it came back: the row shows one card per title, and the same title kept in another category,
       another quality or another playlist (firstOfTitle) took its place at once; and only a Jellyfin title was remembered
       as taken out, so Plex, Trakt (another screen's) or an older resume point synced from another screen brought it back.
       Now every copy of the title goes, and the time it was taken out is kept (synced) for all of them. */
    function titleKeys(it) {
        var keys = [it.id, "v:" + it.kind + ":" + vkOf(it)], m = null;
        try { m = TV.meta && TV.meta.known ? TV.meta.known(it) : null; } catch (e) {}
        if (m && m.tmdbId) keys.push("t:" + it.kind + ":" + m.tmdbId);
        return keys;
    }
    function forget(item, quiet) {
        var r = resumes(), mine = {}, ids = {}, now = Date.now();
        titleKeys(item).forEach(function (k) { mine[k] = 1; });
        function same(id) {
            if (id === item.id) return true;
            var it = merged && titleById(id);
            return !!it && titleKeys(it).some(function (k) { return mine[k]; });
        }
        Object.keys(r).forEach(function (k) {
            var e = r[k], of = e && e.item ? e.item : k.split("|")[0];
            if (!(k === item.id || k.indexOf(item.id + "|") === 0 || same(of))) return;
            ids[of] = 1;
            if (!(e && e.done && k !== item.id && k !== e.item)) delete r[k];      // a finished episode keeps its tick
        });
        aliasKeys(item).forEach(function (k) { if (r[k]) ids[r[k].item] = 1; if (!(r[k] && r[k].done && k !== r[k].item)) delete r[k]; });       // (2.3) and under another playlist's number
        saveResume(r);
        // a media server, Trakt or another screen's older resume point does not bring it back (syncResumes)
        var f = forgotten(), keys;
        ids[item.id] = 1;
        Object.keys(ids).forEach(function (id) { f[id] = now; });
        keys = Object.keys(f);
        if (keys.length > 500) keys.sort(function (a, b) { return f[a] - f[b]; }).slice(0, keys.length - 500).forEach(function (k) { delete f[k]; });
        TV.save("resumeForgot", f);
        if (!quiet) fire("resume");
    }
    /* (2.0, n°69) Settings > Watch History: every line of Continue Watching out at once (what you finished stays ticked) */
    function clearContinue() {
        var l = continueWatching(true);
        l.forEach(function (x) { forget(x.item, true); });
        if (l.length) fire("resume");
        return l.length;
    }
    /* (2.0, n°69) OK held on a series in Continue Watching: its episode marked watched, and the line moves on to the next
       one ("Up Next"); after the last one, the series is finished and leaves the row */
    function finishEpisode(item) {
        var r = resumes()[item.id] || aliasResume(item, null);
        if (!r || !r.ep) return Promise.resolve(false);
        return seriesInfo(item).then(function (info) {
            var seasons = (info && info.seasons) || {}, all = [], i = -1;
            Object.keys(seasons).sort(function (a, b) { return a - b; }).forEach(function (k) { all = all.concat(seasons[k] || []); });
            all.forEach(function (e, j) { if (i < 0 && e && String(e.id) === String(r.ep)) i = j; });
            if (i < 0 && r.sn !== undefined) all.forEach(function (e, j) { if (i < 0 && e && +e.season === +r.sn && +e.episode === +r.en) i = j; });
            if (i < 0) return false;
            var ep = all[i], n = all[i + 1] || null;
            markWatched(item, [ep], true);
            if (n) setResume(item.id, { pos: 0, dur: 0, item: r.item || item.id, ep: n.id, series: true, upNext: true,
                                        epLabel: T("S{s} E{e}", { s: n.season, e: n.episode }) + ((n._name || n.title) ? " · " + (n._name || n.title) : "") });
            else setResume(item.id, { pos: 1, dur: 1, item: r.item || item.id, ep: ep.id, epLabel: r.epLabel || "", series: true, done: true });
            fire("resume");
            return true;
        }, function () { return false; });
    }
    /* When each title was taken out of Continue Watching: a media server's older resume point does not bring it back */
    function forgotten() { return TV.load("resumeForgot", {}) || {}; }
    /* After a video: the rows and covers that show progress are drawn again */
    function resumeChanged() { fire("resume"); }
    /* What your Jellyfin or Emby server knows (js/media.js), title by title: the most recent of the server's
       and APL TV's wins. "gone": the server has no resume point any more (reset, or started again).
       "onlyKnown" (the whole catalog): changes a title APL TV already has, never adds one. */
    function syncResumes(list) {
        var r = resumes(), f = forgotten(), changed = false;
        (list || []).forEach(function (s) {
            if (!s || !s.key) return;
            var mine = r[s.key];
            if (s.onlyKnown && !mine) return;
            // nothing on the server: what it had (srv) was dropped there (marked unwatched) and goes here too,
            // unless it was played here after the question was sent; APL TV's own history, which the server
            // never had, stays
            if (s.none) { if (mine && mine.srv && !(s.asOf && mine.at >= s.asOf)) { delete r[s.key]; changed = true; } return; }
            // the server knows this one now: if it drops it later, so does APL TV
            if (mine && !mine.srv) { mine.srv = true; changed = true; }
            if (mine && mine.at >= s.at) return;
            // watched on both sides: nothing to change (a mark by hand stays one, out of Recently Watched)
            if (mine && mine.done && s.done) return;
            // taken out of Continue Watching after that: it stays out (a watched one still gets its tick)
            if (!s.done && f[s.item] >= s.at) return;
            if (s.gone) { if (mine) { delete r[s.key]; changed = true; } return; }
            var e = { pos: s.pos, dur: s.dur, item: s.item, ep: s.ep || null, at: s.at, srv: true };
            if (s.done) e.done = true;
            if (s.epLabel) e.epLabel = s.epLabel;
            // a series' own line (js/osd.js save): the episode to resume, or the next one ("Up Next")
            if (s.series) e.series = true;
            if (s.upNext) e.upNext = true;
            r[s.key] = e;
            changed = true;
        });
        if (!changed) return false;
        trimResumes(r);
        saveResume(r);
        fire("resume");
        return true;
    }
    /* "Recently Watched": what you played lately, finished or not, the latest first (marks by hand left out) */
    function recentlyWatched(kind) {
        var r = resumes(), seen = {}, titles = {}, out = [];
        Object.keys(r).map(function (k) { return r[k]; }).filter(function (e) { return e && e.item && !e.manual; })
            .sort(function (a, b) { return b.at - a.at; }).forEach(function (e) {
                if (seen[e.item] || !merged) return;
                seen[e.item] = 1;
                var it = titleById(e.item);           // (2.3) or the title of that name in this playlist
                if (it && (kind === "series" ? it.kind !== "series" : kind === "movies" ? it.kind !== "movie" : false)) it = null;
                if (it && !isHidden(it) && firstOfTitle(it, titles)) out.push(it);
            });
        return out.slice(0, 80);
    }
    /* (2.0) The watch history (Settings > Privacy): one line per title, its last moment, the episode, finished or not */
    function history() {
        var r = resumes(), by = {};
        Object.keys(r).forEach(function (k) {
            var e = r[k];
            if (!e || !e.item || e.manual) return;
            var cur = by[e.item];
            if (!cur || e.at > cur.at) by[e.item] = { at: e.at, ep: e.epLabel ? String(e.epLabel).split(" · ")[0] : "", done: !!e.done };
        });
        return Object.keys(by).map(function (id) { var h = by[id]; h.item = titleById(id); return h; })
            .filter(function (h) { return h.item && !isHidden(h.item); }).sort(function (a, b) { return b.at - a.at; }).slice(0, 300);
    }
    // a title out of the history: where you were and its ticks
    function forgetHistory(item) {
        var r = resumes();
        Object.keys(r).forEach(function (k) { if (k === item.id || k.indexOf(item.id + "|") === 0 || (r[k] && r[k].item === item.id)) delete r[k]; });
        aliasKeys(item).forEach(function (k) { delete r[k]; });
        saveResume(r);
        fire("resume");
    }
    // all of it, but what you marked watched by hand
    function clearHistory() {
        var r = resumes();
        Object.keys(r).forEach(function (k) { if (r[k] && !r[k].manual) delete r[k]; });
        saveResume(r);
        fire("resume");
    }
    /* (2.4.7, Reddit) a video counts as begun after a few seconds: Continue Watching, Resume on its page (a minute before
       2.4.7, then 20 s; 10 s since 3.1, asked again) */
    var BEGUN = 10;
    /* (2.4.7, #169) The series you finished (every episode there was, or up to where you ticked them), the last watched first:
       { item, s, e: the last episode watched, at }. Not one under way, taken out of Continue Watching since, or rated down */
    function finishedSeries() {
        if (!merged) return [];
        var r = resumes(), f = forgotten(), by = {};
        Object.keys(r).forEach(function (k) {
            var e = r[k], x, m;
            if (!e || !e.item) return;
            x = by[e.item] || (by[e.item] = { id: e.item, at: 0, s: -1, e: -1 });
            if (e.at > x.at) x.at = e.at;
            /* under way: its line is one Continue Watching shows. (2.5, #181) An episode opened for a few seconds is not one:
               the row left it out, and the series was never looked at again (it could not come back) */
            if (e.series && !e.done) { if (e.upNext || (e.pos >= BEGUN && !finished(e.pos, e.dur, false))) x.open = true; return; }
            if (!e.ep || !e.done) return;
            m = e.sn !== undefined ? [e.sn, e.en] : epNums[e.item + "|" + e.ep] || (m = /(\d+)\D+(\d+)/.exec(e.epLabel || "")) && [+m[1], +m[2]];
            if (m && (+m[0] > x.s || (+m[0] === x.s && +m[1] > x.e))) { x.s = +m[0]; x.e = +m[1]; }
        });
        return Object.keys(by).map(function (id) { return by[id]; }).filter(function (x) {
            if (x.open || x.s < 1 || f[x.id] >= x.at || (TV.likes && TV.likes.of(x.id) < 0)) return false;
            x.item = titleById(x.id);
            return !!x.item && x.item.kind === "series" && !isHidden(x.item);
        }).sort(function (a, b) { return b.at - a.at; });
    }
    /* Its next episode, when your playlist has it now: the series is back in Continue Watching on that episode ("Up Next").
       fresh: it came out after the last one you watched (first in the row, marked new); else it takes the place it had */
    function comeBack(x, fresh) {
        return comeOn(x, fresh, x.item).then(function (ok) {
            if (ok) return true;
            /* (2.5, #181) not in the copy you watched: the new season is often only in another category's copy of the series
               (three others at most; not one you took out or rated down) */
            var f = forgotten(), more = versionsOf(x.item).filter(function (v) { return v.id !== x.id && v.id !== x.item.id && !(f[v.id] >= x.at) && !(TV.likes && TV.likes.of(v.id) < 0); }).slice(0, 3);
            return more.reduce(function (p, v) { return p.then(function (ok) { return ok || comeOn(x, fresh, v); }); }, Promise.resolve(false));
        });
    }
    // it: the copy of the series asked (its own number keeps the line)
    function comeOn(x, fresh, it) {
        var id = it === x.item ? x.id : it.id;
        return seriesInfo(it).then(function (info) {
            var seasons = (info && info.seasons) || {}, next = null, r;
            Object.keys(seasons).forEach(function (k) { (seasons[k] || []).forEach(function (e) {
                var s = +e.season, n = +e.episode;
                if (s < 1 || !(s > x.s || (s === x.s && n > x.e)) || watched(it, e)) return;
                if (!next || s < +next.season || (s === +next.season && n < +next.episode)) next = e;
            }); });
            // a hole in the numbers (S1, then S4): the episodes between are not there, not the next one
            if (!next || +next.season > x.s + 1 || (+next.season === x.s + 1 && +next.episode > 1) || (+next.season === x.s && +next.episode > x.e + 1)) return false;
            r = resumes()[id];
            if (r && !(r.done || r.manual) && (r.upNext || r.pos >= BEGUN)) return false;                 // begun again meanwhile
            setResume(id, { pos: 0, dur: 0, item: id, ep: next.id, series: true, upNext: true, isNew: fresh ? (+next.season > x.s ? "season" : "episode") : "",
                              epLabel: T("S{s} E{e}", { s: next.season, e: next.episode }) + ((next._name || next.title) ? " · " + (next._name || next.title) : "") });
            if (!fresh) { r = resumes(); if (r[id]) { r[id].at = x.at + 1; saveResume(r); } }
            return true;
        }, function () { return false; });
    }
    /* (2.4.7, #170) What you watched to the end, played here or ticked by hand, the latest first: a movie, or a series with
       three episodes watched (or all of it) */
    function watchedTitles(max) {
        if (!merged) return [];
        var r = resumes(), by = {};
        Object.keys(r).forEach(function (k) {
            var e = r[k], x;
            if (!e || !e.item || !e.done) return;
            x = by[e.item] || (by[e.item] = { id: e.item, at: 0, n: 0 });
            x.at = Math.max(x.at, e.at || 0);
            if (e.series) x.n += 3; else x.n++;
        });
        return Object.keys(by).map(function (id) { return by[id]; }).sort(function (a, b) { return b.at - a.at; }).slice(0, max * 3).filter(function (x) {
            x.item = titleById(x.id);
            return !!x.item && !isHidden(x.item) && (x.item.kind === "movie" || x.n >= 3);
        }).slice(0, max);
    }
    /* "Continue Watching": the last things started and not finished */
    function continueWatching(all) {
        var r = resumes(), out = [], f = forgotten();
        Object.keys(r).forEach(function (k) {
            var e = r[k];
            if (!e || !e.item || e.manual) return;
            if (f[e.item] && f[e.item] >= e.at) return;         // (2.4, #84) taken out after that (here or on another screen)
            // a series whose episode is over: its next episode waits here ("up next")
            if (!e.upNext && (e.pos < BEGUN || e.done || finished(e.pos, e.dur, !e.series && !e.ep))) return;
            var it = titleById(e.item);
            if (it && !isHidden(it)) out.push({ item: it, resume: it.id === e.item ? e : asHere(e, it), key: k });
        });
        var seen = {};
        out.sort(function (a, b) { return b.resume.at - a.resume.at; });
        if (all === true) return out;            // every line, the copies of a title too (clearContinue)
        return out.filter(function (x) { return firstOfTitle(x.item, seen); }).slice(0, 20);
    }
    /* One card per title: the same show in two categories of a playlist ("Dragon Ball Super" and "… [MULTI-SUB]", the
       M8 06/12) is one title, known by its TMDB page or its name and year; the first one met (the latest) stays */
    function firstOfTitle(it, seen) {
        var keys = [it.id, "v:" + it.kind + ":" + (it._vk || (it._vk = versionKey(it)))], m = null;
        try { m = TV.meta && TV.meta.known ? TV.meta.known(it) : null; } catch (e) {}
        if (m && m.tmdbId) keys.push("t:" + it.kind + ":" + m.tmdbId);
        if (keys.some(function (k) { return seen[k]; })) return false;
        keys.forEach(function (k) { seen[k] = true; });
        return true;
    }

    /* ---------- movies and series ---------- */
    /* The same title in several categories or qualities: one card, its versions behind it */
    // (2.0.3) joined: one flat text kept on each title, not three pieces held together (12 MB for 300,000 titles)
    function versionKey(x) { return [S.fold(x.title || x.name), x.year || ""].join(":"); }
    // kept on the title: folding its name again for every list it is in was most of a big account's start (2.0.3)
    function vkOf(x) { return x._vk || (x._vk = versionKey(x)); }
    // (2.4.2) the same without keeping it, for what goes through every title once (its text on each was 30 MB a million)
    function vkNow(x) { return x._vk || versionKey(x); }
    /* (2.0) The k newest titles (by when they were added) that pass ok and test, in one pass, with preferMine's rule (the
       screen's language when 40 of them are): only the titles newer than the k-th kept so far are looked at closely.
       Sorting all 161,776 movies of a big playlist and checking each one took 0.3 to 1.7 s on an M8 at each opening. */
    function newest(items, ok, test, k) {
        var bufA = [], bufM = [], minA = -1, minM = -1, nMine = 0;
        function trim(buf) { buf.sort(function (p, q) { return (q.added || 0) - (p.added || 0); }); buf.length = k; return buf[k - 1].added || 0; }
        for (var i = 0; i < items.length; i++) {
            var x = items[i];
            if (test && !test(x)) continue;
            var a = x.added || 0, c = catOf(x), mine = c.lang === TV.lang || c.lang === "multi";
            var wantA = bufA.length < k || a > minA, wantM = mine && (bufM.length < k || a > minM), countM = mine && nMine < 40;
            if (!wantA && !wantM && !countM) continue;
            if (!ok(x)) continue;
            if (mine) nMine++;
            if (wantA) { bufA.push(x); if (bufA.length >= 2 * k) minA = trim(bufA); }
            if (wantM) { bufM.push(x); if (bufM.length >= 2 * k) minM = trim(bufM); }
        }
        var out = nMine >= 40 ? bufM : bufA;
        out.sort(function (p, q) { return (q.added || 0) - (p.added || 0); });
        return out.slice(0, k);
    }
    /* (2.0) "IMAX and Dolby": the titles whose name or category says IMAX, 70 mm, Dolby Vision, HDR10+, Atmos or DTS:X,
       one card per title, the newest first; kept until the catalog changes */
    var premiumMemo = {}, PREMIUM_RE = /\bimax\b|\b70 ?mm\b|\b(dolby[ ._-]?vision|dovi)\b|\bhdr10(\+|plus)|\batmos\b|\bdts[ ._:-]?x\b/i;
    function premiumTitles(kind, part, ok) {
        var sig = listGen + "|" + !!TV.pref("showAdult"), m = premiumMemo[kind];
        if (m && m.sig === sig && m.part === part) return m.list.slice();
        var list = part.items.filter(function (x) { var c = catOf(x); return PREMIUM_RE.test((x.name || "") + " " + (c.name || "")) && ok(x); })
            .sort(function (a, b) { return (b.added || 0) - (a.added || 0); });
        list = groupVersions(list);
        premiumMemo[kind] = { sig: sig, part: part, list: list };
        return list.slice();
    }
    var newestMemo = {};
    function newestKept(kind, id, part, ok, test) {
        var key = kind + ":" + id, m = newestMemo[key], sig = listGen + "|" + TV.lang + "|" + !!TV.pref("showAdult");
        if (m && m.sig === sig && m.part === part) return m.list.slice();
        var list = newest(part.items, ok, test, 300);
        newestMemo[key] = { sig: sig, part: part, list: list };
        return list.slice();
    }
    /* The version you chose on a title's page (4K, VOSTFR, another provider…) is the one shown and played next time */
    function versionPrefs() { return TV.load("prefVersion", {}) || {}; }
    function prefKey(x) { return (x.kind === "series" ? "s:" : "m:") + vkOf(x); }
    function preferVersion(x) {
        var p = versionPrefs(), keys = Object.keys(p);
        if (keys.length > 3000) keys.slice(0, keys.length - 3000).forEach(function (k) { delete p[k]; });
        delete p[prefKey(x)]; p[prefKey(x)] = x.id;
        TV.save("prefVersion", p);
        groupCache = {};
    }
    /* Without a choice of yours: a version you can listen to in your language, then the best quality the screen can show
       (4K only on a 4K screen), then dubbed in your language before MULTI. Before, the provider's first one: often HD when
       FHD or 4K was there.
       (2.1.3, #110) MULTI speaks your language too: "FR - FHD MULTI" before "FR - HD VF", "4K MULTI" before both. The
       language came first by so much that a VF in HD beat a MULTI in FHD or 4K */
    var uhdScreen = null;
    /* (2.4, #143) the screen's 4K as the player knows it (js/player.js TV.canUhd: an Android TV's own answer, a 4K picture
       that froze once); before, only Samsung's panel was asked and every Android TV counted as 4K */
    function uhdHere() {
        // (2.4) asked each time (player.js keeps its answer, and forgets it when 4K is turned off or on: TV.noUhd, TV.uhdOn);
        // kept here for the whole run, a 4K turned off still ranked the 4K versions first
        if (TV.canUhd) { try { return !!TV.canUhd(); } catch (e) { return true; } }
        if (uhdScreen === null) { try { uhdScreen = !global.webapis || !!global.webapis.productinfo.isUdPanelSupported(); } catch (e) { uhdScreen = true; } }
        return uhdScreen;
    }
    function versionScore(x, memo) {
        var c = catOf(x), text = (x.name || "") + " " + (c.name || "") + " " + (c.raw || "");
        var multi = c.lang === "multi" || /\bMULTI\b/i.test(text), sub = /\b(VOSTFR|VOST|VOSTA|SUBS?|VO)\b/i.test(text);
        // 2: you hear your language (dubbed, or MULTI); 1: subtitled, or no language said; 0: another language
        var hear = (c.lang === TV.lang && !sub) || multi ? 2 : c.lang === TV.lang || !c.lang ? 1 : 0;
        var q = /\b(4K|UHD|2160P?)\b/i.test(text) ? (uhdHere() ? 4 : 2.5) : /\b(FHD|1080P?)\b/i.test(text) ? 3 : /\b(SD|480P?|576P?)\b/i.test(text) ? 1 : 2;
        var score = hear * 100 + q * 10 + (c.lang === TV.lang && !sub ? 2 : 0) + TV.formatBonus(text) + TV.codecBonus(text);     // (2.0) Premium Formats First, (2.1.3) Video Format
        // (2.5, #148) Samsung: a movie's copy whose file it can't play (js/mkv.js: its sound only in DTS or TrueHD) after all
        // the others; in Dolby Vision only, after the other qualities
        if (TV.TIZEN && x.kind !== "series" && TV.mkv && TV.mkv.anyCant && TV.mkv.anyCant()) { var no = TV.mkv.cantOf(vodUrl(x)); if (no) score -= no.what === "sound" || no.what === "start" ? 600 : 35; }
        /* (2.6, asked on Reddit) your playlists' copy before an addon's, or after it (Settings > Playback > Playlists or Addons
           First); before, the one listed first in your playlists. After the add-on's all the same: a copy that failed, or whose
           file this TV can't play */
        if (fromAddon(x)) score += addonsFirst() ? 400 : -400;
        // (2.4) the one that played last time when the one before it did not: first among equals; the one that failed, last (3 days)
        var w = memo && memo[prefKey(x)];
        if (w) { if (w.ok === x.id) score += 5; if (w.bad && w.bad.indexOf(x.id) >= 0 && Date.now() - (w.at || 0) < 3 * 86400000) score -= 1000; }
        return score;
    }
    var addonSrc = {};            // a playlist's id -> whether it is your addons' (its kind never changes)
    function fromAddon(x) {
        if (addonSrc[x.src] === undefined) { var s = sourceOf(x); if (!s) return false; addonSrc[x.src] = s.type === "stremio"; }
        return addonSrc[x.src];
    }
    function addonsFirst() { return TV.pref("playFirst") === "addons"; }
    /* (2.5.8) A title opened from an addon's catalog that a playlist has too: the playlist's copy, so Play starts it (the
       addons' streams stay in Versions). Not when you chose an addon's stream for it, or began it from the addon */
    function ownCopy(it) {
        if (!it || !merged || addonsFirst() || !fromAddon(it)) return it;
        var all = versionsOf(it), own = all.filter(function (x) { return !fromAddon(x); }), r = resumes()[it.id];
        if (!own.length) return it;
        if (all.indexOf(it) < 0) all = all.concat([it]);
        var best = rankVersions(own)[0], memo = workedMemo();
        if ((r && !r.done) || (it.kind !== "series" && TV.stremio && TV.stremio.prefers(it.url)) || versionScore(best, memo) < versionScore(it, memo)) { it.versions = all; return it; }
        best.versions = all;
        return best;
    }
    function bestVersion(list) {
        var best = list[0], bestScore = -1e9, memo = workedMemo();
        list.forEach(function (x) {
            var score = versionScore(x, memo);
            if (score > bestScore) { bestScore = score; best = x; }
        });
        return best;
    }
    /* (2.4, #143, Reddit) A title's versions in the order Play takes them: the one you chose in Versions, then the rules
       above (your language, then 4K where the screen shows it, then the one that played last time). The rows made from
       TMDB's lists (Trending, the genres, Top Picks, a person's films…) kept the first one found, the one of your
       language's category: "FR - HD" played when "4K MULTI" was there. */
    function rankVersions(list) {
        if (list.length < 2) return list;
        var pref = versionPrefs(), memo = workedMemo();
        return list.map(function (x, i) { return { x: x, s: (pref[prefKey(x)] === x.id ? 1e6 : 0) + versionScore(x, memo), i: i }; })
            .sort(function (a, b) { return (b.s - a.s) || (a.i - b.i); }).map(function (r) { return r.x; });
    }
    // (3.0, #209) a copy of another language's category (neither yours, nor MULTI, nor one that says none)
    function foreign(x) { var l = catOf(x).lang; return !!l && l !== "multi" && l !== TV.lang; }
    // what played and what did not when Play went from one version to the next by itself (js/detail.js play)
    function workedMemo() { return TV.load("verWorked", {}) || {}; }
    function versionWorked(item, okId, badIds) {
        var m = workedMemo(), k = prefKey(item), keys = Object.keys(m);
        if (keys.length > 500) keys.slice(0, keys.length - 500).forEach(function (x) { delete m[x]; });
        delete m[k];
        m[k] = { ok: okId, bad: (badIds || []).filter(function (id) { return id !== okId; }).slice(0, 6), at: Date.now() };
        TV.save("verWorked", m);
    }
    /* (2.0, #71) A version's quality and sound, from the same words bestVersion reads (its name, its category's):
       { res: 2160 | 1080 | 720 | 480 | 0 (not said), lang: its category's language ("" none, "multi"), sub: original
       version with subtitles (VOSTFR, VO…) }. Kept on the item: the filter asks it for every cover. */
    function versionInfo(x) {
        if (x._vi) return x._vi;
        var c = catOf(x), text = (x.name || "") + " " + (c.name || "") + " " + (c.raw || "");
        var res = /\b(4K|UHD|2160P?)\b/i.test(text) ? 2160 : /\b(FHD|1080P?)\b/i.test(text) ? 1080 : /\b(HD|720P?)\b/i.test(text) ? 720 : /\b(SD|480P?|576P?)\b/i.test(text) ? 480 : 0;
        return (x._vi = { res: res, lang: c.lang || "", sub: /\b(VOSTFR|VOST|VOSTA|SUBS?|VO)\b/i.test(text) });
    }
    /* (2.0, n°79) The badges of a cover: 4K when one of its versions is, and your language when your playlists mix
       languages and one of its versions speaks yours (a catalog all in French shows none: it would be on every cover) */
    var mixMemo = { gen: -1 };
    function langsMixed(lang) {
        if (mixMemo.gen === listGen && mixMemo.lang === lang) return mixMemo.on;
        var n = 0, mine = 0;
        if (merged) ["movies", "series"].forEach(function (k) { merged[k].cats.forEach(function (c) {
            if (!c.lang || c.media) return;
            var w = (merged[k].byCat[c.id] || []).length;
            n += w;
            if (c.lang === lang || c.lang === "multi") mine += w;
        }); });
        mixMemo = { gen: listGen, lang: lang, on: n > 50 && mine > 0 && mine / n < 0.85 };
        return mixMemo.on;
    }
    function badges(item) {
        var out = { uhd: false, lang: "" }, my = TV.pref("audioLang"), said = false;
        if (!item || !merged || (item.kind !== "movie" && item.kind !== "series")) return out;
        if (!my || my === "auto") my = TV.lang;
        [item].concat(item.versions || []).forEach(function (v) {
            if (!v || !v.cat) return;
            var vi = versionInfo(v);
            if (vi.res === 2160) out.uhd = true;
            if (!vi.sub && (vi.lang === my || vi.lang === "multi")) said = true;
        });
        if (said && my !== "orig" && langsMixed(my)) out.lang = my === "fr" ? "VF" : my.toUpperCase();
        return out;
    }
    // (2.0, #71) New with a filter: the 300 newest that fit it (not the 300 newest, then the few of them that fit)
    function newestFitting(kind, id, fit) {
        var part = merged && merged[kind];
        if (!part) return [];
        var adult = TV.pref("showAdult"), hid = anyHidden(), since = new Date().getFullYear() - 1;
        return groupVersions(newest(part.items, function (x) { return (adult || !catOf(x).adult) && (!hid || !isHidden(x)) && fit(x); },
                                    id === "new" ? function (x) { return x.year >= since; } : null, 300));
    }
    function groupVersions(list) {
        var seen = {}, out = [], pref = null;
        var many = list.length > 5000;            // (2.4.2) a long list: its titles' keys not kept on each of them
        list.forEach(function (x) {
            var k = many ? vkNow(x) : vkOf(x), g = seen[k];
            if (g) { g.versions.push(x); return; }
            seen[k] = { item: x, versions: [x] };
            out.push(seen[k]);
        });
        return out.map(function (g) {
            if (g.versions.length > 1) pref = pref || versionPrefs();
            return oneOf(g.versions, pref);
        });
    }
    // the card of a title: the version you chose, else the best one here; the others behind it
    function oneOf(l, pref) {
        var it = l[0];
        if (l.length > 1) {
            var want = pref[prefKey(it)], chosen = null;
            if (want) for (var i = 0; i < l.length; i++) if (l[i].id === want) { chosen = l[i]; break; }
            it = chosen || bestVersion(l);
        }
        it.versions = l.length > 1 ? l : null;
        return it;
    }
    /* (2.4.9, a mail of 22/12) All the movies of many servers: their versions are already side by side in the index made
       once the screen is calm (warmVersions), in the list's order. Movies opened from it at once; reading every name again
       froze a slow TV about 2 s with 12 servers. null: the index is not ready, or the list is short */
    function allFromIndex(kind) {
        var part = merged && merged[kind], ix = part && verIndex && verIndex[kind === "series" ? "series" : "movie"];
        if (!ix || part.items.length < 5000) return null;
        var adult = TV.pref("showAdult"), hid = anyHidden(), pref = versionPrefs(), out = [];
        function ok(x) { return (adult || !catOf(x).adult) && (!hid || !isHidden(x)); }
        ix.forEach(function (v) {
            if (!Array.isArray(v)) { if (ok(v)) { v.versions = null; out.push(v); } return; }
            var rest = v.filter(ok);
            // one number for two titles happens (30 bits): the names tell them apart, read again only when not written alike
            while (rest.length) {
                var a = rest[0], an = a.title || a.name, ay = a.year || "", ak = null, same = [a], other = [];
                for (var i = 1; i < rest.length; i++) {
                    var x = rest[i];
                    if (((x.title || x.name) === an && (x.year || "") === ay) || vkNow(x) === (ak = ak || vkNow(a))) same.push(x); else other.push(x);
                }
                out.push(oneOf(same, pref));
                rest = other;
            }
        });
        return out;
    }
    function itemsIn(kind, catId) { return catId === "top" || catId === "trend" || String(catId).indexOf("g:") === 0 ? itemsInRaw(kind, catId) : (catId === "all" && allFromIndex(kind)) || groupVersions(itemsInRaw(kind, catId)); }

    /* A title reduced for comparing, in any alphabet (Arabic, Cyrillic… are kept): no case, accents, spaces or punctuation */
    function titleKey(s) {
        s = String(s || "").toLowerCase();
        try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
        return s.replace(/[\s\u0000-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u00bf\u2000-\u206f]+/g, "");
    }

    /* An index of your movies and series by title (no accents, no case), built a slice at a time. It keeps a number per
       title (the hash of its key), not the key: with 400,000 titles the keys and their lists were 26 MB of the screen's
       memory, now about a quarter. A title found by its number is checked against the key (idxFind). */
    // (2.4.2) 30 bits: a small integer for the engine, not a number of its own (12 bytes) for each title of the indexes
    function keyHash(k) { var h = 2166136261; for (var i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619); } return h & 1073741823; }
    function idxFind(idx, k) {
        if (k.length < 2) return [];
        var v = idx.get(keyHash(k));
        if (v === undefined) return [];
        return (Array.isArray(v) ? v : [v]).filter(function (x) { return titleKey(x.title || x.name) === k; });
    }
    var idxCache = {}, idxWaiting = {};
    /* (2.0.1) memory short (js/core.js TV.memoryLow): the lists made from the catalog go, as when it changes; each one is
       made again the next time a page asks for it.
       (2.1.3) Not the index and the lists at each warning: a Changhong of 0.9 GB heard "critical" (15) more than 10 times
       in 3 minutes, threw them away each time and made them again at once for the page on screen (crash report #123),
       that work asking for more memory again. "Running low" (10): what is quick to make again, and the search forms
       (the biggest: some 15 MB for 290,000 titles) when Search is not on screen. "Critical" (15) or in the background:
       the index and the lists too, at most once every 3 minutes. */
    var droppedAt = 0;
    if (TV.onMemoryLow) TV.onMemoryLow(function (level) {
        var out = ["channel groups"];
        groupCache = {}; oldMovies = null; refIndex = null; catThemeCache = {};
        if (foldsMade && !(TV.shell && TV.shell.current && TV.shell.current() === "search")) { unfold(); out.push("search forms"); }
        if (level >= 15 && Date.now() - droppedAt > 3 * 60000) {
            droppedAt = Date.now();
            idxCache = {}; topLists = {}; genreLists = {}; trendLists = {};
            out.push("catalog lists");
        }
        return out.join(", ");
    });
    /* (2.1.3) A slow TV gets Light Mode at its next start (js/core.js TV.SLOW_BOX): how fast an index's first 40,000 titles
       are made, counting only its own slices (not what ran between them). In the crash reports' logs (whole time, other
       work included) a Shield makes some 52,000 a second, a Skyworth 34,000, the TCL Smart TV Pro of #125 7,600. Under
       15,000 at two starts in a row, or under 6,000 once: slow. A TV or a box only (no touch screen), once per start, and
       not when you turned Light Mode off. */
    var speedSeen = false;
    function speedOf(n, ms) {
        if (speedSeen || !TV.ANDROID || TV.TOUCH || TV.SMALL || TV.pref("lightMode") === "off" || n < 20000) return;
        speedSeen = true;
        var rate = Math.round(n * 1000 / Math.max(1, ms)), was = TV.load("slowBox", null) || {};
        var hits = rate < 15000 ? (was.hits || 0) + 1 : 0;
        if (rate < 6000 || hits >= 2) {
            TV.save("slowBox", { slow: true, rate: rate, at: Date.now() });
            TV.log("a slow TV: " + n + " titles indexed at " + rate + " a second (30,000 or more on most TVs): Light Mode from the next start (Settings > Display > Light Mode, Automatic)");
        } else if (hits) { TV.save("slowBox", { hits: hits, rate: rate, at: Date.now() }); TV.log("titles indexed at " + rate + " a second: a slow TV if the next start says the same"); }
        else if (was.hits) TV.drop("slowBox");
    }
    function titleIndex(kind) {
        if (idxCache[kind]) return Promise.resolve(idxCache[kind]);
        if (idxWaiting[kind]) return idxWaiting[kind];
        var t0 = Date.now(), g = vodGen;
        idxWaiting[kind] = new Promise(function (resolve) {
            var items = merged ? merged[kind].items : [], idx = new Map(), i = 0, busy = 0, timed = items.length >= 20000 && !speedSeen;
            (function step() {
                var stop = Math.min(items.length, i + 1500), s0 = Date.now();
                for (; i < stop; i++) {
                    var x = items[i], k = titleKey(x.title || x.name);
                    if (k.length < 2) continue;
                    var h = keyHash(k), v = idx.get(h);
                    if (v === undefined) idx.set(h, x); else if (Array.isArray(v)) v.push(x); else idx.set(h, [v, x]);
                }
                if (timed) { busy += Date.now() - s0; if (i >= Math.min(items.length, 40000)) { timed = false; speedOf(i, busy); } }
                if (i < items.length) { setTimeout(step, 0); return; }
                if (g === vodGen) { idxCache[kind] = idx; delete idxWaiting[kind]; }
                TV.log("index " + kind + ": " + items.length + " titles in " + (Date.now() - t0) + " ms" + (g === vodGen ? "" : " (an older catalog: not kept)"));
                resolve(idx);
            })();
        });
        return idxWaiting[kind];
    }
    /* A TMDB title your playlist doesn't have, when your Stremio addons have a stream for it that plays here
       (js/stremio.js asks them in the background): a card of its own, played from Stremio. The same object each time,
       and kept once played or put in My List, so Continue Watching and My List find it after a restart. */
    var virt = {}, virtKept = TV.load("virtItems", {}) || {};
    function virtualOf(kind, r, ask) {
        var S2 = TV.stremio, a = S2 && S2.account(), type = kind === "series" ? "series" : "movie";
        if (!a || !r || !r.id) return null;
        var known = S2.knownHas(type, r.id);
        if (known === null && ask) S2.wantHas(type, r.id);
        // (2.4, #144) not asked yet: shown as Stremio's app shows it, when one of your addons gives streams of this kind
        // (opening it asks them); left out once they said they don't have it
        if (known === false || (known === null && !(S2.mayPlay && S2.mayPlay(type)))) return null;
        var id = a.id + (type === "series" ? "|st" : "|mt") + r.id;
        if (virt[id]) return virt[id];
        var x = { src: a.id, kind: type, name: r.t || r.o, title: r.t || r.o, year: r.y || 0, poster: "", cat: a.id + ":tmdb", rating: 0, added: 0,
                  tmdb: String(r.id), _ref: { id: r.id, t: r.t, o: r.o, y: r.y }, virtual: true, id: id };
        if (type === "series") x.seriesId = "tmdb:" + r.id;
        else { x.sid = "tmdb:" + r.id; x.url = "stremio:" + a.id + ":movie:" + encodeURIComponent("tmdb:" + r.id); }
        virt[id] = x;
        return x;
    }
    function keepVirtual(id) {
        var x = virt[id];
        if (!x || virtKept[id]) return;
        var k = Object.keys(virtKept);
        if (k.length > 300) delete virtKept[k[0]];
        virtKept[id] = { src: x.src, kind: x.kind, name: x.name, title: x.title, year: x.year, tmdb: x.tmdb, seriesId: x.seriesId, sid: x.sid, url: x.url, _ref: x._ref,
                         poster: /^https?:/.test(x.poster || "") ? x.poster : undefined };          // (2.1.1) an addon's picture kept too
        TV.save("virtItems", virtKept);
    }
    function virtualById(id) {
        if (virt[id]) return virt[id];
        var k = virtKept[id];
        if (!k || !TV.stremio || !TV.stremio.account()) return null;
        var x = {}; Object.keys(k).forEach(function (f) { x[f] = k[f]; });
        x.id = id; x.virtual = true; x.poster = k.poster || ""; x.cat = x.src + ":tmdb"; x.rating = 0; x.added = 0;
        virt[id] = x;
        return x;
    }
    /* (2.1, #84) A title of your addons' own search (Cinemeta's, js/stremio.js search, shown by js/search.js): kept with
       TMDB's, so My List, Continue Watching and its resume point find it again by its id (keepVirtual, virtualById) */
    function addVirtual(x) {
        if (!x || !x.id) return x;
        if (virt[x.id]) return virt[x.id];
        x.virtual = true;
        virt[x.id] = x;
        return x;
    }
    /* TMDB titles (t: title, o: original title, y: year) found in your catalog, in the same order. With a Stremio account,
       the ones your playlist misses too when your addons play them (only: never, for hiding themes).
       (2.4) refs: if given, gets the ref of each title found, at the same place. x._ref is on the catalog's own title, so
       another list asked at the same time (Home's rows) changed it before the caller read it: Universes lost most of theirs. */
    var ASK_PER_LIST = 25;
    function findTitles(kind, list, only, refs) {
        return titleIndex(kind).then(function (idx) {
            // (2.4.2) the ones not in memory looked for in the helper's copy first (extraMatch)
            return extraMatch(kind, idx, list).then(function () { return idx; });
        }).then(function (idx) {
            var out = [], used = {}, asked = 0;
            list.forEach(function (r) {
                var kt = titleKey(r.t), ko = titleKey(r.o);
                var cands = idxFind(idx, kt).concat(ko !== kt ? idxFind(idx, ko) : []).concat(extraFind(kind, kt)).concat(ko !== kt ? extraFind(kind, ko) : []), hits = [];
                var later = [];
                cands.forEach(function (x) {
                    if (used[x.id]) return;
                    // (2.1.2) a series whose provider gives a later year (its last season, the day it was added): kept aside,
                    // taken when no copy of the right year is there
                    if (r.y && x.year && kind === "series" && x.year > r.y + 1 && !(r.id && x.tmdb && +x.tmdb !== +r.id)) { later.push(x); return; }
                    if (r.y && x.year && Math.abs(x.year - r.y) > 1) return;
                    // the provider says which TMDB title it is: another film of the same name is not this one (#61: Lady and
                    // the Tramp of 1955 opened the 2019 remake from its director's row)
                    if (r.id && x.tmdb && +x.tmdb !== +r.id) return;
                    used[x.id] = 1; hits.push(x);
                });
                if (!hits.length && later.length) later.forEach(function (x) { if (!used[x.id]) { used[x.id] = 1; hits.push(x); } });
                if (r.bad) return;          // (2.4, #135) a kids list's title for grown-ups (meta.js kidMerge): its copies taken, none shown
                if (!hits.length) {
                    if (only) return;
                    var v = virtualOf(kind, r, asked < ASK_PER_LIST);
                    if (TV.stremio && TV.stremio.knownHas(kind === "series" ? "series" : "movie", r.id) === null) asked++;
                    if (v && !used[v.id]) { used[v.id] = 1; out.push(v); if (refs) refs.push(r); }
                    return;
                }
                // (2.4, #143) the best version first (rankVersions): the rows keep the first one; before, your language's category
                rankVersions(hits).forEach(function (x) { x._ref = r; out.push(x); if (refs) refs.push(r); });
            });
            return out;
        });
    }

    /* A genre: its popular titles found in your catalog, one card per title */
    var genreLists = {}, genreLoading = {}, listSrc = {};
    function oneCardPerTitle(found) {
        var byRef = {}, reps = [];
        found.forEach(function (x) {
            var r = byRef[x._ref.id];
            if (!r) { byRef[x._ref.id] = x; x.versions = null; reps.push(x); return; }
            r.versions = r.versions || [r]; r.versions.push(x);
        });
        return reps;
    }
    /* (3.2) TMDB's list came empty or with a page missing: TMDB rests for 30 s after too many requests (a new playlist's
       Home asks for hundreds), or the connection was not there yet. The row stayed empty until the next start. Asked again a
       minute later, then less and less often (5 times), what was found staying on screen meanwhile */
    var late = {};
    function askAgain(what, kind, gid, list, g) {
        var k = what + "|" + (what === "genre" ? kind + ":" + gid : kind), n;
        if (!list || !list.failed) { delete late[k]; return; }
        n = late[k] = (late[k] || 0) + 1;
        if (n > 5) return;
        setTimeout(function () {
            if (g !== vodGen) { delete late[k]; return; }
            var m = kind === "movies" ? "movie" : "tv";
            (what === "genre" ? TV.meta.genreTitles(m, gid) : what === "top" ? TV.meta.topRated(m) : TV.meta.trending(m)).then(function (l) {
                if (g !== vodGen) { delete late[k]; return; }
                if (l.failed && l.length <= list.length) { askAgain(what, kind, gid, list, g); return; }
                if (what === "top") byVotes(kind, l);
                listSrc[k] = { kind: kind, list: l };
                return findTitles(kind, l).then(function (found) {
                    if (g !== vodGen) { delete late[k]; return; }
                    if (what === "genre") genreLists[kind + ":" + gid] = oneCardPerTitle(found); else (what === "top" ? topLists : trendLists)[kind] = oneCardPerTitle(found);
                    TV.log(k + ": its list came later (try " + (n + 1) + "), " + found.length + " in the catalog");
                    askAgain(what, kind, gid, l, g);
                    fire(what);
                });
            }).catch(function () {});
        }, 60000 * n);
    }
    function byVotes(kind, list) {
        var m = kind === "movies" ? 3000 : 1000, C = 7.0;
        list.forEach(function (r) { r.wr = (r.v * r.n + C * m) / (r.n + m); });
        list.sort(function (a, b) { return b.wr - a.wr; });
    }
    function genreItems(kind, gid, quiet) {
        var k = kind + ":" + gid;
        if (genreLists[k]) return Promise.resolve(genreLists[k]);
        if (genreLoading[k]) return genreLoading[k];
        var g = vodGen;
        genreLoading[k] = TV.meta.genreTitles(kind === "movies" ? "movie" : "tv", gid).then(function (list) {
            listSrc["genre|" + k] = { kind: kind, list: list };
            return findTitles(kind, list).then(function (found) {
                if (g !== vodGen) return genreItems(kind, gid, quiet);                    // (2.1.2) the catalog changed meanwhile
                if (/^x:(kids|age)/.test(gid)) found.forEach(function (x) { kidKeys[hideKey(x)] = 1; });     // (2.0) a kids profile's titles
                genreLists[k] = oneCardPerTitle(found);
                delete genreLoading[k];
                TV.log("genre " + k + ": " + genreLists[k].length + " titles in the catalog");
                askAgain("genre", kind, gid, list, g);
                if (!quiet) fire("genre");
                return genreLists[k];
            });
        }).catch(function (e) { delete genreLoading[k]; TV.log("genre " + k + ": " + e.message); return []; });
        return genreLoading[k];
    }

    /* Classic Movies: EVERY movie of your catalog from 1975 or before (the year in its name, or the one the provider
       gives). The best-known ones first (TMDB's classics found in your catalog, which also brings the ones whose
       name has no year), then all the others, newest first. */
    var CLASSIC_UNTIL = 1975, oldMovies = null;
    function yearOf(v) { var y = parseInt(String(v || "").slice(0, 4), 10); return y > 1880 && y <= new Date().getFullYear() + 1 ? y : 0; }
    /* (2.1.2) Some providers give every title the same year: the day it was added or changed, not its own (all the series
       of 2026 on an iPhone's playlist). Shown under each card, and Top 100, the genres and the trends found none of them
       (TMDB's Breaking Bad of 2008 is not a series of 2026). For every kind of playlist (Xtream, Stalker): one year held
       by more than 60 % of the titles whose year came from the provider (not from their name) is left out.
       idx: the places in items of those titles */
    function dropAddedYear(items, idx, what) {
        if (idx.length < 50) return;
        var count = {}, best = 0, bestY = 0;
        idx.forEach(function (i) { var y = items[i].year; if (!y) return; count[y] = (count[y] || 0) + 1; if (count[y] > best) { best = count[y]; bestY = y; } });
        // only a recent year can be a day of adding: a playlist of old films kept by year stays as it is
        if (best <= idx.length * 0.6 || bestY < new Date().getFullYear() - 1) return;
        idx.forEach(function (i) { if (items[i].year === bestY) items[i].year = 0; });
        TV.log(what + ": " + best + " of " + idx.length + " say " + bestY + " (the day they were added, not their own year): left out");
    }
    TV.dropAddedYear = dropAddedYear;
    /* (2.4.2) The same rule read from the provider's list before its titles are made (an Xtream refresh makes a title
       only when it changed: loadXtream reuser): the year to leave out, 0 for none. yearFn: a row's year from the
       provider, 0 when it has none (or does not count). */
    function addedYear(list, yearFn, what) {
        var count = {}, n = 0, best = 0, bestY = 0;
        return eachSliced(list, function (x) {
            var y = yearFn(x);
            if (!y) return;
            n++; count[y] = (count[y] || 0) + 1;
            if (count[y] > best) { best = count[y]; bestY = y; }
        }).then(function () {
            if (n < 50 || best <= n * 0.6 || bestY < new Date().getFullYear() - 1) return 0;
            TV.log(what + ": " + best + " of " + n + " say " + bestY + " (the day they were added, not their own year): left out");
            return bestY;
        });
    }
    function classicMovies(part, ok) {
        var famous = genreLists["movies:x:classic"], seen = {}, out = [];
        if (!famous) genreItems("movies", "x:classic");
        (famous || []).forEach(function (x) {
            if (!ok(x)) return;
            out.push(x);
            (x.versions || [x]).forEach(function (v) { seen[v.id] = 1; });
        });
        if (!oldMovies) oldMovies = part.items.filter(function (x) { return x.year > 0 && x.year <= CLASSIC_UNTIL; });
        var rest = groupVersions(oldMovies.filter(function (x) { return !seen[x.id] && ok(x); }));
        rest.sort(function (a, b) { return (b.year - a.year) || (b.added - a.added); });
        return out.concat(rest);
    }

    /* Your Stremio addons play new titles of these lists: the lists are made again (in place, no "finding…" on screen) */
    function remakeLists() {
        var g = vodGen;
        Object.keys(listSrc).forEach(function (key) {
            var s = listSrc[key], parts = key.split("|"), what = parts[0], k = parts.slice(1).join("|");
            findTitles(s.kind, s.list).then(function (found) {
                if (g !== vodGen) return;
                if (what === "genre") genreLists[k] = oneCardPerTitle(found);
                else if (what === "trend") trendLists[k] = oneCardPerTitle(found);
                else if (what === "top") topLists[k] = oneCardPerTitle(found);
            });
        });
        setTimeout(function () { fire("genre"); fire("trend"); fire("top"); fire("virtual"); }, 400);
    }
    if (TV.stremio && TV.stremio.onHas) TV.stremio.onHas(remakeLists);

    /* (3.8.1) The Top 100 in the order of the rating its covers show, IMDb's: they came in TMDB's order, and a series rated
       9.0 stood before one rated 9.3. The titles are still the ones TMDB's voters rate best (byVotes above: a title with a
       few votes is never in it); one whose IMDb rating isn't known goes by TMDB's. Made again only when a rating came */
    var ratedMemo = {};
    function shownRating(x) {
        if (x.rating > 0 && ownInfo(x)) return x.rating;                 // (Playlist Information First: the playlist's own mark)
        return TV.meta.imdbOf(x) || (x._ref && x._ref.v) || 0;
    }
    function byRating(list, ok) {
        var m = ratedMemo[list.length && list[0].kind], tick = TV.meta.imdbTick();
        if (!m || m.list !== list || m.tick !== tick) {
            m = { list: list, tick: tick, out: list.map(function (x, i) { return { x: x, v: shownRating(x), i: i }; })
                .sort(function (a, b) { return b.v - a.v || a.i - b.i; }).map(function (r) { return r.x; }) };
            if (list.length) ratedMemo[list[0].kind] = m;
        }
        return m.out.filter(ok);
    }
    /* "Top Rated": weighted by the number of votes (meta.js), found in your catalog */
    var topLists = {}, topLoading = {};
    function topRatedItems(kind) {
        if (topLists[kind]) return topLists[kind];
        if (!topLoading[kind] && TV.meta && TV.meta.enabled()) {
            topLoading[kind] = true;
            var g = vodGen;
            TV.meta.topRated(kind === "movies" ? "movie" : "tv").then(function (list) {
                byVotes(kind, list);
                listSrc["top|" + kind] = { kind: kind, list: list };
                return findTitles(kind, list).then(function (found) {
                    if (g !== vodGen) { fire("top"); return; }                         // (2.1.2) made again from the new catalog
                    // One card per title: its other versions (another language, 4K…) behind it
                    var byRef = {}, reps = [];
                    found.forEach(function (x) {
                        var r = byRef[x._ref.id];
                        if (!r) { byRef[x._ref.id] = x; x.versions = null; reps.push(x); return; }
                        r.versions = r.versions || [r]; r.versions.push(x);
                    });
                    topLists[kind] = reps;
                    topLoading[kind] = false;
                    askAgain("top", kind, 0, list, g);
                    TV.log("top rated " + kind + ": " + found.length + " in the catalog, from " + list.length + " TMDB titles");
                    fire("top");
                });
            }).catch(function (e) { topLoading[kind] = false; TV.log("top rated: " + e.message); });
        }
        return null;
    }
    /* "Trending": TMDB's titles of the week found in your catalog, in their order (most watched first) */
    var trendLists = {}, trendLoading = {};
    function trendingItems(kind) {
        if (trendLists[kind]) return trendLists[kind];
        if (!trendLoading[kind] && TV.meta && TV.meta.enabled()) {
            trendLoading[kind] = true;
            var g = vodGen;
            TV.meta.trending(kind === "movies" ? "movie" : "tv").then(function (list) {
                listSrc["trend|" + kind] = { kind: kind, list: list };
                return findTitles(kind, list).then(function (found) {
                    if (g !== vodGen) { fire("trend"); return; }                       // (2.1.2) made again from the new catalog
                    trendLists[kind] = oneCardPerTitle(found);
                    trendLoading[kind] = false;
                    askAgain("trend", kind, 0, list, g);
                    TV.log("trending " + kind + ": " + trendLists[kind].length + " in the catalog, from " + list.length + " TMDB titles");
                    fire("trend");
                });
            }).catch(function (e) { trendLoading[kind] = false; TV.log("trending: " + e.message); });
        }
        return null;
    }
    function itemsInRaw(kind, catId) {
        var part = merged && merged[kind];
        if (!part) return [];
        var adult = TV.pref("showAdult"), hid = anyHidden();
        function ok(x) { return (adult || !catOf(x).adult) && (!hid || !isHidden(x)); }
        if (catId === "watched") return recentlyWatched(kind);
        if (catId === "recent") return newestKept(kind, "recent", part, ok, null);
        // New releases: recently added AND out this year or last year (an old title added today is not new)
        if (catId === "new") {
            var since = new Date().getFullYear() - 1;
            return newestKept(kind, "new", part, ok, function (x) { return x.year >= since; });
        }
        if (catId === "trend") {
            var tr = trendingItems(kind);
            return tr ? tr.filter(ok) : [];
        }
        if (catId === "g:x:classic" && kind === "movies") return classicMovies(part, ok);
        if (catId === "g:x:premium") return premiumTitles(kind, part, ok);
        if (String(catId).indexOf("g:") === 0) {
            var gl = genreLists[kind + ":" + catId.slice(2)];
            if (gl) return gl.filter(ok);
            genreItems(kind, catId.slice(2));
            return [];
        }
        if (catId === "top") {
            var top = topRatedItems(kind);
            if (top) return byRating(top, ok).slice(0, 100);
            return [];                       // a second, while the list is being found
        }
        // (2.3) a title kept with another playlist: the one of that name here (once)
        if (catId === "mylist") { var seenL = {}; return myList().map(function (id) { var v = part.byId.get(id) || titleById(id); return v && (v.kind === "series") === (kind === "series") && !seenL[v.id] && (seenL[v.id] = 1) ? v : null; }).filter(Boolean); }
        if (catId === "all") { var pa = pagedOf(kind, "all"); return (pa.length ? part.items.concat(pa) : part.items).filter(ok); }
        var l = hid ? (part.byCat[catId] || []).filter(ok) : (part.byCat[catId] || []);
        // (2.4.2) a category of a playlist bigger than this device holds: its other titles once read from the saved copy
        if (capOn) { var mo = moreOf(kind, catId); if (mo && mo.length) l = l.concat(hid ? mo.filter(ok) : mo); }
        var pg = pagedOf(kind, catId);                         // (3.6, #226) an addon's catalog: its next pages
        if (pg.length) l = l.concat(hid ? pg.filter(ok) : pg);
        return l;
    }
    function vodUrl(item, ep) {
        if (ep && ep.url) return ep.url;
        if (item.url) return item.url;
        var src = sourceOf(item);
        if (!src) return "";
        return ep ? xUrl(src, "series", ep.id, ep.ext || "mp4") : xUrl(src, "movie", item.sid, item.ext || "mp4");
    }
    function vodInfo(item) {
        var src = sourceOf(item);
        if (isMedia(src) && modOf(src) && item.kind === "movie") return Promise.resolve(modOf(src).info(item));
        if (!src || src.type !== "xtream" || item.kind !== "movie") return Promise.resolve(null);
        return xApi(src, "get_vod_info", "vod_id=" + item.sid).catch(function () { return null; });
    }
    /* A series' seasons and episodes: from the Xtream server, or the episodes found in the M3U */
    /* (2.3) each episode's season and number noted by its number: a resume point kept with another playlist finds it */
    function seriesInfo(item) {
        return seriesInfoOf(item).then(function (info) {
            var ss = info && info.seasons || {};
            Object.keys(ss).forEach(function (k) { (ss[k] || []).forEach(function (e) { if (e && e.id !== undefined) epNums[item.id + "|" + e.id] = [e.season, e.episode, item.id]; }); });
            countEps(item, ss);
            return info;
        });
    }
    function seriesInfoOf(item) {
        if (item.eps) {
            var seasons = {};
            item.eps.forEach(function (e) { (seasons[e.season] = seasons[e.season] || []).push({ id: e.id, season: e.season, episode: e.episode, title: "", url: e.url, image: e.image }); });
            Object.keys(seasons).forEach(function (s) { seasons[s].sort(function (a, b) { return a.episode - b.episode; }); });
            return Promise.resolve({ seasons: seasons, info: {} });
        }
        var src = sourceOf(item);
        if (!src) return Promise.resolve({ seasons: {}, info: {} });
        if (src.type === "stalker" && TV.stalker) return TV.stalker.seriesInfo(src, item);
        if (isMedia(src) && modOf(src)) return modOf(src).seriesInfo(src, item);
        return xApi(src, "get_series_info", "series_id=" + item.seriesId).then(function (j) {
            var seasons = {};
            var eps = j && j.episodes || {};
            Object.keys(eps).forEach(function (s) {
                seasons[s] = (eps[s] || []).map(function (e) {
                    var inf = e.info || {};
                    return { id: e.id, season: parseInt(e.season || s, 10), episode: parseInt(e.episode_num, 10) || 0, title: epTitle(e.title, item), ext: e.container_extension || "mp4",
                             image: inf.movie_image || inf.cover_big || "", plot: inf.plot || inf.description || "", dur: parseInt(inf.duration_secs, 10) || 0, tmdb: inf.tmdb_id || "" };
                }).sort(function (a, b) { return a.episode - b.episode; });
            });
            return { seasons: seasons, info: j && j.info || {} };
        });
    }

    /* "Show - S01E02 - The Title" -> "The Title"; nothing left -> "" (the page says "Episode 2") */
    function epTitle(t, item) {
        t = String(t || "");
        var m = t.match(/S\d{1,2}\s*E\d{1,3}\s*[-:.]?\s*(.*)$/i);
        if (m) t = m[1];
        else if (item && (item.title || item.name) && t.toLowerCase().indexOf(String(item.title || item.name).toLowerCase()) === 0) t = t.slice(String(item.title || item.name).length);
        return t.replace(/^[\s\-:|.]+/, "").trim();
    }

    /* Each title's searchable form, made once and kept on it (#40: every letter typed folded the 174,000 titles of an
       account again, seconds each on a Fire TV 4K Max, and its keyboard froze). Made ahead, a slice at a time, when
       Search opens (prefold). */
    var foldsMade = false;         // (2.1.3) some titles have their searchable form (unfold lets them go)
    function foldOf(x) { var n = x.title || x.name, o = x.orig || ""; return S.fold(n) + (o ? " " + S.fold(o) : ""); }
    function folded(x) {
        if (TV.titles.isSmall(x)) return foldOf(x);                    // (2.4.2) a movie's or series': in forms (below)
        var n = x.title || x.name, o = x.orig || "";
        if (x._fn !== n || x._fo !== o) { x._f = foldOf(x); x._fn = n; x._fo = o; foldsMade = true; }      // a channel you renamed: found by both names
        return x._f;
    }
    /* (2.4.2) The movies' and series' searchable forms: one text for 4,096 titles (a line each) and where each line
       begins, not a form kept on each title (_f, _fn, _fo: about 60 bytes a title, 60 MB for a million). Searched
       with indexOf over the whole text, faster than title by title. */
    var BLK = 4096, forms = {};
    function formsOf(kind) {
        var l = merged[kind].items, f = forms[kind];
        if (!f || f.list !== l) f = forms[kind] = { list: l, blocks: [] };
        return f;
    }
    // one more block made (false: all are)
    function formBlock(f) {
        var l = f.list, from = f.blocks.length * BLK, to = Math.min(l.length, from + BLK);
        if (from >= l.length) return false;
        var parts = new Array(to - from), at = new Int32Array(to - from + 1), pos = 0;
        for (var i = from; i < to; i++) {
            var t = foldOf(l[i]);
            if (t.indexOf("\n") >= 0) t = t.replace(/\n/g, " ");
            parts[i - from] = t; at[i - from] = pos; pos += t.length + 1;
        }
        at[to - from] = pos;
        f.blocks.push({ text: parts.join("\n") + "\n", at: at });
        foldsMade = true;
        return true;
    }
    /* The titles of kind whose form has every word (words[0] the longest), in the list's order: the first max that ok()
       takes, and with more, up to max more that strong() takes (js/data.js searchRun) */
    function formScan(kind, words, max, more, ok, strong) {
        var f = formsOf(kind), out = [], extra = 0, l = f.list, w0 = words[0];
        while (formBlock(f)) {}
        for (var b = 0; b < f.blocks.length; b++) {
            var B = f.blocks[b], t = B.text, at = B.at, p = 0;
            for (;;) {
                p = t.indexOf(w0, p);
                if (p < 0) break;
                var lo = 0, hi = at.length - 2;
                while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (at[mid] <= p) lo = mid; else hi = mid - 1; }
                var form = t.slice(at[lo], at[lo + 1] - 1), x = l[b * BLK + lo], all = true;
                p = at[lo + 1];
                for (var i = 1; i < words.length && all; i++) if (form.indexOf(words[i]) === -1) all = false;
                if (!all || !ok(x)) continue;
                if (out.length < max) out.push(x);
                else if (!more) return out;
                else if (extra < max && strong(form)) { out.push(x); extra++; }
            }
        }
        return out;
    }
    var prefolding = null;
    function prefold() {
        if (prefolding || !merged) return;
        var lists = [merged.live.chans], li = 0, i = 0, t0 = Date.now(), m = merged, fm = [formsOf("movies"), formsOf("series")];
        var me = prefolding = {};
        (function slice() {
            if (prefolding !== me) return;                                 // let go (unfold): made again next time
            if (m !== merged) { prefolding = null; return; }               // a new catalog: started again next time
            var end = Date.now() + 25;
            while (li < lists.length && Date.now() < end) {
                var l = lists[li];
                for (var k = 0; k < 200 && i < l.length; k++) folded(l[i++]);
                if (i >= l.length) { li++; i = 0; }
            }
            while (fm.length && Date.now() < end) if (!formBlock(fm[0])) fm.shift();
            if (li < lists.length || fm.length) { setTimeout(slice, 0); return; }
            prefolding = null;
            TV.log("search ready: " + (m.live.chans.length + m.movies.items.length + m.series.items.length) + " titles in " + (Date.now() - t0) + " ms");
        })();
    }
    /* The searchable forms let go (a big account's full refresh: its memory peak closed Samsung TVs, crash report
       #44 with 290,000 titles, and these forms are some 15 MB of it) */
    function unfold() {
        forms = {};
        if (!merged) return;
        prefolding = null;
        foldsMade = false;
        [merged.live.chans, merged.movies.items, merged.series.items].forEach(function (l) {
            for (var i = 0; i < l.length; i++) if (l[i]._f) l[i]._f = l[i]._fn = l[i]._fo = undefined;
        });
    }
    /* (2.0) Every version of a title in your playlists, for its page: a title shown by a row that kept only one of them
       (Because You Watched, Recently Watched, a person's films…) still offers them all. The same name and year, as the
       categories group them; adult and hidden ones left out. The index is made once the screen is calm after a load. */
    var verIndex = null, verWarm = null;
    /* (2.0.3) a title alone in the index as itself, a list only for two versions or more: a list for each of 300,000
       titles was 50 MB of a big account's memory. (2.4.2) Kept by a number made from its name and year (keyHash), not the
       text itself (30 bytes a title, on each title too) */
    function verAdd(ix, x) {
        var k = keyHash(vkNow(x)), had = ix.get(k);
        if (had === undefined) ix.set(k, x); else if (Array.isArray(had)) had.push(x); else ix.set(k, [had, x]);
    }
    function versionIndex(kind) {
        if (!merged) return new Map();
        verIndex = verIndex || {};
        if (verIndex[kind]) return verIndex[kind];
        var ix = new Map(), list = kind === "series" ? merged.series.items : merged.movies.items;
        for (var i = 0; i < list.length; i++) verAdd(ix, list[i]);
        return (verIndex[kind] = ix);
    }
    // (2.0.3) made once the screen is calm, in slices of about 12 ms (at once: 200 ms on a PC for 300,000 titles)
    function warmVersions(m) {
        var kinds = ["movie", "series"], n = 0, ix = null, i = 0;
        (function part() {
            if (!merged || merged.movies !== m.movies || merged.series !== m.series) return;      // (2.1.3) kept: goes on
            var t0 = Date.now();
            while (n < kinds.length) {
                verIndex = verIndex || {};
                if (verIndex[kinds[n]]) { n++; ix = null; continue; }
                var list = kinds[n] === "series" ? m.series.items : m.movies.items;
                if (!ix) { ix = new Map(); i = 0; }
                for (; i < list.length; i++) {
                    if ((i & 511) === 511 && Date.now() - t0 > 12) { setTimeout(part, 0); return; }
                    verAdd(ix, list[i]);
                }
                verIndex[kinds[n]] = ix; ix = null; n++;
            }
        })();
    }
    function versionsOf(it) {
        if (!merged || !it) return [];
        var kind = it.kind === "series" ? "series" : "movie", adult = TV.pref("showAdult"), hid = anyHidden();
        var vk = it._vk || versionKey(it), v = versionIndex(kind).get(keyHash(vk)), all = v === undefined ? [] : Array.isArray(v) ? v : [v];
        return all.filter(function (x) { return vkNow(x) === vk && (adult || !catOf(x).adult) && (!hid || !isHidden(x)); });
    }

    function searchRun(q, limit, hiddenOnly) {
        q = S.fold(q);
        if (!q || !merged) return { live: [], movies: [], series: [] };
        var words = q.split(" "), adult = TV.pref("showAdult"), hid = anyHidden();
        function match(x) {
            var f = folded(x);
            for (var i = 0; i < words.length; i++) if (f.indexOf(words[i]) === -1) return false;
            return true;
        }
        /* (2.1) the closest titles first: the same title ("parrain": Le Parrain, its article left out), then the ones
           it begins, then a word that begins with it, then the rest; your language next, then the playlist's order.
           A title of the first two kinds is still looked for past the first 40 found (it was cut off after them).
           A folded text has no sign of a regular expression but + ("c++") */
        var max = limit || 40, esc = q.replace(/\+/g, "\\+"), ART = "(?:the|a|an|le|la|les|l|un|une|des|el|los|las|il|lo|gli|der|die|das|ein|eine|o|os|as|het|een) ";
        var STRONG = new RegExp("^(?:" + ART + ")?" + esc), SAME = new RegExp("^(?:" + ART + ")?" + esc + "$"), WORD = new RegExp("(?:^| )" + esc);
        function closeness(x) {
            var t = S.fold(x.title || x.name);
            return SAME.test(t) ? 0 : STRONG.test(t) ? 1 : WORD.test(t) ? 2 : 3;
        }
        function fits(x) {
            if (hiddenOnly) return !TV.profiles.isKid() && !!catOf(x).off && (adult || !catOf(x).adult) && !isHidden(x, true);
            return (adult || !catOf(x).adult) && !(hid && isHidden(x));
        }
        function strong(t) { return STRONG.test(t); }
        // (2.4.2) the movies and series through their forms (formScan), the longest word first
        function scanVod(kind) {
            var l = formScan(kind, words.slice().sort(function (a, b) { return b.length - a.length; }), max, true, fits, strong);
            // (2.4.2) and what the saved copy of a playlist bigger than this device holds gave (searchMore)
            if (moreFound.q === q && moreFound[kind].length) l = l.concat(moreFound[kind].filter(fits));
            return l;
        }
        function scan(arr, more) {
            var out = [], extra = 0;
            for (var i = 0; i < arr.length; i++) {
                var x = arr[i];
                if (out.length >= max && !more) break;
                if (!match(x) || !fits(x)) continue;
                if (out.length < max) out.push(x);
                else if (extra < max && STRONG.test(x._f)) { out.push(x); extra++; }
            }
            return out;
        }
        var live = [], seen = {};
        scan(merged.live.chans).forEach(function (c) { if (!seen[c.key]) { seen[c.key] = 1; live.push(c); } });
        // your language first (then multi-language), the rest after, in the same order
        function mineFirst(list) {
            var rank = function (x) { var l = catOf(x).lang; return l === TV.lang ? 0 : (l === "multi" ? 1 : 2); };
            return list.map(function (x, i) { return [closeness(x), rank(x), i, x]; }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]; })
                       .map(function (r) { return r[3]; }).slice(0, max);
        }
        return { live: live, movies: mineFirst(groupVersions(scanVod("movies"))), series: mineFirst(groupVersions(scanVod("series"))) };
    }

    /* (beta) What search costs on real devices, to learn from the field whether big catalogs need more than the plain scan
       (a search index, a smaller memory form). Each search and each suggestion is timed; every 25, and when you leave
       Search, one line goes to the log (the lines of Settings > Send a Report and of crash reports): the number, the
       median and the worst time, those over 100 ms, the size of the catalog, the memory class, the heap where the
       engine tells it. Never what was typed, nor a title. */
    var PERF = {};
    function perfNote(kind, ms) {
        var p = PERF[kind] || (PERF[kind] = { win: [], total: 0, slow: 0 });
        p.win.push(ms); p.total++;
        if (ms > 100) p.slow++;
        if (p.win.length >= 25) perfFlush(kind);
    }
    function perfFlush(kind) {
        var kinds = kind ? [kind] : Object.keys(PERF);
        kinds.forEach(function (k) {
            var p = PERF[k];
            if (!p || !p.win.length) return;
            var w = p.win.slice().sort(function (a, b) { return a - b; }), over = w.filter(function (x) { return x > 100; }).length, mem = global.performance && global.performance.memory;
            var n = merged ? merged.live.chans.length + merged.movies.items.length + merged.series.items.length : 0;
            TV.log("perf " + k + ": " + w.length + " in this window, median " + Math.round(w[w.length >> 1]) + " ms, worst " + Math.round(w[w.length - 1]) + " ms, over 100 ms: " + over +
                   " (all since start " + p.total + ", " + p.slow + " slow); " + n + " titles" + (TV.SMALL ? ", little memory" : "") + (mem ? ", heap " + Math.round(mem.usedJSHeapSize / 1048576) + " MB" : ""));
            p.win = [];
        });
    }
    function now() { return global.performance && global.performance.now ? global.performance.now() : Date.now(); }
    function search(q, limit, hiddenOnly) {
        var t0 = now(), r = searchRun(q, limit, hiddenOnly);
        perfNote("search", now() - t0);
        return r;
    }

    /* The letters that follow what is typed, in the titles found: { letter: weight }, "space" for a word's end (Search
       Suggestions). Counted in the searchable forms (js/smart.js fold: accents and case gone, the original names too,
       whatever the language of the title), at the start of a word twice as much. Only the first titles found count. */
    function nextChars(q, limit) {
        var fq = S.fold(q), cnt = {};
        if (!fq || !merged) return cnt;
        if (/\s$/.test(q)) fq += " ";                      // fold() trims: the space just typed counts
        var t0 = now(), r = searchRun(q, limit || 80);
        [r.live, r.movies, r.series].forEach(function (l) {
            for (var i = 0; i < l.length; i++) {
                var t = folded(l[i]), at = t.indexOf(fq);
                while (at !== -1) {
                    var c = t.charAt(at + fq.length), w = at === 0 || t.charAt(at - 1) === " " ? 2 : 1;
                    if (c) { if (c === " ") c = "space"; cnt[c] = (cnt[c] || 0) + w; }
                    at = t.indexOf(fq, at + 1);
                }
            }
        });
        perfNote("suggest", now() - t0);
        return cnt;
    }

    /* Every channel whose variants' key is this name ("tf1"), all qualities and countries (voice: "mets TF1") */
    function channelsNamed(name) {
        if (!merged || !name) return [];
        var adult = TV.pref("showAdult"), hid = anyHidden();
        return merged.live.chans.filter(function (c) {
            return String(c.key || "").split(":").pop() === name && (adult || !catOf(c).adult) && (!hid || !isHidden(c));
        });
    }

    restoreThemes();            // the titles already known for your hidden themes, before anything is drawn
    TV.data = {
        tidyPortalTitle: tidyPortalTitle,
        loadKidTitles: loadKidTitles, kidCat: kidCat,
        history: history, forgetHistory: forgetHistory, clearHistory: clearHistory,
        // the User Agent you gave a playlist (Settings), for the requests and streams of its server
        whyRefused: whyRefused,                                       // (2.4.4) js/osd.js
        uaOfHost: function (h) {
            var l = sources();
            for (var i = 0; i < l.length; i++) {
                var s = l[i];
                if (s.off || !s.ua) continue;
                // (2.1.3) its backup servers too
                var all = [s.server || s.url || ""].concat(s.backups || []);
                for (var j = 0; j < all.length; j++) { var m = /^https?:\/\/([^\/?#]+)/i.exec(String(all[j] || "")); if (m && m[1].toLowerCase() === h) return TV.uaFull(s.ua); }
            }
            return "";
        },
        accountEnded: accountEnded, sources: sources, ownInfo: ownInfo, foreign: foreign, addSource: addSource, changeFile: changeFile, removeSource: removeSource, updateSource: updateSource, normServer: normServer, xtreamFromUrl: xtreamFromUrl,
        servers: servers, serverInUse: baseOf, useServer: useServer, urlAgain: urlAgain,
        forProfile: forProfile, profileSrcs: profileSrcsHere, setProfileSrcs: setProfileSrcs,          // (2.4, #119)
        setSkip: setSkip, moveStalkerToDisk: moveStalkerToDisk, stalkerOnDisk: function (id) { return usesDisk("catm:" + id); }, loadSource: loadSource, busy: function () { return busyN > 0; }, onBusy: function (fn) { busyFns.push(fn); }, finished: finished, start: start, refresh: refresh, prefold: prefold, nextChars: nextChars, perfFlush: perfFlush, big: function () { return Object.keys(cats).some(function (k) { return big(cats[k]); }); }, loadingOf: function (id) { return loading[id] || null; }, catalogOf: function (id) { return cats[id] || null; }, readSaved: readSaved, onChange: onChange, rebuild: rebuild, xAuth: xAuth, regroup: function () { groupCache = {}; },
        stillComing: function (id) { return !!behind[id]; },
        catalog: function () { return merged; },
        channelsIn: channelsIn, variantsOf: variantsOf, channelsNamed: channelsNamed, channel: channel, streamUrl: streamUrl, liveFormatOf: liveFormatOf, setLiveFormatAuto: setLiveFormatAuto, catOf: catOf, sourceOf: sourceOf,
        favIds: favIds, isFav: isFav, toggleFav: toggleFav, favKey: favKey, toggleFavOf: toggleFavOf, favChannels: favChannels, moveFav: moveFav, setFavs: setFavs,
        chanGroups: chanGroups, chanGroupOf: chanGroupOf, addChanGroup: addChanGroup, renameChanGroup: renameChanGroup, deleteChanGroup: deleteChanGroup, toggleChanGroup: toggleChanGroup, moveInChanGroup: moveInChanGroup,
        pushRecent: pushRecent, recentChannels: recentChannels,
        myList: myList, inMyList: inMyList, toggleMyList: toggleMyList, titleRef: titleRef, fromRef: fromRef,
        titleById: titleById, posInGroup: posIn, keepAllNames: keepAllNames,          // (2.3) found again by name
        setResume: setResume, resumeOf: resumeOf, seriesState: seriesState, continueWatching: continueWatching, isDone: isDone, watched: watched, markWatched: markWatched, recentlyWatched: recentlyWatched,
        forget: forget, badges: badges, clearContinue: clearContinue, finishEpisode: finishEpisode, resumeChanged: resumeChanged, syncResumes: syncResumes, serverHas: serverHas,
        ticksChanged: function () { fire("resume"); },          // (2.0) js/trakt.js: the ticks drawn again
        versionInfo: versionInfo, newestFitting: newestFitting, rankVersions: rankVersions, versionWorked: versionWorked,      // (2.4, #143)
        forgetGenre: function (kind, gid) { delete genreLists[kind + ":" + gid]; delete genreLoading[kind + ":" + gid]; },
        BEGUN: BEGUN, finishedSeries: finishedSeries, comeBack: comeBack, seasonAt: seasonAt, watchedTitles: watchedTitles,
        isHidden: isHidden, words: wordsOn, setWords: setWords, wordCount: wordCount, setHidden: setHidden, kidsPick: kidsPick, setKidsPick: setKidsPick, kidsChosen: kidsChosen, preferVersion: preferVersion, setCatOff: setCatOff, setGroupOff: setGroupOff, setAllOff: setAllOff, groupLabel: groupLabel, editData: editData, renameChannel: renameChannel, setChannelLogo: setChannelLogo, applyPhoneEdit: applyPhoneEdit, offGroups: offGroups, offCats: offCats, hiddenList: hiddenList, unhide: unhide, isChanHidden: isChanHidden, setChanHidden: setChanHidden, hiddenChanList: hiddenChanList, unhideChan: unhideChan, versionKey: versionKey,
        buildThemes: buildThemes, checkTheme: checkTheme, themesOn: themesOn, catNameHidden: catNameHidden,
        searchMore: searchMore, keepPortalFound: keepPortalFound, cappedOf: cappedOf,           // (2.4.2) a playlist bigger than this device holds
        nextPage: nextPage,                                   // (3.6, #226) an addon's catalog, page after page
        itemsIn: itemsIn, versionsOf: versionsOf, ownCopy: ownCopy, reRank: function () { groupCache = {}; fire("hidden"); }, vodUrl: vodUrl, vodInfo: vodInfo, seriesInfo: seriesInfo, search: search,
        xApi: xApi, parseM3U: parseM3U, pack: pack, unpack: unpack, findTitles: findTitles, titleIndex: titleIndex, genreItems: genreItems, listLate: function (kind, gid) { return !!late["genre|" + kind + ":" + gid]; }, addVirtual: addVirtual, keepVirtual: keepVirtual,
        genreReady: function (kind, gid) { return !!genreLists[kind + ":" + gid]; }, topReady: function (kind) { return !!topLists[kind]; }, topAll: function (kind) { return topLists[kind] || []; }
    };
})(window);

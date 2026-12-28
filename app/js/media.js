/* ============================================================
   media.js: your own media server as a source: Jellyfin, Emby, Plex.
   Its movies and series (seasons and episodes when a series opens), in
   the same catalog shape as an Xtream account (js/data.js): one category
   per library, the server's pictures and plots, TMDB's when it knows the
   title. Played straight from the server (the file itself).
   - Jellyfin and Emby: the server's address, your user name and password
     (port 8096 tried when none is given).
   - Plex: a code shown on the screen, typed on plex.tv/link (no password).
   Addresses are "media:<source>:<jf|plex>:<id>" in the catalog; the real
   link (with the server's key) is made just before playing.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, S = TV.smart, T = TV.t;
    var PAGE = 2000, MAX_ITEMS = 60000;

    function deviceId() { var d = TV.load("deviceId", ""); if (!d) { d = "apltv-" + TV.uid(); TV.save("deviceId", d); } return d; }
    function platform() { return TV.IOS ? (global.APLiOS.device === "pad" ? "iPad" : "iPhone") : TV.ANDROID ? (TV.PHONE ? "Android" : "Android TV") : TV.WEBOS ? "LG webOS" : TV.TIZEN ? "Samsung Tizen" : "Web"; }
    function src0(id) { return TV.data.sources().filter(function (s) { return s.id === id; })[0]; }
    function save(src, patch) { Object.keys(patch).forEach(function (k) { src[k] = patch[k]; }); TV.data.updateSource(src.id, patch); }
    function catOf(srcId, id, name, kind) {
        var info = S.category(name || "");
        return { id: srcId + ":" + id, name: info.name || name, raw: info.raw, tag: info.tag, lang: info.lang, adult: false, kind: kind, count: 0 };
    }
    function qs(o) { return Object.keys(o).filter(function (k) { return o[k] !== undefined && o[k] !== null && o[k] !== ""; }).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(o[k]); }).join("&"); }
    /* GET of a JSON answer, with the server's key in a header when it can be sent, through the helper when the
       screen refuses to read the answer directly */
    function getJSON(url, headers, timeout) {
        return TV.http(url, { headers: headers, timeout: timeout || 60000 }).then(function (r) {
            if (r.status === 0 && TV.helper && TV.helper.sget) {
                var h = {}; Object.keys(headers || {}).forEach(function (k) { if (/^(authorization|accept)$/i.test(k)) h[k.toLowerCase()] = headers[k]; });
                return TV.helper.sget(url, h, timeout || 60000).then(function (t) { return { status: 200, text: t }; });
            }
            return r;
        }).then(function (r) {
            if (r.status === 401 || r.status === 403) { var e = new Error("auth"); e.auth = true; throw e; }
            if (r.status < 200 || r.status >= 300) throw new Error("HTTP " + r.status);
            try { return JSON.parse(r.text); } catch (x) { throw new Error("bad JSON"); }
        });
    }

    /* ---------- Jellyfin and Emby ---------- */
    function normServer(s) {
        s = String(s || "").trim().replace(/\s+/g, "");
        if (!s) return "";
        if (!/^https?:\/\//i.test(s)) s = "http://" + s;
        return s.replace(/#.*$/, "").replace(/\/web(\/.*)?$/i, "").replace(/\/+$/, "");
    }
    function candidates(server) {
        var s = normServer(server), out = [s];
        if (!/^https?:\/\/[^\/]+:\d+/i.test(s) && /^http:/i.test(s)) out.push(s.replace(/^(http:\/\/[^\/]+)/i, "$1:8096"));
        return out.concat(out.map(function (u) { return u + "/emby"; }));
    }
    function jfAuth(src, token) {
        var v = 'MediaBrowser Client="APL TV", Device="' + platform() + '", DeviceId="' + deviceId() + '", Version="' + TV.VERSION + '"' + (token ? ', Token="' + token + '"' : "");
        var h = { "Authorization": v, "Accept": "application/json" };
        if (src.kind === "emby" || !token) h["X-Emby-Authorization"] = v;
        if (token && src.kind === "emby") h["X-Emby-Token"] = token;
        return h;
    }
    /* Which address answers, and is it Jellyfin or Emby */
    function findServer(src) {
        var list = candidates(src.server), i = 0;
        return new Promise(function (resolve, reject) {
            (function next() {
                if (i >= list.length) { reject(new Error(T("No Jellyfin or Emby server answers at this address."))); return; }
                var base = list[i++];
                TV.http(base + "/System/Info/Public", { timeout: 8000 }).then(function (r) {
                    var j = null;
                    if (r.status === 200) { try { j = JSON.parse(r.text); } catch (e) {} }
                    if (!j || !(j.Id || j.ServerName)) { next(); return; }
                    resolve({ base: base, kind: /jellyfin/i.test(j.ProductName || "") ? "jellyfin" : "emby", name: j.ServerName || "" });
                }, next);
            })();
        });
    }
    function jfLogin(src) {
        return findServer(src).then(function (sv) {
            src.kind = sv.kind;
            return TV.http(sv.base + "/Users/AuthenticateByName", { method: "POST", headers: (function () { var h = jfAuth(src, null); h["Content-Type"] = "application/json"; return h; })(),
                body: JSON.stringify({ Username: src.user || "", Pw: src.pass || "" }), timeout: 20000 }).then(function (r) {
                if (r.status === 401 || r.status === 400 || r.status === 403) throw refused(src);
                if (r.status === 0) throw new Error(T("The server does not answer. Check its address and that it is on."));
                if (r.status < 200 || r.status >= 300) throw new Error("HTTP " + r.status);
                var j = JSON.parse(r.text);
                if (!j.AccessToken || !j.User) throw refused(src);
                save(src, { base: sv.base, kind: sv.kind, token: j.AccessToken, userId: j.User.Id, serverName: sv.name, refused: false });
                // no name was given: the server's own ("My Jellyfin") rather than its address
                if (src.autoName && sv.name) { save(src, { name: sv.name, autoName: false }); }
                TV.log(sv.kind + ": signed in on " + sv.base.replace(/^(https?:\/\/[^\/]+).*$/, "$1"));
                return src;
            });
        });
    }
    /* The server said no to this username and password: kept on the source, so APL TV stops signing in by
       itself (the server locks the user out, on every device, after a few tries) until the password is
       changed in Settings or Refresh Now is chosen there (js/settings.js) */
    function refused(src) {
        var msg = src.qc ? T("The server signed this screen out. Sign in again with Quick Connect, in Settings.") : T("The server refused this username or password.");
        // also shown under the source in Settings, even when found in the background (Home)
        save(src, { refused: true, error: msg });
        return new Error(msg);
    }
    /* (2.1, asked on Reddit) Jellyfin's Quick Connect: no password to type. The server gives a six-character code, you
       type it in Jellyfin where you are already signed in (a phone, a computer: your picture, then Quick Connect), and
       this screen is signed in. Jellyfin 10.8 or later, with Quick Connect turned on by the server's admin (Dashboard,
       General). onCode(code) once the code is there; done: what the source keeps (its key, never a password). */
    function quickConnect(server, onCode) {
        var stop = false, timer = null, sv = null;
        function fail(msg) { var e = new Error(msg); return e; }
        function json(r) { try { return JSON.parse(r.text); } catch (e) { return null; } }
        var done = findServer({ server: server }).then(function (s) {
            sv = s;
            if (s.kind !== "jellyfin") throw fail(T("Quick Connect is a Jellyfin feature. On an Emby server, sign in with your password."));
            return TV.http(s.base + "/QuickConnect/Enabled", { headers: jfAuth({}, null), timeout: 8000 });
        }).then(function (r) {
            if (r.status !== 200 || json(r) !== true) throw fail(T("Quick Connect is turned off on this server. Its admin turns it on in Jellyfin's Dashboard, General. Or sign in with your password."));
            return TV.http(sv.base + "/QuickConnect/Initiate", { method: "POST", headers: jfAuth({}, null), timeout: 10000 });
        }).then(function (r) {
            var j = json(r);
            if (r.status !== 200 || !j || !j.Secret || !j.Code) throw fail(T("The server gave no code. Try again, or sign in with your password."));
            if (stop) throw fail("cancelled");
            if (onCode) onCode(String(j.Code));
            return new Promise(function (resolve, reject) {
                var t0 = Date.now();
                (function poll() {
                    if (stop) { reject(fail("cancelled")); return; }
                    if (Date.now() - t0 > 10 * 60000) { reject(fail(T("The code expired. Ask for a new one."))); return; }
                    TV.http(sv.base + "/QuickConnect/Connect?secret=" + encodeURIComponent(j.Secret), { headers: jfAuth({}, null), timeout: 8000 }).then(function (q) {
                        if (stop) { reject(fail("cancelled")); return; }
                        if (q.status === 404 || q.status === 401 || q.status === 403) { reject(fail(T("The code expired. Ask for a new one."))); return; }
                        var c = json(q);
                        if (c && c.Authenticated) resolve(j.Secret); else timer = setTimeout(poll, 2500);
                    }, function () { timer = setTimeout(poll, 4000); });
                })();
            });
        }).then(function (secret) {
            var h = jfAuth({}, null); h["Content-Type"] = "application/json";
            return TV.http(sv.base + "/Users/AuthenticateWithQuickConnect", { method: "POST", headers: h, body: JSON.stringify({ Secret: secret }), timeout: 15000 });
        }).then(function (r) {
            var j = json(r);
            if (!j || !j.AccessToken || !j.User) throw fail(T("The server refused the sign-in. Ask for a new code."));
            TV.log("jellyfin: signed in with Quick Connect on " + sv.base.replace(/^(https?:\/\/[^\/]+).*$/, "$1"));
            return { base: sv.base, kind: "jellyfin", token: j.AccessToken, userId: j.User.Id, user: j.User.Name || "", serverName: sv.name };
        });
        return { done: done, cancel: function () { stop = true; clearTimeout(timer); } };
    }
    /* One sign-in at a time per server: calls sent together (jfFresh) that all get a 401 wait for
       the same one, then take its key. None at all after a refusal. */
    var logins = {};
    function jfRelogin(src) {
        var cur = src0(src.id);
        if (src.refused || (cur && cur.refused)) return Promise.reject(new Error(T("The server refused this username or password.")));
        // (2.1) signed in with Quick Connect: no password to try (each wrong try counts toward the server's lock)
        if (src.qc && !src.pass) return Promise.reject(refused(src));
        if (!logins[src.id]) logins[src.id] = jfLogin(src).then(function (s) { delete logins[src.id]; return s; }, function (e) { delete logins[src.id]; throw e; });
        return logins[src.id].then(function (s) {
            if (s !== src) ["base", "kind", "token", "userId", "serverName"].forEach(function (k) { src[k] = s[k]; });
            return src;
        });
    }
    function jfGet(src, path, timeout) {
        function once() { return getJSON(src.base + path + (path.indexOf("?") >= 0 ? "&" : "?") + "api_key=" + encodeURIComponent(src.token), jfAuth(src, src.token), timeout); }
        if (!src.token || !src.base) return jfRelogin(src).then(once);
        return once().catch(function (e) {
            // signed in with Quick Connect: a server that is only off has not signed this screen out, its key is kept
            if (e.message === "HTTP 0" && src.qc && !src.pass) throw new Error(T("The server does not answer. Check its address and that it is on."));
            if (e.auth || e.message === "HTTP 0") return jfRelogin(src).then(once);
            throw e;
        });
    }
    // js/core.js fullHd finds the size in this address, and in plexImg's: the same order there if it changes here
    function jfImg(src, x, kind, w) {
        var tag = kind === "Backdrop" ? (x.BackdropImageTags || [])[0] : (x.ImageTags || {})[kind];
        if (!tag) return "";
        return src.base + "/Items/" + x.Id + "/Images/" + kind + "?" + qs({ maxWidth: w, quality: 90, tag: tag });
    }
    function tmdbOf(p) { p = p || {}; return String(p.Tmdb || p.tmdb || p.TMDB || ""); }
    /* "2024-05-01T20:15:42.1234567Z": 7 decimals, which older TV engines cannot read. In ms, or 0 (none, or "0001-01-01") */
    function jfDate(s) { var t = Date.parse(String(s || "").replace(/(\.\d{3})\d+/, "$1")); return t > 0 ? t : 0; }
    /* Where the server says you are in a movie or an episode (its UserData), for js/data.js syncResumes.
       Watched there: done, as the server decided with its own resume settings. Nothing at all ("none"):
       never played there, or marked unwatched there (the server then forgets the date too). asOf: when the
       question was sent (this screen's clock), so a video played here since then is not undone by this answer. */
    function jfSeen(x, key, itemId, epId, epLabel, asOf) {
        var u = x.UserData || {}, at = jfDate(u.LastPlayedDate), pos = Math.round((u.PlaybackPositionTicks || 0) / 1e7), dur = Math.round((x.RunTimeTicks || 0) / 1e7);
        var e = { key: key, at: at, item: itemId, ep: epId || null, asOf: asOf || 0 };
        if (u.Played) { e.pos = dur || 1; e.dur = dur || 1; e.done = true; }
        else if (pos > 0) { e.pos = pos; e.dur = dur; if (epLabel) e.epLabel = epLabel; }
        else if (at) e.gone = true;
        else e.none = true;
        return e;
    }
    /* A movie's page opens: its state on the server right now (marked unwatched there, watched on the phone…),
       before the page shows "Watched". 4 s at most, no new sign-in; no answer: as APL TV knew it. Watched
       there: kept on the movie itself (srvDone, js/data.js watched), so opening a page does not put it in
       Recently Watched. */
    function jfMovie(src, item) {
        if (!src.token || !src.base || !src.userId || !item.sid) return Promise.resolve(false);
        var asOf = Date.now();
        return getJSON(src.base + "/Users/" + src.userId + "/Items?" + qs({ Ids: item.sid, EnableUserData: "true", api_key: src.token }), jfAuth(src, src.token), 4000).then(function (j) {
            var x = j && j.Items && j.Items[0];
            if (!x || x.Id !== item.sid || !TV.data.syncResumes) return false;
            var s = jfSeen(x, item.id, item.id, null, null, asOf);
            item.srvDone = !!s.done;
            if (!(s.pos && !s.done)) s.onlyKnown = true;
            return TV.data.syncResumes([s]);
        }).catch(function () { return false; });
    }
    function jfItems(src, viewId, type, onItems, progress) {
        var start = 0, total = 0, got = 0;
        function page() {
            var q = qs({ ParentId: viewId, Recursive: "true", IncludeItemTypes: type, Fields: "Overview,ProviderIds,DateCreated", EnableImageTypes: "Primary,Backdrop",
                         ImageTypeLimit: 1, SortBy: "DateCreated", SortOrder: "Descending", StartIndex: start, Limit: PAGE, EnableUserData: "true" });
            var asOf = Date.now();
            return jfGet(src, "/Users/" + src.userId + "/Items?" + q, 120000).then(function (j) {
                var items = (j && j.Items) || [];
                total = j && j.TotalRecordCount || items.length;
                got += items.length; start += items.length;
                onItems(items, asOf);
                if (progress) progress();
                if (items.length && got < total && got < MAX_ITEMS) return page();
            });
        }
        return page();
    }
    function jfLoad(src, progress, out) {
        progress(T("Connecting to {name}…", { name: src.name }));
        var seen = [];
        // signed in with Quick Connect: no password to sign in again with, the key it gave is used (jfGet says so if the server no longer takes it)
        // (3.6) refused before that by our own mistake, not by the server: its key is tried once more, by itself
        if (src.qc && !src.pass && src.token && src.base && src.refused && !src.keyTried) save(src, { refused: false, error: "", keyTried: 1 });
        var keyOnly = src.qc && !src.pass && src.token && src.base && !src.refused;
        return (keyOnly ? Promise.resolve(src) : jfRelogin(src)).then(function () {
            return jfGet(src, "/Users/" + src.userId + "/Views");
        }).then(function (v) {
            var views = ((v && v.Items) || []).filter(function (x) { return x.CollectionType === "movies" || x.CollectionType === "tvshows" || x.CollectionType === "homevideos" || !x.CollectionType; });
            return views.reduce(function (p, view) {
                return p.then(function () {
                    var series = view.CollectionType === "tvshows";
                    var part = series ? out.series : out.movies, cat = catOf(src.id, view.Id, view.Name, series ? "series" : "movie");
                    part.cats.push(cat);
                    progress(series ? T("Loading series…") : T("Loading movies…"));
                    return jfItems(src, view.Id, series ? "Series" : "Movie", function (items, asOf) {
                        items.forEach(function (x) {
                            if (!x || !x.Id) return;
                            var base = { src: src.id, name: x.Name || "", year: x.ProductionYear || 0, poster: jfImg(src, x, "Primary", 500), backdrop: jfImg(src, x, "Backdrop", 1280) || undefined,
                                         cat: cat.id, rating: x.CommunityRating || 0, added: Math.floor((Date.parse(x.DateCreated || "") || 0) / 1000), plot: x.Overview || "", tmdb: tmdbOf(x.ProviderIds) };
                            if (series) { base.id = src.id + "|s" + x.Id; base.seriesId = x.Id; base.kind = "series"; }
                            else {
                                base.id = src.id + "|m" + x.Id; base.sid = x.Id; base.kind = "movie"; base.url = "media:" + src.id + ":jf:" + x.Id; base.dur = Math.round((x.RunTimeTicks || 0) / 1e7);
                                // the whole catalog: only what is half watched comes in; the rest only updates the titles
                                // APL TV already has, so a long server history does not push out the other sources'.
                                // Watched there: the tick comes from the movie itself (js/data.js watched)
                                var s = jfSeen(x, base.id, base.id, null, null, asOf);
                                // only when watched: kept with the saved catalog (js/data.js FIELDS), no room taken otherwise
                                if (s.done) base.srvDone = true;
                                if (!(s.pos && !s.done)) s.onlyKnown = true;
                                seen.push(s);
                            }
                            part.items.push(base);
                        });
                    }, function () { progress((series ? T("Loading series…") : T("Loading movies…")) + " " + part.items.length); });
                });
            }, Promise.resolve());
        }).then(function () {
            // a library with nothing in it (music…) is not shown
            out.movies.cats = out.movies.cats.filter(function (c) { return out.movies.items.some(function (m) { return m.cat === c.id; }); });
            out.series.cats = out.series.cats.filter(function (c) { return out.series.items.some(function (m) { return m.cat === c.id; }); });
            out.account = { server: src.serverName || "", kind: src.kind };
            // the movies you started or watched elsewhere (phone, web): Continue Watching and the ticks
            if (seen.length && TV.data.syncResumes) TV.data.syncResumes(seen);
            return out;
        });
    }
    /* Marked by hand (js/data.js markWatched): a movie, or episodes (one, a season, the whole series). The server
       hears it too (its PlayedItems), so every client shows the same: watched, or not watched and back to the
       start. One episode after the other, stopping at the first the server does not take (a whole series with
       the server down would otherwise wait 10 s per episode). Jellyfin and Emby here, Plex in plexPlayed. */
    function played(item, eps, on) {
        var src = item && src0(item.src);
        var ids = (eps && eps.length ? eps.map(function (e) { return e && e.id; }) : [item && item.sid]).filter(function (id) { return !!id; });
        if (src && src.type === "plex" && src.token && ids.length) return plexPlayed(src, ids, on);
        if (!src || src.type !== "jellyfin" || !src.token || !src.base || !src.userId) return Promise.resolve(false);
        var h = jfAuth(src, src.token);
        if (!ids.length) return Promise.resolve(false);
        return ids.reduce(function (p, id) {
            return p.then(function (ok) {
                if (!ok) return false;
                return TV.http(src.base + "/Users/" + src.userId + "/PlayedItems/" + encodeURIComponent(id), { method: on ? "POST" : "DELETE", headers: h, timeout: 10000 })
                    .then(function (r) { return r.status >= 200 && r.status < 300; }, function () { return false; });
            });
        }, Promise.resolve(true));
    }
    /* "S1 E2 · Its name": the same label as an episode played here (js/detail.js playEp) */
    function jfLabel(x) {
        var s = x.ParentIndexNumber !== undefined && x.ParentIndexNumber !== null ? x.ParentIndexNumber : 1;
        return T("S{s} E{e}", { s: s, e: x.IndexNumber || 0 }) + (x.Name ? " · " + x.Name : "");
    }
    /* Continue Watching from the server when Home or its tab opens, without waiting for the catalog (refreshed
       every 6 h): what is half watched (/Items/Resume), the episodes watched lately, and each series' next
       episode (/Shows/NextUp). At most once a minute per server; quietly nothing when it does not answer, and
       then not again for 10 minutes. */
    var FRESH_MS = 60000, FRESH_FAIL_MS = 600000, freshAt = {};
    function jfFresh(src) {
        if (!src.token || !src.base || !src.userId || Date.now() - (freshAt[src.id] || 0) < FRESH_MS) return Promise.resolve(false);
        var asOf = freshAt[src.id] = Date.now();
        function list(path, q) { q.EnableUserData = "true"; q.Limit = 50; return jfGet(src, path + "?" + qs(q), 20000).then(function (j) { return (j && j.Items) || []; }); }
        return Promise.all([
            list("/Users/" + src.userId + "/Items/Resume", { MediaTypes: "Video" }),
            list("/Users/" + src.userId + "/Items", { IncludeItemTypes: "Episode", Filters: "IsPlayed", SortBy: "DatePlayed", SortOrder: "Descending", Recursive: "true" }),
            list("/Shows/NextUp", { UserId: src.userId })
        ]).then(function (r) {
            var seen = [], last = {};
            r[0].concat(r[1]).forEach(function (x) {
                if (x.Type === "Movie") { var mid = src.id + "|m" + x.Id, m = jfSeen(x, mid, mid, null, null, asOf); if (m) seen.push(m); return; }
                if (x.Type !== "Episode" || !x.SeriesId) return;
                var sid = src.id + "|s" + x.SeriesId, label = jfLabel(x), e = jfSeen(x, sid + "|" + x.Id, sid, x.Id, label, asOf);
                if (!e) return;
                // watched there: only updates the episodes APL TV knows (their tick comes from the series page,
                // js/data.js watched), so a season marked watched there does not fill Recently Watched
                if (e.done) e.onlyKnown = true;
                seen.push(e);
                // when the series was last watched, for its next episode below; a mark by hand here is not a
                // viewing and brings no "Up Next"
                var mine = TV.data.resumeOf && TV.data.resumeOf(e.key);
                if (e.done) { if (!(mine && mine.manual) && e.at > (last[x.SeriesId] || 0)) last[x.SeriesId] = e.at; }
                else if (e.pos) seen.push({ key: sid, at: e.at, item: sid, ep: x.Id, pos: e.pos, dur: e.dur, epLabel: label, series: true });
            });
            // the next episode carries no date: the one of the episode finished before it (none known: left out,
            // so series watched long ago do not fill Continue Watching)
            r[2].forEach(function (x) {
                var u = x.UserData || {}, at = last[x.SeriesId];
                if (!at || x.Type !== "Episode" || u.Played || u.PlaybackPositionTicks > 0) return;
                var sid = src.id + "|s" + x.SeriesId;
                seen.push({ key: sid, at: at, item: sid, ep: x.Id, pos: 0, dur: 0, epLabel: jfLabel(x), series: true, upNext: true });
            });
            return seen.length && TV.data.syncResumes ? TV.data.syncResumes(seen) : false;
        }).catch(function () {
            // no answer (server off, refused): not asked again for 10 minutes, instead of at every Home
            freshAt[src.id] = Date.now() + FRESH_FAIL_MS - FRESH_MS;
            return false;
        });
    }
    /* Every Jellyfin and Emby source (Home), or only one (its tab) */
    function fresh(srcId) {
        return Promise.all(TV.data.sources().filter(function (s) { return (s.type === "jellyfin" || s.type === "plex") && !s.off && TV.data.forProfile(s) && (!srcId || s.id === srcId); }).map(function (s) { return s.type === "plex" ? plexFresh(s) : jfFresh(s); }));
    }
    function jfSeries(src, item) {
        var asOf = Date.now();
        return jfGet(src, "/Shows/" + encodeURIComponent(item.seriesId) + "/Episodes?" + qs({ UserId: src.userId, Fields: "Overview,ProviderIds", EnableImageTypes: "Primary", EnableUserData: "true" }), 60000).then(function (j) {
            var seasons = {}, seen = [];
            ((j && j.Items) || []).forEach(function (x) {
                var s = x.ParentIndexNumber !== undefined && x.ParentIndexNumber !== null ? x.ParentIndexNumber : 1;
                // the same key and label as an episode played here (js/detail.js playEp)
                var w = jfSeen(x, item.id + "|" + x.Id, item.id, x.Id, jfLabel(x), asOf);
                // watched there: its tick comes from the episode itself (js/data.js watched), not from the resume points,
                // so a long series watched elsewhere does not push the other sources' out; half watched ones come in
                if (!(w.pos && !w.done)) w.onlyKnown = true;
                seen.push(w);
                (seasons[s] = seasons[s] || []).push({ id: x.Id, season: s, episode: x.IndexNumber || 0, title: x.Name || "", url: "media:" + src.id + ":jf:" + x.Id,
                    image: jfImg(src, x, "Primary", 600), plot: x.Overview || "", dur: Math.round((x.RunTimeTicks || 0) / 1e7), srvDone: !!w.done });
            });
            // the episodes you started elsewhere, and the ones APL TV knows, before the page draws its ticks
            if (seen.length && TV.data.syncResumes) TV.data.syncResumes(seen);
            Object.keys(seasons).forEach(function (s) { seasons[s].sort(function (a, b) { return a.episode - b.episode; }); });
            return { seasons: seasons, info: { plot: item.plot || "", tmdb: item.tmdb || "" } };
        });
    }
    /* (#205) An item that is a .strm (a small file with an address in it): Emby refuses its static stream ("HTTP 400"), and
       Jellyfin's gives a web player "Format error" (3.1), so the address inside is played, as their own apps do. The server is
       asked what the item is made of before it plays (once per item, 4 s at most); no answer, or a file of the server: its
       stream, as before. An address of the server itself (127.0.0.1) is asked on the server's own name. Jellyfin: an address
       only the server can reach (a container's own name) fails here, and its static stream has a try then (strmFailed) */
    var strm = {};
    /* (3.4, report 438) Samsung: the server's stream has no name, so an .mkv there was never read before it plays (no track
       names, js/mkv.js) nor given again by the helper when Samsung's player receives it and doesn't start (js/player.js
       viaHelper). The server says what the file is in the same answer: its link is then "stream.mkv", the same bytes */
    var mkvs = {};
    function isMkv(ms) { return /(^|,)(mkv|matroska)(,|$)/i.test(String((ms && ms.Container) || "")) && !/\.strm$/i.test(String(ms.Path || "")); }
    function strmUrl(src, ms) {
        var p = String((ms && ms.Path) || "").trim(), host = (/^https?:\/\/(\[[^\]]+\]|[^\/:?#]+)/i.exec(src.base) || [])[1];
        if (!/^https?:\/\//i.test(p)) return "";
        return host ? p.replace(/^(https?:\/\/)(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\])(?=[:\/?#]|$)/i, function (all, a) { return a + host; }) : p;
    }
    function strmOf(src, id) {
        var k = src.id + "|" + id;
        if (strm[k] !== undefined) return Promise.resolve(strm[k]);
        return new Promise(function (resolve) {
            var t = setTimeout(function () { resolve(""); }, 4000);
            function end(u, sure) { clearTimeout(t); if (sure) strm[k] = u; if (u) TV.log((src.kind === "emby" ? "emby" : "jellyfin") + ": a .strm item, the address inside it is played"); resolve(u); }
            jfGet(src, "/Users/" + src.userId + "/Items?" + qs({ Ids: id, Fields: "MediaSources" }), 4000).then(function (j) {
                var x = (j && j.Items && j.Items[0]) || {}, ms = (x.MediaSources || [])[0], u = strmUrl(src, ms);
                if (!u && isMkv(ms)) mkvs[k] = 1;
                if (u || !ms || !/\.strm$/i.test(String(ms.Path || ""))) return end(u, !!x.Id);
                // the .strm file itself named, not what is in it: asked as for a playback
                return jfGet(src, "/Items/" + encodeURIComponent(id) + "/PlaybackInfo?" + qs({ UserId: src.userId }), 4000).then(function (p) { end(strmUrl(src, (p && p.MediaSources || [])[0]), true); });
            }).catch(function () { end("", false); });
        });
    }
    /* (3.1, #205) js/player.js: the address inside a .strm did not play (url: "media:..."). true: the server's own stream is
       the next one given for it, once. Not on Emby, which has none for these */
    function strmFailed(url) {
        var m = String(url || "").match(/^media:([^:]+):jf:(.+)$/), src = m && src0(m[1]), k = src && src.id + "|" + decodeURIComponent(m[2]);
        if (!src || src.kind === "emby" || !strm[k]) return false;
        strm[k] = "";
        TV.log("jellyfin: the address inside the .strm item did not play, the server's stream");
        return true;
    }
    function jfStream(src, id) {
        return (src.token ? Promise.resolve() : jfRelogin(src)).then(function () { return strmOf(src, id); }).then(function (u) {
            return u || src.base + "/Videos/" + encodeURIComponent(id) + "/stream" + (TV.TIZEN && mkvs[src.id + "|" + id] ? ".mkv" : "") + "?" + qs({ static: "true", MediaSourceId: id, api_key: src.token, ApiKey: src.kind === "jellyfin" ? src.token : "", DeviceId: deviceId() });
        });
    }
    /* Where you are, told to the server: started, every 10 s, stopped. Other clients then show the same
       resume point, and the server decides with its own resume settings when a video counts as watched.
       Jellyfin and Emby here, Plex in plexReport: any other address sends nothing. A server that does not answer changes
       nothing either (no message): playback goes on and the position stays in APL TV. */
    var REPORT = { start: "/Sessions/Playing", progress: "/Sessions/Playing/Progress", stop: "/Sessions/Playing/Stopped" };
    function report(url, event, pos, v) {
        var p = String(url || "").match(/^media:([^:]+):plex:/), ps = p && src0(p[1]);
        if (ps && REPORT[event]) return plexReport(ps, event, pos, v);
        var m = String(url || "").match(/^media:([^:]+):jf:(.+)$/), src = m && src0(m[1]);
        if (!src || !src.token || !src.base || !REPORT[event]) return Promise.resolve(false);
        var id = decodeURIComponent(m[2]), h = jfAuth(src, src.token);
        h["Content-Type"] = "application/json";
        // the file itself is played (static stream): DirectPlay, and its only version is the item
        var body = { ItemId: id, MediaSourceId: id, PlayMethod: "DirectPlay", CanSeek: true, PositionTicks: Math.max(0, Math.round((pos || 0) * 1e7)) };
        return TV.http(src.base + REPORT[event], { method: "POST", headers: h, body: JSON.stringify(body), timeout: 10000 })
            .then(function (r) { return r.status >= 200 && r.status < 300; }, function () { return false; });
    }

    /* ---------- Plex ---------- */
    function plexTv() { return (TV.PREVIEW || TV.DEV) && TV.load("plexTv", "") || "https://plex.tv"; }
    function plexQ(token, extra) {
        var o = { "X-Plex-Product": "APL TV", "X-Plex-Version": TV.VERSION, "X-Plex-Client-Identifier": deviceId(), "X-Plex-Platform": platform(), "X-Plex-Device-Name": "APL TV" };
        if (token) o["X-Plex-Token"] = token;
        Object.keys(extra || {}).forEach(function (k) { o[k] = extra[k]; });
        return qs(o);
    }
    var JSONH = { "Accept": "application/json" };
    /* A code to type on plex.tv/link: { id, code } */
    function plexPin() {
        return TV.http(plexTv() + "/api/v2/pins?" + plexQ(null, { strong: "false" }), { method: "POST", headers: JSONH, timeout: 15000 }).then(function (r) {
            if (r.status < 200 || r.status >= 300) throw new Error(T("Plex does not answer right now ({e}).", { e: "HTTP " + r.status }));
            var j = JSON.parse(r.text);
            return { id: j.id, code: j.code };
        });
    }
    /* The account's key once the code was typed, or "" */
    function plexCheck(pin) {
        return getJSON(plexTv() + "/api/v2/pins/" + pin.id + "?" + plexQ(null, { code: pin.code }), JSONH, 10000).then(function (j) { return (j && j.authToken) || ""; });
    }
    /* The Plex servers of the account, each with the addresses to try (on your network first) */
    function plexServers(token) {
        return getJSON(plexTv() + "/api/v2/resources?" + plexQ(token, { includeHttps: 1, includeRelay: 1 }), JSONH, 20000).then(function (list) {
            return (list || []).filter(function (r) { return /server/.test(r.provides || ""); }).map(function (r) {
                var uris = [], cs = r.connections || [];
                function add(u) { if (u && uris.indexOf(u) < 0) uris.push(u); }
                cs.filter(function (c) { return c.local && !c.relay; }).forEach(function (c) { if (c.address && c.port) add("http://" + c.address + ":" + c.port); add(c.uri); });
                cs.filter(function (c) { return !c.local && !c.relay; }).forEach(function (c) { add(c.uri); });
                cs.filter(function (c) { return c.relay; }).forEach(function (c) { add(c.uri); });
                return { name: r.name || "Plex", id: r.clientIdentifier || "", token: r.accessToken || token, uris: uris, owned: !!r.owned };
            });
        });
    }
    /* The first address of the server that answers (4 s each), kept for next time. None: the server's
       addresses are asked again from plex.tv (its address on your network may have changed). */
    function plexBase(src, again) {
        var list = (src.base ? [src.base] : []).concat((src.uris || []).filter(function (u) { return u !== src.base; })), i = 0;
        return new Promise(function (resolve, reject) {
            (function next() {
                if (i >= list.length) {
                    if (!again && src.plexToken) {
                        plexServers(src.plexToken).then(function (l) {
                            var me = l.filter(function (s) { return s.id === src.serverId; })[0];
                            if (!me) throw new Error("gone");
                            save(src, { uris: me.uris, token: me.token, base: "" });
                            return plexBase(src, true);
                        }).then(resolve, function () { reject(new Error(T("The Plex server does not answer. Is it on?"))); });
                        return;
                    }
                    reject(new Error(T("The Plex server does not answer. Is it on?"))); return;
                }
                var u = list[i++];
                TV.http(u + "/identity?" + plexQ(src.token), { headers: JSONH, timeout: 4000 }).then(function (r) {
                    if (r.status === 200) { if (src.base !== u) save(src, { base: u }); resolve(u); } else next();
                }, next);
            })();
        });
    }
    function plexGet(src, path, timeout) {
        return getJSON(src.base + path + (path.indexOf("?") >= 0 ? "&" : "?") + plexQ(src.token), JSONH, timeout).catch(function (e) {
            if (e.auth) throw new Error(T("Plex refused the access. Link the screen again."));
            return plexBase(src).then(function () { return getJSON(src.base + path + (path.indexOf("?") >= 0 ? "&" : "?") + plexQ(src.token), JSONH, timeout); });
        });
    }
    function plexImg(src, path, w, h) {
        if (!path) return "";
        return src.base + "/photo/:/transcode?" + qs({ width: w, height: h, minSize: 1, upscale: 1, url: path, "X-Plex-Token": src.token });
    }
    function plexTmdb(x) { var g = (x.Guid || []).map(function (o) { return o.id || ""; }).filter(function (id) { return /^tmdb:\/\//.test(id); })[0]; return g ? g.replace("tmdb://", "") : ""; }
    function plexPart(x) { var m = (x.Media || [])[0], p = m && (m.Part || [])[0]; return p && p.key ? p.key : ""; }
    /* (2.1.1) Where the server says you are (its viewOffset, viewCount, lastViewedAt), for js/data.js syncResumes, as
       jfSeen: half watched (viewOffset, even on a title watched before), watched, started then marked unwatched there
       (a date left), or never played there */
    function plexSeen(x, key, itemId, epId, epLabel, asOf) {
        var at = (x.lastViewedAt || 0) * 1000, pos = Math.round((x.viewOffset || 0) / 1000), dur = Math.round((x.duration || 0) / 1000);
        var e = { key: key, at: at, item: itemId, ep: epId || null, asOf: asOf || 0 };
        if (pos > 0) { e.pos = pos; e.dur = dur; if (epLabel) e.epLabel = epLabel; }
        else if (x.viewCount > 0) { e.pos = dur || 1; e.dur = dur || 1; e.done = true; }
        else if (at) e.gone = true;
        else e.none = true;
        return e;
    }
    function plexLabel(x) {
        return T("S{s} E{e}", { s: x.parentIndex !== undefined ? x.parentIndex : 1, e: x.index || 0 }) + (x.title ? " · " + x.title : "");
    }
    function plexLoad(src, progress, out) {
        progress(T("Connecting to {name}…", { name: src.name }));
        var seen = [], colls = [];
        return plexBase(src).then(function () { return plexGet(src, "/library/sections"); }).then(function (j) {
            var dirs = ((j && j.MediaContainer && j.MediaContainer.Directory) || []).filter(function (d) { return d.type === "movie" || d.type === "show"; });
            return dirs.reduce(function (p, d) {
                return p.then(function () {
                    var series = d.type === "show", part = series ? out.series : out.movies, cat = catOf(src.id, "p" + d.key, d.title, series ? "series" : "movie");
                    part.cats.push(cat);
                    progress(series ? T("Loading series…") : T("Loading movies…"));
                    var start = 0;
                    function page() {
                        var asOf = Date.now();
                        return plexGet(src, "/library/sections/" + encodeURIComponent(d.key) + "/all?" + qs({ type: series ? 2 : 1, includeGuids: 1, sort: "addedAt:desc", "X-Plex-Container-Start": start, "X-Plex-Container-Size": PAGE }), 120000).then(function (r) {
                            var mc = (r && r.MediaContainer) || {}, items = mc.Metadata || [], total = mc.totalSize || mc.size || items.length;
                            items.forEach(function (x) {
                                if (!x || !x.ratingKey) return;
                                var it = { src: src.id, name: x.title || "", year: x.year || 0, poster: plexImg(src, x.thumb, 400, 600), backdrop: plexImg(src, x.art, 1280, 720) || undefined, cat: cat.id,
                                           rating: x.audienceRating || x.rating || 0, added: x.addedAt || 0, plot: x.summary || "", tmdb: plexTmdb(x) };
                                if (series) { it.id = src.id + "|s" + x.ratingKey; it.seriesId = x.ratingKey; it.kind = "series"; }
                                else {
                                    var pk = plexPart(x); if (!pk) return; it.id = src.id + "|m" + x.ratingKey; it.sid = x.ratingKey; it.kind = "movie"; it.url = "media:" + src.id + ":plex:" + encodeURIComponent(pk); it.dur = Math.round((x.duration || 0) / 1000);
                                    // (2.1.1) as Jellyfin's: what is half watched comes in, the rest only updates what APL TV has
                                    var w = plexSeen(x, it.id, it.id, null, null, asOf);
                                    if (w.done) it.srvDone = true;
                                    if (!(w.pos && !w.done)) w.onlyKnown = true;
                                    seen.push(w);
                                }
                                part.items.push(it);
                            });
                            start += items.length;
                            progress((series ? T("Loading series…") : T("Loading movies…")) + " " + part.items.length);
                            if (items.length && start < total && part.items.length < MAX_ITEMS) return page();
                        });
                    }
                    return page().then(function () { return plexCollections(src, d.key, colls); });
                });
            }, Promise.resolve());
        }).then(function () {
            // (Reddit, kyle1up) the server's collections, shown with yours on Home (js/home.js serverCollections)
            TV.save("plexColl:" + src.id, colls);
            out.account = { server: src.name, kind: "plex" };
            if (seen.length && TV.data.syncResumes) TV.data.syncResumes(seen);
            return out;
        });
    }
    /* (Reddit, kyle1up) A library's collections (Plex's own and the ones you made there): their name and their titles,
       by the ids plexLoad gives them. A collection that does not answer is left out, the library still loads */
    var MAX_COLLS = 60;
    function plexCollections(src, key, colls) {
        return plexGet(src, "/library/sections/" + encodeURIComponent(key) + "/collections", 30000).then(function (r) {
            var list = ((r && r.MediaContainer && r.MediaContainer.Metadata) || []).filter(function (c) { return c && c.ratingKey; });
            return list.slice(0, Math.max(0, MAX_COLLS - colls.length)).reduce(function (p, c) {
                return p.then(function () {
                    return plexGet(src, "/library/collections/" + encodeURIComponent(c.ratingKey) + "/children", 30000).then(function (k) {
                        var picks = [];
                        ((k && k.MediaContainer && k.MediaContainer.Metadata) || []).forEach(function (x) {
                            if (!x || !x.ratingKey) return;
                            if (x.type === "show") picks.push({ id: src.id + "|s" + x.ratingKey, kind: "series" });
                            else if (x.type === "movie") picks.push({ id: src.id + "|m" + x.ratingKey, kind: "movies" });
                        });
                        if (picks.length) colls.push({ rk: String(c.ratingKey), name: c.title || "", picks: picks.slice(0, 500) });
                    }).catch(function () {});
                });
            }, Promise.resolve());
        }).catch(function () {});
    }
    function plexSeries(src, item) {
        var asOf = Date.now();
        return plexGet(src, "/library/metadata/" + encodeURIComponent(item.seriesId) + "/allLeaves", 60000).then(function (j) {
            var seasons = {}, seen = [];
            ((j && j.MediaContainer && j.MediaContainer.Metadata) || []).forEach(function (x) {
                var pk = plexPart(x);
                if (!pk) return;
                var s = x.parentIndex !== undefined ? x.parentIndex : 1;
                // (2.1.1) as jfSeries: the episodes started elsewhere come in, the watched ones get their tick
                var w = plexSeen(x, item.id + "|" + x.ratingKey, item.id, x.ratingKey, plexLabel(x), asOf);
                if (!(w.pos && !w.done)) w.onlyKnown = true;
                seen.push(w);
                (seasons[s] = seasons[s] || []).push({ id: x.ratingKey, season: s, episode: x.index || 0, title: x.title || "", url: "media:" + src.id + ":plex:" + encodeURIComponent(pk),
                    image: plexImg(src, x.thumb, 640, 360), plot: x.summary || "", dur: Math.round((x.duration || 0) / 1000), srvDone: !!w.done });
            });
            if (seen.length && TV.data.syncResumes) TV.data.syncResumes(seen);
            Object.keys(seasons).forEach(function (s) { seasons[s].sort(function (a, b) { return a.episode - b.episode; }); });
            return { seasons: seasons, info: { plot: item.plot || "", tmdb: item.tmdb || "" } };
        });
    }

    function plexMovie(src, item) {
        if (!src.token || !item.sid) return Promise.resolve(false);
        var asOf = Date.now();
        return (src.base ? Promise.resolve() : plexBase(src)).then(function () {
            return getJSON(src.base + "/library/metadata/" + encodeURIComponent(item.sid) + "?" + plexQ(src.token), JSONH, 4000);
        }).then(function (j) {
            var x = j && j.MediaContainer && (j.MediaContainer.Metadata || [])[0];
            if (!x || String(x.ratingKey) !== String(item.sid) || !TV.data.syncResumes) return false;
            var w = plexSeen(x, item.id, item.id, null, null, asOf);
            item.srvDone = !!w.done;
            if (!(w.pos && !w.done)) w.onlyKnown = true;
            return TV.data.syncResumes([w]);
        }).catch(function () { return false; });
    }
    /* (2.1.1) Continue Watching from Plex when Home opens (its On Deck: what is half watched, and each series' next
       episode), at most once a minute; quietly nothing when the server does not answer, then not for 10 minutes */
    function plexFresh(src) {
        if (!src.token || Date.now() - (freshAt[src.id] || 0) < FRESH_MS) return Promise.resolve(false);
        var asOf = freshAt[src.id] = Date.now();
        return (src.base ? Promise.resolve() : plexBase(src)).then(function () {
            return getJSON(src.base + "/library/onDeck?" + plexQ(src.token, { "X-Plex-Container-Start": 0, "X-Plex-Container-Size": 50 }), JSONH, 20000);
        }).then(function (j) {
            var seen = [];
            ((j && j.MediaContainer && j.MediaContainer.Metadata) || []).forEach(function (x) {
                if (x.type === "movie") { var mid = src.id + "|m" + x.ratingKey, m = plexSeen(x, mid, mid, null, null, asOf); if (m.pos) seen.push(m); return; }
                if (x.type !== "episode" || !x.grandparentRatingKey) return;
                var sid = src.id + "|s" + x.grandparentRatingKey, label = plexLabel(x), e = plexSeen(x, sid + "|" + x.ratingKey, sid, x.ratingKey, label, asOf);
                if (e.pos) { seen.push(e); seen.push({ key: sid, at: e.at, item: sid, ep: x.ratingKey, pos: e.pos, dur: e.dur, epLabel: label, series: true }); return; }
                // the next one: On Deck gives the date the series was last watched on it (none: left out)
                var at = (x.lastViewedAt || x.grandparentLastViewedAt || 0) * 1000;
                if (at && !(x.viewCount > 0)) seen.push({ key: sid, at: at, item: sid, ep: x.ratingKey, pos: 0, dur: 0, epLabel: label, series: true, upNext: true });
            });
            return seen.length && TV.data.syncResumes ? TV.data.syncResumes(seen) : false;
        }).catch(function () { freshAt[src.id] = Date.now() + FRESH_FAIL_MS - FRESH_MS; return false; });
    }
    /* (2.1.1) Where you are, told to the Plex server (its timeline): started and every 10 s "playing", then "stopped".
       Plex then shows the same resume point in its own apps, and counts the video as watched with its own settings.
       Its id (ratingKey) is the episode's or the movie's, from the video playing (js/osd.js tell). */
    function plexReport(src, event, pos, v) {
        var rk = v && (v.ep ? v.ep.id : v.item && v.item.sid);
        if (!rk || !src.token) return Promise.resolve(false);
        var dur = Math.round(((v.ep ? v.ep.dur : v.item.dur) || TV.player.duration() || 0) * 1000);
        return (src.base ? Promise.resolve() : plexBase(src)).then(function () {
            var q = { ratingKey: rk, key: "/library/metadata/" + rk, state: event === "stop" ? "stopped" : "playing", time: Math.max(0, Math.round((pos || 0) * 1000)), duration: dur };
            return TV.http(src.base + "/:/timeline?" + plexQ(src.token, q), { headers: JSONH, timeout: 10000 });
        }).then(function (r) { return r.status >= 200 && r.status < 300; }, function () { return false; });
    }
    /* (2.1.1) Marked by hand: the Plex server hears it too (scrobble, unscrobble), one after the other as Jellyfin's */
    function plexPlayed(src, ids, on) {
        return (src.base ? Promise.resolve() : plexBase(src)).then(function () {
            return ids.reduce(function (p, id) {
                return p.then(function (ok) {
                    if (!ok) return false;
                    return TV.http(src.base + "/:/" + (on ? "scrobble" : "unscrobble") + "?" + plexQ(src.token, { identifier: "com.plexapp.plugins.library", key: id }), { headers: JSONH, timeout: 10000 })
                        .then(function (r) { return r.status >= 200 && r.status < 300; }, function () { return false; });
                });
            }, Promise.resolve(true));
        }, function () { return false; });
    }

    /* ---------- (2.3) your own file's intro, recap, credits and chapters, as your server knows them ----------
       For the player's Skip Intro and Skip Credits button (js/osd.js, the one IntroDB fills) and its Chapters list.
       Jellyfin 10.10 and later: its media segments (its own, or the Intro Skipper plugin's); an older Jellyfin with that
       plugin: the plugin's own answer. Emby: its chapters marked as an intro or credits. Plex: its markers (includeMarkers)
       and chapters. -> { segs: { intro, recap, credits: { start, end } (s) } or null, chapters: [{ name, at (s) }] } or
       null; 6 s a question at most, never an error. */
    function secs(t) { return Math.round((+t || 0) / 1e5) / 100; }             // the server's ticks: 10,000,000 a second
    function segOf(a, b) { return b > a + 1 ? { start: Math.max(0, a), end: b } : null; }
    function marks(out) {
        var any = Object.keys(out.segs).length;
        out.segs = any ? out.segs : null;
        out.chapters.sort(function (a, b) { return a.at - b.at; });
        return any || out.chapters.length ? out : null;
    }
    function jfMarkers(src, id) {
        if (!src.base || !src.userId) return Promise.resolve(null);
        var out = { segs: {}, chapters: [] }, h = jfAuth(src, src.token);
        function get(path) { return getJSON(src.base + path + (path.indexOf("?") >= 0 ? "&" : "?") + "api_key=" + encodeURIComponent(src.token), h, 6000); }
        function put(k, g) { if (g && !out.segs[k]) out.segs[k] = g; }
        return get("/Users/" + src.userId + "/Items?" + qs({ Ids: id, Fields: "Chapters" })).then(function (j) {
            var x = j && j.Items && j.Items[0], dur = x ? Math.round((x.RunTimeTicks || 0) / 1e7) : 0, iS = -1, iE = -1, cS = -1;
            ((x && x.Chapters) || []).forEach(function (c) {
                var at = secs(c.StartPositionTicks), mt = String(c.MarkerType || "");
                // Emby's intro and credits detection: chapters of their own kind
                if (mt === "IntroStart") iS = at; else if (mt === "IntroEnd") iE = at; else if (mt === "CreditsStart") cS = at;
                else out.chapters.push({ name: String(c.Name || ""), at: at });
            });
            if (iE > 0) put("intro", segOf(Math.max(0, iS), iE));
            if (cS > 0 && dur > cS) put("credits", segOf(cS, dur));
            if (src.kind !== "jellyfin") return;
            return get("/MediaSegments/" + encodeURIComponent(id)).then(function (j2) {
                ((j2 && j2.Items) || []).forEach(function (s) {
                    var k = { Intro: "intro", Recap: "recap", Outro: "credits" }[s.Type];
                    if (k) put(k, segOf(secs(s.StartTicks), secs(s.EndTicks)));
                });
            }, function () {
                // no media segments (a Jellyfin before 10.10): the Intro Skipper plugin's own answer, when it is there
                return get("/Episode/" + encodeURIComponent(id) + "/IntroSkipperSegments").then(function (j3) {
                    [["Introduction", "intro"], ["Recap", "recap"], ["Credits", "credits"]].forEach(function (p) {
                        var s = j3 && j3[p[0]];
                        if (s && s.Valid !== false) put(p[1], segOf(+(s.IntroStart || s.Start || 0), +(s.IntroEnd || s.End || 0)));
                    });
                }, function () {});
            });
        }).then(function () { return marks(out); });
    }
    function plexMarkers(src, v) {
        var rk = v.ep ? v.ep.id : v.item && v.item.sid;
        if (!rk) return Promise.resolve(null);
        return (src.base ? Promise.resolve() : plexBase(src)).then(function () {
            return getJSON(src.base + "/library/metadata/" + encodeURIComponent(rk) + "?" + plexQ(src.token, { includeMarkers: 1, includeChapters: 1 }), JSONH, 6000);
        }).then(function (j) {
            var x = j && j.MediaContainer && (j.MediaContainer.Metadata || [])[0], out = { segs: {}, chapters: [] };
            if (!x) return null;
            (x.Marker || []).forEach(function (mk) {
                var k = mk.type === "intro" ? "intro" : mk.type === "credits" ? "credits" : "";
                var g = k && segOf((+mk.startTimeOffset || 0) / 1000, (+mk.endTimeOffset || 0) / 1000);
                if (g && !out.segs[k]) out.segs[k] = g;                  // the first of each: the end credits begin there
            });
            (x.Chapter || []).forEach(function (c) { out.chapters.push({ name: String(c.tag || ""), at: (+c.startTimeOffset || 0) / 1000 }); });
            return marks(out);
        });
    }
    function markers(v) {
        var m = String((v && v.url) || "").match(/^media:([^:]+):(jf|plex):(.+)$/), src = m && src0(m[1]);
        if (!src || !src.token) return Promise.resolve(null);
        return (m[2] === "plex" ? plexMarkers(src, v) : jfMarkers(src, decodeURIComponent(m[3]))).catch(function (e) { TV.log("markers: " + e.message); return null; });
    }

    /* ---------- (2.6) the text subtitles of what plays, whole, from your server (js/findline.js) ----------
       Jellyfin and Emby give any text track of the file as SRT; Plex only the ones in files of their own beside the
       video. -> { subs: [{ id, lang, name, forced, url }], pics: how many are pictures } or null */
    function textSubs(v) {
        var dl = TV.downloads && TV.downloads.localSubs ? TV.downloads.localSubs(v) : null;       // (2.5) the ones downloaded beside the file
        if (dl) return dl;
        if (/^media:[^:]+:fd:/.test(String(v && v.url || ""))) return TV.folders.textSubs(v);          // (3.1) js/folders.js: beside the file
        var m = String((v && v.url) || "").match(/^media:([^:]+):(jf|plex):(.+)$/), src = m && src0(m[1]), out = { subs: [], pics: 0 };
        if (!src || !src.token || !src.base) return Promise.resolve(null);
        var TEXT = /^(subrip|srt|ass|ssa|webvtt|vtt|mov_text|text|tx3g|smi)$/i;
        if (m[2] === "jf") {
            var id = decodeURIComponent(m[3]), key = "api_key=" + encodeURIComponent(src.token);
            return getJSON(src.base + "/Users/" + src.userId + "/Items?" + qs({ Ids: id, Fields: "MediaStreams,MediaSources" }) + "&" + key, jfAuth(src, src.token), 8000).then(function (j) {
                var x = (j && j.Items && j.Items[0]) || {}, ms = (x.MediaSources || [])[0] || {};
                (ms.MediaStreams || x.MediaStreams || []).forEach(function (s) {
                    if (s.Type !== "Subtitle") return;
                    if (!s.IsTextSubtitleStream && !TEXT.test(s.Codec || "")) { out.pics++; return; }
                    out.subs.push({ id: s.Index, lang: s.Language || "", name: s.Title || s.DisplayTitle || "", forced: !!s.IsForced,
                                    url: src.base + "/Videos/" + encodeURIComponent(id) + "/" + encodeURIComponent(ms.Id || id) + "/Subtitles/" + s.Index + "/Stream.srt?" + key });
                });
                return out;
            });
        }
        var rk = v.ep ? v.ep.id : v.item && v.item.sid;
        if (!rk) return Promise.resolve(null);
        return getJSON(src.base + "/library/metadata/" + encodeURIComponent(rk) + "?" + plexQ(src.token), JSONH, 8000).then(function (j) {
            var x = j && j.MediaContainer && (j.MediaContainer.Metadata || [])[0], md = x && (x.Media || [])[0], pt = md && (md.Part || [])[0];
            ((pt && pt.Stream) || []).forEach(function (s) {
                if (+s.streamType !== 3) return;
                if (!TEXT.test(s.codec || "")) { out.pics++; return; }
                if (s.key) out.subs.push({ id: s.id, lang: s.languageCode || "", name: s.title || s.displayTitle || "", forced: !!s.forced, url: src.base + s.key + "?" + plexQ(src.token) });
            });
            return out;
        });
    }

    /* ---------- (2.5) pictures while you move in a title (js/scrubthumbs.js) ----------
       Your own server makes small pictures of the film for its players' bar; APL TV asks for the one of the moment you move to.
       Jellyfin 10.9 and later: Trickplay, sheets of tiles (/Videos/{id}/Trickplay/{width}/{n}.jpg, the item says how many tiles
       and how often). Emby: the .bif file (/Videos/{id}/index.bif?Width=320), read by pieces (Range) so that only the pictures
       asked for come. Plex: its preview thumbnails (/library/parts/{part}/indexes/sd/{ms}), one picture each.
       scrub(v) -> a promise of { step, span, desc(sec) } or null (none there, or the server did not answer: 6 s at most).
       desc gives { key, url or fetch(cb), whole, x, y, w, h }: the picture, and for a sheet the tile in it (js/scrubthumbs.js).
       Nothing is kept: the pictures live in the page's memory until the title closes. */
    function jfTrick(src, id) {
        if (!src.base || !src.userId || !src.token) return Promise.resolve(null);
        return getJSON(src.base + "/Users/" + encodeURIComponent(src.userId) + "/Items/" + encodeURIComponent(id) + "?api_key=" + encodeURIComponent(src.token), jfAuth(src, src.token), 6000).then(function (x) {
            var t = x && x.Trickplay, ms = t && (t[id] || t[Object.keys(t)[0]]);
            if (!ms) return null;
            var ws = Object.keys(ms).map(Number).filter(function (n) { return n > 0; }).sort(function (a, b) { return a - b; }), w = 0, i;
            // the smallest one that is not smaller than what is drawn (the bar's picture is about 300 wide), else the biggest
            for (i = 0; i < ws.length; i++) if (ws[i] >= (TV.SMALL ? 160 : 288)) { w = ws[i]; break; }
            w = w || ws[ws.length - 1];
            var f = ms[w];
            if (!f || !(f.TileWidth > 0) || !(f.TileHeight > 0) || !(f.Width > 0) || !(f.Height > 0) || !(f.Interval > 0) || !(f.ThumbnailCount > 0)) return null;
            var per = f.TileWidth * f.TileHeight, step = f.Interval / 1000;
            return { kind: "jellyfin", step: step, span: per * step, desc: function (sec) {
                var n = Math.max(0, Math.min(f.ThumbnailCount - 1, Math.floor(sec / step))), sheet = Math.floor(n / per), k = n % per;
                return { key: "jf" + sheet, url: src.base + "/Videos/" + encodeURIComponent(id) + "/Trickplay/" + w + "/" + sheet + ".jpg?" + qs({ MediaSourceId: id, api_key: src.token }),
                         x: (k % f.TileWidth) * f.Width, y: Math.floor(k / f.TileWidth) * f.Height, w: f.Width, h: f.Height };
            } };
        });
    }
    function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 16777216; }
    function embyTrick(src, id) {
        if (!src.base || !src.token) return Promise.resolve(null);
        var url = src.base + "/Videos/" + encodeURIComponent(id) + "/index.bif?" + qs({ Width: 320, api_key: src.token }), h = jfAuth(src, src.token), whole = null;
        function get(range) {
            var hh = { "Authorization": h.Authorization, "X-Emby-Authorization": h["X-Emby-Authorization"], "X-Emby-Token": src.token };
            if (range) hh.Range = "bytes=" + range;
            return TV.http(url, { type: "arraybuffer", headers: hh, timeout: 8000 });
        }
        // the first 64 KB hold the header and the table (8 bytes a picture): up to 8,000 pictures
        return get("0-65535").then(function (r) {
            if ((r.status !== 200 && r.status !== 206) || !r.body) return null;
            var b = new Uint8Array(r.body);
            if (r.status === 200) whole = b;                       // the server gave everything: the pictures are cut from it
            if (b.length < 72 || b[0] !== 0x89 || b[1] !== 0x42 || b[2] !== 0x49 || b[3] !== 0x46) return null;
            var n = u32(b, 12), mult = u32(b, 16) || 1000;
            if (n < 2 || b.length < 64 + 8 * (n + 1)) return null;
            var offs = [], i;
            for (i = 0; i <= n; i++) offs.push(u32(b, 68 + i * 8));
            return { kind: "emby", step: mult / 1000, span: mult / 1000 * 4, desc: function (sec) {
                var k = Math.max(0, Math.min(n - 1, Math.floor(sec * 1000 / mult))), a = offs[k], z = offs[k + 1];
                return { key: "em" + k, whole: true, fetch: function (cb) {
                    if (!(z > a)) { cb(null); return; }
                    function done(bytes) { var u = null; try { u = bytes && bytes.length > 100 ? URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" })) : null; } catch (e) {} cb(u); }
                    if (whole) { done(whole.subarray(a, z)); return; }
                    get(a + "-" + (z - 1)).then(function (q) { done(q.status === 206 && q.body ? new Uint8Array(q.body) : null); }, function () { cb(null); });
                } };
            } };
        });
    }
    function plexTrick(src, v) {
        var m = String(v.url).match(/^media:[^:]+:plex:(.+)$/), part = m && decodeURIComponent(m[1]), id = part && part.match(/\/library\/parts\/(\d+)\//);
        if (!id) return Promise.resolve(null);
        return (src.base ? Promise.resolve() : plexBase(src)).then(function () {
            return { kind: "plex", step: 5, span: 20, desc: function (sec) {
                var off = Math.max(0, Math.round(sec / 5) * 5);
                return { key: "px" + off, whole: true, url: src.base + "/library/parts/" + id[1] + "/indexes/sd/" + off * 1000 + "?" + plexQ(src.token) };
            } };
        });
    }
    function scrub(v) {
        var m = String((v && v.url) || "").match(/^media:([^:]+):(jf|plex):(.+)$/), src = m && src0(m[1]);
        if (!src || !src.token) return Promise.resolve(null);
        var p = m[2] === "plex" ? plexTrick(src, v) : src.kind === "emby" ? embyTrick(src, decodeURIComponent(m[3])) : jfTrick(src, decodeURIComponent(m[3]));
        return p.catch(function (e) { TV.log("scrub pictures: " + e.message); return null; });
    }

    /* ---------- for js/data.js and js/player.js ---------- */
    function load(src, progress, base) {
        base.type = src.type;
        return src.type === "plex" ? plexLoad(src, progress, base) : jfLoad(src, progress, base);
    }
    function seriesInfo(src, item) { return src.type === "plex" ? plexSeries(src, item) : jfSeries(src, item); }
    function resolve(url) {
        // (2.5) js/downloads.js: a title downloaded on this phone or computer plays from its file, with or without a network
        var lf = TV.downloads && TV.downloads.local ? TV.downloads.local(url) : null;
        return lf ? lf.then(function (f) { return f || remote(url); }) : remote(url);
    }
    function remote(url) {
        if (/^media:[^:]+:db:/.test(url)) return TV.debrid.resolve(url);          // (3.0) js/debrid.js: a file of My Cloud
        if (/^media:[^:]+:fd:/.test(url)) return TV.folders.resolve(url);         // (3.1) js/folders.js: a file of this device
        var m = String(url).match(/^media:([^:]+):(jf|plex):(.+)$/);
        if (!m) return Promise.reject(new Error("bad media address"));
        var src = src0(m[1]);
        if (!src) return Promise.reject(new Error(T("This playlist is no longer there.")));
        if (m[2] === "jf") return jfStream(src, decodeURIComponent(m[3]));
        var part = decodeURIComponent(m[3]);
        return (src.base ? Promise.resolve(src.base) : plexBase(src)).then(function (b) { return b + part + (part.indexOf("?") >= 0 ? "&" : "?") + plexQ(src.token); });
    }
    /* The movie's page: its plot, length and TMDB id from the server (already in the catalog), once its watched
       state is fresh (Jellyfin and Emby: one small request) */
    function info(item) {
        var src = src0(item.src), d = { info: { plot: item.plot || "", tmdb_id: item.tmdb || "", duration_secs: item.dur || 0, backdrop_path: item.backdrop ? [item.backdrop] : [] } };
        return (src && src.type === "jellyfin" ? jfMovie(src, item) : src && src.type === "plex" ? plexMovie(src, item) : Promise.resolve(false)).then(function () { return d; });
    }

    /* (2.6) js/thememusic.js: the address of the music this server keeps for a series ("" when it has none) */
    function themeOf(item) {
        var src = item && src0(item.src);
        if (!src || !src.token || !item.seriesId) return Promise.resolve("");
        var id = encodeURIComponent(item.seriesId);
        if (src.type === "plex") return (src.base ? Promise.resolve() : plexBase(src)).then(function () {
            return getJSON(src.base + "/library/metadata/" + id + "?" + plexQ(src.token), JSONH, 6000);
        }).then(function (j) {
            var x = j && j.MediaContainer && (j.MediaContainer.Metadata || [])[0];
            return x && /^\/library\//.test(x.theme || "") ? src.base + x.theme + "?" + qs({ "X-Plex-Token": src.token }) : "";
        });
        return jfGet(src, "/Items/" + id + "/ThemeSongs?" + qs({ UserId: src.userId, InheritFromParent: "true" }), 6000).then(function (j) {
            var x = j && (j.Items || [])[0];
            return x && x.Id ? src.base + "/Audio/" + encodeURIComponent(x.Id) + "/stream?" + qs({ "static": "true", api_key: src.token }) : "";
        });
    }
    TV.media = { strmFailed: strmFailed, themeOf: themeOf, quickConnect: quickConnect, load: load, seriesInfo: seriesInfo, resolve: resolve, info: info, normServer: normServer, report: report, fresh: fresh, played: played, markers: markers, textSubs: textSubs, scrub: scrub,
                 plex: { pin: plexPin, check: plexCheck, servers: plexServers },
                 // (2.5) what js/downloads.js needs of the above (phones and computers only; a TV never calls it)
                 x: { src0: src0, getJSON: getJSON, jfGet: jfGet, jfAuth: jfAuth, jfRelogin: jfRelogin, plexGet: plexGet, plexQ: plexQ, plexBase: plexBase, qs: qs, deviceId: deviceId } };
})(window);

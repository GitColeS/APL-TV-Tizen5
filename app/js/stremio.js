/* ============================================================
   stremio.js: Stremio's addons as a source, like a media server.
   - Without any account (2.0): APL TV keeps the list of addons itself
     (Cinemeta and OpenSubtitles to start with, then the ones you add from
     Stremio's catalog or paste from your phone). Nothing else to install.
   - Or your Stremio account, linked with a code shown on the screen, typed
     on link.stremio.com (no password typed on the TV): its addons.
   - (2.2, #106) The catalogs of your addons (Cinemeta's Popular, New and
     Featured, a catalog addon's lists) fill Movies and Series (Genres >
     Provider's Categories), their first 100 to 200 titles each; Settings >
     the source > Catalogs in Movies and Series turns them off. Beyond them, a title shows where APL TV already
     has it, and the ones of TMDB's lists your playlist misses show when your
     addons play them (js/data.js findTitles).
   - The streams your addons find for a title are its versions (quality,
     languages, size): Play takes the best one in your language, Versions on
     its page lets you choose another (the same kind is taken again by itself
     for the next episode). Direct
     links (http, debrid services) play straight away; torrents only through a
     Stremio streaming server on your network (Stremio's app on a computer),
     set in the source's settings.
   Addresses are "stremio:<source>:<movie|series>:<id>" in the catalog; the
   streams are asked just before playing.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, S = TV.smart, T = TV.t;
    // a test server instead of Stremio's, only while developing (like plexTv in js/media.js)
    var TEST = (TV.PREVIEW || TV.DEV) && TV.load("stremioTest", "") || "";
    var API = TEST ? TEST + "/api/" : "https://api.strem.io/api/", LINK = TEST ? TEST + "/link/" : "https://link.stremio.com/api/v2/";
    var CINEMETA = "https://v3-cinemeta.strem.io";

    function src0(id) { return TV.data.sources().filter(function (s) { return s.id === id; })[0]; }
    function save(src, patch) { Object.keys(patch).forEach(function (k) { src[k] = patch[k]; }); TV.data.updateSource(src.id, patch); }
    function parse(r) {
        if (r.status === 401 || r.status === 403) { var e = new Error("auth"); e.auth = true; throw e; }
        if (r.status < 200 || r.status >= 300) throw new Error("HTTP " + r.status);
        try { return JSON.parse(r.text); } catch (x) { throw new Error("bad JSON"); }
    }
    /* An addon's answer, through the helper when the screen refuses to read it directly */
    function getJSON(url, timeout) {
        return TV.http(url, { headers: { "Accept": "application/json" }, timeout: timeout || 20000 }).then(function (r) {
            if (r.status === 0 && TV.helper && TV.helper.sget) return TV.helper.sget(url, { accept: "application/json" }, timeout || 20000).then(function (t) { return { status: 200, text: t }; });
            return r;
        }).then(parse);
    }
    /* Stremio's own API (your account): a JSON POST, its answer in "result" */
    function api(method, body) {
        return TV.http(API + method, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), timeout: 25000 }).then(parse).then(function (j) {
            if (j && j.error) { var e = new Error(j.error.message || "Stremio"); if (j.error.code === 1 || /session|auth/i.test(j.error.message || "")) e.auth = true; throw e; }
            return j ? j.result : null;
        });
    }

    /* ---------- linking the screen: a code typed on link.stremio.com ---------- */
    function linkCreate() {
        return TV.http(LINK + "create?type=Create", { timeout: 15000 }).then(parse).then(function (j) {
            var r = j && j.result;
            if (!r || !r.code) throw new Error(T("Stremio does not answer right now ({e}).", { e: (j && j.error && j.error.message) || "no code" }));
            return { code: r.code, link: r.link || ("https://link.stremio.com/" + r.code) };
        });
    }
    /* The account's key once the code was typed, or "" */
    function linkRead(code) {
        return TV.http(LINK + "read?type=Read&code=" + encodeURIComponent(code), { timeout: 10000 }).then(parse).then(function (j) {
            return (j && j.result && j.result.authKey) || "";
        });
    }
    function user(authKey) {
        return api("getUser", { type: "GetUser", authKey: authKey }).then(function (u) { return u || {}; }, function () { return {}; });
    }

    /* ---------- the addons of the account ---------- */
    function baseOf(transportUrl) { return String(transportUrl || "").replace(/\/manifest\.json(\?.*)?$/i, "").replace(/\/+$/, ""); }
    /* What APL TV keeps of a manifest: what it offers, for which types and ids, and its catalogs */
    function slim(m) {
        m = m || {};
        return { id: m.id || "", name: m.name || "", types: m.types || [], idPrefixes: m.idPrefixes || null,
                 resources: (m.resources || []).map(function (r) { return typeof r === "string" ? r : { name: r.name, types: r.types || null, idPrefixes: r.idPrefixes || null }; }),
                 catalogs: (m.catalogs || []).map(function (c) {
                     var req = (c.extra || []).some(function (e) { return e.isRequired && e.name !== "search"; }) || (c.extraRequired || []).filter(function (x) { return x !== "search"; }).length > 0;
                     var only = ((c.extra || []).some(function (e) { return e.isRequired && e.name === "search"; }) || (c.extraRequired || []).indexOf("search") >= 0);
                     var g = (c.extra || []).filter(function (e) { return e.name === "genre"; })[0], other = (c.extra || []).some(function (e) { return e.isRequired && e.name !== "genre" && e.name !== "search"; }) || (c.extraRequired || []).some(function (x) { return x !== "genre" && x !== "search"; });
                     return { type: c.type, id: c.id, name: c.name || "", req: req || only, search: (c.extra || []).some(function (e) { return e.name === "search"; }) || (c.extraSupported || []).indexOf("search") >= 0,
                              opts: g && g.options ? g.options.slice(0, 200).map(String) : (c.genres || []).slice(0, 200).map(String), optReq: !!(g && g.isRequired) || (c.extraRequired || []).indexOf("genre") >= 0,
                              browse: !other && !only, skip: (c.extra || []).some(function (e) { return e.name === "skip"; }) || (c.extraSupported || []).indexOf("skip") >= 0 };
                 }), description: String(m.description || "").slice(0, 300), logo: m.logo || "", version: m.version || "",
                 configurable: configurable(m) };
    }
    /* Addons without a Stremio account: APL TV keeps their list (the same shape as Stremio's collection), in the source */
    var DEFAULT_ADDONS = ["https://v3-cinemeta.strem.io/manifest.json", "https://opensubtitles-v3.strem.io/manifest.json"];
    function isLocal(src) { return !!src && !!src.local && !src.authKey; }
    function addons(src) {
        if (isLocal(src)) {
            var mine = (src.localAddons || []).filter(function (a) { return a && a.transportUrl && a.manifest; }).map(function (a) {
                return { url: baseOf(a.transportUrl), m: slim(a.manifest), locked: false, official: /strem\.io\//.test(a.transportUrl) };
            });
            save(src, { addons: mine });
            return Promise.resolve(mine);
        }
        return api("addonCollectionGet", { type: "AddonCollectionGet", authKey: src.authKey, update: true }).then(function (r) {
            var list = ((r && r.addons) || []).filter(function (a) { return a && a.transportUrl && /^https?:/i.test(a.transportUrl); }).map(function (a) {
                return { url: baseOf(a.transportUrl), m: slim(a.manifest), locked: !!(a.flags && a.flags.protected), official: !!(a.flags && a.flags.official) };
            });
            save(src, { addons: list });
            return list;
        });
    }
    /* Does this addon give that resource (stream, meta…) for this type and id */
    function gives(a, res, type, id) {
        var m = a.m || {};
        return (m.resources || []).some(function (r) {
            var name = typeof r === "string" ? r : r.name;
            if (name !== res) return false;
            var types = (typeof r === "object" && r.types) || m.types || [], pre = (typeof r === "object" && r.idPrefixes) || m.idPrefixes;
            if (types.length && types.indexOf(type) < 0) return false;
            return !pre || !pre.length || !id || pre.some(function (p) { return String(id).indexOf(p) === 0; });
        });
    }
    function pathId(id) { return encodeURIComponent(id).replace(/%3A/gi, ":"); }


    /* ---------- your addons, managed from APL TV (no need for Stremio's app) ----------
       Stremio keeps the addons of your account as one list (its order is the order of the streams): APL TV asks for
       the whole list again before each change and sends it back whole, so every Stremio app sees the same. */
    function collection(src) {
        if (isLocal(src)) return Promise.resolve((src.localAddons || []).slice());
        return api("addonCollectionGet", { type: "AddonCollectionGet", authKey: src.authKey, update: true }).then(function (r) { return (r && r.addons) || []; });
    }
    function setCollection(src, list) {
        if (isLocal(src)) { save(src, { localAddons: list }); return addons(src); }
        return api("addonCollectionSet", { type: "AddonCollectionSet", authKey: src.authKey, addons: list }).then(function () { return addons(src); });
    }
    /* The address of an addon however it was copied: its stremio:// install link (2.4: or Nuvio's nuvio://), its configure
       page, its manifest */
    function addonUrl(u) {
        u = String(u || "").trim().replace(/^(stremio|nuvio):\/\//i, "https://");
        if (!/^https?:\/\//i.test(u)) return "";
        u = u.replace(/[?#].*$/, "").replace(/\/configure\/?$/i, "").replace(/\/+$/, "");
        return /\/manifest\.json$/i.test(u) ? u : u + "/manifest.json";
    }
    function isAddonUrl(u) { u = String(u || "").trim(); return /^(stremio|nuvio):\/\//i.test(u) || /\/manifest\.json(\?.*)?$/i.test(u); }
    /* Adds an addon to your account (or replaces it: the same addon configured again) */
    function install(src, url) {
        var u = addonUrl(url);
        if (!u) return Promise.reject(new Error(T("This is not the address of a Stremio addon.")));
        return getJSON(u, 20000).then(function (m) {
            // (2.4) a Nuvio provider repository's link (its manifest lists scrapers): one more repository of providers (js/nuvio.js)
            if (TV.nuvio && TV.nuvio.canRun() && TV.nuvio.isRepo(m)) return TV.nuvio.addRepo(u, m).then(function (r) { return { name: r.name, replaced: false, repo: true }; });
            if (!m || !m.id || !m.name || !m.resources) throw new Error(T("This is not the address of a Stremio addon."));
            return collection(src).then(function (list) {
                var d = { transportUrl: u, transportName: "http", manifest: m, flags: {} }, at = -1;
                list.forEach(function (a, i) { if (a.transportUrl === u || (a.manifest && a.manifest.id === m.id)) at = i; });
                if (at >= 0) { d.flags = list[at].flags || {}; list[at] = d; } else list.push(d);
                return setCollection(src, list).then(function () { return { name: m.name, replaced: at >= 0 }; });
            });
        }, function (e) { if (/bad JSON|HTTP/.test(e.message)) throw new Error(T("This is not the address of a Stremio addon.")); throw e; });
    }
    function remove(src, url) {
        return collection(src).then(function (list) {
            var a = list.filter(function (x) { return baseOf(x.transportUrl) === url; })[0];
            if (!a) return addons(src);
            if (a.flags && a.flags.protected) throw new Error(T("Stremio keeps this addon: it cannot be removed."));
            return setCollection(src, list.filter(function (x) { return x !== a; }));
        });
    }
    /* Up or down in the list: the streams of the addons higher up come first */
    function move(src, url, d) {
        return collection(src).then(function (list) {
            var i = -1;
            list.forEach(function (x, n) { if (baseOf(x.transportUrl) === url) i = n; });
            var j = i + d;
            if (i < 0 || j < 0 || j >= list.length) return addons(src);
            var t = list[i]; list[i] = list[j]; list[j] = t;
            return setCollection(src, list);
        });
    }
    /* Stremio's own catalog of addons, as its app shows it: the official ones, then the community's */
    var store = null;
    function catalog() {
        if (store && Date.now() - store.at < 3600000) return Promise.resolve(store.list);
        function one(file, official) {
            return getJSON((TEST ? TEST + "/store/" : "https://api.strem.io/") + file, 20000).then(function (l) {
                return (l || []).filter(function (a) { return a && a.transportUrl && a.manifest && /^https?:/i.test(a.transportUrl); })
                    // (2.0) the iPhone and iPad App Store build: no addon for torrents or debrid services in the list
                    .filter(function (a) { return !TV.NO_TORRENTS || !/torrent|debrid|magnet/i.test((a.manifest.name || "") + " " + (a.manifest.description || "")); })
                    .map(function (a) { return { url: baseOf(a.transportUrl), m: a.manifest, official: official }; });
            }, function () { return []; });
        }
        return Promise.all([one("addonsofficialcollection.json", true), one("addonscollection.json", false)]).then(function (r) {
            var seen = {}, list = r[0].concat(r[1]).filter(function (a) { if (seen[a.url]) return false; seen[a.url] = 1; return true; });
            if (!list.length) throw new Error(T("Stremio's catalog of addons does not answer right now."));
            store = { at: Date.now(), list: list };
            return list;
        });
    }
    /* What an addon gives: Catalogs, Streams, Subtitles */
    function kinds(m) {
        var names = (m.resources || []).map(function (r) { return typeof r === "string" ? r : r.name; }), out = [];
        if (names.indexOf("catalog") >= 0) out.push(T("Catalogs"));
        if (names.indexOf("stream") >= 0) out.push(T("Streams"));
        if (names.indexOf("subtitles") >= 0) out.push(T("Subtitles"));
        if (!out.length && names.indexOf("meta") >= 0) out.push(T("Details"));
        return out;
    }
    function configurable(m) { var h = (m && m.behaviorHints) || {}; return !!(h.configurable || h.configurationRequired); }
    function configureUrl(url) { return url.replace(/\/manifest\.json$/i, "") + "/configure"; }


    /* ---------- does a title play through your addons? ----------
       A title of a TMDB list (Trending, a genre, More Like This, an actor's films…) that your playlist doesn't have is shown
       only when one of your addons has a stream for it that plays here (a direct link, or a torrent with a streaming
       server). Asked in the background, two at a time, and kept: 3 days when it plays, 1 day when not.
       (2.4, #144) No more by default: an AIOStreams user saw 3,727 titles asked in 3 days, each one fanned out by the
       addon to its own sources. Your addons are now asked when you open or play a title (what they said is kept: 30 days
       when it plays, 7 when not), and Home shows the titles of its lists as Stremio's app does. Settings, the Stremio
       playlist, Check Titles Ahead: 40 titles a day at most, one at a time, never an aggregator or a debrid addon. */
    var has = TV.load("stremioHas", {}) || {}, imdbs = TV.load("stremioImdb", {}) || {}, hasQueue = [], hasWaiting = {}, hasRunning = 0, hasListeners = [];
    var HAS_OK = 30 * 86400000, HAS_NO = 7 * 86400000, HAS_DAY = 40;
    function checksOn() { return TV.pref("addonCheck") === true; }
    /* an addon that asks other services for each title (an aggregator, a debrid service, a scraper of many sites): never
       asked ahead, only when you open or play a title */
    var BULKY = /aio|aggregat|debrid|torbox|premiumize|easynews|stremthru|mediafusion|comet|jackett|prowlarr|knightcrawler|annatar|orion|peerflix|torrentio/i;
    function bulky(x) { var m = x.m || {}; return BULKY.test([m.id, m.name, x.url].join(" ")); }
    function budgetLeft() {
        var d = TV.load("stremioHasDay", null) || {}, day = Math.floor(Date.now() / 86400000);
        return d.d !== day || (d.n || 0) < HAS_DAY;
    }
    function spend() {
        var d = TV.load("stremioHasDay", null) || {}, day = Math.floor(Date.now() / 86400000);
        TV.save("stremioHasDay", { d: day, n: (d.d === day ? d.n || 0 : 0) + 1 });
    }
    /* an addon of the account gives streams of this kind for IMDb titles: a title of a list may play from it */
    // (2.4.3) why nothing plays, in a sentence of its own: the player shows it as it is, not as an error's detail (js/osd.js)
    var said = "";
    function reason(s) { said = s; return new Error(s); }
    function noPlayText() { return T("Your addons only list movies and series: none of them plays them. Add an addon that gives streams, or a playlist, in Settings."); }
    function mayPlay(type) { var a = account(); return !!a && (a.addons || []).some(function (x) { return gives(x, "stream", type === "series" ? "series" : "movie", "tt0000001"); }); }
    if ((TV.load("stremioHasV", 0) || 0) < 2) { has = {}; TV.save("stremioHas", has); TV.save("stremioHasV", 2); }
    var keepSoon = TV.debounce(function () {
        var k = Object.keys(has);
        if (k.length > 6000) k.sort(function (x, y) { return has[x][1] - has[y][1]; }).slice(0, k.length - 6000).forEach(function (x) { delete has[x]; });
        var i = Object.keys(imdbs);
        if (i.length > 8000) i.slice(0, i.length - 8000).forEach(function (x) { delete imdbs[x]; });
        TV.save("stremioHas", has); TV.save("stremioImdb", imdbs);
    }, 3000);
    function hk(type, tmdbId) { return (type === "series" ? "s" : "m") + tmdbId; }
    /* A TMDB title's IMDb id (TMDB's external ids, kept) */
    function imdbOf(type, tmdbId) {
        var k = hk(type, tmdbId);
        if (imdbs[k]) return Promise.resolve(imdbs[k]);
        if (!TV.meta || !TV.meta.enabled()) return Promise.resolve("");
        return TV.meta.imdbIdOf(type, tmdbId).then(function (id) {
            if (id) { imdbs[k] = id; keepSoon(); }
            return id;
        });
    }
    /* A title of the playlist found in Stremio's own catalog (Cinemeta) by its name and year, when TMDB gave nothing:
       TMDB may not answer from a TV (#58: some networks block it, every TMDB request timed out, and no title of the
       playlist got its Stremio versions, while Stremio's app found them). Only the same name: with a known year, one
       year apart at most; without one, Cinemeta's best known. Kept like the others. */
    function imdbByName(type, title, year) {
        type = type === "series" ? "series" : "movie";
        var f = S.fold(title || ""), k = "n" + (type === "series" ? "s" : "m") + ":" + f + ":" + (year || "");
        if (!f) return Promise.resolve("");
        if (imdbs[k] !== undefined) return Promise.resolve(imdbs[k]);
        return getJSON(CINEMETA + "/catalog/" + type + "/top/search=" + encodeURIComponent(title) + ".json", 15000).then(function (j) {
            var yearOf = function (m) { return parseInt(String(m.releaseInfo || m.year || "").slice(0, 4), 10) || 0; };
            var same = ((j && j.metas) || []).filter(function (m) { return m && /^tt\d+$/.test(m.imdb_id || m.id || "") && S.fold(m.name || "") === f; });
            // a known year: the one of that year; one without a year only when none of that name has one
            var found = !year ? same[0] : same.filter(function (m) { var y = yearOf(m); return y && Math.abs(y - year) <= 1; })[0] ||
                (same.some(yearOf) ? null : same[0]);
            var id = found ? (found.imdb_id || found.id) : "";
            imdbs[k] = id; keepSoon();
            TV.log("stremio: " + (id ? "found in Cinemeta by its name: " : "not in Cinemeta by its name: ") + title + (year ? " (" + year + ")" : ""));
            return id;
        }, function (e) { TV.log("stremio: Cinemeta search: " + e.message); return ""; });
    }
    /* true / false when known lately, null when not asked yet */
    function knownHas(type, tmdbId) {
        // (2.4) or what the addons said when the title was opened (kept by its IMDb id)
        var e = fresh(has[hk(type, tmdbId)]), i = imdbs[hk(type, tmdbId)], o = i ? fresh(has[hk(type, "i" + i)]) : null;
        if (o && (!e || o[1] > e[1])) e = o;
        return e ? !!e[0] : null;
    }
    function fresh(e) { return e && Date.now() - e[1] <= (e[0] ? HAS_OK : HAS_NO) ? e : null; }
    /* (2.4, #144) what your addons answered for a title you opened: kept, so its card stays in (or leaves) Home's lists.
       Not when an addon did not answer (it may have it), nor an episode without a stream (another one may play) */
    function noteHas(type, id, r) {
        var imdb = String(id).split(":")[0], ok = !!((r.playable || []).length || (r.hidden || []).length);
        if (!/^tt\d+$/.test(imdb) || (!ok && (r.failed || type === "series"))) return;
        has[hk(type, "i" + imdb)] = [ok ? 1 : 0, Date.now()];
        keepSoon();
    }
    /* Asks the addons, in their order, until one gives a stream that plays here (a series: its first episode) */
    function checkHas(type, tmdbId, imdbKnown) {
        var a = account();
        if (!a) return Promise.resolve(false);
        var up = false;
        return engine(false).then(function (u) { up = u; return imdbKnown ? imdbKnown : imdbOf(type, tmdbId); }).then(function (imdb) {
            if (!imdb) return false;
            // the addons of the TV's Stremio engine (its local addon) only when that engine runs
            // (2.4) never an aggregator or a debrid addon; nothing left to ask: not known (null), nothing kept
            var id = type === "series" ? imdb + ":1:1" : imdb, list = (a.addons || []).filter(function (x) { return gives(x, "stream", type, id) && (up || !isLocalLink(String(x.url) + "/")) && !bulky(x); }), i = 0;
            if (!list.length) return null;
            spend();
            function next() {
                if (i >= list.length) return Promise.resolve(false);
                var ad = list[i++];
                return getJSON(addonBase(ad.url) + "/stream/" + type + "/" + pathId(id) + ".json", 15000).then(function (r) {
                    return ((r && r.streams) || []).some(function (st) { return !!linkOf(a, st); }) || next();
                }, next);
            }
            return next();
        }).then(function (v) { if (v === null) return null; has[hk(type, tmdbId)] = [v ? 1 : 0, Date.now()]; keepSoon(); return v; }, function () { return null; });
    }
    function pumpHas() {
        while (hasRunning < 1 && hasQueue.length) {           // (2.4) one at a time
            var j = hasQueue.shift();
            hasRunning++;
            (function (j) {
                (budgetLeft() ? checkHas(j.type, j.id, j.imdb) : Promise.resolve(null)).then(function (v) {
                    hasRunning--;
                    var cbs = hasWaiting[j.k] || []; delete hasWaiting[j.k];
                    cbs.forEach(function (cb) { try { cb(v); } catch (e) {} });
                    if (v) told();
                    pumpHas();
                });
            })(j);
        }
    }
    /* Ask in the background (once); cb(true|false) when known. first: before the others (what is on the screen) */
    function wantHas(type, tmdbId, cb, first, imdb) {
        var k = hk(type, tmdbId), v = knownHas(type, tmdbId);
        if (v !== null) { if (cb) cb(v); return; }
        // (2.4, #144) only when you chose it, and within the day's 40
        if (!account() || !checksOn() || !budgetLeft()) { if (cb) cb(null); return; }
        if (hasWaiting[k]) { if (cb) hasWaiting[k].push(cb); return; }
        hasWaiting[k] = cb ? [cb] : [];
        var job = { k: k, type: type === "series" ? "series" : "movie", id: tmdbId, imdb: imdb || "" };
        if (first) hasQueue.unshift(job); else hasQueue.push(job);
        pumpHas();
    }
    /* New titles that play: the lists are made again (at most every 5 s) */
    var told = TV.debounce(function () { hasListeners.forEach(function (f) { try { f(); } catch (e) {} }); }, 5000);
    function onHas(f) { hasListeners.push(f); }
    /* A title of an addon's catalog (a search result), known by its IMDb id: does it play? */
    function wantHasImdb(type, imdb, cb) { wantHas(type, "i" + imdb, cb, true, imdb); }

    /* ---------- searching in your addons ----------
       Any title, not only the ones of the catalogs APL TV loaded: the addons' catalogs that search (Cinemeta's
       Popular does). Movies and series, 20 of each at most, the ones APL TV has already left out. */
    // (2.1, #84) asked by Search (js/search.js remote); the account in use, never one switched off in Settings
    function search(q, known) {
        q = String(q || "").trim();
        var src = account(), jobs = [];
        if (q.length < 2 || !src) return Promise.resolve({ movies: [], series: [] });
        (src.addons || []).forEach(function (a) {
            (a.m.catalogs || []).forEach(function (c) { if (c.search && (c.type === "movie" || c.type === "series")) jobs.push({ a: a, c: c }); });
        });
        // a catalog of each type is enough (the first, often Cinemeta's)
        var pick = [jobs.filter(function (j) { return j.c.type === "movie"; })[0], jobs.filter(function (j) { return j.c.type === "series"; })[0]].filter(Boolean);
        return Promise.all(pick.map(function (j) {
            return getJSON(addonBase(j.a.url) + "/catalog/" + j.c.type + "/" + pathId(j.c.id) + "/search=" + encodeURIComponent(q) + ".json", 12000).then(function (r) {
                return ((r && r.metas) || []).slice(0, 20).map(function (m) { return itemOf(src, m, j.c.type === "series" ? "series" : "movie", src.id + ":search", 0); })
                    .filter(function (it) { return !known || !known[it.id]; });
            }, function () { return []; });
        })).then(function (r) {
            var out = { movies: [], series: [] };
            r.forEach(function (l) { l.forEach(function (it) { (it.kind === "series" ? out.series : out.movies).push(it); }); });
            return out;
        });
    }

    /* ---------- the catalog ---------- */
    function yearOf(m) { var y = String(m.releaseInfo || m.year || m.released || "").match(/(18|19|20)\d\d/); return y ? +y[0] : 0; }
    /* A title of an addon's catalog (or of a search) in APL TV's catalog shape */
    function itemOf(src, m, k, catId, added) {
        var it = { src: src.id, name: m.name, year: yearOf(m), poster: m.poster || "", backdrop: m.background || undefined, cat: catId,
                   rating: parseFloat(m.imdbRating) || 0, added: added || 0, plot: TV.lang === "en" ? m.description || "" : "" };       // Cinemeta's plots are in English: TMDB's in your language otherwise
        if (k === "series") { it.id = src.id + "|s" + m.id; it.seriesId = m.id; it.kind = "series"; }
        else { it.id = src.id + "|m" + m.id; it.sid = m.id; it.kind = "movie"; it.url = "stremio:" + src.id + ":movie:" + encodeURIComponent(m.id); }
        return it;
    }
    /* (2.2, #106) The catalogs of the addons in Movies and Series: only Movies and Series showed nothing with an account
       and a playlist of live channels, the titles only in Search. Each catalog that needs nothing typed or chosen (Cinemeta's
       Popular, New, Featured; a catalog addon's lists) is a category of its own, its first page (and a second when the addon
       pages them); a title in two of them stays in the first. One after the other, so the TV keeps answering. */
    var CAT_MAX = 24, ITEM_MAX = 4000;
    function catalogJobs(src) {
        var jobs = [];
        (src.addons || []).forEach(function (a) {
            ((a.m && a.m.catalogs) || []).forEach(function (c) {
                // a catalog that needs a genre chosen (Cinemeta's New: a year) gets its first one, the latest year
                var pick = c.req && c.optReq && c.opts && c.opts.length ? c.opts[0] : "";
                if ((c.type === "movie" || c.type === "series") && c.browse !== false && (!c.req || pick)) jobs.push({ a: a, c: c, g: pick });
            });
        });
        return jobs.slice(0, CAT_MAX);
    }
    // the same id from one load to the next (a chip chosen in Movies stays chosen), whatever the order of the addons
    function catalogId(src, j, ji) { return src.id + ":c" + (j.a.m.id || ji) + "/" + j.c.type + "/" + j.c.id; }
    /* One page of a catalog, from its title number skip on. AIOStreams answers its own errors as a title: never shown */
    function catalogPage(j, skip) {
        var x = [];
        if (j.g) x.push("genre=" + encodeURIComponent(j.g));
        if (skip) x.push("skip=" + skip);
        return getJSON(addonBase(j.a.url) + "/catalog/" + j.c.type + "/" + pathId(j.c.id) + (x.length ? "/" + x.join("&") : "") + ".json", 15000).then(function (r) {
            var l = (r && r.metas) || [], ok = l.filter(function (m) { return !m || !/^aiostreamserror/.test(String(m.id)); });
            if (l.length && !ok.length) throw new Error("the addon answered an error");
            return ok;
        });
    }
    /* (3.6, #226) The titles that follow in one of these catalogs, asked as its page is scrolled (js/data.js nextPage):
       the addons that give 20 titles a page (AIOStreams, TMDB's) stopped at their first 20. null: this one has no other page */
    function page(src, catId, skip) {
        var j = catalogJobs(src).filter(function (x, i) { return catalogId(src, x, i) === catId; })[0], kind = j && j.c.type === "series" ? "series" : "movie";
        if (!j || !j.c.skip || src.noCatalogs) return Promise.resolve(null);
        return catalogPage(j, skip).then(function (metas) {
            return { got: metas.length, items: metas.filter(function (m) { return m && m.id && m.name; }).map(function (m) { return itemOf(src, m, kind, catId, 0); }) };
        });
    }
    function addonCatalogs(src, progress, out) {
        if (src.noCatalogs) return Promise.resolve(out);
        var jobs = catalogJobs(src);
        if (!jobs.length) return Promise.resolve(out);
        var seen = {}, n = 0, asked = { movie: 0, series: 0 }, answered = { movie: 0, series: 0 };
        return jobs.reduce(function (p, j, ji) {
            return p.then(function () {
                if (n >= ITEM_MAX) return;
                var kind = j.c.type === "series" ? "series" : "movie", part = kind === "series" ? out.series : out.movies;
                progress(kind === "series" ? T("Loading series…") : T("Loading movies…"));
                asked[kind]++;
                return catalogPage(j, 0).then(function (metas) {
                    answered[kind]++;
                    if (metas.length >= 50 && j.c.skip) return catalogPage(j, metas.length).then(function (l) { return metas.concat(l); }, function () { return metas; });
                    return metas;
                }).then(function (metas) {
                    // "Cinemeta · New": the addon's name first, so its New is not taken for the New chip of Movies and Series
                    var name = (j.a.m.name ? j.a.m.name + " · " : "") + (j.c.name || (kind === "series" ? T("Series") : T("Movies")));
                    // next: where its following page starts (page, above)
                    var info = S.category(name), cat = { id: catalogId(src, j, ji), next: metas.length, name: info.name || name, raw: info.raw, tag: info.tag, lang: info.lang, adult: false, kind: kind, count: 0 };
                    var got = 0;
                    metas.forEach(function (m) {
                        if (!m || !m.id || !m.name || n >= ITEM_MAX) return;
                        var key = kind + ":" + m.id;
                        if (seen[key]) return;
                        seen[key] = 1;
                        part.items.push(itemOf(src, m, kind, cat.id, 0));
                        got++; n++;
                    });
                    if (got) part.cats.push(cat);
                }, function (e) { TV.log("stremio: catalog " + j.c.id + " of " + (j.a.m.name || j.a.url) + " not read (" + ((e && e.message) || e) + ")"); });
            });
        }, Promise.resolve()).then(function () {
            // none of a kind's catalogs answered (offline): what came before stays, and APL TV asks again in 10 minutes (js/data.js)
            if (asked.movie && !answered.movie) out.failed.movies = T("no list");
            if (asked.series && !answered.series) out.failed.series = T("no list");
            if (n || src.hadCatalogs) out.addonCats = true;
            if (n && !src.hadCatalogs) save(src, { hadCatalogs: true });
            if (n) { TV.log("stremio: " + n + " titles from " + (out.movies.cats.length + out.series.cats.length) + " catalogs of the addons in Movies and Series"); }
            return out;
        });
    }
    /* The account itself: its addons, and (2.2) their catalogs. Beyond them a title shows when your playlist has it, or
       when your addons have a stream for it, js/data.js findTitles */
    function firstAddons(src) {
        if (!isLocal(src) || src.localAddons) return Promise.resolve();
        return Promise.all(DEFAULT_ADDONS.map(function (u) { return getJSON(u, 20000).then(function (m) { return m && m.id ? { transportUrl: u, transportName: "http", manifest: m, flags: {} } : null; }, function () { return null; }); }))
            .then(function (l) {
                l = l.filter(Boolean);
                if (!l.length) throw new Error(T("Stremio's catalog of addons does not answer right now."));
                save(src, { localAddons: l });
                TV.log("stremio: addons kept in APL TV, " + l.length + " to start with");
            });
    }
    function load(src, progress, out) {
        progress(T("Connecting to {name}…", { name: "Stremio" }));
        return firstAddons(src).then(function () { return addons(src); }).then(function () {
            out.account = { server: isLocal(src) ? T("No account") : src.email || "Stremio", kind: "stremio" };
            return addonCatalogs(src, progress, out);
        }).catch(function (e) {
            if (e.auth) { save(src, { refused: true }); throw new Error(T("Stremio refused the access. Link the screen again.")); }
            throw e;
        });
    }

    /* ---------- a series' episodes, and a movie's page ---------- */
    function metaOf(src, type, id) {
        var list = (src.addons || []).filter(function (a) { return gives(a, "meta", type, id); });
        if (!list.length) list = [{ url: CINEMETA }];
        var i = 0;
        function next() {
            if (i >= list.length) return Promise.resolve(null);
            var a = list[i++];
            return getJSON(addonBase(a.url) + "/meta/" + type + "/" + pathId(id) + ".json", 20000).then(function (r) { return (r && r.meta) || next(); }, next);
        }
        return next();
    }
    function seriesInfo(src, item) {
        var sid = String(item.seriesId || "");
        if (/^tmdb:/.test(sid)) return imdbOf("series", sid.slice(5)).then(function (imdb) {
            if (!imdb) throw new Error(T("No episodes for this series in your Stremio addons."));
            return seriesInfo(src, { seriesId: imdb, plot: item.plot, id: item.id });
        });
        return metaOf(src, "series", item.seriesId).then(function (m) {
            var seasons = {};
            ((m && m.videos) || []).forEach(function (v) {
                if (!v || !v.id) return;
                var s = v.season !== undefined && v.season !== null ? +v.season : 1, e = +(v.episode || v.number || 0);
                (seasons[s] = seasons[s] || []).push({ id: v.id, season: s, episode: e, title: v.title || v.name || "", url: "stremio:" + src.id + ":series:" + encodeURIComponent(v.id),
                    image: v.thumbnail || "", plot: v.overview || v.description || "" });
            });
            Object.keys(seasons).forEach(function (s) { seasons[s].sort(function (a, b) { return a.episode - b.episode; }); });
            if (!Object.keys(seasons).length) throw new Error(T("No episodes for this series in your Stremio addons."));
            return { seasons: seasons, info: { plot: (m && m.description) || item.plot || "", tmdb: "" } };
        });
    }
    function info(item) {
        var src = src0(item.src);
        function d(m) {
            var mins = m && String(m.runtime || "").match(/(\d+)/);
            return { info: { plot: (m && m.description) || item.plot || "", tmdb_id: "", duration_secs: mins ? +mins[1] * 60 : 0,
                             backdrop_path: (m && m.background) ? [m.background] : item.backdrop ? [item.backdrop] : [] } };
        }
        if (!src || item.plot || TV.lang !== "en") return Promise.resolve(d(null));
        return Promise.race([metaOf(src, "movie", item.sid), new Promise(function (r) { setTimeout(function () { r(null); }, 4000); })]).then(d, function () { return d(null); });
    }

    /* ---------- the streams, just before playing ---------- */
    /* ---------- the TV's own torrent engine: the Stremio app's ----------
       Stremio's app for Samsung TVs brings its streaming server as a service of its own (IkWsFHtOY9.StremioService,
       port 11470 of the TV): the torrent engine Stremio plays with. When it is installed, APL TV starts it in the
       background and plays the torrents of your addons through it, like Stremio does: no computer, no debrid service. */
    var ENGINE_ID = "IkWsFHtOY9.StremioService", engineUp = false, engineAt = 0, engineStarting = null, engineNoAt = 0;
    /* The engine by the TV's own network address: the TV keeps one app from another's 127.0.0.1 (EHOSTUNREACH) */
    function localBase() {
        var ip = "";
        try { ip = global.webapis && global.webapis.network && global.webapis.network.getIp(); } catch (e) {}
        return "http://" + (ip || "127.0.0.1") + ":11470";
    }
    function isLocalLink(u) { return /^http:\/\/[^\/]+:11470\//.test(String(u || "")); }
    /* Stremio's own "Local Files" addon is saved as 127.0.0.1:11470: on the TV it is asked by the TV's own address
       (M8, 06/12: every title asked it at 127.0.0.1 and got EHOSTUNREACH once the engine ran) */
    function addonBase(u) { u = String(u || ""); return isLocalLink(u + "/") ? u.replace(/^http:\/\/[^\/]+:11470/, localBase()) : u; }
    /* The engine answers only Stremio's own pages: the screen keeps its answer from APL TV, so the helper service asks
       (the player plays its links itself, that is not concerned) */
    function pingEngine() {
        return TV.http(localBase() + "/settings", { timeout: 2500 }).then(function (r) { return r.status === 200; }, function () { return false; }).then(function (ok) {
            if (ok || !TV.helper || !TV.helper.sget) return ok;
            return TV.helper.sget(localBase() + "/settings", {}, 3000).then(function () { return true; }, function () { return false; });
        });
    }
    /* start: false asks only whether it runs (the background checks of the lists never open Stremio) */
    function engine(start) {
        if (!TV.TIZEN || !global.tizen || !stremioInstalled()) return Promise.resolve(false);
        // (asked only: a "no" is kept a minute, the background checks of a whole list asked it for every title)
        if (start === false) return engineUp && Date.now() - engineAt < 60000 ? Promise.resolve(true) : (!engineUp && Date.now() - engineNoAt < 60000 ? Promise.resolve(false) :
            pingEngine().then(function (ok) { if (ok) { engineUp = true; engineAt = Date.now(); } else engineNoAt = Date.now(); return ok; }));
        if (engineUp && Date.now() - engineAt < 60000) return Promise.resolve(true);
        if (engineStarting) return engineStarting;
        engineStarting = pingEngine().then(function (ok) {
            if (ok) return true;
            return new Promise(function (res) {
                // the TV lets an app start only its own services: through Vetro (a screen's root agent), silent
                var Tz = global.tizen;
                // otherwise APL TV's own service opens Stremio's app for a moment (its engine starts) and comes back
                function service() {
                    if (!TV.helper || !TV.helper.stremioEngine) { res(false); return; }
                    TV.helper.stremioEngine().then(function (r) { res(!!(r && r.ok)); }, function () { res(false); });
                }
                function vetro() {
                    var ip = ""; try { ip = global.webapis.network.getIp(); } catch (e) {}
                    if (!ip) { service(); return; }
                    TV.http("http://" + ip + ":8099/exec", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cmd: "app_launcher -s " + ENGINE_ID }), timeout: 8000 })
                        .then(function (r) { if (r.status === 200) res(true); else service(); }, service);
                }
                try { Tz.application.launchAppControl(new Tz.ApplicationControl("http://tizen.org/appcontrol/operation/service"), ENGINE_ID, function () { res(true); }, vetro); }
                catch (e) { vetro(); }
            }).then(function (launched) {
                if (!launched) return false;
                var until = Date.now() + 12000;
                return (function wait() {
                    return pingEngine().then(function (up) { if (up || Date.now() > until) return up; return new Promise(function (r) { setTimeout(r, 500); }).then(wait); });
                })();
            });
        }).then(function (ok) {
            if (ok && !engineUp) {
                TV.log("stremio: the TV's Stremio engine is ready");
                // torrents play now: the titles found "not playable" before are asked again, the streams too
                Object.keys(has).forEach(function (k) { if (!has[k][0]) delete has[k]; });
                cache = {};
                keepSoon(); told();
            }
            engineUp = ok; engineAt = Date.now(); engineStarting = null;
            return ok;
        }, function () { engineStarting = null; return false; });
        return engineStarting;
    }
    function engineReady() { return engineUp; }
    /* Stremio's app is on this TV (its engine can be started by opening it once) */
    var installedAt = 0, installed = false;
    function stremioInstalled() {
        if (Date.now() - installedAt < 60000) return installed;
        installedAt = Date.now();
        try { installed = !!(TV.TIZEN && global.tizen && global.tizen.application.getAppInfo("IkWsFHtOY9.Stremio")); } catch (e) { installed = false; }
        return installed;
    }
    /* Opens Stremio: it starts its torrent engine, which stays ready until the TV is switched off */
    function openStremio() {
        try { global.tizen.application.launch("IkWsFHtOY9.Stremio", function () { engineAt = 0; }, function (e) { TV.toast(e.message); }); } catch (e) { TV.toast(e.message); }
    }
    function serverOf(src) {
        var s = String(src.server || "").trim().replace(/\/+$/, "");
        if (s && !/^https?:\/\//i.test(s)) s = "http://" + s;
        if (s) return s;
        // Stremio's app on this TV, when you chose it in Settings: its engine is started when one plays
        if (TV.pref("torrentEngine") === "stremio" && (engineUp || startable())) return localBase();
        // (2.0) APL TV's own engine, in its helper service (Samsung, LG): nothing to install
        if (ownEngine()) return TV.helper.base() + "/bt";
        return engineUp || startable() ? localBase() : "";
    }
    // (2.5.9) without APL TV's helper, Stremio's engine is not started nor asked for by anyone: only one already answering
    function startable() { return !TV.NO_HELPER && stremioInstalled(); }
    function ownEngine() { return !TV.NO_TORRENTS && (TV.TIZEN || TV.WEBOS || TV.ANDROID || TV.DESKTOP) && !!TV.helper && !!TV.helper.base && TV.helper.hasBt() !== false && TV.pref("torrentEngine") !== "stremio"; }
    function isOwnLink(u) { return /^http:\/\/[^\/]+:876\d\/bt\//.test(String(u || "")); }

    /* ---------- your debrid services (js/debrid.js, 3.0): every addon's torrents as direct links ----------
       A torrent one of your addons finds becomes a version that plays at once: a service that has the file gives the TV a
       direct link (no Stremio app on the TV, no computer). The key goes only to the service and is never in the log. */
    function debrid() { return !!TV.debrid && TV.debrid.on(); }
    function hashOf(x) { return x.link.slice(7, 47); }
    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    /* What the screen plays for a version: a debrid file's link asked now, the engine started for a local torrent */
    function finalLink(link) {
        if (/^debrid:/.test(link || "")) return TV.debrid.link(link);
        // APL TV's own engine: its helper started first (the base that answers may have changed port)
        if (isOwnLink(link)) return TV.helper.ready().then(function () { return link.replace(/^http:\/\/[^\/]+:876\d/, TV.helper.base()); }, function () { return link; });
        return isLocalLink(link) ? engine().then(function () { return link; }) : Promise.resolve(link);
    }
    /* The link the screen plays for a stream, or "" when it cannot play it */
    function linkOf(src, s) {
        var srv = serverOf(src), h = s.behaviorHints || {};
        // a torrent with your debrid service: its file's link is asked when it plays (js/debrid.js)
        if (s.infoHash && !s.url && debrid() && /^[0-9a-f]{40}$/i.test(String(s.infoHash))) {
            return "debrid:" + String(s.infoHash).toLowerCase() + ":" + (s.fileIdx !== undefined && s.fileIdx !== null ? s.fileIdx : -1) + ":" + encodeURIComponent(h.filename || "");
        }
        if (s.url && /^https?:\/\//i.test(s.url)) {
            var px = h.proxyHeaders && h.proxyHeaders.request;
            if (!px || !Object.keys(px).length) return s.url;
            /* (2.1.4) the helper's /bt/proxy/ (service.js proxyStream, Helper.java proxy) needs no torrent engine: the
               iPhone's App Store build, which has none, plays these links too (#84) */
            if (!srv && TV.helper && TV.helper.base && (TV.TIZEN || TV.WEBOS || TV.ANDROID || TV.DESKTOP || TV.IOS)) srv = TV.helper.base() + "/bt";
            if (!srv) return "";
            // headers the screen cannot send itself: through the Stremio server, as Stremio does
            var m = s.url.match(/^(https?:\/\/[^\/]+)(\/[^?]*)?(\?.*)?$/), q = "d=" + encodeURIComponent(m[1]);
            Object.keys(px).forEach(function (k) { q += "&h=" + encodeURIComponent(k + ":" + px[k]); });
            return srv + "/proxy/" + q + "/" + String(m[2] || "/").replace(/^\//, "") + (m[3] || "");
        }
        if (s.infoHash && srv) {
            var tr = (s.sources || []).filter(function (x) { return /^(tracker|dht):/.test(x); }).map(function (x) { return "tr=" + encodeURIComponent(x); });
            // (2.0) APL TV's own engine: the file's name at the end of the link (Samsung's player knows an .mkv by it,
            // and APL TV reads its tracks' names and languages: a link without it had one audio and no subtitles)
            var fname = h.filename && isOwnLink(srv + "/") ? "/" + encodeURIComponent(String(h.filename).split("/").join("_").split("\\").join("_")) : "";
            return srv + "/" + String(s.infoHash).toLowerCase() + "/" + (s.fileIdx !== undefined && s.fileIdx !== null ? s.fileIdx : -1) + fname + (tr.length ? "?" + tr.join("&") : "");
        }
        return "";
    }
    /* (2.5.5, #84) The versions under the name of the addon each came from, in the order the addons came: [{ name, list: [{ x, i }] }],
       i: its place in the whole list (the first one of all is the one played when nothing was chosen) */
    function byAddon(list) {
        var out = [], at = {};
        (list || []).forEach(function (x, i) {
            var n = String(x.addon || "Stremio"), k = "a:" + n;
            if (at[k] === undefined) { at[k] = out.length; out.push({ name: n, list: [] }); }
            // its name is the group's: not said again on each line
            var l = String(x.label || ""), end = " · " + n;
            out[at[k]].list.push({ x: x, i: i, label: l.length > end.length && l.slice(-end.length) === end ? l.slice(0, -end.length) : l });
        });
        return out;
    }
    /* (2.5.9, #84) The same link (with the same headers) found by two addons is one version, the first addon's (alts: the others', so a choice
       remembered under their name still finds it) */
    function once(list) {
        var seen = {};
        return list.filter(function (x) {
            var s = x.s, k = s.infoHash && !s.url ? "t " + String(s.infoHash).toLowerCase() + ":" + (s.fileIdx === undefined || s.fileIdx === null ? "" : s.fileIdx) : "u " + (x.link || s.url || ""), first = seen[k];
            if (!first) { seen[k] = x; x.alts = []; return true; }
            first.alts.push(x);
            return false;
        });
    }
    function named(x, p) {
        return ((p.g && (x.s.behaviorHints || {}).bingeGroup === p.g) ? 2 : x.addon === p.a && String(x.s.name || "") === p.n ? 1 : 0) || (x.alts || []).reduce(function (n, y) { return Math.max(n, named(y, p)); }, 0);
    }
    var slowUntil = {};
    function streams(src, type, id, onPart) {
        // the addon of Stremio's own server ("Local Files", 127.0.0.1:11470) only when that server runs here
        var list = (src.addons || []).filter(function (a) { return gives(a, "stream", type, id) && (engineUp || !isLocalLink(String(a.url) + "/")); });
        // (2.5, #84) your Nuvio account's addons in a list of their own (next to a Stremio account): asked too, once each
        if (TV.nuvio && TV.nuvio.listAddons) {
            var urls = list.map(function (a) { return String(a.url); });
            TV.nuvio.listAddons(src).forEach(function (a) {
                if (urls.indexOf(String(a.url)) < 0 && gives(a, "stream", type, id) && (engineUp || !isLocalLink(String(a.url) + "/"))) { urls.push(String(a.url)); list.push(a); }
            });
        }
        // (2.4) your Nuvio providers switched on, asked like the addons (js/nuvio.js)
        if (TV.nuvio && TV.nuvio.addonsFor) list = list.concat(TV.nuvio.addonsFor(type, id));
        var got = list.map(function () { return []; }), failed = 0, left = list.map(function (a) { return a.m.name || ""; });     // (3.1) left: the addons that have not answered yet
        function sortOut(all) {
            var out = [], others = [];
            all.forEach(function (l) { l.forEach(function (x) { x.link = linkOf(src, x.s); if (x.link) out.push(x); else if (x.s.infoHash) { x.why = "torrent"; if (!TV.NO_TORRENTS) others.push(x); } else if (x.s.url && /^https?:/i.test(x.s.url)) { x.why = "headers"; others.push(x); } }); });
            out.sort(function (a, b) { return a.order - b.order; });
            return { playable: out, others: others, any: all.some(function (l) { return l.length; }), left: left };
        }
        return Promise.all(list.map(function (a, n) {
            // (2.0) an addon that did not answer lately is waited for 4 s, not 15
            return (a.ask ? a.ask() : getJSON(addonBase(a.url) + "/stream/" + type + "/" + pathId(id) + ".json", slowUntil[a.url] > Date.now() ? 4000 : 15000)).then(function (r) {
                // (2.0) the iPhone and iPad App Store build: no torrents at all, not even listed
                left[n] = null;
                got[n] = ((r && r.streams) || []).filter(function (s) { return !(TV.NO_TORRENTS && s && s.infoHash && !s.url); }).map(function (s, i) { return { s: s, addon: a.m.name || "", order: n * 1000 + i }; });
                if (onPart && got[n].length) { try { onPart(sortOut(got)); } catch (e) {} }      // nothing found: nothing to show again
                return got[n];
            }, function (e) {
                TV.log("stremio streams " + (a.m.name || a.url) + ": " + e.message);
                if (/timeout|time ?out|HTTP 5\d\d/i.test(e.message)) slowUntil[a.url] = Date.now() + 600000;
                failed++; left[n] = null;
                return [];
            });
        })).then(function (all) {
            // others: what an addon gives that the screen cannot play by itself (a torrent, a link needing headers)
            // without a streaming server; shown too, so you see what each addon has
            var out = [], others = [];
            all.forEach(function (l, n) {
                var ok = 0, tor = 0;
                l.forEach(function (x) {
                    x.link = linkOf(src, x.s);
                    if (x.link) { out.push(x); ok++; return; }
                    if (x.s.infoHash) { x.why = "torrent"; if (TV.NO_TORRENTS) return; tor++; others.push(x); }          // (3.0) a store's package: not a word about torrents
                    else if (x.s.url && /^https?:/i.test(x.s.url)) { x.why = "headers"; others.push(x); }
                });
                // what each addon gave (names and counts only: no address, no key)
                TV.log("stremio " + (list[n].m.name || "addon") + ": " + l.length + " streams, " + ok + " play here" + (tor ? ", " + tor + " torrents" : ""));
            });
            out.sort(function (a, b) { return a.order - b.order; });
            return { playable: out, others: others, any: all.some(function (l) { return l.length; }), failed: failed };
        });
    }
    /* ---------- the streams as versions ----------
       Each stream your addons find for a title is one of its versions, like the copies of a movie in two playlists:
       its quality, its languages, its size and where it comes from. Play takes the best one for you (your language
       first, then 1080p, a link that plays at once before a torrent); Versions on the title's page lets you choose
       another, kept for that title. A series keeps the same kind for its next episodes (Stremio's bingeGroup). */
    function textOf(x) { var s = x.s; return [s.name, s.title, s.description, (s.behaviorHints || {}).filename].filter(Boolean).join(" \n "); }
    function qualityOf(t) { var m = t.match(/\b(2160p|4k|uhd|1440p|1080p|720p|576p|480p|360p)\b/i); if (!m) return ""; var q = m[1].toLowerCase(); return q === "4k" || q === "uhd" ? "2160p" : q; }
    /* "🇫🇷" -> "FR", "🇬🇧" -> "EN": the TV's fonts often have no flags */
    function flags(t) {
        var out = [], re = /([\uD83C][\uDDE6-\uDDFF])([\uD83C][\uDDE6-\uDDFF])/g, m;
        while ((m = re.exec(t))) {
            var a = String.fromCharCode(65 + m[1].charCodeAt(1) - 0xDDE6), b = String.fromCharCode(65 + m[2].charCodeAt(1) - 0xDDE6), c = a + b;
            c = c === "GB" || c === "US" ? "EN" : c === "MX" ? "LAT" : c;
            if (out.indexOf(c) < 0) out.push(c);
        }
        return out;
    }
    /* The words of the release first (MULTI, VFF…), then the flags it shows */
    function languagesOf(t) {
        var out = [];
        [["MULTI", /\bmulti\b/i], ["VFF", /\b(true ?french|vff)\b/i], ["VF", /\b(vfq|vfi|vf2|vf|french)\b/i], ["VOSTFR", /\bvostfr\b/i], ["ES", /\b(castellano|spanish|espa[nñ]ol)\b/i],
         ["LAT", /\blatino\b/i], ["PL", /\b(polish|polski|lektor)\b/i], ["DE", /\b(german|deutsch)\b/i], ["TR", /\b(turkish|turkce)\b/i]].forEach(function (l) { if (l[1].test(t)) out.push(l[0]); });
        if (out.indexOf("VFF") >= 0) out = out.filter(function (x) { return x !== "VF"; });
        var fr = out.indexOf("VFF") >= 0 || out.indexOf("VF") >= 0;
        flags(t).forEach(function (c) { if (out.indexOf(c) < 0 && !(fr && c === "FR")) out.push(c); });
        return out;
    }
    function sizeOf(t) { var m = t.match(/(\d+(?:[.,]\d+)?)\s*(GB|GiB|MB|MiB|Go|Mo)\b/i); return m ? m[1].replace(",", ".") + " " + m[2].replace(/i?B$/i, "B").replace(/^G.*/i, "GB").replace(/^M.*/i, "MB") : ""; }
    function gigs(t) { var z = sizeOf(t), n = parseFloat(z); return !z ? 0 : /MB/.test(z) ? n / 1024 : n; }
    function score(x) {
        var t = textOf(x), q = qualityOf(t), n = 0;
        n += (x.lang = langScore(t));                                                      // (2.0) your audio and subtitle languages
        n += { "1080p": 15, "2160p": 11, "1440p": 12, "720p": 8, "576p": 3, "480p": 2, "360p": 0 }[q] || 4;
        if (x.s.url && !(x.s.behaviorHints || {}).proxyHeaders) n += 20;                    // plays at once (a debrid service's cached link…)
        if (/^debrid:/.test(x.link || "")) { var hc = x.ready = TV.debrid.ready(hashOf(x)); n += hc === true ? 20 : hc === false ? -25 : 8; }   // your debrid service has it, or fetches it first
        if (/\b(download|uncached|not cached)\b|⏳/i.test(String(x.s.name || "") + " " + String(x.s.title || ""))) n -= 25;    // the service has to fetch it first
        n += TV.codecBonus(t);                     // (2.1.3) Settings > Playback > Video Format; AV1 or HEVC this screen cannot decode: last
        if (/\b(cam|camrip|hdcam|ts|telesync|hdts)\b/i.test(t)) n -= 20;
        var g = gigs(t); if (g > 25) n -= 6; else if (g > 15) n -= 2;
        n += TV.formatBonus(t);                                                            // (2.0) Premium Formats First
        /* (2.1.2, #113, #96) a computer: its player has no Dolby sound (AC3, E-AC3/DDP, TrueHD, Atmos) nor DTS, a picture
           without sound, and no Dolby Vision (a "4K DV" release never started): another version first */
        if (TV.MSE_PLAYER) {
            if (/\b(e-?ac-?3|ac-?3|ddp?\+?(\d[ ._]\d)?|dd\+|true ?hd|dts(-?hd)?|atmos)\b/i.test(t)) n -= 14;
            if (/\b(dolby[ ._-]?vision|dovi)\b|(^|[ ._\-\[(])dv([ ._\-\])]|$)/i.test(t)) n -= 12;
        }
        // a torrent: more seeders, a faster start (Torrentio's 👤 count)
        if (x.s.infoHash && !x.s.url) { var sd = t.match(/👤\s*(\d+)/); n += sd ? Math.min(10, Math.round(Math.log(+sd[1] + 1) / Math.LN2)) : 0; if (sd && +sd[1] < 3) n -= 8; }
        return n;
    }
    /* (2.0) Your languages (Settings, Audio and Subtitles) choose the version by themselves: "Japanese sound, French
       subtitles" takes a release in Japanese with French subtitles (VOSTFR), "French" a French one (VFF, MULTI), "Original
       Version" the title's own language (TMDB's), so an episode is never chosen by hand. What a release speaks comes from
       its name and the flags the addon shows; the player then picks the tracks inside the file. */
    var AUD = {
        fr: /\b(true ?french|vff|vfq|vfi|vf2|vf|french|fran[cç]ais)\b|🇫🇷/i, en: /\b(english|eng)\b|🇬🇧|🇺🇸/i,
        es: /\b(castellano|espa[nñ]ol|spanish|esp|latino)\b|🇪🇸|🇲🇽/i, de: /\b(german|deutsch|ger)\b|🇩🇪/i,
        it: /\b(italian|italiano|ita)\b|🇮🇹/i, pt: /\b(portugu[eê]se?|portugu[eê]s|dublado|pt-?br)\b|🇵🇹|🇧🇷/i,
        ar: /\b(arabic|arabe)\b|🇸🇦|🇪🇬|🇦🇪/i, tr: /\b(turkish|t[uü]rk[cç]e)\b|🇹🇷/i, nl: /\b(dutch|nederlands)\b|🇳🇱/i,
        ru: /\b(russian|rus)\b|🇷🇺/i, ja: /\b(japanese|japonais|jap|jpn)\b|🇯🇵/i, ko: /\b(korean|kor)\b|🇰🇷/i,
        zh: /\b(chinese|mandarin|cantonese|chs|cht)\b|🇨🇳|🇹🇼|🇭🇰/i, hi: /\b(hindi)\b|🇮🇳/i, pl: /\b(polish|polski|lektor|dubbing ?pl)\b|🇵🇱/i
    };
    var SUB = {
        fr: /\b(vostfr|subfrench|sub ?french|french ?subs?|fr ?subs?|st ?fr)\b/i, en: /\b(e-?subs?|eng ?subs?|english ?subs?|subs? ?eng(lish)?)\b/i,
        es: /\b(vose|subespa[nñ]ol|subs? ?esp|subs? ?spa(nish)?|subtitulad[oa])\b/i, pt: /\b(legendad[oa]|pt ?subs?)\b/i,
        it: /\b(subita|subs? ?ita)\b/i, pl: /\b(napisy|pl ?subs?)\b/i, de: /\b(ger(man)? ?subs?|untertitel)\b/i,
        nl: /\b(nl ?subs?|dutch ?subs?)\b/i, ar: /\b(ar ?subs?|arabic ?subs?)\b/i, tr: /\b(tr ?subs?|turkish ?subs?|altyaz[ıi])\b/i,
        // (2.1, #92) the Nordic ones, as their releases write them ("SWESUB", "Nordic Subs"); only a boost when you chose them
        sv: /\b(swesubs?|swe ?subs?|swedish ?subs?|sv ?subs?|svensk ?text|nordic ?subs?)\b/i, da: /\b(dansubs?|dan ?subs?|danish ?subs?|nordic ?subs?)\b/i,
        no: /\b(norsubs?|nor ?subs?|norwegian ?subs?|nordic ?subs?)\b/i, fi: /\b(finsubs?|fin ?subs?|finnish ?subs?|nordic ?subs?)\b/i
    };
    var MULTI = /\bmulti\b(?![- ]?subs?)/i, MULTISUB = /\bmulti[- ]?subs?\b/i, DUAL = /\bdual[- ]?audio\b/i;
    var SUBBED = /\b(vost(fr)?|vose|subbed|legendad[oa]|subita|napisy|subfrench)\b/i;      // the original sound, with subtitles
    var origs = {}, origNow = "";
    function origLang(imdb, lang) { if (imdb && lang) origs[String(imdb).split(":")[0]] = lang; }
    function wants() {
        var p = TV.pref, a1 = p("audioLang") || "auto", a2 = p("audioLang2") || "none", s1 = p("subLang") || "auto", s2 = p("subLang2") || "off";
        var A = [a1, a2].map(function (c) { return c === "auto" ? TV.lang : c; }).filter(function (c) { return c && c !== "none"; });
        var S = [];
        if (s1 === "auto") { var first = A[0] === "orig" ? origNow : A[0]; if (first && first !== TV.lang) S.push(TV.lang); }
        else if (s1 !== "off") S.push(s1);
        if (s2 && s2 !== "off" && S.indexOf(s2) < 0) S.push(s2);
        return { A: A, S: S };
    }
    function prefSig() { return [TV.pref("audioLang"), TV.pref("audioLang2"), TV.pref("subLang"), TV.pref("subLang2"), TV.lang].join("|"); }
    function langScore(t) {
        var w = wants(), orig = origNow, has = {}, said = 0;
        Object.keys(AUD).forEach(function (c) { if (AUD[c].test(t)) { has[c] = 1; said++; } });
        var subbed = SUBBED.test(t), multi = MULTI.test(t), dual = DUAL.test(t);
        if (orig && subbed) has[orig] = 1;                                    // VOSTFR & co: the original sound
        if (orig && (multi || dual) && !has[orig]) has[orig] = 0.8;           // MULTI: the dub and the original
        if (multi && !said) has.fr = has.fr || 0.6;                           // MULTI on the French sites: French too
        if (dual && !has.en) has.en = 0.6;
        if (!said && !multi && !subbed && !dual) has[orig || "en"] = has[orig || "en"] || 0.5;   // nothing said: most often the original
        var n = 0, matched = false;
        w.A.forEach(function (c, i) {
            var v = c === "orig" ? (orig ? has[orig] || 0 : subbed ? 0.8 : !said ? 0.4 : 0) : has[c] || 0;
            if (v) { n += Math.round((i === 0 ? 30 : 18) * v); matched = true; }
        });
        if (!matched && (said || subbed)) n -= 12;                            // speaks another language than yours
        w.S.forEach(function (c, i) {
            if (SUB[c] && SUB[c].test(t)) n += i === 0 ? 14 : 8;
            else if (MULTISUB.test(t)) n += i === 0 ? 6 : 3;
        });
        return n;
    }
    function describe(x) {
        var t = textOf(x), bits = [], q = qualityOf(t), l = languagesOf(t), z = sizeOf(t);
        if (q) bits.push(q === "2160p" ? "4K" : q);
        // (2.0) IMAX, 70 mm, Dolby Vision, Atmos… as the release name says
        TV.formatsOf(t).forEach(function (f) { bits.push(f === "Dolby Vision" ? "DV" : f); });
        if (l.length) bits.push(l.slice(0, 4).join(" "));
        if (z) bits.push(z);
        var from = String(x.s.name || x.addon || "").replace(/\s*\n\s*/g, " ").replace(/\b(2160p|4k|uhd|1080p|720p|480p)\b/ig, "").replace(/\s{2,}/g, " ").trim();
        if (/^debrid:/.test(x.link || "")) from = (from ? from + " " : "") + TV.debrid.tag(hashOf(x));
        else if (x.s.infoHash && !x.s.url) from = (from ? from + " " : "") + "(torrent)";
        bits.push(from || x.addon || "Stremio");
        return bits.join(" · ");
    }
    /* ---------- (2.0, n°25) Settings > Addons > Stream Filters ----------
       The versions you never want, out of the lists and never played by themselves: above a quality, cinema copies
       (CAM, TS, screener), above a size, Dolby Vision (a Samsung screen shows some copies green and purple), or with a
       word you name. Your playlists' versions are not filtered. Versions shows what was left out, to play it anyway. */
    var QN = { "360p": 1, "480p": 2, "576p": 3, "720p": 4, "1080p": 5, "1440p": 6, "2160p": 7 };
    var CAM = /\b(cam|camrip|hdcam|ts|telesync|hdts|tc|hdtc|telecine|scr|screener|dvdscr)\b/i;
    function filt() {
        var p = TV.pref, w = String(p("streamNoWords") || "").toLowerCase().split(/[,;]+/).map(function (x) { return x.trim(); }).filter(Boolean);
        return { q: QN[p("streamMaxQ")] || 0, cam: !!p("streamNoCam"), gb: +p("streamMaxGB") || 0, dv: !!p("streamNoDV"), words: w };
    }
    function filterSig() { var f = filt(); return [f.q, f.cam, f.gb, f.dv, f.words.join(",")].join("|"); }
    function filtersOn() { var f = filt(); return !!(f.q || f.cam || f.gb || f.dv || f.words.length); }
    function blocked(x, f) {
        var t = textOf(x), q;
        if (f.cam && CAM.test(t)) return true;
        if (f.q && (q = qualityOf(t)) && QN[q] > f.q) return true;
        if (f.gb) { var g = gigs(t); if (g && g > f.gb) return true; }
        if (f.dv && TV.formatsOf(t).indexOf("Dolby Vision") >= 0) return true;
        if (f.words.length) { var low = t.toLowerCase(); if (f.words.some(function (w) { return low.indexOf(w) >= 0; })) return true; }
        return false;
    }
    function filterPage(choose, redraw) {
        var p = TV.pref, f = filt();
        function pick(label, key, list) { var cur = String(p(key) || ""), v = list.filter(function (o) { return o[0] === cur; })[0] || list[0];
            return { label: label, value: v[1], acc: "chevron", run: function () { choose(label, key, list); } }; }
        function tog(label, key, desc) { return { label: label, value: p(key) ? T("On") : T("Off"), desc: desc, run: function () { TV.setPref(key, !p(key)); redraw(); } }; }
        var rows = [
            tog(T("Hide Cinema Copies"), "streamNoCam", T("Copies filmed in a cinema or from a screener (CAM, TS, TC, SCR): the picture and the sound are poor.")),
            pick(T("Highest Quality"), "streamMaxQ", [["", T("Any")], ["2160p", "4K"], ["1080p", "1080p"], ["720p", "720p"]]),
            pick(T("Largest Size"), "streamMaxGB", [["", T("Any")], ["2", "2 GB"], ["5", "5 GB"], ["10", "10 GB"], ["20", "20 GB"], ["40", "40 GB"]]),
            tog(T("Hide Dolby Vision"), "streamNoDV", TV.TIZEN ? T("Samsung screens don't show Dolby Vision: some of these copies come out green and purple.")
                                                               : T("For a screen that doesn't show Dolby Vision: some of these copies come out green and purple.")),
            { label: T("Words to Leave Out"), value: f.words.length ? f.words.join(", ") : T("No Words"), acc: "chevron",
              desc: T("A version whose name has one of these words is left out. Separate them with commas: 3D, HC, KORSUB."),
              run: function () { TV.prompt({ title: T("Words to Leave Out"), placeholder: "3D, HC, KORSUB", value: p("streamNoWords") || "", onDone: function (v) { TV.setPref("streamNoWords", String(v || "").trim()); redraw(); } }); } }
        ];
        return { title: T("Stream Filters"), icon: "quality", desc: T("The versions of your addons you never want: out of the lists, never played by themselves. Your playlists' versions are not filtered."),
                 rows: rows, rebuild: function () { return filterPage(choose, redraw); } };
    }

    var picks = TV.load("stremioPicks", {}) || {}, chosen = {}, cache = {}, flying = {};
    /* (3.1, Reddit) The same source for the next episode, and when you come back to a title.
       picks: for a series (or a movie chosen by hand), the kind of version: its addon, its name and Stremio's bingeGroup,
       and, as many versions of one addon have the same name, its quality (q), its languages (l) and the words of its
       release (w: the numbers, an episode's own, left out). low: chosen by hand though another spoke your languages better.
       copies: the very copy of what you began (10 s of it watched), on this screen. */
    var copies = TV.load("stremioCopies", {}) || {}, taken = {}, real = {};
    function release(x) { return textOf(x).replace(/👤\s*\d+/g, " "); }                   // without the seeders, another number each time
    function wordsOf(x) {
        var seen = {}, l = release(x).toLowerCase().split(/[^a-z0-9\u00c0-\ud7ff]+/).filter(function (w) {
            if (w.length < 2 || seen[w] || /^\d+$/.test(w) || /^s\d+(e\d+)?$|^e\d+$/.test(w) || /^\d+x\d+$/.test(w)) return false;
            return (seen[w] = true);
        });
        return l.length > 14 ? l.slice(0, 4).concat(l.slice(-10)) : l;
    }
    function kindOfVersion(x) {
        var t = textOf(x);
        return { g: (x.s.behaviorHints || {}).bingeGroup || "", a: x.addon, n: String(x.s.name || ""), q: qualityOf(t), l: languagesOf(t).join(" "), w: wordsOf(x).join(" ").slice(0, 110) };
    }
    function remember(key, x, auto, low) {
        var k = Object.keys(picks);
        if (k.length > 200 && !picks[key]) delete picks[k[0]];
        picks[key] = kindOfVersion(x);
        if (auto) { picks[key].auto = 1; picks[key].sig = prefSig(); }
        if (low) picks[key].low = 1;
        TV.save("stremioPicks", picks);
    }
    function mark(t) { var h = 5381; for (var i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
    // one copy, told from the others: a torrent's file, a file's name, else everything the addon says of it (its link may change each time)
    function copyKey(x) {
        var s = x.s, h = s.behaviorHints || {};
        if (s.infoHash) return "t" + String(s.infoHash).toLowerCase().slice(0, 16) + ":" + (s.fileIdx === undefined || s.fileIdx === null ? "" : s.fileIdx);
        return "n" + mark(x.addon + "|" + (h.filename ? h.filename + "|" + (h.videoSize || "") : release(x)));
    }
    function isCopy(x, k) { return copyKey(x) === k || (x.alts || []).some(function (y) { return isCopy(y, k); }); }
    function realUrl(url) { return real[url] || url; }
    function showOf(url) { var u = parseUrl(realUrl(url)); return u && u.type === "series" ? u.id.split(":")[0] : ""; }
    /* What plays was watched long enough to be begun: this copy again next time (js/osd.js tell, through libWatch) */
    function keepCopy(url, pos) {
        var t = taken[url];
        if (!t || t.kept || !(pos >= TV.data.BEGUN) || TV.privateSession) return;
        t.kept = true;
        var u = realUrl(url), k = Object.keys(copies);
        delete copies[u];
        if (k.length > 150) delete copies[k[0]];
        copies[u] = { k: t.key, sig: prefSig() };
        TV.save("stremioCopies", copies);
    }
    /* Another version chosen, or back to the playlist's: the copies of that title begun before count no more (all of a series' episodes) */
    function dropCopies(url) {
        var show = showOf(url), any = false;
        Object.keys(copies).forEach(function (k) { if (k === realUrl(url) || (show && showOf(k) === show)) { delete copies[k]; any = true; } });
        if (any) TV.save("stremioCopies", copies);
    }
    function parseUrl(url) {
        var m = String(url).match(/^stremio:([^:]+):(movie|series):(.+)$/);
        if (!m) return null;
        return { src: src0(m[1]), type: m[2], id: decodeURIComponent(m[3]) };
    }
    /* A title's versions, the best first (asked again after 10 minutes: a debrid link does not last) */
    function finish(r, type, id, src) {
        origNow = origs[String(id).split(":")[0]] || "";
        // every version kept (allP, allO): a filter changed in Settings puts them back without asking the addons again
        if (!r.allP) { r.allP = once(r.playable); r.allO = once(r.others || []); }
        r.allP.forEach(function (x) { x.score = score(x); x.label = describe(x); x.formats = TV.formatsOf(textOf(x)); });
        r.allP.sort(function (a, b) { return b.score - a.score || a.order - b.order; });
        r.allO.forEach(function (x) { x.score = score(x); x.label = describe(x); });
        r.allO.sort(function (a, b) { return b.score - a.score || a.order - b.order; });
        var f = filt(), hid = [];
        function keep(x) { if (blocked(x, f)) { hid.push(x); return false; } return true; }
        r.playable = r.allP.filter(keep);
        r.others = r.allO.filter(keep);
        r.hidden = hid;
        r.showKey = type === "series" ? id.split(":")[0] : "";
        r.noServer = !serverOf(src);
        return r;
    }
    /* onPart(r): the versions so far, as each addon answers (the title's page fills its Versions as they come) */
    function versions(url, onPart) {
        var u = parseUrl(url);
        if (!u) return Promise.reject(new Error("bad Stremio address"));
        if (!u.src) return Promise.reject(new Error(T("This playlist is no longer there.")));
        // known by its TMDB id only: Stremio's addons want its IMDb id
        if (/^tmdb:/.test(u.id)) return imdbOf(u.type, u.id.slice(5)).then(function (imdb) {
            if (!imdb) return { playable: [], others: [], any: false, showKey: "", noServer: !serverOf(u.src) };
            return versions(real[url] = "stremio:" + u.src.id + ":" + u.type + ":" + encodeURIComponent(imdb), onPart);
        });
        var c = cache[url];
        if (c && Date.now() - c.at < 600000) {
            if (c.sig !== prefSig() + "#" + filterSig() || c.orig !== (origs[String(u.id).split(":")[0]] || "")) { finish(c.r, u.type, u.id, u.src); c.sig = prefSig() + "#" + filterSig(); c.orig = origNow; }
            return Promise.resolve(c.r);
        }
        // (2.0) asked once at a time: the next episode prepared, then played, waits for the same answers
        var f = flying[url];
        if (f && !onPart) f.hold = true;
        if (f) { if (onPart) { f.cbs.push(onPart); if (f.last) { try { onPart(f.last); } catch (e) {} } } return f.p; }
        f = flying[url] = { cbs: onPart ? [onPart] : [], last: null, hold: !onPart };
        f.p = engine(false).then(function () { return streams(u.src, u.type, u.id, function (p) {
            f.last = finish(p, u.type, u.id, u.src);
            f.cbs.forEach(function (cb) { try { cb(f.last); } catch (e) {} });
        }); }).then(function (r) {
            var hs = r.playable.filter(function (x) { return /^debrid:/.test(x.link); }).map(hashOf);
            if (!hs.length) return r;
            return Promise.race([TV.debrid.check(hs), wait(3500)]).then(function () { return r; });
        }).then(function (r) {
            finish(r, u.type, u.id, u.src);
            if (flying[url] !== f) return r;                       // left before its end: not all of them, not kept
            noteHas(u.type, u.id, r);
            cache[url] = { at: Date.now(), r: r, sig: prefSig() + "#" + filterSig(), orig: origNow };
            delete flying[url];
            return r;
        }, function (e) { if (flying[url] === f) delete flying[url]; throw e; });
        return f.p;
    }
    /* (2.5.9, #84) The title's page is closed: its Nuvio providers stop, unless something else waits for the same search
       (Play, the next episode prepared). onPart: what the page gave versions() */
    function leave(url, onPart) {
        var f = flying[url], u = f && parseUrl(url);
        if (!f || !u) return;
        f.cbs = f.cbs.filter(function (cb) { return cb !== onPart; });
        if (f.hold || f.cbs.length || !TV.nuvio || !TV.nuvio.stop) return;
        delete flying[url];
        if (!TV.nuvio.stop(u.type, u.id)) flying[url] = f;          // none of them: the addons' answers are still good to keep
    }
    /* The version chosen on the title's page: played now, and next time for this title */
    function choose(url, x) {
        // (3.1) chosen while other addons were still searching (nothing in the cache yet): kept for the series all the same
        var u = realUrl(url), show = showOf(url), f = flying[u], r = cache[u] ? cache[u].r : f && f.last, best = r && r.playable[0], low = !!best && best.lang > x.lang + 5;
        chosen[url] = x.link;
        dropCopies(url);
        taken[url] = { link: x.link, key: copyKey(x) };
        if (show) remember(show, x, false, low);
        else { remember("t:" + url, x, false, low); if (u !== url) remember("t:" + u, x, false, low); }
    }
    /* (3.1) it never started: not kept as the copy to come back to (js/osd.js) */
    function failed(url) {
        delete taken[url];
        if (copies[realUrl(url)]) { delete copies[realUrl(url)]; TV.save("stremioCopies", copies); }
    }
    // the version chosen, else the one that plays, else the one Play will take (the menus' tick was on the first of the list)
    function chosenOf(url) {
        if (chosen[url]) return chosen[url];
        var u = realUrl(url), t = taken[url], r = cache[u] ? cache[u].r : flying[u] && flying[u].last, l = r ? r.playable : [];
        if (!l.length) return "";
        return t && l.some(function (x) { return x.link === t.link; }) ? t.link : take(r, u).x.link;
    }
    /* Stremio for every title: the linked account, a title's Stremio address from its IMDb id (a movie "tt…", an episode
       "tt…:season:episode"), and whether a Stremio version was chosen for it (Play then takes it before the playlist's) */
    // a Stremio account switched off in Settings (#58) counts as none: no streams, no titles of its addons
    function account() { return TV.data.sources().filter(function (x) { return x.type === "stremio" && !x.off && TV.data.forProfile(x) && (x.authKey || x.local) && (x.addons || []).length; })[0] || null; }
    function urlFor(type, id) { var a = account(); return a && id ? "stremio:" + a.id + ":" + type + ":" + encodeURIComponent(id) : ""; }
    function prefers(url) { return !!url && !!(chosen[url] || picks["t:" + url]); }
    function isPick(url, x) {
        if (chosen[url]) return chosen[url] === x.link;
        var p = picks["t:" + url];
        return !!p && named(x, p) > 0;
    }
    /* Back to the playlist's version for this title */
    function forget(url) { delete chosen[url]; delete taken[url]; dropCopies(url); if (picks["t:" + url]) { delete picks["t:" + url]; TV.save("stremioPicks", picks); } }
    /* A series' episodes as Stremio knows them (Cinemeta's), for the ones your playlist misses */
    function episodes(imdb) {
        var a = account();
        if (!a || !imdb) return Promise.resolve([]);
        return metaOf(a, "series", imdb).then(function (m) {
            return ((m && m.videos) || []).filter(function (v) { return v && v.id && v.season !== undefined && v.season !== null && +v.season > 0; }).map(function (v) {
                return { id: "st:" + v.id, season: +v.season, episode: +(v.episode || v.number || 0), title: v.title || v.name || "", url: "stremio:" + a.id + ":series:" + encodeURIComponent(v.id),
                         image: v.thumbnail || "", plot: v.overview || v.description || "", released: v.released || "" };
            });
        }, function () { return []; });
    }
    function pickFor(r, url) {
        var p = (r.showKey && picks[r.showKey]) || picks["t:" + url];
        return p && p.auto && p.sig !== prefSig() ? null : p;
    }
    /* (3.1) Of the versions of that kind, the nearest to the one kept (they were all "Addon 1080p": the first came, not
       yours). None has its name any more: that addon's version of the same quality and mostly the same words */
    function likeness(x, p) {
        if (!p.w) return 0;
        var own = p.w.split(" "), w = wordsOf(x);
        return own.filter(function (o) { return w.indexOf(o) >= 0; }).length / own.length;
    }
    function sameAs(list, p) {
        var best = null, top = -1, near = -1;
        list.forEach(function (x) {
            var n = named(x, p), t = textOf(x), like = 0, k = 0;
            if (n < top || (!n && !(p.w && x.addon === p.a && qualityOf(t) === p.q))) return;
            if (p.w) { like = likeness(x, p); k = (qualityOf(t) === p.q ? 2 : 0) + (languagesOf(t).join(" ") === p.l ? 1 : 0) + like * 3; }
            if (!n && like < 0.5) return;
            if (n > top || (n === top && k > near + 0.001)) { best = x; top = n; near = k; }
        });
        return best;
    }
    /* What Play takes: { x: the version, how: "copy" | "kind" | "best" } */
    function take(r, url) {
        var list = r.playable, c = copies[url], p = pickFor(r, url), x = null;
        if (c && c.sig === prefSig()) x = list.filter(function (y) { return isCopy(y, c.k); })[0];
        if (x) return { x: x, how: "copy" };
        x = p && sameAs(list, p);
        // the same kind of release, unless another one speaks your languages better (this episode's copy of it is dubbed), and it was not you who chose it so
        if (x && !p.low && list[0].lang > x.lang + 5) return { x: list[0], how: "best", tongue: true };
        return x ? { x: x, how: "kind" } : { x: list[0], how: "best" };
    }
    function resolve(url) {
        if (chosen[url]) { if (taken[url]) taken[url].kept = false; return finalLink(chosen[url]); }
        var u = parseUrl(url);
        if (u && u.src && /^tmdb:/.test(u.id)) return imdbOf(u.type, u.id.slice(5)).then(function (imdb) {
            if (!imdb) throw reason(T("Your Stremio addons found nothing that plays on a TV for this title."));
            var to = real[url] = "stremio:" + u.src.id + ":" + u.type + ":" + encodeURIComponent(imdb);
            return resolve(to).then(function (l) { taken[url] = taken[to]; return l; });
        });
        // (2.0) what plays is taken as soon as it is there: the version chosen before for this series as soon as its
        // addon answers, else the best one after 4 s; a slow addon (WebStreamrMBG: 15 s, then HTTP 504) no longer
        // holds the episode back
        var early = null, t0 = Date.now(), timer = null;
        var go = new Promise(function (res) { early = res; });
        var last = null;
        function part(r) {
            last = r;
            if (r.playable.length && take(r, url).how !== "best") { early(r); return; }
            if (r.playable.length && !timer) timer = setTimeout(late, Math.max(0, 4000 - (Date.now() - t0)));
        }
        /* (3.1) 4 s, and the addon this series plays from has not answered: it is waited for, 9 s in all (another source came
           each time it was a little slow). Not once it has answered, with nothing or with an error */
        function late() {
            var p = pickFor(last, url);
            if (p && last.left && last.left.indexOf(p.a) >= 0 && Date.now() - t0 < 9000) { timer = setTimeout(late, 300); return; }
            early(last);
        }
        var full = versions(url, part);
        full.then(function () { clearTimeout(timer); }, function () { clearTimeout(timer); });
        return Promise.race([full, go]).then(function (r) {
            if (r === last && r !== null) TV.log("stremio: playing without waiting for the slower addons");
            var list = r.playable;
            if (!list.length) {
                if (r.hidden && r.hidden.length) throw reason(T("Your stream filters leave out every version of this title ({n}). Settings, Addons, Stream Filters.", { n: r.hidden.length }));
                // (2.4.3) a list with only the first two addons (Cinemeta, OpenSubtitles: titles and subtitles, nothing to
                // play): said so, with what to do (report GE758N: "movies and series don't start")
                if (!r.any && !mayPlay(parseUrl(url) && parseUrl(url).type)) throw reason(noPlayText());
                throw reason(r.any && r.noServer ? T("Your Stremio addons only found torrents. Set a Stremio streaming server in this playlist's settings to play them.")
                                                    : T("Your Stremio addons found nothing that plays on a TV for this title."));
            }
            // the copy begun, else the kind chosen before for this series (its next episodes) or this movie, when it is there again
            var p = pickFor(r, url), w = take(r, url), x = w.x;
            if (w.tongue) TV.log("stremio: a version in your languages instead of the usual one");
            // (one kept by an older version of APL TV: its quality and its words too, from now on)
            if (r.showKey && (!p || (w.how === "kind" && p.w === undefined))) remember(r.showKey, x, !p || !!p.auto, !!p && !!p.low);
            taken[url] = { link: x.link, key: copyKey(x) };
            TV.log("stremio: " + list.length + " versions, playing " + x.label + (w.how === "copy" ? " (the same as last time)" : w.how === "kind" ? " (the usual source)" : p ? " (the usual source is not there)" : ""));
            return finalLink(x.link);
        });
    }

    /* (3.0) js/instant.js: what resolve() above will need, before OK: the versions found, and for a title you started
       already, your debrid service's link of the one Play takes (a new title only looked at adds nothing to your account
       there). Nothing is chosen or remembered here, no engine starts. Answers with the link when it is a plain one, else "" */
    function ahead(url, part, begun) {
        return versions(url, part).then(function (r) {
            var x = r.playable.length ? take(r, realUrl(url)).x : null, l = chosen[url] || (x && x.link) || "";
            if (/^debrid:/.test(l)) return begun ? finalLink(l) : "";
            return /^https?:/.test(l) && !isLocalLink(l) && !isOwnLink(l) ? l : "";
        });
    }

    /* (2.0) the torrent engine changed (Settings): the versions and what plays are asked again */
    function reset() { cache = {}; Object.keys(has).forEach(function (k) { if (!has[k][0]) delete has[k]; }); keepSoon(); }
    /* (2.1.1, #84) a title's streams asked again (Search Your Addons Again: a link gone since), and the ones already found
       for it, for the player (another one from the same moment) */
    function uncache(url) { delete cache[url]; if (TV.nuvio && TV.nuvio.again) TV.nuvio.again(); }
    function foundFor(url) { return cache[url] ? cache[url].r : null; }
    /* ---------- (2.1.1) your Stremio account's library: the same Continue Watching in Stremio and APL TV ----------
       What you watch from your Stremio account's streams goes to its library, Stremio's own way (a title you never
       added is kept "temp": it shows in Continue Watching only): where you are, at most once a minute, and when the
       video stops. When Home opens (at most once a minute), what the library says you are watching comes back: on the
       title APL TV played it from (noted in "stremioLib"), or as a title of its own played from your addons. IMDb
       titles only (tt…), the ids Stremio's apps know. Not for a list of addons without an account. */
    var LIB_MS = 60000, LIB_FAIL_MS = 600000, libAt = 0, libMap = TV.load("stremioLib", {}) || {}, libLast = {}, libItems = {};
    function libSrc() { var a = account(); return a && a.authKey ? a : null; }
    function libIdOf(url) {
        var m = String(url || "").match(/^stremio:([^:]+):(movie|series):(.+)$/), id = m ? decodeURIComponent(m[3]) : "";
        if (!m || !/^tt\d+/.test(id)) return null;
        return { src: m[1], type: m[2], id: id.split(":")[0], video: id };
    }
    function libLabel(video) { var p = String(video).split(":"); return p.length >= 3 ? T("S{s} E{e}", { s: +p[1], e: +p[2] }) : ""; }
    function libWatch(v, event, pos, dur) {
        // (3.1) watched for 10 s from where it started: begun
        if (v && event !== "start") keepCopy(v.url, Math.abs((pos || 0) - (v.start || 0)));
        var a = libSrc(), w = v && v.item && libIdOf(v.url);
        if (!a || !w || w.src !== a.id || event === "start") return;
        var now = Date.now(), last = libLast[w.video] || 0;
        if (event === "progress" && now - last < 60000) return;
        libLast[w.video] = now;
        // where APL TV played it from, so what Stremio says later comes back to the same title
        var k = Object.keys(libMap);
        if (k.length > 300) delete libMap[k[0]];
        libMap[w.video] = { k: v.resumeKey, i: v.item.id, e: v.ep ? v.ep.id : null, l: v.ep ? v.sub || "" : "" };
        TV.save("stremioLib", libMap);
        (libItems[w.id] ? Promise.resolve([libItems[w.id]]) : api("datastoreGet", { authKey: a.authKey, collection: "libraryItem", ids: [w.id], all: false })).then(function (r) {
            var old = (r && r[0]) || null, st = (old && old.state) || {}, iso = new Date(now).toISOString();
            var ms = Math.max(0, Math.round((pos || 0) * 1000)), dms = Math.round((dur || 0) * 1000), done = event === "stop" && dms > 0 && ms >= dms * 0.9;
            var it = old ? JSON.parse(JSON.stringify(old)) : { _id: w.id, name: v.item.title || v.item.name || "", type: w.type, poster: /^https?:/.test(v.item.poster || "") ? v.item.poster : "",
                posterShape: "poster", removed: true, temp: true, _ctime: iso, behaviorHints: { defaultVideoId: w.type === "movie" ? w.id : null, featuredVideoId: null, hasScheduledVideos: false } };
            var spent = last ? Math.min(now - last, 120000) : 0;
            it.state = { lastWatched: iso, timeWatched: (st.video_id === w.video ? st.timeWatched || 0 : 0) + spent, timeOffset: done ? 0 : ms, overallTimeWatched: (st.overallTimeWatched || 0) + spent,
                         timesWatched: (st.timesWatched || 0) + (done ? 1 : 0), flaggedWatched: done && w.type === "movie" ? 1 : st.flaggedWatched || 0, duration: dms || st.duration || 0,
                         video_id: w.video, watched: st.watched || "", noNotif: !!st.noNotif };
            it._mtime = iso;
            libItems[w.id] = it;
            return api("datastorePut", { authKey: a.authKey, collection: "libraryItem", changes: [it] });
        }).then(function () { if (event === "stop") TV.log("stremio library: where you stopped noted"); }, function (e) { TV.log("stremio library: not noted (" + ((e && e.message) || e) + ")"); });
    }
    function libFresh() {
        var a = libSrc();
        if (!a || Date.now() - libAt < LIB_MS) return Promise.resolve(false);
        var asOf = libAt = Date.now();
        return api("datastoreGet", { authKey: a.authKey, collection: "libraryItem", ids: [], all: true }).then(function (list) {
            var seen = [];
            (list || []).forEach(function (x) {
                if (!x || !/^tt\d+$/.test(x._id || "") || (x.type !== "movie" && x.type !== "series")) return;
                libItems[x._id] = x;
                var st = x.state || {}, at = Date.parse(st.lastWatched || "") || 0;
                if (!at) return;
                var video = st.video_id || x._id, pos = Math.round((st.timeOffset || 0) / 1000), dur = Math.round((st.duration || 0) / 1000);
                var mine = libMap[video], cw = pos > 0 && (!x.removed || x.temp);           // cw: in Stremio's Continue Watching
                if (!mine && !cw) return;
                var key, item, ep = null, label = "";
                if (mine) { key = mine.k; item = mine.i; ep = mine.e; label = mine.l; }
                else {
                    // a title of its own, played from your addons, kept like the ones of their search
                    var it = TV.data.addVirtual(itemOf(a, { id: x._id, name: x.name || "", poster: x.poster || "", background: x.background || undefined, year: x.year }, x.type, a.id + ":library", 0));
                    item = it.id;
                    if (TV.data.keepVirtual) TV.data.keepVirtual(item);
                    if (x.type === "series") { ep = video; key = item + "|" + video; label = libLabel(video); } else key = item;
                }
                var e = { key: key, at: at, item: item, ep: ep, asOf: asOf };
                if (pos > 0) { e.pos = pos; e.dur = dur; if (label) e.epLabel = label; }
                // finished there: only the title APL TV has gets its tick (nothing is taken away: Stremio keeps no trace
                // of a video stopped at its start)
                else if (st.flaggedWatched || st.timesWatched > 0 || x.type === "series") { e.pos = dur || 1; e.dur = dur || 1; e.done = true; e.onlyKnown = true; }
                else return;
                seen.push(e);
                if (x.type === "series" && pos > 0) seen.push({ key: item, at: at, item: item, ep: ep, pos: pos, dur: dur, epLabel: label, series: true });
            });
            if (seen.length) TV.log("stremio library: " + seen.length + " resume points read");
            return seen.length && TV.data.syncResumes ? TV.data.syncResumes(seen) : false;
        }).catch(function (e) { libAt = Date.now() + LIB_FAIL_MS - LIB_MS; TV.log("stremio library: not read (" + ((e && e.message) || e) + ")"); return false; });
    }

    TV.stremio = { ahead: ahead, byAddon: byAddon, libWatch: libWatch, libFresh: libFresh, uncache: uncache, foundFor: foundFor, reset: reset, filterPage: filterPage, filtersOn: filtersOn, load: load, seriesInfo: seriesInfo, info: info, resolve: resolve, versions: versions, leave: leave, choose: choose, chosen: chosenOf,
                   link: { create: linkCreate, read: linkRead }, user: user, serverOf: serverOf, engine: engine, engineReady: engineReady, stremioInstalled: stremioInstalled, openStremio: openStremio,
                   addons: addons, install: install, remove: remove, move: move, catalog: catalog, kinds: kinds, configurable: configurable,
                   configureUrl: configureUrl, isAddonUrl: isAddonUrl, addonUrl: addonUrl, search: search, page: page,
                   account: account, failed: failed, isLocal: isLocal, urlFor: urlFor, prefers: prefers, isPick: isPick, forget: forget, episodes: episodes,
                   imdbOf: imdbOf, imdbByName: imdbByName, knownHas: knownHas, origLang: origLang, langScore: langScore,
                   wantHas: wantHas, wantHasImdb: wantHasImdb, onHas: onHas, isReason: function (s) { return !!said && s === said; }, mayPlay: mayPlay,
                   // (2.4, #128) an addon's own JSON (js/ytaddon.js: the YouTube addon's channels and videos)
                   addonJSON: function (a, path, ms) { return getJSON(addonBase(a.url) + path, ms || 15000); } };
})(window);

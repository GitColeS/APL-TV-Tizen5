/* ============================================================
   imgcache.js (2.4, #136): the covers and pictures of the cards kept
   on the screen (its own IndexedDB base, "apltv-img"). A picture seen
   once shows at once the next time, even after a restart, without
   asking the provider or TMDB again. Its size has a limit (smaller on
   a small TV); the pictures not seen for the longest time go first,
   and the ones not seen for 30 days at the start. A picture whose
   server doesn't let the app read it (no CORS, in a web browser) is
   only shown, as before. Settings > Movie and Series Information >
   Picture Cache shows its size and clears it. Not in a web browser:
   it keeps the pictures itself, and TMDB's can't be read from a page
   there (no CORS), only shown.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV;
    var DB = "apltv-img", PICS = "pics", INFO = "info", MAX_AGE = 30 * 86400000;
    // a small TV (Light Mode's), a TV, a computer or a phone
    var LIMIT = TV.SMALL ? 40e6 : (TV.TIZEN || TV.WEBOS || (TV.ANDROID && !TV.TOUCH)) ? 80e6 : 150e6;
    var db = null, opening = null, off = (TV.WEB && !global.APL_IMGCACHE_TEST) || !global.indexedDB || !global.fetch || !global.URL || !URL.createObjectURL;
    var info = {}, total = 0, count = 0, dirty = {}, saveTimer = null, noCors = {}, busy = {}, stats = { hit: 0, got: 0, kept: 0, mem: 0 };
    /* (2.4.2, #149) the pictures shown lately, also in memory (their blob: addresses, kept here, let go the oldest first
       past MEM bytes): a card made again gets the same picture at once, without reading the base again nor decoding a
       new copy. A kids profile's Home is made again as the titles for its age come in, and every cover came again. */
    var MEM = TV.SMALL ? 6e6 : (TV.TIZEN || TV.WEBOS || (TV.ANDROID && !TV.TOUCH)) ? 12e6 : 24e6;
    var mem = {}, memList = [], memBytes = 0;
    function remember(url, blob, size) {
        if (mem[url]) return mem[url].u;
        var u = URL.createObjectURL(blob);
        mem[url] = { u: u, n: size }; memList.push(url); memBytes += size;
        while (memBytes > MEM && memList.length > 1) forget(memList.shift());
        return u;
    }
    function forget(url) {
        var x = mem[url];
        if (!x) return;
        delete mem[url]; memBytes -= x.n;
        setTimeout(function () { URL.revokeObjectURL(x.u); }, 10000);      // a picture still loading it has the time to
    }
    function recall(url) {
        var x = mem[url], i;
        if (!x) return null;
        if ((i = memList.indexOf(url)) >= 0 && i < memList.length - 1) { memList.splice(i, 1); memList.push(url); }
        return x.u;
    }

    function open() {
        if (off) return Promise.resolve(null);
        if (db) return Promise.resolve(db);
        if (opening) return opening;
        opening = new Promise(function (res) {
            // (2.4.2, #149) db only once what is kept has been read (below): a cover asked in between found the list
            // empty and came from the network again, then the list read over the ones kept meanwhile
            var done = false, finish = function (d) { if (done) return; done = true; if (!d) off = true; res(d); };
            try {
                var rq = global.indexedDB.open(DB, 1);
                rq.onupgradeneeded = function () { var d = rq.result; if (!d.objectStoreNames.contains(PICS)) d.createObjectStore(PICS); if (!d.objectStoreNames.contains(INFO)) d.createObjectStore(INFO); };
                rq.onsuccess = function () { finish(rq.result); };
                rq.onerror = rq.onblocked = function () { finish(null); };
            } catch (e) { finish(null); }
            setTimeout(function () { finish(null); }, 4000);
        }).then(function (d) {
            if (!d) return null;
            // what is kept: { url: [bytes, last seen] }, read once
            return new Promise(function (res) {
                try {
                    var tx = d.transaction(INFO, "readonly"), st = tx.objectStore(INFO), rq = st.get("all");
                    rq.onsuccess = function () { info = rq.result || {}; res(d); };
                    rq.onerror = function () { res(d); };
                } catch (e) { res(d); }
            });
        }).then(function (d) {
            if (!d) return null;
            db = d;
            total = 0; count = 0;
            var now = Date.now(), old = [];
            Object.keys(info).forEach(function (u) { var x = info[u]; if (!x || now - x[1] > MAX_AGE) old.push(u); else { total += x[0]; count++; } });
            if (old.length) drop(old);
            if (total > LIMIT) trim();
            /* (2.4.2) at most a quarter of the room this screen gives the app (core.js TV.storageRoom): the covers no
               longer take the room of the catalog (a Samsung S90D's storage full, crash report of 2.4.1) */
            if (TV.storageRoom) TV.storageRoom().then(function (s) { if (s) { LIMIT = Math.max(5e6, Math.min(LIMIT, Math.round(s.quota * 0.25))); if (total > LIMIT) trim(); } });
            return d;
        });
        return opening;
    }
    function tx(store, mode) { return db.transaction(store, mode).objectStore(store); }
    /* (2.4.2, #149) what is kept, written 4 s after a change at most. Each cover shown put it off again: on a Home made
       again and again (a kids profile's) it was never written before the app closed, and the next start knew none of
       the new pictures (downloaded again). Written at once too when the app goes away. */
    function saveInfo() {
        if (!saveTimer) saveTimer = setTimeout(saveNow, 4000);
    }
    function saveNow() {
        clearTimeout(saveTimer); saveTimer = null;
        if (!db) return;
        try { tx(INFO, "readwrite").put(info, "all"); } catch (e) {}
        dirty = {};
    }
    function leaving() { if (saveTimer) saveNow(); }
    try {
        global.document.addEventListener("visibilitychange", function () { if (global.document.hidden) leaving(); });
        global.addEventListener("pagehide", leaving);
        global.addEventListener("beforeunload", leaving);
    } catch (e) {}
    function drop(urls) {
        if (!db || !urls.length) return;
        try {
            var st = tx(PICS, "readwrite");
            urls.forEach(function (u) { var x = info[u]; if (x) { total -= x[0]; count--; } delete info[u]; st.delete(u); });
        } catch (e) {}
        saveInfo();
    }
    // past its limit: the pictures not seen for the longest time go, down to 80 %
    function trim() {
        var list = Object.keys(info).sort(function (a, b) { return info[a][1] - info[b][1]; }), out = [], t = total;
        for (var i = 0; i < list.length && t > LIMIT * 0.8; i++) { t -= info[list[i]][0]; out.push(list[i]); }
        drop(out);
        TV.log("picture cache: " + out.length + " old pictures let go, " + Math.round(total / 1e6) + " MB kept");
    }
    function hostOf(u) { var m = /^https?:\/\/([^\/]+)/i.exec(u); return m ? m[1] : ""; }

    /* A picture's address for an <img>: the one kept here (a blob: address), else it is downloaded once by fetch, kept, and
       shown from what came. null: show the address itself (not cacheable here). (2.4.2) The blob: addresses are this
       file's (remember): the one who shows it never lets it go. */
    function get(url, cb) {
        if (off || !/^https?:\/\//i.test(url) || noCors[hostOf(url)]) { cb(null); return; }
        var m = recall(url);
        if (m) {
            if (info[url]) { info[url][1] = Date.now(); dirty[url] = 1; saveInfo(); }
            stats.hit++; stats.mem++;
            cb(m, true);
            return;
        }
        open().then(function (d) {
            if (!d) { cb(null); return; }
            var m2 = recall(url);
            if (m2) { stats.hit++; stats.mem++; cb(m2, true); return; }
            if (info[url]) {
                var rq;
                try { rq = tx(PICS, "readonly").get(url); } catch (e) { cb(null); return; }
                rq.onsuccess = function () {
                    var v = rq.result;
                    if (!v || !v.b) { delete info[url]; cb(null); return; }
                    // (2.5) let go meanwhile (trim): shown all the same (#347: "Cannot set properties of undefined", the card without its cover)
                    if (info[url]) { info[url][1] = Date.now(); dirty[url] = 1; saveInfo(); }
                    stats.hit++;
                    cb(remember(url, new Blob([v.b], { type: v.t || "image/jpeg" }), v.b.byteLength), true);
                };
                rq.onerror = function () { cb(null); };
                return;
            }
            fetchKeep(url, cb);
        }, function () { cb(null); });
    }
    function fetchKeep(url, cb) {
        // (2.4.2, #149) the same cover asked again while it downloads (a card made again): it waits for that download.
        // Before, it was downloaded a second time beside the cache
        if (busy[url]) { busy[url].push(cb); return; }
        busy[url] = [cb];
        var h = hostOf(url);
        global.fetch(url, { mode: "cors", credentials: "omit" }).then(function (r) {
            if (!r.ok) throw new Error("HTTP " + r.status);
            var type = r.headers.get("Content-Type") || "image/jpeg";
            if (!/^image\//i.test(type)) throw new Error("not a picture");
            return r.arrayBuffer().then(function (b) { return { b: b, t: type }; });
        }).then(function (v) {
            var w = busy[url] || [], kept = false;
            delete busy[url];
            stats.got++;
            var u = remember(url, new Blob([v.b], { type: v.t }), v.b.byteLength);
            w.forEach(function (f) { f(u, false, function keep() { if (!kept) { kept = true; put(url, v); } }); });
        }, function (e) {
            var w = busy[url] || [];
            delete busy[url];
            // a server that refuses to be read from here (no CORS): its pictures are shown as before, not asked twice
            if (e && /TypeError|Failed to fetch|NetworkError/i.test(String(e.name || e.message || e))) noCors[h] = 1;
            w.forEach(function (f) { f(null); });
        });
    }
    function put(url, v) {
        if (!db || !v.b || v.b.byteLength > 1500000) return;
        try {
            var st = tx(PICS, "readwrite"), rq = st.put({ b: v.b, t: v.t }, url);
            rq.onsuccess = function () {
                if (!info[url]) { count++; total += v.b.byteLength; stats.kept++; }
                info[url] = [v.b.byteLength, Date.now()];
                saveInfo();
                if (total > LIMIT) trim();
            };
            rq.onerror = function (e) {
                // the screen's storage is full: half the pictures go, and nothing more is kept until the next start
                if (e && e.preventDefault) e.preventDefault();
                var list = Object.keys(info).sort(function (a, b) { return info[a][1] - info[b][1]; });
                drop(list.slice(0, Math.ceil(list.length / 2)));
                off = true;
                TV.log("picture cache: storage full, half of it cleared");
            };
        } catch (e) {}
    }
    /* (2.4.2) the screen's storage full (core.js TV.idb): half the pictures go, the longest unseen, and the limit comes
       down to what is left for this session; how many went */
    function free() {
        if (!db) return 0;
        var list = Object.keys(info).sort(function (a, b) { return info[a][1] - info[b][1]; }), out = list.slice(0, Math.ceil(list.length / 2));
        if (out.length) drop(out);
        LIMIT = Math.max(5e6, Math.min(LIMIT, total));
        return out.length;
    }
    function clear() {
        info = {}; total = 0; count = 0; noCors = {};
        memList.slice().forEach(forget); memList = [];
        return open().then(function (d) {
            if (!d) return;
            try { tx(PICS, "readwrite").clear(); tx(INFO, "readwrite").put({}, "all"); } catch (e) {}
        });
    }
    if (!off) setTimeout(function () { open(); }, 1500);           // read once Home is up, not before

    TV.imgcache = { get: get, clear: clear, free: free, on: function () { return !off; }, stats: function () { return stats; },
                    size: function () { return open().then(function () { return { bytes: Math.max(0, total), count: Math.max(0, count), limit: LIMIT }; }); } };
})(window);

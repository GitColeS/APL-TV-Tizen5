/* ============================================================
   tracker.js (2.5): what a link to a service that keeps what you watch needs (js/trakt.js):
   - the app's public id on that service, given by APL TV's account server;
   - what they know a title by, its TMDB id: the playlist's own, or the one js/meta.js found;
   - My List as such ids, to compare it with the list kept there.
   Nothing here talks to the service itself: its rules are in its own file.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV;
    var SERVER = "https://apl-tv-account.apl-tv.workers.dev";
    // (kept for the screen, not for a profile. Tests: another account server)
    function ls(k) { try { return global.localStorage.getItem(k); } catch (e) { return null; } }
    function lsSet(k, v) { try { global.localStorage.setItem(k, v); } catch (e) {} }
    function server() { return ls("apltv.accountServer") || SERVER; }

    /* APL TV's public id on "trakt" (kept: the account server can be away when a code is asked).
       notReady: what is said while the server has none (503) */
    function appId(name, notReady) {
        var key = "apltv." + name + "Id";
        return TV.http(server() + "/v1/" + name + "/info", { timeout: 15000 }).then(function (r) {
            var j = null;
            try { j = JSON.parse(r.text); } catch (e) {}
            if (r.status === 200 && j && j.id) { lsSet(key, j.id); return j.id; }
            if (r.status === 503) throw Object.assign(new Error(notReady), { notReady: true });
            throw new Error("HTTP " + r.status);
        }).catch(function (e) { var kept = ls(key); if (kept && !e.notReady) return kept; throw e; });
    }

    /* ---------- a title's TMDB id ---------- */
    function tmdbNow(item) {
        if (!item) return 0;
        if (+item.tmdb) return +item.tmdb;
        var k = TV.meta && TV.meta.known && TV.meta.known(item);
        return k && k.tmdbId ? +k.tmdbId : 0;
    }
    function tmdbOf(item) {
        var id = tmdbNow(item);
        if (id || !item || !TV.meta) return Promise.resolve(id || 0);
        return TV.meta.lookup(item).then(function (m) { return m && m.tmdbId ? +m.tmdbId : 0; }, function () { return 0; });
    }
    function isSeries(item) { return !!item && item.kind === "series"; }
    function keyOf(kind, id) { return (kind === "series" ? "s" : "m") + id; }

    /* ---------- My List as keys { "m603": [item ids] } ----------
       map: { itemId: "m603" | "" } what each title was found to be; a title whose playlist is not loaded keeps its last
       key -> { keys, map } */
    function myItems() {
        var d = TV.data, out = {};
        ["movies", "series"].forEach(function (k) {
            (d.itemsIn(k, "mylist") || []).forEach(function (it) { out[it.id] = it; (it.versions || []).forEach(function (v) { if (v && v.id) out[v.id] = it; }); });
        });
        return out;
    }
    function localKeys(map) {
        var ids = TV.data.myList(), items = null, out = {}, asks = [], keep = {};
        map = map || {};
        ids.forEach(function (id) {
            if (map[id] !== undefined) { keep[id] = map[id]; if (map[id]) (out[map[id]] = out[map[id]] || []).push(id); return; }
            items = items || myItems();
            var it = items[id];
            if (!it) return;
            asks.push(tmdbOf(it).then(function (t) { var k = t ? keyOf(it.kind, t) : ""; keep[id] = k; if (k) (out[k] = out[k] || []).push(id); }));
        });
        return Promise.all(asks).then(function () { return { keys: out, map: keep }; });
    }

    TV.tracker = { ls: ls, lsSet: lsSet, server: server, appId: appId, tmdbNow: tmdbNow, tmdbOf: tmdbOf, isSeries: isSeries, keyOf: keyOf, localKeys: localKeys };
})(window);

/* ============================================================
   safety.js (2.4): copies of how you arranged APL TV, to put it back.
   Favorites lost, their order back to the start, hidden categories shown
   again (#133, a mail of 17/12): whatever the cause (a sync, an update,
   the screen's storage), what you arranged is kept aside on the screen
   (IndexedDB, not the small storage the rest shares): once a day when it
   changed, and before anything takes some of it away (a sync, the phone
   editor). Settings > Playlists > Restore Favorites and Hidden Categories
   puts back the copy you pick; what you added since stays.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t, PFX = "apltv.", IDB = "safety", MAX = 8;
    // a profile's own lists, and the settings that are your arrangement (not the screen's picture, sound…)
    var PER = ["favs", "mylist"], SHARED = ["chanGroups", "hiddenChans"];
    var PREFS = ["hiddenCats", "hiddenGroups", "catOrder", "pinnedCats", "chanNames", "chanLogos", "chanOrder", "epgMap", "homeRows", "homeOff", "collections", "hiddenThemes", "setupDone"];
    // (2.4, #119) a profile with its own playlists has its own hidden categories and their order (js/core.js): kept apart, put back on it only
    var OWN = ["hiddenCats", "hiddenGroups", "catOrder", "pinnedCats"];
    function ownNow(p) { return !!p && p.id !== "main" && Array.isArray(p.srcs) && p.srcs.length > 0; }
    var list = null, ready = null;

    function read(full) { try { return JSON.parse(global.localStorage.getItem(PFX + full)); } catch (e) { return null; } }
    function canon(x) { return JSON.stringify(x, function (k, v) { if (v && typeof v === "object" && !Array.isArray(v)) { var o = {}; Object.keys(v).sort().forEach(function (q) { o[q] = v[q]; }); return o; } return v; }); }
    function count(o) { return Array.isArray(o) ? o.length : o && typeof o === "object" ? Object.keys(o).length : 0; }
    function profiles() { var p = read("profiles"); return Array.isArray(p) && p.length ? p.map(function (x) { return x.id; }) : ["main"]; }
    function load() {
        if (!ready) ready = TV.idb.get(IDB).then(function (v) { list = Array.isArray(v) ? v : []; return list; }, function () { list = []; return list; });
        return ready;
    }

    /* what is arranged now: the profile in use read from memory (a save the storage refused is there only), the others from the storage */
    function now() {
        var c = { per: {}, shared: {}, prefs: {}, own: {}, names: {}, srcs: {} }, me = TV.profiles ? TV.profiles.current().id : "main", ids = {};
        profiles().forEach(function (p) {
            var o = {};
            PER.forEach(function (k) { var v = p === me ? TV.load(k, null) : read(p === "main" ? k : k + "@" + p); if (v && count(v)) { o[k] = v; (Array.isArray(v) ? v : []).forEach(function (id) { ids[id] = 1; }); } });
            if (count(o)) c.per[p] = o;
        });
        SHARED.forEach(function (k) { var v = TV.load(k, null); if (v && count(v)) c.shared[k] = v; });
        (c.shared.chanGroups || []).forEach(function (g) { (g.ids || []).forEach(function (id) { ids[id] = 1; }); });
        var shared = me === "main" ? null : (TV.load("prefs", null) || {});
        PREFS.forEach(function (k) { var v = shared && OWN.indexOf(k) >= 0 ? shared[k] : TV.pref(k); if (v !== undefined && v !== null && (typeof v !== "object" || count(v))) c.prefs[k] = v; });
        (TV.profiles ? TV.profiles.list() : []).forEach(function (p) {
            if (p.id === "main") return;
            var pp = p.id === me ? TV.load("prefs@" + p.id, null) : read("prefs@" + p.id), o = {};
            OWN.forEach(function (k) { if (pp && pp[k] && count(pp[k])) o[k] = pp[k]; });
            if (count(o)) c.own[p.id] = o;
        });
        // the names that find them again when a playlist's numbers change (js/data.js), and the playlists' names
        var nm = TV.load("names", null) || {};
        Object.keys(ids).forEach(function (id) { if (nm[id]) c.names[id] = nm[id]; });
        ((TV.data && TV.data.sources && TV.data.sources()) || []).forEach(function (s) { c.srcs[s.id] = s.name || ""; });
        return c;
    }
    function sizeOf(c, p) {
        var me = (c.per[p] || {}), hc = (c.own && c.own[p] || {}).hiddenCats || c.prefs.hiddenCats || {};
        return { favs: count(me.favs), cats: Object.keys(hc).filter(function (k) { return hc[k]; }).length, groups: count(c.shared.chanGroups), mylist: count(me.mylist) };
    }
    function weight(c) { var n = 0; Object.keys(c.per).forEach(function (p) { n += count(c.per[p].favs); }); Object.keys(c.own || {}).forEach(function (p) { n += count(c.own[p].hiddenCats); }); return n + count(c.prefs.hiddenCats) + count(c.shared.chanGroups); }

    /* a copy now (why: "day", "sync", "phone", "restore", "update"); the same as the last one: nothing. Read at once,
       written in the background: called just before something changes the storage */
    function keep(why) {
        var c;
        try { c = now(); } catch (e) { TV.log("safety: no copy (" + e.message + ")"); return Promise.resolve(false); }
        if (!weight(c) && !count(c.prefs)) return Promise.resolve(false);           // nothing arranged yet
        c.at = Date.now(); c.why = why || "day"; c.v = TV.VERSION || "";
        return load().then(function (l) {
            var key = canon({ per: c.per, shared: c.shared, prefs: c.prefs, own: c.own });
            if (l.length && l[0].key === key) return false;
            // the phone sends every few seconds: the copy from before its first change is the one that counts
            if (l.length && why !== "day" && why !== "restore" && l[0].why === why && c.at - l[0].at < 30 * 60000) return false;
            c.key = key;
            l.unshift(c);
            // the newest 8, and the one with the most in it (the copy from before a loss stays, however many came after)
            var best = 0;
            l.forEach(function (x, i) { if (weight(x) > weight(l[best])) best = i; });
            var kept = l.slice(0, MAX);
            if (best >= MAX) kept.push(l[best]);
            list = kept;
            return TV.idb.set(IDB, kept).then(function () { TV.log("safety: copy kept (" + c.why + ", " + weight(c) + " things)"); return true; });
        });
    }

    /* put back: the copy's favorites first in its order, then those added since; hidden categories, groups and
       names added to what is there; the order of the categories as in the copy (the ones new since after) */
    function addOrder(first, then) { var out = first.slice(), seen = {}; first.forEach(function (x) { seen[canon(x)] = 1; }); (then || []).forEach(function (x) { if (!seen[canon(x)]) out.push(x); }); return out; }
    function addObj(first, then) { var out = {}; Object.keys(then || {}).forEach(function (k) { out[k] = then[k]; }); Object.keys(first || {}).forEach(function (k) { out[k] = first[k]; }); return out; }
    function restore(c) {
        return keep("restore").then(function () {
            var me = TV.profiles ? TV.profiles.current().id : "main", mine = c.per[me] || {};
            PER.forEach(function (k) { if (mine[k]) TV.save(k, addOrder(mine[k], TV.load(k, []) || [])); });
            if (c.shared.chanGroups) {
                var g = TV.load("chanGroups", []) || [], byId = {};
                g.forEach(function (x) { byId[x.id] = x; });
                var out = c.shared.chanGroups.map(function (x) { var h = byId[x.id]; delete byId[x.id]; return h ? { id: x.id, name: h.name, ids: addOrder(x.ids || [], h.ids) } : x; });
                g.forEach(function (x) { if (byId[x.id]) out.push(x); });
                TV.save("chanGroups", out);
            }
            if (c.shared.hiddenChans) TV.save("hiddenChans", Array.isArray(c.shared.hiddenChans) ? addOrder(c.shared.hiddenChans, TV.load("hiddenChans", [])) : addObj(c.shared.hiddenChans, TV.load("hiddenChans", {})));
            // on a profile with its own playlists, its own hidden categories (TV.setPref writes them there)
            var own = TV.profiles && ownNow(TV.profiles.current()) ? ((c.own || {})[me] || {}) : null, from = {};
            Object.keys(c.prefs).forEach(function (k) { if (!own || OWN.indexOf(k) < 0) from[k] = c.prefs[k]; });
            if (own) OWN.forEach(function (k) { if (own[k]) from[k] = own[k]; });
            Object.keys(from).forEach(function (k) {
                var v = from[k], h = TV.pref(k);
                if (k === "catOrder" && v && typeof v === "object") { var o = {}; Object.keys(Object.assign({}, h || {}, v)).forEach(function (x) { o[x] = addOrder((v[x] || []), (h || {})[x] || []); }); TV.setPref(k, o); }
                else if (Array.isArray(v)) TV.setPref(k, addOrder(v, Array.isArray(h) ? h : []));
                else if (v && typeof v === "object") TV.setPref(k, addObj(v, h && typeof h === "object" ? h : {}));
                else if (h === undefined || h === null) TV.setPref(k, v);
            });
            var nm = TV.load("names", null) || {}, more = 0;
            Object.keys(c.names || {}).forEach(function (id) { if (!nm[id]) { nm[id] = c.names[id]; more++; } });
            if (more) TV.save("names", nm);
            TV.log("safety: copy of " + new Date(c.at).toISOString() + " put back");
            return true;
        });
    }

    function when(at) {
        var d = new Date(at);
        // the hour as the clock shows it (Settings > Time Format: "06:55 PM" with 24 h chosen)
        try { return d.toLocaleDateString(TV.locale, { weekday: "short", day: "numeric", month: "short" }) + " " + TV.hhmm(d); } catch (e) { return d.toLocaleString(); }
    }
    function what(c) {
        var me = TV.profiles ? TV.profiles.current().id : "main", s = sizeOf(c, me);
        return T("Favorites: {f} · Hidden categories: {c} · Groups: {g}", { f: s.favs, c: s.cats, g: s.groups });
    }
    // Settings > Playlists: the copies, newest first, and what each holds for this profile
    function choose(after) {
        load().then(function (l) {
            if (!l.length) { TV.toast(T("No copy yet: APL TV keeps one each day once you have favorites or hidden categories.")); return; }
            TV.menu(T("Restore Favorites and Hidden Categories"), l.map(function (c) {
                return { label: when(c.at), sub: what(c), icon: "recall", run: function () {
                    TV.alert({ title: T("Put back the copy of {d}?", { d: when(c.at) }), message: what(c) + "\n\n" + T("Your favorites, their order, hidden categories, channel groups and names come back as they were then. What you added since stays."), buttons: [
                        { label: T("Cancel") },
                        { label: T("Restore"), run: function () {
                            restore(c).then(function () {
                                TV.toast(T("Restored. APL TV starts again with them."));
                                setTimeout(function () { global.location.reload(); }, 1500);
                                if (after) after();
                            }, function (e) { TV.toast(T("It did not work: {e}", { e: e && e.message || "?" })); });
                        } }
                    ] });
                } };
            }));
        });
    }

    // once a day when it changed (the first a minute after the start, once the playlists are read), and after an update
    function daily() {
        load().then(function (l) {
            var last = l[0], why = last && last.v && last.v !== TV.VERSION ? "update" : "day";
            if (!last || why === "update" || Date.now() - last.at > 20 * 3600 * 1000) keep(why);
        });
    }
    setTimeout(daily, 60000); setInterval(daily, 3600 * 1000);

    TV.safety = {
        keep: keep, restore: restore, choose: choose,
        list: function () { return load(); },
        last: function () { return list && list.length ? list[0].at : 0; }
    };
    load();
})(window);

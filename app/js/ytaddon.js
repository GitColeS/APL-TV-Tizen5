/* ============================================================
   ytaddon.js: (2.4, #128) Stremio's official YouTube addon ("YouTube", v3-channels.strem.io) in APL TV.
   Its channels (its catalog "top", all or by genre) and its search, browsed in lists; a channel's videos, the newest
   first; a video plays in APL TV's own YouTube player (js/sports.js TV.video, as the trailers do), or in YouTube's
   app where that player isn't there (a browser, an older install). The addon gives no streams: Stremio's app plays
   its "yt_id:" videos with its own YouTube player, APL TV does the same. Opened from Settings, your Stremio playlist,
   YouTube Channels (shown only when the addon is in your account).
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t;

    /* the YouTube addon of the Stremio account in use: its ids start with "yt_id:" and its catalogs are of channels */
    function addon() {
        var a = TV.stremio && TV.stremio.account && TV.stremio.account();
        return (a && (a.addons || []).filter(function (x) {
            var m = x.m || {};
            return (m.idPrefixes || []).indexOf("yt_id:") >= 0 && (m.catalogs || []).some(function (c) { return c.type === "channel"; });
        })[0]) || null;
    }
    function catalogOf(a, wantSearch) {
        return (a.m.catalogs || []).filter(function (c) { return c.type === "channel" && (wantSearch ? c.req && c.search : !c.req); })[0] || null;
    }
    function ask(a, path) { return TV.stremio.addonJSON(a, path, 20000); }
    function extra(o) {
        var p = Object.keys(o).filter(function (k) { return o[k] !== "" && o[k] !== undefined && o[k] !== null; }).map(function (k) { return k + "=" + encodeURIComponent(o[k]); });
        return p.length ? "/" + p.join("&") : "";
    }
    function busy(p) {
        TV.toast(T("Asking YouTube…"));
        return p.then(function (r) { return r; }, function (e) { TV.log("youtube addon: " + ((e && e.message) || e)); TV.toast(T("YouTube's addon did not answer. Try again in a moment."), true); throw e; });
    }
    // a video's own YouTube id: the end of "yt_id:<channel>:<video>", or the addon's ytId
    function videoId(v) { return v.ytId || String(v.id || "").split(":").pop(); }
    function when(v) { var t = Date.parse(v.released || v.publishedAt || ""); return t ? new Date(t).toLocaleDateString(TV.locale) : ""; }

    function open() {
        var a = addon();
        if (!a) {
            TV.alert({ title: T("YouTube Channels"), message: T("Add Stremio's YouTube addon to your Stremio account first: Settings, your Stremio playlist, Add an Addon.") });
            return;
        }
        var top = catalogOf(a, false), find = catalogOf(a, true), items = [];
        if (find) items.push({ label: T("Search Videos"), icon: "search", run: function () { search(a, find, open); } });
        if (top && top.search) items.push({ label: T("Search Channels"), icon: "search", run: function () { search(a, top, open); } });
        if (top) {
            items.push({ label: T("Popular Channels"), icon: "tv", run: function () { channels(a, top, { genre: "" }, open); } });
            (top.opts || []).forEach(function (g) { items.push({ label: g, run: function () { channels(a, top, { genre: g }, open); } }); });
        }
        TV.menu(T("YouTube"), items);
    }
    function search(a, c, back) {
        TV.prompt({ title: c.req ? T("Search Videos") : T("Search Channels"), value: "", onCancel: back, onDone: function (q) {
            q = String(q || "").trim();
            if (!q) return;
            if (c.req) videosFound(a, c, q, back); else channels(a, c, { search: q }, back);
        } });
    }
    /* a list of channels: the catalog's page (a genre's, a search's), "More Channels" for its next one */
    function channels(a, c, o, back, skip) {
        var path = "/catalog/channel/" + encodeURIComponent(c.id) + extra({ genre: o.genre, search: o.search, skip: skip || "" }) + ".json";
        busy(ask(a, path)).then(function (r) {
            var metas = ((r && r.metas) || []).filter(function (m) { return m && m.id && m.name; });
            if (!metas.length) { TV.toast(o.search ? T("YouTube's addon found nothing for this search.") : T("No channels here."), true); if (back) back(); return; }
            var again = function () { channels(a, c, o, back, skip); };
            var items = metas.map(function (m) { return { label: m.name, sub: m.genre && m.genre.length ? String(m.genre[0]) : "", run: function () { channel(a, m, again); } }; });
            if (c.skip && metas.length >= 20) items.push({ label: T("More Channels"), icon: "plus", run: function () { channels(a, c, o, back, (skip || 0) + metas.length); } });
            TV.menu(o.genre || (o.search ? "\u201c" + o.search + "\u201d" : T("Popular Channels")), items, { onCancel: back });
        }, function () {});
    }
    /* a channel's videos, the newest first (the addon's list, 250 at most) */
    function channel(a, m, back) {
        busy(ask(a, "/meta/channel/" + encodeURIComponent(m.id) + ".json")).then(function (r) {
            var meta = (r && r.meta) || {}, vids = (meta.videos || []).filter(function (v) { return v && v.id; });
            vids.sort(function (x, y) { return (Date.parse(y.released || y.publishedAt || "") || 0) - (Date.parse(x.released || x.publishedAt || "") || 0); });
            if (!vids.length) { TV.toast(T("This channel has no videos in YouTube's addon."), true); if (back) back(); return; }
            var name = meta.name || m.name, again = function () { channel(a, m, back); };
            TV.menu(name, vids.slice(0, 250).map(function (v) {
                return { label: v.title || v.name || "", sub: when(v), run: function () { play(v, name, again); } };
            }), { onCancel: back });
        }, function () {});
    }
    function videosFound(a, c, q, back) {
        busy(ask(a, "/catalog/channel/" + encodeURIComponent(c.id) + extra({ search: q }) + ".json")).then(function (r) {
            var metas = ((r && r.metas) || []).filter(function (m) { return m && m.id; });
            if (!metas.length) { TV.toast(T("YouTube's addon found nothing for this search."), true); if (back) back(); return; }
            var again = function () { videosFound(a, c, q, back); };
            TV.menu("\u201c" + q + "\u201d", metas.map(function (m) {
                // a video, or a channel the search found
                var isVideo = String(m.id).split(":").length > 2 || m.ytId;
                return { label: m.name || m.title || "", sub: isVideo ? when(m) : T("Channel"), run: function () { if (isVideo) play(m, m.channel || "", again); else channel(a, m, again); } };
            }), { onCancel: back });
        }, function () {});
    }
    function play(v, chanName, back) {
        var id = videoId(v);
        if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) { TV.toast(T("This video cannot be played."), true); return; }
        TV.log("youtube addon: video " + id);
        TV.video.play({ id: id, title: v.title || v.name || "", channel: chanName || "YouTube", hint: T("OK pause · ◀ ▶ 10 s · Back to the list") });
    }

    TV.ytAddon = { addon: addon, open: open, videoId: videoId };
})(window);

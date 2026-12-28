/* ============================================================
   external.js (2.4, #96, #122, Reddit): movies, episodes and channels played by another player of the screen,
   chosen in Settings > Playback > Player: VLC, MX Player, Just Player, mpv…
   - Android: the players installed that take a video (the APK lists them, APLAndroid.videoPlayers). They get the
     title and where to start, and for an episode the next ones of the season as a playlist (the players that read
     one: MX Player, Just Player). Back in APL TV, where you stopped is kept when the player says it (MX Player,
     VLC, Just Player).
   - A computer (Windows, macOS, Linux): VLC or mpv where they are installed (desktop/main.js finds them), started
     with the title, the start and the next episodes after it. Their sound has DTS and Dolby TrueHD, which a
     computer's APL TV can't play (#96, #122; Dolby Digital plays since 3.0: desktop/sound/). Not in the Flatpak: it
     can't start a program of the computer.
   - Samsung, LG, iPhone and iPad, a browser: no other player can be handed a video there; the setting isn't shown.
   A link made at play time (a Stalker portal's, Plex, Jellyfin and Emby's, Stremio's) is asked first, as APL TV's
   player does. Nothing is kept on the account: each screen has its own players.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t, A = global.APLAndroid, DK = global.APLDesktop;
    var found = null, pending = null;

    function android() { return !!(TV.ANDROID && !TV.IOS && A && typeof A.videoPlayers === "function" && typeof A.openExternal === "function"); }
    function desktop() { return !!(TV.DESKTOP && DK && typeof DK.players === "function" && typeof DK.openPlayer === "function"); }
    // the players of this screen: [{ id, name }] (an Android package, or "vlc" / "mpv" on a computer)
    function players() {
        if (found) return found;
        if (android()) { try { found = JSON.parse(A.videoPlayers() || "[]") || []; } catch (e) { found = []; } }
        return found || [];
    }
    if (desktop()) DK.players().then(function (l) { found = Array.isArray(l) ? l : []; if (found.length) TV.log("external players: " + found.map(function (p) { return p.name; }).join(", ")); }, function () { found = []; });

    function chosen() {
        var id = TV.load("extPlayer", "") || "";
        if (!id || (TV.family && TV.family.on())) return null;       // (2.5) Family Mode: APL TV's own, which knows the time
        var l = players();
        for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
        return null;                                    // uninstalled since: APL TV's own
    }
    function nameOf() { var p = chosen(); return p ? p.name : "APL TV"; }

    // the address the player can open: a portal's, a media server's or Stremio's link asked first
    function real(url) {
        url = String(url || "");
        var via = /^stalker:/.test(url) ? TV.stalker : /^media:/.test(url) ? TV.media : /^stremio:/.test(url) ? TV.stremio : /^free:/.test(url) ? TV.freeFilms : null;
        return (via ? via.resolve(url) : Promise.resolve(url)).then(function (u) {
            if (!/^https?:\/\//i.test(String(u || ""))) throw new Error("no address for another player");
            return String(u);
        });
    }
    function launch(p, o) {
        o.ua = TV.vidUaFor(o.url);
        // what plays here stops first (a provider's account often allows one connection)
        if (TV.osd && TV.osd.playing()) TV.osd.close();
        TV.log("external player " + p.name + ": " + (o.said || o.title) + (o.start ? " from " + Math.round(o.start) + " s" : "") + (o.list && o.list.length ? ", " + o.list.length + " more after it" : ""));
        if (android()) {
            o.pkg = p.id;
            if (!A.openExternal(JSON.stringify(o))) throw new Error(p.name + " did not open");
            return;
        }
        o.player = p.id;
        DK.openPlayer(o);
    }
    /* (3.6, #122) A picture this Android device has no decoder for (H.264 in 10 bits on a phone, crash report #450): the
       players installed that bring their own decoders, offered for that video (js/osd.js). The setting stays as it is */
    var OWN = /^(org\.videolan\.vlc|is\.xyz\.mpv|live\.mehiz\.mpvkt|com\.mxtech\.videoplayer)/;
    function others() {
        if (!android() || (TV.family && TV.family.on())) return [];
        found = null;                                   // one installed since APL TV opened
        return players().filter(function (p) { return OWN.test(p.id); }).slice(0, 3);
    }
    function failed(p, e, fallback, once) {
        TV.log("external player: " + ((e && e.message) || e));
        if (e && e.cancel) return;
        if (once) { TV.toast(T("This video cannot be played."), true); return; }
        TV.toast(T("{name} could not open this video: it plays here.", { name: p.name }), true);
        fallback();
    }

    /* A movie or an episode (js/osd.js vodPlay's options): true when another player takes it */
    function vod(o, fallback, once) {
        var p = once || chosen();
        if (!p || !o || !o.url || (o.external === false && !once) || (o.item && o.item.kind === "trailer")) return false;
        real(o.url).then(function (url) {
            var list = [];
            // an episode: the next ones of the season after it, as a playlist (their own addresses only)
            if (o.rest) list = o.rest().filter(function (x) { return x && /^https?:\/\//i.test(String(x.url || "")); }).slice(0, 30);
            launch(p, { url: url, title: o.title + (o.sub && o.ep ? " · " + o.sub : ""), start: o.start || 0, list: list, said: TV.folders.own(o.item) ? TV.folders.inLog(o.item) : "" });
            pending = { vod: o, p: p, fallback: fallback, once: !!once, t0: Date.now() };
            // a computer's player says nothing back: the title is in Continue Watching where it was
            if (o.onClose && !android()) setTimeout(o.onClose, 0);
        }).catch(function (e) { failed(p, e, fallback, once); });
        return true;
    }
    /* A channel (js/live.js fullScreen): true when another player takes it */
    function live(ch, fallback) {
        var p = chosen();
        if (!p || !ch) return false;
        var url = TV.data.streamUrl(ch);
        if (!url) return false;
        real(url).then(function (u) {
            var n = TV.epg && TV.epg.now(ch), cur = n && n.cur;
            launch(p, { url: u, title: ch.name + (cur ? " · " + cur[2] : ""), start: 0, live: true, list: [] });
            pending = { p: p, fallback: fallback };
            TV.data.pushRecent(ch.id);
            if (!TV.privateSession) TV.setPref("lastChannel", ch.id);
        }).catch(function (e) { failed(p, e, fallback); });
        return true;
    }
    /* Back from an Android player (MainActivity, "external" event): where it stopped, in ms, kept as APL TV's own
       player keeps it (js/osd.js save) */
    function back(a) {
        var pv = pending, D = TV.data;
        pending = null;
        if (pv && a && a.failed) { failed(pv.p, new Error("not opened"), pv.fallback, pv.once); return; }
        var v = pv && pv.vod;
        if (!v || !(a && a.pos > 5000) || v.noResume || !v.item || !v.resumeKey) return;
        var pos = a.pos / 1000, dur = a.dur > 0 ? a.dur / 1000 : 0;
        if (TV.watchlog && pv.t0) TV.watchlog.outside(v, Math.min((Date.now() - pv.t0) / 1000, dur ? dur * 1.1 : pos + 60));       // (2.5) js/watchlog.js
        var done = !!a.ended || (dur ? (D.finished ? D.finished(pos, dur, !v.ep) : pos > dur * 0.94) : false), base = { item: v.item.id, ep: v.ep ? v.ep.id : null };
        TV.log("external player stopped at " + Math.round(pos) + " s" + (dur ? " of " + Math.round(dur) : "") + (done ? ", watched" : ""));
        if (done) D.setResume(v.resumeKey, { pos: dur || pos, dur: dur || pos, item: base.item, ep: base.ep, done: true });
        else if (dur) D.setResume(v.resumeKey, { pos: pos, dur: dur, item: base.item, ep: base.ep, epLabel: v.sub || "" });
        if (v.ep) {
            if (done && v.next) D.setResume(v.item.id, { pos: 0, dur: 0, item: base.item, ep: v.next.ep.id, epLabel: v.next.label, series: true, upNext: true });
            else if (!done && dur) D.setResume(v.item.id, { pos: pos, dur: dur, item: base.item, ep: base.ep, epLabel: v.sub || "", series: true });
        }
        if (v.onClose) v.onClose();
    }

    /* Settings > Playback > Player: APL TV, or one of this screen's players */
    function row(redraw) {
        if (!players().length) return null;
        return { label: T("Player"), value: nameOf(), acc: "chevron", icon: "play",
                 desc: T("Movies, episodes and channels can open in another player of this screen, with where to start and the next episodes. APL TV's own player has its subtitles, Skip Intro and the guide over the picture."),
                 run: function () {
                     var cur = TV.load("extPlayer", "") || "";
                     TV.menu(T("Player"), [{ label: "APL TV", check: !chosen(), run: function () { TV.save("extPlayer", ""); redraw(); } }].concat(players().map(function (p) {
                         return { label: p.name, check: !!chosen() && cur === p.id, run: function () { TV.save("extPlayer", p.id); TV.log("external player chosen: " + p.name); redraw(); } };
                     })));
                 } };
    }

    TV.external = { vod: vod, others: others, live: live, back: back, row: row, names: function () { return players().map(function (p) { return p.name; }); }, on: function () { return !!chosen(); } };
})(window);

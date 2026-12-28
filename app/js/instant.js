/* ============================================================
   instant.js (3.0): instant start. What OK would play under the focus is made ready a moment before OK (0.6 s on it).
   Before a video there is often a chain of questions: a portal signed in to, then asked for its link; a Plex server's
   address; the addons asked, then your debrid service; an address that only sends on to another. Asked while you still
   read the title, they no longer stand between OK and the picture.

   How far it goes, by where the video comes from (level() below, checked by tools/instant-check.js):
   - 0, nothing: a plain address of a playlist or an Xtream account has nothing to ask. A playlist may allow one screen
     only (the account says how many; not known counts as one), and a panel can count a stream it opened for a while after
     it was closed: opening one ahead could refuse the real one. Also nothing with several channels on the screen, during
     a recording, and for a portal while something of it plays (a new link or sign-in may end what you watch).
   - 1, the questions: the link asked, no stream opened. Taken once, thrown away when the focus moves, kept a short time.
   - 2, its server too: your own media server, your debrid service, the public domain movies, an account for two screens
     or more. The connection opened without asking anything (a browser, a computer: the page and the video share it), and
     on Samsung an .mkv's track names of your server or debrid service, which the player waits for. Never in Light Mode.
   One thing at a time, in memory only. The log says how long each start took, and what was ready (never an address).
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV;
    if (!TV) return;
    var REST = 600, WARM = 4000, born = Date.now(), keyAt = born;
    var LED = 600000, HOP = 15000, INFO = 60000;              // how long each answer is good for
    var cur = null, timer = null;                             // the title under the focus: { owner, key, get, still, on }
    var kept = {};                                            // "to": { url, p, at, life }, "info": { id, p, at, life }
    var spoilt = {};                                          // a portal whose links did not wait: only signed in to, this time

    function kindOf(url) {
        var m = /^(stalker|media|stremio|free):/.exec(String(url || ""));
        return m ? m[1] : TV.player && TV.player.looksHop && TV.player.looksHop(url) ? "hop" : /^https?:/i.test(url || "") ? "link" : "";
    }
    function list() { return (TV.data && TV.data.sources && TV.data.sources()) || []; }
    function srcOf(id) { for (var l = list(), i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
    function srcId(url, item) { var m = /^(?:stalker|media|stremio):([^:]+):/.exec(String(url || "")); return m ? m[1] : /^free:/.test(url || "") ? "free" : (item && item.src) || "?"; }

    /* What the screen does now: from: the source of what plays ("" nothing, "?" not known), rec, multi, lite */
    function nowState() {
        var c = TV.player && TV.player.current && TV.player.current(), o = (c && c.opts) || {}, r = TV.rec && TV.rec.where ? TV.rec.where().list || [] : [];
        return { from: !c ? "" : o._via ? srcId(o._via) : o.src || "?", rec: r.some(function (x) { return x.state === "recording"; }),
                 multi: !!(TV.multiview && TV.multiview.isOpen && TV.multiview.isOpen()), lite: !!TV.SMALL };
    }
    /* w: { kind, src, max (the account's screens, 0: not known) }, n: nowState() */
    function level(w, n) {
        if (!w || !w.kind || n.multi) return 0;
        var same = n.from === "?" || (!!n.from && n.from === w.src), own = w.kind === "media" || w.kind === "stremio" || w.kind === "free";
        if (own) return same || n.lite ? 1 : 2;
        // what follows may count its screens: a portal (always one), a playlist's address, an account
        if (n.rec || same) return 0;
        if (w.kind === "stalker" || w.kind === "hop") return 1;
        return +w.max >= 2 && !n.lite ? 2 : 0;
    }
    function levelOf(url, item) {
        var id = srcId(url, item), s = srcOf(id);
        return level({ kind: kindOf(url), src: id, max: (s && s.account && s.account.max) || 0 }, nowState());
    }

    /* ---------- the focus ---------- */
    // nobody there: the banner turns by itself all evening, and must not ask a portal for a link every ten seconds
    ["keydown", "touchstart", "mousemove"].forEach(function (e) { global.addEventListener(e, function () { keyAt = Date.now(); }, true); });
    /* want(page, key, get, still): on this page, this title is the one OK would play. The same key again: kept going (a
       title's page opened from its card). No key: nothing. get(): { url, item, begun } once the focus has rested; or
       { series }: a series of Continue Watching, its page's episodes (the page then makes ready the one Play starts).
       still(): the focus is there still. */
    function want(owner, key, get, still) {
        if (cur && key && cur.key === key && !cur.used) { cur.owner = owner; cur.still = still; return; }
        if (!key) { leave(owner); return; }
        drop();
        if (Date.now() - keyAt > 15000) return;
        cur = { owner: owner, key: key, get: get, still: still };
        timer = setTimeout(go, Math.max(REST, born + WARM - Date.now()));       // (not while APL TV itself is starting)
    }
    function leave(owner) { if (cur && cur.owner === owner) drop(); }
    function drop() {
        clearTimeout(timer); timer = null;
        if (!cur) return;
        if (cur.part && TV.stremio && TV.stremio.leave) TV.stremio.leave(cur.url, cur.part);
        cur = null; kept = {};
        if (TV.stalker && TV.stalker.forget) TV.stalker.forget();
    }
    function go() {
        timer = null;
        var w = cur;
        if (!w || !w.still()) { cur = null; return; }
        var x = null;
        try { x = w.get(); } catch (e) { x = null; }
        if (!x) return;
        if (!x.series) { ready(w, x); return; }
        var s = srcOf(x.series.src), t0 = Date.now();
        if (!s || !level({ kind: s.type === "stalker" ? "stalker" : "media", src: s.id }, nowState())) return;
        var p = TV.data.seriesInfo(x.series), k = kept.info = { id: x.series.id, p: p, at: 0, life: INFO };
        p.then(function () { k.at = Date.now(); said("the series' episodes", t0, w); }, function () { if (kept.info === k) delete kept.info; });
    }
    function said(what, t0, w) { if (!w || cur === w) TV.log("ready before OK: " + what + ", " + (Date.now() - t0) + " ms"); }
    /* The video itself. x.begun: you started it already (its version is chosen, your debrid service has it) */
    function ready(w, x) {
        var url = String(x.url || ""), kind = kindOf(url), lv = levelOf(url, x.item), t0 = Date.now();
        if (!lv) return;
        w.url = url;
        function extra(link) { if (cur === w && lv > 1 && levelOf(url, x.item) > 1) open(link, url, kind); }
        function no() {}
        if (kind === "stalker") {
            TV.stalker.ahead(url, spoilt[srcId(url)] ? "session" : "link").then(function (what) { if (what) said(what, t0, w); }, no);
        } else if (kind === "media") TV.media.resolve(url).then(function (link) { said("your server's address", t0, w); extra(link); }, no);
        else if (kind === "stremio") {
            // from Home, the addons are asked for a title you started only, and never in Light Mode (a provider of Nuvio's works here)
            if (x.home && (!x.begun || TV.SMALL)) return;
            w.part = function () {};
            TV.stremio.ahead(url, w.part, !!x.begun).then(function (link) { w.part = null; said(link ? "your addons' link" : "your addons' versions", t0, w); if (link) extra(link); }, no);
        } else if (kind === "free") TV.freeFilms.resolve(url).then(function (link) {
            // archive.org sends each film on to the computer that keeps it: its address asked now (Wikimedia's is the film's own,
            // and a browser may not read where it leads)
            if (TV.WEB || !/^https:\/\/archive\.org\//.test(link)) { extra(link); return; }
            keep(url, follow(link), LED).then(function (to) { if (to) { said("where the film is kept", t0, w); extra(to); } });
        }, no);
        else if (kind === "hop") keep(url, TV.player.hop(url), HOP).then(function () { said("where the link leads", t0, w); });
        else extra(url);
    }
    function keep(url, p, life) { var k = kept.to = { url: url, p: p, at: 0, life: life }; return p.then(function (v) { k.at = Date.now(); if (!v && kept.to === k) delete kept.to; return v; }); }
    /* Where an address sends on to, by its headers only */
    function follow(url) {
        return new Promise(function (res) {
            var x = new XMLHttpRequest(), t = setTimeout(function () { end(""); }, 10000);
            function end(to) { clearTimeout(t); res(to); try { x.abort(); } catch (e) {} }
            try {
                x.open("HEAD", url, true);
                x.onreadystatechange = function () { if (x.readyState >= 2) end(x.status >= 200 && x.status < 300 && /^https:/.test(x.responseURL || "") && x.responseURL !== url ? x.responseURL : ""); };
                x.onerror = function () { end(""); };
                x.send();
            } catch (e) { end(""); }
        });
    }
    /* Level 2. A connection opened and nothing asked on it: nothing a server could count. Only where the page and the video
       share their connections; the TVs' own players open theirs. */
    function open(link, url, kind) {
        if (!/^https?:/i.test(link || "")) return;
        if (TV.TIZEN && (kind === "media" || kind === "stremio") && TV.mkv && TV.mkv.wanted(link, { _via: url })) { TV.mkv.read(link); return; }
        if (!TV.WEB && !TV.DESKTOP && !TV.PREVIEW) return;
        var host = (/^https?:\/\/[^\/?#]+/i.exec(link) || [""])[0], l = document.createElement("link");
        l.rel = "preconnect"; l.href = host;
        if (/\.m3u8([?#]|$)/i.test(link)) l.crossOrigin = "anonymous";
        document.head.appendChild(l);
        setTimeout(function () { if (l.parentNode) l.parentNode.removeChild(l); }, 10000);
    }

    /* ---------- the player takes it (js/player.js play) ---------- */
    function take(url) {
        var k = kept.to;
        if (cur && cur.url === url) cur.used = true;            // the next rest on it asks again
        if (!k || k.url !== url) return null;
        delete kept.to;
        // (where a film is kept: a help, not needed to play it. Not there yet: not waited for)
        return k.at ? Date.now() - k.at > k.life ? null : k.p : /^free:/.test(url) ? null : k.p;
    }
    /* opts._early: the link was asked before OK. Refused before any picture: asked again at once (player.js askAgain) */
    function resolve(via, url, opts) {
        var k = take(url);
        opts._early = false;
        if (k) return k.then(function (to) { if (to) { opts._early = true; return to; } return via.resolve(url); }, function () { return via.resolve(url); });
        return via.resolve(url).then(function (link) { opts._early = !!(via.early && via.early()); return link; });
    }
    // ... and that new one played: the links of this portal do not wait
    function spoil(url) { if (/^stalker:/.test(url || "")) spoilt[srcId(url)] = 1; }
    // a series' page: the answer already asked for on Home
    function info(item) {
        var k = kept.info;
        if (!k || !item || k.id !== item.id) return null;
        delete kept.info;
        return k.at && Date.now() - k.at > k.life ? null : k.p;
    }

    /* ---------- while watching ---------- */
    /* The next episode, two minutes before the end of this one: a portal's list of its files (its link only at the end: a
       new link may stop this episode), the address of your server */
    function next(url, item) {
        var kind = kindOf(url), n = nowState(), t0 = Date.now();
        if (n.multi) return;
        function ok(what) { if (what) said("the next episode, " + what, t0); }
        if (kind === "stalker" && TV.stalker) TV.stalker.ahead(url, "list").then(ok, function () {});
        else if (kind === "media" && level({ kind: kind, src: srcId(url, item) }, n)) TV.media.resolve(url).then(function () { ok("your server's address"); }, function () {});
    }
    /* Changing channel (js/osd.js zapTo, which waits 380 ms to see if you go further). c, the channel just chosen: its
       portal asked at once, you left the one before (going fast, after 160 ms on one). after, the one behind it in the same direction: once
       this one has played a moment, by the rule above (so only from another source than the one playing). */
    var zapT = null, nearT = null, zapAt = 0;
    function zap(c, after, still) {
        clearTimeout(zapT); clearTimeout(nearT);
        var fast = Date.now() - zapAt < 700;
        zapAt = Date.now();
        zapT = setTimeout(function () {
            var url = still() && !c.own ? TV.data.streamUrl(c) : "", n = nowState();
            if (kindOf(url) === "stalker" && !spoilt[srcId(url)] && !n.multi && !n.rec) TV.stalker.ahead(url, "link").then(null, function () {});
        }, fast ? 160 : 0);
        if (after && !after.own && after !== c) nearT = setTimeout(function () {
            if (still()) want("zap", after.id, function () { return { url: TV.data.streamUrl(after), item: after }; }, still);
        }, 2500);
    }

    TV.instant = { want: want, leave: leave, take: take, resolve: resolve, spoil: spoil, info: info, next: next, zap: zap,
                   x: { level: level, kindOf: kindOf, state: nowState, now: function () { return cur; } } };
})(window);

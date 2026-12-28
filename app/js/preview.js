/* ============================================================
   preview.js: (2.4.2, #154) the trailer of the title you stay on,
   behind the page, as Netflix's. A movie or a series kept highlighted
   a few seconds (Settings > Playback > Preview Delay) on Home, a media
   server's page, Movies, Series or a streaming service's catalog plays
   its trailer (TMDB's) in the backdrop, under the page's shade, fading
   in; moving to another title stops it at once and the picture is
   back. Muted unless Preview Sound is on.
   Light: one frame at most, made only once the delay is over and
   removed when it stops; nothing is asked before the delay. Never on
   Light Mode, on a box with little memory or once memory ran short,
   never while a channel or a video plays (the guide's preview, the
   corner), never on a phone's layout (its Home has its own trailer,
   js/home.js), stopped when APL TV goes to the background.
   The player: the helper's page (service/service.js /yt, Android's
   Helper.java) on the TVs and computers; YouTube's own embedded
   player in a web browser (no helper there).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t;
    var cur = null, timer = null, watch = null, failed = {}, restUntil = 0, ended = null, away = false, late = 0;

    // Settings > Playback (js/settings.js): off at first, 2 s (3 before 3.1), without sound. (3.1, #211) 1 second and right away too
    function delay() { var d = +TV.pref("previewDelay"); return Math.max(300, ([0, 1, 2, 3, 5, 10].indexOf(d) >= 0 ? d : 2) * 1000); }
    function sound() { return TV.pref("previewSound") === "on"; }
    /* Where it can play: not on a phone's layout (TV.PORTRAIT: its own trailer at the top of Home), not on Light Mode, not
       on an Android box of 2.5 GB or less unless you ask for it (js/core.js TV.ytRoom) */
    function can() {
        return !TV.PORTRAIT && !TV.SMALL && TV.ytRoom() && (TV.WEB || !!TV.ytPage());
    }
    function busy() {
        return !!document.hidden || away || late >= 3 || Date.now() < restUntil || !!TV.ytPlaying || document.body.classList.contains("has-video") ||
            !!(TV.osd && TV.osd.pip && TV.osd.pip.on && TV.osd.pip.on()) || !!(TV.helper && TV.helper.down && TV.helper.down());
    }
    /* (3.0) in an opening card (js/opencard.js): with that setting, unless you turned Trailer Previews off yourself */
    function asked(w) { return !!TV.pref("trailerPreviews") || (!!w && w.owner === "card" && (TV.load("prefs", {}) || {}).trailerPreviews !== false); }
    function on(w) { return asked(w) && can() && !!(TV.meta && TV.meta.enabled && TV.meta.enabled()); }

    /* want(owner, item, still, host): on the page "owner", this title is the one highlighted now; still() says whether it
       still is (the same title, the page in front, nothing over it). host: where it plays (the backdrop #bg, or a page with
       its own background). Another title stops the one before at once; null: that page's stops. */
    function want(owner, item, still, host) {
        if (!item) { leave(owner); return; }
        if (cur && cur.item === item && cur.owner === owner) { cur.still = still; return; }
        stop();
        if (item === ended || !on({ owner: owner }) || (item.kind !== "movie" && item.kind !== "series")) return;
        ended = null;
        var w = { owner: owner, item: item, still: still, host: host || null };
        cur = w;
        timer = setTimeout(function () { timer = null; start(w); }, owner === "card" ? TV.openCard.delay() : delay());
    }
    function leave(owner) { if (cur && cur.owner === owner) stop(); }
    function ok(w) { return cur === w && on(w) && !busy() && w.still(); }
    function start(w) {
        if (!ok(w)) { if (cur === w) cur = null; return; }
        TV.meta.lookup(w.item).then(function (m) {
            if (cur !== w) return;
            if (!m || !ok(w)) { cur = null; return; }
            return TV.meta.trailerOk(m).then(function (fine) { return fine ? trailerOf(w.item, m) : ""; }).then(function (yt) { if (cur === w) go(w, yt); });
        }, function () { if (cur === w) cur = null; });
    }
    /* (2.5, #181) a series you go on with: the trailer of the season you are at (a new Season 2 showed Season 1's), else
       the series' own */
    function trailerOf(item, m) {
        var n = item.kind === "series" && m.kind !== "movie" && TV.data.seasonAt ? TV.data.seasonAt(item) : 0;
        return n > 1 ? TV.meta.seasonTrailer(m.tmdbId, n).then(function (k) { return k && !failed[k] ? k : m.trailer; }) : Promise.resolve(m.trailer);
    }
    function go(w, yt) {
        if (!yt || failed[yt] || !ok(w)) { cur = null; return; }
        w.yt = yt;
        // a helper's page: the helper answering first (#64: a frame on a helper that never started showed an error page)
        if (TV.WEB || !TV.helper.ready) make(w);
        else TV.helper.ready().then(function () { if (ok(w) && !w.f) make(w); }, function () { if (cur === w) cur = null; });
    }
    function box(w) {
        var host = w.host || TV.$("bg");
        if (!host) return null;
        var b = host.querySelector(".tpv");
        if (!b) {
            b = document.createElement("div");
            // (2.4.7, #166) a title's page: in its own backdrop, under the shade the page already has
            b.className = "tpv" + (w.host ? w.owner === "detail" ? " tpv--detail" : w.owner === "card" ? " tpv--card" : " tpv--page" : "");
            if (w.owner === "detail" || w.owner === "card") host.appendChild(b); else host.insertBefore(b, w.host ? host.firstChild : host.querySelector(".bg__scrim"));
        }
        return b;
    }
    /* the frame over the box as a picture with "cover" (16:9), then drawn 35 % bigger (css/tv2.css .tpv iframe): YouTube's
       marks (its title, its logo) off the screen, and a film's wide picture (2.39:1, black bands above and below inside
       YouTube's 16:9) still as tall as the screen. Made at the screen's size, not bigger: YouTube picks its quality from
       the frame's size (1080p here, not 1440p for a TV to decode behind its page) */
    function fit(f, b) {
        var big = b.classList.contains("tpv--card") ? 1.35 : 1;           // (3.0) small: made bigger itself, so that YouTube sends a sharp enough picture
        var bw = (b.offsetWidth || 1920) * big, bh = (b.offsetHeight || 1080) * big, wd = Math.max(bw, Math.round(bh * 16 / 9)), ht = Math.round(wd * 9 / 16);
        f.style.width = wd + "px"; f.style.height = ht + "px";
        f.style.marginLeft = -Math.round(wd / 2) + "px"; f.style.marginTop = -Math.round(ht / 2) + "px";
    }
    function make(w) {
        var b = box(w);
        if (!b) { cur = null; return; }
        var f = document.createElement("iframe");
        frameTo(f, w.yt);
        w.f = f; w.at = Date.now(); w.playing = false; w.told = false;
        fit(f, b);
        TV.blackbox.yt(true);
        b.appendChild(f);
        clearInterval(watch);
        watch = setInterval(function () {
            if (cur !== w) return;
            // the title left, the page covered, a video started, the app in the background; or no picture after 12 s
            // (2.4.3, #161) said in the log, with how far YouTube's player went; a TV that never starts one is asked 3 times
            if (ok(w) && !w.playing && Date.now() - w.at > 12000) {
                late++;
                TV.log("preview: no picture after 12 s (YouTube's player " + (w.state !== undefined ? "state " + w.state : w.told ? "ready, not started" : w.any ? "loaded, not ready" : "silent") + ")");
                if (late === 3) TV.log("preview: 3 trailers in a row did not start on this screen, none before APL TV's next start");
                stop();
                return;
            }
            if (!ok(w)) stop();
        }, 500);
        TV.log("preview: trailer of " + TV.folders.inLog(w.item) + (TV.WEB ? " (YouTube's player)" : ""));
    }
    /* YouTube's player in a frame: the helper's page (muted and ready, told to play once it says it is muted:
       service/service.js /yt, as a phone's trailer on Home, js/home.js), or in a web browser (no helper) YouTube's own
       embedded player, its messages said in the helper page's words */
    function viaWeb() { return !!TV.WEB; }
    function frameTo(f, yt) {
        f.tabIndex = -1; f.setAttribute("allow", "autoplay; encrypted-media"); f.setAttribute("aria-hidden", "true");
        if (!viaWeb()) { f.src = TV.ytPage() + "?v=" + encodeURIComponent(yt) + "&cue=1&mute=1"; return; }
        // the web page gives no address to the sites it asks (web/build.js no-referrer): YouTube refuses to play without it (153)
        f.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
        f.onload = function () { tell(f, { event: "listening", id: 1, channel: "widget" }); };
        f.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(yt) + "?autoplay=1&mute=1&controls=0&rel=0&playsinline=1&iv_load_policy=3&disablekb=1&fs=0&cc_load_policy=0&enablejsapi=1&origin=" + encodeURIComponent(location.origin);
    }
    function tell(f, o) { try { if (f && f.contentWindow) f.contentWindow.postMessage(JSON.stringify(o), "*"); } catch (e) {} }
    function fcmd(f, c) {
        if (!viaWeb()) tell(f, { apltvCmd: c });
        else tell(f, { event: "command", func: { play: "playVideo", pause: "pauseVideo", mute: "mute", unmute: "unMute" }[c], args: [] });
    }
    // { apltvYt, muted, state, t, d, error }, or null: not the player's
    function heard(m) {
        if (!viaWeb()) return m && m.apltvYt ? m : null;
        if (!m || !m.event) return null;
        if (m.event === "onReady") return { muted: 1 };                 // asked muted (mute=1): it starts so
        if (m.event === "onError") return { error: m.info };
        if (m.event === "onStateChange") return { state: m.info };
        if (m.event === "infoDelivery" && m.info) return { state: m.info.playerState, t: m.info.currentTime, d: m.info.duration };
        return null;
    }
    function cmd(w, c) { fcmd(w.f, c); }
    function show(w, yes) { var b = w.f && w.f.parentNode; if (b) { if (yes) fit(w.f, b); b.classList.toggle("is-on", yes); if (w.owner === "card") TV.openCard.playing(yes); } }
    global.addEventListener("message", function (ev) {
        var w = cur;
        if (!w || !w.f || ev.source !== w.f.contentWindow) return;
        var m; try { m = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data; } catch (e) { return; }
        m = heard(m);
        if (!m) return;
        w.any = true; if (m.state !== undefined && m.state !== null) w.state = m.state;
        if (m.error !== undefined && m.error !== null) { failed[w.yt] = 1; TV.log("preview: trailer refused (" + m.error + ")"); stop(); return; }
        if (m.muted === 1 && !w.told) { w.told = true; cmd(w, "play"); return; }
        if (m.state === 1 && !w.playing && (w.told || viaWeb())) {
            w.playing = true; late = 0;
            if (sound()) cmd(w, "unmute");
            // YouTube's own words over its first seconds (its title, its channel) are left out
            setTimeout(function () { if (cur === w && !w.ending && ok(w)) { show(w, true); fullSoon(w, 5000); } }, 2000);
            return;
        }
        // its end: the picture back before YouTube draws its own last screen, and not again for this title
        if (w.playing && !w.ending && ((m.d > 0 && m.t > 0 && m.d - m.t < 1.6) || m.state === 0)) {
            w.ending = true;
            setFull(false);
            show(w, false);
            setTimeout(function () { if (cur === w) { ended = w.item; stop(); } }, 400);
        }
    });
    /* (2.4.7, #166) Full-Screen Trailers (Settings > Playback, off at first): once its trailer has played 5 s without a key,
       the page steps aside and the trailer has the whole screen. Any key brings the page back, and does nothing else; the
       trailer goes on behind it, and takes the screen again after 10 s without a key. */
    var fullTimer = null, full = false, touched = 0;
    function setFull(yes) { if (full === yes) return; full = yes; document.documentElement.classList.toggle("tpv-full", yes); }
    function fullSoon(w, ms) {
        clearTimeout(fullTimer);
        if (!TV.pref("previewFull") || (w.host && w.owner !== "detail")) return;        // (a page whose trailer is inside it stays)
        fullTimer = setTimeout(function () {
            var quiet = Date.now() - Math.max(TV.keyAt || 0, touched);
            if (cur !== w || w.ending || !ok(w)) return;
            if (quiet < ms - 200) { fullSoon(w, ms); return; }
            setFull(true);
        }, ms);
    }
    function pageBack(e) {
        touched = Date.now();
        if (!full) return;
        setFull(false);
        if (cur) fullSoon(cur, 10000);
        if (e && e.type === "keydown") { TV.keyAt = Date.now(); e.preventDefault(); e.stopImmediatePropagation(); }
    }
    global.addEventListener("keydown", pageBack, true);
    ["pointerdown", "pointermove", "wheel"].forEach(function (n) { global.addEventListener(n, pageBack, true); });
    /* At once: the sound stops and the picture comes back (a short fade); the frame goes a moment later */
    function stop() {
        clearTimeout(timer); timer = null;
        clearTimeout(fullTimer); setFull(false);
        clearInterval(watch); watch = null;
        var w = cur; cur = null;
        if (!w || !w.f) return;
        var f = w.f;
        cmd(w, "mute"); cmd(w, "pause");
        show(w, false);
        setTimeout(function () { try { f.src = "about:blank"; } catch (e) {} if (f.parentNode) f.parentNode.removeChild(f); if (!cur || !cur.f) TV.blackbox.yt(!!TV.ytPlaying); }, 300);
    }
    // a key that changed something elsewhere (OK opening a page, Back, a menu): stopped as soon as the page says so
    global.addEventListener("keydown", function () { if (cur) setTimeout(function () { if (cur && !cur.still()) stop(); }, 0); }, true);
    document.addEventListener("visibilitychange", function () { if (document.hidden) stop(); });
    /* Android: APL TV left the screen (Home, another app: MainActivity onPause calls TV.blackbox.away). Its page is not
       told (document.hidden stayed false on the emulator): the trailer went on playing behind the other app */
    if (TV.blackbox && TV.blackbox.away) {
        var wasAway = TV.blackbox.away;
        TV.blackbox.away = function (on) { away = !!on; if (on) stop(); return wasAway.apply(this, arguments); };
    }
    // memory short (js/core.js TV.memoryLow): stopped, and none for 10 minutes
    if (TV.onMemoryLow) TV.onMemoryLow(function () { var was = !!(cur && cur.f); restUntil = Date.now() + 600000; stop(); return was ? "trailer preview" : ""; });

    /* (3.2, #219) a box with little memory that was asked to play trailers here, and stopped while one played: YouTube's
       own app has them again, and it is said. Not a TV left alone (its standby), nor one that left the screen */
    if (TV.YT_TIGHT && TV.pref("ytTight")) TV.blackbox.ready.then(function () {
        var p = TV.blackbox.prev;
        if (!p || !p.yt || p.end || p.away || !p.shown || p.idle > 600000) return;
        TV.setPref("ytTight", false);
        TV.save("ytClosed", 1);                                         // (3.3, #219) said beside the choice (js/settings.js)
        TV.log("trailers in APL TV: off again, the last session stopped while one played");
        setTimeout(function () { TV.toast(T("APL TV closed during a trailer: they open in YouTube again."), 9000); }, 6000);
    });

    TV.preview = { delay: delay,
        want: want, leave: leave, stop: stop,
        frame: { to: frameTo, cmd: fcmd, heard: heard },               // (3.1) js/beforemovie.js: the same player, whole screen
        can: can,                                                       // Settings > Playback shows its rows
        busy: function () { return !!cur; }                             // Home's banner waits instead of going to its next title
    };
})(window);

/* ============================================================
   cast.js: (2.3) AirPlay and Chromecast, from the player.

   AirPlay: Safari (iPhone, iPad, Mac) shows the button when the page's
   own video plays an address (not a stream rebuilt in the page, a
   "blob:") and an Apple TV or an AirPlay TV is there. It opens Apple's
   own list of screens. APL TV's iPhone app plays most videos with
   Apple's player instead: nothing shows then.

   Chromecast: the web version in Chrome or Edge on a computer, over
   https only (Google's sender refuses an http page). Google's sender
   is loaded the first time the player opens, from Google; the button
   shows when a Chromecast is found, for an mp4 or an HLS address
   (an Xtream channel is asked as HLS). The Chromecast then fetches the
   stream itself, with Google's player (the Default Media Receiver).
   Many IPTV providers refuse it (another address, other headers, one
   connection at a time, no CORS on HLS): APL TV says so, and the
   video goes on here.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t;
    if (!TV.osd || !TV.osd.addButton) return;
    function iconsChanged() { if (TV.osd.iconsChanged) TV.osd.iconsChanged(); }
    function pageVideo() { return document.querySelector("video.pvideo"); }

    /* ---------- AirPlay ---------- */
    var AIR = typeof global.WebKitPlaybackTargetAvailabilityEvent !== "undefined", airOn = false, hooked = null;
    function hookAir() {
        var v = pageVideo();
        if (!v || v === hooked) return;
        hooked = v;
        v.setAttribute("x-webkit-airplay", "allow");
        v.addEventListener("webkitplaybacktargetavailabilitychanged", function (e) {
            var on = e.availability === "available";
            if (on !== airOn) { airOn = on; iconsChanged(); }
        });
        // the button needs the video's address: drawn again once it has one, and when it goes
        v.addEventListener("loadedmetadata", function () { if (airOn) iconsChanged(); });
        v.addEventListener("emptied", function () { if (airOn) iconsChanged(); });
        v.addEventListener("webkitcurrentplaybacktargetiswirelesschanged", function () {
            if (v.webkitCurrentPlaybackTargetIsWireless) TV.toast(T("Playing with AirPlay"));
            iconsChanged();
        });
    }
    // the page's video plays an address AirPlay can hand over (the native player of the iPhone app, MSE's blob: cannot)
    function inPage() {
        var v = pageVideo(), src = v && (v.currentSrc || v.src);
        return !!src && !/^blob:/i.test(src) && v.readyState > 0 && !v.ended;
    }
    if (AIR) TV.osd.addButton({ id: "airplay", icon: "airplay", label: function () { return "AirPlay"; },
        show: function () { hookAir(); return airOn && inPage(); },
        run: function () { var v = pageVideo(); try { v.webkitShowPlaybackTargetPicker(); } catch (e) { TV.log("airplay: " + e.message); } } });

    /* ---------- Chromecast ---------- */
    var SDK = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
    var CHROME = /Chrome\//.test(global.navigator.userAgent || "") && !/OPR\/|SamsungBrowser|Electron/.test(global.navigator.userAgent || "");
    var CAN_CAST = !!(TV.WEB && !TV.PHONE && !TV.DESKTOP && CHROME && global.isSecureContext);
    var castTried = false, castState = "", ctx = null, casting = "";
    function framework() { var c = global.cast; return c && c.framework; }
    function loadCast() {
        if (castTried) return;
        castTried = true;
        global.__onGCastApiAvailable = function (ready) {
            if (!ready) { TV.log("cast: no Cast in this browser"); return; }
            try { initCast(); } catch (e) { TV.log("cast: " + e.message); }
        };
        var s = document.createElement("script");
        s.src = SDK; s.async = true;
        s.onerror = function () { TV.log("cast: Google's sender did not load"); };
        document.head.appendChild(s);
        TV.log("cast: Google's sender asked");
    }
    function initCast() {
        var F = framework(), C = global.chrome && global.chrome.cast;
        if (!F || !C) return;
        ctx = F.CastContext.getInstance();
        ctx.setOptions({ receiverApplicationId: C.media.DEFAULT_MEDIA_RECEIVER_APP_ID, autoJoinPolicy: C.AutoJoinPolicy.ORIGIN_SCOPED });
        castState = ctx.getCastState();
        ctx.addEventListener(F.CastContextEventType.CAST_STATE_CHANGED, function (e) {
            castState = e.castState;
            if (castState !== "CONNECTED") casting = "";
            iconsChanged();
        });
        TV.log("cast: ready (" + castState + ")");
        iconsChanged();
    }
    function isPrivate(h) { return /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$|[^.]+$)/i.test(h); }
    // what the Chromecast can be asked to play: { url, type, live } (an Xtream channel's .ts asked as HLS, which Xtream gives)
    function castable() {
        var cur = TV.player.current(), url = cur && cur.url, m = /^(https?):\/\/([^\/:?#]+)[^?#]*/i.exec(url || "");
        if (!m || isPrivate(m[2])) return null;
        var path = m[0].toLowerCase(), live = TV.osd.mode() === "live";
        if (/\.m3u8$/.test(path)) return { url: url, type: "application/x-mpegURL", live: live };
        if (/\.(mp4|m4v)$/.test(path)) return { url: url, type: "video/mp4", live: live };
        if (live && /\/live\/[^\/]+\/[^\/]+\/\d+\.ts$/.test(path)) return { url: url.replace(/\.ts(\?|$)/i, ".m3u8$1"), type: "application/x-mpegURL", live: true };
        return null;
    }
    function nowTitle() {
        var v = TV.osd.vodNow && TV.osd.vodNow(), c = TV.osd.current && TV.osd.current();
        if (c && TV.osd.mode() === "live") return c.name;
        return v && v.item ? (v.item.title || v.item.name || "") + (v.ep ? " · " + T("S{s} E{e}", { s: v.ep.season, e: v.ep.episode }) : "") : "APL TV";
    }
    function refused(dev) {
        TV.alert({ title: T("Cast Did Not Work"), message: T("{device} could not play this stream. Many IPTV providers only let the screen that asked for a stream play it (another address, other headers, one connection at a time). It goes on playing here.", { device: dev || "Chromecast" }) });
    }
    function castNow() {
        var what = castable(), F = framework(), C = global.chrome && global.chrome.cast;
        if (!what || !ctx || !F || !C) return;
        var session = ctx.getCurrentSession();
        if (session && casting === what.url) {
            TV.menu(session.getCastDevice().friendlyName, [{ label: T("Stop Casting"), icon: "close", run: function () { ctx.endCurrentSession(true); casting = ""; TV.player.resume(); iconsChanged(); } }]);
            return;
        }
        (session ? Promise.resolve() : ctx.requestSession()).then(function () {
            session = ctx.getCurrentSession();
            if (!session) return;
            var dev = session.getCastDevice().friendlyName, info = new C.media.MediaInfo(what.url, what.type);
            info.streamType = what.live ? C.media.StreamType.LIVE : C.media.StreamType.BUFFERED;
            info.metadata = new C.media.GenericMediaMetadata();
            info.metadata.title = nowTitle();
            var req = new C.media.LoadRequest(info);
            req.autoplay = true;
            if (!what.live) req.currentTime = Math.max(0, TV.player.position() || 0);
            TV.log("cast: " + (what.live ? "live " : "") + what.type + " to " + dev);
            return session.loadMedia(req).then(function () {
                casting = what.url;
                TV.player.pause();
                TV.toast(T("Playing on {tv}", { tv: dev }));
                iconsChanged();
                // the Chromecast took the address but could not play it (its player says so a moment later)
                var media = session.getMediaSession();
                if (media) media.addUpdateListener(function (alive) {
                    if (!alive || media.playerState !== "IDLE" || media.idleReason !== "ERROR" || casting !== what.url) return;
                    casting = ""; TV.player.resume(); iconsChanged(); refused(dev);
                });
            }, function (e) {
                TV.log("cast: refused (" + (e && (e.code || e.message || e)) + ")");
                refused(dev);
            });
        }, function (e) {
            if (e === "cancel" || (e && e.code === "cancel")) return;                  // the list closed without a choice
            TV.log("cast: no session (" + (e && (e.code || e)) + ")");
        });
    }
    if (CAN_CAST) TV.osd.addButton({ id: "cast", icon: function () { return casting ? "castOn" : "cast"; }, label: function () { return casting ? T("Stop Casting") : "Chromecast"; },
        show: function () {
            loadCast();
            return !!ctx && !!castState && castState !== "NO_DEVICES_AVAILABLE" && !!castable();
        },
        run: castNow });

    TV.cast = { debug: function () { return { airplay: AIR, airOn: airOn, inPage: inPage(), canCast: CAN_CAST, tried: castTried, state: castState, casting: casting, castable: castable() }; } };
})(window);

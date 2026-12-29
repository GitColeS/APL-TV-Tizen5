/* ============================================================
   core.js: small shared tools.
   DOM helpers, preferences, IndexedDB cache, HTTP, interface sounds
   (the same as APL Launcher), toast, icons, remote keys, time.
   ES5 only: the app must also run on Tizen 4 screens (Chromium 56).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV = global.TV || {};
    var T = TV.t;
    /* (2.1.3) Samsung TVs of 2018 to 2020 (Tizen 4.0 to 5.5, Chromium 56 to 69, V8 before 7.0) sort more than ten items in
       an order of their own where two of them are equal: the newest additions with the same date, the categories in your
       language first, came out shuffled. There a sort keeps the order the items had where they are equal, as every newer
       engine does; the engine's own sort still does the work. Newer engines (stable already) keep their sort untouched. */
    (function () {
        var a = [], i;
        for (i = 0; i < 64; i++) a.push({ k: i % 2, i: i });
        a.sort(function (x, y) { return x.k - y.k; });
        for (i = 1; i < a.length; i++) if (a[i].k === a[i - 1].k && a[i].i < a[i - 1].i) break;
        if (i === a.length) return;
        var own = Array.prototype.sort;
        function byText(x, y) { var p = String(x.v), q = String(y.v); return p < q ? -1 : p > q ? 1 : x.i - y.i; }
        Object.defineProperty(Array.prototype, "sort", { configurable: true, writable: true, value: function (cmp) {
            if (cmp !== undefined && typeof cmp !== "function") return own.call(this, cmp);
            var n = this.length >>> 0, w = [], undef = 0, k;
            if (n < 2) return this;
            for (k = 0; k < n; k++) { if (!(k in this)) continue; if (this[k] === undefined) undef++; else w.push({ v: this[k], i: k }); }
            own.call(w, cmp ? function (x, y) { return cmp(x.v, y.v) || x.i - y.i; } : byText);
            for (k = 0; k < w.length; k++) this[k] = w[k].v;
            for (; k < w.length + undef; k++) this[k] = undefined;
            for (; k < n; k++) delete this[k];
            return this;
        } });
    })();
    /* Where APL TV runs: a Samsung screen (Tizen), an LG TV (webOS), or the PC preview */
    TV.TIZEN = !!global.tizen;
    TV.WEBOS = !TV.TIZEN && !!(global.PalmSystem || global.PalmServiceBridge || global.webOSSystem);
    TV.ANDROID = !TV.TIZEN && !TV.WEBOS && !!global.APLAndroid;      // the Android app (android/), js/android.js
    TV.PREVIEW = !TV.TIZEN && !TV.WEBOS && !TV.ANDROID;
    // (2.0) APL TV for Linux, Windows and macOS (desktop/, Electron): the same page, its helper inside the app
    TV.DESKTOP = TV.PREVIEW && !!global.APLDesktop;
    /* (2.3) APL TV in a web browser (web.aplsuite.com, web/build.js): the same page without a helper of its own;
       js/web.js reads what a provider does not let a web page read through APL TV's relay (text only, never a video).
       TV.WEB_TOUCH: a phone or a tablet's browser, laid out as in the iPhone app (fitPhone below) */
    TV.WEB = TV.PREVIEW && !TV.DESKTOP && !!global.APLWeb;
    TV.WEB_TOUCH = false;
    try { TV.WEB_TOUCH = TV.WEB && global.matchMedia("(hover: none) and (pointer: coarse)").matches; } catch (e) {}
    // (2.0) a touch screen: a computer, or an Android phone or tablet (not a TV): js/touch.js
    TV.TOUCH = TV.DESKTOP || TV.WEB || (TV.ANDROID && typeof global.APLAndroid.touchScreen === "function" && !!global.APLAndroid.touchScreen());
    TV.PLATFORM = TV.TIZEN ? "tizen" : TV.WEBOS ? "webos" : TV.ANDROID ? "android" : TV.DESKTOP ? "desktop" : TV.WEB ? "web" : "preview";
    // (2.3) a page that plays with hls.js and mpegts.js in a <video>: a computer (desktop/) or a web browser
    TV.MSE_PLAYER = TV.DESKTOP || TV.WEB;
    /* (2.0) APL TV for iPhone and iPad (ios/): the iOS app gives the page the Android app's link (window.APLAndroid,
       so TV.ANDROID) and its own (window.APLiOS). Its App Store build has no torrents and no debrid service. */
    TV.IOS = TV.ANDROID && !!global.APLiOS;
    /* the store this package came from: "play", "amazon", "apple", "samsung", "lg", "" for ours (GitHub). A store's package shows no price nor
       link to buy elsewhere (js/ui.js becomeSupporter, js/app.js DONATE); Google Play's and Apple's bring every update */
    TV.STORE = "";
    try { TV.STORE = TV.IOS ? (global.APLiOS.store ? "apple" : "") : TV.ANDROID && typeof global.APLAndroid.store === "function" ? String(global.APLAndroid.store() || "") : String(global.TV_STORE || ""); } catch (e) {}      // (2.5.7) "samsung", "lg": written in their package (js/dev.local.js: tools/make-webos.py --store, tools/make-samsung.py)
    if (TV.IOS) TV.PLATFORM = "ios";
    // (2.5.7) or a store's package made without them (the same file: --no-torrents)
    TV.NO_TORRENTS = (TV.IOS && !!global.APLiOS.store) || !!global.TV_NO_TORRENTS;
    /* (2.5.9) Samsung's store keeps a background service for its partners: that package has none (tools/make-samsung.py,
       samsung/js/nohelper.js). TV.HELPED: APL TV has its helper here, so what only a helper does is offered (recordings,
       timeshift, editing on the phone...): everywhere but in a web browser and in that package */
    TV.NO_HELPER = !!global.TV_NO_HELPER;
    TV.HELPED = !TV.WEB && !TV.NO_HELPER;
    /* the page that plays a YouTube video in a frame (it wants a page on http or https around it): the helper's own; in
       the package without one, the accounts server's (TV.helper.YT). "": none here */
    TV.ytPage = function () { var H = TV.helper; return !H ? "" : H.YT || (H.PORT ? "http://127.0.0.1:" + H.PORT + "/yt" : ""); };
    /* A device with little memory (a Fire TV Stick has 1 GB for everything, 0.2 free while a channel plays): the page
       was stopped by Android when the playlist's refresh came on top of the video and the guides. TV.LOW_RAM is what the
       device says; TV.SMALL (below, with Settings > Display > Light Mode) keeps the heavy work away from playback
       (js/data.js, js/epg.js, js/home.js; Helper.java and Player.java do the same on their side).
       1 GB: light; 2 GB or more: normal (an Android device under 1.6 GB). (2.1.3) A TV or a box without a touch screen:
       light up to 2.5 GB (TV.TV_2G, below). Android TV and Fire TV only: Samsung and LG TVs stay as they are. */
    TV.RAM_MB = 0;
    TV.LOW_RAM = (function () {
        try {
            /* Android's own "low-RAM device" counts too (a crash report: a Hisense of 1.8 GB that Android calls low-RAM,
               closed during a movie with Light Mode off) */
            if (TV.ANDROID && global.APLAndroid.memory) { var m = JSON.parse(global.APLAndroid.memory() || "{}"); TV.RAM_MB = m.total || 0; TV.RAM_EXACT = TV.RAM_MB > 0; return (TV.RAM_MB > 0 && TV.RAM_MB < 1600) || m.small === true; }
            // an older Android package: the browser's own figure, rounded down (1 = 1 to 2 GB)
            var dm = global.navigator.deviceMemory;
            if (TV.ANDROID && dm) { TV.RAM_MB = dm * 1024; return dm <= 1; }
            /* (2.4.2) Samsung: the TV's own figure; LG: the one its helper gave (js/helper.js learn, its /proc/meminfo) at an
               earlier start. Crash reports #186 #301 #307: Samsung TVs of 2020-2021 with 17 to 65 MB free, closed by
               a big playlist */
            if (TV.TIZEN && global.tizen.systeminfo && global.tizen.systeminfo.getTotalMemory) TV.RAM_MB = global.tizen.systeminfo.getTotalMemory() / 1048576 || 0;
            if (TV.WEBOS) TV.RAM_MB = +global.localStorage.getItem("apltv.helperRamMB") || 0;
            if ((TV.TIZEN || TV.WEBOS) && TV.RAM_MB > 0) { TV.RAM_EXACT = true; return TV.RAM_MB < 1600; }
        } catch (e) {}
        return false;
    })();
    TV.SMALL = TV.LOW_RAM;          // until Settings are read (below)
    if (TV.PREVIEW) { document.body.classList.add("is-preview"); document.documentElement.style.background = "#000"; }
    if (TV.TOUCH) document.documentElement.classList.add("is-touch");
    // (2.0) a phone or a tablet: the same look with less for its graphics chip to draw (css/tv2.css .is-phone, js/ui.js TV.bg)
    TV.PHONE = !!(TV.ANDROID && TV.TOUCH) || TV.WEB_TOUCH;
    if (TV.PHONE) document.documentElement.classList.add("is-phone");
    if (TV.WEB) document.documentElement.classList.add("is-web");
    /* (2.1) a phone or a tablet scrolls with its own scrolling (its glide, its bounce, stopped where the finger leaves it),
       not the remote's moves played under the finger (js/ui.js natScroll, js/touch.js, css/tv2.css .is-native) */
    TV.NATIVE = TV.PHONE;
    if (TV.NATIVE) document.documentElement.classList.add("is-native");
    /* A computer's window of any size: the 1920 x 1080 page zoomed to it (letterboxed when the window is not 16:9) */
    /* The page fills a window of another shape (the Steam Deck's 16:10: the rows go on lower), and the video the
       whole window (TV.player.FULL), letterboxed inside it. (2.3) Also a phone's browser held sideways for a video. */
    var fitDesk = function () {
        var w = global.innerWidth || 1920, h = global.innerHeight || 1080;
        var z = Math.round(Math.min(w / 1920, h / 1080) * 1000) / 1000;
        document.documentElement.style.zoom = String(z);
        /* the page as big as the window: the OLED screen's shift (js/saver.js) moves the body, and a moved body holds
           the page's fixed layers; at 1080 high, a Steam Deck OLED had a black band under every page */
        var pw = Math.max(1920, Math.round(w / z)), ph = Math.max(1080, Math.round(h / z));
        document.documentElement.style.width = document.body.style.width = pw + "px";
        document.documentElement.style.height = document.body.style.height = ph + "px";
        var F = TV.player && TV.player.FULL;
        if (F) { F[2] = pw; F[3] = ph; }
        TV.fitN = (TV.fitN || 0) + 1;                   // (2.3) the rows read their width again (js/ui.js Strip)
    };
    /* (2.5.8) An LG TV in 4K: LG draws an app at the size its package asks for (appinfo.json, read when it is installed), and
       APL TV's second package asks for 3840 x 2160 (tools/make-webos.py, Settings > Display > Interface Resolution). The same
       1920 x 1080 page, zoomed as in a computer's window: everything is drawn at the panel's own sharpness. */
    TV.UHD_PAGE = TV.WEBOS && (global.innerWidth || 1920) > 2500;
    if (TV.UHD_PAGE) document.documentElement.classList.add("is-uhd");
    if (TV.DESKTOP || (TV.WEB && !TV.PHONE) || TV.UHD_PAGE) {
        if (!TV.UHD_PAGE) document.documentElement.classList.add("is-desktop");
        fitDesk();
        global.addEventListener("resize", fitDesk);
        global.addEventListener("load", fitDesk);
    }
    /* (2.0) A phone held upright: the page is TV.PW (760) wide instead of 1920 and as tall as the screen; css/tv2.css
       .is-portrait lays it out. (iPhone 08/12) 760, not 1080: at 1080 a 402-point iPhone showed the TV's text at 7 to 11
       points; at 760 it is 1.4 times bigger, the size of a phone app's text. The video plays sideways only (js/osd.js),
       the picture behind Live TV and the Guide fills the page (TV.player.FULL). TV.turned(fn): told after a turn. */
    TV.PORTRAIT = false;
    TV.PW = 760;
    /* (iPhone 08/12) TV.PORTRAIT is the phone layout: a phone held upright, or (iOS) a phone held sideways (TV.WIDE, its short
       side under 600 points) and a bigger screen upright (an iPad, a foldable open). On iOS its width follows the screen at
       PX_PT page pixels a point (760 on a 402-point iPhone): the words keep their size whatever the shape, the rows and
       grids take what is there. Android keeps 760 upright and the TV's 1920 sideways.
       (3.6.2, #223) Android too on a bigger screen upright (a foldable open, a tablet: its short side 600 dp or more): at 760
       everything was twice too big there. TV.ROOMY: upright, with room for two columns (css .is-roomy, js/catcol.js) */
    TV.WIDE = false; TV.ROOMY = false;
    var PX_PT = 760 / 402;
    /* (2.0, iPhone) TV.safe: the status bar's and the home bar's room in page pixels (js/core.js fitPhone); TV.barRoom():
       what the tabs take at the bottom of a phone held upright (css/tv2.css --bar-room) */
    TV.safe = { top: 0, right: 0, bottom: 0, left: 0 };
    // (2.1) the bar across the bottom, its height over the home bar's room (css/tv2.css --bar-room)
    TV.barRoom = function () { return !TV.PORTRAIT ? 0 : (TV.WIDE ? 80 + Math.max(10, TV.safe.bottom - 18) + 10 : 108 + Math.max(14, TV.safe.bottom - 14) + 10) + (TV.podRoom || 0); };
    var turnFns = [];
    TV.turned = function (fn) { turnFns.push(fn); };
    if (TV.PHONE) {
        var vpTag = document.querySelector("meta[name=viewport]"), fitDone = false, lastShape = "", webVideo = false;
        // (2.3) a phone's browser follows the iPhone app's rules (the page's width from the screen's, in points)
        var IOSLIKE = TV.IOS || TV.WEB;
        var fitPhone = function () {
            var A = global.APLAndroid, tall = false, sz = [0, 0];
            if (TV.WEB) {
                /* (2.3) a browser: the screen's side across as the phone is held, in CSS pixels (an iPhone's points), and
                   the height the browser's bars leave. innerWidth and innerHeight follow the page's own width once it is
                   set (below), but keep the shape */
                var iw = global.innerWidth || 1, ih = global.innerHeight || 1, sw = (global.screen && global.screen.width) || iw, sh = (global.screen && global.screen.height) || ih;
                tall = ih > iw;
                var across = tall ? Math.min(sw, sh) : Math.max(sw, sh);
                sz = [across, Math.round(across * ih / iw)];
            } else try { tall = !!A.portrait(); sz = String(A.screenSize() || "").split("x").map(Number); } catch (e) {}
            /* (a stage of exactly 16:9 sideways is iOS's box for a video playing: the player is laid out for the TV's 1920.
               APLAndroid.videoStage() says it outright where the app has it, so a 16:9 iPhone (SE, 8) held sideways for
               the menus keeps the phone layout) (2.3) A browser: a video playing while the phone is held sideways */
            var box = TV.WEB ? webVideo && !tall : A && typeof A.videoStage === "function" ? !!A.videoStage() : !tall && sz[1] > 0 && Math.abs(sz[0] / sz[1] - 16 / 9) < 0.02;
            /* (Android 08/12) a phone held sideways: the phone layout too, as on an iPhone, where the app says when a video
               has the screen (videoStage) and the screen's density (its size in dp). An older app keeps the TV's layout. */
            var dens = 0;
            try { if (!TV.IOS && A && typeof A.videoStage === "function" && typeof A.density === "function") dens = +A.density() || 0; } catch (e) {}
            var side = IOSLIKE || (!tall && dens > 0), pt = IOSLIKE || !dens ? sz : [sz[0] / dens, sz[1] / dens];
            var compact = (tall && !(TV.WEB && webVideo)) || (side && !box && pt[0] > 0 && pt[1] > 0 && Math.min(pt[0], pt[1]) < 600);
            var bigUp = tall && dens > 0 && Math.min(pt[0], pt[1]) >= 600;
            var w = !compact ? 1920 : (IOSLIKE || !tall || bigUp) && pt[0] > 0 ? Math.max(700, Math.round(pt[0] * PX_PT)) : 760;
            var h = compact && sz[0] > 0 ? Math.round(w * sz[1] / sz[0]) : 1080;
            /* (iPad 09/12) an iPad held sideways keeps the TV's layout, but its screen is not 16:9 (an iPad mini is 1133 x 744
               points). Told width=1920 and height=1080, iOS kept the 1080 and made the page 1645 wide: the top bar sat off
               centre, the search field and the Settings list went past the right edge and their rows could not be touched.
               Told the width alone, the page is 1920 wide and as tall as the screen's shape makes it (1261 on an iPad mini):
               the pages go on lower, as on a Steam Deck (TV.DESKTOP above). TV.player.FULL stays 1080: a video sideways plays
               in iOS's 16:9 box (videoStage), where the page is 1920 x 1080 again. */
            var tallTV = !compact && TV.IOS && sz[0] > 0 && sz[1] > 0 ? Math.max(1080, Math.round(1920 * sz[1] / sz[0])) : 0;
            if (TV.IOS) [document.documentElement, document.body].forEach(function (n) { if (n) n.style.height = tallTV > 1080 ? tallTV + "px" : ""; });
            var F = TV.player && TV.player.FULL;
            if (F) { F[2] = w; F[3] = h; }
            /* (2.3) a browser on the TV's layout (a tablet sideways, a video on a phone): the 1920 x 1080 page zoomed to the
               window, as on a computer; the phone layout takes the window's own scale back */
            if (TV.WEB) {
                if (!compact) fitDesk();
                else {
                    [document.documentElement, document.body].forEach(function (n) { if (n) { n.style.zoom = ""; n.style.width = ""; n.style.height = ""; } });
                    /* a video whole screen in a phone's browser that stays upright: whole screen, the browser lays the page
                       out at the screen's own width whatever the viewport asked (seen: the player's bar twice too big and
                       cut); the page is brought to it */
                    var iw2 = global.innerWidth || w;
                    if (document.fullscreenElement && iw2 < w * 0.9) { document.documentElement.style.zoom = String(iw2 / w); document.documentElement.style.width = w + "px"; }
                }
            }
            /* (2.0, iPhone) the page under the status bar and the home bar: their room (APLAndroid.safeInsets(), "top,right,
               bottom,left" in the unit of screenSize) as --safe-top... in page pixels, for css/tv2.css .is-portrait */
            var ins = [0, 0, 0, 0], k = compact && sz[0] > 0 ? w / sz[0] : 0, rs = document.documentElement.style;
            try { if (k && typeof A.safeInsets === "function") ins = String(A.safeInsets() || "").split(",").map(Number); } catch (e) {}
            /* (3.6) Android: the tabs come 30 px into an iPhone's room for its home bar (css/tv2.css .tabs), and Android's is
               lower, with buttons to press for some: those 30 px on top of it, so they stay clear of it */
            ["top", "right", "bottom", "left"].forEach(function (n, i) { TV.safe[n] = Math.round((ins[i] || 0) * k) + (n === "bottom" && ins[i] > 0 && k && !TV.IOS ? 30 : 0); rs.setProperty("--safe-" + n, TV.safe[n] + "px"); });
            var shape = (compact ? "c" : "t") + w + "x" + h + (TV.IOS ? "" : " " + ins.join());
            if (fitDone && shape === lastShape) return;
            var was = fitDone; fitDone = true; lastShape = shape;
            TV.PORTRAIT = compact; TV.WIDE = compact && w > h; TV.ROOMY = compact && !TV.WIDE && w >= 1100;
            if (compact) TV.PW = w;
            rs.setProperty("--pw", w + "px");
            /* (2.1.2) iOS: the page's scale held where it is (what the screen's width makes it). iOS zooms in on a field
               whose letters are small on screen, and the page's real fields (js/ui.js TV.REAL_TYPE) would have pulled
               the whole page bigger and sideways under the finger */
            var lock = "";
            if (IOSLIKE && sz[0] > 0) { var sc = (sz[0] / (compact ? w : 1920)).toFixed(6); lock = ", initial-scale=" + sc + ", minimum-scale=" + sc + ", maximum-scale=" + sc; }
            if (vpTag) vpTag.setAttribute("content", TV.WEB && !compact ? "width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no"
                : compact ? "width=" + w + lock + ", user-scalable=no" : TV.IOS ? "width=1920" + lock + ", user-scalable=no" : "width=1920, height=1080, user-scalable=no");
            document.documentElement.classList.toggle("is-portrait", compact);
            document.documentElement.classList.toggle("is-wide", TV.WIDE);
            document.documentElement.classList.toggle("is-roomy", TV.ROOMY);
            try { A.pageWidth(w); } catch (e) {}
            if (was) setTimeout(function () {
                if (TV.player && TV.player.current && TV.player.current() && TV.player.setRect && TV.player.current().opts) TV.player.setRect(TV.player.current().opts.rect || F);
                turnFns.forEach(function (fn) { try { fn(tall); } catch (e) {} });
            }, 60);
        };
        fitPhone();
        /* (Android 08/12) a video sideways (js/osd.js, multiview, a match's video): the app turns the screen and says so
           (videoStage); a phone already sideways does not turn, so the page is laid out again at once */
        /* (3.8.1) free: sideways because the phone was turned: turned upright again, the page follows (js/live.js), so the
           screen is not held sideways (landscapeFree: an app from 3.8.1) */
        TV.turnsFree = function () { var A = global.APLAndroid; return !TV.WEB && !!A && typeof A.landscapeFree === "function"; };
        TV.videoTurn = function (on, free) {
            var A = global.APLAndroid;
            /* (2.3) a browser: the whole screen and sideways where the browser lets a page ask (Android's Chrome); on an
               iPhone, Safari keeps its bars and the phone is turned by hand. Held sideways, the video has the TV's layout */
            if (TV.WEB) {
                webVideo = !!on;
                var de = document.documentElement, so = global.screen && global.screen.orientation;
                try {
                    if (on && de.requestFullscreen && !document.fullscreenElement) de.requestFullscreen({ navigationUI: "hide" }).then(function () { if (so && so.lock) return so.lock("landscape"); }).catch(function () {});
                    if (!on) { if (so && so.unlock) so.unlock(); if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {}); }
                } catch (e) {}
                fitPhone();
                return;
            }
            try { if (free && TV.turnsFree()) A.landscapeFree(on); else if (A && A.landscape) A.landscape(on); } catch (e) {}
            if (!TV.IOS) fitPhone();
        };
        global.addEventListener("resize", fitPhone);
        global.addEventListener("load", fitPhone);
    }
    if (TV.WEBOS) {
        document.documentElement.classList.add("is-webos");
        var avObj = document.getElementById("av");          // Samsung's video plane: nothing to do on LG
        if (avObj && avObj.parentNode) avObj.parentNode.removeChild(avObj);
    }
    /* webOS system calls (luna://…). onMsg gets each answer; a subscription keeps coming while the
       returned bridge is kept. */
    TV.luna = function (uri, params, onMsg) {
        var B = global.PalmServiceBridge;
        if (!B) { if (onMsg) setTimeout(function () { onMsg({ returnValue: false, errorText: "no webOS" }); }, 0); return null; }
        var b = new B();
        b.onservicecallback = function (txt) { var m = {}; try { m = JSON.parse(txt); } catch (e) {} if (onMsg) onMsg(m); };
        b.call(uri, JSON.stringify(params || {}));
        return b;
    };
    /* (2.1.3) Tizen 4.0 (2018 TVs, Chromium 56) has no CSS Grid at all: the class no-grid lays out what uses one with
       flexbox instead (css/tv.css .no-grid: the sports calendar's month) */
    try { if (!(global.CSS && CSS.supports && CSS.supports("display", "grid"))) document.documentElement.classList.add("no-grid"); } catch (e) {}
    /* Tizen 6.0 (2021 TVs, Chromium 76) has no flex gap: the items of a row would touch.
       There the class no-gap spaces them with margins instead (rules generated at the end of tv2.css). */
    (function () {
        var f = document.createElement("div");
        f.style.display = "flex"; f.style.flexDirection = "column"; f.style.rowGap = "1px"; f.style.position = "absolute";
        f.appendChild(document.createElement("div")); f.appendChild(document.createElement("div"));
        document.body.appendChild(f);
        var works = f.scrollHeight === 1;
        document.body.removeChild(f);
        if (works && !global.TV_NO_GAP) return;
        document.documentElement.classList.add("no-gap");
        /* A margin can only space elements: a bare text next to an icon ("<svg>Play", "IMDb 7,7") is put in a
           span, so the icon and its text keep their space too. Only on these screens. */
        if (!global.MutationObserver) return;
        function isIcon(n) { return n && (n.nodeName === "svg" || n.nodeName === "SVG" || n.nodeName === "IMG"); }
        function wrap(t) {
            if (!t || t.nodeType !== 3 || !t.parentNode || !/\S/.test(t.nodeValue)) return;
            if (!isIcon(t.previousSibling) && !isIcon(t.nextSibling)) return;
            var s = document.createElement("span");
            t.parentNode.insertBefore(s, t); s.appendChild(t);
        }
        function scan(n) {
            if (n.nodeType === 3) { wrap(n); return; }
            if (n.nodeType !== 1) return;
            if (isIcon(n)) { wrap(n.previousSibling); wrap(n.nextSibling); }
            var icons = n.querySelectorAll("svg, img");
            for (var i = 0; i < icons.length; i++) { wrap(icons[i].previousSibling); wrap(icons[i].nextSibling); }
        }
        new MutationObserver(function (list) {
            for (var i = 0; i < list.length; i++) for (var j = 0; j < list[i].addedNodes.length; j++) scan(list[i].addedNodes[j]);
        }).observe(document.body, { childList: true, subtree: true });
        scan(document.body);
    })();

    /* ---------- DOM ---------- */
    TV.$ = function (id) { return document.getElementById(id); };
    TV.el = function (tag, cls, html) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (html !== undefined && html !== null) e.innerHTML = html;
        return e;
    };
    TV.esc = function (s) {
        return String(s === undefined || s === null ? "" : s).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    };
    /* TMDB pictures at the size they are shown. Providers give "original", "w500" or "w600_and_h900_bestv2"
       (600 x 900 for a cover shown 220 px wide: three times the pixels to decode and draw) */
    var SMALLER = { w342: "w185", w500: "w342", w1280: "w780", original: "w780" };     // little memory: covers of a third of the pixels
    /* (2.0, iPhone 08/12) a phone's screen has 1.4 to 1.9 of its pixels for each of the page's (a TV: 1): the next size
       up, or posters and faces looked soft */
    var BIGGER = { w185: "w342", w342: "w500", w500: "w780", w780: "w1280" };
    /* (2.5) a cover (w342) only when it would look soft: three in a row on a phone 1080 or 1206 pixels wide are 315 to 350
       pixels wide each, its own size; w500 was twice the memory for the same picture */
    var fine = 0;
    function sharp() {
        if (!fine) { var s = global.screen || {}, d = global.devicePixelRatio || 1; fine = Math.min(s.width || 0, s.height || 0) * d / 760 || 2; }
        return fine > 1.62;
    }
    /* (2.5.8) A 4K interface has twice the pixels of the page's: posters and backdrops of the next size up, or they looked soft
       next to its words (a computer on a 4K screen, an LG TV in 4K, an Android TV that draws its apps in 4K) */
    var hiAt = -1, hiYes = false;
    TV.hires = function () {
        if (hiAt === (TV.fitN || 0)) return hiYes;
        hiAt = TV.fitN || 0;
        var h = 0, d = global.devicePixelRatio || 1;
        if (TV.UHD_PAGE) h = global.innerHeight || 0;
        else if (TV.DESKTOP || (TV.WEB && !TV.PHONE)) h = Math.min((global.innerWidth || 0) * 9 / 16, global.innerHeight || 0) * d;
        else if (TV.ANDROID && !TV.TOUCH) h = TV.uiRes ? TV.uiRes.drawn() : 0;
        hiYes = h > 1500;
        return hiYes;
    };
    /* Backdrop Quality (Settings > Movie and Series Information): a backdrop that fills the screen in 1920 x 1080 instead of 1280 x 720.
       Jellyfin, Emby and Plex write the size in the picture's address, kept with the library: changed here, without loading
       the library again. Not in Light Mode (memory), nor on a phone (its own sizes, above) */
    TV.canFineBackdrops = function () { return !TV.SMALL && !TV.PHONE; };
    function fullHd(u) {
        return u.replace(/(image\.tmdb\.org\/t\/p\/)[^\/]+\//, "$1w1920/")
            .replace(/\/Images\/Backdrop\?maxWidth=1280&/, "/Images/Backdrop?maxWidth=1920&")
            .replace("/photo/:/transcode?width=1280&height=720&", "/photo/:/transcode?width=1920&height=1080&");
    }
    TV.sized = function (u, w) { if (u && w === "w1280" && TV.canFineBackdrops() && TV.pref("backdropQuality") === "high") return fullHd(String(u)); if (TV.SMALL && SMALLER[w]) w = SMALLER[w]; else if (!TV.SMALL && BIGGER[w] && !TV.PHONE && TV.hires()) w = BIGGER[w]; else if (TV.PHONE && !TV.SMALL && BIGGER[w] && (w !== "w342" || sharp())) w = BIGGER[w]; return u ? String(u).replace(/(image\.tmdb\.org\/t\/p\/)[^\/]+\//, "$1" + w + "/") : u; };
    /* Apple's activity indicator: eight rounded bars around a centre, the brightest one going round (the whole turns
       in eight steps on a layer of its own: nothing is painted again while it turns) */
    TV.spinner = function (size) { return "<span class='aspin' style='width:" + (size || 64) + "px;height:" + (size || 64) + "px'><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>"; };
    TV.cssUrl = function (u) { return u ? 'url("' + String(u).replace(/["\\\n]/g, "") + '")' : "none"; };
    TV.clamp = function (v, a, b) { return v < a ? a : (v > b ? b : v); };

    /* ---------- storage ---------- */
    var PFX = "apltv.";
    /* (2.5.6) What you change is on the disk at once. Chromium keeps localStorage in memory and writes it to the disk now
       and then: once a minute when it changes often, much later after something big went in (10 MB an hour: a downloaded
       update, 3 MB, holds back all that follows). An app closed for good meanwhile (Android's task list, a TV short of
       memory, the power) came back as before: seen on Android, a playlist taken out and another one added, both undone by a
       forced stop more than two minutes later. So each key written is noted here too, with a number, in a small IndexedDB of
       its own (there 0.1 s after: see the black box below), and the last number goes in localStorage (MARK). At the next
       start, when the storage is behind the notes of the session just before it, they are put back in it, and the app
       starts again once, before anything is shown. Not in a browser (several tabs), nor on an iPhone (WebKit writes at once). */
    TV.keeper = (function () {
        var MARK = PFX + "saved", BIG = 400000, P = global.Storage && global.Storage.prototype, ls = null, on = false;
        var n = 0, n0 = 0, had = false, todo = {}, db = null, timer = null, due = 0, stopped = false, whole = false, again = false;
        var at = {}, owner = null, fails = 0;                     // when each key may be noted again; whose notes; the storage was full
        try { ls = global.localStorage; on = !!P && !!ls && !TV.WEB && !TV.IOS && !!global.indexedDB; } catch (e) {}
        var set = P && P.setItem, rem = P && P.removeItem, clr = P && P.clear;
        // the black box (its own copy) and a downloaded version (asked again) are not yours; the mark is this one's
        function mine(k) { return k.indexOf(PFX) === 0 && k !== MARK && k !== PFX + "blackbox" && k !== PFX + "bundle"; }
        function note(k, v) {
            if (stopped || !mine(k)) return;
            n++;
            try { set.call(ls, MARK, String(n)); } catch (e) {}
            todo[k] = { n: n, v: v !== null && v.length > BIG ? undefined : v };
            plan(Math.max(200, (at[k] || 0) - Date.now()));
        }
        function plan(ms) {
            if (!db || stopped || (timer && due <= Date.now() + ms)) return;
            clearTimeout(timer); due = Date.now() + ms;
            timer = setTimeout(function () { timer = null; flush(); }, ms);
        }
        /* A change is noted at once; the same key changed again waits by its size, half a second for 1,000 characters (the
           places in films are written every 10 s while one plays, 200,000 characters in a big library: a TV's memory wears
           out, and 2 % of that is enough). all: whatever waits, the app leaves the screen */
        function flush(all) {
            var now = Date.now(), next = 0, ks = Object.keys(todo).filter(function (k) {
                if (all === true || !(at[k] > now)) return true;
                next = next ? Math.min(next, at[k]) : at[k];
                return false;
            });
            if (!db || stopped) return;
            if (next) plan(next - now);
            if (!ks.length) return;
            try {
                var tx = db.transaction("ls", "readwrite"), st = tx.objectStore("ls"), sent = {};
                tx.onabort = function () { full(tx.error, sent); };
                ks.forEach(function (k) {
                    var x = todo[k];
                    if (x.v === undefined) st["delete"](k); else st.put(x, k);
                    at[k] = now + Math.min(120000, (x.v || "").length / 2);
                    sent[k] = x;
                    delete todo[k];
                });
                if (tx.commit) tx.commit();
            } catch (e) {}
        }
        /* The TV's storage is full: only the small ones from now on (your settings, your playlists), then none. The notes go
           alone, without anything written with them: that would be refused too */
        function full(e, sent) {
            if (stopped) return;
            fails++; BIG = 20000;
            if (fails > 1) stopped = true;
            TV.log("storage: the notes had no room (" + ((e && e.name) || "stopped") + "): " + (stopped ? "none until the next start" : "small ones only"));
            try {
                var tx = db.transaction("ls", "readwrite");
                tx.objectStore("ls")["delete"](global.IDBKeyRange.lowerBound(PFX));       // all but whose they are ("#")
                tx.oncomplete = function () {
                    if (stopped) return;
                    Object.keys(sent).forEach(function (k) { at[k] = 0; if (!todo[k] && sent[k].v !== undefined && (sent[k].v || "").length <= BIG) todo[k] = sent[k]; });
                    flush();
                };
            } catch (x) {}
        }
        if (on) {
            try {
                n = n0 = +ls.getItem(MARK) || 0; had = n > 0;
                // started again in the same process (an update, a language, the notes put back): what the storage says is
                // its memory, maybe not on the disk yet, so the notes stay
                again = global.sessionStorage.getItem(MARK) === "1";
                global.sessionStorage.setItem(MARK, "1");
                // a new install: all there is will be noted from here
                whole = !had;
                for (var i = 0; whole && i < ls.length; i++) if (mine(ls.key(i) || "")) whole = false;
            } catch (e) {}
            P.setItem = function (k, v) { set.apply(this, arguments); if (this === ls) note(String(k), String(v)); };
            P.removeItem = function (k) { rem.apply(this, arguments); if (this === ls) note(String(k), null); };
            P.clear = function () {
                var ks = [], i;
                if (this === ls) for (i = 0; i < ls.length; i++) ks.push(ls.key(i));
                clr.apply(this, arguments);
                ks.forEach(function (k) { note(k, null); });
            };
            global.addEventListener("pagehide", function () { flush(true); });
            document.addEventListener("visibilitychange", function () { flush(true); });
        }
        /* box: TV.blackbox. No session came after the one of the notes (box.prev, one closed in its first 5 s left nothing
           there), or they are let go: a storage written since by a version without them would go back in time. Answers a promise: the storage is as you left it
           (2.5 s at most; never when the app starts again: js/crash.js must not take that session's end for this one's) */
        function start(box, ready) {
            if (!on) return ready;
            return new Promise(function (resolve) {
                var rq;
                function skip() { resolve(); }
                setTimeout(function () { if (!stopped) resolve(); }, 2500);
                try { rq = global.indexedDB.open("aplsave", 1); } catch (e) { ready.then(skip, skip); return; }
                rq.onerror = function () { ready.then(skip, skip); };
                rq.onupgradeneeded = function () { rq.result.createObjectStore("ls"); };
                rq.onsuccess = function () {
                    var d = rq.result, head = null, late = [];
                    try {
                        var cr = d.transaction("ls", "readonly").objectStore("ls").openCursor();
                        cr.onerror = function () { ready.then(skip, skip); };
                        cr.onsuccess = function (e) {
                            var c = e.target.result;
                            if (c) {
                                if (c.key === "#") head = c.value; else if (c.value && c.value.n > n0) late.push({ k: c.key, n: c.value.n, v: c.value.v });
                                c["continue"]();
                                return;
                            }
                            ready.then(function () { if (!read(d, head, late, box)) resolve(); });
                        };
                    } catch (e) { ready.then(skip, skip); }
                };
            });
        }
        function read(d, head, late, box) {
            var prev = box.prev;
            if (again && head) { owner = { started: box.started, whole: head.whole }; put(d, owner, false, function () { db = d; flush(); }); return false; }
            if (head && late.length && (!prev || prev.started <= head.started) && (had || head.whole) && Date.now() - box.started < 10000 && !TV.keyAt) {
                late.sort(function (a, b) { return a.n - b.n; });
                stopped = true;
                var done = 0, last = n;
                late.forEach(function (x) {
                    try { if (x.v === null) rem.call(ls, x.k); else set.call(ls, x.k, x.v); done++; } catch (e) {}
                    if (x.n > last) last = x.n;
                });
                try { set.call(ls, MARK, String(last + 1)); } catch (e) {}
                TV.log("storage: " + done + " changes of the last session had not reached the disk, put back: " + late.slice(0, 12).map(function (x) { return x.k.replace(PFX, "") + (x.v === null ? " (out)" : ""); }).join(", "));
                put(d, head, false, function () { box.giveBack(function () { global.location.reload(); }); });
                return true;
            }
            owner = { started: box.started, whole: whole };
            put(d, owner, true, function () { db = d; flush(); });
            return false;
        }
        // whose notes these are; fresh: the ones of the session before let go
        function put(d, head, fresh, then) {
            var over = false;
            function end() { if (!over) { over = true; then(); } }
            try {
                var tx = d.transaction("ls", "readwrite"), st = tx.objectStore("ls");
                if (fresh) st.clear();
                st.put(head, "#");
                tx.oncomplete = tx.onerror = tx.onabort = end;
            } catch (e) { end(); }
        }
        return { start: start, flush: flush };
    })();
    /* (2.0) Profiles: these are kept for each profile ("resume@p2"); the first profile ("main") keeps the names it
       always had, so nothing moves for a screen with one profile */
    var PER_KEY = { resume: 1, resumeForgot: 1, mylist: 1, likes: 1, recent: 1, favs: 1, subDelay: 1, subOS: 1, reminders: 1, recentSearches: 1, lastWatch: 1, trakt: 1, traktSeen: 1, traktMore: 1, learnWords: 1, tickets: 1, impSeen: 1, chanVol: 1, waiting: 1, feels: 1, podcasts: 1, showTrailers: 1 };          // (2.6) js/learn.js: the words kept; js/showtime.js: the tickets; js/imports.js: ticks brought     // (2.3) traktMore: js/trakt.js titles
    var profileId = "main";
    try { profileId = JSON.parse(global.localStorage.getItem(PFX + "profileNow")) || "main"; } catch (e) {}
    function sk(key) { return PER_KEY[key] && profileId !== "main" ? key + "@" + profileId : key; }
    /* Read once from the screen's storage, then from memory (favorites, resume points… are read for every card) */
    var memo = {};
    TV.load = function (key, fallback) {
        key = sk(key);
        if (Object.prototype.hasOwnProperty.call(memo, key)) return memo[key] === null ? fallback : memo[key];
        try { var v = global.localStorage.getItem(PFX + key); memo[key] = v === null ? null : JSON.parse(v); } catch (e) { memo[key] = null; }
        return memo[key] === null ? fallback : memo[key];
    };
    TV.save = function (key, value) {
        key = sk(key);
        memo[key] = value;
        var text = JSON.stringify(value);
        try { global.localStorage.setItem(PFX + key, text); return true; } catch (e) {
            /* (2.4, #133, mail of 17/12) Storage full: the change lived in memory only, and went at the next start (the
               one after an update: "my favorites and hidden categories are back as before after each update"). Room is
               made (TV.makeRoom: what can be fetched or made again) and it is written again; if it still cannot, it says so. */
            var freed = TV.makeRoom(text.length);
            if (freed) { try { global.localStorage.setItem(PFX + key, text); TV.log("save " + key + ": written after making room (" + freed + " characters)"); return true; } catch (e2) {} }
            TV.log("save failed " + key + ": " + e.message);
            if (!fullSaid) { fullSaid = true; setTimeout(function () { if (TV.toast) TV.toast(T("The screen's storage is full: your last changes may not be kept.")); }, 0); }
            return false;
        }
    };
    /* (2.4) Room in the screen's storage: each part of the app that keeps something it can get again gives a way to
       free it (TV.onFull(fn): fn(need) frees and returns how many characters); the black box goes first */
    var roomers = [], fullSaid = false;
    TV.onFull = function (fn) { roomers.push(fn); };
    TV.makeRoom = function (need) {
        var freed = 0;
        for (var i = 0; i < roomers.length && freed < need; i++) { try { freed += roomers[i](need - freed) || 0; } catch (e) {} }
        return freed;
    };
    TV.drop = function (key) { key = sk(key); delete memo[key]; try { global.localStorage.removeItem(PFX + key); } catch (e) {} };
    // (2.4) a key by its full name ("favs@p2": a deleted profile's things), js/account.js notes it as taken out
    TV.dropKey = function (full) { delete memo[full]; try { global.localStorage.removeItem(PFX + full); } catch (e) {} };
    // (2.0) the account (js/account.js): the name a key has in storage for the profile in use, and a key written there
    // from another screen read again
    TV.fullKey = sk;
    TV.forget = function (fullKey) { delete memo[fullKey]; if (/^prefs(@|$)/.test(fullKey)) prefsReload(); };

    var DEFAULTS = { skipSec: 10, whoAtStart: true, kidLeaveCode: true, kidsCodeOnly: false, guideEvery: 0, guideBack: 0, guideAhead: 0, guideKeep: false, guideNames: true, guideCol: "normal", guideText: "auto", liveTabs: "both", tvGuide: true, sportsTab: true, guideTab: true, audioDelay: 0, nightMode: "off", pictureMode: "fit", language: "auto", titleArt: "auto", backdropQuality: "standard", sounds: true, searchSuggest: false, showAdult: false, mergeQuality: true, chanOrder: "list", autoPreview: false, motion: true, startTab: "home", lastChannel: null, timeFormat: "24",
                     audioLang: "auto", audioLang2: "orig", subLang: "auto", subLang2: "off", subSize: "m", subColor: "white", subBg: "outline", subPos: "low", autoNext: false, backToCorner: false, leavePip: true, skipIntro: "button", resumePrompt: true, autoUpdate: true, screenSaver: "auto", oledMode: "auto", tidyCats: true, tidyNames: true, tidyVodSuffix: true, kbLayout: "auto", timeshift: true, crashReports: "ask", lightMode: "auto",
                     phoneRemote: true };                           // (2.3) js/remote.js: a phone of the account can control this screen
    /* a store's package: the services' logos are for those who ask for them (Settings > Streaming Services). Shown first to someone
       who has no playlist yet, they look like an app that offers those services, which stores refuse */
    if (TV.STORE) DEFAULTS.platformRow = false;
    // (2.3) live TV stops after this many hours without a key (js/idle.js; 0: never), the interface's margins (js/margins.js)
    DEFAULTS.idleStop = 4; DEFAULTS.screenMargin = 0;
    DEFAULTS.uiRes = "auto";                                        // (2.5.8) Android TV: the interface in 4K or 1080p (TV.uiRes)
    DEFAULTS.matchRate = "off";                                     // (2.4) Android TV: Match Frame Rate (Player.java)
    DEFAULTS.idleScreenOff = true;                  // (2.4, #84) LG: the screen off too when live TV stops so (js/idle.js)
    DEFAULTS.trailerPreviews = false; DEFAULTS.previewDelay = 2; DEFAULTS.previewSound = "off";   // (2.4.2, #154) js/preview.js
    DEFAULTS.themeMusic = true; DEFAULTS.hiddenWords = [];           // (2.6) js/thememusic.js, js/data.js wordHit
    DEFAULTS.subNeat = false; DEFAULTS.subBack = true; DEFAULTS.subSync = true;                   // (2.6) js/subtools.js, js/osd.js sayAgain
    DEFAULTS.qualityMarks = true;                    // (2.5) js/quality.js: what really plays, under the title in the player's bar
    DEFAULTS.catsPlace = "top";                     // (3.6, #223) js/catcol.js: the categories of Live TV and the Guide, a row at the top or a column on the left
    DEFAULTS.liveLook = "row";                      // (3.6.2, #239) js/live.js: its channels in one row under the program, or a wall of large pictures ("grid")
    DEFAULTS.liveKeep = true;                       // (2.4.9, #177) the channel goes on behind the list of channels
    DEFAULTS.opinions = "on";                       // (3.0) js/opinions.js: on, "react" (only the reactions) or "off"
    DEFAULTS.watchLog = true;                       // (2.5) js/watchlog.js: the minutes watched, noted on the screen
    DEFAULTS.autoLike = true;                       // (2.4.7, #170) what you watched counts as liked (TV.likes.auto)
    DEFAULTS.screenOffIdle = 0;                     // (2.5, #84) minutes paused or with nothing playing before the screen turns off (js/saver.js; 0: never)
    DEFAULTS.serverTab = true;                                       // js/library.js: the media servers' tabs
    DEFAULTS.podcastsTab = true; DEFAULTS.podSpeed = 1;              // (3.0) js/podcasts.js
    DEFAULTS.showTrailers = 1;                      // (3.1, #197) js/beforemovie.js: the trailers of Showtime (0, 1 or 2)
    var prefs = TV.load("prefs", {}) || {};
    var prefListeners = [];
    /* (2.0) A profile's own settings: its languages and subtitles (the first profile's until it chooses), and its
       start page, last channel, lists' sorts, teams… (their defaults). A kids profile never sees adult content. */
    var PER_PREF = { audioLang: 1, audioLang2: 1, subLang: 1, subLang2: 1, subSize: 1, subColor: 1, subBg: 1, subPos: 1, subNeat: 1, subBack: 1,
                     opinions: 1, startTab: 2, lastChannel: 2, startPlay: 2, moviesCat: 2, seriesCat: 2, moviesSort: 2, seriesSort: 2, moviesHideWatched: 2, seriesHideWatched: 2,
                     liveCat: 2, liveStart: 2, sportsFav: 2, spoilerFree: 2, ntfyTopic: 2, mvSaved: 2,
                     theme: 1, accent: 1, focusAccent: 1,           // (2.0) js/look.js: each profile its own colours
                     language: 1, titleArt: 1, sportsTab: 1,                     // (2.1.3) #116 its interface's language (js/i18n.js), #114 its Sports tab
                     homeRows: 1, platformOrder: 1, platformOff: 1, platformRow: 1, platformMore: 1,   // (2.4, #137) its own Home: rows, order, services
                     picksGenres: 1, picksFrom: 1, ytChannels: 1, autoLike: 1,                    // (2.4.3, #158 #128) its Top Picks, its YouTube channels
                     learnLang: 2, learnPause: 2, learnHide: 2,     // (2.6) js/learn.js
                     yearSeen: 2,                                   // (3.0) js/year.js: the year it has seen, on any of its screens
                     serverTab: 1,
                     podcastsTab: 1, podSpeed: 2,                   // (3.0) js/podcasts.js
                     timeFormat: 1, bannerMine: 2,                  // (3.1, #119) 12 or 24 hours, #196 My List in Home's banner
                     showTrailers: 1,                               // (3.1) js/beforemovie.js
                     cardShape: 1, cwCards: 1, cardEdge: 1, coverMarks: 1, openCards: 1, watchLog: 1,
                     catsPlace: 1, liveLook: 1,                     // (3.6) js/catcol.js, (3.6.2) js/live.js
                     sportsChannels: 1, sportsLang: 1, sportsCcs: 1 };            // (#119) its own sports channels                    // (2.4.9, #172) its cards: a child's choice stays on its profile
    var pprefs = profileId !== "main" ? (TV.load("prefs@" + profileId, {}) || {}) : null, kidNow = false;
    function prefsReload() { prefs = TV.load("prefs", {}) || {}; pprefs = profileId !== "main" ? (TV.load("prefs@" + profileId, {}) || {}) : null; }
    function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
    /* (2.4, #119) A profile with its own playlists (js/data.js forProfile) has its own hidden categories, their order
       and the ones pinned: the first profile's until it changes one (a copy then, so nothing moves on the others), and
       kept when it goes back to every playlist (unused then, back with its playlists) */
    var OWN_CATS = { hiddenCats: 1, hiddenGroups: 1, catOrder: 1, pinnedCats: 1 }, ownCopy = {};
    function ownCats(k) { if (!pprefs || !OWN_CATS[k]) return false; var p = cur(); return !!(p && (p.own || (p.srcs && p.srcs.length))); }
    TV.pref = function (k) {
        if (kidNow && k === "showAdult") return false;
        // (2.4, #114) a kids profile can't open Settings: its Sports tab is the grown-ups' choice, on its page (Settings >
        // Profiles), off until they turn it on
        if (kidNow && k === "sportsTab") return cur().sports === true;
        // (3.1, #212) its Podcasts tab too: as on the first profile until a grown-up chooses there
        if (kidNow && k === "podcastsTab" && typeof cur().pods === "boolean") return cur().pods;
        if (pprefs && PER_PREF[k]) { if (has(pprefs, k)) return pprefs[k]; if (PER_PREF[k] === 2) return DEFAULTS[k]; }
        if (ownCats(k)) {
            if (has(pprefs, k)) return pprefs[k];
            // the first profile's, as a copy: a change made here never reaches it
            if (!has(prefs, k)) return DEFAULTS[k];
            if (!ownCopy[k] || ownCopy[k].of !== prefs[k]) ownCopy[k] = { of: prefs[k], v: JSON.parse(JSON.stringify(prefs[k])) };
            return ownCopy[k].v;
        }
        return has(prefs, k) ? prefs[k] : DEFAULTS[k];
    };
    /* (2.1.3, #114 #116) The first profile's own setting changed: the other profiles that never chose one read the first
       profile's until then, so they keep the one they had. A choice made on one profile never moves another. */
    function keepOthers(k, v) {
        var was = TV.pref(k);
        if (was === v) return;
        plist().forEach(function (p) {
            if (p.id === "main") return;
            var o = TV.load("prefs@" + p.id, {}) || {};
            if (has(o, k)) return;
            o[k] = was === undefined ? null : was;
            TV.save("prefs@" + p.id, o);
        });
    }
    TV.setPref = function (k, v) {
        if (kidNow && k === "sportsTab") TV.profiles.update(profileId, { sports: v ? true : null });       // (2.4, #114) Settings opened with a grown-up's code
        else if (kidNow && k === "podcastsTab") TV.profiles.update(profileId, { pods: !!v });               // (3.1, #212)
        else if (pprefs && (PER_PREF[k] || ownCats(k))) { pprefs[k] = v; TV.save("prefs@" + profileId, pprefs); }
        else { if (PER_PREF[k] === 1) keepOthers(k, v); prefs[k] = v; TV.save("prefs", prefs); }
        prefListeners.forEach(function (fn) { try { fn(k, v); } catch (e) {} });
    };

    /* ---------- (2.0) profiles: up to 6 people on one screen ----------
       { id, name, color, kid (7, 12 or 15: the age a kids profile goes up to), pin (hash), launcher (APL Launcher's
       profile it goes with) }. The first one is "main". */
    var COLORS = ["#0a84ff", "#ff375f", "#30d158", "#ff9f0a", "#bf5af2", "#64d2ff"];
    function plist() { var l = TV.load("profiles", null); return l && l.length ? l : [{ id: "main", name: "", color: COLORS[0] }]; }
    function cur() { var l = plist(); for (var i = 0; i < l.length; i++) if (l[i].id === profileId) return l[i]; return l[0]; }
    function useProfile(id) {
        if (!plist().some(function (p) { return p.id === id; })) id = "main";
        profileId = id;
        try { global.localStorage.setItem(PFX + "profileNow", JSON.stringify(id)); } catch (e) {}
        Object.keys(memo).forEach(function (k) { if (PER_KEY[k.split("@")[0]]) delete memo[k]; });
        pprefs = id !== "main" ? (TV.load("prefs@" + id, {}) || {}) : null;
        kidNow = !!cur().kid;
        document.documentElement.classList.toggle("is-kid", kidNow);
        document.documentElement.classList.toggle("is-simple", simpleNow());
    }
    kidNow = !!cur().kid;
    /* (2.0) Supporter (js/account.js TV.supporter): profiles 4 to 6. Without it the first three are shown and the
       others stay as they are, hidden (nothing of them is lost), back as soon as Supporter is. A kids profile among
       the three keeps working (its limits stay); making one, or a profile a kids one, needs Supporter. */
    var FREE_PROFILES = 3;
    function supporter() { return !!(TV.supporter && TV.supporter()); }
    function visible() { var l = plist(); return supporter() ? l : l.slice(0, FREE_PROFILES); }
    // (2.3) never the first profile: it is the way out (js/simpletv.js)
    function simpleNow() { var p = cur(); return !!(p.simple && p.simple.length && p.id !== "main"); }
    TV.profiles = {
        COLORS: COLORS,
        FREE: FREE_PROFILES,
        list: plist,
        visible: visible,
        hidden: function (id) { return !visible().some(function (p) { return p.id === id; }); },
        canAdd: function () { var n = plist().length; return n < 6 && (supporter() || n < FREE_PROFILES); },
        current: cur,
        isKid: function () { return kidNow; },
        // (2.3) Simple TV (js/simpletv.js): { simple: [channel ids] }, only those channels, full screen, nothing else
        isSimple: simpleNow,
        kidAge: function () { return kidNow ? (+cur().kid || 12) : 0; },
        save: function (l) { TV.save("profiles", l); },
        add: function (o) {
            var l = plist(), n = 1, id;
            do { id = "p" + (++n); } while (l.some(function (p) { return p.id === id; }));
            var p = { id: id, name: o.name || "", color: o.color || COLORS[l.length % COLORS.length] };
            if (o.kid) p.kid = o.kid;
            if (o.simple) p.simple = o.simple;
            if (o.launcher) p.launcher = o.launcher;
            l.push(p); TV.save("profiles", l);
            return p;
        },
        update: function (id, fields) { var l = plist(); l.forEach(function (p) { if (p.id === id) Object.keys(fields).forEach(function (k) { if (fields[k] === null) delete p[k]; else p[k] = fields[k]; }); }); TV.save("profiles", l); if (id === profileId) kidNow = !!cur().kid; },
        remove: function (id) {
            if (id === "main") return false;
            TV.save("profiles", plist().filter(function (p) { return p.id !== id; }));
            try {
                var gone = [];
                for (var i = 0; i < global.localStorage.length; i++) { var k = global.localStorage.key(i); if (k && k.indexOf(PFX) === 0 && /@/.test(k) && k.split("@")[1] === id) gone.push(k); }
                gone.forEach(function (k) { TV.dropKey(k.slice(PFX.length)); });
            } catch (e) {}
            return true;
        },
        // before the playlists load (Who's Watching, APL Launcher's profile at the start): nothing to reload
        use: useProfile,
        // later: the whole app starts again on the profile, so every list is its own
        switchTo: function (id) { useProfile(id); TV.profiles.picked(); TV.log("profile " + id + ": starting again"); setTimeout(function () { global.location.reload(); }, 60); },
        // chosen for this run of APL TV: its restarts (a profile changed, an update) don't ask Who's Watching again
        picked: function () { try { global.sessionStorage.setItem(PFX + "picked", "1"); } catch (e) {} },
        wasPicked: function () { try { return global.sessionStorage.getItem(PFX + "picked") === "1"; } catch (e) { return false; } }
    };
    document.documentElement.classList.toggle("is-kid", kidNow);
    document.documentElement.classList.toggle("is-simple", simpleNow());
    /* (3.4, #220) the code the Settings ask for on this profile: none on a grown-up's when it was chosen for the kids
       profiles only (Settings > Privacy), as long as there is one */
    TV.settingsCode = function () {
        var pin = TV.pref("settingsPin");
        return pin && TV.pref("kidsCodeOnly") && !kidNow && !simpleNow() && plist().some(function (p) { return p.kid; }) ? "" : pin || "";
    };
    TV.onPref = function (fn) { prefListeners.push(fn); };
    /* A Fire TV (Amazon's sticks and cubes): live channels in HLS by default (Settings > Playback > Live Stream Format).
       Its MPEG-TS playback stuttered or froze where HLS played. A choice made in Settings stays, an Xtream account that
       doesn't offer HLS gets MPEG-TS (js/data.js), and a provider that refuses HLS goes back to it by itself (js/live.js). */
    TV.FIRETV = false;
    try { TV.FIRETV = TV.ANDROID && /^amazon\b/i.test(global.APLAndroid.model ? global.APLAndroid.model() : ""); } catch (e) {}
    // (2.0) iPhone and iPad: AVPlayer reads HLS, not a bare MPEG-TS stream (the app turns one into HLS when it must)
    // (2.3) a browser: HLS plays everywhere (Safari on its own, the others with hls.js), MPEG-TS only where mpegts.js does
    if (TV.FIRETV || TV.IOS || TV.WEB) DEFAULTS.liveFormat = "m3u8";
    /* (2.0.1) The page hidden by APL TV itself over a playing video (js/osd.js still, Light Mode on an Android TV) is not the
       app leaving the screen: what pauses or waits when APL TV goes to the background asks this, not document.hidden */
    TV.STILL = false;
    TV.pageHidden = function () { return !!document.hidden && !TV.STILL; };
    /* (2.0.1) Android says memory is short (MainActivity.onTrimMemory, 10 and more): each part lets go of what it can make
       again (lists, details, past programmes). What is on screen stays. */
    var lowHandlers = [];
    TV.onMemoryLow = function (fn) { lowHandlers.push(fn); };
    TV.memoryLow = function (level) {
        var freed = [];
        lowHandlers.forEach(function (fn) { try { var w = fn(+level || 0); if (w) freed.push(w); } catch (e) {} });
        TV.log("memory: " + (TV.ANDROID ? "Android" : "the TV") + " asked to free some (" + level + ")" + (freed.length ? ": " + freed.join(", ") : ""));
    };
    /* (2.5) Android: what was left behind is given back at a calm moment (MainActivity.tidy: the page's memory cleaned, the
       pictures nobody sees let go): once the start is over, once a list was read again, and behind a full-screen video.
       Nobody touched the screen for 6 s, nothing being read; at most every 2 minutes.
       (3.1, crash report #414: a Fire TV Stick of 1.7 GB closed 20 s after a 4K channel started) Asked for sooner, it waits
       its turn: it was forgotten, and nothing was given back behind the second video. Every 30 s on a TV with little memory.
       (3.1, #419) A package from before 3.1 also runs two passes of Java's memory: 1 to 3 s of processor on a TV, more while
       the helper reads a guide of hundreds of MB. With such a package it waits for the end of the guide. */
    var tidyAt = 0, tidyT = null, touchedAt = Date.now();
    TV.tidy = function (why, wait) {
        var A = TV.ANDROID && global.APLAndroid, light = !!A && typeof A.tidyPage === "function";
        if (!A || (!light && typeof A.tidy !== "function")) return;
        clearTimeout(tidyT);
        tidyT = setTimeout(function look() {
            var busy = Date.now() - touchedAt < 6000 || (TV.data && TV.data.busy && TV.data.busy()) || (!light && TV.helper && TV.helper.guides && TV.helper.guides() > 0);
            if (busy && !document.hidden) { tidyT = setTimeout(look, 5000); return; }
            var left = tidyAt + (TV.SMALL ? 30000 : 120000) - Date.now();
            if (left > 0) { tidyT = setTimeout(look, left); return; }
            tidyAt = Date.now();
            try { if (light ? A.tidyPage() : (A.tidy(), true)) TV.log("memory: tidied (" + why + ")"); } catch (e) {}
        }, wait || 10000);
    };
    if (TV.ANDROID) ["keydown", "touchstart", "touchmove", "wheel"].forEach(function (n) { document.addEventListener(n, function () { touchedAt = Date.now(); }, { capture: true, passive: true }); });
    /* (2.2.1) a Samsung TV says nothing when its memory runs short (crash reports #186 and #157: 42 and 41 MB free, then
       closed): its free memory read every 30 s, and under 90 MB each part lets go of what it can make again, as Android
       asks it (at most once in 2 minutes) */
    if (TV.TIZEN) (function () {
        var freedAt = 0;
        setInterval(function () {
            try {
                if (TV.pageHidden() || !global.tizen.systeminfo || !global.tizen.systeminfo.getAvailableMemory) return;
                var mb = global.tizen.systeminfo.getAvailableMemory() / 1048576;
                if (mb > 0 && mb < 90 && Date.now() - freedAt > 120000) {
                    freedAt = Date.now();
                    TV.log("memory: " + Math.round(mb) + " MB free on this TV");
                    TV.memoryLow(mb < 50 ? 15 : 10);
                }
            } catch (e) {}
        }, 30000);
    })();
    /* Light Mode (Settings > Display): Automatic (the device's memory, TV.LOW_RAM), On (a TV that lags with 2 GB), Off.
       (2.1.3) Automatic is also on for a TV or a box (no touch screen) of 2.5 GB or less (#125: a TCL Smart TV Pro of
       2 GB, 5 to 7 times slower than a Shield, closed on a 4K channel with Light Mode off), and for one that proved slow
       (js/data.js: its titles indexed far slower than any other TV, "slowBox"). Your own On or Off always wins.
       (2.4.2) Samsung and LG TVs too, by the same rules (their memory: TV.RAM_MB above) */
    TV.LIGHT_HERE = TV.ANDROID || TV.TIZEN || TV.WEBOS;
    TV.TV_2G = TV.LIGHT_HERE && !TV.TOUCH && !!TV.RAM_EXACT && TV.RAM_MB < 2600;
    TV.SLOW_BOX = TV.ANDROID && !TV.TOUCH && !!(TV.load("slowBox", null) || {}).slow;
    TV.AUTO_LIGHT = TV.LOW_RAM || TV.TV_2G || TV.SLOW_BOX;
    /* (3.2, #219) YouTube's player in a frame (trailers, sports videos): not in Light Mode, and on an Android box of 2.5 GB
       or less only when its owner asks for it (Settings > Playback > Trailers in APL TV): it closed APL TV on a 2 GB box */
    TV.YT_TIGHT = !!TV.ANDROID && (TV.TV_2G || TV.LOW_RAM);
    TV.ytRoom = function () { return !TV.ANDROID || (!TV.SMALL && (!TV.YT_TIGHT || !!TV.pref("ytTight"))); };
    TV.SMALL = TV.LIGHT_HERE && (TV.pref("lightMode") === "on" || (TV.pref("lightMode") !== "off" && TV.AUTO_LIGHT));
    /* (2.5.8) Interface Resolution (Settings > Display). Most Android TVs give every app 1920 x 1080, whatever their panel; on
       those that give 3840 x 2160 the page has four times the pixels to draw. Automatic: 4K, or 1080p in Light Mode. In
       1080p the page is laid out at half the size and the graphics chip enlarges it (MainActivity.java fitPage); the video
       keeps its own size. LG: another package (js/updater.js ipkSwitch). Samsung draws every app in 1920 x 1080. */
    TV.uiRes = (function () {
        var A = TV.ANDROID && !TV.TOUCH && typeof global.APLAndroid.halfPage === "function" ? global.APLAndroid : null;
        function screenH() { try { return +String(A.screenSize() || "").split("x")[1] || (global.screen.height || 0) * (global.devicePixelRatio || 1); } catch (e) { return 0; } }
        function half() { var p = TV.pref("uiRes"); return p === "hd" || (p !== "uhd" && TV.SMALL); }
        return {
            can: function () { return !!A && screenH() > 1500; },
            half: half,
            drawn: function () { return A ? (half() ? 1080 : screenH()) : 1080; },
            apply: function () { if (A) try { A.halfPage(half()); } catch (e) {} TV.fitN = (TV.fitN || 0) + 1; }
        };
    })();
    TV.uiRes.apply();
    // (2.0.1) and flat menus (css/tv2.css html.lite): no glass edges, no soft shadows, nothing blurred behind
    if (TV.SMALL) document.documentElement.classList.add("lite");
    try { if (TV.ANDROID && global.APLAndroid.light) global.APLAndroid.light(TV.SMALL); } catch (e) {}     // Helper.java, Player.java
    /* Light Mode, the first time: the TV guide (and its tab) and the animations off. The guide is the heaviest work after
       the playlist: its file read and kept, the public guides of several countries. Settings turns both on again, and
       that choice stays. Light Mode left: what it turned off comes back. */
    var smallSet = TV.load("smallSet", 0);
    if (TV.SMALL && !smallSet) {
        TV.save("smallSet", { tvGuide: TV.pref("tvGuide"), motion: TV.pref("motion") });
        /* (2.1.3) turned on by itself on a TV of 2 to 2.5 GB, or one that proved slow: the guide and its tab stay (what's on
           is what such a TV is watched for; Light Mode keeps fewer public guides, js/epg.js). Turned on by you, or under 1.5 GB: off */
        if (TV.pref("lightMode") === "on" || TV.LOW_RAM) TV.setPref("tvGuide", false);
        TV.setPref("motion", false);
        TV.smallFirst = true;
    } else if (!TV.SMALL && smallSet) {
        var was = typeof smallSet === "object" ? smallSet : { tvGuide: true, motion: true };
        if (TV.pref("tvGuide") === false && was.tvGuide !== false) TV.setPref("tvGuide", true);
        if (TV.pref("motion") === false && was.motion !== false) TV.setPref("motion", true);
        TV.drop("smallSet");
    }

    /* ---------- IndexedDB: the big things (catalogs, guides) ---------- */
    var dbp = null;
    function db() {
        if (dbp) return dbp;
        dbp = new Promise(function (resolve) {
            try {
                var rq = global.indexedDB.open("apltv", 1);
                rq.onupgradeneeded = function () { rq.result.createObjectStore("kv"); };
                rq.onsuccess = function () { resolve(rq.result); };
                rq.onerror = function () { resolve(null); };
            } catch (e) { resolve(null); }
        });
        return dbp;
    }
    var mem = {};
    /* (2.4.2) Room for what is kept here only to go faster and is made again when needed (TMDB's title pages and lists,
       channel pictures). A Samsung S90D's crash report (2.4.1, 38,890 channels, 7,000 films and series): "idb set failed
       meta:v5:..." QuotaExceededError hundreds of times, then the app closed after 19 minutes. Each of these families has a
       size limit (smaller on a small TV, and a share of the screen's room when the screen tells it): before a write that
       would pass it, the entries not read for the longest time go. The screen full all the same: a big batch goes (half of
       these, and half of the covers js/imgcache.js keeps), once a minute at most, then that write is tried once more, never
       again; a family still refused waits 5 minutes, and its lower limit is kept for the next 7 days. The same failure goes
       in the log once a minute at most. The catalog, the guides (js/epg.js keeps them under their own limit) and the safety
       copies have no such limit: these caches can no longer take their room. Tried on Chromium with a forced quota
       (tools/idb-room-check.js and a real one): its files keep what was removed for a while (Chromium frees it later), so
       the limits before each write matter most; the batch frees the room for the next start. */
    var MIN = 60000, BOOK = "keep:book";
    var ROOMS = [
        { name: "title pages", room: TV.SMALL || TV.LOW_RAM ? 8e6 : (TV.TIZEN || TV.WEBOS || (TV.ANDROID && !TV.TOUCH)) ? 24e6 : 48e6, share: 0.1,
          pre: ["meta:", "cert:", "uname:", "season2:", "airing:", "extras:", "similar2:", "saga:", "theme2:", "person2:", "genre:", "genres3:", "top:", "trend:", "trendday:", "certlist:"] },
        { name: "channel pictures", room: TV.SMALL || TV.LOW_RAM ? 3e6 : 8e6, share: 0.03, pre: ["shot:"] },
        { name: "podcasts", room: TV.SMALL || TV.LOW_RAM ? 2e6 : 8e6, share: 0.03, pre: ["pod:"] }                       // (3.0) js/podcasts.js
    ];
    // (2.4.2) not named "cut": that replaced cut() below (the same scope), and every refused or cut request failed with "cut is not a function"
    var lowered = TV.load ? TV.load("idbRooms", null) : null;            // limits lowered by a full storage in the last 7 days
    if (!lowered || !(Date.now() - lowered.at < 7 * 86400000)) lowered = null;
    ROOMS.forEach(function (r, i) { r.keys = {}; r.total = 0; r.pause = 0; if (lowered && lowered.r && lowered.r[i] > 0) r.room = Math.min(r.room, lowered.r[i]); });
    var ready = false, checked = false, bookP = null, bookTimer = null, used = {}, freeing = null, freedAt = 0, said = {}, tick = 0;
    function roomOf(k) {
        k = String(k);
        for (var i = 0; i < ROOMS.length; i++) for (var j = 0; j < ROOMS[i].pre.length; j++) if (k.indexOf(ROOMS[i].pre[j]) === 0) return ROOMS[i];
        return null;
    }
    function stamp() { var t = Date.now(); tick = t > tick ? t : tick + 1; return tick; }      // a last read always after the one before
    function weigh(k, v) { var n = 4000; try { n = typeof v === "string" ? v.length : JSON.stringify(v).length; } catch (e) {} return n + String(k).length + 40; }
    // the same failure (a family, an error) in the log once a minute at most, with how many came in between
    function say(what, line) {
        var s = said[what] || (said[what] = { at: 0, n: 0 }), now = Date.now();
        if (now - s.at < MIN) { s.n++; return; }
        TV.log(line + (s.n ? " (and " + s.n + " more like it since)" : ""));
        s.at = now; s.n = 0;
    }
    // the book of these families ({ key: [size, last read] }), kept here too, written 30 s after a change
    function dirty() { if (!bookTimer) bookTimer = setTimeout(saveBook, 30000); }
    function saveBook() {
        bookTimer = null;
        db().then(function (d) {
            if (!d || !ready) return;
            try { d.transaction("kv", "readwrite").objectStore("kv").put({ v: 1, r: ROOMS.map(function (r) { return r.keys; }) }, BOOK); } catch (e) {}
        });
    }
    // once a start: the book read and checked against the keys really there (their names only, not their contents)
    function settle(saved, keys) {
        var old = saved && saved.v === 1 && saved.r || [];
        ROOMS.forEach(function (r, i) { r.keys = old[i] && typeof old[i] === "object" ? old[i] : {}; });
        if (checked) {
            var have = ROOMS.map(function () { return {}; });
            keys.forEach(function (x) { have[x[0]][x[1]] = 1; });
            ROOMS.forEach(function (r, i) {
                var n = 0, sum = 0, k, e;
                for (k in r.keys) { e = r.keys[k]; if (!have[i][k] || !e || typeof e[0] !== "number") delete r.keys[k]; else { n++; sum += e[0]; } }
                var avg = n ? Math.round(sum / n) : 3000;
                for (k in have[i]) if (!r.keys[k]) r.keys[k] = [avg, 0];       // kept by an older version: its size guessed, read the longest ago
            });
        }
        // the reads from now on always after the book's (a TV whose clock is late after a restart included)
        ROOMS.forEach(function (r) { r.total = 0; for (var k in r.keys) { r.total += r.keys[k][0]; if (r.keys[k][1] > tick) tick = r.keys[k][1]; } });
        for (var k in used) { var r = roomOf(k); if (r && r.keys[k]) r.keys[k][1] = stamp(); }
        used = {};
        ready = true;
    }
    function loadBook(d) {
        if (bookP) return bookP;
        bookP = new Promise(function (resolve) {
            var saved = null, keys = [], over = false;
            function end(ok) { if (over) return; over = true; if (!ok) checked = false; settle(saved, ok ? keys : []); resolve(); }
            try {
                var tx = d.transaction("kv", "readonly"), st = tx.objectStore("kv"), R = global.IDBKeyRange, b = st.get(BOOK);
                b.onsuccess = function () { saved = b.result; };
                if (R && (st.getAllKeys || st.openKeyCursor)) {
                    checked = true;
                    ROOMS.forEach(function (r, i) {
                        r.pre.forEach(function (p) {
                            var range = R.bound(p, p + "\uffff"), q;
                            if (st.getAllKeys) { q = st.getAllKeys(range); q.onsuccess = function () { (q.result || []).forEach(function (k) { keys.push([i, String(k)]); }); }; }
                            else { q = st.openKeyCursor(range); q.onsuccess = function () { var c = q.result; if (!c) return; keys.push([i, String(c.key)]); c.continue(); }; }
                        });
                    });
                }
                tx.oncomplete = function () { end(true); };
                tx.onerror = tx.onabort = function () { end(false); };
            } catch (e) { saved = null; end(false); }
        }).then(function () {
            return TV.storageRoom().then(function (s) {
                if (s) ROOMS.forEach(function (r) { r.room = Math.min(r.room, Math.max(5e5, Math.round(s.quota * r.share))); });
                return Promise.all(ROOMS.map(function (r) { return r.total > r.room ? evict(d, r, r.room * 0.8) : 0; })).then(function () {
                    // the screen's room nearly all taken (by the catalog too): a batch goes now, not at the first refused write
                    if (s && s.usage > s.quota * 0.85) freeSpace(d, "storage " + Math.round(s.usage / s.quota * 100) + "% full at the start");
                });
            });
        });
        return bookP;
    }
    // the entries read the longest ago go, until the family weighs at most target; all in one transaction
    function evict(d, r, target) {
        if (r.total <= target) return Promise.resolve(0);
        var keys = Object.keys(r.keys).sort(function (a, b) { return r.keys[a][1] - r.keys[b][1]; }), out = [], t = r.total;
        for (var i = 0; i < keys.length && t > target; i++) { t -= r.keys[keys[i]][0]; out.push(keys[i]); }
        out.forEach(function (k) { delete r.keys[k]; });
        r.total = t;
        dirty();
        return new Promise(function (resolve) {
            try {
                var tx = d.transaction("kv", "readwrite"), st = tx.objectStore("kv");
                out.forEach(function (k) { st.delete(k); });
                tx.oncomplete = function () { resolve(out.length); };
                tx.onerror = tx.onabort = function () { resolve(0); };
            } catch (e) { resolve(0); }
        });
    }
    function makeRoom(d, r, w) { return r.total + w > r.room ? evict(d, r, Math.max(0, r.room * 0.8 - w)) : null; }
    /* the screen's storage full: half of each family goes (the longest unread), and its limit comes down to what is left.
       Once a minute at most for these caches; a write of the catalog or the guides (first) can make a batch go sooner. */
    function freeSpace(d, why, first) {
        if (freeing) return freeing;
        if (!first && Date.now() - freedAt < MIN) return Promise.resolve(0);
        freedAt = Date.now();
        var pics = 0, copies = 0;
        try { pics = TV.imgcache && TV.imgcache.free ? TV.imgcache.free() || 0 : 0; } catch (e) {}
        freeing = (ready ? Promise.resolve() : loadBook(d)).then(function () {
            // (3.4, reports #401 #440) a catalog waits for room: first the copies no list shows (js/data.js spareCopies)
            return first && TV.idb.spare ? TV.idb.spare().then(function (n) { copies = n || 0; }, function () {}) : null;
        }).then(function () {
            return Promise.all(ROOMS.map(function (r) {
                // an old screen that can't list the keys: all of that family goes, as before 2.4.2
                if (!checked) return Promise.all(r.pre.map(function (p) { return TV.idb.drop(p); })).then(function () { r.keys = {}; r.total = 0; dirty(); return -1; });
                return evict(d, r, r.total / 2).then(function (n) { r.room = Math.max(5e5, Math.min(r.room, r.total)); return n; });
            }));
        }).then(function (n) {
            freeing = null;
            if (TV.save) TV.save("idbRooms", { at: Date.now(), r: ROOMS.map(function (r) { return r.room; }) });
            say("storage full", (why || "storage full") + ": " + ROOMS.map(function (r, i) { return (n[i] < 0 ? "all" : n[i]) + " " + r.name; }).join(", ") + (pics ? ", " + pics + " covers" : "") +
                   " removed (made again when needed); title pages kept under " + Math.round(ROOMS[0].room / 1e5) / 10 + " MB from now on" + (gives ? "; the screen gives " + Math.round(gives / 1e6) + " MB in all" : ""));
            return n.reduce(function (a, b) { return a + Math.abs(b); }, pics + copies);
        }, function () { freeing = null; return 0; });
        return freeing;
    }
    // a read: that entry is the last to go; not there (removed elsewhere): out of the book
    function seen(r, k, there) {
        if (!ready) { if (there) used[k] = 1; return; }
        var e = r.keys[k];
        if (!there) { if (e) { r.total -= e[0]; delete r.keys[k]; dirty(); } return; }
        if (e) { e[1] = stamp(); dirty(); }
    }
    // removed by del, prune or drop: out of the book
    function forget(prefix, exact) {
        var r = roomOf(prefix);
        if (!r) return;
        for (var k in r.keys) if (exact ? k === prefix : k.indexOf(prefix) === 0) { r.total -= r.keys[k][0]; delete r.keys[k]; dirty(); }
    }
    // the book read 20 s after the start even with nothing new to keep (the limits applied, the storage nearly full seen)
    setTimeout(function () { db().then(function (d) { if (d) loadBook(d); }); }, 20000);
    /* The room this screen gives the app, { quota, usage } in bytes, or null when it doesn't tell; asked once a start */
    var storeP = null, gives = 0;
    TV.storageRoom = function () {
        if (storeP) return storeP;
        storeP = new Promise(function (resolve) {
            var nav = global.navigator || {}, done = function (q, u) { if (q > 0) gives = q; resolve(q > 0 ? { quota: q, usage: u || 0 } : null); };
            setTimeout(function () { done(0); }, 3000);
            try {
                if (nav.storage && nav.storage.estimate) return nav.storage.estimate().then(function (e) { done(e && e.quota, e && e.usage); }, function () { done(0); });
                var w = nav.webkitTemporaryStorage;                       // Chromium before 61 (Tizen 4 and 5)
                if (w && w.queryUsageAndQuota) return w.queryUsageAndQuota(function (u, q) { done(q, u); }, function () { done(0); });
            } catch (e) {}
            done(0);
        });
        return storeP;
    };
    TV.idb = {
        get: function (k) {
            var r = roomOf(k);
            return db().then(function (d) {
                if (!d) return mem[k];
                return new Promise(function (resolve) {
                    try {
                        var rq = d.transaction("kv", "readonly").objectStore("kv").get(k);
                        rq.onsuccess = function () { if (r) seen(r, k, rq.result !== undefined); resolve(rq.result); };
                        rq.onerror = function () { resolve(undefined); };
                    } catch (e) { resolve(undefined); }
                });
            });
        },
        set: function (k, v) {
            var r = roomOf(k);
            if (r && r.pause > Date.now()) return Promise.resolve(false);        // refused twice a moment ago: not tried for now
            return db().then(function (d) {
                if (!d) { mem[k] = v; return; }
                var w = r ? weigh(k, v) : 0;
                if (r && w > r.room / 2) return false;          // bigger than half its family's room: not kept (it would push out all the rest)
                function put(again) {
                    return new Promise(function (resolve) {
                        try {
                            var tx = d.transaction("kv", "readwrite"), failed = false;
                            tx.objectStore("kv").put(v, k);
                            tx.oncomplete = function () {
                                if (r) { var e = r.keys[k]; if (e) r.total -= e[0]; r.keys[k] = [w, stamp()]; r.total += w; dirty(); }
                                resolve(true);
                            };
                            tx.onerror = tx.onabort = function () {
                                if (failed) return;
                                failed = true;
                                var name = (tx.error && tx.error.name) || "Error", full = name === "QuotaExceededError";
                                say((r ? r.name : String(k).replace(/[:\/].*$/, "")) + " " + name, "idb set failed " + k + ": " + name + " " + ((tx.error && tx.error.message) || ""));
                                /* (2.0.1) the screen's storage full: the catalog was no longer saved and came again from the
                                   provider at each start (crash reports #51, #69, #76). (2.4.2) A big batch of these caches
                                   goes (above), then one more try, never two. */
                                if (full && !again) {
                                    freeSpace(d, null, !r).then(function (n) {
                                        if (r && !n) { r.pause = Date.now() + 5 * MIN; return false; }
                                        return put(true);
                                    }).then(resolve, function () { resolve(false); });
                                    return;
                                }
                                if (full && r) r.pause = Date.now() + 5 * MIN;
                                resolve(false);
                            };
                        } catch (e) { resolve(); }
                    });
                }
                if (!r) return put(false);
                return loadBook(d).then(function () { return makeRoom(d, r, w); }).then(function () { return put(false); }, function () { return put(false); });
            });
        },
        /* Removes every key that starts with prefix (old caches), in the background */
        prune: function (prefix) {
            return db().then(function (d) {
                if (!d) return 0;
                return new Promise(function (resolve) {
                    var n = 0;
                    try {
                        var tx = d.transaction("kv", "readwrite"), store = tx.objectStore("kv");
                        var rq = store.openCursor(global.IDBKeyRange ? global.IDBKeyRange.bound(prefix, prefix + "\uffff") : null);
                        rq.onsuccess = function () { var c = rq.result; if (!c) return; if (String(c.key).indexOf(prefix) === 0) { c.delete(); n++; } c.continue(); };
                        tx.oncomplete = function () { forget(prefix); resolve(n); };
                        tx.onerror = tx.onabort = function () { resolve(n); };
                    } catch (e) { resolve(n); }
                });
            });
        },
        // (3.4) the keys that start with prefix, their values not read; [] on an old screen that can't list them
        names: function (prefix) {
            return db().then(function (d) {
                if (!d) return Object.keys(mem).filter(function (k) { return k.indexOf(prefix) === 0; });
                return new Promise(function (resolve) {
                    try {
                        var st = d.transaction("kv", "readonly").objectStore("kv");
                        if (!st.getAllKeys) { resolve([]); return; }
                        var q = st.getAllKeys(global.IDBKeyRange.bound(prefix, prefix + "\uffff"));
                        q.onsuccess = function () { resolve((q.result || []).map(String)); };
                        q.onerror = function () { resolve([]); };
                    } catch (e) { resolve([]); }
                });
            });
        },
        /* (2.4.2) Removes every key from prefix to prefix + "\uffff" without reading them (a big catalog's saved parts) */
        drop: function (prefix) {
            return db().then(function (d) {
                if (!d) { Object.keys(mem).forEach(function (k) { if (k.indexOf(prefix) === 0) delete mem[k]; }); return; }
                return new Promise(function (resolve) {
                    try { var tx = d.transaction("kv", "readwrite"); tx.objectStore("kv").delete(global.IDBKeyRange.bound(prefix, prefix + "\uffff")); tx.oncomplete = function () { forget(prefix); resolve(); }; tx.onerror = tx.onabort = function () { resolve(); }; } catch (e) { resolve(); }
                });
            });
        },
        del: function (k) {
            return db().then(function (d) {
                if (!d) { delete mem[k]; return; }
                return new Promise(function (resolve) {
                    try { var tx = d.transaction("kv", "readwrite"); tx.objectStore("kv").delete(k); tx.oncomplete = function () { forget(k, true); resolve(); }; tx.onerror = function () { resolve(); }; } catch (e) { resolve(); }
                });
            });
        },
        /* (2.4.2) what the families above weigh now, for the log and tools/idb-room-check.js */
        rooms: function () { return ROOMS.map(function (r) { return { name: r.name, bytes: r.total, room: r.room, n: Object.keys(r.keys).length }; }); }
    };

    /* ---------- log (kept in memory; the helper service shows it to the PC while testing) ---------- */
    var logs = [];
    TV.logs = logs;
    TV.log = function (msg) {
        // Never keep an address with its credentials: users/passwords are cut out
        var line = new Date().toTimeString().slice(0, 8) + " " + TV.redact(String(msg));
        logs.push(line);
        TV.logTotal = (TV.logTotal || 0) + 1;
        if (logs.length > 300) logs.shift();
        try { global.console.log("[APL TV] " + line); } catch (e) {}
        if (TV.blackbox) TV.blackbox.dirty();
    };
    /* (3.6, crash reports #449, #302, #206) js/boot.js, in the installed part, sets a downloaded version aside when nothing
       is displayed 20 s after the page began. A Samsung TV that had just been turned on needed more (9 s to read the code
       alone, then 299,300 titles), and the version installed months before came back, for good. Before those 20 s: a version
       whose code all ran (js/app.js boot) gets 100 s. An error meanwhile, or still nothing then, sets it aside as before. */
    (function () {
        var U = global.TV_UPDATE, gone = false;
        if (!U || !U.fromBundle) return;
        function aside(why) {
            if (gone || global.TV_BOOT_OK === true) return;
            gone = true;
            try { var b = JSON.parse(global.localStorage.getItem(U.KEY)); b.bad = true; b.badWhy = String(why).slice(0, 300); b.badAt = Date.now(); global.localStorage.setItem(U.KEY, JSON.stringify(b)); }
            catch (e) { try { global.localStorage.removeItem(U.KEY); } catch (x) {} }
            global.location.reload();
        }
        setTimeout(function () {
            if (global.TV_BOOT_OK || !TV.booting) return;
            global.TV_BOOT_OK = "slow";
            TV.log("slow start: nothing displayed yet after " + Math.round(global.performance.now() / 1000) + " s, version " + U.running + " goes on");
            global.addEventListener("error", function (e) {
                var m = String(e && e.message || "?");
                if (/^(Uncaught )?ResizeObserver loop/i.test(m)) return;
                aside("error in a slow start: " + m.replace(/[a-z]+:\/\/\S+/gi, "<address>"));
            });
            setTimeout(function () { aside("nothing displayed after 100 s"); }, 83000);
        }, Math.max(0, 17000 - global.performance.now()));
    })();
    setTimeout(function () {
        // (2.1.3) the memory in MB, and why Automatic chose what it did
        var ram = TV.RAM_MB ? Math.round(TV.RAM_MB) + " MB" + (TV.RAM_EXACT ? "" : " (the browser's guess)") : "memory unknown";
        var why = TV.LOW_RAM ? "little memory" : TV.TV_2G ? "a TV with 2.5 GB or less" : TV.SLOW_BOX ? "a slow TV: " + ((TV.load("slowBox", null) || {}).rate || "?") + " titles indexed per second" : "";
        if (TV.SMALL) TV.log("Light Mode on (" + (TV.pref("lightMode") === "on" ? "chosen" : "automatic: " + why) + ", " + ram + "): the playlist's refresh waits until nothing plays, 2 catalogs on Home, smaller covers, 2 public guides" + (TV.smallFirst ? "; the TV guide and the animations turned off (Settings)" : ""));
        else TV.log("Light Mode off (" + (TV.pref("lightMode") === "off" ? "chosen" + (why ? ", Automatic would turn it on: " + why : "") : "automatic") + ", " + ram + (TV.TOUCH ? ", a touch screen" : "") + ")");
    }, 0);

    /* ---------- black box (js/crash.js) ----------
       The log above lives in memory: when APL TV stops without warning (a crash, a screen short of memory that closes
       it) it goes with it. So its last 150 lines are also kept on the screen, with what was on screen: every 5 s when
       something new was written, and each time the app leaves the screen or comes back. Leaving normally (Quit, a
       restart, the background, the TV's standby) is written too: at the next start, js/crash.js knows whether the
       previous session stopped while it was on screen, and what it was doing. */
    TV.blackbox = (function () {
        var KEY = "apltv.blackbox", vid = "", prev = null, changed = false, end = "", started = Date.now(), away = false, savedAt = 0, backAt = 0, given = false, ytOn = false;
        try { prev = JSON.parse(global.localStorage.getItem(KEY) || "null"); } catch (e) {}
        /* (2.0.1) read once: the same stop was reported again at the next starts (three times on a RealtekATV, crash
           report #70) when this session's first save failed (storage full) or the app stopped before it */
        try { global.localStorage.removeItem(KEY); } catch (e) {}
        /* (2.5) The same note, short (the last 40 lines), in a small IndexedDB of its own. Chromium keeps localStorage in
           memory and writes it to the disk about once a minute: a page that wrote "left the screen" and was closed 7 s later
           still read "on screen" at its next start (measured on 56, 69, 76 and 94; what IndexedDB got was there each time,
           0.1 s after). So every TV, box or phone that closed APL TV in the background soon after Home made a false "Oops",
           and the last minute of a real stop was missing from its report. At the next start the newer of the two is
           read (ready, js/crash.js check). Its own database: a big catalog being saved in the app's holds the others up. */
        var box = null, api;
        function newer(o) {
            if (!o || o.v !== 1 || !(o.at > 0) || (prev && prev.at >= o.at)) return;
            if (prev && prev.started === o.started) {
                var n = Math.min((o.n || 0) - (prev.n || 0), (o.lines || []).length);        // the lines written since the other note
                o.lines = (prev.lines || []).concat(n > 0 ? o.lines.slice(-n) : []).slice(-150);
            }
            prev = api.prev = o;
        }
        var ready = new Promise(function (resolve) {
            setTimeout(resolve, 1500);
            try {
                var rq = global.indexedDB.open("aplbox", 1);
                rq.onupgradeneeded = function () { rq.result.createObjectStore("box"); };
                rq.onerror = function () { resolve(); };
                rq.onsuccess = function () {
                    try {
                        // read once here too, before this session's first note
                        var st = rq.result.transaction("box", "readwrite").objectStore("box"), g = st.get("last");
                        g.onsuccess = function () {
                            try {
                                var o = g.result || {};
                                // the localStorage note of a session already looked at (this start's removal did not reach the disk)
                                if (o.seen && prev && prev.started <= o.seen) prev = api.prev = null;
                                newer(o);
                                st.put({ seen: prev ? prev.started : o.seen || 0 }, "last");
                            } catch (e) {}
                            box = rq.result; resolve();
                        };
                        g.onerror = function () { resolve(); };
                    } catch (e) { resolve(); }
                };
            } catch (e) { resolve(); }
        });
        function keep(o, then) {
            if (!box) { if (then) then(); return; }
            try {
                var tx = box.transaction("box", "readwrite");
                tx.objectStore("box").put(o, "last");
                if (then) tx.oncomplete = tx.onerror = tx.onabort = function () { then(); };
                if (tx.commit) tx.commit();
            } catch (e) { if (then) then(); }
        }
        function playing() {
            // (2.2.1) a stream given up (its tries all failed) plays nothing: it made a TV gone to standby a "crash" (#177)
            try { var c = TV.player && TV.player.current && TV.player.current(); return c && !c.failed ? (c.opts && c.opts.live ? "live" : "video") : ""; } catch (e) { return ""; }
        }
        /* (3.4.1) the film or the episode paused: someone who pauses, then turns the TV off, looked like a stop of APL TV
           (crash reports #441 and #444, the same Samsung, both a few seconds after OK). (3.6, #452) A channel paused too */
        function paused() { try { return !!playing() && TV.player.state() === "PAUSED"; } catch (e) { return false; } }
        /* (2.1.2) the memory left, for a report from a Samsung or an LG (they said "Memory ?": a TV that closed after hours
           of channels could not be told from one out of memory): the TV's free memory, and the page's own */
        function memNow() {
            var out = [];
            try { if (global.tizen && tizen.systeminfo && tizen.systeminfo.getAvailableMemory) out.push("free " + Math.round(tizen.systeminfo.getAvailableMemory() / 1048576) + " MB"); } catch (e) {}
            try { var pm = global.performance && performance.memory; if (pm && pm.usedJSHeapSize) out.push("page " + Math.round(pm.usedJSHeapSize / 1048576) + " of " + Math.round(pm.jsHeapSizeLimit / 1048576) + " MB"); } catch (e) {}
            return out.join(", ");
        }
        // (2.5) the app around the page (its .wgt, .ipk or .apk): another one at the next start = it was updated in between
        var shell = "", wasPaused = false;
        try { shell = String(global.TV_UPDATE && global.TV_UPDATE.installed || "") + (TV.ANDROID && global.APLAndroid.version ? " " + global.APLAndroid.version() : ""); } catch (e) {}
        function save(then) {
            changed = false; savedAt = Date.now();
            if (given) { if (typeof then === "function") then(); return; }
            var o = null;
            try {
                /* idle: how long without the remote; saver: the screen saver on; away: Android paused the app (Home, another
                   app: its page may not hear it leave). A stop then is the TV's standby or Android's own, not a crash.
                   (2.5) key: the last key; back: when APL TV came back in front; n: the lines written so far; shell: above */
                var idle = Date.now() - Math.max(TV.keyAt || 0, started), saver = !!(TV.saver && TV.saver.isShown && TV.saver.isShown());
                o = { v: 1, started: started, at: Date.now(), shown: !TV.pageHidden() && !away, end: end, version: TV.VERSION || "",
                    idle: idle, saver: saver, away: away, mem: TV.ANDROID ? "" : memNow(), shell: shell, key: TV.keyCode || 0, back: backAt, n: TV.logTotal || 0, yt: ytOn,
                    screen: TV.shell && TV.shell.current ? String(TV.shell.current() || "") : "", playing: playing(), paused: (wasPaused = paused()), vid: vid, lines: logs.slice(-150) };
                global.localStorage.setItem(KEY, JSON.stringify(o));
            } catch (e) {}
            if (o) { o.lines = o.lines.slice(-40); keep(o, typeof then === "function" ? then : null); }
            else if (typeof then === "function") then();
        }
        /* (2.2.1) and once a minute even with nothing new (a film writes nothing for 2 hours): "at" is then when it
           stopped, and "idle" how long the remote had slept, for the next start to tell a TV's standby from a stop */
        setInterval(function () { if (changed || Date.now() - savedAt > 60000 || paused() !== wasPaused) save(); }, 5000);
        // (2.4) the storage full: your things before these lines (written again at the next save, shorter)
        TV.onFull(function () {
            var v = null;
            try { v = global.localStorage.getItem(KEY); if (v) global.localStorage.removeItem(KEY); } catch (e) {}
            if (logs.length > 40) logs.splice(0, logs.length - 40);
            return v ? v.length : 0;
        });
        document.addEventListener("visibilitychange", function () { if (!TV.pageHidden()) backAt = Date.now(); save(); });
        // a reload (an update, a new language) or the page closed by the screen: not a stop without warning
        global.addEventListener("pagehide", function () { if (!end) end = "unload"; save(); });
        api = {
            prev: prev,                                   // the previous session's, as it was left
            ready: ready,                                 // (2.5) resolved once prev is the newer of its two notes (1.5 s at most)
            started: started,
            // (2.5.6) the app starts again at once (TV.keeper): the session before is still the previous one for the next start
            giveBack: function (then) {
                given = true;
                try { if (prev) global.localStorage.setItem(KEY, JSON.stringify(prev)); } catch (e) {}
                keep(prev || {}, then);
            },
            dirty: function () { changed = true; },
            // (3.2, #219) a trailer plays here on a box with little memory: on the disk at once, for the next start (js/preview.js)
            yt: function (on) { if (TV.YT_TIGHT && ytOn !== !!on) { ytOn = !!on; save(); } },
            // (3.6, crash report 453) a video just opened (its key, js/crash.js vidKey), on the disk at once; "" once it has played 2 minutes, or closed
            video: function (k) { k = k || ""; if (k === vid) return; vid = k; if (k) save(); else changed = true; },
            end: function (why, then) { end = why; TV.keeper.flush(true); save(then); },      // then: called once the note is on the disk
            // Android (MainActivity onPause / onResume): the app left the screen, or came back to it
            away: function (on) { away = !!on; if (!on) backAt = Date.now(); TV.keeper.flush(true); save(); }
        };
        return api;
    })();
    TV.blackbox.ready = TV.keeper.start(TV.blackbox, TV.blackbox.ready);
    /* An error no code caught, or a promise refused with no one listening: written to the log (30 at most), so a report
       says what went wrong just before */
    var jsErrors = 0;
    global.addEventListener("error", function (e) {
        if (!e || !e.message || /^(Uncaught )?ResizeObserver loop/i.test(e.message) || ++jsErrors > 30) return;       // (2.5) a WebView's notice, not an error (js/boot.js)
        TV.log("script error: " + e.message + " (" + String(e.filename || "").replace(/^.*\//, "") + ":" + (e.lineno || 0) + ")");
    });
    global.addEventListener("unhandledrejection", function (e) {
        var r = e && e.reason;
        if (++jsErrors > 30) return;
        TV.log("promise refused, no one listening: " + String(r && (r.stack || r.message) || r).split("\n").slice(0, 2).join(" | ").slice(0, 300));
    });
    /* Development builds: JavaScript memory in use, to find what weighs */
    TV.heap = function (label) {
        if (!TV.DEV) return;
        try { TV.log("heap " + label + ": " + Math.round(performance.memory.usedJSHeapSize / 1048576) + " MB"); } catch (e) {}
    };
    TV.redact = function (s) {
        if (TV.folders) s = TV.folders.hush(String(s));          // (3.1) js/folders.js: nothing of this device's own files
        return String(s)
            .replace(/(username|password|user|pass|token|key|api_key)=([^&\s"]+)/gi, "$1=***")
            .replace(/\/(live|movie|series|timeshift)\/[^\/\s"]+\/[^\/\s"]+\//gi, "/$1/***/***/")
            .replace(/\/\/[^\/\s"@]+:[^\/\s"@]+@/g, "//***@");
    };

    /* ---------- HTTP ----------
       Direct first. If the screen refuses to read the answer (status 0: no CORS headers on the provider,
       or a compressed file the page cannot open), the helper service fetches it (helper.js). */
    TV.http = function (url, opts) {
        opts = opts || {};
        return new Promise(function (resolve, reject) {
            var x = new XMLHttpRequest(), done = false;
            var timer = setTimeout(function () { if (done) return; done = true; try { x.abort(); } catch (e) {} reject(new Error("timeout")); }, opts.timeout || 30000);
            try {
                x.open(opts.method || "GET", url, true);
                if (opts.type) x.responseType = opts.type;
                if (opts.headers) Object.keys(opts.headers).forEach(function (h) { x.setRequestHeader(h, opts.headers[h]); });
                x.onreadystatechange = function () {
                    if (x.readyState !== 4 || done) return;
                    done = true; clearTimeout(timer);
                    resolve({ status: x.status, text: opts.type ? null : x.responseText, body: opts.type ? x.response : null, url: x.responseURL || url });
                };
                if (opts.onprogress) x.onprogress = opts.onprogress;
                x.send(opts.body || null);
            } catch (e) { done = true; clearTimeout(timer); reject(e); }
        });
    };
    /* A provider that refuses the screen's own request (403: many panels block a browser's User-Agent, or the
       Origin a TV app sends): the helper asks again without them, then under the names of players those panels let
       in (VLC first). What worked is remembered for that server: its next requests go that way at once, and the
       player gives the same name for its streams (player.js). */
    var REFUSED = { 401: 1, 403: 1, 406: 1, 451: 1 };
    /* Some panels hide their refusal behind a 404 ("not found") for a name they don't let in. For the provider's own
       requests (opts.provider: its playlist, its Xtream API), a 404 is asked again too; and once a request was
       refused, a 404 under another name never ends the tries. */
    function refused(status, opts) { return !!REFUSED[status] || (status === 404 && !!opts.provider); }
    /* Other panels say nothing at all: they cut the connection of a name they don't let in (the helper then answers
       502 with the network's own words). Asked again as the players too; a timeout or an unknown server is not that. */
    function cut(e) { return !!e && e.status === 502 && /reset|hang up|closed|end of (stream|file)|EPIPE|aborted/i.test(String(e.body || "")); }
    var PLAYER_UAS = ["VLC/3.0.21 LibVLC/3.0.21", "IPTVSmartersPro", "okhttp/4.12.0"];
    var hostUa = null;
    function hostKey(url) { var m = String(url || "").match(/^https?:\/\/([^\/?#]+)/i); return m ? m[1].toLowerCase() : ""; }
    function uaMap() { if (!hostUa) hostUa = TV.load("hostUA", {}) || {}; return hostUa; }
    function helperUa() { return "APL TV/" + (TV.VERSION || "1") + " (" + (TV.WEBOS ? "webOS" : TV.IOS ? "iOS" : TV.ANDROID ? "Android" : "Tizen") + ")"; }
    // a name you gave in the playlist's settings comes first (TV.data.uaOfHost), then the one that worked before
    TV.uaFor = function (url) { var h = hostKey(url); return (h && TV.data && TV.data.uaOfHost && TV.data.uaOfHost(h)) || (h && uaMap()[h]) || ""; };
    function rememberUa(url, ua) {
        var m = uaMap(), h = hostKey(url);
        if (!h || m[h] === ua) return;
        m[h] = ua;
        TV.save("hostUA", m);
        TV.log("a server refused the screen's own request; it lets APL TV in as " + ua);
    }
    /* (2.4.4) A server's videos can want another name than its lists: the one that opened a video there (js/player.js
       tryNames), kept apart, else the lists' one. Forgotten when a User Agent is chosen in the settings. */
    TV.playerNames = function () { return PLAYER_UAS.slice(); };
    TV.vidUaFor = function (url) { var m = TV.load("vidUA", {}) || {}, h = hostKey(url); return h && typeof m[h] === "string" ? m[h] : TV.uaFor(url); };
    TV.keepVidUa = function (url, ua) { var m = TV.load("vidUA", {}) || {}, h = hostKey(url); if (h && m[h] !== ua) { m[h] = ua; TV.save("vidUA", m); } };
    // (2.4.4) the players' names to choose from (js/settings.js uaMenu); one typed by its short name ("VLC") is sent whole
    TV.UA_NAMES = [["VLC", PLAYER_UAS[0]], ["IPTV Smarters Pro", PLAYER_UAS[1]], ["Android (okhttp)", PLAYER_UAS[2]],
        ["Kodi", "Kodi/21.1 (Linux; Android 11) Android/11.0.0 Sys_CPU/armv8l App_Bitness/64 Version/21.1"],
        ["Chrome", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"]];
    TV.uaFull = function (ua) {
        ua = String(ua || "").trim();
        for (var i = 0; i < TV.UA_NAMES.length; i++) if (TV.UA_NAMES[i][0].toLowerCase() === ua.toLowerCase()) return TV.UA_NAMES[i][1];
        return /^okhttp$/i.test(ua) ? PLAYER_UAS[2] : /^iptv ?smarters( ?pro)?$/i.test(ua) ? PLAYER_UAS[1] : ua;
    };
    TV.uaLabel = function (ua) {
        ua = TV.uaFull(ua);
        for (var i = 0; i < TV.UA_NAMES.length; i++) if (TV.UA_NAMES[i][1] === ua) return TV.UA_NAMES[i][0];
        return ua || T("Automatic");
    };
    // What the server wrote with its refusal, when it is a short sentence ("Account expired", "Access denied")
    function serverSays(body) {
        var t = String(body || ""), m = t.match(/<title[^>]*>([^<]{2,140})<\/title>/i);
        t = (m ? m[1] : /</.test(t) ? "" : t).replace(/\s+/g, " ").trim();
        // (3.1) "403 Forbidden", a web server's own page: only the code again, already in the message
        if (/^(HTTP |error )?(\d{3}[\s:.|-]*)?(forbidden|unauthorized|access denied|not found|not acceptable|unavailable for legal reasons)?(\s*\(?\d{3}\)?)?[.!]?$/i.test(t) && /\d{3}/.test(t)) return "";
        return !t || t.length > 140 || !/[a-z]{3}/i.test(t) || /^[\[{]/.test(t) ? "" : TV.redact(t);
    }
    function refusedError(status, body, provider) {
        var e = new Error(status === 403 || status === 451 ? T("Your provider refused the connection (error {code}). Check that your subscription is active and not already in use on another screen; some providers also block VPNs or other countries.", { code: status }) :
            status === 401 ? T("The server refused this username or password.") :
            status === 404 && provider ? T("The server does not know this address (error 404). Check your playlist's address (for an Xtream login, only the server and its port). If it is right, your provider may have closed this account or changed its address.") : "HTTP " + status);
        var said = serverSays(body);
        if (said) e.message += " " + T("The server says: “{text}”", { text: said });
        e.status = status;
        if (said) e.said = said;                // (2.3) kept with a message made clearer (js/whyfailed.js)
        return e;
    }
    function askAgain(url, opts, status, body, ownDone) {
        var known = TV.uaFor(url), tries = (ownDone ? [] : [""]).concat(PLAYER_UAS), i = 0, old = false, last = { status: status, body: body }, gone = null;
        if (known) tries = [known].concat(tries.filter(function (u) { return u !== known && !(u === "" && known === helperUa()); }));
        return (function next() {
            if (i >= tries.length) {
                if (!last.status && gone) throw gone;       // cut under every name: the network's own error
                throw refusedError(last.status || 403, last.body, opts.provider);
            }
            var ua = tries[i++];
            if (ua && old) return next();                  // a helper from before 1.0.7: only its own request
            return (ua ? TV.helper.sget(url, { "User-Agent": ua }, opts.timeout) : TV.helper.fetch(url, opts.timeout)).then(function (text) {
                rememberUa(url, ua || helperUa());
                return text;
            }, function (e) {
                if (e.old) { old = true; return next(); }
                if (cut(e)) { gone = gone || e; return next(); }
                if (!REFUSED[e.status] && e.status !== 404) throw e;   // another answer (the network…): that is the real one
                if (e.status !== 404 || !last.status) last = { status: e.status, body: e.body };   // a refusal says more than a 404
                return next();
            });
        })();
    }
    // Through the helper's own request; refused there too, as the players that panels let in
    function viaHelper(url, opts) {
        return TV.helper.fetch(url, opts.timeout).catch(function (e) {
            if (cut(e)) {
                TV.log("the server cut the connection, even through the helper: asked again as a player");
                return askAgain(url, opts, 0, "", true).catch(function (e2) { throw e2.status && e2.status !== 502 ? e2 : e; });
            }
            if (!refused(e.status, opts)) throw e;
            TV.log("refused by the server (" + e.status + "), even through the helper: asked again as a player");
            return askAgain(url, opts, e.status, e.body, true);
        });
    }
    /* (2.3) A browser: the servers that don't let a web page read them (no CORS) go through APL TV's relay at once the
       next times (js/web.js), instead of a refused request first each time. (2.5.9) The package without a helper too */
    var relayHosts = null;
    function hostOf(url) { var m = /^https?:\/\/([^\/?#]+)/i.exec(String(url)); return m ? m[1].toLowerCase() : ""; }
    function viaRelayFirst(url) {
        if (TV.HELPED) return false;
        if (!relayHosts) relayHosts = TV.load("webRelayHosts", {}) || {};
        return !!relayHosts[hostOf(url)];
    }
    function relayFirst(url) {
        if (TV.HELPED || viaRelayFirst(url)) return;
        var k = Object.keys(relayHosts);
        if (k.length > 60) delete relayHosts[k[0]];
        relayHosts[hostOf(url)] = 1;
        TV.save("webRelayHosts", relayHosts);
    }
    // (2.5.9) for the reader of whole files of the package without a helper (samsung/js/nohelper.js)
    TV.relayFirst = { is: viaRelayFirst, set: relayFirst, names: PLAYER_UAS, ua: rememberUa };
    function direct(url, opts, proxy) {
        if (proxy && viaRelayFirst(url)) return viaHelper(url, opts);
        return TV.http(url, opts).then(function (r) {
            if (r.status >= 200 && r.status < 300 && r.text !== null) return r.text;
            if (r.status === 0 && proxy) {
                TV.log("direct fetch refused, through the helper: " + url.split("?")[0]);
                relayFirst(url);
                return viaHelper(url, opts);
            }
            if (refused(r.status, opts) && proxy) {
                TV.log("refused by the server (" + r.status + "): asked again through the helper");
                return askAgain(url, opts, r.status, r.text);
            }
            throw refusedError(r.status, r.text, opts.provider);
        }, function (e) {
            if (proxy && e.message !== "timeout") return viaHelper(url, opts);
            throw e;
        });
    }
    TV.fetchText = function (url, opts) {
        opts = opts || {};
        var proxy = !!(TV.helper && !opts.noProxy);
        // A server known to refuse the screen's own request: straight the way that worked
        if (proxy && TV.uaFor(url)) return askAgain(url, opts, 0, "").catch(function (e) {
            if (e.status) throw e;
            TV.log("helper: " + e.message + "; direct again");
            return direct(url, opts, false);
        });
        return direct(url, opts, proxy);
    };
    /* (2.0) APL TV's data server (tools/data/worker.js, Cloudflare): the public data every screen downloaded and read on
       its own (Sports' scoreboards, a title's page with its IMDb rating), read once there and given back trimmed to what
       the app keeps. Not answering: the screen asks the sources itself again, and the server only after 10 minutes. */
    (function () {
        var URL0 = "https://apl-tv-data.apl-tv.workers.dev", downUntil = 0, infoP = null, refused = 0;
        function url() { try { return global.localStorage.getItem("apltv.dataServer") || URL0; } catch (e) { return URL0; } }
        TV.cloud = {
            url: url,
            ok: function () { return Date.now() >= downUntil; },
            down: function (why) {
                /* (3.1) it answered, and refused that request (4xx): it is not down, the others are still for it. That one is
                   asked at its source, as before; twenty of them, and it is left alone all the same */
                var st = why && why.status;
                if (st >= 400 && st < 500 && st !== 408 && st !== 429 && ++refused < 20) { if (refused === 1) TV.log("data server: refused a request (" + st + "), asked at its source"); return; }
                refused = 0;
                if (Date.now() >= downUntil) TV.log("data server: " + (why && why.message || why) + ": the sources directly for 10 minutes"); downUntil = Date.now() + 10 * 60000; },
            get: function (path, opts) {
                return TV.fetchJSON(url() + path, opts || { timeout: 15000, noProxy: true });
            },
            /* (2.4.2) what the server has (/v1/info): kept 6 hours (js/meta.js and js/sports.js each asked it at every
               start) */
            info: function () {
                var c = TV.load("cloudInfo", null);
                if (c && c.u === url() && c.j && Date.now() - c.at < 6 * 3600000 && Date.now() >= c.at) return Promise.resolve(c.j);
                if (!infoP) infoP = TV.cloud.get("/v1/info", { timeout: 12000, noProxy: true }).then(function (j) {
                    infoP = null;
                    if (j && typeof j === "object") TV.save("cloudInfo", { u: url(), at: Date.now(), j: j });
                    return j;
                }, function (e) { infoP = null; throw e; });
                return infoP;
            },
            // (2.4.2) what is known of it now, without asking (null before the first answer)
            known: function () { var c = TV.load("cloudInfo", null); return c && c.u === url() && c.j ? c.j : null; },
            // a request with a body (the public guides: the names of the channels without programmes); 404: the server
            // has nothing for it (null), another refusal or no answer: an error
            /* (2.4.2) sent as plain text (the server reads the JSON all the same): a JSON type made the screen ask the
               server's leave first (a CORS "preflight"), one more request to it for each kind of request every 2 hours */
            post: function (path, body, timeout) {
                return TV.http(url() + path, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "text/plain" }, timeout: timeout || 45000 }).then(function (r) {
                    if (r.status === 404) return null;
                    if (r.status !== 200) { var e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
                    return JSON.parse(r.text);
                });
            }
        };
    })();
    TV.fetchJSON = function (url, opts) {
        return TV.fetchText(url, opts).then(function (t) {
            try { return JSON.parse(t); } catch (e) { var er = new Error("bad JSON"); er.body = String(t).slice(0, 200); throw er; }
        });
    };

    /* (2.0) The premium formats a version's name tells (a release name from a Stremio addon, a playlist's title or
       category): IMAX (Enhanced), 70 mm, Open Matte, Dolby Vision, HDR10+, HDR, Dolby Atmos, DTS:X, TrueHD, DTS-HD MA.
       Samsung's screens have no Dolby Vision: there, a Dolby Vision copy plays as HDR at best, and is not preferred. */
    var FORMATS = [
        ["IMAX Enhanced", /\bimax[ ._-]?enhanced\b/i, 14], ["IMAX", /\bimax\b/i, 12], ["70 mm", /\b70 ?mm\b/i, 10], ["Open Matte", /\bopen[ ._-]?matte\b/i, 4],
        ["Dolby Vision", /\b(dolby[ ._-]?vision|dovi)\b|(^|[ ._\-\[(])dv([ ._\-\])]|$)/i, 8], ["HDR10+", /\bhdr10(plus|p)\b|\bhdr10\+/i, 7], ["HDR", /\bhdr(10)?\b/i, 4],
        ["Dolby Atmos", /\batmos\b/i, 6], ["DTS:X", /\bdts[ ._:-]?x\b/i, 5], ["TrueHD", /\btrue ?hd\b/i, 4], ["DTS-HD MA", /\bdts[ ._-]?hd[ ._-]?ma\b/i, 3]
    ];
    TV.formatsOf = function (text) {
        var t = String(text || ""), out = [];
        FORMATS.forEach(function (f) {
            if (!f[1].test(t)) return;
            if (f[0] === "IMAX" && out.indexOf("IMAX Enhanced") >= 0) return;
            if (f[0] === "HDR" && (out.indexOf("HDR10+") >= 0 || out.indexOf("Dolby Vision") >= 0)) return;
            out.push(f[0]);
        });
        return out;
    };
    /* (2.1.3, asked on Reddit) A version's video format, from its name: "HEVC", "AV1", "H.264" or "" (not said) */
    TV.codecOf = function (text) {
        var t = String(text || "");
        return /\bav1\b/i.test(t) ? "AV1" : /\b(hevc|h[ .]?265|x265)\b/i.test(t) ? "HEVC" : /\b(h[ .]?264|x264|avc)\b/i.test(t) ? "H.264" : "";
    };
    /* Whether this screen decodes it: asked once of its browser (the same decoders as its player on Android, iOS and
       webOS); Samsung's screens decode HEVC since 2015 (Tizen), AV1 since 2020 (Tizen 5.5 and later) */
    var codecMemo = {};
    TV.codecPlays = function (c) {
        if (!c || c === "H.264") return true;
        if (codecMemo[c] !== undefined) return codecMemo[c];
        var types = c === "AV1" ? ['video/mp4; codecs="av01.0.08M.08"', 'video/webm; codecs="av01.0.08M.08"'] : ['video/mp4; codecs="hvc1.1.6.L120.90"', 'video/mp4; codecs="hev1.1.6.L120.90"'];
        var ok = false;
        try {
            var MS = global.ManagedMediaSource || global.MediaSource, v = document.createElement("video");
            types.forEach(function (t) { if ((MS && MS.isTypeSupported && MS.isTypeSupported(t)) || /probably|maybe/.test(v.canPlayType(t))) ok = true; });
        } catch (e) {}
        if (!ok && TV.TIZEN) { var tv = +((String(navigator.userAgent).match(/Tizen (\d+(\.\d+)?)/) || [])[1] || 0); ok = c === "HEVC" || tv >= 5.5; }
        return (codecMemo[c] = ok);
    };
    /* How much a version's video format counts (Settings > Playback > Video Format): the one you chose first; one this
       screen cannot decode last; Automatic: HEVC a little before H.264 (smaller for the same picture) where it plays */
    TV.codecBonus = function (text) {
        var c = TV.codecOf(text);
        if (!c) return 0;
        if (!TV.codecPlays(c)) return -14;
        var p = (TV.pref && TV.pref("videoCodec")) || "auto";
        if (p === "auto") return c === "HEVC" ? 1 : 0;
        return p === { HEVC: "hevc", AV1: "av1", "H.264": "h264" }[c] ? 8 : 0;
    };
    /* How much a version's premium formats count when Premium Formats First is on (Settings > Playback) */
    TV.formatBonus = function (text) {
        if (!TV.pref || !TV.pref("premiumFirst")) return 0;
        var n = 0;
        TV.formatsOf(text).forEach(function (f) {
            if (f === "Dolby Vision" && TV.TIZEN) return;                // not shown by Samsung's screens
            // (2.1.2, #113) a computer (Windows, macOS, Linux) shows neither Dolby Vision nor the cinema sound formats
            if (TV.MSE_PLAYER && /Dolby|DTS|TrueHD/.test(f)) return;
            for (var i = 0; i < FORMATS.length; i++) if (FORMATS[i][0] === f) n += FORMATS[i][2];
        });
        return n;
    };
    /* (2.0) A four-digit code kept as a hash (Settings locked): not readable as it is in the saved settings */
    TV.pinHash = function (p) { var h = 5381, s = "apltv:" + p; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return "h" + (h >>> 0).toString(36); };
    /* (2.0) Like or not (a title's page): id -> { v: 1 or -1, at, kind }. Liked titles bring "Because You Liked",
       the others are left out of the suggestions */
    TV.likes = {
        all: function () { return TV.load("likes", {}) || {}; },
        of: function (id) { var x = TV.likes.all()[id]; return x ? x.v : 0; },
        /* (2.4.7, #170) 1: watched to the end and not rated: counted as liked (Settings > Home > Top Picks for You). Worked
           out when asked, never saved as a rating of yours */
        auto: function (it) {
            if (!it || TV.pref("autoLike") === false || TV.likes.of(it.id)) return 0;
            if (it.kind === "movie") return TV.data.watched(it) ? 1 : 0;
            return it.kind === "series" && TV.data.watchedTitles(60).some(function (x) { return x.id === it.id; }) ? 1 : 0;
        },
        set: function (id, v, kind) {
            var l = TV.likes.all(), k;
            if (v) l[id] = { v: v, at: Date.now(), kind: kind || "" }; else delete l[id];
            k = Object.keys(l);
            if (k.length > 2000) k.sort(function (a, b) { return l[a].at - l[b].at; }).slice(0, k.length - 2000).forEach(function (x) { delete l[x]; });
            TV.save("likes", l);
            // Home's "Because You Liked" row follows (drawn again when Home is in front)
            if (TV.views && TV.views.home && TV.views.home.invalidate) TV.views.home.invalidate();
        },
        // the title you liked last
        last: function () { var l = TV.likes.all(), best = null; Object.keys(l).forEach(function (k) { if (l[k].v > 0 && (!best || l[k].at > l[best].at)) best = k; }); return best; }
    };
    /* (2.0) A word to your phone through your ntfy topic (Settings, TV Guide): the reminders */
    TV.notifyPhone = function (text, title) {
        var topic = TV.pref && TV.pref("ntfyTopic");
        if (!topic) return;
        TV.http("https://ntfy.sh/" + encodeURIComponent(topic), { method: "POST", body: String(text || ""), headers: title ? { "Title": String(title).replace(/[^\x20-\x7e]/g, "") } : null, timeout: 10000 })
            .then(function (r) { if (r.status !== 200) TV.log("ntfy: HTTP " + r.status); }, function (e) { TV.log("ntfy: " + e.message); });
    };

    /* ---------- time ---------- */
    function pad(n) { return n < 10 ? "0" + n : String(n); }
    /* (3.6, #223) a channel's number, or "" with Settings > Playback > Channel Numbers turned off (its digits still go to it), and
       its name as a menu's title */
    TV.chNum = function (ch) { return TV.pref("chanNums") === false || !ch || ch.num === undefined || ch.num === null ? "" : String(ch.num); };
    TV.chTitle = function (ch) { var n = TV.chNum(ch); return (n ? n + "  " : "") + ch.name; };
    TV.hhmm = function (d) {
        d = d instanceof Date ? d : new Date(d);
        if (TV.pref("timeFormat") === "12") {
            var h = d.getHours() % 12 || 12;
            return h + ":" + pad(d.getMinutes()) + (d.getHours() < 12 ? " AM" : " PM");
        }
        return pad(d.getHours()) + ":" + pad(d.getMinutes());
    };
    TV.duration = function (sec) {
        sec = Math.max(0, Math.round(sec || 0));
        var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
        return (h ? h + ":" + pad(m) : m) + ":" + pad(s);
    };
    TV.runtime = function (min) {
        min = Math.round(min || 0);
        if (!min) return "";
        var h = Math.floor(min / 60), m = min % 60;
        return h ? (TV.lang === "fr" ? h + " h " + (m ? pad(m) : "") : TV.lang === "es" ? h + " h" + (m ? " " + m + " min" : "") : TV.lang === "it" || TV.lang === "pt" ? h + " h" + (m ? " " + m + " min" : "") : TV.lang === "de" ? h + " Std." + (m ? " " + m + " Min." : "") : TV.lang === "pl" ? h + " godz." + (m ? " " + m + " min" : "") : TV.lang === "ar" ? h + " س" + (m ? " " + m + " د" : "") : TV.lang === "zh" ? h + (TV.hant ? " 小時" : " 小时") + (m ? " " + m + (TV.hant ? " 分鐘" : " 分钟") : "") : TV.lang === "tr" ? h + " sa" + (m ? " " + m + " dk" : "") : h + "h " + (m ? m + "m" : "")) : m + (TV.lang === "tr" ? " dk" : TV.lang === "ar" ? " د" : TV.lang === "zh" ? (TV.hant ? " 分鐘" : " 分钟") : " min");
    };
    TV.dayName = function (d) {
        try { return d.toLocaleDateString(TV.locale, { weekday: "long" }); } catch (e) { return ""; }
    };

    /* ---------- sounds (APL Launcher's: sounds/*.wav decoded once, else short synthesized clicks) ---------- */
    var actx = null, buffers = {}, own = null, FILES = { navigate: "sounds/navigate.wav", click: "sounds/click.wav", back: "sounds/back.wav" };
    function ctx() {
        if (actx) return actx;
        var AC = global.AudioContext || global.webkitAudioContext;
        if (AC) { try { actx = new AC(); } catch (e) {} }
        return actx;
    }
    function blip(freq, dur, vol) {
        if (!TV.pref("sounds")) return;
        var c = ctx(); if (!c) return;
        try {
            var t = c.currentTime, o = c.createOscillator(), g = c.createGain();
            o.type = "sine"; o.frequency.setValueAtTime(freq, t);
            g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
        } catch (e) {}
    }
    function loadSounds() {
        if (TV.WEB) return;                // (2.3) the web version has no sound files (never published): the synthesized clicks
        Object.keys(FILES).forEach(function (k) {
            var c = ctx(); if (!c) return;
            try {
                var x = new XMLHttpRequest();
                x.open("GET", FILES[k], true);
                x.responseType = "arraybuffer";
                x.onload = function () {
                    if (!x.response || (x.status && x.status !== 200)) return;
                    try {
                        var done = function (buf) { if (!buffers[k] && TV.DEV) TV.log("sound ready: " + k); buffers[k] = buf; };
                        var pr = c.decodeAudioData(x.response, done, function () {});
                        if (pr && pr.then) pr.then(done, function () {});
                    } catch (e) {}
                };
                x.send();
            } catch (e) {}
        });
    }
    function play(k, rate, vol) {
        if (!TV.pref("sounds")) return true;
        var buf = (own && own[k]) || buffers[k];
        if (!buf) return false;
        try {
            if (actx.state === "suspended" && actx.resume) actx.resume();
            var src = actx.createBufferSource(), g = actx.createGain();
            src.buffer = buf;
            if (rate) src.playbackRate.value = rate;
            g.gain.value = vol || 1;
            src.connect(g); g.connect(actx.destination);
            src.start(0);
        } catch (e) {}
        return true;
    }
    TV.sound = {
        tick: function () { if (!play("navigate")) blip(2100, 0.022, 0.045); },
        select: function () { if (!play("click")) blip(1250, 0.06, 0.07); },
        back: function () { if (!play("back")) blip(900, 0.05, 0.06); },
        edge: function () { if (!play("navigate", 0.72, 0.6)) blip(420, 0.05, 0.05); },
        // (2.6) a theme's own sounds (js/worlds.js): { navigate, click, back... } as sound files in memory, null for the app's
        own: function (files) {
            var got = own = files ? {} : null, c = files && ctx();
            if (c) Object.keys(files).forEach(function (k) {
                try { var pr = c.decodeAudioData(files[k], function (b) { got[k] = b; }, function () {}); if (pr && pr.then) pr.then(null, function () {}); } catch (e) {}
            });
        },
        play: function (k, vol) { play(k, 0, vol); },
        // (2.3) a friend's invitation (js/friends.js): two soft notes
        chime: function () { blip(880, 0.22, 0.05); setTimeout(function () { blip(1320, 0.34, 0.04); }, 150); }
    };
    setTimeout(loadSounds, 400);
    /* (iPhone 08/12) A light tap of the phone's vibration, as iOS's own tab bars give: "select" (a tab passed or chosen),
       "light", "medium". The app's native side does it (iOS: Resources/bridge.js haptic); without it, nothing */
    TV.haptic = function (kind) {
        try { var A = global.APLAndroid; if (A && typeof A.haptic === "function") A.haptic(kind || "select"); } catch (e) {}
    };

    /* ---------- toast ---------- */
    var toastTimer = null;
    // over the player's bar, never on it ("FRANCE 4 is cut: another copy takes over" was written over the channel's name)
    TV.toastRoom = function () {
        var o = TV.$("osd"), b = o && o.classList.contains("is-shown") && o.querySelector(".osd__bar"), t = TV.$("toast");
        if (!t) return;
        t.style.bottom = b && b.offsetHeight ? o.offsetHeight - b.offsetTop + 24 + "px" : "";
        t.style.left = t.style.maxWidth = t.style.top = t.style.width = "";
        // (3.1) a playlist that fails to load while its questions are asked: said above them, not over their last button
        if (!b && !TV.PORTRAIT && document.querySelector(".alert.is-open .alert__box.setup")) { t.style.top = "26px"; t.style.bottom = "auto"; t.style.width = "-webkit-max-content"; t.style.width = "max-content"; }
        if (!b) return;                       // no bar: nothing to measure (the whole page was laid out for it when a film stopped)
        // (2.5) a menu of the player is open (sound, subtitles...): beside it on a TV, over it on a phone, never on its lines
        var p = b && o.querySelector(".osd__pop.is-on"), W = o ? o.offsetWidth : 0, x0, x1;
        if (!p || !p.offsetHeight) return;
        if (TV.PORTRAIT) { if (p.offsetTop > 260) t.style.bottom = o.offsetHeight - p.offsetTop + 20 + "px"; return; }
        if (p.offsetLeft > W - p.offsetLeft - p.offsetWidth) { x0 = 60; x1 = p.offsetLeft - 24; } else { x0 = p.offsetLeft + p.offsetWidth + 24; x1 = W - 60; }
        t.style.left = Math.round((x0 + x1) / 2) + "px"; t.style.maxWidth = Math.round(x1 - x0) + "px";
    };
    TV.toast = function (msg, long) {
        var t = TV.$("toast");
        t.textContent = msg;
        TV.toastRoom();
        t.classList.add("is-visible");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { t.classList.remove("is-visible"); }, long ? 5200 : 3000);
    };
    // (2.6) what it asked for is done: no more to be read
    TV.toastOff = function () { clearTimeout(toastTimer); TV.$("toast").classList.remove("is-visible"); };

    /* ---------- icons (SF Symbols style, drawn as SVG) ---------- */
    function svg(d, size, extra) {
        size = size || 30;
        return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"' + (extra || "") + ">" + d + "</svg>";
    }
    var P = {
        search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/>',
        mic: '<rect x="8.75" y="2.5" width="6.5" height="11.5" rx="3.25"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v3.5"/>',      // (2.4.2, #150) Search's voice
        wifi: '<path d="M2.5 9a14 14 0 0 1 19 0"/><path d="M5.5 12.4a9.6 9.6 0 0 1 13 0"/><path d="M8.6 15.8a5 5 0 0 1 6.8 0"/><circle cx="12" cy="19.3" r="1.3" fill="currentColor" stroke="none"/>',
        wifiOff: '<path d="M2.5 9a14 14 0 0 1 19 0"/><path d="M5.5 12.4a9.6 9.6 0 0 1 13 0"/><path d="M8.6 15.8a5 5 0 0 1 6.8 0"/><path d="M3.5 3.5l17 17"/>',
        lan: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
        gear: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
        play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke="none"/>',
        pause: '<path d="M7 4h3.5v16H7zM13.5 4H17v16h-3.5z" fill="currentColor" stroke="none"/>',
        star: '<path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" fill="currentColor" stroke="none"/>',
        starLine: '<path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/>',
        plus: '<path d="M12 5v14M5 12h14"/>',
        pin: '<path d="M9 3.5h6l-1 6 3.5 3.5h-11L10 9.5z" fill="currentColor" stroke="none"/><path d="M12 13v7.5"/>',
        rec: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4.2" fill="currentColor" stroke="none"/>',
        check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
        eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c5 0 9 4.5 10 7-.4 1-1.2 2.3-2.4 3.5M6.1 6.2C4 7.6 2.6 9.7 2 12c1 2.5 5 7 10 7 1.6 0 3.1-.4 4.4-1.1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
        back10: '<path d="M6 5v14"/><path d="M19 5.5v13L9.5 12z" fill="currentColor" stroke="none"/>',
        fwd10: '<path d="M18 5v14"/><path d="M5 5.5v13l9.5-6.5z" fill="currentColor" stroke="none"/>',
        bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
        moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
        cc: '<rect x="2.5" y="5" width="19" height="14" rx="3"/><path d="M10.5 10.2a2.3 2.3 0 1 0 0 3.6M17.5 10.2a2.3 2.3 0 1 0 0 3.6"/>',
        eyeCheck: '<path d="M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12z"/><path d="M9 12l2 2 4-4"/>',
        chevron: '<path d="M9 5l7 7-7 7"/>',
        right: '<path d="M9 5l7 7-7 7"/>',                                     // the remote's Right: the same in Arabic
        calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.6"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
        tv: '<rect x="2.5" y="5" width="19" height="13" rx="2.5"/><path d="M8 21h8"/>',
        grid: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
        phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
        keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
        trash: '<path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 12.5A2 2 0 0 0 8.5 21h7a2 2 0 0 0 2-1.5L18.5 7M9 7V4.5h6V7"/>',
        refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
        list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
        // (3.0) js/podcastpages.js: Lucide's podcast, headphones, rotate-ccw and rotate-cw
        podcast: '<path d="M12 17v4M18 11a6 6 0 0 0-3-5.197M2 11a10 10 0 0 1 5-8.662M22 11a10 10 0 0 0-5-8.662M6 11a6 6 0 0 1 3-5.197M9 21h6"/><rect x="10" y="9" width="4" height="8" rx="2"/>',
        headphones: '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
        rotateBack: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
        rotateFwd: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
        sort: '<path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/>',
        aspect: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M6 9.5V8h2.5M18 14.5V16h-2.5"/>',
        info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
        // (2.0) the player's menu, for a mouse and a finger (js/osd.js)
        more: '<circle cx="5.5" cy="12" r="1.8" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.8" fill="currentColor" stroke="none"/>',
        pip: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><rect x="11.5" y="11" width="7.5" height="5.5" rx="1.2" fill="currentColor"/>',
        close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
        playpause: '<path d="M2.5 6v12l8.5-6z" fill="currentColor" stroke="none"/><path d="M13.5 6h3v12h-3zM18.5 6h3v12h-3z" fill="currentColor" stroke="none"/>',
        stop: '<rect x="5.5" y="5.5" width="13" height="13" rx="2" fill="currentColor" stroke="none"/>',
        speaker: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
        speakerOff: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
        link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
        film: '<rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M7.5 3v18M16.5 3v18M3 7.5h4.5M3 12h18M3 16.5h4.5M16.5 7.5H21M16.5 16.5H21"/>',
        pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
        history: '<path d="M12 8v4l2 2"/><path d="M3.05 11a9 9 0 1 1 .5 4m-.5 5v-5h5"/>',
        restart: '<path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v5h5"/>',
        shuffle: '<path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',        // Feather's (MIT)
        recall: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
        eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
        thumbUp: '<path d="M7 10.5V20H3.5v-9.5z"/><path d="M7 10.5L11 3c1.6 0 2.6 1.1 2.3 2.7L12.7 9.5H19a2 2 0 0 1 2 2.3l-1.2 6.6A2 2 0 0 1 17.8 20H7"/>',
        thumbDown: '<path d="M7 13.5V4H3.5v9.5z"/><path d="M7 13.5L11 21c1.6 0 2.6-1.1 2.3-2.7L12.7 14.5H19a2 2 0 0 0 2-2.3l-1.2-6.6A2 2 0 0 0 17.8 4H7"/>',
        thumbsUp: '<g transform="translate(-1.6 2.6) scale(0.82)"><path d="M7 10.5V20H3.5v-9.5z"/><path d="M7 10.5L11 3c1.6 0 2.6 1.1 2.3 2.7L12.7 9.5H19a2 2 0 0 1 2 2.3l-1.2 6.6A2 2 0 0 1 17.8 20H7"/></g><path d="M13.2 4.6L15.3 1.6c1.3 0 2.1.9 1.9 2.2l-.5 3.1h4.1a1.7 1.7 0 0 1 1.7 2l-1 5.6a1.7 1.7 0 0 1-1.6 1.4h-1.2"/>',
        speed: '<path d="M3.5 17.5a8.5 8.5 0 1 1 17 0"/><path d="M12 17.5l4.5-5.5"/><circle cx="12" cy="17.5" r="1.2" fill="currentColor" stroke="none"/>',
        lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
        quality: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M7 15V9M7 12h3M10 9v6M14 9h2.5a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5H14z"/>',
        // (2.0) the account: a person in a circle, a cloud with its two arrows (synced), a door (sign out)
        person: '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="9.6" r="3.3"/><path d="M5.6 18.9c1.3-2.6 3.7-3.9 6.4-3.9s5.1 1.3 6.4 3.9"/>',
        cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 .6-8 6 6 0 0 0-11.6 1.3A3.4 3.4 0 0 0 7 18.5z"/>',
        signOut: '<path d="M14 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H14"/><path d="M10.5 12H21M17.5 8.5 21 12l-3.5 3.5"/>',
        // (2.0) the top bar in icons (js/look.js): a house, a ball, a stack of episodes
        home: '<path d="M3.5 11 12 4l8.5 7"/><path d="M5.8 9.4V20h12.4V9.4"/><path d="M10 20v-5.6h4V20"/>',
        sports: '<circle cx="12" cy="12" r="9"/><path d="M12 7.6l3.9 2.8-1.5 4.6h-4.8l-1.5-4.6z"/><path d="M12 3v4.6M15.9 10.4l4.4-1.5M14.4 15l2.7 3.8M9.6 15l-2.7 3.8M8.1 10.4 3.7 8.9"/>',
        series: '<rect x="3" y="7.5" width="18" height="12.5" rx="2.5"/><path d="M6.5 4.5h11"/><path d="M10.4 11v5.5l4.6-2.75z" fill="currentColor" stroke="none"/>',
        // (2.0, n°128) to another screen
        upload: '<path d="M12 15V4"/><path d="M7 9l5-5 5 5"/><path d="M5 15v4h14v-4"/>',
        download: '<path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 15v4h14v-4"/>',
        // (2.3) the phone as a remote (js/remote.js), to a TV, AirPlay and Cast (js/cast.js)
        remote: '<rect x="7" y="2.5" width="10" height="19" rx="3"/><circle cx="12" cy="8" r="2.2"/><path d="M10 13.5h.01M14 13.5h.01M10 17h.01M14 17h.01"/>',
        toTv: '<rect x="2.5" y="4" width="19" height="13" rx="2.5"/><path d="M8 20.5h8"/><path d="M10 8.2v4.6l4-2.3z" fill="currentColor" stroke="none"/>',
        airplay: '<path d="M6 17H4.5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h15a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H18"/><path d="M12 14.5 17 21H7z" fill="currentColor" stroke="none"/>',
        cast: '<path d="M2.5 8V6a2 2 0 0 1 2-2h15a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H14"/><path d="M2.5 12a8 8 0 0 1 8 8M2.5 15.5A4.5 4.5 0 0 1 7 20"/><path d="M2.5 19.5h.01"/>',
        castOn: '<path d="M2.5 8V6a2 2 0 0 1 2-2h15a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H14"/><path d="M2.5 12a8 8 0 0 1 8 8M2.5 15.5A4.5 4.5 0 0 1 7 20"/><path d="M2.5 19.5h.01"/><path d="M6 7.5h11.5v9H13" fill="currentColor" stroke="none" opacity=".5"/>',
        // (2.6) js/findline.js: a line of text looked for; js/showtime.js: a cinema ticket
        findline: '<path d="M3.5 6h17M3.5 11h6M3.5 16h4.5"/><circle cx="15" cy="14.5" r="4.2"/><path d="M18.2 17.7l2.8 2.8"/>',
        ticket: '<path d="M3 8.5a1.5 1.5 0 0 1 1.5-1.5h15A1.5 1.5 0 0 1 21 8.5v1.8a1.8 1.8 0 0 0 0 3.4v1.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 15.5v-1.8a1.8 1.8 0 0 0 0-3.4z"/><path d="M14.5 9.8v.01M14.5 12v.01M14.5 14.2v.01"/>',
        up: '<path d="M5 15l7-7 7 7"/>',
        down: '<path d="M5 9l7 7 7-7"/>',
        // (2.5) js/league.js, js/radio.js: a cup, a radio, less (next to plus)
        cup: '<path d="M7.5 4h9v5a4.5 4.5 0 0 1-9 0z"/><path d="M7.5 5.5H4.2c0 3 1.2 4.8 3.6 5.2M16.5 5.5h3.3c0 3-1.2 4.8-3.6 5.2"/><path d="M12 13.5V17M8.5 20.2h7M9.8 20.2c0-1.9.9-3.2 2.2-3.2s2.2 1.3 2.2 3.2"/>',
        radio: '<path d="M4.5 9.5h15a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19v-8a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M6 9.5 16.5 4"/><circle cx="8.2" cy="15" r="2.4"/><path d="M13.5 13.2h4.2M13.5 16.8h4.2"/>',
        less: '<path d="M5 12h14"/>',
        // (3.0) js/matchview.js: a picture with the match beside and under it, its moments, its lineups, its numbers (Lucide)
        matchview: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 15h12M15 3v18"/>',
        clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
        shirt: '<path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/>',
        bars: '<path d="M18 20V10M12 20V4M6 20v-6"/>',
        swap: '<path d="m3 16 4 4 4-4M7 20V4M21 8l-4-4-4 4M17 4v16"/>',
        globe: '<circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5c3 2.8 4.4 6 4.4 9.5S15 18.7 12 21.5C9 18.7 7.6 15.5 7.6 12S9 5.3 12 2.5z"/>',
        // (2.3) js/friends.js and js/reactions.js
        friends: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19c.9-3 3.2-4.6 6-4.6s5.1 1.6 6 4.6"/><circle cx="16.6" cy="9.4" r="2.6"/><path d="M15.8 14.6c2.4 0 4.3 1.3 5.2 3.9"/>',
        // (2.6) js/ask.js, js/learn.js
        ask: '<path d="M10.5 4.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9z"/><path d="M18.5 3.5v4M16.5 5.5h4M18.5 16.5v4M16.5 18.5h4"/>',
        words: '<path d="M4 5.5h10M9 3.5v2M12 5.5c-1 4-4 7-8 8.5M6.5 9c1.2 2.2 3 3.8 5.5 4.7"/><path d="M12.5 20.5l4-10 4 10M14 17h5"/>',
        smile: '<circle cx="12" cy="12" r="9.5"/><path d="M8 14.2c1 1.5 2.4 2.3 4 2.3s3-.8 4-2.3"/><circle cx="9" cy="9.6" r="1.1" fill="currentColor" stroke="none"/><circle cx="15" cy="9.6" r="1.1" fill="currentColor" stroke="none"/>',
        // (3.0) js/opinions.js: Lucide's (ISC licence)
        heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
        laugh: '<circle cx="12" cy="12" r="10"/><path d="M18 13a6 6 0 0 1-6 5 6 6 0 0 1-6-5h12Z"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/>',
        sparkles: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/><path d="M4 17v2"/><path d="M5 18H3"/>',
        frown: '<circle cx="12" cy="12" r="10"/><path d="M16 16s-1.5-2-4-2-4 2-4 2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/>',
        ghost: '<path d="M9 10h.01"/><path d="M15 10h.01"/><path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z"/>',
        annoyed: '<circle cx="12" cy="12" r="10"/><path d="M8 15h8"/><path d="M8 9h2"/><path d="M14 9h2"/>',
        // (3.1) js/folders.js
        folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
        quote: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 12a2 2 0 0 0 2-2V8H8"/><path d="M14 12a2 2 0 0 0 2-2V8h-2"/>'
    };
    TV.icon = function (name, size, extra) {
        if (name === "chevron" && TV.RTL) return svg('<path d="M15 5l-7 7 7 7"/>', size, extra);       // Arabic: onward is to the left
        return svg(P[name] || "", size, ' data-ic="' + name + '"' + (extra || ""));       // its name: js/voiceguide.js says it for a button that is an icon alone
    };

    /* ---------- remote keys ---------- */
    TV.registerKeys = function () {
        if (!global.tizen || !global.tizen.tvinputdevice) return;
        ["ChannelUp", "ChannelDown", "MediaPlayPause", "MediaPlay", "MediaPause", "MediaStop", "MediaFastForward", "MediaRewind",
         "MediaTrackPrevious", "MediaTrackNext", "Info", "Guide", "ChannelList", "PreviousChannel", "Exit",
         "ColorF0Red", "ColorF1Green", "ColorF2Yellow", "ColorF3Blue",
         "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "Minus"].forEach(function (k) {
            try { global.tizen.tvinputdevice.registerKey(k); } catch (e) {}
        });
    };

    TV.debounce = function (fn, ms) {
        var t = null;
        var f = function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms); };
        f.cancel = function () { clearTimeout(t); t = null; };
        return f;
    };
    TV.uid = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };

    /* Left on purpose: no "Oops" at the next start. (2.5) The app closes once that note is on the disk (a few ms, 0.3 s at
       most): closed at once, a TV could end the app with the note still in memory */
    TV.exit = function () {
        var gone = false, go = function () { if (!gone) { gone = true; quit(); } };
        setTimeout(go, 300);
        if (TV.blackbox) TV.blackbox.end("quit", go); else go();
    };
    function quit() {
        if (TV.WEBOS) {
            // (2.0) a new .ipk ready: the Homebrew Channel gets the order before the app closes (js/updater.js)
            var later = !!(TV.updater && TV.updater.beforeExit && TV.updater.beforeExit());
            setTimeout(function () { try { global.close(); } catch (e) {} }, later ? 1500 : 0);
            return;
        }
        if (TV.ANDROID) { try { global.APLAndroid.exit(); } catch (e) {} return; }
        if (TV.DESKTOP) { try { global.APLDesktop.quit(); } catch (e) {} return; }          // (2.0) a computer: the app closes
        if (TV.WEB) return;                         // (2.3) a browser: its tab stays (closed by the person)
        try { global.tizen.application.getCurrentApplication().exit(); } catch (e) { TV.toast("Exit (preview)"); }
    }
    TV.hide = function () {
        if (TV.ANDROID) { try { global.APLAndroid.background(); } catch (e) { TV.exit(); } return; }
        if (TV.DESKTOP) { try { global.APLDesktop.minimize(); } catch (e) {} return; }
        if (TV.WEB) return;
        if (TV.WEBOS) {
            var S = global.webOSSystem || global.PalmSystem;
            try { S.platformBack(); } catch (e) { TV.exit(); }
            return;
        }
        try { global.tizen.application.getCurrentApplication().hide(); } catch (e) { TV.exit(); }
    };
})(window);

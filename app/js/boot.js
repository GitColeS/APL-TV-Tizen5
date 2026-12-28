/* ============================================================
   boot.js: APL TV's start-up and automatic updates (the same system as
   APL Launcher).

   APL TV updates itself ON ITS OWN: updater.js downloads the newest
   version of the app's code, styles and page from GitHub and keeps it on
   the screen. At start-up, this file runs:
     - the downloaded version if it is newer than the installed one,
     - otherwise the installed version (the one in the .wgt).
   Safety: if the downloaded version fails or shows nothing within 20 s,
   it is set aside and the installed version starts again right away.

   This file, config.xml and the helper service never change through an
   automatic update: a version that needs them asks once for APL Launcher
   Setup (version.json: "loader", "reinstall").
   ============================================================ */
(function (global) {
    "use strict";

    var LOADER = 1;
    var REPO = "GitColeS/APL-TV-Tizen5";
    var BRANCH = "upstream-tizen5-preview";
    var BUILD = global.TV_BUILD || { version: "0", scripts: [], styles: [] };
    var RAW = "https://raw.githubusercontent.com/" + REPO + "/" + BRANCH + "/app/";
    var BETA = RAW;      // Both update choices stay on the preview branch in this package.
    var KEY = "apltv.bundle";
    global.TV_UPDATE_RAW = RAW;      // The Samsung helper update check follows this branch too.

    function cmp(a, b) {
        a = String(a || "0").split("."); b = String(b || "0").split(".");
        for (var i = 0; i < Math.max(a.length, b.length); i++) {
            var x = parseInt(a[i] || 0, 10), y = parseInt(b[i] || 0, 10);
            if (x !== y) return x > y ? 1 : -1;
        }
        return 0;
    }
    function readBundle() {
        try { return JSON.parse(global.localStorage.getItem(KEY) || "null"); } catch (e) { return null; }
    }
    // (2.0.3) why it was set aside, kept with it: the app writes it in its log at the next start (updater.js)
    function markBad(b, why) {
        try { b.bad = true; b.badWhy = String(why || "").slice(0, 300); b.badAt = Date.now(); global.localStorage.setItem(KEY, JSON.stringify(b)); }
        catch (e) { try { global.localStorage.removeItem(KEY); } catch (x) {} }
    }

    // Updates only on the screen, Samsung, LG or Android (the PC preview always runs the local files)
    var onTv = !!(global.tizen || global.PalmSystem || global.PalmServiceBridge || global.webOSSystem || global.APLAndroid);
    var bundle = onTv ? readBundle() : null;
    /* (2.4) a version downloaded before the app itself was updated (a new .apk, .wgt or .ipk) never runs again, and it
       kept up to 3.2 of the 5.2 million characters the page may keep, the room of the favorites and settings (#133):
       let go at start (seen on Android TV: 2.3.4 downloaded by 2.3.3, still there under 2.4.0) */
    if (bundle && cmp(bundle.version, BUILD.version) <= 0) {
        try { global.localStorage.removeItem(KEY); } catch (e) {}
        bundle = null;
    }
    var useBundle = !!(bundle && !bundle.bad && bundle.files && (bundle.loader || 1) <= LOADER &&
                       cmp(bundle.version, BUILD.version) > 0);

    global.TV_UPDATE = {
        LOADER: LOADER, REPO: REPO, BRANCH: BRANCH, RAW: RAW, BETA: BETA, KEY: KEY, cmp: cmp,
        installed: BUILD.version,
        running: useBundle ? bundle.version : BUILD.version,
        fromBundle: useBundle,
        channel: useBundle && bundle.channel === "beta" ? "beta" : "stable"
    };

    var failed = false;
    function fallBack(why) {
        if (failed || !useBundle) return;
        failed = true;
        markBad(bundle, why);
        try { console.error("APL TV: version " + bundle.version + " set aside (" + why + "), back to the installed version"); } catch (e) {}
        global.location.reload();
    }

    if (useBundle) {
        // An error while the downloaded version starts, or nothing on screen: the installed version
        global.addEventListener("error", function (e) {
            if (global.TV_BOOT_OK) return;
            /* (2.5) a WebView's own notice, not an error of the app: it set a good update aside (crash report #288: 2.3.4 on
               an Android 13 box) */
            if (/^(Uncaught )?ResizeObserver loop/i.test(String(e && e.message || ""))) return;
            // the error itself and where (a file's name and line, never an address with a login)
            var f = String(e && e.filename || "").replace(/[?#].*$/, "").split("/").pop() || "";
            fallBack("error: " + String(e && e.message || "?").replace(/[a-z]+:\/\/\S+/gi, "<address>") + (f ? " (" + f + ":" + (e.lineno || 0) + ")" : ""));
        });
        setTimeout(function () { if (!global.TV_BOOT_OK) fallBack("nothing displayed"); }, 20000);
        // The new version's page and styles
        if (bundle.body) {
            var tail = document.getElementById("tv-boot");
            var holder = document.createElement("div");
            holder.innerHTML = bundle.body;
            while (document.body.firstChild && document.body.firstChild !== tail) document.body.removeChild(document.body.firstChild);
            while (holder.firstChild) document.body.insertBefore(holder.firstChild, tail);
        }
        var links = document.querySelectorAll("link[data-app-css]");
        (bundle.styles || []).forEach(function (path) {
            if (bundle.files[path] === undefined) return;
            for (var k = 0; k < links.length; k++) if (links[k].getAttribute("href") === path) links[k].disabled = true;
            var st = document.createElement("style");
            st.textContent = bundle.files[path];
            document.head.appendChild(st);
        });
    }

    /* Scripts in order: the update's (kept text) or the screen's files. */
    var list = useBundle ? bundle.scripts : BUILD.scripts;
    var i = 0;
    /* (2.4.2) The screen's own files all asked at once, run in their order all the same (async false): one after the
       other, each file waited for the one before it to be read and run (70 files, 70 waits; the web version's, over the
       network). The update's kept text: one by one as before (a kept text runs as soon as it is put in the page). */
    if (!useBundle) {
        /* (2.4.3) One of them that does not come (the web version: a connection dropped) left the app half started, an
           error for each file that needs it and a black page: the page loaded again, 3 times at most, then it says so.
           The two .local.js files are only there on the maker's computer */
        var RETRY = "apltv.bootRetry", again = false;
        var missing = function (path) {
            if (again || /\.local\.js/.test(path)) return;
            again = true;
            var n = 9;
            try { n = +global.sessionStorage.getItem(RETRY) || 0; global.sessionStorage.setItem(RETRY, String(n + 1)); } catch (e) {}
            try { console.error("APL TV: " + path + " did not load" + (n < 3 ? ", the page is loaded again" : "")); } catch (e) {}
            if (n < 3) { setTimeout(function () { global.location.reload(); }, 500 * (n + 1)); return; }
            try { global.sessionStorage.removeItem(RETRY); } catch (e) {}
            var m = document.getElementById("bootMsg");
            if (m) m.textContent = "APL TV could not load. Check your connection, then reload the page.";
        };
        list.forEach(function (path, k) {
            var s = document.createElement("script");
            s.async = false;
            s.src = path;
            s.onerror = function () { missing(path); };
            if (k === list.length - 1) s.onload = function () { if (!again) try { global.sessionStorage.removeItem(RETRY); } catch (e) {} };
            document.body.appendChild(s);
        });
        return;
    }
    (function next() {
        if (i >= list.length) return;
        var path = list[i++], s = document.createElement("script");
        if (useBundle && bundle.files[path] !== undefined) {
            s.text = bundle.files[path] + "\n//# sourceURL=" + path;
            document.body.appendChild(s);
            next();
        } else {
            s.src = path;
            s.onload = s.onerror = next;
            document.body.appendChild(s);
        }
    })();
})(window);

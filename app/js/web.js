/* ============================================================
   web.js: (2.3) APL TV in a web browser (http://web.aplsuite.com, web/build.js).
   A browser has no helper service of its own (js/helper.js: a TV's, a phone's or a computer's). What a provider's
   server does not let a web page read (no CORS: its playlist, its Xtream answers, a portal's) is read through APL TV's
   relay (tools/relay/worker.js), which passes text only: a video never goes through it, the browser plays it from the
   provider itself (js/player.js: hls.js, mpegts.js, or the browser's own player).
   What needs the helper (recordings, timeshift, the torrent engine, a provider's whole guide file, editing on your
   phone) is not offered here: the app asks for those functions before it shows them.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV;
    if (!TV || !TV.WEB) return;
    var CFG = global.APLWeb || {};
    var RELAY = String(CFG.relay || "https://relay.aplsuite.com").replace(/\/+$/, "");

    /* One request through the relay: { url, method, headers, body }. The provider's answer comes back with its own
       status; the relay's own refusals (a video, a private address, too big) come back as 4xx with its words. */
    function viaRelay(url, headers, timeout) {
        var q = { url: String(url), method: "GET", headers: headers || {} };
        // text/plain: a simple request for the browser (no preflight), read as JSON by the relay
        return TV.http(RELAY + "/v1/fetch", { method: "POST", body: JSON.stringify(q), timeout: timeout || 120000, headers: { "Content-Type": "text/plain" } }).then(function (r) {
            if (r.status === 0) throw new Error("relay unreachable");
            if (r.status >= 200 && r.status < 300) return r.text;
            var e = new Error("HTTP " + r.status); e.status = r.status; e.body = r.text; throw e;
        });
    }
    function none(what) { return function () { var e = new Error(what + ": not in a web browser"); e.old = true; return Promise.reject(e); }; }

    TV.helper = {
        WEB: true,
        PORT: 0,                                                // no helper's port: its pages (trailers on Home, YouTube) are not asked
        base: function () { return ""; },
        hasBt: function () { return false; },
        start: function () { return Promise.resolve(); },
        ready: function () { return Promise.resolve(); },
        down: function () { return false; },
        isOld: function () { return false; },
        version: function () { return "web"; },
        onOld: function () {},
        xlistMiss: function () { return "none"; },              // the page reads the lists itself (js/data.js xBig)
        sget: function (url, headers, timeout) { return viaRelay(url, headers, timeout); },
        fetch: function (url, timeout) { return viaRelay(url, null, timeout); },
        /* (2.4) a Nuvio provider's request (js/nuvio.js) through the relay: its method, headers and body; its answer
           with its status, without the provider's headers (the relay passes the text only) */
        nvFetch: function (o) {
            var q = { url: String(o.url), method: o.method === "POST" ? "POST" : "GET", headers: o.headers || {} };
            if (q.method === "POST" && o.body) q.body = String(o.body);
            return TV.http(RELAY + "/v1/fetch", { method: "POST", body: JSON.stringify(q), timeout: (o.t || 20000) + 5000, headers: { "Content-Type": "text/plain" } }).then(function (r) {
                if (r.status === 0) throw new Error("relay unreachable");
                return { status: r.status, url: String(o.url), headers: {}, body: r.text || "" };
            });
        },
        // asked by pages this version doesn't open (a guide file matched by name, editing on the phone): refused at once
        epgMatch: none("guide file"),
        session: none("phone page"),
        pending: none("phone page"),
        close: function () { return Promise.resolve(); },
        editStart: none("phone page"),
        editPending: none("phone page"),
        editClose: function () { return Promise.resolve(); }
    };

    // the whole screen: F in the player (desktop/keys.js), and a phone's video sideways (js/core.js videoTurn)
    CFG.fullscreen = function () {
        var d = document, de = d.documentElement;
        try {
            if (d.fullscreenElement) { if (d.exitFullscreen) d.exitFullscreen(); }
            else if (de.requestFullscreen) de.requestFullscreen({ navigationUI: "hide" }).catch(function () {});
            else if (de.webkitRequestFullscreen) de.webkitRequestFullscreen();
        } catch (e) {}
    };
    global.APLWeb = CFG;

    /* (2.3) a computer's browser: a Full Screen button by the clock. The page is drawn at the window's size (a 1920 x 1080
       page zoomed to it, js/core.js fitDesk): in a window 861 pixels high it was drawn at 80 %, and full screen it is drawn
       at the screen's own size (1440 high on a 2560 x 1440 screen). F11 does it too, and F in the player. */
    var FS_IN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
        FS_OUT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
    function fsButton() {
        var st = document.getElementById("status"), de = document.documentElement;
        if (!st || st.querySelector(".status__fs") || !(de.requestFullscreen || de.webkitRequestFullscreen)) return;
        var b = document.createElement("button");
        b.className = "status__fs";
        b.type = "button";
        b.setAttribute("data-own-touch", "");                   // js/touch.js leaves its press to it
        b.tabIndex = -1;
        var draw = function () {
            var on = !!document.fullscreenElement;
            b.innerHTML = on ? FS_OUT : FS_IN;
            var label = global.TV && TV.t ? TV.t("Full Screen") : "Full Screen";
            b.title = label; b.setAttribute("aria-label", label);
        };
        b.addEventListener("click", function (e) { e.stopPropagation(); CFG.fullscreen(); });
        b.addEventListener("pointerenter", draw);
        document.addEventListener("fullscreenchange", draw);
        draw();
        st.appendChild(b);                                      // after the clock
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fsButton); else setTimeout(fsButton, 0);

    /* The browser's own Back (its button, a phone's swipe) goes back in the app: a step of the browser's history is kept
       for it after each touch or key (browsers skip the steps a page adds by itself), and the app's Back is pressed for
       it (js/app.js). Twice in a row without touching the page in between, the browser leaves APL TV as usual. */
    try {
        var armed = false;
        var arm = function (e) {
            if (armed || !e.isTrusted) return;
            armed = true;
            try { global.history.pushState({ apltv: 1 }, ""); } catch (x) {}
        };
        ["pointerdown", "keydown"].forEach(function (t) { global.addEventListener(t, arm, true); });
        global.addEventListener("popstate", function () {
            armed = false;
            var K = TV.KEY, code = K && K.RETURN;
            if (!code) return;
            ["keydown", "keyup"].forEach(function (type) {
                var e;
                try { e = new KeyboardEvent(type, { bubbles: true, cancelable: true }); } catch (x) { return; }
                Object.defineProperty(e, "keyCode", { get: function () { return code; } });
                Object.defineProperty(e, "which", { get: function () { return code; } });
                e._aplKey = true;
                (document.activeElement || document.body || document).dispatchEvent(e);
            });
        });
    } catch (e) {}

    TV.log("web: APL TV in a browser, the relay at " + RELAY.replace(/^https?:\/\//, ""));
})(window);

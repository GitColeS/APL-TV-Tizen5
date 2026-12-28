/* ============================================================
   idle.js (2.3): live TV left on for hours with nobody there (Settings >
   Playback > Stop Live TV When Idle: Off, 2, 4 or 6 hours, 4 by default).
   After that long without a key, a touch or a click while a channel plays:
   "Are you still watching?" for 60 s, as after three episodes in a row
   (js/osd.js autoNext). No answer: the channel stops (the provider's
   connection and the screen rest) and a calm screen says why, with the time;
   OK watches the channel again.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t;
    var ASK_S = 60;
    var url = "", since = 0, ptrAt = 0, asking = false, calmEl = null;

    function hours() { return +TV.pref("idleStop") || 0; }
    // a channel plays (full screen, in Live TV's window, the Guide's or the corner): the one it is, else null
    function liveNow() {
        var cur = TV.player && TV.player.current && TV.player.current();
        if (!cur || !cur.opts || !cur.opts.live) return null;
        var st = TV.player.state();
        return st === "PLAYING" || TV.player.isBuffering() ? cur : null;
    }
    function channelNow() { return (TV.osd.isOpen() && TV.osd.current()) || (TV.live.playingNow && TV.live.playingNow()) || TV.data.channel(TV.pref("lastChannel")); }
    ["pointerdown", "wheel", "touchstart"].forEach(function (n) { global.addEventListener(n, function () { ptrAt = Date.now(); }, true); });

    function check() {
        var cur = liveNow();
        if (!cur) { url = ""; return; }
        if (cur.url !== url) { url = cur.url; since = Date.now(); }       // another channel: counted from now
        var h = hours();
        if (!h || asking || document.hidden) return;
        var last = Math.max(TV.keyAt || 0, ptrAt, since);
        if (Date.now() - last >= h * 3600000) ask();
    }
    function ask() {
        asking = true;
        var left = ASK_S, node = el("p", "alert__msg"), timer = null;
        function paint() { node.textContent = T("The channel stops in {n} s.", { n: left }); }
        function done(stop) {
            clearInterval(timer);
            asking = false;
            if (stop) halt(); else since = Date.now();
        }
        paint();
        var close = TV.alert({ title: T("Are you still watching?"), node: node, buttons: [
            { label: T("Continue Watching"), run: function () { done(false); } },
            { label: T("Stop"), run: function () { done(true); } }
        ], onCancel: function () { done(false); } });
        timer = setInterval(function () {
            if (!liveNow()) { close(); done(false); return; }          // stopped meanwhile: nothing more to ask
            if (--left <= 0) { close(); done(true); return; }
            paint();
        }, 1000);
        TV.log("idle: nothing pressed for " + hours() + " h, asked");
    }
    function halt() {
        var ch = channelNow();
        TV.log("idle: live TV stopped" + (ch ? " (" + ch.name + ")" : ""));
        if (TV.osd.pip && TV.osd.pip.on()) TV.osd.pip.end();
        if (TV.osd.isOpen()) TV.osd.close();
        TV.player.stop();
        calm(ch);
        rest();
    }
    /* (2.4, #84) nobody there: LG turns its screen off as well (Settings > Playback > Turn the Screen Off Too, any key
       turns it on: js/saver.js); Android lets the screen go to its own screen saver and sleep (APL TV keeps it on while
       it is open), until the next key */
    function rest() {
        if (screenOff() && TV.pref("idleScreenOff") !== false) { TV.log("idle: the screen turned off too"); TV.saver.screenOff(); return; }
        var A = global.APLAndroid;
        if (TV.ANDROID && !TV.IOS && A && typeof A.keepScreenOn === "function") {
            try { A.keepScreenOn(false); } catch (e) { return; }
            TV.log("idle: the screen is left to Android's own sleep");
            var wake = function () { document.removeEventListener("keydown", wake, true); global.removeEventListener("pointerdown", wake, true); try { A.keepScreenOn(true); } catch (e) {} };
            document.addEventListener("keydown", wake, true);
            global.addEventListener("pointerdown", wake, true);
        }
    }
    function screenOff() { return !!(TV.saver && TV.saver.screenOff); }

    /* The calm screen: black, the time, why the channel stopped; OK watches it again, Back closes it */
    function calm(ch) {
        if (calmEl) calmEl.parentNode.removeChild(calmEl);
        calmEl = el("div", "calm");
        var time = el("div", "calm__time", TV.hhmm(new Date()));
        calmEl.appendChild(time);
        calmEl.appendChild(el("div", "calm__msg", esc(T("Live TV stopped: nothing was pressed for {n} hours.", { n: hours() }))));
        var btns = el("div", "calm__btns"), tiles = [];
        function btn(label, run) { var b = el("div", "alert__btn", esc(label)); b._run = run; btns.appendChild(b); tiles.push(b); }
        if (ch) btn(T("Watch {ch} Now", { ch: ch.name }), function () { TV.live.play(ch, TV.simple && TV.simple.on() ? TV.simple.channels() : undefined); });
        btn(T("Close"), function () {});
        calmEl.appendChild(btns);
        document.body.appendChild(calmEl);
        var tick = setInterval(function () { time.textContent = TV.hhmm(new Date()); }, 15000);
        var nav = new TV.Nav({
            onSelect: function (i) { var run = tiles[i]._run; close(); run(); },
            onBack: close
        });
        function close() {
            clearInterval(tick);
            TV.popNav(nav);
            if (calmEl && calmEl.parentNode) calmEl.parentNode.removeChild(calmEl);
            calmEl = null;
        }
        TV.pushNav(nav);
        nav.setTiles(tiles, 0);
    }

    setInterval(check, 30000);

    var css = document.createElement("style");
    css.textContent =
        ".calm { position: fixed; left: 0; top: 0; right: 0; bottom: 0; z-index: 44; background: #000; color: rgba(255, 255, 255, 0.72); display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }" +
        ".calm__time { font-size: 180px; font-weight: 200; font-variant-numeric: tabular-nums; color: rgba(255, 255, 255, 0.55); }" +
        ".calm__msg { font-size: 36px; margin: 24px 0 56px; max-width: 1200px; line-height: 1.4; }" +
        ".calm__btns { display: flex; gap: 24px; } .calm__btns .alert__btn { flex: none; width: auto; min-width: 300px; padding: 0 56px; }" +
        ".is-portrait .calm__time { font-size: 120px; } .is-portrait .calm__msg { font-size: 30px; padding: 0 30px; } .is-portrait .calm__btns { flex-direction: column; }" +
        // (2.4) webOS 4 to 6 and Tizen 6 have no flex gap: margins instead (js/core.js no-gap; tv2.css only does its own rules)
        ".no-gap .calm__btns > * + * { margin-left: 24px; } .no-gap.is-portrait .calm__btns > * + * { margin-left: 0; margin-top: 24px; }";
    (document.head || document.documentElement).appendChild(css);

    // check(): a test can call it at once (it runs every 30 s)
    TV.idle = { check: check, calm: calm, halt: halt, screenOff: screenOff };
})(window);

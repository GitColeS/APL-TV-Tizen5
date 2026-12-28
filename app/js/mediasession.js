/* ============================================================
   mediasession.js (2.3): what plays, seen outside APL TV, where the system
   shows it (a computer's media controls and keys, a phone's lock screen, a
   browser's media hub): the programme or the title, the channel or the
   episode, its picture; play and pause, the next or previous channel or
   episode from there. Through navigator.mediaSession where the screen has
   it; never on Samsung or LG (their own remote does it).
   (2.5) The place too: 10 seconds back and forward, the progress bar
   (setPositionState: length, place, speed) and moving in it (seekto), for a
   movie, an episode, a recording, and a live channel that is behind (the kept
   copy: only what can be moved in). A plain live channel has no bar and no seek.
   The place is sent on play, pause, a jump, a new speed or a new length, never
   each second (the system moves it by itself).
   Which buttons: a system shows either the 10 s skips or the previous/next
   buttons (an iPhone's lock screen: previous/next win when both are set).
     movie      10 s back and forward (there is no next or previous)
     episode    previous / next episode; on an iPhone the bar moves the place; elsewhere both
     channel    previous / next channel; behind live: 10 s back and forward (an iPhone: instead of next)
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, nav = global.navigator, ms = nav && nav.mediaSession;
    /* (2.5) The phone apps: the lock screen and the notification are the app's own (Android: Player.java MediaSession,
       iPhone: NowPlaying.swift), fed from here through APLAndroid.nowPlaying(json) and driven back through
       TV.mediaSession.native(name, arg). The web API below stays for browsers (no HTML media element plays in the apps) */
    var A = TV.ANDROID && global.APLAndroid, NATIVE = !!(A && typeof A.nowPlaying === "function");
    if (TV.TIZEN || TV.WEBOS || (!NATIVE && (!ms || typeof global.MediaMetadata !== "function"))) return;
    if (!ms) ms = { setActionHandler: function () {}, setPositionState: function () {} };

    // an iPhone or iPad's browser (and a Mac touch screen): its lock screen shows skips OR tracks, not both
    var IOS = /iP(hone|ad|od)/.test(String(nav.userAgent)) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
    var last = "", handlers = {}, sent = null;
    // the system's button pressed: the same as the remote's (js/osd.js voice), told once (desktop/keys.js skips the
    // media key the browser also sends as a key)
    function act(fn) { return function (d) {
        if (Date.now() - (TV.mediaKeyAt || 0) < 500) return;
        TV.mediaAt = Date.now();
        try { fn(d || {}); } catch (e) { TV.log("media session: " + e.message); }
    }; }
    function offset(d) { var n = +d.seekOffset; return n > 0 && n < 600 ? n : 10; }
    // (3.0) a podcast listened to while you browse (js/podcasts.js), when no video or channel plays
    function pod() { return TV.podcasts && TV.podcasts.now() && !(TV.osd && TV.osd.info && TV.osd.info()) ? TV.podcasts : null; }
    var ACTIONS = {
        play: act(function () { if (pod()) pod().toggle(true); else TV.osd.voice.play(true); }),
        pause: act(function () { if (pod()) pod().toggle(false); else TV.osd.voice.play(false); }),
        nexttrack: act(function () { TV.osd.voice.step(1); }),
        previoustrack: act(function () { TV.osd.voice.step(-1); }),
        stop: act(function () { if (pod()) pod().stop(); else TV.osd.close(); }),
        seekbackward: act(function (d) { if (pod()) pod().seek(-offset(d)); else TV.osd.seekMedia(-offset(d)); }),
        seekforward: act(function (d) { if (pod()) pod().seek(offset(d)); else TV.osd.seekMedia(offset(d)); }),
        seekto: act(function (d) { if (!isFinite(+d.seekTime)) return; if (pod()) pod().seek(+d.seekTime, true); else TV.osd.seekMedia(+d.seekTime, true); })
    };
    var ALL = ["play", "pause", "nexttrack", "previoustrack", "stop", "seekbackward", "seekforward", "seekto"];
    function handle(name, on) {
        if (!!handlers[name] === on) return;
        handlers[name] = on;
        try { ms.setActionHandler(name, on ? ACTIONS[name] : null); } catch (e) {}       // an action this browser doesn't know
    }
    function abs(u) { try { return u ? new global.URL(u, global.location.href).href : ""; } catch (e) { return ""; } }

    /* The buttons that serve what plays (see the table above) */
    function wanted(i) {
        var seekBtn, trackBtn = true;
        if (i.kind === "movie") seekBtn = !!i.seek;
        else if (i.kind === "episode") seekBtn = !!i.seek && !IOS;
        else seekBtn = !!i.seek && !!i.behind && !!i.canBack;           // a channel: only behind live
        if (IOS && seekBtn && i.kind === "channel") trackBtn = false;    // behind live, an iPhone: rewinding serves, not the next channel
        return { seekBtn: seekBtn, trackBtn: trackBtn, seekto: !!i.seek };
    }

    /* The place: sent when something changed that the system cannot guess (not each second) */
    function position(i, playing) {
        if (!i || !i.seek || !(i.dur > 0)) {
            if (sent) { sent = null; try { ms.setPositionState(); } catch (e) {} return true; }
            return false;
        }
        var now = Date.now(), rate = +i.rate > 0 ? +i.rate : 1, pos = Math.max(0, Math.min(i.pos, i.dur));
        var expect = sent ? sent.pos + (sent.playing ? (now - sent.at) / 1000 * sent.rate : 0) : -1;
        // a kept channel's window grows by itself: its length counts as changed after 15 s, a film's after 1 s
        var changed = !sent || sent.id !== i.id || sent.playing !== playing || sent.rate !== rate || Math.abs(sent.dur - i.dur) > (i.live ? 15 : 1) || Math.abs(expect - pos) > 2.5;
        if (!changed) return false;
        try { ms.setPositionState({ duration: i.dur, playbackRate: rate, position: pos }); } catch (e) {}
        sent = { id: i.id, dur: i.dur, pos: pos, rate: rate, at: now, playing: playing };
        return true;
    }
    /* The phone apps' own lock screen: told what plays when it changes (title, buttons, state) or when the place did
       (the app moves the bar by itself in between), and told "nothing" when nothing plays or a multiview is open */
    var nativeOn = false;
    function tell(o) { try { A.nowPlaying(JSON.stringify(o)); } catch (e) {} }
    function push(i, w, playing) {
        if (!NATIVE) return;
        if (!i || (TV.multiview && TV.multiview.isOpen && TV.multiview.isOpen())) { if (nativeOn) { nativeOn = false; tell({ on: false }); } return; }
        nativeOn = true;
        tell({ on: true, id: String(i.id), title: i.title || "", sub: i.sub || "", art: abs(i.art), kind: i.kind, live: !!i.live,
               dur: i.seek ? i.dur : 0, pos: i.seek ? Math.max(0, Math.min(i.pos, i.dur)) : 0, rate: +i.rate > 0 ? +i.rate : 1, playing: !!playing,
               seekBtn: w.seekBtn, trackBtn: w.trackBtn, seekto: w.seekto, next: !!(w.trackBtn && i.next), prev: !!(w.trackBtn && i.prev) });
    }

    var keyChanged = false;
    function update() {
        var i = TV.osd && TV.osd.info ? TV.osd.info() : null, st = i ? TV.player.state() : "NONE", po = !i && pod();
        if (po) { i = po.info(); st = po.playing() ? "PLAYING" : "PAUSED"; }
        var paused = st === "PAUSED", w = i ? wanted(i) : null;
        var key = i ? [i.id, i.title, i.sub, i.art, i.next, i.prev, paused, w.seekBtn, w.trackBtn, w.seekto].join("|") : "";
        if (key !== last) {
            last = key;
            if (!i) {
                ms.metadata = null;
                try { ms.playbackState = "none"; } catch (e) {}
                ALL.forEach(function (n) { handle(n, false); });
                position(null, false);
                push(null);
                return;
            }
            var art = abs(i.art);
            if (typeof global.MediaMetadata === "function") try {
                ms.metadata = new global.MediaMetadata({ title: i.title, artist: i.sub, album: "APL TV", artwork: art ? [{ src: art, sizes: "512x512" }] : [] });
            } catch (e) { TV.log("media session: " + e.message); }
            try { ms.playbackState = paused ? "paused" : "playing"; } catch (e) {}
            handle("play", true); handle("pause", true); handle("stop", true);
            handle("nexttrack", w.trackBtn && i.next); handle("previoustrack", w.trackBtn && i.prev);
            handle("seekbackward", w.seekBtn); handle("seekforward", w.seekBtn); handle("seekto", w.seekto);
            keyChanged = true;
        }
        if (i) {
            var moved = position(i, !paused && st !== "NONE");
            if (keyChanged || moved) push(i, w, !paused && st !== "NONE");
            keyChanged = false;
        }
    }
    setInterval(update, 1000);
    // a button of the phone's own lock screen or notification (Player.java, NowPlaying.swift)
    function native(name, arg) {
        var f = ACTIONS[name];
        if (!f) return;
        f({ seekOffset: arg, seekTime: arg });
    }
    TV.mediaSession = { update: update, wanted: wanted, native: native };
})(window);

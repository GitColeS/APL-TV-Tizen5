/* ============================================================
   android.js: APL TV on Android TV, Google TV and Fire TV.
   The Android app (android/, MainActivity.java) shows this same page in a
   WebView over its video player (ExoPlayer, Player.java) and gives it
   window.APLAndroid. This file:
   - presents that player with the calls of Samsung's AVPlay
     (webapis.avplay), so player.js works the same everywhere;
   - receives the remote's keys (Samsung's key codes, sent by Android).
   Does nothing on Samsung, LG or the PC preview.
   ============================================================ */
(function (global) {
    "use strict";

    var B = global.APLAndroid;
    if (!B) return;

    /* ---------- the remote: Android sends each key here ---------- */
    global.__aplKey = function (type, code, repeat) {
        var e;
        try { e = new KeyboardEvent(type, { bubbles: true, cancelable: true, repeat: !!repeat }); }
        catch (x) { e = document.createEvent("Event"); e.initEvent(type, true, true); }
        try {
            Object.defineProperty(e, "keyCode", { get: function () { return code; } });
            Object.defineProperty(e, "which", { get: function () { return code; } });
        } catch (x) {}
        (document.activeElement || document.body).dispatchEvent(e);
    };

    /* ---------- the player, as AVPlay ---------- */
    var listener = {}, state = "NONE", onPrepared = null, onPrepareFail = null, seekCbs = {}, seekId = 0;
    function call(name, a, b) { var f = listener && listener[name]; if (f) { try { f(a, b); } catch (e) { if (global.TV && TV.log) TV.log("player event " + name + ": " + e.message); } } }

    global.__aplEvent = function (name, a) {
        switch (name) {
            case "prepared":
                state = state === "PLAYING" ? "PLAYING" : "READY";
                if (onPrepared) { var ok = onPrepared; onPrepared = onPrepareFail = null; ok(); }
                break;
            case "buffering": call(a ? "onbufferingstart" : "onbufferingcomplete"); break;
            case "time": call("oncurrentplaytime", a); break;
            case "ended": call("onstreamcompleted"); break;
            case "error":
                if (onPrepared) { var ko = onPrepareFail; onPrepared = onPrepareFail = null; if (ko) ko({ name: a }); }
                else call("onerror", a);
                break;
            case "subtitle": call("onsubtitlechange", 0, a); break;
            case "update": if (global.TV && TV.updater && TV.updater.onApk) TV.updater.onApk(a); break;       // (2.0) Updater.java
            case "info":
                // every track of the video and whether this device can play it (for the log), and a word
                // when none of its sounds can be played here (DTS, TrueHD… on many Android boxes)
                call("onevent", "TRACKS", a && a.tracks);
                if (a && a.noAudio && global.TV && TV.toast) TV.toast(TV.t("This device cannot play the sound of this video ({format}). Try another version if there is one.", { format: a.noAudio }), true);
                break;
            // the sound goes on, the picture stays still (Player.java): js/live.js takes a lower quality
            // (2.0) the picture asked by player.js snapshot (Player.java PixelCopy)
            case "snap": if (global.TV && TV.player && TV.player.onSnap) TV.player.onSnap(a); break;
            case "external": if (global.TV && TV.external) TV.external.back(a); break;        // (2.4, #96) back from another player
            case "videostall": if (global.TV && TV.player && TV.player.onVideoStall) TV.player.onVideoStall(a); break;
            case "mverror": if (global.TV && TV.multiview && TV.multiview.tileError && a) TV.multiview.tileError(a.i, a.why); break;    // (2.0) Tiles.java
            case "syspip": if (global.TV && TV.osd && TV.osd.sysPip) TV.osd.sysPip(!!a); break;     // (3.4, #224) Pip.java: in Android's small window, or back
            case "memory": if (global.TV && TV.memoryLow) TV.memoryLow(a); break;     // (2.0.1) MainActivity.onTrimMemory
            // (2.1.3) the video's decoder and tunneling (Player.java decoderSaid): for the crash reports
            case "decoder": if (global.TV && TV.player && TV.player.onDecoder && a) TV.player.onDecoder(a.name); if (global.TV && TV.log && a) TV.log("video decoder: " + a.name + (a.kind ? " (" + a.kind + ")" : "") + ", tunneling " + a.tunnel + (a.ms ? ", ready in " + a.ms + " ms" : "")); break;
            // (2.4) what Player.java says for the log: a start (its first picture), a frozen picture, the frame rate
            case "log": if (global.TV && TV.log && a) TV.log("player: " + a); break;
            case "voice": if (global.TV && TV.mic) TV.mic.fromAndroid(a); break;       // (2.4.2, #150) MainActivity.voiceSearch's words
            case "dl": if (global.TV && TV.downloads) TV.downloads.onNative(a); break;                 // (2.5) Downloads.java: a download's state and progress
            case "folder": if (global.TV && TV.folders) TV.folders.onNative(a); break;                 // (3.1) Folders.java: the folder chosen
            case "dlplace": if (global.TV && TV.downloads) TV.downloads.placed(a); break;              // (3.8.1) the downloads' folder chosen
            case "seeked": var cb = seekCbs[a]; delete seekCbs[a]; if (cb) { clearTimeout(cb.t); if (cb.ok) cb.ok(); } break;
        }
    };

    var avplay = {
        open: function (url) { state = "IDLE"; onPrepared = onPrepareFail = null; B.open(String(url)); },
        setListener: function (l) { listener = l || {}; },
        prepareAsync: function (ok, fail) { onPrepared = ok || function () {}; onPrepareFail = fail || null; B.prepare(); },
        play: function () { state = "PLAYING"; B.play(); },
        pause: function () { state = "PAUSED"; B.pause(); },
        stop: function () { state = "IDLE"; B.stop(); },
        close: function () { state = "NONE"; listener = {}; onPrepared = onPrepareFail = null; B.close(); },
        getState: function () { return state; },
        getDuration: function () { return B.duration(); },
        seekTo: function (ms, ok, fail) {
            var id = ++seekId;
            // Android says when the seek is done; a moment later at the latest, it counts as done
            seekCbs[id] = { ok: ok, t: setTimeout(function () { var c = seekCbs[id]; delete seekCbs[id]; if (c && c.ok) c.ok(); }, 2500) };
            B.seek(Math.max(0, ms), id);
        },
        setDisplayRect: function (x, y, w, h) { B.rect(x, y, w, h); },
        setDisplayMethod: function (m) { B.method(String(m)); },
        getTotalTrackInfo: function () { try { return JSON.parse(B.tracks() || "[]"); } catch (e) { return []; } },
        getCurrentStreamInfo: function () { try { return JSON.parse(B.current() || "[]"); } catch (e) { return []; } },
        setSelectTrack: function (type, index) { B.select(String(type), index | 0); },
        setSilentSubtitle: function (off) { B.subtitles(!off); },
        setStreamingProperty: function (key, value) { B.property(String(key), String(value)); },
        setBufferingParam: function () {},
        setTimeoutForBuffering: function () {},
        setSubtitlePosition: function () {},
        suspend: function () { B.suspend(); },
        restore: function () { B.restore(); }
    };
    global.webapis = global.webapis || {};
    global.webapis.avplay = avplay;
})(window);

/* ============================================================
   mic.js (2.4.2, #150): the screen's own voice input, for Search's
   microphone button (js/search.js). What each screen has:
   - a web browser that recognizes speech (Chrome, Edge, Safari: the Web
     Speech API): it listens while the button is held, the words come as
     they are said and the search runs when it is let go;
   - Android TV, Google TV and phones: Android's own speech recognition
     (Google's), through the Android app (MainActivity voiceSearch), which
     listens until you stop speaking;
   - Samsung and LG: the TV's own keyboard, whose microphone (the remote's
     button, held) types the words, as Search's field held already did.
   Nothing on a computer's app (Electron has no speech service), on an
   iPhone or iPad (the app has no microphone), on an Android device without
   speech recognition (most Fire TVs): the button is not there.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t;
    var broken = false;             // the browser's speech service refused once (no network, not allowed): no button any more
    function webRec() { return global.SpeechRecognition || global.webkitSpeechRecognition || null; }
    function bridge() { var B = global.APLAndroid; return TV.ANDROID && !TV.IOS && B && typeof B.voiceSearch === "function" ? B : null; }
    var androidOk = null;
    function kind() {
        if (broken) return "";
        if (TV.ANDROID) {
            // an older Android app (no voiceSearch), or nothing on the device that recognizes speech: none
            if (androidOk === null) { var B = bridge(); try { androidOk = !!(B && typeof B.canVoice === "function" && B.canVoice()); } catch (e) { androidOk = false; } }
            return androidOk ? "android" : "";
        }
        if (TV.TIZEN || TV.WEBOS) return "keyboard";
        // a page in clear (http): the browser never lets it use the microphone
        if (TV.WEB && webRec() && global.isSecureContext !== false) return "web";
        return "";
    }
    // the language the words are heard in: the browser's own when it is the app's ("fr-CA"), else the app's
    function speechLang() {
        var l = TV.lang || "en", n = String(global.navigator.language || "");
        // (2.5.8) Hong Kong speaks Cantonese, Taiwan its own Mandarin
        if (TV.hant) return /^yue|hk|mo/i.test(n) || TV.locale === "zh-HK" ? "yue-Hant-HK" : "zh-TW";
        return n.toLowerCase().indexOf(l + "-") === 0 ? n : l;
    }

    /* One listening at a time: { o, rec, words, said, timer } */
    var cur = null;
    function finish(text, why) {
        var c = cur;
        if (!c) return;
        cur = null;
        clearTimeout(c.timer); clearTimeout(c.quiet);
        text = String(text || "").replace(/\s+/g, " ").trim();
        if (c.o.onEnd) c.o.onEnd(text, why || "");
    }
    function say(c, words) { if (c.o.onWords) c.o.onWords(words); }

    function webListen(o) {
        var R = webRec(), rec;
        try { rec = new R(); } catch (e) { broken = true; return false; }
        var c = cur = { o: o, rec: rec, said: "", heard: "", err: "", auto: !o.hold, timer: null, quiet: null };
        rec.lang = speechLang();
        rec.interimResults = true;
        rec.continuous = true;          // while held; a short press ends at the first pause (quiet below)
        rec.maxAlternatives = 1;
        rec.onresult = function (e) {
            if (cur !== c) return;
            var fin = "", now = "";
            for (var i = 0; i < e.results.length; i++) { var t = e.results[i][0] ? e.results[i][0].transcript : ""; if (e.results[i].isFinal) fin += t; else now += t; }
            c.said = fin; c.heard = (fin + " " + now).trim();
            say(c, c.heard);
            if (c.auto) pause(c);
        };
        rec.onerror = function (e) {
            c.err = (e && e.error) || "error";
            // the browser's speech service can't be reached or used here: the button goes (no button that does nothing)
            if (c.err === "network" || c.err === "service-not-allowed" || c.err === "language-not-supported") broken = true;
        };
        rec.onend = function () { if (cur === c) finish(c.heard || c.said, c.heard ? "" : c.err || "nothing"); };
        try { rec.start(); } catch (e) { cur = null; return false; }
        // never more than 15 s (a button held down by a cat)
        c.timer = setTimeout(function () { if (cur === c) stop(); }, 15000);
        if (c.auto) pause(c);
        return true;
    }
    // a short press: the words end at the first pause (1.4 s without a new word; 6 s for the first one)
    function pause(c) {
        clearTimeout(c.quiet);
        c.quiet = setTimeout(function () { if (cur === c) stop(); }, c.heard ? 1400 : 6000);
    }
    function androidListen(o) {
        var B = bridge();
        cur = { o: o, timer: null, quiet: null };
        var ok = false;
        try { ok = !!B.voiceSearch(speechLang(), T("Say what you are looking for")); } catch (e) {}
        if (!ok) { cur = null; androidOk = false; return false; }
        return true;
    }
    // the Android app's answer (js/android.js "voice"): { text, ok }; ok false: its window closed with Back (nothing said)
    function fromAndroid(a) {
        if (!cur) return;
        var t = a && a.text ? String(a.text) : "";
        finish(t, t ? "" : a && a.error ? a.error : a && a.ok === false ? "cancel" : "nothing");
    }

    /* Listen: o = { hold: true when the button is held (let go: release()), onWords(words so far), onEnd(words, why) }.
       why: "" (words), "nothing", "not-allowed", or the browser's error. false: nothing could listen. */
    function listen(o) {
        if (cur) finish("", "again");
        var k = kind();
        if (k === "web") return webListen(o);
        if (k === "android") return androidListen(o);
        return false;
    }
    // the button let go: a held listening ends now with what was heard (a short press goes on to the first pause)
    function release(short) {
        var c = cur;
        if (!c || !c.rec) return;
        if (short) { c.auto = true; pause(c); return; }
        stop();
    }
    function stop() {
        var c = cur;
        if (!c || !c.rec) return;
        try { c.rec.stop(); } catch (e) { finish(c.heard || c.said, "error"); }
        // a browser that never says it ended: what was heard, a moment later
        setTimeout(function () { if (cur === c) finish(c.heard || c.said, c.heard ? "" : c.err || "nothing"); }, 1500);
    }
    function cancel() {
        var c = cur;
        if (!c) return;
        cur = null;
        clearTimeout(c.timer); clearTimeout(c.quiet);
        if (c.rec) { try { c.rec.abort(); } catch (e) {} }
    }

    TV.mic = { kind: kind, listen: listen, release: release, cancel: cancel, busy: function () { return !!cur; }, fromAndroid: fromAndroid };
})(window);

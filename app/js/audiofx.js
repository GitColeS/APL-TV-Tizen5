/* ============================================================
   APL TV: the sound's own settings in the player (2.5): Channel Volume and Night Mode.
   - Channel Volume (a channel's menu in the player): -12 dB to +6 dB, kept for that channel by its name's key (the one the
     "names" map of js/data.js keeps, so it survives a change of provider) and synced with your account like the favorites. It
     is applied before the channel's sound starts, and a press brings it back to 0 dB.
   - Night Mode (the player's Audio menu), kept for this screen: Off, Night Mode (loud effects softer, quiet voices kept) and
     Clearer Voices (the voice band lifted a little, a gentle compressor).
   Where each player can do it, by what it truly has:
     - the page's own <video> on a computer or the web (js/player.js, hls.js, mpegts.js): Web Audio. A video from another
       address that sends no CORS headers would go silent in a MediaElementSource, so the element is only connected when its
       sound is the page's own (MSE: a blob address, or the same address as the page), and never before something is wanted.
     - Android's player (Player.java, AudioProcessor): for PCM sound only; Dolby and DTS sent through as they are stay as they are.
     - Samsung's AVPlay and LG's player have no hook on the sound (and the TV's own volume is never touched): nothing is shown.
     - iPhone and iPad (AVPlayer, ios/Sources/Player.swift): Channel Volume only, and only its lower steps (-12 dB to 0 dB): AVPlayer's
       level goes from 0 to 1 and nothing above. It is sent as APLAndroid.audioFxLevel and multiplied with the player's own level
       (js/player.js setMuted and setLevel: APLAndroid.volume), so the two never undo each other. Night Mode is not shown there
       (AVPlayer has no hook on the sound); a +dB kept for a channel on another screen plays at 0 dB here.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t;
    var LEVELS = [-12, -10, -8, -6, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6];
    var MODES = ["off", "night", "voice"];
    /* what each mode does (the same numbers go to Android's processor, Player.java FxProcessor):
       the compressor (threshold dB, knee dB, ratio, attack s, release s), mk: the level put back after it (Chrome lifts what a compressor lowers; this keeps the voice where it was), the voice band (peaking at 2.4 kHz, dB, Q) and the low shelf below 150 Hz (dB) */
    var PRESETS = {
        night: { th: -36, knee: 12, ratio: 2.5, at: 0.006, rel: 0.3, vg: 2, vq: 0.9, lo: -2, mk: -7 },
        voice: { th: -32, knee: 12, ratio: 1.6, at: 0.01, rel: 0.25, vg: 5, vq: 0.8, lo: -3, mk: -6 }
    };
    var A = global.APLAndroid;
    var ctx = null, chain = null, curEl = null, cur = { key: "", db: 0 };

    function engine() {
        if (TV.ANDROID && TV.IOS) return A && typeof A.audioFxLevel === "function" ? "ios" : "";
        if (TV.ANDROID) return A && typeof A.audioFx === "function" ? "android" : "";
        if (TV.MSE_PLAYER && (global.AudioContext || global.webkitAudioContext)) {
            // Safari on an iPhone or an iPad plays HLS itself, and a Web Audio node gives it silence there
            try { if (/iP(hone|ad|od)/.test(global.navigator.userAgent) || (global.navigator.platform === "MacIntel" && global.navigator.maxTouchPoints > 1)) return ""; } catch (e) {}
            return "web";
        }
        return "";
    }
    function can() { return !!engine(); }
    /* Android: Dolby and DTS passed through to the TV keep their sound as it is: the rows are not shown then */
    function canNow() {
        var e = engine();
        if (e === "android") { try { return typeof A.audioFxPcm !== "function" || !!A.audioFxPcm(); } catch (x) { return false; } }
        if (e === "web") return !curEl || curEl._fxSafe !== false || !!(global.APLSound && global.APLSound.on());      // (3.0) or the app's own Dolby sound (desktop/sound/)
        return e === "ios";
    }
    // iPhone and iPad: the lower steps only; what the sound really does for a kept value
    function eff(d) { return engine() === "ios" ? Math.min(0, d) : d; }
    function nightMode() { var m = TV.pref("nightMode"); return MODES.indexOf(m) >= 0 ? m : "off"; }
    function db2lin(d) { return Math.pow(10, d / 20); }
    // a left-to-right mark in front: in Arabic the sign must stay before the number
    function dbText(d) { return "\u200e" + (d === 0 ? "0 dB" : (d > 0 ? "+" : "\u2212") + Math.abs(d) + " dB"); }

    /* ---------- the kept volumes ---------- */
    function keyOf(c) { return c ? (c.key ? "k:" + c.key : String(c.id)) : ""; }
    function vols() { var m = TV.load("chanVol", {}); return m && typeof m === "object" ? m : {}; }
    function volOf(c) {
        if (!c) return 0;
        var m = vols(), v = m[keyOf(c)];
        if (v === undefined && c.key) v = m[String(c.id)];
        v = +v;
        return v >= -12 && v <= 6 ? Math.round(v) : 0;
    }
    function saveVol(c, db) {
        var m = vols(), k = keyOf(c);
        if (db === 0) delete m[k]; else m[k] = db;
        if (c.key) delete m[String(c.id)];
        TV.save("chanVol", m);
    }

    /* ---------- the graph (Web Audio): input -> low shelf -> voice band -> compressor -> gain -> limiter -> output ----------
       Built on any context (an OfflineAudioContext in the tests); `set` takes { db, mode } and rewires: with nothing wanted,
       the sound goes through the gain alone. */
    function makeChain(c, input, output) {
        var lo = c.createBiquadFilter(), vo = c.createBiquadFilter(), cp = c.createDynamicsCompressor(), g = c.createGain(), lim = c.createDynamicsCompressor();
        lo.type = "lowshelf"; lo.frequency.value = 150;
        vo.type = "peaking"; vo.frequency.value = 2400;
        lim.threshold.value = 0; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.06;
        var o = { input: input, output: output, nodes: [lo, vo, cp, g, lim], mode: "", db: 0, wired: "" };
        o.set = function (s, ramp) {
            var m = s.mode || "off", p = PRESETS[m], now = c.currentTime, lin = db2lin((s.db || 0) + (p ? p.mk : 0)), shape = (p ? "fx" : "plain") + (s.db > 0 ? "+" : "");
            if (p) {
                cp.threshold.value = p.th; cp.knee.value = p.knee; cp.ratio.value = p.ratio; cp.attack.value = p.at; cp.release.value = p.rel;
                vo.gain.value = p.vg; vo.Q.value = p.vq; lo.gain.value = p.lo;
            }
            if (ramp && g.gain.setTargetAtTime) g.gain.setTargetAtTime(lin, now, 0.03); else g.gain.setValueAtTime(lin, now);
            if (o.wired !== shape) {
                [input, lo, vo, cp, g, lim].forEach(function (n) { try { n.disconnect(); } catch (e) {} });
                var list = [input].concat(p ? [lo, vo, cp] : [], [g]);
                if (s.db > 0 || p) list.push(lim);           // a boost or a compressor: a limiter at the end, so a peak never clips
                list.push(output);
                for (var i = 0; i < list.length - 1; i++) list[i].connect(list[i + 1]);
                o.wired = shape;
            }
            o.mode = m; o.db = s.db || 0;
        };
        return o;
    }

    /* ---------- the page's <video> (computers and the web) ---------- */
    function sameOrigin(url) {
        try {
            var a = global.document.createElement("a"); a.href = url;
            return a.protocol === global.location.protocol && a.host === global.location.host;
        } catch (e) { return false; }
    }
    /* What the element plays is the page's own sound when hls.js or mpegts.js feed it (a blob address), or when the file is at
       the page's own address. A file from another address could be silenced by the connection: then it is never connected. */
    function sourceSafe(url, way) { return way !== "file" || sameOrigin(url); }
    function wanted() { return cur.db !== 0 || nightMode() !== "off"; }
    function webApply(ramp) {
        var el = curEl;
        if (!el) return;
        if (!chain && !wanted()) return;                           // nothing wanted: the element is not touched at all
        if (!chain || chain.el !== el) {
            if (el._fxSafe === false) return;                      // its sound could go silent: not connected, so never lost
            if (el._fx && chain && chain.el !== el) chain = null;
            try {
                if (!ctx) ctx = new (global.AudioContext || global.webkitAudioContext)();
                if (ctx.state === "suspended" && ctx.resume) ctx.resume();
                if (!el._fx) el._fx = ctx.createMediaElementSource(el);
                chain = makeChain(ctx, el._fx, ctx.destination);
                chain.el = el;
                chain.set({ db: 0, mode: "off" });
                TV.log("sound settings: the video's sound goes through Web Audio");
            } catch (e) { TV.log("sound settings: " + e.message); chain = null; return; }
        }
        if (ctx && ctx.state === "suspended" && ctx.resume) ctx.resume();
        chain.set({ db: cur.db, mode: nightMode() }, ramp);
    }
    /* js/player.js: a source is on the element (way: "hls", "ts" or "file") */
    function source(el, url, way) {
        el._fxSafe = sourceSafe(url, way);
        curEl = el;
        if (chain && chain.el !== el) chain = null;                 // a new element (the old one went with its sound)
        webApply(false);
    }
    /* js/player.js: would this link, played in this element, be silent (a file of another address in an element already connected)? */
    function silentFor(el, url, way) { return !!el && !!el._fx && !sourceSafe(url, way); }

    /* ---------- one place for what is on now ---------- */
    var MODE_NUM = { off: 0, night: 1, voice: 2 };
    function push(ramp) {
        var e = engine();
        if (e === "web") { webApply(ramp); if (global.APLSound) global.APLSound.fx(ramp); }
        else if (e === "android") { try { A.audioFx(Math.round(cur.db * 100), MODE_NUM[nightMode()] || 0); } catch (x) {} }
        else if (e === "ios") { try { A.audioFxLevel(Math.round(eff(cur.db) * 100)); } catch (x) {} }
    }
    /* js/live.js (a channel opens) and js/player.js (anything that is not live: 0 dB): before its sound starts */
    function channel(c) {
        var k = keyOf(c), d = volOf(c);
        if (k === cur.key && d === cur.db) return;
        cur.key = k; cur.db = d;
        push(false);
    }
    function setVol(c, db) {
        saveVol(c, db);
        cur.key = keyOf(c); cur.db = db;
        push(true);
    }
    function setMode(m) {
        TV.setPref("nightMode", m);
        push(true);
    }

    /* ---------- the player's menus (js/osd.js) ---------- */
    function levels() { return LEVELS.filter(function (l) { return eff(l) === l; }); }
    function volumeMenu(c, after) {
        function rows() {
            var d = eff(volOf(c)), out = [];
            // always there (dimmed at 0 dB), so the rows below keep their places when the volume changes
            out.push({ label: T("Back to 0 dB"), icon: "restart", off: d === 0, keep: true, run: function () { if (d === 0) return; setVol(c, 0); TV.toast(T("{name}: back to 0 dB", { name: c.name })); if (after) after(); } });
            levels().forEach(function (l) {
                out.push({ label: dbText(l), sub: l === 0 ? T("As the channel sends it") : "", check: l === d, focus: l === d, keep: true, run: function () { setVol(c, l); if (after) after(); } });
            });
            return out;
        }
        TV.menu(T("Channel Volume") + "  \u00b7  " + c.name, rows);
    }
    /* the row of the player's menu: the mark when it is not 0 dB */
    function volumeItem(c, after) {
        var d = eff(volOf(c));
        return { label: T("Channel Volume"), sub: d !== 0 ? dbText(d) : "", icon: "speaker", run: function () { volumeMenu(c, after); } };
    }
    function volumeShown() { return can() && canNow(); }
    // Night Mode needs a hook on the sound that AVPlayer does not give: not on iPhone and iPad
    function nightShown() { return volumeShown() && engine() !== "ios"; }
    function nightRows(refresh) {
        var m = nightMode(), names = { off: T("Off"), night: T("Night Mode"), voice: T("Clearer Voices") }, subs = { off: "", night: T("Loud effects softer, voices kept"), voice: T("Voices easier to follow") };
        var out = [{ head: T("Sound Mode") }];
        MODES.forEach(function (k) {
            out.push({ label: names[k], sub: subs[k], check: m === k, keep: true, run: function () { setMode(k); if (refresh) refresh(); } });
        });
        return out;
    }

    TV.audiofx = { can: can, canNow: canNow, nightMode: nightMode, nightRows: nightRows, volOf: volOf, volumeItem: volumeItem, volumeMenu: volumeMenu, volumeShown: volumeShown, nightShown: nightShown,
                   channel: channel, source: source, silentFor: silentFor, dbText: dbText, levels: levels, db: function () { return cur.db; }, makeChain: makeChain, PRESETS: PRESETS, MODES: MODES, wired: function () { return !!chain; } };
    // the setting read again after an account sync or a profile change
    if (TV.onPref) TV.onPref(function (k) { if (k === "nightMode") push(false); });
})(window);

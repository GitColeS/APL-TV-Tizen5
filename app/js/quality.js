/* ============================================================
   quality.js (2.5): what REALLY plays now, under the title in the player's bar (the most asked for on Reddit and in
   NuvioTV's issue 4141): the picture (4K, 1080p, 720p...), its HDR (Dolby Vision, HDR10+, HDR10, HLG; nothing for
   SDR), the sound (Dolby Atmos, Dolby Digital Plus, DTS, 5.1, Stereo), the language of the sound track that plays
   and the bitrate when it is known. Movies, series and live channels.
   It reads what Stream Info reads (TV.player.stats, the audio tracks): never asks more often than every 3 s, and
   only while the bar is shown. The name of a file or a channel is never believed against the player: it is used only
   for what a player cannot say at all (the HDR of a Samsung or a browser), and an Atmos sound only when the
   codec heard can carry it. Nothing known, nothing shown: the row keeps its height, so the bar never jumps.
   Setting: Playback > Quality Beside the Title (qualityMarks, on).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t;
    var EVERY = 3000, RETRY = 1500;
    var mounted = null;            // { el, ctx: function, key, at, marks, shownKey }

    function on() { return TV.pref("qualityMarks") !== false; }

    /* ---------- what the player says ---------- */
    function resOf(w, h) {
        w = +w || 0; h = +h || 0;
        if (!w && !h) return "";
        if (w >= 3400 || h >= 2000) return "4K";
        if (w >= 1800 || h >= 1000) return "1080p";
        if (w >= 1200 || h >= 700) return "720p";
        if (h >= 540) return "576p";
        return "480p";
    }
    function hdrOf(text) {
        var x = String(text || "");
        if (!x || /^none$/i.test(x)) return "";
        if (/dolby|vision|dovi|dv/i.test(x)) return "Dolby Vision";
        if (/hdr10\+|hdr10plus/i.test(x)) return "HDR10+";
        if (/hlg/i.test(x)) return "HLG";
        if (/hdr|pq|st2084/i.test(x)) return "HDR10";
        return "";
    }
    // the sound's family from a codec's name or mime ("audio/eac3", "EC-3", "ec-3.JOC", "A_DTS")
    function soundOf(c) {
        var x = String(c || "").toLowerCase().replace(/^audio\//, "").replace(/^(x-|vnd\.)/, "");
        if (!x) return "";
        if (/true-?hd|mlp/.test(x)) return "Dolby TrueHD";
        if (/e-?ac-?3|ec-?3|dolby digital plus|dd\+/.test(x)) return "Dolby Digital Plus";
        if (/ac-?3|dolby digital/.test(x)) return "Dolby Digital";
        if (/dts[-.: ]?(hd|ma|x)/.test(x)) return "DTS-HD";
        if (/dts/.test(x)) return "DTS";
        return "";
    }
    function chOf(n) {
        n = +n || 0;
        return n >= 8 ? "7.1" : n >= 6 ? "5.1" : n === 2 ? T("Stereo") : n === 1 ? "Mono" : "";
    }
    function mbps(b) { b = +b || 0; return b >= 1e6 ? (b / 1e6).toFixed(b >= 1e7 ? 0 : 1) + " Mb/s" : b >= 1e5 ? Math.round(b / 1000) + " kb/s" : ""; }

    // the track that plays now (the only one when there is one)
    function playingTrack() {
        var tr = [], ci = -1, cur = null;
        try { tr = TV.player.tracks().filter(function (t) { return t.type === "AUDIO"; }); ci = TV.player.currentTrack("AUDIO"); } catch (e) {}
        tr.forEach(function (t) { if (t.index === ci) cur = t; });
        return cur || (tr.length === 1 ? tr[0] : null);
    }
    /* Whether the player itself says this picture is not HDR (Android's ExoPlayer and LG tell: stats.sdr). Samsung's
       AVPlay and a browser say nothing about HDR: there the name may speak, for HDR10+ and HDR (never Dolby Vision on
       a Samsung: its screens don't show it) */
    function hdrMark(s, name) {
        var h = hdrOf(s.hdr);
        if (h) return h;
        if (s.sdr === true) return "";
        if (TV.ANDROID || TV.WEBOS) return "";               // these players tell: nothing said is SDR
        var n = String(name || "");
        if (/\b(dolby[ ._-]?vision|dovi)\b|(^|[ ._\-\[(])dv([ ._\-\])]|$)/i.test(n)) return TV.TIZEN ? "" : "Dolby Vision";
        if (/\bhdr10(\+|plus)/i.test(n)) return "HDR10+";
        if (/\bhdr(10)?\b/i.test(n)) return "HDR10";
        return "";
    }
    /* The marks, in the order they are read and dropped when the row is short of room (the last goes first):
       [{ t, p }] p = priority (1 stays longest) */
    function marksOf(c) {
        var s = {}, out = [];
        try { s = TV.player.stats() || {}; } catch (e) {}
        var name = (c && c.name) || "", tk = playingTrack() || {};
        var res = resOf(s.w, s.h);
        if (res) out.push({ t: res, p: 1 });
        var hdr = res ? hdrMark(s, name) : "";               // the picture is known first
        if (hdr) out.push({ t: hdr, p: 2 });
        var codecText = (tk.codec || "") + " " + (s.acodec || ""), fam = soundOf(tk.codec) || soundOf(s.acodec);
        var atmos = (fam === "Dolby Digital Plus" || fam === "Dolby TrueHD") && (/atmos|joc/i.test(codecText + " " + (tk.name || "")) || /\batmos\b/i.test(name));
        var chn = chOf(tk.channels || s.channels);
        if (atmos) out.push({ t: "Dolby Atmos", p: 3 });
        else {
            if (fam) out.push({ t: fam, p: 3 });
            if (chn) out.push({ t: chn, p: 4 });
        }
        var lang = c && c.lang && tk.lang ? c.lang(tk.lang) : "";
        if (lang) out.push({ t: lang, p: 5 });
        var br = mbps(s.vbitrate);
        if (br) out.push({ t: br, p: 6 });
        return out;
    }

    /* ---------- the row ---------- */
    function esc(s) { return TV.esc(s); }
    function render(m, force) {
        // nothing to write yet: not measured (at Play, the page was laid out once more for an empty row)
        var el = m.el, key = m.marks.length ? m.marks.map(function (x) { return x.t; }).join("|") + "@" + el.clientWidth : "";
        if (!force && key === m.shownKey) return;
        m.shownKey = key;
        el.innerHTML = m.marks.map(function (x, i) { return "<span data-i='" + i + "'>" + esc(x.t) + "</span>"; }).join("");
        var kids = [].slice.call(el.children), guard = 8;
        while (kids.length > 1 && el.scrollWidth > el.clientWidth + 1 && guard--) {
            var worst = 0;
            kids.forEach(function (k, i) { if (m.marks[+k.getAttribute("data-i")].p >= m.marks[+kids[worst].getAttribute("data-i")].p) worst = i; });
            el.removeChild(kids[worst]); kids.splice(worst, 1);
        }
        el.classList.toggle("is-on", !!kids.length);
    }
    function read(m, forced) {
        var c = m.ctx();
        if (!c) return;
        if (c.id !== m.id) { m.id = c.id; m.marks = []; m.at = 0; }                  // another title or channel: nothing of the one before
        var playing = false;
        try { playing = TV.player.state() === "PLAYING" || TV.player.state() === "PAUSED"; } catch (e) {}
        if (!playing) { if (m.marks.length) { m.marks = []; render(m, true); } return; }
        if (!forced && Date.now() - m.at < (m.marks.length ? EVERY : RETRY)) return;
        m.at = Date.now();
        m.marks = marksOf(c);
        if (c.chId && m.marks.length) { try { remember(c.chId, TV.player.stats() || {}); } catch (e) {} }
        render(m);
    }

    /* The bar draws its row (a new one when the bar is built again) and says what is playing; the marks are shown at
       once from what was read, and read again every 3 s while the bar is shown */
    function mount(el, ctx) {
        if (!el || !on()) { if (mounted && mounted.el === el) mounted = null; return; }
        var old = mounted;
        mounted = { el: el, ctx: ctx, id: old ? old.id : undefined, at: old ? old.at : 0, marks: old ? old.marks : [], shownKey: "" };
        render(mounted, true);
        read(mounted, false);
    }
    function poll() { if (mounted && on() && mounted.el.parentNode) read(mounted, false); }
    function refresh() { if (mounted && on()) read(mounted, true); }
    function unmount() { mounted = null; }

    /* ---------- what was measured on a channel (Where to Watch of a match orders its channels by it) ----------
       When a live channel has played with the bar shown, its picture (height, frame rate) is kept, at most once a minute
       a channel and 300 channels. It speaks louder than the channel's name: "FHD" in a name that plays 720p is a 720p. */
    var KEY = "qualityKnown", mem = null;
    function memory() { return mem || (mem = TV.load(KEY, {}) || {}); }
    var TIERS = { "4K": 4, FHD: 3, HD: 2, SD: 1 }, LABELS = { 4: "4K", 3: "1080p", 2: "HD", 1: "SD" }, OF_RES = { "4K": 4, "1080p": 3, "720p": 2 };
    function remember(id, s) {
        var t = OF_RES[resOf(s.w, s.h)] || (+s.h ? 1 : 0);
        if (!id || !t) return;
        var m = memory(), o = m[id], now = Date.now(), f = +s.fps >= 58 ? 60 : +s.fps >= 49 ? 50 : 0;
        if (o && o.t === t && o.f === f && now - o.at < 6 * 3600000) return;
        m[id] = { t: t, f: f, at: now };
        var ids = Object.keys(m);
        if (ids.length > 300) ids.sort(function (a, b) { return m[a].at - m[b].at; }).slice(0, ids.length - 300).forEach(function (k) { delete m[k]; });
        TV.save(KEY, m);
    }
    /* A channel's picture: its tier (4 = 4K, 3 = 1080p, 2 = HD, 1 = SD, 0 = unknown), whether it is 50 or 60 frames a
       second (hfr: that number, else 0), the mark to show, and whether it was measured (else the name's and the category's word: nameQ) */
    function chanInfo(ch, nameQ) {
        var k = ch && memory()[ch.id], txt = ch ? (ch.name || "") + " " + (ch.raw || "") : "";
        if (k && Date.now() - k.at < 30 * 86400000) return { tier: k.t, hfr: +k.f > 1 ? +k.f : 0, label: k.t === 2 ? "720p" : LABELS[k.t], measured: true };
        var q = TIERS[nameQ] || 0, hz = /\b(50|60) ?fps\b/i.exec(txt);
        return { tier: q, hfr: hz ? +hz[1] : 0, label: LABELS[q] || "", measured: false };
    }

    /* ---------- Stream Info: why a title written as HDR or Dolby Vision plays without it, when it is certain ---------- */
    function why(name) {
        var s = {};
        try { s = TV.player.stats() || {}; } catch (e) {}
        var n = String(name || ""), dv = /\b(dolby[ ._-]?vision|dovi)\b|(^|[ ._\-\[(])dv([ ._\-\])]|$)/i.test(n), hdr = dv || /\bhdr(10)?(\+|plus)?\b/i.test(n);
        if (!hdr || hdrOf(s.hdr) === "Dolby Vision" || (!dv && hdrOf(s.hdr))) return "";
        if (s.sdr === true) return T("The title says HDR, but this file is in SDR.");
        if (dv && TV.TIZEN) return T("Samsung screens don't show Dolby Vision.");
        return "";
    }

    TV.quality = { chanInfo: chanInfo, on: on, mount: mount, poll: poll, refresh: refresh, unmount: unmount, marksOf: marksOf, why: why };
})(window);

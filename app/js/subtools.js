/* ============================================================
   subtools.js: (2.6) subtitles, tidied and set in time.

   neat: only what is said. The [door slams], the (tense music), the name
   before a line and the lines that are only notes go; a song's words stay.
   Settings > Playback > Subtitles Without [Sounds] (off by default), for
   the subtitles APL TV draws.

   In time by themselves (Supporter): the subtitles found on OpenSubtitles
   or sent by a phone were often made for another copy, and come too early
   or too late. The video has other lines whose times are right: the
   subtitles made for this very file in any language, those inside the
   file, or a track of the video read without being shown. When a line is
   said, a line starts in every language: the starts are laid over one
   another, and the shift (and the speed) that brings the most of them
   together is the right one. Nothing is changed unless it is clear.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV || (global.TV = {}), T = TV.t || function (s) { return s; };

    /* ---------- only what is said ---------- */
    var NAME = /^((?:<i>|<b>|<u>)*(?:[-\u2010-\u2015]\s*)?)(?:[A-Z\u00C0-\u00DE][A-Z\u00C0-\u00DE0-9 .'\u2019&#;-]{1,28}):(?=\s|$)\s*/;
    function neat(h) {
        if (!h) return h;
        var t = String(h).replace(/\[[^\]]{1,160}\]|\([^()]{1,160}\)|\uFF08[^\uFF09]{1,80}\uFF09|\u3010[^\u3011]{1,80}\u3011|\uFF3B[^\uFF3D]{1,80}\uFF3D/g, " ");
        return t.split(/<br>/i).map(function (l) {
            return l.replace(NAME, "$1").replace(/\s{2,}/g, " ").trim();
        }).filter(function (l) {
            // left with a dash, a note, a tag: nothing is said
            return /[^\s\-\u2010-\u2015.,:;!?\u2026\u266A\u266B#*~"'\u201C\u201D]/.test(l.replace(/<[^>]*>/g, "").replace(/&[a-z]+;|&#\d+;/gi, "x"));
        }).join("<br>");
    }

    /* ---------- one list of lines laid over another ----------
       cues: [{ s, e }] in ms, in order; ref: the times in ms at which a line really starts. The answer: { d, k, score }
       (a line at s belongs at s * k + d), or null when nothing is clear. */
    var STEP = 100, NEAR = 330;
    function closest(l, x) { var a = 0, b = l.length - 1, m; while (a < b) { m = (a + b) >> 1; if (l[m] < x) a = m + 1; else b = m; } return a && Math.abs(l[a - 1] - x) < Math.abs(l[a] - x) ? l[a - 1] : l[a]; }
    function rate(starts, ref, d) {
        var n = 0, hit = 0, i, lo = starts[0] + d - 4000, hi = starts[starts.length - 1] + d + 4000, back = 0, from = ref[0] - 2000, to = ref[ref.length - 1] + 2000;
        for (i = 0; i < ref.length; i++) if (ref[i] >= lo && ref[i] <= hi) { n++; if (Math.abs(closest(starts, ref[i] - d) + d - ref[i]) <= NEAR) hit++; }
        // two translations are not cut the same: counted on the one that has fewer lines there
        for (i = 0; i < starts.length; i++) if (starts[i] + d >= from && starts[i] + d <= to) back++;
        return { n: n, hit: hit, of: Math.max(1, Math.min(n, back)) };
    }
    function peak(starts, ref, wide) {
        var bins = Math.round(2 * wide / STEP) + 1, h = new Float32Array(bins), i, j, first = 0, x, best = -1, top = -1, sum;
        for (i = 0; i < ref.length; i++) {
            while (first < starts.length && starts[first] < ref[i] - wide) first++;
            for (j = first; j < starts.length && starts[j] <= ref[i] + wide; j++) { x = Math.round((ref[i] - starts[j] + wide) / STEP); if (x >= 0 && x < bins) h[x]++; }
        }
        function at(k) { return k < 0 || k >= bins ? 0 : h[k]; }
        function lump(k) { return at(k - 2) * 0.5 + at(k - 1) + at(k) + at(k + 1) + at(k + 2) * 0.5; }
        for (i = 0; i < bins; i++) { sum = lump(i); if (sum > best) { best = sum; top = i; } }
        var second = -1, two = 0;
        for (i = 0; i < bins; i++) if (Math.abs(i - top) > 12) { sum = lump(i); if (sum > second) { second = sum; two = i; } }
        return { d: top * STEP - wide, other: two * STEP - wide };
    }
    function middle(l) { l = l.slice().sort(function (a, b) { return a - b; }); return l.length ? l[l.length >> 1] : 0; }
    var F = 24000 / 1001, SPEEDS = [1, 25 / F, F / 25, 25 / 24, 24 / 25, 24 / F, F / 24];
    function align(cues, ref, wide) {
        wide = wide || 90000;
        ref = ref.slice().sort(function (a, b) { return a - b; });
        if (cues.length < 8 || ref.length < 10) return null;
        var long = ref[ref.length - 1] - ref[0] > 900000, best = null;
        (long ? SPEEDS : [1]).forEach(function (k) {
            var st = cues.map(function (c) { return c.s * k; }), p = peak(st, ref, wide), gaps = [], i, g;
            for (i = 0; i < ref.length; i++) { g = ref[i] - closest(st, ref[i] - p.d); if (Math.abs(g - p.d) <= 450) gaps.push(g); }
            var d = middle(gaps), r = rate(st, ref, d), o = rate(st, ref, p.other), score = r.hit / r.of;
            // the speed as it is unless another one is plainly better
            if (!best || score > best.score * (best.k === 1 ? 1.12 : 1)) best = { d: Math.round(d), k: k, score: score, hit: r.hit, next: o.hit / o.of };
        });
        if (!best || best.hit < 9 || best.score < 0.5 || best.score < best.next * 1.5) return null;
        return best;
    }

    /* ---------- the lines whose times are right, and the subtitles set on them ---------- */
    var job = null;
    function words(d) { var s = d / 1000; return (s > 0 ? "+" : "\u2212") + Math.abs(s).toLocaleString(TV.locale || "en", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " s"; }
    function stop() { if (!job) return; var j = job; job = null; clearTimeout(j.t); if (j.quiet) TV.osd.text.silent(-1); }
    function live(j) { var l = TV.osd.film.lines(); return job === j && TV.osd.film.now() === j.vod && !!l && l.id === j.id; }
    function done(j, r, from) {
        if (!live(j)) { if (job === j) stop(); return; }
        stop();
        if (!r) { TV.log("subtitles in time: nothing clear" + (from ? " (" + from + ")" : "")); if (j.asked) TV.toast(T("No clear match. Sync to a Line, just below, sets them in one press.")); return; }
        TV.log("subtitles in time: " + r.d + " ms, x" + r.k.toFixed(4) + ", " + Math.round(r.score * 100) + " % (" + from + ")");
        if (Math.abs(r.d) < 180 && r.k === 1) { if (j.asked) TV.toast(T("These subtitles are already in time.")); return; }
        TV.osd.film.move(j.id, r.d, r.k);
        TV.toast(T("Subtitles set in time with the video ({d})", { d: words(r.d) }));
    }
    function begins(cues) { return cues.map(function (c) { return c.s; }); }
    // asked: from the menu (it says what it did, and the delay you set by hand gives way)
    function begin(asked) {
        stop();
        var l = TV.osd.film.lines(), X = TV.osd.text;
        if (!l || l.part || !l.cues.length) return;
        var j = job = { vod: TV.osd.film.now(), id: l.id, asked: !!asked, ref: [], tried: 0, t: 0 };
        // OpenSubtitles' list not asked for yet (subtitles that came back by themselves): asked, ten seconds at most
        if (X.found().state === "idle") X.find();
        (function wait(n) {
            if (!live(j)) { if (job === j) stop(); return; }
            if (X.found().state === "loading" && n < 20) { j.t = setTimeout(function () { wait(n + 1); }, 500); return; }
            compare(j, l);
        })(0);
    }
    function compare(j, l) {
        var X = TV.osd.text, exact = (X.found().list || []).filter(function (o) { return o.exact; });
        if (exact.some(function (o) { return o.id === l.id; })) { done(j, { d: 0, k: 1, score: 1 }, "made for this file"); return; }
        if (exact.length) {
            var o = exact.filter(function (x) { return x.lang === "en"; })[0] || exact[0];
            X.read(o).then(function (c) { if (!live(j)) return; var r = align(l.cues, begins(c)); if (r) done(j, r, "OpenSubtitles " + o.lang); else inside(j, l); }, function () { if (live(j)) inside(j, l); });
        } else inside(j, l);
    }
    // the file's own lines, read by APL TV's helper: more of them come as the file does
    function inside(j, l) {
        var X = TV.osd.text, f = X.file()[0], n = 0;
        if (!f) { listen(j, l); return; }
        (function ask() {
            X.fileRead(f.num).then(function (r) {
                if (!live(j)) return;
                var a = align(l.cues, begins(r.cues));
                if (a) done(j, a, "the file's " + f.lang);
                else if (r.done || ++n > 40) listen(j, l);
                else j.t = setTimeout(ask, 4000);
            }, function () { if (live(j)) listen(j, l); });
        })();
    }
    // a track of the video, read without being shown: its lines are noted as they come (js/osd.js onSubtitle)
    function listen(j, l) {
        var own = TV.osd.text.own(), full = own.filter(function (t) { return !/forc|sign|song/i.test(t.label + " " + (t.sub || "")); }), t = full[0] || own[0];
        if (!t || TV.osd.text.shownOwn() >= 0 || (TV.learn && TV.learn.on())) { done(j, null, t ? "in use" : "no other lines"); return; }
        j.quiet = true; j.lines = l.cues;
        TV.osd.text.silent(t.index);
        TV.log("subtitles in time: listening to the video's " + (t.lang || "?") + " lines");
        if (j.asked) TV.toast(T("Listening to the video's own lines: a minute or two."));
        j.t = setTimeout(function () { if (live(j)) done(j, null, j.ref.length + " lines heard"); }, 8 * 60000);
    }
    function heard(s, now) {
        var j = job;
        if (!j || !j.quiet || !s || !s.text) return;
        if (!live(j)) { stop(); return; }
        var last = j.ref[j.ref.length - 1];
        if (last !== undefined && Math.abs(now - last) < 250) return;
        j.ref.push(now);
        if (j.ref.length < 12 || j.ref.length % 3) return;
        var r = align(j.lines, j.ref);
        // twice the same answer: sure
        if (r && j.was && Math.abs(j.was.d - r.d) < 250) done(j, r, j.ref.length + " lines heard"); else j.was = r;
    }

    TV.subtools = { neat: neat, align: align, begin: begin, stop: stop, heard: heard, busy: function () { return !!job; },
                    // by itself, when subtitles made for another copy come (js/osd.js useCues)
                    auto: function () { if (TV.supporter && TV.supporter() && TV.pref("subSync") !== false) begin(false); } };
    if (typeof module !== "undefined" && module.exports) module.exports = TV.subtools;
})(typeof window !== "undefined" ? window : global);

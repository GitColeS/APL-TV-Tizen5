/* ============================================================
   findline.js (2.6): Find the Scene (Supporter).

   While a movie or an episode plays, two or three words of a line, typed
   or said: the lines that match, their minute, the words marked. OK jumps
   there, a little before. Nothing typed: the whole text, at the minute it
   is now (where did I fall asleep?).

   The lines come from what the screen has, the surest first:
   - the subtitles the player keeps whole (found ones, js/osd.js);
   - your Jellyfin, Emby or Plex server's text subtitles, whole;
   - the text tracks inside the file, on the home network (js/filetext.js);
   - else, or when none of these is in your language, OpenSubtitles, asked
     quietly: yours are not turned on nor off;
   - and always, the lines already shown since the start.
   Subtitles made of pictures (PGS, VobSub) hold no text: it says so.

   All of it on the screen: no word typed and no line leaves it.

   Fast on a 2018 TV with 2,000 lines: the text is made simple once (no
   accents, capitals nor marks, in any alphabet), as one long text for the
   exact words, and as a list of its words, each with its lines, for the
   words with a mistake in them: only those few words are compared.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc, F = TV.fileText;
    function film() { return TV.osd.film; }

    /* ---------- a text made simple ---------- */
    var MARKS = /[\u0300-\u036f\u0483-\u0487\u0591-\u05c7\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]/g;
    var SPECIAL = { "\u00df": "ss", "\u00e6": "ae", "\u0153": "oe", "\u00f8": "o", "\u0142": "l", "\u0111": "d", "\u00f0": "d", "\u00fe": "th", "\u0131": "i", "\u03c2": "\u03c3",
                    "\u0629": "\u0647", "\u0649": "\u064a", "\u0671": "\u0627", "\u0640": "", "\u06a9": "\u0643", "\u06cc": "\u064a" };
    var SPEC_RE = /[\u00df\u00e6\u0153\u00f8\u0142\u0111\u00f0\u00fe\u0131\u03c2\u0629\u0649\u0671\u0640\u06a9\u06cc]/g;
    // what is neither a letter nor a figure, in any alphabet
    var PUNCT = /[\u0000-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u00a9\u00ab-\u00b4\u00b6-\u00b9\u00bb-\u00bf\u00d7\u00f7\u02b0-\u02ff\u055a-\u055f\u0589\u05be\u05c0\u05c3\u060c\u061b\u061f\u066a-\u066d\u06d4\u0964\u0965\u2000-\u2bff\u2e00-\u2e7f\u3000-\u3004\u3008-\u3020\u3030\u30fb\ufe10-\ufe6f\uff00-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65\ufffd]+/g;
    function simple(t) {
        t = String(t || "").toLowerCase();
        if (/[^\u0000-\u007f]/.test(t)) {
            try { t = t.normalize("NFD"); } catch (e) {}
            t = t.replace(MARKS, "").replace(SPEC_RE, function (c) { return SPECIAL[c]; })
                 .replace(/[\u30a1-\u30f6]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 96); });        // katakana as hiragana
        }
        return t;
    }
    function words(t) { return simple(t).replace(PUNCT, " ").split(" ").filter(Boolean); }

    /* ---------- the lines, ready to be searched ----------
       { cues: [{ s, e, t }], all: every line's letters end to end, starts: where each line begins in it,
         heads: 1 where a word begins, voc: { word: [lines] }, list: [words] }. Made a few milliseconds at a time. */
    function makeIndex(cues, done) {
        var x = { cues: cues, all: "", starts: [], heads: [], voc: Object.create(null), list: [] }, i = 0, len = 0, bits = [];
        (function some() {
            var t0 = Date.now();
            while (i < cues.length && Date.now() - t0 < 9) {
                for (var k = 0; k < 20 && i < cues.length; k++, i++) {
                    var w = words(cues[i].t);
                    x.starts.push(len);
                    for (var j = 0; j < w.length; j++) {
                        var l = x.voc[w[j]];
                        if (!l) { l = x.voc[w[j]] = []; x.list.push(w[j]); }
                        if (l[l.length - 1] !== i) l.push(i);
                        x.heads[len] = 1; len += w[j].length; bits.push(w[j]);
                    }
                }
            }
            if (i < cues.length) { setTimeout(some, 4); return; }
            x.all = bits.join("");
            done(x);
        })();
    }
    // the line a place of the long text is in
    function lineAt(x, p) { var a = 0, b = x.starts.length - 1; while (a < b) { var m = (a + b + 1) >> 1; if (x.starts[m] <= p) a = m; else b = m - 1; } return a; }
    // how many letters apart two words are (two swapped count one), given up past max
    function apart(a, b, max) {
        var n = a.length, m = b.length, i, j, p2 = [], p = [], c, best;
        if (Math.abs(n - m) > max) return max + 1;
        for (j = 0; j <= m; j++) p[j] = j;
        for (i = 1; i <= n; i++) {
            c = [i]; best = i;
            for (j = 1; j <= m; j++) {
                var same = a.charCodeAt(i - 1) === b.charCodeAt(j - 1), v = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (same ? 0 : 1));
                if (i > 1 && j > 1 && a.charCodeAt(i - 1) === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) v = Math.min(v, p2[j - 2] + 1);
                c[j] = v; if (v < best) best = v;
            }
            if (best > max) return max + 1;
            p2 = p; p = c;
        }
        return p[m];
    }
    // how well a word typed fits a word of the film: 1 the same, less for its beginning, a mistake, two; 0 no
    function fits(q, w) {
        if (q === w) return 1;
        var n = q.length;
        if (n >= 2 && w.length > n && w.lastIndexOf(q, 0) === 0) return n >= 4 ? 0.96 : 0.9;
        if (n < 4) return 0;
        var max = n >= 8 ? 2 : 1, d = apart(q, w, max);
        return d === 1 ? 0.86 : d === 2 && max === 2 ? 0.74 : 0;
    }
    var fitMemo = {};
    function fitsOf(x, q) {
        var k = x.id + "|" + q, r = fitMemo[k];
        if (r) return r;
        r = [];
        for (var i = 0; i < x.list.length; i++) { var f = fits(q, x.list[i]); if (f) r.push([x.list[i], f]); }
        return (fitMemo[k] = r);
    }
    var ids = 0;
    /* The lines that match, best first: { i: the line, to: the last one it goes on in, score }. The words as they were
       said first (a sentence that goes on in the next line too), then the lines with the words in any order, mistakes
       in them forgiven */
    function match(x, text) {
        var qs = words(text), whole = qs.join(""), out = {}, n = x.cues.length, i, j, p;
        if (!whole || !n) return [];
        function put(a, z, score) { var o = out[a]; if (!o || o.score < score) out[a] = { i: a, to: z, score: score }; }
        // a script without spaces between its words (Chinese, Japanese, Thai): any place in the line is good
        var dense = /[\u0e00-\u0eff\u1000-\u109f\u1100-\u11ff\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff]/.test(whole);
        for (p = x.all.indexOf(whole); p >= 0; p = x.all.indexOf(whole, p + 1)) {
            var a = lineAt(x, p), z = lineAt(x, p + whole.length - 1), end = p + whole.length, head = !!x.heads[p], tail = !!x.heads[end] || end === x.all.length;
            if (z > a && x.cues[z].s - x.cues[a].e > 4000) continue;
            if (head && tail) put(a, z, 100); else if (head) put(a, z, dense ? 100 : 94); else if (dense || whole.length >= 5) put(a, z, dense ? 100 : 70);
        }
        // the small words weigh little, and alone they are not looked for one by one
        var use = qs.filter(function (w) { return w.length > 1; }).slice(0, 8);
        if (use.length && !dense) {
            var got = [], total = 0;
            use.forEach(function (q, k) {
                var g = got[k] = {}, wt = Math.min(q.length, 8);
                total += wt;
                fitsOf(x, q).forEach(function (f) { var l = x.voc[f[0]]; for (var u = 0; u < l.length; u++) if (!(g[l[u]] >= f[1])) g[l[u]] = f[1]; });
            });
            var seen = {};
            got.forEach(function (g) { for (var l in g) { seen[l] = 1; if (l > 0) seen[l - 1] = 1; } });
            for (var s in seen) {
                i = +s;
                var sum = 0, hit = 0, nxt = false, own = false, near = i + 1 < n && x.cues[i + 1].s - x.cues[i].e < 3000;
                for (j = 0; j < use.length; j++) {
                    var v1 = got[j][i] || 0, v2 = near ? (got[j][i + 1] || 0) * 0.95 : 0, v = Math.max(v1, v2);
                    if (v) { hit++; sum += v * Math.min(use[j].length, 8); if (v2 > v1) nxt = true; else own = true; }
                }
                if (!own) continue;
                var r = sum / total;
                if (use.length === 1 ? r > 0.7 : use.length === 2 ? hit === 2 && r > 0.7 : hit >= 2 && r >= 0.58) put(i, nxt ? i + 1 : i, Math.round(90 * r));
            }
        }
        var list = Object.keys(out).map(function (k) { return out[k]; }).sort(function (a2, b2) { return b2.score - a2.score || a2.i - b2.i; }), keep = [], taken = {};
        list.forEach(function (o) { if (keep.length >= 80 || taken[o.i] || (o.to > o.i && taken[o.to] && taken[o.to] >= o.score)) return; taken[o.i] = o.score; if (o.to > o.i) taken[o.to] = o.score; keep.push(o); });
        // far weaker than the best: left out ("the" and one word more, under the sentence itself)
        var top = keep.length ? keep[0].score : 0;
        return keep.filter(function (o) { return o.score >= top - 34; });
    }
    /* A line as it is shown, the words that match marked: each word of the text looked at again */
    function marked(text, q) {
        var qs = words(q), whole = qs.join("");
        if (!whole) return esc(text);
        // the letters of the text as they are written, and where the simple ones come from
        var flat = "", at = [], i, j;
        for (i = 0; i < text.length; i++) { var c = simple(text.charAt(i)).replace(PUNCT, ""); for (j = 0; j < c.length; j++) { flat += c.charAt(j); at.push(i); } }
        var on = [], p = flat.indexOf(whole);
        if (p >= 0) { for (i = at[p]; i <= at[p + whole.length - 1]; i++) on[i] = 1; }
        else text.replace(/[^\s]+/g, function (w, pos) {
            var ws = words(w), off = 0;
            // "j'ai" is two words written as one: each is marked alone
            ws.forEach(function (x) {
                if (!qs.some(function (y) { return (y.length > 1 || qs.length === 1) && fits(y, x) > 0; })) return;
                var sub = ws.length > 1 ? simple(w).indexOf(x, off) : 0, len = ws.length > 1 ? x.length : w.length;
                if (sub < 0) { sub = 0; len = w.length; }
                off = sub + x.length;
                for (var k = 0; k < len; k++) on[pos + sub + k] = 1;
            });
            return w;
        });
        var h = "", open = false;
        for (i = 0; i < text.length; i++) {
            if (!!on[i] !== open) { h += open ? "</mark>" : "<mark>"; open = !open; }
            h += esc(text.charAt(i));
        }
        return h + (open ? "</mark>" : "");
    }

    /* ---------- the lines of what plays ----------
       H: { vod, sets: [{ id, name, x (its index), delay(), sure }], state, pics, heard }. state: idle, loading, ready, none */
    var H = null, watchers = [], CONTROL = 0;
    function mine() {
        var v = film().now();
        if (!v) { H = null; return null; }
        if (!H || H.vod !== v) H = { vod: v, sets: [], state: "idle", pics: 0, heard: H && H.vod === v ? H.heard : [], heardN: 0 };
        return H;
    }
    function tell() { watchers.slice().forEach(function (f) { try { f(); } catch (e) {} }); }
    /* Each line the player shows, kept with its minute (js/osd.js onSubtitle): what was already said can be found even
       when nothing else is there */
    function heard(v, s) {
        if (!fan()) return;
        if (!H || H.vod !== v) H = { vod: v, sets: [], state: "idle", pics: 0, heard: [], heardN: 0 };
        var t = F.clean(s && s.text), at = Math.round(TV.player.position() * 1000), l = H.heard, last = l[l.length - 1];
        if (!t || (last && last.t === t && Math.abs(last.s - at) < 6000)) return;
        l.push({ s: at, e: at + (s.dur > 0 ? s.dur : 3000), t: t });
        if (l.length > 4000) l.splice(0, 500);
    }
    function plain(cues) { return cues.map(function (c) { return { s: c.s, e: c.e, t: c.t !== undefined ? c.t : F.clean(c.h) }; }).filter(function (c) { return c.t; }); }
    // rank: its language's place among yours (the first set is the whole text shown)
    function putSet(h, id, name, cues, delay, sure, done, rank) {
        makeIndex(cues, function (x) {
            if (H !== h) return;
            x.id = ++ids; fitMemo = {};
            var set = { id: id, name: name, x: x, delay: delay || function () { return 0; }, sure: sure, rank: rank || 0 }, i;
            for (i = 0; i < h.sets.length; i++) if (h.sets[i].id === id) { h.sets[i] = set; break; }
            if (i === h.sets.length) h.sets.push(set);
            h.sets.sort(function (a, b) { return a.rank - b.rank; });
            tell();
            if (done) done();
        });
    }
    // the languages worth reading, best first: your subtitles', the app's, the sound's, English
    function langs() {
        var f = film(), out = [], a = TV.player.currentTrack("AUDIO"), au = TV.player.tracks().filter(function (t) { return t.type === "AUDIO" && t.index === a; })[0];
        f.wants().map(function (w) { return w === "auto" ? TV.lang : w; }).concat([TV.lang, au ? f.norm(au.lang) : "", "en"]).forEach(function (l) { l = l && f.norm(l); if (l && l !== "off" && l !== "none" && l !== "orig" && l !== "und" && out.indexOf(l) < 0) out.push(l); });
        return out;
    }
    // of tracks { lang, forced }: the two to read (yours, then the sound's), never the "forced" ones when there are others
    function choose(list, want) {
        var f = film(), full = list.filter(function (t) { return !f.isForced(t); }), l = full.length ? full : list, out = [];
        want.forEach(function (w) { var t = l.filter(function (x) { return f.norm(x.lang) === w; })[0]; if (t && out.length < 2) out.push(t); });
        return out.length ? out : l.slice(0, 1);
    }
    /* Everything looked for, once per video. The first set of lines found is shown at once, the others join it. */
    function load() {
        var h = mine();
        if (!h) return;
        refresh(h);
        if (h.state !== "idle") return;
        h.state = "loading"; tell();
        var want = langs(), f = film(), c = f.lines();
        function alive() { return H === h && f.now() === h.vod; }
        function near() { return TV.player.position() * 1000; }
        function has(l) { return h.sets.some(function (s) { return s.id !== "heard" && s.rank === want.indexOf(l) + 1; }); }
        function rank(l) { var r = want.indexOf(f.norm(l)); return r < 0 ? 9 : r + 1; }
        function finish() { if (!alive()) return; h.state = h.sets.some(function (s) { return s.id !== "heard"; }) ? "ready" : "none"; TV.log("find the scene: " + (h.sets.map(function (s) { return s.x.cues.length + " lines (" + s.id + ")"; }).join(", ") || "no text")); tell(); }
        if (c && !c.part && c.cues.length > 2) { (function wait() { if (!alive() || h.sets.some(function (s) { return s.id !== "heard"; })) finish(); else setTimeout(wait, 40); })(); return; }
        // 1. your own server's subtitles, whole; 2. the file's own; 3. OpenSubtitles, for your language too when it is not there
        server().then(function (ok) { return ok || inFile(); }).then(function (ok) { return ok && has(want[0]) ? ok : online(); }).then(finish, function (e) { TV.log("find the scene: " + (e && e.message)); finish(); });

        function server() {
            if (!TV.media || !TV.media.textSubs || !/^media:/.test(String(h.vod.url || ""))) return Promise.resolve(false);
            return TV.media.textSubs(h.vod).then(function (r) {
                if (!alive() || !r) return false;
                h.pics = r.pics || 0;
                if (!r.subs.length) return false;
                return Promise.all(choose(r.subs, want).map(function (s) {
                    return TV.fetchText(s.url, { timeout: 30000 }).then(function (txt) {
                        var cues = plain(/^\s*\[Script Info\]/i.test(txt) ? ass(txt) : TV.subtitles.parse(txt));
                        if (!alive() || cues.length < 3) return false;
                        return new Promise(function (ok) { putSet(h, "srv:" + s.id, f.langName(s.lang), cues, null, true, function () { ok(true); }, rank(s.lang)); });
                    }).catch(function () { return false; });
                })).then(function (l) { return l.indexOf(true) >= 0; });
            }).catch(function (e) { TV.log("find the scene: the server's subtitles: " + e.message); return false; });
        }
        function inFile() {
            var url = alive() ? F.mayRead(h.vod) : "";
            if (!url) return false;
            return F.tracks(url).then(function (info) {
                h.pics = Math.max(h.pics, info.pics);
                if (!alive() || !info.subs.length) return false;
                var any = false;
                return choose(info.subs, want).reduce(function (p, tr) {
                    return p.then(function () {
                        if (!alive()) return null;
                        var id = "file:" + tr.num, name = f.langName(tr.lang);
                        // the lines near now first: searched as they come
                        return F.lines(info, tr, { near: near(), alive: alive, some: function (l, part) { h.part = part; if (l.length > 40) putSet(h, id, name, l, null, true, null, rank(tr.lang)); } }).then(function (l) {
                            if (l.length > 2) { any = true; return new Promise(function (ok) { putSet(h, id, name, l, null, true, ok, rank(tr.lang)); }); }
                        });
                    });
                }, Promise.resolve()).then(function () { h.part = 0; return any; });
            }).catch(function (e) { h.part = 0; TV.log("find the scene: not read in the file (" + e.message + ")"); return h.sets.some(function (s) { return /^file:/.test(s.id); }); });
        }
        function online() {
            if (!alive()) return false;
            f.find();
            return new Promise(function (ok) {
                var t0 = Date.now();
                (function wait() { if (!alive()) { ok([]); return; } var o = f.found(); if (o.state === "loading" && Date.now() - t0 < 25000) setTimeout(wait, 250); else ok(o.list || []); })();
            }).then(function (list) {
                var take = [];
                want.forEach(function (w) { if (has(w)) return; var l = list.filter(function (o) { return o.lang === w; }).slice(0, 3); if (l.length && take.length < 2) take.push(l); });
                if (!take.length && list.length && !h.sets.some(function (s) { return s.id !== "heard"; })) take.push(list.slice(0, 3));
                return Promise.all(take.map(one)).then(function (l) { return l.indexOf(true) >= 0; });
            });
        }
        // the first of them that can be read and is as long as this video
        function one(l) {
            var o = l.shift();
            if (!o || !alive()) return Promise.resolve(false);
            return TV.fetchText(o.url, { timeout: 20000 }).then(function (txt) {
                var cues = TV.subtitles.parse(txt), dur = TV.player.duration() * 1000, last = cues.length ? cues[cues.length - 1].e : 0;
                if (!alive()) return false;
                if (cues.length < 20 || (dur > 600000 && (last > dur * 1.08 + 60000 || last < dur * 0.6))) return one(l);
                var k = o.exact ? 1 : f.speed(o, cues);
                cues = plain(cues);
                if (k !== 1) cues.forEach(function (c2) { c2.s = Math.round(c2.s * k); c2.e = Math.round(c2.e * k); });
                var off = o.exact ? 0 : shift(cues, h.heard);
                if (off) TV.log("find the scene: these lines are " + off + " ms apart from this video's own");
                return new Promise(function (ok) { putSet(h, "os:" + o.id, f.langName(o.lang), cues, function () { return off; }, o.exact || !!off, function () { ok(true); }, rank(o.lang)); });
            }, function () { return one(l); });
        }
    }
    /* Subtitles found for another copy of the film can be some seconds early or late. The lines the player showed say by
       how much: the same words, minute against minute (three at least that agree) */
    function shift(cues, seen) {
        var by = {}, d = [];
        cues.forEach(function (c) { var k = words(c.t).join(""); if (k.length > 7) by[k] = by[k] ? -1 : c.s || 1; });
        seen.slice(-120).forEach(function (c) { var s = by[words(c.t).join("")]; if (s > 0 && Math.abs(c.s - s) < 180000) d.push(c.s - s); });
        if (d.length < 3) return 0;
        d.sort(function (a, b) { return a - b; });
        var mid = d[d.length >> 1], n = d.filter(function (x) { return Math.abs(x - mid) < 1200; }).length;
        return n >= 3 && n > d.length / 2 && Math.abs(mid) > 300 ? mid : 0;
    }
    function ass(txt) {
        var out = [];
        String(txt).split(/\r?\n/).forEach(function (l) {
            var m = /^Dialogue:\s*[^,]*,(\d+):(\d+):(\d+)[.:](\d+),(\d+):(\d+):(\d+)[.:](\d+),(.*)$/.exec(l);
            if (m) out.push({ s: ((+m[1] * 60 + +m[2]) * 60 + +m[3]) * 1000 + +m[4] * 10, e: ((+m[5] * 60 + +m[6]) * 60 + +m[7]) * 1000 + +m[8] * 10, t: F.clean(m[9].split(",").slice(6).join(",")) });
        });
        return out.sort(function (a, b) { return a.s - b.s; });
    }
    // what the player has now: found subtitles turned on meanwhile, more lines shown
    function refresh(h) {
        var c = film().lines(), id = c && "on:" + c.id;
        if (c && c.cues.length > 2) {
            var had = h.sets.filter(function (s) { return s.id === id; })[0];
            if (!had || had.n !== c.cues.length) { putSet(h, id, c.name, plain(c.cues), film().delay, true, function () { h.sets.forEach(function (s) { if (s.id === id) s.n = c.cues.length; }); }); if (h.state === "none" && !c.part) h.state = "ready"; }
        }
        if (h.heard.length > h.heardN + 2 || (h.heard.length && !h.heardN)) { h.heardN = h.heard.length; putSet(h, "heard", "", h.heard.slice().sort(function (a, b) { return a.s - b.s; }), null, true, null, 99); }
    }
    // the moment a line is said, in seconds
    function when(set, i) { return Math.max(0, (set.x.cues[i].s + set.delay()) / 1000); }
    function textOf(set, i, to) { var t = set.x.cues[i].t; for (var k = i + 1; k <= to; k++) t += " " + set.x.cues[k].t; return t; }
    function find(q) {
        var h = mine(), all = [], out = [];
        if (!h) return [];
        h.sets.forEach(function (s, n) { match(s.x, q).forEach(function (m) { all.push({ set: s, i: m.i, to: m.to, at: when(s, m.i), score: m.score - n * 0.1 - (s.id === "heard" ? 1 : 0) }); }); });
        all.sort(function (a, b) { return b.score - a.score || a.at - b.at; });
        // the same moment from two sets of lines (French and English): once
        all.forEach(function (r) { if (out.length < 80 && !out.some(function (o) { return o.set !== r.set && Math.abs(o.at - r.at) < 4; })) out.push(r); });
        return out;
    }

    /* ---------- the panel, over the picture ---------- */
    var root = null, nav = null, q = "", zone = "field", list = null, field = null, mic = null, info = null, empty = null, rows = [], typing = false, hearing = false, held = false, last = null, timer = null;
    var ROW = 104, tf = null;            // tf: a phone's and a browser's own field (js/ui.js TV.textField)
    function clock(s) { return TV.duration(Math.round(s)); }
    function rowOf(r) {
        var d = el("div", "fl__row", "<b class='fl__at'>" + esc(clock(r.at)) + "</b><span class='fl__txt'><span>" + marked(textOf(r.set, r.i, r.to), r.q) + "</span></span>");
        d._r = r;
        return d;
    }
    function allLines() {
        var h = mine(), s = h && (h.sets.filter(function (x) { return x.id !== "heard"; })[0] || h.sets[0]);
        return s ? s.x.cues.map(function (c, i) { return { set: s, i: i, to: i, at: when(s, i), q: "" }; }) : [];
    }
    function draw(keep) {
        if (!root) return;
        var h = mine(), typed = q.trim(), was = list.current(), at = 0;
        if (!h) { close(); return; }
        rows = typed ? find(typed) : allLines();
        rows.forEach(function (r) { r.q = typed; });
        if (!typed) { var now = TV.player.position(); for (var i = 0; i < rows.length && rows[i].at <= now + 0.5; i++) at = i; }
        if (keep && was) rows.forEach(function (r, k) { if (Math.abs(r.at - was.at) < 0.01) at = k; });
        // the same words again: on the one after the one it jumped to
        else if (typed && last && last.vod === h.vod && last.q === typed) rows.forEach(function (r, k) { if (Math.abs(r.at - last.at) < 0.01) at = Math.min(k + 1, rows.length - 1); });
        list.viewH = viewH();
        list.set(rows, at);
        if (!rows.length && zone === "list") zone = "field";
        words1(h, typed);
        paint();
    }
    // the line under the field, and what is said when there is nothing
    function words1(h, typed) {
        var sets = h.sets.filter(function (s) { return s.id !== "heard"; }), names = [], n = 0;
        sets.forEach(function (s) { n = Math.max(n, s.x.cues.length); if (s.name && names.indexOf(s.name) < 0) names.push(s.name); });
        var busy = h.state === "loading", num = n.toLocaleString(TV.locale), msg = "";
        info.innerHTML = (busy ? TV.spinner(26) : "") + "<span>" + esc(typed && rows.length ? (rows.length === 1 ? T("1 place") : T("{n} places", { n: rows.length })) + (busy ? "  ·  " + T("still reading the lines") : "")
            : n ? T("{n} lines", { n: num }) + (names.length ? "  ·  " + names.join(", ") : "") + (busy ? "  ·  " + T("still reading the lines") : "")
            : busy ? T("Looking for the lines of this video…") : "") + "</span>";
        if (!rows.length && !busy) {
            if (!sets.length) msg = (h.pics ? T("The subtitles of this video are pictures: there is no text in them to search, and OpenSubtitles has none for it.")
                                            : T("No text to search: this video has no text subtitles, and OpenSubtitles has none for it.")) + (h.sets.length ? "\n\n" + T("Only the lines already shown can be found.") : "");
            else if (typed) msg = T("No line like this one. Try two or three other words of it.");
        }
        empty.textContent = msg;
        empty.style.display = msg ? "" : "none";
    }
    function paint() {
        if (!root) return;
        field.classList.toggle("is-focused", zone === "field" && !tf);
        if (tf) { tf.el.classList.toggle("is-focused", zone === "field" && !typing); if (hearing && tf.value() !== q) tf.set(q); }
        if (mic) mic.classList.toggle("is-focused", zone === "mic");
        list.setActive(zone === "list");
        root.classList.toggle("is-typing", typing);
        if (tf) return;
        var t = field.querySelector(".fl__q");
        if (hearing) t.innerHTML = q ? esc(q) : "<i>" + esc(T("Listening…")) + "</i>";
        else t.innerHTML = q ? esc(q) + (typing ? "<u></u>" : "") : "<i>" + esc(T("Two or three words of the line")) + "</i>";
    }
    function viewH() { return Math.max(ROW * 2, root.querySelector(".fl__list").clientHeight || 700); }
    var soon = 0;
    function set(v) { q = String(v || ""); paint(); clearTimeout(soon); soon = setTimeout(function () { draw(); }, 140); }
    function type() {
        if (typing) return;
        if (tf) { tf.focus(); return; }
        typing = true; zone = "field"; paint();
        TV.editText({ value: q, onInput: set, onDone: typed, onCancel: function () { typing = false; if (root) paint(); } });
    }
    function typed(v) { typing = false; if (!root) return; q = String(v || "").trim(); clearTimeout(soon); draw(); if (rows.length) zone = "list"; paint(); }
    function say() {
        if (hearing) { TV.mic.release(false); return; }
        // the film is silent while it listens: its own words were written down
        held = TV.player.state() === "PLAYING" && !(TV.party && TV.party.active());
        if (held) TV.player.pause();
        hearing = TV.mic.listen({ onWords: set, onEnd: function (v, why) {
            hearing = false; goOn();
            if (!root) return;
            if (v) { q = v; clearTimeout(soon); draw(); if (rows.length) zone = "list"; }
            else if (why !== "cancel") TV.toast(why === "not-allowed" ? T("The microphone is not allowed here.") : T("Nothing was heard. Try again."));
            paint();
        } });
        if (!hearing) goOn(); else q = "";
        paint();
    }
    function goOn() { if (held) { held = false; TV.player.resume(); } }
    function go(r) {
        if (!r) return;
        var to = Math.max(0, r.at - (r.set.sure ? 2.5 : 4)), h = mine();
        last = { vod: h && h.vod, q: q.trim(), at: r.at };
        close(true);
        TV.log("find the scene: to " + clock(to) + " (" + r.set.id + ")");
        if (!film().jump(to)) TV.toast(T("This video does not let you move forward or back."));
        else TV.player.resume();
    }
    function build() {
        root = el("div", "fl");
        root.setAttribute("data-own-touch", "");
        var box = el("div", "fl__box"), head = el("div", "fl__head"), clip = el("div", "fl__list");
        head.appendChild(el("div", "fl__title", esc(T("Find the Scene"))));
        var x = el("div", "fl__x", TV.icon("close", 26)); head.appendChild(x);
        var line = el("div", "fl__line");
        field = el("div", "fl__field", TV.icon("search", 30) + "<span class='fl__q'></span>");
        tf = TV.REAL_TYPE ? TV.textField({ value: q, kind: "search", icon: "search", placeholder: T("Two or three words of the line"), cls: "fl__tf", onInput: set, onDone: typed,
            onFocus: function () { typing = true; zone = "field"; if (root) paint(); }, onBlur: function () { typing = false; if (root) paint(); } }) : null;
        line.appendChild(tf ? tf.el : field);
        var mk = TV.mic ? TV.mic.kind() : "";
        mic = mk === "web" || mk === "android" ? el("div", "fl__mic", TV.icon("mic", 32)) : null;
        if (mic) line.appendChild(mic);
        info = el("div", "fl__info"); empty = el("div", "fl__none");
        [head, line, info, clip, empty].forEach(function (n) { box.appendChild(n); });
        root.appendChild(box);
        document.body.appendChild(root);
        list = new TV.VList({ clip: clip, rowH: ROW, viewH: 700, render: rowOf });
        // a finger and a mouse
        root.addEventListener("click", function (e) {
            if (!root) return;
            var t = e.target, r = t.closest(".fl__row");
            if (t.closest(".fl__x") || t === root) { close(); return; }
            if (t.closest(".fl__field")) { zone = "field"; type(); return; }
            if (mic && mic.contains(t)) { zone = "mic"; say(); return; }
            if (r) go(r._r);
        });
        root.addEventListener("wheel", function (e) { if (!list || !TV.NATIVE) { var ts = list.inner._tscroll; if (ts && ts.max() > 0) ts.set(ts.get() + e.deltaY); } });
    }
    function open() {
        if (root || !film().now()) return;
        if (!TV.supporter || !TV.supporter()) { TV.becomeSupporter(T("Find the Scene")); return; }
        film().quiet();
        q = last && last.vod === film().now() ? last.q : "";
        build();
        zone = "field"; typing = hearing = held = false;
        nav = {
            endTyping: function () {},
            key: function (code) {
                var K = TV.KEY, n = rows.length;
                if (TV.isBack(code)) { if (hearing) { TV.mic.cancel(); hearing = false; goOn(); paint(); return; } close(); return; }
                if (code === K.PLAY || code === K.PAUSE || code === K.PLAYPAUSE) { if (code === K.PLAYPAUSE) TV.player.toggle(); else if (code === K.PLAY) TV.player.resume(); else TV.player.pause(); return; }
                if (zone === "list") {
                    if (code === K.UP) { if (list.index > 0) list.move(-1); else { zone = "field"; TV.sound.tick(); paint(); } }
                    else if (code === K.DOWN) { if (!list.move(1)) TV.sound.edge(); }
                    else if (code === K.CH_UP || code === K.PAGE_UP) list.move(-6);
                    else if (code === K.CH_DOWN || code === K.PAGE_DOWN) list.move(6);
                    else if (code === K.LEFT) { zone = "field"; TV.sound.tick(); paint(); }
                    else if (code === K.RIGHT) TV.sound.edge();
                    return;
                }
                if (code === K.DOWN) { if (n) { zone = "list"; TV.sound.tick(); paint(); } else TV.sound.edge(); return; }
                if (code === K.RIGHT && zone === "field" && mic) { zone = "mic"; TV.sound.tick(); paint(); return; }
                if (code === K.LEFT && zone === "mic") { zone = "field"; TV.sound.tick(); paint(); return; }
                TV.sound.edge();
            },
            ok: function () { if (zone === "field") type(); else if (zone === "mic") say(); else go(list.current()); }
        };
        TV.pushNav(nav);
        watchers.push(onNews);
        load();
        draw();
        void root.offsetWidth;
        root.classList.add("is-on");
        // the field ready to type at once; opened again on the same words: on the next place
        if (q && rows.length) { zone = "list"; paint(); } else setTimeout(function () { if (root && !typing && !hearing && TV.topNav() === nav && !q) type(); }, 320);
        // the video over, or another one: the panel goes with it
        timer = setInterval(function () { var h = H; if (!film().now() || (h && h.vod !== film().now())) { close(); return; } refresh(h); }, 2000);
    }
    function onNews() { if (root) draw(true); }
    function close(jumping) {
        if (!root) return;
        clearInterval(timer); clearTimeout(soon);
        if (typing) { var top = TV.topNav(); if (top && top !== nav && top.endTyping) top.endTyping(); else if (TV.endTyping) TV.endTyping(); }
        if (hearing) { TV.mic.cancel(); hearing = false; }
        if (jumping) held = false; else goOn();
        watchers.splice(watchers.indexOf(onNews), 1);
        var r = root;
        root = null; list = null; rows = []; typing = false; tf = null;
        TV.popNav(nav);
        r.classList.remove("is-on");
        setTimeout(function () { if (r.parentNode) r.parentNode.removeChild(r); }, 260);
    }

    /* ---------- by voice, while a video plays: "scene the lighthouse was empty" (js/voice.js) ---------- */
    var ASK = /^\s*(?:(?:find|go to|show|jump to|trouve|va [àa]|montre|cherche|busca|ve a|finde|suche|geh zu|trova|vai a|znajd[zź]|poka[zż]|encontre|vai para|bul)\s+)?(?:(?:the|that|la|die|der|l[ae']|a|tę|te)\s+)?(?:scene|sc[èe]ne|escena|szene|scena|scen[ęe]|cena|sahne(?:yi)?|المشهد|مشهد)(?=[\s:,'’]|$)[\s:,]*(?:(?:where|when|with|o[ùu]|avec|donde|con|wo|mit|dove|gdzie|onde|com)\s+)?/i;
    function ask(text) {
        var m = ASK.exec(String(text || ""));
        if (!m || !film().now() || !TV.supporter || !TV.supporter()) return false;
        open();
        q = String(text).slice(m[0].length).trim();
        if (root) { if (tf) tf.set(q); draw(); if (rows.length) { zone = "list"; paint(); } }
        return true;
    }

    function fan() { return !!(TV.supporter && TV.supporter()); }
    TV.osd.addButton({ id: "findline", modes: ["vod"], icon: function () { return fan() ? "findline" : "lock"; }, inMenu: function () { return !fan(); }, label: function () { return T("Find the Scene"); },
        show: function (m) { var v = m === "vod" && film().now(); return !!v && !!v.item && !/^(rec|replay):/.test(String(v.item.id)) && v.item.kind !== "trailer"; }, run: open });

    TV.findLine = { open: open, close: close, isOpen: function () { return !!root; }, heard: heard, ask: ask,
        // js/showtime.js: the lines looked for quietly, told when they are there: cb(cues with their real moment) or cb(null)
        lines: function (cb) {
            var h = mine(), tries = 0;
            if (!h) { cb(null); return; }
            load();
            (function wait() {
                if (H !== h) { cb(null); return; }
                if (h.state === "loading" && ++tries < 240) { setTimeout(wait, 500); return; }
                var s = h.sets.filter(function (x) { return x.id !== "heard"; })[0];
                cb(s ? s.x.cues.map(function (c, i) { return { s: when(s, i), e: when(s, i) + (c.e - c.s) / 1000 }; }) : null);
            })();
        },
        // tests: node sup/b/find-node.js
        _: { index: makeIndex, match: match, marked: marked, words: words, state: function () { return H && { state: H.state, pics: H.pics, sets: H.sets.map(function (s) { return [s.id, s.name, s.x.cues.length, s.delay()]; }), heard: H.heard.length }; } } };
})(window);

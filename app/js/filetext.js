/* ============================================================
   filetext.js (2.6): the text subtitles inside a video file, all their
   lines at once, for js/findline.js (Find the Scene) and js/showtime.js
   (the calm place of an intermission).

   A TV's player gives a subtitle line only when it is on the screen. A
   file says itself where each of its lines is:
   - Matroska (.mkv, .webm): its index (Cues) has each subtitle block's
     place and time; the blocks are read one by one, 1 KB each;
   - MP4 (.mp4, .m4v): its table (moov) has the place, the size and the
     time of each line of a text track (tx3g, text, WebVTT).
   Only the index and the lines are read (under 1 MB for a two hour movie),
   never the picture.

   It is a second connection to the server while the movie plays: only on
   the home network and on your own Jellyfin, Emby or Plex server (mayRead).
   Never on an IPTV account, which may allow one connection, nor on a
   torrent (js/osd.js reads its lines from the pieces already there).
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, E = TV.mkv.ebml;
    var HOME = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[(::1|f[cd]|fe80))|\.(local|lan|home|internal)(:\d+)?$|^[^.:\[\]]+(:\d+)?$/i;

    function hostOf(u) { var m = /^https?:\/\/(?:[^@\/]*@)?([^\/?#]+)/i.exec(String(u || "")); return m ? m[1].toLowerCase() : ""; }
    // the file that plays (not the helper's copy of it), when reading it beside the player is no harm; else ""
    function mayRead(vod) {
        var c = TV.player.current(), o = (c && c.opts) || {}, u = c ? String((o._mk && o._mk.url) || o._orig || c.url || "") : "";
        if (!/^https?:/i.test(u) || /\.m3u8|\/hls\/|\.mpd/i.test(u) || /^http:\/\/[^\/]+:876\d\/bt\//i.test(u) || TV.vidUaFor(u)) return "";
        if (HOME.test(hostOf(u))) return u;
        var it = vod && vod.item, s = it && TV.data.sources().filter(function (x) { return x.id === it.src; })[0];
        return s && (s.type === "jellyfin" || s.type === "plex") ? u : "";
    }
    // some bytes of the file: { b: Uint8Array, total: the file's size } (js/osd.js: a server that sends it all is stopped)
    function get(url, from, len) { return TV.subtitles.range(url, from, from + len - 1).then(function (r) { return { b: new Uint8Array(r.buf || new ArrayBuffer(0)), total: r.total }; }); }
    function str(b, s, n) { var t = ""; for (var i = 0; i < n; i++) t += String.fromCharCode(b[s + i]); return t; }
    function u32(b, p) { return b[p] * 16777216 + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3]; }
    function u64(b, p) { return u32(b, p) * 4294967296 + u32(b, p + 4); }
    // a line as it is read: without its styles (SRT's <i>, ASS's {\an8}), on one line
    function clean(t) {
        return String(t || "").replace(/<br\s*\/?>/gi, " ").replace(/\{[^}]*\}/g, "").replace(/\\[Nnh]/g, " ").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
            .replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, "\"").replace(/&amp;/g, "&").replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").replace(/\s+/g, " ").trim();
    }

    /* The places asked, grouped when they are near each other in the file, a few at a time, the nearest to now first.
       jobs: [{ at, len, t (ms) }]; each(job, bytes); alive(): still wanted; some(): told now and then */
    function readAll(url, jobs, each, o) {
        var near = o.near || 0, groups = [], g = null, done = 0;
        jobs.sort(function (a, b) { return a.at - b.at; }).forEach(function (j) {
            if (g && j.at - (g.at + g.len) < 16384 && j.at + j.len - g.at < 262144) { g.len = Math.max(g.len, j.at + j.len - g.at); g.jobs.push(j); }
            else groups.push(g = { at: j.at, len: j.len, jobs: [j] });
        });
        groups.sort(function (a, b) { return Math.abs(a.jobs[0].t - near) - Math.abs(b.jobs[0].t - near); });
        return new Promise(function (ok, ko) {
            var next = 0, busy = 0, fails = 0, told = Date.now(), over = false;
            function end(e) { if (over) return; over = true; if (e) ko(e); else ok(); }
            function go() {
                if (over) return;
                if (o.alive && !o.alive()) { end(new Error("stopped")); return; }
                if (next >= groups.length && !busy) { end(); return; }
                while (busy < 5 && next < groups.length) (function (x) {
                    busy++;
                    get(url, x.at, x.len).then(function (r) {
                        x.jobs.forEach(function (j) { try { each(j, r.b.subarray(j.at - x.at, j.at - x.at + j.len)); } catch (e) {} });
                        done += x.jobs.length;
                        if (o.some && Date.now() - told > 1500) { told = Date.now(); o.some(done, jobs.length); }
                    }, function () { fails++; }).then(function () {
                        busy--;
                        if (fails > 8 && fails > done / 10) end(new Error("the file stopped answering")); else go();
                    });
                })(groups[next++]);
            }
            go();
        });
    }

    /* ---------- Matroska ---------- */
    var CUES = 0x1C53BB6B, SEEKHEAD = 0x114D9B74, SEEK = 0x4DBB, SEEK_ID = 0x53AB, SEEK_POS = 0x53AC, POINT = 0xBB, TIME = 0xB3, PLACE = 0xB7, C_TRACK = 0xF7, C_CLUSTER = 0xF1, C_REL = 0xF0,
        GROUP = 0xA0, BLOCK = 0xA1, SIMPLE = 0xA3, LASTS = 0x9B, INFO = 0x1549A966, SCALE = 0x2AD7B1, SEGMENT = 0x18538067, CLUSTER = 0x1F43B675;
    function mkvOpen(url, first) {
        var b = first.b, h = E.head(b, 0, b.length), seg = h && E.head(b, h.at + h.size, b.length), out = { kind: "mkv", url: url, seg: 0, cues: 0, scale: 1000000, subs: [], pics: 0 }, p, x;
        if (!seg || seg.id !== SEGMENT) throw new Error("not a Matroska file");
        out.seg = p = seg.at;
        while (p < b.length && (x = E.head(b, p, b.length)) && x.id > 0 && x.id !== CLUSTER && x.size !== Infinity) {
            if (x.id === CUES) out.cues = p;
            if (x.at + x.size <= b.length) {
                if (x.id === SEEKHEAD) E.walk(b, x.at, x.at + x.size, function (k, s, e) {
                    var id = 0, pos = -1;
                    if (k === SEEK) E.walk(b, s, e, function (q, qs, qe) { if (q === SEEK_ID) id = E.uint(b, qs, qe); else if (q === SEEK_POS) pos = E.uint(b, qs, qe); });
                    if (id === CUES && pos >= 0) out.cues = out.seg + pos;
                });
                if (x.id === INFO) E.walk(b, x.at, x.at + x.size, function (k, s, e) { if (k === SCALE) out.scale = E.uint(b, s, e) || out.scale; });
            }
            p = x.at + x.size;
        }
        var tr = TV.mkv.parse(b, true);
        ((tr && tr.subs) || []).forEach(function (t) {
            if (/^S_TEXT\/(UTF8|ASCII|ASS|SSA|WEBVTT)$|^S_(ASS|SSA)$|^D_WEBVTT/i.test(t.codec)) out.subs.push({ num: t.num, lang: t.lang, name: t.name, forced: !!t.forced, ass: /ASS|SSA/i.test(t.codec) }); else out.pics++;
        });
        return out;
    }
    function mkvIndex(f) {
        if (f.index) return Promise.resolve(f.index);
        if (!f.cues) return Promise.reject(new Error("no index in this file"));
        return get(f.url, f.cues, 65536).then(function (r) {
            var h = E.head(r.b, 0, r.b.length);
            if (!h || h.id !== CUES || h.size === Infinity || h.size > 12582912) throw new Error("its index can't be read");
            return h.at + h.size <= r.b.length ? { b: r.b, h: h } : get(f.url, f.cues, h.at + h.size).then(function (r2) { return { b: r2.b, h: h }; });
        }).then(function (r) {
            var b = r.b, by = {};
            E.walk(b, r.h.at, Math.min(b.length, r.h.at + r.h.size), function (k, s, e) {
                if (k !== POINT) return;
                var t = 0, places = [];
                E.walk(b, s, e, function (q, qs, qe) {
                    if (q === TIME) t = E.uint(b, qs, qe);
                    else if (q === PLACE) {
                        var pl = { n: 0, cl: 0, rel: -1 };
                        E.walk(b, qs, qe, function (z, zs, ze) { if (z === C_TRACK) pl.n = E.uint(b, zs, ze); else if (z === C_CLUSTER) pl.cl = E.uint(b, zs, ze); else if (z === C_REL) pl.rel = E.uint(b, zs, ze); });
                        places.push(pl);
                    }
                });
                places.forEach(function (pl) { if (pl.rel >= 0) (by[pl.n] = by[pl.n] || []).push({ t: t * f.scale / 1e6, at: f.seg + pl.cl + pl.rel }); });
            });
            return (f.index = by);
        });
    }
    // a line's block, somewhere in the first bytes read: the cluster's own head before it is 5 to 12 bytes long
    function mkvLine(b, track, scale, last) {
        for (var i = -1; i <= 7; i++) {
            var k = i < 0 ? last.k : i, x = k < 0 || i === last.k ? null : E.head(b, k, b.length), bs = 0, be = 0, dur = 0;
            if (!x || x.size === Infinity || (x.id !== GROUP && x.id !== SIMPLE) || x.size < 4 || x.size > 65536) continue;
            if (x.at + x.size > b.length) { if (E.vint(b, x.at, b.length, false)) return { more: x.at + x.size }; continue; }
            if (x.id === SIMPLE) { bs = x.at; be = x.at + x.size; }
            else E.walk(b, x.at, x.at + x.size, function (q, s, e) { if (q === BLOCK) { bs = s; be = e; } else if (q === LASTS) dur = E.uint(b, s, e) * scale / 1e6; });
            var v = bs && E.vint(b, bs, be, false);
            if (!v || v.v !== track.num || (b[v.next + 2] & 6)) continue;
            last.k = k;
            return { text: E.utf8(b, v.next + 3, be), dur: dur };
        }
        return null;
    }
    function mkvLines(f, track, o) {
        return mkvIndex(f).then(function (by) {
            var list = by[track.num];
            if (!list || list.length < 3) throw new Error("this track is not in the file's index");
            var out = [], last = { k: -1 }, big = [];
            function keep(j, r) {
                var t = r.text;
                if (track.ass) { var p = t.split(","); if (/\\p[1-9]/.test(t)) return; t = p.slice(8).join(","); }
                t = clean(t);
                if (t) out.push({ s: Math.round(j.t), e: Math.round(j.t + (r.dur || 3000)), t: t });
            }
            function sorted() { return out.slice().sort(function (a, b) { return a.s - b.s; }); }
            var o2 = { near: o.near, alive: o.alive, some: function (n, all) { if (o.some) o.some(sorted(), n / all); } };
            return readAll(f.url, list.map(function (x) { return { at: x.at + 5, len: 1024, t: x.t }; }), function (j, b) {
                var r = mkvLine(b, track, f.scale, last);
                if (r && r.more) big.push({ at: j.at, len: r.more, t: j.t }); else if (r) keep(j, r);
            }, o2).then(function () {
                return big.length ? readAll(f.url, big, function (j, b) { var r = mkvLine(b, track, f.scale, last); if (r && !r.more) keep(j, r); }, o2) : null;
            }).then(sorted);
        });
    }

    /* ---------- MP4 ---------- */
    function box(b, p) {
        if (p + 8 > b.length) return null;
        var n = u32(b, p), h = 8;
        if (n === 1) { if (p + 16 > b.length) return null; n = u64(b, p + 8); h = 16; }
        return { size: n, type: str(b, p + 4, 4), at: p + h };
    }
    function boxes(b, s, e, fn) { for (var p = s, x; p < e && (x = box(b, p)) && x.size >= 8;) { fn(x.type, x.at, Math.min(e, p + x.size)); p += x.size; } }
    function find(b, s, e, path) { var r = null; boxes(b, s, e, function (t, a, z) { if (!r && t === path[0]) r = path.length > 1 ? find(b, a, z, path.slice(1)) : [a, z]; }); return r; }
    function mp4Open(url, first) {
        var out = { kind: "mp4", url: url, subs: [], pics: 0 }, total = first.total;
        // the file's boxes one after the other, their heads only, to its table (after the picture in many files)
        function moov(p, tries) {
            if (tries > 24 || (total && p >= total)) throw new Error("no table in this file");
            return (p + 16 <= first.b.length ? Promise.resolve({ b: first.b.subarray(p, p + 16) }) : get(url, p, 16)).then(function (r) {
                var x = box(r.b, 0);
                if (!x || x.size < 8) throw new Error("no table in this file");
                return x.type === "moov" ? { at: p + x.at, end: p + x.size } : moov(p + x.size, tries + 1);
            });
        }
        return moov(0, 0).then(function (m) {
            var scale = 1000;
            return (function next(p, tries) {
                if (p + 8 > m.end || tries > 80) return out;
                return get(url, p, Math.min(1024, m.end - p)).then(function (r) {
                    var b = r.b, x = box(b, 0);
                    if (!x || x.size < 8) return out;
                    if (x.type === "mvhd") scale = u32(b, x.at + (b[x.at] ? 20 : 12)) || 1000;
                    if (x.type === "trak") {
                        var md = find(b, x.at, b.length, ["mdia"]), hd = md && find(b, md[0], b.length, ["hdlr"]), mh = md && find(b, md[0], b.length, ["mdhd"]), kind = hd ? str(b, hd[0] + 8, 4) : "";
                        if (/^(sbtl|text|subt)$/.test(kind) && mh) {
                            var c = b[mh[0]] ? mh[0] + 32 : mh[0] + 20, l = (b[c] << 8) + b[c + 1], lang = [10, 5, 0].map(function (q) { return String.fromCharCode(((l >> q) & 31) + 96); }).join("");
                            out.subs.push({ num: out.subs.length + 1, lang: lang === "und" ? "" : lang, name: "", forced: false, at: p, size: x.size, mscale: scale });
                        } else if (kind === "subp") out.pics++;
                    }
                    return next(p + x.size, tries + 1);
                });
            })(m.at, 0);
        });
    }
    function mp4Lines(f, track, o) {
        if (track.size > 4194304) return Promise.reject(new Error("its table is too long"));
        return get(f.url, track.at, track.size).then(function (r) {
            var b = r.b, x = box(b, 0), T0 = x.at, end = b.length, st = find(b, T0, end, ["mdia", "minf", "stbl"]), mh = find(b, T0, end, ["mdia", "mdhd"]), el = find(b, T0, end, ["edts", "elst"]);
            if (!st || !mh) throw new Error("its table can't be read");
            var ts = u32(b, mh[0] + (b[mh[0]] ? 20 : 12)) || 1000, shift = 0, kind = "", dur = [], first = [], chunks = [], sizes = [], jobs = [], i, j;
            // an empty edit first: the track starts later than the movie
            if (el) { var v1 = b[el[0]] === 1; if (u32(b, el[0] + 4) > 0 && u32(b, el[0] + (v1 ? 16 : 12)) === 4294967295) shift = (v1 ? u64(b, el[0] + 8) : u32(b, el[0] + 8)) / track.mscale * 1000; }
            boxes(b, st[0], st[1], function (t, a) {
                var n = u32(b, a + 4), k;
                if (t === "stsd") kind = str(b, a + 12, 4);
                else if (t === "stts") for (k = 0; k < n; k++) dur.push([u32(b, a + 8 + k * 8), u32(b, a + 12 + k * 8)]);
                else if (t === "stsc") for (k = 0; k < n; k++) first.push([u32(b, a + 8 + k * 12), u32(b, a + 12 + k * 12)]);
                else if (t === "stco") for (k = 0; k < n; k++) chunks.push(u32(b, a + 8 + k * 4));
                else if (t === "co64") for (k = 0; k < n; k++) chunks.push(u64(b, a + 8 + k * 8));
                else if (t === "stsz") { var same = n; n = u32(b, a + 8); for (k = 0; k < n; k++) sizes.push(same || u32(b, a + 12 + k * 4)); }
            });
            if (!/^(tx3g|text|wvtt)$/.test(kind)) throw new Error("its subtitles are not plain text (" + kind + ")");
            var n = 0, t = 0, di = 0, dn = 0, after = 0;
            for (i = 0; i < chunks.length; i++) {
                var per = 1;
                for (j = 0; j < first.length && first[j][0] <= i + 1; j++) per = first[j][1];
                for (j = 0; j < per && n < sizes.length; j++, n++) {
                    while (di < dur.length && dn >= dur[di][0]) { di++; dn = 0; }
                    var d = di < dur.length ? dur[di][1] : 0, at = j ? after : chunks[i];
                    after = at + sizes[n];
                    if (sizes[n] > 2) jobs.push({ at: at, len: sizes[n], t: t / ts * 1000 + shift, d: d / ts * 1000 });       // (two bytes: nothing said meanwhile)
                    t += d; dn++;
                }
            }
            if (jobs.length < 3) throw new Error("no line in this track");
            var out = [];
            function sorted() { return out.slice().sort(function (a, z) { return a.s - z.s; }); }
            return readAll(f.url, jobs, function (q, s) {
                var txt = "";
                if (kind === "wvtt") boxes(s, 0, s.length, function (ty, a, z) { if (ty === "vttc") boxes(s, a, z, function (y, ya, yz) { if (y === "payl") txt += (txt ? " " : "") + E.utf8(s, ya, yz); }); });
                else {
                    var len = Math.min((s[0] << 8) + s[1], s.length - 2);
                    // UTF-16 when it says so in its first two bytes, else UTF-8
                    if (len > 2 && ((s[2] === 254 && s[3] === 255) || (s[2] === 255 && s[3] === 254))) { for (var k = 4; k + 1 < 2 + len; k += 2) txt += String.fromCharCode(s[2] === 254 ? (s[k] << 8) + s[k + 1] : (s[k + 1] << 8) + s[k]); }
                    else txt = E.utf8(s, 2, 2 + len);
                }
                txt = clean(txt);
                if (txt) out.push({ s: Math.round(q.t), e: Math.round(q.t + (q.d || 3000)), t: txt });
            }, { near: o.near, alive: o.alive, some: function (a, all) { if (o.some) o.some(sorted(), a / all); } }).then(sorted);
        });
    }

    /* ---------- for the others ---------- */
    var open = {}, order = [];
    // the text tracks of a file: { subs: [{ num, lang, name, forced }], pics: how many are pictures }; read once per link
    function tracks(url) {
        if (open[url]) return open[url];
        order.push(url); if (order.length > 4) delete open[order.shift()];
        return (open[url] = get(url, 0, 65536).then(function (r) {
            if (str(r.b, 4, 4) === "ftyp") return mp4Open(url, r);
            if (u32(r.b, 0) !== 0x1A45DFA3) throw new Error("not an MKV nor an MP4 file");
            if (TV.mkv.parse(r.b)) return mkvOpen(url, r);
            return get(url, 0, 1048576).then(function (r2) { return mkvOpen(url, r2); });          // fonts or a cover before the tracks
        }));
    }
    /* All the lines of a track, [{ s, e (ms), t }] in order. o: { near (ms: read from there first), alive(), some(lines so
       far, 0..1) } */
    function lines(f, track, o) { return (f.kind === "mkv" ? mkvLines : mp4Lines)(f, track, o || {}); }

    TV.fileText = { mayRead: mayRead, tracks: tracks, lines: lines, clean: clean };
})(window);

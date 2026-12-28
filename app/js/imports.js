/* ============================================================
   imports.js: Bring Your History.
   You give APL TV the file another service exported for you (Letterboxd's zip or its CSV files, Netflix's
   NetflixViewingHistory.csv, IMDb's ratings and watchlist CSV) and APL TV ticks what you watched and fills My List.
   The file is chosen on a phone (the TV shows a QR code, the phone's page is APL TV's account server at /history)
   or, on a phone, a computer or the web, in Settings with the screen's own file picker. It is read ON THE DEVICE
   that has it: only a short list (names, years, ids, seasons, episodes) goes to the TV, locked with a key that only
   the QR code carries (after the "#", which a browser never sends); the server relays the locked box for an hour.
   The ticks are kept as a small list by name and year ("impSeen", one per profile) and read by TV.data.watched next
   to Trakt's: a title that is in progress, a tick taken off by hand and Trakt are never touched; the same
   file twice changes nothing; a tick is found again in any playlist that has the title.
   The parser (histParser) is also in tools/account/worker.js (the phone's page): tools/hist-sync.js keeps them equal.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, D = TV.data, el = TV.el, esc = TV.esc;

    /*HISTPARSER*/
    function histParser() {
        var MAXROWS = 150000, MAXNAME = 160, MAXOUT = 40000000;
        function fold(s) {
            s = String(s || "").toLowerCase();
            try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
            return s.replace(/[\s\u0000-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u00bf\u2000-\u206f]+/g, "");
        }
        function flush(out) { return String.fromCharCode.apply(null, out); }
        function utf8(u, i, strict) {
            var out = [], s = "", c, cp, n = u.length;
            while (i < n) {
                c = u[i++];
                if (c < 128) cp = c;
                else if (c >= 194 && c < 224 && i < n && (u[i] & 192) === 128) cp = (c & 31) << 6 | (u[i++] & 63);
                else if (c >= 224 && c < 240 && i + 1 < n && (u[i] & 192) === 128 && (u[i + 1] & 192) === 128) { cp = (c & 15) << 12 | (u[i] & 63) << 6 | (u[i + 1] & 63); i += 2; }
                else if (c >= 240 && c < 245 && i + 2 < n && (u[i] & 192) === 128 && (u[i + 1] & 192) === 128 && (u[i + 2] & 192) === 128) { cp = (c & 7) << 18 | (u[i] & 63) << 12 | (u[i + 1] & 63) << 6 | (u[i + 2] & 63); i += 3; }
                else { if (strict) return null; cp = c; }
                if (cp > 65535) { cp -= 65536; out.push(55296 + (cp >> 10), 56320 + (cp & 1023)); } else out.push(cp);
                if (out.length > 8000) { s += flush(out); out = []; }
            }
            return s + flush(out);
        }
        function utf16(u, i, le) {
            var out = [], s = "";
            for (; i + 1 < u.length; i += 2) {
                out.push(le ? u[i] | u[i + 1] << 8 : u[i] << 8 | u[i + 1]);
                if (out.length > 8000) { s += flush(out); out = []; }
            }
            return s + flush(out);
        }
        function decode(u) {
            if (u.length >= 3 && u[0] === 239 && u[1] === 187 && u[2] === 191) return utf8(u, 3, false);
            if (u.length >= 2 && u[0] === 255 && u[1] === 254) return utf16(u, 2, true);
            if (u.length >= 2 && u[0] === 254 && u[1] === 255) return utf16(u, 2, false);
            if (u.length >= 4 && u[0] !== 0 && u[1] === 0 && u[2] !== 0 && u[3] === 0) return utf16(u, 0, true);
            if (u.length >= 4 && u[0] === 0 && u[1] !== 0 && u[2] === 0 && u[3] !== 0) return utf16(u, 0, false);
            var s = utf8(u, 0, true);
            return s === null ? utf8(u, 0, false) : s;
        }
        function csv(text) {
            text = String(text).replace(/^\uFEFF/, "");
            var first = text.slice(0, 2000).split(/\r\n|\r|\n/)[0], d = ",", m = /^sep=(.)\s*$/i.exec(first), cnt, best, k, q, i, c;
            if (m) { d = m[1]; text = text.slice(first.length).replace(/^(\r\n|\r|\n)/, ""); first = text.slice(0, 2000).split(/\r\n|\r|\n/)[0]; }
            else {
                cnt = { ",": 0, ";": 0, "\t": 0, "|": 0 }; q = false;
                for (i = 0; i < first.length; i++) { c = first.charAt(i); if (c === '"') q = !q; else if (!q && cnt[c] !== undefined) cnt[c]++; }
                best = 0;
                for (k in cnt) if (cnt[k] > best) { best = cnt[k]; d = k; }
            }
            var rows = [], row = [], f = "", n = text.length;
            q = false; i = 0;
            while (i < n) {
                c = text.charAt(i);
                if (q) { if (c === '"') { if (text.charAt(i + 1) === '"') { f += '"'; i++; } else q = false; } else f += c; }
                else if (c === '"' && f === "") q = true;
                else if (c === d) { row.push(f); f = ""; }
                else if (c === "\n" || c === "\r") {
                    if (c === "\r" && text.charAt(i + 1) === "\n") i++;
                    row.push(f); f = "";
                    if (row.length > 1 || row[0] !== "") rows.push(row);
                    row = [];
                    if (rows.length > MAXROWS) break;
                } else f += c;
                i++;
            }
            if (f !== "" || row.length) { row.push(f); rows.push(row); }
            var head = rows.length ? rows.shift().map(function (h) { return String(h).replace(/^\uFEFF/, "").trim().toLowerCase(); }) : [];
            return { head: head, rows: rows };
        }
        /* a zip, read by hand: stored or deflated files, no password, nothing bigger than 30 MB, 400 files at most */
        function inflate(src, start, size) {
            var out = new Uint8Array(size), op = 0, ip = start, bb = 0, bc = 0;
            var LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
            var LE = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
            var DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
            var DE = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
            function bits(n) {
                while (bc < n) { if (ip >= src.length) throw new Error("zip"); bb |= src[ip++] << bc; bc += 8; }
                var v = bb & ((1 << n) - 1);
                bb >>>= n; bc -= n;
                return v;
            }
            function build(lens, n) {
                var count = new Uint16Array(16), offs = new Uint16Array(16), syms = new Uint16Array(n), i;
                for (i = 0; i < n; i++) count[lens[i]]++;
                count[0] = 0;
                for (i = 1; i < 15; i++) offs[i + 1] = offs[i] + count[i];
                for (i = 0; i < n; i++) if (lens[i]) syms[offs[lens[i]]++] = i;
                return { c: count, s: syms };
            }
            function sym(h) {
                var code = 0, first = 0, index = 0, len, cnt;
                for (len = 1; len <= 15; len++) {
                    code |= bits(1);
                    cnt = h.c[len];
                    if (code - cnt < first) return h.s[index + (code - first)];
                    index += cnt; first += cnt; first <<= 1; code <<= 1;
                }
                throw new Error("zip");
            }
            function codes(lh, dh) {
                var s, len, dist;
                for (;;) {
                    s = sym(lh);
                    if (s < 256) { if (op >= size) throw new Error("zip"); out[op++] = s; }
                    else if (s === 256) return;
                    else {
                        s -= 257;
                        if (s >= 29) throw new Error("zip");
                        len = LB[s] + bits(LE[s]);
                        s = sym(dh);
                        if (s >= 30) throw new Error("zip");
                        dist = DB[s] + bits(DE[s]);
                        if (dist > op || op + len > size) throw new Error("zip");
                        while (len--) { out[op] = out[op - dist]; op++; }
                    }
                }
            }
            var fixed = null, last, type, i;
            do {
                last = bits(1); type = bits(2);
                if (type === 0) {
                    bb = 0; bc = 0;
                    var L = src[ip] | src[ip + 1] << 8;
                    ip += 4;
                    if (ip + L > src.length || op + L > size) throw new Error("zip");
                    out.set(src.subarray(ip, ip + L), op); op += L; ip += L;
                } else if (type === 1) {
                    if (!fixed) {
                        var fl = new Uint8Array(288), fd = new Uint8Array(30);
                        for (i = 0; i < 288; i++) fl[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
                        for (i = 0; i < 30; i++) fd[i] = 5;
                        fixed = [build(fl, 288), build(fd, 30)];
                    }
                    codes(fixed[0], fixed[1]);
                } else if (type === 2) {
                    var nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, ord = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15], lens = new Uint8Array(320), ch;
                    for (i = 0; i < nc; i++) lens[ord[i]] = bits(3);
                    for (; i < 19; i++) lens[ord[i]] = 0;
                    ch = build(lens.subarray(0, 19), 19);
                    lens = new Uint8Array(320); i = 0;
                    while (i < nl + nd) {
                        var s2 = sym(ch), rep, v = 0;
                        if (s2 < 16) lens[i++] = s2;
                        else {
                            if (s2 === 16) { if (!i) throw new Error("zip"); v = lens[i - 1]; rep = 3 + bits(2); }
                            else if (s2 === 17) rep = 3 + bits(3);
                            else rep = 11 + bits(7);
                            if (i + rep > nl + nd) throw new Error("zip");
                            while (rep--) lens[i++] = v;
                        }
                    }
                    codes(build(lens.subarray(0, nl), nl), build(lens.subarray(nl, nl + nd), nd));
                } else throw new Error("zip");
            } while (!last);
            return out.subarray(0, op);
        }
        function u32(u, i) { return (u[i] | u[i + 1] << 8 | u[i + 2] << 16 | u[i + 3] << 24) >>> 0; }
        function u16(u, i) { return u[i] | u[i + 1] << 8; }
        function unzip(u) {
            var e = -1, i, n, off, out = [], total = 0, p, nameLen, ex, cm, method, csz, usz, flags, lo, name, data;
            for (i = u.length - 22; i >= 0 && i > u.length - 65600; i--) if (u[i] === 80 && u[i + 1] === 75 && u[i + 2] === 5 && u[i + 3] === 6) { e = i; break; }
            if (e < 0) throw new Error("zip");
            n = Math.min(u16(u, e + 10), 400); p = u32(u, e + 16);
            for (i = 0; i < n; i++) {
                if (p + 46 > u.length || u32(u, p) !== 0x02014b50) break;
                flags = u16(u, p + 8); method = u16(u, p + 10); csz = u32(u, p + 20); usz = u32(u, p + 24);
                nameLen = u16(u, p + 28); ex = u16(u, p + 30); cm = u16(u, p + 32); lo = u32(u, p + 42);
                name = utf8(u.subarray(p + 46, p + 46 + nameLen), 0, false);
                p += 46 + nameLen + ex + cm;
                if ((flags & 1) || usz === 0xFFFFFFFF || csz === 0xFFFFFFFF || /\/$/.test(name) || usz > 30000000) continue;
                if (!/\.(csv|txt)$/i.test(name) || /(^|\/)(lists|likes|deleted|orphaned|__macosx)\//i.test(name)) continue;
                total += usz;
                if (total > MAXOUT) break;
                if (lo + 30 > u.length || u32(u, lo) !== 0x04034b50) continue;
                off = lo + 30 + u16(u, lo + 26) + u16(u, lo + 28);
                if (method === 0) data = u.subarray(off, off + usz);
                else if (method === 8) { try { data = inflate(u, off, usz); } catch (x) { continue; } }
                else continue;
                out.push({ name: name, data: data });
            }
            return out;
        }
        function col(head, names) {
            for (var i = 0; i < names.length; i++) { var x = head.indexOf(names[i]); if (x >= 0) return x; }
            return -1;
        }
        function yr(v) { var m = /(\d{4})/.exec(String(v || "")), y = m ? +m[1] : 0; return y > 1870 && y < 2100 ? y : 0; }
        function nm(s) { return String(s || "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, MAXNAME); }
        function imdbId(s) { var m = /\btt\d{6,10}\b/.exec(String(s || "")); return m ? m[0] : ""; }
        function digits(s) { return String(s).replace(/[\u0660-\u0669]/g, function (c) { return c.charCodeAt(0) - 1632; }).replace(/[\u06f0-\u06f9]/g, function (c) { return c.charCodeAt(0) - 1776; }); }
        var SW = "season|saison|temporada|staffel|stagione|sezon|sezonul|seizoen|s\\u00e4song|s\\u00e6son|sesong|kausi|\\u00e9vad|\\u0441\\u0435\\u0437\\u043e\\u043d|\\u30b7\\u30fc\\u30ba\\u30f3|\\uc2dc\\uc98c|\\u0627\\u0644\\u0645\\u0648\\u0633\\u0645|\\u0645\\u0648\\u0633\\u0645";
        var PW = "part|partie|parte|teil|volume|vol|book|livre|libro|buch|kitap|cz\\u0119\\u015b\\u0107|chapter|chapitre|collection";
        var LW = "limited series|s\\u00e9rie limit\\u00e9e|miniserie|serie limitada|serie limitata|begrenzte serie|ograniczona seria|s\\u0131n\\u0131rl\\u0131 seri|s\\u00e9rie limitada|beperkte serie|\\u0627\\u0644\\u0645\\u0633\\u0644\\u0633\\u0644 \\u0627\\u0644\\u0645\\u062d\\u062f\\u0648\\u062f";
        var LAB = new RegExp("^(?:(?:" + SW + "|" + PW + ")\\s*\\.?\\s*\\d+|\\d+\\s*[\\.\\u00aa\\u00ba]?\\s*(?:" + SW + "|" + PW + ")|" + LW + ")$", "i");
        /* Netflix's "Show: Season 2: Episode name" in its languages (the label can be Staffel, Saison, Temporada...) */
        function netflixTitle(t) {
            var parts = digits(t).split(/\s*:\s+/), i;
            for (i = 1; i < parts.length - 1; i++) if (LAB.test(parts[i].trim())) return { show: parts.slice(0, i).join(": "), ep: parts.slice(i + 1).join(": ") };
            return null;
        }
        function newAcc() { return { m: {}, s: {}, l: {}, skip: { episodes: 0, other: 0, bad: 0, rated: 0, previews: 0, unknown: [] }, files: [], profiles: {}, lines: 0 }; }
        function addMovie(a, n, y, imdb) {
            var k = fold(n) + "|" + y;
            if (fold(n).length < 1) { a.skip.bad++; return; }
            if (a.m[k]) { if (imdb && !a.m[k][2]) a.m[k][2] = imdb; return; }
            a.m[k] = [n, y, imdb || ""];
        }
        function addList(a, n, y, kind, imdb) {
            var k = kind + fold(n) + "|" + y;
            if (fold(n).length < 1) { a.skip.bad++; return; }
            if (!a.l[k]) a.l[k] = [n, y, kind, imdb || ""];
        }
        function addSeries(a, n, y, imdb, sn, ep) {
            var k = fold(n), s = a.s[k];
            if (k.length < 1) { a.skip.bad++; return; }
            if (!s) s = a.s[k] = [n, y, imdb || "", [], [], {}];
            if (ep) { var ek = fold(ep); if (ek && !s[5][ek]) { s[5][ek] = 1; s[4].push(String(ep).slice(0, 120)); } }
            if (sn) { var nk = sn[0] + "x" + sn[1]; if (!s[5][nk]) { s[5][nk] = 1; s[3].push(sn); } }
        }
        function secs(t) { var m = /^(\d+):(\d+):(\d+)/.exec(String(t || "")); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : -1; }
        function typeOf(t) {
            t = String(t || "").toLowerCase().replace(/[\s_\-]/g, "");
            if (/^(movie|tvmovie|tvspecial|video|short|documentary|film)$/.test(t)) return "movie";
            if (/^(tvseries|tvminiseries|series|tvshow|miniseries|tvmini)$/.test(t)) return "series";
            if (/^tvepisode|^episode/.test(t)) return "episode";
            return "other";
        }
        function readCsv(a, name, text, opts) {
            var t = csv(text), h = t.head, rows = t.rows, base = String(name).toLowerCase().replace(/^.*[\\\/]/, ""), i, r, n, kind = "", c = {};
            if (!h.length) { a.skip.unknown.push(name); return; }
            c.name = col(h, ["name"]); c.lb = col(h, ["letterboxd uri"]); c.year = col(h, ["year", "release year"]); c.cst = col(h, ["const"]);
            c.title = col(h, ["title"]); c.date = col(h, ["date", "start time"]);
            if (c.name >= 0 && (c.lb >= 0 || c.year >= 0) && c.cst < 0) kind = /watchlist/.test(base) ? "lbl" : "lbw";
            else if (c.cst >= 0 && c.title >= 0) kind = "imdb";
            else if (c.title >= 0 && c.date >= 0 && h.length <= 12) kind = "nf";
            if (!kind) { a.skip.unknown.push(name); return; }
            a.files.push({ name: String(name).slice(0, 80), kind: kind === "lbl" ? "letterboxd watchlist" : kind === "lbw" ? "letterboxd" : kind === "imdb" ? "imdb" : "netflix", rows: rows.length });
            a.lines += rows.length;
            if (kind === "lbw" || kind === "lbl") {
                for (i = 0; i < rows.length; i++) {
                    r = rows[i]; n = nm(r[c.name]);
                    if (kind === "lbl") addList(a, n, yr(r[c.year]), "movie", ""); else addMovie(a, n, yr(r[c.year]), "");
                }
            } else if (kind === "imdb") {
                var ty = col(h, ["title type", "type"]), rated = col(h, ["your rating"]), isList = rated < 0 || /watchlist/.test(base), ty2;
                for (i = 0; i < rows.length; i++) {
                    r = rows[i]; n = nm(r[c.title]);
                    ty2 = ty >= 0 ? typeOf(r[ty]) : "movie";
                    if (ty2 === "episode") { a.skip.episodes++; continue; }
                    if (ty2 === "other") { a.skip.other++; continue; }
                    if (isList) addList(a, n, yr(r[c.year]), ty2, imdbId(r[c.cst]));
                    else if (ty2 === "movie") addMovie(a, n, yr(r[c.year]), imdbId(r[c.cst]));
                    else a.skip.rated++;
                }
            } else {
                var pf = col(h, ["profile name"]), du = col(h, ["duration"]), sv = col(h, ["supplemental video type"]), ti, p;
                for (i = 0; i < rows.length; i++) {
                    r = rows[i];
                    if (pf >= 0 && r[pf]) { p = nm(r[pf]); a.profiles[p] = 1; if (opts && opts.profile && p !== opts.profile) continue; }
                    if (sv >= 0 && r[sv]) { a.skip.previews++; continue; }
                    if (du >= 0 && secs(r[du]) >= 0 && secs(r[du]) < 120) { a.skip.previews++; continue; }
                    n = nm(r[c.title]);
                    ti = netflixTitle(n);
                    if (ti && fold(ti.show)) addSeries(a, nm(ti.show), 0, "", null, nm(ti.ep));
                    else addMovie(a, n, 0, "");
                }
            }
        }
        function vals(o) { var out = [], k; for (k in o) out.push(o[k]); return out; }
        /* files: [{ name, data: Uint8Array }]; opts: { profile } */
        function read(files, opts) {
            var a = newAcc(), list = [], i, f, u;
            for (i = 0; i < files.length; i++) {
                f = files[i]; u = f.data;
                if (u.length > 3 && u[0] === 80 && u[1] === 75) {
                    try { unzip(u).forEach(function (z) { list.push(z); }); } catch (e) { a.skip.unknown.push(f.name); }
                } else list.push(f);
            }
            list.slice(0, 400).forEach(function (z) { try { readCsv(a, z.name, decode(z.data), opts); } catch (e) { a.skip.unknown.push(z.name); } });
            return {
                movies: vals(a.m), list: vals(a.l), profiles: Object.keys(a.profiles).slice(0, 30), files: a.files, lines: a.lines, skip: a.skip,
                series: vals(a.s).map(function (s) { return [s[0], s[1], s[2], s[3], s[4]]; })
            };
        }
        return { read: read, fold: fold, csv: csv, decode: decode, unzip: unzip, netflixTitle: netflixTitle };
    }
    /*END HISTPARSER*/

    var P = histParser();

    /* ---------- what is kept: titles by name, in the profile's own list ---------- */
    // (synced with the account, as the other ticks: 8,000 titles are about 180 KB of the 1,800 KB an account may hold)
    var KEY = "impSeen", MAX_TITLES = 8000;
    function h2(s) {
        var a = 2166136261, b = 5381, i, c;
        for (i = 0; i < s.length; i++) { c = s.charCodeAt(i); a ^= c; a = Math.imul(a, 16777619); b = (Math.imul(b, 33) + c) | 0; }
        return (a >>> 0).toString(36) + "." + (b >>> 0).toString(36);
    }
    function h1(s) { var a = 2166136261, i; for (i = 0; i < s.length; i++) { a ^= s.charCodeAt(i); a = Math.imul(a, 16777619); } return a >>> 0; }
    function store() { var s = TV.load(KEY, null); return s && s.v === 1 ? s : null; }
    function yearOk(y, x) {
        var l = typeof y === "number" ? [y] : (y || []), i;
        if (!x) return true;
        for (i = 0; i < l.length; i++) if (!l[i] || Math.abs(l[i] - x) <= 1) return true;
        return !l.length;
    }
    // is this movie (or this episode of this series) ticked from an imported file; read by TV.data.watched
    function seen(item, ep) {
        var s = store(), k, e, n, nk;
        if (!s || !item) return false;
        k = h2(P.fold(item.title || item.name));
        if (!ep) return item.kind === "movie" && s.m[k] !== undefined && yearOk(s.m[k], item.year);
        if (item.kind !== "series" || !(e = s.s[k]) || !yearOk(e.y, item.year)) return false;
        n = (+ep.season) * 1000 + (+ep.episode);
        if (e.n && e.n.indexOf(n) >= 0) return true;
        nk = ep.name || ep.title;
        return !!(nk && e.e && e.e.indexOf(h1(P.fold(nk))) >= 0);
    }
    // a tick taken off by hand (TV.data.markWatched off) is taken off here too
    function untick(item, eps) {
        var s = store(), k, e, ch = false;
        if (!s || !item) return;
        k = h2(P.fold(item.title || item.name));
        if (item.kind === "movie") { if (s.m[k] !== undefined && yearOk(s.m[k], item.year)) { delete s.m[k]; ch = true; } }
        else if (s.s[k] && eps && eps.length) {
            e = s.s[k];
            eps.forEach(function (ep) {
                var n = (+ep.season) * 1000 + (+ep.episode), at = e.n ? e.n.indexOf(n) : -1, nm = ep.name || ep.title, j;
                if (at >= 0) { e.n.splice(at, 1); ch = true; }
                if (nm && e.e && (j = e.e.indexOf(h1(P.fold(nm)))) >= 0) { e.e.splice(j, 1); ch = true; }
            });
        }
        if (ch) TV.save(KEY, s);
    }
    function count() { var s = store(); return s ? Object.keys(s.m).length + Object.keys(s.s).length : 0; }

    /* ---------- the work, a slice at a time (a 2018 TV must not freeze on 10,000 lines) ---------- */
    function slices(n, step, fn, progress, cancelled) {
        return new Promise(function (resolve) {
            var i = 0;
            (function run() {
                var t0 = Date.now();
                if (cancelled()) { resolve(false); return; }
                while (i < n && Date.now() - t0 < 18) { var to = Math.min(n, i + step); fn(i, to); i = to; }
                if (progress) progress(i, n);
                if (i < n) setTimeout(run, 8); else resolve(true);
            })();
        });
    }
    function catalogReady() { return !!(D.catalog && D.catalog()); }
    function matchKind(kind, refs, progress, cancelled) {
        // titles of the playlists, by name and year (no network); found: true on each ref the catalog has
        var kindName = kind === "series" ? "series" : "movies";
        refs.forEach(function (r) { r.f = 0; });
        if (!catalogReady()) return Promise.resolve();
        var STEP = 150, i;
        return new Promise(function (resolve) {
            i = 0;
            (function next() {
                if (cancelled() || i >= refs.length) { resolve(); return; }
                var part = refs.slice(i, i + STEP), out = [];
                D.findTitles(kindName, part, true, out).then(function () {
                    out.forEach(function (r) { r.f = 1; });
                    i += STEP;
                    if (progress) progress(Math.min(i, refs.length), refs.length);
                    setTimeout(next, 4);
                }, function () { i += STEP; setTimeout(next, 4); });
            })();
        });
    }

    /* ---------- a plan: what would be written, shown before anything is ---------- */
    function plan(data, ui) {
        var s = store() || { v: 1, m: {}, s: {} }, movies = (data.movies || []).slice(0, MAX_TITLES), series = (data.series || []).slice(0, MAX_TITLES), list = (data.list || []).slice(0, 5000);
        var p = { data: data, mv: movies.length, sv: series.length, mFound: 0, sFound: 0, newM: 0, newS: 0, already: 0, miss: [], lFound: [], lMiss: [], lIn: 0, unread: 0, epNames: 0, epNums: 0 };
        var mrefs = movies.map(function (m) { return { t: m[0], y: m[1], k: h2(P.fold(m[0])), a: m }; });
        var srefs = series.map(function (m) { return { t: m[0], y: m[1], k: h2(P.fold(m[0])), a: m }; });
        var lm = list.filter(function (l) { return l[2] !== "series"; }).map(function (l) { return { t: l[0], y: l[1], a: l }; });
        var ls = list.filter(function (l) { return l[2] === "series"; }).map(function (l) { return { t: l[0], y: l[1], a: l }; });
        var total = mrefs.length + srefs.length + lm.length + ls.length, done = 0;
        function prog(n) { ui.progress(done + n, total); }
        return matchKind("movies", mrefs, prog, ui.cancelled).then(function () { done += mrefs.length; return matchKind("series", srefs, prog, ui.cancelled); })
            .then(function () { done += srefs.length; return matchKind("movies", lm, prog, ui.cancelled); })
            .then(function () { done += lm.length; return matchKind("series", ls, prog, ui.cancelled); })
            .then(function () {
                if (ui.cancelled()) return null;
                mrefs.forEach(function (r) {
                    var have = s.m[r.k] !== undefined && yearOk(s.m[r.k], r.y);
                    if (have) p.already++; else p.newM++;
                    if (r.f) p.mFound++; else p.miss.push(r.t + (r.y ? " (" + r.y + ")" : ""));
                });
                srefs.forEach(function (r) {
                    var e = s.s[r.k], a = r.a, fresh = false, haveAll = !!e;
                    (a[3] || []).forEach(function (x) { p.epNums++; if (!e || !e.n || e.n.indexOf(x[0] * 1000 + x[1]) < 0) { fresh = true; } });
                    (a[4] || []).forEach(function (x) { p.epNames++; if (!e || !e.e || e.e.indexOf(h1(P.fold(x))) < 0) fresh = true; });
                    if (fresh || !haveAll) p.newS++; else p.already++;
                    if (r.f) p.sFound++; else p.miss.push(r.t + (r.y ? " (" + r.y + ")" : ""));
                });
                [lm, ls].forEach(function (g) { g.forEach(function (r) { if (r.f) p.lFound.push(r); else p.lMiss.push(r.t + (r.y ? " (" + r.y + ")" : "")); }); });
                p.unread = (data.skip && (data.skip.bad || 0)) || 0;
                return p;
            });
    }

    /* ---------- writing it: the ticks by name and My List, from the plan ---------- */
    function apply(p, ui) {
        var s = store() || { v: 1, m: {}, s: {} }, data = p.data, movies = (data.movies || []).slice(0, MAX_TITLES), series = (data.series || []).slice(0, MAX_TITLES), added = 0, listed = 0;
        // two files of 8,000 titles at most: the account holds 1,800 KB in all (tools/account/worker.js MAX_BLOB)
        if (Object.keys(s.m).length + Object.keys(s.s).length > MAX_TITLES * 1.5) { movies = movies.slice(0, 500); series = series.slice(0, 500); TV.log("import: the list of brought titles is nearly full"); }
        return slices(movies.length, 400, function (a, b) {
            for (var i = a; i < b; i++) {
                var m = movies[i], k = h2(P.fold(m[0])), cur = s.m[k];
                if (cur === undefined) { s.m[k] = m[1] || 0; added++; }
                else if (m[1] && !yearOk(cur, m[1])) { s.m[k] = [].concat(cur, m[1]); added++; }
            }
        }, ui.progress, ui.cancelled).then(function (ok) {
            if (!ok) return false;
            return slices(series.length, 200, function (a, b) {
                for (var i = a; i < b; i++) {
                    var m = series[i], k = h2(P.fold(m[0])), e = s.s[k] || (s.s[k] = { y: m[1] || 0, n: [], e: [] }), fresh = false;
                    (m[3] || []).forEach(function (x) { var n = (+x[0]) * 1000 + (+x[1]); if (n > 0 && e.n.indexOf(n) < 0) { e.n.push(n); fresh = true; } });
                    (m[4] || []).forEach(function (x) { var n = h1(P.fold(x)); if (e.e.indexOf(n) < 0) { e.e.push(n); fresh = true; } });
                    if (fresh) added++;
                }
            }, ui.progress, ui.cancelled);
        }).then(function (ok) {
            if (!ok) return false;
            TV.save(KEY, s);
            // the same titles in the Cinema Passport (js/passport.js)
            if (TV.passport) try { TV.passport.took(movies.map(function (m) { return { t: m[0], y: m[1] }; }), series.map(function (m) { return { t: m[0], y: m[1], n: Math.max((m[3] || []).length, (m[4] || []).length) }; })); } catch (e) { TV.log("import: passport: " + e.message); }
            if (D.ticksChanged) D.ticksChanged();
            // My List: the watchlist titles the playlists have (a title already there stays as it is; a kids profile never gets what is hidden from it)
            var items = [], seenIds = {};
            return findLists(p, ui).then(function (found) {
                found.forEach(function (x) { if (x && !seenIds[x.id] && !D.isHidden(x)) { seenIds[x.id] = 1; items.push(x); } });
                return slices(items.length, 10, function (a, b) {
                    for (var i = a; i < b; i++) if (!D.inMyList(items[i].id)) { D.toggleMyList(items[i].id); listed++; }
                }, ui.progress, ui.cancelled);
            });
        }).then(function (ok) { return ok === false ? null : { added: added, listed: listed }; });
    }
    function findLists(p, ui) {
        var lm = (p.data.list || []).filter(function (l) { return l[2] !== "series"; }).map(function (l) { return { t: l[0], y: l[1] }; });
        var ls = (p.data.list || []).filter(function (l) { return l[2] === "series"; }).map(function (l) { return { t: l[0], y: l[1] }; });
        var out = [];
        if (!catalogReady()) return Promise.resolve(out);
        function run(kind, refs) {
            return new Promise(function (resolve) {
                var i = 0;
                (function next() {
                    if (ui.cancelled() || i >= refs.length) { resolve(); return; }
                    D.findTitles(kind, refs.slice(i, i + 150), true).then(function (f) { f.forEach(function (x) { out.push(x); }); i += 150; setTimeout(next, 4); }, function () { i += 150; setTimeout(next, 4); });
                })();
            });
        }
        return run("movies", lm).then(function () { return run("series", ls); }).then(function () { return out; });
    }

    /* ---------- the dialogs ---------- */
    function fmt(n) { try { return Number(n).toLocaleString(TV.locale); } catch (e) { return String(n); } }
    function busy(title, text) {
        var node = el("div", "imp__busy"), msg = el("div", "imp__msg"), bar = el("div", "imp__bar"), fill = el("i", ""), c = false, close;
        bar.appendChild(fill); node.appendChild(msg); node.appendChild(bar);
        msg.textContent = text || "";
        close = TV.alert({ title: title, node: node, buttons: [{ label: T("Cancel") }], onCancel: function () { c = true; }, });
        return {
            cancelled: function () { return c; },
            text: function (t) { msg.textContent = t; },
            progress: function (a, b) { fill.style.transform = "scaleX(" + (b ? Math.min(1, a / b) : 0) + ")"; msg.textContent = T("{a} of {b}", { a: fmt(a), b: fmt(b) }); },
            close: function () { c = true; try { close(); } catch (e) {} }
        };
    }
    function listPage(title, names, back) {
        var items = names.slice(0, 300).map(function (n) { return { label: n, run: back }; });
        if (names.length > 300) items.push({ label: T("and {n} more", { n: fmt(names.length - 300) }), run: back });
        TV.menu(title, items, { onCancel: back });
    }
    function review(data) {
        var ui = busy(T("Bring Your History"), T("Looking in your playlists..."));
        if (data.profiles && data.profiles.length > 1 && !data.profile) { ui.close(); chooseProfile(data); return; }
        plan(data, ui).then(function (p) {
            ui.close();
            if (!p) return;
            var n = p.mv + p.sv + (data.list || []).length;
            if (!n) { TV.alert({ title: T("Nothing to Add"), message: T("No movie or series was found in this file. Is it the file the other service gave you?"), buttons: [{ label: T("OK") }] }); return; }
            var node = el("div", "imp__sum"), notFound = p.miss.length + p.lMiss.length;
            function line(t) { var d = el("div", "imp__line"); d.textContent = t; node.appendChild(d); }
            if (p.mv || p.sv) line(T("Found in your playlists: {m} movies, {s} series.", { m: fmt(p.mFound), s: fmt(p.sFound) }));
            if (catalogReady()) { if (p.miss.length) line(T("Not in your playlists: {n}. They are kept, and ticked if a playlist has them later.", { n: fmt(p.miss.length) })); }
            else line(T("Your playlists are still loading: everything is kept, and ticked when they have the titles."));
            if (p.already && !p.newM && !p.newS) line(T("Everything in this file is already here."));
            else if (p.already) line(T("{n} are already here and stay as they are.", { n: fmt(p.already) }));
            if ((data.list || []).length) line(T("Watchlist: {a} for My List, {b} not in your playlists.", { a: fmt(p.lFound.length), b: fmt(p.lMiss.length) }));
            if (data.skip && (data.skip.episodes || data.skip.rated)) line(T("Left out: {n} episodes and rated series, which say nothing about what you watched.", { n: fmt((data.skip.episodes || 0) + (data.skip.rated || 0)) }));
            if (p.unread) line(T("{n} lines could not be read.", { n: fmt(p.unread) }));
            function show() {
                var buttons = [{ label: T("Add"), run: function () { write(p); } }];
                if (notFound) buttons.push({ label: T("Not Found"), run: function () { listPage(T("Not Found"), p.miss.concat(p.lMiss), show); } });
                buttons.push({ label: T("Cancel") });
                TV.alert({ title: T("{n} titles in this file", { n: fmt(n) }), node: node, buttons: buttons });
            }
            show();
        });
    }
    function write(p) {
        var ui = busy(T("Bring Your History"), T("Writing..."));
        apply(p, ui).then(function (r) {
            ui.close();
            if (!r) { TV.toast(T("Stopped. What was written stays; the rest can be added again.")); return; }
            TV.toast(r.listed ? T("{a} ticks added, {b} in My List", { a: fmt(r.added), b: fmt(r.listed) }) : T("{a} ticks added", { a: fmt(r.added) }), true);
        }, function (e) { ui.close(); TV.log("imports: " + (e && e.message)); TV.toast(T("It did not work."), true); });
    }
    function chooseProfile(data) {
        TV.menu(T("Which profile of the file?"), data.profiles.map(function (n) { return { label: n, run: function () { data.profile = n; if (data.again) data.again(n); } }; }));
    }

    /* ---------- how the file arrives ---------- */
    var b64u = function (a) { var s = "", i; a = new Uint8Array(a); for (i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
    var unb64u = function (s) { s = String(s).replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; var b = atob(s), a = new Uint8Array(b.length), i; for (i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
    function idOf(key, i) { return crypto.subtle.digest("SHA-256", new TextEncoder().encode("apl-tv-hist-id:" + key + ":" + i)).then(function (h) { return b64u(new Uint8Array(h)); }); }
    function openBox(keyObj, w) {
        var p = String(w).split(".");
        return crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(p[0]) }, keyObj, unb64u(p[1])).then(function (b) { return new TextDecoder("utf-8").decode(new Uint8Array(b)); });
    }
    function canPhone() { return !!(global.crypto && global.crypto.subtle && global.TextEncoder && global.TextDecoder && TV.account && TV.account.server && TV.qr); }
    function canFile() { return TV.DESKTOP || TV.WEB || (TV.ANDROID && TV.TOUCH) || TV.IOS; }

    // the QR code, then the boxes the phone leaves at the server (chunk 0 says how many there are)
    function viaPhone() {
        var key = b64u(crypto.getRandomValues(new Uint8Array(16))), dead = false, tries = 0, box = el("div", "alert__qr"), got = [], total = 0, aesKey = null, close;
        var url = TV.account.server() + "/history#" + key;
        box.appendChild(TV.qr.canvas(url, 360));
        close = TV.alert({ title: T("Bring Your History"), node: box,
            message: T("Scan this code with your phone. Choose the file your other service gave you: it is read on the phone, and only a list of titles goes to this screen, locked with a key only this code holds."),
            buttons: [{ label: T("Cancel"), run: function () { dead = true; } }], onCancel: function () { dead = true; } });
        function get(i) {
            return idOf(key, i).then(function (id) { return TV.fetchJSON(TV.account.server() + "/v1/move/" + id, { timeout: 12000, noProxy: true }); }).then(function (j) { return openBox(aesKey, j.data); });
        }
        function done() {
            dead = true;
            try { close(); } catch (e) {}
            var data;
            try { data = JSON.parse(got.join("")); } catch (e) { TV.toast(T("The file did not arrive whole. Try again."), true); return; }
            if (!data || typeof data !== "object") return;
            review(sanitize(data));
        }
        function more(i) {
            if (dead) return;
            get(i).then(function (t) {
                var m = /^(\d+)\/(\d+)\|/.exec(t);
                if (!m || +m[1] !== i) throw new Error("order");
                total = Math.min(40, +m[2]); got.push(t.slice(m[0].length));
                if (i + 1 >= total) done(); else more(i + 1);
            }, function (e) {
                if (dead) return;
                if (++tries > 400) { dead = true; try { close(); } catch (x) {} TV.toast(T("The code expired. Start again."), true); return; }
                setTimeout(function () { more(i); }, 3000);
            });
        }
        crypto.subtle.importKey("raw", unb64u(key), "AES-GCM", false, ["decrypt"]).then(function (k) { aesKey = k; more(0); });
    }
    // what comes from the outside is never trusted: a short list of strings and numbers, cut to size
    function s(v, n) { return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, n || 160) : ""; }
    function y(v) { v = +v; return v > 1870 && v < 2100 ? Math.floor(v) : 0; }
    function sanitize(d) {
        var out = { movies: [], series: [], list: [], profiles: [], skip: { episodes: 0, rated: 0, bad: 0 } };
        (Array.isArray(d.movies) ? d.movies : []).slice(0, MAX_TITLES).forEach(function (m) { if (Array.isArray(m) && s(m[0])) out.movies.push([s(m[0]), y(m[1]), /^tt\d{6,10}$/.test(m[2]) ? m[2] : ""]); });
        (Array.isArray(d.series) ? d.series : []).slice(0, MAX_TITLES).forEach(function (m) {
            if (!Array.isArray(m) || !s(m[0])) return;
            var nums = [], names = [];
            (Array.isArray(m[3]) ? m[3] : []).slice(0, 3000).forEach(function (x) { if (Array.isArray(x) && +x[0] >= 0 && +x[0] < 200 && +x[1] > 0 && +x[1] < 2000) nums.push([Math.floor(+x[0]), Math.floor(+x[1])]); });
            (Array.isArray(m[4]) ? m[4] : []).slice(0, 3000).forEach(function (x) { if (s(x, 120)) names.push(s(x, 120)); });
            out.series.push([s(m[0]), y(m[1]), "", nums, names]);
        });
        (Array.isArray(d.list) ? d.list : []).slice(0, 5000).forEach(function (m) { if (Array.isArray(m) && s(m[0])) out.list.push([s(m[0]), y(m[1]), m[2] === "series" ? "series" : "movie", ""]); });
        (Array.isArray(d.profiles) ? d.profiles : []).slice(0, 30).forEach(function (n) { if (s(n, 60)) out.profiles.push(s(n, 60)); });
        if (d.skip && typeof d.skip === "object") ["episodes", "rated", "bad"].forEach(function (k) { out.skip[k] = Math.min(1e6, Math.max(0, Math.floor(+d.skip[k] || 0))); });
        return out;
    }
    function fromFile() {
        var inp = document.createElement("input");
        inp.type = "file"; inp.multiple = true; inp.accept = ".csv,.zip,.txt,text/csv,application/zip";
        inp.onchange = function () {
            var fl = inp.files ? [].slice.call(inp.files, 0, 40) : [], files = [], left = fl.length;
            if (!left) return;
            fl.forEach(function (f) {
                if (f.size > 60000000) { left--; return; }
                var rd = new FileReader();
                rd.onload = function () { files.push({ name: f.name, data: new Uint8Array(rd.result) }); if (!--left) go(files); };
                rd.onerror = function () { if (!--left) go(files); };
                rd.readAsArrayBuffer(f);
            });
            if (!left) go(files);
        };
        inp.click();
        function go(files, profile) {
            if (!files.length) { TV.toast(T("This file could not be read."), true); return; }
            var r = P.read(files, { profile: profile });
            r.again = function (n) { go(files, n); };
            if (!r.files.length) { TV.alert({ title: T("Nothing to Add"), message: T("This is not a file of Letterboxd, Netflix or IMDb. Choose the file the other service gave you."), buttons: [{ label: T("OK") }] }); return; }
            r.profile = profile || "";
            review(sanitizeRead(r));
        }
    }
    function sanitizeRead(r) { var o = sanitize(r); o.profiles = r.profiles || []; o.again = r.again; o.profile = r.profile; o.skip = { episodes: r.skip.episodes, rated: r.skip.rated, bad: r.skip.bad }; return o; }

    /* ---------- Settings > Bring Your History ---------- */
    function open() {
        var items = [];
        if (canPhone()) items.push({ label: T("From My Phone"), icon: "phone", run: viaPhone });
        if (canFile()) items.push({ label: T("Choose a File"), icon: "upload", run: fromFile });
        if (count()) items.push({ label: T("Forget What Was Brought"), icon: "trash", danger: true, run: function () {
            TV.alert({ title: T("Forget What Was Brought?"), message: T("The ticks that came from files go. What you marked yourself stays."), buttons: [{ label: T("Cancel") },
                { label: T("Forget"), danger: true, run: function () { TV.save(KEY, null); if (TV.watchlog) TV.watchlog.imported("file", []); if (D.ticksChanged) D.ticksChanged(); TV.toast(T("Done")); } }] }); } });
        TV.menu(T("Bring Your History"), items);
    }

    TV.imports = { open: open, available: function () { return !TV.profiles.isKid() && (canPhone() || canFile()); }, seen: seen, untick: untick, count: count, parser: P, plan: plan, apply: apply, sanitize: sanitize, review: review };
})(window);

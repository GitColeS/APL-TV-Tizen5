/* ============================================================
   readers.js: (2.5.9) the package without a helper (tools/make-samsung.py, js/nohelper.js): what service/service.js does with
   big files, done here. A TV guide (XMLTV, .gz or not, tens of MB unpacked) and a provider's lists (get_vod_streams:
   50 to 150 MB of JSON) are read piece by piece as they arrive, never whole in memory, in a Worker, so the screen
   answers keys meanwhile. Where a Worker can't start, the same code runs on the page, 8 ms at a time.
   Only in Samsung's store package (samsung/js): the other versions of APL TV don't have this file.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV;
    if (!TV || !TV.NO_HELPER) return;

    /* ---------- the reader itself: one function, alone (its text is the Worker's) ----------
       It is given messages and gives messages:
         in:  { t: "start", mode: "guide" | "match" | "list" | "raw", ... }, { t: "data", b: ArrayBuffer }, { t: "want", ids },
              { t: "end" }
         out: { t: "ack", n } (bytes read), { t: "names", s } (a guide's channels: which ones? the reading waits for
              "want"), { t: "rows", s, ids | n }, { t: "done", ... }, { t: "fail", why } */
    function reader(post) {
        /* ---- gzip (RFC 1951 and 1952), read as it comes: Chromium has DecompressionStream since 80 only, Samsung's TVs of
           2021 have 76 ---- */
        function inflater() {
            var WIN = 32768, OUT = 262144, buf = new Uint8Array(0), ip = 0, bits = 0, nb = 0, mode = 0, last = false, left = 0,
                out = new Uint8Array(WIN + OUT + 300), op = WIN, lit = null, dist = null, short = false, total = 0, members = 0;
            var LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258],
                LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0],
                DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577],
                DX = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13],
                ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
            var fixedL = null, fixedD = null;
            function bad(w) { throw new Error("gzip: " + w); }
            // n bits wanted (15 at most: 22 held at most); past what has come, zeros, and "short" says so
            function fill(n) { while (nb < n) { if (ip < buf.length) bits |= buf[ip++] << nb; else short = true; nb += 8; } }
            function take(n) { if (!n) return 0; fill(n); var v = bits & ((1 << n) - 1); bits >>>= n; nb -= n; return v; }
            /* A Huffman code: its symbols of 10 bits or less found at once in a table, the longer ones bit by bit */
            function code(len, n) {
                var c = new Uint16Array(16), off = new Uint16Array(16), s = new Uint16Array(n), t = new Uint16Array(1024), i, l, k = 0, next = [];
                for (i = 0; i < n; i++) c[len[i]]++;
                c[0] = 0;
                for (l = 1; l < 16; l++) { off[l] = off[l - 1] + c[l - 1]; k = (k + c[l - 1]) << 1; next[l] = k; }
                for (i = 0; i < n; i++) {
                    l = len[i];
                    if (!l) continue;
                    s[off[l]++] = i;
                    k = next[l]++;
                    if (l > 10) continue;
                    var r = 0, b;
                    for (b = 0; b < l; b++) { r = (r << 1) | (k & 1); k >>= 1; }
                    for (; r < 1024; r += 1 << l) t[r] = (i << 4) | l;
                }
                return { c: c, s: s, t: t };
            }
            function sym(h) {
                fill(15);
                var e = h.t[bits & 1023], l;
                if (e) { l = e & 15; bits >>>= l; nb -= l; return e >> 4; }
                var k = 0, first = 0, at = 0, b = bits, n;
                for (l = 1; l < 16; l++) {
                    k |= b & 1; b >>>= 1; n = h.c[l];
                    if (k - n < first) { bits >>>= l; nb -= l; return h.s[at + k - first]; }
                    at += n; first = (first + n) << 1; k <<= 1;
                }
                return short ? 0 : bad("a wrong code");
            }
            function dynamic() {
                var nl = take(5) + 257, nd = take(5) + 1, nc = take(4) + 4, len = new Uint8Array(320), i, s, p, r;
                for (i = 0; i < nc; i++) len[ORDER[i]] = take(3);
                if (short) return false;
                var h = code(len.subarray(0, 19), 19);
                len = new Uint8Array(320); i = 0;
                while (i < nl + nd) {
                    s = sym(h);
                    if (s < 16) { len[i++] = s; if (short) return false; continue; }
                    p = 0;
                    if (s === 16) { if (!i) bad("a wrong table"); p = len[i - 1]; r = 3 + take(2); }
                    else r = s === 17 ? 3 + take(3) : 11 + take(7);
                    if (short) return false;
                    if (i + r > nl + nd) bad("a wrong table");
                    while (r--) len[i++] = p;
                }
                lit = code(len.subarray(0, nl), nl); dist = code(len.subarray(nl, nl + nd), nd);
                return true;
            }
            function fixed() {
                if (!fixedL) {
                    var l = new Uint8Array(288), i;
                    for (i = 0; i < 288; i++) l[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
                    fixedL = code(l, 288);
                    for (i = 0, l = new Uint8Array(30); i < 30; i++) l[i] = 5;
                    fixedD = code(l, 30);
                }
                lit = fixedL; dist = fixedD;
            }
            function header() {
                var p = ip, n = buf.length, f, x;
                if (n - p < 10) return false;
                if (buf[p] !== 31 || buf[p + 1] !== 139) { if (members) { ip = n; mode = 5; return true; } bad("not a gzip file"); }
                if (buf[p + 2] !== 8) bad("another compression");
                f = buf[p + 3]; p += 10;
                if (f & 4) { if (n - p < 2) return false; p += 2 + (buf[p] | buf[p + 1] << 8); }
                for (x = 8; x <= 16; x += 8) if (f & x) { while (p < n && buf[p]) p++; p++; }
                if (f & 2) p += 2;
                if (p > n) return false;
                ip = p; mode = 1; total = 0;
                return true;
            }
            function give() {
                var o = out.slice(WIN, op);
                total = (total + op - WIN) >>> 0;
                out.copyWithin(0, op - WIN, op); op = WIN;
                return o;
            }
            return {
                put: function (u) {
                    if (ip >= buf.length) buf = u;
                    else { var b = new Uint8Array(buf.length - ip + u.length); b.set(buf.subarray(ip)); b.set(u, buf.length - ip); buf = b; }
                    ip = 0;
                },
                // a piece of what it holds, or null: more is needed
                next: function () {
                    var s0, s1, s2, s, n, d, k, end = WIN + OUT;
                    for (;;) {
                        if (op >= end) return give();
                        if (mode === 3) {
                            for (;;) {
                                if (op >= end) return give();
                                s0 = ip; s1 = bits; s2 = nb; short = false;
                                s = sym(lit);
                                if (s < 256) { if (short) break; out[op++] = s; continue; }
                                if (s === 256) { if (short) break; mode = last ? 4 : 1; break; }
                                s -= 257;
                                if (s > 28) { if (short) break; bad("a wrong length"); }
                                n = LB[s] + take(LX[s]);
                                d = sym(dist);
                                if (d > 29) { if (short) break; bad("a wrong distance"); }
                                d = DB[d] + take(DX[d]);
                                if (short) break;
                                k = op - d;
                                if (k < 0) bad("a wrong distance");
                                while (n--) out[op++] = out[k++];
                            }
                            if (!short) continue;
                            ip = s0; bits = s1; nb = s2;
                            return op > WIN ? give() : null;
                        }
                        if (mode === 2) {
                            n = Math.min(left, buf.length - ip, end - op);
                            if (n) { out.set(buf.subarray(ip, ip + n), op); ip += n; op += n; left -= n; }
                            if (!left) { mode = last ? 4 : 1; continue; }
                            if (op >= end) continue;
                            return op > WIN ? give() : null;
                        }
                        if (mode === 0) { if (!header()) return null; continue; }
                        if (mode === 5) return null;
                        s0 = ip; s1 = bits; s2 = nb; short = false;
                        if (mode === 1) {
                            last = !!take(1); k = take(2);
                            if (k === 0) {
                                bits >>>= nb & 7; nb -= nb & 7;
                                n = take(8) | take(8) << 8; d = take(8) | take(8) << 8;
                                if (!short) { if (n !== (~d & 65535)) bad("a wrong block"); left = n; mode = 2; ip -= nb >> 3; bits = 0; nb = 0; }
                            } else if (k === 1) { if (!short) { fixed(); mode = 3; } }
                            else if (k === 2) { if (!short && dynamic()) mode = 3; }
                            else if (!short) bad("a wrong block");
                        } else {                                  // the end of a file: its sum (not checked) and its length
                            bits >>>= nb & 7; nb -= nb & 7; ip -= nb >> 3; bits = 0; nb = 0;
                            if (buf.length - ip < 8) { short = true; s0 = ip; s1 = 0; s2 = 0; }
                            else {
                                if (op > WIN) return give();
                                n = (buf[ip + 4] | buf[ip + 5] << 8 | buf[ip + 6] << 16 | buf[ip + 7] << 24) >>> 0;
                                if (n !== total) bad("not whole");
                                ip += 8; members++; mode = 0; last = false;
                            }
                        }
                        if (short) { ip = s0; bits = s1; nb = s2; return op > WIN ? give() : null; }
                    }
                },
                whole: function () { return members > 0 && (mode === 0 || mode === 5); }
            };
        }

        /* ---- XMLTV: the words of service.js (epLine, withEp, progPic, decodeXml, xmltvTime, compact) ---- */
        function pad2(n) { return n < 10 ? "0" + n : String(n); }
        function decodeXml(s) {
            s = String(s || "");
            if (s.indexOf("&") < 0 && s.indexOf("<!") < 0) return s.trim();
            return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&(amp|lt|gt|quot|apos|#(\d+)|#x([0-9a-f]+));/gi, function (m, n, d, h) {
                if (d || h) { var c = parseInt(d || h, d ? 10 : 16); return c > 65535 ? String.fromCharCode(55296 + ((c - 65536) >> 10), 56320 + ((c - 65536) & 1023)) : String.fromCharCode(c); }
                return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[n.toLowerCase()];
            }).trim();
        }
        function epLine(inner, title) {
            if (inner.indexOf("<episode-num") < 0 && inner.indexOf("<sub-title") < 0) return "";
            var sub = decodeXml((inner.match(/<sub-title[^>]*>([\s\S]*?)<\/sub-title>/) || [])[1]), num = "";
            var on = decodeXml((inner.match(/<episode-num[^>]*system="onscreen"[^>]*>([\s\S]*?)<\/episode-num>/) || [])[1]);
            if (on && on.length <= 24) num = on;
            else {
                var ns = (inner.match(/<episode-num[^>]*system="xmltv_ns"[^>]*>([\s\S]*?)<\/episode-num>/) || [])[1];
                var p = ns ? String(ns).replace(/\s/g, "").split(".") : [];
                var s = parseInt((p[0] || "").split("/")[0], 10), e = parseInt((p[1] || "").split("/")[0], 10);
                if (e >= 0) num = (s >= 0 ? "S" + pad2(s + 1) : "") + "E" + pad2(e + 1);
                else if (s >= 0) num = "S" + pad2(s + 1);
            }
            if (sub && sub === title) sub = "";
            return [num, sub].filter(Boolean).join(" \u00b7 ");
        }
        function withEp(inner, title, desc) { var ep = epLine(inner, title); return (ep ? ep + (desc ? "\n" + desc : "") : desc).slice(0, 320); }
        function progPic(inner) {
            var url = "";
            if (inner.indexOf("<image") >= 0) {
                var bd = inner.match(/<image\b[^>]*\btype="backdrop"[^>]*>\s*([^<\s]+)\s*<\/image>/) || inner.match(/<image\b[^>]*\borient="L"[^>]*>\s*([^<\s]+)\s*<\/image>/);
                if (bd) url = bd[1];
            }
            if (!url && inner.indexOf("<icon") >= 0) url = (inner.match(/<icon[^>]*src="([^"]*)"/) || [])[1] || "";
            url = url ? decodeXml(url) : "";
            if (inner.indexOf("themoviedb") >= 0) {
                var tm = inner.match(/<episode-num[^>]*system="themoviedb(?:\.org)?"[^>]*>\s*(movie|tv)\/(\d+)/i);
                if (tm) url += "\ntmdb:" + tm[1].toLowerCase() + "/" + tm[2];
            }
            // its genre and its age rating, for the Guide's header (js/epg.js factsOf)
            var cat = inner.match(/<category[^>]*>\s*([^<\s][^<]{0,59})<\/category>/), age = inner.match(/<rating[^>]*>\s*<value>\s*([^<\s][^<]{0,11})<\/value>/);
            if (cat) url += "\ncat:" + decodeXml(cat[1]).trim();
            if (age) url += "\nage:" + decodeXml(age[1]).trim();
            if (isNew(inner)) url += "\nnew";
            return url;
        }
        function isNew(inner) { return /<new\s*\/?>/.test(inner); }
        function xmltvTime(s) {
            var m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/.exec(s || "");
            if (!m) return 0;
            var t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
            if (m[7]) t -= (m[7].charAt(0) === "-" ? -1 : 1) * ((+m[7].slice(1, 3)) * 60 + (+m[7].slice(3, 5))) * 60000;
            return t;
        }
        // a channel's name in letters and digits (js/epg.js and service.js have the same one)
        function compact(s) {
            s = String(s || "").toLowerCase();
            try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
            s = s.replace(/^\s*[a-z]{2,3}\s*[-|:]\s+/, "");
            return s.replace(/\b(uhd|fhd|hd|sd|4k|hevc|h265|raw|backup|\d{3,4}p)\b/g, " ").replace(/\+/g, "plus").replace(/[^a-z0-9]+/g, "");
        }
        function attr(tag, name) {
            var m = new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')").exec(tag);
            return m ? decodeXml(m[1] !== undefined ? m[1] : m[2]) : "";
        }
        var CH = /\bchannel\s*=\s*(?:"([^"]*)"|'([^']*)')/, ST = /\bstart\s*=\s*["']([^"']*)/, SP = /\bstop\s*=\s*["']([^"']*)/;

        /* A guide's programmes, for the channels asked only.
           "guide": the page is told the file's channels and says which ones to keep; their programmes come back as JSON texts
           of 100 channels at most, let go as soon as sent (o.room: past it, the plots are left out).
           "match": the channels whose name, compacted, is in o.names ("#id:" + a guide id too), all in the last message. */
        function guide(o) {
            var match = o.mode === "match", buf = "", at = 0, cAt = -2, pAt = -2, waiting = false, asked = false, fresh = null;
            var want = {}, ids = {}, held = {}, heldN = 0, count = 0, chans = 0, size = 0, plots = o.plotTo, names = {}, idTo = {}, logos = {};
            if (match) o.names.forEach(function (n) { names[n] = 1; });
            function channel(tag, inner) {
                var id = attr(tag, "id"), dn, m, re, c;
                if (!id) return;
                chans++;
                var ic = decodeXml((inner.match(/<icon[^>]*\ssrc="([^"]*)"/) || [])[1]);
                if (!/^https?:\/\//i.test(ic)) ic = "";
                if (!match) {
                    dn = decodeXml((inner.match(/<display-name[^>]*>([\s\S]*?)<\/display-name>/) || [])[1]);
                    (fresh = fresh || {})[id] = dn || id;
                    return;
                }
                function to(n) { (idTo[id] = idTo[id] || []).push(n); if (ic) logos[n] = ic; delete names[n]; }
                if (names["#id:" + id.toLowerCase()]) to("#id:" + id.toLowerCase());
                re = /<display-name[^>]*>([\s\S]*?)<\/display-name>/g;
                while ((m = re.exec(inner))) { c = compact(decodeXml(m[1])); if (c && names[c]) to(c); }
            }
            function flush() {
                var part = {}, n = 0, k = 0, l = [];
                function send() {
                    if (!k) return;
                    var s = JSON.stringify(part);
                    size += s.length;
                    if (size > o.room) plots = 0;
                    post({ t: "rows", s: s, ids: l }); part = {}; n = 0; k = 0; l = [];
                }
                Object.keys(held).forEach(function (id) { part[id] = held[id]; l.push(id); n += held[id].length; k++; if (k >= 100 || n > 4000) send(); });
                send(); held = {}; heldN = 0;
            }
            return {
                add: function (s) { buf = at ? buf.slice(at) + s : buf + s; at = 0; cAt = pAt = -2; },
                want: function (m) { m.ids.forEach(function (id) { want[id] = 1; }); waiting = false; },
                // what has come is read; false: the page's answer is waited for
                parse: function (end) {
                    if (waiting) return false;
                    for (;;) {
                        if (cAt !== -1 && cAt < at) cAt = buf.indexOf("<channel", at);
                        if (pAt !== -1 && pAt < at) pAt = buf.indexOf("<programme", at);
                        var isC = cAt >= 0 && (pAt < 0 || cAt < pAt), s = isC ? cAt : pAt;
                        // the channels above are known: which ones? (asked too when the file names none before its programmes)
                        if ((s < 0 ? end : !isC) && (fresh || (!match && !asked && s >= 0))) {
                            waiting = asked = true;
                            post({ t: "names", s: JSON.stringify(fresh || {}) }); fresh = null;
                            return false;
                        }
                        if (s < 0) { at = Math.max(at, buf.length - 12); return true; }
                        var gt = buf.indexOf(">", s);
                        if (gt < 0) { at = s; return true; }
                        if (buf.charCodeAt(gt - 1) === 47) { at = gt + 1; continue; }        // <channel id="x"/>: nothing in it
                        var stop = isC ? "</channel>" : "</programme>", e = buf.indexOf(stop, gt);
                        if (e < 0) {
                            at = s;
                            if (buf.length - s > 4000000) at = gt + 1;                      // a broken file: never grow without end
                            return true;
                        }
                        var tag = buf.slice(s, gt), inner;
                        at = e + stop.length;
                        if (isC) { channel(tag, buf.slice(gt + 1, e)); continue; }
                        var c = CH.exec(tag), ch = c ? (c[1] !== undefined ? c[1] : c[2]) : "", id = ids[ch];
                        if (id === undefined) id = ids[ch] = decodeXml(ch);
                        var who = match ? idTo[id] : want[id];
                        if (!who) continue;
                        var st = xmltvTime((ST.exec(tag) || [])[1]), sp = xmltvTime((SP.exec(tag) || [])[1]);
                        // (one without its end is kept so: js/nohelper.js ends gives it one)
                        if (!st || (sp > st ? sp < o.from : st < o.from - 86400000) || st > o.to) continue;
                        inner = buf.slice(gt + 1, e);
                        var ti = decodeXml((inner.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1]), row = [st, sp, ti, ""];
                        if (match || st < plots) {
                            row[3] = withEp(inner, ti, decodeXml((inner.match(/<desc[^>]*>([\s\S]*?)<\/desc>/) || [])[1]));
                            var pic = progPic(inner);
                            if (pic) row[4] = pic;
                        } else if (isNew(inner)) row[4] = "\nnew";
                        count++;
                        if (match) { who.forEach(function (n) { (held[n] = held[n] || []).push(row); }); continue; }
                        (held[id] = held[id] || []).push(row);
                        if (++heldN >= 12000) flush();
                    }
                },
                end: function () {
                    if (!chans && !asked && !count) throw new Error("not a TV guide");
                    if (match) { Object.keys(held).forEach(function (k) { held[k].sort(function (a, b) { return a[0] - b[0]; }); }); post({ t: "done", s: JSON.stringify({ chans: held, icons: logos }), count: count }); return; }
                    flush();
                    post({ t: "done", count: count, size: size });
                }
            };
        }

        /* A provider's list (Xtream), one item at a time (service.js xList): of each one only the fields the app keeps
           (o.fields, "a|b": the first of those that has a value), sent as JSON texts of a few hundred rows */
        function list(o) {
            var alts = o.fields.map(function (k) { return k.split("|"); }), keys = alts.map(function (a) { return a[0]; });
            var buf = "", pos = 0, depth = 0, objAt = -1, out = [], len = 0, n = 0, began = false;
            function flush() { if (out.length) post({ t: "rows", s: "[" + out.join(",") + "]", n: out.length }); out = []; len = 0; }
            function row(o1) {
                var r = new Array(keys.length), last = -1, f, al, v, x;
                for (f = 0; f < keys.length; f++) {
                    al = alts[f]; v = o1[al[0]];
                    for (x = 1; x < al.length && (v === undefined || v === null || v === ""); x++) v = o1[al[x]];
                    if (keys[f] === "backdrop_path") v = Array.isArray(v) ? v[0] : v;
                    // "1950", "100", "7.5" sent as numbers when they read back the same (a number costs the page no string)
                    else if (o.numeric[keys[f]] && typeof v === "string" && v.length < 16 && /^(0|[1-9]\d*)(\.\d*[1-9])?$/.test(v) && String(+v) === v) v = +v;
                    if (v !== undefined && v !== null && v !== "") { r[f] = v; last = f; } else r[f] = null;
                }
                r.length = last + 1;
                var js = JSON.stringify(r);
                out.push(js); len += js.length; n++;
                if (out.length >= 400 || len > 64000) flush();
            }
            return {
                add: function (s) { buf += s; },
                parse: function () {
                    if (!began) {
                        var first = buf.replace(/^[\s\ufeff]+/, "").charAt(0);
                        if (!first) return true;
                        if (first !== "[") throw new Error("not a list");
                        began = true;
                    }
                    var L = buf.length, i = pos, c;
                    while (i < L) {
                        c = buf.charCodeAt(i);
                        if (c === 34) {                                   // a string: to its closing quote
                            var j = i + 1, k;
                            for (;;) {
                                k = buf.indexOf('"', j);
                                if (k < 0) break;
                                var b = k - 1, bs = 0;
                                while (b > i && buf.charCodeAt(b) === 92) { bs++; b--; }
                                if (bs % 2 === 0) break;
                                j = k + 1;
                            }
                            if (k < 0) break;                             // the rest comes with the next piece
                            i = k + 1; continue;
                        }
                        if (c === 123 || c === 91) { if (depth === 1 && c === 123) objAt = i; depth++; }
                        else if (c === 125 || c === 93) {
                            depth--;
                            if (depth === 1 && c === 125 && objAt >= 0) {
                                var it = null;
                                try { it = JSON.parse(buf.slice(objAt, i + 1)); } catch (e) {}
                                objAt = -1;
                                if (it && typeof it === "object") row(it);
                            }
                            if (depth === 0) { i++; break; }
                        }
                        i++;
                    }
                    if (objAt >= 0) { buf = buf.slice(objAt); pos = i - objAt; objAt = 0; }
                    else { buf = buf.slice(i); pos = 0; }
                    if (buf.length > 8000000) throw new Error("an item too big");
                    return true;
                },
                end: function () {
                    if (!began || depth > 0) throw new Error(began ? "cut" : "not a list");
                    flush();
                    post({ t: "done", n: n });
                }
            };
        }

        /* ---- the pieces: unpacked if they are a .gz, made into text, given to the job ---- */
        var q = [], job = null, over = false, z = null, dec = null, first = true, begin = null;
        function piece() {
            for (;;) {
                if (z) { var o = z.next(); if (o) return o; }
                if (!q.length) return null;
                var c = q.shift();
                if (c === null) {
                    if (begin) { c = begin; begin = null; q.unshift(null); first = false; }
                    else { if (z && !z.whole()) throw new Error("the file was cut"); return false; }
                } else {
                    c = new Uint8Array(c);
                    post({ t: "ack", n: c.length });
                    if (first) {
                        if (begin) { var j = new Uint8Array(begin.length + c.length); j.set(begin); j.set(c, begin.length); c = j; begin = null; }
                        if (c.length < 200) { begin = c; continue; }         // too short to tell what it is
                        first = false;
                    }
                }
                if (!dec && !z && c[0] === 31 && c[1] === 139) z = inflater();
                if (!z) return c;
                z.put(c);
            }
        }
        // the file's own encoding when its first line says one (<?xml version="1.0" encoding="ISO-8859-1"?>)
        function decoder(u) {
            var s = "", i, m, n = Math.min(u.length, 200);
            for (i = 0; i < n; i++) s += String.fromCharCode(u[i]);
            m = /^[^<]*<\?xml[^>]*\bencoding\s*=\s*["']([\w-]+)["']/i.exec(s);
            try { return new TextDecoder(m ? m[1] : "utf-8"); } catch (e) { return new TextDecoder("utf-8"); }
        }
        // 256 KB at most at a time
        var rest = null, ended = false;
        function small() {
            var p = rest || piece();
            rest = null;
            if (p && p.length > 262144) { rest = p.subarray(262144); p = p.subarray(0, 262144); }
            return p;
        }
        // a file sent whole (js/nohelper.js, a playlist from the phone): its text
        function raw() { var l = []; return { add: function (s) { l.push(s); }, parse: function () { return true; }, end: function () { post({ t: "done", s: l.join("") }); } }; }
        return {
            say: function (m) {
                if (m.t === "start") job = m.mode === "list" ? list(m) : m.mode === "raw" ? raw() : guide(m);
                else if (over) return;
                else if (m.t === "data") q.push(m.b);
                else if (m.t === "end") q.push(null);
                else if (m.t === "want" && job) job.want(m);
            },
            // reads for ms at most; true: there is more to do at once
            step: function (ms) {
                var t0 = Date.now(), p;
                try {
                    while (job && !over) {
                        if (!job.parse(ended)) return false;               // the page's answer is waited for
                        if (ended) { over = true; job.end(); return false; }
                        p = small();
                        if (p === null) return false;                      // the next piece is
                        if (p === false) { if (dec) job.add(dec.decode()); ended = true; continue; }
                        if (!dec) dec = decoder(p);
                        job.add(dec.decode(p, { stream: true }));
                        if (Date.now() - t0 > ms) return true;
                    }
                } catch (e) { over = true; job = null; q = []; post({ t: "fail", why: String((e && e.message) || e) }); }
                return false;
            }
        };
    }

    /* ---------- on the page ---------- */
    var noWorker = false;
    function onPage(got) {
        var stopped = false, t = null, core = reader(function (m) { setTimeout(function () { if (!stopped) got(m); }, 0); });
        function kick() { if (!t && !stopped) t = setTimeout(function () { t = null; if (core.step(8)) kick(); }, TV.player && TV.player.current && TV.player.current() ? 40 : 4); }
        return { say: function (m) { core.say(m); kick(); }, stop: function () { stopped = true; clearTimeout(t); core = { say: function () {}, step: function () {} }; } };
    }
    // the reader in a Worker; one that does not start within 4 s (or is refused): on the page, from then on
    function worker(got) {
        if (noWorker || !global.Worker || !global.Blob || !global.URL) return Promise.resolve(onPage(got));
        return new Promise(function (ok) {
            var w = null, url = "", up = false, timer;
            function no(why) {
                if (up) return;
                up = true; noWorker = true; clearTimeout(timer);
                try { if (w) w.terminate(); URL.revokeObjectURL(url); } catch (e) {}
                TV.log("big files: no Worker here (" + why + "), read on the page");
                ok(onPage(got));
            }
            timer = setTimeout(function () { no("no answer"); }, 4000);
            try {
                url = URL.createObjectURL(new Blob(["var core=(" + reader.toString() + ")(function(m){postMessage(m);});onmessage=function(e){core.say(e.data);core.step(1e9);};postMessage({t:'up'});"], { type: "text/javascript" }));
                w = new global.Worker(url);
            } catch (e) { no(e.message); return; }
            w.onerror = function (e) { if (!up) no((e && e.message) || "refused"); else got({ t: "fail", why: "the reader stopped: " + ((e && e.message) || "?") }); };
            w.onmessage = function (e) {
                if (up) { got(e.data); return; }
                if (!e.data || e.data.t !== "up") return;
                up = true; clearTimeout(timer);
                URL.revokeObjectURL(url);
                ok({ say: function (m, own) { w.postMessage(m, own || []); }, stop: function () { w.onmessage = w.onerror = null; w.terminate(); } });
            };
        });
    }
    /* A big file read: src.next() gives its pieces ({ done, value }), src.cancel() lets it go; start: what to read in it;
       on.names(names) -> the ids to keep, on.rows(message): what to do with a part, the reading waiting for it.
       -> the last message */
    function run(src, start, on) {
        on = on || {};
        return new Promise(function (ok, ko) {
            var W = null, sent = 0, busy = 0, over = false, reading = false, ended = false, idle = null, last = null;
            function end(f, v) {
                if (over) return;
                over = true; clearTimeout(idle);
                if (W) W.stop();
                try { var c = src.cancel && src.cancel(); if (c && c.then) c.then(null, function () {}); } catch (e) {}
                f(v);
            }
            function fail(e) { end(ko, e && e.message ? e : new Error(String(e || "cut"))); }
            function pump() {
                if (over || reading || ended || sent > 2000000 || busy > 3) return;
                reading = true;
                idle = setTimeout(function () { fail(new Error("the server stopped sending")); }, 90000);
                src.next().then(function (r) {
                    reading = false; clearTimeout(idle);
                    if (over) return;
                    if (r.done) { ended = true; W.say({ t: "end" }); return; }
                    var b = r.value;
                    if (b.byteLength) {
                        b = b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? b.buffer : b.slice().buffer;
                        sent += b.byteLength;
                        W.say({ t: "data", b: b }, [b]);
                    }
                    pump();
                }, fail);
            }
            function got(m) {
                if (over) return;
                if (m.t === "ack") { sent -= m.n; pump(); return; }
                if (m.t === "fail") { fail(new Error(m.why)); return; }
                if (m.t === "names") { try { Promise.resolve(on.names(JSON.parse(m.s))).then(function (ids) { if (!over) W.say({ t: "want", ids: ids }); }, fail); } catch (e) { fail(e); } return; }
                if (m.t === "rows") {
                    busy++;
                    var p;
                    try { p = Promise.resolve(on.rows(m)); } catch (e) { fail(e); return; }
                    p.then(function () { busy--; if (last && !busy) end(ok, last); else pump(); }, fail);
                    return;
                }
                if (m.t === "done") { last = m; if (!busy) end(ok, m); }
            }
            worker(got).then(function (w) { W = w; if (over) { w.stop(); return; } W.say(start); pump(); }, fail);
        });
    }
    // pieces already here (a playlist sent by the phone)
    function pieces(l) { var i = 0; return { next: function () { return Promise.resolve(i < l.length ? { done: false, value: l[i++] } : { done: true }); } }; }

    TV.readers = { run: run, pieces: pieces, onPage: function (v) { noWorker = v !== false; } };
})(window);

/* (3.0) Dolby Digital in MPEG-TS on a computer: live channels, HLS segments and .ts files. Their players (mpegts.js, hls.js) read
   the picture and drop a sound the browser can't decode; page.js takes it from the same bytes with what is here.
   - Dolby: the Dolby streams of a transport stream (its tables, then the packets): each(pid, time of the frame in 1/90000 s, bytes);
   - Split: the frames of one stream, cut out of its packets, each with its time;
   - Rename: mpegts.js gives "private" streams away untouched, with their times on its own clock, but refuses those marked as Dolby
     the American way (types 0x81 and 0x87): their type is changed to 0x06, the European way, on the way in. Nothing else moves. */
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.APLTs = make(); })(typeof self !== "undefined" ? self : this, function () {
    "use strict";
    const KBPS = [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 448, 512, 576, 640], HZ = [48000, 44100, 32000], CH = [2, 1, 2, 3, 3, 4, 4, 5];
    // the frame that starts here: { len, samples, rate, channels, eac3, extra: more channels for the frame before it }, or null
    function head(b, i) {
        if (i + 7 > b.length || b[i] !== 0x0b || b[i + 1] !== 0x77) return null;
        const id = b[i + 5] >> 3, fs = b[i + 4] >> 6;
        if (id <= 10) {
            const c = b[i + 4] & 63, k = KBPS[c >> 1], half = id > 8 ? id - 8 : 0, mode = b[i + 6] >> 5;
            if (fs === 3 || !k) return null;
            const len = fs === 0 ? 4 * k : fs === 2 ? 6 * k : 2 * (Math.floor(k * 320 / 147) + (c & 1));
            const at = 3 + (mode & 1 && mode !== 1 ? 2 : 0) + (mode & 4 ? 2 : 0) + (mode === 2 ? 2 : 0);      // where the bass channel is said
            return { len, samples: 1536, rate: HZ[fs] >> half, channels: CH[mode] + (b[i + 6] >> (7 - at) & 1), eac3: false, extra: false };
        }
        if (id > 16) return null;
        const type = b[i + 2] >> 6, sub = b[i + 2] >> 3 & 7, two = b[i + 4] >> 4 & 3;
        if (type === 3 || (fs === 3 && two === 3)) return null;
        return { len: 2 * (((b[i + 2] & 7) << 8 | b[i + 3]) + 1), samples: fs === 3 ? 1536 : [256, 512, 768, 1536][two], rate: fs === 3 ? HZ[two] / 2 : HZ[fs],
                 channels: CH[b[i + 4] >> 1 & 7] + (b[i + 4] & 1), eac3: true, extra: type === 1 || sub > 0 };
    }

    class Split {
        constructor(each) { this.each = each; this.left = new Uint8Array(0); this.next = -1; this.info = null; }
        // d: what one packet of the stream carries, pts: the time of the first frame that starts in it (undefined: none said)
        push(d, pts) {
            const k = this.left.length;
            let b = d, i = 0;
            if (k) { b = new Uint8Array(k + d.length); b.set(this.left); b.set(d, k); }
            for (;;) {
                while (i + 1 < b.length && !(b[i] === 0x0b && b[i + 1] === 0x77)) i++;
                if (i + 7 > b.length) break;
                const h = head(b, i);
                if (!h) { i++; continue; }
                if (pts !== undefined && i >= k) { this.next = pts; pts = undefined; }
                if (i + h.len > b.length) break;
                // (0b 77 also happens inside a frame: after one that is found, the next must follow)
                if (i + h.len + 1 < b.length && !(b[i + h.len] === 0x0b && b[i + h.len + 1] === 0x77)) { i++; continue; }
                if (!h.extra) this.info = h;
                if (this.next >= 0) { this.each(this.next, b.slice(i, i + h.len), h); if (!h.extra) this.next += h.samples / h.rate * 90000; }
                i += h.len;
            }
            this.left = i < b.length ? b.slice(Math.max(i, b.length - 8192)) : new Uint8Array(0);
        }
    }

    // where the packets start (188 bytes each, 0x47 first), from i on; -1: not a transport stream
    function sync(b, i) { for (const e = Math.min(b.length, i + 4096); i < e; i++) if (b[i] === 0x47 && (i + 188 >= b.length || b[i + 188] === 0x47) && (i + 376 >= b.length || b[i + 376] === 0x47)) return i; return -1; }
    /* A table (PAT, PMT) spread over packets, read byte by byte: on(position in it, byte, place) */
    class Table {
        constructor(on) { this.on = on; this.at = -1; this.end = 0; }
        packet(b, p, e, first) {
            if (first) { this.at = 0; this.end = 3; p += 1 + b[p]; }
            for (; this.at >= 0 && p < e; p++) {
                const n = this.at++;
                if (n === 1) this.end = (b[p] & 15) << 8;
                if (n === 2) this.end = 3 + (this.end | b[p]) - 4;    // (without its checksum)
                if (n > 2 && n >= this.end) { this.at = -1; this.on(-1, 0, b, 0); return; }
                this.on(n, b[p], b, p);
            }
        }
    }
    /* The tables: which streams there are. o.type(b, place, value): a stream's type; o.stream({ pid, type, lang, dolby }): one known */
    class Tables {
        constructor(o) {
            let info = 0, s = null, d = null, hi = 0;
            this.pmt = -1;
            const done = () => { if (s && s.left === 0) { o.stream && o.stream(s); s = null; } };
            this.pat = new Table((n, v) => { if (n < 8 || this.pmt >= 0) return; const k = (n - 8) % 4; if (k === 0) hi = v; else if (k === 1) hi = hi << 8 | v; else if (hi && k === 2) d = v & 31; else if (hi && k === 3) this.pmt = d << 8 | v; });
            this.map = new Table((n, v, b, p) => {
                if (n < 0) { s = null; return; }
                if (n === 0) { s = d = null; info = 0; }
                if (n === 10) info = (v & 15) << 8; else if (n === 11) info = 12 + (info | v);
                if (n < 12 || n < info) return;
                if (!s) { s = { type: v, pid: 0, lang: "", dolby: v === 0x81 ? "ac3" : v === 0x87 ? "eac3" : "", k: 0, left: -1, tag: -1, len: 0, text: "" }; if (o.type) o.type(b, p, v); return; }
                s.k++;
                if (s.k === 1) s.pid = (v & 31) << 8; else if (s.k === 2) s.pid |= v; else if (s.k === 3) s.left = (v & 15) << 8 | 0x10000; else if (s.k === 4) s.left = s.left & 0xfff | v;
                else {
                    s.left--;
                    if (s.tag < 0) { s.tag = v; s.len = -1; } else if (s.len < 0) { s.len = v; s.text = ""; if (s.type === 6) { if (s.tag === 0x6a) s.dolby = "ac3"; if (s.tag === 0x7a) s.dolby = "eac3"; } if (!v) s.tag = -1; }
                    else {
                        s.text += String.fromCharCode(v);
                        if (--s.len === 0) { if (s.tag === 0x0a) s.lang = s.text.slice(0, 3).replace(/[^a-z]/gi, "").toLowerCase(); if (s.tag === 5 && s.type === 6) { if (s.text.slice(0, 4) === "AC-3") s.dolby = "ac3"; if (s.text.slice(0, 4) === "EAC3" || s.text.slice(0, 4) === "EC-3") s.dolby = "eac3"; } s.tag = -1; }
                    }
                }
                done();
            });
        }
        // a packet of the stream, from b[p] on: true when it was a table's
        packet(b, p) {
            const pid = (b[p + 1] & 31) << 8 | b[p + 2];
            if (pid !== 0 && pid !== this.pmt) return false;
            const q = p + 4 + (b[p + 3] & 0x20 ? 1 + b[p + 4] : 0);
            if (b[p + 3] & 0x10 && q < p + 188) (pid ? this.map : this.pat).packet(b, q, p + 188, !!(b[p + 1] & 0x40));
            return true;
        }
    }
    // the language of a stream, from its descriptors (mpegts.js gives them raw)
    function lang(d) { for (let i = 0; d && i + 2 <= d.length; i += 2 + d[i + 1]) if (d[i] === 0x0a && d[i + 1] >= 3) return String.fromCharCode(d[i + 2], d[i + 3], d[i + 4]).replace(/[^a-z]/gi, "").toLowerCase(); return ""; }

    /* Whole transport streams (an HLS segment at a time) */
    class Dolby {
        constructor(o) {
            this.streams = new Map(); this.each = o.each;
            this.tables = new Tables({ stream: (s) => { if (!s.dolby || this.streams.has(s.pid)) return; const t = { pid: s.pid, codec: s.dolby, lang: s.lang, buf: [], n: 0, pts: undefined, split: null }; t.split = new Split((at, f, h) => this.each(t, at, f, h)); this.streams.set(s.pid, t); if (o.stream) o.stream(t); } });
        }
        push(b) {
            let p = sync(b, 0);
            if (p < 0) return false;
            for (; p + 188 <= b.length; p += 188) {
                if (b[p] !== 0x47) { p = sync(b, p); if (p < 0) break; if (p + 188 > b.length) break; }
                if (this.tables.packet(b, p)) continue;
                const t = this.streams.get((b[p + 1] & 31) << 8 | b[p + 2]);
                if (!t || !(b[p + 3] & 0x10)) continue;
                let q = p + 4 + (b[p + 3] & 0x20 ? 1 + b[p + 4] : 0);
                if (b[p + 1] & 0x40) {
                    this.flush(t);
                    if (q + 9 > p + 188 || b[q] || b[q + 1] || b[q + 2] !== 1) continue;
                    if (b[q + 7] & 0x80) t.pts = (b[q + 9] >> 1 & 7) * 1073741824 + (b[q + 10] << 22) + (b[q + 11] >> 1 << 15) + (b[q + 12] << 7) + (b[q + 13] >> 1);
                    q += 9 + b[q + 8];
                }
                if (q < p + 188) { t.buf.push(b.subarray(q, p + 188)); t.n += p + 188 - q; }
            }
            for (const t of this.streams.values()) this.flush(t);     // (a segment ends with whole packets of the sound)
            return true;
        }
        flush(t) {
            if (!t.n) return;
            const d = new Uint8Array(t.n);
            let i = 0;
            for (const x of t.buf) { d.set(x, i); i += x.length; }
            t.buf = []; t.n = 0;
            t.split.push(d, t.pts);
            t.pts = undefined;
        }
    }

    /* The bytes of a channel on their way to mpegts.js, in any pieces: push(Uint8Array) gives those ready (a new array) */
    class Rename {
        constructor() { this.left = new Uint8Array(0); this.count = 0; this.no = false; this.tables = new Tables({ type: (b, p, v) => { if (v === 0x81 || v === 0x87) { b[p] = 6; this.count++; } } }); }
        push(d) {
            if (this.no) return d;
            const b = new Uint8Array(this.left.length + d.length);
            b.set(this.left); b.set(d, this.left.length);
            if (b.length < 564) { this.left = b; return b.subarray(0, 0); }
            let p = sync(b, 0), e = 0;
            if (p < 0) { if (b.length > 65536) this.no = true; this.left = this.no ? new Uint8Array(0) : b; return this.no ? b : b.subarray(0, 0); }
            for (; p + 188 <= b.length; p += 188) {
                if (b[p] !== 0x47) { const n = sync(b, p); if (n < 0) { p = b.length; break; } p = n; if (p + 188 > b.length) break; }
                this.tables.packet(b, p);
            }
            e = Math.min(p, b.length);
            this.left = b.slice(e);
            return b.subarray(0, e);
        }
        rest() { const l = this.left; this.left = new Uint8Array(0); return l; }
    }
    return { Dolby, Split, Rename, Tables, head, lang };
});

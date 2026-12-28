/* (3.0, #96, #122) The Dolby sound of a movie, taken out of the very bytes its <video> is being given (relay.js): nothing is
   ever asked twice from the server. An MKV (its Clusters and Blocks, laced or not, headers stripped by the program that made it
   or not) and an MP4 (its sample tables, at the start or at the end of the file, or in fragments).

   The <video> reads the file by ranges, in any order: the start, the index at the end, a place far away after a seek, sometimes
   a little of what it had already. `Movie` follows it: each stretch of the file that went by is a segment with its own reader,
   which goes on where it stopped when the next range carries on; a range that starts anywhere else finds its feet at the next
   Cluster (or fragment). The frames are kept by place in the file, all the Dolby tracks of it, so another language is there at
   once, up to `max` bytes (the oldest go first); Chromium keeps less of the file than that. */
"use strict";
const AC3 = require("./ac3.js");
const EMPTY = Buffer.alloc(0);
const DOLBY = { ac3: 1, eac3: 1 };

/* Reads elements one after the other, whatever the sizes of the chunks: `buf` starts at the file's byte `pos`; `skip` bytes
   are let go without being kept */
class Walk {
    constructor(movie, pos, synced) { this.m = movie; this.buf = EMPTY; this.pos = pos; this.skip = 0; this.synced = synced; this.seg = null; }
    push(chunk) {
        if (this.skip >= chunk.length && !this.buf.length) { this.skip -= chunk.length; this.pos += chunk.length; return; }
        this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
        while (this.step());
        // what stays is a copy: a small piece must not keep a whole network chunk in memory
        if (this.buf.length && this.buf.length < 65536) this.buf = Buffer.from(this.buf);
    }
    drop(n) { this.buf = this.buf.subarray(n); this.pos += n; return true; }
    step() {
        if (this.skip) {
            const n = Math.min(this.skip, this.buf.length);
            this.drop(n); this.skip -= n;
            return this.skip === 0 && this.buf.length > 0;
        }
        return this.synced ? this.element() : this.resync();
    }
    lost() { this.synced = false; return this.drop(Math.min(1, this.buf.length)); }
    found() { this.synced = true; if (this.seg && this.seg.a === Infinity) this.seg.a = this.pos; }
}

/* ---------- MKV / WebM (RFC 9559, RFC 8794) ---------- */
const ID = { EBML: 0x1A45DFA3, SEGMENT: 0x18538067, INFO: 0x1549A966, TRACKS: 0x1654AE6B, CLUSTER: 0x1F43B675, TIME: 0xE7, SIMPLE: 0xA3, GROUP: 0xA0, BLOCK: 0xA1 };
// a variable length number at i: { v, n (its bytes), unknown }, or null when it is not all there yet; n = 0: not one
function vint(b, i, max) {
    if (i >= b.length) return null;
    const c = b[i];
    if (!c) return { v: 0, n: 0 };
    const n = Math.clz32(c) - 23;
    if (n > max) return { v: 0, n: 0 };
    if (i + n > b.length) return null;
    let v = c & (255 >> n), ones = v === (255 >> n);
    for (let k = 1; k < n; k++) { v = v * 256 + b[i + k]; if (b[i + k] !== 255) ones = false; }
    return { v, n, unknown: ones };
}
function idAt(b, i) {
    if (i >= b.length) return null;
    const n = Math.clz32(b[i]) - 23;
    if (n > 4) return { v: 0, n: 0 };
    if (i + n > b.length) return null;
    let v = 0;
    for (let k = 0; k < n; k++) v = v * 256 + b[i + k];
    return { v, n };
}
function uint(b) { let v = 0; for (const c of b) v = v * 256 + c; return v; }
function float(b) { return b.length === 4 ? b.readFloatBE(0) : b.length === 8 ? b.readDoubleBE(0) : 0; }
// the elements of a master that is all there: fn(id, its data)
function each(b, fn) {
    let i = 0;
    while (i < b.length) {
        const id = idAt(b, i), s = id && id.n ? vint(b, i + id.n, 8) : null;
        if (!s || !s.n) return;
        const from = i + id.n + s.n, to = s.unknown ? b.length : Math.min(b.length, from + s.v);
        fn(id.v, b.subarray(from, to));
        i = to;
    }
}
const MKV_CODEC = { A_AC3: "ac3", A_EAC3: "eac3", A_DTS: "dts", A_TRUEHD: "truehd", A_MLP: "truehd", A_AAC: "aac", A_OPUS: "opus", A_VORBIS: "vorbis", A_FLAC: "flac" };
function mkvTracks(b) {
    const out = [];
    each(b, (id, d) => {
        if (id !== 0xAE) return;
        const t = { n: 0, type: 0, codec: "", lang: "", bcp: "", name: "", channels: 0, rate: 0, def: true, strip: null, no: false, dur: 0 };
        each(d, (i, v) => {
            if (i === 0xD7) t.n = uint(v);
            else if (i === 0x83) t.type = uint(v);
            else if (i === 0x86) { const s = v.toString("latin1").replace(/\0.*$/, ""), k = s.replace(/\/.*$/, ""); t.codec = MKV_CODEC[k] || s.toLowerCase(); }
            else if (i === 0x22B59C) t.lang = v.toString("latin1").replace(/\0.*$/, "");
            else if (i === 0x22B59D) t.bcp = v.toString("latin1").replace(/\0.*$/, "");
            else if (i === 0x536E) t.name = v.toString("utf8").replace(/\0.*$/, "");
            else if (i === 0x88) t.def = uint(v) !== 0;
            else if (i === 0x23E383) t.dur = uint(v) / 1e9;
            else if (i === 0xE1) each(v, (j, w) => { if (j === 0x9F) t.channels = uint(w); else if (j === 0xB5) t.rate = Math.round(float(w)); });
            else if (i === 0x6D80) each(v, (j, w) => {              // ContentEncodings: bytes taken off each frame, or a compression
                if (j !== 0x6240) return;
                let algo = -1, set = EMPTY, crypt = false;
                each(w, (k, x) => { if (k === 0x5034) { algo = 0; each(x, (l, y) => { if (l === 0x4254) algo = uint(y); else if (l === 0x4255) set = Buffer.from(y); }); } else if (k === 0x5035) crypt = true; });
                if (crypt || (algo >= 0 && algo !== 3)) t.no = true; else if (algo === 3) t.strip = set;
            });
        });
        if (t.type === 2) out.push({ id: t.n, codec: t.codec, lang: t.lang || t.bcp || "eng", name: t.name, channels: t.channels, rate: t.rate, def: t.def, ours: !!DOLBY[t.codec] && !t.no, strip: t.strip });
    });
    return out;
}
class MkvWalk extends Walk {
    constructor(movie, pos, synced) { super(movie, pos, synced); this.time = null; }
    resync() {
        const b = this.buf, i = b.indexOf(CLUSTER4);
        if (i < 0) { this.drop(Math.max(0, b.length - 3)); return false; }
        if (i > 0) this.drop(i);
        // a true Cluster: its size is one, and its first child is one a Cluster has (its time first, nearly always)
        const c = this.buf, s = vint(c, 4, 8);
        if (!s) return false;
        if (s.n) {
            const id = idAt(c, 4 + s.n);
            if (!id) return false;
            if (id.n && [ID.TIME, 0xEC, 0xBF, 0xA7, 0xAB].includes(id.v)) { this.found(); return true; }
        }
        return this.drop(4);
    }
    element() {
        const b = this.buf, id = idAt(b, 0);
        if (!id) return false;
        if (!id.n) return this.lost();
        const s = vint(b, id.n, 8);
        if (!s) return false;
        if (!s.n) return this.lost();
        const head = id.n + s.n, size = s.v, m = this.m;
        if (id.v === ID.SEGMENT || id.v === ID.CLUSTER || id.v === ID.GROUP) { if (id.v === ID.CLUSTER) this.time = null; return this.drop(head); }
        if (s.unknown || (m.size && this.pos + head + size > m.size + 16)) return this.lost();
        const whole = id.v === ID.TIME || ((id.v === ID.INFO || id.v === ID.TRACKS) && !m.ready);
        if (whole) {
            if (size > 32e6) return this.lost();
            if (b.length < head + size) return false;
            const d = b.subarray(head, head + size);
            if (id.v === ID.TIME) this.time = uint(d);
            else if (id.v === ID.INFO) each(d, (i, v) => { if (i === 0x2AD7B1) m.scale = uint(v) || 1e6; else if (i === 0x4489) m.durRaw = float(v); });
            else m.setTracks(mkvTracks(d));
            return this.drop(head + size);
        }
        if (id.v === ID.SIMPLE || id.v === ID.BLOCK) {
            const n = vint(b, head, 8);
            if (!n || b.length < head + n.n + 3) return false;
            const t = n.n && m.byId[n.v];
            if (t && t.ours && size < 2e6 && this.time !== null) {
                if (b.length < head + size) return false;
                this.block(t, b.subarray(head + n.n, head + size), this.pos);
                return this.drop(head + size);
            }
        }
        this.drop(head); this.skip = size;
        return true;
    }
    block(t, d, pos) {
        const at = (this.time + d.readInt16BE(0)) * this.m.scale / 1e9, lacing = d[2] >> 1 & 3;
        let i = 3;
        if (!lacing) { this.m.add(t, pos, at, strip(t, d.subarray(i))); return; }
        const n = d[i++] + 1, sizes = [];
        if (lacing === 2) { const one = (d.length - i) / n | 0; for (let k = 0; k < n; k++) sizes.push(one); }
        else if (lacing === 1) {
            for (let k = 0; k < n - 1; k++) { let s = 0, c; do { c = d[i++]; s += c; } while (c === 255 && i < d.length); sizes.push(s); }
            sizes.push(d.length - i - sizes.reduce((x, y) => x + y, 0));
        } else {
            let last = 0;
            for (let k = 0; k < n - 1; k++) { const v = vint(d, i, 8); if (!v || !v.n) return; i += v.n; last = k ? last + v.v - (Math.pow(2, 7 * v.n - 1) - 1) : v.v; sizes.push(last); }
            sizes.push(d.length - i - sizes.reduce((x, y) => x + y, 0));
        }
        let when = at;
        for (const s of sizes) {
            if (s <= 0 || i + s > d.length) return;
            const f = strip(t, d.subarray(i, i + s));
            this.m.add(t, pos + i, when, f);
            when += span(f);
            i += s;
        }
    }
}
const CLUSTER4 = Buffer.from([0x1F, 0x43, 0xB6, 0x75]);
function strip(t, d) { return t.strip && t.strip.length ? Buffer.concat([t.strip, d]) : Buffer.from(d); }
// how long a block of Dolby frames lasts (one, or several short E-AC-3 ones)
function span(f) {
    let off = 0, s = 0;
    while (off + 8 <= f.length) { const i = AC3.frameInfo(f, off, f.length - off); if (!i || off + i.size > f.length) break; if (i.main) s += i.samples / i.rate; off += i.size; }
    return s || 0.032;
}

/* ---------- MP4 / MOV (ISO/IEC 14496-12, ETSI TS 102 366 annex F) ---------- */
const MP4_CODEC = { "ac-3": "ac3", "ec-3": "eac3", "mp4a": "aac", "dtsc": "dts", "dtse": "dts", "dtsh": "dts", "dtsl": "dts", "dtsx": "dts", "mlpa": "truehd", "Opus": "opus", "fLaC": "flac", "alac": "alac" };
// the boxes of a box that is all there: fn(type, its data, where it starts)
function boxes(b, from, fn) {
    let i = from;
    while (i + 8 <= b.length) {
        let s = b.readUInt32BE(i), h = 8;
        const type = b.toString("latin1", i + 4, i + 8);
        if (s === 1) { if (i + 16 > b.length) return; s = Number(b.readBigUInt64BE(i + 8)); h = 16; } else if (s === 0) s = b.length - i;
        if (s < h || i + s > b.length) return;
        fn(type, b.subarray(i + h, i + s), i);
        i += s;
    }
}
function mp4Tracks(moov) {
    const out = [];
    let scale = 1000, frag = false;
    const ex = {};
    boxes(moov, 0, (type, d) => {
        if (type === "mvhd") scale = d.readUInt32BE(d[0] ? 20 : 12) || 1000;
        if (type === "mvex") { frag = true; boxes(d, 0, (t, x) => { if (t === "trex") ex[x.readUInt32BE(4)] = { dur: x.readUInt32BE(12), size: x.readUInt32BE(16) }; }); }
    });
    boxes(moov, 0, (type, d) => {
        if (type !== "trak") return;
        const t = { id: 0, codec: "", lang: "", name: "", channels: 0, rate: 0, def: true, ours: false, strip: null }, x = { scale: 48000, elst: [] };
        let audio = false;
        boxes(d, 0, (a, b) => {
            if (a === "tkhd") { t.id = b.readUInt32BE(b[0] ? 20 : 12); t.def = !!(b[3] & 1); }
            else if (a === "edts") boxes(b, 0, (c, e) => { if (c === "elst") { const v = e[0], n = Math.min(e.readUInt32BE(4), 64); for (let k = 0, i = 8; k < n; k++, i += v ? 20 : 12) x.elst.push(v ? [Number(e.readBigUInt64BE(i)), Number(e.readBigInt64BE(i + 8))] : [e.readUInt32BE(i), e.readInt32BE(i + 4)]); } });
            else if (a === "udta") boxes(b, 0, (c, e) => { if (c === "name") t.name = e.toString("utf8").replace(/\0.*$/, ""); });
            else if (a === "mdia") boxes(b, 0, (c, e) => {
                if (c === "mdhd") { const v = e[0]; x.scale = e.readUInt32BE(v ? 20 : 12) || 48000; const l = e.readUInt16BE(v ? 32 : 20); t.lang = l && l < 0x8000 ? String.fromCharCode((l >> 10 & 31) + 96, (l >> 5 & 31) + 96, (l & 31) + 96) : "und"; }
                else if (c === "hdlr") { audio = e.toString("latin1", 8, 12) === "soun"; if (!t.name) t.name = e.toString("utf8", 24).replace(/^[\x01-\x1f]/, "").replace(/\0.*$/, ""); }
                else if (c === "minf") boxes(e, 0, (f, g) => { if (f === "stbl") boxes(g, 0, (h, i) => { x[h] = i; }); });
            });
        });
        if (!audio || !x.stsd || x.stsd.length < 16) return;
        boxes(x.stsd, 8, (kind, e) => {
            if (t.codec || e.length < 28) return;
            t.codec = MP4_CODEC[kind] || kind.toLowerCase();
            t.channels = e.readUInt16BE(16); t.rate = e.readUInt16BE(24);
            boxes(e, 28, (k, v) => {
                if (k === "dac3" && v.length >= 3) { const n = v[0] << 16 | v[1] << 8 | v[2]; t.channels = [2, 1, 2, 3, 3, 4, 4, 5][n >> 11 & 7] + (n >> 10 & 1); }
                if (k === "dec3" && v.length >= 5) { const n = v[2] << 16 | v[3] << 8 | v[4]; t.channels = [2, 1, 2, 3, 3, 4, 4, 5][n >> 9 & 7] + (n >> 8 & 1); }
            });
        });
        t.ours = !!DOLBY[t.codec];
        // the edit list: silence before it, and how much of the start is not played
        let wait = 0, from = 0;
        for (const [d1, m] of x.elst) { if (m === -1) { wait += d1 / scale; continue; } from = m / x.scale; break; }
        t.shift = wait - from; t.scale = x.scale; t.ex = ex[t.id] || { dur: 0, size: 0 };
        if (t.ours) samples(t, x);
        out.push(t);
    });
    return { tracks: out, frag };
}
// where each sample is in the file, its size, its time
function samples(t, x) {
    const sz = x.stsz, co = x.stco || x.co64, big = !x.stco, sc = x.stsc, ts = x.stts;
    if (!sz || !co || !sc || !ts || co.length < 8 || sz.length < 12) { t.off = []; t.len = []; t.at = []; return; }
    const fixed = sz.readUInt32BE(4), n = Math.min(sz.readUInt32BE(8), fixed ? 1e7 : (sz.length - 12) / 4 | 0), chunks = Math.min(co.readUInt32BE(4), (co.length - 8) / (big ? 8 : 4) | 0), runs = Math.min(sc.readUInt32BE(4), (sc.length - 8) / 12 | 0);
    const off = new Float64Array(n), len = new Uint32Array(n), at = new Float64Array(n);
    let i = 0, r = 0;
    for (let c = 0; c < chunks && i < n; c++) {
        while (r + 1 < runs && sc.readUInt32BE(8 + 12 * (r + 1)) <= c + 1) r++;
        const per = sc.readUInt32BE(8 + 12 * r + 4);
        let p = big ? Number(co.readBigUInt64BE(8 + 8 * c)) : co.readUInt32BE(8 + 4 * c);
        for (let k = 0; k < per && i < n; k++, i++) { off[i] = p; len[i] = fixed || sz.readUInt32BE(12 + 4 * i); p += len[i]; }
    }
    const total = i;
    i = 0;
    let when = 0;
    for (let k = 0, e = Math.min(ts.readUInt32BE(4), (ts.length - 8) / 8 | 0); k < e && i < total; k++) {
        const c = ts.readUInt32BE(8 + 8 * k), d = ts.readUInt32BE(12 + 8 * k);
        for (let j = 0; j < c && i < total; j++, i++) { at[i] = when / t.scale + t.shift; when += d; }
    }
    t.off = off.subarray(0, i); t.len = len.subarray(0, i); t.at = at.subarray(0, i);
}
/* Takes the wanted samples out of bytes that go by in order: (t.off, t.len, t.at) sorted by place */
class Taker {
    constructor(movie, pos) { this.m = movie; this.pos = pos; this.part = new Map(); }
    first(t, pos) { let a = 0, b = t.off.length; while (a < b) { const k = (a + b) >> 1; if (t.off[k] < pos) a = k + 1; else b = k; } return a; }
    push(chunk) {
        const from = this.pos, to = from + chunk.length;
        for (const t of this.m.tracks) {
            if (!t.ours) continue;
            let p = this.part.get(t);
            if (!p) this.part.set(t, p = { i: this.first(t, from), buf: null, got: 0 });
            while (p.i < t.off.length && t.off[p.i] < to) {
                const o = t.off[p.i], l = t.len[p.i];
                if (!p.buf) {
                    if (o < from) { p.i++; continue; }              // (it started in bytes that did not go by)
                    if (o + l <= to) { if (l) this.m.add(t, o, t.at[p.i], Buffer.from(chunk.subarray(o - from, o - from + l))); p.i++; continue; }
                    p.buf = Buffer.alloc(l); p.got = chunk.copy(p.buf, 0, o - from);
                    break;
                }
                p.got += chunk.copy(p.buf, p.got, 0, Math.min(chunk.length, l - p.got));
                if (p.got < l) break;
                this.m.add(t, o, t.at[p.i], p.buf);
                p.i++; p.buf = null;
            }
        }
        this.pos = to;
    }
}
class Mp4Walk {
    constructor(movie, pos) { this.m = movie; this.pos = pos; this.take = null; this.held = []; this.seg = null; }
    push(chunk) {
        const m = this.m;
        if (!m.ready) {
            // the tables are not known yet (they are at the end of the file): what goes by is kept until they are
            if (m.held + chunk.length > 48e6) { this.held = []; m.held = 0; this.late = true; }
            this.held.push(Buffer.from(chunk)); m.held += chunk.length;
            return;
        }
        if (!this.take) this.take = new Taker(m, this.pos);
        this.take.push(chunk);
        this.pos += chunk.length;
    }
    open() { const l = this.held; this.held = []; if (this.late) this.pos = this.seg.b - l.reduce((n, c) => n + c.length, 0); for (const c of l) this.push(c); }
}
/* An MP4 in fragments: each says itself where its samples are */
class FragWalk extends Walk {
    constructor(movie, pos, synced) { super(movie, pos, synced); this.take = null; this.end = 0; }
    resync() {
        const b = this.buf, i = b.indexOf("moof", 4, "latin1");
        if (i < 0) { this.drop(Math.max(0, b.length - 7)); return false; }
        if (b.length < i + 12) return false;
        if (b.toString("latin1", i + 8, i + 12) === "mfhd" && b.readUInt32BE(i - 4) < 8e6) { this.drop(i - 4); this.found(); return true; }
        return this.drop(i);
    }
    element() {
        const b = this.buf;
        if (this.end) {                                              // inside an mdat
            const n = Math.min(b.length, this.end - this.pos);
            if (this.take) this.take.push(b.subarray(0, n));
            this.drop(n);
            if (this.pos >= this.end) { this.end = 0; this.take = null; }
            return this.buf.length > 0;
        }
        if (b.length < 16) return false;
        let s = b.readUInt32BE(0), h = 8;
        const type = b.toString("latin1", 4, 8);
        if (s === 1) { s = Number(b.readBigUInt64BE(8)); h = 16; }
        if (s < h || !/^[a-zA-Z0-9 ]{4}$/.test(type)) return this.lost();
        if (type === "moof") {
            if (b.length < s) return false;
            this.fragment(b.subarray(0, s), this.pos);
            return this.drop(s);
        }
        if (type === "mdat") {
            this.end = this.pos + s;
            this.drop(h);
            if (this.want) { this.take = new Taker({ tracks: this.want, add: (t, p, at, d) => this.m.add(t.real, p, at, d) }, this.pos); this.want = null; }
            return true;
        }
        this.drop(Math.min(h, b.length)); this.skip = s - h;
        return true;
    }
    fragment(b, pos) {
        const want = [];
        let next = pos;
        boxes(b, 8, (type, d) => {
            if (type !== "traf") return;
            let t = null, base = pos, dur = 0, size = 0, when = -1;
            boxes(d, 0, (k, v) => {
                if (k === "tfhd") {
                    const f = v.readUInt32BE(0) & 0xffffff;
                    let i = 8;
                    t = this.m.byId[v.readUInt32BE(4)] || null;
                    if (f & 1) { base = Number(v.readBigUInt64BE(i)); i += 8; } else if (!(f & 0x20000)) base = next;
                    if (f & 2) i += 4;
                    dur = t && t.ex ? t.ex.dur : 0; size = t && t.ex ? t.ex.size : 0;
                    if (f & 8) { dur = v.readUInt32BE(i); i += 4; }
                    if (f & 16) { size = v.readUInt32BE(i); i += 4; }
                } else if (k === "tfdt") when = v[0] ? Number(v.readBigUInt64BE(4)) : v.readUInt32BE(4);
                else if (k === "trun") {
                    const f = v.readUInt32BE(0) & 0xffffff, n = v.readUInt32BE(4), w = { off: [], len: [], at: [], ours: !!(t && t.ours), real: t };
                    let i = 8, p = next;
                    if (f & 1) { p = base + v.readInt32BE(i); i += 4; }
                    if (f & 4) i += 4;
                    if (when < 0) when = (t && t.next) || 0;
                    for (let j = 0; j < n; j++) {
                        let dd = dur, l = size;
                        if (f & 0x100) { dd = v.readUInt32BE(i); i += 4; }
                        if (f & 0x200) { l = v.readUInt32BE(i); i += 4; }
                        if (f & 0x400) i += 4;
                        if (f & 0x800) i += 4;
                        if (w.ours) { w.off.push(p); w.len.push(l); w.at.push(when / t.scale + t.shift); }
                        when += dd; p += l;
                    }
                    if (t) t.next = when;
                    next = p;
                    if (w.ours) want.push(w);
                }
            });
        });
        this.want = want;
    }
}

/* ---------- the movie ---------- */
class Movie {
    constructor(o) {
        o = o || {};
        this.kind = ""; this.ready = false; this.none = false;       // none: not a file these readers know
        this.tracks = []; this.byId = {}; this.scale = 1e6; this.size = 0;
        this.segs = []; this.kept = 0; this.max = o.max || 96e6; this.held = 0; this.top = null; this.frag = false;
        this.onReady = null; this.onFrames = null; this.clock = 0;
    }
    get duration() { return this.durRaw ? this.durRaw * this.scale / 1e9 : 0; }
    setTracks(list) {
        this.tracks = list;
        for (const t of list) { this.byId[t.id] = t; t.f = []; }
        this.ready = true;
        if (this.onReady) this.onReady();
    }
    // the list as the page gets it
    info() { return { kind: this.kind, none: this.none, ready: this.ready, tracks: this.tracks.map((t) => ({ id: t.id, codec: t.codec, lang: t.lang, name: t.name, channels: t.channels, rate: t.rate, def: t.def, ours: t.ours })) }; }
    add(t, pos, at, data) {
        const f = t.f, one = { pos, t: at, d: data };
        let i = f.length;
        if (i && f[i - 1].pos >= pos) { i = this.index(f, pos); if (i < f.length && f[i].pos === pos) return; f.splice(i, 0, one); } else f.push(one);
        this.kept += data.length + 160;
        this.news = true;
    }
    index(f, pos) { let a = 0, b = f.length; while (a < b) { const k = (a + b) >> 1; if (f[k].pos < pos) a = k + 1; else b = k; } return a; }

    /* The bytes of an answer that starts at `at`, given one after the other */
    cursor(at) {
        const self = this;
        let pos = at, seg = null, few = null;
        return {
            push(chunk) {
                if (self.none || !chunk.length) return;
                // (what the file is, is read from its first 12 bytes: a first piece shorter than that waits for the next)
                if (few) { pos = 0; chunk = Buffer.concat([few, chunk]); few = null; }
                if (!self.kind && pos === 0 && chunk.length < 12) { few = chunk; pos = chunk.length; return; }
                if (!self.kind && !self.sniff(pos, chunk)) { pos += chunk.length; return; }
                if (self.kind === "mp4" && !self.frag && !self.ready) self.tables(pos, chunk);
                while (chunk.length) {
                    if (!seg || self.segs.indexOf(seg) < 0) seg = self.segAt(pos);
                    let n;
                    if (pos < seg.b) n = Math.min(chunk.length, seg.b - pos);                  // it went by before: nothing to read again
                    else {
                        const next = self.after(seg), join = next ? self.join(next) : 0;
                        n = next ? Math.min(chunk.length, join - pos) : chunk.length;
                        if (n > 0) { seg.walk.push(chunk.subarray(0, n)); seg.b = pos + n; }
                        seg.used = ++self.clock;
                        if (next && pos + n >= join) {                // it reaches a stretch that is known: one from here on
                            next.raw = seg.raw; next.a = Math.min(seg.a, next.a); next.joined = undefined;
                            self.segs.splice(self.segs.indexOf(seg), 1);
                            seg = next;
                        }
                    }
                    pos += n;
                    chunk = chunk.subarray(n);
                }
                self.trim();
                if (self.news) { self.news = false; if (self.onFrames) self.onFrames(); }
            },
            get pos() { return pos; }
        };
    }
    sniff(pos, c) {
        if (pos !== 0) return false;
        if (c.readUInt32BE(0) === ID.EBML) this.kind = "mkv";
        else if (/^(ftyp|moov|mdat|free|skip|wide|pnot)$/.test(c.toString("latin1", 4, 8))) this.kind = "mp4";
        else this.none = true;
        if (this.none && this.onReady) this.onReady();
        return !this.none;
    }
    segAt(pos) {
        for (const s of this.segs) if (pos >= s.raw && pos <= s.b) return s;
        const s = { raw: pos, a: Infinity, b: pos, used: 0, walk: null };
        if (this.kind === "mkv") { s.walk = new MkvWalk(this, pos, pos === 0); if (pos === 0) s.a = 0; }
        else if (this.frag) s.walk = new FragWalk(this, pos, false);
        else { s.walk = new Mp4Walk(this, pos); s.a = pos; }
        s.walk.seg = s;
        this.segs.push(s);
        return s;
    }
    // the next stretch already read after this one (those that found nothing yet are dropped on the way)
    after(seg) {
        let best = null;
        for (const s of this.segs) if (s !== seg && s.a !== Infinity && this.join(s) >= seg.b && (!best || s.a < best.a)) best = s;
        this.segs = this.segs.filter((s) => s === seg || s.a !== Infinity || !(s.raw >= seg.raw && s.b <= seg.b));
        return best;
    }
    /* An MP4's boxes from the start: over the big ones, to its tables (moov) */
    tables(pos, chunk) {
        const w = this.top || (this.top = { at: 0, need: 16, got: 0, buf: Buffer.alloc(16), moov: false });
        for (;;) {
            const want = w.at + w.got;
            if (want < pos || want >= pos + chunk.length) return;
            w.got += chunk.copy(w.buf, w.got, want - pos, Math.min(chunk.length, want - pos + w.need - w.got));
            if (w.got < w.need) return;
            if (w.moov) {
                let r = null;
                try { r = mp4Tracks(w.buf.subarray(w.head)); } catch (e) { r = null; }
                this.top = null;
                if (!r) { this.none = true; if (this.onReady) this.onReady(); return; }
                this.frag = r.frag;
                if (r.frag) {
                    // (what goes by before the first fragment carries nothing to play)
                    this.segs = [];
                    this.held = 0;
                    this.setTracks(r.tracks);
                    const s = { raw: 0, a: w.at + w.need, b: w.at + w.need, used: 0, walk: new FragWalk(this, w.at + w.need, true) };
                    s.walk.seg = s;
                    this.segs.push(s);
                } else { this.setTracks(r.tracks); for (const s of this.segs) s.walk.open(); this.held = 0; }
                return;
            }
            let s = w.buf.readUInt32BE(0), h = 8;
            const type = w.buf.toString("latin1", 4, 8);
            if (s === 1) { s = Number(w.buf.readBigUInt64BE(8)); h = 16; }
            if (s < h) { this.none = true; if (this.onReady) this.onReady(); return; }
            if (type === "moov") {
                if (s > 200e6) { this.none = true; return; }
                const b = Buffer.alloc(s); w.buf.copy(b, 0, 0, Math.min(16, s));
                w.buf = b; w.need = s; w.got = Math.min(16, s); w.moov = true; w.head = h;
            } else { w.at += s; w.got = 0; }
        }
    }
    trim() {
        while (this.kept > this.max && this.segs.length) {
            const full = this.segs.filter((s) => s.a !== Infinity && s.b > s.a).sort((x, y) => x.used - y.used);
            const s = full[0];
            if (!s) return;
            // the first frames of the stretch that has been idle the longest (of the one going by when it is alone)
            let cut = s.b;
            if (full.length === 1) { let first = Infinity; for (const t of this.tracks) if (t.f && t.f.length) { const i = Math.min(t.f.length - 1, 256); first = Math.min(first, t.f[i].pos); } cut = first; }
            if (!(cut > s.a)) return;
            for (const t of this.tracks) {
                if (!t.f) continue;
                const i = this.index(t.f, s.a), j = this.index(t.f, cut);
                for (const x of t.f.splice(i, j - i)) this.kept -= x.d.length + 160;
            }
            if (cut >= s.b) this.segs.splice(this.segs.indexOf(s), 1); else { s.a = cut; s.raw = cut; s.joined = undefined; }
        }
    }
    /* Where another stretch can hand over to this one. An MP4's may start in the middle of a sample, which it could not take:
       the one that comes goes on up to each track's first whole sample here (what both have is kept once) */
    join(s) {
        if (this.kind !== "mp4" || this.frag || !this.ready) return s.a;
        if (s.joined === undefined) {
            let j = s.a;
            for (const t of this.tracks) if (t.ours) { let a = 0, b = t.off.length; while (a < b) { const k = (a + b) >> 1; if (t.off[k] < s.a) a = k + 1; else b = k; } if (a < t.off.length) j = Math.max(j, t.off[a]); }
            s.joined = Math.min(j, s.b);
        }
        return s.joined;
    }
    segOf(pos) { for (const s of this.segs) if (pos >= s.a && pos < s.b) return s; return null; }

    /* The frames of a track from a time on, in order, as they come. next(): a frame, or null (none yet).
       The place it starts at: the frame that sounds at that time (and the one before it: the decoder needs its end). When it
       has not gone by yet, it is waited for; `late` ms later a start a little after it is taken (the sound begins there). */
    reader(id, at, late) {
        const self = this, t = this.byId[id], born = Date.now();
        let last = null;
        return {
            next() {
                if (!t || !t.f || !t.f.length) return null;
                const f = t.f;
                if (!last) {
                    let a = 0, b = f.length;
                    while (a < b) { const k = (a + b) >> 1; if (f[k].t <= at + 0.001) a = k + 1; else b = k; }
                    let i = a - 1;
                    if (i < 0 || at - f[i].t > 0.3) {
                        const n = f[a], s = n && self.segOf(n.pos);
                        if (!n || n.t > at + 3 || !(s && (s.raw === 0 || Date.now() - born > (late || 1500)))) return null;
                        i = a;
                    } else if (i > 0 && self.segOf(f[i].pos) === self.segOf(f[i - 1].pos)) i--;
                    return (last = f[i]);
                }
                const i = self.index(f, last.pos + 1), n = f[i];
                if (!n || !self.segOf(last.pos) || self.segOf(n.pos) !== self.segOf(last.pos)) return null;
                return (last = n);
            },
            // nothing more will come: the file has been read to its end
            get done() { if (!last) return false; const s = self.segOf(last.pos); return !!(s && self.size && s.b >= self.size && self.index(t.f, last.pos + 1) >= t.f.length); }
        };
    }
}
module.exports = { Movie, vint, mp4Tracks, mkvTracks, span };

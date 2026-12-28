/* The source of APL TV's MKV reader. Two copies are made of it, never edited by hand: ios/node/mkv.js (tools/make-ios.py)
   and the block makeMKV of app/service/service.js (tools/mkv/embed.py; (2.4.5, #148) a Samsung whose player never starts
   an MKV gets the same pictures and sound in this file's HLS).

   APL TV on iPhone and iPad: a film or an episode in MKV (Matroska) played by AVPlayer (ios/Sources/Player.swift).
   AVPlayer reads MP4 and HLS but not MKV, the box many providers put their films and episodes in. Nothing here is
   decoded or encoded again: the file's own pictures and sound only change boxes, into fragmented MP4 pieces of about
   6 seconds listed in an HLS playlist (VOD), which AVPlayer plays like any other film, with its own seeking, sound
   tracks and subtitles.
   - Where each piece starts: the file's index (its Cues: the key pictures and where they are in the file), read once
     after the file's head. Each piece is read from the provider by its bytes (a range): seeking never reads the file
     from its start.
   - One connection to the provider at a time (#34: many allow only one). The pieces are read one after the other on
     it, a few ahead of what AVPlayer asks, and it waits while AVPlayer has enough. A seek closes it and opens another
     where the picture now is.
   - Picture: H.264 and HEVC, as they are. Sound: AAC, AC-3 and E-AC-3, as they are, each a sound track of its own
     for AVPlayer (the player's sound choice). DTS, TrueHD, FLAC, Opus, Vorbis, MP3... are left out: the picture plays
     without sound when the film has nothing else, and the app says why.
   - Subtitles written as text (SRT, ASS, WebVTT): kept as the pieces are read, and given to the player (Player.swift)
     for the minute around what plays (/cues): it hands them to the page as AVPlayer's own subtitles would be. Not in
     the HLS: AVPlayer waits for a chosen subtitle track's pieces before it shows the picture, and here they come
     only as the film is read (the picture stood still). Subtitles that are pictures (PGS, VobSub) cannot: left out.
   On 127.0.0.1:8775, node/live.js handing over:
     GET /ios/open?u=<address>&mkv=1         {kind: "mkv", hls: <main playlist>} or {kind: "mkv-...", what} (live.js)
     GET /ios/mkv/<id>/main.m3u8             what the film holds: its picture and sound tracks
     GET /ios/mkv/<id>/v.m3u8, a<n>.m3u8                         each one's pieces
     GET /ios/mkv/<id>/v-init.mp4, a<n>-init.mp4                 what AVPlayer reads before the pieces
     GET /ios/mkv/<id>/v<k>.m4s, a<n>-<k>.m4s                    a piece
     GET /ios/mkv/<id>/cues?t=<n>&from=<s>&to=<s>                subtitle track n's lines between two times (as far
                                                                 as the film is read): {cues: [[start, end, text]]}
   Matroska's layout: matroska.org/technical/elements.html. MP4's boxes: ISO/IEC 14496-12 and 14496-15. AC-3 and
   E-AC-3 in MP4: ETSI TS 102 366 Annex F. Written here from those, no library. */
"use strict";
var http = require("http"), https = require("https"), zlib = require("zlib"), URLc = require("url").URL;

var TARGET = 6;                       // seconds a piece lasts at least (each starts on a key picture)
var AHEAD = 3;                        // pieces read ahead of the last one AVPlayer asked for
var KEEP_BYTES = 160 * 1048576;       // what may wait in memory, read ahead
var HEAD_BYTES = 262144;              // the file's head: its tracks, its table of contents
var TRIES = 5;
var log = function (s) { console.log("[mkv] " + s); };
var cur = null, PORT = +process.env.APLTV_LIVE_PORT || 8775;
var ALIGN = 0;                            // a TV: a picture's size given as the decoder has it (setup)
var BASE = "", UA0 = "APL TV (iOS)";      // the pieces' address and the name given when none is asked for (config)

function redact(s) {
    return String(s).replace(/(username|password)=([^&\s"]+)/gi, "$1=***").replace(/\/(live|movie|series|timeshift)\/[^\/\s"]+\/[^\/\s"]+\//gi, "/$1/***/***/");
}

/* ---------- EBML, Matroska's way of writing: an id, a size, then the content ---------- */
var E = { EBML: 0x1A45DFA3, DOCTYPE: 0x4282, SEGMENT: 0x18538067, SEEKHEAD: 0x114D9B74, SEEK: 0x4DBB, SEEKID: 0x53AB,
          SEEKPOS: 0x53AC, INFO: 0x1549A966, SCALE: 0x2AD7B1, DURATION: 0x4489, TRACKS: 0x1654AE6B, ENTRY: 0xAE,
          NUMBER: 0xD7, TYPE: 0x83, ENABLED: 0xB9, DEFAULT: 0x88, FORCED: 0x55AA, DEFDUR: 0x23E383, NAME: 0x536E,
          LANG: 0x22B59C, BCP47: 0x22B59D, CODEC: 0x86, PRIVATE: 0x63A2, VIDEO: 0xE0, PW: 0xB0, PH: 0xBA, DW: 0x54B0,
          DH: 0x54BA, DUNIT: 0x54B2, COLOUR: 0x55B0, MATRIX: 0x55B1, RANGE: 0x55B9, TRANSFER: 0x55BA, PRIMARIES: 0x55BB,
          AUDIO: 0xE1, RATE: 0xB5, OUTRATE: 0x78B5, CHANNELS: 0x9F, ENCODINGS: 0x6D80, ENCODING: 0x6240, ENCTYPE: 0x5033,
          ENCSCOPE: 0x5032, COMPRESSION: 0x5034, COMPALGO: 0x4254, COMPSETTINGS: 0x4255, ENCRYPTION: 0x5035,
          CLUSTER: 0x1F43B675, TIMESTAMP: 0xE7, SIMPLEBLOCK: 0xA3, BLOCKGROUP: 0xA0, BLOCK: 0xA1, BLOCKDUR: 0x9B,
          REFBLOCK: 0xFB, CUES: 0x1C53BB6B, CUEPOINT: 0xBB, CUETIME: 0xB3, CUEPOS: 0xB7, CUETRACK: 0xF7,
          CUECLUSTER: 0xF1, CHAPTERS: 0x1043A770, TAGS: 0x1254C367, ATTACHMENTS: 0x1941A469 };
// what can follow the clusters at the segment's own level: a cluster of unknown size ends there
var TOP = {}; [E.SEEKHEAD, E.INFO, E.TRACKS, E.CLUSTER, E.CUES, E.CHAPTERS, E.TAGS, E.ATTACHMENTS].forEach(function (i) { TOP[i] = 1; });

/* One number at b[p]: { v, next }. A size of all ones is unknown (Infinity). null: the bytes stop first. */
function vint(b, p, n, isId) {
    if (p >= n) return null;
    var first = b[p], len = 1, mask = 0x80;
    while (len <= 8 && !(first & mask)) { mask >>= 1; len++; }
    if (len > 8) return { v: -1, next: p + 1 };
    if (p + len > n) return null;
    var v = isId ? first : first & (mask - 1), ones = (first & (mask - 1)) === mask - 1;
    for (var i = 1; i < len; i++) { v = v * 256 + b[p + i]; if (b[p + i] !== 255) ones = false; }
    return { v: !isId && ones ? Infinity : v, next: p + len };
}
/* An element's head at b[p]: { id, at (where its content starts), size }; null: cut short */
function head(b, p, n) {
    var a = vint(b, p, n, true); if (!a) return null;
    if (a.v < 0) return { id: -1, at: p + 1, size: 0 };
    var c = vint(b, a.next, n, false); if (!c) return null;
    return { id: a.v, at: c.next, size: c.v };
}
function walk(b, s, e, fn) {
    var p = s;
    while (p < e) {
        var h = head(b, p, e);
        if (!h || h.id < 0 || h.size === Infinity || h.at + h.size > e) return;
        fn(h.id, h.at, h.at + h.size);
        p = h.at + h.size;
    }
}
function uint(b, s, e) { var v = 0; for (var i = s; i < e; i++) v = v * 256 + b[i]; return v; }
function float(b, s, e) { return e - s === 4 ? b.readFloatBE(s) : e - s === 8 ? b.readDoubleBE(s) : 0; }
function text(b, s, e) { while (e > s && b[e - 1] === 0) e--; return b.toString("utf8", s, e); }

/* ---------- the file's head: its table of contents, its clock, its tracks ---------- */
function parseSeeks(b, s, e, segAt, into) {
    walk(b, s, e, function (id, a, z) {
        if (id !== E.SEEK) return;
        var sid = 0, pos = -1;
        walk(b, a, z, function (i2, a2, z2) { if (i2 === E.SEEKID) sid = uint(b, a2, z2); else if (i2 === E.SEEKPOS) pos = uint(b, a2, z2); });
        if (sid && pos >= 0 && !into[sid]) into[sid] = segAt + pos;
    });
}
function parseInfo(b, s, e) {
    var o = { scale: 1000000, duration: 0 };
    walk(b, s, e, function (id, a, z) {
        if (id === E.SCALE) o.scale = uint(b, a, z) || 1000000;
        else if (id === E.DURATION) o.duration = float(b, a, z);
    });
    return o;
}
function parseTracks(b, s, e) {
    var out = [];
    walk(b, s, e, function (id, a, z) {
        if (id !== E.ENTRY) return;
        var t = { num: 0, type: 0, codec: "", priv: null, defDur: 0, name: "", lang: "eng", bcp47: "", isDefault: 1, forced: 0,
                  enabled: 1, pw: 0, ph: 0, dw: 0, dh: 0, dunit: 0, colour: null, rate: 8000, outRate: 0, ch: 1,
                  strip: null, inflate: false, inflatePriv: false, encrypted: false };
        walk(b, a, z, function (i, s2, e2) {
            switch (i) {
            case E.NUMBER: t.num = uint(b, s2, e2); break;
            case E.TYPE: t.type = uint(b, s2, e2); break;
            case E.ENABLED: t.enabled = uint(b, s2, e2); break;
            case E.DEFAULT: t.isDefault = uint(b, s2, e2); break;
            case E.FORCED: t.forced = uint(b, s2, e2); break;
            case E.DEFDUR: t.defDur = uint(b, s2, e2); break;
            case E.NAME: t.name = text(b, s2, e2); break;
            case E.LANG: t.lang = text(b, s2, e2); break;
            case E.BCP47: t.bcp47 = text(b, s2, e2); break;
            case E.CODEC: t.codec = text(b, s2, e2); break;
            case E.PRIVATE: t.priv = Buffer.from(b.subarray(s2, e2)); break;
            case E.VIDEO:
                walk(b, s2, e2, function (v, s3, e3) {
                    if (v === E.PW) t.pw = uint(b, s3, e3); else if (v === E.PH) t.ph = uint(b, s3, e3);
                    else if (v === E.DW) t.dw = uint(b, s3, e3); else if (v === E.DH) t.dh = uint(b, s3, e3);
                    else if (v === E.DUNIT) t.dunit = uint(b, s3, e3);
                    else if (v === E.COLOUR) {
                        var c = t.colour = { matrix: 2, range: 0, transfer: 2, primaries: 2 };
                        walk(b, s3, e3, function (k, s4, e4) {
                            if (k === E.MATRIX) c.matrix = uint(b, s4, e4); else if (k === E.RANGE) c.range = uint(b, s4, e4);
                            else if (k === E.TRANSFER) c.transfer = uint(b, s4, e4); else if (k === E.PRIMARIES) c.primaries = uint(b, s4, e4);
                        });
                    }
                });
                break;
            case E.AUDIO:
                walk(b, s2, e2, function (v, s3, e3) {
                    if (v === E.RATE) t.rate = float(b, s3, e3) || 8000; else if (v === E.OUTRATE) t.outRate = float(b, s3, e3);
                    else if (v === E.CHANNELS) t.ch = uint(b, s3, e3) || 1;
                });
                break;
            case E.ENCODINGS:
                walk(b, s2, e2, function (v, s3, e3) {
                    if (v !== E.ENCODING) return;
                    var type = 0, scope = 1, algo = -1, settings = null;
                    walk(b, s3, e3, function (k, s4, e4) {
                        if (k === E.ENCTYPE) type = uint(b, s4, e4); else if (k === E.ENCSCOPE) scope = uint(b, s4, e4);
                        else if (k === E.ENCRYPTION) type = 1;
                        else if (k === E.COMPRESSION) {
                            algo = 0;
                            walk(b, s4, e4, function (m, s5, e5) {
                                if (m === E.COMPALGO) algo = uint(b, s5, e5); else if (m === E.COMPSETTINGS) settings = Buffer.from(b.subarray(s5, e5));
                            });
                        }
                    });
                    if (type === 1) { t.encrypted = true; return; }
                    if (algo === 3 && settings && (scope & 1)) t.strip = settings;          // header stripping
                    else if (algo === 0) { if (scope & 1) t.inflate = true; if (scope & 2) t.inflatePriv = true; }
                    else if (algo > 0) t.encrypted = true;                                  // bzlib, lzo: not read here
                });
                break;
            }
        });
        if (t.inflatePriv && t.priv) { try { t.priv = zlib.inflateSync(t.priv); } catch (x) { t.priv = null; } }
        if (t.num) out.push(t);
    });
    return out;
}
function parseCues(b, s, e, segAt) {
    var out = [];
    walk(b, s, e, function (id, a, z) {
        if (id !== E.CUEPOINT) return;
        var time = -1;
        walk(b, a, z, function (i, s2, e2) {
            if (i === E.CUETIME) time = uint(b, s2, e2);
            else if (i === E.CUEPOS) {
                var tr = 0, pos = -1;
                walk(b, s2, e2, function (k, s3, e3) { if (k === E.CUETRACK) tr = uint(b, s3, e3); else if (k === E.CUECLUSTER) pos = uint(b, s3, e3); });
                if (time >= 0 && pos >= 0) out.push({ t: time, track: tr, pos: segAt + pos });
            }
        });
    });
    return out;
}

/* ---------- MP4's boxes ---------- */
function u8(v) { return Buffer.from([v & 255]); }
function u16(v) { var b = Buffer.alloc(2); b.writeUInt16BE(v & 0xFFFF); return b; }
function u32(v) { var b = Buffer.alloc(4); b.writeUInt32BE(v >>> 0); return b; }
function u64(v) { var b = Buffer.alloc(8); b.writeUInt32BE(Math.floor(v / 4294967296) >>> 0, 0); b.writeUInt32BE((v % 4294967296) >>> 0, 4); return b; }
function box(type) {
    var parts = Array.prototype.slice.call(arguments, 1), body = Buffer.concat(parts), h = Buffer.alloc(8);
    h.writeUInt32BE(8 + body.length, 0); h.write(type, 4, 4, "latin1");
    return Buffer.concat([h, body]);
}
function full(type, version, flags) {
    var parts = Array.prototype.slice.call(arguments, 3);
    return box.apply(null, [type, u32(((version & 255) << 24) | (flags & 0xFFFFFF))].concat(parts));
}
var MATRIX = Buffer.concat([u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000)]);
function langCode(l) {
    var c = String(l || "und").toLowerCase().replace(/[^a-z]/g, "").slice(0, 3);
    if (c.length !== 3) c = "und";
    return ((c.charCodeAt(0) - 0x60) << 10) | ((c.charCodeAt(1) - 0x60) << 5) | (c.charCodeAt(2) - 0x60);
}
function initSegment(kind, timescale, w, h, entry, lang) {
    var video = kind === "v";
    var tkhd = full("tkhd", 0, 3, u32(0), u32(0), u32(1), u32(0), u32(0), Buffer.alloc(8), u16(0), u16(0), u16(video ? 0 : 0x0100), u16(0),
                    MATRIX, u32(video ? w * 65536 : 0), u32(video ? h * 65536 : 0));
    var mdhd = full("mdhd", 0, 0, u32(0), u32(0), u32(timescale), u32(0), u16(langCode(lang)), u16(0));
    var hdlr = full("hdlr", 0, 0, u32(0), Buffer.from(video ? "vide" : "soun", "latin1"), Buffer.alloc(12), Buffer.from((video ? "VideoHandler" : "SoundHandler") + "\0", "latin1"));
    var mhd = video ? full("vmhd", 0, 1, u16(0), u16(0), u16(0), u16(0)) : full("smhd", 0, 0, u16(0), u16(0));
    var dinf = box("dinf", full("dref", 0, 0, u32(1), full("url ", 0, 1)));
    var stbl = box("stbl", full("stsd", 0, 0, u32(1), entry), full("stts", 0, 0, u32(0)), full("stsc", 0, 0, u32(0)),
                   full("stsz", 0, 0, u32(0), u32(0)), full("stco", 0, 0, u32(0)));
    var trak = box("trak", tkhd, box("mdia", mdhd, hdlr, box("minf", mhd, dinf, stbl)));
    var mvhd = full("mvhd", 0, 0, u32(0), u32(0), u32(1000), u32(0), u32(0x10000), u16(0x0100), Buffer.alloc(10), MATRIX, Buffer.alloc(24), u32(2));
    var mvex = box("mvex", full("trex", 0, 0, u32(1), u32(1), u32(0), u32(0), u32(0)));
    var ftyp = box("ftyp", Buffer.from("iso5", "latin1"), u32(512), Buffer.from("iso5iso6mp41", "latin1"));
    return Buffer.concat([ftyp, box("moov", mvhd, trak, mvex)]);
}
/* one piece: moof (where each picture or sound is, how long it lasts) then mdat (them) */
function fragment(seq, base, samples, video) {
    var n = samples.length, per = video ? 16 : 8, flags = 0x000001 | 0x000100 | 0x000200 | (video ? 0x000400 | 0x000800 : 0);
    var tr = Buffer.alloc(8 + n * per), size = 0;
    tr.writeUInt32BE(n, 0);
    for (var i = 0; i < n; i++) {
        var s = samples[i], o = 8 + i * per;
        tr.writeUInt32BE(Math.max(0, s.dur) >>> 0, o); tr.writeUInt32BE(s.data.length, o + 4);
        if (video) { tr.writeUInt32BE(s.key ? 0x02000000 : 0x01010000, o + 8); tr.writeInt32BE(s.cto | 0, o + 12); }
        size += s.data.length;
    }
    function build() {
        return box("moof", full("mfhd", 0, 0, u32(seq)),
                   box("traf", full("tfhd", 0, 0x020000, u32(1)), full("tfdt", 1, 0, u64(Math.max(0, base))), full("trun", video ? 1 : 0, flags, tr)));
    }
    var moof = build();
    tr.writeInt32BE(moof.length + 8, 4);           // where the first sample's bytes are, from the moof's start
    moof = build();
    var mh = Buffer.alloc(8); mh.writeUInt32BE(8 + size, 0); mh.write("mdat", 4, 4, "latin1");
    return [moof, mh].concat(samples.map(function (s) { return s.data; }));
}

/* ---------- the codecs: what AVPlayer is told about each track ---------- */
function hex2(v) { return (v < 16 ? "0" : "") + v.toString(16); }
function avcCodec(p) { return p && p.length > 4 ? "avc1." + hex2(p[1]) + hex2(p[2]) + hex2(p[3]) : "avc1.640028"; }
function hevcCodec(p) {
    if (!p || p.length < 13) return "hvc1.1.6.L120.90";
    var space = p[1] >> 6, tier = (p[1] >> 5) & 1, prof = p[1] & 31, compat = p.readUInt32BE(2), rev = 0;
    for (var i = 0; i < 32; i++) if (compat & (1 << i)) rev |= 1 << (31 - i);
    var s = "hvc1." + ["", "A", "B", "C"][space] + prof + "." + (rev >>> 0).toString(16).toUpperCase() + "." + (tier ? "H" : "L") + p[12];
    var cons = [p[6], p[7], p[8], p[9], p[10], p[11]];
    while (cons.length && !cons[cons.length - 1]) cons.pop();
    cons.forEach(function (c) { s += "." + c.toString(16).toUpperCase(); });
    return s;
}
var AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
function ascInfo(asc) {
    if (!asc || asc.length < 2) return null;
    var pos = 0;
    function read(n) { var v = 0; while (n--) { v = v * 2 + ((asc[pos >> 3] >> (7 - (pos & 7))) & 1); pos++; } return v; }
    var aot = read(5); if (aot === 31) aot = 32 + read(6);
    var fi = read(4), rate = fi === 15 ? read(24) : AAC_RATES[fi] || 48000, ch = read(4);
    return { aot: aot, rate: rate, ch: ch };
}
function makeAsc(t) {
    var aot = /MAIN/.test(t.codec) ? 1 : /SSR/.test(t.codec) ? 3 : /LTP/.test(t.codec) ? 4 : 2;
    var fi = AAC_RATES.indexOf(Math.round(t.rate)); if (fi < 0) fi = 3;
    var v = (aot << 11) | (fi << 7) | ((t.ch & 15) << 3);
    return Buffer.from([v >> 8, v & 255]);
}
function descr(tag, body) {
    var n = body.length;
    return Buffer.concat([Buffer.from([tag, 0x80 | ((n >> 21) & 127), 0x80 | ((n >> 14) & 127), 0x80 | ((n >> 7) & 127), n & 127]), body]);
}
function audioEntry(type, ch, rate, extra) {
    return box(type, Buffer.alloc(6), u16(1), Buffer.alloc(8), u16(ch), u16(16), u16(0), u16(0), u32(rate < 65536 ? rate * 65536 : 0), extra);
}
/* AC-3's first frame: what dac3 says */
function bitReader(b, from) {
    var pos = from * 8;
    return function (n) { var v = 0; while (n--) { v = v * 2 + ((b[pos >> 3] >> (7 - (pos & 7))) & 1); pos++; } return v; };
}
function ac3Info(f) {
    if (!f || f.length < 8 || f[0] !== 0x0B || f[1] !== 0x77) return null;
    var r = bitReader(f, 4), fscod = r(2), frmsizecod = r(6), bsid = r(5), bsmod = r(3), acmod = r(3);
    if (bsid > 10) return null;
    if ((acmod & 1) && acmod !== 1) r(2);
    if (acmod & 4) r(2);
    if (acmod === 2) r(2);
    var lfeon = r(1);
    return { fscod: fscod, bsid: bsid, bsmod: bsmod, acmod: acmod, lfeon: lfeon, brc: frmsizecod >> 1, rate: [48000, 44100, 32000][fscod] || 48000 };
}
var EAC3_RATES = [48000, 44100, 32000], EAC3_HALF = [24000, 22050, 16000], BLOCKS = [1, 2, 3, 6];
function eac3Frames(f) {
    var out = [], p = 0;
    while (f && p + 6 <= f.length && f[p] === 0x0B && f[p + 1] === 0x77) {
        var r = bitReader(f, p + 2), strmtyp = r(2), subid = r(3), frmsiz = r(11), fscod = r(2), blk = 3, rate;
        if (fscod === 3) { rate = EAC3_HALF[r(2)] || 24000; } else { blk = r(2); rate = EAC3_RATES[fscod]; }
        var acmod = r(3), lfeon = r(1), bsid = r(5), size = (frmsiz + 1) * 2, chanmap = 0;
        r(5); if (r(1)) r(8);
        if (acmod === 0) { r(5); if (r(1)) r(8); }
        if (strmtyp === 1 && r(1)) chanmap = r(16);
        out.push({ strmtyp: strmtyp, subid: subid, size: size, fscod: fscod === 3 ? 0 : fscod, rate: rate, blocks: BLOCKS[blk],
                   acmod: acmod, lfeon: lfeon, bsid: bsid, chanmap: chanmap });
        if (size < 6) break;
        p += size;
    }
    return out;
}
function dec3(frames) {
    var ind = [], kbps = 0;
    frames.forEach(function (s) {
        kbps += s.size * 8 * s.rate / (s.blocks * 256) / 1000;
        if (s.strmtyp !== 1) ind.push({ s: s, deps: 0, loc: 0 });
        else if (ind.length) {
            var last = ind[ind.length - 1], m = s.chanmap;
            last.deps++;
            // chanmap's places Lc/Rc .. Cvh (5 to 12) and LFE2 (14): dec3's chan_loc, in that order
            [5, 6, 7, 8, 9, 10, 11, 12, 14].forEach(function (place, i) { if ((m >> (15 - place)) & 1) last.loc |= 1 << (8 - i); });
        }
    });
    if (!ind.length) return null;
    var bits = [], push = function (v, n) { for (var i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
    push(Math.min(8191, Math.round(kbps)), 13); push(ind.length - 1, 3);
    ind.forEach(function (x) {
        push(x.s.fscod, 2); push(x.s.bsid, 5); push(0, 1); push(0, 1); push(0, 3); push(x.s.acmod, 3); push(x.s.lfeon, 1); push(0, 3);
        push(x.deps, 4); if (x.deps) push(x.loc, 9); else push(0, 1);
    });
    while (bits.length % 8) bits.push(0);
    var out = Buffer.alloc(bits.length / 8);
    for (var i = 0; i < bits.length; i++) if (bits[i]) out[i >> 3] |= 0x80 >> (i & 7);
    return out;
}

/* ---------- languages: HLS wants a BCP 47 tag ---------- */
var LANG2 = { eng: "en", fre: "fr", fra: "fr", ger: "de", deu: "de", spa: "es", ita: "it", por: "pt", dut: "nl", nld: "nl",
              rus: "ru", jpn: "ja", chi: "zh", zho: "zh", kor: "ko", ara: "ar", pol: "pl", tur: "tr", swe: "sv", nor: "no",
              nob: "nb", dan: "da", fin: "fi", gre: "el", ell: "el", heb: "he", hin: "hi", hun: "hu", cze: "cs", ces: "cs",
              rum: "ro", ron: "ro", bul: "bg", hrv: "hr", srp: "sr", slv: "sl", slo: "sk", slk: "sk", ukr: "uk", tha: "th",
              vie: "vi", ind: "id", may: "ms", msa: "ms", per: "fa", fas: "fa", cat: "ca", baq: "eu", eus: "eu", glg: "gl",
              ice: "is", isl: "is", est: "et", lav: "lv", lit: "lt", alb: "sq", sqi: "sq", bos: "bs", mac: "mk", mkd: "mk",
              tam: "ta", tel: "te", ben: "bn", urd: "ur", fil: "fil", tgl: "tl" };
function langTag(t) {
    if (t.bcp47 && t.bcp47 !== "und") return t.bcp47;
    var l = String(t.lang || "").toLowerCase();
    if (!l || l === "und" || l === "mul" || l === "zxx" || l === "mis") return "";
    return LANG2[l] || l;
}
function q(s) { return String(s).replace(/["\r\n]/g, "'"); }

/* ---------- subtitles: their words, as the page shows them (no styles, no tags) ---------- */
function subText(t, buf) {
    var s = buf.toString("utf8").replace(/\0+$/, "");
    if (/S_TEXT\/(ASS|SSA)|^S_(ASS|SSA)$/.test(t.codec)) {
        var i = 0, c = 0;
        while (c < 8 && i < s.length) { if (s[i] === ",") c++; i++; }
        if (c === 8) s = s.slice(i);
        if (/\{[^}]*\\p[1-9]/.test(s)) return "";                // a drawing, not words
        s = s.replace(/\\[Nn]/g, "\n").replace(/\\h/g, " ");
    }
    s = s.replace(/\r/g, "").replace(/\{[^}]*\}/g, "").replace(/<\/?[a-z][^>]*>/gi, "");
    return s.split("\n").map(function (x) { return x.trim(); }).filter(Boolean).join("\n");
}

/* ---------- one film ---------- */
function Session(id, url, ua) {
    this.id = id; this.url = url; this.ua = ua; this.used = Date.now(); this.closed = false;
    this.total = 0; this.segs = {}; this.subs = {}; this.subsDone = {}; this.waiters = []; this.bytes = 0;
    this.askV = -1; this.askA = -1; this.r = null; this.ticket = null; this.lastClose = 0; this.restartTimer = null; this.readBytes = 0;
}
/* A request to the provider, from byte `from` (to `to`, or the end), redirects followed, tried again a few times:
   a provider that allows one connection may still count the one just closed */
Session.prototype.fetch = function (from, to, cb) {
    var me = this, tries = 0;
    function attempt() {
        if (me.closed) return;
        var wait = Math.max(0, me.lastClose + 150 - Date.now());
        setTimeout(function () {
            if (me.closed) return;
            var ticket = me.ticket = { dead: false, rq: null, res: null };
            request(me.url, me.ua, from, to, ticket, 0, false, function (err, res) {
                if (ticket.dead || me.closed) { if (res) res.destroy(); return; }
                var bad = err ? err.message : res.statusCode >= 400 ? "HTTP " + res.statusCode : "";
                if (!bad && res.statusCode === 206) {
                    var cr = /bytes\s+(\d+)-\d+\/(\d+|\*)/i.exec(res.headers["content-range"] || "");
                    if (cr && +cr[1] !== from) bad = "the provider answered other bytes";
                    else if (cr && cr[2] !== "*") me.total = +cr[2];
                } else if (!bad && res.statusCode === 200 && res.headers["content-length"] && !me.total) me.total = +res.headers["content-length"];
                if (bad) {
                    if (res) res.resume();
                    me.drop(ticket);
                    // (2.4.4) refused before anything was read: twice, then the app asks under other players' names (js/player.js tryNames)
                    if (++tries >= (!me.readBytes && /^HTTP 4(01|03|06|51)$/.test(bad) ? 2 : TRIES) || /^HTTP 4(04|10)$/.test(bad)) { cb(new Error(bad)); return; }
                    log(me.id + ": " + bad + ", again (" + tries + ")");
                    setTimeout(attempt, 700 * tries);
                    return;
                }
                cb(null, res, ticket);
            });
        }, wait);
    }
    attempt();
};
Session.prototype.drop = function (ticket) {
    if (!ticket || ticket.dead) return;
    ticket.dead = true;
    try { if (ticket.res) ticket.res.destroy(); } catch (e) {}
    try { if (ticket.rq) ticket.rq.destroy(); } catch (e) {}
    this.lastClose = Date.now();
    if (this.ticket === ticket) this.ticket = null;
};
/* `len` bytes from `from` (fewer at the file's end): the connection is closed as soon as they are in. A provider that
   gives the whole file for a range starting at 0 is read only as far as needed. */
Session.prototype.read = function (from, len, cb, again) {
    var me = this;
    this.fetch(from, from + len - 1, function (err, res, ticket) {
        if (err) { cb(err); return; }
        var got = [], n = 0, done = false, skip = res.statusCode === 200 ? from : 0, last = Date.now();
        if (skip > 8 * 1048576) { me.drop(ticket); cb(new Error("the provider does not give a file from its middle")); return; }
        function finish() {
            if (done) return; done = true;
            clearInterval(stall);
            me.drop(ticket);
            cb(null, Buffer.concat(got).subarray(0, len));
        }
        /* a provider that answers, then sends nothing (seen on GitHub's Mac, an iPad's film head): after 12 s what came
           is kept, or the bytes are asked again (twice), instead of waiting until the player gives up (40 s) */
        var stall = setInterval(function () {
            if (done || me.closed) { clearInterval(stall); return; }
            if (Date.now() - last < 12000) return;
            if (n) { log(me.id + ": the provider stopped sending, " + n + " bytes kept"); finish(); return; }
            done = true; clearInterval(stall); me.drop(ticket);
            if ((again || 0) < 2) { log(me.id + ": nothing came for 12 s, asked again"); me.read(from, len, cb, (again || 0) + 1); }
            else cb(new Error("the provider sends nothing"));
        }, 1000);
        res.on("data", function (c) {
            last = Date.now();
            if (skip) { if (c.length <= skip) { skip -= c.length; return; } c = c.subarray(skip); skip = 0; }
            got.push(c); n += c.length; me.readBytes += c.length;
            if (n >= len) finish();
        });
        res.on("end", finish);
        // cut short: what came is kept (a table of contents may still be whole in it)
        res.on("error", function (e) { if (done) return; if (n) { finish(); return; } done = true; me.drop(ticket); cb(e); });
    });
};
/* a whole element at `pos` (the index, a table of contents) */
Session.prototype.element = function (pos, cb) {
    var me = this;
    this.read(pos, 65536, function (err, b) {
        if (err) { cb(err); return; }
        var h = head(b, 0, b.length);
        if (!h || h.id < 0 || h.size === Infinity) { cb(new Error("no element at " + pos)); return; }
        if (h.at + h.size <= b.length) { cb(null, h.id, b.subarray(h.at, h.at + h.size)); return; }
        if (h.size > 32 * 1048576) { cb(new Error("element too big")); return; }
        me.read(pos, h.at + h.size, function (e2, b2) {
            if (e2) { cb(e2); return; }
            if (b2.length < h.at + h.size) { cb(new Error("element cut short")); return; }
            cb(null, h.id, b2.subarray(h.at, h.at + h.size));
        });
    });
};

/* The file's head, its index, its tracks: what AVPlayer is given (cb gets live.js's answer) */
Session.prototype.start = function (cb) {
    var me = this;
    this.read(0, HEAD_BYTES, function (err, b) {
        if (err) { cb({ kind: "mkv", error: "head: " + err.message }); return; }
        var h = head(b, 0, b.length);
        if (!h || h.id !== E.EBML) { cb({ kind: "mkv", error: "not Matroska" }); return; }
        var p = h.at + h.size, sg = head(b, p, b.length);
        while (sg && sg.id === 0xEC) { p = sg.at + sg.size; sg = head(b, p, b.length); }
        if (!sg || sg.id !== E.SEGMENT) { cb({ kind: "mkv", error: "no segment" }); return; }
        var segAt = me.segAt = sg.at, seeks = {}, info = null, tracks = null;
        me.firstCluster = 0;
        p = sg.at;
        while (p < b.length) {
            var e = head(b, p, b.length);
            if (!e || e.id < 0 || e.size === Infinity) break;
            var end = e.at + e.size;
            if (e.id === E.CLUSTER) { me.firstCluster = p; break; }
            if (end > b.length) break;
            if (e.id === E.SEEKHEAD) parseSeeks(b, e.at, end, segAt, seeks);
            else if (e.id === E.INFO) info = parseInfo(b, e.at, end);
            else if (e.id === E.TRACKS) tracks = parseTracks(b, e.at, end);
            p = end;
        }
        var steps = [];
        if (!info && seeks[E.INFO]) steps.push(function (next) { me.element(seeks[E.INFO], function (er, id, c) { if (!er && id === E.INFO) info = parseInfo(c, 0, c.length); next(); }); });
        if (!tracks && seeks[E.TRACKS]) steps.push(function (next) { me.element(seeks[E.TRACKS], function (er, id, c) { if (!er && id === E.TRACKS) tracks = parseTracks(c, 0, c.length); next(); }); });
        // a second table of contents (at the file's end): where the index is, when the first does not say
        if (!seeks[E.CUES] && seeks[E.SEEKHEAD]) steps.push(function (next) { me.element(seeks[E.SEEKHEAD], function (er, id, c) { if (!er && id === E.SEEKHEAD) parseSeeks(c, 0, c.length, segAt, seeks); next(); }); });
        var cues = null;
        steps.push(function (next) {
            if (!seeks[E.CUES]) { next(); return; }
            me.cuesAt = seeks[E.CUES];
            me.element(seeks[E.CUES], function (er, id, c) { if (!er && id === E.CUES) cues = parseCues(c, 0, c.length, segAt); else if (er) log(me.id + ": index: " + er.message); next(); });
        });
        (function run() {
            if (me.closed) return;
            var f = steps.shift();
            if (f) { f(run); return; }
            me.setup(info || { scale: 1000000, duration: 0 }, tracks || [], cues, cb);
        })();
    });
};
var VIDEO_NAMES = { "V_MPEG4/ISO/ASP": "MPEG-4", "V_MPEG4/ISO/SP": "MPEG-4", "V_MPEG4/ISO/AP": "MPEG-4", "V_MPEG2": "MPEG-2", "V_MPEG1": "MPEG-1",
                    "V_MS/VFW/FOURCC": "AVI (VfW)", "V_VP8": "VP8", "V_VP9": "VP9", "V_AV1": "AV1", "V_THEORA": "Theora", "V_REAL/RV40": "RealVideo" };
function audioName(c) {
    if (/^A_DTS/.test(c)) return "DTS"; if (/^A_TRUEHD/.test(c)) return "TrueHD"; if (/^A_FLAC/.test(c)) return "FLAC";
    if (/^A_OPUS/.test(c)) return "Opus"; if (/^A_VORBIS/.test(c)) return "Vorbis"; if (/^A_MPEG\/L3/.test(c)) return "MP3";
    if (/^A_MPEG\/L2/.test(c)) return "MP2"; if (/^A_PCM/.test(c)) return "PCM"; if (/^A_ALAC/.test(c)) return "ALAC";
    return c.replace(/^A_/, "");
}
Session.prototype.setup = function (info, tracks, cues, cb) {
    var me = this;
    this.scale = info.scale;
    var tps = 1e9 / info.scale;                                           // the file's ticks per second
    this.tps = tps;
    var vids = tracks.filter(function (t) { return t.type === 1 && t.enabled; });
    if (!vids.length) { cb({ kind: "mkv-novideo", what: "MKV" }); return; }
    var v = vids[0];
    if (v.encrypted) { cb({ kind: "mkv-encrypted", what: "MKV (protected)" }); return; }
    if (v.codec === "V_MPEG4/ISO/AVC" && v.priv) { v.fourcc = "avc1"; v.cc = avcCodec(v.priv); }
    else if (v.codec === "V_MPEGH/ISO/HEVC" && v.priv) { v.fourcc = "hvc1"; v.cc = hevcCodec(v.priv); }
    else { var vn = VIDEO_NAMES[v.codec] || v.codec.replace(/^V_/, ""); cb({ kind: "mkv-video", what: "MKV (" + vn + ")", video: vn }); return; }
    this.v = v;
    v.kind = "v";
    /* (2.4.5, #148) Green Book's 4K: 3836x1916, a picture cut out of 3840x1920 by the video itself. The box says the whole
       one, as the decoder makes it: a few points more, the video's own cut still says what is shown. */
    if (ALIGN && v.pw && v.ph && (v.pw % ALIGN || v.ph % ALIGN)) {
        if (v.dw === v.pw && v.dh === v.ph) v.dw = v.dh = 0;
        v.pw = Math.ceil(v.pw / ALIGN) * ALIGN; v.ph = Math.ceil(v.ph / ALIGN) * ALIGN;
    }
    // (2.4.7, #148) a picture larger than HD, for a TV: made ordinary (above), unless it was asked for as it is
    v.fix = !!(this.ts && this.fix && v.fourcc === "hvc1" && v.pw > 1920);
    v.bare = !!(v.fix && this.bare);
    v.fd90 = v.defDur ? Math.round(v.defDur * 90000 / 1e9) : 0;

    var unsupported = [];
    this.a = [];
    tracks.forEach(function (t) {
        if (t.type !== 2 || !t.enabled) return;
        var ok = !t.encrypted;
        if (ok && /^A_AAC/.test(t.codec)) {
            t.asc = t.priv && t.priv.length >= 2 ? t.priv : makeAsc(t);
            var ai = ascInfo(t.asc) || { aot: 2, rate: t.rate, ch: t.ch };
            t.rate = ai.rate || Math.round(t.rate); t.ch = ai.ch || t.ch;
            t.cc = "mp4a.40." + (ai.aot === 5 || ai.aot === 29 ? ai.aot : 2);
            t.fmt = "aac"; t.per = 1024;
        } else if (ok && /^A_AC3/.test(t.codec)) { t.cc = "ac-3"; t.fmt = "ac3"; t.per = 1536; t.rate = Math.round(t.rate) || 48000; }
        else if (ok && /^A_EAC3/.test(t.codec)) { t.cc = "ec-3"; t.fmt = "eac3"; t.per = 1536; t.rate = Math.round(t.rate) || 48000; }
        else { unsupported.push(audioName(t.codec)); return; }
        t.kind = "a"; t.i = me.a.length;
        me.a.push(t);
    });
    this.s = [];
    tracks.forEach(function (t) {
        if (t.type !== 17 || !t.enabled || t.encrypted) return;
        if (!/^S_TEXT\/(UTF8|ASCII|ASS|SSA|WEBVTT)$|^S_(ASS|SSA)$|^D_WEBVTT/.test(t.codec)) return;
        t.kind = "s"; t.i = me.s.length;
        me.s.push(t);
    });
    this.byNum = {};
    [v].concat(this.a, this.s).forEach(function (t) { me.byNum[t.num] = t; });

    // where the pieces start: the index's key pictures, about TARGET seconds apart
    if (!cues || !cues.length) { cb({ kind: "mkv-noindex", what: "MKV (no index)" }); return; }
    var mine = cues.filter(function (c) { return c.track === v.num; });
    if (!mine.length) mine = cues;
    mine.sort(function (x, y) { return x.t - y.t || x.pos - y.pos; });
    var starts = [0], poss = [this.firstCluster || mine[0].pos], step = TARGET * tps;
    mine.forEach(function (c) {
        if (c.t <= 0) { poss[0] = Math.min(poss[0], c.pos); return; }
        if (c.t - starts[starts.length - 1] >= step) { starts.push(c.t); poss.push(c.pos); }
    });
    var durTicks = info.duration > 0 ? info.duration : mine[mine.length - 1].t + step;
    // a last piece shorter than a second goes with the one before
    if (starts.length > 1 && durTicks - starts[starts.length - 1] < tps) { starts.pop(); poss.pop(); }
    this.starts = starts; this.poss = poss; this.count = starts.length; this.durTicks = durTicks;
    this.durs = starts.map(function (s, k) { return ((k + 1 < starts.length ? starts[k + 1] : durTicks) - s) / tps; });
    var secs = durTicks / tps, total = this.total || 0, peak = 0;
    for (var k = 0; k + 1 < this.count; k++) peak = Math.max(peak, (poss[k + 1] - poss[k]) * 8 / Math.max(0.5, this.durs[k]));
    this.avgBw = total && secs ? Math.round(total * 8 / secs) : 8000000;
    this.peakBw = Math.round(Math.max(peak, this.avgBw) * 1.1);

    // the sound AVPlayer starts with: the file's default among those it reads
    var def = this.a.filter(function (t) { return t.isDefault; })[0] || this.a[0];
    this.a.forEach(function (t) { t.def = t === def; });
    var tag = v.fourcc + " " + v.pw + "x" + v.ph + ", " + this.a.map(function (t) { return t.fmt + (t.lang ? " " + t.lang : ""); }).join(" ") +
              (unsupported.length ? " (left out: " + unsupported.join(" ") + ")" : "") + ", " + this.s.length + " subtitles, " +
              this.count + " pieces, " + Math.round(secs) + " s";
    log(this.id + ": " + redact(this.url) + ": " + tag);
    var o = { kind: "mkv", hls: (BASE || "http://127.0.0.1:" + PORT + "/ios/mkv/") + this.id + "/main.m3u8", video: v.fourcc,
              audio: this.a.map(function (t) { return t.fmt; }).join(",") };
    // the subtitle tracks, for the player's list (their lines: /cues)
    o.subs = this.s.map(function (t, i) { return { lang: langTag(t), name: t.name || (t.forced ? "Forced" : "") || (langTag(t) ? "" : "Subtitles " + (i + 1)), forced: !!t.forced }; });
    if (!this.a.length && unsupported.length) o.noAudio = unsupported.filter(function (x, i, l) { return l.indexOf(x) === i; }).join(", ");
    cb(o);
    // the first piece read at once: AVPlayer asks for it next (and AC-3 needs a first frame for its description)
    this.restart(0);
};

/* ---------- the playlists ---------- */
Session.prototype.master = function () {
    if (this.ts) return this.list("t", "", ".ts");                        // (2.4.7) one list, no choice to make
    var me = this, out = ["#EXTM3U", "#EXT-X-VERSION:7", "#EXT-X-INDEPENDENT-SEGMENTS"], names = {};
    function unique(n, g) { var b = n, k = 2; while (names[g + "|" + n]) n = b + " (" + (k++) + ")"; names[g + "|" + n] = 1; return n; }
    this.a.forEach(function (t, i) {
        var l = langTag(t), n = unique(t.name || t.lang || "Sound " + (i + 1), "a");
        out.push("#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"aud\",NAME=\"" + q(n) + "\"" + (l ? ",LANGUAGE=\"" + q(l) + "\"" : "") +
                 ",DEFAULT=" + (t.def ? "YES" : "NO") + ",AUTOSELECT=YES,CHANNELS=\"" + t.ch + "\",URI=\"a" + i + ".m3u8\"");
    });
    var v = this.v, codecs = [v.cc];
    this.a.forEach(function (t) { if (codecs.indexOf(t.cc) < 0) codecs.push(t.cc); });
    var c = v.colour, range = c && c.transfer === 16 ? ",VIDEO-RANGE=PQ" : c && c.transfer === 18 ? ",VIDEO-RANGE=HLG" : "";
    var fps = v.defDur ? ",FRAME-RATE=" + (1e9 / v.defDur).toFixed(3) : "";
    out.push("#EXT-X-STREAM-INF:BANDWIDTH=" + this.peakBw + ",AVERAGE-BANDWIDTH=" + this.avgBw + ",CODECS=\"" + codecs.join(",") + "\",RESOLUTION=" +
             v.pw + "x" + v.ph + fps + range + (this.a.length ? ",AUDIO=\"aud\"" : "") + ",CLOSED-CAPTIONS=NONE");
    out.push("v.m3u8");
    return out.join("\n") + "\n";
};
Session.prototype.list = function (prefix, init, ext) {
    var td = Math.ceil(Math.max.apply(null, this.durs) + 0.001);
    var out = ["#EXTM3U", "#EXT-X-VERSION:" + (this.ts ? 3 : 7), "#EXT-X-TARGETDURATION:" + td, "#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-PLAYLIST-TYPE:VOD"].concat(this.ts ? [] : ["#EXT-X-INDEPENDENT-SEGMENTS"]);
    if (init) out.push("#EXT-X-MAP:URI=\"" + init + "\"");
    this.durs.forEach(function (d, k) { out.push("#EXTINF:" + d.toFixed(3) + ",", prefix + k + ext); });
    out.push("#EXT-X-ENDLIST");
    return out.join("\n") + "\n";
};

/* ---------- (2.4.7, #148) the same pieces as MPEG-TS ----------
   A Samsung TV that never starts this film in its MKV did not start it in MP4 pieces either (an S95F, Green Book in 4K).
   Its live channels in 4K are HEVC in MPEG-TS, and play: for a TV the pieces are made that way, picture and every sound
   track together, nothing encoded again. Times: 90 kHz; a picture's PTS is TS_ROOM after the file's, so that it never comes
   before its DTS (the B pictures). */
var TS_AT = 126000, TS_ROOM = 36000, TS_PAT = 0, TS_PMT = 0x100, TS_V = 0x101;
var CRC = (function () { var t = []; for (var i = 0; i < 256; i++) { var c = i << 24; for (var k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04C11DB7 : c << 1; t.push(c >>> 0); } return t; })();
function psi(id, ext, body) {
    var len = body.length + 9, b = Buffer.concat([Buffer.from([0, id, 0xB0 | (len >> 8), len & 255, ext >> 8, ext & 255, 0xC1, 0, 0]), body]), c = 0xFFFFFFFF;
    for (var i = 1; i < b.length; i++) c = ((c << 8) ^ CRC[((c >>> 24) ^ b[i]) & 255]) >>> 0;
    return Buffer.concat([b, u32(c)]);
}
function pts33(v, tag) {
    var hi = Math.floor(v / 1073741824) & 7, mid = Math.floor(v / 32768) & 0x7FFF, lo = v & 0x7FFF;
    return Buffer.from([(tag << 4) | (hi << 1) | 1, mid >> 7, ((mid & 127) << 1) | 1, lo >> 7, ((lo & 127) << 1) | 1]);
}
function pes(sid, pts, dts, data) {
    var both = dts !== null && dts !== pts, h = both ? Buffer.concat([pts33(pts, 3), pts33(dts, 1)]) : pts33(pts, 2), n = 3 + h.length + data.length;
    if (sid >= 0xE0 && sid < 0xF0 || n > 65535) n = 0;               // a picture's length is left open
    return Buffer.concat([Buffer.from([0, 0, 1, sid, n >> 8, n & 255, 0x84, both ? 0xC0 : 0x80, h.length]), h, data]);
}
/* one unit (a table, a picture, a few sounds) in packets of 188 bytes; o.pcr and o.key on its first one. o.fill: packets
   added at least, to end the piece on a whole turn of the counter (each piece can then be made on its own) */
function tsPackets(out, cc, pid, data, o) {
    o = o || {};
    var first = o.pcr !== undefined ? 8 : o.key ? 2 : 0, n = data.length <= 184 - first ? 1 : 1 + Math.ceil((data.length - (184 - first)) / 184), at = 0, i;
    if (o.turn) while ((cc[pid] + n) % 16) n++;
    if (out.len + n * 188 > out.buf.length) { var more = Buffer.allocUnsafe(Math.max(out.buf.length * 2, out.len + n * 188)); out.buf.copy(more, 0, 0, out.len); out.buf = more; }
    for (i = 0; i < n; i++) {
        var af = i ? 0 : first, left = data.length - at, take = Math.min(184 - af, n - i === 1 ? left : Math.max(Math.ceil(left / (n - i)), left - (n - i - 1) * 184)), pad = 184 - af - take, p = out.buf, b = out.len;
        out.len += 188;
        p[b] = 0x47; p[b + 1] = (i ? 0 : 0x40) | (pid >> 8); p[b + 2] = pid & 255; p[b + 3] = (af || pad ? 0x30 : 0x10) | (cc[pid] & 15);
        cc[pid]++;
        if (af || pad) {
            p.fill(0xFF, b + 4, b + 188 - take);
            p[b + 4] = af + pad - 1;
            if (p[b + 4] > 0) p[b + 5] = (i === 0 && o.key ? 0x40 : 0) | (i === 0 && o.pcr !== undefined ? 0x10 : 0);
            if (i === 0 && o.pcr !== undefined) { var c = Math.max(0, o.pcr); p.writeUInt32BE(Math.floor(c / 2) >>> 0, b + 6); p[b + 10] = ((c % 2) << 7) | 0x7E; p[b + 11] = 0; }
        }
        data.copy(p, b + 188 - take, at, at + take);
        at += take;
    }
}
/* (2.4.7, #148) What an HEVC film says of itself, made ordinary. The same TV plays another 4K film (3840x1600) and not
   Green Book: 3836x1916 cut out of 3840x1920, "High tier" level 5.0. The cut is taken off (the 4 points it hid are the
   encoder's own repeat of the edge), the tier and the level are the usual ones of a 4K film (Main, 5.1). Only these few
   bits of the VPS and the SPS change: every picture stays as it is. */
function unescaped(n) { var o = [], z = 0; for (var i = 0; i < n.length; i++) { if (z >= 2 && n[i] === 3) { z = 0; continue; } o.push(n[i]); z = n[i] ? 0 : z + 1; } return o; }
function escaped(o) { var r = [], z = 0; for (var i = 0; i < o.length; i++) { if (z >= 2 && o[i] <= 3) { r.push(3); z = 0; } r.push(o[i]); z = o[i] ? 0 : z + 1; } return Buffer.from(r); }
function spsRead(raw) {
    var pos = 16, o = {};                                                          // after the NAL's two bytes
    function u(n) { var v = 0; while (n--) { v = v * 2 + ((raw[pos >> 3] >> (7 - (pos & 7))) & 1); pos++; } return v; }
    function ue() { var z = 0; while (pos < raw.length * 8 && !u(1)) z++; return z ? Math.pow(2, z) - 1 + u(z) : 0; }
    u(4); var sub = u(3); u(1);
    o.ptl = pos >> 3; o.tier = (raw[o.ptl] >> 5) & 1; o.profile = raw[o.ptl] & 31; o.level = raw[o.ptl + 11];
    pos += 96;
    var pr = [], lv = [], i;
    for (i = 0; i < sub; i++) { pr.push(u(1)); lv.push(u(1)); }
    if (sub) for (i = sub; i < 8; i++) u(2);
    for (i = 0; i < sub; i++) { if (pr[i]) pos += 88; if (lv[i]) pos += 8; }
    ue(); o.chroma = ue(); if (o.chroma === 3) u(1);
    o.w = ue(); o.h = ue();
    o.cutAt = pos; o.cut = u(1) ? [ue(), ue(), ue(), ue()] : null; o.cutEnd = pos;      // left, right, top, bottom
    o.bits = 8 + ue(); ue(); ue();
    i = u(1) ? 0 : sub;
    for (; i <= sub; i++) { o.dpb = ue() + 1; o.reorder = ue(); ue(); }
    return o;
}
function ordinary(nal) {
    var type = (nal[0] >> 1) & 63, raw;
    if (type !== 32 && type !== 33) return nal;
    raw = unescaped(nal);
    if (type === 32) { raw[6] &= 0xDF; if (raw[17] >= 150 && raw[17] < 153) raw[17] = 153; return escaped(raw); }
    var s = spsRead(raw), out = raw;
    raw[s.ptl] &= 0xDF; if (raw[s.ptl + 11] >= 150 && raw[s.ptl + 11] < 153) raw[s.ptl + 11] = 153;
    if (s.cut) {
        // the bits before the cut, a 0 (no cut), and the bits after it, up to the end mark (the last 1)
        var last = raw.length * 8 - 1, bits = [], i;
        while (last > 0 && !((raw[last >> 3] >> (7 - (last & 7))) & 1)) last--;
        for (i = 0; i < s.cutAt; i++) bits.push((raw[i >> 3] >> (7 - (i & 7))) & 1);
        bits.push(0);
        for (i = s.cutEnd; i <= last; i++) bits.push((raw[i >> 3] >> (7 - (i & 7))) & 1);
        while (bits.length % 8) bits.push(0);
        out = [];
        for (i = 0; i < bits.length; i += 8) out.push((bits[i] << 7) | (bits[i + 1] << 6) | (bits[i + 2] << 5) | (bits[i + 3] << 4) | (bits[i + 4] << 3) | (bits[i + 5] << 2) | (bits[i + 6] << 1) | bits[i + 7]);
    }
    return escaped(out);
}
var SC = Buffer.from([0, 0, 0, 1]);
/* the parameter sets of the box (avcC, hvcC), as they are written before a key picture */
function paramSets(v) {
    var p = v.priv, out = [], i, k, n, l, at;
    if (v.fourcc === "avc1") {
        at = 5;
        for (k = 0; k < 2; k++) { n = p[at++] & (k ? 255 : 31); for (i = 0; i < n && at + 2 <= p.length; i++) { l = p.readUInt16BE(at); out.push(SC, p.subarray(at + 2, at + 2 + l)); at += 2 + l; } }
        return { size: (p[4] & 3) + 1, sets: Buffer.concat(out) };
    }
    at = 23;
    for (k = 0; k < p[22] && at + 3 <= p.length; k++) { n = p.readUInt16BE(at + 1); at += 3; for (i = 0; i < n && at + 2 <= p.length; i++) { l = p.readUInt16BE(at); var nal = p.subarray(at + 2, at + 2 + l), nt = (nal[0] >> 1) & 63; at += 2 + l; if (nt === 33) v.sps = nal; if (nt === 34) v.pps = nal; if (v.bare && nt > 34) continue; out.push(SC, v.fix ? ordinary(nal) : nal); } }
    return { size: (p[21] & 3) + 1, sets: Buffer.concat(out) };
}
/* (2.4.9, #148) what the first pictures of a film are made of, for the log of one that never starts: each part's kind and size
   ("39/5:24", a note of kind 5; 62 is Dolby Vision's). Nothing of the picture itself. */
function noteParts(v, f, size) {
    if (!v.parts) v.parts = [];
    if (v.parts.length >= 3) return;
    var at = 0, out = [], l, t, s, k;
    while (at + size <= f.length && out.length < 24) {
        l = f.readUIntBE(at, size); at += size;
        if (!l || at + l > f.length) break;
        t = (f[at] >> 1) & 63; s = "";
        if (t === 39 || t === 40) { k = at + 2; s = 0; while (f[k] === 255 && k < at + l) { s += 255; k++; } if (s + f[k] === 5 && !v.enc) v.enc = f.toString("latin1", k + 18, Math.min(at + l, k + 900)).replace(/[^ -~]+/g, " ").replace(/^.{0,12}?(x26[45])/, "$1").trim(); s = "/" + (s + f[k]); }      // (5: the encoder's own settings, x265 writes them)
        out.push(t + s + ":" + l);
        at += l;
    }
    v.parts.push(out.join(" "));
}
function annexB(v, f, key) {
    var ps = v.ps || (v.ps = paramSets(v)), hevc = v.fourcc !== "avc1", out = [Buffer.from(hevc ? [0, 0, 0, 1, 0x46, 1, 0x50] : [0, 0, 0, 1, 9, 0xF0])], at = 0;
    if (hevc) noteParts(v, f, ps.size);
    if (key) out.push(ps.sets);
    while (at + ps.size <= f.length) {
        var l = f.readUIntBE(at, ps.size), type = hevc ? (f[at + ps.size] >> 1) & 63 : f[at + ps.size] & 31;
        at += ps.size;
        if (!l || at + l > f.length) break;
        // (2.4.9, #148) bare: the pictures only, without the notes between them (HDR10+, mastering screen, Dolby Vision)
        if (v.bare && type > 34) { at += l; continue; }
        if (type !== (hevc ? 35 : 9)) out.push(SC, v.fix && (type === 32 || type === 33) ? ordinary(f.subarray(at, at + l)) : f.subarray(at, at + l));        // (its own delimiter: ours is there)
        at += l;
    }
    return Buffer.concat(out);
}
function adts(t, f) {
    var a = t.asc, v = (a[0] << 8) | a[1], aot = v >> 11, fi = (v >> 7) & 15, ch = (v >> 3) & 15, n = f.length + 7;
    var prof = aot === 5 || aot === 29 || aot > 4 ? 1 : aot - 1;                     // HE-AAC: its core, the rest is found in the sound
    if (fi > 12) { fi = AAC_RATES.indexOf(t.rate); if (fi < 0) fi = 3; }
    if (!ch) ch = t.ch === 8 ? 7 : Math.min(7, t.ch);
    return Buffer.concat([Buffer.from([0xFF, 0xF1, (prof << 6) | (fi << 2) | (ch >> 2), ((ch & 3) << 6) | (n >> 11), (n >> 3) & 255, ((n & 7) << 5) | 0x1F, 0xFC]), f]);
}
Session.prototype.tables = function () {
    var v = this.v, es = [], pat = psi(0, 1, Buffer.concat([u16(1), u16(0xE000 | TS_PMT)]));
    function stream(type, pid, desc) { es.push(Buffer.from([type]), u16(0xE000 | pid), u16(0xF000 | desc.length), desc); }
    stream(v.fourcc === "avc1" ? 0x1B : 0x24, TS_V, v.fourcc === "avc1" ? Buffer.alloc(0) : Buffer.from("\x05\x04HEVC", "latin1"));
    this.a.forEach(function (t) {
        var l = langTag(t), d = [], c = String(t.lang || l || "und").toLowerCase().replace(/[^a-z]/g, "").slice(0, 3);
        if (t.fmt !== "aac") d.push(Buffer.from("\x05\x04" + (t.fmt === "ac3" ? "AC-3" : "EAC3"), "latin1"));
        if (c.length === 3 && c !== "und") d.push(Buffer.from("\x0A\x04" + c + "\0", "latin1"));
        stream(t.fmt === "aac" ? 0x0F : t.fmt === "ac3" ? 0x81 : 0x87, TS_V + 1 + t.i, Buffer.concat(d));
    });
    function whole(b) { return b.length % 184 ? Buffer.concat([b, Buffer.alloc(184 - b.length % 184, 0xFF)]) : b; }
    return { pat: whole(pat), pmt: whole(psi(2, 1, Buffer.concat([u16(0xE000 | TS_V), u16(0xF000)].concat(es)))) };
};
Session.prototype.tsPiece = function (k) {
    var me = this, s = this.segs[k], v = this.v, out = { buf: Buffer.allocUnsafe(Math.max(65536, Math.round(s.bytes * 1.08) + 65536)), len: 0 }, cc = {}, tb = this.tb || (this.tb = this.tables()), units = [], d = s.vt.base;
    cc[TS_PAT] = cc[TS_PMT] = cc[TS_V] = 0;
    s.vt.samples.forEach(function (x) {
        var dts = d + TS_AT, pts = Math.max(dts, d + x.cto + TS_AT + TS_ROOM);
        units.push({ at: dts, pid: TS_V, key: x.key, dts: dts, make: function () { return pes(0xE0, pts, dts, annexB(v, x.data, x.key)); } });
        d += x.dur;
    });
    this.a.forEach(function (t) {
        var a = s.at[t.i], pid = TS_V + 1 + t.i, i = 0, at;
        cc[pid] = 0;
        if (!a) return;
        at = a.base;
        while (i < a.samples.length) {
            // a few sounds together (about a tenth of a second)
            var from = i, t0 = at;
            while (i < a.samples.length && (i === from || at - t0 < t.rate / 10)) { at += a.samples[i].dur; i++; }
            (function (list, pts) {
                units.push({ at: pts - TS_ROOM, pid: pid, make: function () {
                    return pes(t.fmt === "aac" ? 0xC0 + t.i : 0xBD, pts, null, Buffer.concat(list.map(function (x) { return t.fmt === "aac" ? adts(t, x.data) : x.data; })));
                } });
            })(a.samples.slice(from, i), Math.round(t0 * 90000 / t.rate) + TS_AT + TS_ROOM);
        }
    });
    units.forEach(function (u, i) { u.i = i; });
    units.sort(function (x, y) { return x.at - y.at || x.i - y.i; });
    var last = {};
    units.forEach(function (u) { last[u.pid] = u; });
    // the tables, sixteen times over the piece (a whole turn of their counters)
    var step = Math.max(1, Math.ceil(units.length / 16)), told = 0;
    function tell() { tsPackets(out, cc, TS_PAT, tb.pat); tsPackets(out, cc, TS_PMT, tb.pmt); told++; }
    units.forEach(function (u, i) {
        if (i % step === 0 && told < 16) tell();
        tsPackets(out, cc, u.pid, u.make(), { pcr: u.pid === TS_V ? u.dts - 63000 : undefined, key: u.key, turn: last[u.pid] === u });
    });
    while (told % 16) tell();
    return [out.buf.slice(0, out.len)];
};

/* ---------- the init segments ---------- */
Session.prototype.videoInit = function () {
    var v = this.v, w = v.pw, h = v.ph, dw = v.dw || w, dh = v.dh || h;
    if (v.dunit === 3 && dw && dh) { dw = Math.round(h * dw / dh); dh = h; }
    var kids = [box(v.fourcc === "avc1" ? "avcC" : "hvcC", v.priv)];
    if (dw && dh && dw * h !== dh * w) {
        var hs = dw * h, vs = dh * w, g = function (a, b) { return b ? g(b, a % b) : a; }, d = g(hs, vs);
        kids.push(box("pasp", u32(hs / d), u32(vs / d)));
    }
    if (v.colour) {
        var c = v.colour;
        kids.push(box("colr", Buffer.from("nclx", "latin1"), u16(c.primaries || 2), u16(c.transfer || 2), u16(c.matrix || 2), u8(c.range === 2 ? 0x80 : 0)));
    }
    var name = Buffer.alloc(32);
    var entry = box(v.fourcc, Buffer.alloc(6), u16(1), u16(0), u16(0), Buffer.alloc(12), u16(w), u16(h), u32(0x480000), u32(0x480000), u32(0), u16(1),
                    name, u16(0x18), u16(0xFFFF), Buffer.concat(kids));
    return initSegment("v", 90000, dw && dh ? Math.round(dw * h / dh) || w : w, h, entry, v.lang);
};
Session.prototype.audioInit = function (t) {
    var extra;
    if (t.fmt === "aac") {
        var dsi = descr(5, t.asc), br = 0;
        var dcd = descr(4, Buffer.concat([u8(0x40), u8(0x15), Buffer.alloc(3), u32(br), u32(br), dsi]));
        extra = full("esds", 0, 0, descr(3, Buffer.concat([u16(0), u8(0), dcd, descr(6, Buffer.from([2]))])));
    } else if (t.fmt === "ac3") {
        var a = ac3Info(t.first) || { fscod: t.rate === 44100 ? 1 : t.rate === 32000 ? 2 : 0, bsid: 8, bsmod: 0,
                                       acmod: t.ch >= 5 ? 7 : t.ch === 1 ? 1 : 2, lfeon: t.ch === 6 || t.ch === 3 ? 1 : 0, brc: 14 };
        var bits = (a.fscod << 22) | (a.bsid << 17) | (a.bsmod << 14) | (a.acmod << 11) | (a.lfeon << 10) | (a.brc << 5);
        extra = box("dac3", Buffer.from([(bits >> 16) & 255, (bits >> 8) & 255, bits & 255]));
    } else {
        var d = dec3(eac3Frames(t.first)) || dec3([{ strmtyp: 0, size: 1536, fscod: 0, rate: 48000, blocks: 6, acmod: t.ch >= 5 ? 7 : 2, lfeon: t.ch === 6 ? 1 : 0, bsid: 16 }]);
        extra = box("dec3", d);
    }
    return initSegment("a", t.rate, 0, 0, audioEntry(t.fmt === "aac" ? "mp4a" : t.fmt === "ac3" ? "ac-3" : "ec-3", t.ch, t.rate, extra), t.lang);
};

/* ---------- reading: one connection, one piece after the other ---------- */
Session.prototype.segOf = function (ts) {
    var lo = 0, hi = this.count - 1;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (this.starts[mid] <= ts) lo = mid; else hi = mid - 1; }
    return lo;
};
Session.prototype.seg = function (k) {
    var s = this.segs[k];
    if (!s) s = this.segs[k] = { n: k, v: [], a: {}, bytes: 0, ready: false };
    return s;
};
Session.prototype.stopReading = function () {
    var r = this.r;
    if (r) { r.dead = true; this.drop(r.ticket); }
    this.r = null;
};
Session.prototype.restart = function (n) {
    if (this.closed) return;
    if (this.restartTimer) { clearTimeout(this.restartTimer); this.restartTimer = null; }
    this.stopReading();
    // pieces the reader that stops had begun: never finished, dropped (the new one makes them again)
    for (var k in this.segs) if (!this.segs[k].ready) { this.bytes -= this.segs[k].bytes; delete this.segs[k]; }
    for (var j in this.subs) if (!this.subsDone[j]) delete this.subs[j];
    this.askV = this.askA = n;
    var r = this.r = { n0: n, cur: n, firstOpen: n, pos: this.poss[n], parts: [], partsLen: 0, need: 0, skip: 0, inCluster: false,
                       clusterEnd: 0, clusterTs: 0, gotKey: false, vmax: -Infinity, amax: {}, next: {}, paused: false, dead: false,
                       ticket: null, res: null, bytes: 0, lost: 0, lastData: Date.now() };
    log(this.id + ": reading from piece " + n + (n ? " (" + Math.round(this.starts[n] / this.tps) + " s)" : ""));
    this.connect(r);
};
Session.prototype.connect = function (r) {
    var me = this;
    this.fetch(r.pos, null, function (err, res, ticket) {
        if (r.dead) { me.drop(ticket); return; }
        if (err) { log(me.id + ": " + err.message); r.dead = true; r.err = err.message; me.wake(); return; }
        r.ticket = ticket; r.res = res;
        // a provider that gives the whole file whatever is asked: read from its start, the bytes before skipped
        if (res.statusCode === 200 && r.pos > 0) {
            if (r.pos > 64 * 1048576) { log(me.id + ": the provider does not give a film from its middle"); r.dead = true; r.err = "no ranges"; me.drop(ticket); me.wake(); return; }
            r.skip = r.pos; r.pos = 0;
        }
        res.on("data", function (c) {
            if (r.dead) return;
            try { me.feed(r, c); } catch (e) { log(me.id + ": " + (e && e.stack || e).toString().split("\n").slice(0, 3).join(" | ")); me.lost(r, "bad data"); }
        });
        res.on("end", function () { if (!r.dead) me.atEnd(r); });
        res.on("error", function (e) { if (!r.dead) me.lost(r, e.message); });
    });
};
Session.prototype.feed = function (r, c) {
    r.bytes += c.length; this.readBytes += c.length;
    r.lastData = Date.now();
    if (r.skip) {
        if (c.length <= r.skip) { r.skip -= c.length; r.pos += c.length; return; }
        r.pos += r.skip; c = c.subarray(r.skip); r.skip = 0;
    }
    r.parts.push(c); r.partsLen += c.length;
    if (r.partsLen < r.need) return;                       // a block not yet whole
    var b = r.parts.length === 1 ? r.parts[0] : Buffer.concat(r.parts, r.partsLen), n = b.length, p = 0;
    r.parts = []; r.partsLen = 0; r.need = 0;
    while (p < n && !r.dead) {
        if (r.inCluster && r.clusterEnd !== Infinity && r.pos + p >= r.clusterEnd) r.inCluster = false;
        var h = head(b, p, n);
        if (!h) { r.need = (n - p) + 16; break; }
        if (h.id < 0) { this.lost(r, "not Matroska at " + (r.pos + p)); return; }
        if (!r.inCluster) {
            if (h.id === E.CLUSTER) { r.inCluster = true; r.clusterEnd = h.size === Infinity ? Infinity : r.pos + h.at + h.size; r.clusterTs = 0; p = h.at; continue; }
            if (h.id === E.CUES) { r.pos += p; this.atEnd(r, true); return; }      // the index after the last cluster
            if (h.size === Infinity) { this.lost(r, "element of unknown size"); return; }
        } else if (TOP[h.id]) { r.inCluster = false; continue; }                   // a cluster of unknown size ends
        else if (h.size === Infinity) { this.lost(r, "block of unknown size"); return; }
        var end = h.at + h.size;
        var wanted = r.inCluster && (h.id === E.SIMPLEBLOCK || h.id === E.BLOCKGROUP || h.id === E.TIMESTAMP);
        if (!wanted) {
            if (end <= n) { p = end; continue; }
            r.skip = end - n; p = n; break;
        }
        if (h.size > 64 * 1048576) { this.lost(r, "block too big"); return; }
        if (end > n) { r.need = end - p; break; }
        if (h.id === E.TIMESTAMP) r.clusterTs = uint(b, h.at, end);
        else if (h.id === E.SIMPLEBLOCK) this.block(r, b.subarray(h.at, end), true, false, 0);
        else this.group(r, b, h.at, end);
        p = end;
    }
    if (r.dead) return;
    if (p < n) { var rest = b.subarray(p); r.parts = [rest]; r.partsLen = rest.length; }
    r.pos += p;
    this.check(r);
    this.throttle(r);
};
Session.prototype.group = function (r, b, s, e) {
    var blk = null, refd = false, dur = 0;
    walk(b, s, e, function (id, a, z) {
        if (id === E.BLOCK) blk = b.subarray(a, z);
        else if (id === E.REFBLOCK) refd = true;
        else if (id === E.BLOCKDUR) dur = uint(b, a, z);
    });
    if (blk) this.block(r, blk, false, refd, dur);
};
function lace(d, p, flags) {
    var type = (flags >> 1) & 3;
    if (type === 0) return [d.subarray(p)];
    var count = d[p] + 1, sizes = [], i;
    p++;
    if (type === 1) {                                               // Xiph
        for (i = 0; i < count - 1; i++) { var s = 0, c; do { c = d[p++]; s += c; } while (c === 255 && p < d.length); sizes.push(s); }
    } else if (type === 3) {                                        // EBML
        var x = vint(d, p, d.length, false); if (!x) return null;
        sizes.push(x.v); p = x.next;
        for (i = 1; i < count - 1; i++) {
            var y = vint(d, p, d.length, false); if (!y) return null;
            var len = y.next - p, v = y.v === Infinity ? Math.pow(2, 7 * len) - 1 : y.v;
            sizes.push(sizes[i - 1] + v - (Math.pow(2, 7 * len - 1) - 1)); p = y.next;
        }
    } else {                                                        // fixed
        var each = Math.floor((d.length - p) / count);
        for (i = 0; i < count - 1; i++) sizes.push(each);
    }
    var used = 0; sizes.forEach(function (z) { used += z; });
    sizes.push(d.length - p - used);
    var out = [];
    for (i = 0; i < sizes.length; i++) { if (sizes[i] < 0 || p + sizes[i] > d.length) return null; out.push(d.subarray(p, p + sizes[i])); p += sizes[i]; }
    return out;
}
Session.prototype.block = function (r, d, simple, refd, dur) {
    var tn = vint(d, 0, d.length, false);
    if (!tn || d.length < tn.next + 3) return;
    var t = this.byNum[tn.v];
    if (!t) return;
    var o = tn.next, ts = r.clusterTs + d.readInt16BE(o), flags = d[o + 2];
    var frames = lace(d, o + 3, flags);
    if (!frames) return;
    if (t.strip) frames = frames.map(function (f) { return Buffer.concat([t.strip, f]); });
    if (t.inflate) frames = frames.map(function (f) { try { return zlib.inflateSync(f); } catch (e) { return f; } });
    if (t.kind === "v") {
        var key = simple ? (flags & 0x80) !== 0 : !refd;
        for (var i = 0; i < frames.length; i++) this.addVideo(r, ts, key && i === 0, frames[i]);
    } else if (t.kind === "a") {
        var at = ts;
        for (var j = 0; j < frames.length; j++) { var n = this.addAudio(r, t, at, frames[j]); at += n * this.tps / t.rate; }
    } else this.addSub(r, t, ts, dur, frames[0]);
};
Session.prototype.addVideo = function (r, ts, key, f) {
    if (!r.gotKey) {
        // a piece starts on its key picture: what comes before it in the cluster belongs to the piece before
        if (!key || ts < this.starts[r.n0]) return;
        r.gotKey = true;
    } else if (key) {
        while (r.cur + 1 < this.count && ts >= this.starts[r.cur + 1]) r.cur++;
    }
    if (ts > r.vmax) r.vmax = ts;
    var s = this.seg(r.cur);
    if (s.ready) return;
    s.v.push({ pts: ts, key: key, data: f });
    s.bytes += f.length; this.bytes += f.length;
};
Session.prototype.frameSamples = function (t, f) {
    if (t.fmt === "eac3" && f.length > 5 && f[0] === 0x0B && f[1] === 0x77) { var fs = f[4] >> 6; return 256 * (fs === 3 ? 6 : BLOCKS[(f[4] >> 4) & 3]); }
    return t.per;
};
Session.prototype.addAudio = function (r, t, ts, f) {
    var n = this.frameSamples(t, f);
    if (!t.first) {
        t.first = Buffer.from(f);
        if (t.fmt === "ac3") { var a = ac3Info(t.first); if (a) t.rate = a.rate; }
        else if (t.fmt === "eac3") { var e = eac3Frames(t.first); if (e.length) t.rate = e[0].rate; }
        this.wake();
    }
    if (ts < this.starts[r.n0]) return n;
    var k = this.segOf(ts), s = this.seg(k);
    if (ts > (r.amax[t.num] || -Infinity)) r.amax[t.num] = ts;
    if (s.ready) return n;
    (s.a[t.num] = s.a[t.num] || []).push({ ts: ts, data: f, n: n });
    s.bytes += f.length; this.bytes += f.length;
    return n;
};
Session.prototype.addSub = function (r, t, ts, dur, f) {
    if (ts < this.starts[r.n0]) return;
    var k = this.segOf(ts);
    if (this.subsDone[k]) return;
    var words = subText(t, f);
    if (!words) return;
    var len = dur || (t.defDur ? t.defDur / this.scale : 0) || 4 * this.tps;
    var m = this.subs[k] = this.subs[k] || {};
    (m[t.i] = m[t.i] || []).push({ s: ts / this.tps, e: (ts + len) / this.tps, text: words });
};
/* pieces whose picture is over and whose sound has gone past their end: ready for AVPlayer */
Session.prototype.check = function (r) {
    while (r.firstOpen < r.cur) {
        var k = r.firstOpen, s = this.segs[k];
        if (s && !s.ready) {
            var end = this.starts[k + 1], late = r.vmax >= end + 5 * this.tps;
            var ok = this.a.every(function (t) { return late || (r.amax[t.num] !== undefined && r.amax[t.num] >= end); });
            if (!ok) break;
            this.finish(r, k);
        } else if (!this.subsDone[k] && k >= r.n0) this.subsDone[k] = true;
        r.firstOpen++;
    }
};
Session.prototype.finish = function (r, k) {
    var me = this, s = this.seg(k);
    if (s.ready) return;
    s.ready = true;
    // the pictures: in the file's order (decoding), each with its time on screen. Decoding times are the same times
    // sorted, so a B picture can show before the one decoded ahead of it (trun version 1, offsets below zero).
    var f90 = 90000 / this.tps, fr = s.v || [], sorted = fr.map(function (x) { return x.pts; }).sort(function (a, b) { return a - b; });
    var D = sorted.map(function (x) { return Math.round(x * f90); }), fd = this.v.fd90;
    if (!fd) { var diffs = []; for (var i = 1; i < D.length; i++) if (D[i] > D[i - 1]) diffs.push(D[i] - D[i - 1]); diffs.sort(function (a, b) { return a - b; }); fd = diffs.length ? diffs[diffs.length >> 1] : 3750; }
    s.vt = { base: D.length ? D[0] : Math.round(this.starts[k] * f90), samples: fr.map(function (x, i) {
        return { dur: i + 1 < D.length ? Math.max(1, D[i + 1] - D[i]) : fd, data: x.data, key: x.key, cto: Math.round(x.pts * f90) - D[i] };
    }) };
    // the sound: one frame after the other, each as long as its samples, the first at the file's time (or right after
    // the piece before when this reader made it too, so nothing is lost or heard twice between pieces)
    s.at = {};
    this.a.forEach(function (t) {
        var list = s.a[t.num] || [], base = list.length ? Math.round(list[0].ts * t.rate / me.tps) : Math.round(me.starts[k] * t.rate / me.tps);
        var nx = r.next[t.num];
        if (list.length && nx !== undefined && Math.abs(nx - base) <= t.per) base = nx;
        var sum = 0;
        s.at[t.i] = { base: base, samples: list.map(function (x) { sum += x.n; return { dur: x.n, data: x.data }; }) };
        if (list.length) r.next[t.num] = base + sum;
    });
    s.v = null; s.a = null;
    this.subsDone[k] = true;
    this.wake();
};
Session.prototype.atEnd = function (r, sawIndex) {
    var pend = r.parts.length ? r.partsLen : 0, close = sawIndex || !this.total || r.pos + pend >= this.total - 4096;
    if (!close) { this.lost(r, "the provider stopped sending"); return; }
    log(this.id + ": the film is read to its end");
    for (var k = r.firstOpen; k < this.count; k++) {
        var s = this.segs[k];
        if (s && !s.ready) this.finish(r, k);
        else if (!s && k >= r.n0) this.subsDone[k] = true;
    }
    r.firstOpen = this.count; r.cur = this.count;
    r.dead = true; r.eof = true;
    this.drop(r.ticket);
    this.wake();
};
Session.prototype.lost = function (r, why) {
    if (r.dead) return;
    log(this.id + ": reading stopped at piece " + r.cur + ": " + why);
    r.dead = true;
    this.drop(r.ticket);
    // AVPlayer still waits for a piece: read again from the first one not finished
    var me = this, wanted = this.waiters.filter(function (w) { return w.kind !== "init" && !w.gone; });
    if (wanted.length && (r.lost || 0) < 4) {
        var from = r.firstOpen, again = r.lost + 1;
        setTimeout(function () { if (me.r === null || me.r === r) { me.restart(Math.min(from, me.count - 1)); if (me.r) me.r.lost = again; } }, 800 * again);
    } else this.wake();
};
/* AVPlayer has enough ahead: the connection waits (the provider sees a slow reader, not a new connection) */
Session.prototype.throttle = function (r) {
    if (!r.res || r.dead) return;
    var want = Math.max(this.askV, this.askA);
    this.waiters.forEach(function (w) { if (!w.gone && w.n > want && w.n <= r.cur + AHEAD + 1) want = w.n; });
    /* (2.4.7) never while a piece asked for is the one being read: back at the start of a 4K film, the pieces kept from
       before filled the memory allowed, the reader stopped at once, and the player waited a minute for nothing */
    var me = this, waited = this.waiters.some(function (w) { return !w.gone && w.kind !== "init" && w.n >= r.firstOpen && w.n <= r.cur && !(me.segs[w.n] && me.segs[w.n].ready); });
    var stop = !waited && r.cur > want && (r.cur > want + AHEAD || this.bytes > KEEP_BYTES);
    if (stop && !r.paused) { r.paused = true; r.res.pause(); }
    else if (!stop && r.paused) { r.paused = false; r.res.resume(); }
};
Session.prototype.forget = function () {
    var lo = Math.min(this.askV, this.askA) - 2, hi = Math.max(this.askV, this.askA) + AHEAD + 4;
    for (var k in this.segs) {
        var s = this.segs[k];
        if (s.ready && (+k < lo || +k > hi)) { this.bytes -= s.bytes; delete this.segs[k]; }
    }
    // (2.4.7) still too much (4K, after a jump): the pieces farthest from what plays go first
    if (this.bytes > KEEP_BYTES) {
        var me = this, at = Math.max(this.askV, this.askA), from = Math.min(this.askV, this.askA);
        Object.keys(this.segs).map(Number).filter(function (n) { return me.segs[n].ready && (n < from || n > at + AHEAD); })
            .sort(function (x, y) { return Math.abs(y - at) - Math.abs(x - at); })
            .forEach(function (n) { if (me.bytes > KEEP_BYTES) { me.bytes -= me.segs[n].bytes; delete me.segs[n]; } });
    }
};

/* ---------- what AVPlayer asks ---------- */
Session.prototype.ask = function (kind, n, track, req, res) {
    if (kind === "t") this.askV = this.askA = n; else if (kind === "v") this.askV = n; else if (kind === "a") this.askA = n;
    if (kind !== "init") this.forget();
    var w = { kind: kind, n: n, track: track, res: res, t0: Date.now(), gone: false };
    req.on("close", function () { if (!res.writableEnded) w.gone = true; });
    if (kind !== "init") {
        var s = this.segs[n];
        if (!(s && s.ready)) {
            // behind what the reader has finished (a piece let go since, after a seek back), or well ahead of it: read
            // again from there; the piece it is on, or one just after, comes as it is read
            var far = this.far(n);
            if (far && kind !== "a") this.restartSoon(n);
            else if (far) w.restartAt = Date.now() + 1500;      // sound asked first after a seek: its picture comes
        }
    }
    this.waiters.push(w);
    this.wake();
    if (this.r) this.throttle(this.r);
};
/* a subtitle track's lines between two times, as far as the film is read: the player asks every few seconds */
Session.prototype.cues = function (req) {
    var u = new URLc(req.url, "http://127.0.0.1"), t = +u.searchParams.get("t") || 0;
    var from = Math.max(0, +u.searchParams.get("from") || 0), to = Math.max(from, +u.searchParams.get("to") || from + 60);
    var out = [], k0 = Math.max(0, this.segOf(from * this.tps) - 1), k1 = this.segOf(to * this.tps);
    for (var k = k0; k <= k1; k++) {
        ((this.subs[k] || {})[t] || []).forEach(function (c) { if (c.e > from && c.s < to) out.push([+c.s.toFixed(3), +c.e.toFixed(3), c.text]); });
    }
    out.sort(function (a, b) { return a[0] - b[0]; });
    return { cues: out };
};
/* a piece the reader as it is will not make: one it has finished but let go (pieces below firstOpen are ready or
   gone), or one well ahead of it */
Session.prototype.far = function (n) {
    var r = this.r;
    return !r || r.dead || n < r.firstOpen || n > r.cur + 2;
};
Session.prototype.restartSoon = function (n) {
    var me = this;
    this.restartWant = n;
    if (this.restartTimer) return;
    this.restartTimer = setTimeout(function () {
        me.restartTimer = null;
        var k = me.restartWant, s = me.segs[k];
        // the reader got there meanwhile (it was only waiting): no new connection
        if ((s && s.ready) || !me.far(k)) return;
        me.restart(k);
    }, 40);
};
Session.prototype.wake = function () {
    var me = this, now = Date.now(), keep = [];
    this.waiters.forEach(function (w) {
        if (w.gone) return;
        var done = me.answer(w, now);
        if (!done) keep.push(w);
    });
    this.waiters = keep;
};
Session.prototype.answer = function (w, now) {
    var waited = now - w.t0, r = this.r;
    if (w.kind === "init") {
        var t = this.a[w.track];
        if (!t.first && t.fmt !== "aac" && waited < 20000) return false;
        send(w.res, 200, this.audioInit(t), "audio/mp4");
        return true;
    }
    var s = this.segs[w.n];
    if (s && s.ready) {
        this.got++; this.given += s.bytes;
        if (w.kind === "t") sendParts(w.res, this.tsPiece(w.n), "video/mp2t");
        else if (w.kind === "v") sendParts(w.res, fragment(w.n + 1, s.vt.base, s.vt.samples, true), "video/mp4");
        else { var a = s.at[w.track] || { base: 0, samples: [] }; sendParts(w.res, fragment(w.n + 1, a.base, a.samples, false), "audio/mp4"); }
        return true;
    }
    if (w.restartAt && now >= w.restartAt) {
        w.restartAt = 0;
        if (this.far(w.n)) this.restartSoon(w.n);
    }
    if (r && r.dead && r.err && !this.restartTimer) { send(w.res, 502, { error: r.err }); return true; }
    if (waited > 60000) { send(w.res, 504, { error: "piece " + w.n + " not read in time" }); return true; }
    return false;
};
/* what the player asked for, what it was given, and what the film says of its picture (its SPS) */
var last = null;
Session.prototype.told = function () {
    var said = "", parts = "";
    try {
        paramSets(this.v);
        parts = (this.v.parts || []).join(" | ") + (this.v.pps ? " · pps " + this.v.pps.toString("hex").slice(0, 80) : "");
        if (this.v.sps) { var q = spsRead(unescaped(this.v.sps)); said = q.w + "x" + q.h + (q.cut ? " cut " + q.cut.join(",") : "") + ", profile " + q.profile + (q.tier ? " High" : " Main") + " " + q.level / 30 + ", " + q.bits + " bits, " + q.dpb + " pictures kept, " + this.v.sps.toString("hex"); }
    } catch (e) {}
    return { id: this.id, asked: this.asked, got: this.got, bytes: this.given, sps: said, parts: parts, enc: (this.v && this.v.enc) || "" };
};
Session.prototype.close = function () {
    if (this.closed) return;
    if (this.v && this.asked) last = this.told();
    this.closed = true;
    this.stopReading();
    this.drop(this.ticket);
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.waiters.forEach(function (w) { if (!w.gone) try { send(w.res, 404, { error: "closed" }); } catch (e) {} });
    this.waiters = []; this.segs = {}; this.subs = {};
    log(this.id + ": closed (" + Math.round(this.readBytes / 1048576) + " MB read)");
};

/* ---------- a request to the provider ---------- */
function request(target, ua, from, to, ticket, hops, insecure, cb) {
    var u;
    try { u = new URLc(target); } catch (e) { cb(new Error("bad address")); return; }
    var lib = u.protocol === "https:" ? https : http, done = false;
    var headers = { "User-Agent": ua || UA0, "Accept": "*/*", "Connection": "close", "Range": "bytes=" + from + "-" + (to != null ? to : "") };
    var o = { protocol: u.protocol, hostname: u.hostname, port: u.port, path: u.pathname + u.search, rejectUnauthorized: !insecure, headers: headers };
    if (u.username) o.auth = decodeURIComponent(u.username) + ":" + decodeURIComponent(u.password || "");
    var rq = ticket.rq = lib.get(o, function (res) {
        if (done || ticket.dead) { res.destroy(); return; }
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 6) {
            done = true; clearTimeout(t); res.resume();
            request(new URLc(res.headers.location, target).toString(), ua, from, to, ticket, hops + 1, insecure, cb);
            return;
        }
        done = true; clearTimeout(t);
        ticket.res = res;
        cb(null, res);
    });
    var t = setTimeout(function () { if (done) return; done = true; try { rq.destroy(); } catch (e) {} cb(new Error("timeout")); }, 15000);
    rq.on("error", function (e) {
        if (done) return;
        if (!insecure && u.protocol === "https:" && /CERT|SELF_SIGNED|UNABLE_TO|ERR_TLS|EPROTO|altname/i.test(String(e.code || e.message))) {
            done = true; clearTimeout(t); request(target, ua, from, to, ticket, hops, true, cb); return;
        }
        done = true; clearTimeout(t); cb(e);
    });
}

/* ---------- the answers ---------- */
function send(res, code, body, type) {
    var b = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body), "utf8");
    res.writeHead(code, { "Content-Type": type || "application/json", "Content-Length": b.length, "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
    res.end(b);
}
function sendParts(res, parts, type) {
    var n = 0; parts.forEach(function (p) { n += p.length; });
    res.writeHead(200, { "Content-Type": type, "Content-Length": n, "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
    parts.forEach(function (p) { res.write(p); });
    res.end();
}
var M3U8 = "application/vnd.apple.mpegurl";
function handle(req, res, path) {
    var m = /^\/(?:ios\/mkv|mk)\/(\w+)\/([\w.-]+)$/.exec(path);
    if (!m) return false;
    var s = cur;
    if (m[2] === "asked" && last && last.id === m[1]) { send(res, 200, last); return true; }
    if (!s || s.id !== m[1] || !s.v) { send(res, 404, { error: "gone" }); return true; }
    var f = m[2], k;
    if (f !== "cues" && f !== "asked") { s.used = Date.now(); if (s.asked.length < 40) s.asked.push(f); }
    if (f === "main.m3u8") send(res, 200, s.master(), M3U8);
    else if (f === "v.m3u8") send(res, 200, s.list("v", "v-init.mp4", ".m4s"), M3U8);
    else if ((k = /^a(\d+)\.m3u8$/.exec(f)) && s.a[+k[1]]) send(res, 200, s.list("a" + k[1] + "-", "a" + k[1] + "-init.mp4", ".m4s"), M3U8);
    else if (f === "v-init.mp4") send(res, 200, s.videoInit(), "video/mp4");
    else if ((k = /^a(\d+)-init\.mp4$/.exec(f)) && s.a[+k[1]]) s.ask("init", 0, +k[1], req, res);
    else if ((k = /^v(\d+)\.m4s$/.exec(f)) && +k[1] < s.count) s.ask("v", +k[1], 0, req, res);
    else if ((k = /^a(\d+)-(\d+)\.m4s$/.exec(f)) && s.a[+k[1]] && +k[2] < s.count) s.ask("a", +k[2], +k[1], req, res);
    else if ((k = /^t(\d+)\.ts$/.exec(f)) && s.ts && +k[1] < s.count) s.ask("t", +k[1], 0, req, res);
    else if (f === "cues") send(res, 200, s.cues(req));
    else if (f === "asked") { send(res, 200, s.told()); return true; }          // (2.4.7, #148) for the log of a film that never starts
    else send(res, 404, { error: "none" });
    return true;
}

/* A film nobody reads for a while (paused, or AVPlayer gone without a close): the provider's connection is let go
   after a minute, what was read ahead after five; the film itself stays known until the player closes it */
setInterval(function () {
    var s = cur;
    if (!s) return;
    s.wake();
    var idle = Date.now() - s.used;
    if (idle > 60000 && s.r && !s.r.dead && !s.waiters.length) { log(s.id + ": not read for a minute, the connection is let go"); s.stopReading(); }
    // a provider that stops sending without closing: its connection given up, opened again where AVPlayer waits
    var r = s.r;
    if (r && !r.dead && !r.paused && r.res && Date.now() - r.lastData > 20000 && s.waiters.some(function (w) { return !w.gone && w.kind !== "init"; })) s.lost(r, "nothing comes for 20 s");
    if (idle > 300000 && s.bytes) { s.segs = {}; s.bytes = 0; }
    if (idle > 6 * 3600000) { s.close(); if (cur === s) cur = null; }
}, 1000).unref();

module.exports = {
    // o.ts: (2.4.7) MPEG-TS pieces (a Samsung TV)
    open: function (url, ua, cb, o) {
        if (cur) { cur.close(); cur = null; }
        var s = cur = new Session(Date.now().toString(36), url, ua);
        s.ts = !!(o && o.ts); s.fix = !!(o && o.fix); s.bare = !!(o && o.bare); s.asked = []; s.got = 0; s.given = 0;
        s.start(function (o) {
            if (cur !== s) { cb({ kind: "mkv", error: "closed" }); return; }
            if (!o.hls) { if (o.error) log(s.id + ": " + redact(url) + ": " + o.error); s.close(); cur = null; }
            cb(o);
        });
    },
    close: function (id) { if (cur && (!id || cur.id === id)) { cur.close(); cur = null; } },        // (id: that film only)
    handle: handle,
    // a TV: its own address, less read ahead (its helper has little memory), its own name
    config: function (o) { if (o.base) BASE = o.base; if (o.ua) UA0 = o.ua; if (o.ahead) AHEAD = o.ahead; if (o.keep) KEEP_BYTES = o.keep; if (o.target) TARGET = o.target; if (o.align) ALIGN = o.align; },
    setLog: function (f) { log = f; },
    _test: { vint: vint, head: head, ac3Info: ac3Info, eac3Frames: eac3Frames, dec3: dec3, hevcCodec: hevcCodec, subText: subText, ordinary: ordinary, spsRead: spsRead, unescaped: unescaped }
};

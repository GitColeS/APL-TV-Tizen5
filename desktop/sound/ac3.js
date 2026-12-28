/* (3.0, #96, #122) Dolby Digital (AC-3) and Dolby Digital Plus (E-AC-3) on computers, where Chromium has no decoder for them:
   the decoder of the Android app (Ac3Decoder.java), in JavaScript. Written from the published standard (ETSI TS 102 366 V1.4.1,
   the same text as ATSC A/52:2018 with its Annex E) and nothing else: no code of any other decoder was read, copied or
   translated. The AC-3 patents have expired; the format is documented in the open.

   One syncframe in, float PCM out, one array per channel: stereo (the standard's Lo/Ro mix, with the stream's own center and
   surround levels) or 5.1 (left, right, center, LFE, back left, back right: Web Audio's order too).

   AC-3: everything (all channel modes, LFE, coupling, rematrixing, block switching, dither, delta bit allocation, dynamic range,
   Annex D). E-AC-3: independent substream 0 (the 5.1 core of a 7.1 or Atmos stream), 1 to 6 blocks per frame, frame exponent
   strategies, spectral extension with its attenuation, the Adaptive Hybrid Transform. Not done, as on Android: enhanced coupling
   (such a frame is muted, it is almost never used), dependent substreams (the extra channels of 7.1), transient pre-noise
   processing. The level the stream gives for its dialog (dialnorm) is left alone, as on Android: played as it was mixed.

   The same steps in the same order as the Java, its random numbers included, so both give the same samples
   (tools/desktop-sound-check.js). No allocation while decoding. Used by worker.js, and by Node for the tests. */
"use strict";
(function (global) {
    const TAB = typeof require === "function" && typeof module === "object" ? require("./ac3tables.js") : global.APLAc3Tables;
    const LATAB = TAB.LATAB, HTH = TAB.HTH, VQ = TAB.VQ;

    const MAX_FRAME = 4096, MAX_SAMPLES = 1536;                       // a syncframe's bytes (2048 words), and its samples per channel
    const CPL = 5, LFE = 6;                                           // channel slots: 0-4 full bandwidth, 5 coupling, 6 LFE
    const RATES = [48000, 44100, 32000];
    const BITRATES = [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 448, 512, 576, 640];
    const NFCHANS = [2, 1, 2, 3, 3, 4, 4, 5], NUMBLKS = [1, 2, 3, 6];
    const f32 = (l) => Float32Array.from(l), i32 = (l) => Int32Array.from(l);
    // tables 4.4 and 4.5: center and surround mix levels (the reserved code plays as the middle one); Annex D's and E's own
    const CMIXLEV = f32([0.707, 0.595, 0.5, 0.595]), SURMIXLEV = f32([0.707, 0.5, 0, 0.5]);
    const LOROC = f32([1.414, 1.189, 1.0, 0.841, 0.707, 0.595, 0.5, 0]), LOROS = f32([0.841, 0.841, 0.841, 0.841, 0.707, 0.595, 0.5, 0]);
    // bit allocation tables 6.6 to 6.11 (FLOORTAB's last entry is the 16-bit 0xf800)
    const SLOWDEC = [0x0f, 0x11, 0x13, 0x15], FASTDEC = [0x3f, 0x53, 0x67, 0x7b], SLOWGAIN = [0x540, 0x4d8, 0x478, 0x410], DBPBTAB = [0x000, 0x700, 0x900, 0xb00];
    const FLOORTAB = [0x2f0, 0x2b0, 0x270, 0x230, 0x1f0, 0x170, 0x0f0, -2048], FASTGAIN = [0x080, 0x100, 0x180, 0x200, 0x280, 0x300, 0x380, 0x400];
    // table 6.12: first bin and width of the 50 bit allocation bands; table 6.13 (MASKTAB) is built from them
    const BNDTAB = new Int32Array(51), BNDSZ = new Int32Array(50), MASKTAB = new Int32Array(256);
    // table 6.16: bit allocation pointers; table E.2.1: the AHT's high efficiency ones
    const BAPTAB = Uint8Array.from([0, 1, 1, 1, 1, 1, 2, 2, 3, 3, 3, 4, 4, 5, 5, 6, 6, 6, 6, 7, 7, 7, 7, 8, 8, 8, 8, 9, 9, 9, 9,
        10, 10, 10, 10, 11, 11, 11, 11, 12, 12, 12, 12, 13, 13, 13, 13, 14, 14, 14, 14, 14, 14, 14, 14, 15, 15, 15, 15, 15, 15, 15, 15, 15]);
    const HEBAPTAB = Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8, 8, 9, 9, 9, 10, 10, 10, 10, 11, 11, 11, 11, 12, 12, 12, 12,
        13, 13, 13, 13, 14, 14, 14, 14, 15, 15, 15, 15, 16, 16, 16, 16, 17, 17, 17, 17, 18, 18, 18, 18, 18, 18, 18, 18, 19, 19, 19, 19, 19, 19, 19, 19, 19]);
    // table 6.17: mantissa bits of bap 6 to 15; table E.2.2: bits of a VQ index (hebap 1-7) and of a scalar mantissa (8-19)
    const QBITS = [0, 0, 0, 3, 0, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16], HEBITS = [0, 2, 3, 4, 5, 7, 8, 9, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16];
    // table E.2.6: large mantissa remapping y = x + a*x + b, 16-bit fractions; [hebap - 8], b for x >= 0 then x < 0
    const GAQ_A1 = [0x1249, 0x0889, 0x0421, 0x0208, 0x0102, 0x0081, 0x0040, 0x0020, 0x0010, 0x0008, 0x0002, 0x0000];
    const GAQ_A2 = [0xd555, 0xc925, 0xc444, 0xc211, 0xc104, 0xc081, 0xc040, 0xc020, 0xc010], GAQ_B2 = [0xeaab, 0xd249, 0xc889, 0xc421, 0xc208, 0xc102, 0xc081, 0xc040, 0xc020];
    const GAQ_A4 = [0xedb7, 0xe666, 0xe319, 0xe186, 0xe0c2, 0xe060, 0xe030, 0xe018, 0xe00c], GAQ_B4 = [0xfb6e, 0xeccd, 0xe632, 0xe30c, 0xe183, 0xe0c1, 0xe060, 0xe030, 0xe018];
    // table E.1.9: the six block strategies of each frame exponent strategy (0 = reuse, 1 = D15, 2 = D25, 3 = D45)
    const FRMEXPSTR = ["100000", "100003", "100020", "100033", "200200", "200203", "200320", "200333", "201000", "202003", "202020", "202033", "203200", "203203", "203320", "203333",
        "310000", "310003", "320020", "320033", "320200", "320203", "320320", "320333", "331000", "332003", "332020", "332033", "333200", "333203", "333320", "333333"].map((s) => i32(s.split("").map(Number)));
    // tables E.1.10 and E.1.12: default band structures of spectral extension and coupling (by sub-band number)
    const DEF_SPX = i32([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1]), DEF_CPL = i32([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1]);
    // table E.2.12: spectral extension attenuation (notch) factors
    const SPXATTEN = [
        [0.954841604, 0.911722489, 0.870550563], [0.911722489, 0.831237896, 0.757858283], [0.870550563, 0.757858283, 0.659753955], [0.831237896, 0.690956440, 0.574349177],
        [0.793700526, 0.629960525, 0.500000000], [0.757858283, 0.574349177, 0.435275282], [0.723634619, 0.523647061, 0.378929142], [0.690956440, 0.477420802, 0.329876978],
        [0.659753955, 0.435275282, 0.287174589], [0.629960525, 0.396850263, 0.250000000], [0.601512518, 0.361817309, 0.217637641], [0.574349177, 0.329876978, 0.189464571],
        [0.548412490, 0.300756259, 0.164938489], [0.523647061, 0.274206245, 0.143587294], [0.500000000, 0.250000000, 0.125000000], [0.477420802, 0.227930622, 0.108818820],
        [0.455861244, 0.207809474, 0.094732285], [0.435275282, 0.189464571, 0.082469244], [0.415618948, 0.172739110, 0.071793647], [0.396850263, 0.157490131, 0.062500000],
        [0.378929142, 0.143587294, 0.054409410], [0.361817309, 0.130911765, 0.047366143], [0.345478220, 0.119355200, 0.041234622], [0.329876978, 0.108818820, 0.035896824],
        [0.314980262, 0.099212566, 0.031250000], [0.300756259, 0.090454327, 0.027204705], [0.287174589, 0.082469244, 0.023683071], [0.274206245, 0.075189065, 0.020617311],
        [0.261823531, 0.068551561, 0.017948412], [0.250000000, 0.062500000, 0.015625000], [0.238710401, 0.056982656, 0.013602353], [0.227930622, 0.051952369, 0.011841536]].map(f32);
    // symmetric quantizers of bap 1 to 5 (tables 6.19 to 6.23) and 2^-e
    const quant = (n) => f32(Array.from({ length: n }, (x, i) => (i - (n - 1) / 2) * 2 / n));
    const Q3 = quant(3), Q5 = quant(5), Q7 = quant(7), Q11 = quant(11), Q15 = quant(15), POW2N = f32(Array.from({ length: 32 }, (x, e) => Math.pow(2, -e)));
    // the transform window (table 6.33, a Kaiser-Bessel derived window of alpha 5) and the twiddles of clause 6.9.4
    const WIN = new Float32Array(256), XCOS1 = new Float32Array(128), XSIN1 = new Float32Array(128), XCOS2 = new Float32Array(64), XSIN2 = new Float32Array(64);
    const FCOS = new Float32Array(64), FSIN = new Float32Array(64), REV128 = new Int32Array(128), REV64 = new Int32Array(64);
    const AHTCOS = [], REMAT = [13, 25, 37, 61], CRCTAB = new Int32Array(256);
    (function () {
        let bin = 0, tot = 0, acc = 0;
        for (let b = 0; b < 50; b++) {
            BNDSZ[b] = b < 28 ? 1 : b < 35 ? 3 : b < 41 ? 6 : b < 45 ? 12 : 24;
            BNDTAB[b] = bin;
            for (let k = 0; k < BNDSZ[b]; k++) MASKTAB[bin++] = b;
        }
        BNDTAB[50] = bin;                                             // 253
        const bessel = (x) => { let s = 1, t = 1; for (let k = 1; k < 200 && t > 1e-20 * s; k++) { t *= (x / (2 * k)) * (x / (2 * k)); s += t; } return s; };
        const kb = new Float64Array(257);
        for (let j = 0; j <= 256; j++) { const r = 2 * j / 256 - 1; kb[j] = bessel(Math.PI * 5 * Math.sqrt(1 - r * r)); tot += kb[j]; }
        for (let n = 0; n < 256; n++) { acc += kb[n]; WIN[n] = Math.sqrt(acc / tot); }
        for (let i = 0; i < 128; i++) { const a = 2 * Math.PI * (8 * i + 1) / (8 * 512); XCOS1[i] = -Math.cos(a); XSIN1[i] = -Math.sin(a); }
        for (let i = 0; i < 64; i++) { const a = 2 * Math.PI * (8 * i + 1) / (4 * 512); XCOS2[i] = -Math.cos(a); XSIN2[i] = -Math.sin(a); }
        for (let i = 0; i < 64; i++) { FCOS[i] = Math.cos(2 * Math.PI * i / 128); FSIN[i] = Math.sin(2 * Math.PI * i / 128); }
        const rev = (i, n) => { let r = 0; for (let k = 0; k < n; k++) r = r << 1 | i >> k & 1; return r; };
        for (let i = 0; i < 128; i++) REV128[i] = rev(i, 7);
        for (let i = 0; i < 64; i++) REV64[i] = rev(i, 6);
        for (let j = 0; j < 6; j++) { AHTCOS[j] = new Float64Array(6); for (let m = 0; m < 6; m++) AHTCOS[j][m] = Math.cos(j * (2 * m + 1) * Math.PI / 12); }
        // the standard's CRC-16 (x^16 + x^15 + x^2 + 1): 0 over the whole frame after the sync word when it is intact
        for (let i = 0; i < 256; i++) { let c = i << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? c << 1 ^ 0x8005 : c << 1; CRCTAB[i] = c & 0xffff; }
    })();
    function crc(b, from, to) { let c = 0; for (let i = from; i < to; i++) c = (c << 8 ^ CRCTAB[(c >> 8 ^ b[i]) & 255]) & 0xffff; return c; }
    const frac16 = (v) => (v << 16 >> 16) / 32768;
    const rows = (n, len, T) => Array.from({ length: n }, () => new T(len));
    const die = (why) => { throw new Error(why); };

    /* The length in bytes of the syncframe that starts at off, or -1 if none starts there. Needs 6 bytes. */
    function frameLength(b, off, len) {
        if (len < 6 || b[off] !== 0x0b || b[off + 1] !== 0x77) return -1;
        const bsid = b[off + 5] >> 3;
        if (bsid <= 8) {
            const fscod = b[off + 4] >> 6, code = b[off + 4] & 0x3f, br = BITRATES[code >> 1];
            if (fscod === 3 || code > 37) return -1;
            return 2 * (fscod === 0 ? br * 2 : fscod === 2 ? br * 3 : (br * 320 / 147 | 0) + (code & 1));      // 44.1 kHz: 1536 samples of 16-bit words
        }
        if (bsid >= 11 && bsid <= 16) { const words = ((b[off + 2] & 7) << 8 | b[off + 3]) + 1; return words < 3 ? -1 : words * 2; }
        return -1;
    }
    /* What the syncframe at off says of itself, without decoding it: { eac3, rate, channels, lfe, samples, bitrate, size, main }
       (main: false for an E-AC-3 dependent or second substream, which has no time of its own). null: none there. */
    function frameInfo(b, off, len) {
        const size = frameLength(b, off, len);
        if (size < 0 || len < 8) return null;
        const bsid = b[off + 5] >> 3;
        if (bsid <= 8) {
            const rate = RATES[b[off + 4] >> 6], v = b[off + 6] << 8 | b[off + 7], mode = v >> 13;
            let at = 13;
            if ((mode & 1) && mode !== 1) at -= 2;
            if (mode & 4) at -= 2;
            if (mode === 2) at -= 2;
            const lfe = v >> (at - 1) & 1;
            return { eac3: false, rate, channels: NFCHANS[mode] + lfe, lfe, samples: 1536, bitrate: BITRATES[(b[off + 4] & 0x3f) >> 1] * 1000, size, main: true };
        }
        const c = b[off + 4], half = c >> 6 === 3, rate = half ? (RATES[c >> 4 & 3] || 48000) / 2 : RATES[c >> 6], samples = 256 * (half ? 6 : NUMBLKS[c >> 4 & 3]);
        return { eac3: true, rate, channels: NFCHANS[c >> 1 & 7] + (c & 1), lfe: c & 1, samples, bitrate: Math.round(size * 8 * rate / samples), size, main: b[off + 2] >> 6 !== 1 && (b[off + 2] >> 3 & 7) === 0 };
    }

    // roles of the coded channels, by acmod (dual mono plays as left and right)
    const L = 0, R = 1, C = 2, LS = 4, RS = 5, S = 6;
    const ROLES = [[L, R], [C], [L, R], [L, C, R], [L, R, S], [L, C, R, S], [L, R, LS, RS], [L, C, R, LS, RS]];

    /* One decoder per stream. outChannels: 2 or 6 */
    function create(outChannels) {
        const nOut = outChannels === 6 ? 6 : 2, buf = new Uint8Array(MAX_FRAME + 16);
        let pos = 0, endBits = 0;                                     // bit position in buf, end of the frame in bits
        let acmod = 0, lfeon = 0, nfchans = 0, fscodHth = 0, numblks = 0, clev = 0.707, slev = 0.707, anyGood = false, lastAcmod = -1, lastLfe = -1;
        const D = { rate: 0, channels: 0, eac3: false, decoded: 0, bad: 0, skipped: 0, out: rows(nOut, MAX_SAMPLES, Float32Array), decode, reset };

        // per channel slot
        const exps = rows(7, 272, Int32Array), bap = rows(7, 272, Uint8Array), coef = rows(7, 256, Float32Array);
        const endMant = new Int32Array(7), fsnroffst = new Int32Array(7), fgaincod = new Int32Array(7), deltbae = new Int32Array(7), deltnseg = new Int32Array(7), chexpstr = new Int32Array(7);
        const deltoffst = rows(7, 8, Int32Array), deltlen = rows(7, 8, Int32Array), deltba = rows(7, 8, Int32Array);
        const blksw = new Uint8Array(5), dithflag = new Uint8Array(5), chincpl = new Uint8Array(5), cplcoe = new Uint8Array(5);
        // coupling
        let cplinu = 0, phsflginu = 0, cplbegf = 0, cplendf = 0, cplstrtmant = 0, cplendmant = 0, nrematbd = 0;
        const cplbndstrc = new Int32Array(20), cplco = rows(5, 18, Float32Array), phsflg = new Uint8Array(18), rematflg = new Uint8Array(4);
        // bit allocation parameters
        let sdcycod = 0, fdcycod = 0, sgaincod = 0, dbpbcod = 0, floorcod = 0, csnroffst = 0, cplfleak = 0, cplsleak = 0;
        const psd = new Int32Array(256), bndpsd = new Int32Array(51), excite = new Int32Array(51), mask = new Int32Array(51);
        // dynamic range (dynrng, dynrng2) as gains; grouped mantissas (bap 1, 2 and 4), shared by the channels of one block
        let dyn0 = 1, dyn1 = 1, g1n = 0, g2n = 0, g4n = 0, seed = 1;
        const g1 = new Float32Array(3), g2 = new Float32Array(3), g4 = new Float32Array(2);
        // E-AC-3
        let strmtyp = 0, snroffststr = 0, frmcsnroffst = 0, frmfsnroffst = 0, blkswe = 0, dithflage = 0, bamode = 0, frmfgaincode = 0, dbaflde = 0, skipflde = 0, firstcplleak = false;
        const cplstreBlk = new Uint8Array(6), cplinuBlk = new Uint8Array(6), expstrBlk = rows(6, 7, Int32Array);
        const ahtinu = new Int32Array(7);                             // 0 no, 1 in this frame and not read yet, -1 read
        const aht = Array.from({ length: 7 }, () => rows(6, 256, Float32Array));      // AHT channels: the 6 blocks' mantissas, inverse DCT done
        const gaqbin = new Int32Array(256), gaqgain = new Int32Array(260), pre = rows(6, 256, Float32Array), firstcplcos = new Uint8Array(5), firstspxcos = new Uint8Array(5);
        // spectral extension
        let spxinu = 0, spxstrtf = 0, spxBegin = 0, spxEnd = 0, nspxbnds = 0, spxbegfCode = 0;
        const chinspx = new Uint8Array(5), chinspxatten = new Uint8Array(5), spxattencod = new Int32Array(5), spxbndstrc = new Int32Array(18), spxbndsz = new Int32Array(18), wrap = new Uint8Array(18);
        const spxco = rows(5, 18, Float32Array), nblend = rows(5, 18, Float32Array), sblend = rows(5, 18, Float32Array);
        // inverse transform and output
        const delay = rows(6, 256, Float32Array), pcm = rows(6, 256, Float32Array);      // one block, per coded channel (LFE last)
        const fr = new Float32Array(128), fi = new Float32Array(128), fr2 = new Float32Array(64), fi2 = new Float32Array(64), xw = new Float32Array(512);
        const mix = rows(nOut, 6, Float32Array);                      // [output][coded channel]

        /* After a seek or a new stream: forget the overlap of the previous block */
        function reset() { for (const d of delay) d.fill(0); lastAcmod = -1; }

        /* Decodes the syncframe at off into D.out. The number of samples per channel; 0 for a frame that carries nothing to play
           here (an E-AC-3 dependent or second substream), -1 if no whole frame starts at off. A damaged frame gives its length of
           silence. */
        function decode(b, off, len) {
            const size = frameLength(b, off, len);
            if (size <= 0 || size > len) return -1;
            for (let i = 0; i < size; i++) buf[i] = b[off + i];
            buf.fill(0, size, size + 16);
            endBits = size * 8;
            D.eac3 = buf[5] >> 3 > 10;
            if (D.eac3 && (buf[2] >> 6 === 1 || (buf[2] >> 3 & 7) !== 0)) { D.skipped++; return 0; }      // only the 5.1 core
            const blocks = D.eac3 ? (buf[4] >> 6 === 3 ? 6 : NUMBLKS[buf[4] >> 4 & 3]) : 6;
            if (crc(buf, 2, size) !== 0) return bad(blocks);
            try { if (D.eac3) decodeEac3(); else decodeAc3(); } catch (e) { return bad(blocks); }        // damaged data that went past a limit
            D.decoded++;
            anyGood = true;
            return numblks * 256;
        }
        function bad(blocks) {
            D.bad++;
            reset();
            if (!anyGood) return 0;                                   // nothing played yet: nothing to fill
            for (const o of D.out) o.fill(0, 0, blocks * 256);
            return blocks * 256;
        }

        // ---------- bits
        function bits(n) {
            if (n === 0) return 0;
            const p = pos >> 3, v = (buf[p] << 24 | buf[p + 1] << 16 | buf[p + 2] << 8 | buf[p + 3]) << (pos & 7) >>> (32 - n);
            pos += n;
            return v;
        }
        function bit() { const v = buf[pos >> 3] >> (7 - (pos & 7)) & 1; pos++; return v; }
        function skip(n) { pos += n; check(); }
        function check() { if (pos > endBits) die("past the frame"); }
        const signed = (n) => bits(n) << (32 - n) >> (32 - n);

        // ---------- AC-3
        function decodeAc3() {
            pos = 32;
            const fscod = bits(2);
            bits(6);                                                  // frmsizecod (the length is known)
            const bsid = bits(5);
            bits(3);                                                  // bsmod
            acmod = bits(3);
            let cmix = 1, smix = 1;
            if ((acmod & 1) && acmod !== 1) cmix = bits(2);
            if (acmod & 4) smix = bits(2);
            if (acmod === 2) bits(2);                                 // dsurmod
            lfeon = bits(1);
            bits(5);                                                  // dialnorm
            if (bit()) bits(8);                                       // compr (heavy compression, for RF outputs only)
            if (bit()) bits(8);                                       // langcod
            if (bit()) bits(7);                                       // mixlevel, roomtyp
            if (acmod === 0) { bits(5); if (bit()) bits(8); if (bit()) bits(8); if (bit()) bits(7); }
            bits(2);                                                  // copyrightb, origbs
            clev = CMIXLEV[cmix];
            slev = SURMIXLEV[smix];
            if (bsid === 6) {                                         // Annex D: the preferred Lo/Ro levels
                if (bit()) {
                    bits(8);                                          // dmixmod, ltrtcmixlev, ltrtsurmixlev
                    const lo = bits(3), ls = bits(3);
                    if ((acmod & 1) && acmod > 2) clev = LOROC[lo];
                    if (acmod & 4) slev = LOROS[ls];
                }
                if (bit()) bits(14);
            } else {
                if (bit()) bits(14);                                  // timecod1
                if (bit()) bits(14);                                  // timecod2
            }
            if (bit()) skip((bits(6) + 1) * 8);                       // addbsi
            D.rate = RATES[fscod];
            fscodHth = fscod;
            nfchans = NFCHANS[acmod];
            numblks = 6;
            startFrame();
            cplinu = 0;
            spxinu = 0;
            ahtinu.fill(0);
            deltbae.fill(2); deltnseg.fill(0);
            for (let blk = 0; blk < 6; blk++) { ac3Block(blk); check(); reconstruct(blk); }
        }
        function startFrame() {
            D.channels = nfchans + lfeon;
            dyn0 = 1; dyn1 = 1;
            if (acmod !== lastAcmod || lfeon !== lastLfe) {           // a new channel layout (an advert in 2.0, the film in 5.1)
                if (lastAcmod >= 0) for (const d of delay) d.fill(0);
                buildMix();
                lastAcmod = acmod;
                lastLfe = lfeon;
            }
        }
        function ac3Block(blk) {
            for (let ch = 0; ch < nfchans; ch++) blksw[ch] = bit();
            for (let ch = 0; ch < nfchans; ch++) dithflag[ch] = bit();
            readDynrng(blk);
            // coupling strategy
            if (bit()) {
                cplinu = bit();
                if (cplinu) {
                    for (let ch = 0; ch < nfchans; ch++) chincpl[ch] = bit();
                    phsflginu = acmod === 2 ? bit() : 0;
                    cplbegf = bits(4);
                    cplendf = bits(4);
                    const nsub = 3 + cplendf - cplbegf;
                    if (nsub < 1) die("coupling bands");
                    cplbndstrc.fill(0);
                    for (let b = 1; b < nsub; b++) cplbndstrc[cplbegf + b] = bits(1);
                    setCplRange();
                    phsflg.fill(0);
                } else {
                    chincpl.fill(0, 0, nfchans);
                    phsflginu = 0;
                }
            } else if (blk === 0) die("no coupling strategy in block 0");
            if (cplinu) readCplCoords(false);
            if (acmod === 2) {
                nrematbd = !cplinu || cplbegf > 2 ? 4 : cplbegf > 0 ? 3 : 2;
                if (bit()) for (let i = 0; i < nrematbd; i++) rematflg[i] = bit();
            }
            // exponent strategies (block 0 shall carry new exponents)
            chexpstr[CPL] = cplinu ? bits(2) : 0;
            for (let ch = 0; ch < nfchans; ch++) chexpstr[ch] = bits(2);
            chexpstr[LFE] = lfeon === 1 ? bits(1) : 0;
            if (blk === 0) for (let ch = 0; ch < nfchans; ch++) if (chexpstr[ch] === 0) die("reuse in block 0");
            for (let ch = 0; ch < nfchans; ch++) {
                if (chexpstr[ch] === 0) continue;
                if (chincpl[ch]) endMant[ch] = cplstrtmant;
                else { const bw = bits(6); if (bw > 60) die("chbwcod"); endMant[ch] = 37 + 3 * (bw + 12); }
            }
            readExponents();
            readBitAllocParams();
            if (bit()) skip(bits(9) * 8);                             // skip field
            allocateAll();
            readMantissas(blk);
        }
        function readDynrng(blk) {
            if (bit()) dyn0 = dynGain(bits(8)); else if (blk === 0) dyn0 = 1;
            if (acmod === 0) { if (bit()) dyn1 = dynGain(bits(8)); else if (blk === 0) dyn1 = 1; }
        }
        // dynrng: X (3-bit signed, steps of 6.02 dB, gain 2^(X+1)) and Y (0.1Y in binary, 1/2 to 63/64)
        function dynGain(v) { const x = (v >> 5) - (v & 0x80 ? 8 : 0); return Math.pow(2, x + 1) * ((32 + (v & 31)) / 64); }
        function setCplRange() {
            cplstrtmant = 37 + 12 * cplbegf;
            cplendmant = 37 + 12 * (cplendf + 3);
            if (cplendmant > 253 || cplstrtmant >= cplendmant) die("coupling range");
        }
        // coupling coordinates (clause 6.4.3): per band, then copied to the band's sub-bands
        function readCplCoords(eac) {
            const nsub = 3 + cplendf - cplbegf;
            for (let ch = 0; ch < nfchans; ch++) {
                cplcoe[ch] = 0;
                if (!chincpl[ch]) { if (eac) firstcplcos[ch] = 1; continue; }
                let coe;
                if (eac && firstcplcos[ch]) { coe = 1; firstcplcos[ch] = 0; } else coe = bit();
                cplcoe[ch] = coe;
                if (!coe) continue;
                const mstr = bits(2) * 3;
                let v = 0;
                for (let s = 0; s < nsub; s++) {
                    const sb = cplbegf + s;
                    if (s === 0 || cplbndstrc[sb] === 0) { const e = bits(4), m = bits(4); v = (e === 15 ? m / 16 : (m + 16) / 32) * POW2N[e + mstr]; }
                    cplco[ch][sb] = v;
                }
            }
            if (acmod === 2 && phsflginu && (cplcoe[0] || cplcoe[1])) {
                let f = 0;
                for (let s = 0; s < nsub; s++) { const sb = cplbegf + s; if (s === 0 || cplbndstrc[sb] === 0) f = bit(); phsflg[sb] = f; }
            }
        }
        function readExponents() {
            if (cplinu && chexpstr[CPL] !== 0) {
                const grp = 1 << (chexpstr[CPL] - 1), n = (cplendmant - cplstrtmant) / (3 * grp) | 0;
                decodeExps(exps[CPL], bits(4) << 1, n, grp, cplstrtmant, false);
            }
            for (let ch = 0; ch < nfchans; ch++) {
                if (chexpstr[ch] === 0) continue;
                const grp = 1 << (chexpstr[ch] - 1), n = (endMant[ch] - 1 + 3 * (grp - 1)) / (3 * grp) | 0;
                decodeExps(exps[ch], bits(4), n, grp, 0, true);
                bits(2);                                              // gainrng
            }
            if (lfeon === 1 && chexpstr[LFE] !== 0) { decodeExps(exps[LFE], bits(4), 2, 1, 0, true); endMant[LFE] = 7; }
        }
        // clause 6.1.3: grouped differential exponents. abs = the first bin's exponent (full bandwidth, LFE) or a reference (coupling)
        function decodeExps(e, abs, ngrps, size, start, absIsBin) {
            let prev = abs, o = start;
            if (absIsBin) e[o++] = abs;
            for (let g = 0; g < ngrps; g++) {
                const v = bits(7);
                if (v > 124) die("exponent group");
                prev += (v / 25 | 0) - 2; o = putExp(e, o, prev, size);
                prev += (v % 25 / 5 | 0) - 2; o = putExp(e, o, prev, size);
                prev += v % 5 - 2; o = putExp(e, o, prev, size);
            }
        }
        function putExp(e, o, v, n) {
            if (v < 0 || v > 24) die("exponent range");
            for (let i = 0; i < n && o < 272; i++) e[o++] = v;
            return o;
        }
        function readBitAllocParams() {
            if (bit()) { sdcycod = bits(2); fdcycod = bits(2); sgaincod = bits(2); dbpbcod = bits(2); floorcod = bits(3); }
            if (bit()) {
                csnroffst = bits(6);
                if (cplinu) { fsnroffst[CPL] = bits(4); fgaincod[CPL] = bits(3); }
                for (let ch = 0; ch < nfchans; ch++) { fsnroffst[ch] = bits(4); fgaincod[ch] = bits(3); }
                if (lfeon === 1) { fsnroffst[LFE] = bits(4); fgaincod[LFE] = bits(3); }
            }
            if (cplinu && bit()) { cplfleak = bits(3); cplsleak = bits(3); }
            readDelta();
        }
        function readDelta() {
            if (!bit()) return;                                       // the previous delta allocation (none in block 0)
            if (cplinu) deltbae[CPL] = bits(2);
            for (let ch = 0; ch < nfchans; ch++) deltbae[ch] = bits(2);
            if (cplinu && deltbae[CPL] === 1) readDeltaSegs(CPL);
            for (let ch = 0; ch < nfchans; ch++) if (deltbae[ch] === 1) readDeltaSegs(ch);
            for (let ch = 0; ch < 7; ch++) if (deltbae[ch] === 3) die("reserved delta");
        }
        function readDeltaSegs(ch) {
            deltnseg[ch] = bits(3);
            for (let s = 0; s <= deltnseg[ch]; s++) { deltoffst[ch][s] = bits(5); deltlen[ch][s] = bits(4); deltba[ch][s] = bits(3); }
        }

        // ---------- bit allocation (clause 6.2)
        function allocateAll() {
            let zero = csnroffst === 0;
            if (zero) {
                for (let ch = 0; ch < nfchans; ch++) if (fsnroffst[ch] !== 0) zero = false;
                if (cplinu && fsnroffst[CPL] !== 0) zero = false;
                if (lfeon === 1 && fsnroffst[LFE] !== 0) zero = false;
            }
            // (an AHT channel is allocated once, in the block that read it)
            for (let ch = 0; ch < nfchans; ch++) if (ahtinu[ch] !== -1) allocate(ch, 0, endMant[ch], ahtinu[ch] === 1, zero);
            if (cplinu && ahtinu[CPL] !== -1) allocate(CPL, cplstrtmant, cplendmant, ahtinu[CPL] === 1, zero);
            if (lfeon === 1 && ahtinu[LFE] !== -1) allocate(LFE, 0, 7, ahtinu[LFE] === 1, zero);
        }
        function allocate(ch, start, end, he, zero) {
            const bp = bap[ch];
            if (zero || end <= start) { bp.fill(0, start, Math.max(start, end)); return; }
            const e = exps[ch], sdecay = SLOWDEC[sdcycod], fdecay = FASTDEC[fdcycod], sgain = SLOWGAIN[sgaincod], knee = DBPBTAB[dbpbcod], floor = FLOORTAB[floorcod];
            const fgain = FASTGAIN[fgaincod[ch]], snroffset = ((csnroffst - 15) * 16 + fsnroffst[ch]) * 4;
            for (let b = start; b < end; b++) psd[b] = 3072 - (e[b] << 7);
            bndpsd.fill(0);
            // psd integration (log-addition within each band)
            let j = start, k = MASKTAB[start], lastbin;
            do {
                lastbin = Math.min(BNDTAB[k] + BNDSZ[k], end);
                let v = psd[j++];
                while (j < lastbin) v = logadd(v, psd[j++]);
                bndpsd[k++] = v;
            } while (end > lastbin);
            // excitation function
            const bndstrt = MASKTAB[start], bndend = MASKTAB[end - 1] + 1;
            let low = 0, fast = 0, slow = 0, begin;
            if (bndstrt === 0) {
                low = lowcomp(low, bndpsd[0], bndpsd[1], 0);
                excite[0] = bndpsd[0] - fgain - low;
                low = lowcomp(low, bndpsd[1], bndpsd[2], 1);
                excite[1] = bndpsd[1] - fgain - low;
                begin = 7;
                for (let bin = 2; bin < 7; bin++) {
                    const notLfeLast = bndend !== 7 || bin !== 6;
                    if (notLfeLast) low = lowcomp(low, bndpsd[bin], bndpsd[bin + 1], bin);
                    fast = bndpsd[bin] - fgain;
                    slow = bndpsd[bin] - sgain;
                    excite[bin] = fast - low;
                    if (notLfeLast && bndpsd[bin] <= bndpsd[bin + 1]) { begin = bin + 1; break; }
                }
                const lim = Math.min(bndend, 22);
                for (let bin = begin; bin < lim; bin++) {
                    if (bndend !== 7 || bin !== 6) low = lowcomp(low, bndpsd[bin], bndpsd[bin + 1], bin);
                    fast = Math.max(fast - fdecay, bndpsd[bin] - fgain);
                    slow = Math.max(slow - sdecay, bndpsd[bin] - sgain);
                    excite[bin] = Math.max(fast - low, slow);
                }
                begin = 22;
            } else {                                                  // coupling channel
                begin = bndstrt;
                fast = (cplfleak << 8) + 768;
                slow = (cplsleak << 8) + 768;
            }
            for (let bin = begin; bin < bndend; bin++) {
                fast = Math.max(fast - fdecay, bndpsd[bin] - fgain);
                slow = Math.max(slow - sdecay, bndpsd[bin] - sgain);
                excite[bin] = Math.max(fast, slow);
            }
            // masking curve
            const hth = HTH[fscodHth];
            for (let bin = bndstrt; bin < bndend; bin++) {
                if (bndpsd[bin] < knee) excite[bin] += (knee - bndpsd[bin]) >> 2;
                mask[bin] = Math.max(excite[bin], hth[bin]);
            }
            // delta bit allocation
            if (ch !== LFE && (deltbae[ch] === 0 || deltbae[ch] === 1)) {
                let band = 0;
                for (let s = 0; s <= deltnseg[ch]; s++) {
                    band += deltoffst[ch][s];
                    const d = (deltba[ch][s] >= 4 ? deltba[ch][s] - 3 : deltba[ch][s] - 4) * 128;
                    for (let n = 0; n < deltlen[ch][s] && band < 50; n++) mask[band++] += d;
                }
            }
            // bit allocation pointers
            const tab = he ? HEBAPTAB : BAPTAB;
            let i = start;
            j = MASKTAB[start];
            do {
                lastbin = Math.min(BNDTAB[j] + BNDSZ[j], end);
                let m = mask[j] - snroffset - floor;
                if (m < 0) m = 0;
                m = (m & 0x1fe0) + floor;
                for (; i < lastbin; i++) { const a = (psd[i] - m) >> 5; bp[i] = tab[a < 0 ? 0 : a > 63 ? 63 : a]; }
                j++;
            } while (end > lastbin);
        }
        function logadd(a, b) { const c = a - b; return (c >= 0 ? a : b) + LATAB[Math.min((c < 0 ? -c : c) >> 1, 255)]; }
        function lowcomp(a, b0, b1, bin) {
            if (bin < 20) { if (b0 + 256 === b1) return bin < 7 ? 384 : 320; return b0 > b1 ? Math.max(0, a - 64) : a; }
            return Math.max(0, a - 128);
        }

        // ---------- mantissas (clause 6.3)
        function readMantissas(blk) {
            g1n = g2n = g4n = 0;
            let gotCpl = false;
            for (let ch = 0; ch < nfchans; ch++) {
                one(ch, 0, endMant[ch], blk, dithflag[ch]);
                if (cplinu && chincpl[ch] && !gotCpl) { one(CPL, cplstrtmant, cplendmant, blk, 0); gotCpl = true; }
            }
            if (lfeon === 1) one(LFE, 0, 7, blk, 0);
        }
        function one(ch, start, end, blk, dither) {
            if (ahtinu[ch] === 0) { readChannel(ch, start, end, dither); return; }
            if (ahtinu[ch] === 1) { readAht(ch, start, end); ahtinu[ch] = -1; }
            ahtBlock(ch, start, end, blk, dither);
        }
        /* Plain mantissas of one exponent set. The coupling channel keeps its bap 0 bins at 0: decoupling dithers them,
           separately for each channel, as the standard asks. */
        function readChannel(ch, start, end, dither) {
            const bp = bap[ch], e = exps[ch], c = coef[ch];
            for (let b = start; b < end; b++) {
                let m, v;
                switch (bp[b]) {
                    case 0: m = dither ? rand() * 0.707 : 0; break;
                    case 1:
                        if (g1n === 0) { v = Math.min(bits(5), 26); g1[0] = Q3[v / 9 | 0]; g1[1] = Q3[v % 9 / 3 | 0]; g1[2] = Q3[v % 3]; g1n = 3; }
                        m = g1[3 - g1n--]; break;
                    case 2:
                        if (g2n === 0) { v = Math.min(bits(7), 124); g2[0] = Q5[v / 25 | 0]; g2[1] = Q5[v % 25 / 5 | 0]; g2[2] = Q5[v % 5]; g2n = 3; }
                        m = g2[3 - g2n--]; break;
                    case 3: m = Q7[Math.min(bits(3), 6)]; break;
                    case 4:
                        if (g4n === 0) { v = Math.min(bits(7), 120); g4[0] = Q11[v / 11 | 0]; g4[1] = Q11[v % 11]; g4n = 2; }
                        m = g4[2 - g4n--]; break;
                    case 5: m = Q15[Math.min(bits(4), 14)]; break;
                    default: { const q = QBITS[bp[b]]; m = signed(q) * POW2N[q - 1]; }
                }
                c[b] = m * POW2N[e[b]];
            }
        }
        // a uniform value in [-1, 1) (dither; spectral extension's noise is scaled to unit variance from it)
        function rand() { seed = Math.imul(seed, 1664525) + 1013904223 | 0; return Math.fround(seed >> 8) / 8388608; }

        // ---------- reconstruction of one block
        const endOf = (ch) => chincpl[ch] && cplinu ? cplendmant : endMant[ch];
        function reconstruct(blk) {
            // decoupling (clause 6.4), dither of the coupling channel's empty bins
            if (cplinu) {
                const cc = coef[CPL], cb = bap[CPL], ce = exps[CPL];
                for (let ch = 0; ch < nfchans; ch++) {
                    if (!chincpl[ch]) continue;
                    const c = coef[ch], dith = dithflag[ch];
                    for (let sb = cplbegf; sb < cplendf + 3; sb++) {
                        const g = cplco[ch][sb] * (ch === 1 && acmod === 2 && phsflginu && phsflg[sb] ? -8 : 8), b0 = 37 + 12 * sb;
                        for (let b = b0; b < b0 + 12; b++) c[b] = (cb[b] === 0 && dith ? rand() * 0.707 * POW2N[ce[b]] : cc[b]) * g;
                    }
                }
            }
            // rematrixing (clause 6.5, E.2.3.2)
            if (acmod === 2) {
                let lim = Math.min(endOf(0), endOf(1));
                if (cplinu) lim = Math.min(lim, cplstrtmant); else if (spxinu) lim = Math.min(lim, 25 + 12 * spxBegin);
                const l = coef[0], r = coef[1];
                for (let i = 0; i < nrematbd; i++) {
                    if (!rematflg[i]) continue;
                    const hi = Math.min(i === 3 ? 253 : REMAT[i + 1], lim);
                    for (let b = REMAT[i]; b < hi; b++) { const a = l[b], d = r[b]; l[b] = a + d; r[b] = a - d; }
                }
            }
            // inverse transform of each channel
            for (let ch = 0; ch < nfchans; ch++) {
                const c = coef[ch], top = spxinu && chinspx[ch] ? spectralExtension(ch) : endOf(ch), g = acmod === 0 && ch === 1 ? dyn1 : dyn0;
                c.fill(0, top, 256);
                if (g !== 1) for (let b = 0; b < top; b++) c[b] *= g;
                imdct(c, blksw[ch], delay[ch], pcm[ch]);
            }
            if (lfeon === 1) {
                const c = coef[LFE];
                c.fill(0, 7, 256);
                if (dyn0 !== 1) for (let b = 0; b < 7; b++) c[b] *= dyn0;
                imdct(c, 0, delay[nfchans], pcm[nfchans]);
            }
            mixBlock(blk);
        }

        // ---------- spectral extension (E-AC-3, clause E.2.6)
        function spectralExtension(ch) {
            const tc = coef[ch], from = 25 + 12 * spxstrtf, to = 25 + 12 * spxBegin, rms = pre[0];
            let copy = from, ins = to, m = to;
            for (let b = 0; b < nspxbnds; b++) {
                const size = spxbndsz[b];
                if (copy + size > to) { copy = from; wrap[b] = 1; } else wrap[b] = 0;
                for (let i = 0; i < size; i++) { if (copy === to) copy = from; tc[ins++] = tc[copy++]; }
            }
            // banded RMS of the translated coefficients, before the notch
            for (let b = 0; b < nspxbnds; b++) {
                const size = spxbndsz[b];
                let acc = 0;
                for (let i = 0; i < size; i++, m++) acc += tc[m] * tc[m];
                rms[b] = Math.sqrt(acc / size);
            }
            // notch at the start of the extension and at each wrap point
            if (chinspxatten[ch]) {
                const at = SPXATTEN[spxattencod[ch]];
                let f = to - 2;
                notch(tc, f, at);
                f += 5 + spxbndsz[0];
                for (let b = 1; b < nspxbnds; b++) { if (wrap[b]) notch(tc, f - 5, at); f += spxbndsz[b]; }
            }
            // blend with noise of the band's energy, then scale by the coordinates
            m = to;
            for (let b = 0; b < nspxbnds; b++) {
                const size = spxbndsz[b], n = rms[b] * nblend[ch][b] * 1.7320508, s = sblend[ch][b], co = spxco[ch][b] * 32;      // uniform [-1,1) made unit variance
                for (let i = 0; i < size; i++, m++) tc[m] = (tc[m] * s + rand() * n) * co;
            }
            return m;
        }
        function notch(tc, f, at) {
            if (f < 0 || f + 5 > 256) return;
            tc[f] *= at[0]; tc[f + 1] *= at[1]; tc[f + 2] *= at[2]; tc[f + 3] *= at[1]; tc[f + 4] *= at[0];
        }

        // ---------- inverse transform (clause 6.9.4)
        function imdct(X, short, dl, out) {
            const x = xw, w = WIN;
            if (!short) {
                for (let k = 0; k < 128; k++) {
                    const a = X[255 - 2 * k], b = X[2 * k];
                    fr[k] = a * XCOS1[k] - b * XSIN1[k];
                    fi[k] = b * XCOS1[k] + a * XSIN1[k];
                }
                ifft(fr, fi, 128, REV128);
                for (let n = 0; n < 128; n++) {
                    const zr = fr[n], zi = fi[n];
                    fr[n] = zr * XCOS1[n] - zi * XSIN1[n];
                    fi[n] = zi * XCOS1[n] + zr * XSIN1[n];
                }
                for (let n = 0; n < 64; n++) {
                    x[2 * n] = -fi[64 + n] * w[2 * n];
                    x[2 * n + 1] = fr[63 - n] * w[2 * n + 1];
                    x[128 + 2 * n] = -fr[n] * w[128 + 2 * n];
                    x[128 + 2 * n + 1] = fi[127 - n] * w[128 + 2 * n + 1];
                    x[256 + 2 * n] = -fr[64 + n] * w[255 - 2 * n];
                    x[256 + 2 * n + 1] = fi[63 - n] * w[254 - 2 * n];
                    x[384 + 2 * n] = fi[n] * w[127 - 2 * n];
                    x[384 + 2 * n + 1] = -fr[127 - n] * w[126 - 2 * n];
                }
            } else {
                half(X, 0, fr, fi);
                half(X, 1, fr2, fi2);
                for (let n = 0; n < 64; n++) {
                    x[2 * n] = -fi[n] * w[2 * n];
                    x[2 * n + 1] = fr[63 - n] * w[2 * n + 1];
                    x[128 + 2 * n] = -fr[n] * w[128 + 2 * n];
                    x[128 + 2 * n + 1] = fi[63 - n] * w[128 + 2 * n + 1];
                    x[256 + 2 * n] = -fr2[n] * w[255 - 2 * n];
                    x[256 + 2 * n + 1] = fi2[63 - n] * w[254 - 2 * n];
                    x[384 + 2 * n] = fi2[n] * w[127 - 2 * n];
                    x[384 + 2 * n + 1] = -fr2[63 - n] * w[126 - 2 * n];
                }
            }
            for (let n = 0; n < 256; n++) { out[n] = 2 * (x[n] + dl[n]); dl[n] = x[256 + n]; }
        }
        // one of the two short transforms of a switched block (its even or odd coefficients)
        function half(X, odd, re, im) {
            for (let k = 0; k < 64; k++) {
                const a = X[2 * (127 - 2 * k) + odd], b = X[4 * k + odd];
                re[k] = a * XCOS2[k] - b * XSIN2[k];
                im[k] = b * XCOS2[k] + a * XSIN2[k];
            }
            ifft(re, im, 64, REV64);
            for (let n = 0; n < 64; n++) {
                const zr = re[n], zi = im[n];
                re[n] = zr * XCOS2[n] - zi * XSIN2[n];
                im[n] = zi * XCOS2[n] + zr * XSIN2[n];
            }
        }
        // in-place complex IFFT of 128 or 64 points (no scaling), radix 2
        function ifft(re, im, m, rev) {
            for (let i = 0; i < m; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
            for (let size = 2; size <= m; size <<= 1) {
                const h = size >> 1, step = 128 / size | 0;
                for (let i = 0; i < m; i += size) {
                    for (let k = 0; k < h; k++) {
                        const wr = FCOS[k * step], wi = FSIN[k * step], a = i + k, b = a + h;
                        const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
                        re[b] = re[a] - tr; im[b] = im[a] - ti;
                        re[a] += tr; im[a] += ti;
                    }
                }
            }
        }

        // ---------- output: 5.1 layout or Lo/Ro downmix (clause 6.8)
        function buildMix() {
            for (const r of mix) r.fill(0);
            const roles = ROLES[acmod], n = roles.length;
            if (nOut === 6) {                                         // left, right, center, LFE, back left, back right
                for (let i = 0; i < n; i++) {
                    if (roles[i] === S) { mix[4][i] = 0.7071; mix[5][i] = 0.7071; } else mix[roles[i]][i] = 1;
                }
                if (lfeon === 1) mix[3][n] = 1;
                return;
            }
            let c = 0, s = 0, ls = 0;
            for (let i = 0; i < n; i++) {
                switch (roles[i]) {
                    case L: mix[0][i] = 1; break;
                    case R: mix[1][i] = 1; break;
                    case C: if (acmod === 1) { mix[0][i] = 0.7071; mix[1][i] = 0.7071; } else { mix[0][i] = clev; mix[1][i] = clev; c = clev; } break;
                    case LS: mix[0][i] = slev; ls = slev; break;
                    case RS: mix[1][i] = slev; break;
                    case S: mix[0][i] = 0.7071 * slev; mix[1][i] = 0.7071 * slev; s = 0.7071 * slev; break;      // -3 dB each side
                }
            }
            // no output louder than full scale: all the coefficients brought down together (clause 6.8.1)
            const total = acmod === 1 ? 0.7071 : 1 + c + ls + s;
            if (total > 1) for (const r of mix) for (let i = 0; i < 6; i++) r[i] /= total;
        }
        function mixBlock(blk) {
            const nIn = nfchans + lfeon, o = blk * 256;
            for (let oc = 0; oc < nOut; oc++) {
                const row = mix[oc], ob = D.out[oc];
                let first = true;
                for (let i = 0; i < nIn; i++) {
                    const g = row[i], p = pcm[i];
                    if (g === 0) continue;
                    if (first) for (let n = 0; n < 256; n++) ob[o + n] = g * p[n]; else for (let n = 0; n < 256; n++) ob[o + n] += g * p[n];
                    first = false;
                }
                if (first) ob.fill(0, o, o + 256);
            }
        }

        // ---------- E-AC-3 (Annex E)
        function decodeEac3() {
            pos = 16;
            strmtyp = bits(2);
            bits(3);                                                  // substreamid (0 here)
            const frmsiz = bits(11), fscod = bits(2);
            let numblkscod;
            if (fscod === 3) {                                        // half sample rates: fscod2, 6 blocks
                const fscod2 = bits(2);
                if (fscod2 === 3) die("fscod2");
                D.rate = RATES[fscod2] / 2;
                fscodHth = fscod2;
                numblkscod = 3;
            } else {
                D.rate = RATES[fscod];
                fscodHth = fscod;
                numblkscod = bits(2);
            }
            numblks = NUMBLKS[numblkscod];
            acmod = bits(3);
            lfeon = bits(1);
            bits(5);                                                  // bsid
            bits(5);                                                  // dialnorm
            if (bit()) bits(8);                                       // compr
            if (acmod === 0) { bits(5); if (bit()) bits(8); }
            if (strmtyp === 1 && bit()) bits(16);                     // chanmap
            clev = CMIXLEV[1]; slev = SURMIXLEV[1];                   // no levels sent: the AC-3 middle ones (-4.5 and -6 dB)
            if (bit()) {                                              // mixing metadata
                if (acmod > 2) bits(2);                               // dmixmod
                if ((acmod & 1) && acmod > 2) { bits(3); clev = LOROC[bits(3)]; }
                if (acmod & 4) { bits(3); slev = LOROS[bits(3)]; }
                if (lfeon === 1 && bit()) bits(5);
                if (strmtyp === 0) {
                    if (bit()) bits(6);                               // pgmscl
                    if (acmod === 0 && bit()) bits(6);
                    if (bit()) bits(6);                               // extpgmscl
                    const mixdef = bits(2);
                    if (mixdef === 1) bits(5);
                    else if (mixdef === 2) bits(12);
                    else if (mixdef === 3) skip((bits(5) + 2) * 8);   // mixdeflen: the whole field, fill included
                    if (acmod < 2) {
                        if (bit()) bits(14);                          // panmean, paninfo
                        if (acmod === 0 && bit()) bits(14);
                    }
                    if (bit()) {                                      // frmmixcfginfoe
                        if (numblkscod === 0) bits(5); else for (let b = 0; b < numblks; b++) if (bit()) bits(5);
                    }
                }
            }
            if (bit()) {                                              // informational metadata
                bits(5);                                              // bsmod, copyrightb, origbs
                if (acmod === 2) bits(4);
                if (acmod >= 6) bits(2);
                if (bit()) bits(8);
                if (acmod === 0 && bit()) bits(8);
                if (fscod < 3) bits(1);
            }
            if (strmtyp === 0 && numblkscod !== 3) bits(1);           // convsync
            if (strmtyp === 2 && (numblkscod === 3 || bit())) bits(6);
            if (bit()) skip((bits(6) + 1) * 8);                       // addbsi
            nfchans = NFCHANS[acmod];
            startFrame();

            // audfrm
            let expstre = 1, ahte = 0;
            if (numblkscod === 3) { expstre = bit(); ahte = bit(); }
            snroffststr = bits(2);
            const transproce = bit();
            blkswe = bit(); dithflage = bit(); bamode = bit(); frmfgaincode = bit(); dbaflde = bit(); skipflde = bit();
            const spxattene = bit();
            let ncplblks = 0;
            cplstreBlk.fill(0); cplinuBlk.fill(0);
            if (acmod > 1) {
                cplstreBlk[0] = 1;
                cplinuBlk[0] = bit();
                for (let b = 1; b < numblks; b++) { cplstreBlk[b] = bit(); cplinuBlk[b] = cplstreBlk[b] ? bit() : cplinuBlk[b - 1]; }
            }
            for (let b = 0; b < numblks; b++) if (cplinuBlk[b]) ncplblks++;
            if (expstre) {
                for (let b = 0; b < numblks; b++) {
                    expstrBlk[b][CPL] = cplinuBlk[b] ? bits(2) : 0;
                    for (let ch = 0; ch < nfchans; ch++) expstrBlk[b][ch] = bits(2);
                }
            } else {
                const fc = acmod > 1 && ncplblks > 0 ? bits(5) : 0;
                for (let b = 0; b < 6; b++) expstrBlk[b][CPL] = cplinuBlk[b] ? FRMEXPSTR[fc][b] : 0;
                for (let ch = 0; ch < nfchans; ch++) { const f = bits(5); for (let b = 0; b < 6; b++) expstrBlk[b][ch] = FRMEXPSTR[f][b]; }
            }
            for (let b = 0; b < numblks; b++) expstrBlk[b][LFE] = lfeon === 1 ? bits(1) : 0;
            if (strmtyp === 0 && (numblkscod === 3 || bit())) for (let ch = 0; ch < nfchans; ch++) bits(5);      // converter exponent strategy
            ahtinu.fill(0);
            if (ahte) {
                let ncplregs = 0;
                for (let b = 0; b < 6; b++) if (cplstreBlk[b] || expstrBlk[b][CPL] !== 0) ncplregs++;
                ahtinu[CPL] = ncplblks === 6 && ncplregs === 1 ? bit() : 0;
                const once = (ch) => { let regs = 0; for (let b = 0; b < 6; b++) if (expstrBlk[b][ch] !== 0) regs++; ahtinu[ch] = regs === 1 ? bit() : 0; };
                for (let ch = 0; ch < nfchans; ch++) once(ch);
                if (lfeon === 1) once(LFE);
            }
            if (snroffststr === 0) { frmcsnroffst = bits(6); frmfsnroffst = bits(4); }
            if (transproce) for (let ch = 0; ch < nfchans; ch++) if (bit()) bits(18);      // transient pre-noise: not applied
            chinspxatten.fill(0);
            if (spxattene) for (let ch = 0; ch < nfchans; ch++) if ((chinspxatten[ch] = bit())) spxattencod[ch] = bits(5);
            if (numblkscod !== 0 && bit()) skip((numblks - 1) * (4 + (32 - Math.clz32(frmsiz))));      // blkstrtinfo
            firstspxcos.fill(1); firstcplcos.fill(1);
            firstcplleak = true;
            // band structures start from the defaults at each frame (E.1.3.3.7, E.2.6.2)
            spxbndstrc.set(DEF_SPX); cplbndstrc.set(DEF_CPL);
            deltbae.fill(2); deltnseg.fill(0);
            if (acmod <= 1) { cplinu = 0; chincpl.fill(0); }
            for (let blk = 0; blk < numblks; blk++) { eac3Block(blk); check(); reconstruct(blk); }
        }
        function eac3Block(blk) {
            for (let ch = 0; ch < nfchans; ch++) blksw[ch] = blkswe ? bit() : 0;
            for (let ch = 0; ch < nfchans; ch++) dithflag[ch] = dithflage ? bit() : 1;
            readDynrng(blk);
            // spectral extension strategy
            if (blk === 0 || bit()) {
                spxinu = bit();
                if (spxinu) {
                    if (acmod === 1) chinspx[0] = 1; else for (let ch = 0; ch < nfchans; ch++) chinspx[ch] = bit();
                    spxstrtf = bits(2);
                    const begf = bits(3), endf = bits(3);
                    spxBegin = begf < 6 ? begf + 2 : begf * 2 - 3;
                    spxEnd = endf < 3 ? endf + 5 : endf * 2 + 3;
                    spxbegfCode = begf;
                    if (spxBegin >= spxEnd || spxstrtf >= spxBegin) die("spx range");
                    if (bit()) for (let b = spxBegin + 1; b < spxEnd; b++) spxbndstrc[b] = bits(1);
                    nspxbnds = 1;
                    spxbndsz[0] = 12;
                    for (let b = spxBegin + 1; b < spxEnd; b++) if (spxbndstrc[b] === 0) spxbndsz[nspxbnds++] = 12; else spxbndsz[nspxbnds - 1] += 12;
                } else for (let ch = 0; ch < nfchans; ch++) { chinspx[ch] = 0; firstspxcos[ch] = 1; }
            }
            // spectral extension coordinates
            if (spxinu) {
                for (let ch = 0; ch < nfchans; ch++) {
                    if (!chinspx[ch]) { firstspxcos[ch] = 1; continue; }
                    let coe;
                    if (firstspxcos[ch]) { coe = 1; firstspxcos[ch] = 0; } else coe = bit();
                    if (!coe) continue;
                    const noffset = bits(5) / 32, mstr = bits(2) * 3, top = 25 + 12 * spxEnd;
                    let at = 25 + 12 * spxBegin;
                    for (let b = 0; b < nspxbnds; b++) {
                        const e = bits(4), m = bits(2), size = spxbndsz[b];
                        spxco[ch][b] = (e === 15 ? m / 4 : (m + 4) / 8) * POW2N[e + mstr];
                        const ratio = Math.min(1, Math.max(0, (at + 0.5 * size) / top - noffset));
                        nblend[ch][b] = Math.sqrt(ratio);
                        sblend[ch][b] = Math.sqrt(1 - ratio);
                        at += size;
                    }
                }
            }
            // coupling strategy
            cplinu = cplinuBlk[blk];
            if (cplstreBlk[blk]) {
                if (cplinu) {
                    if (bit()) die("enhanced coupling");
                    if (acmod === 2) { chincpl[0] = 1; chincpl[1] = 1; } else for (let ch = 0; ch < nfchans; ch++) chincpl[ch] = bit();
                    phsflginu = acmod === 2 ? bit() : 0;
                    cplbegf = bits(4);
                    cplendf = !spxinu ? bits(4) : spxbegfCode < 6 ? spxbegfCode - 2 : spxbegfCode * 2 - 7;
                    const nsub = 3 + cplendf - cplbegf;
                    if (nsub < 1) die("coupling bands");
                    if (bit()) for (let b = 1; b < nsub; b++) cplbndstrc[cplbegf + b] = bits(1);
                    setCplRange();
                    phsflg.fill(0);
                } else {
                    for (let ch = 0; ch < nfchans; ch++) { chincpl[ch] = 0; firstcplcos[ch] = 1; }
                    firstcplleak = true;
                    phsflginu = 0;
                }
            }
            if (cplinu) readCplCoords(true);
            // rematrixing
            if (acmod === 2) {
                nrematbd = cplinu ? (cplbegf === 0 ? 2 : cplbegf < 3 ? 3 : 4) : spxinu && spxbegfCode < 2 ? 3 : 4;
                if (blk === 0 || bit()) for (let i = 0; i < nrematbd; i++) rematflg[i] = bit();
            }
            // channel bandwidths and exponents
            chexpstr.set(expstrBlk[blk]);
            if (!cplinu) chexpstr[CPL] = 0;
            for (let ch = 0; ch < nfchans; ch++) {
                if (chexpstr[ch] === 0) continue;
                if (chincpl[ch] && cplinu) endMant[ch] = cplstrtmant;
                else if (spxinu && chinspx[ch]) endMant[ch] = 25 + 12 * spxBegin;
                else { const bw = bits(6); if (bw > 60) die("chbwcod"); endMant[ch] = 37 + 3 * (bw + 12); }
            }
            readExponents();
            // bit allocation parameters
            if (bamode) { if (bit()) { sdcycod = bits(2); fdcycod = bits(2); sgaincod = bits(2); dbpbcod = bits(2); floorcod = bits(3); } }
            else { sdcycod = 2; fdcycod = 1; sgaincod = 1; dbpbcod = 2; floorcod = 7; }
            if (snroffststr === 0) {
                csnroffst = frmcsnroffst;
                fsnroffst.fill(frmfsnroffst);
            } else if (blk === 0 || bit()) {
                csnroffst = bits(6);
                if (snroffststr === 1) fsnroffst.fill(bits(4));
                else {
                    if (cplinu) fsnroffst[CPL] = bits(4);
                    for (let ch = 0; ch < nfchans; ch++) fsnroffst[ch] = bits(4);
                    if (lfeon === 1) fsnroffst[LFE] = bits(4);
                }
            }
            if (frmfgaincode && bit()) {
                if (cplinu) fgaincod[CPL] = bits(3);
                for (let ch = 0; ch < nfchans; ch++) fgaincod[ch] = bits(3);
                if (lfeon === 1) fgaincod[LFE] = bits(3);
            } else fgaincod.fill(4);
            if (strmtyp === 0 && bit()) bits(10);                     // convsnroffst
            if (cplinu) {
                let leak = 1;
                if (firstcplleak) firstcplleak = false; else leak = bit();
                if (leak) { cplfleak = bits(3); cplsleak = bits(3); }
            }
            if (dbaflde) readDelta();
            if (skipflde && bit()) skip(bits(9) * 8);
            allocateAll();
            readMantissas(blk);
        }

        // ---------- Adaptive Hybrid Transform (clause E.2.4)
        // the 6 blocks' mantissas of one channel, read at once, then the inverse DCT across the blocks of each bin
        function readAht(ch, start, end) {
            const hb = bap[ch], gaqmod = bits(2), endbap = gaqmod < 2 ? 12 : 17, out = aht[ch];
            let active = 0, gi = 0;
            for (let b = start; b < end; b++) { const h = hb[b]; gaqbin[b] = h > 7 && h < endbap ? 1 : h >= endbap ? -1 : 0; if (gaqbin[b] === 1) active++; }
            gaqgain.fill(1, 0, active + 3);
            if (gaqmod === 1 || gaqmod === 2) for (let n = 0; n < active; n++) gaqgain[n] = bit() ? (gaqmod === 1 ? 2 : 4) : 1;
            else if (gaqmod === 3) {
                const sections = (active + 2) / 3 | 0;
                for (let n = 0; n < sections; n++) {
                    const v = Math.min(bits(5), 26);
                    gaqgain[3 * n] = 1 << (v / 9 | 0);
                    gaqgain[3 * n + 1] = 1 << (v % 9 / 3 | 0);
                    gaqgain[3 * n + 2] = 1 << v % 3;
                }
            }
            for (let b = start; b < end; b++) {
                const h = hb[b];
                if (gaqbin[b] !== 0) { const m = HEBITS[h], g = gaqbin[b] === 1 ? gaqgain[gi++] : 1; for (let n = 0; n < 6; n++) pre[n][b] = gaqMantissa(h, m, g); }
                else if (h > 0) { const vq = VQ[h], idx = bits(HEBITS[h]) * 6; for (let n = 0; n < 6; n++) pre[n][b] = vq[idx + n] / 32768; }
                else for (let n = 0; n < 6; n++) pre[n][b] = 0;
            }
            // C(k,m) = sqrt(2) * sum_j R_j X(k,j) cos(j (2m+1) pi / 12), R_0 = 1/sqrt(2)
            for (let b = start; b < end; b++) {
                for (let m = 0; m < 6; m++) {
                    let v = pre[0][b] * 0.70710678;
                    for (let j = 1; j < 6; j++) v += pre[j][b] * AHTCOS[j][m];
                    out[m][b] = v * 1.41421356;
                }
            }
        }
        function gaqMantissa(h, m, g) {
            if (g === 1) { const x = signed(m) * POW2N[m - 1]; return x + frac16(GAQ_A1[h - 8]) * x; }
            const ls = m - (g === 2 ? 1 : 2), c = signed(ls);
            if (c !== -(1 << (ls - 1))) return c * POW2N[ls - 1] / g;      // a small mantissa
            const ll = g === 2 ? m - 1 : m, x = signed(ll) * POW2N[ll - 1], i = h - 8;      // the tag: a large mantissa follows
            if (i > 8) return x;
            return x + frac16(g === 2 ? GAQ_A2[i] : GAQ_A4[i]) * x + (x >= 0 ? (g === 2 ? 0.5 : 0.25) : frac16(g === 2 ? GAQ_B2[i] : GAQ_B4[i]));
        }
        // in each block, an AHT channel takes its block's values from what readAht kept; no bits (hebap 0) is dithered like
        // bap 0 in AC-3 (the coupling channel's in decoupling, per channel)
        function ahtBlock(ch, start, end, blk, dither) {
            const src = aht[ch][blk], c = coef[ch], e = exps[ch], hb = bap[ch];
            for (let b = start; b < end; b++) c[b] = (dither && hb[b] === 0 ? rand() * 0.707 : src[b]) * POW2N[e[b]];
        }
        return D;
    }

    const API = { create, frameLength, frameInfo, MAX_FRAME, MAX_SAMPLES };
    if (typeof module === "object" && module.exports) module.exports = API; else global.APLAc3 = API;
})(typeof self !== "undefined" ? self : globalThis);

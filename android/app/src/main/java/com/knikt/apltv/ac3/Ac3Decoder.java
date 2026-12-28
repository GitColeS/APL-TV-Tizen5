package com.knikt.apltv.ac3;

import java.util.Arrays;

/**
 * (2.4) Dolby Digital (AC-3) and Dolby Digital Plus (E-AC-3) decoder, written from the published standard
 * (ETSI TS 102 366 V1.4.1, the same text as ATSC A/52:2018 with its Annex E) and nothing else: no code of any other
 * decoder was read, copied or translated. The AC-3 patents have expired; the format is documented in the open.
 *
 * Why: films and channels with Dolby sound played silent on Android phones and boxes that have no AC-3 decoder and
 * no HDMI passthrough (Reddit, #96, #122). Like the MP2 decoder next door, it only runs where the device has none.
 *
 * One syncframe in, 16-bit PCM out (interleaved), either as stereo (Lo/Ro downmix, with the stream's own centre and
 * surround levels) or as 5.1 in Android's order (FL, FR, FC, LFE, BL, BR), chosen once with {@link #setOutputChannels}.
 *
 * AC-3: everything (all channel modes, LFE, coupling, rematrixing, block switching, dither, delta bit allocation,
 * dynamic range, the Annex D alternate bit stream). E-AC-3: independent substream 0 (the 5.1 core of a 7.1 or Atmos
 * stream), 1 to 6 blocks per frame, frame exponent strategies, spectral extension (SPX) with its attenuation, the
 * Adaptive Hybrid Transform (vector and gain-adaptive quantization). Not done: enhanced coupling (a frame that uses it
 * is muted, it is almost never used), dependent substreams (the extra channels of 7.1 are left out, the 5.1 plays),
 * transient pre-noise processing (read and skipped: a little more pre-echo on sharp attacks, nothing else).
 *
 * Not thread-safe: one instance per stream. No allocation while decoding.
 */
public final class Ac3Decoder {

    /** Largest syncframe in bytes (E-AC-3: 2048 words). */
    public static final int MAX_FRAME_BYTES = 4096;
    /** Most samples per channel one syncframe gives (6 blocks of 256). */
    public static final int MAX_SAMPLES = 1536;

    private static final int CPL = 5, LFE = 6;                    // channel slots: 0-4 full bandwidth, 5 coupling, 6 LFE
    private static final int[] RATES = {48000, 44100, 32000};
    private static final int[] BITRATES = {32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 448, 512, 576, 640};
    private static final int[] NFCHANS = {2, 1, 2, 3, 3, 4, 4, 5};
    private static final int[] NUMBLKS = {1, 2, 3, 6};
    // Tables 4.4 and 4.5: centre and surround mix levels (the reserved code plays as the middle one)
    private static final float[] CMIXLEV = {0.707f, 0.595f, 0.5f, 0.595f}, SURMIXLEV = {0.707f, 0.5f, 0f, 0.5f};

    // Bit allocation tables 6.6 to 6.11 (floortab's last entry is the 16-bit 0xf800, that is -2048)
    private static final int[] SLOWDEC = {0x0f, 0x11, 0x13, 0x15};
    private static final int[] FASTDEC = {0x3f, 0x53, 0x67, 0x7b};
    private static final int[] SLOWGAIN = {0x540, 0x4d8, 0x478, 0x410};
    private static final int[] DBPBTAB = {0x000, 0x700, 0x900, 0xb00};
    private static final int[] FLOORTAB = {0x2f0, 0x2b0, 0x270, 0x230, 0x1f0, 0x170, 0x0f0, -2048};
    private static final int[] FASTGAIN = {0x080, 0x100, 0x180, 0x200, 0x280, 0x300, 0x380, 0x400};
    // Table 6.12: first bin and width of the 50 bit allocation bands; masktab[] (table 6.13) is built from them
    private static final int[] BNDTAB = new int[51], BNDSZ = new int[50], MASKTAB = new int[256];
    // Table 6.16: bit allocation pointers; table E.2.1: the AHT's high efficiency ones
    private static final byte[] BAPTAB = {0, 1, 1, 1, 1, 1, 2, 2, 3, 3, 3, 4, 4, 5, 5, 6, 6, 6, 6, 7, 7, 7, 7, 8, 8, 8, 8, 9, 9, 9, 9,
        10, 10, 10, 10, 11, 11, 11, 11, 12, 12, 12, 12, 13, 13, 13, 13, 14, 14, 14, 14, 14, 14, 14, 14, 15, 15, 15, 15, 15, 15, 15, 15, 15};
    private static final byte[] HEBAPTAB = {0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8, 8, 9, 9, 9, 10, 10, 10, 10, 11, 11, 11, 11, 12, 12, 12, 12,
        13, 13, 13, 13, 14, 14, 14, 14, 15, 15, 15, 15, 16, 16, 16, 16, 17, 17, 17, 17, 18, 18, 18, 18, 18, 18, 18, 18, 19, 19, 19, 19, 19, 19, 19, 19, 19};
    // Table 6.17: mantissa bits of bap 6 to 15 (asymmetric quantizers)
    private static final int[] QBITS = {0, 0, 0, 3, 0, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16};
    // Table E.2.2: bits of a VQ index (hebap 1-7) and of a scalar mantissa (hebap 8-19)
    private static final int[] HEBITS = {0, 2, 3, 4, 5, 7, 8, 9, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16};
    // Table E.2.6: large mantissa remapping y = x + a*x + b, 16-bit fractions; [hebap - 8], b for x >= 0 then x < 0
    private static final int[] GAQ_A1 = {0x1249, 0x0889, 0x0421, 0x0208, 0x0102, 0x0081, 0x0040, 0x0020, 0x0010, 0x0008, 0x0002, 0x0000};
    private static final int[] GAQ_A2 = {0xd555, 0xc925, 0xc444, 0xc211, 0xc104, 0xc081, 0xc040, 0xc020, 0xc010};
    private static final int[] GAQ_B2 = {0xeaab, 0xd249, 0xc889, 0xc421, 0xc208, 0xc102, 0xc081, 0xc040, 0xc020};
    private static final int[] GAQ_A4 = {0xedb7, 0xe666, 0xe319, 0xe186, 0xe0c2, 0xe060, 0xe030, 0xe018, 0xe00c};
    private static final int[] GAQ_B4 = {0xfb6e, 0xeccd, 0xe632, 0xe30c, 0xe183, 0xe0c1, 0xe060, 0xe030, 0xe018};
    // Table E.1.9: the six block strategies of each frame exponent strategy (0 = reuse, 1 = D15, 2 = D25, 3 = D45)
    private static final int[][] FRMEXPSTR = {
        {1, 0, 0, 0, 0, 0}, {1, 0, 0, 0, 0, 3}, {1, 0, 0, 0, 2, 0}, {1, 0, 0, 0, 3, 3}, {2, 0, 0, 2, 0, 0}, {2, 0, 0, 2, 0, 3},
        {2, 0, 0, 3, 2, 0}, {2, 0, 0, 3, 3, 3}, {2, 0, 1, 0, 0, 0}, {2, 0, 2, 0, 0, 3}, {2, 0, 2, 0, 2, 0}, {2, 0, 2, 0, 3, 3},
        {2, 0, 3, 2, 0, 0}, {2, 0, 3, 2, 0, 3}, {2, 0, 3, 3, 2, 0}, {2, 0, 3, 3, 3, 3}, {3, 1, 0, 0, 0, 0}, {3, 1, 0, 0, 0, 3},
        {3, 2, 0, 0, 2, 0}, {3, 2, 0, 0, 3, 3}, {3, 2, 0, 2, 0, 0}, {3, 2, 0, 2, 0, 3}, {3, 2, 0, 3, 2, 0}, {3, 2, 0, 3, 3, 3},
        {3, 3, 1, 0, 0, 0}, {3, 3, 2, 0, 0, 3}, {3, 3, 2, 0, 2, 0}, {3, 3, 2, 0, 3, 3}, {3, 3, 3, 2, 0, 0}, {3, 3, 3, 2, 0, 3},
        {3, 3, 3, 3, 2, 0}, {3, 3, 3, 3, 3, 3}};
    // Tables E.1.10 and E.1.12: default band structures of spectral extension and coupling (by sub-band number)
    private static final int[] DEF_SPXBNDSTRC = {0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1};
    private static final int[] DEF_CPLBNDSTRC = {0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1};
    // Table E.2.12: spectral extension attenuation (notch) factors
    private static final float[][] SPXATTEN = {
        {0.954841604f, 0.911722489f, 0.870550563f}, {0.911722489f, 0.831237896f, 0.757858283f}, {0.870550563f, 0.757858283f, 0.659753955f},
        {0.831237896f, 0.690956440f, 0.574349177f}, {0.793700526f, 0.629960525f, 0.500000000f}, {0.757858283f, 0.574349177f, 0.435275282f},
        {0.723634619f, 0.523647061f, 0.378929142f}, {0.690956440f, 0.477420802f, 0.329876978f}, {0.659753955f, 0.435275282f, 0.287174589f},
        {0.629960525f, 0.396850263f, 0.250000000f}, {0.601512518f, 0.361817309f, 0.217637641f}, {0.574349177f, 0.329876978f, 0.189464571f},
        {0.548412490f, 0.300756259f, 0.164938489f}, {0.523647061f, 0.274206245f, 0.143587294f}, {0.500000000f, 0.250000000f, 0.125000000f},
        {0.477420802f, 0.227930622f, 0.108818820f}, {0.455861244f, 0.207809474f, 0.094732285f}, {0.435275282f, 0.189464571f, 0.082469244f},
        {0.415618948f, 0.172739110f, 0.071793647f}, {0.396850263f, 0.157490131f, 0.062500000f}, {0.378929142f, 0.143587294f, 0.054409410f},
        {0.361817309f, 0.130911765f, 0.047366143f}, {0.345478220f, 0.119355200f, 0.041234622f}, {0.329876978f, 0.108818820f, 0.035896824f},
        {0.314980262f, 0.099212566f, 0.031250000f}, {0.300756259f, 0.090454327f, 0.027204705f}, {0.287174589f, 0.082469244f, 0.023683071f},
        {0.274206245f, 0.075189065f, 0.020617311f}, {0.261823531f, 0.068551561f, 0.017948412f}, {0.250000000f, 0.062500000f, 0.015625000f},
        {0.238710401f, 0.056982656f, 0.013602353f}, {0.227930622f, 0.051952369f, 0.011841536f}};

    // Symmetric quantizers of bap 1 to 5 (tables 6.19 to 6.23) and 2^-e, e = 0..24
    private static final float[] Q3 = new float[3], Q5 = new float[5], Q7 = new float[7], Q11 = new float[11], Q15 = new float[15];
    private static final float[] POW2N = new float[32];
    // The transform window (table 6.33): the Kaiser-Bessel derived window of alpha 5, computed at full precision
    private static final float[] WIN = new float[256];
    // IMDCT twiddles (clause 6.9.4) and the IFFT's
    private static final float[] XCOS1 = new float[128], XSIN1 = new float[128], XCOS2 = new float[64], XSIN2 = new float[64];
    private static final float[] FCOS = new float[64], FSIN = new float[64];
    private static final int[] REV128 = new int[128], REV64 = new int[64];

    static {
        int bin = 0;
        for (int b = 0; b < 50; b++) {
            BNDSZ[b] = b < 28 ? 1 : b < 35 ? 3 : b < 41 ? 6 : b < 45 ? 12 : 24;
            BNDTAB[b] = bin;
            for (int k = 0; k < BNDSZ[b]; k++) MASKTAB[bin++] = b;
        }
        BNDTAB[50] = bin;                                          // 253
        for (int i = 0; i < 3; i++) Q3[i] = (i - 1) * 2f / 3f;
        for (int i = 0; i < 5; i++) Q5[i] = (i - 2) * 2f / 5f;
        for (int i = 0; i < 7; i++) Q7[i] = (i - 3) * 2f / 7f;
        for (int i = 0; i < 11; i++) Q11[i] = (i - 5) * 2f / 11f;
        for (int i = 0; i < 15; i++) Q15[i] = (i - 7) * 2f / 15f;
        for (int e = 0; e < 32; e++) POW2N[e] = (float) Math.pow(2, -e);
        // KBD window: w[n] = sqrt(sum of Kaiser(alpha 5) up to n / the sum of all 257)
        double[] k = new double[257];
        double tot = 0;
        for (int j = 0; j <= 256; j++) { double r = 2.0 * j / 256 - 1; k[j] = besselI0(Math.PI * 5 * Math.sqrt(1 - r * r)); tot += k[j]; }
        double acc = 0;
        for (int n = 0; n < 256; n++) { acc += k[n]; WIN[n] = (float) Math.sqrt(acc / tot); }
        for (int i = 0; i < 128; i++) { double a = 2 * Math.PI * (8 * i + 1) / (8.0 * 512); XCOS1[i] = (float) -Math.cos(a); XSIN1[i] = (float) -Math.sin(a); }
        for (int i = 0; i < 64; i++) { double a = 2 * Math.PI * (8 * i + 1) / (4.0 * 512); XCOS2[i] = (float) -Math.cos(a); XSIN2[i] = (float) -Math.sin(a); }
        for (int i = 0; i < 64; i++) { FCOS[i] = (float) Math.cos(2 * Math.PI * i / 128); FSIN[i] = (float) Math.sin(2 * Math.PI * i / 128); }
        for (int i = 0; i < 128; i++) REV128[i] = Integer.reverse(i) >>> 25;
        for (int i = 0; i < 64; i++) REV64[i] = Integer.reverse(i) >>> 26;
    }

    private static double besselI0(double x) {
        double s = 1, t = 1;
        for (int k = 1; k < 200 && t > 1e-20 * s; k++) { t *= (x / (2 * k)) * (x / (2 * k)); s += t; }
        return s;
    }

    // ---------------------------------------------------------------- state

    private final byte[] buf = new byte[MAX_FRAME_BYTES + 16];
    private int pos, endBits;                                      // bit position in buf, end of the frame in bits

    private int outChannels = 2;
    private boolean drc = true;
    private int sampleRate, channels, acmod, lfeon, nfchans, fscodHth, numblks;
    private float clev = 0.707f, slev = 0.707f;
    private boolean eac3, anyGood;
    private int lastAcmod = -1, lastLfe = -1;
    public int framesDecoded, framesBad, framesSkipped;

    // per channel slot
    private final int[][] exps = new int[7][272];
    private final byte[][] bap = new byte[7][272];
    private final float[][] coef = new float[7][256];
    private final int[] endMant = new int[7], fsnroffst = new int[7], fgaincod = new int[7];
    private final int[] deltbae = new int[7], deltnseg = new int[7];
    private final int[][] deltoffst = new int[7][8], deltlen = new int[7][8], deltba = new int[7][8];
    private final boolean[] blksw = new boolean[5], dithflag = new boolean[5], chincpl = new boolean[5], cplcoe = new boolean[5];
    private final int[] chexpstr = new int[7];

    // coupling
    private boolean cplinu, phsflginu;
    private int cplbegf, cplendf, cplstrtmant, cplendmant;
    private final int[] cplbndstrc = new int[20];
    private final float[][] cplco = new float[5][18];             // per coupling sub-band
    private final boolean[] phsflg = new boolean[18];
    private final boolean[] rematflg = new boolean[4];
    private int nrematbd;

    // bit allocation parameters
    private int sdcycod, fdcycod, sgaincod, dbpbcod, floorcod, csnroffst, cplfleak, cplsleak;
    private final int[] psd = new int[256], bndpsd = new int[51], excite = new int[51], mask = new int[51];

    // dynamic range (dynrng, dynrng2) as gains
    private float dyn0 = 1, dyn1 = 1;

    // grouped mantissas (bap 1, 2 and 4), shared by the channels of one block
    private int g1n, g2n, g4n;
    private final float[] g1 = new float[3], g2 = new float[3], g4 = new float[2];
    private int seed = 1;

    // E-AC-3
    private int strmtyp, snroffststr, frmcsnroffst, frmfsnroffst;
    private boolean blkswe, dithflage, bamode, frmfgaincode, dbaflde, skipflde, ahte, ecplinu;
    private final boolean[] cplstreBlk = new boolean[6], cplinuBlk = new boolean[6];
    private final int[][] expstrBlk = new int[6][7];
    private final int[] ahtinu = new int[7];                       // 0 no, 1 in this frame and not read yet, -1 read
    private final float[][][] aht = new float[7][6][256];          // AHT channels: the 6 blocks' mantissas, inverse DCT done
    private final int[] gaqbin = new int[256], gaqgain = new int[256];
    private final float[][] pre = new float[6][256];
    private final boolean[] firstcplcos = new boolean[5], firstspxcos = new boolean[5];
    private boolean firstcplleak;
    // spectral extension
    private boolean spxinu;
    private int spxstrtf, spxBegin, spxEnd, nspxbnds;
    private final boolean[] chinspx = new boolean[5], chinspxatten = new boolean[5];
    private final int[] spxattencod = new int[5], spxbndstrc = new int[18], spxbndsz = new int[18];
    private final float[][] spxco = new float[5][18], nblend = new float[5][18], sblend = new float[5][18];
    private final boolean[] wrap = new boolean[18];

    // inverse transform and output
    private final float[][] delay = new float[6][256];
    private final float[][] pcm = new float[6][256];               // one block, per coded channel (LFE last)
    private final float[] fr = new float[128], fi = new float[128], fr2 = new float[64], fi2 = new float[64], xw = new float[512];
    private final float[][] mix = new float[6][6];                 // [output][coded channel]

    // ---------------------------------------------------------------- public API

    /** 2 (stereo downmix) or 6 (5.1: FL, FR, FC, LFE, BL, BR). */
    public void setOutputChannels(int n) { outChannels = n == 6 ? 6 : 2; lastAcmod = -1; }
    public int getOutputChannels() { return outChannels; }
    /** Dynamic range compression as the stream asks (the standard's default): on unless turned off. */
    public void setDynamicRange(boolean on) { drc = on; }
    public int getSampleRate() { return sampleRate; }
    /** Channels the stream carries (with LFE), from the last frame decoded. */
    public int getStreamChannels() { return channels; }
    public boolean isEac3() { return eac3; }

    /** After a seek or a new stream: forget the overlap of the previous block. */
    public void reset() {
        for (float[] d : delay) Arrays.fill(d, 0);
        lastAcmod = -1;
    }

    /**
     * Length in bytes of the AC-3 or E-AC-3 syncframe that starts at off, or -1 if none starts there.
     * Needs 6 bytes.
     */
    public static int frameLength(byte[] b, int off, int len) {
        if (len < 6 || (b[off] & 255) != 0x0b || (b[off + 1] & 255) != 0x77) return -1;
        int bsid = (b[off + 5] & 255) >> 3;
        if (bsid <= 8) {
            int fscod = (b[off + 4] & 255) >> 6, frmsizecod = b[off + 4] & 0x3f;
            if (fscod == 3 || frmsizecod > 37) return -1;
            return ac3FrameWords(fscod, frmsizecod) * 2;
        }
        if (bsid >= 11 && bsid <= 16) {
            int words = (((b[off + 2] & 7) << 8) | (b[off + 3] & 255)) + 1;
            return words < 3 ? -1 : words * 2;
        }
        return -1;
    }

    private static int ac3FrameWords(int fscod, int frmsizecod) {
        int br = BITRATES[frmsizecod >> 1];
        if (fscod == 0) return br * 2;
        if (fscod == 2) return br * 3;
        return br * 320 / 147 + (frmsizecod & 1);                  // 44.1 kHz: 1536 samples of 16-bit words
    }

    /**
     * Decodes the syncframe at off into out (interleaved, getOutputChannels() per sample).
     * Returns the number of shorts written: 0 for a frame that carries nothing to play here (an E-AC-3 dependent or
     * second substream), -1 if no frame starts at off. A damaged frame gives its length of silence.
     */
    public int decodeFrame(byte[] in, int off, int len, short[] out) {
        int size = frameLength(in, off, len);
        if (size <= 0 || size > len) return -1;
        System.arraycopy(in, off, buf, 0, size);
        Arrays.fill(buf, size, size + 16, (byte) 0);
        endBits = size * 8;
        int bsid = (buf[5] & 255) >> 3;
        eac3 = bsid > 10;
        if (eac3) {
            int st = (buf[2] & 255) >> 6, sub = ((buf[2] & 255) >> 3) & 7;
            if (st == 1 || sub != 0) { framesSkipped++; return 0; }     // only the 5.1 core (independent substream 0)
        }
        int blocks = eac3 ? (((buf[4] & 255) >> 6) == 3 ? 6 : NUMBLKS[((buf[4] & 255) >> 4) & 3]) : 6;
        if (crc(buf, 2, size) != 0) return bad(out, blocks);
        try {
            if (eac3) decodeEac3(); else decodeAc3();
        } catch (RuntimeException e) {                             // damaged data that went past a limit
            return bad(out, blocks);
        }
        framesDecoded++;
        anyGood = true;
        return writeOutput(out);
    }

    private int bad(short[] out, int blocks) {
        framesBad++;
        reset();
        int n = blocks * 256 * outChannels;
        if (!anyGood) return 0;                                     // nothing played yet: nothing to fill
        Arrays.fill(out, 0, n, (short) 0);
        return n;
    }

    // CRC-16 of the standard (x^16 + x^15 + x^2 + 1): 0 over the whole frame after the sync word when it is intact
    private static final int[] CRCTAB = new int[256];
    static {
        for (int i = 0; i < 256; i++) {
            int c = i << 8;
            for (int k = 0; k < 8; k++) c = (c & 0x8000) != 0 ? (c << 1) ^ 0x8005 : c << 1;
            CRCTAB[i] = c & 0xffff;
        }
    }
    private static int crc(byte[] b, int from, int to) {
        int c = 0;
        for (int i = from; i < to; i++) c = ((c << 8) ^ CRCTAB[((c >> 8) ^ b[i]) & 255]) & 0xffff;
        return c;
    }

    // ---------------------------------------------------------------- bits

    private int bits(int n) {
        if (n == 0) return 0;
        int p = pos >> 3;
        int v = ((buf[p] & 255) << 24) | ((buf[p + 1] & 255) << 16) | ((buf[p + 2] & 255) << 8) | (buf[p + 3] & 255);
        v = (v << (pos & 7)) >>> (32 - n);
        pos += n;
        return v;
    }
    private boolean bit() { return bits(1) == 1; }
    private void skip(int n) {
        pos += n;
        if (pos > endBits) throw new IllegalStateException("past the frame");
    }
    private void check() { if (pos > endBits) throw new IllegalStateException("past the frame"); }

    // ---------------------------------------------------------------- AC-3

    private void decodeAc3() {
        pos = 32;
        int fscod = bits(2);
        bits(6);                                                   // frmsizecod (the length is known)
        int bsid = bits(5);
        bits(3);                                                   // bsmod
        acmod = bits(3);
        int cmix = 1, smix = 1;
        if ((acmod & 1) != 0 && acmod != 1) cmix = bits(2);
        if ((acmod & 4) != 0) smix = bits(2);
        if (acmod == 2) bits(2);                                   // dsurmod
        lfeon = bits(1);
        bits(5);                                                   // dialnorm
        if (bit()) bits(8);                                        // compr (heavy compression, for RF outputs only)
        if (bit()) bits(8);                                        // langcod
        if (bit()) bits(7);                                        // mixlevel, roomtyp
        if (acmod == 0) { bits(5); if (bit()) bits(8); if (bit()) bits(8); if (bit()) bits(7); }
        bits(2);                                                   // copyrightb, origbs
        clev = CMIXLEV[cmix];
        slev = SURMIXLEV[smix];
        if (bsid == 6) {                                           // Annex D: the preferred Lo/Ro levels
            if (bit()) {
                bits(8);                                           // dmixmod, ltrtcmixlev, ltrtsurmixlev
                int lo = bits(3), ls = bits(3);
                if ((acmod & 1) != 0 && acmod > 2) clev = LOROC[lo];
                if ((acmod & 4) != 0) slev = LOROS[ls];
            }
            if (bit()) bits(14);
        } else {
            if (bit()) bits(14);                                   // timecod1
            if (bit()) bits(14);                                   // timecod2
        }
        if (bit()) skip((bits(6) + 1) * 8);                        // addbsi
        sampleRate = RATES[fscod];
        fscodHth = fscod;
        nfchans = NFCHANS[acmod];
        numblks = 6;
        startFrame();
        cplinu = false;
        spxinu = false;
        Arrays.fill(ahtinu, 0);
        for (int ch = 0; ch < 7; ch++) { deltbae[ch] = 2; deltnseg[ch] = 0; }
        for (int blk = 0; blk < 6; blk++) {
            ac3Block(blk);
            check();
            reconstruct(blk);
        }
    }

    private static final float[] LOROC = {1.414f, 1.189f, 1.0f, 0.841f, 0.707f, 0.595f, 0.5f, 0f};
    private static final float[] LOROS = {0.841f, 0.841f, 0.841f, 0.841f, 0.707f, 0.595f, 0.5f, 0f};

    private void startFrame() {
        channels = nfchans + lfeon;
        dyn0 = 1; dyn1 = 1;
        if (acmod != lastAcmod || lfeon != lastLfe) {               // a new channel layout (an advert in 2.0, the film in 5.1)
            if (lastAcmod >= 0) for (float[] d : delay) Arrays.fill(d, 0);
            buildMix();
            lastAcmod = acmod;
            lastLfe = lfeon;
        }
    }

    private void ac3Block(int blk) {
        for (int ch = 0; ch < nfchans; ch++) blksw[ch] = bit();
        for (int ch = 0; ch < nfchans; ch++) dithflag[ch] = bit();
        readDynrng(blk);
        // coupling strategy
        if (bit()) {
            cplinu = bit();
            if (cplinu) {
                for (int ch = 0; ch < nfchans; ch++) chincpl[ch] = bit();
                phsflginu = acmod == 2 && bit();
                cplbegf = bits(4);
                cplendf = bits(4);
                int nsub = 3 + cplendf - cplbegf;
                if (nsub < 1) throw new IllegalStateException("coupling bands");
                Arrays.fill(cplbndstrc, 0);
                for (int b = 1; b < nsub; b++) cplbndstrc[cplbegf + b] = bits(1);
                setCplRange();
                Arrays.fill(phsflg, false);
            } else {
                for (int ch = 0; ch < nfchans; ch++) chincpl[ch] = false;
                phsflginu = false;
            }
        } else if (blk == 0) {
            throw new IllegalStateException("no coupling strategy in block 0");
        }
        if (cplinu) readCplCoords(false);
        if (acmod == 2) {
            nrematbd = !cplinu || cplbegf > 2 ? 4 : cplbegf > 0 ? 3 : 2;
            if (bit()) for (int i = 0; i < nrematbd; i++) rematflg[i] = bit();
        }
        // exponent strategies
        chexpstr[CPL] = cplinu ? bits(2) : 0;
        for (int ch = 0; ch < nfchans; ch++) chexpstr[ch] = bits(2);
        chexpstr[LFE] = lfeon == 1 ? bits(1) : 0;
        if (blk == 0) {                                            // block 0 shall carry new exponents
            for (int ch = 0; ch < nfchans; ch++) if (chexpstr[ch] == 0) throw new IllegalStateException("reuse in block 0");
        }
        for (int ch = 0; ch < nfchans; ch++) {
            if (chexpstr[ch] != 0) {
                if (chincpl[ch]) endMant[ch] = cplstrtmant;
                else {
                    int bw = bits(6);
                    if (bw > 60) throw new IllegalStateException("chbwcod");
                    endMant[ch] = 37 + 3 * (bw + 12);
                }
            }
        }
        readExponents();
        readBitAllocParams(blk);
        // skip field
        if (bit()) skip(bits(9) * 8);
        allocateAll();
        readMantissas(blk);
    }

    private void readDynrng(int blk) {
        if (bit()) dyn0 = dynGain(bits(8)); else if (blk == 0) dyn0 = 1;
        if (acmod == 0) { if (bit()) dyn1 = dynGain(bits(8)); else if (blk == 0) dyn1 = 1; }
    }

    // dynrng: X (3-bit signed, steps of 6.02 dB, gain 2^(X+1)) and Y (0.1Y in binary, 1/2 to 63/64)
    private float dynGain(int v) {
        if (!drc) return 1;
        int x = (v >> 5) - ((v & 0x80) != 0 ? 8 : 0);
        return (float) Math.pow(2, x + 1) * ((32 + (v & 31)) / 64f);
    }

    private void setCplRange() {
        cplstrtmant = 37 + 12 * cplbegf;
        cplendmant = 37 + 12 * (cplendf + 3);
        if (cplendmant > 253 || cplstrtmant >= cplendmant) throw new IllegalStateException("coupling range");
    }

    // Coupling coordinates (clause 6.4.3): per band, then copied to the band's sub-bands
    private void readCplCoords(boolean eac) {
        int nsub = 3 + cplendf - cplbegf;
        for (int ch = 0; ch < nfchans; ch++) {
            cplcoe[ch] = false;
            if (!chincpl[ch]) { if (eac) firstcplcos[ch] = true; continue; }
            boolean coe;
            if (eac && firstcplcos[ch]) { coe = true; firstcplcos[ch] = false; } else coe = bit();
            cplcoe[ch] = coe;
            if (!coe) continue;
            int mstr = bits(2) * 3;
            float v = 0;
            for (int s = 0; s < nsub; s++) {
                int sb = cplbegf + s;
                if (s == 0 || cplbndstrc[sb] == 0) {
                    int e = bits(4), m = bits(4);
                    v = (e == 15 ? m / 16f : (m + 16) / 32f) * POW2N[e + mstr];
                }
                cplco[ch][sb] = v;
            }
        }
        if (acmod == 2 && phsflginu && (cplcoe[0] || cplcoe[1])) {
            boolean f = false;
            for (int s = 0; s < nsub; s++) {
                int sb = cplbegf + s;
                if (s == 0 || cplbndstrc[sb] == 0) f = bit();
                phsflg[sb] = f;
            }
        }
    }

    private void readExponents() {
        if (cplinu && chexpstr[CPL] != 0) {
            int grp = 1 << (chexpstr[CPL] - 1);
            int ngrps = (cplendmant - cplstrtmant) / (3 * grp);
            decodeExps(exps[CPL], bits(4) << 1, ngrps, grp, cplstrtmant, false);
        }
        for (int ch = 0; ch < nfchans; ch++) {
            if (chexpstr[ch] == 0) continue;
            int grp = 1 << (chexpstr[ch] - 1);
            int ngrps = (endMant[ch] - 1 + 3 * (grp - 1)) / (3 * grp);
            decodeExps(exps[ch], bits(4), ngrps, grp, 0, true);
            bits(2);                                               // gainrng
        }
        if (lfeon == 1 && chexpstr[LFE] != 0) {
            decodeExps(exps[LFE], bits(4), 2, 1, 0, true);
            endMant[LFE] = 7;
        }
    }

    // Clause 6.1.3: grouped differential exponents. abs = the first bin's exponent (fbw, LFE) or a reference (coupling).
    private void decodeExps(int[] e, int abs, int ngrps, int grpsize, int start, boolean absIsBin) {
        int prev = abs, o = start;
        if (absIsBin) e[o++] = abs;
        for (int g = 0; g < ngrps; g++) {
            int v = bits(7);
            if (v > 124) throw new IllegalStateException("exponent group");
            int m1 = v / 25, m2 = (v % 25) / 5, m3 = v % 5;
            prev += m1 - 2; o = putExp(e, o, prev, grpsize);
            prev += m2 - 2; o = putExp(e, o, prev, grpsize);
            prev += m3 - 2; o = putExp(e, o, prev, grpsize);
        }
    }
    private static int putExp(int[] e, int o, int v, int n) {
        if (v < 0 || v > 24) throw new IllegalStateException("exponent range");
        for (int i = 0; i < n && o < e.length; i++) e[o++] = v;
        return o;
    }

    private void readBitAllocParams(int blk) {
        if (bit()) { sdcycod = bits(2); fdcycod = bits(2); sgaincod = bits(2); dbpbcod = bits(2); floorcod = bits(3); }
        if (bit()) {
            csnroffst = bits(6);
            if (cplinu) { fsnroffst[CPL] = bits(4); fgaincod[CPL] = bits(3); }
            for (int ch = 0; ch < nfchans; ch++) { fsnroffst[ch] = bits(4); fgaincod[ch] = bits(3); }
            if (lfeon == 1) { fsnroffst[LFE] = bits(4); fgaincod[LFE] = bits(3); }
        }
        if (cplinu && bit()) { cplfleak = bits(3); cplsleak = bits(3); }
        readDelta();
    }

    private void readDelta() {
        if (!bit()) return;                                        // the previous delta allocation (none in block 0)
        if (cplinu) deltbae[CPL] = bits(2);
        for (int ch = 0; ch < nfchans; ch++) deltbae[ch] = bits(2);
        if (cplinu && deltbae[CPL] == 1) readDeltaSegs(CPL);
        for (int ch = 0; ch < nfchans; ch++) if (deltbae[ch] == 1) readDeltaSegs(ch);
        for (int ch = 0; ch < 7; ch++) if (deltbae[ch] == 3) throw new IllegalStateException("reserved delta");
    }
    private void readDeltaSegs(int ch) {
        deltnseg[ch] = bits(3);
        for (int s = 0; s <= deltnseg[ch]; s++) { deltoffst[ch][s] = bits(5); deltlen[ch][s] = bits(4); deltba[ch][s] = bits(3); }
    }

    // ---------------------------------------------------------------- bit allocation (clause 6.2)

    private void allocateAll() {
        boolean zero = csnroffst == 0;
        if (zero) {
            for (int ch = 0; ch < nfchans; ch++) if (fsnroffst[ch] != 0) zero = false;
            if (cplinu && fsnroffst[CPL] != 0) zero = false;
            if (lfeon == 1 && fsnroffst[LFE] != 0) zero = false;
        }
        for (int ch = 0; ch < nfchans; ch++) {
            if (ahtinu[ch] == -1) continue;                        // AHT: allocated once, in the block that read it
            allocate(ch, 0, endMant[ch], ahtinu[ch] == 1, zero);
        }
        if (cplinu && ahtinu[CPL] != -1) allocate(CPL, cplstrtmant, cplendmant, ahtinu[CPL] == 1, zero);
        if (lfeon == 1 && ahtinu[LFE] != -1) allocate(LFE, 0, 7, ahtinu[LFE] == 1, zero);
    }

    private void allocate(int ch, int start, int end, boolean he, boolean zero) {
        byte[] bp = bap[ch];
        if (zero || end <= start) { Arrays.fill(bp, start, Math.max(start, end), (byte) 0); return; }
        int[] e = exps[ch];
        int sdecay = SLOWDEC[sdcycod], fdecay = FASTDEC[fdcycod], sgain = SLOWGAIN[sgaincod], dbknee = DBPBTAB[dbpbcod], floor = FLOORTAB[floorcod];
        int fgain = FASTGAIN[fgaincod[ch]];
        int snroffset = (((csnroffst - 15) << 4) + fsnroffst[ch]) << 2;
        for (int b = start; b < end; b++) psd[b] = 3072 - (e[b] << 7);
        Arrays.fill(bndpsd, 0);
        // psd integration (log-addition within each band)
        int j = start, k = MASKTAB[start], lastbin;
        do {
            lastbin = Math.min(BNDTAB[k] + BNDSZ[k], end);
            int v = psd[j++];
            for (int i = j; i < lastbin; i++) v = logadd(v, psd[j++]);
            bndpsd[k++] = v;
        } while (end > lastbin);
        // excitation function
        int bndstrt = MASKTAB[start], bndend = MASKTAB[end - 1] + 1;
        int lowcomp = 0, fastleak = 0, slowleak = 0, begin;
        if (bndstrt == 0) {
            lowcomp = lowcomp(lowcomp, bndpsd[0], bndpsd[1], 0);
            excite[0] = bndpsd[0] - fgain - lowcomp;
            lowcomp = lowcomp(lowcomp, bndpsd[1], bndpsd[2], 1);
            excite[1] = bndpsd[1] - fgain - lowcomp;
            begin = 7;
            for (int bin = 2; bin < 7; bin++) {
                boolean notLfeLast = bndend != 7 || bin != 6;
                if (notLfeLast) lowcomp = lowcomp(lowcomp, bndpsd[bin], bndpsd[bin + 1], bin);
                fastleak = bndpsd[bin] - fgain;
                slowleak = bndpsd[bin] - sgain;
                excite[bin] = fastleak - lowcomp;
                if (notLfeLast && bndpsd[bin] <= bndpsd[bin + 1]) { begin = bin + 1; break; }
            }
            int lim = Math.min(bndend, 22);
            for (int bin = begin; bin < lim; bin++) {
                if (bndend != 7 || bin != 6) lowcomp = lowcomp(lowcomp, bndpsd[bin], bndpsd[bin + 1], bin);
                fastleak -= fdecay;
                fastleak = Math.max(fastleak, bndpsd[bin] - fgain);
                slowleak -= sdecay;
                slowleak = Math.max(slowleak, bndpsd[bin] - sgain);
                excite[bin] = Math.max(fastleak - lowcomp, slowleak);
            }
            begin = 22;
        } else {                                                   // coupling channel
            begin = bndstrt;
            fastleak = (cplfleak << 8) + 768;
            slowleak = (cplsleak << 8) + 768;
        }
        for (int bin = begin; bin < bndend; bin++) {
            fastleak -= fdecay;
            fastleak = Math.max(fastleak, bndpsd[bin] - fgain);
            slowleak -= sdecay;
            slowleak = Math.max(slowleak, bndpsd[bin] - sgain);
            excite[bin] = Math.max(fastleak, slowleak);
        }
        // masking curve
        short[] hth = Ac3Tables.HTH[fscodHth];
        for (int bin = bndstrt; bin < bndend; bin++) {
            if (bndpsd[bin] < dbknee) excite[bin] += (dbknee - bndpsd[bin]) >> 2;
            mask[bin] = Math.max(excite[bin], hth[bin]);
        }
        // delta bit allocation
        if (ch != LFE && (deltbae[ch] == 0 || deltbae[ch] == 1)) {
            int band = 0;
            for (int s = 0; s <= deltnseg[ch]; s++) {
                band += deltoffst[ch][s];
                int d = deltba[ch][s] >= 4 ? (deltba[ch][s] - 3) << 7 : (deltba[ch][s] - 4) << 7;
                for (int n = 0; n < deltlen[ch][s] && band < 50; n++) mask[band++] += d;
            }
        }
        // bit allocation pointers
        byte[] tab = he ? HEBAPTAB : BAPTAB;
        int i = start;
        j = MASKTAB[start];
        do {
            lastbin = Math.min(BNDTAB[j] + BNDSZ[j], end);
            int m = mask[j] - snroffset - floor;
            if (m < 0) m = 0;
            m = (m & 0x1fe0) + floor;
            for (; i < lastbin; i++) {
                int a = (psd[i] - m) >> 5;
                bp[i] = tab[a < 0 ? 0 : a > 63 ? 63 : a];
            }
            j++;
        } while (end > lastbin);
    }

    private static int logadd(int a, int b) {
        int c = a - b;
        int addr = Math.min((c < 0 ? -c : c) >> 1, 255);
        return (c >= 0 ? a : b) + Ac3Tables.LATAB[addr];
    }

    private static int lowcomp(int a, int b0, int b1, int bin) {
        if (bin < 7) {
            if (b0 + 256 == b1) a = 384;
            else if (b0 > b1) a = Math.max(0, a - 64);
        } else if (bin < 20) {
            if (b0 + 256 == b1) a = 320;
            else if (b0 > b1) a = Math.max(0, a - 64);
        } else {
            a = Math.max(0, a - 128);
        }
        return a;
    }

    // ---------------------------------------------------------------- mantissas (clause 6.3)

    private void readMantissas(int blk) {
        g1n = g2n = g4n = 0;
        boolean gotCpl = false;
        for (int ch = 0; ch < nfchans; ch++) {
            if (ahtinu[ch] == 0) {
                readChannel(ch, 0, endMant[ch], dithflag[ch]);
            } else if (ahtinu[ch] == 1) {
                readAht(ch, 0, endMant[ch]);
                ahtinu[ch] = -1;
            }
            if (ahtinu[ch] == -1) ahtBlock(ch, 0, endMant[ch], blk, dithflag[ch]);
            if (cplinu && chincpl[ch] && !gotCpl) {
                if (ahtinu[CPL] == 0) readChannel(CPL, cplstrtmant, cplendmant, false);
                else if (ahtinu[CPL] == 1) { readAht(CPL, cplstrtmant, cplendmant); ahtinu[CPL] = -1; }
                if (ahtinu[CPL] == -1) ahtBlock(CPL, cplstrtmant, cplendmant, blk, false);
                gotCpl = true;
            }
        }
        if (lfeon == 1) {
            if (ahtinu[LFE] == 0) readChannel(LFE, 0, 7, false);
            else if (ahtinu[LFE] == 1) { readAht(LFE, 0, 7); ahtinu[LFE] = -1; }
            if (ahtinu[LFE] == -1) ahtBlock(LFE, 0, 7, blk, false);
        }
    }

    // Plain mantissas of one exponent set. The coupling channel keeps its bap 0 bins at 0: decoupling dithers them,
    // separately for each channel, as the standard asks.
    private void readChannel(int ch, int start, int end, boolean dither) {
        byte[] bp = bap[ch];
        int[] e = exps[ch];
        float[] c = coef[ch];
        for (int b = start; b < end; b++) {
            float m;
            switch (bp[b]) {
                case 0: m = dither ? rand() * 0.707f : 0f; break;
                case 1:
                    if (g1n == 0) { int v = bits(5); if (v > 26) v = 26; g1[0] = Q3[v / 9]; g1[1] = Q3[(v % 9) / 3]; g1[2] = Q3[v % 3]; g1n = 3; }
                    m = g1[3 - g1n--]; break;
                case 2:
                    if (g2n == 0) { int v = bits(7); if (v > 124) v = 124; g2[0] = Q5[v / 25]; g2[1] = Q5[(v % 25) / 5]; g2[2] = Q5[v % 5]; g2n = 3; }
                    m = g2[3 - g2n--]; break;
                case 3: { int v = bits(3); m = Q7[v > 6 ? 6 : v]; break; }
                case 4:
                    if (g4n == 0) { int v = bits(7); if (v > 120) v = 120; g4[0] = Q11[v / 11]; g4[1] = Q11[v % 11]; g4n = 2; }
                    m = g4[2 - g4n--]; break;
                case 5: { int v = bits(4); m = Q15[v > 14 ? 14 : v]; break; }
                default: {
                    int q = QBITS[bp[b]];
                    m = ((bits(q) << (32 - q)) >> (32 - q)) * POW2N[q - 1];
                }
            }
            c[b] = m * POW2N[e[b]];
        }
    }

    // a uniform value in [-1, 1) (dither; spectral extension's noise is scaled to unit variance from it)
    private float rand() {
        seed = seed * 1664525 + 1013904223;
        return (seed >> 8) * (1f / (1 << 23));
    }

    // ---------------------------------------------------------------- reconstruction of one block

    private void reconstruct(int blk) {
        // decoupling (clause 6.4), dither of the coupling channel's empty bins
        if (cplinu) {
            float[] cc = coef[CPL];
            byte[] cb = bap[CPL];
            int[] ce = exps[CPL];
            for (int ch = 0; ch < nfchans; ch++) {
                if (!chincpl[ch]) continue;
                float[] c = coef[ch];
                boolean dith = dithflag[ch];
                for (int sb = cplbegf; sb < cplendf + 3; sb++) {
                    float g = cplco[ch][sb] * 8f;
                    if (ch == 1 && acmod == 2 && phsflginu && phsflg[sb]) g = -g;
                    int b0 = 37 + 12 * sb;
                    for (int b = b0; b < b0 + 12; b++) {
                        float v = cc[b];
                        if (cb[b] == 0 && dith) v = rand() * 0.707f * POW2N[ce[b]];
                        c[b] = v * g;
                    }
                }
            }
        }
        // rematrixing (clause 6.5, E.2.3.2)
        if (acmod == 2) {
            int lim = Math.min(endOf(0), endOf(1));
            if (cplinu) lim = Math.min(lim, cplstrtmant);
            else if (spxinu) lim = Math.min(lim, 25 + 12 * spxBegin);
            float[] l = coef[0], r = coef[1];
            for (int i = 0; i < nrematbd; i++) {
                if (!rematflg[i]) continue;
                int lo = REMAT[i], hi = Math.min(i == 3 ? 253 : REMAT[i + 1], lim);
                for (int b = lo; b < hi; b++) { float a = l[b], d = r[b]; l[b] = a + d; r[b] = a - d; }
            }
        }
        // inverse transform of each channel
        for (int ch = 0; ch < nfchans; ch++) {
            float[] c = coef[ch];
            int top = endOf(ch);
            if (spxinu && chinspx[ch]) top = spectralExtension(ch);
            Arrays.fill(c, top, 256, 0f);
            float g = (acmod == 0 && ch == 1) ? dyn1 : dyn0;
            if (g != 1f) for (int b = 0; b < top; b++) c[b] *= g;
            imdct(c, blksw[ch], delay[ch], pcm[ch]);
        }
        if (lfeon == 1) {
            float[] c = coef[LFE];
            Arrays.fill(c, 7, 256, 0f);
            if (dyn0 != 1f) for (int b = 0; b < 7; b++) c[b] *= dyn0;
            imdct(c, false, delay[nfchans], pcm[nfchans]);
        }
        mixBlock(blk);
    }

    private static final int[] REMAT = {13, 25, 37, 61};

    private int endOf(int ch) { return chincpl[ch] && cplinu ? cplendmant : endMant[ch]; }

    // ---------------------------------------------------------------- spectral extension (E-AC-3, clause E.2.6)

    private int spectralExtension(int ch) {
        float[] tc = coef[ch];
        int copyStart = 25 + 12 * spxstrtf, copyEnd = 25 + 12 * spxBegin;
        int copy = copyStart, ins = copyEnd;
        for (int b = 0; b < nspxbnds; b++) {
            int size = spxbndsz[b];
            if (copy + size > copyEnd) { copy = copyStart; wrap[b] = true; } else wrap[b] = false;
            for (int i = 0; i < size; i++) {
                if (copy == copyEnd) copy = copyStart;
                tc[ins++] = tc[copy++];
            }
        }
        // banded RMS of the translated coefficients, before the notch
        float[] rms = pre[0];
        int m = copyEnd;
        for (int b = 0; b < nspxbnds; b++) {
            int size = spxbndsz[b];
            double acc = 0;
            for (int i = 0; i < size; i++, m++) acc += tc[m] * tc[m];
            rms[b] = (float) Math.sqrt(acc / size);
        }
        // notch at the start of the extension and at each wrap point
        if (chinspxatten[ch]) {
            float[] at = SPXATTEN[spxattencod[ch]];
            int f = copyEnd - 2;
            notch(tc, f, at);
            f += 5 + spxbndsz[0];
            for (int b = 1; b < nspxbnds; b++) {
                if (wrap[b]) { f -= 5; notch(tc, f, at); f += 5; }
                f += spxbndsz[b];
            }
        }
        // blend with noise of the band's energy, then scale by the coordinates
        m = copyEnd;
        for (int b = 0; b < nspxbnds; b++) {
            int size = spxbndsz[b];
            float nscale = rms[b] * nblend[ch][b] * 1.7320508f;    // uniform [-1,1) made unit variance
            float sscale = sblend[ch][b], co = spxco[ch][b] * 32f;
            for (int i = 0; i < size; i++, m++) tc[m] = (tc[m] * sscale + rand() * nscale) * co;
        }
        return m;
    }
    private static void notch(float[] tc, int f, float[] at) {
        if (f < 0 || f + 5 > 256) return;
        tc[f] *= at[0]; tc[f + 1] *= at[1]; tc[f + 2] *= at[2]; tc[f + 3] *= at[1]; tc[f + 4] *= at[0];
    }

    // ---------------------------------------------------------------- inverse transform (clause 6.9.4)

    private void imdct(float[] X, boolean shortBlocks, float[] dl, float[] out) {
        float[] x = xw;
        float[] w = WIN;
        if (!shortBlocks) {
            for (int k = 0; k < 128; k++) {
                float a = X[255 - 2 * k], b = X[2 * k];
                fr[k] = a * XCOS1[k] - b * XSIN1[k];
                fi[k] = b * XCOS1[k] + a * XSIN1[k];
            }
            ifft(fr, fi, 128, REV128);
            for (int n = 0; n < 128; n++) {
                float zr = fr[n], zi = fi[n];
                fr[n] = zr * XCOS1[n] - zi * XSIN1[n];
                fi[n] = zi * XCOS1[n] + zr * XSIN1[n];
            }
            for (int n = 0; n < 64; n++) {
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
            float[] r1 = fr, i1 = fi, r2 = fr2, i2 = fi2;
            for (int k = 0; k < 64; k++) {
                float a1 = X[2 * (127 - 2 * k)], b1 = X[2 * (2 * k)];
                float a2 = X[2 * (127 - 2 * k) + 1], b2 = X[2 * (2 * k) + 1];
                r1[k] = a1 * XCOS2[k] - b1 * XSIN2[k];
                i1[k] = b1 * XCOS2[k] + a1 * XSIN2[k];
                r2[k] = a2 * XCOS2[k] - b2 * XSIN2[k];
                i2[k] = b2 * XCOS2[k] + a2 * XSIN2[k];
            }
            ifft(r1, i1, 64, REV64);
            ifft(r2, i2, 64, REV64);
            for (int n = 0; n < 64; n++) {
                float zr = r1[n], zi = i1[n];
                r1[n] = zr * XCOS2[n] - zi * XSIN2[n];
                i1[n] = zi * XCOS2[n] + zr * XSIN2[n];
                zr = r2[n]; zi = i2[n];
                r2[n] = zr * XCOS2[n] - zi * XSIN2[n];
                i2[n] = zi * XCOS2[n] + zr * XSIN2[n];
            }
            for (int n = 0; n < 64; n++) {
                x[2 * n] = -i1[n] * w[2 * n];
                x[2 * n + 1] = r1[63 - n] * w[2 * n + 1];
                x[128 + 2 * n] = -r1[n] * w[128 + 2 * n];
                x[128 + 2 * n + 1] = i1[63 - n] * w[128 + 2 * n + 1];
                x[256 + 2 * n] = -r2[n] * w[255 - 2 * n];
                x[256 + 2 * n + 1] = i2[63 - n] * w[254 - 2 * n];
                x[384 + 2 * n] = i2[n] * w[127 - 2 * n];
                x[384 + 2 * n + 1] = -r2[63 - n] * w[126 - 2 * n];
            }
        }
        for (int n = 0; n < 256; n++) {
            out[n] = 2f * (x[n] + dl[n]);
            dl[n] = x[256 + n];
        }
    }

    // In-place complex IFFT of 128 or 64 points (no scaling), radix 2
    private static void ifft(float[] re, float[] im, int m, int[] rev) {
        for (int i = 0; i < m; i++) {
            int j = rev[i];
            if (j > i) { float t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
        }
        for (int size = 2; size <= m; size <<= 1) {
            int half = size >> 1, step = 128 / size;
            for (int i = 0; i < m; i += size) {
                for (int k = 0; k < half; k++) {
                    float wr = FCOS[k * step], wi = FSIN[k * step];
                    int a = i + k, b = a + half;
                    float tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
                    re[b] = re[a] - tr; im[b] = im[a] - ti;
                    re[a] += tr; im[a] += ti;
                }
            }
        }
    }

    // ---------------------------------------------------------------- output: 5.1 layout or Lo/Ro downmix (clause 6.8)

    private static final int L = 0, R = 1, C = 2, LF = 3, LS = 4, RS = 5, S = 6;
    // the role of each coded channel, by acmod (dual mono plays as left and right)
    private static final int[][] ROLES = {{L, R}, {C}, {L, R}, {L, C, R}, {L, R, S}, {L, C, R, S}, {L, R, LS, RS}, {L, C, R, LS, RS}};
    private int outBlocks;
    private final short[] outBuf = new short[MAX_SAMPLES * 6];

    private void buildMix() {
        for (float[] row : mix) Arrays.fill(row, 0);
        int[] roles = ROLES[acmod];
        int n = roles.length;
        if (outChannels == 6) {                                    // FL FR FC LFE BL BR
            for (int i = 0; i < n; i++) {
                switch (roles[i]) {
                    case L: mix[0][i] = 1; break;
                    case R: mix[1][i] = 1; break;
                    case C: mix[2][i] = 1; break;
                    case LS: mix[4][i] = 1; break;
                    case RS: mix[5][i] = 1; break;
                    case S: mix[4][i] = 0.7071f; mix[5][i] = 0.7071f; break;
                }
            }
            if (lfeon == 1) mix[3][n] = 1;
        } else {
            float total = 0;
            boolean hasC = false, hasS = false, hasLs = false;
            for (int i = 0; i < n; i++) {
                switch (roles[i]) {
                    case L: mix[0][i] = 1; break;
                    case R: mix[1][i] = 1; break;
                    case C: if (acmod == 1) { mix[0][i] = 0.7071f; mix[1][i] = 0.7071f; } else { mix[0][i] = clev; mix[1][i] = clev; hasC = true; } break;
                    case LS: mix[0][i] = slev; hasLs = true; break;
                    case RS: mix[1][i] = slev; break;
                    case S: mix[0][i] = 0.7071f * slev; mix[1][i] = 0.7071f * slev; hasS = true; break;   // "-3 dB" each side
                }
            }
            // no output louder than full scale: all the coefficients brought down together (clause 6.8.1)
            total = 1 + (hasC ? clev : 0) + (hasLs ? slev : 0) + (hasS ? 0.7071f * slev : 0);
            if (acmod == 1) total = 0.7071f;
            if (total > 1) for (float[] row : mix) for (int i = 0; i < 6; i++) row[i] /= total;
        }
    }

    private void mixBlock(int blk) {
        int nOut = outChannels, nIn = nfchans + lfeon;
        int o = blk * 256 * nOut;
        short[] ob = outBuf;
        for (int oc = 0; oc < nOut; oc++) {
            float[] row = mix[oc];
            for (int n = 0; n < 256; n++) {
                float v = 0;
                for (int i = 0; i < nIn; i++) if (row[i] != 0) v += row[i] * pcm[i][n];
                int s = Math.round(v * 32768f);
                ob[o + n * nOut + oc] = (short) (s > 32767 ? 32767 : s < -32768 ? -32768 : s);
            }
        }
        outBlocks = blk + 1;
    }

    private int writeOutput(short[] out) {
        int n = outBlocks * 256 * outChannels;
        System.arraycopy(outBuf, 0, out, 0, n);
        return n;
    }

    // ---------------------------------------------------------------- E-AC-3 (Annex E)

    private void decodeEac3() {
        pos = 16;
        strmtyp = bits(2);
        bits(3);                                                   // substreamid (0 here)
        int frmsiz = bits(11);
        int fscod = bits(2), numblkscod;
        if (fscod == 3) {                                          // half sample rates: fscod2, 6 blocks
            int fscod2 = bits(2);
            if (fscod2 == 3) throw new IllegalStateException("fscod2");
            sampleRate = RATES[fscod2] / 2;
            fscodHth = fscod2;
            numblkscod = 3;
        } else {
            sampleRate = RATES[fscod];
            fscodHth = fscod;
            numblkscod = bits(2);
        }
        numblks = NUMBLKS[numblkscod];
        acmod = bits(3);
        lfeon = bits(1);
        bits(5);                                                   // bsid
        bits(5);                                                   // dialnorm
        if (bit()) bits(8);                                        // compr
        if (acmod == 0) { bits(5); if (bit()) bits(8); }
        if (strmtyp == 1 && bit()) bits(16);                       // chanmap
        clev = CMIXLEV[1]; slev = SURMIXLEV[1];                    // no levels sent: the AC-3 middle ones (-4.5 and -6 dB)
        if (bit()) {                                               // mixing metadata
            if (acmod > 2) bits(2);                                // dmixmod
            if ((acmod & 1) != 0 && acmod > 2) { bits(3); clev = LOROC[bits(3)]; }
            if ((acmod & 4) != 0) { bits(3); slev = LOROS[bits(3)]; }
            if (lfeon == 1 && bit()) bits(5);
            if (strmtyp == 0) {
                if (bit()) bits(6);                                // pgmscl
                if (acmod == 0 && bit()) bits(6);
                if (bit()) bits(6);                                // extpgmscl
                int mixdef = bits(2);
                if (mixdef == 1) bits(5);
                else if (mixdef == 2) bits(12);
                else if (mixdef == 3) skip((bits(5) + 2) * 8);     // mixdeflen: the whole field, fill included
                if (acmod < 2) {
                    if (bit()) bits(14);                           // panmean, paninfo
                    if (acmod == 0 && bit()) bits(14);
                }
                if (bit()) {                                       // frmmixcfginfoe
                    if (numblkscod == 0) bits(5);
                    else for (int b = 0; b < numblks; b++) if (bit()) bits(5);
                }
            }
        }
        if (bit()) {                                               // informational metadata
            bits(5);                                               // bsmod, copyrightb, origbs
            if (acmod == 2) bits(4);
            if (acmod >= 6) bits(2);
            if (bit()) bits(8);
            if (acmod == 0 && bit()) bits(8);
            if (fscod < 3) bits(1);
        }
        if (strmtyp == 0 && numblkscod != 3) bits(1);              // convsync
        if (strmtyp == 2) { boolean blkid = numblkscod == 3 || bit(); if (blkid) bits(6); }
        if (bit()) skip((bits(6) + 1) * 8);                        // addbsi
        nfchans = NFCHANS[acmod];
        startFrame();

        // audfrm
        boolean expstre = true;
        ahte = false;
        if (numblkscod == 3) { expstre = bit(); ahte = bit(); }
        snroffststr = bits(2);
        boolean transproce = bit();
        blkswe = bit(); dithflage = bit(); bamode = bit(); frmfgaincode = bit(); dbaflde = bit(); skipflde = bit();
        boolean spxattene = bit();
        int ncplblks = 0;
        if (acmod > 1) {
            cplstreBlk[0] = true;
            cplinuBlk[0] = bit();
            for (int b = 1; b < numblks; b++) {
                cplstreBlk[b] = bit();
                cplinuBlk[b] = cplstreBlk[b] ? bit() : cplinuBlk[b - 1];
            }
        } else {
            for (int b = 0; b < numblks; b++) { cplstreBlk[b] = false; cplinuBlk[b] = false; }
        }
        for (int b = 0; b < numblks; b++) if (cplinuBlk[b]) ncplblks++;
        if (expstre) {
            for (int b = 0; b < numblks; b++) {
                expstrBlk[b][CPL] = cplinuBlk[b] ? bits(2) : 0;
                for (int ch = 0; ch < nfchans; ch++) expstrBlk[b][ch] = bits(2);
            }
        } else {
            int fc = acmod > 1 && ncplblks > 0 ? bits(5) : 0;
            for (int b = 0; b < 6; b++) expstrBlk[b][CPL] = cplinuBlk[b] ? FRMEXPSTR[fc][b] : 0;
            for (int ch = 0; ch < nfchans; ch++) {
                int f = bits(5);
                for (int b = 0; b < 6; b++) expstrBlk[b][ch] = FRMEXPSTR[f][b];
            }
        }
        for (int b = 0; b < numblks; b++) expstrBlk[b][LFE] = lfeon == 1 ? bits(1) : 0;
        if (strmtyp == 0) {
            boolean conv = numblkscod != 3 ? bit() : true;
            if (conv) for (int ch = 0; ch < nfchans; ch++) bits(5);
        }
        Arrays.fill(ahtinu, 0);
        if (ahte) {
            int ncplregs = 0;
            for (int b = 0; b < 6; b++) if (cplstreBlk[b] || expstrBlk[b][CPL] != 0) ncplregs++;
            ahtinu[CPL] = ncplblks == 6 && ncplregs == 1 && bit() ? 1 : 0;
            for (int ch = 0; ch < nfchans; ch++) {
                int regs = 0;
                for (int b = 0; b < 6; b++) if (expstrBlk[b][ch] != 0) regs++;
                ahtinu[ch] = regs == 1 && bit() ? 1 : 0;
            }
            if (lfeon == 1) {
                int regs = 0;
                for (int b = 0; b < 6; b++) if (expstrBlk[b][LFE] != 0) regs++;
                ahtinu[LFE] = regs == 1 && bit() ? 1 : 0;
            }
        }
        if (snroffststr == 0) { frmcsnroffst = bits(6); frmfsnroffst = bits(4); }
        if (transproce) for (int ch = 0; ch < nfchans; ch++) if (bit()) bits(18);   // transient pre-noise: not applied
        for (int ch = 0; ch < nfchans; ch++) chinspxatten[ch] = false;
        if (spxattene) for (int ch = 0; ch < nfchans; ch++) if (chinspxatten[ch] = bit()) spxattencod[ch] = bits(5);
        boolean blkstrtinfoe = numblkscod != 0 && bit();
        if (blkstrtinfoe) {
            int words = frmsiz + 1;
            skip((numblks - 1) * (4 + (32 - Integer.numberOfLeadingZeros(words - 1))));
        }
        for (int ch = 0; ch < 5; ch++) { firstspxcos[ch] = true; firstcplcos[ch] = true; }
        firstcplleak = true;
        // band structures start from the defaults at each frame (E.1.3.3.7, E.2.6.2)
        System.arraycopy(DEF_SPXBNDSTRC, 0, spxbndstrc, 0, 17);
        System.arraycopy(DEF_CPLBNDSTRC, 0, cplbndstrc, 0, 18);
        for (int ch = 0; ch < 7; ch++) { deltbae[ch] = 2; deltnseg[ch] = 0; }
        if (acmod <= 1) { cplinu = false; Arrays.fill(chincpl, false); }

        for (int blk = 0; blk < numblks; blk++) {
            eac3Block(blk);
            check();
            reconstruct(blk);
        }
    }

    private void eac3Block(int blk) {
        for (int ch = 0; ch < nfchans; ch++) blksw[ch] = blkswe && bit();
        for (int ch = 0; ch < nfchans; ch++) dithflag[ch] = !dithflage || bit();
        readDynrng(blk);
        // spectral extension strategy
        if (blk == 0 || bit()) {
            spxinu = bit();
            if (spxinu) {
                if (acmod == 1) chinspx[0] = true;
                else for (int ch = 0; ch < nfchans; ch++) chinspx[ch] = bit();
                spxstrtf = bits(2);
                int begf = bits(3), endf = bits(3);
                spxBegin = begf < 6 ? begf + 2 : begf * 2 - 3;
                spxEnd = endf < 3 ? endf + 5 : endf * 2 + 3;
                spxbegfCode = begf;
                if (spxBegin >= spxEnd || spxstrtf >= spxBegin) throw new IllegalStateException("spx range");
                if (bit()) for (int b = spxBegin + 1; b < spxEnd; b++) spxbndstrc[b] = bits(1);
                nspxbnds = 1;
                spxbndsz[0] = 12;
                for (int b = spxBegin + 1; b < spxEnd; b++) {
                    if (spxbndstrc[b] == 0) spxbndsz[nspxbnds++] = 12; else spxbndsz[nspxbnds - 1] += 12;
                }
            } else {
                for (int ch = 0; ch < nfchans; ch++) { chinspx[ch] = false; firstspxcos[ch] = true; }
            }
        }
        // spectral extension coordinates
        if (spxinu) {
            for (int ch = 0; ch < nfchans; ch++) {
                if (!chinspx[ch]) { firstspxcos[ch] = true; continue; }
                boolean coe;
                if (firstspxcos[ch]) { coe = true; firstspxcos[ch] = false; } else coe = bit();
                if (!coe) continue;
                float noffset = bits(5) / 32f;
                int mstr = bits(2) * 3;
                int spxmant = 25 + 12 * spxBegin;
                float top = 25 + 12 * spxEnd;
                for (int b = 0; b < nspxbnds; b++) {
                    int e = bits(4), m = bits(2);
                    spxco[ch][b] = (e == 15 ? m / 4f : (m + 4) / 8f) * POW2N[e + mstr];
                    int size = spxbndsz[b];
                    float nratio = (spxmant + 0.5f * size) / top - noffset;
                    if (nratio < 0) nratio = 0; else if (nratio > 1) nratio = 1;
                    nblend[ch][b] = (float) Math.sqrt(nratio);
                    sblend[ch][b] = (float) Math.sqrt(1 - nratio);
                    spxmant += size;
                }
            }
        }
        // coupling strategy
        cplinu = cplinuBlk[blk];
        if (cplstreBlk[blk]) {
            if (cplinu) {
                ecplinu = bit();
                if (ecplinu) throw new UnsupportedOperationException("enhanced coupling");
                if (acmod == 2) { chincpl[0] = true; chincpl[1] = true; }
                else for (int ch = 0; ch < nfchans; ch++) chincpl[ch] = bit();
                phsflginu = acmod == 2 && bit();
                cplbegf = bits(4);
                if (!spxinu) cplendf = bits(4);
                else cplendf = spxbegfCode < 6 ? spxbegfCode - 2 : spxbegfCode * 2 - 7;
                int nsub = 3 + cplendf - cplbegf;
                if (nsub < 1) throw new IllegalStateException("coupling bands");
                if (bit()) for (int b = 1; b < nsub; b++) cplbndstrc[cplbegf + b] = bits(1);
                setCplRange();
                Arrays.fill(phsflg, false);
            } else {
                for (int ch = 0; ch < nfchans; ch++) { chincpl[ch] = false; firstcplcos[ch] = true; }
                firstcplleak = true;
                phsflginu = false;
                ecplinu = false;
            }
        }
        if (cplinu) readCplCoords(true);
        // rematrixing
        if (acmod == 2) {
            if (cplinu) nrematbd = cplbegf == 0 ? 2 : cplbegf < 3 ? 3 : 4;
            else if (spxinu) nrematbd = spxbegfCode < 2 ? 3 : 4;
            else nrematbd = 4;
            if (blk == 0 || bit()) for (int i = 0; i < nrematbd; i++) rematflg[i] = bit();
        }
        // channel bandwidths and exponents
        for (int ch = 0; ch < 7; ch++) chexpstr[ch] = expstrBlk[blk][ch];
        if (!cplinu) chexpstr[CPL] = 0;
        for (int ch = 0; ch < nfchans; ch++) {
            if (chexpstr[ch] == 0) continue;
            if (chincpl[ch] && cplinu) endMant[ch] = cplstrtmant;
            else if (spxinu && chinspx[ch]) endMant[ch] = 25 + 12 * spxBegin;
            else {
                int bw = bits(6);
                if (bw > 60) throw new IllegalStateException("chbwcod");
                endMant[ch] = 37 + 3 * (bw + 12);
            }
        }
        readExponents();
        // bit allocation parameters
        if (bamode) {
            if (bit()) { sdcycod = bits(2); fdcycod = bits(2); sgaincod = bits(2); dbpbcod = bits(2); floorcod = bits(3); }
        } else {
            sdcycod = 2; fdcycod = 1; sgaincod = 1; dbpbcod = 2; floorcod = 7;
        }
        if (snroffststr == 0) {
            csnroffst = frmcsnroffst;
            for (int ch = 0; ch < 7; ch++) fsnroffst[ch] = frmfsnroffst;
        } else if (blk == 0 || bit()) {
            csnroffst = bits(6);
            if (snroffststr == 1) {
                int f = bits(4);
                for (int ch = 0; ch < 7; ch++) fsnroffst[ch] = f;
            } else {
                if (cplinu) fsnroffst[CPL] = bits(4);
                for (int ch = 0; ch < nfchans; ch++) fsnroffst[ch] = bits(4);
                if (lfeon == 1) fsnroffst[LFE] = bits(4);
            }
        }
        if (frmfgaincode && bit()) {
            if (cplinu) fgaincod[CPL] = bits(3);
            for (int ch = 0; ch < nfchans; ch++) fgaincod[ch] = bits(3);
            if (lfeon == 1) fgaincod[LFE] = bits(3);
        } else {
            for (int ch = 0; ch < 7; ch++) fgaincod[ch] = 4;
        }
        if (strmtyp == 0 && bit()) bits(10);                       // convsnroffst
        if (cplinu) {
            boolean leak;
            if (firstcplleak) { leak = true; firstcplleak = false; } else leak = bit();
            if (leak) { cplfleak = bits(3); cplsleak = bits(3); }
        }
        if (dbaflde) readDelta();
        if (skipflde && bit()) skip(bits(9) * 8);
        allocateAll();
        readMantissas(blk);
    }
    private int spxbegfCode;

    // ---------------------------------------------------------------- Adaptive Hybrid Transform (clause E.2.4)

    // The 6 blocks' mantissas of one channel, read at once, then the inverse DCT across the blocks of each bin
    private void readAht(int ch, int start, int end) {
        byte[] hb = bap[ch];
        int gaqmod = bits(2);
        int endbap = gaqmod < 2 ? 12 : 17, active = 0;
        for (int b = start; b < end; b++) {
            int h = hb[b];
            gaqbin[b] = h > 7 && h < endbap ? 1 : h >= endbap ? -1 : 0;
            if (gaqbin[b] == 1) active++;
        }
        Arrays.fill(gaqgain, 0, active + 3, 1);
        if (gaqmod == 1 || gaqmod == 2) {
            for (int n = 0; n < active; n++) gaqgain[n] = bit() ? (gaqmod == 1 ? 2 : 4) : 1;
        } else if (gaqmod == 3) {
            int sections = (active + 2) / 3;
            for (int n = 0; n < sections; n++) {
                int v = bits(5);
                if (v > 26) v = 26;
                gaqgain[3 * n] = 1 << (v / 9);
                gaqgain[3 * n + 1] = 1 << ((v % 9) / 3);
                gaqgain[3 * n + 2] = 1 << (v % 3);
            }
        }
        int gi = 0;
        for (int b = start; b < end; b++) {
            int h = hb[b];
            if (gaqbin[b] != 0) {
                int m = HEBITS[h];
                int g = gaqbin[b] == 1 ? gaqgain[gi++] : 1;
                for (int n = 0; n < 6; n++) pre[n][b] = gaqMantissa(h, m, g);
            } else if (h > 0) {
                short[] vq = Ac3Tables.VQ[h];
                int idx = bits(HEBITS[h]) * 6;
                for (int n = 0; n < 6; n++) pre[n][b] = vq[idx + n] * (1f / 32768f);
            } else {
                for (int n = 0; n < 6; n++) pre[n][b] = 0;
            }
        }
        // C(k,m) = sqrt(2) * sum_j R_j X(k,j) cos(j (2m+1) pi / 12), R_0 = 1/sqrt(2)
        float[][] out = aht[ch];
        for (int b = start; b < end; b++) {
            for (int m = 0; m < 6; m++) {
                double v = pre[0][b] * 0.70710678;
                for (int j = 1; j < 6; j++) v += pre[j][b] * AHTCOS[j][m];
                out[m][b] = (float) (v * 1.41421356);
            }
        }
    }
    private static final double[][] AHTCOS = new double[6][6];
    static {
        for (int j = 0; j < 6; j++) for (int m = 0; m < 6; m++) AHTCOS[j][m] = Math.cos(j * (2 * m + 1) * Math.PI / 12);
    }

    private float gaqMantissa(int h, int m, int g) {
        if (g == 1) {
            float x = ((bits(m) << (32 - m)) >> (32 - m)) * POW2N[m - 1];
            return x + frac16(GAQ_A1[h - 8]) * x;
        }
        int ls = m - (g == 2 ? 1 : 2);
        int c = (bits(ls) << (32 - ls)) >> (32 - ls);
        if (c != -(1 << (ls - 1))) return c * POW2N[ls - 1] / g;   // a small mantissa
        int ll = g == 2 ? m - 1 : m;                               // the tag: a large mantissa follows
        float x = ((bits(ll) << (32 - ll)) >> (32 - ll)) * POW2N[ll - 1];
        int i = h - 8;
        if (i > 8) return x;
        float a = frac16(g == 2 ? GAQ_A2[i] : GAQ_A4[i]);
        float bpos = g == 2 ? 0.5f : 0.25f, bneg = frac16(g == 2 ? GAQ_B2[i] : GAQ_B4[i]);
        return x + a * x + (x >= 0 ? bpos : bneg);
    }
    private static float frac16(int v) { return (short) v / 32768f; }

    // In each block, an AHT channel takes its block's values from what readAht kept; no bits (hebap 0) is dithered
    // like bap 0 in AC-3 (the coupling channel's in decoupling, per channel)
    private void ahtBlock(int ch, int start, int end, int blk, boolean dither) {
        float[] src = aht[ch][blk], c = coef[ch];
        int[] e = exps[ch];
        byte[] hb = bap[ch];
        for (int b = start; b < end; b++) c[b] = (dither && hb[b] == 0 ? rand() * 0.707f : src[b]) * POW2N[e[b]];
    }
}

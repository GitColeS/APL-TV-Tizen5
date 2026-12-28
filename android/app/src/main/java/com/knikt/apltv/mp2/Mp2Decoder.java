package com.knikt.apltv.mp2;

/**
 * MPEG audio Layer II (MP2) decoder, written from ISO/IEC 11172-3 (MPEG-1: 32, 44.1, 48 kHz)
 * and ISO/IEC 13818-3 (MPEG-2 low sample rates: 16, 22.05, 24 kHz). It exists because some
 * Android devices (Fire TV Stick 4K Plus) have no MP2 decoder, and live TV channels often use MP2.
 *
 * One frame in, 1152 samples per channel out, as interleaved 16-bit PCM.
 * Supports mono, stereo, dual channel and joint (intensity) stereo, every bitrate except free
 * format, CRC (skipped, not checked) and padding. MPEG-2.5 is refused.
 *
 * Not thread-safe: use one instance per stream. No allocation after construction.
 */
public final class Mp2Decoder {

    /** Samples per channel in every Layer II frame, MPEG-1 and MPEG-2 alike. */
    public static final int SAMPLES_PER_FRAME = 1152;

    /** Largest frame in bytes (MPEG-1, 384 kb/s at 32 kHz, padded). */
    public static final int MAX_FRAME_BYTES = 1729;

    // Bitrates in kb/s by [lsf][bitrate_index]; index 0 is free format (refused), 15 is forbidden.
    private static final int[][] BITRATE = {
        {0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384},
        {0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160}
    };

    // Sample rates in Hz by [lsf][sampling_frequency index].
    private static final int[][] RATE = {{44100, 48000, 32000}, {22050, 24000, 16000}};

    // Quantization classes (11172-3 table B.4): number of steps of each class. Classes 0, 1 and 3
    // (3, 5 and 9 steps) pack three samples in one codeword; the others use one code per sample.
    private static final int[] STEPS = {
        3, 5, 7, 9, 15, 31, 63, 127, 255, 511, 1023, 2047, 4095, 8191, 16383, 32767, 65535
    };
    // Bits read per granule of 3 samples for each class.
    private static final int[] GRANULE_BITS = {
        5, 7, 9, 10, 12, 15, 18, 21, 24, 27, 30, 33, 36, 39, 42, 45, 48
    };
    // Bits per codeword for each class.
    private static final int[] CODE_BITS = {
        5, 7, 3, 10, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16
    };

    // Allocation rows: quantization class for allocation index 1, 2, 3... (index 0 = no sample).
    private static final byte[][] ROWS = {
        {0, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16}, // 0: MPEG-1 tables a/b, subbands 0-2
        {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 16},  // 1: MPEG-1 tables a/b, subbands 3-10
        {0, 1, 2, 3, 4, 5, 16},                              // 2: MPEG-1 tables a/b, subbands 11-22
        {0, 1, 16},                                          // 3: MPEG-1 tables a/b, subbands 23-29
        {0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15}, // 4: MPEG-1 tables c/d, subbands 0-1
        {0, 1, 3, 4, 5, 6, 7},                               // 5: tables c/d subbands 2-11, LSF 4-10
        {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14},  // 6: MPEG-2 LSF, subbands 0-3
        {0, 1, 3}                                            // 7: MPEG-2 LSF, subbands 11-29
    };
    // Width in bits of the allocation index for each row.
    private static final int[] ROW_NBAL = {4, 4, 3, 2, 4, 3, 4, 2};

    // Allocation tables: the row of each subband; the length is sblimit.
    // 0-3: 11172-3 tables B.2a-d, 4: 13818-3 table B.1 (low sample rates).
    private static final byte[][] TABLES = {
        rows(3, 0, 8, 1, 12, 2, 4, 3),  // a: 27 subbands
        rows(3, 0, 8, 1, 12, 2, 7, 3),  // b: 30 subbands
        rows(2, 4, 6, 5),               // c: 8 subbands
        rows(2, 4, 10, 5),              // d: 12 subbands
        rows(4, 6, 7, 5, 19, 7)         // LSF: 30 subbands
    };

    // Synthesis window D[0..256] of 11172-3 table B.3, in units of 1/65536. The other half
    // follows from its symmetry: D[512-i] = -D[i], except D[512-i] = D[i] when i is a multiple of 64.
    private static final int[] WINDOW_HALF = {
        0, -1, -1, -1, -1, -1, -1, -2, -2, -2, -2, -3, -3, -4, -4, -5,
        -5, -6, -7, -7, -8, -9, -10, -11, -13, -14, -16, -17, -19, -21, -24, -26,
        -29, -31, -35, -38, -41, -45, -49, -53, -58, -63, -68, -73, -79, -85, -91, -97,
        -104, -111, -117, -125, -132, -139, -147, -154, -161, -169, -176, -183, -190, -196, -202, -208,
        213, 218, 222, 225, 227, 228, 228, 227, 224, 221, 215, 208, 200, 189, 177, 163,
        146, 127, 106, 83, 57, 29, -2, -36, -72, -111, -153, -197, -244, -294, -347, -401,
        -459, -519, -581, -645, -711, -779, -848, -919, -991, -1064, -1137, -1210, -1283, -1356, -1428, -1498,
        -1567, -1634, -1698, -1759, -1817, -1870, -1919, -1962, -2001, -2032, -2057, -2075, -2085, -2087, -2080, -2063,
        2037, 2000, 1952, 1893, 1822, 1739, 1644, 1535, 1414, 1280, 1131, 970, 794, 605, 402, 185,
        -45, -288, -545, -814, -1095, -1388, -1692, -2006, -2330, -2663, -3004, -3351, -3705, -4063, -4425, -4788,
        -5153, -5517, -5879, -6237, -6589, -6935, -7271, -7597, -7910, -8209, -8491, -8755, -8998, -9219, -9416, -9585,
        -9727, -9838, -9916, -9959, -9966, -9935, -9863, -9750, -9592, -9389, -9139, -8840, -8492, -8092, -7640, -7134,
        6574, 5959, 5288, 4561, 3776, 2935, 2037, 1082, 70, -998, -2122, -3300, -4533, -5818, -7154, -8540,
        -9975, -11455, -12980, -14548, -16155, -17799, -19478, -21189, -22929, -24694, -26482, -28289, -30112, -31947, -33791, -35640,
        -37489, -39336, -41176, -43006, -44821, -46617, -48390, -50137, -51853, -53534, -55178, -56778, -58333, -59838, -61289, -62684,
        -64019, -65290, -66494, -67629, -68692, -69679, -70590, -71420, -72169, -72835, -73415, -73908, -74313, -74630, -74856, -74992,
        75038
    };

    // Window scaled to 16-bit PCM units (D * 32768), so the window sum is the output sample.
    private static final float[] WINDOW = new float[512];
    // Scalefactors (table B.1): 2^(1 - i/3); index 63 is not used by encoders, kept on the same curve.
    private static final float[] SCALE = new float[64];
    // Dequantization: sample = (code - QOFF) * QMUL * scalefactor, i.e. (2 code - (steps-1)) / steps.
    private static final float[] QMUL = new float[17];
    private static final int[] QOFF = new int[17];
    // Lee DCT-II factors 1 / (2 cos((2i+1) pi / 2n)) for n = 2, 4, 8, 16, 32 (indexed by n).
    private static final float[][] DCT_FACTOR = new float[33][];

    static {
        for (int i = 0; i <= 256; i++) {
            WINDOW[i] = WINDOW_HALF[i] * 0.5f;
            if (i > 0 && i < 256) WINDOW[512 - i] = (i & 63) == 0 ? WINDOW[i] : -WINDOW[i];
        }
        for (int i = 0; i < 64; i++) SCALE[i] = (float) Math.pow(2.0, 1.0 - i / 3.0);
        for (int c = 0; c < 17; c++) {
            QMUL[c] = (float) (2.0 / STEPS[c]);
            QOFF[c] = (STEPS[c] - 1) / 2;
        }
        for (int n = 2; n <= 32; n <<= 1) {
            float[] f = new float[n / 2];
            for (int i = 0; i < n / 2; i++) f[i] = (float) (0.5 / Math.cos((2 * i + 1) * Math.PI / (2 * n)));
            DCT_FACTOR[n] = f;
        }
    }

    // Builds a table from (count, row) pairs.
    private static byte[] rows(int... pairs) {
        int n = 0;
        for (int i = 0; i < pairs.length; i += 2) n += pairs[i];
        byte[] t = new byte[n];
        int k = 0;
        for (int i = 0; i < pairs.length; i += 2) {
            for (int j = 0; j < pairs[i]; j++) t[k++] = (byte) pairs[i + 1];
        }
        return t;
    }

    // Frame copy with zero padding, so reading past a short frame never leaves the array.
    private final byte[] buf = new byte[MAX_FRAME_BYTES + 256];
    private int pos;

    // Per frame: quantization class + 1 (0 = no sample) and dequantization factor per part.
    private final int[][] alloc = new int[2][32];
    private final int[][] scfsi = new int[2][32];
    private final float[][] factor = new float[2][96]; // [ch][part * 32 + sb]

    // Subband samples of one granule: [ch][slot * 32 + sb], 3 slots of 32 subbands.
    private final float[][] sb = new float[2][96];
    private final float[] dctTmp = new float[32];
    private final float[] acc = new float[32];

    // Synthesis history V (1024 values) per channel, used as a ring; vOff is where the newest 64 start.
    private final float[][] v = new float[2][1024];
    private final int[] vOff = new int[2];

    private int sampleRate;
    private int channels;
    private int bitrate;

    /** Sample rate in Hz of the last decoded frame (0 before the first one). */
    public int getSampleRate() { return sampleRate; }

    /** Channel count (1 or 2) of the last decoded frame (0 before the first one). */
    public int getChannels() { return channels; }

    /** Bitrate in kb/s of the last decoded frame (0 before the first one). */
    public int getBitrate() { return bitrate; }

    /** Clears the filter history, e.g. after a seek or a channel change, so no old sound leaks in. */
    public void reset() {
        java.util.Arrays.fill(v[0], 0f);
        java.util.Arrays.fill(v[1], 0f);
        vOff[0] = 0;
        vOff[1] = 0;
    }

    /**
     * Length in bytes of the Layer II frame whose 4-byte header starts at off, padding included,
     * or -1 when the bytes there are not a usable Layer II header (MPEG-2.5, free format, other layers).
     */
    public static int frameLength(byte[] b, int off) {
        if (b == null || off < 0 || off + 4 > b.length) return -1;
        int h0 = b[off] & 255, h1 = b[off + 1] & 255, h2 = b[off + 2] & 255;
        if (h0 != 0xFF || (h1 & 0xE0) != 0xE0) return -1;
        int version = (h1 >> 3) & 3;           // 3 = MPEG-1, 2 = MPEG-2 LSF, 0 = MPEG-2.5, 1 = reserved
        if (version < 2) return -1;
        if (((h1 >> 1) & 3) != 2) return -1;   // layer bits 10 = Layer II
        int br = h2 >> 4, sr = (h2 >> 2) & 3;
        if (br == 0 || br == 15 || sr == 3) return -1;
        int lsf = version == 3 ? 0 : 1;
        // 1152 samples per frame: bytes = 1152 / 8 * bitrate / rate = 144 * bitrate / rate.
        return 144000 * BITRATE[lsf][br] / RATE[lsf][sr] + ((h2 >> 1) & 1);
    }

    /**
     * Decodes the frame starting at in[off] (header included); len is how many bytes are available.
     * Writes 1152 samples per channel to out, interleaved when stereo, and returns the number of
     * shorts written (1152 or 2304), or -1 when the frame is broken or truncated.
     * A 2304-short buffer fits every frame.
     *
     * @throws IllegalArgumentException if out is shorter than 1152 * channels
     */
    public int decodeFrame(byte[] in, int off, int len, short[] out) {
        if (in == null || off < 0 || len < 4 || off + len > in.length) return -1;
        int flen = frameLength(in, off);
        if (flen < 0 || flen > len) return -1;
        int h1 = in[off + 1] & 255, h2 = in[off + 2] & 255, h3 = in[off + 3] & 255;
        int lsf = ((h1 >> 3) & 1) ^ 1;
        boolean crc = (h1 & 1) == 0;
        int rate = RATE[lsf][(h2 >> 2) & 3];
        int kbps = BITRATE[lsf][h2 >> 4];
        int mode = h3 >> 6;                    // 0 stereo, 1 joint stereo, 2 dual channel, 3 mono
        int nch = mode == 3 ? 1 : 2;
        if (out == null || out.length < SAMPLES_PER_FRAME * nch) {
            throw new IllegalArgumentException("out needs " + SAMPLES_PER_FRAME * nch + " shorts");
        }

        // Allocation table: fixed for the low rates, else chosen by bitrate per channel (11172-3 B.2).
        byte[] table;
        if (lsf == 1) {
            table = TABLES[4];
        } else {
            int perCh = kbps / nch;
            if ((perCh >= 56 && perCh <= 80) || (rate == 48000 && perCh >= 56)) table = TABLES[0];
            else if (rate != 48000 && perCh >= 96) table = TABLES[1];
            else if (rate != 32000 && perCh <= 48) table = TABLES[2];
            else table = TABLES[3];
        }
        int sblimit = table.length;
        // Joint stereo: above the bound both channels share samples (intensity stereo).
        int bound = mode == 1 ? Math.min(((h3 >> 4) & 3) * 4 + 4, sblimit) : sblimit;

        if (nch == 2 && channels == 1) {       // mono to stereo: the right channel has no history
            java.util.Arrays.fill(v[1], 0f);
            vOff[1] = 0;
        }
        System.arraycopy(in, off, buf, 0, flen);
        java.util.Arrays.fill(buf, flen, buf.length, (byte) 0);
        pos = crc ? 48 : 32;                   // the 16-bit CRC is skipped, not checked
        int frameBits = flen * 8;

        // Bit allocation.
        for (int s = 0; s < sblimit; s++) {
            int row = table[s], nbal = ROW_NBAL[row];
            byte[] classes = ROWS[row];
            if (s < bound) {
                for (int ch = 0; ch < nch; ch++) {
                    int a = getBits(nbal);
                    alloc[ch][s] = a == 0 ? 0 : classes[a - 1] + 1;
                }
            } else {
                int a = getBits(nbal);
                int c = a == 0 ? 0 : classes[a - 1] + 1;
                alloc[0][s] = c;
                alloc[1][s] = c;
            }
        }
        // Scalefactor selection: how many of the 3 parts (4 granules each) carry their own scalefactor.
        for (int s = 0; s < sblimit; s++) {
            for (int ch = 0; ch < nch; ch++) {
                if (alloc[ch][s] != 0) scfsi[ch][s] = getBits(2);
            }
        }
        // Scalefactors, folded with the class factor 2/steps.
        for (int s = 0; s < sblimit; s++) {
            for (int ch = 0; ch < nch; ch++) {
                int c = alloc[ch][s];
                if (c == 0) continue;
                float q = QMUL[c - 1];
                float[] f = factor[ch];
                float f0, f1, f2;
                switch (scfsi[ch][s]) {
                    case 0:  f0 = SCALE[getBits(6)]; f1 = SCALE[getBits(6)]; f2 = SCALE[getBits(6)]; break;
                    case 1:  f0 = f1 = SCALE[getBits(6)]; f2 = SCALE[getBits(6)]; break;
                    case 2:  f0 = f1 = f2 = SCALE[getBits(6)]; break;
                    default: f0 = SCALE[getBits(6)]; f1 = f2 = SCALE[getBits(6)]; break;
                }
                f[s] = f0 * q;
                f[32 + s] = f1 * q;
                f[64 + s] = f2 * q;
            }
        }
        // Refuse a frame whose allocation asks for more bits than it holds.
        int need = pos;
        for (int s = 0; s < sblimit; s++) {
            if (alloc[0][s] != 0) need += 12 * GRANULE_BITS[alloc[0][s] - 1];
            if (nch == 2 && s < bound && alloc[1][s] != 0) need += 12 * GRANULE_BITS[alloc[1][s] - 1];
        }
        if (need > frameBits) return -1;

        // 12 granules of 3 samples per subband; granules 0-3, 4-7, 8-11 use scalefactor parts 0, 1, 2.
        for (int gr = 0; gr < 12; gr++) {
            int part = (gr >> 2) * 32;
            for (int s = 0; s < sblimit; s++) {
                int chans = s < bound ? nch : 1;
                for (int ch = 0; ch < chans; ch++) {
                    int c = alloc[ch][s];
                    float[] x = sb[ch];
                    if (c == 0) {
                        x[s] = 0f;
                        x[32 + s] = 0f;
                        x[64 + s] = 0f;
                        if (chans < nch) { sb[1][s] = 0f; sb[1][32 + s] = 0f; sb[1][64 + s] = 0f; }
                        continue;
                    }
                    c--;
                    int v0, v1, v2;
                    if (c == 0 || c == 1 || c == 3) {
                        // Grouped: one codeword holds 3 samples in base "steps", first sample lowest.
                        int steps = STEPS[c];
                        int w = getBits(CODE_BITS[c]);
                        v0 = w % steps;
                        w /= steps;
                        v1 = w % steps;
                        v2 = w / steps;
                    } else {
                        int nb = CODE_BITS[c];
                        v0 = getBits(nb);
                        v1 = getBits(nb);
                        v2 = getBits(nb);
                    }
                    int o = QOFF[c];
                    float d0 = v0 - o, d1 = v1 - o, d2 = v2 - o;
                    float f = factor[ch][part + s];
                    x[s] = d0 * f;
                    x[32 + s] = d1 * f;
                    x[64 + s] = d2 * f;
                    if (chans < nch) {
                        // Intensity stereo: same samples, right channel's own scalefactors.
                        float g = factor[1][part + s];
                        float[] y = sb[1];
                        y[s] = d0 * g;
                        y[32 + s] = d1 * g;
                        y[64 + s] = d2 * g;
                    }
                }
            }
            for (int ch = 0; ch < nch; ch++) {
                float[] x = sb[ch];
                for (int s = sblimit; s < 32; s++) {
                    x[s] = 0f;
                    x[32 + s] = 0f;
                    x[64 + s] = 0f;
                }
                for (int slot = 0; slot < 3; slot++) {
                    synth(ch, x, slot * 32, out, (gr * 3 + slot) * 32 * nch + ch, nch);
                }
            }
        }

        sampleRate = rate;
        channels = nch;
        bitrate = kbps;
        return SAMPLES_PER_FRAME * nch;
    }

    // Reads n bits (n <= 16), most significant first.
    private int getBits(int n) {
        int p = pos >>> 3;
        int w = ((buf[p] & 255) << 16) | ((buf[p + 1] & 255) << 8) | (buf[p + 2] & 255);
        int r = (w >>> (24 - (pos & 7) - n)) & ((1 << n) - 1);
        pos += n;
        return r;
    }

    /**
     * Polyphase synthesis of 32 subband samples x[xo..xo+31] into 32 PCM samples (11172-3 annex A):
     * matrixing into V, shift of V by 64, then the 512-tap window over 16 alternating halves of V.
     * The matrixing cos((16+i)(2k+1)pi/64) is a 32-point DCT-II folded by its symmetries.
     */
    private void synth(int ch, float[] x, int xo, short[] out, int oo, int step) {
        dct(x, xo, dctTmp, 0, 32);             // x[xo + m] = sum_k S[k] cos(m (2k+1) pi / 64)
        float[] vb = v[ch];
        int vo = (vOff[ch] - 64) & 1023;
        vOff[ch] = vo;
        // V[i] = Y[16+i] for i = 0..15, V[16] = 0, V[i] = -Y[48-i] for 17..47, V[i] = -Y[i-48] for 48..63.
        for (int i = 0; i < 16; i++) vb[vo + i] = x[xo + 16 + i];
        vb[vo + 16] = 0f;
        for (int i = 17; i < 48; i++) vb[vo + i] = -x[xo + 48 - i];
        for (int i = 48; i < 64; i++) vb[vo + i] = -x[xo + i - 48];

        // Output j = sum over 8 pairs: V[128i + j] D[64i + j] + V[128i + 96 + j] D[64i + 32 + j].
        float[] a = acc;
        float[] d = WINDOW;
        for (int j = 0; j < 32; j++) a[j] = 0f;
        for (int i = 0; i < 8; i++) {
            int b1 = (vo + 128 * i) & 1023;
            int b2 = (vo + 128 * i + 96) & 1023;
            int d1 = 64 * i, d2 = 64 * i + 32;
            for (int j = 0; j < 32; j++) a[j] += vb[b1 + j] * d[d1 + j] + vb[b2 + j] * d[d2 + j];
        }
        for (int j = 0; j < 32; j++) {
            float s = a[j];
            int r = s >= 0f ? (int) (s + 0.5f) : -(int) (0.5f - s);
            if (r > 32767) r = 32767;
            else if (r < -32768) r = -32768;
            out[oo + j * step] = (short) r;
        }
    }

    /**
     * In-place unnormalized DCT-II of x[xo..xo+n-1]: X[m] = sum x[k] cos(pi (2k+1) m / 2n).
     * Lee's split: even outputs are the half-size DCT of the folded sums, odd outputs come from
     * the half-size DCT of the differences scaled by 1/(2cos). t[to..to+n-1] is scratch.
     */
    private static void dct(float[] x, int xo, float[] t, int to, int n) {
        if (n == 1) return;
        int h = n >> 1;
        float[] f = DCT_FACTOR[n];
        for (int i = 0; i < h; i++) {
            float p = x[xo + i], q = x[xo + n - 1 - i];
            t[to + i] = p + q;
            t[to + h + i] = (p - q) * f[i];
        }
        dct(t, to, x, xo, h);
        dct(t, to + h, x, xo + h, h);
        for (int i = 0; i < h - 1; i++) {
            x[xo + 2 * i] = t[to + i];
            x[xo + 2 * i + 1] = t[to + h + i] + t[to + h + i + 1];
        }
        x[xo + n - 2] = t[to + h - 1];
        x[xo + n - 1] = t[to + n - 1];
    }
}

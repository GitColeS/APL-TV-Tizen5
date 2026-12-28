package com.knikt.apltv.fx;

/* (2.5) Channel Volume and Night Mode, the sound side on Android (js/audiofx.js has the page's side with the same numbers).
   Pure arithmetic on a block of samples (no Android here, so it can be tried on a PC): a gain, a low shelf below 150 Hz, a peak at
   2.4 kHz (the voice band), a compressor on the loudest channel (all channels move together, so the picture of the sound does not
   shift), and a limiter so a boost never goes over full scale. Floats in, floats out, interleaved. */
public final class FxDsp {
    /* mode 0 off, 1 Night Mode, 2 Clearer Voices: threshold dB, knee dB, ratio, attack s, release s, voice peak dB, Q, low shelf dB, quiet-level gain dB */
    static final double[][] P = {
        { 0, 0, 1, 0.01, 0.2, 0, 1, 0, 0 },
        { -36, 12, 2.5, 0.006, 0.3, 2, 0.9, -2, 6.25 },
        { -32, 12, 1.6, 0.01, 0.25, 5, 0.8, -3, 1.1 }
    };
    private final int ch, rate;
    private int mode = 0;
    private float gain = 1f, gainNow = 1f;
    private double th, knee, ratio, att, rel, mk;
    private final double[][] lo, vo;         // biquad coefficients b0 b1 b2 a1 a2 (per channel the same), state per channel x1 x2 y1 y2
    private final double[][] sLo, sVo;
    private double grDb = 0;                  // the smoothed reduction, dB
    private double limG = 1;
    private final double gStep;

    public FxDsp(int channels, int sampleRate) {
        ch = Math.max(1, channels); rate = sampleRate;
        lo = new double[1][5]; vo = new double[1][5];
        sLo = new double[ch][4]; sVo = new double[ch][4];
        gStep = 1.0 - Math.exp(-1.0 / (0.03 * rate));      // the gain moves to its new value in about 30 ms: never a click
        set(0, 0);
    }
    /* centiDb: -1200 to +600 (hundredths of a dB) */
    public void set(int centiDb, int m) {
        gain = (float) Math.pow(10, centiDb / 2000.0);
        mode = m < 0 || m > 2 ? 0 : m;
        double[] p = P[mode];
        th = p[0]; knee = p[1]; ratio = p[2]; att = Math.exp(-1.0 / (p[3] * rate)); rel = Math.exp(-1.0 / (p[4] * rate)); mk = p[8];
        peaking(vo[0], 2400, p[6], p[5]);
        lowShelf(lo[0], 150, p[7]);
    }
    public boolean idle() { return mode == 0 && gain == 1f && gainNow == 1f; }
    private void peaking(double[] c, double f, double q, double db) {
        double A = Math.pow(10, db / 40), w = 2 * Math.PI * f / rate, al = Math.sin(w) / (2 * q), cs = Math.cos(w);
        double b0 = 1 + al * A, b1 = -2 * cs, b2 = 1 - al * A, a0 = 1 + al / A, a1 = -2 * cs, a2 = 1 - al / A;
        c[0] = b0 / a0; c[1] = b1 / a0; c[2] = b2 / a0; c[3] = a1 / a0; c[4] = a2 / a0;
    }
    private void lowShelf(double[] c, double f, double db) {
        double A = Math.pow(10, db / 40), w = 2 * Math.PI * f / rate, cs = Math.cos(w), sn = Math.sin(w), al = sn / 2 * Math.sqrt(2), sa = 2 * Math.sqrt(A) * al;
        double b0 = A * ((A + 1) - (A - 1) * cs + sa), b1 = 2 * A * ((A - 1) - (A + 1) * cs), b2 = A * ((A + 1) - (A - 1) * cs - sa);
        double a0 = (A + 1) + (A - 1) * cs + sa, a1 = -2 * ((A - 1) + (A + 1) * cs), a2 = (A + 1) + (A - 1) * cs - sa;
        c[0] = b0 / a0; c[1] = b1 / a0; c[2] = b2 / a0; c[3] = a1 / a0; c[4] = a2 / a0;
    }
    private static double bq(double[] c, double[] s, double x) {
        double y = c[0] * x + c[1] * s[0] + c[2] * s[1] - c[3] * s[2] - c[4] * s[3];
        s[1] = s[0]; s[0] = x; s[3] = s[2]; s[2] = y;
        return y;
    }
    /* the static curve: the dB taken off at an input level (soft knee) */
    private double reduction(double lvl) {
        double over = lvl - th, k = knee, slope = 1 - 1 / ratio;
        if (over <= -k / 2) return 0;
        if (over >= k / 2) return over * slope;
        double x = over + k / 2;
        return slope * x * x / (2 * k);
    }
    /* n frames of interleaved samples, in place */
    public void process(float[] b, int off, int frames) {
        if (idle()) return;
        double[] p = P[mode];
        boolean fx = mode != 0;
        for (int f = 0; f < frames; f++) {
            int i = off + f * ch;
            double pk = 0;
            for (int c = 0; c < ch; c++) {
                double x = b[i + c];
                if (fx) { x = bq(lo[0], sLo[c], x); x = bq(vo[0], sVo[c], x); }
                b[i + c] = (float) x;
                pk = Math.max(pk, Math.abs(x));
            }
            double g = 1;
            if (fx) {
                double lvl = 20 * Math.log10(Math.max(pk, 1e-6)), target = reduction(lvl);
                grDb = target > grDb ? att * grDb + (1 - att) * target : rel * grDb + (1 - rel) * target;
                g = Math.pow(10, (mk - grDb) / 20);
            }
            gainNow += (gain - gainNow) * gStep;
            if (Math.abs(gain - gainNow) < 1e-6) gainNow = gain;
            g *= gainNow;
            // a limiter at full scale: fast down, slow back up
            double peak = pk * g * (fx ? 1 : 1);
            double want = peak > 0.98 ? 0.98 / peak : 1;
            limG = want < limG ? want : limG + (want - limG) * 0.0008;
            if (limG > 1) limG = 1;
            for (int c = 0; c < ch; c++) {
                double y = b[i + c] * g * limG;
                b[i + c] = (float) (y > 1 ? 1 : y < -1 ? -1 : y);
            }
        }
    }
}

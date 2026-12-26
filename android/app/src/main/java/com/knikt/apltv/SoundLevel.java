package com.knikt.apltv;

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.util.UnstableApi;

import java.nio.ByteBuffer;

/* (3.4, #152) How loud the stream's own sound is, as its decoder gives it: before the volume, Channel Volume and Night
   Mode. A channel with no sound can be a decoder that gives silence, a TV or a receiver that plays nothing, or a channel
   that sends silence: from outside they all look the same (Android even says that its sound track plays). Said once in
   the log after 8 s, and shown in Stream Info. Dolby or DTS sent on to the TV as it is can't be measured: nothing said.
   The peak is taken on the player's own thread, read twice a second on the main one (Player.java mp2Tick). */
@UnstableApi
final class SoundLevel {
    private static final int FIRST = 8000;           // ms of playing before the log's line
    private volatile boolean pcm = false, floats = false;
    private volatile int peak = 0;                   // since the last tick, of 32767
    private volatile boolean any = false;            // samples came since the last tick
    private long lastPts = C.TIME_UNSET;
    private final int[] last = new int[6];           // the last 3 s
    private int k = 0, loudest = 0;
    private long played = 0;
    private boolean came = false, said = false, saidSilent = false;

    void newVideo() { java.util.Arrays.fill(last, 0); k = 0; loudest = 0; played = 0; came = said = saidSilent = false; peak = 0; any = false; }

    void configured(Format f) {
        boolean raw = f != null && MimeTypes.AUDIO_RAW.equals(f.sampleMimeType);
        floats = raw && f.pcmEncoding == C.ENCODING_PCM_FLOAT;
        pcm = raw && (floats || f.pcmEncoding == C.ENCODING_PCM_16BIT);
        lastPts = C.TIME_UNSET;
    }
    void pcm(ByteBuffer b, long ptsUs) {
        if (!pcm || ptsUs == lastPts || !b.hasRemaining()) return;      // the same block, offered again while the sink is full
        lastPts = ptsUs;
        int max = peak, end = b.limit();
        if (floats) for (int i = b.position(); i + 3 < end; i += 4) max = Math.max(max, (int) Math.min(32767, Math.abs(b.getFloat(i)) * 32767));
        else for (int i = b.position(); i + 1 < end; i += 2) max = Math.max(max, Math.abs(b.getShort(i)));
        peak = max;
        any = true;
    }
    /* Twice a second while it plays. What the log must say now, or null; what: the sound and its decoder */
    String tick(boolean playing, long dtMs, String what) {
        if (!playing || !pcm) return null;
        int p = peak;
        peak = 0;
        if (any) { any = false; came = true; }
        last[k++ % last.length] = p;
        loudest = Math.max(loudest, p);
        played += dtMs;
        if (!said && played >= FIRST) {
            said = true;
            saidSilent = loudest <= 2;
            return !saidSilent ? "sound: " + what + ", up to " + db(loudest) + " dB"
                 : came ? "sound: " + what + ": only silence in this stream for " + played / 1000 + " s"
                 : "sound: " + what + ": nothing decoded for " + played / 1000 + " s";
        }
        if (saidSilent && p > 2) { saidSilent = false; return "sound: heard after " + played / 1000 + " s of silence"; }
        return null;
    }
    /* For Stream Info: the loudest of the last 3 s in dB (0 = full scale), -999 when all of it is silence, null when it
       can't be told (not PCM, or just started) */
    Integer now() {
        if (!pcm || played < 3000) return null;
        int m = 0;
        for (int x : last) m = Math.max(m, x);
        return m <= 2 ? -999 : db(m);
    }
    private static int db(int p) { return (int) Math.round(20 * Math.log10(p / 32767.0)); }
}

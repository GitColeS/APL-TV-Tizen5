package com.knikt.apltv;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;

import androidx.media3.common.Format;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.DecoderReuseEvaluation;
import androidx.media3.exoplayer.ExoPlaybackException;
import androidx.media3.exoplayer.mediacodec.MediaCodecAdapter;
import androidx.media3.exoplayer.mediacodec.MediaCodecDecoderException;
import androidx.media3.exoplayer.mediacodec.MediaCodecInfo;
import androidx.media3.exoplayer.mediacodec.MediaCodecRenderer;
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector;
import androidx.media3.exoplayer.mediacodec.MediaCodecUtil;
import androidx.media3.exoplayer.video.MediaCodecVideoRenderer;
import androidx.media3.exoplayer.video.VideoRendererEventListener;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/* (2.5.7, crash report #370) Old films a chip's decoder can't read. A TCL Smart TV Pro (Android 14, a Realtek chip): films
   of 640x480, 656x288 and 624x336 made for H.264's level 5.1 (a level for 4K, asked by old encoders whatever the size).
   Two failed (ERROR_CODE_DECODING_FAILED), the third closed APL TV: the decoder crashed while it was given a picture.
   Android has its own decoder for H.264, in software, and a picture this small costs it nothing. So:
   - such a film on a Realtek decoder goes to Android's own from the start;
   - on any other chip, one that fails is started again at the same place with Android's own (Player.java videoRescue).
     Once that one shows the picture, this device goes straight to it for the films of the same kind.
   Only for a small picture, of the profile and level that failed: channels keep the chip's decoder (it deinterlaces). */
@UnstableApi
final class VideoGuard {
    private static final int SMALL = 1024 * 576;
    private static final Set<String> known = Collections.synchronizedSet(new HashSet<>());     // remembered on this device
    private static final Set<String> tried = Collections.synchronizedSet(new HashSet<>());     // until APL TV closes
    private static SharedPreferences prefs;
    /* Development builds (MainActivity videoFake): 1 the chip's decoder fails on any small picture, 2 the emulator's is taken for a Realtek */
    static volatile int fake = 0;

    static synchronized void load(Context c) {
        if (prefs != null) return;
        prefs = c.getApplicationContext().getSharedPreferences("video", Context.MODE_PRIVATE);
        known.addAll(prefs.getStringSet("small", Collections.<String>emptySet()));
    }
    static void forget() { known.clear(); tried.clear(); if (prefs != null) prefs.edit().remove("small").apply(); }

    static boolean small(Format f) {
        return f != null && MimeTypes.VIDEO_H264.equals(f.sampleMimeType) && f.width > 0 && f.height > 0 && f.width * f.height <= SMALL;
    }
    // "avc1.4D4033": 0x33, level 5.1
    static int level(Format f) {
        String c = f == null || f.codecs == null ? "" : f.codecs;
        if (!c.matches("(?i)avc[13]\\.[0-9a-f]{6}")) return 0;
        return Integer.parseInt(c.substring(9), 16);
    }
    private static String key(String decoder, Format f) { return decoder + "|" + (f.codecs == null ? "" : f.codecs.toLowerCase(Locale.ROOT)); }
    static boolean leaveOut(MediaCodecInfo d, Format f) {
        if (d.softwareOnly || !small(f)) return false;
        String k = key(d.name, f);
        boolean realtek = d.name.toLowerCase(Locale.ROOT).contains("realtek") || fake == 2;
        return known.contains(k) || tried.contains(k) || (realtek && level(f) >= 50);
    }
    /* The device's decoders for this picture, without the ones known to fail on it; all of them if no software one is there */
    static List<MediaCodecInfo> choose(List<MediaCodecInfo> all, Format f) {
        if (!small(f)) return all;
        List<MediaCodecInfo> out = new ArrayList<>();
        boolean soft = false;
        for (MediaCodecInfo d : all) if (!leaveOut(d, f)) { out.add(d); soft |= d.softwareOnly; }
        return soft && out.size() < all.size() ? out : all;
    }

    /* ---------- one per player ---------- */
    private String waiting = "";         // what failed, until Android's decoder shows the picture

    /* The error is a chip's decoder on a small picture: what to say in the log, null for any other error */
    String failed(PlaybackException e) {
        if (!(e instanceof ExoPlaybackException)) return null;
        ExoPlaybackException x = (ExoPlaybackException) e;
        if (x.type != ExoPlaybackException.TYPE_RENDERER || !small(x.rendererFormat)) return null;
        Throwable c = e.getCause();
        MediaCodecInfo d = c instanceof MediaCodecDecoderException ? ((MediaCodecDecoderException) c).codecInfo
            : c instanceof MediaCodecRenderer.DecoderInitializationException ? ((MediaCodecRenderer.DecoderInitializationException) c).codecInfo : null;
        if (d == null) return null;
        if (d.softwareOnly) {                 // Android's own can't read it either: nothing learned
            if (!waiting.isEmpty()) tried.remove(waiting);
            waiting = "";
            return null;
        }
        String k = key(d.name, x.rendererFormat);
        if (!tried.add(k)) return null;       // no software decoder here: said once, the page handles it as before
        waiting = k;
        return "the device's decoder " + d.name + " failed on this picture (" + x.rendererFormat.width + "x" + x.rendererFormat.height + " " + x.rendererFormat.codecs + ", " + e.getErrorCodeName() + "): started again with Android's own";
    }
    /* A picture is shown: by Android's decoder after a failure, it is remembered */
    boolean shown() {
        if (waiting.isEmpty()) return false;
        known.add(waiting);
        waiting = "";
        if (prefs != null) prefs.edit().putStringSet("small", new HashSet<>(known)).apply();
        return true;
    }
    void newVideo() { waiting = ""; }

    static final class Renderer extends MediaCodecVideoRenderer {
        Renderer(Context c, MediaCodecAdapter.Factory codecs, MediaCodecSelector sel, long joinMs, boolean fallback, Handler h, VideoRendererEventListener l, int dropped) {
            super(c, codecs, sel, joinMs, fallback, h, l, dropped);
        }
        @Override protected List<MediaCodecInfo> getDecoderInfos(MediaCodecSelector sel, Format f, boolean secure) throws MediaCodecUtil.DecoderQueryException {
            return choose(super.getDecoderInfos(sel, f, secure), f);
        }
        /* A stream that goes from a small picture to a large one, or back: each with its own decoder */
        @Override protected DecoderReuseEvaluation canReuseCodec(MediaCodecInfo d, Format a, Format b) {
            if (leaveOut(d, b) || (d.softwareOnly && small(a) && !small(b))) return new DecoderReuseEvaluation(d.name, a, b, DecoderReuseEvaluation.REUSE_RESULT_NO, DecoderReuseEvaluation.DISCARD_REASON_APP_OVERRIDE);
            return super.canReuseCodec(d, a, b);
        }
        // development builds only (fake): the picture's format, and whether one was shown
        private int drawn = 0;
        private Format now;
        @Override protected void onProcessedOutputBuffer(long us) {
            super.onProcessedOutputBuffer(us);
            drawn++;
        }
        @Override public void render(long posUs, long nowUs) throws ExoPlaybackException {
            super.render(posUs, nowUs);
            MediaCodecInfo d = fake == 1 ? getCodecInfo() : null;
            if (d != null && !d.softwareOnly && drawn > 0 && small(now)) {
                drawn = 0;
                throw createRendererException(new MediaCodecDecoderException(new IllegalStateException("stand-in"), d), now, PlaybackException.ERROR_CODE_DECODING_FAILED);
            }
        }
        @Override protected DecoderReuseEvaluation onInputFormatChanged(androidx.media3.exoplayer.FormatHolder h) throws ExoPlaybackException {
            now = h.format;
            return super.onInputFormatChanged(h);
        }
    }
}

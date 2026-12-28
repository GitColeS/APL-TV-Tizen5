package com.knikt.apltv.mp2;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.mediacodec.MediaCodecInfo;
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/* (2.4.2, #152) The device's own MP2 decoder when it gives no sound. A Strong HPR302 (Google TV, a Realtek chip) has
   one, c2.realtek.audio.mp2.decoder: the player took it before ours (Mp2Renderer comes after the device's), the sound
   went to HDMI and nothing was heard, where Nuvio One plays the same channel. So:
   - a Realtek MP2 decoder is never used: our own decoder plays MP2 there from the start;
   - any other device's MP2 decoder is listened to while it plays: 5 s of sound that are only zeros (or no sound at
     all) and the sound moves to our decoder at the same moment of the stream, the picture going on (Player.java
     asks the track selector again). When ours then gives sound, that decoder is remembered as silent on this device
     and left out from then on;
   - one that fails (an error) is left out the same way, the video started again (Player.java mp2Rescue).
   One guard per player: its sound sink says what it is given, the player which decoder gives it. */
@UnstableApi
public final class Mp2Guard {
    public static final String OURS = "APL TV MP2";
    private static final Set<String> silent = Collections.synchronizedSet(new HashSet<>());    // remembered on this device
    private static final Set<String> skipped = Collections.synchronizedSet(new HashSet<>());   // until APL TV closes
    private static final Set<String> leftOut = Collections.synchronizedSet(new HashSet<>());   // seen and left out: for the log
    private static SharedPreferences prefs;
    /* Development builds (MainActivity mp2Fake), to see each way on an emulator (it has no MP2 decoder of its own):
       1 the device's MP3 decoder offered as its MP2 decoder (it reads Layer III only: it fails), 2 the same, known as
       bad (left out from the start), 3 a stand-in that gives only silence (Mp2Renderer standIn, Player.java) */
    public static final String FAKE_SILENT = "fake.silent.mp2.decoder";
    public static volatile int fake = 0;

    public static synchronized void load(Context c) {
        if (prefs != null) return;
        prefs = c.getApplicationContext().getSharedPreferences("mp2", Context.MODE_PRIVATE);
        silent.addAll(prefs.getStringSet("silent", Collections.<String>emptySet()));
    }
    /* Development builds: everything learned forgotten */
    public static void forget() {
        silent.clear(); skipped.clear(); leftOut.clear();
        if (prefs != null) prefs.edit().remove("silent").apply();
    }

    static boolean bad(String name) {
        if (name == null) return false;
        String n = name.toLowerCase(Locale.ROOT);
        return n.contains("realtek") || silent.contains(name) || skipped.contains(name) || (fake == 2 && name.equals(fakeName));
    }
    private static volatile String fakeName = "";

    /* The decoders the device offers for a sound: for MP2, the ones known to give no sound left out (the track then
       goes to our Mp2Renderer, which the player finds next) */
    public static MediaCodecSelector filter(final MediaCodecSelector sel) {
        return (mime, secure, tunneling) -> {
            List<MediaCodecInfo> all = sel.getDecoderInfos(mime, secure, tunneling);
            if (!MimeTypes.AUDIO_MPEG_L2.equals(mime)) return all;
            List<MediaCodecInfo> out = new ArrayList<>();
            if (fake == 1 || fake == 2) for (MediaCodecInfo m : sel.getDecoderInfos(MimeTypes.AUDIO_MPEG, secure, tunneling)) {
                fakeName = m.name;
                out.add(MediaCodecInfo.newInstance(m.name, mime, m.codecMimeType, m.capabilities, m.hardwareAccelerated, m.softwareOnly, m.vendor, false, false));
                break;
            }
            out.addAll(all);
            for (int i = out.size() - 1; i >= 0; i--) if (leaveOut(out.get(i).name)) out.remove(i);
            return out;
        };
    }
    static boolean leaveOut(String name) {
        if (!bad(name)) return false;
        leftOut.add(name);
        return true;
    }
    /* The device's MP2 decoders left out until now, for the log ("" when none) */
    public static String leftOut() {
        StringBuilder b = new StringBuilder();
        synchronized (leftOut) { for (String n : leftOut) { if (b.length() > 0) b.append(", "); b.append(n); } }
        return b.toString();
    }

    /* Marked as failing (an error): left out until APL TV closes. false when it was already (no second try) */
    public boolean failed(String name) {
        if (name == null || OURS.equals(name) || bad(name)) return false;
        skipped.add(name);
        return true;
    }

    // ---------- one player's sound ----------
    private volatile String decoder = "", mime = "";
    private volatile int encoding = C.ENCODING_PCM_16BIT;
    private volatile boolean watching, heard, confirming, oursHeard, fresh;
    private volatile long bytes, zeroFromUs = C.TIME_UNSET, zeroToUs = C.TIME_UNSET;
    private long playedMs, confirmMs;
    private String suspect;

    /* What decodes the sound now (the player's events, on the main thread) */
    public void decoder(String name) { decoder = name == null ? "" : name; update(); }
    public void format(Format f) { mime = f != null && f.sampleMimeType != null ? f.sampleMimeType : ""; update(); }
    public void off() { decoder = ""; update(); }
    /* A new video: a confirmation still waited for is given up (the proof must be the same stream) */
    public void newVideo() { confirming = false; suspect = null; }
    public boolean watching() { return watching; }
    public String decoderName() { return decoder; }
    private void update() {
        boolean w = MimeTypes.AUDIO_MPEG_L2.equals(mime) && !decoder.isEmpty() && !OURS.equals(decoder);
        if (w && !watching) { heard = false; bytes = 0; zeroFromUs = zeroToUs = C.TIME_UNSET; playedMs = 0; }
        watching = w;
    }

    /* The sink (the player's own thread): the PCM it is given */
    public void configured(Format f) { encoding = f != null && MimeTypes.AUDIO_RAW.equals(f.sampleMimeType) ? f.pcmEncoding : Format.NO_VALUE; }
    public void flushed() { zeroFromUs = zeroToUs = C.TIME_UNSET; bytes = 0; fresh = true; }
    public void pcm(ByteBuffer b, long ptsUs) {
        if ((!watching || heard) && !confirming) return;
        int n = b.remaining();
        if (n <= 0) return;
        boolean loud = loud(b);
        if (watching && !heard) {
            bytes += n;
            if (loud) heard = true;
            // a run of silence, in the stream's time: started again after a jump (a new stream, its clock wrapped)
            else if (zeroFromUs == C.TIME_UNSET || ptsUs < zeroToUs || ptsUs - zeroToUs > 1000000) { zeroFromUs = ptsUs; zeroToUs = ptsUs; }
            else zeroToUs = ptsUs;
        } else if (confirming && loud && OURS.equals(decoder)) oursHeard = true;
    }
    private boolean loud(ByteBuffer b) {
        int p = b.position(), end = b.limit();
        if (encoding == C.ENCODING_PCM_16BIT) {
            for (int i = p; i + 1 < end; i += 2) {
                int s = (short) ((b.get(i) & 0xff) | (b.get(i + 1) << 8));
                if (s > 2 || s < -2) return true;
            }
            return false;
        }
        if (encoding == Format.NO_VALUE) return true;          // not PCM: nothing to say
        for (int i = p; i < end; i++) if (b.get(i) != 0) return true;
        return false;
    }

    /* Twice a second from the player (main thread). "switch: ..." when the device's decoder is found silent (the
       player then asks its track selector again: the MP2 track goes to ours), "kept: ..." when ours gave the sound
       that one did not (remembered), null otherwise */
    public String tick(boolean playing, long dtMs) {
        if (fresh) { fresh = false; playedMs = 0; }
        if (watching && !heard && playing) {
            playedMs += dtMs;
            long run = zeroFromUs == C.TIME_UNSET ? 0 : zeroToUs - zeroFromUs;
            if (run >= 5000000 || (bytes == 0 && playedMs >= 6000)) {
                suspect = decoder;
                skipped.add(suspect);
                watching = false;
                oursHeard = false; confirming = true; confirmMs = 0;
                return "switch: " + suspect + (bytes == 0 ? " gave no sound in 6 s" : " gave 5 s of silence");
            }
        }
        if (confirming && playing) {
            confirmMs += dtMs;
            if (oursHeard && suspect != null) {
                confirming = false;
                silent.add(suspect);
                if (prefs != null) synchronized (silent) { prefs.edit().putStringSet("silent", new HashSet<>(silent)).apply(); }
                String s = suspect;
                suspect = null;
                return "kept: " + s;
            }
            if (confirmMs > 20000) { confirming = false; suspect = null; }     // silent with ours too: the stream itself was
        }
        return null;
    }
}

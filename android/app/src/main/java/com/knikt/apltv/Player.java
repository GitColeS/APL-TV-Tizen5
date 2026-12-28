package com.knikt.apltv;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Tracks;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.text.Cue;
import androidx.media3.common.text.CueGroup;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DecoderCounters;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector;
import androidx.media3.exoplayer.upstream.DefaultAllocator;
import androidx.media3.exoplayer.upstream.DefaultBandwidthMeter;
import androidx.media3.extractor.DefaultExtractorsFactory;
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/* The video, under the page: ExoPlayer (HLS, DASH, MPEG-TS, MP4, MKV…), driven by the page with the
   same calls as Samsung's AVPlay (js/android.js turns them into these). Events go back to the page as
   __aplEvent(name, …): prepared, buffering, time, ended, error, subtitle, seeked. */
@UnstableApi
final class Player {
    private final Activity act;
    private final FrameLayout root;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private PlayerView view;
    private ExoPlayer exo;
    private Selector selector;
    /* (2.4.2, #152) the track selector, asked again when the sound must move to another decoder (the MP2 guard) */
    /* (2.4.3, #156) Settings > Playback > Live Buffer and Movie Buffer: Long asks for more video ahead before the picture
       starts, and again after a pause in the stream (the page says how much for each video: property BUFFER_MS, 0 the
       usual 2.5 s, 5 s after a pause). Never more than the device's room for it, nor than half of what a live stream
       leaves behind it (a short HLS list would never have it) */
    static volatile int cushionMs = 0;
    private static final class Cushion extends DefaultLoadControl {
        private final int room;
        Cushion(int bytes) {
            super(new DefaultAllocator(true, C.DEFAULT_BUFFER_SEGMENT_SIZE), 15000, 50000, 2500, 5000, bytes, DEFAULT_PRIORITIZE_TIME_OVER_SIZE_THRESHOLDS, DEFAULT_BACK_BUFFER_DURATION_MS, DEFAULT_RETAIN_BACK_BUFFER_FROM_KEYFRAME);
            room = bytes;
        }
        @Override public boolean shouldStartPlayback(Parameters p) {
            if (!super.shouldStartPlayback(p)) return false;
            long need = cushionMs * 1000L;
            if (need <= 0 || getAllocator().getTotalBytesAllocated() >= room) return true;
            if (p.targetLiveOffsetUs != C.TIME_UNSET) need = Math.min(need, p.targetLiveOffsetUs / 2);
            return p.bufferedDurationUs >= need;
        }
    }
    private static final class Selector extends DefaultTrackSelector {
        Selector(android.content.Context c) { super(c); }
        void again() { invalidate(); }
    }
    private com.knikt.apltv.mp2.Mp2Guard guard;
    private SoundLevel loud;                     // (3.4, #152) how loud the stream's own sound is
    private TsSounds sounds;                     // (3.5, #152) the sounds of a channel in HLS
    private WebView web;
    private String url = null;
    private boolean prepared = false, wantPlay = false, suspended = false, wasPlaying = false;
    private volatile double durationMs = 0, positionMs = 0;
    /* A replay whose program is still on: its stream is a live one that began with the program. Played from there, not from
       now, and its length is what was sent so far (it grows: ticker) */
    private boolean fromStart = false;
    /* Some servers answer a program that began lately with the channel's own rolling window (the last two hours) instead:
       its beginning is then found by the clock times of that window, and the position, the length and the end counted from it */
    private long airFrom = 0, airTo = 0;
    private boolean rolling = false, placed = false, airOver = false;
    private static final long AIR_LATE = 120000;           // a program that ends a little late is not cut
    private long windowClock(androidx.media3.common.Timeline t) {
        if (t.isEmpty()) return C.TIME_UNSET;
        return t.getWindow(Math.min(exo.getCurrentMediaItemIndex(), t.getWindowCount() - 1), new androidx.media3.common.Timeline.Window()).windowStartTimeMs;
    }
    private long lead() {                                  // from the window's beginning to the program's (below 0 once the window has passed it)
        long w = rolling ? windowClock(exo.getCurrentTimeline()) : C.TIME_UNSET;
        return w == C.TIME_UNSET ? 0 : airFrom - w;
    }
    private void place(androidx.media3.common.Timeline t) {
        if (!fromStart || placed || airFrom <= 0 || t.isEmpty()) return;
        androidx.media3.common.Timeline.Window w = t.getWindow(0, new androidx.media3.common.Timeline.Window());
        if (w.isPlaceholder) return;
        placed = true;
        if (!w.isLive() || w.windowStartTimeMs == C.TIME_UNSET || airFrom - w.windowStartTimeMs < 300000) return;
        rolling = true;
        log("replay: the server's window began " + (airFrom - w.windowStartTimeMs) / 60000 + " min before the program: played from the program's start");
        exo.seekTo(airFrom - w.windowStartTimeMs);
    }
    private long lengthNow() { return (exo.isCurrentMediaItemLive() && !fromStart) || exo.getDuration() == C.TIME_UNSET ? 0 : !rolling ? exo.getDuration() : Math.max(0, airTo > airFrom ? Math.min(exo.getDuration() - lead(), airTo - airFrom + AIR_LATE) : exo.getDuration() - lead()); }
    private volatile String tracksJson = "[]", currentJson = "[]", statsJson = "{}", videoJson = "{}";
    private volatile long statsWanted = 0;
    private volatile int videoOverride = -1;
    private DefaultBandwidthMeter meter;
    private final List<int[]> audio = new ArrayList<>(), text = new ArrayList<>(), video = new ArrayList<>();
    private double[] lastRect = {0, 0, 1920, 1080};
    private static final String UA = "APL TV (Android)";
    /* AV Sync (Settings > Playback): the picture follows the sound's clock; that clock is shifted by this much.
       + = the sound later than the picture, - = earlier. Changed while playing, the picture catches up at once. */
    static volatile long audioOffsetUs = 0;
    /* Development builds: our MP2 decoder before the device's, to try it on a device that has its own */
    static volatile boolean mp2First = false;
    /* (2.4) Development builds: our AC-3 / E-AC-3 decoder before the device's (or its HDMI passthrough) */
    static volatile boolean ac3First = false;
    /* (2.0.1) Tunneled playback (Settings > Playback, off unless you turn it on): the TV's own chip shows each frame in
       step with the sound, instead of the app. A 24 fps movie on a 60 Hz screen keeps its even 3:2 rhythm on a slow
       box (a TCL with a Realtek chip placed a fifth of its frames a refresh early or late). ExoPlayer uses it only
       where the decoder and the sound both can, and plays as before otherwise. Not with a playback speed. */
    static volatile boolean tunnel = false;
    /* (2.4, Reddit) Match Frame Rate (Settings > Playback, Android TV, off unless you turn it on): the screen goes to a
       refresh rate the video's frame rate fits in (24 fps at 24 Hz, 25 at 50 Hz...) when a video starts, and back to its
       own when it stops, as Kodi and Just Player do (Display.Mode, Android 6 and later). A 24 fps film on a 60 Hz screen
       shows its frames 3, 2, 3, 2 times: the stutter of a slow pan. */
    static volatile boolean matchRate = false;
    /* (2.4, crash reports #125 #150 #198) APL TV closed by itself (a native crash) seconds after a 4K picture started on
       this device: pictures over 1080 lines are refused here (the page says so and takes an HD copy), until you turn 4K
       back on (Settings > Playback) */
    static volatile boolean noUhd = false;
    /* (3.0) Read ahead, off the main thread (MainActivity.onCreate): the first channel no longer waits for it */
    static void warm(android.content.Context c) {
        try {
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND);
            com.knikt.apltv.mp2.Mp2Guard.load(c); VideoGuard.load(c);
            for (String s : new String[] { "exoplayer.trackselection.DefaultTrackSelector", "exoplayer.ExoPlayer$Builder", "exoplayer.DefaultRenderersFactory", "exoplayer.audio.DefaultAudioSink",
                    "exoplayer.source.DefaultMediaSourceFactory", "exoplayer.hls.HlsMediaSource", "extractor.DefaultExtractorsFactory", "ui.PlayerView" }) Class.forName("androidx.media3." + s);
        } catch (Throwable ignored) { /* then read when needed, as before */ }
    }
    /* (2.4.2) also the multiview's tiles (Tiles.java): MP2 and Dolby sound there too */
    static final class SyncedRenderers extends DefaultRenderersFactory {
        // (2.4.2, #152) a device MP2 decoder that gives no sound: left out, or listened to (mp2/Mp2Guard.java)
        final com.knikt.apltv.mp2.Mp2Guard guard = new com.knikt.apltv.mp2.Mp2Guard();
        final SoundLevel loud = new SoundLevel();          // (3.4, #152)
        SyncedRenderers(android.content.Context c) { super(c); com.knikt.apltv.mp2.Mp2Guard.load(c); VideoGuard.load(c); }
        // (2.5.7, crash report #370) the picture: as ExoPlayer does, without a chip's decoder on the small old films it fails on
        @Override protected void buildVideoRenderers(android.content.Context c, int mode, androidx.media3.exoplayer.mediacodec.MediaCodecSelector sel, boolean fallback,
                android.os.Handler handler, androidx.media3.exoplayer.video.VideoRendererEventListener listener, long joinMs, java.util.ArrayList<androidx.media3.exoplayer.Renderer> out) {
            out.add(new VideoGuard.Renderer(c, getCodecAdapterFactory(), sel, joinMs, fallback, handler, listener, MAX_DROPPED_VIDEO_FRAME_COUNT_TO_NOTIFY));
        }
        /* (2.0, #33) MP2 sound (channels from satellite): our own decoder after the device's, for the devices with none
           (Fire TV Stick 4K Plus). A device that has one keeps it: the player takes the first renderer that can.
           (2.4.2, #152) Unless that one gives no sound (Realtek's): the device's list without it (Mp2Guard.filter). */
        @Override protected void buildAudioRenderers(android.content.Context c, int mode, androidx.media3.exoplayer.mediacodec.MediaCodecSelector sel, boolean fallback,
                androidx.media3.exoplayer.audio.AudioSink sink, android.os.Handler handler, androidx.media3.exoplayer.audio.AudioRendererEventListener listener,
                java.util.ArrayList<androidx.media3.exoplayer.Renderer> out) {
            super.buildAudioRenderers(c, mode, com.knikt.apltv.mp2.Mp2Guard.filter(sel), fallback, sink, handler, listener, out);
            out.add(mp2First ? 0 : out.size(), new com.knikt.apltv.mp2.Mp2Renderer(handler, listener, sink));
            // (2.4.2) development builds: a silent stand-in for a device's MP2 decoder, before all (Mp2Guard.fake 3)
            if (com.knikt.apltv.mp2.Mp2Guard.fake == 3) out.add(0, new com.knikt.apltv.mp2.Mp2Renderer(handler, listener, sink, com.knikt.apltv.mp2.Mp2Guard.FAKE_SILENT));
            // (2.4) Dolby Digital (Plus) the same way: the device's decoder or HDMI passthrough first, ours if it has neither
            out.add(ac3First ? 0 : out.size(), new com.knikt.apltv.ac3.Ac3Renderer(handler, listener, sink,
                    com.knikt.apltv.ac3.Ac3Renderer.multichannelOutput(c)));
        }
        @Override protected androidx.media3.exoplayer.audio.AudioSink buildAudioSink(android.content.Context c, boolean floatOut, boolean params) {
            /* (2.5) Channel Volume and Night Mode (fx/FxProcessor): in the sound's own path, for PCM only */
            androidx.media3.exoplayer.audio.AudioSink sink = new androidx.media3.exoplayer.audio.DefaultAudioSink.Builder(c)
                .setEnableFloatOutput(floatOut).setEnableAudioTrackPlaybackParams(params)
                .setAudioProcessors(new androidx.media3.common.audio.AudioProcessor[] { new com.knikt.apltv.fx.FxProcessor() }).build();
            return new androidx.media3.exoplayer.audio.ForwardingAudioSink(sink) {
                @Override public long getCurrentPositionUs(boolean sourceEnded) {
                    long p = super.getCurrentPositionUs(sourceEnded);
                    return p == androidx.media3.exoplayer.audio.AudioSink.CURRENT_POSITION_NOT_SET ? p : Math.max(0, p + audioOffsetUs);
                }
                // (2.4.2, #152) the sound as the decoders give it: the MP2 guard hears whether it is only silence
                @Override public void configure(Format f, int size, int[] channels) throws androidx.media3.exoplayer.audio.AudioSink.ConfigurationException {
                    guard.configured(f); loud.configured(f);
                    super.configure(f, size, channels);
                }
                @Override public boolean handleBuffer(java.nio.ByteBuffer b, long ptsUs, int units) throws androidx.media3.exoplayer.audio.AudioSink.InitializationException, androidx.media3.exoplayer.audio.AudioSink.WriteException {
                    guard.pcm(b, ptsUs); loud.pcm(b, ptsUs);
                    return super.handleBuffer(b, ptsUs, units);
                }
                @Override public void flush() { guard.flushed(); super.flush(); }
            };
        }
    }

    Player(Activity act, FrameLayout root) { this.act = act; this.root = root; }

    /* 4K first only where it can be shown and decoded: a 4K mode on the screen and a decoder for HEVC 2160p at 50
       frames a second (a Fire TV Stick on an HD TV, or an older box, gets the FHD version of a channel first).
       (2.1.3) And 2.5 GB of memory or more: a TCL Smart TV Pro of 2 GB closed a few seconds into a 4K HEVC 10-bit
       channel (crash report #125, a native crash); its HD version first there. */
    static boolean canUhd(Activity a) {
        try {
            if (android.os.Build.VERSION.SDK_INT < 23) return false;
            if (Crash.under2g5(a)) return false;
            boolean panel = false;
            android.view.Display d = a.getWindowManager().getDefaultDisplay();
            for (android.view.Display.Mode m : d.getSupportedModes()) if (Math.max(m.getPhysicalWidth(), m.getPhysicalHeight()) >= 3840) panel = true;
            if (!panel) return false;
            for (android.media.MediaCodecInfo i : new android.media.MediaCodecList(android.media.MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
                if (i.isEncoder()) continue;
                for (String t : i.getSupportedTypes()) {
                    if (!"video/hevc".equalsIgnoreCase(t)) continue;
                    android.media.MediaCodecInfo.VideoCapabilities v = i.getCapabilitiesForType(t).getVideoCapabilities();
                    if (v != null && v.areSizeAndRateSupported(3840, 2160, 50)) return true;
                }
            }
        } catch (Exception e) { /* unknown: FHD first */ }
        return false;
    }

    void attach(WebView web) {
        this.web = web;
        view = new PlayerView(act);
        view.setUseController(false);
        view.setShutterBackgroundColor(Color.BLACK);
        view.setKeepContentOnPlayerReset(false);
        view.setFocusable(false);
        if (view.getSubtitleView() != null) view.getSubtitleView().setVisibility(View.GONE);   // the app draws them
        view.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
        view.setVisibility(View.GONE);
        root.addView(view, 0, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    }

    private void ensure() {
        if (exo != null) return;
        selector = new Selector(act);
        selector.setParameters(selector.buildUponParameters().setTunnelingEnabled(tunnel));
        /* IPTV MPEG-TS streams: keyframes not always marked. (2.4, Reddit No_Concept6412) Access units no longer found by
           the slices by default: with the delimiters every H.264 stream in MPEG-TS has, each picture was cut in two
           (its delimiter alone, then its slices) and a decoder could stop after a few pictures: the channel froze
           right after it started (seen in the emulator: 9 pictures, then nothing, the sound going on). The same as
           ExoPlayer does for HLS. A stream without delimiters is read again with them found by the slices (tsAgain). */
        DefaultExtractorsFactory ex = new DefaultExtractorsFactory()
            .setTsExtractorFlags(DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES);
        exAu = new DefaultExtractorsFactory()
            .setTsExtractorFlags(DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES | DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS);
        http = new DefaultHttpDataSource.Factory()
            .setUserAgent(UA).setAllowCrossProtocolRedirects(true).setConnectTimeoutMs(15000).setReadTimeoutMs(20000);
        /* The video kept ahead: ExoPlayer's own limit is about 140 MB, taken from what the app may use. On a device with
           little memory (a Fire TV Stick lets an app use 256 MB or less) that alone, with a guide or a playlist, was
           enough to close the app: a quarter of what the app may use instead, 16 to 128 MB (about 20 s of 4K at 256 MB). */
        android.app.ActivityManager am = (android.app.ActivityManager) act.getSystemService(android.content.Context.ACTIVITY_SERVICE);
        long heapMb = am != null ? am.getLargeMemoryClass() : 256;
        // little memory: 32 MB (about 50 s of a 1080p channel); (2.1.3) under 2.5 GB (Light Mode turned off): 64 MB
        int bufferBytes = (int) Math.max(16L << 20, Math.min(Crash.small(act) ? 32L << 20 : Crash.under2g5(act) ? 64L << 20 : 128L << 20, (heapMb << 20) / 4));
        Cushion load = new Cushion(bufferBytes);
        meter = new DefaultBandwidthMeter.Builder(act).build();
        SyncedRenderers renderers = new SyncedRenderers(act);
        guard = renderers.guard; loud = renderers.loud;
        sounds = new TsSounds(() -> ui.post(this::readTracks));
        androidx.media3.datasource.DataSource.Factory data = new androidx.media3.datasource.DefaultDataSource.Factory(act, http);
        exo = new ExoPlayer.Builder(act, renderers.setEnableDecoderFallback(true))
            .setTrackSelector(selector)
            .setBandwidthMeter(meter)
            .setMediaSourceFactory(sounds.with(new DefaultMediaSourceFactory(data, ex), data))     // (2.5) also a file: a download (js/downloads.js)
            .setLoadControl(load)
            .build();
        view.setPlayer(exo);
        exo.setVolume(volume * level);
        // (2.1.3) the video's decoder, for the log (decoderSaid)
        exo.addAnalyticsListener(new androidx.media3.exoplayer.analytics.AnalyticsListener() {
            @Override public void onVideoDecoderInitialized(androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime t, String name, long initializedMs, long durationMs) {
                decoderSaid(name, durationMs);
            }
            // (2.4) the picture's frame rate when the stream says it (HLS, MP4, MKV): Match Frame Rate
            @Override public void onVideoInputFormatChanged(androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime t, Format f, androidx.media3.exoplayer.DecoderReuseEvaluation r) {
                if (f != null && f.frameRate > 1 && f.frameRate < 121) rateFound(f.frameRate, "the stream");
            }
            // (2.4, Reddit No_Concept6412) how a start went, for the log: a freeze right after it says why
            @Override public void onRenderedFirstFrame(androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime t, Object output, long renderTimeMs) {
                if (picture.shown()) log("video: Android's own decoder shows it: used from the start for films of this kind on this device");
                if (firstFrameAt != 0 || exo == null) return;
                firstFrameAt = android.os.SystemClock.elapsedRealtime();
                log("first picture " + (firstFrameAt - openAt) + " ms after the start, " + (exo.getTotalBufferedDuration() / 100) / 10.0 + " s ahead" + (rescued ? " (" + rescuedAs + ")" : ""));
            }
            // (2.4.2, #152) which decoder gives the sound: the MP2 guard listens to a device's own MP2 decoder
            @Override public void onAudioDecoderInitialized(androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime t, String name, long initializedMs, long durationMs) {
                guard.decoder(name);
                audioSaid();
            }
            // (2.4.2, #152) the sound's own format: its label in the Audio menu is the codec that plays, not the playlist's word
            @Override public void onAudioInputFormatChanged(androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime t, Format f, androidx.media3.exoplayer.DecoderReuseEvaluation r) {
                guard.format(f);
                audioSaid();
                readTracks();
            }
            @Override public void onAudioDisabled(androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime t, DecoderCounters c) { guard.off(); }
        });
        // (2.4) a stream that doesn't say its frame rate (most channels in MPEG-TS): read from the pictures' own times
        exo.setVideoFrameMetadataListener((ptsUs, releaseNs, format, mf) -> { if (matchRate && rateWanted) ratePts(ptsUs); });
        exo.addListener(new androidx.media3.common.Player.Listener() {
            @Override public void onPlayWhenReadyChanged(boolean on, int reason) { soundCheck(); }
            @Override public void onPlaybackStateChanged(int s) {
                soundCheck();
                if (s == androidx.media3.common.Player.STATE_BUFFERING && firstFrameAt != 0 && rebuffers++ < 3) {
                    // (2.4) waiting again soon after the start: said, with what was left ahead
                    long since = android.os.SystemClock.elapsedRealtime() - firstFrameAt;
                    if (since < 60000) log("waiting for the stream " + since / 1000 + " s after the first picture (" + (exo.getTotalBufferedDuration() / 100) / 10.0 + " s ahead)");
                    if (highestOnce) { highestOnce = false; selector.setParameters(selector.buildUponParameters().setForceHighestSupportedBitrate(false)); }
                }
                if (s == androidx.media3.common.Player.STATE_BUFFERING) event("buffering", "true");
                else if (s == androidx.media3.common.Player.STATE_READY) {
                    durationMs = lengthNow();
                    readTracks();
                    if (!prepared) { prepared = true; exo.setPlayWhenReady(wantPlay); event("prepared", null); }
                    event("buffering", "false");
                } else if (s == androidx.media3.common.Player.STATE_ENDED) event("ended", null);
            }
            @Override public void onTimelineChanged(androidx.media3.common.Timeline t, int reason) { place(t); }
            @Override public void onPlayerError(PlaybackException e) {
                // paused until the window passed it: from the oldest that is left
                if (rolling && e.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) { exo.seekTo(0); exo.prepare(); return; }
                if (e.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW && always) { exo.seekToDefaultPosition(); exo.prepare(); return; }
                if (mp2Rescue(e) || videoRescue(e) || rescue(e)) return;
                // (2.4) the server's answer too (403, 458, 509...): the page tells a refusal from a missing film
                String code = "";
                Throwable c = e.getCause();
                if (c instanceof androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException) code = " HTTP " + ((androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException) c).responseCode;
                event("error", JSONObject.quote(e.getErrorCodeName() + (c != null ? " " + c.getClass().getSimpleName() : "") + code));
            }
            @Override public void onTracksChanged(Tracks t) { readTracks(); uhdCheck(t); }
            @Override public void onCues(CueGroup g) {
                StringBuilder b = new StringBuilder();
                for (Cue c : g.cues) if (c.text != null) { if (b.length() > 0) b.append("\n"); b.append(c.text); }
                event("subtitle", JSONObject.quote(b.toString()));
            }
            @Override public void onPositionDiscontinuity(androidx.media3.common.Player.PositionInfo a, androidx.media3.common.Player.PositionInfo b, int reason) {
                if (reason == androidx.media3.common.Player.DISCONTINUITY_REASON_SEEK && pendingSeek != 0) { event("seeked", String.valueOf(pendingSeek)); pendingSeek = 0; }
            }
        });
        ui.post(ticker);
    }

    /* (2.1.3) Which decoder plays the picture (the chip's own or a software one) and whether it plays tunneled: the page
       writes it in its log, so a crash report says what decoded a picture that closed the app (#125: a TCL of 2 GB, a
       native crash 3 to 8 s into a 4K HEVC 10-bit channel, and nothing in the log said which decoder it was). Read away
       from the screen's thread: the list of decoders takes a moment on a slow box. */
    private static final java.util.Map<String, String> decoders = new java.util.concurrent.ConcurrentHashMap<>();
    private void decoderSaid(final String name, final long ms) {
        if (name == null) return;
        final boolean asked = tunnel;
        new Thread(() -> {
            String how = decoders.get(name);
            if (how == null) {
                how = "?";
                try {
                    for (android.media.MediaCodecInfo i : new android.media.MediaCodecList(android.media.MediaCodecList.ALL_CODECS).getCodecInfos()) {
                        if (i.isEncoder() || !name.equals(i.getName())) continue;
                        boolean tun = false;
                        for (String t : i.getSupportedTypes())
                            if (t.startsWith("video/") && i.getCapabilitiesForType(t).isFeatureSupported(android.media.MediaCodecInfo.CodecCapabilities.FEATURE_TunneledPlayback)) tun = true;
                        boolean sw = android.os.Build.VERSION.SDK_INT >= 29 ? i.isSoftwareOnly() : name.startsWith("OMX.google.") || name.startsWith("c2.android.");
                        how = (sw ? "software" : "hardware") + "," + (tun ? "can" : "cannot");
                        break;
                    }
                } catch (Exception ignored) {}
                decoders.put(name, how);
            }
            try {
                JSONObject o = new JSONObject();
                o.put("name", name);
                o.put("ms", ms);
                o.put("kind", how.startsWith("software") ? "software" : how.startsWith("hardware") ? "hardware" : "");
                o.put("tunnel", !asked ? "off" : how.endsWith(",can") ? "on" : how.endsWith(",cannot") ? "asked, not with this decoder" : "asked");
                event("decoder", o.toString());
            } catch (Exception ignored) {}
        }, "decoder-info").start();
    }

    /* The page hears the time twice a second while it plays.
       A picture that stays still while the sound goes on (a 4K stream a Fire TV Stick cannot keep up with: every
       frame comes too late and is dropped) is told to the page once, after 5 s: it takes a lower quality. */
    private int lastRendered = -1;
    private long lastFrameAt = 0;
    private boolean stallSaid = false;
    private final Runnable ticker = new Runnable() {
        @Override public void run() {
            if (exo != null) {
                positionMs = Math.max(0, exo.getCurrentPosition() - lead());
                if (rolling && !airOver && airTo > airFrom && positionMs > airTo - airFrom + AIR_LATE) { airOver = true; exo.setPlayWhenReady(false); event("ended", null); }
                if (fromStart && prepared) durationMs = lengthNow();
                if (exo.isPlaying()) {
                    event("time", String.valueOf((long) positionMs));
                    DecoderCounters dc = exo.getVideoFormat() != null ? exo.getVideoDecoderCounters() : null;
                    if (dc != null) {
                        dc.ensureUpdated();
                        long now = android.os.SystemClock.elapsedRealtime();
                        if (dc.renderedOutputBufferCount != lastRendered || lastFrameAt == 0) { lastRendered = dc.renderedOutputBufferCount; lastFrameAt = now; }
                        // (2.4) a few pictures, then none, with the stream ahead: MPEG-TS read the other way first
                        else if (!stallSaid && now - lastFrameAt > 3000 && dc.renderedOutputBufferCount < 150 && exo.getTotalBufferedDuration() > 1000
                                 && tsAgain("the picture stopped after " + dc.renderedOutputBufferCount + " pictures")) { lastFrameAt = 0; lastRendered = -1; }
                        else if (!stallSaid && now - lastFrameAt > 5000) {
                            stallSaid = true;
                            // (2.4) what the decoder did, and the sound (a Fire TV's Dolby sent as it is to the TV), for the log
                            Format vf = exo.getVideoFormat(), af = exo.getAudioFormat();
                            log("picture still: " + dc.renderedOutputBufferCount + " pictures shown, " + dc.droppedBufferCount + " dropped, " + dc.skippedOutputBufferCount + " skipped, "
                                + (exo.getTotalBufferedDuration() / 100) / 10.0 + " s ahead; " + (vf != null ? describe(vf) : "no picture format") + (af != null ? ", sound " + describe(af) : "")
                                + (tunnel ? ", tunneled" : "") + (firstFrameAt != 0 ? ", " + (now - firstFrameAt) / 1000 + " s after the first picture" : ", no first picture"));
                            event("videostall", String.valueOf(dc.droppedBufferCount));
                        }
                    }
                }
                /* (2.5.7) paused: the time without a new picture is counted from Play again. It was not: Play after a pause of 5 s
                   or more, looked at before its first new picture, was "a frozen picture", the channel was opened again live
                   and the paused place was lost, now and then */
                else if (!exo.getPlayWhenReady()) lastFrameAt = 0;
                // (2.4) MPEG-TS whose pictures never come while its sound does (no delimiters): found by the slices
                else if (firstFrameAt == 0 && url != null && exo.getPlaybackState() == androidx.media3.common.Player.STATE_BUFFERING && exo.getVideoFormat() != null
                         && android.os.SystemClock.elapsedRealtime() - openAt > 7000 && exo.getTotalBufferedDuration() < 300) tsAgain("no picture 7 s after the start");
                if (System.currentTimeMillis() - statsWanted < 4000) readStats();
                mp2Tick();
            }
            ui.postDelayed(this, 500);
        }
    };
    private int pendingSeek = 0;

    private void event(String name, String arg) {
        if (web == null) return;
        final String js = "window.__aplEvent&&__aplEvent('" + name + "'" + (arg != null ? "," + arg : "") + ")";
        // the page of that moment: it may have been replaced in between (MainActivity.pageGone)
        ui.post(() -> { WebView w = web; if (w != null) w.evaluateJavascript(js, null); });
    }
    /* A new page after Android stopped the old one (MainActivity.pageGone); null while there is none */
    void page(WebView w) { web = w; }

    /* ---------- AVPlay's calls ---------- */
    void open(String u) {
        // (2.4.2) cleared at once too: the page asks the tracks right after open, before the lines below run on the UI
        // thread, and was still given the video before's (zapping from an AAC channel to a Dolby one on the emulator)
        tracksJson = "[]"; currentJson = "[]";
        ui.post(() -> {
            ensure();
            url = u; prepared = false; wantPlay = false; waiting = false; gone = false; fromStart = false; airFrom = 0; airTo = 0; durationMs = 0; positionMs = 0; lastSummary = "";
            lastRendered = -1; lastFrameAt = 0; stallSaid = false;
            videoOverride = -1; video.clear(); videoJson = "{}"; statsJson = "{}";
            // (2.4.2) the tracks of the video before are not this one's: the page asked them at once and logged them as this one's
            tracksJson = "[]"; currentJson = "[]"; audio.clear(); text.clear();
            // (2.4) this video's start, its frame rate (Match Frame Rate), its 4K refusal and its format rescue
            openAt = android.os.SystemClock.elapsedRealtime(); firstFrameAt = 0; rebuffers = 0; highestOnce = false;
            rescued = false; rescuedAs = ""; uhdSaid = false; rateWanted = true; ptsN = 0;
            guard.newVideo(); loud.newVideo(); sounds.newVideo(); picture.newVideo(); audioTold = "";              // (2.4.2, #152)
            ui.removeCallbacks(rateBack);
            DefaultTrackSelector.Parameters.Builder pb = selector.buildUponParameters().setForceHighestSupportedBitrate(false).clearOverrides().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false).setTunnelingEnabled(tunnel);
            if (noUhd) pb.setMaxVideoSize(1920, 1088).setExceedVideoConstraintsIfNecessary(false);
            else pb.clearVideoSizeConstraints().setExceedVideoConstraintsIfNecessary(true);
            selector.setParameters(pb);
            if (tunnel) exo.setPlaybackParameters(PlaybackParameters.DEFAULT);
            exo.stop();
            exo.clearMediaItems();
            view.setVisibility(View.VISIBLE);
        });
    }
    void prepare() {
        ui.post(() -> {
            if (exo == null || url == null) return;
            MediaItem.Builder b = new MediaItem.Builder().setUri(Uri.parse(url));
            String l = url.toLowerCase();
            rolling = false; placed = false; airOver = false;
            if (l.contains(".m3u8") || l.contains("/hls/") || l.contains("format=m3u8")) b.setMimeType(MimeTypes.APPLICATION_M3U8);
            else if (l.contains(".mpd")) b.setMimeType(MimeTypes.APPLICATION_MPD);
            hlsNow = l.contains(".m3u8") || l.contains("/hls/") || l.contains("format=m3u8");
            auNow = false; auTried = false;
            String h = Uri.parse(url).getHost();
            if (!hlsNow && !l.contains(".mpd") && h != null && auHosts.contains(h)) { auNow = true; exo.setMediaSource(new androidx.media3.exoplayer.source.ProgressiveMediaSource.Factory(http, exAu).createMediaSource(b.build())); }
            // 1 ms and not 0: media3 takes a 0 for "not said" on a live stream and starts at its end (MaskingMediaSource)
            else if (fromStart) exo.setMediaItem(b.build(), 1);
            else exo.setMediaItem(b.build());
            exo.setPlayWhenReady(false);
            exo.prepare();
        });
    }
    /* (2.4, Reddit No_Concept6412) A link whose address doesn't say what it answers: an HLS playlist behind an address in
       .ts or without an extension (a panel that sends the player on to its own HLS, a playlist's link with no extension),
       or MPEG-TS behind a .m3u8. ExoPlayer guesses from the address and could not read it: the channel failed after its
       tries. Once per video, before its first picture, it is read the other way at once (as js/player.js deskRescue does
       on a computer). */
    /* (2.4) MPEG-TS read again with the access units found by the slices (FLAG_DETECT_ACCESS_UNITS), or without them if
       that was the way it froze: once per video, while it starts. A server whose channels needed it: at once next time. */
    private DefaultExtractorsFactory exAu;
    private boolean auNow = false, auTried = false;
    private static final java.util.Set<String> auHosts = java.util.Collections.synchronizedSet(new java.util.HashSet<>());
    private boolean tsAgain(String why) {
        Format vf = exo.getVideoFormat();
        if (auTried || url == null || hlsNow || vf == null || !MimeTypes.VIDEO_H264.equals(vf.sampleMimeType)) return false;
        // MPEG-TS: a live stream (no length) or a .ts file, not a film in MP4 or MKV (ExoPlayer doesn't say the container here)
        String path = Uri.parse(url).getPath(); path = path == null ? "" : path.toLowerCase(java.util.Locale.ROOT);
        if (path.matches(".*\\.(mp4|m4v|mkv|mov|webm|avi|mpd)$") || (!path.endsWith(".ts") && exo.getDuration() != C.TIME_UNSET)) return false;
        auTried = true;
        auNow = !auNow;
        String h = Uri.parse(url).getHost();
        if (h != null) { if (auNow) auHosts.add(h); else auHosts.remove(h); }
        log(why + ": MPEG-TS read again " + (auNow ? "with" : "without") + " its pictures found by their slices");
        MediaItem it = new MediaItem.Builder().setUri(Uri.parse(url)).setMimeType(MimeTypes.VIDEO_MP2T).build();
        exo.setMediaSource(new androidx.media3.exoplayer.source.ProgressiveMediaSource.Factory(http, auNow ? exAu : new DefaultExtractorsFactory().setTsExtractorFlags(DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES)).createMediaSource(it));
        exo.prepare();
        firstFrameAt = 0; openAt = android.os.SystemClock.elapsedRealtime();
        return true;
    }
    private boolean hlsNow = false, rescued = false;
    private String rescuedAs = "";
    private boolean rescue(PlaybackException e) {
        if (rescued || firstFrameAt != 0 || exo == null || url == null || url.toLowerCase().contains(".mpd")) return false;
        int c = e.errorCode;
        boolean notTs = c == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED || c == PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED;
        boolean notHls = c == PlaybackException.ERROR_CODE_PARSING_MANIFEST_MALFORMED || c == PlaybackException.ERROR_CODE_PARSING_MANIFEST_UNSUPPORTED;
        if (hlsNow ? !notHls : !notTs) return false;
        rescued = true;
        hlsNow = !hlsNow;
        rescuedAs = hlsNow ? "read as HLS" : "read as MPEG-TS";
        log("the link is not what its address says (" + e.getErrorCodeName() + "): " + rescuedAs);
        exo.setMediaItem(new MediaItem.Builder().setUri(Uri.parse(url)).setMimeType(hlsNow ? MimeTypes.APPLICATION_M3U8 : MimeTypes.VIDEO_MP2T).build());
        exo.prepare();
        return true;
    }
    void play() { ui.post(() -> { wantPlay = true; if (exo != null) exo.setPlayWhenReady(true); }); }
    void pause() { ui.post(() -> { wantPlay = false; waiting = false; if (exo != null) exo.setPlayWhenReady(false); soundCheck(); }); }
    void stop() { ui.post(() -> { wantPlay = false; if (exo != null) exo.stop(); }); }
    /* (2.0) The sound on or off, the picture going on (js/player.js setMuted: the multiview gives the sound to another tile) */
    void volume(float v) { ui.post(() -> { volume = v; if (exo != null) exo.setVolume(v * level); soundCheck(); }); }
    /* (2.5.7) The other apps' sound (SoundFocus.java, Amazon's version): asked when a sound starts here, given back when
       it stops. tellPage: what the system's Pause button does; tiles: the multiview's sound, lowered with this one. */
    private SoundFocus focus;
    private float level = 1f;
    private boolean waiting = false;             // a movie that waits for the end of Alexa's answer
    private boolean quiet = false;               // the multiview, silent since another app plays: until someone acts in it
    private Runnable tellPause;
    private Tiles others;
    void shareWith(Runnable tellPause, Tiles others) { this.tellPause = tellPause; this.others = others; }
    private boolean always = false;
    void soundFocus() {
        always = true;
        others.changed = () -> { quiet = false; soundCheck(); };
        listen();
    }
    /* (3.4, #224) in Android's small window over another app (Pip.java): one of the two sounds at a time, on every version */
    void shareSound(boolean on) {
        if (always || others == null) return;
        if (on && focus == null) { listen(); soundCheck(); }
        else if (!on && focus != null) { focus.drop(); focus = null; waiting = false; quiet = false; if (level != 1f) setLevel(1f); }
    }
    boolean running() {
        if (exo == null || url == null || !exo.getPlayWhenReady()) return false;
        int s = exo.getPlaybackState();
        return s != androidx.media3.common.Player.STATE_IDLE && s != androidx.media3.common.Player.STATE_ENDED;
    }
    boolean hasPicture() { return exo != null && exo.getVideoFormat() != null; }           // (a radio: no window)
    private void listen() {
        focus = new SoundFocus(act, new SoundFocus.Ear() {
            @Override public void level(float f) { setLevel(f); }
            @Override public void moment(boolean on) {
                if (!on) { boolean w = waiting; waiting = false; setLevel(1f); if (w && wantPlay && !suspended) exo.setPlayWhenReady(true); soundCheck(); return; }
                // a channel goes on, silent: stopping it would lose its place; a movie waits
                if (exo == null || !heard() || exo.isCurrentMediaItemLive() || durationMs <= 0 || !exo.getPlayWhenReady()) setLevel(0f);
                else { waiting = true; exo.setPlayWhenReady(false); }
            }
            @Override public void lost() {
                setLevel(0f);
                // the page's own sound (a radio in place of the channel's) takes the focus, then turns this one off: not a loss
                ui.postDelayed(() -> {
                    if (heard()) stopForOthers();
                    else if (others.heard()) { quiet = true; if (focus != null) focus.forget(); }
                    else { waiting = false; setLevel(1f); }
                }, 700);
            }
        });
    }
    private void setLevel(float f) { level = f; if (exo != null) exo.setVolume(volume * f); if (others != null) others.level(f); }
    private void stopForOthers() {
        log("another app plays: paused");
        waiting = false; wantPlay = false;
        if (exo != null) exo.setPlayWhenReady(false);          // soundCheck gives the focus back, the level with it
        if (tellPause != null) tellPause.run();
    }
    /* This player's sound is on (the multiview gives it to another tile) */
    private boolean heard() {
        if (exo == null || volume <= 0 || !(exo.getPlayWhenReady() || waiting)) return false;
        int s = exo.getPlaybackState();
        return s != androidx.media3.common.Player.STATE_IDLE && s != androidx.media3.common.Player.STATE_ENDED;
    }
    private void soundCheck() {
        if (focus == null) return;
        boolean here = heard();
        if (!here && !others.heard()) { waiting = false; quiet = false; focus.drop(); if (level != 1f) setLevel(1f); return; }
        if (focus.has() || (quiet && !here)) return;
        if (focus.ask()) { quiet = false; setLevel(1f); }
        else if (here) ui.post(this::stopForOthers);
        else { quiet = true; setLevel(0f); }
    }
    private float volume = 1f;
    void close() {
        ui.post(() -> {
            wantPlay = false; url = null; prepared = false;
            if (exo != null) { exo.stop(); exo.clearMediaItems(); }
            view.setVisibility(View.GONE);
            tracksJson = "[]"; currentJson = "[]"; audio.clear(); text.clear(); video.clear(); videoJson = "{}"; statsJson = "{}";
            // (2.4) Match Frame Rate: the screen's own rate again, a moment later (zapping opens the next one at once)
            rateWanted = false;
            ui.removeCallbacks(rateBack);
            if (modeBefore >= 0) ui.postDelayed(rateBack, 2500);
        });
    }
    void seek(long ms, int id) { ui.post(() -> { if (exo == null) return; pendingSeek = id; exo.seekTo(Math.max(0, ms + lead())); positionMs = ms; }); }
    double duration() { return durationMs; }
    double position() { return positionMs; }

    /* Where the picture goes, in the page's coordinates (1920 wide; 1080 on a phone held upright, js/core.js) */
    static volatile float pageW = 1920f;
    /* screen pixels for one of the page's: its width as shown (scaled: MainActivity.java fitPage) */
    static float pageK(WebView web, android.app.Activity act) {
        return (web != null && web.getWidth() > 0 ? web.getWidth() * web.getScaleX() : act.getResources().getDisplayMetrics().widthPixels) / pageW;
    }
    void rect(double x, double y, double w, double h) {
        lastRect = new double[]{x, y, w, h};
        ui.post(this::placeView);
    }
    void replace() { ui.post(this::placeView); }
    private void placeView() {
        if (view == null || web == null || lastRect == null) return;
        float k = pageK(web, act);
        /* (Reddit, LazyPerspective7454) A phone held sideways is wider than the 16:9 stage the page lives on: a 16:9
           picture filled it already, so Zoom to Fill changed nothing and the black sides stayed. A zoomed picture that
           has the whole page takes the whole screen, past the stage (as on the iPhone, Player.swift). */
        View stage = (View) view.getParent(), whole = stage != null ? (View) stage.getParent() : null;
        if (past && filled && whole != null && whole.getWidth() > stage.getWidth() && stage.getWidth() > stage.getHeight()
            && lastRect[0] <= 0 && lastRect[1] <= 0 && lastRect[2] >= pageW - 2 && lastRect[2] * k >= stage.getWidth() - 2 && lastRect[3] * k >= stage.getHeight() - 2) {
            FrameLayout.LayoutParams f = new FrameLayout.LayoutParams(whole.getWidth(), whole.getHeight());
            f.gravity = android.view.Gravity.TOP | android.view.Gravity.LEFT;
            f.leftMargin = -stage.getLeft();
            f.topMargin = -stage.getTop();
            view.setLayoutParams(f);
            ui.postDelayed(() -> settle(f), 250);
            return;
        }
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(Math.round((float) lastRect[2] * k), Math.round((float) lastRect[3] * k));
        p.leftMargin = Math.round((float) lastRect[0] * k);
        p.topMargin = Math.round((float) lastRect[1] * k);
        view.setLayoutParams(p);
    }
    /* The size asked for is not there a moment later (seen once in fifteen starts on an emulator: Android had kept an older
       request to lay the views out as still to come, and dropped this one): asked again from the window down. */
    private void settle(FrameLayout.LayoutParams f) {
        if (view == null || view.getLayoutParams() != f || (view.getWidth() == f.width && view.getLeft() == f.leftMargin)) return;
        for (android.view.ViewParent p = view.getParent(); p instanceof View; p = p.getParent()) ((View) p).forceLayout();
        view.forceLayout();
        view.getRootView().requestLayout();
    }
    void method(String m) {
        // (2.1.2) ZOOM: the whole screen filled, the picture's edges cut off (js/player.js canZoom); FULL_SCREEN: stretched
        int mode = m != null && m.contains("ZOOM") ? AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                 : m != null && m.contains("FULL_SCREEN") ? AspectRatioFrameLayout.RESIZE_MODE_FILL : AspectRatioFrameLayout.RESIZE_MODE_FIT;
        ui.post(() -> {
            view.setResizeMode(mode);
            boolean f = mode == AspectRatioFrameLayout.RESIZE_MODE_ZOOM;
            if (f != filled) { filled = f; placeView(); }
        });
    }
    boolean past;                                  // a phone or a tablet: the picture may go past the stage (MainActivity)
    private boolean filled;                        // Zoom to Fill
    private DefaultHttpDataSource.Factory http;
    /* (2.0) The picture on screen now, small (384 wide, JPEG), for a channel's card on Home: PixelCopy reads the
       video's surface (Android 7 and later) and scales it on the way; the page gets event "snap" { id, img } */
    void snapshot(final int id) {
        ui.post(() -> {
            View sv = view != null ? view.getVideoSurfaceView() : null;
            // (2.0.1) tunneled: the picture goes from the decoder to the screen without the app's surface (it would read black)
            if (tunnel || android.os.Build.VERSION.SDK_INT < 24 || !(sv instanceof android.view.SurfaceView) || exo == null || view.getVisibility() != View.VISIBLE
                || sv.getWidth() <= 0 || sv.getHeight() <= 0) { event("snap", "{\"id\":" + id + "}"); return; }
            int w = 384, h = Math.max(1, Math.round(384f * sv.getHeight() / sv.getWidth()));
            final android.graphics.Bitmap bmp = android.graphics.Bitmap.createBitmap(w, h, android.graphics.Bitmap.Config.ARGB_8888);
            try {
                android.view.PixelCopy.request((android.view.SurfaceView) sv, bmp, result -> {
                    String img = null;
                    if (result == android.view.PixelCopy.SUCCESS) {
                        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                        bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 72, out);
                        img = "data:image/jpeg;base64," + android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP);
                    }
                    bmp.recycle();
                    event("snap", "{\"id\":" + id + (img != null ? ",\"img\":\"" + img + "\"" : "") + "}");
                }, ui);
            } catch (Exception e) { bmp.recycle(); event("snap", "{\"id\":" + id + "}"); }
        });
    }

    void property(String key, String value) {
        // a server that only lets some players in (the app remembered which): its streams under the same name
        // (2.0) playback speed, from the player's menu (0.5 to 2)
        if ("SPEED".equals(key)) {
            float v = 1f;
            try { v = Float.parseFloat(value); } catch (Exception e) { v = 1f; }
            final float sp = tunnel ? 1f : Math.max(0.25f, Math.min(4f, v));   // (2.0.1) tunneled playback keeps the normal speed
            ui.post(() -> { if (exo != null) exo.setPlaybackParameters(new PlaybackParameters(sp)); });
            return;
        }
        if ("FROM_START".equals(key)) {
            // "from,to": when the program began and ends (ms), or "1" when the page doesn't know
            long a = 0, b = 0;
            try { String[] p = value.split(","); if (p.length == 2) { a = Long.parseLong(p[0]); b = Long.parseLong(p[1]); } } catch (Exception e) { a = 0; b = 0; }
            final long from = a, to = b;
            ui.post(() -> { fromStart = true; airFrom = from; airTo = to; });
            return;
        }
        if ("BUFFER_MS".equals(key)) { try { cushionMs = Math.max(0, Math.min(20000, Integer.parseInt(value))); } catch (Exception e) { cushionMs = 0; } return; }
        if ("USER_AGENT".equals(key)) { String ua = value == null || value.isEmpty() ? UA : value; ui.post(() -> { if (http != null) http.setUserAgent(ua); }); return; }
        /* "the best quality from the start" (Samsung's ADAPTIVE_INFO STARTBITRATE=HIGHEST). (2.4) Until the stream makes
           it wait after its first picture: it held the highest quality for the whole video, never lower, and a weak
           Wi-Fi (a Fire TV Stick) waited again and again; ExoPlayer adapts from there (released while it waits anyway:
           a change of quality while it plays could make it wait) */
        if ("ADAPTIVE_INFO".equals(key) && value != null && value.contains("HIGHEST"))
            ui.post(() -> { if (selector != null && firstFrameAt == 0) { highestOnce = true; selector.setParameters(selector.buildUponParameters().setForceHighestSupportedBitrate(true)); } });
    }

    /* ---------- (2.4) what the page writes in its log (js/android.js "log") ---------- */
    private void log(String line) { event("log", JSONObject.quote(line)); }

    /* ---------- (2.4.2, #152) MP2 sound that the device's own decoder leaves silent (mp2/Mp2Guard.java) ---------- */
    private String audioTold = "";
    // which decoder plays an MP2 sound, once per video and decoder, for the log (a report says it at once)
    private void audioSaid() {
        Format f = exo != null ? exo.getAudioFormat() : null;
        String d = guard.decoderName();
        if (f == null || d.isEmpty() || !MimeTypes.AUDIO_MPEG_L2.equals(f.sampleMimeType)) return;
        String left = com.knikt.apltv.mp2.Mp2Guard.leftOut();
        String line = "MP2 sound: " + (guard.watching() ? "the device's decoder " + d + ", listened to" : "APL TV's own decoder")
                    + (left.isEmpty() ? "" : " (the device's " + left + " left out)");
        if (line.equals(audioTold)) return;
        audioTold = line;
        log(line);
    }
    private long mp2TickAt = 0;
    private void mp2Tick() {
        long now = android.os.SystemClock.elapsedRealtime(), dt = mp2TickAt == 0 ? 0 : Math.min(1000, now - mp2TickAt);
        mp2TickAt = now;
        Format af = exo.getAudioFormat();
        String said = af == null ? null : loud.tick(exo.isPlaying(), dt, describe(af) + (af.sampleRate > 0 ? " " + af.sampleRate + " Hz" : "") + ", decoder " + (guard.decoderName().isEmpty() ? "?" : guard.decoderName()));
        if (said != null) log(said);
        String r = guard.tick(exo.isPlaying(), dt);
        if (r == null) return;
        if (r.startsWith("switch: ")) {
            // the MP2 track goes to our decoder: the device's is no longer offered; same place in the stream, the picture goes on
            log("MP2 sound: the device's decoder " + r.substring(8) + ": APL TV's own decoder takes over");
            selector.again();
        } else log("MP2 sound: APL TV's own decoder gives the sound that " + r.substring(6) + " did not: it is left out on this device from now on");
    }
    /* A device MP2 decoder that fails (it can't start, or stops with an error): left out, the video started again with
       ours. Once per decoder: a second error is the page's to handle, as before. */
    private boolean mp2Rescue(PlaybackException e) {
        if (!(e instanceof androidx.media3.exoplayer.ExoPlaybackException) || exo == null || url == null) return false;
        androidx.media3.exoplayer.ExoPlaybackException x = (androidx.media3.exoplayer.ExoPlaybackException) e;
        if (x.type != androidx.media3.exoplayer.ExoPlaybackException.TYPE_RENDERER || x.rendererFormat == null
            || !MimeTypes.AUDIO_MPEG_L2.equals(x.rendererFormat.sampleMimeType)) return false;
        String name = null;
        Throwable c = e.getCause();
        if (c instanceof androidx.media3.exoplayer.mediacodec.MediaCodecDecoderException && ((androidx.media3.exoplayer.mediacodec.MediaCodecDecoderException) c).codecInfo != null)
            name = ((androidx.media3.exoplayer.mediacodec.MediaCodecDecoderException) c).codecInfo.name;
        else if (c instanceof androidx.media3.exoplayer.mediacodec.MediaCodecRenderer.DecoderInitializationException && ((androidx.media3.exoplayer.mediacodec.MediaCodecRenderer.DecoderInitializationException) c).codecInfo != null)
            name = ((androidx.media3.exoplayer.mediacodec.MediaCodecRenderer.DecoderInitializationException) c).codecInfo.name;
        if (name == null || !guard.failed(name)) return false;
        log("MP2 sound: the device's decoder " + name + " failed (" + e.getErrorCodeName() + "): APL TV's own decoder takes over");
        exo.prepare();
        return true;
    }
    /* (2.5.7, crash report #370) A chip's decoder that fails on a small old film: started again at the same place with
       Android's own decoder (VideoGuard.java). It can't play tunneled: this video plays without. */
    private final VideoGuard picture = new VideoGuard();
    private boolean videoRescue(PlaybackException e) {
        if (exo == null || url == null) return false;
        String why = picture.failed(e);
        if (why == null) return false;
        log("video: " + why);
        if (tunnel) selector.setParameters(selector.buildUponParameters().setTunnelingEnabled(false));
        exo.prepare();
        return true;
    }
    /* The sound's codec as the page names it (js/osd.js codecName). MP1, MP2 and MP3 are all "MPEG" to their type
       ("audio/mpeg-L2", "audio/mpeg"): the menu said "MPEG" for MP2 and the codec's code for AAC ("MP4A.40.2") */
    static String audioCodec(Format f) {
        String m = f.sampleMimeType;
        if (MimeTypes.AUDIO_MPEG_L2.equals(m)) return "mp2";
        if (MimeTypes.AUDIO_MPEG_L1.equals(m)) return "mp1";
        if (MimeTypes.AUDIO_MPEG.equals(m)) return "mp3";
        if (MimeTypes.AUDIO_AAC.equals(m)) return f.codecs != null && f.codecs.startsWith("mp4a.40.") ? f.codecs : "aac";     // HE-AAC: mp4a.40.5, 40.29
        return m != null ? m : f.codecs != null ? f.codecs : "";
    }
    private long openAt = 0, firstFrameAt = 0;
    private int rebuffers = 0;
    private boolean highestOnce = false;

    /* ---------- (2.4) Match Frame Rate ---------- */
    private volatile boolean rateWanted = false;   // this video's rate not known yet (read from its pictures' times)
    private final long[] pts = new long[40];
    private int ptsN = 0;
    private int modeBefore = -1;                   // the window's own preferred mode before a change (0: the system's), -1: none made
    private float rateNow = 0;
    // a screen with two refresh rates or more at its present size (an emulator, or a TV that keeps 60 Hz: the setting hides)
    static boolean canMatchRate(Activity a) {
        if (android.os.Build.VERSION.SDK_INT < 23) return false;
        try {
            android.view.Display d = a.getWindowManager().getDefaultDisplay();
            android.view.Display.Mode cur = d.getMode();
            java.util.Set<Integer> hz = new java.util.HashSet<>();
            for (android.view.Display.Mode m : d.getSupportedModes())
                if (m.getPhysicalWidth() == cur.getPhysicalWidth() && m.getPhysicalHeight() == cur.getPhysicalHeight()) hz.add(Math.round(m.getRefreshRate() * 100));
            return hz.size() > 1;
        } catch (Exception e) { return false; }
    }
    void matchRate(boolean on) {
        matchRate = on;
        ui.post(() -> { if (!on) { ui.removeCallbacks(rateBack); rateBack.run(); } });
    }
    // on the player's own thread, each picture: 40 in a row give the frame rate (the most common gap between two)
    private void ratePts(long us) {
        if (ptsN > 0 && us <= pts[ptsN - 1]) { ptsN = 0; }            // a jump back (a seek, a new stream): counted again
        pts[ptsN++] = us;
        if (ptsN < pts.length) return;
        rateWanted = false;
        long[] d = new long[pts.length - 1];
        for (int i = 1; i < pts.length; i++) d[i - 1] = pts[i] - pts[i - 1];
        java.util.Arrays.sort(d);
        long mid = d[d.length / 2];
        ptsN = 0;
        if (mid <= 0) return;
        final float fps = 1e6f / mid;
        ui.post(() -> rateFound(fps, "its pictures"));
    }
    private void rateFound(float fps, String from) {
        if (Looper.myLooper() != Looper.getMainLooper()) { ui.post(() -> rateFound(fps, from)); return; }
        rateWanted = false;
        if (!matchRate || url == null || android.os.Build.VERSION.SDK_INT < 23) return;
        float f = standardRate(fps);
        if (f <= 0 || Math.abs(f - rateNow) < 0.01f) return;
        rateNow = f;
        try {
            android.view.Display d = act.getWindowManager().getDefaultDisplay();
            android.view.Display.Mode cur = d.getMode();
            android.view.Display.Mode[] all = d.getSupportedModes();
            java.util.List<android.view.Display.Mode> same = new ArrayList<>();
            for (android.view.Display.Mode m : all) if (m.getPhysicalWidth() == cur.getPhysicalWidth() && m.getPhysicalHeight() == cur.getPhysicalHeight()) same.add(m);
            float[] rates = new float[same.size()];
            for (int i = 0; i < rates.length; i++) rates[i] = same.get(i).getRefreshRate();
            int k = pickRate(f, cur.getRefreshRate(), rates);
            String what = "frame rate " + Math.round(f * 1000) / 1000f + " fps (" + from + ")";
            if (k == -1) { log(what + ": the screen's " + Math.round(cur.getRefreshRate() * 100) / 100f + " Hz fits it"); return; }
            if (k == -2) { log(what + ": no refresh rate of this screen fits it (" + ratesText(rates) + " Hz)"); return; }
            android.view.Display.Mode to = same.get(k);
            android.view.WindowManager.LayoutParams lp = act.getWindow().getAttributes();
            if (modeBefore < 0) modeBefore = lp.preferredDisplayModeId;
            lp.preferredDisplayModeId = to.getModeId();
            act.getWindow().setAttributes(lp);
            log(what + ": screen at " + Math.round(to.getRefreshRate() * 100) / 100f + " Hz (was " + Math.round(cur.getRefreshRate() * 100) / 100f + " Hz)");
        } catch (Exception e) { log("frame rate: " + e.getMessage()); }
    }
    private final Runnable rateBack = this::rateHome;
    private void rateHome() {
        rateNow = 0;
        if (modeBefore < 0) return;
        try {
            android.view.WindowManager.LayoutParams lp = act.getWindow().getAttributes();
            lp.preferredDisplayModeId = modeBefore;
            act.getWindow().setAttributes(lp);
            log("frame rate: the screen's own refresh rate again");
        } catch (Exception ignored) {}
        modeBefore = -1;
    }
    private static String ratesText(float[] r) {
        StringBuilder b = new StringBuilder();
        for (float x : r) { if (b.length() > 0) b.append(", "); b.append(Math.round(x * 100) / 100f); }
        return b.toString();
    }
    // a measured rate to the one it surely is (23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60), or itself
    static float standardRate(float f) {
        float[] std = { 23.976f, 24f, 25f, 29.97f, 30f, 47.952f, 48f, 50f, 59.94f, 60f, 100f, 119.88f, 120f };
        float best = f, gap = Float.MAX_VALUE;
        for (float s : std) { float g = Math.abs(s - f) / s; if (g < gap) { gap = g; best = s; } }
        return gap < 0.015f ? best : (f > 1 && f < 121 ? f : 0);
    }
    /* Which refresh rate for a frame rate: -1 the screen's present one fits it (a whole multiple), -2 none of its rates
       fits, else the index in rates. 24 fps prefers 24 Hz (then 48, 120, 72); 25 and 30 prefer 50 and 60 Hz (a screen at
       25 or 30 Hz flickers, and the page drawn over the video would move by jerks); 50 and 60 their own. An exact rate
       (23.976 at 23.976 Hz) first, then a near one (23.976 at 24 Hz). */
    static int pickRate(float fps, float cur, float[] rates) {
        int[] order = fps < 24.5f ? new int[]{1, 2, 5, 3} : fps < 31f ? new int[]{2, 1, 4} : new int[]{1, 2};
        float[] tol = { 0.0006f, 0.0025f };
        for (float t : tol) {
            for (int k : order) if (Math.abs(cur - fps * k) / (fps * k) < t) return -1;
            for (int k : order) for (int i = 0; i < rates.length; i++) if (Math.abs(rates[i] - fps * k) / (fps * k) < t) return i;
        }
        return -2;
    }

    /* ---------- (2.4) 4K refused on this device (noUhd) ----------
       The tracks are known: a picture over 1080 lines was left out (an HD one of the same stream plays when it has one).
       None left: the page is told, the video given up (js/player.js, js/live.js take an HD copy of the channel) */
    private boolean uhdSaid = false;
    private void uhdCheck(Tracks t) {
        if (!noUhd || uhdSaid || exo == null) return;
        boolean any = false, chosen = false, big = false;
        String what = "";
        for (Tracks.Group g : t.getGroups()) {
            if (g.getType() != C.TRACK_TYPE_VIDEO) continue;
            for (int i = 0; i < g.length; i++) {
                Format f = g.getTrackFormat(i);
                if ((f.roleFlags & C.ROLE_FLAG_TRICK_PLAY) != 0) continue;
                any = true;
                if (g.isTrackSelected(i)) chosen = true;
                if (f.height > 1088 || f.width > 1920) { big = true; what = describe(f); }
            }
        }
        if (!any || chosen || !big) return;
        uhdSaid = true;
        log("4K is off on this device (it closed during a 4K picture): " + what + " not played");
        exo.stop();
        event("error", JSONObject.quote("UHD_BLOCKED FORMAT_UNSUPPORTED"));
    }

    /* ---------- tracks, in AVPlay's shape ---------- */
    private void readTracks() {
        if (exo == null) return;
        audio.clear(); text.clear(); video.clear();
        JSONArray all = new JSONArray(), cur = new JSONArray(), vids = new JSONArray();
        StringBuilder sum = new StringBuilder();
        boolean anyAudio = false, audioOk = false;
        String badAudio = "";
        // (2.4.2, #152) the sound that plays now, as its decoder gets it: the label of the chosen track (a playlist can say AAC for MP2)
        Format playing = exo.getAudioFormat();
        try {
            List<Tracks.Group> groups = exo.getCurrentTracks().getGroups();
            // (3.5, #152) a channel in HLS: ExoPlayer lists the one sound it was left with, its pieces have these
            List<TsSounds.Sound> inside = sounds.list();
            int heard = 0;
            for (Tracks.Group grp : groups) if (grp.getType() == C.TRACK_TYPE_AUDIO) heard += grp.length;
            soundsInside = inside.size() > 1 && heard == 1;
            for (int g = 0; g < groups.size(); g++) {
                Tracks.Group grp = groups.get(g);
                int type = grp.getType();
                if (type != C.TRACK_TYPE_AUDIO && type != C.TRACK_TYPE_TEXT && type != C.TRACK_TYPE_VIDEO) continue;
                // the log line: every track, with what this device can play
                for (int i = 0; i < grp.length; i++) {
                    Format f = grp.getTrackFormat(i);
                    boolean ok = grp.isTrackSupported(i, true);
                    if (sum.length() > 0) sum.append(", ");
                    sum.append(type == C.TRACK_TYPE_VIDEO ? "video " : type == C.TRACK_TYPE_AUDIO ? "audio " : "text ").append(describe(f));
                    if (!ok && type != C.TRACK_TYPE_TEXT) sum.append(" (not supported here)");
                    if (type == C.TRACK_TYPE_AUDIO) { anyAudio = true; if (ok) audioOk = true; else if (badAudio.isEmpty()) badAudio = shortName(f.sampleMimeType); }
                }
                // the qualities of the picture (a stream with several): for the Quality button
                if (type == C.TRACK_TYPE_VIDEO) for (int i = 0; i < grp.length; i++) {
                    if (!grp.isTrackSupported(i, true)) continue;
                    Format f = grp.getTrackFormat(i);
                    // an HLS I-frame playlist (EXT-X-I-FRAME-STREAM-INF) is for previews while seeking, not a quality (#72)
                    if ((f.roleFlags & C.ROLE_FLAG_TRICK_PLAY) != 0) continue;
                    JSONObject q = new JSONObject();
                    q.put("index", video.size()); q.put("w", f.width); q.put("h", f.height); q.put("bitrate", f.bitrate > 0 ? f.bitrate : 0);
                    video.add(new int[]{g, i});
                    vids.put(q);
                }
                if (type == C.TRACK_TYPE_AUDIO && soundsInside) {
                    TsSounds.Sound on = sounds.playing();
                    for (int i = 0; i < inside.size(); i++) {
                        TsSounds.Sound x = inside.get(i);
                        boolean here = on != null && on.pid == x.pid;
                        JSONObject extra = new JSONObject();
                        extra.put("language", x.lang);
                        extra.put("fourCC", here && playing != null ? audioCodec(playing) : x.codec);
                        extra.put("channels", here && playing != null && playing.channelCount > 0 ? String.valueOf(playing.channelCount) : "");
                        JSONObject t = new JSONObject();
                        t.put("index", i); t.put("type", "AUDIO"); t.put("extra_info", extra.toString());
                        all.put(t);
                        if (here) cur.put(t);
                        sum.append(i == 0 ? " (HLS, " + inside.size() + " sounds inside: " : ", ").append(x.lang.isEmpty() ? "?" : x.lang).append(' ').append(shortName(x.codec)).append(here ? " plays" : "");
                    }
                    sum.append(')');
                    continue;
                }
                for (int i = 0; i < grp.length; i++) {
                    // A track beyond what the decoder announces (4K HEVC on a small device) can still be the
                    // one that plays: keep it when it is selected
                    if (!grp.isTrackSupported(i, true) && !grp.isTrackSelected(i) && type != C.TRACK_TYPE_TEXT) continue;
                    Format f = grp.getTrackFormat(i);
                    JSONObject extra = new JSONObject();
                    String kind; int index;
                    if (type == C.TRACK_TYPE_AUDIO) { kind = "AUDIO"; index = audio.size(); audio.add(new int[]{g, i}); }
                    else if (type == C.TRACK_TYPE_TEXT) { kind = "TEXT"; index = text.size(); text.add(new int[]{g, i}); }
                    else { kind = "VIDEO"; index = 0; }
                    extra.put("language", f.language != null ? f.language : "");
                    // (2.4.2, #152) a sound's own codec (MP2, MP3, AAC...), the one that plays for the chosen track
                    if (type == C.TRACK_TYPE_AUDIO) extra.put("fourCC", audioCodec(playing != null && grp.isTrackSelected(i) ? playing : f));
                    else extra.put("fourCC", f.codecs != null ? f.codecs : (f.sampleMimeType != null ? f.sampleMimeType : ""));
                    if (type == C.TRACK_TYPE_AUDIO) extra.put("channels", f.channelCount > 0 ? String.valueOf(f.channelCount) : "");
                    if (type == C.TRACK_TYPE_VIDEO) {
                        extra.put("Width", f.width); extra.put("Height", f.height);
                        extra.put("FrameRate", f.frameRate > 0 ? String.valueOf(Math.round(f.frameRate)) : "");
                        extra.put("Bit_rate", f.bitrate > 0 ? String.valueOf(f.bitrate) : "");
                    }
                    if (f.label != null) extra.put("label", f.label);
                    JSONObject t = new JSONObject();
                    t.put("index", index); t.put("type", kind); t.put("extra_info", extra.toString());
                    if (type != C.TRACK_TYPE_VIDEO) all.put(t);
                    if (grp.isTrackSelected(i)) cur.put(t);
                }
            }
        } catch (Exception ignored) {}
        tracksJson = all.toString();
        currentJson = cur.toString();
        try { JSONObject v = new JSONObject(); v.put("override", videoOverride); v.put("list", vids); videoJson = v.toString(); } catch (Exception ignored) {}
        String s = sum.toString();
        if (s.length() > 0 && !s.equals(lastSummary)) {
            lastSummary = s;
            try {
                JSONObject o = new JSONObject();
                o.put("tracks", s.length() > 600 ? s.substring(0, 600) + "…" : s);
                o.put("noAudio", anyAudio && !audioOk ? badAudio : "");
                event("info", o.toString());
            } catch (Exception ignored) {}
        }
    }
    private String lastSummary = "";
    private boolean soundsInside = false;
    private static String describe(Format f) {
        StringBuilder b = new StringBuilder(shortName(f.sampleMimeType));
        if (f.codecs != null) b.append(" ").append(f.codecs);
        if (f.width > 0) b.append(" ").append(f.width).append("x").append(f.height);
        if (f.channelCount > 0) b.append(" ").append(f.channelCount).append("ch");
        if (f.language != null) b.append(" ").append(f.language);
        return b.toString();
    }
    /* "audio/vnd.dts.hd" → "DTS-HD": the name people know */
    private static String shortName(String mime) {
        if (mime == null) return "?";
        switch (mime) {
            case MimeTypes.AUDIO_AC3: return "AC3";
            case MimeTypes.AUDIO_E_AC3: case MimeTypes.AUDIO_E_AC3_JOC: return "E-AC3";
            case MimeTypes.AUDIO_AC4: return "AC4";
            case MimeTypes.AUDIO_DTS: return "DTS";
            case MimeTypes.AUDIO_DTS_HD: return "DTS-HD";
            case MimeTypes.AUDIO_DTS_EXPRESS: return "DTS Express";
            case MimeTypes.AUDIO_TRUEHD: return "TrueHD";
            case MimeTypes.AUDIO_AAC: return "AAC";
            case MimeTypes.AUDIO_MPEG: return "MP3";
            case MimeTypes.AUDIO_MPEG_L2: return "MP2";        // (2.4.2) "mpeg-L2" before
            case MimeTypes.AUDIO_MPEG_L1: return "MP1";
            case MimeTypes.AUDIO_OPUS: return "Opus";
            case MimeTypes.AUDIO_FLAC: return "FLAC";
            case MimeTypes.VIDEO_H265: return "HEVC";
            case MimeTypes.VIDEO_H264: return "H.264";
            case MimeTypes.VIDEO_AV1: return "AV1";
            case MimeTypes.VIDEO_VP9: return "VP9";
            case MimeTypes.VIDEO_MPEG2: return "MPEG-2";
            default: return mime.replaceFirst("^[a-z]+/", "");
        }
    }
    /* Stream Info (the page asks once a second while it shows it): the picture, the sound, the connection */
    private void readStats() {
        if (exo == null) return;
        try {
            JSONObject o = new JSONObject();
            Format v = exo.getVideoFormat(), a = exo.getAudioFormat();
            if (v != null) {
                o.put("w", v.width); o.put("h", v.height);
                if (v.frameRate > 0) o.put("fps", v.frameRate);
                o.put("vcodec", v.codecs != null ? v.codecs : (v.sampleMimeType != null ? v.sampleMimeType : ""));
                if (v.bitrate > 0) o.put("vbitrate", v.bitrate);
                if (v.colorInfo != null) {
                    if (v.colorInfo.colorTransfer == C.COLOR_TRANSFER_ST2084) o.put("hdr", MimeTypes.VIDEO_DOLBY_VISION.equals(v.sampleMimeType) ? "Dolby Vision" : "HDR10");
                    else if (v.colorInfo.colorTransfer == C.COLOR_TRANSFER_HLG) o.put("hdr", "HLG");
                    // (2.5) the file says it is SDR (a title that says HDR over an SDR file: js/quality.js)
                    else o.put("sdr", true);
                }
            }
            if (a != null) {
                o.put("acodec", audioCodec(a));     // (2.4.2, #152) MP2 or MP3, not "MPEG" for both
                if (a.channelCount > 0) o.put("channels", a.channelCount);
                if (a.sampleRate > 0) o.put("rate", a.sampleRate);
                if (a.bitrate > 0) o.put("abitrate", a.bitrate);
                Integer db = loud.now();                 // (3.4, #152)
                if (db != null) o.put("level", db);
            }
            if (meter != null) o.put("bandwidth", meter.getBitrateEstimate());
            o.put("buffered", exo.getTotalBufferedDuration() / 1000.0);
            DecoderCounters dc = exo.getVideoDecoderCounters();
            if (dc != null) { dc.ensureUpdated(); o.put("dropped", dc.droppedBufferCount); o.put("frames", dc.renderedOutputBufferCount); }
            statsJson = o.toString();
        } catch (Exception ignored) {}
    }
    String stats() {
        if (System.currentTimeMillis() - statsWanted > 4000) ui.post(this::readStats);
        statsWanted = System.currentTimeMillis();
        return statsJson;
    }
    String videoJson() { return videoJson; }
    /* One quality of the picture (index in the list), or -1: automatic again */
    void selectVideo(int index) {
        ui.post(() -> {
            if (exo == null) return;
            if (index < 0 || index >= video.size()) {
                videoOverride = -1;
                exo.setTrackSelectionParameters(exo.getTrackSelectionParameters().buildUpon().clearOverridesOfType(C.TRACK_TYPE_VIDEO).build());
            } else {
                int[] gi = video.get(index);
                Tracks.Group grp = exo.getCurrentTracks().getGroups().get(gi[0]);
                videoOverride = index;
                exo.setTrackSelectionParameters(exo.getTrackSelectionParameters().buildUpon()
                    .setOverrideForType(new TrackSelectionOverride(grp.getMediaTrackGroup(), gi[1])).build());
            }
        });
    }
    String tracksJson() { return tracksJson; }
    String currentJson() { return currentJson; }
    void select(String type, int index) {
        ui.post(() -> {
            if (exo == null) return;
            if ("AUDIO".equals(type) && soundsInside) {                     // (3.5, #152) another sound of a channel in HLS: from its next pieces
                if (!sounds.pick(index)) return;
                MediaItem it = exo.getCurrentMediaItem();
                if (it == null) return;
                log("another sound of this HLS stream: it starts again with it");
                firstFrameAt = 0; openAt = android.os.SystemClock.elapsedRealtime();
                if (exo.isCurrentMediaItemLive() && !fromStart) exo.setMediaItem(it); else exo.setMediaItem(it, exo.getCurrentPosition());   // a replay stays where it is
                exo.prepare();
                return;
            }
            List<int[]> list = "AUDIO".equals(type) ? audio : text;
            if (index < 0 || index >= list.size()) return;
            int[] gi = list.get(index);
            Tracks.Group grp = exo.getCurrentTracks().getGroups().get(gi[0]);
            exo.setTrackSelectionParameters(exo.getTrackSelectionParameters().buildUpon()
                .setTrackTypeDisabled(grp.getType(), false)
                .setOverrideForType(new TrackSelectionOverride(grp.getMediaTrackGroup(), gi[1])).build());
        });
    }
    void subtitles(boolean on) {
        ui.post(() -> { if (exo != null) exo.setTrackSelectionParameters(exo.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, !on).build()); });
    }

    /* The app in the background: the picture waits (a channel starts again live when it comes back) */
    /* (2.0.1) Tunneled playback on or off (Settings > Playback): from the next video, and the one playing now */
    void tunneling(boolean on) {
        ui.post(() -> {
            tunnel = on;
            if (selector != null) selector.setParameters(selector.buildUponParameters().setTunnelingEnabled(on));
            if (on && exo != null) exo.setPlaybackParameters(PlaybackParameters.DEFAULT);
        });
    }
    /* Whether a video decoder of this device can play tunneled (H.264 or HEVC): the setting shows only there */
    static boolean canTunnel() {
        try {
            if (android.os.Build.VERSION.SDK_INT < 21) return false;
            for (android.media.MediaCodecInfo i : new android.media.MediaCodecList(android.media.MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
                if (i.isEncoder()) continue;
                for (String t : i.getSupportedTypes()) {
                    if (!"video/avc".equalsIgnoreCase(t) && !"video/hevc".equalsIgnoreCase(t)) continue;
                    if (i.getCapabilitiesForType(t).isFeatureSupported(android.media.MediaCodecInfo.CodecCapabilities.FEATURE_TunneledPlayback)) return true;
                }
            }
        } catch (Exception e) { /* unknown: not offered */ }
        return false;
    }

    void suspend() { ui.post(() -> { if (exo == null || suspended) return; suspended = true; wasPlaying = exo.getPlayWhenReady() || waiting; waiting = false; exo.setPlayWhenReady(false); letGo(); soundCheck(); }); }
    /* (2.5.7) Amazon's version: out of the screen, the decoders go back to the device (Fire TV's rules, 1.3), and the video
       is read again from the same place on return; a channel whose place is gone by then starts at live (onPlayerError) */
    private boolean gone = false;
    private void letGo() { if (always && exo.getPlaybackState() != androidx.media3.common.Player.STATE_IDLE) { gone = true; exo.stop(); } }
    private void takeBack() { if (gone && url != null) exo.prepare(); gone = false; }
    void restore() { ui.post(() -> { if (exo == null || !suspended) return; suspended = false; takeBack(); if (wasPlaying) exo.setPlayWhenReady(true); }); }
    void release() { ui.removeCallbacks(ticker); if (focus != null) focus.drop(); if (exo != null) { exo.release(); exo = null; } }
}

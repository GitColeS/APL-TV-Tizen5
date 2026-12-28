package com.knikt.apltv.fx;

import androidx.media3.common.C;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.audio.BaseAudioProcessor;
import androidx.media3.common.util.UnstableApi;

import java.nio.ByteBuffer;

/* (2.5) Channel Volume and Night Mode in ExoPlayer's sound path (js/audiofx.js sets it through MainActivity.audioFx).
   Only PCM goes through it (16 bits or float). Dolby, DTS or anything else sent on as it is (HDMI passthrough) is not configured here
   (onConfigure gives NOT_SET: the processor stays out of the way) and `pcm` says so, so the page shows no row for it. */
@UnstableApi
public final class FxProcessor extends BaseAudioProcessor {
    public static volatile int centiDb = 0, mode = 0;
    public static volatile boolean pcm = true;
    private FxDsp dsp;
    private int enc, chans, rate;
    private float[] tmp = new float[0];
    private int lastDb = Integer.MIN_VALUE, lastMode = -1;

    @Override protected AudioFormat onConfigure(AudioFormat in) throws UnhandledAudioFormatException {
        if (in.encoding != C.ENCODING_PCM_16BIT && in.encoding != C.ENCODING_PCM_FLOAT) { pcm = false; return AudioFormat.NOT_SET; }
        pcm = true; enc = in.encoding; chans = in.channelCount; rate = in.sampleRate;
        dsp = new FxDsp(chans, in.sampleRate);
        lastDb = Integer.MIN_VALUE;
        return in;
    }
    @Override public void queueInput(ByteBuffer input) {
        int n = input.remaining();
        if (n == 0) return;
        if (dsp == null) { replaceOutputBuffer(n).put(input).flip(); return; }
        if (lastDb != centiDb || lastMode != mode) { lastDb = centiDb; lastMode = mode; dsp.set(lastDb, lastMode); }
        ByteBuffer out = replaceOutputBuffer(n);
        if (dsp.idle()) { out.put(input).flip(); return; }
        int per = enc == C.ENCODING_PCM_FLOAT ? 4 : 2, frames = n / (per * chans), samples = frames * chans;
        if (tmp.length < samples) tmp = new float[samples];
        int start = input.position();
        if (enc == C.ENCODING_PCM_FLOAT) for (int i = 0; i < samples; i++) tmp[i] = input.getFloat(start + i * 4);
        else for (int i = 0; i < samples; i++) tmp[i] = input.getShort(start + i * 2) / 32768f;
        dsp.process(tmp, 0, frames);
        if (enc == C.ENCODING_PCM_FLOAT) for (int i = 0; i < samples; i++) out.putFloat(tmp[i]);
        else for (int i = 0; i < samples; i++) { float v = tmp[i] * 32768f; out.putShort((short) (v > 32767f ? 32767 : v < -32768f ? -32768 : Math.round(v))); }
        input.position(start + samples * per);
        out.flip();
    }
    @Override protected void onReset() { dsp = null; }
    @Override protected void onFlush() { if (dsp != null && chans > 0) { dsp = new FxDsp(chans, rate); lastDb = Integer.MIN_VALUE; } }
}

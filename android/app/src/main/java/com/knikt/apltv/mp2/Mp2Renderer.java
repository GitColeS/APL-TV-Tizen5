package com.knikt.apltv.mp2;

import android.os.Handler;

import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.common.util.Util;
import androidx.media3.decoder.CryptoConfig;
import androidx.media3.decoder.DecoderException;
import androidx.media3.decoder.DecoderInputBuffer;
import androidx.media3.decoder.SimpleDecoder;
import androidx.media3.decoder.SimpleDecoderOutputBuffer;
import androidx.media3.exoplayer.audio.AudioRendererEventListener;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DecoderAudioRenderer;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/* (2.0, #33) The sound of channels in MPEG audio Layer II (MP2, common on channels taken from satellite) on devices with
   no decoder for it (a Fire TV Stick 4K Plus: "this device cannot play the sound of this video (mpeg-L2)"). Our own
   decoder (Mp2Decoder, written from the MPEG-1 standard, no outside code) turned into 16-bit PCM for the player.
   Player.java puts this renderer AFTER the device's own: a device that has an MP2 decoder keeps using it. */
@UnstableApi
public final class Mp2Renderer extends DecoderAudioRenderer<Mp2Renderer.Dec> {
    public Mp2Renderer(Handler handler, AudioRendererEventListener listener, AudioSink sink) { this(handler, listener, sink, null); }
    /* (2.4.2, #152) Development builds (Mp2Guard.fake 3): a stand-in for a device's MP2 decoder that gives only silence,
       put before the device's and ours, under that name: the MP2 guard must hear it and move the sound to ours */
    private final String standIn;
    public Mp2Renderer(Handler handler, AudioRendererEventListener listener, AudioSink sink, String standIn) { super(handler, listener, sink); this.standIn = standIn; }

    @Override public String getName() { return standIn != null ? standIn : Mp2Guard.OURS; }

    @Override protected int supportsFormatInternal(Format format) {
        if (!MimeTypes.AUDIO_MPEG_L2.equals(format.sampleMimeType)) return C.FORMAT_UNSUPPORTED_TYPE;
        if (standIn != null && Mp2Guard.leaveOut(standIn)) return C.FORMAT_UNSUPPORTED_SUBTYPE;
        int ch = format.channelCount > 0 ? format.channelCount : 2, rate = format.sampleRate > 0 ? format.sampleRate : 48000;
        if (!sinkSupportsFormat(Util.getPcmFormat(C.ENCODING_PCM_16BIT, ch, rate))) return C.FORMAT_UNSUPPORTED_SUBTYPE;
        return C.FORMAT_HANDLED;
    }

    @Override protected Dec createDecoder(Format format, CryptoConfig cryptoConfig) {
        android.util.Log.i("APLTV", "MP2 sound: " + (standIn != null ? "the stand-in " + standIn : "APL TV's own decoder") + " (" + format.channelCount + " ch, " + format.sampleRate + " Hz)");
        return new Dec(format, standIn);
    }

    @Override protected Format getOutputFormat(Dec d) {
        return Util.getPcmFormat(C.ENCODING_PCM_16BIT, d.channels > 0 ? d.channels : Math.max(1, d.inChannels), d.rate > 0 ? d.rate : d.inRate);
    }

    /* One input buffer = what the TS reader gives: one Layer II frame (sometimes more); all of it decoded, in order */
    static final class Dec extends SimpleDecoder<DecoderInputBuffer, SimpleDecoderOutputBuffer, DecoderException> {
        private final Mp2Decoder mp2 = new Mp2Decoder();
        private final short[] pcm = new short[1152 * 2];
        private byte[] in = new byte[4096];
        final int inChannels, inRate;
        volatile int channels, rate;
        private boolean told;
        private final String standIn;

        Dec(Format f, String standIn) {
            super(new DecoderInputBuffer[16], new SimpleDecoderOutputBuffer[16]);
            inChannels = f.channelCount; inRate = f.sampleRate;
            this.standIn = standIn;
            setInitialInputBufferSize(4096);
        }
        @Override public String getName() { return standIn != null ? standIn : Mp2Guard.OURS; }
        @Override protected DecoderInputBuffer createInputBuffer() { return new DecoderInputBuffer(DecoderInputBuffer.BUFFER_REPLACEMENT_MODE_NORMAL); }
        @Override protected SimpleDecoderOutputBuffer createOutputBuffer() { return new SimpleDecoderOutputBuffer(this::releaseOutputBuffer); }
        @Override protected DecoderException createUnexpectedDecodeException(Throwable e) { return new DecoderException("MP2 decoding", e); }

        @Override protected DecoderException decode(DecoderInputBuffer input, SimpleDecoderOutputBuffer output, boolean reset) {
            if (reset) mp2.reset();                                          // after a seek or a new channel
            ByteBuffer data = input.data;
            int len = data == null ? 0 : data.remaining();
            if (len > in.length) in = new byte[len];
            if (len > 0) data.get(in, 0, len);
            // decoded first into a list of frames' samples, then written once into the output buffer
            int off = 0, total = 0;
            short[][] parts = new short[8][];
            int[] counts = new int[8];
            int n = 0;
            while (off + 4 <= len) {
                int fl = Mp2Decoder.frameLength(in, off);
                if (fl <= 0 || off + fl > len) { off++; continue; }               // not on a frame: find the next one
                int got = mp2.decodeFrame(in, off, fl, pcm);
                off += fl;
                if (got <= 0) continue;
                channels = mp2.getChannels(); rate = mp2.getSampleRate();
                if (n == parts.length) { parts = java.util.Arrays.copyOf(parts, n * 2); counts = java.util.Arrays.copyOf(counts, n * 2); }
                parts[n] = java.util.Arrays.copyOf(pcm, got); counts[n] = got; total += got; n++;
            }
            if (!told && total > 0) {                                        // the log says once that real sound came out
                int peak = 0;
                for (int i = 0; i < n; i++) for (int j = 0; j < counts[i]; j++) peak = Math.max(peak, Math.abs(parts[i][j]));
                if (peak > 0) { told = true; android.util.Log.i("APLTV", "MP2 sound: first samples decoded, peak " + peak + " of 32767"); }
            }
            ByteBuffer out = output.init(input.timeUs, total * 2);
            out.order(ByteOrder.nativeOrder());
            for (int i = 0; i < n; i++) for (int j = 0; j < counts[i]; j++) out.putShort(standIn != null ? 0 : parts[i][j]);
            out.flip();
            return null;
        }
    }
}

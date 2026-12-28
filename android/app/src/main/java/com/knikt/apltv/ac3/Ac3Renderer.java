package com.knikt.apltv.ac3;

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

/* (2.4) Dolby Digital (AC-3) and Dolby Digital Plus (E-AC-3, Atmos streams by their 5.1 core) on devices with no
   decoder for them and no HDMI passthrough: films and channels played with no sound on many phones and boxes (Reddit,
   #96). Our own decoder (Ac3Decoder, written from the published standard, no outside code) turned into 16-bit PCM.
   Player.java puts this renderer AFTER the device's own: a device that decodes Dolby, or sends it as is to an amplifier
   over HDMI, keeps doing so. Stereo, or 5.1 when the device's HDMI output takes 6 channels of PCM. */
@UnstableApi
public final class Ac3Renderer extends DecoderAudioRenderer<Ac3Renderer.Dec> {
    private final boolean multichannel;

    public Ac3Renderer(Handler handler, AudioRendererEventListener listener, AudioSink sink, boolean multichannel) {
        super(handler, listener, sink);
        this.multichannel = multichannel;
    }

    @Override public String getName() { return "APL TV AC3"; }

    static boolean isDolby(String mime) {
        return MimeTypes.AUDIO_AC3.equals(mime) || MimeTypes.AUDIO_E_AC3.equals(mime) || MimeTypes.AUDIO_E_AC3_JOC.equals(mime);
    }

    @Override protected int supportsFormatInternal(Format format) {
        if (!isDolby(format.sampleMimeType)) return C.FORMAT_UNSUPPORTED_TYPE;
        int rate = format.sampleRate > 0 ? format.sampleRate : 48000;
        if (!sinkSupportsFormat(Util.getPcmFormat(C.ENCODING_PCM_16BIT, outChannels(format), rate))) return C.FORMAT_UNSUPPORTED_SUBTYPE;
        return C.FORMAT_HANDLED;
    }

    // 5.1 only for a stream with more than 2 channels, to an output that takes them; stereo (Lo/Ro downmix) otherwise
    private int outChannels(Format f) { return multichannel && f.channelCount > 2 ? 6 : 2; }

    /* An HDMI output whose screen or amplifier says it takes 6 channels of PCM or more. Phones, boxes on a TV's
       speakers and Bluetooth get stereo: a 5.1 PCM track left to Android's own downmix can lose the dialogue. */
    public static boolean multichannelOutput(android.content.Context c) {
        if (android.os.Build.VERSION.SDK_INT < 23) return false;
        try {
            android.media.AudioManager am = (android.media.AudioManager) c.getSystemService(android.content.Context.AUDIO_SERVICE);
            for (android.media.AudioDeviceInfo d : am.getDevices(android.media.AudioManager.GET_DEVICES_OUTPUTS)) {
                int t = d.getType();
                boolean hdmi = t == android.media.AudioDeviceInfo.TYPE_HDMI || t == android.media.AudioDeviceInfo.TYPE_HDMI_ARC
                        || (android.os.Build.VERSION.SDK_INT >= 31 && t == android.media.AudioDeviceInfo.TYPE_HDMI_EARC);
                if (!hdmi) continue;
                for (int n : d.getChannelCounts()) if (n >= 6) return true;
            }
        } catch (RuntimeException e) {
            // no answer from the audio service: stereo
        }
        return false;
    }

    @Override protected Dec createDecoder(Format format, CryptoConfig cryptoConfig) {
        int out = outChannels(format);
        android.util.Log.i("APLTV", "AC3 sound: APL TV's own decoder (" + format.sampleMimeType + ", " + format.channelCount + " ch, "
                + format.sampleRate + " Hz, played as " + (out == 6 ? "5.1" : "stereo") + ")");
        return new Dec(format, out);
    }

    @Override protected Format getOutputFormat(Dec d) {
        return Util.getPcmFormat(C.ENCODING_PCM_16BIT, d.out, d.rate > 0 ? d.rate : d.inRate);
    }

    /* One input buffer = one syncframe from the extractor (sometimes more, an E-AC-3 independent frame with its
       dependent one): all of it decoded, in order. A damaged frame gives silence, the next one plays again. */
    static final class Dec extends SimpleDecoder<DecoderInputBuffer, SimpleDecoderOutputBuffer, DecoderException> {
        private final Ac3Decoder ac3 = new Ac3Decoder();
        private final short[] pcm;
        private short[] all;
        private byte[] in = new byte[Ac3Decoder.MAX_FRAME_BYTES * 2];
        final int out, inRate;
        volatile int rate;
        private boolean told;
        private int badTold;

        Dec(Format f, int outChannels) {
            super(new DecoderInputBuffer[16], new SimpleDecoderOutputBuffer[16]);
            out = outChannels;
            inRate = f.sampleRate > 0 ? f.sampleRate : 48000;
            ac3.setOutputChannels(out);
            pcm = new short[Ac3Decoder.MAX_SAMPLES * out];
            all = new short[Ac3Decoder.MAX_SAMPLES * out * 2];
            setInitialInputBufferSize(Ac3Decoder.MAX_FRAME_BYTES);
        }
        @Override public String getName() { return "APL TV AC3"; }
        @Override protected DecoderInputBuffer createInputBuffer() { return new DecoderInputBuffer(DecoderInputBuffer.BUFFER_REPLACEMENT_MODE_NORMAL); }
        @Override protected SimpleDecoderOutputBuffer createOutputBuffer() { return new SimpleDecoderOutputBuffer(this::releaseOutputBuffer); }
        @Override protected DecoderException createUnexpectedDecodeException(Throwable e) { return new DecoderException("AC3 decoding", e); }

        @Override protected DecoderException decode(DecoderInputBuffer input, SimpleDecoderOutputBuffer output, boolean reset) {
            if (reset) ac3.reset();                                          // after a seek or a new channel
            ByteBuffer data = input.data;
            int len = data == null ? 0 : data.remaining();
            if (len > in.length) in = new byte[len];
            if (len > 0) data.get(in, 0, len);
            int off = 0, total = 0;
            while (off + 6 <= len) {
                int fl = Ac3Decoder.frameLength(in, off, len - off);
                if (fl <= 0 || off + fl > len) { off++; continue; }               // not on a frame: find the next one
                int got = ac3.decodeFrame(in, off, len - off, pcm);
                off += fl;
                if (got <= 0) continue;
                rate = ac3.getSampleRate();
                if (total + got > all.length) all = java.util.Arrays.copyOf(all, (total + got) * 2);
                System.arraycopy(pcm, 0, all, total, got);
                total += got;
            }
            if (!told && total > 0) {                                        // the log says once that real sound came out
                int peak = 0;
                for (int i = 0; i < total; i++) peak = Math.max(peak, Math.abs(all[i]));
                if (peak > 0) {
                    told = true;
                    android.util.Log.i("APLTV", "AC3 sound: first samples decoded, " + (ac3.isEac3() ? "E-AC-3 " : "AC-3 ")
                            + ac3.getStreamChannels() + " ch at " + ac3.getSampleRate() + " Hz, peak " + peak + " of 32767");
                }
            }
            if (ac3.framesBad > badTold && (badTold == 0 || ac3.framesBad >= badTold * 2)) {     // 1, 2, 4, 8... not every frame
                badTold = ac3.framesBad;
                android.util.Log.w("APLTV", "AC3 sound: " + badTold + " damaged frame(s) played as silence");
            }
            ByteBuffer o = output.init(input.timeUs, total * 2);
            o.order(ByteOrder.nativeOrder());
            o.asShortBuffer().put(all, 0, total);
            o.position(total * 2);
            o.flip();
            return null;
        }
    }
}

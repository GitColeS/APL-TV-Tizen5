import com.knikt.apltv.mp2.Mp2Decoder;

import java.io.BufferedOutputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Paths;

/**
 * Desktop check of the app's MP2 decoder: splits a raw .mp2 file into frames with
 * Mp2Decoder.frameLength, decodes them all, writes interleaved s16le PCM and prints the speed.
 *
 *   javac -d out ../../android/app/src/main/java/com/knikt/apltv/mp2/Mp2Decoder.java Mp2Check.java
 *   java -cp out Mp2Check in.mp2 out.raw [timed passes, default 20]
 *
 * Compare out.raw with: ffmpeg -i in.mp2 -f s16le -acodec pcm_s16le ref.raw
 */
public final class Mp2Check {
    public static void main(String[] args) throws IOException {
        if (args.length < 2) {
            System.err.println("usage: Mp2Check in.mp2 out.raw [passes]");
            System.exit(2);
        }
        byte[] data = Files.readAllBytes(Paths.get(args[0]));
        int passes = args.length > 2 ? Integer.parseInt(args[2]) : 20;
        Mp2Decoder dec = new Mp2Decoder();
        short[] pcm = new short[2 * Mp2Decoder.SAMPLES_PER_FRAME];

        // First pass: decode and write the PCM, counting frames, broken frames and skipped bytes.
        int frames = 0, broken = 0, skipped = 0;
        long samplesPerCh = 0;
        int rate = 0, chans = 0;
        byte[] bytes = new byte[pcm.length * 2];
        try (OutputStream os = new BufferedOutputStream(new FileOutputStream(args[1]), 1 << 16)) {
            int off = 0;
            while (off + 4 <= data.length) {
                int len = Mp2Decoder.frameLength(data, off);
                if (len < 0 || off + len > data.length) { off++; skipped++; continue; } // resync
                int n = dec.decodeFrame(data, off, data.length - off, pcm);
                off += len;
                if (n < 0) { broken++; continue; }
                frames++;
                rate = dec.getSampleRate();
                chans = dec.getChannels();
                samplesPerCh += n / chans;
                for (int i = 0; i < n; i++) {
                    bytes[2 * i] = (byte) pcm[i];
                    bytes[2 * i + 1] = (byte) (pcm[i] >> 8);
                }
                os.write(bytes, 0, 2 * n);
            }
        }
        double seconds = rate > 0 ? (double) samplesPerCh / rate : 0;
        System.out.printf(java.util.Locale.ROOT, "%s: %d frames, %d broken, %d bytes skipped, %d Hz, %d ch, %.2f s of audio%n",
                args[0], frames, broken, skipped, rate, chans, seconds);

        // Timed passes over the whole file (decode only, no file output); the first ones warm the JIT.
        double best = Double.MAX_VALUE, total = 0;
        int warm = Math.min(5, passes);
        for (int p = 0; p < warm + passes; p++) {
            Mp2Decoder d = new Mp2Decoder();
            long t0 = System.nanoTime();
            int off = 0;
            while (off + 4 <= data.length) {
                int len = Mp2Decoder.frameLength(data, off);
                if (len < 0 || off + len > data.length) { off++; continue; }
                d.decodeFrame(data, off, data.length - off, pcm);
                off += len;
            }
            double s = (System.nanoTime() - t0) / 1e9;
            if (p >= warm) { total += s; best = Math.min(best, s); }
        }
        if (passes > 0 && seconds > 0) {
            double avg = total / passes;
            System.out.printf(java.util.Locale.ROOT, "decode time: avg %.2f ms, best %.2f ms -> %.0fx real time (avg), %.0fx (best)%n",
                    avg * 1e3, best * 1e3, seconds / avg, seconds / best);
        }
    }
}

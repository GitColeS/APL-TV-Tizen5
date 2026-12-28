import com.knikt.apltv.ac3.Ac3Decoder;

import java.io.BufferedOutputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Locale;

/**
 * (2.4) Desktop check of the app's AC-3 / E-AC-3 decoder: splits a raw .ac3 or .eac3 file into syncframes with
 * Ac3Decoder.frameLength, decodes them all, writes interleaved s16le PCM, prints the speed and, given a reference
 * PCM file of the same layout, the difference to it.
 *
 *   javac -d out ../../android/app/src/main/java/com/knikt/apltv/ac3/*.java Ac3Check.java
 *   java -cp out Ac3Check in.ac3 out.raw [2|6 output channels] [ref.raw] [timed passes, default 20]
 *
 * A reference from any decoder used as a tool, for example:
 *   ffmpeg -i in.ac3 -ac 2 -f s16le ref.raw            (stereo)
 *   ffmpeg -i in.ac3 -f s16le ref.raw                  (5.1, channel order FL FR FC LFE BL BR)
 */
public final class Ac3Check {
    public static void main(String[] args) throws IOException {
        if (args.length < 2) {
            System.err.println("usage: Ac3Check in.ac3 out.raw [2|6] [ref.raw|-] [passes]");
            System.exit(2);
        }
        byte[] data = Files.readAllBytes(Paths.get(args[0]));
        int outCh = args.length > 2 ? Integer.parseInt(args[2]) : 2;
        String ref = args.length > 3 && !args[3].equals("-") ? args[3] : null;
        int passes = args.length > 4 ? Integer.parseInt(args[4]) : 20;
        Ac3Decoder dec = new Ac3Decoder();
        dec.setOutputChannels(outCh);
        short[] pcm = new short[Ac3Decoder.MAX_SAMPLES * 6];

        int frames = 0, skipped = 0, zero = 0, rate = 0, streamCh = 0;
        long samples = 0;
        byte[] bytes = new byte[pcm.length * 2];
        java.io.ByteArrayOutputStream all = new java.io.ByteArrayOutputStream();
        try (OutputStream os = new BufferedOutputStream(new FileOutputStream(args[1]), 1 << 16)) {
            int off = 0;
            while (off + 6 <= data.length) {
                int len = Ac3Decoder.frameLength(data, off, data.length - off);
                if (len < 0 || off + len > data.length) { off++; skipped++; continue; }   // resync
                int n = dec.decodeFrame(data, off, data.length - off, pcm);
                off += len;
                frames++;
                if (n <= 0) { zero++; continue; }
                rate = dec.getSampleRate();
                streamCh = dec.getStreamChannels();
                samples += n / outCh;
                for (int i = 0; i < n; i++) {
                    bytes[2 * i] = (byte) pcm[i];
                    bytes[2 * i + 1] = (byte) (pcm[i] >> 8);
                }
                os.write(bytes, 0, 2 * n);
                if (ref != null) all.write(bytes, 0, 2 * n);
            }
        }
        double seconds = rate > 0 ? (double) samples / rate : 0;
        System.out.printf(Locale.ROOT, "%s: %s, %d frames (%d decoded, %d bad, %d not played here), %d bytes skipped, %d Hz, %d ch in the stream, %.2f s%n",
                args[0], dec.isEac3() ? "E-AC-3" : "AC-3", frames, dec.framesDecoded, dec.framesBad, dec.framesSkipped, skipped, rate, streamCh, seconds);

        if (ref != null) compare(all.toByteArray(), Files.readAllBytes(Paths.get(ref)), outCh);

        double best = Double.MAX_VALUE, total = 0;
        int warm = Math.min(5, passes);
        for (int p = 0; p < warm + passes; p++) {
            Ac3Decoder d = new Ac3Decoder();
            d.setOutputChannels(outCh);
            long t0 = System.nanoTime();
            int off = 0;
            while (off + 6 <= data.length) {
                int len = Ac3Decoder.frameLength(data, off, data.length - off);
                if (len < 0 || off + len > data.length) { off++; continue; }
                d.decodeFrame(data, off, data.length - off, pcm);
                off += len;
            }
            double s = (System.nanoTime() - t0) / 1e9;
            if (p >= warm) { total += s; best = Math.min(best, s); }
        }
        if (passes > 0 && seconds > 0) {
            double avg = total / passes;
            System.out.printf(Locale.ROOT, "decode time: avg %.2f ms (%.3f ms per frame), best %.2f ms -> %.0fx real time (avg), %.0fx (best)%n",
                    avg * 1e3, avg * 1e3 / Math.max(1, dec.framesDecoded), best * 1e3, seconds / avg, seconds / best);
        }
    }

    // Per channel: largest difference, RMS difference and signal to difference ratio (in dB), over the common length
    private static void compare(byte[] a, byte[] b, int ch) {
        int n = Math.min(a.length, b.length) / 2 / ch;
        double[] sig = new double[ch], err = new double[ch];
        int[] max = new int[ch];
        for (int i = 0; i < n; i++) {
            for (int c = 0; c < ch; c++) {
                int k = 2 * (i * ch + c);
                int x = (short) ((a[k] & 255) | (a[k + 1] << 8)), y = (short) ((b[k] & 255) | (b[k + 1] << 8));
                int d = x - y;
                sig[c] += (double) y * y;
                err[c] += (double) d * d;
                if (Math.abs(d) > max[c]) max[c] = Math.abs(d);
            }
        }
        System.out.printf(Locale.ROOT, "compared %d samples per channel (ours %d, reference %d)%n", n, a.length / 2 / ch, b.length / 2 / ch);
        for (int c = 0; c < ch; c++) {
            double rms = Math.sqrt(err[c] / Math.max(1, n)), snr = err[c] == 0 ? 999 : 10 * Math.log10(Math.max(sig[c], 1) / err[c]);
            System.out.printf(Locale.ROOT, "  ch %d: max diff %d, rms diff %.2f (of 32768), signal/diff %.1f dB%n", c, max[c], rms, snr);
        }
    }
}

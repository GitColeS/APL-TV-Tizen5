package com.knikt.apltv;

import android.net.Uri;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.util.TimestampAdjuster;
import androidx.media3.common.util.Util;
import androidx.media3.datasource.DataSource;
import androidx.media3.exoplayer.analytics.PlayerId;
import androidx.media3.exoplayer.drm.DrmSessionManagerProvider;
import androidx.media3.exoplayer.hls.DefaultHlsExtractorFactory;
import androidx.media3.exoplayer.hls.HlsExtractorFactory;
import androidx.media3.exoplayer.hls.HlsMediaChunkExtractor;
import androidx.media3.exoplayer.hls.HlsMediaSource;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy;
import androidx.media3.extractor.ExtractorInput;
import androidx.media3.extractor.ExtractorOutput;
import androidx.media3.extractor.ForwardingExtractorInput;
import androidx.media3.extractor.text.SubtitleParser;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/* (3.5, #152) The sounds of a channel in HLS whose pieces are MPEG-TS with several of them inside. ExoPlayer keeps one
   sound per piece (the first it meets) and does not list the others: a Spanish channel whose first one is the spoken
   description for blind people had only that one, with nothing else in the Audio menu, while the same channel in
   MPEG-TS had its three. The table at the start of a piece (the PMT) names every sound: it is read here, one sound is
   chosen, and the others are taken out of that table before ExoPlayer reads it. Another choice in the Audio menu
   starts the video again with that one. A piece with one sound is not touched. */
final class TsSounds implements HlsExtractorFactory {
    static final class Sound {
        final int pid; final String lang, codec; final boolean special;         // special: described for the blind, or for the hard of hearing
        Sound(int pid, String lang, String codec, boolean special) { this.pid = pid; this.lang = lang; this.codec = codec; this.special = special; }
    }

    private final Runnable changed;
    private HlsExtractorFactory real = new DefaultHlsExtractorFactory();
    private volatile List<Sound> all = Collections.emptyList();
    private volatile Sound on = null, want = null;

    /** changed: another list of sounds, said from a loading thread. */
    TsSounds(Runnable changed) { this.changed = changed; }

    void newVideo() { all = Collections.emptyList(); on = want = null; }
    /** Every sound of the pieces, in the table's order; empty when there is one or none to choose from. */
    List<Sound> list() { return all; }
    Sound playing() { return on; }
    /** Chosen in the Audio menu: true when the video has to start again for it. */
    boolean pick(int i) {
        List<Sound> l = all;
        if (i < 0 || i >= l.size()) return false;
        want = l.get(i);
        return on == null || want.pid != on.pid;
    }

    /** The player's sources: HLS with this choice of sound, everything else as before. */
    MediaSource.Factory with(final MediaSource.Factory rest, DataSource.Factory data) {
        final HlsMediaSource.Factory hls = new HlsMediaSource.Factory(data).setExtractorFactory(this);
        return new MediaSource.Factory() {
            @Override public MediaSource.Factory setDrmSessionManagerProvider(DrmSessionManagerProvider p) { rest.setDrmSessionManagerProvider(p); hls.setDrmSessionManagerProvider(p); return this; }
            @Override public MediaSource.Factory setLoadErrorHandlingPolicy(LoadErrorHandlingPolicy p) { rest.setLoadErrorHandlingPolicy(p); hls.setLoadErrorHandlingPolicy(p); return this; }
            @Override public int[] getSupportedTypes() { return rest.getSupportedTypes(); }
            @Override public MediaSource createMediaSource(MediaItem it) {
                MediaItem.LocalConfiguration c = it.localConfiguration;
                boolean mine = c != null && c.subtitleConfigurations.isEmpty() && Util.inferContentTypeForUriAndMimeType(c.uri, c.mimeType) == C.CONTENT_TYPE_HLS;
                return mine ? hls.createMediaSource(it) : rest.createMediaSource(it);
            }
        };
    }

    // ---------------------------------------------------------------- what HlsMediaSource asks
    @Override public HlsExtractorFactory setSubtitleParserFactory(SubtitleParser.Factory f) { real = real.setSubtitleParserFactory(f); return this; }
    @Override public HlsExtractorFactory experimentalParseSubtitlesDuringExtraction(boolean on) { real = real.experimentalParseSubtitlesDuringExtraction(on); return this; }
    @Override public Format getOutputTextFormat(Format f) { return real.getOutputTextFormat(f); }
    @Override public HlsMediaChunkExtractor createExtractor(Uri uri, Format format, List<Format> captions, TimestampAdjuster times, Map<String, List<String>> headers,
                                                            ExtractorInput in, PlayerId id) throws IOException {
        Table t = null;
        try { t = Table.read(in); } catch (IOException e) { throw e; } catch (RuntimeException e) { t = null; } finally { in.resetPeekPosition(); }
        HlsMediaChunkExtractor x = real.createExtractor(uri, format, captions, times, headers, in, id);
        if (t == null || t.sounds.size() < 2) return x;
        Sound s = choose(t.sounds);
        boolean other = !same(all, t.sounds) || on == null || on.pid != s.pid;
        all = t.sounds; on = s;
        if (other && changed != null) changed.run();
        return new One(x, t.without(s));
    }

    private static boolean same(List<Sound> a, List<Sound> b) {
        if (a.size() != b.size()) return false;
        for (int i = 0; i < a.size(); i++) if (a.get(i).pid != b.get(i).pid || !a.get(i).lang.equals(b.get(i).lang)) return false;
        return true;
    }
    /* The one asked for in the menu; else the device's language, as ExoPlayer does in MPEG-TS; else the first. A sound
       described for the blind only when there is no other. */
    private Sound choose(List<Sound> l) {
        Sound w = want;
        if (w != null) {
            for (Sound s : l) if (s.pid == w.pid && s.lang.equals(w.lang)) return s;
            for (Sound s : l) if (s.lang.equals(w.lang) && s.special == w.special) return s;
        }
        String mine = Locale.getDefault().getLanguage();
        Sound first = null;
        for (Sound s : l) {
            if (s.special) continue;
            if (first == null) first = s;
            if (!s.lang.isEmpty() && Util.normalizeLanguageCode(s.lang).equals(Util.normalizeLanguageCode(mine))) return s;
        }
        return first != null ? first : l.get(0);
    }

    // ---------------------------------------------------------------- the table of a piece
    static final class Table {
        private static final int TS = 188, MOST = TS * 600;
        final List<Sound> sounds = new ArrayList<>();
        private final List<Integer> typeAt = new ArrayList<>();                    // where each sound's type is in the table
        private int pid = -1, len = 0;                                             // the table's packets, its length
        private final byte[] sec = new byte[1024 + TS];
        private final int[] packet = new int[1024 + TS], at = new int[1024 + TS];   // each byte of the table: its packet, its place in it
        private final List<int[]> heads = new ArrayList<>();                       // each packet of the table: its adaptation bits, that field's length

        /** The table of the piece that starts here, or null (not MPEG-TS, several programs, not found in its first 110 KB). */
        static Table read(ExtractorInput in) throws IOException {
            in.resetPeekPosition();
            byte[] b = new byte[MOST];
            int have = 0, tried = 0;
            while (have < MOST) {
                int n = in.peek(b, have, Math.min(TS * 20, MOST - have));
                if (n > 0) have += n;
                if (have >= 1 && b[0] != 0x47) return null;
                boolean end = n < 0;
                if (have - tried >= TS * 5 || end) {
                    tried = have;
                    Table t = new Table();
                    int r = t.parse(b, have);
                    if (r > 0) return t;
                    if (r < 0) return null;
                }
                if (end) return null;
            }
            return null;
        }
        // 1: read, 0: more bytes needed, -1: nothing to do with it
        private int parse(byte[] b, int have) {
            int got = 0, left = 0;                                                  // the table's bytes so far, those to come
            boolean open = false;
            for (int p = 0; p + TS <= have; p += TS) {
                if (b[p] != 0x47) return -1;
                int id = (b[p + 1] & 31) << 8 | b[p + 2] & 255, bits = b[p + 3] >> 4 & 3;
                boolean start = (b[p + 1] & 64) != 0;
                if ((bits & 1) == 0) continue;
                int o = 4, more = bits == 3 ? b[p + 4] & 255 : -1;
                if (more >= 0) o += 1 + more;
                if (o >= TS) continue;
                if (id == 0 && pid < 0 && start) {                                   // the list of programs
                    int s = p + o + 1 + (b[p + o] & 255);
                    if (s + 8 > p + TS || b[s] != 0) continue;
                    int e = s + 3 + ((b[s + 1] & 15) << 8 | b[s + 2] & 255) - 4, found = 0;
                    if (e > p + TS) return -1;
                    for (int q = s + 8; q + 4 <= e; q += 4) {
                        if ((b[q] & 255 | b[q + 1] & 255) == 0) continue;
                        found++;
                        pid = (b[q + 2] & 31) << 8 | b[q + 3] & 255;
                    }
                    if (found != 1) return -1;
                    continue;
                }
                if (id != pid || pid < 0) continue;
                if (start) {
                    int s = o + 1 + (b[p + o] & 255);
                    if (s + 3 > TS || b[p + s] != 2) continue;
                    left = 3 + ((b[p + s + 1] & 15) << 8 | b[p + s + 2] & 255);
                    if (left > 1024 || left < 16) return -1;
                    len = left; got = 0; open = true; heads.clear(); o = s;
                } else if (!open) continue;
                for (int k = o; k < TS && left > 0; k++, left--) { sec[got] = b[p + k]; packet[got] = heads.size(); at[got++] = k; }
                heads.add(new int[]{ bits, more });
                if (left == 0) return entries() ? 1 : -1;
            }
            return 0;
        }
        private boolean entries() {
            if (Util.crc32(sec, 0, len, 0xFFFFFFFF) != 0) return false;
            int q = 12 + ((sec[10] & 15) << 8 | sec[11] & 255), e = len - 4;
            while (q + 5 <= e) {
                int type = sec[q] & 255, id = (sec[q + 1] & 31) << 8 | sec[q + 2] & 255, to = q + 5 + ((sec[q + 3] & 15) << 8 | sec[q + 4] & 255);
                if (to > e) return false;
                String codec = type == 3 || type == 4 ? "mp2" : type == 0x0F || type == 0x11 ? "aac" : type == 0x81 ? "audio/ac3" : type == 0x87 ? "audio/eac3"
                             : type == 0x82 || type == 0x88 || type == 0x8A || type == 0x8B ? "audio/dts" : type == 0xAC ? "audio/ac4" : "";
                String lang = "";
                boolean special = false;
                for (int d = q + 5; d + 2 <= to; ) {
                    int tag = sec[d] & 255, n = sec[d + 1] & 255, v = d + 2;
                    if (v + n > to) break;
                    if (tag == 0x0A && n >= 4 && lang.isEmpty()) { lang = letters(v); special |= sec[v + 3] >= 1 && sec[v + 3] <= 3; }
                    if (type == 6 && codec.isEmpty()) {
                        if (tag == 0x6A) codec = "audio/ac3";
                        else if (tag == 0x7A) codec = "audio/eac3";
                        else if (tag == 0x7B) codec = "audio/dts";
                        else if (tag == 0x05 && n >= 4) { String r = new String(sec, v, 4, java.nio.charset.StandardCharsets.ISO_8859_1); codec = r.equals("AC-3") ? "audio/ac3" : r.equals("EAC3") ? "audio/eac3" : r.equals("Opus") ? "audio/opus" : ""; }
                    }
                    if (tag == 0x7F && n >= 2 && sec[v] == 6) special |= (sec[v + 1] >> 2 & 31) == 1;      // supplementary audio: described for the blind
                    d = v + n;
                }
                // the codes the broadcasters use for it: "ads" in Spain, "qad" in Europe, "nar" in the United Kingdom
                if (lang.equals("ads") || lang.equals("qad") || lang.equals("nar")) special = true;
                if (!codec.isEmpty()) { sounds.add(new Sound(id, lang, codec, special)); typeAt.add(q); }
                q = to;
            }
            return true;
        }
        private String letters(int v) {
            StringBuilder s = new StringBuilder();
            for (int i = 0; i < 3; i++) { char c = Character.toLowerCase((char) (sec[v + i] & 255)); if (c >= 'a' && c <= 'z') s.append(c); }
            return s.length() == 3 && !s.toString().equals("und") ? s.toString() : "";
        }
        /** What changes in the table's packets for this sound alone: the others get a type no player reads, and its checksum. */
        Change without(Sound keep) {
            byte[] n = sec.clone();
            Change c = new Change(pid, heads);
            for (int i = 0; i < sounds.size(); i++) if (sounds.get(i).pid != keep.pid) { int q = typeAt.get(i); n[q] = (byte) 0xFE; c.add(packet[q], at[q], n[q]); }
            int crc = Util.crc32(n, 0, len - 4, 0xFFFFFFFF);
            for (int i = 0; i < 4; i++) { int q = len - 4 + i; c.add(packet[q], at[q], (byte) (crc >>> 24 - 8 * i)); }
            return c;
        }
    }

    /* The change made to the bytes on their way to ExoPlayer, however they are cut. A table that is not the one read any
       more gets a wrong checksum with it: ExoPlayer leaves it aside, as it does with a table it has already read. */
    static final class Change {
        private final int pid;
        private final List<int[]> heads;
        private final List<List<int[]>> byPacket = new ArrayList<>();
        private final int[] head = new int[5];
        private int phase = 0, nth = -1;                                           // the place in the packet; the packet's place in the table
        private List<int[]> now = null;
        Change(int pid, List<int[]> heads) { this.pid = pid; this.heads = heads; for (int i = 0; i < heads.size(); i++) byPacket.add(new ArrayList<>()); }
        void add(int packet, int at, byte v) { byPacket.get(packet).add(new int[]{ at, v }); }
        void restart() { phase = 0; nth = -1; now = null; }
        void pass(byte[] b, int off, int n) {
            for (int i = off, end = off + n; i < end; ) {
                if (phase == 0) { now = null; if (b[i] != 0x47) { i++; continue; } }
                int take = Math.min(Table.TS - phase, end - i), have = phase + take;
                if (phase < 5) {
                    for (int k = phase; k < 5 && k < have; k++) head[k] = b[i + k - phase] & 255;
                    if (have >= 5 && ((head[1] & 31) << 8 | head[2]) == pid) {
                        nth = (head[1] & 64) != 0 ? 0 : nth < 0 ? -1 : nth + 1;
                        if (nth >= 0 && nth < heads.size()) {
                            int bits = head[3] >> 4 & 3;
                            int[] h = heads.get(nth);
                            if (bits == h[0] && (bits != 3 || head[4] == h[1])) now = byPacket.get(nth);
                        }
                    }
                }
                if (now != null) for (int[] c : now) if (c[0] >= phase && c[0] < have) b[i + c[0] - phase] = (byte) c[1];
                i += take;
                phase = have % Table.TS;
            }
        }
    }

    private static final class One implements HlsMediaChunkExtractor {
        private final HlsMediaChunkExtractor to;
        private final Change change;
        private ExtractorInput from = null, changedIn = null;
        One(HlsMediaChunkExtractor to, Change change) { this.to = to; this.change = change; }
        @Override public void init(ExtractorOutput o) { to.init(o); }
        @Override public boolean read(ExtractorInput in) throws IOException {
            if (in != from) {
                from = in;
                changedIn = new ForwardingExtractorInput(in) {
                    @Override public int read(byte[] b, int off, int n) throws IOException { int r = super.read(b, off, n); if (r > 0) change.pass(b, off, r); return r; }
                    @Override public boolean readFully(byte[] b, int off, int n, boolean end) throws IOException { boolean r = super.readFully(b, off, n, end); if (r) change.pass(b, off, n); return r; }
                    @Override public void readFully(byte[] b, int off, int n) throws IOException { super.readFully(b, off, n); change.pass(b, off, n); }
                };
            }
            return to.read(changedIn);
        }
        @Override public boolean isPackedAudioExtractor() { return to.isPackedAudioExtractor(); }
        @Override public boolean isReusable() { return to.isReusable(); }
        @Override public HlsMediaChunkExtractor recreate() { return to.recreate(); }
        @Override public void onTruncatedSegmentParsed() { to.onTruncatedSegmentParsed(); change.restart(); from = null; }
    }
}

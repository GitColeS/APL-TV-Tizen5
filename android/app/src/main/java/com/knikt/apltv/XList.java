package com.knikt.apltv;

import android.util.JsonReader;
import android.util.JsonToken;

import java.io.IOException;
import java.io.PushbackReader;
import java.io.Reader;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/* (2.1.3) A provider's list (Xtream: channels, movies or series) read one item at a time, only the fields the app keeps,
   as rows: the Android twin of the Samsung and LG helper's xList (app/service/service.js), the same answer for
   js/helper.js xlist and js/data.js xBig. Before it the page read the provider's whole JSON itself (a big playlist: some
   100 MB of text, then every object in it), enough to close the page on a small Android TV (crash report #123).
   Helper.java sends the rows as they come (/xlist). */
final class XList {
    /* The fields kept, in the rows' order; "a|b": the first of those fields that has a value, sent as a */
    static final Map<String, String[]> FIELDS = new HashMap<>();
    static {
        FIELDS.put("live", new String[]{ "stream_id", "name", "stream_icon", "category_id", "epg_channel_id", "tv_archive", "tv_archive_duration" });
        FIELDS.put("movies", new String[]{ "stream_id", "name", "year|releaseDate|release_date", "tmdb|tmdb_id", "stream_icon", "category_id", "rating", "added", "container_extension" });
        FIELDS.put("series", new String[]{ "series_id", "name", "releaseDate|release_date", "cover", "category_id", "rating", "last_modified", "backdrop_path" });
    }
    // only these: a name ("1917") or a guide id stays text
    private static final Set<String> NUMERIC = new HashSet<>(Arrays.asList("stream_id", "series_id", "category_id", "rating", "added", "last_modified", "tmdb", "year", "tv_archive", "tv_archive_duration"));
    private static final Pattern NUM = Pattern.compile("(0|[1-9]\\d*)(\\.\\d*[1-9])?");

    /* Gets the rows as they come: about 256 KB of them at a time, joined by commas */
    interface Out { void rows(String part) throws IOException; }
    /* (2.4.2) Gets each row too: as sent, its fields as JSON, its name as the provider wrote it (CatStore keeps them) */
    interface Each { void row(String json, String[] row, String name) throws IOException; }
    /* The answer is not a list (an error page, an object): nothing was sent yet */
    static final class NotAList extends IOException { NotAList() { super("not a list"); } }

    /* The names of the fields in the rows' order */
    static String[] keys(String kind) {
        String[] spec = FIELDS.get(kind), k = new String[spec.length];
        for (int f = 0; f < spec.length; f++) k[f] = spec[f].split("\\|")[0];
        return k;
    }

    /* Reads the list from in, gives its rows to out, and says how many there were */
    static int read(Reader in, String kind, Out out) throws IOException { return read(in, kind, out, null); }
    static int read(Reader in, String kind, Out out, Each each) throws IOException {
        String[] spec = FIELDS.get(kind), keys = keys(kind);
        int nameAt = Arrays.asList(keys).indexOf("name");
        int nf = spec.length, alts = 1;
        Map<String, int[]> at = new HashMap<>();              // a provider's field: { its place in the row, its rank }
        for (int f = 0; f < nf; f++) {
            String[] al = spec[f].split("\\|");
            alts = Math.max(alts, al.length);
            for (int x = 0; x < al.length; x++) at.put(al[x], new int[]{ f, x });
        }
        PushbackReader pr = new PushbackReader(in, 1);
        int c0 = pr.read();
        if (c0 >= 0 && c0 != 0xFEFF) pr.unread(c0);            // a byte order mark before the list
        JsonReader jr = new JsonReader(pr);
        try { if (jr.peek() != JsonToken.BEGIN_ARRAY) throw new NotAList(); }
        catch (NotAList e) { throw e; }
        catch (IOException | IllegalStateException e) { throw new NotAList(); }   // empty, or not JSON
        jr.beginArray();
        String[][] vals = new String[nf][alts];
        StringBuilder part = new StringBuilder();
        int n = 0;
        while (jr.hasNext()) {
            if (jr.peek() != JsonToken.BEGIN_OBJECT) { jr.skipValue(); continue; }
            for (String[] v : vals) Arrays.fill(v, null);
            String name = null;
            jr.beginObject();
            while (jr.hasNext()) {
                int[] w = at.get(jr.nextName());
                if (w == null) jr.skipValue();
                // (2.4.2) the name as it is, for CatStore's Search (value() gives it as JSON)
                else if (each != null && w[0] == nameAt && jr.peek() == JsonToken.STRING) { String s = jr.nextString(); name = s; vals[w[0]][w[1]] = s.isEmpty() ? null : quote(s); }
                else vals[w[0]][w[1]] = value(jr, keys[w[0]]);   // the last one wins, as in JSON.parse
            }
            jr.endObject();
            String[] row = new String[nf];
            int last = -1;
            for (int f = 0; f < nf; f++) {
                for (int x = 0; x < alts && row[f] == null; x++) row[f] = vals[f][x];
                if (row[f] != null) last = f;
            }
            if (part.length() > 0) part.append(',');
            int at0 = part.length();
            part.append('[');
            for (int f = 0; f <= last; f++) { if (f > 0) part.append(','); part.append(row[f] == null ? "null" : row[f]); }
            part.append(']');
            if (each != null) each.row(part.substring(at0), row, name);
            n++;
            if (part.length() > 256000) { out.rows(part.toString()); part.setLength(0); }
        }
        jr.endArray();
        if (part.length() > 0) out.rows(part.toString());
        return n;
    }

    /* A field's value as JSON text, null when it has none (null or "") */
    private static String value(JsonReader jr, String key) throws IOException {
        JsonToken t = jr.peek();
        if (t == JsonToken.NULL) { jr.nextNull(); return null; }
        if (t == JsonToken.BOOLEAN) return jr.nextBoolean() ? "true" : "false";
        if (t == JsonToken.NUMBER) return jr.nextString();                       // as the provider wrote it
        if (t == JsonToken.STRING) {
            String s = jr.nextString();
            if (s.isEmpty()) return null;
            /* "1950", "100", "7.5" sent as numbers when they read back the same (a number costs the page no string);
               under 0.000001 a number reads back as "1e-7": text */
            if (NUMERIC.contains(key) && s.length() < 16 && NUM.matcher(s).matches() && !s.startsWith("0.000000")) return s;
            return quote(s);
        }
        if (t == JsonToken.BEGIN_ARRAY && key.equals("backdrop_path")) {        // its first picture only
            jr.beginArray();
            String first = jr.hasNext() ? value(jr, "") : null;
            while (jr.hasNext()) jr.skipValue();
            jr.endArray();
            return first;
        }
        StringBuilder b = new StringBuilder();
        copy(jr, b);
        return b.toString();
    }
    /* Any value written again as JSON */
    private static void copy(JsonReader jr, StringBuilder b) throws IOException {
        JsonToken t = jr.peek();
        if (t == JsonToken.BEGIN_ARRAY) {
            jr.beginArray(); b.append('[');
            for (boolean one = true; jr.hasNext(); one = false) { if (!one) b.append(','); copy(jr, b); }
            jr.endArray(); b.append(']');
        } else if (t == JsonToken.BEGIN_OBJECT) {
            jr.beginObject(); b.append('{');
            for (boolean one = true; jr.hasNext(); one = false) { if (!one) b.append(','); b.append(quote(jr.nextName())).append(':'); copy(jr, b); }
            jr.endObject(); b.append('}');
        } else if (t == JsonToken.STRING) b.append(quote(jr.nextString()));
        else if (t == JsonToken.NUMBER) b.append(jr.nextString());
        else if (t == JsonToken.BOOLEAN) b.append(jr.nextBoolean() ? "true" : "false");
        else { jr.nextNull(); b.append("null"); }
    }
    static String quote(String s) {
        StringBuilder b = new StringBuilder(s.length() + 2).append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c == '\n') b.append("\\n");
            else if (c == '\r') b.append("\\r");
            else if (c == '\t') b.append("\\t");
            else if (c < 0x20 || c == '\u2028' || c == '\u2029') { String h = Integer.toHexString(c); b.append("\\u"); for (int k = h.length(); k < 4; k++) b.append('0'); b.append(h); }
            else b.append(c);
        }
        return b.append('"').toString();
    }
}

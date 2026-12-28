/* (3.0) Checks the Dolby sound of the computer version (desktop/sound/) with Node only, in a few seconds:
       node tools/desktop-sound-check.js
   - ac3.js against Android's decoder (Ac3Decoder.java): java.json holds one sample in 83 of what it gives for the five short
     streams here (tools/ac3-check/Ac3Check.java, stereo and 5.1), and the speed;
   - readers.js: the frames of a .mkv, an .mp4 with its tables at the end, an .mp4 in pieces, read in any order and in any
     pieces, are the bytes of track.ac3, at their times;
   - ts.js: the same from a transport stream, and its mark changed for mpegts.js;
   - relay.js in front of a server that allows ONE connection and still counts it a moment after its end: the picture's bytes
     unchanged, the frames out of them, one connection at a time, what is refused.
   The files of tools/desktop-sound/ are made of test signals (ffmpeg, used as a tool; nothing of it is in the app). */
"use strict";
const fs = require("fs"), path = require("path"), http = require("http"), assert = require("assert");
const D = path.join(__dirname, "../desktop/sound") + "/", F = path.join(__dirname, "desktop-sound") + "/", read = (n) => fs.readFileSync(F + n);
const A = require(D + "ac3.js"), { Movie } = require(D + "readers.js"), T = require(D + "ts.js"), relay = require(D + "relay.js");
const done = [];

/* ---------- the decoder ---------- */
const ref = JSON.parse(read("java.json"));
function decode(b, n) {
    const d = A.create(n), all = [];
    for (let off = 0; off + 6 <= b.length;) {
        const l = A.frameLength(b, off, b.length - off);
        assert(l > 0 && off + l <= b.length, "a frame's length");
        const k = d.decode(b, off, b.length - off);
        off += l;
        for (let i = 0; i < k; i++) for (let c = 0; c < n; c++) all.push(Math.max(-32768, Math.min(32767, Math.floor(d.out[c][i] * 32768 + 0.5))));
    }
    return { all, d };
}
let far = 0, seen = 0, off1 = 0;
for (const f of Object.keys(ref.files)) for (const n of [2, 6]) {
    const r = decode(read(f), n), x = Buffer.from(ref.files[f][n].s, "base64"), java = new Int16Array(x.buffer.slice(x.byteOffset, x.byteOffset + x.length));
    assert.strictEqual(r.all.length, ref.files[f][n].n, f + ": as long as Android's");
    assert.strictEqual(r.d.bad, 0, f + ": every frame decoded");
    java.forEach((v, i) => { const e = Math.abs(v - r.all[i * ref.step]); seen++; if (e) off1++; far = Math.max(far, e); });
}
assert(far <= 1, "a sample is " + far + " away from Android's");
assert(off1 / seen < 0.005, "too many samples differ: " + off1 + " of " + seen);
{
    const b = read("ac3-51.ac3");
    for (let i = 0; i < 20; i++) decode(b, 2);
    const d = A.create(2), l = A.frameLength(b, 0, b.length), N = 3000, t = process.hrtime.bigint();
    for (let i = 0; i < N; i++) d.decode(b, (i % 9) * l, l);
    const pc = Number(process.hrtime.bigint() - t) / 1e9 / (N * 1536 / 48000) * 100;
    assert(pc < 5, "5.1 takes " + pc.toFixed(1) + " % of a core");
    // broken bytes: an answer, never an error
    let s = 1; const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < 400; i++) { const c = Buffer.from(b); for (let k = 0; k < 1 + i % 40; k++) c[8 + Math.floor(rnd() * (c.length - 8))] = Math.floor(rnd() * 256); for (let o = 0; o + l <= c.length; o += l) { d.decode(c, o, l); for (const q of d.out) for (let j = 0; j < 1536; j += 97) assert(q[j] === q[j], "not a number"); } }
    done.push("decoder: " + seen + " samples of 5 streams, " + (seen - off1) + " the same as Android's, the others 1 away; 5.1 at " + pc.toFixed(1) + " % of a core");
}

/* ---------- the files ---------- */
const track = read("track.ac3"), LEN = A.frameLength(track, 0, track.length), COUNT = track.length / LEN;
function feed(m, b, from, to, step) { const c = m.cursor(from); for (let p = from; p < to; p += step) c.push(Buffer.from(b.subarray(p, Math.min(to, p + step)))); }
function same(f, m) {
    const t = m.tracks.filter((x) => x.ours)[0];
    assert.strictEqual(t.f.length, COUNT, f + ": " + t.f.length + " frames of " + COUNT);
    assert(Buffer.concat(t.f.map((x) => x.d)).equals(track), f + ": the frames' bytes");
    t.f.forEach((x, i) => assert(Math.abs(x.t - t.f[0].t - i * 0.032) < 0.0011, f + ": the time of frame " + i));
    assert(Math.abs(t.f[0].t) < 0.03, f + ": starts at " + t.f[0].t);
    return t;
}
for (const [f, lang, step] of [["film.mkv", "fre", 700], ["film.mkv", "fre", 1], ["film.mp4", "ger", 977], ["pieces.mp4", "ita", 501], ["pieces.mp4", "ita", 65536]]) {
    const b = read(f), m = new Movie({ max: 1e8 });
    m.size = b.length;
    if (f === "film.mp4") { feed(m, b, 0, 4000, step); assert(!m.ready); feed(m, b, b.indexOf("moov") - 4, b.length, step); feed(m, b, 0, b.length, step); } else feed(m, b, 0, b.length, step);
    const t = same(f, m);
    assert.strictEqual(t.codec + t.lang + t.channels, "ac3" + lang + (t.channels || ""), f);
    // the end first, then what is before it: the same in the end
    if (f !== "pieces.mp4") { const z = new Movie({ max: 1e8 }); z.size = b.length; feed(z, b, 0, 3000, 100); if (f === "film.mp4") feed(z, b, b.indexOf("moov") - 4, b.length, 999); feed(z, b, Math.floor(b.length * 0.6), b.length, 333); feed(z, b, Math.floor(b.length * 0.3), Math.floor(b.length * 0.7), 4096); feed(z, b, 0, Math.floor(b.length * 0.35), 50); same(f + ", in disorder", z); }
}
done.push("readers: .mkv, .mp4, .mp4 in pieces, all " + COUNT + " frames at their times, in any order");
{
    const b = new Uint8Array(read("channel.ts")), got = [];
    let info = null;
    const d = new T.Dolby({ stream: (s) => { info = s; }, each: (s, at, x) => got.push([at, Buffer.from(x)]) });
    assert(d.push(b));
    assert(Buffer.concat(got.map((x) => x[1])).equals(track), "channel.ts: the frames' bytes");
    got.forEach((x, i) => assert(Math.abs(x[0] - got[0][0] - i * 2880) < 100, "channel.ts: the time of frame " + i));
    assert.strictEqual(info.codec + info.lang, "ac3spa");
    const r = new T.Rename(), out = [];
    for (let i = 0, k = 0; i < b.length;) { const n = [1, 187, 5000, 33][k++ % 4]; out.push(Buffer.from(r.push(b.slice(i, i + n)))); i += n; }
    out.push(Buffer.from(r.rest()));
    const o = Buffer.concat(out);
    assert.strictEqual(o.length, b.length);
    let n = 0;
    b.forEach((v, i) => { if (v !== o[i]) { n++; assert(v === 0x81 && o[i] === 6); } });
    assert(n > 0 && n === r.count);
    assert.strictEqual(T.head(track, 0).channels, 2);
    assert.strictEqual(T.head(read("eac3-51.eac3"), 0).channels, 6);
    for (const f of Object.keys(ref.files)) { const x = read(f); assert.strictEqual(T.head(x, 0).len, A.frameLength(x, 0, x.length), f); }
    done.push("transport stream: the same frames, and " + n + " marks changed, nothing else");
}

/* ---------- the relay ---------- */
const ask = (u, h, m) => new Promise((ok, no) => { const q = http.request(u, { headers: h || {}, method: m || "GET", agent: false }, (r) => { const l = []; r.on("data", (d) => l.push(d)); r.on("end", () => ok({ status: r.statusCode, headers: r.headers, b: Buffer.concat(l) })); r.on("error", no); }); q.on("error", no); q.end(); });
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
(async () => {
    let open = 0, max = 0, refused = 0;
    const film = Buffer.concat([read("film.mkv")]);
    const srv = http.createServer((q, r) => {
        if (q.url === "/go") { r.writeHead(302, { Location: "/film?once=1" }); r.end(); return; }
        if (open) { refused++; r.writeHead(458); r.end(); return; }
        open++; max = Math.max(max, open);
        r.on("close", () => setTimeout(() => open--, 300));
        const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ""), a = m ? +m[1] : 0;
        if (q.url === "/gone") { r.writeHead(404); r.end(); return; }
        r.writeHead(206, { "Content-Type": "video/x-matroska", "Content-Range": "bytes " + a + "-" + (film.length - 1) + "/" + film.length, "Content-Length": film.length - a, "Accept-Ranges": "bytes" });
        // (slowly: a film is not sent at once)
        let p = a; const go = () => { if (r.destroyed) return; if (p >= film.length) { r.end(); return; } r.write(film.subarray(p, p += 1500)); setTimeout(go, 8); }; go();
    });
    await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
    const base = "http://127.0.0.1:" + srv.address().port, told = [], R = relay({ tell: (id, m) => told.push(m) }), begin = (u) => new Promise((ok) => R.open({ url: u }, ok));
    const x = await begin(base + "/go");
    const [pic, snd] = await Promise.all([ask(x.video, { Range: "bytes=0-" }), wait(60).then(() => ask(x.sound + "?track=2&t=0"))]);
    assert.strictEqual(pic.status, 206);
    assert(pic.b.equals(film), "the picture's bytes");
    assert.strictEqual(pic.headers["content-range"], "bytes 0-" + (film.length - 1) + "/" + film.length);
    assert.strictEqual(told[0].what + told[0].tracks[0].codec + told[0].tracks[0].lang, "tracksac3fre");
    const got = []; let p = 0, last = -1;
    for (; ;) { const n = snd.b.readUInt32LE(p), t = snd.b.readDoubleLE(p + 4); if (!n) break; assert(t > last); last = t; got.push(snd.b.subarray(p + 12, p + 12 + n)); p += 12 + n; }
    assert(Buffer.concat(got).equals(track), "the frames through the relay");
    // from the middle, straight after: the server still counts the first one, it is asked again
    const mid = Math.floor(film.length / 2), half = await ask(x.video, { Range: "bytes=" + mid + "-" });
    assert(half.b.equals(film.subarray(mid)) && refused > 0, "the second half, asked again until it is given");
    // another place asked while the first is on its way
    await wait(350);
    const a = ask(x.video, { Range: "bytes=0-" }).catch(() => 0);
    await wait(30);
    assert((await ask(x.video, { Range: "bytes=" + mid + "-" })).b.equals(film.subarray(mid)));
    await a;
    assert.strictEqual(max, 1, "never two connections");
    // what is not for others
    for (const [u, h, m, s] of [[x.video.replace(/\/[0-9a-f]{32}\//, "/" + "0".repeat(32) + "/"), {}, "GET", 403], [x.video, { Origin: "https://a.example" }, "GET", 403], [x.video, { Host: "a.example" }, "GET", 403], [x.video, {}, "POST", 403], [x.video + "9", {}, "GET", 404]]) assert.strictEqual((await ask(u, h, m)).status, s);
    assert.strictEqual(await begin("file:///etc/passwd"), null);
    await wait(350);
    const g = await begin(base + "/gone");
    assert.strictEqual((await ask(g.video)).status, 404);
    assert.strictEqual((await ask(x.video)).status, 404, "the film before it is closed");
    R.stop(); srv.close();
    done.push("relay: the film's bytes unchanged, the frames out of them, one connection at a time (" + refused + " refusals waited for), closed to others");
    console.log(done.join("\n") + "\nAll right.");
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

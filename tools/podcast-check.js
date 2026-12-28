/* node tools/podcast-check.js: the podcast feeds' reader (js/podcasts.js) on real feeds, recorded and cut down
   (tools/podcast-feeds/), and on a show of 10 million characters made from one of them.
   --live: every show of the starting list asked again (its feed, an episode's first bytes, its art); needs the network. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const A = path.join(__dirname, "..", "app", "js"), DIR = path.join(__dirname, "podcast-feeds");
const saved = {};
const TV = { t: (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v || {})[k]), log: () => 0, lang: "en", pref: () => undefined, setPref: () => 0, load: (k, d) => (k in saved ? JSON.parse(saved[k]) : d), save: (k, v) => { saved[k] = JSON.stringify(v); },
    profiles: { isKid: () => TV.kidNow }, kidNow: false, toast: () => 0, KEY: {}, fetchJSON: () => Promise.reject(new Error("no network")), fetchText: () => Promise.reject(new Error("no network")) };
const box = { TV, console, setTimeout: (f, ms) => { const t = setTimeout(f, ms); if (t.unref && ms > 1000) t.unref(); return t; }, clearTimeout, setInterval: () => 0, clearInterval: () => 0, Promise, Date, Math };
box.window = box;
vm.runInNewContext(fs.readFileSync(path.join(A, "podcasts.js"), "utf8"), box, { filename: "podcasts.js" });
const P = TV.podcasts, X = P.test;
let bad = 0, n = 0;
function is(what, got, want) {
    n++;
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g !== w) { bad++; console.log("  WRONG " + what + ": " + g + ", expected " + w); }
}
const text = (f) => fs.readFileSync(path.join(DIR, f + ".xml"), "utf8");
// as a download gives it: in pieces, each cut anywhere (in the middle of a tag, of a word)
function read(t, piece) {
    const r = X.reader();
    for (let i = 0; i < t.length && !r.full; i += piece || 7001) { r.push(t.slice(i, i + (piece || 7001))); while (r.step(1000)); }
    while (r.step(1000));
    return { f: r.end(), r };
}
const day = (ms) => new Date(ms).toISOString().slice(0, 10);

console.log("a show with a picture (ZDF)");
let f = read(text("lesch")).f;
is("name", f.n, "Terra X Lesch & Co (VIDEO)"); is("language", f.l, "de"); is("episodes", [f.eps.length, f.v], [3, 3]);
is("first", [f.eps[0].t, day(f.eps[0].d), f.eps[0].l, f.eps[0].u, /\.mp4$/.test(f.eps[0].v)], ["Brachte ein Komet das Leben auf die Erde?", "2026-12-16", 1258, "", true]);

console.log("a sound and its video version, MP4 (LINUX Unplugged)");
f = read(text("lup")).f;
is("name", f.n, "LINUX Unplugged");
is("sound", /^https:\/\/dts\.podtrac\.com\/.*\.mp3$/.test(f.eps[0].u), true); is("video", f.eps[0].v, "https://feeds.jupiterbroadcasting.com/video/LUP/main/lup-0698-main.mp4");
is("length", f.eps[0].l, 4592); is("chapters' address", f.eps[0].c, "https://feeds.jupiterbroadcasting.com/chapters/lup/126e1051-7d52-4b11-8fa6-2ee855659d56.json");

console.log("a sound and its video version, HLS without a size; chapters in the feed; an address that moves (Buzzcast)");
f = read(text("buzz")).f;
is("name", f.n, "Buzzcast"); is("video", f.eps[0].v, "https://www.buzzsprout.com/231452/episodes/20291256.m3u8"); is("sound", /\.mp3$/.test(f.eps[0].u), true);
is("chapters", [f.eps[0].ch.length > 8, f.eps[0].ch[0], f.eps[0].ch[2]], [true, [0, "How to Get a Job in Podcasting"], [74, "Freelancing and Editorial Work"]]);

console.log("HLS with a type written wrong (Podcasting 2.0)");
f = read(text("pc20")).f;
is("videos", f.eps.map((e) => e.v), ["", "https://hls.podcastindex.org/pc20_236.m3u8"]); is("explicit", [f.x, f.eps[0].x], [0, undefined]);

console.log("long programmes, a time zone in letters (This Week in Tech)");
f = read(text("twit")).f;
is("first", [f.eps[0].l, day(f.eps[0].d), /1920x1080\.mp4$/.test(f.eps[0].v), /twit_thumb/.test(f.eps[0].im)], [11487, "2026-12-21", true, true]);

console.log("Chinese, Arabic, French");
f = read(text("etw")).f; is("zh", [f.n, f.l, f.eps[0].t.slice(0, 11), f.eps[0].l, f.eps[0].im], ["\u58f0\u4e1c\u51fb\u897f", "zh", "#415 \u8bf7\u6536\u4e0b\u8fd9\u679a\u8bb0", 1855, undefined]);
f = read(text("baad")).f; is("ar", [f.n, f.l, f.eps.length], ["\u0628\u0639\u062f \u0623\u0645\u0633", "ar", 2]);
f = read(text("cqfd")).f; is("fr", [f.l, f.eps.length, f.v, f.eps[0].l > 60], ["fr", 2, 0, true]); is("no dash", /[\u2013\u2014]/.test(JSON.stringify(f)), false);

console.log("explicit, the oldest first (You Must Remember This)");
f = read(text("ymrt")).f;
is("explicit", f.x, 1); is("the newest first", f.eps[0].d > f.eps[2].d, true);
// the same show with 260 episodes, oldest first: its last hundred
const y = text("ymrt"), it = /<item>[\s\S]*?<\/item>/.exec(y)[0], head = y.slice(0, y.indexOf("<item>"));
let many = head;
for (let i = 0; i < 260; i++) many += it.replace(/<guid[^>]*>[^<]*<\/guid>/, "<guid>g" + i + "</guid>").replace(/<title>[\s\S]*?<\/title>/, "<title>Part " + i + "</title>").replace(/<pubDate>[^<]*<\/pubDate>/, "<pubDate>" + new Date(1.4e12 + i * 864e5).toUTCString() + "</pubDate>");
let a = read(many + "</channel></rss>", 50000);
is("oldest first, 260 episodes", [a.f.eps.length, a.f.eps[0].t, a.f.eps[99].t, a.r.items], [100, "Part 259", "Part 160", 260]);

console.log("bad XML: an & alone, a tag never closed, a page cut in the middle");
let t = text("ahdg"), good = read(t).f;
let broken = t.replace("</title>", " R&D < 3</title>").replace("</item>", "");
f = read(broken).f; is("both episodes", f.eps.map((e) => [e.i, e.l]), good.eps.map((e) => [e.i, e.l])); is("name", /R&D/.test(f.n), true);
f = read(t.slice(0, t.lastIndexOf("</item>") - 20)).f; is("cut", f.eps.length, 2);
is("a page that is no feed", read("<!doctype html><html><title>Hello</title><body>x</body></html>").f, null);
is("a feed without episodes", read(head + "</channel></rss>").f.eps.length, 0);

console.log("words, lengths and dates");
is("html", X.plain("<p>Tom &amp;amp; Jerry<br>say \u2013 <b>hello</b></p><script>x()</script>"), "Tom & Jerry say - hello");
is("html hidden twice", X.plain("&lt;img src=x onerror=alert(1)&gt;Hi"), "Hi");
is("cut at a word", X.plain("one two three four five six", 15), "one two three\u2026");
is("lengths", ["3093", "51:33", "1:17:05", "00:00:30", "", "abc", "999999", "12.5"].map(X.seconds), [3093, 3093, 4625, 30, 0, 0, 0, 13]);
is("dates", [X.when("Sun, 20 Dec 2026 03:00:00 -0800"), X.when("Mi, 16 Dez 2026"), day(X.when("Thur, 24 Dec 2026 10:00:00 EST"))], [Date.UTC(2026, 11, 20, 11), 0, "2026-12-24"]);
is("one show, however its address is written", X.idOf("http://www.a.com/feed/") === X.idOf("https://a.com/Feed"), true);
is("a list of shows (OPML)", X.opml('<?xml version="1.0"?><opml version="1.0"><body><outline text="All"><outline type="rss" text="A &amp; B" xmlUrl="https://a.com/f?x=1&amp;y=2"/><outline xmlUrl="http://b.com/f" title="B"/><outline xmlUrl="javascript:alert(1)"/></outline></body></opml>').map((s) => [s.n, s.u]), [["A & B", "https://a.com/f?x=1&y=2"], ["B", "http://b.com/f"]]);

console.log("what is kept: small, and nothing of a kids profile's business");
const show = { id: X.idOf("https://a.com/f"), u: "https://a.com/f", n: "A", im: "" };
P.follow(show, true); is("followed", P.mine().map((s) => s.n), ["A"]);
for (let i = 0; i < 420; i++) P.setPlace(show, { i: "e" + i, t: "x", l: 1800, u: "https://a.com/" + i }, 100 + i, 1800, i % 2 === 0);
let mem = JSON.parse(saved.podcasts);
is("300 episodes at most", Object.keys(mem.e).length, 300); is("under 30,000 characters", saved.podcasts.length < 30000, true); is("a played one starts again", mem.e.e418, { p: show.id, t: 0, d: 1800, at: mem.e.e418.at, x: 1 });
TV.kidNow = true;
is("kids: only their shows", [P.mine().length, P.known("news").length, P.discover().every((r) => r.items.every((x) => x.th[0] === "k"))], [0, 0, true]);
TV.kidNow = false;
P.follow(show, false); is("no more followed", P.mine().length, 0);

const L = X.starters(), ids = {};
console.log("the starting list: " + L.length + " shows in " + Object.keys(L.reduce((o, x) => { o[x.l] = 1; return o; }, {})).length + " languages");
L.forEach((x) => { if (ids[x.id] || !/^https?:\/\//.test(x.u) || !/^https?:\/\//.test(x.im) || !x.n || /[\u2013\u2014]/.test(x.n + x.by)) is("show " + x.n, 0, 1); ids[x.id] = 1; });
["en", "fr", "de", "es", "pt", "it", "tr", "ar", "pl", "zh"].forEach((l) => { TV.lang = l; is("shown in " + l, L.some((x) => x.l === l), true); const d = P.discover(); is(l + ": every show once", d.reduce((s, r) => s + r.items.length, 0), L.length); });

console.log("a show of 10 million characters");
let big = text("lup"); const bh = big.slice(0, big.indexOf("<item>")), bi = /<item>[\s\S]*?<\/item>/.exec(big)[0], pad = "<content:encoded><![CDATA[" + "<p>words and words of a long text</p>".repeat(360) + "]]></content:encoded>";
let parts = [bh], len = 0;
for (let i = 0; len < 1e7; i++) { const s = bi.replace(/<guid[^>]*>[^<]*<\/guid>/, "<guid>b" + i + "</guid>").replace(/<pubDate>[^<]*<\/pubDate>/, "<pubDate>" + new Date(1.79e12 - i * 6048e5).toUTCString() + "</pubDate>").replace(/<content:encoded>[\s\S]*?<\/content:encoded>/, pad); parts.push(s); len += s.length; }
const whole = parts.join("\n") + "</channel></rss>";
let t0 = Date.now(), r = X.reader(), longest = 0;
for (let i = 0; i < whole.length && !r.full; i += 250000) { r.push(whole.slice(i, i + 250000)); let more = true; while (more) { const s0 = Date.now(); more = r.step(12); longest = Math.max(longest, Date.now() - s0); } }
f = r.end();
console.log("  " + Math.round(whole.length / 1e5) / 10 + " M characters, " + (parts.length - 1) + " episodes: stopped after " + Math.round(r.read / 1e5) / 10 + " M, " + f.eps.length + " episodes in " + (Date.now() - t0) + " ms, never more than " + longest + " ms at a time");
is("the newest hundred", [f.eps.length, r.full, r.read < 3e6], [100, true, true]);
// the same show, its oldest first: all of it has to be read
t0 = Date.now(); longest = 0; r = X.reader();
const back = bh + parts.slice(1).reverse().join("\n") + "</channel></rss>";
for (let i = 0; i < back.length && !r.full; i += 250000) { r.push(back.slice(i, i + 250000)); let more = true; while (more) { const s0 = Date.now(); more = r.step(12); longest = Math.max(longest, Date.now() - s0); } }
f = r.end();
console.log("  the oldest first: all " + Math.round(r.read / 1e5) / 10 + " M read in " + (Date.now() - t0) + " ms, never more than " + longest + " ms at a time");
is("its newest hundred", [f.eps.length, day(f.eps[0].d)], [100, day(1.79e12)]);

async function live() {
    const UA = { "User-Agent": "Mozilla/5.0" };
    let k = 0;
    await Promise.all([0, 1, 2, 3].map(async () => {
        while (k < L.length) {
            const x = L[k++];
            let say = "";
            try {
                const g = await fetch(x.u, { headers: UA, signal: AbortSignal.timeout(40000) }), rd = X.reader(), dec = new TextDecoder();
                if (!g.ok) throw new Error("HTTP " + g.status);
                for await (const c of g.body) { rd.push(dec.decode(c, { stream: true })); while (rd.step(1000)); if (rd.full) break; }
                const fd = rd.end(), e = fd && fd.eps[0];
                if (!e) throw new Error("no episode");
                const m = await fetch(e.v || e.u, { headers: { ...UA, Range: "bytes=0-1999" }, signal: AbortSignal.timeout(30000) }), im = await fetch(X.smallArt(x.im), { headers: UA, signal: AbortSignal.timeout(30000) }), ib = await im.arrayBuffer();
                if (m.status !== 206 && m.status !== 200) throw new Error("episode: HTTP " + m.status);
                if (!im.ok || !/^image\//.test(im.headers.get("content-type") || "")) throw new Error("art: HTTP " + im.status);
                if (/v/.test(x.th) !== !!fd.v) throw new Error("with a picture: " + fd.v);
                if (fd.x) throw new Error("explicit");
                say = "ok   " + x.l + " " + x.n + " | " + fd.eps.length + " episodes, " + fd.v + " with a picture, last " + day(e.d) + ", " + m.headers.get("content-type") + ", art " + Math.round(ib.byteLength / 1000) + " kB";
                m.body && m.body.cancel().catch(() => 0);
            } catch (er) { say = "BAD  " + x.l + " " + x.n + ": " + er.message; bad++; }
            console.log(say);
        }
    }));
}
(process.argv.indexOf("--live") > 0 ? live() : Promise.resolve()).then(() => { console.log(bad ? bad + " WRONG" : "all " + n + " right"); process.exit(bad ? 1 : 0); });

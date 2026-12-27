/* Checks the reader of big files of Samsung's store package (samsung/js/readers.js) on this PC: its gzip against Node's own,
   its TV guides against the helper's functions (app/service/service.js), its lists, files cut or broken.
       node tools/readers-check.js [--speed] */
"use strict";
const fs = require("fs"), path = require("path"), zlib = require("zlib"), assert = require("assert"), crypto = require("crypto"), ROOT = path.join(__dirname, "..");
const win = { TV: { NO_HELPER: true, log() {} } };
new Function("window", fs.readFileSync(path.join(ROOT, "samsung/js/readers.js"), "utf8"))(win);
const R = win.TV.readers;
// the helper's own functions, by name
const svc = fs.readFileSync(path.join(ROOT, "app/service/service.js"), "utf8");
const fnOf = (n) => { const m = new RegExp("^function " + n + "\\([\\s\\S]*?\\n\\}|^function " + n + "\\(.*\\}$", "m").exec(svc); if (!m) throw new Error("service.js: no " + n); return m[0]; };
const S = new Function(["pad2", "epLine", "withEp", "progPic", "isNew", "decodeXml", "xmltvTime", "compact"].map(fnOf).join("\n") + "\nreturn { withEp, progPic, isNew, decodeXml, xmltvTime, compact };")();

const cutUp = (b, sizes) => { const l = []; let i = 0, k = 0; while (i < b.length) { const n = sizes[k++ % sizes.length]; l.push(new Uint8Array(b.subarray(i, i + n))); i += n; } return l; };
const text = (buf, sizes) => R.run(R.pieces(cutUp(buf, sizes || [70000])), { t: "start", mode: "raw" }).then((m) => m.s);
const no = (p, re) => p.then(() => { throw new Error("should have failed: " + re); }, (e) => { if (!re.test(e.message)) throw new Error("failed with: " + e.message + ", not " + re); });

const NOW = Date.UTC(2026, 0, 10, 12), H = 3600000;
const stamp = (t, z) => { const d = new Date(t + (z || 0) * 60000).toISOString().replace(/[-:T]/g, "").slice(0, 14), a = Math.abs(z || 0); return d + " " + (z < 0 ? "-" : "+") + String(Math.floor(a / 60)).padStart(2, "0") + String(a % 60).padStart(2, "0"); };
function xmltv(nCh, hours, extra) {
    const l = ['<?xml version="1.0" encoding="UTF-8"?>\n<tv generator-info-name="x">\n'];
    for (let c = 0; c < nCh; c++) l.push(`<channel id="ch${c}.fr"><display-name lang="fr">Cha\u00eene ${c} &amp; Co HD</display-name>${c % 3 ? `<icon src="http://x.example/${c}.png?a=1&amp;b=2" />` : ""}</channel>\n`);
    for (let c = 0; c < nCh; c++) for (let h = 0; h < hours; h++) {
        const st = NOW - 12 * H + h * H;
        l.push(`<programme start="${stamp(st, 60)}" stop="${stamp(st + H, 60)}" channel="ch${c}.fr"><title lang="fr">Film ${h} l&apos;\u00e9t\u00e9 ${c % 7 ? "" : "<![CDATA[<b>]]>"}</title>` +
            (h % 4 === 0 ? `<sub-title>Partie ${h}</sub-title><episode-num system="xmltv_ns">1.${h}.0/1</episode-num>` : "") + (h % 5 === 0 ? `<episode-num system="themoviedb.org">movie/${h}</episode-num><icon src="http://p.example/${h}.jpg"/>` : "") +
            `<desc>R\u00e9sum\u00e9 ${"x".repeat(h * 9)} &#233;</desc>${h % 6 ? "" : h % 12 ? "<new/>" : "<new />"}</programme>\n`);
    }
    return Buffer.from(l.join("") + (extra || "") + "</tv>\n", "utf8");
}
// what the helper makes of the same file (service.js guideFetch), plots up to plotTo
function reference(buf, want, from, to, plotTo) {
    const out = {}, re = /<(programme|channel)\b([^>]*)>([\s\S]*?)<\/\1>/g, s = buf.toString("utf8"); let m;
    while ((m = re.exec(s))) {
        if (m[1] === "channel") continue;
        const ch = S.decodeXml((m[2].match(/channel="([^"]*)"/) || [])[1]), st = S.xmltvTime((m[2].match(/start="([^"]*)"/) || [])[1]), sp = S.xmltvTime((m[2].match(/stop="([^"]*)"/) || [])[1]);
        if (!want[ch] || !st || sp < from || st > to) continue;
        const t = S.decodeXml((m[3].match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1]), row = [st, sp, t, ""];
        if (st < plotTo) { row[3] = S.withEp(m[3], t, S.decodeXml((m[3].match(/<desc[^>]*>([\s\S]*?)<\/desc>/) || [])[1])); const p = S.progPic(m[3]); if (p) row.push(p); }
        else if (S.isNew(m[3])) row.push("\nnew");
        (out[ch] = out[ch] || []).push(row);
    }
    return out;
}
async function readGuide(buf, want, from, to, plotTo, sizes, room) {
    const got = {}; let names = {}, parts = 0;
    const end = await R.run(R.pieces(cutUp(buf, sizes || [60000])), { t: "start", mode: "guide", from, to, plotTo, room: room || 1e9 }, {
        names: (n) => { Object.assign(names, n); return Object.keys(n).filter((id) => want[id]); },
        rows: (m) => { parts++; const j = JSON.parse(m.s); assert.deepStrictEqual(Object.keys(j).sort(), m.ids.slice().sort()); Object.keys(j).forEach((id) => { got[id] = (got[id] || []).concat(j[id]); }); }
    });
    return { got, names, end, parts };
}

(async () => {
    // ---- gzip
    const all = [Buffer.alloc(0), Buffer.from("a"), Buffer.from("abc".repeat(100000)), Buffer.from(crypto.randomBytes(300000).toString("base64")), xmltv(30, 60)];
    for (const b of all) for (const level of [0, 1, 6, 9]) for (const strategy of [zlib.constants.Z_DEFAULT_STRATEGY, zlib.constants.Z_FIXED, zlib.constants.Z_HUFFMAN_ONLY]) {
        const z = zlib.gzipSync(b, { level, strategy });
        for (const sizes of [[1 << 20], [1, 7, 333, 5000], [977]]) assert.strictEqual(await text(z, sizes), b.toString("utf8"), "gzip " + b.length + " level " + level);
    }
    const named = Buffer.concat([Buffer.from([31, 139, 8, 8 | 16 | 4, 0, 0, 0, 0, 0, 3, 2, 0, 9, 9]), Buffer.from("epg.xml\0a comment\0"), zlib.gzipSync(all[2]).subarray(10)]);
    assert.strictEqual(await text(named, [3, 50]), all[2].toString());
    assert.strictEqual(await text(Buffer.concat([zlib.gzipSync("one"), zlib.gzipSync("two")])), "onetwo", "two files in one");
    assert.strictEqual(await text(Buffer.concat([zlib.gzipSync("one".repeat(500)), Buffer.alloc(40)])), "one".repeat(500), "zeros after it");
    await no(text(zlib.gzipSync(all[4]).subarray(0, 9000)), /cut/);
    { const z = Buffer.from(zlib.gzipSync(all[4])); z[5000] ^= 255; z[5001] ^= 255; await no(text(z), /gzip|cut/); }
    console.log("gzip: equal to Node's, cut and broken files refused");

    // ---- guides
    const from = NOW - 6 * H, to = NOW + 72 * H, plotTo = NOW + 30 * H, x = xmltv(250, 100), want = {};
    for (let c = 0; c < 250; c += 2) want["ch" + c + ".fr"] = 1;
    const ref = reference(x, want, from, to, plotTo);
    for (const b of [x, zlib.gzipSync(x)]) for (const sizes of [[60000], [1000, 13, 77777]]) {
        const g = await readGuide(b, want, from, to, plotTo, sizes);
        assert.deepStrictEqual(g.got, ref);
        assert.strictEqual(Object.keys(g.names).length, 250);
        assert.strictEqual(g.names["ch4.fr"], "Cha\u00eene 4 & Co HD");
        assert(g.parts > 1 && g.end.count === Object.keys(ref).reduce((n, k) => n + ref[k].length, 0));
    }
    // channels written after the first programmes (several guides put together), single quotes, one with nothing in it
    const mixed = Buffer.from('<tv><channel id="a"><display-name>A</display-name></channel><programme start="' + stamp(NOW) + '" stop="' + stamp(NOW + H) + '" channel="a"><title>1</title></programme><channel id="e"/>' +
        "<channel id='b'><display-name>B</display-name></channel><programme start='" + stamp(NOW) + "' stop='" + stamp(NOW + H) + "' channel='b'><title>2</title></programme></tv>");
    const mg = await readGuide(mixed, { a: 1, b: 1 }, from, to, plotTo);
    assert.deepStrictEqual([mg.got.a[0][2], mg.got.b[0][2]], ["1", "2"]);
    // channels alone, no programme yet
    assert.deepStrictEqual((await readGuide(Buffer.from('<tv><channel id="a"><display-name>A</display-name></channel></tv>'), { a: 1 }, from, to, plotTo)).names, { a: "A" });
    // programmes alone, no channel said: the ids asked are kept all the same
    const alone = await R.run(R.pieces([new Uint8Array(Buffer.from('<tv><programme start="' + stamp(NOW) + '" stop="' + stamp(NOW + H) + '" channel="a"><title>1</title></programme><programme start="' + stamp(NOW) + '" stop="' + stamp(NOW + H) + '" channel="b"><title>2</title></programme></tv>'))]),
        { t: "start", mode: "guide", from, to, plotTo, room: 1e9 }, { names: (n) => { assert.deepStrictEqual(n, {}); return ["a"]; }, rows: (m) => { assert.deepStrictEqual(m.ids, ["a"]); } });
    assert.strictEqual(alone.count, 1);
    // ISO-8859-1 said in its first line
    const latin = Buffer.from('<?xml version="1.0" encoding="ISO-8859-1"?><tv><channel id="a"><display-name>T\u00e9l\u00e9</display-name></channel></tv>', "latin1");
    assert.strictEqual((await readGuide(latin, {}, from, to, plotTo)).names.a, "T\u00e9l\u00e9");
    // past the room, no more plots, the titles still
    const every = {}; for (let c = 0; c < 250; c++) every["ch" + c + ".fr"] = 1;
    const small = await readGuide(x, every, from, to, plotTo, null, 100000), whole = await readGuide(x, every, from, to, plotTo);
    assert.strictEqual(small.end.count, whole.end.count);
    assert(small.end.size < whole.end.size);
    await no(readGuide(Buffer.from("<html><body>Not found</body></html>".repeat(20)), {}, from, to, plotTo), /not a TV guide/);
    await no(readGuide(zlib.gzipSync(x).subarray(0, 20000), want, from, to, plotTo), /cut/);
    // by name
    const m = JSON.parse((await R.run(R.pieces([new Uint8Array(zlib.gzipSync(x))]), { t: "start", mode: "match", names: [S.compact("Cha\u00eene 3 & Co HD"), "#id:ch8.fr", "nothing"], from, to })).s);
    assert.deepStrictEqual(Object.keys(m.chans).sort(), ["#id:ch8.fr", S.compact("Cha\u00eene 3 & Co HD")].sort());
    assert.deepStrictEqual(m.chans["#id:ch8.fr"], reference(x, { "ch8.fr": 1 }, from, to, Infinity)["ch8.fr"]);
    assert.strictEqual(m.icons["#id:ch8.fr"], "http://x.example/8.png?a=1&b=2");
    console.log("guides: the helper's rows, names, pictures and plots; cut or wrong files refused");

    // ---- programmes without their end ("stop": XMLTV lets them come so): it is the start of the next one, on both sides
    const endsOf = new Function("HOUR", /^    function ends\([\s\S]*?\n    \}/m.exec(fs.readFileSync(path.join(ROOT, "samsung/js/nohelper.js"), "utf8"))[0] + "\nreturn ends;")(H);
    const E = new Function(["guideEnds", "guideSkip"].map(fnOf).join("\n") + "\nreturn { guideEnds, guideSkip };")();
    const noEnd = Buffer.from(x.toString("utf8").replace(/ stop="[^"]*"/g, "")), og = await readGuide(noEnd, want, from, to, plotTo);
    assert.deepStrictEqual(Object.keys(og.got).sort(), Object.keys(ref).sort());
    Object.keys(ref).forEach((id) => { assert(og.got[id].every((r) => r[1] === 0)); assert.deepStrictEqual(endsOf(og.got[id], from, to), ref[id]); });
    const om = JSON.parse((await R.run(R.pieces([new Uint8Array(noEnd)]), { t: "start", mode: "match", names: ["#id:ch8.fr"], from, to })).s);
    assert.deepStrictEqual(endsOf(om.chans["#id:ch8.fr"], from, to), reference(x, { "ch8.fr": 1 }, from, to, Infinity)["ch8.fr"]);
    // [start, end or 0] in hours -> the ends: a gap, two at the same time, one that has its end, the last one
    const L = [[1, 0], [2, 0], [2, 0], [5, 6], [9, 0], [9, 10], [12, 0]], want2 = [2, 5, 5, 6, 12, 10, 13], s2 = L.map((p) => p[0] * H), e2 = L.map((p) => p[1] * H);
    assert.deepStrictEqual(endsOf(L.map((p) => [p[0] * H, p[1] * H]), 0, 99 * H).map((p) => p[1] / H), want2);
    assert.deepStrictEqual(endsOf([[9, 0], [1, 0], [5, 0]].map((p) => [p[0] * H, 0]), 0, 99 * H).map((p) => p[1] / H), [5, 9, 10]);      // a file that is not in order
    E.guideEnds(s2, e2, L.length, H); assert.deepStrictEqual(e2.map((t) => t / H), want2);
    assert.deepStrictEqual([[from - 25 * H, 0], [from - 23 * H, 0], [from - 2 * H, from - H], [from - 2 * H, from], [to + 1, 0]].map((p) => E.guideSkip(p[0], p[1], from, to)), [true, false, true, false, true]);
    console.log("guides without ends: each programme until the next one, the same as the helper");

    // ---- lists
    const FIELDS = ["stream_id", "name", "year|releaseDate|release_date", "stream_icon", "category_id", "rating", "added"], NUM = { stream_id: 1, category_id: 1, rating: 1, added: 1, year: 1 }, items = [];
    for (let i = 0; i < 5000; i++) items.push({ num: i, name: i === 7 ? "1917" : 'Film "' + i + '" [x] {y} \\', stream_id: i, stream_icon: "http:\/\/x\/" + i + ".jpg", rating: i % 3 ? "7.5" : "", added: String(1700000000 + i), category_id: "12", releaseDate: "2024-01-0" + (1 + i % 9), more: { a: [1, { b: "}]" }] } });
    const rows = [], lb = Buffer.from("\ufeff " + JSON.stringify(items));
    const le = await R.run(R.pieces(cutUp(lb, [50000, 11])), { t: "start", mode: "list", fields: FIELDS, numeric: NUM }, { rows: (p) => { JSON.parse(p.s).forEach((r) => rows.push(r)); } });
    assert.strictEqual(le.n, 5000); assert.strictEqual(rows.length, 5000);
    assert.deepStrictEqual(rows[7], [7, "1917", "2024-01-08", "http://x/7.jpg", 12, 7.5, 1700000007]);
    assert.deepStrictEqual(rows[9], [9, 'Film "9" [x] {y} \\', "2024-01-01", "http://x/9.jpg", 12, null, 1700000009]);
    const list = (b) => R.run(R.pieces([new Uint8Array(Buffer.from(b))]), { t: "start", mode: "list", fields: FIELDS, numeric: NUM }, { rows() {} });
    assert.strictEqual((await list("[]")).n, 0);
    await no(list('{"user_info":{"auth":0}}'), /not a list/);
    await no(list(""), /not a list/);
    await no(list('[{"name":"a"},{"name":'), /cut/);
    console.log("lists: every row, the fields kept, refusals and cuts seen");

    if (process.argv.includes("--speed")) {
        const big = xmltv(3000, 90), z = zlib.gzipSync(big), w = {}; for (let c = 0; c < 3000; c++) w["ch" + c + ".fr"] = 1;
        let t = Date.now(); await text(z, [65536]); const a = Date.now() - t; t = Date.now(); const g = await readGuide(z, w, from, to, plotTo, [65536]);
        console.log("speed: " + (big.length / 1e6).toFixed(0) + " MB of guide (" + (z.length / 1e6).toFixed(1) + " MB packed): unpacked in " + a + " ms, read whole in " + (Date.now() - t) + " ms, " + g.end.count + " programmes, on this PC's page (8 ms at a time)");
    }
})().catch((e) => { console.error(e); process.exit(1); });

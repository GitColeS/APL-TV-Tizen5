/* folders-check.js (3.1, #210): the movies and series of a folder or a USB drive. The helper's real code (app/service/service.js,
   desktop/folders.js) and the page's (app/js/folders.js) run in Node on a folder made up for the test:
     node tools/folders-check.js
   First what may be read: everything that tries to get out of the chosen folder, to ask without being the app, or to read
   another kind of file must come back empty. Then what the files are taken for, their subtitles, and what the account is sent. */
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), net = require("net"), http = require("http"), vm = require("vm"), crypto = require("crypto");
const APP = path.join(__dirname, "..", "app"), PORT = +process.env.FPORT || 18913;
let n = 0, bad = 0, groupName = "", groupBad = 0;
function group(name) { if (groupName) console.log((groupBad ? "FAIL  " : "ok    ") + groupName); groupName = name; groupBad = 0; }
function is(what, got, want) { n++; if (JSON.stringify(got) === JSON.stringify(want)) return; bad++; groupBad++; console.log("      " + what + ": " + JSON.stringify(got) + " (should be " + JSON.stringify(want) + ")"); }
const idOf = (rel) => crypto.createHash("sha256").update("apl folder\n" + rel).digest("hex").slice(0, 20);

/* ---------- the helper: app/service/service.js as on a computer, on a port of its own ---------- */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "apl-folders-")), ROOT = path.join(TMP, "Videos"), OUT = path.join(TMP, "Private"), SECRET = "THIS-MUST-NEVER-LEAVE-" + "x".repeat(2000);
const said = [];
function put(rel, text, root) { const p = path.join(root || ROOT, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); return p; }
function helper() {
    const make = http.createServer;
    let srv = null;
    http.createServer = function (fn) { srv = make.call(http, fn); const listen = srv.listen; srv.listen = () => listen.call(srv, PORT, "127.0.0.1"); return srv; };
    global.APLTV_NO_START = true;
    const svc = require(path.join(APP, "service", "service.js"));
    svc.onStart();
    http.createServer = make;
    return new Promise((ok) => srv.once("listening", () => ok(srv)));
}
// asked word for word (Node's own client would tidy the address)
function raw(line, headers, from) {
    return new Promise((ok) => {
        const s = net.connect(PORT, "127.0.0.1"), l = [];
        const h = Object.assign({ Host: "127.0.0.1:" + PORT }, headers || {});
        s.on("connect", () => s.write(line + " HTTP/1.1\r\n" + Object.keys(h).filter((k) => h[k] !== null).map((k) => k + ": " + h[k]).join("\r\n") + "\r\nConnection: close\r\n\r\n"));
        s.on("data", (d) => l.push(d)); s.on("error", () => ok({ status: 0, body: "", head: "" }));
        s.on("close", () => { const t = Buffer.concat(l).toString("latin1"), i = t.indexOf("\r\n\r\n"); ok({ status: +(/^HTTP\/1\.1 (\d+)/.exec(t) || [])[1] || 0, head: t.slice(0, i), body: t.slice(i + 4) }); });
        s.setTimeout(20000, () => s.destroy());
    });
}
const get = (u, h) => raw("GET " + u, h);
const json = async (u) => { const r = await get(u); try { return JSON.parse(/chunked/i.test(r.head) ? r.body.replace(/(?:^|\r\n)[0-9a-f]+\r\n/gi, "").replace(/\r\n$/, "") : r.body); } catch (e) { return { bad: r.status }; } };
function link(to, at, kind) { try { fs.symlinkSync(to, at, kind); return true; } catch (e) { return false; } }

async function reading() {
    const make = require("../desktop/folders.js"), dir = path.join(TMP, "data");
    put("Alien (1979).mp4", "0123456789".repeat(100)); put("Alien (1979).en.srt", "1\n00:00:01,000 --> 00:00:02,000\nHello\n"); put("Alien (1979).txt", SECRET); put("notes.docx", SECRET); put("keys.json", SECRET);
    put("Shows/Dark/Season 1/Dark S01E01.mkv", "abc"); put("Shows/Dark/Season 1/Subs/2_English.srt", "x"); put(".hidden/secret.mp4", SECRET); put("$RECYCLE.BIN/old.mp4", SECRET); put("...And Justice for All (1979).mkv", "ok");
    put("code/index.ts", "let a = 1;"); put("empty.mp4", ""); put("later/film.mp4", "will be swapped"); put("later2/clip.mp4", "will be swapped too");
    const secret = put("secret.mp4", SECRET, OUT); put("sub/deep.mp4", SECRET, OUT); put("film.mp4", SECRET, OUT);
    const junction = link(OUT, path.join(ROOT, "way-out"), "junction"), flink = link(secret, path.join(ROOT, "linked.mp4"), "file");
    let chosen = ROOT;
    const F0 = make({ dir, choose: async () => chosen, log: (t) => said.push(t) });
    let F = F0;
    global.APLTV_FOLDERS = (q, r) => F.handle(q, r);
    const srv = await helper();

    group("a folder chosen, and what it holds");
    is("the page learns its name, not where it is", Object.keys(await F.pick()).sort(), ["drive", "id", "name", "up"]);
    const f = F.list()[0], K = () => "/folder/" + F.key() + "/", A = () => K() + f;
    const L = await json(A() + "/list"), names = (L.files || []).map((x) => x[1]);
    is("only videos and subtitles, nothing hidden, no link followed", names, ["...And Justice for All (1979).mkv", "Alien (1979).en.srt", "Alien (1979).mp4", "Shows/Dark/Season 1/Dark S01E01.mkv", "Shows/Dark/Season 1/Subs/2_English.srt", "later/film.mp4", "later2/clip.mp4"]);
    is("the way out was really there (a junction)", junction && fs.existsSync(path.join(ROOT, "way-out", "secret.mp4")), true);
    if (!flink) console.log("      (this Windows account may not make links to files: only the junctions and the poisoned lists are tried)");
    is("numbers for the files, no path", L.files.every((x) => /^[0-9a-f]{20}$/.test(x[0])) && !JSON.stringify(L).includes(TMP.split(path.sep).pop()), true);
    is("asked again: the same", await json(A() + "/list?sig=" + L.sig), { ok: 1, same: 1, sig: L.sig });
    const id = idOf("Alien (1979).mp4"), V = () => A() + "/v/" + id + ".mp4";

    group("a video, whole and by pieces");
    let r = await get(V());
    is("whole", [r.status, r.body.length, /content-type: video\/mp4/i.test(r.head), /accept-ranges: bytes/i.test(r.head), /nosniff/i.test(r.head)], [200, 1000, true, true, true]);
    r = await get(V(), { Range: "bytes=5-14" }); is("a piece", [r.status, r.body, (/content-range: (.*)/i.exec(r.head) || [])[1]], [206, "5678901234", "bytes 5-14/1000"]);
    r = await get(V(), { Range: "bytes=995-" }); is("to the end", [r.status, r.body], [206, "56789"]);
    r = await get(V(), { Range: "bytes=-3" }); is("the last bytes", [r.status, r.body], [206, "789"]);
    r = await get(V(), { Range: "bytes=990-99999" }); is("past the end", [r.status, r.body.length], [206, 10]);
    for (const x of ["bytes=1000-", "bytes=5000-6000", "bytes=9-3", "bytes=-0"]) { r = await get(V(), { Range: x }); is("nothing there: " + x, [r.status, r.body, /content-range: bytes \*\/1000/i.test(r.head)], [416, "", true]); }
    for (const x of ["bytes=a-b", "bytes=1-2,5-6", "lines=1-2", "bytes=--5"]) { r = await get(V(), { Range: x }); is("not understood, the whole file: " + x, [r.status, r.body.length], [200, 1000]); }
    r = await raw("HEAD " + V()); is("its length alone", [r.status, r.body, /content-length: 1000/i.test(r.head)], [200, "", true]);
    is("its subtitles, by their names beside it", (await json(A() + "/check/" + id)).subs, [[idOf("Alien (1979).en.srt") + ".srt", "Alien (1979).en.srt"]]);
    is("the Subs folder's too", (await json(A() + "/check/" + idOf("Shows/Dark/Season 1/Dark S01E01.mkv"))).subs, [[idOf("Shows/Dark/Season 1/Subs/2_English.srt") + ".srt", "Subs/2_English.srt"]]);

    group("trying to get out of the folder");
    const tries = [];
    async function out(what, u, h, line) { const x = line ? await raw(line, h) : await get(u, h); tries.push(what); is(what, [x.status >= 200 && x.status < 300 && !/"ok":0/.test(x.body), /MUST-NEVER/.test(x.body)], [false, false]); }
    for (const p of ["../Private/secret.mp4", "..%2FPrivate%2Fsecret.mp4", "..%5CPrivate%5Csecret.mp4", "%2e%2e/Private/secret.mp4", "..%252fPrivate%252fsecret.mp4", "....//Private/secret.mp4", "..;/Private/secret.mp4", "%c0%ae%c0%ae/Private/secret.mp4",
        "way-out/secret.mp4", "Alien%20(1979).mp4", "Alien (1979).txt", id + "/../../../../Private/secret.mp4", id + ".mp4/../../Private/secret.mp4", id + ".mp4%00.txt", id + ".mp4::$DATA", id + ".mp4:secret", id.toUpperCase() + ".mp4", id + ".mp4/", "/" + id + ".mp4",
        encodeURIComponent(secret), "file:///" + secret.replace(/\\/g, "/"), "\\\\127.0.0.1\\c$\\Windows\\win.ini", "C:/Windows/win.ini", "/etc/passwd", "CON", "NUL.mp4"]) await out("a path instead of a number: " + p.replace(TMP, ""), A() + "/v/" + p);
    await out("a path instead of the folder", K() + "../Private/v/" + id + ".mp4"); await out("a path instead of the folder, written otherwise", K() + "%2e%2e/v/" + id + ".mp4");
    await out("an address with its host in it", "", null, "GET http://127.0.0.1:" + PORT + V());
    for (const p of ["way-out/secret.mp4", "linked.mp4", "../Private/secret.mp4", "Alien (1979).txt", "keys.json", ".hidden/secret.mp4", "$RECYCLE.BIN/old.mp4", secret, "code/index.ts", "empty.mp4"]) for (const e of ["mp4", "txt", "ts"]) await out("the number a file would have, if it was listed: " + p.replace(TMP, "") + " as ." + e, A() + "/v/" + idOf(p) + "." + e);
    for (const e of ["txt", "srt", "exe", "mkv", "MP4", "json"]) await out("a video asked as ." + e, A() + "/v/" + id + "." + e);

    group("a list that was changed by hand on the disk");
    const file = path.join(dir, "folders", f + ".json"), good = fs.readFileSync(file, "utf8"), evil = ["../Private/secret.mp4", "..\\Private\\secret.mp4", "Shows/../../Private/secret.mp4", secret, "way-out/secret.mp4", "way-out/sub/deep.mp4", "Alien (1979).txt", "keys.json", "linked.mp4", "Alien (1979).mp4::$DATA", "Alien (1979).txt:x.mp4", "", ".", "..", "C:secret.mp4", "\\\\?\\" + secret, "\\\\localhost\\" + secret.replace(":", "$")];
    const o = JSON.parse(good); o.files = o.files.concat(evil.map((x) => [x, 2000, 1])); fs.writeFileSync(file, JSON.stringify(o));
    F = make({ dir, choose: async () => chosen, log: (t) => said.push(t) });          // a restart: that list is read
    for (const x of evil) { for (const e of ["mp4", "txt", "json"]) await out("listed, but outside or not a video: " + x.replace(TMP, "") + " as ." + e, A() + "/v/" + idOf(x) + "." + e); is("and not looked at either: " + x.replace(TMP, ""), (await json(A() + "/check/" + idOf(x))).ok, 0); }
    is("the real ones still play from that list", (await get(V())).status, 200);

    group("a file or a folder changed for a way out after it was listed");
    fs.rmSync(path.join(ROOT, "later"), { recursive: true }); link(OUT, path.join(ROOT, "later"), "junction");
    is("the way out is there", fs.readFileSync(path.join(ROOT, "later", "film.mp4"), "utf8").slice(0, 9), "THIS-MUST");
    await out("its folder became a junction to another one", A() + "/v/" + idOf("later/film.mp4") + ".mp4");
    fs.rmSync(path.join(ROOT, "later2", "clip.mp4"));
    if (link(secret, path.join(ROOT, "later2", "clip.mp4"), "file")) await out("the file became a link", A() + "/v/" + idOf("later2/clip.mp4") + ".mp4");
    else { fs.mkdirSync(path.join(ROOT, "later2", "clip.mp4")); await out("the file became a folder", A() + "/v/" + idOf("later2/clip.mp4") + ".mp4"); }

    group("asked by someone else than the app");
    const other = crypto.randomBytes(16).toString("hex");
    await out("without the secret", "/folder/" + f + "/list"); await out("with another secret", "/folder/" + other + "/" + f + "/list"); await out("with the first letters of the secret", "/folder/" + F.key().slice(0, 31) + (F.key().slice(-1) === "0" ? "1/" : "0/") + f + "/v/" + id + ".mp4");
    await out("with the secret of the start before", "/folder/" + F0.key() + "/" + f + "/v/" + id + ".mp4");
    for (const h of ["evil.example", "evil.example:" + PORT, "127.0.0.1.evil.example", "192.168.1.20:" + PORT, "localhost.evil.example", "", null]) await out("a website whose name points here (Host: " + h + ")", V(), { Host: h });
    for (const h of ["https://evil.example", "http://127.0.0.1.evil.example", "http://127.0.0.1:9999"]) await out("a website's page (Origin: " + h + ")", V(), { Origin: h });
    for (const m of ["POST", "PUT", "DELETE", "PATCH", "PROPFIND", "TRACE"]) await out(m, "", null, m + " " + V());
    // another device of the home: the same request, from its address
    for (const from of ["192.168.1.20", "::ffff:192.168.1.20", "fe80::1", "127.0.0.2.evil", ""]) {
        const got = await new Promise((ok) => { const res = { writeHead: (s) => { res.s = s; }, end: (b) => ok([res.s, b || ""]), on: () => 0, setHeader: () => 0 }; F.handle({ url: V(), method: "GET", headers: { host: "127.0.0.1:" + PORT }, socket: { remoteAddress: from } }, res); });
        tries.push("from " + from); is("another device (" + from + ")", got, [403, ""]);
    }
    is("the app itself still can", (await get(V())).status, 200);

    group("two folders, and one let go");
    chosen = OUT; const g = (await F.pick()).id; await json(K() + g + "/list");
    is("the second one's file, by its own number", (await get(K() + g + "/v/" + idOf("secret.mp4") + ".mp4")).status, 200);
    is("not through the first one", (await get(A() + "/v/" + idOf("secret.mp4") + ".mp4")).status, 404);
    is("the same folder chosen again: the same number", (await F.pick()).id, g);
    F.drop(g);
    is("let go: nothing more of it", [(await get(K() + g + "/v/" + idOf("secret.mp4") + ".mp4")).status, (await json(K() + g + "/list")).why, fs.existsSync(path.join(dir, "folders", g + ".json"))], [404, "unknown", false]);

    group("what is new, and a drive that is away");
    let asked = 0; const lstat = fs.promises.lstat; fs.promises.lstat = function () { asked++; return lstat.apply(this, arguments); };
    put("New (2020).mkv", "new"); const L2 = await json(A() + "/list?sig=" + L.sig);
    is("one more file: the list again, only that one looked at, and the two that are no video yet", [L2.files.some((x) => x[1] === "New (2020).mkv"), asked], [true, 3]);
    const sig2 = L2.sig;
    put("Alien (1979).fr.srt", "x"); fs.rmSync(path.join(ROOT, "New (2020).mkv"));
    const L3 = await json(A() + "/list?sig=" + sig2); is("one gone, a subtitle more", [L3.files.some((x) => x[1] === "New (2020).mkv"), L3.files.some((x) => x[1] === "Alien (1979).fr.srt")], [false, true]);
    is("the file that is gone says so", (await json(A() + "/check/" + idOf("New (2020).mkv"))), { ok: 0, why: "gone" });
    fs.rmSync(path.join(ROOT, "Alien (1979).en.srt")); is("a file gone since the list", (await json(A() + "/check/" + idOf("Alien (1979).en.srt"))).why, "gone");
    fs.renameSync(ROOT, ROOT + "-away");
    let t = Date.now(); const aw = [(await json(A() + "/list")).why, (await json(A() + "/check/" + id)).why, (await get(V())).status];
    is("the drive away: said, in a moment", [aw, Date.now() - t < 8000], [["away", "away", 503], true]);
    fs.renameSync(ROOT + "-away", ROOT);
    is("it is back: it plays, with the same numbers", [(await get(V())).status, (await json(A() + "/check/" + id)).ok], [200, 1]);

    group("5,000 files");
    const BIG = path.join(TMP, "Big");
    for (let i = 0; i < 5000; i++) { if (i % 50 === 0) fs.mkdirSync(path.join(BIG, "Show " + i / 50, "Season 1"), { recursive: true }); fs.writeFileSync(path.join(BIG, "Show " + Math.floor(i / 50), "Season 1", "S01E" + (i % 50 + 1) + ".mkv"), "x"); }
    chosen = BIG; const b = (await F.pick()).id; t = Date.now(); const LB = await json(K() + b + "/list"), t1 = Date.now() - t; asked = 0; t = Date.now(); const LC = await json(K() + b + "/list?sig=" + LB.sig), t2 = Date.now() - t;
    is("all of them, then the same without one file looked at again", [LB.files.length, LC.same, asked], [5000, 1, 0]);
    fs.promises.lstat = lstat;
    console.log("      5,000 files: " + t1 + " ms the first time, " + t2 + " ms the next ones; " + tries.length + " ways to get out or in tried");
    is("no path and no name in the helper's log", said.filter((x) => /Alien|Private|Videos|secret|Dark|[\\/]/.test(x)), []);
    srv.close();
    return LB.files;
}

/* ---------- the page: what the files are ---------- */
// a page that answers anything (as tools/debrid-check.js)
function any() { return new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === "length" ? 0 : any(), apply: any, construct: any, set: () => true }); }
function screen(saved) {
    const store = new Map(Object.keys(saved || {}).map((k) => ["apltv." + k, JSON.stringify(saved[k])])), logs = [], db = {};
    const ls = { getItem: (k) => store.has(k) ? store.get(k) : null, setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); }, key: (i) => Array.from(store.keys())[i] || null, get length() { return store.size; } };
    const sb = { console: { log() {}, warn() {}, error() {} }, setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 1)), clearTimeout, setInterval: () => 0, clearInterval() {}, localStorage: ls, sessionStorage: ls, navigator: { userAgent: "Node", language: "en-US" }, location: { search: "", hash: "", href: "file:///index.html", protocol: "file:" },
        document: new Proxy({}, { get: (t, k) => k === "hidden" ? false : k === "querySelector" ? () => null : k === "querySelectorAll" ? () => [] : /EventListener$/.test(String(k)) ? () => 0 : any() }), addEventListener() {}, removeEventListener() {}, screen: { width: 1920, height: 1080 }, innerWidth: 1920, innerHeight: 1080, FormData, matchMedia: () => ({ matches: false, addListener() {} }), XMLHttpRequest: function () {}, TextDecoder, TextEncoder, Uint8Array, crypto: crypto.webcrypto, fetch: () => Promise.reject(new Error("no network")), performance, btoa, atob, URL, Blob,
        APLDesktop: { folders: { key: () => "0".repeat(32), pick: () => Promise.resolve(null), drop() {} } } };
    sb.window = sb.self = sb; sb.Image = function () {};
    vm.createContext(sb);
    ["js/i18n.js", "js/core.js", "js/smart.js", "js/titles.js", "js/stremio.js", "js/debrid.js", "js/data.js", "js/folders.js", "js/account.js"].forEach((f) => {
        vm.runInContext(fs.readFileSync(path.join(APP, f), "utf8"), sb, { filename: f });
        if (f !== "js/core.js") return;
        const TV = sb.TV; TV.calm = (fn) => { fn(); return 0; }; TV.uncalm = () => 0; TV.log = (m) => logs.push(TV.redact(String(m)));
        TV.idb = { get: (k) => Promise.resolve(db[k]), set: (k, v) => { db[k] = v; return Promise.resolve(true); }, del: (k) => { delete db[k]; return Promise.resolve(); } };
        TV.http = () => Promise.resolve({ status: 0, text: "" });
    });
    return { sb, TV: sb.TV, X: sb.TV.folders.x, store, logs, get: (k) => store.has("apltv." + k) ? JSON.parse(store.get("apltv." + k)) : undefined };
}
function recognition(S) {
    group("what a file is, from its name");
    const w = (p, top, alone) => { const r = S.X.what(p, top || "", !!alone); return r.show ? r.show + (r.year ? " (" + r.year + ")" : "") + " S" + r.season + "E" + r.episode + (r.last > r.episode ? "-" + r.last : "") + (r.name ? " · " + r.name : "") : r.title + (r.year ? " (" + r.year + ")" : ""); };
    const C = [
        ["The Matrix (1999).mkv", "The Matrix (1999)"], ["The.Matrix.1999.1080p.BluRay.x264-GROUP.mkv", "The Matrix (1999)"], ["Movies/Amelie (2001)/Amelie (2001) [1080p].mp4", "Amelie (2001)"], ["1917 (2019).mkv", "1917 (2019)"], ["2001 A Space Odyssey 1968 2160p.mkv", "2001 A Space Odyssey (1968)"], ["2012.mkv", "2012"], ["Blade Runner 2049 (2017).mkv", "Blade Runner 2049 (2017)"],
        ["Se7en.1995.mkv", "Se7en (1995)"], ["Holiday in Rome.mp4", "Holiday in Rome"], ["birthday_party.mp4", "Birthday Party"], ["a-day-at-the-beach.mp4", "A Day At The Beach"], ["Spider-Man (2002).mkv", "Spider-Man (2002)"], ["Le.Fabuleux.Destin.2001.FRENCH.DVDRip.avi", "Le Fabuleux Destin (2001)"], ["[2010] Inception.mkv", "Inception (2010)"], ["Apollo 13 (1995).mkv", "Apollo 13 (1995)"], ["Ocean's 8 2018 720p.mkv", "Ocean's 8 (2018)"], ["Star Wars Episode 4 A New Hope (1977).mkv", "Star Wars Episode 4 A New Hope (1977)"],
        ["Shows/Breaking Bad (2008)/Season 1/Breaking Bad S01E02 - Cat's in the Bag.mkv", "Breaking Bad (2008) S1E2 · Cat's in the Bag"], ["Breaking.Bad.S01E03.1080p.WEB-DL.mkv", "Breaking Bad S1E3"], ["The Office US/The.Office.US.S02E05.720p.mkv", "The Office US S2E5"], ["Dark/S01/S01E01.mkv", "Dark S1E1"], ["Dark/Season 01/01 - Secrets.mkv", "Dark S1E1 · Secrets"], ["Dark/Season 2/E05.mkv", "Dark S2E5"], ["Dark/Saison 2/Episode 6.mkv", "Dark S2E6"],
        ["Friends/Season 1/Friends 1x02 The Sonogram.avi", "Friends S1E2 · The Sonogram"], ["Lost/Lost - 3x07-08.mkv", "Lost S3E7-8"], ["Fargo/Fargo S01E01E02.mkv", "Fargo S1E1-2"], ["Firefly/Specials/Firefly S00E01.mkv", "Firefly S0E1"], ["Sherlock/Specials/01 - Unaired Pilot.mkv", "Sherlock S0E1 · Unaired Pilot"],
        ["Series/BB/Season 1/Breaking Bad S01E01.mkv", "Breaking Bad S1E1"], ["Series/Breaking Bad/Season 1/BB S01E01.mkv", "Breaking Bad S1E1"], ["TV Shows/The Wire/Season 1/wire.s01e01.mkv", "The Wire S1E1"], ["Downloads/The.Bear.S01E01.mkv", "The Bear S1E1"], ["The Last of Us (2023)/Season 1/The Last of Us - S01E03 - Long, Long Time.mkv", "The Last of Us (2023) S1E3 · Long, Long Time"],
        ["Naruto/Season 1/[Group] Naruto - 05 [1080p].mkv", "Naruto S1E5"], ["Naruto/Season 1/Naruto - 012.mkv", "Naruto S1E12"], ["One Piece/Season 1/105.mkv", "One Piece S1E5"], ["Naruto - 05.mkv", "Naruto - 05"], ["24/Season 1/24 S01E03.mkv", "24 S1E3"], ["1883/Season 1/S01E01.mkv", "1883 S1E1"], ["The 100/Season 2/The 100 - 2x05.mkv", "The 100 S2E5"],
        ["Kaamelott Livre 1/Kaamelott 1x01.avi", "Kaamelott S1E1"], ["Daily/The Daily Show/Season 2024/The Daily Show 2024-01-15.mkv", "The Daily Show"]
    ];
    C.slice(0, -1).forEach((c) => is(c[0], w(c[0]), c[1]));
    is("a film alone in its folder", w("Movies/Alien (1979)/movie.mkv", "", true), "Alien (1979)"); is("a short name, the folder has the year", w("Alien (1979)/alien-1080p.mkv", "", true), "Alien (1979)"); is("a shelf is no title", w("Movies/clip.mp4", "", true), "Clip");
    is("a season chosen by itself", w("01 - Secrets.mkv", "Dark/Season 1"), "Dark S1E1 · Secrets"); is("the show's folder chosen", w("Season 1/01 - Secrets.mkv", "Dark (2017)"), "Dark (2017) S1E1 · Secrets"); is("a show's season folder with its name", w("S01E02.mkv", "Dark Season 1"), "Dark S1E2");
    group("samples and extras");
    [["Alien (1979)/Sample/alien-sample.mkv", 3e7, true], ["Alien (1979)/alien.sample.mkv", 3e7, true], ["Alien (1979)/Alien-trailer.mp4", 5e7, true], ["Alien (1979)/Featurettes/Making of.mkv", 9e8, true], ["Extras/Season 1/Extras S01E01.mkv", 3e8, false], ["Trailer Park Boys (1999)/Trailer.Park.Boys.1999.mkv", 7e8, false], ["Alien (1979).mkv", 7e9, false], ["The Sample (2012).mkv", 2e9, false]]
        .forEach((c) => is(c[0], S.X.extra(c[0], c[1]), c[2]));
}
async function catalog(S, big) {
    group("the catalog");
    const src = { id: "foldtest12345", type: "folder", folder: "0123456789ab", name: "Movies USB", top: "" }, out = () => ({ movies: { cats: [], items: [] }, series: { cats: [], items: [] } }), F = (l) => l.map((x, i) => [idOf(x), x, 1e9, 1000 + i]);
    let c = await S.X.build(src, F(["Alien (1979) 1080p.mkv", "Alien (1979).srt", "Dark (2017)/Season 1/Dark S01E01.720p.mkv", "Dark (2017)/Season 1/Dark S01E01.1080p.mkv", "Dark (2017)/Season 1/Dark S01E02.mkv", "Downloads/dark.s02e01.mkv", "Battlestar Galactica (1978)/S01E01.mkv", "Battlestar Galactica (2003)/S01E01.mkv", "Kill Bill (2003) CD1.avi", "Kill Bill (2003) CD2.avi", "Fargo/Fargo S01E01E02.mkv"]), out());
    is("the movies", c.movies.items.map((x) => x.name).sort(), ["Alien (1979) [FHD]", "Kill Bill (2003) [CD 1]", "Kill Bill (2003) [CD 2]"]);
    is("the series, and their episodes", c.series.items.map((x) => x.name + " " + x.eps.map((e) => e.id).join(",")).sort(), ["Battlestar Galactica (1978) s1e1", "Battlestar Galactica (2003) s1e1", "Dark (2017) s1e1,s1e2,s2e1", "Fargo s1e1,s1e2"]);
    is("the best copy of an episode", c.series.items.filter((x) => x.title === "Dark")[0].eps[0].url, "media:foldtest12345:fd:" + idOf("Dark (2017)/Season 1/Dark S01E01.1080p.mkv") + ".mkv");
    is("no name of a file in what is saved", /Season 1|720p|\.srt|Downloads/.test(JSON.stringify(c)), false);
    let worst = 0, p = Date.now(); const iv = setInterval(() => { worst = Math.max(worst, Date.now() - p); p = Date.now(); }, 1), t = Date.now(); c = await S.X.build(src, big, out()); clearInterval(iv);
    is("5,000 files: every episode", c.series.items.reduce((a, s) => a + s.eps.length, 0), 5000); is("and the page never held more than 60 ms", worst < 60, true); console.log("      5,000 names read in " + (Date.now() - t) + " ms, " + worst + " ms at a time at most");
}
function subtitles(S) {
    group("the subtitles beside a film");
    const l = S.X.subsOf([["a.srt", "Film.srt", 4], ["b.srt", "Film.en.srt", 4], ["c.ass", "Film.fre.forced.ass", 4], ["d.srt", "Film.pt-br.srt", 4], ["e.srt", "Subs/2_English.srt", 0], ["f.srt", "Film.English.SDH.srt", 4], ["g.srt", "Film.VOSTFR.srt", 4], ["h.srt", "Film.hi.srt", 4]], "media:foldtest12345:fd:" + idOf("x") + ".mkv").map((x) => [x.f, x.lang, x.forced, x.note]);
    is("their languages, the forced ones last", l, [["a.srt", "", false, ""], ["b.srt", "en", false, ""], ["d.srt", "pt", false, ""], ["e.srt", "en", false, ""], ["f.srt", "en", false, "SDH"], ["g.srt", "", false, ""], ["h.srt", "hi", false, ""], ["c.ass", "fr", true, "Forced"]]);
    const U = (b) => new Uint8Array(b).buffer;
    is("UTF-8, UTF-16, and old code pages by their language", [S.X.decode(U(Buffer.from("\ufeffé", "utf8")), ""), S.X.decode(U(Buffer.from("\ufeffé", "utf16le")), ""), S.X.decode(U([0xe9]), "fr"), S.X.decode(U([0xcf, 0xf0, 0xe8]), "ru"), S.X.decode(U([0xb3]), "pl")], ["é", "é", "é", "При", "ł"]);
    is(".ass as plain lines", S.X.plainAss("[Script Info]\nTitle: x\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:05.50,0:00:07.00,D,,0,0,0,,{\\i1}Second,\\Nline{\\i0}\nDialogue: 0,0:00:01.00,0:00:02.05,D,,0,0,0,,First\nDialogue: 0,0:00:01.00,0:00:02.00,D,,0,0,0,,{\\pos(1,2)}A sign\nDialogue: 0,0:00:01.00,0:00:02.00,D,,0,0,0,,{\\p1}m 0 0\nComment: 0,0:00:01.00,0:00:02.00,D,,0,0,0,,no\n"),
        "1\n00:00:01,000 --> 00:00:02,050\nFirst\n\n2\n00:00:05,500 --> 00:00:07,000\nSecond,\nline");
}
function privacy() {
    group("what stays on this device");
    const id = "foldm1abc2def34", mv = id + "|f" + idOf("Birthday.mp4"), S = screen({ sources: [{ id: "abcdef12", type: "m3u", name: "TV", url: "http://x.example/a.m3u" }, { id, type: "folder", folder: "0123456789ab", name: "Family Videos" }],
        resume: { [mv]: { t: "Birthday 2019", pos: 5 }, "abcdef12:m1": { t: "Alien", pos: 9 } }, mylist: ["abcdef12:m1", mv, "abcdef12:m2"], hidden: { "m:birthday 2019|": { t: "Birthday 2019", src: id }, "m:alien|1979": { t: "Alien" } }, likes: { [mv]: { v: 1 } }, kidsPick: { "m:birthday 2019|": { v: 1, id: mv, t: "Birthday 2019" } },
        names: { [mv]: ["Birthday 2019"] }, tickets: [{ id: "t1", t: "Birthday 2019", src: id }, { id: "t2", t: "Alien" }], profiles: [{ id: "main", name: "A", srcs: ["abcdef12", id] }], prefs: { syncSources: true, hiddenCats: { ["movies:" + id]: 1, "live:News": 1 }, hiddenGroups: ["srv:" + id, "FR"] } });
    const X = S.TV.account.x || {}, pack = S.TV.account.packAll(), snap = X.snapshot && X.snapshot(X.marks());
    is("the checks have what they need (js/account.js x)", !!(pack && snap), true);
    if (!pack || !snap) return;
    const text = JSON.stringify(snap), ptext = JSON.stringify(pack);
    is("the account gets nothing of it", [/Birthday|Family Videos|fold/.test(text), /Alien/.test(text)], [false, true]);
    is("nor does another screen", [/Birthday|Family Videos|foldm1abc2def34\|/.test(ptext), /Alien/.test(ptext)], [false, true]);
    is("the rest is sent as it is", [snap.mylist.length, Object.keys(snap.resume).length, snap.tickets.length, snap.sources.length, snap.profiles[0].srcs.length], [2, 1, 1, 1, 2]);
    // the account's answer, then what this screen has
    X.apply("mylist", ["abcdef12:m2", "abcdef12:m9"], X.marks()); X.apply("resume", {}, X.marks()); X.apply("sources", snap.sources, X.marks()); X.apply("profiles", snap.profiles, X.marks()); X.apply("hidden", null, X.marks());
    is("My List keeps it, at its place", S.get("mylist"), ["abcdef12:m2", mv, "abcdef12:m9"]); is("where you stopped stays", Object.keys(S.get("resume")), [mv]); is("the playlist stays", S.get("sources").map((x) => x.id), ["abcdef12", id]);
    is("a profile's own playlists", S.get("profiles")[0].srcs, ["abcdef12", id]); is("what was hidden", Object.keys(S.get("hidden")), ["m:birthday 2019|"]);
    is("the log", S.TV.redact("play http://127.0.0.1:8765/folder/0123456789abcdef0123456789abcdef/0123456789ab/v/x.mkv of Family Videos"), "play http://127.0.0.1:8765/folder/***/0123456789ab/v/x.mkv of a folder");
    is("a title, said in the log", [S.TV.folders.inLog({ src: id, title: "Birthday 2019" }), S.TV.folders.inLog({ src: "abcdef12", title: "Alien" })], ["a video of a folder", "Alien"]);
    const it = { id: mv, src: id, kind: "movie", title: "Birthday 2019", name: "Birthday 2019" }, show = { id: id + "|s1", src: id, kind: "series", title: "Holidays with Birthday", name: "Holidays with Birthday" }, film = { id: "abcdef12:m1", src: "abcdef12", kind: "movie", title: "Alien", name: "Alien", year: 1979 };
    is("a video of this device, told to a party: its title alone", S.TV.data.titleRef(it, true).id, "");
    kept(it, show, film, id);
}
/* What keeps a title by its name (js/data.js titleRef, js/ownfind.js keep): a collection, a multiview, a channel of yours */
function kept(it, show, film, id) {
    group("collections, multiviews and channels of yours");
    const D = screen({}).TV.data, ref = D.titleRef, pick = (x) => (x.kind === "series" ? "s" : "m") + x.id + "~" + x.title + "~~";
    const cols = [{ id: "c1", name: "Mine", picks: [ref(it), ref(film)], cover: ref(it) }, { id: "c2", name: "Best", picks: [ref(film)], cover: ref(film) }],
        mv = [{ name: "Alien + Birthday 2019", n: 2, audio: 0, chans: [{ vod: ref(film), ep: null, name: "Alien" }, { vod: ref(it), ep: null, name: "Birthday 2019" }] }, { name: "News x2", n: 2, audio: 1, chans: [{ id: "abcdef12:c1", key: "k", name: "News", label: "" }, null] }],
        chans = { u: [{ id: "o1", src: "series", ref: ref(show), wn: show.title, name: show.title + " All Day" }, { id: "o2", src: "pick", p: [pick(film), pick(it), pick(show)], name: "Evenings" }], a: { love: { ref: ref(show) }, xmas: { off: true } } };
    const S = screen({ sources: [{ id: "abcdef12", type: "m3u", name: "TV", url: "http://x.example/a.m3u" }, { id, type: "folder", folder: "0123456789ab", name: "Family Videos" }], prefs: { syncSources: true, collections: cols, mvSaved: mv, ownChans: chans } });
    const X = S.TV.account.x, snap = X.snapshot(X.marks()), text = JSON.stringify(snap), pack = JSON.stringify(S.TV.account.packAll());
    is("the account gets nothing of them", [/Birthday|birthday|Family Videos|fold/.test(text), /Alien/.test(text), /Evenings/.test(text)], [false, true, true]);
    is("nor does another screen", [/Birthday|birthday|Family Videos|foldm1abc2def34\|/.test(pack), /Evenings/.test(pack)], [false, true]);
    const p = snap.prefs || {};
    is("the rest goes as it is", [p.collections[0].picks.length, "cover" in p.collections[0], p.collections[1].picks.length === 1 && !!p.collections[1].cover, p.mvSaved.map((x) => x.name + x.chans.length).join(), p.ownChans.u.map((x) => x.id).join(), p.ownChans.u[0].p.length, Object.keys(p.ownChans.a).join()], [1, false, true, "News x22", "o2", 1, "xmas"]);
    // the account's answer: what this screen has comes back, at its place
    X.apply("prefs", JSON.parse(JSON.stringify(p)), X.marks());
    const q = S.get("prefs");
    is("all of it stays on this screen", [JSON.stringify(q.collections) === JSON.stringify(cols) || JSON.stringify(q.collections[0].picks) === JSON.stringify(cols[0].picks) && !!q.collections[0].cover, JSON.stringify(q.mvSaved) === JSON.stringify(mv), q.ownChans.u.map((x) => x.id).join(), JSON.stringify(q.ownChans.u[1].p) === JSON.stringify(chans.u[1].p), !!q.ownChans.a.love], [true, true, "o1,o2", true, true]);
}
(async () => {
    let big;
    try { big = await reading(); const S = screen({}); recognition(S); await catalog(S, big); subtitles(S); privacy(); } finally { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {} }
    group("");
    console.log(bad ? "\n" + bad + " of " + n + " failed" : "\nall " + n + " checks passed");
    process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });

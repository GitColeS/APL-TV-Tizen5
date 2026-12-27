/* usb-check.js (3.6.2, #225): the movies and series of a USB drive on a TV. The helper's real code (app/service/service.js,
   usbMake) reads drives made up for the test:
     node tools/usb-check.js
   What a drive holds, a video by pieces, everything that tries to read something else, a drive pulled out, plugged into
   another port, and another drive in its place. */
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), net = require("net"), http = require("http"), crypto = require("crypto");
const PORT = +process.env.UPORT || 18917, TMP = fs.mkdtempSync(path.join(os.tmpdir(), "apl-usb-")).replace(/\\/g, "/"), A = TMP + "/USBDriveA1", B = TMP + "/USBDriveB1", C = TMP + "/USBDriveA2", D2 = TMP + "/USBDriveC1", OUT = TMP + "/Private", SECRET = "THIS-MUST-NEVER-LEAVE-" + "x".repeat(2000);
let n = 0, bad = 0, groupName = "", groupBad = 0;
function group(name) { if (groupName) console.log((groupBad ? "FAIL  " : "ok    ") + groupName); groupName = name; groupBad = 0; }
function is(what, got, want) { n++; if (JSON.stringify(got) === JSON.stringify(want)) return; bad++; groupBad++; console.log("      " + what + ": " + JSON.stringify(got) + " (should be " + JSON.stringify(want) + ")"); }
const idOf = (rel) => crypto.createHash("sha256").update("apl folder\n" + rel).digest("hex").slice(0, 20);
function put(root, rel, text) { const p = root + "/" + rel; fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); }
function link(to, at, kind) { try { fs.symlinkSync(to, at, kind); return true; } catch (e) { return false; } }
function raw(line, headers) {
    return new Promise((ok) => {
        const s = net.connect(PORT, "127.0.0.1"), l = [], h = Object.assign({ Host: "127.0.0.1:" + PORT }, headers || {});
        s.on("connect", () => s.write(line + " HTTP/1.1\r\n" + Object.keys(h).filter((k) => h[k] !== null).map((k) => k + ": " + h[k]).join("\r\n") + "\r\nConnection: close\r\n\r\n"));
        s.on("data", (d) => l.push(d)); s.on("error", () => ok({ status: 0, body: "", head: "" }));
        s.on("close", () => { const t = Buffer.concat(l).toString("latin1"), i = t.indexOf("\r\n\r\n"); ok({ status: +(/^HTTP\/1\.1 (\d+)/.exec(t) || [])[1] || 0, head: t.slice(0, i), body: t.slice(i + 4) }); });
        s.setTimeout(20000, () => s.destroy());
    });
}
const get = (u, h) => raw("GET " + u, h);
const json = async (u, h) => { const r = await get(u, h); try { return JSON.parse(Buffer.from(/chunked/i.test(r.head) ? r.body.replace(/(?:^|\r\n)[0-9a-f]+\r\n/gi, "").replace(/\r\n$/, "") : r.body, "latin1").toString("utf8")); } catch (e) { return { bad: r.status }; } };
function helper() {
    const make = http.createServer; let srv = null;
    http.createServer = function (fn) { srv = make.call(http, fn); const listen = srv.listen; srv.listen = () => listen.call(srv, PORT, "127.0.0.1"); return srv; };
    global.APLTV_NO_START = true; process.env.APLTV_USB_DIRS = [A + "=3815447", B + "=3815447", C + "=200", D2 + "=0"].join("|");
    const svc = require("../app/service/service.js"); svc.onStart(); http.createServer = make;
    return new Promise((ok) => srv.once("listening", () => ok(srv)));
}
(async () => {
    try {
        put(A, "Alien (1979).mp4", "0123456789".repeat(100)); put(A, "Alien (1979).en.srt", "1\n00:00:01,000 --> 00:00:02,000\nHello\n"); put(A, "Alien (1979).txt", SECRET); put(A, "photo.jpg", SECRET);
        put(A, "Séries/Dark/Season 1/Dark S01E01.mkv", "abc"); put(A, "Séries/Dark/Season 1/Subs/2_English.srt", "x"); put(A, "$RECYCLE.BIN/old.mp4", SECRET); put(A, ".hidden/secret.mp4", SECRET); put(A, "System Volume Information/x.mp4", SECRET);
        put(A, "APL TV Recordings/r1.ts", "x".repeat(1200000)); put(A, "Movies/Name.2019.1080p/film.mkv", "ok"); put(A, "Movies/APL TV Recordings/kept.mkv", "ok"); put(A, "code/index.ts", "let a;"); put(A, "empty.mp4", ""); put(A, "later/film.mp4", "swapped later");
        put(OUT, "secret.mp4", SECRET); put(OUT, "film.mp4", SECRET);
        const junction = link(OUT, A + "/way-out", "junction"), srv = await helper();

        group("the drives and their folders");
        const D = await json("/usb/drives");
        is("one drive", [D.ok, D.drives.length, D.drives[0].at], [1, 1, A]);
        is("the folders at its top, nothing of a system, no link", (await json("/usb/dirs?at=" + encodeURIComponent(A))).dirs, ["code", "later", "Movies", "Séries"]);
        for (const x of [OUT, TMP, "/etc", "/", "", A + "/Movies", A + "/..", B]) is("not a drive: " + x.replace(TMP, ""), (await json("/usb/dirs?at=" + encodeURIComponent(x))).ok, 0);

        group("what a drive holds");
        const U = async (rel, at, mb) => json("/usb/use?at=" + encodeURIComponent(at || A) + "&rel=" + encodeURIComponent(rel || "") + "&mb=" + (mb || 0)), u = await U(), K = "/folder/" + u.key + "/", R = K + u.id, L = await json(R + "/list");
        is("only videos and subtitles", L.files.map((x) => x[1]), ["Alien (1979).en.srt", "Alien (1979).mp4", "Movies/APL TV Recordings/kept.mkv", "Movies/Name.2019.1080p/film.mkv", "Séries/Dark/Season 1/Dark S01E01.mkv", "Séries/Dark/Season 1/Subs/2_English.srt", "later/film.mp4"]);
        is("the way out was really there", junction && fs.existsSync(A + "/way-out/secret.mp4"), true);
        is("numbers as on a computer", L.files.every((x) => x[0] === idOf(x[1]) && x[2] > 0 && x[3] > 1e9), true);
        is("asked again: the same", await json(R + "/list?sig=" + L.sig), { ok: 1, same: 1, sig: L.sig });
        const m = await U("Movies"), LM = await json(K + m.id + "/list");
        is("one folder of it", [m.id !== u.id, LM.files.map((x) => x[1])], [true, ["APL TV Recordings/kept.mkv", "Name.2019.1080p/film.mkv"]]);
        for (const x of ["../Private", "..", "Movies/../../Private", "/etc", "Movies/", "a\\..\\b", "."]) is("not a folder of it: " + x, (await U(x)).ok, 0);
        is("a folder that is a link", (await json(K + (await U("way-out")).id + "/list")).why, "away");

        group("a video, whole and by pieces");
        const id = idOf("Alien (1979).mp4"), V = R + "/v/" + id + ".mp4"; let r = await get(V);
        is("whole", [r.status, r.body.length, /content-type: video\/mp4/i.test(r.head), /accept-ranges: bytes/i.test(r.head)], [200, 1000, true, true]);
        r = await get(V, { Range: "bytes=5-14" }); is("a piece", [r.status, r.body, (/content-range: (.*)/i.exec(r.head) || [])[1]], [206, "5678901234", "bytes 5-14/1000"]);
        r = await get(V, { Range: "bytes=995-" }); is("to the end", [r.status, r.body], [206, "56789"]); r = await get(V, { Range: "bytes=-3" }); is("the last bytes", [r.status, r.body], [206, "789"]);
        for (const x of ["bytes=1000-", "bytes=9-3", "bytes=-0"]) { r = await get(V, { Range: x }); is("nothing there: " + x, [r.status, r.body], [416, ""]); }
        r = await raw("HEAD " + V); is("its length alone", [r.status, r.body, /content-length: 1000/i.test(r.head)], [200, "", true]);
        is("its subtitles", (await json(R + "/check/" + id)).subs, [[idOf("Alien (1979).en.srt") + ".srt", "Alien (1979).en.srt"]]);
        is("the Subs folder's too", (await json(R + "/check/" + idOf("Séries/Dark/Season 1/Dark S01E01.mkv"))).subs, [[idOf("Séries/Dark/Season 1/Subs/2_English.srt") + ".srt", "Subs/2_English.srt"]]);

        group("trying to read something else");
        let tries = 0;
        async function out(what, u, h, line) { const x = line ? await raw(line, h) : await get(u, h); tries++; is(what, [x.status >= 200 && x.status < 300 && !/"ok":0/.test(x.body), /MUST-NEVER/.test(x.body)], [false, false]); }
        for (const p of ["../Private/secret.mp4", "..%2FPrivate%2Fsecret.mp4", "%2e%2e/Private/secret.mp4", "way-out/secret.mp4", id + "/../../../../Private/secret.mp4", id + ".mp4%00.txt", id + ".txt", id + ".mkv", id.toUpperCase() + ".mp4", "/etc/passwd"]) await out("a path instead of a number: " + p, R + "/v/" + p);
        for (const p of ["way-out/secret.mp4", "../Private/secret.mp4", "Alien (1979).txt", "$RECYCLE.BIN/old.mp4", ".hidden/secret.mp4", "APL TV Recordings/r1.ts", "code/index.ts"]) for (const e of ["mp4", "ts", "txt"]) await out("not in the list: " + p + " as ." + e, R + "/v/" + idOf(p) + "." + e);
        fs.rmSync(A + "/later", { recursive: true }); link(OUT, A + "/later", "junction"); await out("its folder became a link to another one", R + "/v/" + idOf("later/film.mp4") + ".mp4");
        await out("without the secret", "/folder/" + u.id + "/list"); await out("with another secret", "/folder/" + "0".repeat(32) + "/" + u.id + "/list"); await out("a folder never asked for", K + "0".repeat(12) + "/list"); await out("a name of JavaScript's", K + "constructor0/list");
        for (const h of ["evil.example", "evil.example:" + PORT, "192.168.1.20:" + PORT, "", null]) await out("a website whose name points here (Host: " + h + ")", V, { Host: h });
        for (const h of ["https://evil.example", "http://127.0.0.1:9999"]) { await out("a website's page (Origin: " + h + ")", V, { Origin: h }); await out("the drives, from it", "/usb/drives", { Origin: h }); }
        for (const x of ["POST", "PUT", "DELETE"]) await out(x, "", null, x + " " + V);
        is("the app itself still can", (await get(V)).status, 200);

        group("what is new, and a drive that goes away");
        put(A, "New (2020).mkv", "new"); const L2 = await json(R + "/list?sig=" + L.sig); is("one more file", [L2.same, L2.files.some((x) => x[1] === "New (2020).mkv")], [undefined, true]);
        fs.rmSync(A + "/New (2020).mkv"); is("a file gone since the list", (await json(R + "/check/" + idOf("New (2020).mkv"))).why, "gone");
        fs.renameSync(A, TMP + "/away"); await new Promise((ok) => setTimeout(ok, 3100)); let t = Date.now();
        is("the drive away: said, in a moment", [(await json(R + "/list")).why, (await json(R + "/check/" + id)).why, (await get(V)).status, Date.now() - t < 6000], ["away", "away", 503, true]);
        is("no drive", (await json("/usb/drives")).drives, []); is("a playlist of it is still known", [(await U("", A, u.mb)).id === u.id, (await U("", A, u.mb)).ok], [true, 1]);
        fs.renameSync(TMP + "/away", B); r = await json(R + "/check/" + id);
        is("back, in another port", [r.ok, (await get(V)).status], [1, 200]); is("the same playlist from there", (await U("", B, u.mb)).id, u.id);
        fs.renameSync(B, A); const o = await U("", A, 953869); is("another drive under the same name is not taken for it", (await json(K + o.id + "/list")).why, "away");
        put(C, "boot.mkv", "x"); is("the small hidden part of a drive is not offered", (await json("/usb/drives")).drives.map((x) => x.at), [A]);
        fs.renameSync(A, TMP + "/away"); is("a small stick alone is", (await json("/usb/drives")).drives.map((x) => x.at), [C]); fs.renameSync(TMP + "/away", A);
        put(D2, "Film (2001).mkv", "x"); const z = await U("", D2); is("a drive whose size is not known works too", (await json(K + z.id + "/list")).files.length, 1);

        group("5,000 files");
        for (let i = 0; i < 5000; i++) { if (i % 50 === 0) fs.mkdirSync(A + "/Big/Show " + i / 50 + "/Season 1", { recursive: true }); fs.writeFileSync(A + "/Big/Show " + Math.floor(i / 50) + "/Season 1/S01E" + (i % 50 + 1) + ".mkv", "x"); }
        const b = await U("Big"); let worst = 0, p = Date.now(); const iv = setInterval(() => { worst = Math.max(worst, Date.now() - p); p = Date.now(); }, 1);
        t = Date.now(); const LB = await json(K + b.id + "/list"), t1 = Date.now() - t; t = Date.now(); const LC = await json(K + b.id + "/list?sig=" + LB.sig), t2 = Date.now() - t; clearInterval(iv);
        is("all of them, then the same", [LB.files.length, LC.same], [5000, 1]); console.log("      5,000 files: " + t1 + " ms the first time, " + t2 + " ms the next ones, never more than " + worst + " ms at once; " + tries + " ways to read something else tried");
        srv.close();
    } finally { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {} }
    group("");
    console.log(bad ? "\n" + bad + " of " + n + " failed" : "\nall " + n + " checks passed");
    process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });

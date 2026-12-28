/* node tools/instant-check.js: (3.0) instant start (app/js/instant.js) and what it asks a portal ahead (app/js/stalker.js),
   the real files on a made-up screen with a clock of its own and a slow portal (400 ms an answer):
   what may be made ready (one connection, connections not known, something playing, recording, several channels), a link
   taken once and never when it is old, the focus moved on, nobody at the remote, a link refused. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", "app", "js", f), "utf8");
let fails = 0, checks = 0;
function ok(cond, what) { checks++; if (!cond) fails++; console.log((cond ? "ok   " : "FAIL ") + what); }

function screen(o) {
    o = o || {};
    let now = 1e12, n = 0; const timers = new Map(), asked = [], logs = [], keys = {}, heads = [], links = [];
    const setT = (f, ms) => { timers.set(++n, { at: now + (ms || 0), f }); return n; };
    const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
    // the clock moved on, each timer at its time
    const pass = async (ms) => {
        const end = now + ms;
        for (;;) {
            await settle();
            let k = 0, t = null;
            timers.forEach((x, id) => { if (x.at <= end && (!t || x.at < t.at)) { t = x; k = id; } });
            if (!t) break;
            timers.delete(k); now = Math.max(now, t.at); t.f();
        }
        now = end; await settle();
    };
    class D8 extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
    const w = { setTimeout: setT, clearTimeout: (id) => timers.delete(id), setInterval: () => 0, clearInterval() {}, Date: D8, Promise, JSON, Math, console,
        encodeURIComponent, decodeURIComponent, String, Object, Array, RegExp, parseInt, isFinite, Error, Intl, document: { head: { appendChild: (e) => links.push(e.href) }, createElement: () => ({}) },
        addEventListener: (e, f) => { keys[e] = f; } };
    w.XMLHttpRequest = function () {
        const x = this; x.open = (m, u) => { x.m = m; x.u = u; }; x.abort = () => { x.off = 1; };
        x.send = () => { heads.push(x.m + " " + x.u); setT(() => { if (x.off) return; x.readyState = 2; x.status = TV._dead && x.u.slice(-TV._dead.length) === TV._dead ? 403 : 200; x.responseURL = "https://node7.archive.org/film.mp4"; x.onreadystatechange(); }, 400); };
    };
    w.window = w;
    let link = 0;
    const portal = (u) => {
        const q = new URL(u).searchParams, a = q.get("action");
        if (a === "handshake") return { js: { token: "t" + asked.length } };
        if (a === "get_profile") return { js: { id: 1 } };
        if (a === "create_link") return { js: { cmd: "ffmpeg http://cdn.test/play/" + (++link) } };
        if (a === "get_ordered_list") return { js: { data: [{ id: "77", cmd: "/media/77.mpg" }] } };
        return { js: {} };
    };
    const sources = [{ id: "p1", type: "stalker", portal: "http://portal.test/c/", mac: "00:1A:79:00:00:01", account: { max: 1 } }, { id: "p2", type: "stalker", portal: "http://other.test/c/", mac: "00:1A:79:00:00:02" },
        { id: "x1", type: "xtream", server: "http://x.test", account: { max: "1" } }, { id: "x2", type: "xtream", server: "http://x2.test", account: { max: "2" } }, { id: "x0", type: "xtream", server: "http://x0.test" },
        { id: "m1", type: "m3u" }, { id: "j1", type: "jellyfin", base: "http://nas.test" }, { id: "s1", type: "stremio" }];
    const TV = w.TV = { t: (s, v) => s.replace(/\{(\w+)\}/g, (a, k) => (v || {})[k]), smart: {}, log: (s) => logs.push(s), redact: (s) => s, PREVIEW: true, SMALL: !!o.light, ANDROID: true, WEB: false,
        player: { current: () => TV._cur || null, looksHop: (u) => /relinker/.test(u), hop: (u) => { asked.push("hop"); return new Promise((r) => setT(() => r({ to: "https://cdn.test/a.m3u8", hls: true }), 400)); } },
        rec: { where: () => ({ list: TV._rec ? [{ state: "recording" }] : [] }) }, multiview: { isOpen: () => !!TV._multi },
        data: { sources: () => sources, streamUrl: (c) => c.url, seriesInfo: (it) => { asked.push("series"); return new Promise((r) => setT(() => r({ seasons: {} }), 400)); } },
        media: { resolve: (u) => { asked.push("media"); return new Promise((r) => setT(() => r("http://nas.test/film.mp4"), 400)); } },
        freeFilms: { resolve: (u) => Promise.resolve("https://archive.org/download/film/film.mp4") },
        stremio: { ahead: (u, p, b) => { asked.push("addons" + (b ? "+link" : "")); return new Promise((r) => setT(() => r(b ? "https://debrid.test/f.mkv" : ""), 400)); }, leave: () => asked.push("addons left"), resolve: () => Promise.resolve("https://debrid.test/f.mkv") },
        helper: { sget: (u) => { const a = new URL(u).searchParams.get("action"); asked.push(a); if (o.slowDown) { const e = new Error("HTTP 429"); e.status = 429; return new Promise((r, j) => setT(() => j(e), 400)); } return new Promise((r) => setT(() => r(JSON.stringify(portal(u))), 400)); } } };
    vm.createContext(w);
    vm.runInContext(read("stalker.js"), w); vm.runInContext(read("instant.js"), w);
    return { TV, asked, logs, heads, links, pass, key: () => keys.keydown(), I: TV.instant, count: (a) => asked.filter((x) => x === a).length, clear: () => { asked.length = 0; },
        at: () => now, focus(url, item, more) { keys.keydown(); let on = true; TV.instant.want("page", item.id, () => Object.assign({ url, item }, more), () => on); return () => { on = false; }; } };
}
const CH = "stalker:p1:itv:" + encodeURIComponent("ffrt http://localhost/ch/12"), CH2 = "stalker:p2:itv:" + encodeURIComponent("ffrt http://localhost/ch/12"), EP = "stalker:p1:vodep:9:1:3::vod";
const ch = { id: "c1", src: "p1", url: CH };

(async () => {
    // ---- the rule alone
    let s = screen(), L = s.I.x.level, idle = { from: "", rec: false, multi: false, lite: false };
    const st = (o) => Object.assign({}, idle, o);
    ok(L({ kind: "link", src: "x1", max: "1" }, idle) === 0, "an account for one screen: nothing opened ahead");
    ok(L({ kind: "link", src: "x0", max: 0 }, idle) === 0 && L({ kind: "link", src: "m1" }, idle) === 0, "screens not known: counted as one");
    ok(L({ kind: "link", src: "x2", max: "2" }, idle) === 2, "an account for two screens, nothing playing: its server's connection");
    ok(L({ kind: "link", src: "x2", max: "2" }, st({ from: "x2" })) === 0, "... not while something of it plays");
    ok(L({ kind: "link", src: "x2", max: "2" }, st({ from: "?" })) === 0, "... nor while something of an unknown source plays");
    ok(L({ kind: "link", src: "x2", max: "2" }, st({ rec: true })) === 0, "... nor during a recording");
    ok(L({ kind: "link", src: "x2", max: "2" }, st({ multi: true })) === 0 && L({ kind: "media", src: "j1" }, st({ multi: true })) === 0, "several channels on the screen: nothing at all");
    ok(L({ kind: "link", src: "x2", max: "2" }, st({ lite: true })) === 0 && L({ kind: "media", src: "j1" }, st({ lite: true })) === 1, "Light Mode: the questions only");
    ok(L({ kind: "stalker", src: "p1", max: 1 }, idle) === 1, "a portal: its link, never a connection");
    ok(L({ kind: "stalker", src: "p1" }, st({ from: "p1" })) === 0 && L({ kind: "stalker", src: "p1" }, st({ from: "x1" })) === 1, "a portal while it plays: nothing; while another source plays: its link");
    ok(L({ kind: "hop", src: "m1" }, st({ from: "m1" })) === 0 && L({ kind: "hop", src: "m1" }, idle) === 1, "an address that sends on: only when its playlist is not playing");
    ok(L({ kind: "media", src: "j1" }, idle) === 2 && L({ kind: "media", src: "j1" }, st({ from: "j1" })) === 1, "your own server: all of it, its questions only while it plays");
    ok(L({ kind: "", src: "?" }, idle) === 0, "an address of another kind: nothing");

    // ---- a portal's channel: before OK, taken once
    s = screen(); await s.pass(5000);
    s.focus(CH, ch); await s.pass(500);
    ok(s.asked.length === 0, "0.5 s on a channel: nothing asked yet");
    await s.pass(2000);
    ok(s.asked.join() === "handshake,get_profile,create_link", "then signed in, and its link asked: " + s.asked.join());
    let o = {}, t = s.at(), link = await s.I.resolve(s.TV.stalker, CH, o);
    ok(link === "http://cdn.test/play/1" && s.at() === t && o._early === true && s.count("create_link") === 1, "OK: the link is there at once, nothing more asked");
    let p = s.I.resolve(s.TV.stalker, CH, o = {}); await s.pass(500); link = await p;
    ok(link === "http://cdn.test/play/2" && o._early === false, "played again: a new link (never the same twice)");
    // too old
    s = screen(); await s.pass(5000); s.focus(CH, ch); await s.pass(12000);
    p = s.I.resolve(s.TV.stalker, CH, o = {}); await s.pass(500); link = await p;
    ok(link === "http://cdn.test/play/2" && !o._early && s.count("handshake") === 1, "10 s later: the link is too old, a new one, without signing in again");
    // OK while it is being asked
    s = screen(); await s.pass(5000); s.focus(CH, ch); await s.pass(1500);
    p = s.I.resolve(s.TV.stalker, CH, o = {}); await s.pass(400); link = await p;
    ok(link === "http://cdn.test/play/1" && s.count("create_link") === 1, "OK while it is being asked: that answer waited for, not asked twice");
    // the focus moves
    s = screen(); await s.pass(5000);
    for (let i = 0; i < 20; i++) { s.focus(CH, { id: "c" + i, src: "p1" }); await s.pass(120); }
    ok(s.asked.length === 0, "20 channels walked past: nothing asked");
    let off = s.focus(CH, ch); await s.pass(700); off(); s.I.want("page", "", null, null); await s.pass(4000);
    ok(s.count("create_link") === 0, "moved on during the sign-in: no link asked for the one before");
    s = screen(); await s.pass(5000); s.focus(CH, ch); await s.pass(3000); s.I.want("page", "zz", () => null, () => true); await s.pass(700);
    p = s.I.resolve(s.TV.stalker, CH, {}); await s.pass(500); link = await p;
    ok(link === "http://cdn.test/play/2", "the focus moved: what was ready is thrown away");
    s = screen(); await s.pass(5000); s.focus(CH, ch); s.I.leave("page"); await s.pass(3000);
    ok(s.asked.length === 0, "the page left: nothing");
    // while it plays, records, several
    s = screen(); await s.pass(5000); s.TV._cur = { url: "http://cdn.test/play/9", opts: { _via: CH } }; s.focus(CH, ch); await s.pass(3000);
    ok(s.asked.length === 0, "a channel of the same portal plays: nothing asked");
    s.TV._cur = { url: "http://x.test/live/1.ts", opts: { src: "x1" } }; s.focus(CH, { id: "c3", src: "p1" }); await s.pass(3000);
    ok(s.count("create_link") === 1, "a channel of another source plays: its link asked");
    s = screen(); await s.pass(5000); s.TV._rec = 1; s.focus(CH, ch); await s.pass(3000); ok(s.asked.length === 0, "a recording: nothing");
    s = screen(); await s.pass(5000); s.TV._multi = 1; s.focus(CH, ch); await s.pass(3000); ok(s.asked.length === 0, "several channels: nothing");
    // nobody there
    s = screen(); await s.pass(60000); s.I.want("home", "f1", () => ({ url: CH, item: ch }), () => true); await s.pass(3000);
    ok(s.asked.length === 0, "no key for a minute (the banner turns by itself): nothing");
    // a portal that says too many requests
    s = screen({ slowDown: 1 }); await s.pass(5000); s.focus(CH, ch); await s.pass(60000); s.clear(); s.focus(CH, { id: "c9", src: "p1" }); await s.pass(5000);
    ok(s.asked.length === 0, "a portal that said \"too many requests\": asked nothing more before OK");
    // refused
    s = screen(); await s.pass(5000); s.I.spoil(CH); s.focus(CH, ch); await s.pass(5000);
    ok(s.asked.join() === "handshake,get_profile", "a portal whose links do not wait: signed in only");
    s.clear(); s.focus(EP, { id: "e9", src: "p1" }); await s.pass(5000);
    ok(s.asked.join() === "get_ordered_list", "... and an episode's list of files, without its link");
    ok(!s.logs.concat(s.logs).some((l) => /cdn\.test|00:1A|token/i.test(l)), "no address, login or token in the log");

    // ---- a portal's episode
    s = screen(); await s.pass(5000); s.focus(EP, { id: "e", src: "p1" }); await s.pass(3000);
    ok(s.asked.join() === "handshake,get_profile,get_ordered_list,create_link", "an episode: its files, then its link: " + s.asked.join());
    s.clear(); t = s.at(); link = await s.I.resolve(s.TV.stalker, EP, o = {});
    ok(link === "http://cdn.test/play/1" && s.asked.length === 0 && s.at() === t, "OK: both there");
    s.clear(); s.TV._cur = { opts: { _via: EP } }; s.I.next("stalker:p1:vodep:9:1:4::vod", { src: "p1" }); await s.pass(1000);
    ok(s.asked.join() === "get_ordered_list", "the next episode, while this one plays: its files only, no link, no new sign-in");
    await s.pass(110000); s.TV._cur = null; s.clear(); p = s.I.resolve(s.TV.stalker, "stalker:p1:vodep:9:1:4::vod", {}); await s.pass(500); await p;
    ok(s.asked.join() === "create_link", "... two minutes later it plays: its link only");
    s = screen(); await s.pass(5000); s.I.next(EP, { src: "p1" }); await s.pass(1000);
    ok(s.asked.length === 0, "... never signed in for it");

    // ---- a portal's movie on Samsung and LG: played through the helper, each link tried first
    const VOD = "stalker:p1:vod:" + encodeURIComponent("/media/5.mpg") + "::m5";
    for (const dead of ["", "/play/1"]) {
        s = screen(); s.TV.ANDROID = false; s.TV._dead = dead; s.TV.helper.relay = (l) => Promise.resolve("http://127.0.0.1:8760/px/f/" + l.replace("http://cdn.test", "")); await s.pass(5000);
        s.focus(VOD, { id: "v", src: "p1" }); await s.pass(2000);
        ok(s.asked.join() === "handshake,get_profile,create_link" && !s.heads.length, "a movie of a portal: its link asked, not opened");
        s.clear(); p = s.I.resolve(s.TV.stalker, VOD, o = {}); await s.pass(8000); link = await p;
        ok(!dead ? /play\/2$/.test(link) && s.count("create_link") === 1 : /play\/3$/.test(link) && s.count("create_link") === 2, dead ? "OK, that link had run out: a new one the same way, it plays" : "OK: it is tried, then a fresh one plays, as always");
        ok(!o._early, "... and what plays is not the one asked before");
    }

    // ---- changing channel
    s = screen(); await s.pass(5000); s.key(); s.TV._cur = { opts: { _via: CH } };
    s.I.zap(ch, null, () => true); await s.pass(100); s.I.zap(ch, null, () => true); await s.pass(100); s.I.zap(ch, { id: "n", src: "p2", url: CH2 }, () => true); await s.pass(1500);
    ok(s.count("create_link") === 1, "three channels zapped quickly, not signed in: one link asked");
    await s.pass(4500);
    ok(s.count("create_link") === 2, "then the one after it, of another portal");
    s = screen(); await s.pass(5000); s.key(); s.TV._cur = { opts: { _via: CH } }; s.I.zap(ch, null, () => true); await s.pass(3000); s.clear();
    for (let i = 0; i < 6; i++) { s.I.zap(ch, null, () => true); await s.pass(100); }
    await s.pass(1500);
    ok(s.count("create_link") === 2, "six channels zapped quickly, signed in: the first one's link and the last one's, not six");
    s = screen(); await s.pass(5000); s.key(); s.TV._cur = { opts: { _via: CH } }; s.I.zap(ch, { id: "n", src: "p1", url: CH }, () => true); await s.pass(8000);
    ok(s.count("create_link") === 1, "the one after it on the same portal: not asked while this one plays");

    // ---- your server, the addons, the public domain, a relinker
    s = screen(); await s.pass(5000); s.focus("media:j1:jf:5", { id: "m", src: "j1" }); await s.pass(1100);
    ok(s.asked.join() === "media" && s.links.join() === "http://nas.test", "your server: its address, and its connection opened");
    s = screen({ light: 1 }); await s.pass(5000); s.focus("media:j1:jf:5", { id: "m", src: "j1" }); await s.pass(1100);
    ok(s.asked.join() === "media" && !s.links.length, "Light Mode: its address only");
    s = screen(); await s.pass(5000); s.focus("stremio:s1:movie:tt1", { id: "a", src: "s1" }); await s.pass(1100);
    ok(s.asked.join() === "addons", "a new title's page: its versions, nothing asked of your debrid service");
    s.focus("stremio:s1:movie:tt2", { id: "b", src: "s1" }, { begun: true, home: true }); await s.pass(700); s.focus(CH, ch); await s.pass(100);
    ok(s.asked.indexOf("addons+link") > 0 && s.asked[s.asked.length - 1] === "addons left", "Continue Watching: its link too; moved on: the search stops");
    s = screen(); await s.pass(5000); s.focus("stremio:s1:movie:tt1", { id: "a", src: "s1" }, { home: true }); await s.pass(1100);
    ok(!s.asked.length, "the banner's film from the addons: nothing asked");
    s = screen(); await s.pass(5000); s.focus("free:ia:film/film.mp4", { id: "f", src: "free" }); await s.pass(1100);
    link = await s.I.resolve(s.TV.freeFilms, "free:ia:film/film.mp4", o = {});
    ok(link === "https://node7.archive.org/film.mp4" && o._early && s.heads.length === 1 && /^HEAD /.test(s.heads[0]), "a public domain film: played from where it is kept, asked by its headers only");
    link = await s.I.resolve(s.TV.freeFilms, "free:ia:film/film.mp4", o = {});
    ok(link === "https://archive.org/download/film/film.mp4" && !o._early, "... refused there: its own address again");
    s = screen(); await s.pass(5000); s.focus("free:ia:film/film.mp4", { id: "f", src: "free" }); await s.pass(800); t = s.at();
    link = await s.I.resolve(s.TV.freeFilms, "free:ia:film/film.mp4", o = {});
    ok(link === "https://archive.org/download/film/film.mp4" && s.at() === t, "... not known yet at OK: not waited for");
    s = screen(); await s.pass(5000); s.focus("http://relinker.test/a", { id: "h", src: "m1" }); await s.pass(1100);
    ok(!!s.I.take("http://relinker.test/a") && !s.I.take("http://relinker.test/a"), "an address that sends on: its answer taken once");
    s = screen(); await s.pass(5000); s.focus("http://relinker.test/a", { id: "h", src: "m1" }); await s.pass(20000);
    ok(!s.I.take("http://relinker.test/a"), "... 19 s later: too old");
    s = screen(); await s.pass(5000); s.focus("http://x.test/movie/1.mkv", { id: "x", src: "x1" }); await s.pass(2000); s.focus("http://m.test/1.mkv", { id: "y", src: "m1" }); await s.pass(2000);
    ok(!s.asked.length && !s.links.length && !s.heads.length, "a playlist's or a one-screen account's film: nothing asked, nothing opened");
    s.focus("http://x2.test/movie/1.mkv", { id: "z", src: "x2" }); await s.pass(700);
    ok(s.links.join() === "http://x2.test" && !s.heads.length && !s.asked.length, "an account for two screens: a connection opened, no request sent on it");

    // ---- Continue Watching: a series, its page
    s = screen(); await s.pass(5000); s.focus("", { id: "se|page" }, { series: { id: "se", src: "p1" } }); await s.pass(3500);
    ok(s.asked.join() === "series", "a series in Continue Watching: its episodes, no link yet");
    const i0 = s.I.info({ id: "other" }), i1 = s.I.info({ id: "se" }), i2 = s.I.info({ id: "se" });
    ok(!i0 && !!i1 && !i2, "... its page takes them, once");
    s.key(); s.I.want("detail", "se|e1", () => ({ url: EP, item: { id: "se", src: "p1" }, begun: true }), () => true); await s.pass(3000); s.clear();
    link = await s.I.resolve(s.TV.stalker, EP, o = {});
    ok(o._early && !s.asked.length, "... and then makes ready the episode Play starts");
    s = screen(); await s.pass(5000); s.focus("", { id: "se|page" }, { series: { id: "se", src: "p1" } }); await s.pass(70000);
    ok(!s.I.info({ id: "se" }), "... a minute later: asked again by the page");

    console.log("\n" + (fails ? fails + " of " + checks + " checks FAILED" : "all " + checks + " checks passed"));
    process.exit(fails ? 1 : 0);
})().catch((e) => { console.log(e); process.exit(1); });

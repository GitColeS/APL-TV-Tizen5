/* node tools/idb-room-check.js: (2.4.2) the caches app/js/core.js keeps in IndexedDB (TV.idb: TMDB's title pages and lists,
   channel pictures) under their size limits, on a made-up IndexedDB whose storage is full past a small quota and then
   refuses every write with a QuotaExceededError, as a Samsung S90D's did (crash report of 2.4.1, 38,890 channels, 7,000
   films and series). The block of core.js between "IndexedDB" and "log" runs here as it is, with a clock of its own. */
const fs = require("fs"), path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "app", "js", "core.js"), "utf8");
const BLOCK = src.slice(src.indexOf("    /* ---------- IndexedDB"), src.indexOf("    /* ---------- log (kept in memory"));
if (BLOCK.length < 1000) throw new Error("the IndexedDB block of core.js was not found");

let fails = 0, checks = 0;
function ok(cond, what) { checks++; if (!cond) { fails++; console.log("FAIL " + what); } else console.log("ok   " + what); }

// a made-up IndexedDB: one base, one store, sizes as JSON, a quota over all of it
function fakeIDB(quota, noKeys) {
    const data = new Map(), stats = { puts: 0, refused: 0, txs: 0, putsOf: {} };
    let bytes = 0;
    const weigh = (k, s) => (s == null ? 0 : s.length + String(k).length);
    const req = () => ({ onsuccess: null, onerror: null, result: undefined });
    const inRange = (k, r) => (r && typeof r === "object" ? k >= r.lower && k <= r.upper : k === r);
    function transaction() {
        stats.txs++;
        const tx = { oncomplete: null, onerror: null, onabort: null, error: null }, changes = new Map(), queue = [];
        const cur = (k) => { const s = changes.has(k) ? changes.get(k) : data.get(k); return s == null ? undefined : JSON.parse(s); };
        const keysIn = (r) => Array.from(new Set(Array.from(data.keys()).concat(Array.from(changes.keys())))).filter((k) => (changes.has(k) ? changes.get(k) != null : true) && inRange(k, r)).sort();
        const answer = (r, v) => { r.result = v; if (r.onsuccess) r.onsuccess(); };
        const st = {
            get(k) { const r = req(); queue.push(() => answer(r, cur(k))); return r; },
            put(v, k) { const r = req(); stats.puts++; stats.putsOf[k] = (stats.putsOf[k] || 0) + 1; queue.push(() => { changes.set(k, JSON.stringify(v)); answer(r); }); return r; },
            delete(k) { const r = req(); queue.push(() => { keysIn(k).forEach((x) => changes.set(x, null)); answer(r); }); return r; },
            getAllKeys: noKeys ? undefined : function (range) { const r = req(); queue.push(() => answer(r, keysIn(range))); return r; },
            openCursor(range) {
                const r = req();
                queue.push(() => {
                    const ks = keysIn(range); let i = 0;
                    const step = () => { if (i >= ks.length) return answer(r, null); const k = ks[i++]; answer(r, { key: k, value: cur(k), delete() { changes.set(k, null); }, continue() { queue.push(step); } }); };
                    step();
                });
                return r;
            }
        };
        tx.objectStore = () => st;
        setImmediate(function run() {
            while (queue.length) queue.shift()();
            let after = bytes;
            changes.forEach((s, k) => { after += weigh(k, s) - weigh(k, data.get(k)); });
            if (after > quota && after > bytes) {
                stats.refused++;
                tx.error = { name: "QuotaExceededError", message: "the made-up storage is full" };
                if (tx.onerror) tx.onerror({});
                if (tx.onabort) tx.onabort({});
                return;
            }
            changes.forEach((s, k) => { if (s == null) data.delete(k); else data.set(k, s); });
            bytes = after;
            if (tx.oncomplete) tx.oncomplete({});
        });
        return tx;
    }
    const db = { transaction, createObjectStore() {} };
    let opened = false;
    return {
        data, stats, bytesNow: () => bytes,
        bytesOf: (pre) => { let n = 0; data.forEach((s, k) => { if (k.indexOf(pre) === 0) n += weigh(k, s); }); return n; },
        put(k, v) { const s = JSON.stringify(v); bytes += weigh(k, s) - weigh(k, data.get(k)); data.set(k, s); },
        api: { open() { const rq = req(); setImmediate(() => { rq.result = db; if (!opened && rq.onupgradeneeded) rq.onupgradeneeded(); opened = true; rq.onsuccess(); }); return rq; } },
        IDBKeyRange: { bound: (lower, upper) => ({ lower, upper }) }
    };
}

// one start of the app: core.js's block on that IndexedDB, with its own clock, timers run by hand, a log kept here
function start(idb, opts) {
    opts = opts || {};
    const clock = opts.clock || { t: 1766300000000 }, timers = [], logs = [], picFree = { n: 0 };
    const FakeDate = { now: () => clock.t };
    const fakeSetTimeout = (fn) => { timers.push(fn); return timers.length; };
    const nav = opts.quota ? { storage: { estimate: () => Promise.resolve({ quota: opts.quota, usage: opts.usage || 0 }) } } : {};
    const ls = opts.ls || {};
    const TV = { SMALL: false, LOW_RAM: false, TIZEN: true, WEBOS: false, ANDROID: false, TOUCH: false, log: (m) => logs.push(m),
                 load: (k, f) => (k in ls ? JSON.parse(ls[k]) : f), save: (k, v) => { ls[k] = JSON.stringify(v); },
                 imgcache: { free: () => { picFree.n++; return 7; } } };
    const g = { indexedDB: idb.api, IDBKeyRange: idb.IDBKeyRange, navigator: nav };
    new Function("global", "TV", "Date", "setTimeout", "clearTimeout", BLOCK)(g, TV, FakeDate, fakeSetTimeout, () => {});
    return { TV, idb: TV.idb, logs, clock, picFree, runTimers: () => { const t = timers.splice(0); t.forEach((f) => f()); } };
}
const tick = () => new Promise((r) => setTimeout(r, 5));
// a title page as TMDB gives it, about 3 KB
function page(i) { return { tmdbId: i, title: "Title " + i, overview: "x".repeat(2600), genres: [18, 35], cast: ["A", "B", "C"], lang: "en" }; }
// n pages written 40 at a time (as js/meta.js's queue does), with a read of keep each round
async function fill(app, from, n, keep) {
    const out = [];
    for (let i = from; i < from + n; i += 40) {
        const batch = [];
        for (let j = i; j < Math.min(from + n, i + 40); j++) batch.push(app.idb.set("meta:v5:movie:t" + j, page(j)));
        if (keep) batch.push(app.idb.get(keep));
        (await Promise.all(batch)).forEach((r) => out.push(r));
    }
    return out;
}

(async () => {
    console.log("1. the title pages under their limit (the screen tells its room: 15 MB, so 1.5 MB for them)");
    {
        const idb = fakeIDB(100e6), app = start(idb, { quota: 15e6 });
        await app.idb.set("meta:v5:movie:keep", page(0));
        await fill(app, 1, 1500, "meta:v5:movie:keep");
        await app.idb.set("catm:1/0", { rows: "c".repeat(2e6) });
        const r = app.idb.rooms()[0];
        ok(r.room === 1.5e6, "limit of the title pages: " + r.room + " bytes");
        ok(idb.bytesOf("meta:") <= r.room + 40 * 3200, "title pages kept: " + idb.bytesOf("meta:") + " bytes, " + r.n + " pages (4.5 MB written)");
        ok(Math.abs(r.bytes - idb.bytesOf("meta:")) < r.bytes * 0.1, "the book's size (" + r.bytes + ") matches the store's (" + idb.bytesOf("meta:") + ")");
        ok(idb.data.has("meta:v5:movie:keep"), "a page read all along, written first, still kept (the longest unread go first)");
        ok(!idb.data.has("meta:v5:movie:t1") && idb.data.has("meta:v5:movie:t1500"), "the oldest unread page gone, the last one kept");
        ok(idb.data.has("catm:1/0"), "the catalog's part saved");
        ok(idb.stats.refused === 0 && !app.logs.some((l) => /idb set failed/.test(l)), "no write refused, nothing failed in the log");
        app.runTimers(); await tick();
        ok(idb.data.has("keep:book"), "the book of sizes and reads saved in the store");

        console.log("   next start on the same store, with 300 pages an older version left (not in the book)");
        for (let i = 0; i < 300; i++) idb.put("meta:v4old:" + i, page(i));
        const app2 = start(idb, { quota: 15e6 });
        await app2.idb.get("meta:v5:movie:keep");
        await app2.idb.set("meta:v5:movie:new", page(9999));
        await tick();
        ok(!Array.from(idb.data.keys()).some((k) => k.indexOf("meta:v4old:") === 0), "the 300 pages of the older version went first (their reads unknown)");
        ok(idb.data.has("meta:v5:movie:keep") && idb.data.has("meta:v5:movie:new"), "the page read and the new one kept");
        ok(idb.bytesOf("meta:") <= app2.idb.rooms()[0].room, "under the limit again: " + idb.bytesOf("meta:") + " bytes");
    }

    console.log("2. the store full (4 MB, the screen doesn't tell its room): 2,000 title pages (6 MB) in the same minute");
    {
        const ls = {}, idb = fakeIDB(4e6), app = start(idb, { ls });
        await app.idb.set("cat:1", { channels: "c".repeat(1.5e6) });
        const res = await fill(app, 1, 2000);
        const failedLog = app.logs.filter((l) => /idb set failed meta:/.test(l)), freedLog = app.logs.filter((l) => /storage full/.test(l));
        ok(idb.stats.refused > 0, "the store refused writes (" + idb.stats.refused + " QuotaExceededError)");
        ok(idb.stats.refused <= 2 * 40 + 1, "...but not one per page: " + idb.stats.refused + " refused for 2,000 written");
        ok(freedLog.length === 1, "one big batch freed in that minute: \"" + (freedLog[0] || "") + "\"");
        ok(app.picFree.n === 1, "half the kept covers asked to go once (js/imgcache.js free)");
        ok(failedLog.length === 1, "the failure written once in the log in that minute (" + failedLog.length + " line)");
        ok(idb.bytesNow() <= 4e6 && idb.data.has("cat:1"), "the store within its 4 MB, the catalog still there");
        const lim = app.idb.rooms()[0];
        ok(lim.room < 24e6 && idb.bytesOf("meta:") <= lim.room + 40 * 3200, "title pages kept under their lowered limit: " + idb.bytesOf("meta:") + " of " + lim.room);
        ok(res.filter((x) => x === true).length > 1800, res.filter((x) => x === true).length + " of 2,000 pages kept for a while (the newest stay)");

        console.log("   the catalog's next part (1.5 MB) while the store is full, in the same minute (the catalog goes first)");
        idb.stats.putsOf = {};
        app.clock.t += 1000;
        const before = idb.stats.refused, r1 = await app.idb.set("catm:1/0", { rows: "r".repeat(1.5e6) });
        ok(r1 === true && idb.data.has("catm:1/0"), "saved after one more big batch (" + (idb.stats.refused - before) + " refused first)");
        ok((idb.stats.putsOf["catm:1/0"] || 0) <= 2, "tried " + idb.stats.putsOf["catm:1/0"] + " times, never more than twice");
        ok(app.picFree.n === 2 && app.logs.filter((l) => /storage full/.test(l)).length === 1, "a second batch for it at once, not written again in the log that minute");

        console.log("   a write too big for any room: tried twice at most, then given up (no loop)");
        app.clock.t += 61000;
        idb.stats.putsOf = {};
        const mark = app.logs.length;
        const r2 = await app.idb.set("catm:1/1", { rows: "z".repeat(5e6) });
        ok(r2 === false && idb.stats.putsOf["catm:1/1"] === 2, "refused, tried " + idb.stats.putsOf["catm:1/1"] + " times");
        const r3 = await app.idb.set("catm:1/2", { rows: "z".repeat(5e6) });
        ok(r3 === false && idb.stats.putsOf["catm:1/2"] === 2, "again at once: tried twice, given up");
        const lines = app.logs.slice(mark).filter((l) => /idb set failed catm:/.test(l));
        ok(lines.length === 1, "the catalog's failures in the log once in that minute");
        app.clock.t += 61000;
        await app.idb.set("catm:1/3", { rows: "z".repeat(5e6) });
        const more = app.logs.slice(mark).filter((l) => /idb set failed catm:/.test(l));
        ok(more.length === 2 && /more like it since/.test(more[1]), "a minute later: logged again, with how many in between: \"" + more[1].replace(/: QuotaExceeded.*?\(/, ": ... (") + "\"");

        console.log("   a title page bigger than half its room: not kept, the others stay");
        const n1 = app.idb.rooms()[0].n, big = await app.idb.set("meta:big", { o: "m".repeat(2e6) });
        ok(big === false && app.idb.rooms()[0].n === n1 && !idb.data.has("meta:big"), "refused without a write, " + n1 + " pages still kept");

        console.log("   the store full again in the same minute: a title page refused once, then that family waits 5 minutes");
        app.clock.t += 1000;
        await app.idb.set("cat:fill", { x: "f".repeat(4e6 - idb.bytesNow() - 100) });
        const refused0 = idb.stats.refused, r4 = await app.idb.set("meta:v5:movie:full", page(3));
        ok(r4 === false && idb.stats.refused === refused0 + 1, "refused once, not tried again (a batch already went this minute)");
        const n0 = idb.stats.txs, rr = await app.idb.set("meta:v5:movie:after", page(1));
        ok(rr === false && idb.stats.txs === n0, "the next title page not even tried");
        await app.idb.del("cat:fill");
        app.clock.t += 5 * 60000 + 1000;
        ok(await app.idb.set("meta:v5:movie:later", page(2)) === true, "5 minutes later: kept again");

        console.log("   the next starts: the lowered limit kept 7 days");
        const low = app.idb.rooms()[0].room;
        ok(start(idb, { ls, clock: { t: app.clock.t + 3600000 } }).idb.rooms()[0].room === low, "an hour later: title pages still under " + low + " bytes");
        ok(start(idb, { ls, clock: { t: app.clock.t + 8 * 86400000 } }).idb.rooms()[0].room === 24e6, "8 days later: back to 24 MB");
    }

    console.log("3. an old screen that can't list its keys: the whole family goes when full, as before 2.4.2");
    {
        const idb = fakeIDB(3e6, true), app = start(idb);
        await app.idb.set("cat:1", { channels: "c".repeat(1e6) });
        await fill(app, 1, 800);
        app.clock.t += 61000;
        const r = await app.idb.set("catm:1/0", { rows: "r".repeat(1.2e6) });
        ok(r === true && idb.data.has("cat:1"), "the catalog saved, its first part still there");
        ok(app.logs.filter((l) => /storage full/.test(l)).length >= 1, "a batch freed: \"" + (app.logs.filter((l) => /storage full/.test(l))[0] || "") + "\"");
        ok(idb.bytesNow() <= 3e6, "the store within its 3 MB");
    }

    console.log("4. (3.4, reports #401 #440) the store full of catalogs: the copies no list shows go for the one being saved");
    {
        const idb = fakeIDB(4e6), app = start(idb, { quota: 4e6 });
        ok(await app.idb.set("catm:old/0", { rows: "o".repeat(2e6) }) === true, "the copy of a playlist turned off saved");
        const names = await app.idb.names("catm:");
        ok(names.length === 1 && names[0] === "catm:old/0", "its key listed: " + names.join(", "));
        let asked = 0;
        app.idb.spare = () => { asked++; return app.idb.drop("catm:old/").then(() => 1); };
        await app.TV.storageRoom();
        ok(await app.idb.set("catm:new/0", { rows: "n".repeat(3e6) }) === true && idb.data.has("catm:new/0") && !idb.data.has("catm:old/0"), "the catalog saved in its place");
        ok(asked === 1, "asked once");
        ok(app.logs.some((l) => /storage full:.*the screen gives 4 MB in all/.test(l)), "the screen's room in the log");
        app.clock.t += 61000;
        await app.idb.set("meta:v5:movie:a", page(1)); await app.idb.set("meta:v5:movie:big", { o: "m".repeat(1.5e5) });
        app.idb.spare = () => { asked++; return Promise.reject(new Error("no")); };
        const n0 = asked;
        ok(await app.idb.set("catm:new/1", { rows: "n".repeat(3e6) }) === false && asked === n0 + 1, "nothing to give: the write refused, no loop");
        idb.put("x", "x".repeat(4e6 - idb.bytesNow() - 60));
        app.clock.t += 61000;
        const n1 = asked;
        await app.idb.set("meta:v5:movie:b", page(2));
        ok(asked === n1, "a title page refused never costs a playlist its copy");
    }

    console.log("\n" + (fails ? fails + " of " + checks + " checks FAILED" : "all " + checks + " checks passed"));
    process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL " + (e && e.stack || e)); process.exit(1); });

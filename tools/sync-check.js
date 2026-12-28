/* sync-check.js (2.4): the account's sync (app/js/account.js) and the favorites (app/js/data.js), the real code of the
   app run in Node with a pretend screen around it (its storage, a fake account server), replaying what lost people's
   favorites, their order, hidden categories and settings (#133, a mail of 17/12):
     node tools/sync-check.js            the app in app/
     node tools/sync-check.js <appDir>   another copy of it (an older version, to see the losses before 2.4)
     ... --old <appDir>                  also a screen of that older version next to the new ones (mixed versions)
   Each screen is its own page (its own localStorage); the server keeps one encrypted copy per account, as
   tools/account/worker.js does (a version, PUT refused with 409 when another screen wrote first). */
"use strict";
var vm = require("vm"), fs = require("fs"), path = require("path");
var args = process.argv.slice(2), oldAt = args.indexOf("--old"), OLD = oldAt >= 0 ? path.resolve(args.splice(oldAt, 2)[1]) : "";
var APP = path.resolve(args[0] || path.join(__dirname, "..", "app"));
var FILES = ["js/i18n.js", "js/core.js", "js/smart.js", "js/titles.js", "js/data.js", "js/account.js"];

function permissive(name) {
    var f = function () {};
    return new Proxy(f, {
        get: function (t, k) {
            if (k === Symbol.toPrimitive) return function () { return 0; };
            if (k === "then") return undefined;
            if (k === "length") return 0;
            return permissive(name + "." + String(k));
        },
        apply: function () { return permissive(name + "()"); },
        construct: function () { return permissive("new " + name); },
        set: function () { return true; }
    });
}

/* the account server: one copy per account, its version, PUT with the version it read; "faults" make the next
   answers odd as a captive portal, a proxy or a broken server does */
function Server() {
    var s = { version: 0, data: null, faults: [], log: [] };
    s.fetch = function (url, o) {
        var p = String(url).replace(/^https?:\/\/[^\/]+/, ""), m = (o && o.method) || "GET", f = s.faults.length && s.faults[0].when(p, m) ? s.faults.shift() : null;
        s.log.push(m + " " + p + (f ? " (" + f.name + ")" : ""));
        function answer(status, body) {
            return Promise.resolve({ ok: status >= 200 && status < 300, status: status, json: function () { return typeof body === "string" ? Promise.reject(new SyntaxError("not JSON")) : Promise.resolve(JSON.parse(JSON.stringify(body))); } });
        }
        if (f) return answer(f.status || 200, f.body);
        if (p === "/v1/sync" && m === "GET") return answer(200, { version: s.version, data: s.data, updated: 0 });
        if (p === "/v1/sync" && m === "PUT") {
            var b = JSON.parse(o.body), base = Math.floor(Number(b.base) || 0);
            if (base !== s.version || (!base && s.data)) return answer(409, { error: "conflict", version: s.version });
            s.version++; s.data = b.data;
            return answer(200, { version: s.version });
        }
        if (p === "/v1/plan") return answer(200, {});
        return answer(404, { error: "not found" });
    };
    return s;
}

/* one screen: the app's scripts in a context of their own; store: its localStorage (kept across a "restart") */
function Screen(name, server, store, files, dir) {
    store = store || new Map();
    var quota = Infinity;
    function used() { var n = 0; store.forEach(function (v, k) { n += k.length + v.length; }); return n; }
    var ls = {
        get length() { return store.size; },
        key: function (i) { return Array.from(store.keys())[i] === undefined ? null : Array.from(store.keys())[i]; },
        getItem: function (k) { return store.has(k) ? store.get(k) : null; },
        setItem: function (k, v) {
            v = String(v);
            var after = used() - (store.has(k) ? k.length + store.get(k).length : 0) + k.length + v.length;
            if (after > quota) { var e = new Error("The quota has been exceeded."); e.name = "QuotaExceededError"; throw e; }
            store.set(k, v);
        },
        removeItem: function (k) { store.delete(k); }, clear: function () { store.clear(); }
    };
    var logs = [];
    var sb = { localStorage: ls, navigator: { userAgent: "node", language: "en-US" }, console: { log: function () {}, error: function () {}, warn: function () {} },
        crypto: globalThis.crypto, TextEncoder: TextEncoder, TextDecoder: TextDecoder, atob: atob, btoa: btoa,
        setTimeout: function () { return 0; }, clearTimeout: function () {}, setInterval: function () { return 0; }, clearInterval: function () {},
        fetch: server.fetch, location: { href: "http://screen/", search: "", hash: "", reload: function () {} },
        addEventListener: function () {}, removeEventListener: function () {}, matchMedia: function () { return { matches: false, addListener: function () {} }; },
        screen: { width: 1920, height: 1080 }, innerWidth: 1920, innerHeight: 1080, performance: { now: function () { return Date.now(); } } };
    sb.window = sb; sb.self = sb;
    sb.document = new Proxy({}, { get: function (t, k) {
        if (k === "hidden") return false;
        if (k === "querySelector" || k === "getElementById") return function () { return null; };
        if (k === "querySelectorAll") return function () { return []; };
        if (k === "addEventListener" || k === "removeEventListener") return function () {};
        return permissive("document." + String(k));
    } });
    vm.createContext(sb);
    (files || FILES).forEach(function (f) { if (!fs.existsSync(path.join(dir || APP, f))) return;      // (an older copy has fewer files)
        vm.runInContext(fs.readFileSync(path.join(dir || APP, f), "utf8"), sb, { filename: f }); });
    var TV = sb.TV;
    TV.calm = TV.calm || function (fn) { fn(); return 0; };
    TV.uncalm = TV.uncalm || function () {};
    var oldLog = TV.log;
    TV.log = function (m) { logs.push(String(m)); try { oldLog.call(TV, m); } catch (e) {} };
    return { name: name, TV: TV, store: store, server: server, dir: dir, logs: logs, setQuota: function (q) { quota = q; }, used: used,
        get: function (k) { var v = store.get("apltv." + k); return v === undefined ? undefined : JSON.parse(v); },
        put: function (k, v) { store.set("apltv." + k, JSON.stringify(v)); TV.forget(k); } };
}

/* a screen signed in to the test account (the same data key on every screen, as the phone's sign in gives) */
var KEY = Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(32))).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
/* signed in before the app starts (the account is read once, then kept in memory, as on a screen) */
function signedIn(name) { var st = new Map(); st.set("apltv.account", JSON.stringify({ email: "test@example.com", token: "tok-" + name, key: KEY, version: 0, at: 0, first: true })); return st; }
function signIn(scr) { scr.store.set("apltv.account", JSON.stringify({ email: "test@example.com", token: "tok-" + scr.name, key: KEY, version: 0, at: 0, first: true })); return Screen(scr.name, scr.server, scr.store, null, scr.dir); }
function sync(scr) { return scr.TV.account.syncNow().then(function () { return "ok"; }, function (e) { return "failed: " + (e.code || e.message); }); }

/* a person's things on a screen */
function arrange(scr) {
    var TV = scr.TV;
    TV.save("favs", ["s1:10", "s1:11", "s1:12", "s1:13"]);
    TV.setPref("setupDone", 1);
    TV.setPref("hiddenCats", { "live:Adults": 1, "live:Radio": 1 });
    TV.setPref("catOrder", { live: ["live:News", "live:Sports", "live:Kids"], movies: [], series: [] });
    TV.save("profiles", [{ id: "main", name: "Dad", color: "#0a84ff" }, { id: "p2", name: "Kids", color: "#30d158", kid: 7 }]);
    TV.save("hidden", { "m:bad film:2001": { t: "Bad Film", kind: "movie", at: 1 } });
    TV.save("chanGroups", [{ id: "g1", name: "Sport", ids: ["s1:20", "s1:21"] }]);
    TV.save("mylist", ["s1:m1", "s1:m2"]);
}
function state(scr) {
    var p = scr.get("prefs") || {};
    return { favs: JSON.stringify(scr.get("favs")), hiddenCats: JSON.stringify(p.hiddenCats), catOrder: JSON.stringify(p.catOrder && p.catOrder.live), setupDone: p.setupDone,
        profiles: (scr.get("profiles") || []).length, hidden: Object.keys(scr.get("hidden") || {}).length, groups: (scr.get("chanGroups") || []).length, mylist: JSON.stringify(scr.get("mylist")) };
}
var GOOD = { favs: '["s1:10","s1:11","s1:12","s1:13"]', hiddenCats: '{"live:Adults":1,"live:Radio":1}', catOrder: '["live:News","live:Sports","live:Kids"]', setupDone: 1, profiles: 2, hidden: 1, groups: 1, mylist: '["s1:m1","s1:m2"]' };

var results = [], failed = 0;
function check(title, got, want) {
    var bad = [];
    Object.keys(want).forEach(function (k) { if (JSON.stringify(got[k]) !== JSON.stringify(want[k])) bad.push(k + ": " + JSON.stringify(got[k]) + " (should be " + JSON.stringify(want[k]) + ")"); });
    results.push((bad.length ? "LOST  " : "ok    ") + title + (bad.length ? "\n        " + bad.join("\n        ") : ""));
    if (bad.length) failed++;
}
function two() {
    var srv = Server(), a = Screen("A", srv, signedIn("A")), b = Screen("B", srv, signedIn("B"));
    arrange(a);
    return sync(a).then(function () { return sync(b); }).then(function () { return { srv: srv, a: a, b: b }; });
}
function htmlPage(p, m) { return p === "/v1/sync" && m === "GET"; }
/* (2.4) two screens with real playlists: the same two playlists, with numbers of their own on each screen (an Xtream
   account and an M3U, in another order on B); A's things, synced to B */
function twoLists(n) { return [{ id: n + "1", type: "m3u", name: "One", url: "http://one.example/1.m3u" }, { id: n + "2", type: "m3u", name: "Two", url: "http://two.example/2.m3u" }]; }
function listNames(scr) { return scr.TV.data.sources().map(function (x) { return x.name; }).sort().join(","); }
function srcOf(scr, id) { return scr.TV.data.sources().filter(function (s) { return s.id === id; })[0]; }
function real() {
    var srv = Server(), a = Screen("A", srv, signedIn("A")), b = Screen("B", srv, signedIn("B"));
    a.TV.save("sources", [{ id: "aaaaaa1", type: "xtream", name: "My IPTV", server: "http://iptv.example:8080", user: "jo", pass: "pw" }, { id: "aaaaaa2", type: "m3u", name: "Free", url: "http://two.example/f.m3u" }]);
    b.TV.save("sources", [{ id: "bbbbbb2", type: "m3u", name: "Free", url: "http://two.example/f.m3u" }, { id: "bbbbbb1", type: "xtream", name: "IPTV", server: "http://iptv.example:8080/", user: "Jo", pass: "pw" }]);
    var T2 = a.TV, A = "aaaaaa1", Y = "aaaaaa2";
    T2.save("favs", [A + "|10", A + "|11", A + "|12", Y + "|5"]);
    T2.setPref("setupDone", 1);
    T2.setPref("hiddenCats", { "live:Adults": 1, "live:Radio": 1, "movies:Horror": 1 });
    T2.setPref("chanNames", { "aaaaaa1|10": "One", "aaaaaa1|12": "Three" });
    T2.save("hiddenChans", { "aaaaaa1|40": { t: "Shop", at: 5, ids: [A + "|40"] }, "aaaaaa1|41": { t: "Promo", at: 6, ids: [A + "|41"] } });
    T2.save("mylist", [A + "|m1", A + "|m2", Y + "|s3"]);
    T2.save("resume", { "aaaaaa1|m1": { pos: 600, dur: 6000, item: A + "|m1", at: 1000 }, "aaaaaa1|m2": { pos: 300, dur: 5000, item: A + "|m2", at: 2000 }, "aaaaaa2|9": { pos: 50, dur: 900, item: Y + "|9", at: 3000 } });
    T2.save("chanGroups", [{ id: "g1", name: "Sport", ids: [A + "|20", A + "|21"] }, { id: "g2", name: "News", ids: [A + "|30"] }]);
    return sync(a).then(function () { return sync(b); }).then(function () { return { srv: srv, a: a, b: b }; });
}
// a screen's things with its own numbers for the two playlists written X and Y (the same on every screen then)
function realState(scr, x, y) {
    function n(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v).split(x).join("X").split(y).join("Y")); }
    var p = scr.get("prefs") || {};
    return { favs: JSON.stringify(n(scr.get("favs"))), hiddenChans: JSON.stringify(Object.keys(n(scr.get("hiddenChans")) || {}).sort()), chanNames: JSON.stringify(n(p.chanNames)),
        hiddenCats: JSON.stringify(p.hiddenCats), mylist: JSON.stringify(n(scr.get("mylist"))), resume: Object.keys(n(scr.get("resume")) || {}).sort().join(","),
        groups: JSON.stringify(n(scr.get("chanGroups"))), setupDone: p.setupDone };
}
// the account's copy changed on the server as another version would have written it (the test's data key opens it)
function rewrite(srv, fn) {
    var S = globalThis.crypto.subtle, raw = Buffer.from(KEY.replace(/-/g, "+").replace(/_/g, "/"), "base64"), parts = String(srv.data).split("."), key;
    function b(s) { return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64"); }
    function u(x) { return Buffer.from(x).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
    return S.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]).then(function (k) { key = k; return S.decrypt({ name: "AES-GCM", iv: b(parts[0]) }, key, b(parts[1])); }).then(function (plain) {
        var o = JSON.parse(Buffer.from(plain).toString("utf8")), iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
        fn(o);
        return S.encrypt({ name: "AES-GCM", iv: iv }, key, Buffer.from(JSON.stringify(o), "utf8")).then(function (ct) { srv.data = u(iv) + "." + u(ct); });
    });
}

var scenarios = [
    ["both screens hold the same things after the first sync", function () {
        return two().then(function (w) { check("first sync: screen A", state(w.a), GOOD); check("first sync: screen B", state(w.b), GOOD); });
    }],
    ["a network that answers with its own page (captive portal, SIM switch: #133)", function () {
        return two().then(function (w) {
            w.a.TV.save("recent", ["s1:10"]);                          // something watched since: the only key changed here
            w.srv.faults.push({ name: "an HTML page", when: htmlPage, status: 200, body: "<html>login</html>" });
            return sync(w.a).then(function (r1) { return sync(w.a).then(function () { return sync(w.b); }).then(function () { return r1; }); }).then(function (r1) {
                check("portal page (first answer: " + r1 + "): screen A", state(w.a), GOOD);
                check("portal page: screen B, after its own sync", state(w.b), GOOD);
            });
        });
    }],
    ["a server answer without the account's copy", function () {
        return two().then(function (w) {
            w.srv.faults.push({ name: "no data", when: htmlPage, status: 200, body: { version: w.srv.version, data: null } });
            return sync(w.a).then(function () { return sync(w.a); }).then(function () { return sync(w.b); }).then(function () {
                check("no data in the answer: screen A", state(w.a), GOOD);
                check("no data in the answer: screen B", state(w.b), GOOD);
            });
        });
    }],
    ["an empty answer ({})", function () {
        return two().then(function (w) {
            w.srv.faults.push({ name: "{}", when: htmlPage, status: 200, body: {} });
            return sync(w.a).then(function () { return sync(w.a); }).then(function () { return sync(w.b); }).then(function () {
                check("empty answer: screen A", state(w.a), GOOD);
                check("empty answer: screen B", state(w.b), GOOD);
            });
        });
    }],
    ["a screen whose storage lost its settings and favorites (kept its account and last sync)", function () {
        return two().then(function (w) {
            w.a.store.delete("apltv.prefs"); w.a.store.delete("apltv.favs"); w.a.store.delete("apltv.chanGroups");
            var a2 = Screen("A", w.srv, w.a.store);                       // started again
            return sync(a2).then(function () { return sync(w.b); }).then(function () {
                check("storage lost on A: screen A after its sync", state(a2), GOOD);
                check("storage lost on A: screen B", state(w.b), GOOD);
            });
        });
    }],
    ["a screen restarted with its settings back to the defaults, then one setting changed (a failed read)", function () {
        return two().then(function (w) {
            w.a.store.set("apltv.prefs", JSON.stringify({ tvGuide: false }));      // what TV.setPref writes over prefs it could not read
            w.a.store.set("apltv.favs", JSON.stringify([]));
            var a2 = Screen("A", w.srv, w.a.store);
            return sync(a2).then(function () { return sync(w.b); }).then(function () {
                var want = Object.assign({}, GOOD); delete want.favs;      // an empty list saved by the app is a real change: favorites follow it
                check("prefs written over on A: screen A", state(a2), want);
                check("prefs written over on A: screen B", state(w.b), want);
            });
        });
    }],
    ["what the person changes still goes everywhere: a favorite out, one in, a category shown, a group deleted", function () {
        return two().then(function (w) {
            var TV = w.a.TV;
            TV.save("favs", ["s1:10", "s1:12", "s1:13"]);                 // s1:11 taken out on A
            var hc = Object.assign({}, TV.pref("hiddenCats")); delete hc["live:Radio"]; TV.setPref("hiddenCats", hc);   // Radio shown again on A
            w.b.TV.save("favs", ["s1:10", "s1:11", "s1:12", "s1:13", "s1:14"]);   // s1:14 added on B
            w.b.TV.save("chanGroups", []);                                  // the group deleted on B
            return sync(w.a).then(function () { return sync(w.b); }).then(function () { return sync(w.a); }).then(function () {
                var want = { favs: '["s1:10","s1:12","s1:13","s1:14"]', hiddenCats: '{"live:Adults":1}', groups: 0 };
                check("changes on both screens: screen A", state(w.a), want);
                check("changes on both screens: screen B", state(w.b), want);
            });
        });
    }],
    // (2.6) js/showtime.js: the album of cinema tickets
    ["cinema tickets: one more on each screen, one removed", function () {
        return two().then(function (w) {
            function T(id, t) { return { id: id, t: t, at: 1, n: 1, seat: "A1" }; }
            w.a.TV.save("tickets", [T("t1", "Heat"), T("t2", "Alien")]);
            return sync(w.a).then(function () { return sync(w.b); }).then(function () {
                w.a.TV.save("tickets", [T("t2", "Alien"), T("t3", "Dune")]);                 // t1 removed, t3 earned on A
                w.b.TV.save("tickets", [T("t1", "Heat"), T("t2", "Alien"), T("t4", "Up")]);  // t4 earned on B
                return sync(w.a);
            }).then(function () { return sync(w.b); }).then(function () { return sync(w.a); }).then(function () {
                [w.a, w.b].forEach(function (s, i) { check("tickets: screen " + "AB"[i], { tickets: (s.get("tickets") || []).map(function (t) { return t.id; }).sort().join(",") }, { tickets: "t2,t3,t4" }); });
            });
        });
    }],
    // (3.0) js/podcasts.js: the shows followed ("s") and where each episode was left ("e")
    ["podcasts: followed on one screen, listened to on the other, one no longer followed", function () {
        return two().then(function (w) {
            function S(f, at) { return { u: "https://x.example/" + at, n: "Show", i: "", f: f, a: 1, at: at }; }
            function E(p, t, x, at) { return { p: p, t: t, d: 3600, x: x, at: at }; }
            w.a.TV.save("podcasts", { s: { p1: S(1, 10), p2: S(1, 11) }, e: { e1: E("p1", 600, 0, 12) } });
            return sync(w.a).then(function () { return sync(w.b); }).then(function () {
                w.a.TV.save("podcasts", { s: { p1: S(1, 10), p2: S(0, 20), p3: S(1, 21) }, e: { e1: E("p1", 600, 0, 12), e2: E("p3", 50, 0, 22) } });   // p2 no longer followed, p3 followed on A
                w.b.TV.save("podcasts", { s: { p1: S(1, 10), p2: S(1, 11) }, e: { e1: E("p1", 1900, 0, 30) } });                                          // e1 further on B
                return sync(w.a);
            }).then(function () { return sync(w.b); }).then(function () { return sync(w.a); }).then(function () {
                [w.a, w.b].forEach(function (s, i) {
                    var p = s.get("podcasts") || { s: {}, e: {} };
                    check("podcasts: screen " + "AB"[i], { f: Object.keys(p.s).filter(function (k) { return p.s[k].f; }).sort().join(","), e1: p.e.e1 && p.e.e1.t, e2: p.e.e2 && p.e.e2.t }, { f: "p1,p3", e1: 1900, e2: 50 });
                });
            });
        });
    }],
    ["the favorites' order changed on one screen", function () {
        return two().then(function (w) {
            w.b.TV.save("favs", ["s1:13", "s1:10", "s1:11", "s1:12"]);
            w.a.TV.save("mylist", ["s1:m1", "s1:m2", "s1:m3"]);
            return sync(w.b).then(function () { return sync(w.a); }).then(function () {
                check("order from B: screen A", state(w.a), { favs: '["s1:13","s1:10","s1:11","s1:12"]', mylist: '["s1:m1","s1:m2","s1:m3"]' });
            });
        });
    }],
    ["a title taken out of Continue Watching stays out on the other screen (#84)", function () {
        return two().then(function (w) {
            var r = { "s1:m1": { pos: 600, dur: 6000, item: "s1:m1", at: 1000 }, "s1:m2": { pos: 300, dur: 5000, item: "s1:m2", at: 2000 } };
            w.a.TV.save("resume", r);
            return sync(w.a).then(function () { return sync(w.b); }).then(function () {
                var r2 = Object.assign({}, w.b.get("resume")); delete r2["s1:m1"];
                w.b.TV.save("resume", r2);
                return sync(w.b).then(function () { return sync(w.a); }).then(function () { return sync(w.b); });
            }).then(function () {
                check("Continue Watching: screen A", { resume: Object.keys(w.a.get("resume") || {}).sort().join(",") }, { resume: "s1:m2" });
                check("Continue Watching: screen B", { resume: Object.keys(w.b.get("resume") || {}).sort().join(",") }, { resume: "s1:m2" });
            });
        });
    }],
    ["a new screen signs in: it keeps its own favorites and gets the account's", function () {
        return two().then(function (w) {
            var c = Screen("C", w.srv);
            c.TV.save("favs", ["s1:99"]);
            c = signIn(c);
            return sync(c).then(function () {
                check("third screen signing in", { favs: JSON.stringify((c.get("favs") || []).slice().sort()) }, { favs: JSON.stringify(["s1:10", "s1:11", "s1:12", "s1:13", "s1:99"].sort()) });
                check("third screen signing in: its settings", state(c), { hiddenCats: GOOD.hiddenCats, catOrder: GOOD.catOrder, profiles: 2, setupDone: 1 });
            });
        });
    }],
    ["the update and the restart: the same storage, the app started again", function () {
        return two().then(function (w) {
            var a2 = Screen("A", w.srv, w.a.store);
            return sync(a2).then(function () { check("after a restart: screen A", state(a2), GOOD); });
        });
    }],
    ["a profile deleted on one screen goes from the others, with its favorites", function () {
        return two().then(function (w) {
            w.a.TV.profiles.use("p2"); w.a.TV.save("favs", ["s1:50"]); w.a.TV.profiles.use("main");
            return sync(w.a).then(function () { return sync(w.b); }).then(function () {
                var had = JSON.stringify(w.b.get("favs@p2"));
                w.a.TV.profiles.remove("p2");
                return sync(w.a).then(function () { return sync(w.b); }).then(function () {
                    check("profile deleted on A: screen B", { before: had, favsP2: w.b.get("favs@p2"), profiles: (w.b.get("profiles") || []).length }, { before: '["s1:50"]', favsP2: undefined, profiles: 1 });
                    check("profile deleted on A: screen A", { favsP2: w.a.get("favs@p2"), profiles: (w.a.get("profiles") || []).length }, { favsP2: undefined, profiles: 1 });
                });
            });
        });
    }],
    ["a favorite taken out, then put back on the same screen", function () {
        return two().then(function (w) {
            w.a.TV.save("favs", ["s1:10", "s1:11", "s1:13"]);
            return sync(w.a).then(function () { return sync(w.b); }).then(function () {
                w.a.TV.save("favs", ["s1:10", "s1:11", "s1:13", "s1:12"]);
                return sync(w.a).then(function () { return sync(w.b); });
            }).then(function () {
                check("taken out then back: screen B", { favs: JSON.stringify(w.b.get("favs")) }, { favs: '["s1:10","s1:11","s1:13","s1:12"]' });
            });
        });
    }],
    ["the network answers the sending with its own page", function () {
        return two().then(function (w) {
            w.a.TV.save("favs", ["s1:10", "s1:11", "s1:12", "s1:13", "s1:14"]);
            w.srv.faults.push({ name: "an HTML page", when: function (p, m) { return p === "/v1/sync" && m === "PUT"; }, status: 200, body: "<html>login</html>" });
            return sync(w.a).then(function (r1) { return sync(w.a).then(function () { return sync(w.b); }).then(function () { return r1; }); }).then(function (r1) {
                var want = Object.assign({}, GOOD, { favs: '["s1:10","s1:11","s1:12","s1:13","s1:14"]' });
                check("page instead of the sending (" + r1 + "): screen A", state(w.a), want);
                check("page instead of the sending: screen B", state(w.b), want);
            });
        });
    }],
    ["a profile's own playlists (#119) reach the other screen, where the same playlists have numbers of their own", function () {
        var srv = Server(), a = Screen("A", srv, signedIn("A")), b = Screen("B", srv, signedIn("B"));
        a.TV.save("sources", [{ id: "aaaaaa1", type: "m3u", name: "Veranda's", url: "http://one.example/v.m3u" }, { id: "aaaaaa2", type: "m3u", name: "Jasmine's", url: "http://two.example/j.m3u" }]);
        b.TV.save("sources", [{ id: "bbbbbb2", type: "m3u", name: "Jasmine's", url: "http://two.example/j.m3u" }, { id: "bbbbbb1", type: "m3u", name: "Veranda's", url: "http://one.example/v.m3u" }]);
        a.TV.save("profiles", [{ id: "main", name: "Veranda", color: "#0a84ff" }, { id: "p2", name: "Jasmine", color: "#ff375f" }]);
        a.TV.data.setProfileSrcs("main", ["aaaaaa1"]); a.TV.data.setProfileSrcs("p2", ["aaaaaa2"]);
        // Jasmine hides a category of her playlist: Veranda's stay as they are
        a.TV.setPref("hiddenCats", { "live:Veranda Kids": 1 });
        a.TV.profiles.use("p2"); a.TV.setPref("hiddenCats", Object.assign({}, a.TV.pref("hiddenCats"), { "live:Jasmine News": 1 })); a.TV.profiles.use("main");
        return sync(a).then(function () { return sync(b); }).then(function () {
            var pb = b.get("profiles") || [], by = {};
            pb.forEach(function (p) { by[p.id] = p; });
            check("own playlists on screen B", { veranda: JSON.stringify(by.main && by.main.srcs), jasmine: JSON.stringify(by.p2 && by.p2.srcs) }, { veranda: '["bbbbbb1"]', jasmine: '["bbbbbb2"]' });
            check("own hidden categories on screen B", { main: JSON.stringify((b.get("prefs") || {}).hiddenCats), p2: JSON.stringify((b.get("prefs@p2") || {}).hiddenCats) },
                { main: '{"live:Veranda Kids":1}', p2: '{"live:Veranda Kids":1,"live:Jasmine News":1}' });
            var srcB = b.TV.data.sources();
            check("what each profile sees on screen B", { veranda: srcB.filter(function (x) { return b.TV.data.forProfile(x, by.main); }).map(function (x) { return x.name; }).join(","), jasmine: srcB.filter(function (x) { return b.TV.data.forProfile(x, by.p2); }).map(function (x) { return x.name; }).join(",") },
                { veranda: "Veranda's", jasmine: "Jasmine's" });
            /* screen C has Jasmine's and another one, not Veranda's: Veranda sees them all there; a choice made there
               keeps hers for the screens that have it; a playlist deleted on B stays chosen on A */
            var c = Screen("C", srv, signedIn("C"));
            c.TV.save("sources", [{ id: "cccccc2", type: "m3u", name: "Jasmine's", url: "http://two.example/j.m3u" }, { id: "cccccc3", type: "m3u", name: "Other", url: "http://three.example/o.m3u" }]);
            return sync(c).then(function () {
                var pc = {}; (c.get("profiles") || []).forEach(function (p) { pc[p.id] = p; });
                check("Veranda on a screen without her playlist", c.TV.data.sources().filter(function (x) { return c.TV.data.forProfile(x, pc.main); }).map(function (x) { return x.name; }).join(","), "Jasmine's,Other");
                c.TV.data.setProfileSrcs("main", ["cccccc3"]);
                b.TV.data.removeSource("bbbbbb2");
                return sync(c).then(function () { return sync(b); }).then(function () { return sync(a); });
            }).then(function () {
                var pa = {}; (a.get("profiles") || []).forEach(function (p) { pa[p.id] = p; });
                var srcA = a.TV.data.sources();
                check("screen A after a choice on C and a delete on B", { veranda: srcA.filter(function (x) { return a.TV.data.forProfile(x, pa.main); }).map(function (x) { return x.name; }).join(","), jasmine: srcA.filter(function (x) { return a.TV.data.forProfile(x, pa.p2); }).map(function (x) { return x.name; }).join(",") },
                    { veranda: "Veranda's", jasmine: "Jasmine's" });
            });
        });
    }],
    /* (2.5.4, a mail of 23/12) Sync Playlists and Accounts on: a playlist deleted came back at the next sync, on that
       screen too: its removal was noted under this screen's number, and nothing said any more which playlist that was */
    ["a playlist deleted with Sync Playlists and Accounts on stays deleted (one screen)", function () {
        var srv = Server(), a = Screen("A", srv, signedIn("A"));
        a.TV.setPref("syncSources", true);
        a.TV.save("sources", twoLists("aaaaaa"));
        return sync(a).then(function () { a.TV.data.removeSource("aaaaaa1"); return sync(a); }).then(function () {
            check("deleted, after one sync", listNames(a), "Two");
            a = Screen("A", srv, a.store);                       // the app started again
            return sync(a);
        }).then(function () {
            check("deleted, after a restart", listNames(a), "Two");
            a.TV.data.addSource({ type: "m3u", name: "One again", url: "http://one.example/1.m3u" });
            return sync(a).then(function () { return sync(a); });
        }).then(function () { check("added again by hand", listNames(a), "One again,Two"); });
    }],
    ["a playlist deleted with Sync Playlists and Accounts on goes from the other screen, and only that one", function () {
        var srv = Server(), a = Screen("A", srv, signedIn("A")), b = Screen("B", srv, signedIn("B")), c = Screen("C", srv, signedIn("C"));
        a.TV.setPref("syncSources", true); b.TV.setPref("syncSources", true);
        a.TV.save("sources", twoLists("aaaaaa"));
        c.TV.save("sources", twoLists("cccccc"));                // C keeps its playlists to itself
        return sync(a).then(function () { return sync(b); }).then(function () { return sync(c); }).then(function () {
            check("B took both", listNames(b), "One,Two");
            a.TV.data.removeSource("aaaaaa1");
            return sync(b);                                      // B was open: it syncs first, and again after
        }).then(function () { return sync(a); }).then(function () { return sync(b); }).then(function () { return sync(c); }).then(function () { return sync(a); }).then(function () {
            check("A, B and C after a delete on A", { a: listNames(a), b: listNames(b), c: listNames(c) }, { a: "Two", b: "Two", c: "One,Two" });
            b.TV.data.addSource({ type: "m3u", name: "Three", url: "http://three.example/3.m3u" });
            return sync(b);
        }).then(function () { return sync(a); }).then(function () {
            check("one added on B since", { a: listNames(a), b: listNames(b) }, { a: "Three,Two", b: "Three,Two" });
            b.TV.data.addSource({ type: "m3u", name: "One", url: "http://one.example/1.m3u" });
            return sync(b);
        }).then(function () { return sync(a); }).then(function () { return sync(b); }).then(function () {
            check("the deleted one added again on B", { a: listNames(a), b: listNames(b) }, { a: "One,Three,Two", b: "One,Three,Two" });
            a.TV.data.removeSource(a.TV.data.sources().filter(function (x) { return x.name === "One"; })[0].id);
            a.TV.data.removeSource(a.TV.data.sources().filter(function (x) { return x.name === "Two"; })[0].id);
            return sync(a);
        }).then(function () { return sync(b); }).then(function () { return sync(a); }).then(function () {
            check("two more deleted at once", { a: listNames(a), b: listNames(b) }, { a: "Three", b: "Three" });
        });
    }],
    ["the last playlist deleted with Sync Playlists and Accounts on stays deleted", function () {
        var srv = Server(), a = Screen("A", srv, signedIn("A")), b = Screen("B", srv, signedIn("B"));
        a.TV.setPref("syncSources", true); b.TV.setPref("syncSources", true);
        a.TV.save("sources", twoLists("aaaaaa").slice(0, 1));
        return sync(a).then(function () { return sync(b); }).then(function () { a.TV.data.removeSource("aaaaaa1"); return sync(a); }).then(function () { return sync(b); }).then(function () { return sync(a); }).then(function () {
            check("nothing left", { a: listNames(a), b: listNames(b) }, { a: "", b: "" });
        });
    }],
    ["a playlist whose address changed does not leave the old one behind, and Sync turned on later takes nothing away", function () {
        var srv = Server(), a = Screen("A", srv, signedIn("A")), b = Screen("B", srv, signedIn("B")), c = Screen("C", srv, signedIn("C"));
        a.TV.setPref("syncSources", true); b.TV.setPref("syncSources", true);
        a.TV.save("sources", twoLists("aaaaaa"));
        c.TV.save("sources", twoLists("cccccc"));
        return sync(a).then(function () { return sync(b); }).then(function () { return sync(c); }).then(function () {
            a.TV.data.updateSource("aaaaaa1", { url: "http://new.example/1.m3u", name: "One moved" });
            return sync(a);
        }).then(function () { return sync(b); }).then(function () { return sync(a); }).then(function () {
            check("a new address on A", { a: listNames(a), b: listNames(b) }, { a: "One moved,Two", b: "One moved,Two" });
            a.TV.data.updateSource("aaaaaa2", { name: "Two renamed" });
            return sync(a);
        }).then(function () { return sync(b); }).then(function () {
            check("a new name on A", { a: listNames(a), b: listNames(b) }, { a: "One moved,Two renamed", b: "One moved,Two renamed" });
            a.TV.data.removeSource("aaaaaa2");
            return sync(a);
        }).then(function () { return sync(c); }).then(function () { c.TV.setPref("syncSources", true); return sync(c); }).then(function () { return sync(a); }).then(function () {
            check("Sync turned on on C, which has the deleted one", { a: listNames(a), c: listNames(c) }, { a: "One,One moved,Two", c: "One,One moved,Two" });
        });
    }],
    /* (3.6, Reddit Subject-Werewolf1115) the guides added in Settings > TV Guide > Your Guides follow the same switch */
    ["your guides go with the playlists, only where Sync Playlists and Accounts is on", function () {
        var srv = Server(), a = Screen("A", srv, signedIn("A")), b = Screen("B", srv, signedIn("B")), c = Screen("C", srv, signedIn("C")), again = 0;
        function g(s) { return (s.TV.pref("myGuides") || []).join(","); }
        function all() { return { a: g(a), b: g(b), c: g(c) }; }
        function round() { return [a, b, c, a, b, c].reduce(function (p, s) { return p.then(function () { return sync(s); }); }, Promise.resolve()); }
        a.TV.setPref("syncSources", true); b.TV.setPref("syncSources", true);
        a.TV.setPref("myGuides", ["http://g.example/1.xml"]); c.TV.setPref("myGuides", ["http://g.example/c.xml"]);
        b.TV.epg = { mineAgain: function () { again++; } };
        return round().then(function () {
            check("A's guide comes to B, C keeps its own", all(), { a: "http://g.example/1.xml", b: "http://g.example/1.xml", c: "http://g.example/c.xml" });
            check("B reads it at once, once", { n: again }, { n: 1 });
            b.TV.setPref("myGuides", ["http://g.example/1.xml", "http://g.example/2.xml"]); c.TV.setPref("hiddenCats", { "live:X": 1 });
            return round();
        }).then(function () {
            check("one more on B", all(), { a: "http://g.example/1.xml,http://g.example/2.xml", b: "http://g.example/1.xml,http://g.example/2.xml", c: "http://g.example/c.xml" });
            check("C's other setting still goes", { h: JSON.stringify(a.TV.pref("hiddenCats")) }, { h: '{"live:X":1}' });
            a.TV.setPref("myGuides", ["http://g.example/2.xml"]);
            return round();
        }).then(function () {
            check("taken out on A: gone from B", all(), { a: "http://g.example/2.xml", b: "http://g.example/2.xml", c: "http://g.example/c.xml" });
            c.TV.setPref("myGuides", ["http://g.example/c.xml", "http://g.example/2.xml"]); c.TV.setPref("myGuides", ["http://g.example/c.xml"]);
            return round();
        }).then(function () {
            check("taken out on C, where it is off: the others keep theirs", all(), { a: "http://g.example/2.xml", b: "http://g.example/2.xml", c: "http://g.example/c.xml" });
            c.TV.setPref("syncSources", true);
            return round();
        }).then(function () {
            var s = all(), k = function (x) { return x.split(",").sort().join(","); };
            check("turned on on C: both on each", { a: k(s.a), b: k(s.b), c: k(s.c) }, { a: "http://g.example/2.xml,http://g.example/c.xml", b: "http://g.example/2.xml,http://g.example/c.xml", c: "http://g.example/2.xml,http://g.example/c.xml" });
            b.TV.setPref("syncSources", false); b.TV.setPref("myGuides", []);
            return round();
        }).then(function () {
            check("turned off on B, then emptied there: A and C keep theirs", { a: a.TV.pref("myGuides").length, b: b.TV.pref("myGuides").length, c: c.TV.pref("myGuides").length }, { a: 2, b: 0, c: 2 });
            a.TV.setPref("myGuides", []);
            return round();
        }).then(function () {
            check("the last ones taken out on A: gone from C", { a: g(a), c: g(c) }, { a: "", c: "" });
        });
    }],
    ["a guide taken out on one screen stays out when another one turns the switch on", function () {
        var srv = Server(), a = Screen("A", srv, signedIn("A")), b = Screen("B", srv, signedIn("B")), c = Screen("C", srv, signedIn("C"));
        a.TV.setPref("syncSources", true); c.TV.setPref("syncSources", true);
        a.TV.setPref("myGuides", ["http://g.example/1.xml", "http://g.example/2.xml"]);
        return sync(a).then(function () { return sync(c); }).then(function () { return sync(b); }).then(function () { a.TV.setPref("myGuides", ["http://g.example/2.xml"]); return sync(a); })
            .then(function () { b.TV.setPref("syncSources", true); return sync(b); }).then(function () { return sync(c); }).then(function () { return sync(a); }).then(function () {
                check("A, B and C", { a: a.TV.pref("myGuides").join(), b: b.TV.pref("myGuides").join(), c: c.TV.pref("myGuides").join() }, { a: "http://g.example/2.xml", b: "http://g.example/2.xml", c: "http://g.example/2.xml" });
            });
    }],
    ["signed out, then in again: a playlist deleted elsewhere meanwhile does not come back", function () {
        var srv = Server(), a = Screen("A", srv, signedIn("A")), b = Screen("B", srv, signedIn("B"));
        a.TV.setPref("syncSources", true); b.TV.setPref("syncSources", true);
        a.TV.save("sources", twoLists("aaaaaa"));
        return sync(a).then(function () { return sync(b); }).then(function () {
            b.store.delete("apltv.syncBase"); b.store.set("apltv.syncTimes", JSON.stringify({ sources: Date.now() - 60000 }));
            a.TV.data.removeSource("aaaaaa1");
            return sync(a);
        }).then(function () { b = signIn(b); return sync(b); }).then(function () { return sync(a); }).then(function () {
            check("B signed in again", { a: listNames(a), b: listNames(b) }, { a: "Two", b: "Two" });
        });
    }],
    /* (2.4) real playlists: numbers of 6 characters and more, made at random on each screen (the same playlist has
       another number on the other screen), so what is synced names them by their marks (js/account.js marks) and the
       tombstones must too: a removal on one screen has to stay removed on both */
    ["real playlists: a favorite, a hidden channel, a renamed channel, My List, Continue Watching and a group, removed on A", function () {
        return real().then(function (w) {
            var T2 = w.a.TV, A = "aaaaaa1";
            T2.data.toggleFav(A + "|11");                                      // a favorite out
            T2.data.toggleMyList(A + "|m1");                                   // out of My List
            T2.data.forget({ id: A + "|m1" }, true);                           // out of Continue Watching
            T2.data.unhideChan(A + "|40");                                     // a hidden channel shown again
            T2.data.toggleChanGroup("g1", A + "|21");                          // a channel out of a group
            T2.data.renameChanGroup("g1", "Football");
            T2.data.deleteChanGroup("g2");                                     // a group deleted
            // (last: these two build the catalog, empty here, where My List and the favorites look for their titles then)
            T2.data.renameChannel([A + "|10"], "");                            // a channel's own name taken away
            T2.data.setCatOff({ kind: "live", raw: "Radio", name: "Radio", grp: "" }, false);     // a category shown again
            return sync(w.a).then(function () { return sync(w.b); }).then(function () { return sync(w.a); }).then(function () { return sync(w.b); }).then(function () {
                var want = { favs: '["X|10","X|12","Y|5"]', hiddenChans: '["X|41"]', chanNames: '{"X|12":"Three"}', hiddenCats: '{"live:Adults":1,"movies:Horror":1}',
                    mylist: '["X|m2","Y|s3"]', resume: "X|m2,Y|9", groups: '[{"id":"g1","name":"Football","ids":["X|20"]}]', setupDone: 1 };
                check("real playlists, removed on A: screen A", realState(w.a, "aaaaaa1", "aaaaaa2"), want);
                check("real playlists, removed on A: screen B", realState(w.b, "bbbbbb1", "bbbbbb2"), want);
            });
        });
    }],
    ["real playlists: the same removals made on B reach A", function () {
        return real().then(function (w) {
            var T2 = w.b.TV, B = "bbbbbb1";
            T2.data.toggleFav(B + "|11");
            T2.data.toggleMyList(B + "|m1");
            T2.data.forget({ id: B + "|m1" }, true);
            T2.data.unhideChan(B + "|40");
            T2.data.deleteChanGroup("g2");
            T2.data.renameChannel([B + "|10"], "");
            return sync(w.b).then(function () { return sync(w.a); }).then(function () { return sync(w.b); }).then(function () { return sync(w.a); }).then(function () {
                var want = { favs: '["X|10","X|12","Y|5"]', hiddenChans: '["X|41"]', chanNames: '{"X|12":"Three"}', mylist: '["X|m2","Y|s3"]', resume: "X|m2,Y|9",
                    groups: '[{"id":"g1","name":"Sport","ids":["X|20","X|21"]}]' };
                check("real playlists, removed on B: screen A", realState(w.a, "aaaaaa1", "aaaaaa2"), want);
                check("real playlists, removed on B: screen B", realState(w.b, "bbbbbb1", "bbbbbb2"), want);
            });
        });
    }],
    ["real playlists: removals on both screens at once, and something added on each", function () {
        return real().then(function (w) {
            w.a.TV.data.toggleFav("aaaaaa1|11"); w.a.TV.data.toggleFav("aaaaaa2|7");
            w.b.TV.data.toggleFav("bbbbbb1|12"); w.b.TV.data.toggleMyList("bbbbbb2|s3");
            return sync(w.a).then(function () { return sync(w.b); }).then(function () { return sync(w.a); }).then(function () {
                var want = { favs: '["X|10","Y|5","Y|7"]', mylist: '["X|m1","X|m2"]' };
                check("removals on both: screen A", realState(w.a, "aaaaaa1", "aaaaaa2"), want);
                check("removals on both: screen B", realState(w.b, "bbbbbb1", "bbbbbb2"), want);
            });
        });
    }],
    ["real playlists: a removal noted by a 2.4 test version (its tombstones kept under the marks, or the other screen's numbers on the account)", function () {
        return real().then(function (w) {
            w.a.TV.data.toggleFav("aaaaaa1|11");
            // the tombstone as such a version could keep it: under the mark (written here as it was kept, the screen restarted)
            var mk = w.a.TV.account.markOf(srcOf(w.a, "aaaaaa1")), g = { favs: {} };
            g.favs[JSON.stringify(mk + "|11")] = Date.now();
            w.a.store.set("apltv.syncGone", JSON.stringify(g));
            var a2 = Screen("A", w.srv, w.a.store);
            return sync(a2).then(function () { return sync(w.b); }).then(function () {
                /* and B takes one out, sent as such a version sent it: under B's own numbers on the account's copy (and
                   B's own note of it gone, its storage cleared): B reads it there and sends it again by the mark, for A */
                w.b.TV.data.toggleFav("bbbbbb1|12");
                var mb = w.b.TV.account.markOf(srcOf(w.b, "bbbbbb1"));
                return sync(w.b).then(function () { return rewrite(w.srv, function (o) { o.gone = JSON.parse(JSON.stringify(o.gone).split(mb).join("bbbbbb1")); }); })
                    .then(function () { w.b.store.delete("apltv.syncGone"); w.b = Screen("B", w.srv, w.b.store); return sync(w.b); })
                    .then(function () { return sync(a2); }).then(function () { return sync(w.b); });
            }).then(function () {
                var want = { favs: '["X|10","Y|5"]', mylist: '["X|m1","X|m2","Y|s3"]' };
                check("tombstones of a 2.4 test version: screen A", realState(a2, "aaaaaa1", "aaaaaa2"), want);
                check("tombstones of a 2.4 test version: screen B", realState(w.b, "bbbbbb1", "bbbbbb2"), want);
                var kept = JSON.stringify(JSON.parse(a2.store.get("apltv.syncGone") || "{}").favs || {});
                check("the tombstones kept on A name its own playlist", { local: kept.indexOf("aaaaaa1|11") >= 0, marks: kept.indexOf(mk) >= 0 }, { local: true, marks: false });
            });
        });
    }],
    ["the phone editor's categories when one playlist was not loaded (catOrder)", function () {
        var srv = Server(), a = Screen("A", srv);
        arrange(a);
        a.TV.data.applyPhoneEdit({ kinds: { live: [{ key: "live:Sports", off: false }, { key: "live:News", off: false }] } });
        check("phone editor without the Kids playlist", { catOrder: JSON.stringify((a.get("prefs").catOrder || {}).live) }, { catOrder: '["live:Sports","live:News","live:Kids"]' });
        return Promise.resolve();
    }],
    /* (2.4.2) the live stream format is each screen's own (an iPhone plays HLS itself, a Samsung TV may want MPEG-TS): never
       taken from another screen, the rest of the settings still synced, and no screen sending it again and again */
    ["the live stream format stays each screen's own (2.4.2)", function () {
        function lf(scr) { var p = scr.get("prefs") || {}; return { f: p.liveFormat, mine: p.liveFormatMine }; }
        return two().then(function (w) {
            w.a.TV.setPref("liveFormat", "ts"); w.a.TV.setPref("liveFormatMine", 1);
            w.b.TV.setPref("liveFormat", "m3u8"); w.b.TV.setPref("liveFormatMine", 1);
            var hc = Object.assign({}, w.b.TV.pref("hiddenCats")); hc["live:Music"] = 1; w.b.TV.setPref("hiddenCats", hc);
            return sync(w.a).then(function () { return sync(w.b); }).then(function () { return sync(w.a); }).then(function () {
                var v0 = w.srv.version;
                return sync(w.b).then(function () { return sync(w.a); }).then(function () { return sync(w.b); }).then(function () {
                    check("live format: screen A keeps its own", lf(w.a), { f: "ts", mine: 1 });
                    check("live format: screen B keeps its own", lf(w.b), { f: "m3u8", mine: 1 });
                    check("live format: B's other setting reached A", { hiddenCats: JSON.stringify(w.a.TV.pref("hiddenCats")) }, { hiddenCats: '{"live:Adults":1,"live:Radio":1,"live:Music":1}' });
                    check("live format: not sent again at each sync", { sent: w.srv.version - v0 }, { sent: 0 });
                    var c = signIn(Screen("C", w.srv));
                    return sync(c).then(function () { check("live format: a new screen starts with its own default", lf(c), { f: undefined, mine: undefined }); });
                });
            });
        });
    }],
    /* (2.4.2, #154) Trailer Previews is each screen's own (what it can carry: on for the computer, off for a 2 GB TV); its
       delay and its sound follow you, as the other Playback settings */
    ["trailer previews stay each screen's own, their delay and sound follow you (2.4.2)", function () {
        function pv(scr) { var p = scr.get("prefs") || {}; return { on: p.trailerPreviews, delay: p.previewDelay, sound: p.previewSound }; }
        return two().then(function (w) {
            w.a.TV.setPref("trailerPreviews", true); w.a.TV.setPref("previewDelay", 5); w.a.TV.setPref("previewSound", "on");
            return sync(w.a).then(function () { return sync(w.b); }).then(function () { return sync(w.a); }).then(function () {
                var v0 = w.srv.version;
                return sync(w.b).then(function () { return sync(w.a); }).then(function () {
                    check("trailer previews: screen A keeps its own", pv(w.a), { on: true, delay: 5, sound: "on" });
                    check("trailer previews: screen B gets the delay and sound, not On", pv(w.b), { on: undefined, delay: 5, sound: "on" });
                    check("trailer previews: not sent again at each sync", { sent: w.srv.version - v0 }, { sent: 0 });
                });
            });
        });
    }]
];

if (OLD) scenarios.push(
    ["mixed versions: an older screen takes a favorite out", function () {
        var srv = Server(), a = Screen("A", srv, signedIn("A")), b = Screen("B", srv, signedIn("B"), null, OLD);
        arrange(a);
        return sync(a).then(function () { return sync(b); }).then(function () {
            b.TV.save("favs", ["s1:10", "s1:11", "s1:12"]);
            return sync(b).then(function () { return sync(a); });
        }).then(function () { check("an older screen took one out: screen A", { favs: JSON.stringify(a.get("favs")) }, { favs: '["s1:10","s1:11","s1:12"]' }); });
    }],
    ["mixed versions: an older screen that lost its favorites and settings", function () {
        var srv = Server(), a = Screen("A", srv, signedIn("A")), b = Screen("B", srv, signedIn("B"), null, OLD);
        arrange(a);
        return sync(a).then(function () { return sync(b); }).then(function () {
            b.store.delete("apltv.favs"); b.store.delete("apltv.prefs");
            var b2 = Screen("B", srv, b.store, null, OLD);
            return sync(b2).then(function () { return sync(a); });
        }).then(function () { check("an older screen lost it all: screen A", state(a), GOOD); });
    }],
    ["mixed versions: the newer screen's changes reach the older one", function () {
        var srv = Server(), a = Screen("A", srv, signedIn("A")), b = Screen("B", srv, signedIn("B"), null, OLD);
        arrange(a);
        return sync(a).then(function () { return sync(b); }).then(function () {
            a.TV.save("favs", ["s1:11", "s1:10", "s1:12"]);
            return sync(a).then(function () { return sync(b); });
        }).then(function () { check("the newer screen's changes: the older screen", { favs: JSON.stringify(b.get("favs")) }, { favs: '["s1:11","s1:10","s1:12"]' }); });
    }],
    // (2.4.2) the live format made each screen's own: a screen updated keeps the one it had, an older one keeps its own too
    ["mixed versions: the live stream format when one screen updates to 2.5", function () {
        function lf(scr) { var p = scr.get("prefs") || {}; return { f: p.liveFormat, mine: p.liveFormatMine }; }
        var srv = Server(), a = Screen("A", srv, signedIn("A"), null, OLD), b = Screen("B", srv, signedIn("B"), null, OLD), b2;
        arrange(a); a.TV.setPref("liveFormat", "m3u8"); a.TV.setPref("liveFormatMine", 1);
        return sync(a).then(function () { return sync(b); }).then(function () {
            b2 = Screen("B", srv, b.store);                               // B updated, its storage as it was
            var hc = Object.assign({}, b2.TV.pref("hiddenCats")); hc["live:Music"] = 1; b2.TV.setPref("hiddenCats", hc);
            return sync(b2).then(function () { return sync(a); }).then(function () { return sync(b2); });
        }).then(function () {
            check("updated screen B keeps the format it had", lf(b2), { f: "m3u8", mine: 1 });
            check("older screen A keeps its own format", lf(a), { f: "m3u8", mine: 1 });
            check("older screen A gets B's other setting", { hiddenCats: JSON.stringify(a.TV.pref("hiddenCats")) }, { hiddenCats: '{"live:Adults":1,"live:Radio":1,"live:Music":1}' });
            a.TV.setPref("liveFormat", "ts");                              // changed on the older screen: B keeps its own
            return sync(a).then(function () { return sync(b2); }).then(function () { return sync(a); });
        }).then(function () {
            check("a change on the older screen: B keeps its own", lf(b2), { f: "m3u8", mine: 1 });
            check("a change on the older screen: A keeps it", lf(a), { f: "ts", mine: 1 });
        });
     }],
    // (3.6) an older screen next to two new ones: it neither gets their guides nor takes them away
    ["mixed versions: the guides of the new screens beside an older one", function () {
        var srv = Server(), a = Screen("A", srv, signedIn("A")), b = Screen("B", srv, signedIn("B")), o = Screen("O", srv, signedIn("O"), null, OLD);
        [a, b, o].forEach(function (s) { s.TV.setPref("syncSources", true); });
        function g(s) { return (s.TV.pref("myGuides") || []).join(","); }
        function round() { return [a, o, b, o, a, b].reduce(function (p, s) { return p.then(function () { return sync(s); }); }, Promise.resolve()); }
        a.TV.setPref("myGuides", ["http://g.example/1.xml"]); o.TV.setPref("myGuides", ["http://g.example/o.xml"]);
        return round().then(function () {
            check("each has its own", { a: g(a), b: g(b), o: g(o) }, { a: "http://g.example/1.xml", b: "http://g.example/1.xml", o: "http://g.example/o.xml" });
            o.TV.setPref("subSize", "l"); b.TV.setPref("myGuides", ["http://g.example/1.xml", "http://g.example/2.xml"]);
            return round();
        }).then(function () {
            check("a change on both", { a: g(a), b: g(b), o: g(o), s: a.TV.pref("subSize") }, { a: "http://g.example/1.xml,http://g.example/2.xml", b: "http://g.example/1.xml,http://g.example/2.xml", o: "http://g.example/o.xml", s: "l" });
            var n = srv.log.filter(function (x) { return x.indexOf("PUT /v1/sync") === 0; }).length;
            return round().then(function () { check("nothing new: nothing sent", { n: srv.log.filter(function (x) { return x.indexOf("PUT /v1/sync") === 0; }).length - n }, { n: 0 }); });
        });
    }],
    // (2.4.7) the older copy of a screen's own setting, still on the account: seen in reports as a sync that changed the settings every time
    ["mixed versions: an own setting left on the account is not a change at each sync", function () {
        var srv = Server(), a = Screen("A", srv, signedIn("A"), null, OLD), b = Screen("B", srv, signedIn("B"), null, OLD), b2, n = 0, puts;
        function count() { return srv.log.filter(function (x) { return x.indexOf("PUT /v1/sync") === 0; }).length; }
        arrange(a); a.TV.setPref("liveFormat", "m3u8"); a.TV.setPref("liveFormatMine", 1);
        return sync(a).then(function () { return sync(b); }).then(function () {
            b2 = Screen("B", srv, b.store);
            return sync(b2);
        }).then(function () { b2.TV.onPrefsSynced = function () { n++; }; puts = count(); return sync(b2); }).then(function () { return sync(b2); }).then(function () { return sync(b2); }).then(function () {
            check("three syncs with nothing new", { changed: n, sent: count() - puts }, { changed: 0, sent: 0 });
            return sync(a);
        }).then(function () { check("the older screen still has its format", { f: (a.get("prefs") || {}).liveFormat }, { f: "m3u8" }); });
    }]
);

(function run(i) {
    if (i >= scenarios.length) {
        console.log("APL TV sync check (" + APP + ")\n");
        console.log(results.join("\n"));
        console.log("\n" + (failed ? failed + " check(s) lost data" : "nothing lost"));
        process.exitCode = failed ? 1 : 0;
        return;
    }
    Promise.resolve().then(scenarios[i][1]).catch(function (e) { results.push("ERROR " + scenarios[i][0] + ": " + (e && e.stack || e)); failed++; }).then(function () { run(i + 1); });
})(0);

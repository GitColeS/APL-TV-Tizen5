/* debrid-check.js (3.0): the debrid services (app/js/debrid.js), the app's real code run in Node with a pretend screen and
   pretend services around it (the shapes of their documented answers; no real one is ever called):
     node tools/debrid-check.js
   The old single key becoming a source, which service plays a torrent and who takes over, the names of the files, the
   samples left out, Real-Debrid's links in any order, the subscription's days, My Cloud (a big account too), the magnet
   links, and the store packages where nothing of it shows. fake() is also what the browser's pictures are made with. */
"use strict";
var vm = require("vm"), fs = require("fs"), path = require("path");
var APP = path.join(__dirname, "..", "app");
var FILES = ["js/i18n.js", "js/core.js", "js/smart.js", "js/titles.js", "js/stremio.js", "js/debrid.js", "js/data.js", "js/account.js", "js/library.js"];
var DAY = 86400000, HOUR = 3600000;

/* ---------- the four services, pretended ----------
   conf: { realdebrid: { key, days (left), down, cached: [hash], torrents: [{ id, name, hash, added, files: [[path, size]], shuffle }] }, … }
   answer(method, url, headers, body) -> { status, json } ; log: what was asked ("RD POST /torrents/addMagnet") */
function fake(conf) {
    var S = { log: [], conf: conf, made: 0, deleted: [] };
    function iso(ms) { return new Date(ms).toISOString(); }
    function params(url, body) {
        var o = {}, q = String(url).split("?")[1] || "", all = q + (typeof body === "string" && body.charAt(0) !== "{" ? "&" + body : "");
        all.split("&").forEach(function (p) { if (!p) return; var i = p.indexOf("="), k = decodeURIComponent(p.slice(0, i)), v = decodeURIComponent(p.slice(i + 1)); if (/\[\]$/.test(k)) (o[k] = o[k] || []).push(v); else o[k] = v; });
        if (body && typeof body.forEach === "function" && typeof body !== "string") body.forEach(function (v, k) { o[k] = v; });
        if (typeof body === "string" && body.charAt(0) === "{") Object.assign(o, JSON.parse(body));
        return o;
    }
    function hashIn(m) { return (/btih:([0-9a-f]{40})/i.exec(m || "") || [])[1]; }
    function state(c) { c.torrents = c.torrents || []; c.cached = c.cached || []; return c; }
    function add(c, magnet) {
        var h = hashIn(magnet), had = c.torrents.filter(function (t) { return t.hash === h; })[0], ok = c.cached.indexOf(h) >= 0, t;
        if (had && c.keepsOne) return had;
        t = { id: "NEW" + (++S.made), name: (c.names || {})[h] || "Some.Movie.2020.1080p", hash: h, added: Date.now(), mine: true, busy: !ok, progress: ok ? 100 : 37, files: (c.content || {})[h] || [["Some.Movie.2020.1080p/Some.Movie.2020.1080p.mkv", 5e9]] };
        c.torrents.push(t);
        return t;
    }
    var RD = function (c, m, p, q) {
        if (p === "/user") return { premium: Math.max(0, c.days * 86400), expiration: iso(Date.now() + c.days * DAY), username: "someone" };
        if (p === "/torrents") { var n = +q.limit || 100, at = ((+q.page || 1) - 1) * n; return c.torrents.slice(at, at + n).map(function (t) { return { id: t.id, filename: t.files.length === 1 ? t.files[0][0].split("/").pop() : t.name, hash: t.hash, bytes: 1e9, progress: 100, status: t.busy ? "downloading" : "downloaded", added: iso(t.added), links: t.busy ? [] : t.files.map(function (f, i) { return "https://real-debrid.com/d/" + t.id + "-" + i; }) }; }); }
        if (p === "/torrents/addMagnet") { var a = add(c, q.magnet); a.sel = false; return { id: a.id, uri: "" }; }
        var k = /^\/torrents\/(info|selectFiles|delete)\/(.+)$/.exec(p), t = k && c.torrents.filter(function (x) { return x.id === k[2]; })[0];
        if (k && !t) return [404, { error: "unknown_ressource", error_code: 7 }];
        if (k && k[1] === "delete") { S.deleted.push(t.id); c.torrents.splice(c.torrents.indexOf(t), 1); return [204, null]; }
        if (k && k[1] === "selectFiles") { t.sel = q.files; return [204, null]; }
        if (k) {
            if (t.mine && t.sel === false) return { id: t.id, filename: t.name, added: iso(t.added), status: "waiting_files_selection", files: t.files.map(function (f, i) { return { id: i + 1, path: "/" + f[0], bytes: f[1], selected: 0 }; }), links: [] };
            if (t.busy) return { id: t.id, filename: t.name, added: iso(t.added), status: "downloading", progress: t.progress, files: [], links: [] };
            var on = String(t.sel || "all") === "all" ? null : String(t.sel).split(","), files = t.files.map(function (f, i) { return { id: i + 1, path: "/" + f[0], bytes: f[1], selected: !on || on.indexOf(String(i + 1)) >= 0 ? 1 : 0 }; });
            var L = files.filter(function (f) { return f.selected; }).map(function (f) { return "https://real-debrid.com/d/" + t.id + "-" + (f.id - 1); });
            return { id: t.id, filename: t.name, status: "downloaded", progress: 100, files: files, links: t.shuffle ? t.shuffle.map(function (i) { return L[i]; }) : L };
        }
        if (p === "/unrestrict/link") { var u = /\/d\/(.+)-(\d+)$/.exec(q.link), y = c.torrents.filter(function (x) { return x.id === u[1]; })[0], nm = y.files[+u[2]][0].split("/").pop(); return { filename: nm, download: "https://cdn.real-debrid.test/" + u[1] + "/" + encodeURIComponent(nm) }; }
        return [404, { error: "unknown_method", error_code: 3 }];
    };
    var AD = function (c, m, p, q) {
        function ok(d) { return { status: "success", data: d }; }
        function st(t) { return { id: t.id, filename: t.name, size: 1000, hash: t.hash, status: t.busy ? "Downloading" : "Ready", statusCode: t.busy ? 1 : 4, downloaded: t.busy ? 370 : 1000, uploadDate: Math.round(t.added / 1000) }; }
        if (p === "/v4/user") return ok({ user: { username: "someone", isPremium: c.days > 0, premiumUntil: Math.round((Date.now() + c.days * DAY) / 1000) } });
        if (p === "/v4.1/pin/get") return ok({ pin: "KJM4", check: "chk", expires_in: 600, user_url: "https://alldebrid.com/pin/?pin=KJM4", base_url: "https://alldebrid.com/pin/" });
        if (p === "/v4/pin/check") return ok(S.allowed ? { activated: true, expires_in: 500, apikey: c.key } : { activated: false, expires_in: 500 });
        if (p === "/v4.1/magnet/status") return ok({ magnets: q.id ? c.torrents.filter(function (t) { return t.id === q.id; }).map(st)[0] : c.torrents.map(st) });
        if (p === "/v4/magnet/upload") return ok({ magnets: q["magnets[]"].map(function (g) { var t = add(c, g); return { magnet: g, id: t.id, name: t.name, ready: !t.busy }; }) });
        if (p === "/v4/magnet/delete") { S.deleted.push(q.id); c.torrents = c.torrents.filter(function (t) { return t.id !== q.id; }); return ok({ message: "ok" }); }
        if (p === "/v4/magnet/files") return ok({ magnets: (q["id[]"] || []).map(function (id) { var t = c.torrents.filter(function (x) { return x.id === id; })[0]; return !t ? { id: id, error: { code: "MAGNET_INVALID_ID", message: "bad id" } } : { id: id, files: tree(t) }; }) });
        if (p === "/v4/link/unlock") return ok({ link: "https://cdn.alldebrid.test/" + q.link.split("/f/")[1], filename: decodeURIComponent(q.link.split("/").pop()) });
        return [404, { status: "error", error: { code: "404", message: "no" } }];
        function tree(t) {
            var root = [];
            t.files.forEach(function (f, i) { var at = root, ps = f[0].split("/"), n = ps.pop(); ps.forEach(function (d) { var x = at.filter(function (e) { return e.n === d && e.e; })[0]; if (!x) { x = { n: d, e: [] }; at.push(x); } at = x.e; }); at.push({ n: n, s: f[1], l: "https://alldebrid.com/f/" + t.id + "-" + i + "/" + encodeURIComponent(n) }); });
            return root;
        }
    };
    var PM = function (c, m, p, q) {
        if (p === "/account/info") return { status: "success", customer_id: 1, premium_until: c.days > 0 ? Math.round((Date.now() + c.days * DAY) / 1000) : false, limit_used: 0.1 };
        if (p === "/cache/check") return { status: "success", response: (q["items[]"] || []).map(function (h) { return c.cached.indexOf(h) >= 0; }) };
        if (p === "/transfer/directdl") { var h = hashIn(q.src); return c.cached.indexOf(h) < 0 ? { status: "error", message: "Not cached" } : { status: "success", content: ((c.content || {})[h] || [["Some.Movie.2020.1080p/Some.Movie.2020.1080p.mkv", 5e9]]).map(function (f) { return { path: f[0], size: f[1], link: "https://cdn.premiumize.test/" + encodeURIComponent(f[0].split("/").pop()) }; }) }; }
        if (p === "/transfer/create") { var t = add(c, q.src); return { status: "success", id: t.id, name: t.name }; }
        if (p === "/transfer/list") return { status: "success", transfers: c.torrents.filter(function (x) { return x.mine; }).map(function (x) { return { id: x.id, name: x.name, status: x.busy ? "running" : "finished", progress: x.busy ? 0.37 : 1 }; }) };
        if (p === "/item/listall") { var out = []; c.torrents.forEach(function (x) { if (!x.busy) x.files.forEach(function (f, i) { out.push({ id: x.id + "." + i, name: f[0].split("/").pop(), path: f[0], size: f[1], created_at: Math.round(x.added / 1000), mime_type: "video/x-matroska" }); }); }); return { status: "success", files: out }; }
        if (p === "/item/details") return { status: "success", id: q.id, link: "https://cdn.premiumize.test/" + q.id };
        return { status: "error", message: "unknown" };
    };
    var TB = function (c, m, p, q) {
        function ok(d) { return { success: true, error: null, detail: "ok", data: d }; }
        function row(t) { return { id: t.id, name: t.name, hash: t.hash, created_at: iso(t.added), progress: t.busy ? 0.37 : 1, download_finished: !t.busy, download_present: !t.busy, files: t.busy ? [] : t.files.map(function (f, i) { return { id: i, name: f[0], short_name: f[0].split("/").pop(), size: f[1], mimetype: "video/x-matroska" }; }) }; }
        if (p === "/user/me") return ok({ email: "x", plan: 2, premium_expires_at: iso(Date.now() + c.days * DAY) });
        if (p === "/user/auth/device/start") return ok({ device_code: "dev", code: "482913", verification_url: "https://torbox.app/link?code=482913", friendly_verification_url: "https://tor.box/link", interval: 5 });
        if (p === "/user/auth/device/token") return S.allowed ? ok({ access_token: c.key }) : [400, { success: false, error: "NOT_AUTHORIZED", detail: "Not yet", data: null }];
        if (p === "/torrents/checkcached") return ok(q.hash.split(",").filter(function (h) { return c.cached.indexOf(h) >= 0; }).map(function (h) { return { name: "x", size: 1, hash: h }; }));
        if (p === "/torrents/createtorrent") { var t = add(c, q.magnet); return ok({ torrent_id: t.id, hash: t.hash }); }
        if (p === "/torrents/mylist") return ok(q.id ? c.torrents.filter(function (x) { return String(x.id) === q.id; }).map(row)[0] || null : c.torrents.map(row));
        if (p === "/torrents/requestdl") return ok("https://cdn.torbox.test/" + q.torrent_id + "/" + q.file_id);
        return [404, { success: false, error: "ENDPOINT_NOT_FOUND", detail: "no" }];
    };
    var AT = [["RD", "realdebrid", "https://api.real-debrid.com/rest/1.0", RD], ["AD", "alldebrid", "https://api.alldebrid.com", AD], ["PM", "premiumize", "https://www.premiumize.me/api", PM], ["TB", "torbox", "https://api.torbox.app/v1/api", TB]];
    S.answer = function (method, url, headers, body) {
        var x = AT.filter(function (a) { return url.indexOf(a[2]) === 0; })[0], q = params(url, body), p, c, r;
        if (!x) return null;
        p = url.slice(x[2].length).split("?")[0]; c = state(conf[x[1]] || {});
        S.log.push(x[0] + " " + method + " " + p);
        if (c.down) return { status: 503, json: { error: "down" } };
        var key = x[0] === "PM" ? q.apikey || String((headers || {}).Authorization || (headers || {}).authorization || "").replace("Bearer ", "") : String((headers || {}).Authorization || (headers || {}).authorization || "").replace("Bearer ", "");
        if (!/\/pin\/|\/device\//.test(p) && key !== c.key) return x[0] === "AD" ? { status: 401, json: { status: "error", error: { code: "AUTH_BAD_APIKEY", message: "The auth apikey is invalid" } } } : x[0] === "PM" ? { status: 200, json: { status: "error", message: "Not logged in." } } : x[0] === "TB" ? { status: 403, json: { success: false, error: "BAD_TOKEN", detail: "bad" } } : { status: 401, json: { error: "bad_token", error_code: 8 } };
        r = x[3](c, method, p, q);
        return Array.isArray(r) && typeof r[0] === "number" && r.length === 2 && !(p === "/torrents") ? { status: r[0], json: r[1] } : { status: 200, json: r };
    };
    return S;
}
module.exports = { fake: fake };
if (require.main !== module) return;

/* ---------- a pretend screen ---------- */
function permissive(name) {
    return new Proxy(function () {}, { get: function (t, k) { if (k === Symbol.toPrimitive) return function () { return 0; }; if (k === "then") return undefined; if (k === "length") return 0; return permissive(name + "." + String(k)); }, apply: function () { return permissive(name); }, construct: function () { return permissive(name); }, set: function () { return true; } });
}
function Screen(o) {
    o = o || {};
    var store = new Map(), db = {}, logs = [], timers = [];
    Object.keys(o.saved || {}).forEach(function (k) { store.set("apltv." + k, JSON.stringify(o.saved[k])); });
    var ls = { get length() { return store.size; }, key: function (i) { return Array.from(store.keys())[i] || null; }, getItem: function (k) { return store.has(k) ? store.get(k) : null; }, setItem: function (k, v) { store.set(k, String(v)); }, removeItem: function (k) { store.delete(k); }, clear: function () { store.clear(); } };
    // the app's waits, a hundred times shorter; the ones of minutes never come
    var later = function (fn, ms) { if (ms > 15000) { timers.push(fn); return 0; } return setTimeout(fn, (ms || 0) / 100); };
    var sb = { localStorage: ls, navigator: { userAgent: "node", language: "en-US" }, console: { log: function () {}, error: function () {}, warn: function () {} }, crypto: globalThis.crypto, TextEncoder: TextEncoder, TextDecoder: TextDecoder, atob: atob, btoa: btoa, FormData: FormData,
        setTimeout: later, clearTimeout: function (t) { if (t) clearTimeout(t); }, setInterval: function () { return 0; }, clearInterval: function () {}, fetch: function () { return Promise.reject(new Error("no network")); }, location: { href: "http://screen/", search: "", hash: "", reload: function () {} },
        addEventListener: function () {}, removeEventListener: function () {}, matchMedia: function () { return { matches: false, addListener: function () {} }; }, screen: { width: 1920, height: 1080 }, innerWidth: 1920, innerHeight: 1080, performance: { now: function () { return Date.now(); } } };
    if (o.store) sb.TV_NO_TORRENTS = true;
    sb.window = sb; sb.self = sb;
    sb.document = new Proxy({}, { get: function (t, k) { if (k === "hidden") return false; if (k === "querySelector") return function () { return null; }; if (k === "querySelectorAll") return function () { return []; }; if (k === "addEventListener" || k === "removeEventListener") return function () {}; return permissive("document"); } });
    vm.createContext(sb);
    FILES.forEach(function (f) {
        vm.runInContext(fs.readFileSync(path.join(APP, f), "utf8"), sb, { filename: f });
        if (f !== "js/core.js") return;
        var TV = sb.TV;
        TV.calm = function (fn) { fn(); return 0; }; TV.uncalm = function () {};
        TV.idb = { get: function (k) { return Promise.resolve(db[k]); }, set: function (k, v) { db[k] = v; return Promise.resolve(true); }, del: function (k) { delete db[k]; return Promise.resolve(); }, drop: function () { return Promise.resolve(); }, prune: function () { return Promise.resolve(0); } };
        TV.http = function (url, q) {
            var r = o.net ? o.net.answer((q && q.method) || "GET", url, q && q.headers, q && q.body) : null;
            return Promise.resolve(r ? { status: r.status, text: r.json === null ? "" : JSON.stringify(r.json) } : { status: 0, text: "" });
        };
        TV.toast = function (m) { logs.push("TOAST " + m); };
        TV.log = function (m) { logs.push(String(m)); };
    });
    return { TV: sb.TV, D: sb.TV.debrid, X: sb.TV.debrid.x, db: db, logs: logs, timers: timers, get: function (k) { var v = store.get("apltv." + k); return v === undefined ? undefined : JSON.parse(v); }, store: store };
}
var n = 0, bad = 0, groupName = "", groupBad = 0;
function group(name) { if (groupName) console.log((groupBad ? "FAIL  " : "ok    ") + groupName); groupName = name; groupBad = 0; }
function is(what, got, want) { n++; if (JSON.stringify(got) === JSON.stringify(want)) return; bad++; groupBad++; console.log("      " + what + ": " + JSON.stringify(got) + " (should be " + JSON.stringify(want) + ")"); }
function src(svc, key, more) { return Object.assign({ id: svc + "-0001", type: "debrid", svc: svc, key: key, name: svc, server: "https://" + svc + ".test" }, more || {}); }
function H(c) { return new Array(41).join(c); }
function fails(p) { return p.then(function (v) { return { ok: v }; }, function (e) { return { error: e.message, notReady: !!e.notReady, auth: !!e.auth, clear: !!e.clear }; }); }

/* ---------- the tests ---------- */
function migration() {
    group("the old single key becomes a source, once");
    var a = Screen({ saved: { debrid: { svc: "torbox", key: "KEY-1" }, sources: [{ id: "abcdef1", type: "m3u", name: "TV", url: "http://x.example/a.m3u" }], profiles: [{ id: "main", name: "A" }, { id: "p2", name: "B", srcs: ["abcdef1"] }] } }), l = a.get("sources"), d = l[1] || {};
    is("two sources", l.length, 2);
    is("its shape", [d.type, d.svc, d.key, d.name, d.server], ["debrid", "torbox", "KEY-1", "TorBox", "https://torbox.app"]);
    is("asked for links", a.D.on(), true);
    is("a profile with its own playlists keeps it", a.get("profiles")[1].srcs, ["abcdef1", d.id]);
    is("the old key stays for older screens", a.get("debrid"), { svc: "torbox", key: "KEY-1" });
    is("not twice", [a.X.migrate(), a.get("sources").length], [false, 2]);
    is("the log has no key", a.logs.some(function (x) { return /KEY-1/.test(x); }), false);
    a.TV.save("debrid", { svc: "torbox", key: "KEY-2" });
    is("another key typed on an older screen", [a.X.migrate(), a.get("sources").length, a.get("sources")[1].key], [true, 2, "KEY-2"]);
    a.X.remove(d.id);
    is("removed: gone, with its old key", [a.get("sources").length, a.get("debrid"), a.X.migrate()], [1, null, false]);
    var b = Screen({ saved: { debrid: { svc: "alldebrid", key: "" } } });
    is("no key: nothing", [b.get("sources") === undefined || b.get("sources").length === 0, b.D.on()], [true, false]);
    var c = Screen({ saved: { debrid: { svc: "alldebrid", key: "K" }, sources: [src("alldebrid", "K")] } });
    is("already a source (another screen's, synced)", c.get("sources").length, 1);
}
function sync() {
    group("the account's sync tells the services apart");
    var a = Screen({ saved: { sources: [src("realdebrid", "A"), src("torbox", "B")] } }), M = a.TV.account.markOf;
    is("two services, two marks", M(src("realdebrid", "A")) !== M(src("torbox", "B")), true);
    is("the same service on two screens, one mark", M(src("realdebrid", "A", { id: "x1" })), M(src("realdebrid", "NEW", { id: "y2", pri: 3, account: { exp: 5 } })));
    is("a service is no playlist", M(src("realdebrid", "A")) !== M({ type: "m3u", url: "https://realdebrid.test" }), true);
}
function link(net, saved) { var a = Screen({ net: net, saved: { sources: saved } }); a.play = function (h, idx, name) { return fails(a.D.link("debrid:" + h + ":" + (idx === undefined ? -1 : idx) + ":" + encodeURIComponent(name || ""))); }; return a; }
async function links() {
    var h = H("a"), r, a, net, C = {};
    group("one service: as before");
    for (var svc of ["realdebrid", "alldebrid", "premiumize", "torbox"]) {
        C = {}; C[svc] = { key: "K", days: 100, cached: [h] }; net = fake(C); a = link(net, [src(svc, "K")]); r = await a.play(h);
        is(svc + " plays what it has", /^https:\/\/cdn\./.test(r.ok || ""), true);
        var asked = net.log.length; await a.play(h); is(svc + ": its link kept half an hour", net.log.length, asked);
        C = {}; C[svc] = { key: "K", days: 100 }; net = fake(C); a = link(net, [src(svc, "K")]); r = await a.play(h);
        is(svc + " fetches what it has not, and says so", [r.notReady, r.clear, C[svc].torrents.length], [true, true, 1]);
        r = await link(net, [src(svc, "WRONG")]).play(h); is(svc + " refuses a wrong key", r.auth, true);
    }
    group("which file of a torrent");
    var pack = [["S/Show.S01E01.mkv", 2e9], ["S/Show.S01E02.mkv", 3e9], ["S/readme.txt", 1]], ct = {}; ct[h] = pack;
    for (svc of ["realdebrid", "alldebrid", "premiumize", "torbox"]) {
        C = {}; C[svc] = { key: "K", days: 9, cached: [h], content: ct, torrents: [] }; net = fake(C); a = link(net, [src(svc, "K")]);
        var by = [["by its name", 1, "Show.S01E01.mkv", 0], ["by its place", 0, "", 0], ["the biggest", -1, "", 1]];
        for (var b of by) { r = await a.play(h, b[1], b[2]); is(svc + " " + b[0], new RegExp(svc === "torbox" ? "/" + b[3] + "$" : "E0" + (b[3] + 1) + "|-" + b[3] + "/").test(r.ok || JSON.stringify(r)), true); }
    }
    group("several services: who plays, who takes over");
    var two = [src("realdebrid", "R"), src("torbox", "T")], T = function (o) { return Object.assign({ key: "T", days: 50 }, o); }, R = function (o) { return Object.assign({ key: "R", days: 50 }, o); };
    net = fake({ realdebrid: R({ cached: [h] }), torbox: T() }); r = await link(net, two).play(h);
    is("only Real-Debrid has it", [/real-debrid/.test(r.ok), net.log.indexOf("TB POST /torrents/createtorrent")], [true, -1]);
    net = fake({ realdebrid: R(), torbox: T({ cached: [h] }) }); r = await link(net, two).play(h);
    is("TorBox says it has it: asked first, nothing added at Real-Debrid", [/torbox/.test(r.ok), net.log.indexOf("RD POST /torrents/addMagnet")], [true, -1]);
    net = fake({ realdebrid: R(), alldebrid: { key: "A", days: 9, cached: [h] } }); a = link(net, [src("realdebrid", "R"), src("alldebrid", "A")]); r = await a.play(h);
    await new Promise(function (x) { setTimeout(x, 30); });
    is("Real-Debrid has it not: AllDebrid takes over, what was begun is taken back", [/alldebrid/.test(r.ok), net.conf.realdebrid.torrents.length, net.deleted.length], [true, 0, 1]);
    is("said in the log, without a key", a.logs.some(function (x) { return /not from Real-Debrid, AllDebrid is asked/.test(x); }) && !a.logs.some(function (x) { return /Bearer|apikey/.test(x); }), true);
    net = fake({ realdebrid: R({ key: "OTHER" }), alldebrid: { key: "A", days: 9, cached: [h] } }); r = await link(net, [src("realdebrid", "R"), src("alldebrid", "A")]).play(h);
    is("a refused key leaves it to the next", /alldebrid/.test(r.ok), true);
    net = fake({ realdebrid: R({ down: true }), premiumize: { key: "P", days: 9, cached: [h] } }); r = await link(net, [src("realdebrid", "R"), src("premiumize", "P")]).play(h);
    is("a service that is down too", /premiumize/.test(r.ok), true);
    net = fake({ realdebrid: R(), alldebrid: { key: "A", days: 9, cached: [h] } }); r = await link(net, [src("realdebrid", "R", { pri: 2 }), src("alldebrid", "A", { pri: 1 })]).play(h);
    is("your order: AllDebrid tried first", net.log.filter(function (x) { return / POST /.test(x); })[0], "AD POST /v4/magnet/upload");
    net = fake({ realdebrid: R(), alldebrid: { key: "A", days: 9 }, torbox: T() }); r = await link(net, [src("realdebrid", "R"), src("alldebrid", "A"), src("torbox", "T")]).play(h);
    await new Promise(function (x) { setTimeout(x, 30); });
    is("nobody has it: the first one fetches it, only that one", [r.notReady, /Real-Debrid/.test(r.error), net.conf.realdebrid.torrents.length, net.conf.alldebrid.torrents.length, net.conf.torbox.torrents.length], [true, true, 1, 0, 0]);
    net = fake({ realdebrid: R({ keepsOne: true, torrents: [{ id: "MINE", name: "x", hash: h, added: Date.now() - DAY, busy: true, progress: 40, files: [["x.mkv", 1e9]] }] }), alldebrid: { key: "A", days: 9, cached: [h] } }); r = await link(net, [src("realdebrid", "R"), src("alldebrid", "A")]).play(h);
    await new Promise(function (x) { setTimeout(x, 30); });
    is("one the person had already is never taken away", [/alldebrid/.test(r.ok), net.conf.realdebrid.torrents.length], [true, 1]);
    net = fake({ premiumize: { key: "P", days: 9 }, torbox: T() }); r = await link(net, [src("torbox", "T"), src("premiumize", "P")]).play(h);
    is("both said they have it not: the first fetches it", [r.notReady, /TorBox/.test(r.error), net.conf.torbox.torrents.length], [true, true, 1]);
    net = fake({ realdebrid: R({ key: "x" }), torbox: T({ key: "y" }) }); r = await link(net, two).play(h);
    is("every key refused: said", [r.auth, /Sign in again/.test(r.error)], [true, true]);
    net = fake({ torbox: T({ cached: [h] }) }); r = await link(net, [src("realdebrid", "R", { off: true }), src("torbox", "T")]).play(h);
    is("one turned off is not asked", [/torbox/.test(r.ok), net.log.some(function (x) { return /^RD/.test(x); })], [true, false]);
    r = await link(fake({}), []).play(h); is("none: said where to add one", /Add a debrid service/.test(r.error), true);
    group("the Ready marks");
    var g = H("b"), k = H("c");
    net = fake({ realdebrid: R({ torrents: [{ id: "A1", name: "x", hash: g, added: 1, files: [["Heat.1995.mkv", 1e9]] }] }), torbox: T({ cached: [h] }) }); a = link(net, two);
    is("not known yet", a.D.ready(h), undefined);
    await a.TV.debrid.load(a.D.list()[0], null, { id: "realdebrid-0001", movies: { cats: [], items: [] }, series: { cats: [], items: [] } });
    await a.D.check([h, g, k]);
    is("TorBox has it, Real-Debrid's own cloud has it, nobody known has it", [a.D.ready(h), a.D.ready(g), a.D.ready(k)], [true, true, undefined]);
    is("the tags", [a.D.tag(h), a.D.tag(g), a.D.tag(k)], ["TB+", "RD+", "RD"]);
    a = link(fake({ torbox: T() }), [src("torbox", "T")]); await a.D.check([h]); is("TorBox alone, not there", a.D.ready(h), false);
}
// "file" or "torrent / file" -> "Title (year)" or "Show 1x02"; many: the torrent has other videos
var NAMES = [
    ["Dune.Part.Two.2024.2160p.UHD.BluRay.x265.10bit.HDR.DTS-HD.MA.TrueHD.7.1.Atmos-GRP.mkv", "Dune Part Two (2024)"], ["2001.A.Space.Odyssey.1968.1080p.BluRay.x264-GRP.mkv", "2001 A Space Odyssey (1968)"],
    ["1917.2019.MULTi.1080p.WEB.H264-GRP.mkv", "1917 (2019)"], ["1917.1080p.BluRay.mkv", "1917"], ["2012.2009.720p.BRRip.mkv", "2012 (2009)"], ["Blade.Runner.2049.2017.1080p.BluRay.mkv", "Blade Runner 2049 (2017)"],
    ["Blade.Runner.2049.1080p.BluRay.mkv", "Blade Runner 2049"], ["Wonder.Woman.1984.2020.2160p.WEB-DL.mkv", "Wonder Woman 1984 (2020)"], ["Charlottes.Web.2006.1080p.WEBRip.mkv", "Charlottes Web (2006)"], ["The.French.Dispatch.2021.MULTi.VFF.1080p.mkv", "The French Dispatch (2021)"],
    ["A.Complete.Unknown.2024.1080p.WEB.h264-GRP.mkv", "A Complete Unknown (2024)"], ["[ www.Site.com ] - Oppenheimer.2023.1080p.BluRay.x264.mkv", "Oppenheimer (2023)"], ["www.Site.org    -    Conclave 2024 1080p WEB-DL.mkv", "Conclave (2024)"], ["Amelie (2001) [1080p] [BluRay] [5.1] [YTS.MX].mp4", "Amelie (2001)"],
    ["Intouchables.FRENCH.2011.1080p.mkv", "Intouchables (2011)"], ["Titre.Du.Film.FRENCH.DVDRIP.2004.x264.avi", "Titre Du Film (2004)"], ["E.T.the.Extra-Terrestrial.1982.REMASTERED.1080p.mkv", "E.T. the Extra-Terrestrial (1982)"], ["Mr. & Mrs. Smith (2005) Unrated 720p.mkv", "Mr. & Mrs. Smith (2005)"],
    ["Star Wars Episode 1 The Phantom Menace (1999) 1080p.mkv", "Star Wars Episode 1 The Phantom Menace (1999)"], ["(2019) Parasite [1080p].mkv", "Parasite (2019)"], ["up.2009.mkv", "Up (2009)"], ["Das.Boot.1981.Directors.Cut.German.1080p.mkv", "Das Boot (1981)"], ["Avatar.mkv", "Avatar"],
    ["Movie_Name_With_Underscores_2015_720p.mp4", "Movie Name With Underscores (2015)"], ["Моана 2 (2024) WEB-DL 1080p.mkv", "Моана 2 (2024)"], ["Heat.1995.1080p.BluRay-GRP / etrg-abc-1080p.mkv", "Heat (1995)"], ["Harry Potter Collection 2001-2011 1080p / Harry Potter and the Goblet of Fire.mkv", "Harry Potter and the Goblet of Fire", 1],
    ["The Matrix Trilogy 1080p / The.Matrix.1999.1080p.mkv", "The Matrix (1999)", 1],
    ["Breaking.Bad.S01E01.Pilot.1080p.BluRay.mkv", "Breaking Bad 1x1"], ["the.office.us.s03e14-e15.720p.mkv", "The Office Us 3x14-15"], ["Game of Thrones - 3x09 - The Rains of Castamere.mkv", "Game of Thrones 3x9"], ["1923.S01E01.1080p.WEB.mkv", "1923 1x1"], ["24.S01E01.mkv", "24 1x1"], ["The.100.S01E02.mkv", "The 100 1x2"],
    ["Doctor.Who.2005.S04E10.Midnight.mkv", "Doctor Who 4x10"], ["S.W.A.T.2017.S01E01.1080p.mkv", "S.W.A.T 1x1"], ["Marvels.Agents.of.S.H.I.E.L.D.S02E05.mkv", "Marvels Agents of S.H.I.E.L.D 2x5"], ["9-1-1.S07E01.1080p.mkv", "9-1-1 7x1"], ["[Group] Frieren - Beyond Journey's End - 05 (1080p) [ABCD1234].mkv", "Frieren - Beyond Journey's End 1x5"],
    ["[Group] Jujutsu Kaisen 2nd Season - 12 [1080p][HEVC].mkv", "Jujutsu Kaisen 2x12"], ["One.Piece.E1071.1080p.mkv", "One Piece 1x1071"], ["The.Daily.Show.2024.03.15.1080p.WEB.mkv", "The Daily Show 2024x315"], ["Kaamelott Saison 2 Episode 14.avi", "Kaamelott 2x14"], ["Money.Heist.S01.E05.mkv", "Money Heist 1x5"],
    ["Trailer.Park.Boys.S01E01.mkv", "Trailer Park Boys 1x1"], ["Severance.S01.2160p.ATVP.WEB-DL / S01E03.mkv", "Severance 1x3", 1], ["Lost Season 1 (2004) [1080p] / 01 - Pilot.mkv", "Lost 1x1", 1], ["Lost Complete Series / Season 2/04. The Whole Truth.mkv", "Lost 2x4", 1], ["[Group] Vinland Saga (Season 2) [1080p] / Vinland Saga - 07.mkv", "Vinland Saga 2x7", 1]
];
function names() {
    var a = Screen(), X = a.X;
    group(NAMES.length + " names of files: the movie, or the show with its season and episode");
    NAMES.forEach(function (x) {
        var p = x[0].split(" / "), r = X.read(p.pop(), p[0] || "", !x[2]);
        is(x[0], r.show !== undefined ? r.show + " " + r.season + "x" + r.episode + (r.last > r.episode ? "-" + r.last : "") : r.title + (r.year ? " (" + r.year + ")" : ""), x[1]);
    });
    is("Doctor Who's year", X.read("Doctor.Who.2005.S04E10.mkv", "", true).year, 2005);
    group("packs of episodes, by their name");
    [["Severance.S01.2160p", "Severance"], ["Friends.S01-S10.1080p", "Friends"], ["Breaking Bad Complete Series", "Breaking Bad"], ["Les Revenants Saison 1", "Les Revenants"], ["[G] Vinland Saga (Season 2) [1080p]", "Vinland Saga"], ["Harry Potter Complete Collection", ""], ["Dune.2021.1080p", ""], ["Show.S01E01.mkv", ""], ["The.Four.Seasons.1981.1080p", ""], ["Twilight Saga 1080p", ""]]
        .forEach(function (x) { is(x[0], (X.packOf(x[0]) || {}).title || "", x[1]); });
    group("samples, trailers, extras and advertisements left out");
    function kept(l) { return X.videos(l.map(function (f, i) { return [String(i), f[0], f[1]]; })).map(function (f) { return f[1].split("/").pop(); }); }
    is("a movie", kept([["M/M.2020.mkv", 8e9], ["M/Sample/m-sample.mkv", 5e7], ["M/sample.mkv", 4e7], ["M/RARBG.COM.mp4", 1e6], ["M/cover.jpg", 1e5], ["M/M.2020-trailer.mkv", 3e8], ["M/Featurettes/x.mkv", 9e8], ["M/promo.mp4", 2e7]]), ["M.2020.mkv"]);
    is("the show called Extras", kept([["Extras.S01/Extras.S01E01.mkv", 3e8], ["Extras.S01/Extras.S01E02.mkv", 3e8]]).length, 2);
    is("the movie called The Sample", kept([["The.Sample.2013.mkv", 2e9]]).length, 1);
    is("a short episode beside a long one", kept([["S/S01E01.mkv", 4e9], ["S/S01E02.mkv", 9e7]]).length, 2);
}
async function rdLinks() {
    group("Real-Debrid's links: the right file, whatever their order");
    var a = Screen(), files = [["P/P.S01E01.mkv", 1e9], ["P/P.S01E02.mkv", 1e9], ["P/P.S01E03.mkv", 1e9], ["P/P.S01E04.mkv", 1e9]];
    is("the file's own place first", a.X.linkOrder(4, 4, 2), [2, 1, 3, 0]);
    is("fewer links than files", a.X.linkOrder(1, 4, 3), [0]);
    for (var order of [[0, 1, 2, 3], [3, 2, 1, 0], [1, 3, 0, 2]]) {
        var net = fake({ realdebrid: { key: "R", days: 5, torrents: [{ id: "T1", name: "P.S01.1080p", hash: H("d"), added: Date.now(), files: files, shuffle: order }] } });
        var s = Screen({ net: net, saved: { sources: [src("realdebrid", "R")] } }), right = 0;
        for (var i = 0; i < 4; i++) { var u = await s.X.open.realdebrid(s.D.list()[0], "T1", String(i + 1), files[i][0]); if (u.indexOf("P.S01E0" + (i + 1)) > 0) right++; }
        is("links in the order " + order, right, 4);
    }
}
async function days() {
    group("the days left of the subscription");
    var now = Date.now(), a = Screen(), X = a.X;
    is("30 days", X.daysLeft(now + 30 * DAY, now), 30); is("a few hours", X.daysLeft(now + 5 * HOUR, now), 1); is("yesterday", X.daysLeft(now - DAY, now) < 1, true);
    is("said", [X.leftText({ exp: now + 12.5 * DAY }), X.leftText({ exp: now + HOUR }), X.leftText({ exp: now - DAY }), X.leftText({ exp: 0 }), X.leftText(null)], ["13 days left", "1 day left", "Ended", "None", "Not Checked"]);
    for (var svc of ["realdebrid", "alldebrid", "premiumize", "torbox"]) {
        var C = {}; C[svc] = { key: "K", days: 12.5 }; var w = await Screen({ net: fake(C) }).X.who(src(svc, "K")); is(svc, Math.abs(w.exp - now - 12.5 * DAY) < 5000, true);
        if (svc !== "torbox") { C[svc].days = 0; w = await Screen({ net: fake(C) }).X.who(src(svc, "K")); is(svc + ", none", [w.exp, w.free], [0, true]); }
    }
}
function empty(id) { return { id: id, movies: { cats: [], items: [] }, series: { cats: [], items: [] } }; }
var CLOUD = [
    { id: "C1", name: "Dune.2021.2160p.HDR.MULTi", hash: H("1"), files: [["Dune.2021.2160p.HDR.MULTi.mkv", 2e10]] }, { id: "C2", name: "Dune.2021.1080p", hash: H("2"), files: [["Dune.2021.1080p.mkv", 5e9]] },
    { id: "C3", name: "Severance.S01.1080p.WEB", hash: H("3"), files: [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (i) { return ["Severance.S01.1080p.WEB/Severance.S01E0" + i + ".1080p.mkv", 2e9]; }) }, { id: "C4", name: "Severance.S02E01.1080p", hash: H("4"), files: [["Severance.S02E01.1080p.mkv", 2e9]] },
    { id: "C5", name: "Heat.1995.REMASTERED", hash: H("5"), files: [["Heat.1995.REMASTERED/Heat.1995.mkv", 9e9], ["Heat.1995.REMASTERED/Sample/heat-sample.mkv", 6e7], ["Heat.1995.REMASTERED/Heat.nfo", 1e3]] }, { id: "C6", name: "Not.There.Yet.2020", hash: H("6"), busy: true, files: [["x.mkv", 1]] }
];
async function cloud() {
    for (var svc of ["realdebrid", "alldebrid", "premiumize", "torbox"]) {
        group("My Cloud: " + svc);
        var C = {}; C[svc] = { key: "K", days: 40, torrents: CLOUD.map(function (t, i) { return Object.assign({ added: Date.now() - i * HOUR }, t); }) };
        var net = fake(C), a = Screen({ net: net, saved: { sources: [src(svc, "K")] } }), s = a.D.list()[0], c = await a.D.load(s, null, empty(s.id)), m = c.movies.items, show = c.series.items[0] || {};
        is("its movies", m.map(function (x) { return x.name; }).sort(), ["Dune (2021) [4K HDR MULTI]", "Dune (2021) [FHD]", "Heat (1995)"]);
        is("their addresses", m.every(function (x) { return x.url.indexOf("media:" + s.id + ":db:") === 0 && x.kind === "movie" && x.id.indexOf(s.id + "|") === 0; }), true);
        is("its series, once", [c.series.items.length, show.title, show.kind], [1, "Severance", "series"]);
        is("its subscription", c.account.exp > Date.now(), true);
        is("smart.js reads the same title in the name", a.TV.smart.title("Dune (2021) [4K HDR MULTI]").title, "Dune");
        var info = await a.D.seriesInfo(s, show);
        is("its episodes", [info.seasons[1].length, info.seasons[2].length, info.seasons[1][8].episode], [9, 1, 9]);
        var u = await a.D.resolve(info.seasons[1][4].url), v = await a.D.resolve(m.filter(function (x) { return x.title === "Heat"; })[0].url);
        is("an episode and a movie play", [/^https:\/\/cdn\./.test(u), /^https:\/\/cdn\./.test(v)], [true, true]);
        if (svc === "realdebrid") is("the right episode", /S01E05/.test(u), true);
        a.D.x.changed(); var before = net.log.length; await a.D.load(s, null, empty(s.id));
        is("read again: the files' lists are not asked twice", net.log.slice(before).filter(function (x) { return /torrents\/info|magnet\/files/.test(x); }).length, 0);
        is("no key in what is kept nor in the log", /"K"|Bearer/.test(JSON.stringify(a.db) + a.logs.join("\n")), false);
    }
    group("My Cloud: a season's best copy, and a double episode");
    var a = Screen(), s = src("torbox", "K"), t = [["1", "A.S01.720p", "", 1, [["1", "A/A.S01E01.720p.mkv", 1e9], ["2", "A/A.S01E02.720p.mkv", 1e9]]], ["2", "A.S01E01.1080p", "", 2, [["1", "A.S01E01.1080p.mkv", 2e9]]], ["3", "A.S01E03E04.1080p", "", 2, [["1", "A.S01E03E04.1080p.mkv", 2e9]]]], e = a.X.episodes(s, a.X.showKey("A"), t)[1];
    is("episodes 1 to 4, the first in 1080p", e.map(function (x) { return x.episode + ":" + x.id; }), ["1:2:1", "2:1:2", "3:3:1", "4:3:1:4"]);
    group("My Cloud: 5,000 torrents, fast and small");
    var big = [], i;
    for (i = 0; i < 5000; i++) big.push({ id: "B" + i, name: "Movie.Number." + i + ".2019.1080p.WEB-DL.x264-GRP", hash: ("0000000000" + i.toString(16)).slice(-10) + H("e").slice(10), added: Date.now() - i * 60000, files: i % 20 === 0 ? [["M/Movie.Number." + i + ".2019.mkv", 5e9], ["M/sample.mkv", 1e7]] : [["Movie.Number." + i + ".2019.1080p.WEB-DL.x264-GRP.mkv", 5e9]] });
    var net = fake({ realdebrid: { key: "R", days: 5, torrents: big } }); a = Screen({ net: net, saved: { sources: [src("realdebrid", "R")] } }); s = a.D.list()[0];
    var t0 = Date.now(), c = await a.D.load(s, null, empty(s.id)), took = Date.now() - t0;
    is("the ones known by their name, and the newest 120 of the others", c.movies.items.length, 4870);
    is("not one request more than needed at once", net.log.length, 1 + 2 + 1 + 120);
    is("in less than 3 s here (" + took + " ms)", took < 3000, true);
    is("its index under 1 MB (" + Math.round(JSON.stringify(a.db["dbx:" + s.id]).length / 1000) + " KB)", JSON.stringify(a.db["dbx:" + s.id]).length < 1e6, true);
    is("nothing of it in the page's storage", Array.from(a.store.values()).join("").length < 5000, true);
    // the rest comes behind, 40 at a time: the waits of 16 s run at once here
    for (i = 0; i < 12 && a.timers.length; i++) { a.timers.splice(0).forEach(function (f) { f(); }); await new Promise(function (x) { setTimeout(x, 40); }); }
    c = await a.D.load(s, null, empty(s.id)); is("then all of them", c.movies.items.length, 5000);
}
async function magnets() {
    group("magnet links");
    var a = Screen(), h = "0123456789abcdef0123456789abcdef01234567", b32 = "";
    var bits = h.replace(/./g, function (c) { return ("000" + parseInt(c, 16).toString(2)).slice(-4); }); for (var i = 0; i < 160; i += 5) b32 += "abcdefghijklmnopqrstuvwxyz234567"[parseInt(bits.slice(i, i + 5), 2)];
    is("read", a.X.magnetOf("  magnet:?xt=urn:btih:" + h.toUpperCase() + "&dn=Heat+1995&tr=udp%3A%2F%2Fx ").hash, h); is("its name", a.X.magnetOf("magnet:?xt=urn:btih:" + h + "&dn=Heat+1995").name, "Heat 1995");
    is("in base 32", (a.X.magnetOf("magnet:?xt=urn:btih:" + b32.toUpperCase()) || {}).hash, h); is("the number alone", a.X.magnetOf(h).hash, h); is("no magnet", [a.X.magnetOf("http://x.example/a.m3u"), a.X.magnetOf("magnet:?dn=x")], [null, null]);
    is("a playlist from the phone is not taken for one", a.D.fromPhone("http://x.example/a.m3u"), null);
    for (var svc of ["realdebrid", "alldebrid", "premiumize", "torbox"]) {
        var C = {}, ct = {}, nm = {}; ct[h] = [["Heat.1995/Heat.1995.mkv", 9e9], ["Heat.1995/Sample/s.mkv", 5e7]]; nm[h] = "Heat.1995.1080p"; C[svc] = { key: "K", days: 9, cached: [h], content: ct, names: nm };
        var net = fake(C), s = Screen({ net: net, saved: { sources: [src(svc, "K")] } }); await s.D.add("magnet:?xt=urn:btih:" + h);
        is(svc + ": on its way", s.X.waiting().length, 1);
        await new Promise(function (x) { setTimeout(x, 300); });
        is(svc + ": there, and said", [s.X.waiting().length, s.logs.some(function (l) { return /TOAST “Heat” is ready in My Cloud/.test(l); })], [0, true]);
        if (svc === "realdebrid") is("Real-Debrid takes the movie, not its sample", C.realdebrid.torrents[0].sel, "1");
    }
    is("no service: said", (await fails(Screen().D.add("magnet:?xt=urn:btih:" + h))).error.indexOf("Add a debrid service") >= 0, true);
}
async function signin() {
    group("signing in with a code");
    for (var svc of ["alldebrid", "torbox"]) {
        var C = {}; C[svc] = { key: "GIVEN", days: 33 }; var net = fake(C), a = Screen({ net: net }), L = await a.X.code(svc);
        is(svc + ": its code and its address", [!!L.code, /^https:/.test(L.url), L.expires > Date.now()], [true, true, true]);
        is(svc + ": not allowed yet", await L.check(), null);
        net.allowed = true; var cred = await L.check(); is(svc + ": allowed", cred, { key: "GIVEN" });
        var s = await a.X.connect(svc, cred); is(svc + ": a source", [s.type, s.svc, s.key, a.D.on()], ["debrid", svc, "GIVEN", true]);
        await a.X.connect(svc, cred); is(svc + ": one account per service", a.get("sources").length, 1);
    }
    is("the ones that need APL TV registered are added with a key", [a.D.services.realdebrid.client, a.D.services.premiumize.client], ["", ""]);
}
function stores() {
    group("the App Store and Amazon packages: nothing of it");
    var saved = { debrid: { svc: "torbox", key: "K" }, sources: [{ id: "abcdef1", type: "m3u", name: "TV", url: "http://x.example/a.m3u" }, src("realdebrid", "R", { counts: { movies: 5 } })] }, a = Screen({ store: true, saved: saved }), b = Screen({ saved: saved });
    is("no service", [a.D.on(), a.D.list().length], [false, 0]); is("not in the playlists", a.TV.data.sources().map(function (s) { return s.name; }), ["TV"]); is("no tab", a.TV.library.tabs().length, 0);
    is("a tab elsewhere", b.TV.library.tabs().map(function (t) { return t.label; }), ["My Cloud"]);
    b = Screen({ saved: { sources: [src("realdebrid", "R", { counts: { movies: 5 } }), src("torbox", "T", { counts: { series: 2 } }), src("alldebrid", "A", { counts: { movies: 0, series: 0 } })] } }); is("one tab for all the services", b.TV.library.tabs().map(function (t) { return t.id + "=" + t.label; }), ["m-cloud=My Cloud"]);
    b.TV.data.updateSource("realdebrid-0001", { noCloud: true }); b.TV.data.updateSource("torbox-0001", { off: true }); is("hidden, turned off or empty: none", b.TV.library.tabs().length, 0);
    is("the old key is left as it is", a.get("sources").length, 2); is("a magnet from the phone: not read", a.D.fromPhone("magnet:?xt=urn:btih:" + H("a")), null);
    a.TV.data.updateSource("abcdef1", { name: "New" });
    is("what the account brought stays for the other screens", a.get("sources").map(function (s) { return s.name + ":" + s.type; }).sort(), ["New:m3u", "realdebrid:debrid"]);
    var S = fs.readFileSync(path.join(APP, "js/settings.js"), "utf8");
    is("no line of Settings leads to it", (S.match(/TV\.debrid\.addPage\(\)/g) || []).length, 2);
    is("its line in Add a Playlist is left out", /TV\.NO_TORRENTS \? \[\] : \[\s*\/\/ \(3\.0\) js\/debrid\.js/.test(S), true);
}
(async function () {
    migration(); sync(); await links(); names(); await rdLinks(); await days(); await cloud(); await magnets(); await signin(); stores();
    group("");
    console.log(bad ? "\n" + bad + " of " + n + " failed" : "\nall " + n + " checks passed");
    process.exit(bad ? 1 : 0);
})().catch(function (e) { console.log("FAIL", e.stack); process.exit(1); });

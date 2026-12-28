/* node tools/logos-check.mjs [-v]: (2.1.3, #66 #84) the channels' logos from the public guides, checked without the
   network. compile.mjs keeping each guide channel's <icon> (https only) next to its programmes; the data server
   (tools/data/worker.js, its D1 in memory, GitHub's signature made here) storing them and answering a screen's names;
   the app asking them (js/epg.js guideLogo: one request for the channels of a moment, kept per channel) and drawing
   them (js/ui.js: a provider's plain http logo through the helper on Samsung and LG, then the guide's, then the name;
   each address loaded once). */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const verbose = process.argv.includes("-v");
let n = 0, bad = 0;
function ok(c, m) { n++; if (!c) { bad++; console.log("FAIL " + m); } else if (verbose) console.log("ok   " + m); }
const tick = (ms) => new Promise((r) => setTimeout(r, ms || 20));

/* ---------- 1. the compiler ---------- */
const C = await import(pathToFileURL(path.join(root, "tools/guides/compile.mjs")).href);
ok(C.logoUrl("https://iptv-epg.org/images/AbC-_9") === "https://iptv-epg.org/images/AbC-_9", "an https logo is kept");
ok(C.logoUrl("  https://x.org/a.png ") === "https://x.org/a.png", "spaces around it are cut");
ok(C.logoUrl("http://x.org/a.png") === "", "a plain http logo is dropped");
ok(C.logoUrl("data:image/png;base64,AAAA") === "" && C.logoUrl("") === "" && C.logoUrl(undefined) === "", "data: and empty ones are dropped");
ok(C.logoUrl("https://x.org/" + "a".repeat(300)) === "", "an absurdly long one is dropped");
ok(C.logoUrl("https://x.org/a b.png") === "" && C.logoUrl('https://x.org/a".png') === "" && C.logoUrl("https://x.org/a<b") === "", "spaces, quotes, brackets: dropped");
ok(C.logoUrl("https://x.org") === "" && C.logoUrl("https:///a.png") === "", "no host or no path: dropped");

// two guides of a country, as the files come (gzip), read by the real reader (fetch answered here)
const xml = (chans, progs) => "<?xml version='1.0'?><tv>" + chans.map((c) => '<channel id="' + c[0] + '">' + c[1].map((d) => "<display-name>" + d + "</display-name>").join("") + (c[2] !== undefined ? '<icon src="' + c[2] + '" />' : "") + "</channel>").join("") +
    progs.map((id) => { const t = (x) => new Date(Date.now() + x * 3600000).toISOString().replace(/[-:T]/g, "").slice(0, 14) + " +0000"; return '<programme start="' + t(-1) + '" stop="' + t(1) + '" channel="' + id + '"><title>Now on ' + id + "</title></programme>"; }).join("") + "</tv>";
const files = {
    "https://iptv-epg.org/files/epg-fr.xml.gz": xml([
        ["TF1.fr", ["TF1 HD", "TF1"], "https://iptv-epg.org/images/tf1-token"],
        ["M6.fr", ["M6"], "http://insecure.example/m6.png"],
        ["Arte.fr", ["Arte"], "data:image/png;base64,AAAA"],
        ["Quiet.fr", ["Quiet TV"], "https://iptv-epg.org/images/quiet-token"],
        ["Plain.fr", ["Plain"]]
    ], ["TF1.fr", "M6.fr", "Arte.fr", "Plain.fr"]),
    "https://epg.pw/xmltv/epg_FR.xml.gz": xml([
        ["1", ["TF1"], "https://other.example/tf1.png"],
        ["2", ["France 2"], "https://epg.pw/media/f2.png"],
        ["3", ["M6"], ""]
    ], ["1", "2", "3"])
};
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => {
    if (files[u] !== undefined) return new Response(zlib.gzipSync(Buffer.from(files[u])));
    if (/^https:\/\/(iptv-epg\.org|epg\.pw)\//.test(String(u))) return new Response("", { status: 404 });
    return realFetch(u, o);
};
const log0 = console.log;
console.log = () => {};
const fr = await C.country("fr", Date.now() - 3 * 3600000, Date.now() + 31 * 3600000);
console.log = log0;
ok(C.logoLookup(fr, "tf1") === "https://iptv-epg.org/images/tf1-token" && C.logoLookup(fr, "#id:tf1.fr") === "https://iptv-epg.org/images/tf1-token", "a channel's logo under its names and its guide id");
ok(C.logoLookup(fr, "france2") === "https://epg.pw/media/f2.png", "the second guide's logo for a name the first lacks");
ok(C.logoLookup(fr, "m6") === null && C.logoLookup(fr, "#id:m6.fr") === null, "an http logo is not kept, and an empty one does not take its place");
ok(C.logoLookup(fr, "arte") === null && C.logoLookup(fr, "plain") === null, "data: or no icon: no logo");
ok(C.logoLookup(fr, "quiettv") === "https://iptv-epg.org/images/quiet-token", "a channel without programmes in the window still gives its logo");
ok(C.lookup(fr, "tf1") && !C.lookup(fr, "quiettv"), "the programmes' index is as before");
ok(C.logoLookup(fr, "#id:1") === "https://other.example/tf1.png", "the second guide's channel keeps its logo under its own guide id");
ok(fr.logoDirs.length === 3 && fr.logoUrls.length === 4, "each address once, each folder once (" + fr.logoDirs.join(" ") + ")");
const t1 = C.logosText(fr), head = JSON.parse(t1.split("\n")[0]);
ok(head.names === fr.logoNames && head.logos === 4 && t1.split("\n").length === 2 + 4, "the text sent: a line of facts, the records, one line a logo");

// many names, one folder: every one found again, and smaller than the addresses written whole
const many = {};
for (let i = 0; i < 4000; i++) { const u = "https://iptv-epg.org/images/" + "t".repeat(100) + (i % 1500); many["chan" + i] = u; many["#id:chan" + i + ".us"] = u; }
const pm = Object.assign({ at: Date.now() }, C.packLogos(many));
ok(Object.keys(many).every((k) => C.logoLookup(pm, k) === many[k]), "8,000 names, 1,500 logos: each name finds its own");
ok(C.logoLookup(pm, "nothing") === null, "an unknown name: nothing");
const whole = [...new Set(Object.values(many))].join("\n").length, packed = C.logosText(pm).length;
ok(packed < whole + pm.logoRecords.length, "folders written once: " + (packed / 1024).toFixed(0) + " KB for " + (whole / 1024).toFixed(0) + " KB of addresses");
// more than a D1 row holds: cut under it, the names kept still right
const huge = {};
for (let i = 0; i < 30000; i++) huge["n" + i] = "https://h" + (i % 50) + ".example/" + "x".repeat(120) + i;
const ph = Object.assign({ at: Date.now() }, C.packLogos(huge)), th = C.logosText(ph);
ok(th.length < 1850000 && ph.logoNames > 1000 && ph.logoNames < 30000, "too many: cut to " + (th.length / 1e6).toFixed(2) + " MB, " + ph.logoNames + " names kept");
ok(Object.keys(huge).filter((k) => C.logoLookup(ph, k) !== null).every((k) => C.logoLookup(ph, k) === huge[k]), "the names kept find their own logo");

/* ---------- 2. the data server ---------- */
const copy = path.join(os.tmpdir(), "apl-tv-data-worker-logos.mjs");
fs.writeFileSync(copy, fs.readFileSync(path.join(root, "tools/data/worker.js"), "utf8").replace(/import RIGHTS from "[^"]*";/, () => "const RIGHTS = " + fs.readFileSync(path.join(root, "tools/data/rights.json"), "utf8") + ";"));
const worker = (await import(pathToFileURL(copy).href + "?" + Date.now())).default;
function memD1() {
    const logos = new Map();
    function run(sql, a) {
        if (/^CREATE TABLE/.test(sql)) return { results: [] };
        if (/^INSERT OR REPLACE INTO guide_logos \(cc, v, at, head, idx, urls\)/.test(sql)) { logos.set(a[0], { cc: a[0], v: a[1], at: a[2], head: a[3], idx: a[4], urls: a[5] }); return {}; }
        if (/^SELECT at, head, idx, urls FROM guide_logos WHERE cc = \?$/.test(sql)) { const r = logos.get(a[0]); return { results: r ? [r] : [] }; }
        if (/^SELECT cc, at, head FROM guide_index/.test(sql)) return { results: [] };
        if (/^SELECT cc, head FROM guide_logos$/.test(sql)) return { results: [...logos.values()] };
        throw new Error("memD1 does not know: " + sql);
    }
    const stmt = (sql, a = []) => ({ bind: (...b) => stmt(sql, b), run: async () => run(sql, a), all: async () => run(sql, a), first: async () => (run(sql, a).results || [])[0] || null, _: () => run(sql, a) });
    return { prepare: (sql) => stmt(sql), batch: async (list) => list.map((s) => s._()), _logos: logos };
}
const env = { GUIDES: memD1() };
const GH_JWKS = "https://token.actions.githubusercontent.com/.well-known/jwks";
const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const pubJwk = Object.assign(await crypto.subtle.exportKey("jwk", pair.publicKey), { kid: "logos-test", use: "sig" });
const fetch2 = globalThis.fetch;
globalThis.fetch = (u, o) => String(u) === GH_JWKS ? Promise.resolve(new Response(JSON.stringify({ keys: [pubJwk] }))) : fetch2(u, o);
const b64u = (b) => Buffer.from(b).toString("base64url");
async function ghToken(claims) {
    const now = Math.floor(Date.now() / 1000);
    const c = Object.assign({ iss: "https://token.actions.githubusercontent.com", aud: "apl-tv-data", repository: "Knikt/apl-tv-guides", ref: "refs/heads/main", iat: now, nbf: now, exp: now + 300 }, claims);
    const h = b64u(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "logos-test" })), p = b64u(JSON.stringify(c));
    return h + "." + p + "." + b64u(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(h + "." + p)));
}
const call = async (method, p, body, headers) => {
    const r = await worker.fetch(new Request("https://x" + p, { method, body, headers }), env);
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {}
    return { status: r.status, j, t, headers: r.headers };
};
const good = await ghToken({}), auth = { Authorization: "Bearer " + good };
let r = await call("PUT", "/v1/guides/fr/" + fr.at + "/logos", C.logosText(fr));
ok(r.status === 403, "logos without GitHub's signature: 403");
r = await call("PUT", "/v1/guides/fr/" + fr.at + "/logos", C.logosText(fr), { Authorization: "Bearer " + await ghToken({ repository: "someone/apl-tv-guides" }) });
ok(r.status === 403, "logos signed for another repository: 403");
r = await call("PUT", "/v1/guides/fr/" + fr.at + "/logos", C.logosText(fr), auth);
ok(r.status === 200 && r.j.ok, "France's logos sent: " + r.t);
r = await call("PUT", "/v1/guides/fr/" + fr.at + "/logos", "{}\nabc\n0 x", auth);
ok(r.status === 400, "broken records: 400");
r = await call("PUT", "/v1/guides/fr/" + fr.at + "/logos", JSON.stringify({ at: fr.at, dirs: ["http://insecure.example/"] }) + "\n" + fr.logoRecords + "\n" + fr.logoLines.join("\n"), auth);
ok(r.status === 400, "a folder that is not https: 400");
const us = Object.assign({ cc: "us", at: Date.now() }, C.packLogos(many));
r = await call("PUT", "/v1/guides/us/" + us.at + "/logos", C.logosText(us), auth);
ok(r.status === 200, "the United States' (8,000 names) sent");

const ask = (q) => call("POST", "/v1/logos", JSON.stringify({ q }), { "Content-Type": "application/json" });
r = await ask({ fr: ["tf1", "#id:tf1.fr", "france2", "m6", "nothinglikethis"], de: ["zdf"], us: ["chan7", "#id:chan9.us"] });
ok(r.status === 200 && r.j.logos.fr && r.j.logos.fr.tf1 === "https://iptv-epg.org/images/tf1-token" && r.j.logos.fr["#id:tf1.fr"] === r.j.logos.fr.tf1 && r.j.logos.fr.france2 === "https://epg.pw/media/f2.png", "names found, by name and by guide id: " + r.t.slice(0, 160));
ok(!("m6" in r.j.logos.fr) && !("nothinglikethis" in r.j.logos.fr), "only the names found come back");
ok(!("de" in r.j.logos), "a country without logos here is left out (the screen asks another day)");
ok(r.j.logos.us.chan7 === many.chan7 && r.j.logos.us["#id:chan9.us"] === many["#id:chan9.us"], "several countries in one request");
ok(r.headers.get("Access-Control-Allow-Origin") === "*", "readable from the screens' pages (CORS)");
const names300 = [];
for (let i = 0; i < 300; i++) names300.push("chan" + i, "#id:chan" + i + ".us");
r = await ask({ us: names300 });
ok(r.status === 200 && r.j.found === 600 && r.t.length < 600 * 200, "300 channels on a screen: " + (r.t.length / 1024).toFixed(0) + " KB");
const tooMany = [];
for (let i = 0; i < 6000; i++) tooMany.push("chan" + (i % 4000));
r = await ask({ us: tooMany });
ok(r.status === 200 && r.j.asked <= 5000, "at most 5,000 names a request (" + r.j.asked + " read)");
ok((await call("POST", "/v1/logos", "not json", { "Content-Type": "application/json" })).status === 400, "not JSON: 400");
ok((await ask({ FR: ["tf1"], "x-y": ["a"] })).status === 400 && (await call("POST", "/v1/logos", JSON.stringify({ names: ["tf1"] }))).status === 400, "no country asked rightly: 400");
ok((await call("GET", "/v1/logos")).status === 404, "GET: 404");
r = await ask({ fr: [123, "", "x".repeat(200), "tf1"] });
ok(r.status === 200 && Object.keys(r.j.logos.fr).join() === "tf1", "rubbish names are skipped");
// a country's logos more than 30 days old: left out
const zw = Object.assign({ cc: "zw", at: Date.now() - 31 * 86400000 }, C.packLogos({ zbc: "https://iptv-epg.org/images/zbc" }));
await call("PUT", "/v1/guides/zw/" + Date.now() + "/logos", C.logosText(zw), auth);
r = await ask({ zw: ["zbc"] });
ok(r.status === 200 && !("zw" in r.j.logos), "logos more than 30 days old: left out");
// a stored line that is not a logo's address (written by hand in the database): never given to a screen
const bb = Object.assign({ cc: "be", at: Date.now() }, C.packLogos({ een: "https://iptv-epg.org/images/een", vtm: "https://iptv-epg.org/images/vtm" }));
const bt = C.logosText(bb).replace(/\n0 vtm$/, "\n0 vtm\" onerror=x");
await call("PUT", "/v1/guides/be/" + bb.at + "/logos", bt, auth);
r = await ask({ be: ["een", "vtm"] });
ok(r.status === 200 && r.j.logos.be.een && !r.j.logos.be.vtm, "an address that is not a clean https one is never answered");
r = await call("GET", "/v1/guides");
ok(r.status === 200 && Array.isArray(r.j.guides), "the guides' list still answers with the logos' table there");
// an older server (no /v1/logos): what the app sees
ok((await worker.fetch(new Request("https://x/v1/logos", { method: "POST", body: "{}" }), {})).status !== 200, "no database: not 200");

/* ---------- 3. the app asking them (js/epg.js) ---------- */
function sandbox(scripts, TV, extra) {
    // the app's timers at once (setImmediate: Windows' timers wait 15 ms each)
    const ctx = Object.assign({ TV, console, setTimeout: (f) => setImmediate(f), clearTimeout: () => {}, setInterval: () => 0, clearInterval() {}, Promise, JSON, Math, Date, Object, Array, String, encodeURIComponent,
        document: { body: { contains: () => false }, addEventListener() {}, querySelectorAll: () => [], createElement: () => ({ style: {} }) }, addEventListener() {}, requestAnimationFrame() {}, navigator: {} }, extra || {});
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of scripts) vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx, { filename: f });
    return ctx;
}
const CATS = { fr: { id: "fr", tag: "FR", name: "FR | France" }, de: { id: "de", tag: "DE", name: "DE | Deutschland" }, xx: { id: "xx", name: "XXX", adult: true }, none: { id: "none", tag: "ZZ", name: "Other" } };
function appTV(store, answer, prefs) {
    const posts = [], logs = [];
    const TV = {
        lang: "en", smart: { fold: (s) => String(s || "").toLowerCase() }, debounce: (f) => f, log: (m) => logs.push(m), onMemoryLow() {},
        pref: (k) => (prefs || {})[k], setPref() {},
        idb: { get: async (k) => (store[k] === undefined ? undefined : JSON.parse(JSON.stringify(store[k]))), set: async (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); return true; }, del: async (k) => { delete store[k]; } },
        cloud: { ok: () => true, down() {}, post: async (p, body) => { posts.push({ p, body: JSON.parse(JSON.stringify(body)) }); return answer(p, body); } },
        data: { catOf: (c) => CATS[c.cat] || {}, channel: () => null, catalog: () => null, sources: () => [] }
    };
    sandbox(["app/js/epg.js"], TV);
    return { TV, posts, logs };
}
const serverAnswer = async (p, body) => { const x = await ask(body.q); if (x.status === 405) { const e = new Error("HTTP 405"); e.status = 405; throw e; } return x.j; };
const store = {};
let A = appTV(store, serverAnswer);
const chans = [
    { id: "s|1", name: "TF1 HD", cat: "fr", epg: "TF1.fr", logo: "http://provider.example/tf1.png" },
    { id: "s|2", name: "France 2", cat: "fr" },
    { id: "s|3", name: "Unknown Channel", cat: "fr" },
    { id: "s|4", name: "ZDF", cat: "de" },
    { id: "s|5", name: "Night", cat: "xx" },
    { id: "s|6", name: "Something", cat: "none" }
];
const got = {};
const want = (A, c) => new Promise((res) => A.TV.epg.guideLogo(c, (u) => { got[c.id] = u; res(u); }));
await Promise.all(chans.map((c) => want(A, c)));
// (2.4) then one more request, further: the names not found, in the other countries, the public list ("zz", 2.5.5) last
const wide0 = A.posts[1] ? A.posts[1].body.q : {}, wideCc = Object.keys(wide0);
ok(A.posts.length === 2 && A.posts[0].p === "/v1/logos", "the channels of a moment: one request, and one further (" + A.posts.length + ")");
ok(wideCc.length <= 12 && wideCc[wideCc.length - 1] === "zz" && wide0.zz.indexOf("unknownchannel") >= 0 && wide0.zz.indexOf("tf1") < 0 && JSON.stringify(wide0).indexOf("night") < 0, "further: only the names not found, never an adult channel: " + wideCc.join(" "));
const q0 = A.posts[0].body.q;
ok(q0.fr && q0.fr.indexOf("tf1") >= 0 && q0.fr.indexOf("#id:tf1.fr") >= 0 && q0.fr.indexOf("france2") >= 0 && q0.fr.indexOf("unknownchannel") >= 0 && q0.de && q0.de.indexOf("zdf") >= 0, "asked by name and guide id, by country: " + JSON.stringify(q0));
ok(JSON.stringify(q0).indexOf("night") < 0 && JSON.stringify(q0).indexOf("something") < 0, "an adult channel is not asked, and one without a known country only further");
ok(got["s|1"] === "https://iptv-epg.org/images/tf1-token" && got["s|2"] === "https://epg.pw/media/f2.png", "their logos come back");
ok(got["s|3"] === "" && got["s|4"] === "" && got["s|5"] === "" && got["s|6"] === "", "the others: none (their names)");
ok(chans[0].logo === "http://provider.example/tf1.png" && chans[1].logo === "https://epg.pw/media/f2.png" && chans[1].glogo === 1, "a channel without a logo gets the guide's; one with its own keeps it");
await Promise.all(chans.map((c) => want(A, c)));
ok(A.posts.length === 2, "drawn again: nothing asked again");
await tick(30);
ok(store.glogos && store.glogos.v === 2 && store.glogos.m["s|1"] && store.glogos.m["s|3"] && store.glogos.m["s|4"] && !store.glogos.m["s|5"], "kept in the screen's storage, the ones without a logo too, not the adult one: " + JSON.stringify(store.glogos));
ok(store.glogos.d.length === 2, "each folder once in the storage");
// the next start: from the storage, only the rest asked
const B = appTV(store, serverAnswer);
const c1 = { id: "s|1", name: "TF1 HD", cat: "fr", epg: "TF1.fr" }, c3 = { id: "s|3", name: "Unknown Channel", cat: "fr" }, c4 = { id: "s|4", name: "ZDF", cat: "de" };
await Promise.all([want(B, c1), want(B, c3), want(B, c4)]);
ok(got["s|1"] === "https://iptv-epg.org/images/tf1-token" && got["s|3"] === "" && c1.logo === "https://iptv-epg.org/images/tf1-token", "next start: from the storage");
ok(B.posts.length === 0, "all of them known: nothing asked again (" + B.posts.length + ")");
// a week later: asked again
const old = JSON.parse(JSON.stringify(store));
Object.keys(old.glogos.m).forEach((k) => { old.glogos.m[k][0] -= 8; });
const W = appTV(old, serverAnswer);
await want(W, { id: "s|1", name: "TF1 HD", cat: "fr", epg: "TF1.fr" });
ok(W.posts.length === 1, "kept more than a week: asked again");
// a server from before 2.1.3 (405): names, nothing kept, not asked again this session
const s405 = {};
const O = appTV(s405, async () => { const e = new Error("HTTP 405"); e.status = 405; throw e; });
await want(O, { id: "a|1", name: "TF1", cat: "fr" });
await want(O, { id: "a|2", name: "France 2", cat: "fr" });
await tick(30);
ok(got["a|1"] === "" && got["a|2"] === "" && O.posts.length === 1 && !s405.glogos, "a server without logos: the names, asked once a session, nothing kept");
// the server down for a moment: the name, asked again after 10 minutes only
const D = appTV({}, async () => { throw new Error("timeout"); });
await want(D, { id: "d|1", name: "TF1", cat: "fr" });
await want(D, { id: "d|1", name: "TF1", cat: "fr" });
ok(D.posts.length === 1, "no answer: not asked again at each drawing");
// the logos off in Settings (Logo Library): nothing asked
const F = appTV({}, serverAnswer, { logoLibrary: false });
await want(F, { id: "f|1", name: "TF1", cat: "fr" });
ok(F.posts.length === 0 && got["f|1"] === "", "the logos off in Settings: nothing asked");
// 700 channels at once: 300 a request
const M = appTV({}, serverAnswer);
const lot = [];
for (let i = 0; i < 700; i++) lot.push({ id: "m|" + i, name: "chan" + i, cat: "fr" });
await Promise.all(lot.map((c) => want(M, c)));
const near = M.posts.filter((x) => !x.body.q.zz), far = M.posts.filter((x) => x.body.q.zz);
ok(near.length === 3 && near[0].body.q.fr.length <= 310 && far.length === 17 && far.every((x) => Object.keys(x.body.q).every((c) => x.body.q[c].length <= 300)), "700 channels: " + near.length + " requests of 300 at most, and " + far.length + " further, " + Math.max(...far.map((x) => Math.max(...Object.keys(x.body.q).map((c) => x.body.q[c].length)))) + " names a country at most, " + near.map((x) => (x.body.q.fr || []).length).join(" "));
// the helper's own guide files (no server): their logos kept for the fallback too
const H = appTV({}, serverAnswer);
ok(typeof H.TV.epg.guideLogo === "function", "TV.epg.guideLogo is there");

/* ---------- 4. the app drawing them (js/ui.js) ---------- */
function drawTV(opts) {
    const loads = [], logs = [], gl = { n: 0 };
    const TV = {
        TIZEN: !!opts.tizen, WEBOS: !!opts.webos, hhmm: () => "12:00", load: (k, d) => d, save() {}, pref: () => undefined, onPref() {}, calm: (f) => setImmediate(f), el: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {} }), esc: (s) => s, t: (s) => s, $: () => null, log: (m) => logs.push(m),
        cssUrl: (u) => (u ? 'url("' + String(u).replace(/["\\\n]/g, "") + '")' : "none"),
        helper: { base: () => "http://127.0.0.1:8765", down: () => !!opts.helperDown },
        stalker: { logoAlternatives: (u) => (/\/misc\/logos\/320\//.test(u) ? ["240", "160", "120"].map((s) => u.replace("/320/", "/" + s + "/")) : []) },
        epg: { guideLogo: (ch, cb) => { gl.n++; setImmediate(() => cb(opts.guide[ch.id] || "")); } }
    };
    function Image() {
        const im = this;
        let s = "";
        Object.defineProperty(im, "src", { get: () => s, set: (v) => { s = v; loads.push(v); setImmediate(() => { if (opts.works(v)) { if (im.onload) im.onload(); } else if (im.onerror) im.onerror(); }); } });
    }
    sandbox(["app/js/ui.js"], TV, { Image });
    return { TV, loads, logs, gl };
}
const RELAY = "http://127.0.0.1:8765/px?u=";
// a Samsung on Tizen 10: the provider's http logos refused, through the helper they come; the guide's https ones come
const tizenWorks = (v) => v.indexOf(RELAY) === 0 ? !/broken|bad/.test(decodeURIComponent(v.slice(RELAY.length))) : /^https:/.test(v) && v.indexOf("bad") < 0;
const guide = { "c|3": "https://iptv-epg.org/images/g3", "c|5": "https://iptv-epg.org/images/bad", "c|6": "https://iptv-epg.org/images/g6" };
let U = drawTV({ tizen: true, works: tizenWorks, guide });
const noClass = { add() {}, remove() {}, toggle() {}, contains: () => false };
const box = () => ({ style: { backgroundImage: "" }, textContent: "", className: "", classList: noClass });
const b1 = box(), b2 = box(), b3 = box(), b4 = box(), b5 = box(), b6 = box(), b7 = box();
const ch1 = { id: "c|1", name: "One", logo: "http://provider.example/logos/one.png" }, ch2 = { id: "c|2", name: "Two", logo: "http://provider.example/logos/two.png" };
U.TV.logoBox(b1, ch1);
await tick(30);
ok(b1.style.backgroundImage === 'url("' + RELAY + encodeURIComponent(ch1.logo) + '")' && U.loads.length === 2, "an http logo the screen refuses: through the helper (" + U.loads.length + " loads)");
ok(U.logs.some((l) => /through the helper/.test(l)) && !U.logs.some((l) => /provider\.example/.test(l)), "said once in the log, without the server's name");
U.TV.logoBox(b2, ch2);
await tick(30);
ok(b2.style.backgroundImage.indexOf(RELAY) > 0 && U.loads.length === 3, "the same server's next logo: through the helper first, one load");
const ch3 = { id: "c|3", name: "Three", logo: "http://provider.example/logos/broken.png" };
U.TV.logoBox(b3, ch3);
ok(b3.textContent === "" && b3.style.backgroundImage === "", "while its logo loads: an empty box, as before");
await tick(40);
ok(b3.style.backgroundImage === 'url("https://iptv-epg.org/images/g3")' && b3.textContent === "", "a logo that can't be shown at all: the guide's");
const ch4 = { id: "c|4", name: "Four" }, ch5 = { id: "c|5", name: "Five" }, ch6 = { id: "c|6", name: "Six" };
U.TV.logoBox(b4, ch4); U.TV.logoBox(b5, ch5); U.TV.logoBox(b6, ch6);
ok(b4.textContent === "Four" && b6.textContent === "Six", "no logo: the name at once");
await tick(40);
ok(b4.textContent === "Four" && b4.style.backgroundImage === "", "none in the guide either: the name");
ok(b5.textContent === "Five" && b5.style.backgroundImage === "", "the guide's logo can't be shown either: the name");
ok(b6.textContent === "" && b6.style.backgroundImage === 'url("https://iptv-epg.org/images/g6")', "no logo of its own: the guide's");
const before = U.loads.length;
for (let i = 0; i < 5; i++) [[b1, ch1], [b2, ch2], [b3, ch3], [b4, ch4], [b5, ch5], [b6, ch6]].forEach(([b, c]) => U.TV.logoBox(b, c));
await tick(40);
ok(U.loads.length === before, "drawn five times again: no picture loaded again (" + (U.loads.length - before) + ")");
ok(b1.style.backgroundImage.indexOf(RELAY) > 0 && b3.style.backgroundImage.indexOf("g3") > 0 && b5.textContent === "Five" && b6.style.backgroundImage.indexOf("g6") > 0, "and each box shows the same as before");
// the same new address on several cards at once: loaded once
const shared = { id: "c|8", name: "Eight", logo: "https://cdn.example/eight.png" }, n0 = U.loads.length;
const bs = [box(), box(), box()];
bs.forEach((b) => U.TV.logoBox(b, shared));
await tick(30);
ok(U.loads.length === n0 + 1 && bs.every((b) => b.style.backgroundImage.indexOf("eight") > 0), "three cards with the same logo: one load");
// a box given to another channel meanwhile shows the last one
const reused = box();
U.TV.logoBox(reused, ch3);
U.TV.logoBox(reused, { id: "c|9", name: "Nine" });
await tick(40);
ok(reused.textContent === "Nine" && reused.style.backgroundImage === "", "a box drawn again for another channel: never the first one's logo");
// a channel card (Home, search): its class follows
const card = { style: { backgroundImage: "" }, textContent: "One", className: "card__logo card__logo--txt", classList: noClass };
U.TV.cardLogo(card, ch6, " card__logo--txt");
await tick(20);
ok(card.className === "card__logo" && card.textContent === "" && card.style.backgroundImage.indexOf("g6") > 0, "a channel card: the guide's logo, its letters gone");
const card2 = { style: { backgroundImage: "" }, textContent: "", className: "card__logo", classList: noClass };
U.TV.cardLogo(card2, ch5, " card__logo--txt is-long");
await tick(30);
ok(card2.className === "card__logo card__logo--txt is-long" && card2.textContent === "Five", "a channel card without any logo: its name in letters");
// a Stalker portal's logo missing from its 320 folder: its 160 one, as in 2.1
const st = { id: "c|10", name: "Ten", logo: "https://portal.example/misc/logos/320/ten.png" };
const S = drawTV({ tizen: true, works: (v) => v.indexOf("/160/") > 0, guide: {} }), bst = box();
S.TV.logoBox(bst, st);
await tick(40);
ok(bst.style.backgroundImage.indexOf("/160/ten.png") > 0, "a Stalker portal's other sizes still tried");
// another screen (Android, a computer): no helper relay, straight to the guide's logo
const P = drawTV({ tizen: false, works: (v) => /^https:/.test(v), guide: { "c|1": "https://iptv-epg.org/images/g1" } }), bp = box();
P.TV.logoBox(bp, ch1);
await tick(30);
ok(bp.style.backgroundImage.indexOf("g1") > 0 && !P.loads.some((v) => v.indexOf("/px?") > 0), "not Samsung or LG: no relay, the guide's logo");
// the helper not answering: the guide's logo, no relay tried
const Q = drawTV({ tizen: true, helperDown: true, works: (v) => /^https:/.test(v), guide: { "c|1": "https://iptv-epg.org/images/g1" } }), bq = box();
Q.TV.logoBox(bq, ch1);
await tick(30);
ok(bq.style.backgroundImage.indexOf("g1") > 0 && !Q.loads.some((v) => v.indexOf("/px?") > 0), "the helper down: no relay, the guide's logo");
// prefetch (Live TV's next cards): the same single load
const R = drawTV({ tizen: true, works: tizenWorks, guide: {} }), br = box();
R.TV.prefetchLogo(ch1.logo);
R.TV.prefetchLogo(ch1.logo);
await tick(30);
R.TV.logoBox(br, ch1);
ok(R.loads.length === 2 && br.style.backgroundImage.indexOf(RELAY) > 0, "fetched before its card: shown at once, nothing loaded again");

/* ---------- 5. (2.5.7, #84) an LG TV, which Imgur refuses by its browser's name; a channel you renamed ---------- */
// Imgur's pictures through the helper from the start; another server's straight, through the helper only if it fails there
const lgWorks = (v) => (v.indexOf(RELAY) === 0 ? !/gone/.test(decodeURIComponent(v)) : /^https:/.test(v) && !/imgur|picky|gone/.test(v));
const L = drawTV({ webos: true, works: lgWorks, guide: { "l|1": "https://i.imgur.com/WBRh4FJ.jpeg", "l|2": "https://upload.wikimedia.org/a.png", "l|3": "https://picky.example/b.png" } });
const lb = [box(), box(), box(), box()];
L.TV.logoBox(lb[0], { id: "l|1", name: "Hindi Hits" });
await tick(30);
ok(lb[0].style.backgroundImage === 'url("' + RELAY + encodeURIComponent("https://i.imgur.com/WBRh4FJ.jpeg") + '")' && L.loads.length === 1, "LG, a logo on Imgur: through the helper at once, never asked straight (" + L.loads.length + " loads)");
L.TV.logoBox(lb[1], { id: "l|2", name: "Two" });
L.TV.logoBox(lb[2], { id: "l|3", name: "Three" });
await tick(40);
ok(lb[1].style.backgroundImage === 'url("https://upload.wikimedia.org/a.png")', "LG, another server's: straight");
ok(lb[2].style.backgroundImage.indexOf(RELAY) > 0, "LG, one that refuses the TV: through the helper");
for (let i = 0; i < 4; i++) L.TV.logoBox(box(), { id: "g|" + i, name: "G", logo: "https://dead.example/gone" + i + ".png" });
await tick(60);
const l0 = L.loads.length;
L.TV.logoBox(box(), { id: "g|9", name: "G", logo: "https://dead.example/gone9.png" });
await tick(40);
ok(L.loads.length === l0 + 1, "a server whose pictures are gone: after three, no longer asked twice (" + (L.loads.length - l0) + ")");
const LD = drawTV({ webos: true, helperDown: true, works: (v) => /^https:/.test(v), guide: { "l|1": "https://i.imgur.com/a.png" } }), ld = box();
LD.TV.logoBox(ld, { id: "l|1", name: "One" });
await tick(30);
ok(ld.style.backgroundImage === 'url("https://i.imgur.com/a.png")', "LG without its helper: straight, as before");
// renamed: your name is asked first, the provider's last
const named = {}, NS = {}, seenQ = [];
const byName = async (p, body) => { seenQ.push(JSON.parse(JSON.stringify(body.q))); const out = { logos: {} }; Object.keys(body.q).forEach((c) => { out.logos[c] = {}; body.q[c].forEach((k) => { if (k === "hindihits") out.logos[c][k] = "https://i.imgur.com/hits.png"; if (k === "prov99") out.logos[c][k] = "https://x.example/wrong.png"; }); }); return out; };
const Y = appTV(NS, byName, { chanNames: named }), yc = { id: "y|1", name: "PROV 77", cname: "PROV 77", cat: "fr" };
Y.TV.data.channel = (id) => (id === "y|1" ? yc : null);
await want(Y, yc);
ok(got["y|1"] === "" && Y.TV.epg.namesChanged() === 0, "a name no guide has: none");
named["y|1"] = "Hindi Hits"; yc.orig = "PROV 77"; yc.name = "Hindi Hits";
ok(Y.TV.epg.namesChanged() === 1, "renamed: what was kept for it is forgotten");
await want(Y, yc);
ok(got["y|1"] === "https://i.imgur.com/hits.png" && yc.logo === "https://i.imgur.com/hits.png", "renamed: the logo of your name: " + got["y|1"]);
ok(seenQ[seenQ.length - 1].fr && seenQ[seenQ.length - 1].fr.indexOf("hindihits") < seenQ[seenQ.length - 1].fr.indexOf("prov77"), "your name before the provider's: " + JSON.stringify(seenQ[seenQ.length - 1].fr));
await tick(30);
ok(NS.glogos.n && NS.glogos.n["y|1"] === "Hindi Hits" && Y.TV.epg.namesChanged() === 0, "kept with the name it was found with");
// the next start with the same name: from the storage; renamed on another screen meanwhile: asked again
const Y2 = appTV(NS, byName, { chanNames: named }), y2 = { id: "y|1", name: "Hindi Hits", orig: "PROV 77", cname: "PROV 77", cat: "fr" }, q0n = seenQ.length;
await want(Y2, y2);
ok(got["y|1"] === "https://i.imgur.com/hits.png" && seenQ.length === q0n, "next start: from the storage");
const Y3 = appTV(NS, byName, { chanNames: { "y|1": "PROV 99" } }), y3 = { id: "y|1", name: "PROV 99", orig: "PROV 77", cname: "PROV 77", cat: "fr" };
await want(Y3, y3);
ok(got["y|1"] === "https://x.example/wrong.png" && seenQ.length > q0n, "renamed elsewhere since: looked for again");
// its own name given back
delete named["y|1"]; delete yc.orig; yc.name = "PROV 77";
ok(Y.TV.epg.namesChanged() === 1 && !yc.logo, "its provider's name given back: the logo found with yours goes");

console.log(n + " checks, " + (bad ? bad + " FAILED" : "all good"));
process.exit(bad ? 1 : 0);

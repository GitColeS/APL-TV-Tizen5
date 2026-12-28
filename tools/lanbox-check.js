/* node tools/lanbox-check.js: the phone pages' lock (lanBox, in app/js/helper.js and app/service/service.js), checked
   against OpenSSL (Node's crypto) and the RFCs' own examples, then the box itself: what a listener on the Wi-Fi sees,
   a changed box, another key, a big playlist. */
const nc = require("crypto"), fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
function lanBoxOf(file) {
    const m = /^( *)function lanBox\(\) \{\n[\s\S]*?^\1\}$/m.exec(fs.readFileSync(path.join(root, file), "utf8"));
    if (!m) throw new Error("no lanBox in " + file);
    return new Function(m[0] + "; return lanBox;")();
}
const B = lanBoxOf("app/js/helper.js")(), S = lanBoxOf("app/service/service.js")();
let bad = 0, n = 0;
function ok(c, m) { n++; if (!c) { bad++; console.log("FAIL " + m); } }
const hex = (u) => Buffer.from(u).toString("hex");
// RFC 4231 test case 1 and 2
ok(hex(B.hmac(Buffer.alloc(20, 0x0b), [Buffer.from("Hi There")])) === "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7", "RFC 4231 case 1");
ok(hex(B.hmac(Buffer.from("Jefe"), [Buffer.from("what do ya want for nothing?")])) === "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843", "RFC 4231 case 2");
ok(hex(B.hmac(Buffer.alloc(131, 0xaa), [Buffer.from("Test Using Larger Than Block-Size Key - Hash Key First")])) === "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54", "RFC 4231 case 6 (long key)");
// RFC 8439 2.4.2: the sunscreen
const key = Buffer.from([...Array(32).keys()]), nonce = Buffer.from("000000000000004a00000000", "hex");
const sun = Buffer.from("Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.");
ok(hex(B.chacha(key, nonce, 1, sun)).startsWith("6e2e359a2568f98041ba0728dd0d6981e97e7aec1d4360c20a27afccfd9fae0bf91b65c5524733ab8f593dabcd62b3571639d624e65152ab8f530c359f0861d807ca0dbf500d6a6156a38e088a22b65e52bc514d16ccf806818ce91ab77937365af90bbf74a35be6b40b8eedf2785e42874d"), "RFC 8439 2.4.2");
// random sizes against OpenSSL
for (let i = 0; i < 400; i++) {
    const len = i < 300 ? i : Math.floor(Math.random() * 200000);
    const k = nc.randomBytes(32), nn = nc.randomBytes(12), d = nc.randomBytes(len), ctr = (Math.random() * 1000) | 0;
    const iv = Buffer.concat([Buffer.from(new Uint32Array([ctr]).buffer), nn]);
    const c = nc.createCipheriv("chacha20", k, iv), want = Buffer.concat([c.update(d), c.final()]);
    ok(Buffer.from(B.chacha(k, nn, ctr, d)).equals(want), "chacha20 len " + len);
    const hk = nc.randomBytes(i % 130), cut = Math.floor(len / 3);
    ok(hex(B.hmac(hk, [d.subarray(0, cut), d.subarray(cut)])) === nc.createHmac("sha256", hk).update(d).digest("hex"), "hmac len " + len + " key " + hk.length);
    ok(hex(B.sha256(d)) === nc.createHash("sha256").update(d).digest("hex"), "sha256 len " + len);
}
// the box
const K = B.newKey();
ok(B.isKey(K) && K.length === 43 && /^[A-Za-z0-9_-]+$/.test(K), "a key: 43 characters of an address");
const text = JSON.stringify({ type: "xtream", server: "http://exemple.com:8080", user: "jean", pass: "mot de passe é 🎬", tmdb: "abc" });
const box = B.seal(K, "submit", text);
ok(B.open(K, "submit", box) === text, "seal then open");
ok(box.indexOf("jean") < 0 && Buffer.from(box.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("latin1").indexOf("jean") < 0, "nothing readable in the box");
ok(B.open(K, "edit-save", box) === null, "another label: refused");
ok(B.open(B.newKey(), "submit", box) === null, "another key: refused");
const flip = (s, at) => s.slice(0, at) + (s[at] === "A" ? "B" : "A") + s.slice(at + 1);
let refused = 0;
for (let at = 0; at < box.length - 1; at += 3) if (B.open(K, "submit", flip(box, at)) === null) refused++;
ok(refused === Math.ceil((box.length - 1) / 3), "a changed box: always refused (" + refused + ")");
ok(B.seal(K, "submit", text) !== box, "the same text twice: two different boxes");
ok(B.open(K, "submit", "") === null && B.open(K, "submit", "!!!") === null && B.open("short", "submit", box) === null, "rubbish: refused, no error");
// a big playlist for the editor: time it
const big = JSON.stringify({ chans: Array.from({ length: 40000 }, (_, i) => [i, "Chaîne " + i + " HD", "Catégorie " + (i % 300), "Chaine " + i]) });
let t = Date.now(); const bb = B.seal(K, "edit-data", big); const ts = Date.now() - t;
t = Date.now(); const back = B.open(K, "edit-data", bb); const to = Date.now() - t;
ok(back === big, "a big playlist (" + (big.length / 1e6).toFixed(1) + " MB) comes back whole");
console.log("big playlist " + (big.length / 1e6).toFixed(1) + " MB: seal " + ts + " ms, open " + to + " ms");
// the phone's page (service.js) and the app (helper.js) open each other's boxes
const both = B.seal(K, "submit", text);
ok(S.open(K, "submit", both) === text && B.open(K, "submit", S.seal(K, "submit", text)) === text, "the page's lock and the app's: the same");
console.log(n + " checks, " + (bad ? bad + " FAILED" : "all good"));
process.exit(bad ? 1 : 0);

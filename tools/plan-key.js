// node tools/plan-key.js : the key that signs a Supporter's status (ECDSA P-256), made once.
// The private key stays on this PC (%APPDATA%\APL-Account\plan-signing-key.pem, never in the repository: keep a copy
// somewhere safe, like the update key). The account server signs with it: its secret PLAN_KEY is the key's base64
// PKCS#8 (written next to it in plan-key-for-cloudflare.txt, to paste in Cloudflare yourself). The apps carry the
// public key (js/account.js PLAN_PUB) and check each status with it, so a status written by hand is never taken.
// Run again: it only prints what comes from the key already there.
const crypto = require("crypto"), fs = require("fs"), path = require("path");
const dir = path.join(process.env.APPDATA || ".", "APL-Account"), file = path.join(dir, "plan-signing-key.pem");
if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true });
    const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
    fs.writeFileSync(file, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
    console.log("new key made: " + file);
}
const priv = crypto.createPrivateKey(fs.readFileSync(file));
const pub = crypto.createPublicKey(priv).export({ type: "spki", format: "der" }).toString("base64");
fs.writeFileSync(path.join(dir, "plan-key-for-cloudflare.txt"), priv.export({ type: "pkcs8", format: "der" }).toString("base64") + "\n", { mode: 0o600 });
fs.writeFileSync(path.join(dir, "plan-public-key.txt"), pub + "\n");
console.log("public key (base64 SPKI, js/account.js PLAN_PUB): " + pub);
console.log("the server's secret PLAN_KEY: " + path.join(dir, "plan-key-for-cloudflare.txt"));

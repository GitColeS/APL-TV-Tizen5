// node tools/update-key.js : APL TV's update signing key (ECDSA P-256), made once.
// The private key stays on this PC (%APPDATA%\APL-Update\update-signing-key.pem, never in the repository: keep a
// copy somewhere safe, like the Samsung certificate). Prints the public key the apps carry (service.js, Bt/Updater
// Java, js/updater.js). Run again: it only prints the public key of the key already there.
const crypto = require("crypto"), fs = require("fs"), path = require("path");
const dir = path.join(process.env.APPDATA || ".", "APL-Update"), file = path.join(dir, "update-signing-key.pem");
if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true });
    const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
    fs.writeFileSync(file, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
    console.log("new key made: " + file);
}
const pub = crypto.createPublicKey(fs.readFileSync(file));
const der = pub.export({ type: "spki", format: "der" }).toString("base64");
console.log("public key (base64 SPKI): " + der);
fs.writeFileSync(path.join(dir, "update-public-key.txt"), der + "\n");

// node tools/sign-update.js [--base <url>] : the signed list of what an update installs by itself, made at each release.
//   app/update.json : the version, and for each installed part its file, size and SHA-256
//                     (service: Samsung's helper service; android: the .apk; webos: the .ipk, from dist/ when built)
//   app/update.sig  : the ECDSA P-256 signature of update.json's exact bytes (base64, DER), with the key of
//                     tools/update-key.js (%APPDATA%\APL-Update). The TVs refuse anything it does not sign.
// --base: where the .apk and .ipk are downloaded from (default: this version's GitHub release); a test points it to the PC.
const crypto = require("crypto"), fs = require("fs"), path = require("path");
const root = path.join(__dirname, ".."), app = path.join(root, "app"), dist = path.join(root, "dist");
const keyFile = path.join(process.env.APPDATA || ".", "APL-Update", "update-signing-key.pem");
if (!fs.existsSync(keyFile)) { console.error("no signing key: run node tools/update-key.js once (and keep a copy of the key)"); process.exit(1); }
const ver = JSON.parse(fs.readFileSync(path.join(app, "version.json"), "utf8")).version;
const ai = process.argv.indexOf("--base"), base = ai > 0 ? process.argv[ai + 1].replace(/\/$/, "") : "https://github.com/Knikt/APL-TV/releases/download/v" + ver;
function part(file) { const b = fs.readFileSync(file); return { size: b.length, sha256: crypto.createHash("sha256").update(b).digest("hex") }; }
const parts = ver.split(".").map(Number), code = parts[0] * 10000 + parts[1] * 100 + parts[2];
const m = { version: ver, made: new Date().toISOString() };
m.service = Object.assign({ version: ver, file: "service/service.js" }, part(path.join(app, "service", "service.js")));
// (2.0.1) the release's .apk has one fixed name (.github/workflows/release.yml): read from dist/ as the release has it
// (gh release download v<version> -p apl-tv-android.apk -D dist), or this PC's own build of the version
const apk = ["apl-tv-android.apk", "apl-tv-v" + ver + "-android.apk", "apl-tv-v" + ver + "-dev.apk"].map(n => path.join(dist, n)).filter(fs.existsSync)[0];
if (apk) m.android = Object.assign({ version: ver, code: code, url: base + "/apl-tv-android.apk" }, part(apk));
const ipk = path.join(dist, "apl-tv-v" + ver + "-lg-webos.ipk");
if (fs.existsSync(ipk)) m.webos = Object.assign({ version: ver, url: base + "/apl-tv-v" + ver + "-lg-webos.ipk" }, part(ipk));
// (2.5.8) LG: the same app drawn in 3840 x 2160 (Settings > Display > Interface Resolution)
const ipk4k = path.join(dist, "apl-tv-v" + ver + "-lg-webos-4k.ipk");
if (fs.existsSync(ipk4k)) m.webos4k = Object.assign({ version: ver, url: base + "/apl-tv-v" + ver + "-lg-webos-4k.ipk" }, part(ipk4k));
// (#178) Windows: the installer the app downloads and runs (desktop/winupdate.js), the release's own:
// gh release download v<version> -p APL-TV-Setup.exe -D dist/win
const setup = path.join(dist, "win", "APL-TV-Setup.exe");
if (fs.existsSync(setup)) m.windows = Object.assign({ version: ver, url: base + "/APL-TV-Setup.exe" }, part(setup));
// (2.4.6) Fire TV's own list: the only Android devices without Play Protect (app/js/updater.js apkList). The release's .apk:
// gh release download v<version> -p apl-tv-android.apk -D dist/fire
const fire = path.join(dist, "fire", "apl-tv-android.apk");
if (fs.existsSync(fire)) {
    const ft = JSON.stringify({ version: ver, made: m.made, android: Object.assign({ version: ver, code: code, url: base + "/apl-tv-android.apk" }, part(fire)) }, null, 1) + "\n";
    fs.writeFileSync(path.join(app, "update-fire.json"), ft);
    fs.writeFileSync(path.join(app, "update-fire.sig"), crypto.sign("sha256", Buffer.from(ft, "utf8"), { key: fs.readFileSync(keyFile), dsaEncoding: "der" }).toString("base64") + "\n");
    console.log("update-fire.json signed: " + ver);
}
const text = JSON.stringify(m, null, 1) + "\n";
const sig = crypto.sign("sha256", Buffer.from(text, "utf8"), { key: fs.readFileSync(keyFile), dsaEncoding: "der" }).toString("base64");
fs.writeFileSync(path.join(app, "update.json"), text);
fs.writeFileSync(path.join(app, "update.sig"), sig + "\n");
console.log("update.json signed: " + ver + " (service" + (m.android ? ", android" : "") + (m.webos ? ", webos" : "") + (m.webos4k ? ", webos4k" : "") + (m.windows ? ", windows" : "") + ")");

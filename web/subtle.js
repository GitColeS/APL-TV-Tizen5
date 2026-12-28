/* APL TV on the web: crypto.subtle for a page served over http (http://web.aplsuite.com), where browsers leave it out
   (it is only given to https pages). Only what js/account.js asks for, with the browser's own calls and answers
   (Web Crypto): SHA-256, PBKDF2 with SHA-256, AES-GCM, ECDSA P-256 (verify only), ECDH P-256 to an AES-GCM key.
   The noble libraries (MIT, audited) do the work; web/build.js makes vendor/subtle.js of it (esbuild), for the web
   version only. Random numbers come from the browser (crypto.getRandomValues, given to every page).
   js/account.js takes it as window.APLSubtle when crypto.subtle is missing. */
import { p256 } from "@noble/curves/nist";
import { sha256 } from "@noble/hashes/sha2";
import { pbkdf2Async } from "@noble/hashes/pbkdf2";
import { gcm } from "@noble/ciphers/aes";

function u8(x) {
    if (x instanceof Uint8Array) return x;
    if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
    if (x instanceof ArrayBuffer) return new Uint8Array(x);
    throw err("DataError", "not bytes");
}
// a copy of its own, as Web Crypto gives (an ArrayBuffer)
function out(a) { return a.buffer.slice(a.byteOffset, a.byteOffset + a.byteLength); }
function err(name, msg) { const e = new Error(msg); e.name = name; return e; }
function nameOf(alg) { return String(typeof alg === "string" ? alg : alg && alg.name || "").toUpperCase(); }
function b64u(a) { let s = ""; for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function unb64u(s) { s = String(s).replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }

// a key as Web Crypto shows one (type, algorithm, extractable, usages); its bytes kept out of sight
const BYTES = new WeakMap();
function key(type, algorithm, bytes, extractable, usages) {
    const k = Object.freeze({ type, algorithm: Object.freeze(algorithm), extractable: !!extractable, usages: Object.freeze((usages || []).slice()) });
    BYTES.set(k, bytes);
    return k;
}
function bytesOf(k, alg) {
    const b = k && BYTES.get(k);
    if (!b || (alg && nameOf(k.algorithm) !== alg)) throw err("InvalidAccessError", "not a key for " + alg);
    return b;
}
function point(bytes) { p256.ProjectivePoint.fromHex(bytes).assertValidity(); return bytes; }
function aesKey(bytes) { if (![16, 24, 32].includes(bytes.length)) throw err("DataError", "AES key length"); return bytes; }

function run(fn) { return new Promise((ok) => ok(fn())); }

const subtle = {
    digest(alg, data) {
        return run(() => {
            if (nameOf(alg) !== "SHA-256") throw err("NotSupportedError", "only SHA-256");
            return out(sha256(u8(data)));
        });
    },
    importKey(format, data, alg, extractable, usages) {
        return run(() => {
            const n = nameOf(alg);
            if (format === "raw" && n === "PBKDF2") return key("secret", { name: "PBKDF2" }, u8(data).slice(), false, usages);
            if (format === "raw" && n === "AES-GCM") { const b = aesKey(u8(data).slice()); return key("secret", { name: "AES-GCM", length: b.length * 8 }, b, extractable, usages); }
            if (format === "spki" && (n === "ECDSA" || n === "ECDH")) {
                // P-256's SubjectPublicKeyInfo: 26 bytes of header, then the uncompressed point (04 x y)
                const d = u8(data);
                if (d.length !== 91 || d[26] !== 4) throw err("DataError", "not a P-256 public key");
                return key("public", { name: n, namedCurve: "P-256" }, point(d.slice(26)), extractable, usages);
            }
            if (format === "jwk" && (n === "ECDH" || n === "ECDSA")) {
                if (!data || data.kty !== "EC" || data.crv !== "P-256" || data.d) throw err("DataError", "not a P-256 public key");
                const x = unb64u(data.x), y = unb64u(data.y);
                if (x.length !== 32 || y.length !== 32) throw err("DataError", "not a P-256 public key");
                const p = new Uint8Array(65); p[0] = 4; p.set(x, 1); p.set(y, 33);
                return key("public", { name: n, namedCurve: "P-256" }, point(p), extractable, usages);
            }
            throw err("NotSupportedError", format + " " + n);
        });
    },
    exportKey(format, k) {
        return run(() => {
            if (!k.extractable) throw err("InvalidAccessError", "not extractable");
            const n = nameOf(k.algorithm), b = bytesOf(k);
            if (format === "jwk" && k.type === "public" && (n === "ECDH" || n === "ECDSA")) return { kty: "EC", crv: "P-256", x: b64u(b.slice(1, 33)), y: b64u(b.slice(33, 65)), ext: true, key_ops: k.usages.slice() };
            if (format === "raw" && k.type === "public") return out(b);
            if (format === "raw" && n === "AES-GCM") return out(b);
            throw err("NotSupportedError", format + " " + n);
        });
    },
    generateKey(alg, extractable, usages) {
        return run(() => {
            const n = nameOf(alg);
            if ((n !== "ECDH" && n !== "ECDSA") || alg.namedCurve !== "P-256") throw err("NotSupportedError", n);
            const priv = p256.utils.randomPrivateKey(), pub = p256.getPublicKey(priv, false);
            // as Web Crypto does: the public key always extractable, the private one as asked
            return {
                privateKey: key("private", { name: n, namedCurve: "P-256" }, priv, extractable, usages),
                publicKey: key("public", { name: n, namedCurve: "P-256" }, pub, true, n === "ECDSA" ? ["verify"] : [])
            };
        });
    },
    deriveBits(alg, base, length) {
        const n = nameOf(alg);
        if (n === "PBKDF2") {
            return run(() => {
                if (nameOf(alg.hash) !== "SHA-256") throw err("NotSupportedError", "PBKDF2 with SHA-256 only");
                if (!(length > 0) || length % 8) throw err("OperationError", "length");
                return bytesOf(base, "PBKDF2");
            }).then((pw) => pbkdf2Async(sha256, pw, u8(alg.salt), { c: alg.iterations, dkLen: length / 8, asyncTick: 20 })).then(out);
        }
        if (n === "ECDH") return run(() => out(shared(alg, base).slice(0, (length || 256) / 8)));
        return Promise.reject(err("NotSupportedError", n));
    },
    deriveKey(alg, base, derived, extractable, usages) {
        return run(() => {
            if (nameOf(alg) !== "ECDH" || nameOf(derived) !== "AES-GCM") throw err("NotSupportedError", nameOf(alg) + " to " + nameOf(derived));
            const len = (derived.length || 256) / 8;
            // Web Crypto's ECDH: the shared point's x, its first bits as the AES key
            return key("secret", { name: "AES-GCM", length: len * 8 }, aesKey(shared(alg, base).slice(0, len)), extractable, usages);
        });
    },
    encrypt(alg, k, data) {
        return run(() => {
            if (nameOf(alg) !== "AES-GCM") throw err("NotSupportedError", nameOf(alg));
            if (alg.tagLength && alg.tagLength !== 128) throw err("NotSupportedError", "tag length");
            return out(gcm(bytesOf(k, "AES-GCM"), u8(alg.iv), alg.additionalData ? u8(alg.additionalData) : undefined).encrypt(u8(data)));
        });
    },
    decrypt(alg, k, data) {
        return run(() => {
            if (nameOf(alg) !== "AES-GCM") throw err("NotSupportedError", nameOf(alg));
            try { return out(gcm(bytesOf(k, "AES-GCM"), u8(alg.iv), alg.additionalData ? u8(alg.additionalData) : undefined).decrypt(u8(data))); }
            catch (e) { if (e && e.name === "InvalidAccessError") throw e; throw err("OperationError", "decryption failed"); }
        });
    },
    verify(alg, k, sig, data) {
        return run(() => {
            if (nameOf(alg) !== "ECDSA" || nameOf(alg.hash) !== "SHA-256") throw err("NotSupportedError", "ECDSA with SHA-256 only");
            const pub = bytesOf(k, "ECDSA"), s = u8(sig);
            if (s.length !== 64) return false;
            // Web Crypto's signatures: r and s side by side (64 bytes), any s (not only the low half)
            try { return p256.verify(s, sha256(u8(data)), pub, { prehash: false, lowS: false, format: "compact" }); } catch (e) { return false; }
        });
    }
};
function shared(alg, priv) {
    const mine = bytesOf(priv, "ECDH"), theirs = alg && alg.public && bytesOf(alg.public, "ECDH");
    if (priv.type !== "private" || !theirs) throw err("InvalidAccessError", "ECDH needs a private key and a public key");
    return p256.getSharedSecret(mine, theirs, true).slice(1);           // 02/03 + x: x
}

window.APLSubtle = subtle;

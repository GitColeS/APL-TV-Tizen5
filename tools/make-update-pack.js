/* The update TVs download by themselves (app/js/updater.js), lighter (#163).

   A downloaded version is kept in the page's storage: 5.2 million characters at most on Chromium, shared with the
   favorites and the settings. Versions before 2.4 keep the files as they come, comments included (5.1 million
   characters for 2.4.2: refused, "not enough space on the screen", crash report #319); later ones take the comments
   out (4 million).

   Run in the public repository once the release's files are made (the packages keep the readable files), by
   tools/push-update.sh, which sends it in two times:
       node tools/make-update-pack.js [folder of the repository] [--files]
   (2.4.6) GitHub goes on giving a changed file's old text for some 5 minutes: a TV that updated right then got new and
   old files together (seen at 2.4.5: version 2.4.5 with 2.4.4's app.js). So each version's light files have a name of
   their own (app.2-4-6.min.js), --files writes them without naming them in version.json yet, and version.json, sent
   later, says what each file must be (sums), which js/updater.js checks.
   Writes, in app/js: each script without its comments and spaces (<name>.min.js), the languages in one file
   (langs.min.js: each English text once, packed), and app/version.json naming them. The styles keep their
   names: js/boot.js turns the installed ones off by their name. Every file is read again and compared before
   anything is written. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), zlib = require("zlib");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const APP = path.join(ROOT, "app"), read = (p) => fs.readFileSync(path.join(APP, p), "utf8");

// the same function the screens use (app/js/updater.js slimText)
const up = read("js/updater.js"), from = up.indexOf("    function slimText"), to = up.indexOf("    function slim(bundle)");
if (from < 0 || to < 0) throw new Error("slimText not found in app/js/updater.js");
const slimText = vm.runInNewContext("(" + up.slice(from, to).trim() + ")");
const sf = up.indexOf("    function sumOf"), st = up.indexOf("    /* sumOf's end */");
if (sf < 0 || st < 0) throw new Error("sumOf not found in app/js/updater.js");
const sumOf = vm.runInNewContext("(" + up.slice(sf, st).trim() + ")");
const FILES_ONLY = process.argv.includes("--files");

const v = JSON.parse(read("version.json"));
if (v.scripts.some((s) => /\.min\.js$/.test(s))) throw new Error("app/version.json already names the light files: run tools/make-build.py first");

/* (2.5.1, #184) The spaces around the signs go too, a sixth of the code; names, order and texts stay, and a line stays
   short, so that a report's line number still points at the place. APL_MODULES: where esbuild is, when this runs in a
   fresh copy of the public repository (tools/push-update.sh) */
const esbuild = require(path.join(process.env.APL_MODULES || path.join(ROOT, "web", "node_modules"), "esbuild"));
const TIGHT = { minifyWhitespace: true, charset: "utf8", legalComments: "none", target: "es5" };      // (es5: { i: i } stays so, a TV of 2016 reads no { i })
const oneLine = (text) => esbuild.transformSync(text, TIGHT).code;
/* the lines: a new one only where the source had one (its source map says so). Not esbuild's lineLimit: it cuts inside
   texts, with a backslash, and a screen that trims its lines then lost a space of the text */
function squeeze(text) {
    const r = esbuild.transformSync(text, Object.assign({ sourcemap: "external" }, TIGHT)), code = r.code, from = text.split("\n");
    const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", first = JSON.parse(r.map).mappings.split(";")[0];
    let col = 0, line = 0, at = 0, out = "", done = 0;
    first.split(",").forEach((seg) => {
        const n = []; let x = 0, sh = 0;
        for (const ch of seg) { const d = B64.indexOf(ch); x |= (d & 31) << sh; if (d & 32) sh += 5; else { n.push(x & 1 ? -(x >> 1) : x >> 1); x = sh = 0; } }
        col += n[0]; if (n.length < 4) return;
        line += n[2]; at += n[3];
        if (col - done < 120 || /\S/.test(from[line].slice(0, at))) return;
        if (/(^|[^\w$.])(return|throw|break|continue)\s*$/.test(code.slice(Math.max(0, col - 12), col)) || /^(\+\+|--)/.test(code.slice(col, col + 2))) return;
        out += code.slice(done, col) + "\n"; done = col;
    });
    return out + code.slice(done);
}

const EXT = "." + String(v.version).replace(/[^\d]+/g, "-") + ".min.js";      // app.2-4-6.min.js

// ---------- the languages ----------
const langs = v.scripts.filter((s) => /^js\/lang-\w+\.js$/.test(s)), tables = {};
langs.forEach((s) => {
    const w = {};
    vm.runInNewContext(read(s), { window: w });
    const names = Object.keys(w);
    if (names.length !== 1 || !/^TV_LANG_[A-Z]+$/.test(names[0])) throw new Error(s + " gives " + names.join(", "));
    tables[names[0]] = w[names[0]];
});
const keys = [], at = new Map();
Object.values(tables).forEach((t) => Object.keys(t).forEach((k) => { if (!at.has(k)) { at.set(k, keys.length); keys.push(k); } }));
/* (2.5.1, #184) The eight languages took 1.25 of the 5.2 million characters, and 2.5.0's update 4.9 of them: a screen with
   many things of its own had no room left ("The screen's storage is full"). Each one is now packed (deflate, then 14 bits
   in each character, U+4E00 and up: the storage counts characters), and only the language in use is read: the others
   stay packed, English reads none. unpack is written into the file: ES5, for the oldest screens. */
function unpack(s) {
    var n = 0, hold = 0, bits = 0, out = new Uint8Array(s.length * 7), size = 0, last, type, i, j, k, c, len, dist, L, D, nl, nd, nc, a, r, fl, fd, text = "";
    var LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258],
        LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0],
        DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577],
        DX = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13],
        OR = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
    function get(k) {
        while (bits < k) { hold |= (s.charCodeAt(n++) - 19968) << bits; bits += 14; }
        var v = hold & ((1 << k) - 1);
        hold >>>= k; bits -= k;
        return v;
    }
    function more(k) { var o = out; out = new Uint8Array(o.length * 2 + k); out.set(o); }
    function tree(l) {                                   // how many codes of each length, and the symbols in their order
        var count = [], at = [0, 0], sym = [], x;
        for (x = 0; x < 16; x++) count[x] = 0;
        for (x = 0; x < l.length; x++) count[l[x]]++;
        count[0] = 0;
        for (x = 1; x < 15; x++) at[x + 1] = at[x] + count[x];
        for (x = 0; x < l.length; x++) if (l[x]) sym[at[l[x]]++] = x;
        /* (3.0) the codes of 9 bits or less, nearly all of them: read in one go (their bits come the other way round) */
        var fast = [], code = 0, i = 0, y, b, v;
        for (x = 0; x < 512; x++) fast[x] = 0;
        for (x = 1; x < 10; x++) {
            for (y = 0; y < count[x]; y++, code++) {
                for (v = 0, b = 0; b < x; b++) v |= (code >> b & 1) << (x - 1 - b);
                for (; v < 512; v += 1 << x) fast[v] = sym[i] << 4 | x;
                i++;
            }
            code <<= 1;
        }
        return [count, sym, fast];
    }
    function next(t) {
        var code = 0, first = 0, index = 0, x, m;
        while (bits < 9) { hold |= (s.charCodeAt(n++) - 19968) << bits; bits += 14; }
        x = t[2][hold & 511];
        if (x) { hold >>>= x & 15; bits -= x & 15; return x >> 4; }
        for (x = 1; x < 16; x++) {
            code |= get(1); m = t[0][x];
            if (code - m < first) return t[1][index + code - first];
            index += m; first = (first + m) << 1; code <<= 1;
        }
        throw new Error("texts: a code is not known");
    }
    do {
        last = get(1); type = get(2);
        if (type !== 2) throw new Error("texts: a block is not known");
        nl = get(5) + 257; nd = get(5) + 1; nc = get(4) + 4;
        for (a = [], i = 0; i < 19; i++) a[OR[i]] = i < nc ? get(3) : 0;
        L = tree(a);
        for (a = []; a.length < nl + nd;) {
            c = next(L);
            if (c < 16) { a.push(c); continue; }
            r = c === 16 ? a[a.length - 1] : 0;
            for (k = c === 16 ? 3 + get(2) : c === 17 ? 3 + get(3) : 11 + get(7); k > 0; k--) a.push(r);
        }
        L = tree(a.slice(0, nl)); D = tree(a.slice(nl));
        fl = L[2]; fd = D[2];
        for (;;) {
            // (3.0) next() and get() written out here: this loop is nearly all of the time
            while (bits < 15) { hold |= (s.charCodeAt(n++) - 19968) << bits; bits += 14; }
            c = fl[hold & 511];
            if (c) { hold >>>= c & 15; bits -= c & 15; c >>= 4; } else c = next(L);
            if (c < 256) { if (size === out.length) more(1); out[size++] = c; continue; }
            if (c === 256) break;
            c -= 257; len = LB[c] + (LX[c] ? get(LX[c]) : 0);
            while (bits < 9) { hold |= (s.charCodeAt(n++) - 19968) << bits; bits += 14; }
            c = fd[hold & 511];
            if (c) { hold >>>= c & 15; bits -= c & 15; c >>= 4; } else c = next(D);
            dist = DB[c] + (DX[c] ? get(DX[c]) : 0);
            if (size + len > out.length) more(len);
            for (j = size - dist, k = size + len; size < k;) out[size++] = out[j++];
        }
    } while (!last);
    try { if (typeof TextDecoder === "function") return new TextDecoder("utf-8").decode(out.subarray(0, size)); } catch (e) {}
    for (a = [], i = 0; i < size;) {                      // UTF-8, on a screen without TextDecoder
        c = out[i++];
        if (c > 239) { c = ((c & 7) << 18 | (out[i++] & 63) << 12 | (out[i++] & 63) << 6 | out[i++] & 63) - 65536; a.push(55296 + (c >> 10), 56320 + (c & 1023)); }
        else a.push(c < 128 ? c : c < 224 ? (c & 31) << 6 | out[i++] & 63 : (c & 15) << 12 | (out[i++] & 63) << 6 | out[i++] & 63);
        if (a.length > 4000) { text += String.fromCharCode.apply(null, a); a = []; }
    }
    return text + String.fromCharCode.apply(null, a);
}
function pack(list) {
    return packText(list.join("\u0001"));
}
function packText(text) {
    const b = zlib.deflateRawSync(Buffer.from(text, "utf8"), { level: 9, memLevel: 9 });
    let s = "", hold = 0, bits = 0;
    for (const x of b) { hold |= x << bits; bits += 8; if (bits >= 14) { s += String.fromCharCode(19968 + (hold & 16383)); hold >>>= 14; bits -= 14; } }
    s += String.fromCharCode(19968 + (hold & 16383)) + "\u4e00\u4e00";           // (the last bits, and room to read past them)
    if (unpack(s) !== text) throw new Error("the texts are not the same once packed");
    return s;
}
if ([keys].concat(Object.values(tables).map((t) => Object.values(t))).some((l) => l.some((x) => typeof x !== "string" || /[\u0001\u0002]/.test(x)))) throw new Error("a text is not a text, or holds one of the pack's own marks");
const packed = "(function (w) {\nvar K = null, P = {\nK: \"" + pack(keys) + "\"" +
    Object.keys(tables).map((n) => ",\n" + n + ": \"" + pack(keys.map((k) => Object.prototype.hasOwnProperty.call(tables[n], k) ? tables[n][k] : "\u0002")) + "\"").join("") + "\n};\n" +
    squeeze(unpack.toString()) +
    "function table(n) { var o = {}, a = unpack(P[n]).split(\"\\u0001\"), i; K = K || unpack(P.K).split(\"\\u0001\"); for (i = 0; i < a.length; i++) if (a[i] !== \"\\u0002\") o[K[i]] = a[i]; return o; }\n" +
    "function put(n) { Object.defineProperty(w, n, { configurable: true, enumerable: true, get: function () { var o = table(n); Object.defineProperty(w, n, { configurable: true, enumerable: true, writable: true, value: o }); return o; } }); }\n" +
    "for (var n in P) if (n !== \"K\") put(n);\n" +
    // (3.0) a packed script: put in the page as js/boot.js does with a plain one, under its own name (a report's line)
    "w.TV_RUN = function (s, n) { var e = document.createElement(\"script\"); e.text = unpack(s) + \"\\n//# sourceURL=\" + n; document.body.appendChild(e); };\n})(window);\n";
{
    const w = {};
    vm.runInNewContext(slimText(packed, false), { window: w });
    Object.keys(tables).forEach((n) => {
        const a = Object.keys(tables[n]), b = Object.keys(w[n] || {});
        if (a.length !== b.length || a.some((k) => tables[n][k] !== w[n][k])) throw new Error(n + " is not the same once packed");
    });
}

// ---------- the scripts ----------
// (2.5) "scripts" is a TV's list, "phone_scripts" the whole one (the files only phones and computers load, tools/make-build.py PHONE_ONLY)
/* (3.0) The scripts packed like the languages: a fifth of their size, and 3.6 of the 3.7 million characters an update may
   take were used. Each one stays a file of its own, at its place in the list, and runs as soon as it is unpacked.
   PLAIN: what Home and a channel need at once, and the languages' own reader, are left as they are, so that an old TV's
   start is hardly longer (measured on a computer slowed 8 times: 2.08 s, 1.97 s with nothing packed). */
const PLAIN = /^js\/(clock|hant|i18n|rtl|keys\.local|core|ui|look|data|smart|titles|epg|meta|player|osd|live|home|app|helper|updater|crash|imgcache|motion|worlds|icons|nav)\.js$/;
const out = {}, scripts = [], phone = [], phoneAll = v.phone_scripts || v.scripts;
const named = {};
phoneAll.concat(v.scripts).forEach((s) => {
    if (named[s] !== undefined) return;
    if (langs.indexOf(s) >= 0) { out["js/langs" + EXT] = packed; named[s] = "js/langs" + EXT; return; }
    if (/\.local\./.test(s)) { named[s] = s; return; }              // only there on the maker's computer
    const name = s.replace(/\.js$/, EXT), text = squeeze(read(s));
    // what a screen keeps (js/updater.js takes line ends' spaces and comment lines out) must still be the same code
    if (oneLine(slimText(text, false)) !== oneLine(read(s))) throw new Error(name + " is not the same once kept on a screen");
    new vm.Script(text, { filename: name });
    out[name] = PLAIN.test(s) || text.length < 6000 ? text : "TV_RUN(\"" + packText(text) + "\", \"" + name + "\");\n";
    named[s] = name;
});
const mapList = (list, into) => list.forEach((s) => { if (langs.indexOf(s) >= 0 && s !== langs[0]) return; into.push(named[s]); });
mapList(v.scripts, scripts);
mapList(phoneAll, phone);

if (!FILES_ONLY) fs.readdirSync(path.join(APP, "js")).filter((f) => /\.min\.js$/.test(f)).forEach((f) => { if (!out["js/" + f]) fs.unlinkSync(path.join(APP, "js", f)); });
Object.keys(out).forEach((p) => fs.writeFileSync(path.join(APP, p), out[p]));
const sums = {};
phone.concat(scripts).concat(v.styles).filter((p) => !/\.local\./.test(p)).forEach((p) => { sums[p] = sumOf(out[p] || read(p)); });
const nv = Object.assign({}, v, { scripts, phone_scripts: phone, sums });
if (!FILES_ONLY) fs.writeFileSync(path.join(APP, "version.json"), JSON.stringify(nv, null, 1) + "\n");

const kept = (list, slim) => { const files = {}; list.filter((p) => !/\.local\./.test(p)).forEach((p) => { const t = out[p] || read(p); files[p] = slim ? slimText(t, /\.css$/.test(p)) : t; }); return JSON.stringify({ files, body: v.body, scripts: list }).length; };
console.log("update " + v.version + ": " + Object.keys(out).length + " light files, " + keys.length + " texts in " + langs.length + " languages");
console.log("kept on a screen: " + kept(v.scripts.concat(v.styles), true) + " -> " + kept(scripts.concat(v.styles), true) + " characters; before 2.4: " +
    kept(v.scripts.concat(v.styles), false) + " -> " + kept(scripts.concat(v.styles), false) + " (limit about 5200000)");
// (2.5.1, #184) the rest is for what people keep: never less than 1.5 million characters again
if (kept(scripts.concat(v.styles), true) > 3700000) throw new Error("this update leaves too little room on a screen");

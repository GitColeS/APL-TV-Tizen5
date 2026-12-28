/* node pack.js linux|win32|darwin [x64|arm64|universal]: the app ready to install, in ../dist.
   linux: dist/apl-tv-v<version>-linux-x64.tar.gz (a folder with the "apl-tv" program; the Steam Deck, Ubuntu, Fedora…)
   win32: dist/apl-tv-v<version>-windows-x64.zip (a folder with "apl-tv.exe", its icon; it puts itself in the Start menu)
   darwin (on a Mac only): dist/apl-tv-v<version>-macos-universal.dmg ("APL TV.app" for Apple chips and Intel, to drag
   into Applications). Signed for itself only ("ad hoc") until there is an Apple Developer account: the first time,
   macOS asks to allow it in System Settings, Privacy & Security, "Open Anyway". */
"use strict";
const path = require("path"), fs = require("fs"), os = require("os"), zlib = require("zlib");
const { packager } = require("@electron/packager");
const platform = process.argv[2] || "linux", arch = process.argv[3] || (platform === "darwin" ? "universal" : "x64");

/* The Mac's icon file (.icns) from the app's 512 px picture: one PNG entry ("ic09"), which macOS scales */
function icns(dir, file) {
    // (2.4.3) every size a Mac shows (the menu bar's list to the App switcher), each drawn at its size (tools/make-icons.py)
    const parts = [["icp4", 16], ["icp5", 32], ["ic11", 32], ["ic12", 64], ["ic07", 128], ["ic08", 256], ["ic13", 256], ["ic09", 512], ["ic14", 512], ["ic10", 1024]].map(([type, n]) => {
        const png = fs.readFileSync(path.join(dir, "mac-" + n + ".png")), h = Buffer.alloc(8);
        h.write(type, 0, "ascii"); h.writeUInt32BE(8 + png.length, 4);
        return Buffer.concat([h, png]);
    });
    const body = Buffer.concat(parts), head = Buffer.alloc(8);
    head.write("icns", 0, "ascii"); head.writeUInt32BE(8 + body.length, 4);
    fs.writeFileSync(file, Buffer.concat([head, body]));
    return file;
}
const version = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "app", "version.json"), "utf8")).version;
const DIST = path.join(__dirname, "..", "dist"), OUT = path.join(__dirname, "out");

/* A tar file written here (Windows keeps no Unix rights): the program and its helpers executable */
function tarGz(dir, base, file) {
    const blocks = [];
    function header(name, size, mode, type) {
        const h = Buffer.alloc(512);
        let prefix = "";
        if (name.length > 100) { const cut = name.lastIndexOf("/", 155); prefix = name.slice(0, cut); name = name.slice(cut + 1); }
        h.write(name, 0, 100); h.write(mode.toString(8).padStart(7, "0") + "\0", 100);
        h.write("0001750\0", 108); h.write("0001750\0", 116);
        h.write(size.toString(8).padStart(11, "0") + "\0", 124);
        h.write(Math.floor(Date.now() / 1000).toString(8).padStart(11, "0") + "\0", 136);
        h.write("        ", 148); h.write(type, 156); h.write("ustar\0" + "00", 257); h.write(prefix, 345);
        let sum = 0; for (let i = 0; i < 512; i++) sum += h[i];
        h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
        return h;
    }
    function walk(abs, rel) {
        for (const n of fs.readdirSync(abs).sort()) {
            const a = path.join(abs, n), r = rel + "/" + n, st = fs.statSync(a);
            if (st.isDirectory()) { blocks.push(header(r + "/", 0, 0o755, "5")); walk(a, r); continue; }
            const exec = /^(apl-tv|chrome-sandbox|chrome_crashpad_handler)$/.test(n) || /\.so(\.\d+)*$/.test(n);
            const b = fs.readFileSync(a);
            blocks.push(header(r, b.length, exec ? 0o755 : 0o644, "0"), b);
            if (b.length % 512) blocks.push(Buffer.alloc(512 - (b.length % 512)));
        }
    }
    blocks.push(header(base + "/", 0, 0o755, "5"));
    walk(dir, base);
    blocks.push(Buffer.alloc(1024));
    fs.writeFileSync(file, zlib.gzipSync(Buffer.concat(blocks), { level: 6 }));
}

/* A .zip written here (no tool needed, on Windows or in GitHub Actions): each file deflated, UTF-8 names */
function zipDir(dir, base, file) {
    const parts = [], central = [];
    let offset = 0, count = 0;
    const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    function add(rel, data) {
        const name = Buffer.from(rel, "utf8"), packed = zlib.deflateRawSync(data, { level: 6 }), crc = zlib.crc32(data);
        const h = Buffer.alloc(30);
        h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8);
        h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12); h.writeUInt32LE(crc, 14);
        h.writeUInt32LE(packed.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
        const c = Buffer.alloc(46);
        c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
        c.writeUInt16LE(time, 12); c.writeUInt16LE(date, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(packed.length, 20); c.writeUInt32LE(data.length, 24);
        c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
        parts.push(h, name, packed); central.push(c, name);
        offset += 30 + name.length + packed.length; count++;
    }
    function walk(abs, rel) {
        for (const n of fs.readdirSync(abs).sort()) {
            const a = path.join(abs, n), r = rel + "/" + n;
            if (fs.statSync(a).isDirectory()) walk(a, r); else add(r, fs.readFileSync(a));
        }
    }
    walk(dir, base);
    const cd = Buffer.concat(central), end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10);
    end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
    fs.writeFileSync(file, Buffer.concat(parts.concat([cd, end])));
}

(async () => {
    fs.rmSync(OUT, { recursive: true, force: true });
    const icon = platform === "win32" ? path.join(__dirname, "icon.ico")
        : platform === "darwin" ? icns(path.join(__dirname, "..", "brand", "apple"), path.join(os.tmpdir(), "apl-tv.icns"))
        : path.join(__dirname, "www", "icon.png");
    const dirs = await packager({
        dir: __dirname, out: OUT, platform, arch, overwrite: true, prune: true, asar: true,
        name: "APL TV", executableName: "apl-tv", appVersion: version,
        appCopyright: "Knikt (Gero Corp.)", icon,
        win32metadata: { CompanyName: "Gero Corp.", FileDescription: "APL TV", ProductName: "APL TV", OriginalFilename: "apl-tv.exe" },
        // the Mac: its id, its place in Launchpad, and why it talks to the Wi-Fi (macOS asks the first time)
        appBundleId: "com.knikt.apltv", appCategoryType: "public.app-category.entertainment", darwinDarkModeSupport: true,
        extendInfo: { NSLocalNetworkUsageDescription: "APL TV talks to your media server and to your phone on your network.", LSMinimumSystemVersion: "11.0" },
        ignore: [/^\/out($|\/)/, /^\/pack\.js$/, /^\/icon\.ico$/, /^\/build\.js$/, /^\/gamepad\.js$/, /^\/touch\.js$/, /^\/keyboard\.js$/, /^\/sound\/(page|worker|player|ts)\.js$/, /^\/node_modules\/(hls\.js|mpegts\.js)($|\/)/]
    });
    const dir = dirs[0];
    fs.mkdirSync(DIST, { recursive: true });
    if (platform === "linux") {
        const file = path.join(DIST, "apl-tv-v" + version + "-linux-" + arch + ".tar.gz");
        tarGz(dir, "apl-tv", file);
        console.log("package: " + file + " " + fs.statSync(file).size + " bytes");
    } else if (platform === "win32") {
        const file = path.join(DIST, "apl-tv-v" + version + "-windows-" + arch + ".zip");
        zipDir(dir, "APL TV", file);
        console.log("package: " + file + " " + fs.statSync(file).size + " bytes");
    } else if (platform === "darwin" && process.platform === "darwin") {
        // signed "ad hoc" as a whole (Apple chips refuse a program whose signature no longer matches), then a disk image
        // with APL TV and a shortcut to Applications to drag it onto
        const { execFileSync } = require("child_process"), appDir = path.join(dir, "APL TV.app");
        execFileSync("codesign", ["--force", "--deep", "--sign", "-", appDir], { stdio: "inherit" });
        execFileSync("codesign", ["--verify", "--deep", "--strict", appDir], { stdio: "inherit" });
        const stage = fs.mkdtempSync(path.join(os.tmpdir(), "apl-tv-dmg-"));
        execFileSync("ditto", [appDir, path.join(stage, "APL TV.app")]);
        fs.symlinkSync("/Applications", path.join(stage, "Applications"));
        const file = path.join(DIST, "apl-tv-v" + version + "-macos-" + arch + ".dmg");
        fs.rmSync(file, { force: true });
        // hdiutil sometimes answers "Resource busy" while macOS scans the new files (XProtect): a few tries, a pause between
        for (let i = 1; ; i++) {
            try { execFileSync("hdiutil", ["create", "-volname", "APL TV", "-srcfolder", stage, "-ov", "-format", "UDZO", file], { stdio: "inherit" }); break; }
            catch (e) { if (i >= 6) throw e; console.log("hdiutil busy, try " + (i + 1) + " in 5 s"); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000); }
        }
        fs.rmSync(stage, { recursive: true, force: true });
        console.log("package: " + file + " " + fs.statSync(file).size + " bytes");
    } else console.log("folder: " + dir);
})().catch((e) => { console.error(e); process.exit(1); });

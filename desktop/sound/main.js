/* (3.0, #96, #122) What the page asks of the relay (relay.js), in the main process */
"use strict";
const { net, session } = require("electron"), fs = require("fs"), path = require("path"), { fileURLToPath } = require("url");
const relay = require("./relay.js");

module.exports = function (app, ipcMain, getWin, folder, getter) {
    let R = null;
    // a downloaded video, and nothing else of the disk: a file right in a folder of the Downloads folder, or one of its list elsewhere
    function local(url) {
        try {
            const p = fs.realpathSync(fileURLToPath(url)), root = fs.realpathSync(folder().root());
            if (folder().has(p)) return p;                                     // (3.8.1) a download in the folder the person chose
            return path.dirname(path.dirname(p)) === root && /^video\.[a-z0-9]{2,4}$/.test(path.basename(p)) ? p : "";
        } catch (e) { return ""; }
    }
    function get() {
        return R || (R = relay({
            get: getter && getter() || relay.chromiumGet(net, session.defaultSession), local,          // (3.4, #221: desktop/certs.js)
            tell: (id, m) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send("apl:sound", Object.assign({ id }, m)); },
            log: (t) => { if (process.argv.includes("--apl-debug")) console.log(t); }
        }));
    }
    ipcMain.on("apl:sound-open", (e, o) => get().open(o, (r) => { e.returnValue = r; }));
    ipcMain.on("apl:sound-close", (e, id) => { if (R) R.close(id); });
    ipcMain.handle("apl:sound-look", (e, url) => new Promise((ok) => get().look(url, ok)));
};

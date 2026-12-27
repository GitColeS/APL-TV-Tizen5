/* What the page knows about the computer it runs on (js/core.js TV.DESKTOP), and the few things it may ask */
"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("APLDesktop", {
    platform: process.platform,                  // linux, win32, darwin
    steamDeck: process.platform === "linux" && /steamdeck|jupiter|galileo/i.test(String(process.env.SteamDeck || "") + " " + String(process.env.HOSTNAME || "")),
    // Steam running (the Steam Deck, a PC with Steam): its keyboard can be opened
    steam: !!(process.env.SteamAppId || process.env.SteamGameId || process.env.STEAM_COMPAT_CLIENT_INSTALL_PATH || process.env.SteamDeck || process.platform === "linux"),
    // a Steam Deck, LCD ("Jupiter") or OLED ("Galileo"), from its board's name (js/account.js names the screen with it)
    deck: (() => { try { return /jupiter|galileo/i.test(require("fs").readFileSync("/sys/class/dmi/id/product_name", "utf8")); } catch (e) { return false; } })(),
    // the Steam Deck OLED (its board is "Galileo"; the LCD one "Jupiter")
    oled: (() => { try { return /galileo/i.test(require("fs").readFileSync("/sys/class/dmi/id/product_name", "utf8")); } catch (e) { return false; } })(),
    flatpak: !!process.env.FLATPAK_ID,           // (3.0) it can't start another player (main.js findPlayers)
    steamKeyboard: () => ipcRenderer.send("apl:steam-keyboard"),
    fullscreen: (on) => ipcRenderer.send("apl:fullscreen", on),
    minimize: () => ipcRenderer.send("apl:minimize"),
    copy: (text) => ipcRenderer.send("apl:copy", String(text)),
    // (3.4) the text the computer has copied, for the Paste key (keyboard.js), and the words of a text field's right click
    paste: () => ipcRenderer.sendSync("apl:paste"),
    editWords: (w) => ipcRenderer.send("apl:edit-words", (Array.isArray(w) ? w : []).slice(0, 4).map((x) => String(x || "").slice(0, 40))),
    // (2.1) the name a server's streams are asked with ("" = APL TV's own again), js/player.js deskUa
    // (3.4, #221) why a video's server gives nothing (js/player.js deskWhy, certs.js)
    why: (url) => ipcRenderer.invoke("apl:why", String(url || "")),
    userAgent: (origin, ua) => ipcRenderer.send("apl:ua", String(origin || ""), String(ua || "")),
    // (2.4, #96, #122) VLC or mpv of the computer (js/external.js): which are there, and a video handed to one
    players: () => ipcRenderer.invoke("apl:players"),
    openPlayer: (o) => ipcRenderer.send("apl:open-player", o),
    // (#178) Windows: a new version of the app itself, looked for, downloaded, installed (js/updater.js deskUpdate)
    update: process.platform === "win32" && ipcRenderer.sendSync("apl:update-can") ? {
        look: (base) => ipcRenderer.invoke("apl:update-look", String(base || "")),
        fetch: () => ipcRenderer.invoke("apl:update-fetch"),
        install: () => ipcRenderer.invoke("apl:update-install"),
        onProgress: (fn) => { ipcRenderer.removeAllListeners("apl:update-progress"); ipcRenderer.on("apl:update-progress", (e, p) => fn(p)); }
    } : null,
    // (2.5) Downloads (js/downloads.js, desktop/downloads.js): one call each, the arguments are checked on the other side
    dl: {
        start: (o) => ipcRenderer.invoke("apl:dl-start", o),
        pause: (id) => ipcRenderer.invoke("apl:dl-pause", String(id)),
        resume: (id, url) => ipcRenderer.invoke("apl:dl-resume", String(id), String(url || "")),
        cancel: (id) => ipcRenderer.invoke("apl:dl-cancel", String(id)),
        remove: (id) => ipcRenderer.invoke("apl:dl-remove", String(id)),
        forget: (id) => ipcRenderer.invoke("apl:dl-forget", String(id)),
        list: () => ipcRenderer.invoke("apl:dl-list"),
        space: () => ipcRenderer.invoke("apl:dl-space"),
        place: () => ipcRenderer.invoke("apl:dl-place"),                  // (3.8.1, #223) the folder chosen
        pick: () => ipcRenderer.invoke("apl:dl-pick"),
        inside: () => ipcRenderer.invoke("apl:dl-inside"),
        on: (fn) => { ipcRenderer.removeAllListeners("apl:dl"); ipcRenderer.on("apl:dl", (e, ev) => fn(ev)); }
    },
    // (3.0, #96, #122) the Dolby sound of movies (js/sound.desktop.js, desktop/sound/): a movie through the relay, and what it finds in it
    sound: {
        open: (o) => ipcRenderer.sendSync("apl:sound-open", { url: String(o && o.url || ""), just: !!(o && o.just) }),
        close: (id) => ipcRenderer.send("apl:sound-close", String(id)),
        look: (url) => ipcRenderer.invoke("apl:sound-look", String(url || "")),
        on: (fn) => { ipcRenderer.removeAllListeners("apl:sound"); ipcRenderer.on("apl:sound", (e, m) => fn(m)); }
    },
    // (3.1, #210) folders of videos (js/folders.js, desktop/folders.js): the system's window opened, a folder let go. No path goes either way
    folders: {
        key: () => ipcRenderer.sendSync("apl:folder-key"),
        pick: () => ipcRenderer.invoke("apl:folder-pick"),
        drop: (id) => ipcRenderer.invoke("apl:folder-drop", String(id))
    },
    quit: () => ipcRenderer.send("apl:quit")
});

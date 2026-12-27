/* ============================================================
   account.js (2.0): one APL TV account, every screen in sync.
   The server is tools/account/worker.js (Cloudflare). What leaves this screen is encrypted here first:
   - the password never leaves it: a key is made from it here (PBKDF2, SHA-256), half of it signs in (the server
     keeps only a fingerprint of that half), the other half opens the account's data key;
   - the data key (random, made at sign up) encrypts everything synced (AES-GCM): the profiles and, for each one,
     what was watched and where it stopped (Continue Watching, the history), favorites, My List, likes, reminders,
     hidden titles and channels, groups, settings; the server stores it and cannot read it;
   - no playlist nor key, unless you ask (2.1.1, Sync Playlists and Accounts, off at first, each screen its own
     choice): then your playlists, the TV guides you added, your Plex, Jellyfin and Stremio accounts and your debrid and TMDB keys go too,
     encrypted like the rest. MAC portals never (a provider ties them to one device). Either way the same playlist on
     two screens is recognised by its address and user name (never its password), so a movie stopped on the TV is
     found on the phone;
   - a recovery code shown once at sign up keeps a second copy of the data key: a forgotten password keeps the data.
   A TV signs in from the phone: it shows a code and a QR code; the phone signs in on the server's page and sends
   this TV its data key encrypted for it alone (a one-time ECDH key made here).
   Sync: merged entry by entry with what both sides had at the last sync (both histories kept at a first sign in; a
   title taken out on one screen goes from the others). Sent as soon as a video stops, when APL TV goes away, a few
   seconds after a change; received when APL TV opens or comes back (a second or two), and every 10 minutes.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t;
    var SERVER = "https://apl-tv-account.apl-tv.workers.dev";
    function server() { try { return global.localStorage.getItem("apltv.accountServer") || SERVER; } catch (e) { return SERVER; } }
    var ITER = 300000;

    /* ---------- what is synced: the person's own data, not this screen's (caches, picture mode, light mode…) ---------- */
    // (the playlists, "sources", and the keys, "debrid", "tmdbKey", "plexTv", stay on each screen)
    var SYNC = /^(prefs|profiles|names|favs|resume|resumeForgot|mylist|likes|recent|recentSearches|reminders|subDelay|hidden|hiddenChans|chanGroups|stremioPicks|stremioLib|kidsPick|learnWords|tickets|impSeen|chanVol|watchlog|family|waiting|podcasts)(@[A-Za-z0-9_-]+)?$/;
    var RELOAD = /^(profiles|hidden|hiddenChans|chanGroups|sources|debrid|tmdbKey)(@|$)/;    // read at start: a restart shows them
    /* (2.1.1) Your playlists, accounts and keys, only on the screens where Sync Playlists and Accounts is on (a setting of
       each screen, off at first). A screen with it off neither sends nor takes them: what the others sent stays on the
       account as it is. MAC portals (Stalker) stay on their screen. */
    var CONN = /^(sources|debrid|tmdbKey)$/;
    function connOn() { return !!(TV.pref && TV.pref("syncSources")); }
    // (2.5.5, #192) with that switch off, what the last sync saw: the playlists the account holds, and those this screen lacks
    var kept = { there: 0, miss: 0 };
    function lookKept(l) {
        var mine = {};
        (TV.load("sources", []) || []).forEach(function (s) { if (isObj(s)) mine[markOf(s)] = 1; });
        l = Array.isArray(l) ? l.filter(function (x) { return isObj(x) && x.id; }) : [];
        kept = { there: l.length, miss: l.filter(function (x) { return !mine[x.id] && !mine[markOf(x)]; }).length };
    }
    function syncs(k) { return SYNC.test(k) || (CONN.test(k) && connOn()); }
    // a screen's own settings, kept out of what the others receive (your guides' addresses can hold a login: see WITH_LISTS)
    var DEVICE_PREFS = { uiRes: 1, backdropQuality: 1, ytTight: 1, syncSources: 1, autoTimeshift: 1, tunnel: 1, lightMode: 1, oledMode: 1, pictureMode: 1, audioDelay: 1, nightMode: 1, screenSaver: 1, autoUpdate: 1, updateChannel: 1, animBg: 1, streamNoDV: 1, kbLayout: 1, crashReports: 1, uhd: 1, myGuides: 1, epgMap: 1, guideShiftCh: 1, phoneRemote: 1, matchRate: 1, clockShift: 1,
        /* (2.4.2) the live stream format (Settings > Playback): an iPhone plays HLS itself, a Samsung TV may want MPEG-TS.
           Each screen keeps the one it had (the last one synced); a new screen starts with its own default. A playlist's
           own choice (Settings > the playlist > Live Stream Format) still goes with the playlist. */
        liveFormat: 1, liveFormatMine: 1,
        keymap: 1,                  // (3.1, #119) Settings > Remote Buttons: each TV has its own remote
        trailerPreviews: 1 };       // (2.4.2, #154) trailers behind the pages: what this screen can carry (its delay and sound follow you)
    /* (3.6, Reddit Subject-Werewolf1115) The guides you added go with the playlists: on the screens where Sync Playlists and
       Accounts is on, and to another screen (moveOut), whose box holds the logins too */
    var WITH_LISTS = { myGuides: 1 };
    function ownPrefs(moved) { var on = moved || connOn(); return Object.keys(DEVICE_PREFS).filter(function (p) { return !(on && WITH_LISTS[p]); }); }
    /* A guide taken out where that switch is off stays that screen's business; and where it was just turned on (first: nothing
       in the last sync's copy), what this screen has is never taken for deleted, as for the playlists */
    function ownGone(g, first) {
        Object.keys(g).forEach(function (k) {
            if (!/^prefs(@|$)/.test(k) || !g[k]) return;
            Object.keys(g[k]).forEach(function (p) { if (WITH_LISTS[p.split("/")[0]] && (!connOn() || first(k, p.split("/")[0]))) delete g[k][p]; });
        });
    }
    var PFX = "apltv.";

    /* ---------- this screen's sign in (never synced) ---------- */
    // kept in memory once read: TV.save asks at every save (a resume point every few seconds during a video)
    var acctMemo, timesMemo = null, timesTimer = null;
    function acct() {
        if (acctMemo === undefined) { try { acctMemo = JSON.parse(global.localStorage.getItem(PFX + "account") || "null"); } catch (e) { acctMemo = null; } }
        return acctMemo;
    }
    function setAcct(a) {
        var had = acct();
        acctMemo = a || null;
        try { if (a) global.localStorage.setItem(PFX + "account", JSON.stringify(a)); else global.localStorage.removeItem(PFX + "account"); } catch (e) {}
        if (!a && planRead()) planSet(null);                                     // (2.0) Supporter goes with the account
        fire();
        if (a && (!had || had.token !== a.token)) setTimeout(function () { refreshPlan(true); }, 0);
    }
    function times() {
        if (!timesMemo) { try { timesMemo = JSON.parse(global.localStorage.getItem(PFX + "syncTimes") || "{}") || {}; } catch (e) { timesMemo = {}; } }
        return timesMemo;
    }
    // written a second later, all the changes of that second at once (and at once when the app goes away)
    function writeTimes() { clearTimeout(timesTimer); timesTimer = null; try { if (timesMemo) global.localStorage.setItem(PFX + "syncTimes", JSON.stringify(timesMemo)); } catch (e) {} }
    function setTimes(t) { timesMemo = t; if (!timesTimer) timesTimer = setTimeout(writeTimes, 1000); }
    /* (2.4, #133) What was taken out here, by the person or the app (an entry that was in the last saved value and is not
       in the new one, a key dropped): { key: { "": when the key went, "entry": when, "field/entry": when } }. Sent with
       the rest; only these go from the other screens. A key or an entry missing without one was lost, not taken out. */
    var goneMemo = null, goneTimer = null;
    function gone() {
        if (!goneMemo) { try { goneMemo = JSON.parse(global.localStorage.getItem(PFX + "syncGone") || "{}") || {}; } catch (e) { goneMemo = {}; } }
        return goneMemo;
    }
    function writeGone() { clearTimeout(goneTimer); goneTimer = null; try { if (goneMemo) global.localStorage.setItem(PFX + "syncGone", JSON.stringify(goneMemo)); } catch (e) {} }
    function setGone(g) { goneMemo = g; if (!goneTimer) goneTimer = setTimeout(writeGone, 1000); }
    global.addEventListener("pagehide", function () { writeTimes(); writeGone(); });
    document.addEventListener("visibilitychange", function () { if (document.hidden) { if (timesTimer) writeTimes(); if (goneTimer) writeGone(); } });
    var listeners = [];
    function fire() { listeners.forEach(function (f) { try { f(); } catch (e) {} }); }

    /* ---------- the cryptography (the browser's own, WebCrypto) ---------- */
    /* (2.3) a page served over http (web.aplsuite.com) has no crypto.subtle: the same calls by vendor/subtle.js (web/subtle.js,
       the audited noble libraries), for the web version only */
    var S = (global.crypto && global.crypto.subtle) || global.APLSubtle, te = new TextEncoder();
    function b64u(a) { a = new Uint8Array(a); var s = ""; for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
    function unb64u(s) { s = String(s).replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
    function rand(n) { return global.crypto.getRandomValues(new Uint8Array(n)); }
    function derive(secret, salt, iter) {
        return S.importKey("raw", te.encode(secret), "PBKDF2", false, ["deriveBits"]).then(function (k) {
            return S.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: te.encode("apl-tv:" + salt), iterations: iter }, k, 512);
        }).then(function (bits) {
            bits = new Uint8Array(bits);
            return S.importKey("raw", bits.slice(32), "AES-GCM", false, ["encrypt", "decrypt"]).then(function (kek) { return { auth: b64u(bits.slice(0, 32)), kek: kek }; });
        });
    }
    function seal(key, bytes) { var iv = rand(12); return S.encrypt({ name: "AES-GCM", iv: iv }, key, bytes).then(function (ct) { return b64u(iv) + "." + b64u(ct); }); }
    function open(key, w) { var p = String(w).split("."); return S.decrypt({ name: "AES-GCM", iv: unb64u(p[0]) }, key, unb64u(p[1])).then(function (b) { return new Uint8Array(b); }); }
    function dataKey(a) { return S.importKey("raw", unb64u(a.key), "AES-GCM", false, ["encrypt", "decrypt"]); }
    // a recovery code people can copy: 20 letters and digits in groups of 4 (no 0/O, 1/I)
    function recoveryCode() { var A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", r = rand(20), s = ""; for (var i = 0; i < 20; i++) { s += A[r[i] % 32]; if (i % 4 === 3 && i < 19) s += "-"; } return s; }
    function normCode(c) { return String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/(.{4})(?=.)/g, "$1-"); }

    /* ---------- (2.0) Supporter: the plan of the account, signed by the server ----------
       The server signs {u: the account, p: the plan, t: until (0: for good), i, e} (tools/account/worker.js /v1/plan).
       This screen checks it with the public key below (tools/plan-key.js), keeps it, and asks again every 6 hours:
       without a connection a signed status holds until e (7 days after it was given). A status written by hand in the
       storage does not pass the check. Not synced, not moved: each screen asks the server. */
    var PLAN_PUB = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEAGG3xSoA2xagdBeQ5SqyHDmMFtmm16zOBNO2ikOnwhC1zNCT8StSkZRyX86bpXPNqnbeeD8muxgNgURyyphkng==";
    var planMemo, planOk = null, planKey = null, planAsked = 0, planListeners = [];
    function planRead() {
        if (planMemo === undefined) { try { planMemo = JSON.parse(global.localStorage.getItem(PFX + "plan") || "null"); } catch (e) { planMemo = null; } }
        return planMemo;
    }
    function planBody(tok) { try { var b = unb64u(String(tok).split(".")[0]), s = ""; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return JSON.parse(s); } catch (e) { return null; } }
    function planVerify(tok) {
        var p = String(tok || "").split(".");
        if (!S || p.length !== 2) return Promise.resolve(false);
        planKey = planKey || S.importKey("spki", unb64u(PLAN_PUB), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
        return planKey.then(function (k) { return S.verify({ name: "ECDSA", hash: "SHA-256" }, k, unb64u(p[1]), te.encode(p[0])); }).catch(function () { return false; });
    }
    function planFire() { planListeners.forEach(function (f) { try { f(); } catch (e) {} }); }
    function planSet(tok) {
        var was = planNow().plan;
        planMemo = tok ? { token: tok } : null; planOk = tok ? true : null;
        try { if (tok) global.localStorage.setItem(PFX + "plan", JSON.stringify(planMemo)); else global.localStorage.removeItem(PFX + "plan"); } catch (e) {}
        if (planNow().plan !== was) TV.log("plan: " + was + " -> " + planNow().plan);
        planFire();
    }
    // what this screen has now (at once: the profiles are drawn with it at the start); kept but not checked yet counts
    // until its check, a few milliseconds later
    function planNow() {
        var m = planRead(), b = m && planBody(m.token), now = Date.now();
        if (!acct() || !b || planOk === false || !(b.e > now) || !(b.p === "lifetime" || (b.p === "supporter" && b.t > now))) return { plan: "free", until: 0 };
        return { plan: b.p, until: b.t || 0 };
    }
    function refreshPlan(force) {
        var a = acct();
        if (!a) { if (planRead()) planSet(null); return Promise.resolve(planNow()); }
        if (!force && Date.now() - planAsked < 6 * 3600 * 1000) return Promise.resolve(planNow());
        planAsked = Date.now();
        return api("/v1/plan", {}, a.token).then(function (r) {
            if (!r.token) { if (planRead()) planSet(null); return planNow(); }
            return planVerify(r.token).then(function (good) {
                if (good) planSet(r.token); else { TV.log("plan: a status that does not pass the check, left out"); planSet(null); }
                return planNow();
            });
        }, function (e) {
            if (e.status === 401 || e.status === 404) return planNow();        // signed out elsewhere (sync says so), a server before 2.0
            throw e;
        });
    }
    // at the start: the status kept here checked; then asked to the server (signed in), and again every 6 hours
    (function () {
        var m = planRead();
        if (m) planVerify(m.token).then(function (good) { planOk = good; if (!good) { TV.log("plan: the kept status does not pass the check"); planSet(null); } });
        setTimeout(function () { if (acct()) refreshPlan(true).catch(function () {}); }, 4000);
        setInterval(function () { refreshPlan(false).catch(function () {}); }, 30 * 60 * 1000);
    })();

    /* ---------- the server ---------- */
    function api(path, o, token) {
        o = o || {};
        var h = { "Content-Type": "application/json" };
        if (token) h.Authorization = "Bearer " + token;
        return fetch(server() + path, { method: o.method || (o.body ? "POST" : "GET"), headers: h, body: o.body ? JSON.stringify(o.body) : undefined })
            .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || ("HTTP " + r.status)); e.code = j.error; e.status = r.status; e.body = j; throw e; } return j; }); });
    }
    function device() {
        var m = "";
        try { if (TV.crash && TV.crash.model && !TV.IOS) m = TV.crash.model(); } catch (e) {}
        if (TV.WEBOS) m = String(m || "").replace(/\.[A-Z0-9]{4,}$/i, "");      // LG's model without its region: "OLED55G56LS", not "OLED55G56LS.DEUQLJP"
        var ua = global.navigator ? navigator.userAgent : "", os = /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
        var kind = TV.IOS ? (global.APLiOS.device === "pad" ? "iPad" : "iPhone") : TV.TIZEN ? "Samsung" : TV.WEBOS ? "LG" : TV.DESKTOP ? (global.APLDesktop && (global.APLDesktop.deck || global.APLDesktop.steamDeck) ? "Steam Deck" : T("Computer") + (os ? " " + os : "")) : TV.PHONE ? T("Phone") : TV.ANDROID ? "Android TV" : T("Browser");
        return (kind + (m ? " " + m : "")).slice(0, 60);
    }
    function why(e) {
        var c = e && (e.code || e.message);
        return c === "wrong" ? T("Wrong e-mail or password.") : c === "wrong_code" ? T("Wrong e-mail or recovery code.") : c === "taken" ? T("An account already uses this e-mail address.") : c === "too_many" ? T("Too many tries: wait 15 minutes.") : c === "slow" ? T("Too many tries from this connection: wait a little, then try again.")
            : c === "email" ? T("This e-mail address does not look right.") : c === "signed_out" ? T("This screen was signed out.") : c === "no_crypto" ? T("This screen cannot encrypt your data, so it cannot use an account.")
            : /Failed to fetch|NetworkError|Load failed/i.test(String(c)) ? T("No connection to APL TV's server.")
            : c === "too_big" ? T("Your account is full: what changes here no longer goes to your other screens. Very long lists of favorites and imported histories take the most room.")
            : c === "bad_answer" ? T("Something on the network answered instead of APL TV's server: nothing was changed, it tries again later.") : T("It did not work: {e}", { e: c });
    }
    // (2.4, #133) an answer that is not the server's (a page of the network, a proxy's): nothing is read from it
    function badAnswer(what) { var e = new Error("bad_answer"); e.code = "bad_answer"; e.what = what; return e; }

    /* ---------- whose history this screen holds ---------- */
    /* The account last signed in here owns what the screen holds (a mark of its address, kept after a sign out).
       Another existing account signing in here starts from its own data: nothing of the one before goes to it. What
       the screen held is put aside on it, and comes back if that account signs in here again (with what was watched
       here after its sign out). Creating an account keeps what is on the screen, as its page says. */
    function ownerOf(email) { email = String(email || "").trim().toLowerCase(); return email ? cyrb53("apl-tv-owner:" + email).toString(36) : ""; }
    function owner() { try { return global.localStorage.getItem(PFX + "owner") || ""; } catch (e) { return ""; } }
    function setOwner(o) { try { if (o && o !== owner()) global.localStorage.setItem(PFX + "owner", o); } catch (e) {} }
    function signIn(a) {
        var was = owner(), now = ownerOf(a.email);
        if (was && now && was !== now) { a.fresh = was; TV.log("account: another account than the last one here: it starts from its own data"); }
        setAcct(a);
    }

    /* ---------- sign up, log in, out ---------- */
    function needCrypto() { if (!S) { var e = new Error("no_crypto"); e.code = "no_crypto"; throw e; } }
    /* The recovery code's salt comes from the address: a screen that lost everything finds it again. The code itself is
       100 random bits (20 signs of 32), out of reach of any guessing even with its salt known. */
    function recSalt(email) { return S.digest("SHA-256", te.encode("apl-tv-recovery:" + email)).then(function (h) { return b64u(new Uint8Array(h).slice(0, 16)); }); }
    function signUp(email, password) {
        needCrypto();
        email = String(email || "").trim().toLowerCase();
        var salt = b64u(rand(16)), rsalt, key = rand(32), code = recoveryCode(), d, rd;
        return recSalt(email).then(function (s) { rsalt = s; return derive(password, salt, ITER); }).then(function (x) { d = x; return derive(code.replace(/-/g, ""), rsalt, ITER); }).then(function (x) {
            rd = x;
            return Promise.all([seal(d.kek, key), seal(rd.kek, key)]);
        }).then(function (w) {
            return api("/v1/signup", { body: { email: email, auth: d.auth, salt: salt, iter: ITER, wkey: w[0], rsalt: rsalt, rauth: rd.auth, rwkey: w[1], device: device() } });
        }).then(function (r) {
            setAcct({ email: email, token: r.token, key: b64u(key), version: 0, at: 0 });        // (the server keeps no address: the one typed)
            TV.log("account: created, signed in");
            syncSoon(500, true);
            return code;
        });
    }
    function logIn(email, password) {
        needCrypto();
        email = String(email || "").trim().toLowerCase();
        var d;
        return api("/v1/prelogin", { body: { email: email } }).then(function (pl) { return derive(password, pl.salt, pl.iter); }).then(function (x) {
            d = x;
            return api("/v1/login", { body: { email: email, auth: d.auth, device: device() } });
        }).then(function (r) {
            return open(d.kek, r.wkey).then(function (key) {
                signIn({ email: email, token: r.token, key: b64u(key), version: 0, at: 0, first: true });
                TV.log("account: signed in");
                return syncNow(true);
            });
        });
    }
    function logOut() {
        var a = acct();
        if (!a) return Promise.resolve();
        setAcct(null); setBase(null);
        return api("/v1/logout", { body: {} }, a.token).catch(function () {});
    }
    /* Forgotten password: the recovery code opens the data key again, a new password is set */
    function recover(email, code, newPassword) {
        needCrypto();
        email = String(email || "").trim().toLowerCase();
        var c = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, ""), rd, key, nd, salt = b64u(rand(16)), ticket;
        return recSalt(email).then(function (rs) { return derive(c, rs, ITER); }).then(function (x) {
            rd = x;
            return api("/v1/recover/start", { body: { email: email, rauth: rd.auth } }).catch(function (e) { if (e.code === "wrong") e.code = "wrong_code"; throw e; });
        }).then(function (r) {
            ticket = r.ticket;
            return open(rd.kek, r.rwkey);
        }).then(function (k) { key = k; return derive(newPassword, salt, ITER); }).then(function (x) {
            nd = x;
            return seal(nd.kek, key);
        }).then(function (wkey) {
            return api("/v1/recover/finish", { body: { ticket: ticket, auth: nd.auth, salt: salt, iter: ITER, wkey: wkey, device: device() } });
        }).then(function (f) {
            signIn({ email: email, token: f.token, key: b64u(key), version: 0, at: 0, first: true });
            TV.log("account: password reset with the recovery code");
            return syncNow(true);
        });
    }

    /* ---------- a TV signed in from the phone ---------- */
    function startLink(onDone, onError) {
        needCrypto();
        var stop = false, pair, timer = null, info = null;
        var p = S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]).then(function (k) {
            pair = k;
            return S.exportKey("jwk", k.publicKey);
        }).then(function (jwk) {
            return api("/v1/link/start", { body: { pub: JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }), device: device() } });
        }).then(function (r) {
            // (2.0) the phone's page is the site's (Google there too), the same steps as the server's own /link page;
            // a test server (Settings > Advanced) keeps its own
            info = { code: r.code, url: (server() === SERVER ? "https://aplsuite.com/link" : server() + "/link") + "?c=" + r.code, expires: r.expires, id: r.id };
            (function poll() {
                if (stop) return;
                api("/v1/link/" + info.id).then(function (s) {
                    if (stop) return;
                    if (s.status === "waiting") { timer = setTimeout(poll, 2000); return; }
                    if (s.status !== "done") { stop = true; if (onError) onError(new Error("expired")); return; }
                    stop = true;
                    return S.importKey("jwk", s.box.epub, { name: "ECDH", namedCurve: "P-256" }, false, []).then(function (epub) {
                        return S.deriveKey({ name: "ECDH", public: epub }, pair.privateKey, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
                    }).then(function (k) { return S.decrypt({ name: "AES-GCM", iv: unb64u(s.box.iv) }, k, unb64u(s.box.ct)); }).then(function (plain) {
                        // the box: the data key and the account's address, both for this TV only (the server has neither)
                        var key = new Uint8Array(plain), mail = "";
                        try { var o = JSON.parse(new TextDecoder().decode(plain)); if (o && o.k) { key = unb64u(o.k); mail = String(o.e || ""); } } catch (e) {}
                        signIn({ email: mail, token: s.token, key: b64u(key), version: 0, at: 0, first: true });
                        TV.log("account: signed in from the phone");
                        return syncNow(true);
                    }).then(function () { if (onDone) onDone(); }, function (e) { if (onError) onError(e); });
                }, function () { if (!stop) timer = setTimeout(poll, 4000); });
            })();
            return info;
        });
        return { ready: p, cancel: function () { stop = true; clearTimeout(timer); } };
    }

    /* ---------- the sync ---------- */
    /* The same playlist on two screens: its own number differs (made at random when it was added), so what is synced
       names it by a mark both screens make alike, from its kind, address and user name (never its password): resume
       points, favorites, My List… of the TV's IPTV are found by the phone's IPTV. A playlist this screen has not:
       its things are kept under its mark, for the day it is added. */
    function cyrb53(str) {        // (public domain, by bryc; the same as tools/guides and tools/data)
        var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
        for (var i = 0, ch; i < str.length; i++) { ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507); h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507); h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return 4294967296 * (2097151 & h2) + (h1 >>> 0);
    }
    function markOf(s) {
        /* (2.5, #182) a Plex server by its own number, not by the address that answered last: its computer off, that address was
           emptied, the mark changed, and each sync took it for another server and added it again, without end */
        var where = s.type === "plex" && s.serverId ? "id " + s.serverId : s.type === "stremio" ? (s.local && !s.authKey ? "local" : String(s.email || s.user || "account")) : s.type === "free" ? "" :
            s.file ? "file " + s.file : s.type === "folder" ? String(s.id) : String(s.server || s.url || s.portal || s.base || ""), who = String(s.user || s.userId || s.mac || "");
        return "~" + cyrb53([s.type, where.trim().toLowerCase().replace(/\/+$/, ""), who.trim().toLowerCase()].join("|")).toString(36);
    }
    /* (2.5, #182) What another screen, or this one before 2.5, sent under a mark made the old way: under today's mark, the same
       server only once (keys: the account's copy or this screen's base; gives the marks changed, for the tombstones) */
    function newMarks(keys) {
        var pairs = [], list = keys && keys.sources;
        if (Array.isArray(list)) {
            list.forEach(function (s) { var m = isObj(s) && s.type === "plex" && s.serverId && /^~/.test(String(s.id)) ? markOf(s) : ""; if (m && m !== s.id) pairs.push([s.id, m]); });
            if (pairs.length) Object.keys(keys).forEach(function (k) { keys[k] = swap(keys[k], pairs); });
            keys.sources = once(keys.sources).map(noBase);
        }
        return pairs;
    }
    // the address of a Plex server that answered last is each screen's own (it changed at every sync between two screens)
    function noBase(x) { if (!isObj(x) || x.type !== "plex" || x.base === undefined) return x; x = Object.assign({}, x); delete x.base; return x; }
    function once(list) { var seen = {}; return list.filter(function (x) { var id = isObj(x) ? x.id : null; if (!id) return true; if (seen[id]) return false; seen[id] = 1; return true; }); }
    function marks() {
        var toMark = [], toLocal = [];
        // (3.0) all of them, the ones this package does not show too (js/data.js sources)
        (TV.load("sources", []) || []).forEach(function (s) {
            if (!s || !s.id || String(s.id).length < 6) return;
            var m = markOf(s);
            toMark.push([String(s.id), m]); toLocal.push([m, String(s.id)]);
        });
        return { toMark: toMark, toLocal: toLocal };
    }
    function swapText(t, pairs) {
        pairs.forEach(function (p) { if (t.indexOf(p[0]) >= 0) t = t.split(p[0]).join(p[1]); });
        return t;
    }
    function swap(v, pairs) {
        if (v === null || v === undefined || !pairs.length) return v;
        var t = JSON.stringify(v), was = t;
        t = swapText(t, pairs);
        return t === was ? v : JSON.parse(t);
    }
    /* (2.4) The tombstones (noteGone) name an entry as this screen saved it, its playlists by their own numbers; the
       merge names them by their marks, as snapshot() does: swapped both ways at each sync, else a removal here never
       matched and came back. Either form is read (marks kept by a test version, this screen's numbers on the account's
       copy); two names of one entry keep the latest time. The keys themselves are never swapped (nor in snapshot). */
    function swapGone(g, pairs) {
        var out = {};
        if (!isObj(g)) return out;
        Object.keys(g).forEach(function (k) {
            var t = g[k], o = {}, n = 0;
            if (!isObj(t)) return;
            Object.keys(t).forEach(function (p) {
                if (typeof t[p] !== "number") return;
                var q = swapText(p, pairs);
                if (!(o[q] >= t[p])) { if (o[q] === undefined) n++; o[q] = t[p]; }
            });
            if (n) out[k] = o;
        });
        return out;
    }
    /* (3.1, #210) The folders of this device (js/folders.js) stay on it: their numbers begin with "fold", and what names one of
       them or of their titles (the playlist, a resume point, My List, a like, a hidden title) is not sent, not packed for another
       screen, and never taken for lost. A profile's own playlists keep theirs, by a mark that says nothing (srcs). */
    var OWN = /^(?:(?:live|movies|series|srv):)?fold[a-z0-9]{8,}(?=[|:]|$)|^[ms]fold[a-z0-9]{8,}\|/;          // (m, s: a title chosen for a channel of yours, js/ownfind.js keep)
    // ref, vod: a channel of yours made of one series, a multiview (js/multiview.js) with one of its videos: its name is said next to it, the whole stays
    function isOwn(x) { return typeof x === "string" ? OWN.test(x) : isObj(x) && (isOwn(String(x.id)) || isOwn(String(x.src)) || isOwn(x.ref) || isOwn(x.vod) || (Array.isArray(x.chans) && x.chans.some(isOwn))); }
    function hasOwn(v) {
        if (typeof v === "string" || isOwn(v)) return isOwn(v);
        return Array.isArray(v) ? v.some(hasOwn) : isObj(v) && Object.keys(v).some(function (k) { return k !== "srcs" && (isOwn(k) || hasOwn(v[k])); });
    }
    function noOwn(v) {
        if (!hasOwn(v)) return v;
        if (Array.isArray(v)) return v.filter(function (x) { return !isOwn(x); }).map(noOwn);
        var o = {};
        Object.keys(v).forEach(function (k) { if (k === "srcs") o[k] = v[k]; else if (!isOwn(k) && !isOwn(v[k])) o[k] = noOwn(v[k]); });
        return o;
    }
    // and back in what comes from the account: the ones this screen has, where they were
    function keepOwn(v, mine) {
        if (!hasOwn(mine)) return v;
        if (Array.isArray(mine)) {
            v = Array.isArray(v) ? v.slice() : [];
            mine.forEach(function (x, i) {
                if (isOwn(x)) { if (!v.some(function (y) { return isObj(x) ? isObj(y) && (x.id === undefined ? same(y, x) : y.id === x.id) : y === x; })) v.splice(Math.min(i, v.length), 0, x); return; }
                if (isObj(x) && hasOwn(x)) v = v.map(function (y) { return isObj(y) && y.id !== undefined && y.id === x.id ? keepOwn(y, x) : y; });
            });
            return v;
        }
        v = isObj(v) ? Object.assign({}, v) : {};
        Object.keys(mine).forEach(function (k) { if (k === "srcs") return; if (isOwn(k) || isOwn(mine[k])) { if (!has(v, k)) v[k] = mine[k]; } else if (hasOwn(mine[k])) v[k] = keepOwn(v[k], mine[k]); });
        return v;
    }
    // this screen's synced keys, as the others see them (playlists by their mark, this screen's own settings left out)
    function snapshot(m) {
        var out = {};
        try {
            for (var i = 0; i < global.localStorage.length; i++) {
                var k = global.localStorage.key(i);
                if (k.indexOf(PFX) !== 0) continue;
                var key = k.slice(PFX.length);
                if (!syncs(key)) continue;
                var v = noOwn(JSON.parse(global.localStorage.getItem(k)));
                if (v === null) continue;
                if (key === "sources" && Array.isArray(v)) v = v.filter(function (x) { return x && x.type !== "stalker" && !x.file; });          // (2.5.5) nor a playlist from a file
                if (/^prefs(@|$)/.test(key) && v && typeof v === "object") { v = Object.assign({}, v); ownPrefs().forEach(function (p) { delete v[p]; }); }
                out[key] = swap(v, m.toMark);
                if (key === "sources" && Array.isArray(out[key])) out[key] = once(out[key]).map(noBase);          // (2.5, #182)
            }
        } catch (e) {}
        return out;
    }
    // the same content, whatever order the fields came in
    function canon(v) {
        if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
        if (v && typeof v === "object") return "{" + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(v[k]); }).join(",") + "}";
        return JSON.stringify(v === undefined ? null : v);
    }
    function same(a, b) { return canon(a) === canon(b); }
    function isObj(x) { return !!x && typeof x === "object" && !Array.isArray(x); }
    function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
    function itemId(x) { return isObj(x) && x.id !== undefined ? "id:" + x.id : canon(x); }

    /* ---------- (2.4) what was taken out here, seen at each save ---------- */
    // the entries of a value, named as the merge names them (an object's fields, a list's items)
    function entries(v) {
        var out = {};
        if (Array.isArray(v)) v.forEach(function (x) { out[itemId(x)] = 1; });
        else if (isObj(v)) Object.keys(v).forEach(function (k) { out[k] = 1; });
        return out;
    }
    // a profile's settings: one level more (the hidden categories, their order, the channels' names…)
    function deep(key) { return /^prefs(@|$)/.test(key); }
    /* (2.4.7) A screen's own settings still held by the account (sent before they became each screen's own, or by an older
       APL TV): out of the merge, or every sync took them for lost here, kept them, and "changed" the settings again and
       again. held (when given) keeps them: what is sent back holds them as they were, for the older screens. */
    function ownOut(keys, held) {
        Object.keys(keys).forEach(function (k) {
            var v = keys[k];
            if (!/^prefs(@|$)/.test(k) || !isObj(v)) return;
            var own = ownPrefs().filter(function (p) { return has(v, p); });
            if (!own.length) return;
            v = keys[k] = Object.assign({}, v);
            own.forEach(function (p) { if (held) (held[k] = held[k] || {})[p] = v[p]; delete v[p]; });
        });
    }
    function ownBack(keys, held) {
        var out = Object.assign({}, keys);
        Object.keys(held).forEach(function (k) { if (out[k] === undefined || isObj(out[k])) out[k] = Object.assign({}, out[k], held[k]); });
        return out;
    }
    /* (2.5.4, a mail of 23/12) The playlists by their marks, not by this screen's numbers: once a playlist is deleted, nothing
       here says any more which one that number was. Its removal matched nothing at the next sync, was read as a loss, and
       the playlist came back, at each try. The same for one whose address or user name was changed: the old one came back
       beside it. MAC portals are never synced; a Plex server without its own number has no mark that lasts. */
    function byMark(l) {
        if (!Array.isArray(l)) return l;
        return l.filter(function (x) { return !(isObj(x) && (x.type === "stalker" || x.file)); }).map(function (x) {
            return !isObj(x) || !x.id || /^~/.test(String(x.id)) || (x.type === "plex" && !x.serverId) ? x : { id: markOf(x) };
        });
    }
    function shape(key, v) {
        v = noOwn(v);
        if (key === "sources") v = byMark(v);
        var o = { top: entries(v), sub: {} };
        if (deep(key) && isObj(v)) Object.keys(v).forEach(function (f) { if (isObj(v[f]) || Array.isArray(v[f])) o.sub[f] = entries(v[f]); });
        return o;
    }
    // each key as it was last saved here (its entries only), so a save tells what it took out
    var lastShape = {};
    function shapeBefore(full) {
        if (lastShape[full]) return lastShape[full];
        var v;
        try { v = JSON.parse(global.localStorage.getItem(PFX + full)); } catch (e) { return null; }    // unreadable: nothing told
        return shape(full, v);
    }
    var GONE_KEEP = 60 * 24 * 3600 * 1000, GONE_MAX = 3000;
    function noteGone(full, v) {
        var was = shapeBefore(full), g = gone(), t = g[full] || {}, now = Date.now(), changed = false;
        if (v === null || v === undefined) { if (was && Object.keys(was.top).length) { t[""] = now; changed = true; } lastShape[full] = shape(full, null); }
        else {
            var nowS = shape(full, v);
            if (t[""]) { delete t[""]; changed = true; }
            if (was) {
                Object.keys(was.top).forEach(function (id) { if (!nowS.top[id]) { t[id] = now; changed = true; } });
                Object.keys(was.sub).forEach(function (f) {
                    if (!nowS.sub[f]) return;                     // the whole field went: its tombstone is the field's own
                    Object.keys(was.sub[f]).forEach(function (id) { if (!nowS.sub[f][id]) { t[f + "/" + id] = now; changed = true; } });
                });
            }
            // back again: no longer taken out
            Object.keys(t).forEach(function (p) {
                var i = deep(full) ? p.indexOf("/") : -1, f = i < 0 ? p : p.slice(0, i), id = i < 0 ? "" : p.slice(i + 1);
                if (p && (i < 0 ? nowS.top[p] : nowS.sub[f] && nowS.sub[f][id])) { delete t[p]; changed = true; }
            });
            lastShape[full] = nowS;
        }
        if (changed) { g[full] = trimGone(t); setGone(g); }
    }
    function trimGone(t) {
        var ks = Object.keys(t), old = Date.now() - GONE_KEEP;
        ks.forEach(function (k) { if (!(t[k] > old)) delete t[k]; });
        ks = Object.keys(t);
        if (ks.length > GONE_MAX) ks.sort(function (a, b) { return t[a] - t[b]; }).slice(0, ks.length - GONE_MAX).forEach(function (k) { delete t[k]; });
        return t;
    }
    /* Three ways: base (what both had at the last sync), here, there. What only one side changed is taken from it; a
       list keeps what either added; a resume point, a reminder (anything with its own time "at") is taken whole from the
       side that played it last; for the rest, the side whose key changed last (newer).
       (2.4, #133) A key or an entry one side does not have goes only if that side took it out (its tombstones, c.gl
       here and c.gr there: see noteGone). Otherwise it was lost there (an answer of the network's own instead of the
       server's, a screen whose storage lost a key, settings read back empty), and it comes back from the other side or
       from the base. Before, such a loss was read as "taken out" and went from every screen. The tombstones cover the
       keys and their entries (a profile's settings one level more: the hidden categories, their order); deeper down,
       the rule of before. A copy from a screen before 2.4 (c.old: no tombstones in it) is taken at its word, but never
       for most of a list at once (mergeKey). */
    function oneSide(inB, bv, v, miss, p, track, c) {
        var t = miss === "l" ? c.gl[p] : c.gr[p];
        if (!inB) {
            // added on one side; with no base (a screen signing in again), taken out on the other side after that side's save: stays out
            if (t && t > (miss === "l" ? c.tr : c.tl)) { c.drop++; return undefined; }
            return v;
        }
        // (a whole key missing from an older screen's copy: lost there, never taken at its word)
        if (!track || t || (miss === "r" && c.old && p !== "")) {
            if (!same(v, bv)) return v;                       // changed on the side that has it since: kept
            if (!t && track) c.oldDrop++;
            c.drop++;
            return undefined;
        }
        c.back.push(p || "(all)");                            // lost there, not taken out: back
        return v;
    }
    function trackAt(c, depth) { return depth < (c.deep ? 2 : 1); }
    function m4(b, l, r, c, depth, pre) {
        if (same(l, r)) return l;
        var track = trackAt(c, depth);
        if (isObj(l) && isObj(r)) {
            if (typeof l.at === "number" && typeof r.at === "number") return r.at > l.at ? r : l;
            var out = {}, bb = isObj(b) ? b : {}, keys = {};
            Object.keys(l).forEach(function (k) { keys[k] = 1; });
            Object.keys(r).forEach(function (k) { keys[k] = 1; });
            Object.keys(keys).forEach(function (k) {
                var inL = has(l, k), inR = has(r, k), inB = has(bb, k), p = pre ? pre + "/" + k : k, v;
                if (inL && inR) v = m4(inB ? bb[k] : undefined, l[k], r[k], c, depth + 1, p);
                else if (inL) v = oneSide(inB, bb[k], l[k], "r", p, track, c);
                else v = oneSide(inB, bb[k], r[k], "l", p, track, c);
                if (v !== undefined) out[k] = v;
            });
            return out;
        }
        if (Array.isArray(l) && Array.isArray(r)) return mergeList(b, l, r, c, depth, pre, track);
        if (b !== undefined && same(l, b)) return r;
        if (b !== undefined && same(r, b)) return l;
        return c.newer ? r : l;
    }
    function mergeList(b, l, r, c, depth, pre, track) {
        var bl = Array.isArray(b) ? b : [], inB = {}, inL = {}, inR = {}, keep = {};
        bl.forEach(function (x) { var id = itemId(x); if (!has(inB, id)) inB[id] = x; });
        l.forEach(function (x) { inL[itemId(x)] = 1; });
        r.forEach(function (x) { var id = itemId(x); if (!has(inR, id)) inR[id] = x; });
        // what stays, and in which version: (2.1.1) an entry with an id changed there only (a playlist's new password) from there
        var outL = [], outR = [];
        l.forEach(function (x) {
            var id = itemId(x), p = pre ? pre + "/" + id : id;
            if (has(inR, id)) {
                var y = inR[id];
                if (isObj(x) && x.id !== undefined && has(inB, id) && same(x, inB[id]) && !same(x, y)) x = y;
                outL.push(x); keep[id] = 1; return;
            }
            var v = oneSide(has(inB, id), inB[id], x, "r", p, track, c);
            if (v !== undefined) { outL.push(v); keep[id] = 1; }
        });
        r.forEach(function (y) {
            var id = itemId(y);
            if (inL[id]) return;
            var v = oneSide(has(inB, id), inB[id], y, "l", pre ? pre + "/" + id : id, track, c);
            if (v !== undefined) { outR.push(v); keep[id] = 1; }
        });
        // the order: there's when only there it was moved (the favorites ordered on the phone), else here's; what only
        // the other side has goes after the entry it follows there
        var dup = false;
        function seq(list) {
            var s = [], seen = {};
            list.forEach(function (x) { var id = itemId(x); if (seen[id]) dup = true; else if (keep[id] && has(inR, id) && inL[id]) { seen[id] = 1; s.push(id); } });
            return s.join("\n");
        }
        var sl = seq(l), sb = seq(bl), sr = seq(r), useR = !dup && sl === sb && sr !== sb, main, extra, from;
        if (!useR) { main = outL.slice(); extra = outR; from = r; }
        else {
            var byL = {};
            outL.forEach(function (x) { var id = itemId(x); if (has(inR, id) && !has(byL, id)) byL[id] = x; });
            main = [];
            r.forEach(function (y) {
                var id = itemId(y);
                if (has(byL, id)) { main.push(byL[id]); delete byL[id]; } else if (outR.indexOf(y) >= 0) main.push(y);
            });
            extra = outL.filter(function (x) { return !has(inR, itemId(x)); });
            from = l;
        }
        extra.forEach(function (x) {
            var id = itemId(x), prev = null, at = -1, i;
            for (i = 0; i < from.length; i++) { if (itemId(from[i]) === id) break; prev = itemId(from[i]); }
            if (prev !== null) for (i = main.length - 1; i >= 0; i--) if (itemId(main[i]) === prev) { at = i; break; }
            if (at >= 0) main.splice(at + 1, 0, x); else if (prev === null) main.unshift(x); else main.push(x);
        });
        return main;
    }
    // one key: c holds the tombstones of both sides for it, whether the other side is from before 2.4, which side saved it last
    function mergeKey(b, l, r, c) {
        c.back = []; c.drop = 0; c.oldDrop = 0;
        if (l === undefined && r === undefined) {
            if (b === undefined || c.gl[""] || c.gr[""]) return undefined;
            c.back.push("(all)");
            return b;                                         // gone from both without a word: the last copy both had
        }
        var v = l === undefined ? oneSide(b !== undefined, b, r, "l", "", true, c)
              : r === undefined ? oneSide(b !== undefined, b, l, "r", "", true, c)
              : m4(b, l, r, c, 0, "");
        // a screen before 2.4 that left out most of it: lost there, not taken out (a list taken out by hand goes item by item, and a few at a time)
        var size = Object.keys(entries(l)).length;
        if (c.old && c.oldDrop >= 3 && c.oldDrop * 2 >= size) { c.old = false; TV.log("account: a copy from an older screen lacks " + c.oldDrop + " of " + size + " entries: kept"); return mergeKey(b, l, r, c); }
        return v;
    }
    // the tombstones of both sides, minus what is there again (put back on one side), the old ones and the excess
    function goneMerged(gl, gr, merged) {
        var out = {};
        Object.keys(Object.assign({}, gl, gr)).forEach(function (k) {
            var t = {}, a = gl[k] || {}, z = gr[k] || {}, v = merged[k], s = v === undefined ? null : shape(k, v);
            Object.keys(Object.assign({}, a, z)).forEach(function (p) { t[p] = Math.max(a[p] || 0, z[p] || 0); });
            Object.keys(t).forEach(function (p) {
                if (!s) return;
                if (p === "") { delete t[p]; return; }
                var i = deep(k) ? p.indexOf("/") : -1;
                if (i < 0 ? s.top[p] : s.sub[p.slice(0, i)] && s.sub[p.slice(0, i)][p.slice(i + 1)]) delete t[p];
            });
            trimGone(t);
            if (Object.keys(t).length) out[k] = t;
        });
        return out;
    }
    /* (2.0) A playlist added after the sync that brought its things (My List, resume points… kept under its mark, it
       was not on this screen yet): the same on both sides, so nothing "changed", and they stayed under the mark, out
       of sight. Such a key is written again here, with this screen's own number for that playlist. */
    function holdsMark(key, m) {
        var t = null;
        try { t = global.localStorage.getItem(PFX + key); } catch (e) {}
        return !!t && m.toLocal.some(function (p) { return t.indexOf(p[0]) >= 0; });
    }
    var applying = false, guidesCame = false;
    function apply(key, v, m) {
        if (CONN.test(key) && (v === null || v === undefined)) return;          // (2.1.1) never emptied by a sync
        applying = true;
        try {
            v = swap(v, m.toLocal);
            if (key === "sources" && Array.isArray(v)) {
                // a playlist new here takes a number of its own (the mark it came with names it on every screen); this
                // screen's MAC portals stay
                v = v.map(function (x) { if (isObj(x) && /^~/.test(String(x.id))) { x = Object.assign({}, x); x.id = TV.uid(); } return x; });
                var mineS = TV.load("sources", []) || [];
                v = v.map(function (x) {                       // (2.5, #182) noBase: this screen's own stays
                    var y = isObj(x) && x.type === "plex" ? mineS.filter(function (z) { return z && z.id === x.id; })[0] : null;
                    return y && y.base ? Object.assign({}, x, { base: y.base }) : x;
                });
                mineS.forEach(function (x) { if (x && (x.type === "stalker" || x.file) && !v.some(function (y) { return y && y.id === x.id; })) v.push(x); });
            }
            if (/^prefs(@|$)/.test(key) && (v === null || isObj(v))) {       // this screen's own settings stay (even when the rest goes)
                var mine = TV.load(key, {}) || {}, gone = v === null;
                v = Object.assign({}, v);
                ownPrefs().forEach(function (p) { if (has(mine, p)) v[p] = mine[p]; else delete v[p]; });
                if (!same(mine.myGuides || [], v && v.myGuides || [])) guidesCame = true;
                if (gone && !Object.keys(v).length) v = null;
            }
            try { v = keepOwn(v, JSON.parse(global.localStorage.getItem(PFX + key) || "null")); } catch (e) {}          // (3.1)
            rawSave(key, v);
            lastShape[key] = shape(key, v);              // (2.4) what the next save here is compared with
        } finally { applying = false; }
    }
    // written with the screen's storage as TV.save does, without the profile's renaming (the keys are already full)
    function rawSave(key, v) {
        try { if (v === null || v === undefined) global.localStorage.removeItem(PFX + key); else global.localStorage.setItem(PFX + key, JSON.stringify(v)); } catch (e) {}
        if (TV.forget) TV.forget(key);
    }
    // what both sides had at the last sync (the base of the next merge), kept on this screen
    var baseMemo;
    function base() { if (baseMemo === undefined) { try { baseMemo = JSON.parse(global.localStorage.getItem(PFX + "syncBase") || "null"); } catch (e) { baseMemo = null; } } return baseMemo; }
    function setBase(b) { baseMemo = b; try { if (b) global.localStorage.setItem(PFX + "syncBase", JSON.stringify(b)); else global.localStorage.removeItem(PFX + "syncBase"); } catch (e) {} }
    /* What the screen held for the account before (see signIn): kept on it, and given back to that account (an empty
       start for one it was not). Once per sign in: a sync tried again after it already holds the new account's. */
    function putAside(a, here) {
        var was = null, now = ownerOf(a.email);
        try { was = JSON.parse(global.localStorage.getItem(PFX + "aside") || "null"); } catch (e) {}
        try { global.localStorage.setItem(PFX + "aside", JSON.stringify({ o: a.fresh, k: here })); } catch (e) { TV.log("account: could not put aside what was here: " + e.message); }
        a.aside = 1; setAcct(a);
        return was && was.o === now && isObj(was.k) ? was.k : {};
    }
    var busy = null, soon = null, lastErr = "", dirty = false, pulledAt = 0;
    /* (3.8, Reddit) A TV back from standby: its network comes a few seconds after its picture, and a connection from before
       can stay silent for minutes. A sync that failed was only tried again 10 minutes later, one without an answer held
       every later one: a movie gone on with on the phone started again where the TV had left it. An answer has its time
       (within), a failure is tried again soon (RETRY), and js/osd.js can wait for the next good one (fresh) */
    var RETRY = [3000, 8000, 20000, 60000, 180000], failN = 0, waiters = [];
    function within(p, ms) {
        return new Promise(function (ok, no) {
            var t = setTimeout(function () { no(new Error("Failed to fetch (no answer in " + Math.round(ms / 1000) + " s)")); }, ms);
            p.then(function (v) { clearTimeout(t); ok(v); }, function (e) { clearTimeout(t); no(e); });
        });
    }
    // null: signed out, or asked less than age ms ago; else a promise of the next good sync (25 s at most)
    function fresh(age) {
        if (!acct() || !S || Date.now() - pulledAt < age) return null;
        return new Promise(function (ok, no) {
            var w = { ok: ok, t: setTimeout(function () { waiters.splice(waiters.indexOf(w), 1); no(new Error("late")); }, 25000) };
            waiters.push(w);
            syncSoon(0);
        });
    }
    function syncNow() {
        var a = acct();
        if (!a || !S) return Promise.resolve(false);
        if (busy) return busy;
        var key, changed = [], tries = 0, sent = false;
        dirty = false;
        busy = dataKey(a).then(function (k) {
            key = k;
            return (function round() {
                return within(api("/v1/sync", {}, a.token), failN ? 25000 : 10000).then(function (r) {
                    var remote = {}, rt = {}, rg = null;
                    /* (2.4, #133) only the server's own answer is read: a page of the network (a hotel's, an operator's while
                       a SIM card changes) or a proxy answers 200 too, its text read as {}: "the account has nothing", and
                       everything not changed since the last sync went, here and then on every screen */
                    if (!isObj(r) || typeof r.version !== "number" || (r.data !== null && r.data !== undefined && typeof r.data !== "string") || (r.version > 0 && !r.data)) throw badAnswer("sync");
                    var got = r.data ? open(key, r.data).then(function (b) {
                        var o = JSON.parse(new TextDecoder().decode(b));
                        if (!isObj(o) || (o.keys !== undefined && !isObj(o.keys))) throw badAnswer("copy");
                        if (o.v === 2) { remote = o.keys || {}; rt = o.times || {}; rg = isObj(o.gone) ? o.gone : null; }
                        else Object.keys(o.keys || {}).forEach(function (k2) { var e = o.keys[k2]; if (e && e.v !== null) { remote[k2] = e.v; rt[k2] = e.t; } });   // (the first test accounts)
                    }) : Promise.resolve();
                    return got.then(function () {
                        var m = marks(), here = snapshot(m), local = here, b0 = (a.version && base()) || {}, t = times(), merged = {}, mt = {}, ks = {}, notHere = {}, back = [], held = {};
                        ownOut(remote, held); ownOut(b0);
                        var moved = newMarks(remote); newMarks(b0);          // (2.5, #182)
                        if (moved.length && rg) rg = swapGone(rg, moved);
                        // (2.4) the tombstones by the marks, as the keys (gl0: as noted here, for what is noted while this sync runs)
                        var gl0 = JSON.parse(JSON.stringify(gone())), gl = swapGone(gl0, m.toMark), gr = rg ? swapGone(rg, m.toMark) : null;
                        var first = function (k2, p) { return !(isObj(b0[k2]) && has(b0[k2], p)); };
                        var gm = gr;                          // what the merge reads; the account keeps gr whole, for the other screens
                        ownGone(gl, first);
                        if (gr && connOn()) { gm = JSON.parse(JSON.stringify(gr)); ownGone(gm, first); }
                        if (a.fresh && !a.aside) {      // another account's history: not merged, put aside
                            local = putAside(a, here);
                            if (here.prefs && !remote.prefs && !local.prefs) local.prefs = here.prefs;    // (its settings stay if the account has none yet)
                            gl = {};
                        }
                        [local, remote, b0].forEach(function (o) { Object.keys(o).forEach(function (k2) { ks[k2] = 1; }); });
                        lookKept(remote.sources);
                        Object.keys(ks).forEach(function (k2) {
                            // (2.1.1) not this screen's to take (its playlists with Sync Playlists and Accounts off): kept as it is
                            // (and left out of this screen's base: taken later, they are new here, not removed)
                            if (!syncs(k2)) { notHere[k2] = 1; if (remote[k2] !== undefined) { merged[k2] = remote[k2]; mt[k2] = rt[k2] || 1; } return; }
                            // (2.4) the tombstones of both sides, by the marks (swapGone above), as the keys came
                            var c = { gl: gl[k2] || {}, gr: (gm && gm[k2]) || {}, old: !rg && !!r.data, newer: (rt[k2] || 0) > (t[k2] || 0), deep: deep(k2),
                                // (2.5.4) no time here: Sync Playlists and Accounts turned on just now. What this screen has is never taken for deleted
                                tl: t[k2] || (CONN.test(k2) ? Date.now() : 0), tr: rt[k2] || 0 };
                            var v = mergeKey(b0[k2], local[k2], remote[k2], c);
                            if (c.back.length) back.push(k2 + " (" + c.back.slice(0, 3).join(", ") + (c.back.length > 3 ? "…" : "") + ")");
                            if (v === undefined) return;
                            merged[k2] = v;
                            mt[k2] = Math.max(rt[k2] || 0, t[k2] || 0) || 1;
                        });
                        if (back.length) TV.log("account: kept, lost on one side but never taken out: " + back.slice(0, 6).join("; "));
                        // (2.4) a copy of what goes here first, when it takes favorites, hidden categories or their order away (js/safety.js)
                        var shrinks = Object.keys(here).some(function (k2) {
                            if (!syncs(k2) || !/^(prefs|favs|hidden|hiddenChans|chanGroups|mylist|profiles)(@|$)/.test(k2)) return false;
                            var e2 = entries(merged[k2]);
                            return Object.keys(entries(here[k2])).some(function (id) { return !e2[id]; });
                        });
                        if (shrinks && TV.safety) TV.safety.keep("sync");
                        // here: what came from there (and for another account, what the screen held goes)
                        Object.keys(Object.assign({}, here, ks)).forEach(function (k2) {
                            if (!syncs(k2)) return;
                            if (same(merged[k2], here[k2]) && !holdsMark(k2, m)) return;
                            apply(k2, merged[k2] === undefined ? null : merged[k2], m);
                            changed.push(k2);
                        });
                        var mg = goneMerged(gl, gr || {}, merged);
                        // there: when it differs from what the server has
                        var pushNeeded = !r.data || !rg || Object.keys(ks).some(function (k2) { return !same(merged[k2], remote[k2]); }) || !same(mg, rg);
                        var done = function (version) {
                            var nb = {}; Object.keys(merged).forEach(function (k2) { if (!notHere[k2]) nb[k2] = merged[k2]; }); setBase(nb);
                            Object.keys(mt).forEach(function (k2) { if (notHere[k2]) delete t[k2]; else t[k2] = mt[k2]; }); setTimes(t);
                            // (2.4) taken out here since the snapshot (a save while it was sent) stays noted for the next time;
                            // kept here with this screen's own numbers, as noteGone notes them
                            var g = gone(), mine = swapGone(mg, m.toLocal);
                            if (mg.sources) mine.sources = Object.assign({}, mg.sources);      // (2.5.4) by their marks here too (byMark)
                            Object.keys(g).forEach(function (k2) { Object.keys(g[k2]).forEach(function (p) { if (!(gl0[k2] && gl0[k2][p] >= g[k2][p])) { mine[k2] = mine[k2] || {}; mine[k2][p] = g[k2][p]; } }); });
                            setGone(mine); writeGone();
                            return version;
                        };
                        if (!pushNeeded) return done(r.version);
                        return seal(key, te.encode(JSON.stringify({ v: 2, keys: ownBack(merged, held), times: mt, gone: mg }))).then(function (blob) {
                            return within(api("/v1/sync", { method: "PUT", body: { base: r.version, data: blob } }, a.token), 45000).then(function (w) {
                                if (!isObj(w) || typeof w.version !== "number" || w.version <= r.version) throw badAnswer("put");
                                sent = true; return done(w.version);
                            }, function (e) {
                                if (e.status === 409 && ++tries < 3) return round();       // another screen wrote first: again, with its data
                                if (e.code === "too_big" || e.status === 413) { e.code = "too_big"; isFull(merged); }
                                throw e;
                            });
                        });
                    });
                });
            })();
        }).then(function (version) {
            var b = acct();
            if (b) { b.version = version; b.at = Date.now(); delete b.first; delete b.fresh; delete b.aside; setAcct(b); setOwner(ownerOf(b.email)); }
            lastErr = ""; pulledAt = Date.now(); failN = 0; if (sent) fullAt = 0;
            if (changed.length) TV.log("account: " + changed.length + " things came from another screen (" + changed.slice(0, 6).join(", ") + ")" + (sent ? ", sent" : ""));
            if (changed.some(function (k2) { return /^prefs(@|$)/.test(k2); }) && TV.onPrefsSynced) TV.onPrefsSynced();
            if (guidesCame) { guidesCame = false; if (TV.epg && TV.epg.mineAgain) TV.epg.mineAgain(); }
            if (changed.some(function (k2) { return RELOAD.test(k2); })) restartWhenIdle();
            if (changed.length && TV.data && TV.data.resumeChanged) { syncFire = true; TV.data.resumeChanged(); syncFire = false; }
            busy = null;
            waiters.splice(0).forEach(function (w) { clearTimeout(w.t); w.ok(true); });
            return true;
        }, function (e) {
            busy = null; dirty = true;
            lastErr = why(e);
            TV.log("account: sync failed: " + (e.code || e.message));
            if (e.status === 401) { setAcct(null); setBase(null); }      // signed out elsewhere (password changed, screen removed)
            else if (e.code !== "too_big" && failN < RETRY.length && !document.hidden) syncSoon(RETRY[failN++]);
            fire();
            throw e;
        });
        return busy;
    }
    /* (2.5.2, report #357) An account over its limit: every change read, merged and encrypted it all again for nothing, every
       few seconds. After such a refusal, tried again with the 10-minute sync only, and what takes the room is in the log */
    var fullAt = 0, fullSaid = false;
    function isFull(keys) {
        fullAt = Date.now();
        if (fullSaid) return;
        fullSaid = true;
        var l = Object.keys(keys || {}).map(function (k) { return [k, (JSON.stringify(keys[k]) || "").length]; }).sort(function (a, b) { return b[1] - a[1]; });
        TV.log("account: too big, " + Math.round(l.reduce(function (n, x) { return n + x[1]; }, 0) / 1024) + " KB: " + l.slice(0, 5).map(function (x) { return x[0].replace(/@.*/, "@…") + " " + Math.round(x[1] / 1024); }).join(", "));
        TV.toast(why({ code: "too_big" }), true);
    }
    function syncSoon(ms) {
        if (fullAt && Date.now() - fullAt < 9 * 60000) return;
        clearTimeout(soon);
        soon = setTimeout(function () { syncNow().catch(function () {}); }, ms === undefined ? 4000 : ms);
    }
    /* Profiles, hidden titles or groups from another screen: the page starts again once nothing plays and no key
       came for a minute (they are read at start) */
    var restartTimer = null;
    function restartWhenIdle() {
        clearTimeout(restartTimer);
        (function wait() {
            restartTimer = setTimeout(function () {
                var playing = TV.player && TV.player.current && TV.player.current();
                // nor over a window still open (a code shown to type on another screen, Who's Watching)
                var shown = document.querySelector(".alert.is-open, .menu.is-open, .who.is-open, .pin.is-open");
                if (playing || shown || document.hidden || Date.now() - (TV.keyAt || 0) < 60000) { wait(); return; }
                TV.log("account: restarting to show what came from another screen");
                try { global.location.reload(); } catch (e) {}
            }, 15000);
        })();
    }

    /* Every save of a synced key: its time noted, sent a few seconds later. During a video its resume point is saved
       every few seconds: sent every 2 minutes then, and at once when the video stops (the phone finds it there). */
    var save0 = TV.save, lastPush = 0, syncFire = false;
    function playing() { return !!(TV.player && TV.player.current && TV.player.current()); }
    TV.save = function (key, value) {
        var full = TV.fullKey ? TV.fullKey(key) : key;
        // (2.4) before it is written: what this save takes out of the value saved last (the only entries that go elsewhere)
        if (!applying && acct() && syncs(full)) noteGone(full, value);
        var r = save0.apply(this, arguments);
        // signed in only: without an account the times serve nothing (a first sign in merges both sides)
        if (!applying && acct()) {
            if (syncs(full)) {
                var t = times(); t[full] = Date.now(); setTimes(t); dirty = true;
                if (!/^(resume|watchlog)(@|$)/.test(full) || !playing()) syncSoon(3000);          // (2.5) js/watchlog.js: noted every minute or so too
                else if (Date.now() - lastPush > 120000) { lastPush = Date.now(); syncSoon(1000); }
            }
            // (2.0) a playlist added: what the account kept for it becomes its own (holdsMark, above)
            else if (full === "sources") syncSoon(3000);
        }
        return r;
    };
    // (2.4) a key dropped by the app (a profile's things when it is deleted): taken out, said to the others
    function dropped(full) { if (!applying && acct() && syncs(full)) { noteGone(full, null); var t = times(); t[full] = Date.now(); setTimes(t); dirty = true; syncSoon(3000); } }
    var drop0 = TV.drop, dropKey0 = TV.dropKey;
    if (drop0) TV.drop = function (key) { dropped(TV.fullKey ? TV.fullKey(key) : key); return drop0.apply(this, arguments); };
    if (dropKey0) TV.dropKey = function (full) { dropped(full); return dropKey0.apply(this, arguments); };
    // a video stopped (js/osd.js): its resume point sent now
    if (TV.data && TV.data.resumeChanged) {
        var rc0 = TV.data.resumeChanged;
        TV.data.resumeChanged = function () { var r = rc0.apply(this, arguments); if (!syncFire && acct() && dirty) { lastPush = Date.now(); syncSoon(300); } return r; };
    }
    setInterval(function () { if (acct() && !document.hidden) syncNow().catch(function () {}); }, 10 * 60 * 1000);
    // APL TV going away (Home, the screen off, another app): what changed goes now; coming back: what the others did
    document.addEventListener("visibilitychange", function () {
        if (!acct()) return;
        if (document.hidden) { if (dirty) { clearTimeout(soon); syncNow().catch(function () {}); } }
        else { failN = 0; syncSoon(Date.now() - pulledAt > 5000 ? 200 : 2000); }
    });
    global.addEventListener("online", function () { if (acct() && lastErr) { failN = 0; syncSoon(500); } });
    global.addEventListener("pagehide", function () { if (acct() && dirty) syncNow().catch(function () {}); });
    setTimeout(function () { if (acct()) syncNow().catch(function () {}); }, 1500);

    /* ---------- the account's page in Settings ---------- */
    function me() { var a = acct(); return a ? api("/v1/me", {}, a.token) : Promise.reject(new Error("signed_out")); }
    function removeDevice(id) { var a = acct(); return api("/v1/devices/" + id, { method: "DELETE" }, a.token); }
    function changePassword(oldPw, newPw) {
        var a = acct(), d, nd, salt = b64u(rand(16));
        return api("/v1/prelogin", { body: { email: a.email } }).then(function (pl) { return derive(oldPw, pl.salt, pl.iter); }).then(function (x) {
            d = x; return derive(newPw, salt, ITER);
        }).then(function (x) {
            nd = x; return seal(nd.kek, unb64u(a.key));
        }).then(function (wkey) { return api("/v1/password", { body: { auth: d.auth, nauth: nd.auth, salt: salt, iter: ITER, wkey: wkey } }, a.token); });
    }
    function deleteAccount(pw) {
        var a = acct();
        return api("/v1/prelogin", { body: { email: a.email } }).then(function (pl) { return derive(pw, pl.salt, pl.iter); }).then(function (d) {
            return api("/v1/account/delete", { body: { auth: d.auth } }, a.token);
        }).then(function () { setAcct(null); setBase(null); });
    }

    /* ---------- (2.0, n°128) to another screen ----------
       Everything this screen holds of yours, the playlists and their logins too (an account never takes those): sealed
       here with a code of 10 letters and digits (AES-GCM, a key from the code), kept by the server one hour under the
       code's fingerprint, given once. The new screen types the code, opens the box and takes it all, then restarts.
       A computer can also keep it in a file. This screen's own settings (picture mode, sound delay…) stay out. */
    var MOVE = /^(sources|debrid|tmdbKey|plexTv|trakt|prefVersion|virtItems)(@[A-Za-z0-9_-]+)?$/;
    function moveKey(k) { return SYNC.test(k) || MOVE.test(k); }
    function packAll() {
        var keys = {}, n = 0;
        for (var i = 0; i < global.localStorage.length; i++) {
            var full = global.localStorage.key(i);
            if (!full || full.indexOf(PFX) !== 0 || !moveKey(full.slice(PFX.length))) continue;
            var k = full.slice(PFX.length), v = global.localStorage.getItem(full);
            if (/^prefs(@|$)/.test(k)) { try { var o = JSON.parse(v) || {}; ownPrefs(true).forEach(function (d) { delete o[d]; }); v = JSON.stringify(o); } catch (e) {} }
            if (/fold/.test(v)) { try { var w0 = JSON.parse(v), w1 = noOwn(w0); if (w1 !== w0) v = JSON.stringify(w1); } catch (e) {} }          // (3.1)
            keys[k] = v; n++;
        }
        return { app: "APL TV", v: 1, at: Date.now(), from: device(), n: n, keys: keys };
    }
    function summary(pk) {
        var src = [], prof = [];
        try { src = JSON.parse(pk.keys.sources || "[]") || []; } catch (e) {}
        try { prof = JSON.parse(pk.keys.profiles || "[]") || []; } catch (e) {}
        if (TV.NO_TORRENTS) src = src.filter(function (s) { return s.type !== "debrid"; });
        return { from: pk.from || "", at: pk.at || 0, playlists: src.length, names: src.map(function (s) { return s.name || ""; }).filter(Boolean).slice(0, 4), profiles: Array.isArray(prof) ? prof.length : 0 };
    }
    function unpackAll(pk) {
        if (!pk || pk.app !== "APL TV" || !pk.keys) throw new Error(T("This is not something of APL TV."));
        var drop = [];
        for (var i = 0; i < global.localStorage.length; i++) { var full = global.localStorage.key(i); if (full && full.indexOf(PFX) === 0 && moveKey(full.slice(PFX.length))) drop.push(full); }
        // this screen's own settings (picture mode, sound delay…) stay as they are here
        var mine = {};
        drop.forEach(function (f) { if (/^apltv\.prefs(@|$)/.test(f)) { try { mine[f] = JSON.parse(global.localStorage.getItem(f)) || {}; } catch (e) {} } });
        // (2.4) what "Replace" takes out here is taken out, not lost: the account's copy follows (see noteGone)
        if (acct()) {
            var t = times(), now = Date.now(), ks = {};
            drop.forEach(function (f) { ks[f.slice(PFX.length)] = 1; });
            Object.keys(pk.keys).forEach(function (k) { ks[k] = 1; });
            Object.keys(ks).forEach(function (k) {
                if (!syncs(k)) return;
                var v = null;
                try { if (pk.keys[k] !== undefined) v = JSON.parse(pk.keys[k]); } catch (e) {}
                noteGone(k, v); t[k] = now;
            });
            setTimes(t); writeTimes(); writeGone();
        }
        var stay = {};                                    // (3.1) this screen's own folders, and what names them
        drop.forEach(function (f) { try { var v = JSON.parse(global.localStorage.getItem(f)); if (hasOwn(v)) stay[f] = v; } catch (e) {} });
        drop.forEach(function (f) { global.localStorage.removeItem(f); });
        Object.keys(pk.keys).forEach(function (k) {
            if (!moveKey(k)) return;
            var v = pk.keys[k], here = mine[PFX + k];
            if (here) { try { var o = JSON.parse(v) || {}; ownPrefs(true).forEach(function (d) { if (here[d] !== undefined) o[d] = here[d]; }); Object.keys(WITH_LISTS).forEach(function (d) { if (o[d] === undefined && here[d] !== undefined) o[d] = here[d]; }); v = JSON.stringify(o); } catch (e) {} }
            global.localStorage.setItem(PFX + k, v);
        });
        Object.keys(stay).forEach(function (f) { try { global.localStorage.setItem(f, JSON.stringify(keepOwn(JSON.parse(global.localStorage.getItem(f) || "null"), stay[f]))); } catch (e) {} });
    }
    function moveCode() { var A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", r = rand(10), s = ""; for (var i = 0; i < 10; i++) s += A[r[i] % 32]; return s; }
    function moveId(code) { return S.digest("SHA-256", te.encode("apl-tv-move:" + code)).then(function (h) { return b64u(new Uint8Array(h)); }); }
    function moveOut() {
        needCrypto();
        var code = moveCode(), pk = packAll();
        return Promise.all([moveId(code), derive(code, "move", 100000)]).then(function (r) {
            return seal(r[1].kek, te.encode(JSON.stringify(pk))).then(function (data) { return api("/v1/move", { body: { id: r[0], data: data } }); });
        }).then(function (j) { return { code: normCode(code), expires: j.expires, n: pk.n, sum: summary(pk) }; });
    }
    // the box opened; given once by the server, so kept in memory until "Replace" or "Cancel"
    function moveIn(code) {
        needCrypto();
        code = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (code.length !== 10) return Promise.reject(new Error(T("The code has 10 letters and digits.")));
        return Promise.all([moveId(code), derive(code, "move", 100000)]).then(function (r) {
            return api("/v1/move/" + r[0]).then(function (j) { return open(r[1].kek, j.data); });
        }).then(function (bytes) {
            var pk = JSON.parse(new TextDecoder().decode(bytes));
            return { pack: pk, sum: summary(pk) };
        }, function (e) { if (e && e.status === 404) throw new Error(T("No screen sent anything with this code, or it was more than an hour ago.")); throw e; });
    }

    /* (2.3) the phone as a remote, Watch on TV (js/remote.js): this screen's token for the WebSocket, and what the
       account's screens say to each other sealed with a key made from the data key (the server passes letters only) */
    var remoteKey = null;
    function rkey() {
        var a = acct();
        if (!a || !S) return Promise.reject(new Error("signed_out"));
        if (!remoteKey || remoteKey.of !== a.key) remoteKey = { of: a.key, p: S.digest("SHA-256", te.encode("apl-tv-remote:" + a.key)).then(function (h) { return S.importKey("raw", new Uint8Array(h), "AES-GCM", false, ["encrypt", "decrypt"]); }) };
        return remoteKey.p;
    }
    var remote = {
        token: function () { var a = acct(); return a ? a.token : ""; },
        device: device,
        there: function () { var a = acct(); return a ? api("/v1/remote", {}, a.token) : Promise.reject(new Error("signed_out")); },
        seal: function (text) { return rkey().then(function (k) { return seal(k, te.encode(text)); }); },
        open: function (w) { return rkey().then(function (k) { return open(k, w); }).then(function (b) { return new TextDecoder().decode(b); }); }
    };

    TV.account = {
        remote: remote, markOf: markOf,            // (2.4) js/data.js removeSource: a profile's playlist deleted here, still known on the other screens
        moveOut: moveOut, moveIn: moveIn, packAll: packAll, unpackAll: unpackAll, summary: summary,
        signedIn: function () { return !!acct(); },
        email: function () { var a = acct(); return a ? a.email : ""; },
        lastSync: function () { var a = acct(); return a ? a.at : 0; },
        lastError: function () { return lastErr; },
        fresh: fresh,
        waiting: function () { return connOn() ? null : kept; },          // (2.5.5, #192)
        can: function () { return !!S; },
        signUp: signUp, logIn: logIn, logOut: logOut, recover: recover, startLink: startLink, syncNow: syncNow,
        me: me, removeDevice: removeDevice, changePassword: changePassword, deleteAccount: deleteAccount,
        why: why, normCode: normCode, server: server,
        // (2.3) a call to the server with this screen's sign in (js/friends.js)
        call: function (path, o) { var a = acct(); if (!a) { var e = new Error("signed_out"); e.code = "signed_out"; return Promise.reject(e); } return api(path, o || {}, a.token); },
        onChange: function (f) { listeners.push(f); },
        x: { snapshot: snapshot, marks: marks, apply: apply },          // tools/folders-check.js
        plan: planNow, refreshPlan: refreshPlan, onPlan: function (f) { planListeners.push(f); }
    };
    // (2.0) Supporter or Lifetime: profiles 4 to 6, kids profiles, the map of episode ratings (js/core.js, ui.js, detail.js)
    TV.supporter = function () { var p = planNow().plan; return p === "supporter" || p === "lifetime"; };
    // (2.6) the themes that dress the whole app (js/worlds.js, there before this file): put on, or taken off, with the plan
    if (TV.worlds) {
        planListeners.push(TV.worlds.apply);
        if (document.readyState !== "loading") TV.worlds.apply();
    }
})(window);

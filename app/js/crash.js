/* ============================================================
   crash.js: "Oops! APL TV stopped", after a stop without warning.

   At start-up (js/app.js), the previous session's black box (js/core.js TV.blackbox) says whether APL TV left the
   screen normally (Quit, a restart, the background, the TV's standby) or stopped while it was on screen. On Android
   the app also says why (MainActivity / Crash.java): the error itself, its page stopped by Android, or Android 11's
   own reason (memory, no answer…).

   (2.5) Of 148 reports without a reason read on 22 December, a third had been opened again hours later: a TV turned off
   or unplugged, or APL TV closed in the background with its note still in the TV's memory. The note is on the disk at
   once now (js/core.js), and what is no stop of APL TV is only written in the log (last, below).

   Then a box offers to send the report to the developer: Send, Always Send, Show the Report, Don't Send
   (Settings › About › Crash Reports: Ask, Always, Never). The report goes to APL TV's relay (tools/crash-relay),
   which opens an issue in the developer's private GitHub repository: the app holds no GitHub key. The log never
   has passwords (TV.redact); the providers' addresses are cut out here too.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t;

    // The relay (tools/crash-relay/README.md). Development builds can point at a test one (localStorage apltv.crashRelay).
    var RELAY = "https://apl-tv-crash.apl-tv.workers.dev";
    function relay() {
        var o = "";
        try { if (TV.DEV) o = global.localStorage.getItem("apltv.crashRelay") || ""; } catch (e) {}
        return (o || RELAY).replace(/\/+$/, "");
    }

    /* Addresses of the services everyone uses stay readable; any other server (a provider's, a local address) is
       cut to *** */
    var KNOWN = /(^|\.)(github\.com|githubusercontent\.com|themoviedb\.org|tmdb\.org|imdb\.com|imdbws\.com|espn\.com|365scores\.com|iptv-epg\.org|epg\.pw|youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com|stremio\.com|strem\.io|strem\.fun|wikipedia\.org|wikimedia\.org|wikidata\.org|lfp\.fr|ligue1\.com|ntfy\.sh|plex\.tv|opensubtitles\.org|127\.0\.0\.1|localhost)(:\d+)?$/i;
    function mask(s) {
        s = TV.redact(String(s)).replace(/(\b[a-z][a-z0-9+.-]*:\/\/)([^\/\s"'?#<>]+)/gi, function (all, scheme, host) { return KNOWN.test(host) ? all : scheme + "***"; });
        // a source's name is its server's address when you didn't name it ("refresh of xyz.example.com: …")
        privateWords().forEach(function (w) { s = s.split(w).join("***"); });
        /* (2.5) and what is said without its http://: a server with its port or after these words (a guide's address, a
           playlist taken out since, crash reports #293 #304), an IP address in a network error (#225) */
        s = s.replace(/\b(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*:\d{2,5}\b/gi, function (all) { return /\.(js|html|css|json|java|kt):\d+$/i.test(all) || KNOWN.test(all) ? all : "***"; })
             .replace(/\b(refresh of|refresh|your guide|playlist|background|load|series of|connect to|resolve host) ("?)(?:[a-z0-9-]+\.)+[a-z]{2,}(?=[ :\/"])/gi, "$1 $2***")
             .replace(/(^|[^\d.])(?!127\.)\d{1,3}(?:\.\d{1,3}){3}(?![\d.])/g, "$1***");
        return s;
    }
    var words = null;
    function privateWords() {
        if (words) return words;
        words = [];
        try {
            (TV.data && TV.data.sources ? TV.data.sources() : []).forEach(function (src) {
                [src.name, src.server, src.url, src.portal, src.user].forEach(function (v) {
                    v = String(v || "");
                    var host = /^[a-z][a-z0-9+.-]*:\/\/([^\/:?#]+)/i.exec(v);
                    if (host) words.push(host[1]);
                    if ((v.length >= 5 || (src.folder && v.length > 1)) && v !== "APL TV") words.push(v);          // (3.1) a folder's name, short too
                });
            });
        } catch (e) {}
        words.sort(function (a, b) { return b.length - a.length; });      // the longest first: a full address before its host
        return words;
    }

    function android() {
        try { return TV.ANDROID && global.APLAndroid && global.APLAndroid.crashReport ? JSON.parse(global.APLAndroid.crashReport() || "{}") : null; } catch (e) { return null; }
    }
    function model() {
        try {
            if (TV.WEBOS) return JSON.parse((global.webOSSystem || global.PalmSystem || {}).deviceInfo || "{}").modelName || "";
            if (TV.TIZEN) { var p = global.webapis && global.webapis.productinfo; if (p) { try { return p.getRealModel(); } catch (e) { return p.getModel(); } } }
            if (TV.ANDROID && global.APLAndroid && global.APLAndroid.model) return global.APLAndroid.model() || "";
        } catch (e) {}
        return "";
    }
    function apk() { try { return TV.ANDROID && global.APLAndroid && global.APLAndroid.version ? global.APLAndroid.version() || "" : ""; } catch (e) { return ""; } }
    // (2.1.2) an iPhone was "android" and a computer "preview" (#113: a Windows user, not the developer's test page)
    function platform() { return TV.IOS ? "ios" : TV.ANDROID ? "android" : TV.WEBOS ? "webos" : TV.TIZEN ? "tizen" : TV.DESKTOP ? "desktop" : TV.WEB ? "web" : "preview"; }
    function os() { return String(navigator.userAgent || "").replace(/\s+APLTV-Android$/, "").slice(0, 160); }

    /* What happened last time, or null when APL TV left normally */
    var vids = 0;               // (3.6) how many times the video just opened closed APL TV (vidCount)
    var seen = null;            // (2.1.3) the black box and Android's answer, read once (after4k)
    function last() {
        var p = TV.blackbox && TV.blackbox.prev, a = android() || {};
        var onScreen = !!(p && p.v === 1 && p.shown && !p.end);
        var java = a.crash || null, page = a.page || null, exit = a.exit || null;
        seen = { p: p, exit: exit, java: java, page: page, onScreen: onScreen };
        /* (2.0) Android 11 and later say how the app's last process ended: updated while open (a new version installed
           over it), stopped by the person, or quit by itself is no crash (installing over an open app sent reports) */
        if (exit && exit.normal && !java && !page) { TV.log("last session ended normally (Android: " + exit.normal + "): not reported"); return null; }
        /* (2.4.2) a Xiaomi (MIUI, HyperOS) says "other" when the person swipes the app away from the recent apps, its
           words in the description: SwipeUpClean, OneKeyClean for the clear-all button (crash report #229). Stopped by
           the person. Its memory cleaner has other words and stays reported. */
        if (exit && exit.reason === "stopped by the system" && /^(SwipeUpClean|OneKeyClean)\b/i.test(String(exit.desc || "")) && !java && !page) {
            TV.log("last session ended normally (Android: swiped away from the recent apps, " + exit.desc + "): not reported");
            return null;
        }
        /* (2.1.3) Android closed it while it was not on screen (importance 300 and more: a service, the background), and
           not for a crash nor for no answer: Android ending an app it keeps in the background is no stop of APL TV (crash
           reports #120 and #124: an app of 1.4 around the page never told it it had left the screen) */
        var restarted = false, bad = exit && (exit.reason === "crash" || exit.reason === "native crash" || exit.reason === "not responding");
        if (exit && exit.reason && !bad && exit.importance >= 300 && !java && !page) {
            TV.log("last session ended in the background (Android: " + exit.reason + ", importance " + exit.importance + "): not reported");
            return null;
        }
        /* (2.5) a native crash once APL TV had left the screen, and nothing on where (Android 12 and later say it): the person
           saw nothing stop, and the report says nothing to look for (#344, Android 11) */
        if (exit && exit.reason === "native crash" && exit.importance >= 300 && !exit.trace && !java && !page) {
            TV.log("last session ended in the background (Android: native crash, no trace kept, importance " + exit.importance + "): not reported");
            return null;
        }
        /* (2.5) the app around the page is another one than last time: installed again over it, which ends it while it is
           open (Fire TV Stick, crash report #345: 2.1.2, then 2.4.9 two minutes later). Android 11 says "updated" by
           itself (above); an older Android, a Samsung or an LG say nothing. */
        var shellWas = p ? shellOf(p) : "";
        if (onScreen && !java && !page && !bad && shellWas && shellWas !== String(global.TV_UPDATE && global.TV_UPDATE.installed || "")) {
            TV.log("last session ended when APL TV was installed again (" + shellWas + ", then " + global.TV_UPDATE.installed + "): not reported");
            return null;
        }
        /* (2.4.2) the app had left the screen and never came back (Android keeps that moment at once: Crash.java onScreen),
           while the black box still says "on screen": its last note was not written yet when the app ended (a phone
           closing it from its recent apps right after; likely in crash reports #308 #262). Unless Android says it
           crashed or froze, or the page wrote again after (it came back). */
        if (a.left && onScreen && !java && !page && !bad && !(p.at > a.left + 5000)) {
            TV.log("last session ended after APL TV left the screen (" + Math.round(Math.max(0, a.left - (p.at || a.left)) / 1000) + " s after its last note): not reported");
            return null;
        }
        /* The TV's standby, not a stop of APL TV (crash reports of 29/11: the screen saver on, or hours without the
           remote, or the network gone just before, then nothing; a TV turns itself off after hours without the remote).
           Nothing to report, unless Android said what went wrong. */
        if (onScreen && !java && !page && !(exit && exit.reason && exit.reason !== "user request")) {
            /* (2.1.5) the network gone and never back, even when the player's tries came after it (crash report #134: a
               Samsung went to standby while a channel played; "network: off", then 3 min of reconnections, then nothing) */
            var lines = p.lines || [], netLast = "";
            for (var li = lines.length - 1; li >= 0 && !netLast; li--) if (/ network: \w/.test(String(lines[li]))) netLast = String(lines[li]);
            var netGone = / network: off\s*$/.test(netLast);
            /* (2.2.1) and a TV that turns itself off after 4 hours without the remote (the rule in Europe, Samsung's and LG's
               default) while a channel or a film plays: it was reported (#183, #184, #188) */
            var standby = p.saver || (p.idle > 30 * 60000 && !p.playing) || p.idle > 230 * 60000 || netGone;
            /* (2.2.1) opened again hours later: the TV or the box was turned off (or unplugged), not a stop of APL TV (#160,
               #161, #177). A crash is opened again within minutes. (2.5) Whatever the session before was (it had to be
               long, the remote asleep): 48 of the 148 reports without a reason, 1 to 89 hours later. */
            var gap = p.at ? Date.now() - p.at : 0;
            if (!standby && gap > 3600000) {
                TV.log("last session ended " + Math.round(gap / 60000) + " min before this start, no reason given: the TV turned off, not reported");
                return null;
            }
            /* (2.5) Android 11 and later says how each app ended: nothing said means that the device itself stopped (its
               plug, its power button, a restart: crash report #346, a TCL opened again 36 min later); an older Android says
               when it started (Crash.java). Within 10 minutes it is said in the report: a frozen TV is often unplugged. */
            var sdk = +(/\((\d+)\)\s*$/.exec(String(a.memory || "")) || [])[1] || 0;
            restarted = TV.ANDROID && !TV.IOS && ((!exit && sdk >= 30) || (a.boot > 0 && a.boot > (p.at || 0) + 5000));
            if (!standby && restarted && gap > 10 * 60000) {
                TV.log("last session ended with the device itself (" + (a.boot > p.at ? "it started again after" : "Android gives no reason") + ", opened again " + Math.round(gap / 60000) + " min later): not reported");
                return null;
            }
            /* An iPhone: back on screen, then nothing more in the same moment. Its app switcher shows the app for an instant
               before it is swiped away (crash report #395: three times in a day, each time "back on screen 0 s before").
               A page or an app that iOS itself stopped says so (page, java above). */
            if (TV.IOS && p.back && p.at - p.back < 1500) { TV.log("last session ended as it came back on screen: closed from the app switcher, not reported"); return null; }
            /* (3.6) a Samsung: the remote's EXIT, held, has the TV close the app itself, and the page hears no more than the
               key (crash report #457: "last key EXIT 0 s before"). Closed by the person */
            if (TV.TIZEN && p.key === TV.KEY.EXIT && p.idle < 5000) { TV.log("last session ended right after the remote's EXIT key: closed by the person, not reported"); return null; }
            // (2.2.1) a browser: a tab closed, a computer asleep or a tab the browser dropped look the same (#187)
            if (TV.WEB) { TV.log("last session ended without a word in a browser: not reported"); return null; }
            if (standby) { TV.log("last session ended " + (p.saver ? "under the screen saver" : netGone ? "with the network gone" : "after " + Math.round(p.idle / 60000) + " min without the remote") + ": the TV's standby, not reported"); return null; }
        }
        if (!onScreen && !java) return null;
        vids = vidCount(p);
        var kind = "closed", why = "", reason = restarted ? "The device was turned off, unplugged or restarted after APL TV's last note" : "";
        // (2.2.1) how long after the stop APL TV was opened again: minutes for a crash, hours for a TV turned off (said
        // in the report's title, for sorting them)
        var reopened = p && p.at ? Math.round((Date.now() - p.at) / 60000) : -1;
        if (java) {
            kind = "crash";
            reason = String(java.error || "");
            why = /OutOfMemoryError/.test(reason) ? "it ran out of memory" : "an error in the app";
        } else if (page) {
            kind = "page";
            why = page.crashed ? "its page crashed" : "the TV stopped it to free memory";
            reason = "The page's process " + (page.crashed ? "crashed" : "was stopped by Android") + " (the app opened a new page)";
        } else if (exit) {
            kind = /memory/i.test(exit.reason) ? "memory" : exit.reason === "crash" || exit.reason === "native crash" ? "crash" : "closed";
            why = kind === "memory" ? "the TV closed it to free memory" : exit.reason === "not responding" ? "it stopped answering" : kind === "crash" ? "an error in the app" : "";
            reason = "Android: " + exit.reason + (exit.desc ? " (" + exit.desc + ")" : "") + (exit.importance ? ", " + ({ 100: "on screen", 125: "foreground service", 200: "visible", 230: "perceptible", 300: "service", 400: "in the background" }[exit.importance] || "importance " + exit.importance) : "") + (exit.pss ? ", memory " + Math.round(exit.pss / 1024) + " MB" : "")
                     + (exit.trace ? (exit.reason === "native crash" ? "\n\nwhere it crashed (Android's tombstone):\n" : "\n\nmain thread (Android's trace):\n") + exit.trace : "");   // (2.0.1) where it froze, (2.4) where it crashed
        }
        if (!why && reopened >= 0) why = "opened again " + (reopened < 120 ? reopened + " min" : Math.round(reopened / 60) + " h") + " later";
        return {
            app: "APL TV", id: TV.uid() + Math.random().toString(36).slice(2, 6),
            version: (p && p.version) || TV.VERSION, installed: global.TV_UPDATE ? global.TV_UPDATE.installed : "", apk: apk(),
            platform: platform(), model: model(), os: os(), lang: TV.lang || "",
            kind: kind, why: why, reason: mask(reason).slice(0, 6000), memory: mask((a.memory || (p && p.mem ? "Memory at the last save: " + p.mem : "")) + how(p)),
            upFor: p && p.started ? Math.round(((p.at || p.started) - p.started) / 1000) : 0,
            when: p && p.at ? new Date(p.at).toISOString() : java && java.at ? new Date(java.at).toISOString() : "",
            screen: p ? p.screen || "" : "", playing: p ? p.playing || "" : "",
            lines: (p && p.lines || []).map(mask),
            serviceLines: (java && java.service || a.service || []).map(mask)
        };
    }

    /* (3.6, crash report 453: a Samsung closed three times in a day, a few seconds after an episode with 43 sound and 89
       subtitle tracks started) The videos APL TV closed on just after they were opened (js/core.js blackbox video): half
       of the stops during a film come within a minute of its start. At the second one the person is asked before it is
       opened again (js/osd.js vodPlay). Only a number made from the address is kept. */
    function vidKey(u) { var h = 0, s = String(u || ""), i; for (i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return s ? String(h) : ""; }
    function vidStops() { return TV.load("vidStops", {}) || {}; }
    function vidCount(p) {
        if (!p || !p.vid || p.paused) return 0;
        var m = vidStops(), r = m[p.vid] || { n: 0, at: 0 }, ks = Object.keys(m);
        if (r.at === p.at) return r.n;
        if (ks.length >= 40 && !m[p.vid]) delete m[ks[0]];
        m[p.vid] = { n: r.n + 1, at: p.at };
        TV.save("vidStops", m);
        TV.log("the last session stopped just after a video was opened (" + (r.n + 1) + " with this one)");
        return r.n + 1;
    }
    function vidClosed(u) { var r = vidStops()[vidKey(u)]; return r && Date.now() - r.at < 60 * 86400000 ? r.n : 0; }
    function vidFine(u) { var m = vidStops(), k = vidKey(u); if (m[k]) { delete m[k]; TV.save("vidStops", m); } }

    // the app around the page as the last session wrote it (its .wgt, .ipk or .apk); a note from before 2.5: its first line
    function shellOf(p) {
        if (p.shell) return String(p.shell).split(" ")[0];
        for (var i = 0, l = p.lines || []; i < l.length; i++) {
            var m = / APL TV (\S+) (?:\(downloaded update, installed (\S+)\) )?starting, /.exec(String(l[i]));
            if (m) return m[2] || m[1];
        }
        return "";
    }
    /* (2.5) What tells a stop from someone leaving, after the memory: how long the remote had rested and its last key, back on
       screen just before (a TV turned on again), and how many stops in a day */
    function how(p) {
        if (!p || p.v !== 1 || p.idle === undefined) return "";
        var out = [], k, name = "";
        for (k in TV.KEY) if (TV.KEY[k] === p.key) name = k;
        if (p.key) out.push("last key " + (name || p.key) + " " + span(p.idle) + " before");
        if (p.paused) out.push(p.playing === "live" ? "live TV paused" : "the video paused");              // (3.4.1; 3.6 live TV too, report 452) js/core.js paused()
        if (vids) out.push("just after a video was opened" + (vids > 1 ? ", " + vids + " times with this one" : ""));
        if (p.back) out.push("back on screen " + span(p.at - p.back) + " before");
        var day = (TV.load("stops", null) || []).filter(function (t) { return Date.now() - t < 86400000 && t !== p.at; });
        day.push(p.at);
        TV.save("stops", day.slice(-20));
        if (day.length > 1) out.push(day.length + " stops in a day");
        return out.length ? " · " + out.join(" · ") : "";
    }
    function span(ms) { var s = Math.max(0, Math.round(ms / 1000)); return s < 120 ? s + " s" : Math.round(s / 60) + " min"; }

    function done() { try { if (TV.ANDROID && global.APLAndroid && global.APLAndroid.crashDone) global.APLAndroid.crashDone(); } catch (e) {} }

    function send(r) {
        var url = relay();
        if (!url) return Promise.reject(new Error(T("no address to send to yet")));
        return TV.http(url + "/report", { method: "POST", body: JSON.stringify(r), headers: { "Content-Type": "text/plain" }, timeout: 20000 }).then(function (x) {
            if (x.status >= 200 && x.status < 300) return;
            var m = ""; try { m = JSON.parse(x.text).error || ""; } catch (e) {}
            throw new Error(m || (x.status ? "HTTP " + x.status : T("no network")));
        });
    }
    function sendNow(r, quiet) {
        return send(r).then(function () {
            TV.log((r.code ? "report " + r.code : "crash report " + r.id) + " sent");
            if (r.code) TV.alert({ title: T("Report sent. Thank you!"), message: T("Give this code with your issue on GitHub: {code}", { code: r.code }) });
            else TV.toast(quiet ? T("A report about the last stop was sent to the developer.") : T("Report sent. Thank you!"));
        }, function (e) {
            TV.log("crash report not sent: " + e.message);
            if (!quiet) TV.toast(T("The report couldn't be sent: {error}", { error: e.message }), true);
        });
    }

    /* The report as it will be sent: what the screen said, then the log's last lines */
    function showReport(r, then) {
        var pre = document.createElement("pre");
        pre.className = "alert__report";
        pre.textContent = [r.platform + " · " + (r.model || "?") + " · APL TV " + r.version + (r.apk ? " · " + r.apk : "") + (r.memory ? "\n" + r.memory : ""),
                           r.reason ? r.reason.split("\n").slice(0, 5).join("\n") : ""].filter(Boolean).join("\n\n") + "\n\n" + r.lines.slice(-9).join("\n");   // fits the box: the last lines are the ones that count
        var buttons = relay() ? [{ label: T("Send"), run: function () { sendNow(r); done(); then(); } }, { label: T("Don't Send"), run: function () { done(); then(); } }]
                              : [{ label: T("OK"), run: function () { done(); then(); } }];
        TV.alert({ title: T("The Report"), node: pre, buttons: buttons, onCancel: function () { done(); then(); } });
    }

    function ask(r, then) {
        var cause = r.why ? "\n" + T("Cause: {why}", { why: T(r.why) }) : "";
        if (!relay()) {
            TV.alert({ title: T("Oops! APL TV stopped"), message: T("APL TV stopped unexpectedly last time.") + cause,
                buttons: [{ label: T("OK"), run: function () { done(); then(); } }, { label: T("Show the Report"), run: function () { showReport(r, then); } }],
                onCancel: function () { done(); then(); } });
            return;
        }
        TV.alert({
            title: T("Oops! APL TV stopped"),
            message: T("APL TV stopped unexpectedly last time.") + cause + "\n\n" +
                     T("Send a report to the developer so it can be fixed? It holds the last lines of APL TV's log, your TV's model and the app's version. No passwords, no playlist addresses."),
            buttons: [
                { label: T("Send"), run: function () { sendNow(r); done(); then(); } },
                { label: T("Always Send"), run: function () { TV.setPref("crashReports", "always"); sendNow(r); done(); then(); } },
                { label: T("Show the Report"), run: function () { showReport(r, then); } },
                { label: T("Don't Send"), run: function () { done(); then(); } }
            ],
            onCancel: function () { done(); then(); }
        });
    }

    /* Settings › About › Send a Report: when something doesn't work (a phone page that doesn't open, a movie that doesn't
       play, subtitles without their language), what APL TV did just now goes to the developer, with a short code to
       give in a GitHub issue. The same relay and the same care as a crash report; nothing goes without the OK. */
    function now() {
        var code = Math.random().toString(36).slice(2, 8).toUpperCase(), mem = "", screen = "", playing = "";
        while (code.length < 6) code += "X";
        try { if (TV.ANDROID && global.APLAndroid && global.APLAndroid.memory) mem = String(global.APLAndroid.memory() || ""); } catch (e) {}
        try { screen = TV.shell && TV.shell.current ? String(TV.shell.current() || "") : ""; } catch (e) {}
        try { var c = TV.player && TV.player.current && TV.player.current(); playing = c ? (c.opts && c.opts.live ? "live" : "video") : ""; } catch (e) {}
        words = null;                                     // the playlists as they are now
        return {
            app: "APL TV", id: TV.uid() + code.toLowerCase(), code: code,
            version: TV.VERSION, installed: global.TV_UPDATE ? global.TV_UPDATE.installed : "", apk: apk(),
            platform: platform(), model: model(), os: os(), lang: TV.lang || "",
            kind: "report", why: "", reason: "Report sent from Settings, code " + code, memory: mask(mem),
            upFor: TV.blackbox ? Math.round((Date.now() - TV.blackbox.started) / 1000) : 0, when: new Date().toISOString(),
            screen: screen, playing: playing, lines: (TV.logs || []).slice(-200).map(mask), serviceLines: []
        };
    }
    function manual() {
        if (!relay()) { TV.toast(T("The report couldn't be sent: {error}", { error: T("no address to send to yet") }), true); return; }
        var r = now();
        TV.alert({
            title: T("Send a Report"),
            message: T("Something doesn't work? Send the developer what APL TV did just now: the last lines of its log, your TV's model and the app's version. No passwords, no playlist addresses.") + "\n\n" +
                     T("Press Send right after the problem. A code comes next: give it on GitHub or in your mail."),                 // (2.5) the code only once it is sent: some gave the code of a report never sent
            buttons: [
                { label: T("Send"), run: function () { sendNow(r); } },
                { label: T("Show the Report"), run: function () { showReport(r, function () {}); } },
                { label: T("Cancel") }
            ]
        });
    }

    /* (2.1.3) A crash of the app itself (a native one) seconds after a 4K channel started (crash report #125: a TCL of
       2 GB, 3 to 8 s into a 4K HEVC 10-bit channel): its HD version first from now on (js/player.js TV.noUhd, as for a
       picture that froze in 4K, js/live.js). The last video started must be that 4K one, 30 s at most before the last
       line kept. Android 10 and older give no reason: a stop on screen counts there. */
    /* (2.4, #150 #198) A 4K video kept playing after that (a channel only in 4K, or chosen in 4K): the screen closed
       again and again. Now 4K is not played at all there (TV.noUhd(true), Player.java), until Settings > Playback turns
       it back on. And a native crash seconds after an HD channel that came right after 4K ones (#198: 11 s after) counts
       too: a 4K start in the last 3 minutes, the last start 60 s before at most. */
    function after4k() {
        var s = seen;
        if (!s || !TV.ANDROID || !TV.noUhd || !s.p || !s.p.lines || s.java || s.page) return;
        var native = !!(s.exit && s.exit.reason === "native crash"), unsaid = !s.exit && s.onScreen;
        /* (2.5) a native crash while a channel played: no more pictures of the channels taken on this device either, whatever
           its chip (js/player.js canCopy: that copy is what closed the Realtek TVs) */
        if (native && s.p.playing === "live" && !TV.load("noShots", 0)) { TV.save("noShots", 1); TV.log("no more pictures of the channels taken on this device: APL TV crashed while one played"); }
        if (!native && !unsaid) return;
        var lines = s.p.lines, lastT = -1, playT = -1, uhd = false, uhdT = -1;
        function secs(l) { var m = /^(\d\d):(\d\d):(\d\d) /.exec(String(l)); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : -1; }
        function ago(t) { return (lastT - t + 86400) % 86400; }
        for (var i = lines.length - 1; i >= 0 && i >= lines.length - 80; i--) {
            if (lastT < 0) lastT = secs(lines[i]);
            if (!/^\d\d:\d\d:\d\d (play|reopen) /.test(lines[i])) continue;
            var is4k = /^\d\d:\d\d:\d\d (play|reopen) (live )?4K /.test(lines[i]);
            if (playT < 0) { playT = secs(lines[i]); uhd = is4k; }
            if (is4k) { uhdT = secs(lines[i]); break; }
        }
        if (playT < 0 || lastT < 0) return;
        var soon = uhd && ago(playT) <= 30, after = native && !uhd && uhdT >= 0 && ago(uhdT) <= 180 && ago(playT) <= 60;
        if (!soon && !after) return;
        TV.noUhd(native);
        if (TV.data && TV.data.regroup) TV.data.regroup();
        TV.log("the last session stopped (" + (native ? "a native crash" : "no reason given") + ") " + (soon ? "seconds after a 4K channel started" : "soon after 4K channels") + ": " + (native ? "4K off on this screen from now on (Settings > Playback)" : "HD first from now on"));
    }

    TV.crash = {
        manual: manual,
        model: model,          // the screen's model (js/account.js names the screens signed in with it)
        /* At start-up, before anything else is offered (js/app.js): the box when the last session stopped on screen,
           then "then" (the resume offer…) */
        check: function (then) {
            then = then || function () {};
            // (2.5) the newer of the last session's two notes first (js/core.js blackbox, 1.5 s at most)
            var bb = TV.blackbox;
            if (bb && bb.ready) bb.ready.then(function () { look(then); }, function () { look(then); }); else look(then);
        },
        // (3.4, crash reports #432 #437) it stopped answering last time, or keeps closing (js/updater.js oldApp)
        froze: function () { return froze; },
        relay: relay,
        mask: mask,
        vidKey: vidKey, vidClosed: vidClosed, vidFine: vidFine
    };
    var froze = false;
    function look(then) {
        var r = null;
        try { r = last(); } catch (e) { TV.log("crash check: " + e.message); }
        if (!r) { then(); return; }
        // (3.4, crash report #437) or closed three times or more in a day: a Mi Box with the app of 2.5.9, five times
        froze = r.why === "it stopped answering" || (TV.load("stops", null) || []).filter(function (t) { return Date.now() - t < 86400000; }).length >= 3;
        TV.log("the last session stopped on screen (" + r.kind + (r.why ? ", " + r.why : "") + ", " + Math.round(r.upFor / 60) + " min after its start)");
        // Android closed it for memory, on a TV with little of it, Light Mode turned off (a crash report: 3 times in a row)
        if (r.kind === "memory" && TV.ANDROID && (TV.LOW_RAM || TV.AUTO_LIGHT) && !TV.SMALL) setTimeout(function () { TV.toast(T("Android closed APL TV to free memory. Light Mode (Settings > Display) keeps it open on this TV."), true); }, 8000);
        after4k();
        var pref = TV.pref("crashReports") || "ask";
        if (pref === "never") { done(); then(); return; }
        if (pref === "always" && relay()) { sendNow(r, true); done(); then(); return; }
        setTimeout(function () { ask(r, then); }, 600);
    }
})(window);

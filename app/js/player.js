/* ============================================================
   player.js: the main picture, with Samsung's AVPlay (HLS, MPEG-TS,
   MP4, MKV…) or, on LG (webOS), the HTML <video> and LG's own media
   pipeline, in a window (preview) or full screen.
   - One request at a time: zapping fast never leaves two streams open.
   - A stream that does not start within 25 s is an error.
   - Audio tracks and subtitles of the stream can be chosen.
   On the PC preview, the same HTML <video> stands in for AVPlay.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV;
    var av = global.webapis && global.webapis.avplay;
    var useAv = !!av && !TV.PREVIEW;
    var video = null;
    var cur = null;            // { url, opts, token }
    var token = 0, rect = null, watchdog = null, lastTime = 0, buffering = false, bufferProgressAt = 0;
    var FULL = [0, 0, 1920, 1080];

    function emit(name, a) { if (cur && cur.opts && cur.opts[name]) { try { cur.opts[name](a); } catch (e) { TV.log("player cb " + name + ": " + e.message); } } }
    function setVideoState() { document.body.classList.toggle("has-video", !!cur); }

    /* The HTML <video>: the player on LG (webOS, whose own media pipeline reads HLS, MPEG-TS, MP4, MKV…)
       and on the PC preview. Its events only count for the stream it is playing now. */
    function mine() { return !!cur && !!video && video._token === cur.token; }
    function ensureVideo() {
        if (video) return video;
        video = document.createElement("video");
        video.className = "pvideo";
        video.autoplay = true;
        document.body.insertBefore(video, document.body.firstChild.nextSibling);
        video.addEventListener("waiting", function () { if (!mine()) return; buffering = true; emit("onBuffering", true); });
        video.addEventListener("playing", function () {
            if (!mine()) return;
            buffering = false;
            if (!started) { started = true; goodSince = Date.now(); TV.log("picture " + video.videoWidth + "x" + video.videoHeight); }
            tickAt = Date.now();
            emit("onBuffering", false); emit("onPlaying");
        });
        video.addEventListener("loadedmetadata", function () { if (mine()) emit("onReady"); });
        video.addEventListener("timeupdate", function () {
            if (!mine()) return;
            var ms = video.currentTime * 1000;
            if (ms !== lastTime) {
                tickAt = Date.now();
                // LG does not always say "playing" again after a short wait: the picture moving is enough
                if (buffering && lastTime > 0 && !video.paused) { buffering = false; emit("onBuffering", false); }
                if (!started && ms > 0 && !video.paused) { started = true; goodSince = Date.now(); emit("onPlaying"); }
            }
            lastTime = ms; emit("onTime", ms);
        });
        video.addEventListener("ended", function () { if (!mine()) return; if (cur.opts.live) reconnect("stream ended"); else emit("onEnded"); });
        video.addEventListener("error", function () {
            if (!mine() || !video.error) return;
            var why = "video error " + video.error.code + (video.error.message ? " " + video.error.message : "");
            TV.log(why);
            // LG refuses some MPEG-TS streams (4K HEVC channels): the same channel in HLS goes through LG's
            // own player, which reads them. Tried at once, and remembered for that channel.
            if (TV.WEBOS && video.error.code === 4 && !started && !cur.opts._hls && /\.ts(\?|$)/i.test(cur.url)) {
                TV.log("LG refused this stream: trying it in HLS");
                rememberHls(cur.url);
                cur.opts._hls = true;
                open(toHls(cur.url), cur.opts, true);
                return;
            }
            if (started || cur.opts.live) reconnect(why); else emit("onError", why);
        });
        return video;
    }
    /* What the <video> plays. On LG, a stream with several qualities (HLS, DASH) is told it may go up to
       4K and should start at the best quality (by default LG stops at 1080p and starts low). */
    var MIME = { m3u8: "application/vnd.apple.mpegurl", mpd: "application/dash+xml" };
    function adaptiveKind(url) { return /\.mpd(\?|$)/i.test(url) ? "mpd" : (/\.m3u8(\?|$)|\/hls\/|format=m3u8/i.test(url) ? "m3u8" : ""); }
    function setSource(v, url, opts) {
        v.removeAttribute("src");
        while (v.firstChild) v.removeChild(v.firstChild);
        var kind = adaptiveKind(url);
        if (!TV.WEBOS || !kind) { v.src = url; return; }
        var o = { option: {} };
        if (kind) o.option.adaptiveStreaming = { maxWidth: 3840, maxHeight: 2160, adaptiveResolution: true, seamlessPlay: true, bps: { start: 40000000 } };
        if (opts.start && !opts.live) o.option.transmission = { playTime: { start: Math.floor(opts.start * 1000) } };
        var s = document.createElement("source");
        s.setAttribute("src", url);
        if (kind) s.setAttribute("type", MIME[kind] + ";mediaOption=" + encodeURI(JSON.stringify(o)));
        v.appendChild(s);
        v.load();
    }
    function place(r) {
        rect = r || FULL;
        if (useAv) {
            try { av.setDisplayRect(rect[0], rect[1], rect[2], rect[3]); } catch (e) { TV.log("setDisplayRect: " + e.message); }
        } else if (video) {
            video.style.left = rect[0] + "px"; video.style.top = rect[1] + "px";
            video.style.width = rect[2] + "px"; video.style.height = rect[3] + "px";
        }
    }

    /* Picture Size (Settings > Playback, or the player's third button) */
    var METHODS = { fit: "PLAYER_DISPLAY_MODE_LETTER_BOX", fill: "PLAYER_DISPLAY_MODE_FULL_SCREEN", auto: "PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO" };
    function applyPicture() {
        var mode = METHODS[TV.pref("pictureMode")] ? TV.pref("pictureMode") : "fit";
        if (useAv) {
            try { av.setDisplayMethod(METHODS[mode]); } catch (e) {
                TV.log("picture " + mode + ": " + e.message);
                try { av.setDisplayMethod(METHODS.fit); } catch (e2) {}
            }
        } else if (video) video.style.objectFit = mode === "fill" ? "fill" : "contain";
    }
    function setPicture(mode) { TV.setPref("pictureMode", mode); if (cur) applyPicture(); }

    function closeAv() {
        if (!useAv) return;
        var t0 = Date.now(), t1 = t0;
        try { var st = av.getState(); if (st !== "NONE" && st !== "IDLE") av.stop(); } catch (e) {}
        t1 = Date.now();
        try { av.close(); } catch (e) {}
        if (TV.DEV && Date.now() - t0 > 50) TV.log("player: stop " + (t1 - t0) + " ms, close " + (Date.now() - t1) + " ms");
        if (TV.mark) TV.mark("player stop");
    }

    /* ---------- staying on air ----------
       A live stream that stops moving for 10 s (a movie for 20 s), or that breaks, is opened again by itself,
       up to 5 times in a row (0.8, 2, 4, 6, 8 s apart), a movie at the place it had reached. After a minute
       of good playback the count starts again. Nothing is reopened while the picture moves. */
    var tickAt = 0, started = false, attempts = 0, goodSince = 0, stallTimer = null, retryTimer = null, bufAt = 0, userPaused = false;
    var DELAYS = [800, 2000, 4000, 6000, 8000];
    /* The provider refused the connection (#27: an account for one screen, the stream just closed still counted by the
       provider for a while, at the next episode or after a stutter): longer waits, about a minute in all */
    var BUSY_DELAYS = [3000, 6000, 10000, 15000, 20000];
    function refusedConn(why) { return /CONNECTION_FAILED|InvalidAccess|CONNECTION/i.test(String(why || "")); }
    /* #27 again: an episode left before its end (Next pressed), and the provider counted it some five minutes more. The
       next episode was refused, then every channel of that provider, until then; APL TV gave up after a minute. Right
       after a video of the same server was left, a refusal is tried again for about five minutes, and said. */
    var LEFT_DELAYS = [3000, 7000, 15000, 25000, 40000, 60000, 60000, 60000];
    var left = null;                                           // { host, at }: the last video that played, when it was closed
    function hostOf(u) { var m = /^https?:\/\/([^\/?#]+)/i.exec(String(u || "")); return m ? m[1].toLowerCase() : ""; }
    function noteLeft() { if (cur && started && !cur.failed && hostOf(cur.url)) left = { host: hostOf(cur.url), at: Date.now() }; }
    function justLeft(u) { return !!left && Date.now() - left.at < 6 * 60000 && left.host === hostOf(u); }
    var retrying = null;          // the stream a retry is already planned for: its other errors of the moment count once
    /* A stream given up: Samsung's player is closed at once, never left open behind the message. A player left in
       error could keep the TV's decoder, and every app failed to play until the TV was restarted (#27). */
    function fail(why) {
        if (cur && cur.failed) return;                         // one message for one stream given up
        if (cur) cur.failed = true;
        clearTimeout(watchdog); clearTimeout(retryTimer);
        closeAv();
        emit("onError", why);
    }
    function reconnect(why) {
        if (!cur) return;
        var c = cur;
        // Samsung's player says one failure two or three times (an error, then the prepare failing): one try (#27: the five
        // tries were used up in 8 s)
        if (retrying === c || c.failed) return;               // and once given up, the rest of its errors are not said again
        // another address is waiting for this video (a replay's other format): given up at once, the other one is tried
        if (c.opts && c.opts.quickFail) { TV.log("not playing (" + why + "): its other address next"); fail(why); return; }
        var held = refusedConn(why) && justLeft(c.url), list = held ? LEFT_DELAYS : refusedConn(why) ? BUSY_DELAYS : DELAYS;
        if (attempts >= list.length) { TV.log("giving up after " + attempts + " reconnections (" + why + ")"); fail(held ? "held " + why : why); return; }
        if (held && !c.heldSaid) {
            c.heldSaid = true;
            TV.log("refused right after a video of this server was left: the provider may still count it, trying for about 5 minutes");
            TV.toast(TV.t("Your provider still counts the video you just left. APL TV keeps trying for a few minutes."));
        }
        var wait = list[attempts++];
        retrying = c;
        clearTimeout(watchdog);
        clearInterval(stallTimer);
        TV.log("reconnecting (" + why + "), attempt " + attempts + " in " + wait + " ms");
        emit("onReconnect", attempts);
        closeAv();
        clearTimeout(retryTimer);
        retryTimer = setTimeout(function () {
            retrying = null;
            if (cur !== c) return;
            var o = c.opts;
            if (!o.live && lastTime > 0) o.start = lastTime / 1000;
            /* A portal's stream is asked for again: its link's token was spent or ran out, and reopening it gave "start
               timeout" five times (#36: a channel or an episode stopped, and only changing channel and back played it) */
            if (/^stalker:/.test(o._via || "")) { TV.log("asking the portal for a new link"); play(o._via, o, true); return; }
            open(c.url, o, true);
        }, wait);
    }
    function watchStall() {
        clearInterval(stallTimer);
        stallTimer = setInterval(function () {
            // hidden (another app, standby): the player is paused, no picture is expected (it reopened the channel in the background)
            if (!cur || !started || document.hidden) return;
            /* The spinner itself: on, without the picture moving, for 15 s (a movie 30 s), the stream is opened again,
               whatever the TV says. An LG UR7500 kept a channel "buffering" for good on a black screen while its
               player said the video was paused or seeking, which the check below leaves alone (#30). Never after
               a pause of yours. */
            var now = Date.now();
            // AVPlay can still say PLAYING while refilling. Let its buffer timeout run first.
            if (TV.TIZEN && useAv && buffering && !userPaused) {
                bufAt = bufAt || now;
                var stalled = now - Math.max(bufAt, tickAt, bufferProgressAt);
                if (stalled > (cur.opts.live ? 23000 : 30000)) reconnect("buffer stalled for " + Math.round(stalled / 1000) + " s");
                return;
            }
            bufAt = buffering ? bufAt || now : 0;
            if (bufAt && !userPaused && now - Math.max(bufAt, tickAt) > (cur.opts.live ? 15000 : 30000)) {
                reconnect("spinner for " + Math.round((now - bufAt) / 1000) + " s");
                bufAt = 0;
                return;
            }
            if (useAv) { var st = "NONE"; try { st = av.getState(); } catch (e) {} if (st !== "PLAYING") return; }
            else if (!video || video.paused || video.ended || video.seeking) return;
            var limit = cur.opts.live ? 10000 : 20000;
            if (Date.now() - tickAt > limit) reconnect("no picture for " + Math.round((Date.now() - tickAt) / 1000) + " s");
            if (goodSince && tickAt - goodSince > 60000 && !buffering && !userPaused) attempts = 0;
        }, 2000);
    }
    /* 4K: Samsung's player wants to be told before it prepares a UHD stream */
    var uhdPanel = null;
    function canUhd() {
        if (uhdPanel === null) {
            /* Android: the package says it (a 4K screen mode and a decoder for it); an older package, or a picture that
               already froze in 4K here ("no4k"): FHD first. Samsung: its panel. LG: 4K. */
            if (TV.ANDROID) { try { uhdPanel = !TV.load("no4k", 0) && !!(global.APLAndroid && global.APLAndroid.canUhd && global.APLAndroid.canUhd()); } catch (e) { uhdPanel = false; } }
            else { try { uhdPanel = !!global.webapis.productinfo.isUdPanelSupported(); } catch (e) { uhdPanel = true; } }
        }
        return uhdPanel;
    }
    TV.canUhd = canUhd;
    TV.noUhd = function () { TV.save("no4k", 1); uhdPanel = false; };
    function streamInfo() {
        try {
            var info = av.getCurrentStreamInfo() || [];
            for (var i = 0; i < info.length; i++) if (info[i].type === "VIDEO") {
                var x = trackInfo(info[i].extra_info);
                return { w: infoNumber(x, ["Width", "VideoWidth", "width"]), h: infoNumber(x, ["Height", "VideoHeight", "height"]),
                         fps: infoValue(x, ["FrameRate", "Frame_Rate", "fps"]), codec: infoValue(x, ["fourCC", "codec", "VideoCodec"]),
                         bitrate: infoValue(x, ["Bit_rate", "Bitrate", "VideoBitrate"]) };
            }
        } catch (e) {}
        return null;
    }

    /* Streams found to be 4K once are opened in 4K mode next time (a short fingerprint, never the address) */
    function fp(url) { var h = 0, s = String(url); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); }
    function knownUhd(url) { return !!(TV.load("uhd", {}) || {})[fp(url)]; }
    function rememberUhd(url) { var m = TV.load("uhd", {}) || {}, k = Object.keys(m); if (k.length > 400) delete m[k[0]]; m[fp(url)] = 1; TV.save("uhd", m); }
    /* And the ones Samsung's player refused in 4K mode ("prepare failed InvalidAccessError" five times, #27: M6 and
       France 2, named 4K, on a UA50AU7000) but played without it: opened without it next time */
    function knownNoUhd(url) { return !!(TV.load("noUhd", {}) || {})[fp(url)]; }
    function rememberNoUhd(url) {
        var m = TV.load("noUhd", {}) || {}, k = Object.keys(m); if (k.length > 400) delete m[k[0]]; m[fp(url)] = 1; TV.save("noUhd", m);
        var u = TV.load("uhd", {}) || {}; if (u[fp(url)]) { delete u[fp(url)]; TV.save("uhd", u); }
    }
    /* LG: channels whose MPEG-TS it refused are opened in HLS straight away next time */
    function toHls(url) { return String(url).replace(/\.ts(\?|$)/i, ".m3u8$1"); }
    function knownHls(url) { return !!(TV.load("hlsOnly", {}) || {})[fp(url)]; }
    function rememberHls(url) { var m = TV.load("hlsOnly", {}) || {}, k = Object.keys(m); if (k.length > 400) delete m[k[0]]; m[fp(url)] = 1; TV.save("hlsOnly", m); }
    function play(url, opts, retry) {
        opts = opts || {};
        loggedTracks = false;
        if (!cur || cur.url !== url) noteLeft();
        // A Stalker portal's channel or movie, a media server's (Jellyfin, Emby, Plex), a Stremio title or a public
        // domain movie: its real link is asked first (a portal's lasts a short time only; a server's carries its key;
        // Stremio's addons are asked for their streams, chosen in a list)
        var via = /^stalker:/.test(url) ? TV.stalker : /^media:/.test(url) ? TV.media : /^stremio:/.test(url) ? TV.stremio : /^free:/.test(url) ? TV.freeFilms : null;
        if (via) {
            var my = ++token;
            clearInterval(stallTimer);
            clearTimeout(watchdog); clearTimeout(retryTimer);
            opts._via = url;                                   // a portal's link is asked again after a while in the background (unshelve)
            cur = { url: url, opts: opts, token: my };
            buffering = true; emit("onBuffering", true);
            via.resolve(url).then(function (real) { if (cur && cur.token === my) play(real, opts, retry); },
                function (e) { if (cur && cur.token === my) { TV.log("link: " + e.message); emit("onError", e.cancel ? "cancelled" : e.message); } });
            return;
        }
        if (!retry) attempts = 0;
        // A portal's channel named "4K" is often 1080p, and Samsung's 4K mode on it is suspected of putting the sound
        // out of step: the mode waits for a real 4K picture (reopened in it then, as for any 4K stream).
        if (!retry && opts.live && samsungPortal(opts) && !knownUhd(url)) opts.uhd = false;
        if (!opts.uhd && knownUhd(url)) opts.uhd = true;
        if (opts.uhd && TV.TIZEN && knownNoUhd(url)) { opts.uhd = false; opts._was4k = true; }
        if (TV.WEBOS && /\.ts(\?|$)/i.test(url) && knownHls(url)) { opts._hls = true; url = toHls(url); }
        // A movie or an episode in .mkv: its tracks' languages and names read from the file first, the player closed
        // meanwhile, so the provider sees one connection at a time (js/mkv.js, #34)
        if (useAv && TV.mkv && TV.mkv.wanted(url, opts)) {
            var mine = ++token;
            clearTimeout(watchdog); clearTimeout(retryTimer);
            closeAv();
            cur = { url: url, opts: opts, token: mine };
            buffering = true; emit("onBuffering", true);
            TV.mkv.read(url).then(function () { if (cur && cur.token === mine) open(url, opts, false); });
            return;
        }
        // a link already seen keeping its smallest picture (#54): straight to the helper's copy with the best one
        if (useAv && !samsungPortal(opts) && bestOf[url]) { opts._best = true; open(bestOf[url], opts, false); return; }
        open(url, opts, false);
    }
    /* A movie that showed nothing in 40 s: what its link answers, in the log (#30: a portal's movies on an LG ended in
       "start timeout" with nothing to say why). Only the status and the first line, never the address. */
    function probeLink(url, opts) {
        // an HLS playlist only (a few lines): a film's own file would be downloaded whole
        if (!/^https?:\/\/[^?#]+\.m3u8([?#]|$)/i.test(String(url)) || !TV.fetchText) return;
        TV.fetchText(url, { timeout: 10000 }).then(function (t) {
            TV.log("start timeout: the link answers, " + String(t || "").length + " characters, first line: " + TV.redact(String(t || "").split(/\r?\n/)[0]).slice(0, 80));
        }, function (e) {
            TV.log("start timeout: the link answers " + (e && e.status ? "HTTP " + e.status : (e && e.message) || "nothing") + (e && e.body ? ": " + TV.redact(String(e.body)).slice(0, 80) : ""));
            /* A portal's movie refused to the TV's own player, without the helper's relay (installed before 1.4.6): the new
               install is what plays it (#30) */
            if (e && e.status === 403 && /^stalker:/.test((opts && opts._via) || "") && String(url).indexOf("/px/f/") < 0)
                TV.toast(TV.t("This portal's movies only open for a MAG box. Install the latest APL TV once (LG: the .ipk or the Homebrew Channel; Samsung: APL Launcher Setup), then they play."), true);
        });
    }
    function samsungPortal(opts) {
        return TV.TIZEN && /^stalker:/.test(opts._via || "");
    }
    function bandwidth() {
        try {
            var n = Number(av.getStreamingProperty("CURRENT_BANDWIDTH"));
            if (isFinite(n) && n > 0) return n;
        } catch (e) {}
        return 0;
    }
    function open(url, opts, again) {
        if (TV.mark) TV.mark("player");
        var my = ++token;
        clearTimeout(watchdog); clearTimeout(retryTimer);
        closeAv();
        shelved = null;
        cur = { url: url, opts: opts, token: my };
        if (!again) lastTime = 0;
        buffering = true; started = false; tickAt = Date.now(); goodSince = 0; bufAt = 0; bufferProgressAt = 0; userPaused = false;
        setVideoState();
        emit("onBuffering", true);
        TV.log((again ? "reopen " : "play ") + (opts.live ? "live " : "") + (opts.uhd ? "4K " : "") + url.replace(/^(https?:\/\/[^\/]+).*?([^\/]*)$/, "$1/…/$2"));
        watchStall();
        var portal = samsungPortal(opts), lastProgress = 0, filled = 0, extended = false;
        watchdog = setTimeout(function startDeadline() {
            if (cur && cur.token === my && !started) {
                if (opts.live && portal && !extended && lastProgress && Date.now() - lastProgress < 5000) {
                    extended = true;
                    TV.log("live startup still filling (" + filled + "%), allowing 10 more seconds");
                    watchdog = setTimeout(startDeadline, 10000);
                    return;
                }
                TV.log("start timeout");
                if (!opts.live) probeLink(url, opts);
                if (again || opts.live) reconnect("start timeout"); else emit("onError", "timeout");
            }
        }, opts.live ? 25000 : 40000);                     // a movie or an episode: some providers are slow to start them
        if (!useAv) {
            var v = ensureVideo();
            v._token = my;
            textOff();
            place(opts.rect);
            applyPicture();
            lgListen(my);
            setSource(v, url, opts);
            // Where a movie starts again (if LG's own start time was not already used)
            if (opts.start && !opts.live) v.addEventListener("loadedmetadata", function once() {
                v.removeEventListener("loadedmetadata", once);
                if (v._token === my && Math.abs(v.currentTime - opts.start) > 3) { try { v.currentTime = opts.start; } catch (e) {} }
            });
            var pr = v.play(); if (pr && pr.catch) pr.catch(function (e) { if (v._token === my && e && e.name !== "AbortError") TV.log("video play: " + e.message); });
            return;
        }
        try {
            var vod = portal && !opts.live;
            var bufferStart = Date.now(), phase = "startup", lastBufferProgress = -1, bufferPercent = -1;
            function bufferNote(event) {
                if (!portal || !TV.pref("t5debug")) return;
                TV.log("stalker playback: " + (opts.live ? "live " : "vod ") + phase + " " + event + " elapsed=" + (Date.now() - bufferStart) +
                    "ms bitrate=" + (cur.streamRate || "unknown") + " bandwidth=" + (bandwidth() || "unavailable"));
            }
            av.open(url);
            // A server that only lets some players in (core.js remembered which): the same name for its streams
            var ua = TV.uaFor ? TV.uaFor(url) : "";
            if (ua || TV.ANDROID) { try { av.setStreamingProperty("USER_AGENT", ua); } catch (e) { TV.log("user agent: " + e.message); } }
            av.setListener({
                onbufferingstart: function () {
                    if (!cur || cur.token !== my) return;
                    lastBufferProgress = -1; bufferPercent = -1;
                    bufferProgressAt = Date.now();
                    bufferStart = Date.now();
                    phase = started ? "buffer" : "startup";
                    bufAt = bufferStart;
                    goodSince = 0;
                    buffering = true; emit("onBuffering", true);
                    bufferNote("start");
                },
                onbufferingprogress: function (percent) {
                    if (!cur || cur.token !== my) return;
                    if (+percent > bufferPercent && +percent <= 100) {
                        // a refill that froze and then went on, told apart from one that is only slow
                        var waited = Date.now() - bufferProgressAt;
                        if (waited >= 3000) bufferNote("no progress for " + waited + "ms, then " + percent + "%");
                        bufferPercent = +percent;
                        bufferProgressAt = Date.now();
                    }
                    if (TV.pref("t5debug") && portal && Math.floor(+percent / 10) > lastBufferProgress) {
                        lastBufferProgress = Math.floor(+percent / 10);
                        bufferNote("progress=" + percent + "%");
                    }
                    if (started || !(+percent > filled && +percent <= 100)) return;
                    filled = +percent;
                    lastProgress = Date.now();
                },
                onbufferingcomplete: function () {
                    if (!cur || cur.token !== my) return;
                    if (buffering && started) tickAt = goodSince = Date.now();
                    bufAt = 0;
                    buffering = false; emit("onBuffering", false);
                    bufferNote("complete");
                },
                oncurrentplaytime: function (ms) {
                    if (!cur || cur.token !== my) return;
                    if (TV.DEV && Math.floor(ms / 5000) !== Math.floor(lastTime / 5000)) TV.log("playing " + (ms / 1000).toFixed(1) + " s, " + av.getState());
                    if (!started) {
                        // The first frame often has timestamp zero, just like lastTime.
                        clearTimeout(watchdog);
                        started = true; tickAt = goodSince = Date.now();
                        bufAt = buffering ? tickAt : 0;
                        var si = streamInfo();
                        if (si) TV.log("picture " + si.w + "x" + si.h + " " + si.codec + " " + si.fps + "fps");
                        if (!portal && si && si.h) bestPicture(url, opts, si.h, my, ms);
                        if (opts._try2k) { opts._try2k = false; rememberNoUhd(url); TV.log("plays without the 4K mode: remembered"); }
                        if (si && si.w >= 3000 && !opts.uhd && !opts._was4k && canUhd() && TV.TIZEN) {
                            // a 4K picture without Samsung's 4K mode: opened again in 4K mode, where it was
                            TV.log("4K stream without the 4K mode: opened again in 4K mode");
                            opts.uhd = true; rememberUhd(url);
                            if (!opts.live) opts.start = ms / 1000;
                            setTimeout(function () { if (cur && cur.token === my) open(url, opts, true); }, 0);
                            return;
                        }
                        if (si && si.w >= 3000) rememberUhd(url);
                        // opened again after the background while it was paused: paused again on its first picture
                        if (opts._paused) { opts._paused = false; userPaused = true; try { av.pause(); } catch (e) {} }
                    }
                    if (ms !== lastTime) tickAt = Date.now();
                    lastTime = ms; emit("onTime", ms);
                },
                onstreamcompleted: function () { if (cur && cur.token === my) { if (opts.live) reconnect("stream ended"); else emit("onEnded"); } },
                onerror: function (type) {
                    if (!cur || cur.token !== my) return;
                    TV.log("avplay error " + type);
                    // a movie's first open the provider refused (the episode before still counted): tried again too (#27)
                    if (started || opts.live || refusedConn(type)) reconnect(String(type)); else fail(String(type));
                },
                onevent: function (type, data) {
                    if (!cur || cur.token !== my) return;
                    if (type === "PLAYER_MSG_BITRATE_CHANGE") {
                        var rate = /BITRATE\s*:\s*(\d+)/i.exec(String(data || ""));
                        if (rate) cur.streamRate = Number(rate[1]);
                    }
                    if (type !== "PLAYER_MSG_RESOLUTION_CHANGED") TV.log("avplay event " + type + " " + (data || ""));
                },
                onsubtitlechange: function (dur, text) { if (cur && cur.token === my) emit("onSubtitle", { text: text, dur: +dur || 0 }); },
                ondrmevent: function () {}
            });
            place(opts.rect);
            applyPicture();
            if (opts.uhd && canUhd()) { try { av.setStreamingProperty("SET_MODE_4K", "TRUE"); } catch (e) { TV.log("4K mode: " + e.message); } }
            // Let live and Samsung Stalker VOD adapt without forcing the highest variant.
            if (/\.(m3u8|mpd)(\?|$)|\/hls\/|format=m3u8/i.test(url)) {
                try { av.setStreamingProperty("ADAPTIVE_INFO", (opts.live || vod) ? "STARTBITRATE=AVERAGE" : "STARTBITRATE=HIGHEST|SKIPBITRATE=LOWEST"); } catch (e) { TV.log("adaptive: " + e.message); }
            }
            // Short buffers: a stream that arrives slower than it plays only waits longer with bigger ones.
            try {
                var playSec = opts.live ? 5 : vod ? 8 : 4, resumeSec = opts.live ? (portal ? 8 : 15) : vod ? 15 : 10;
                av.setBufferingParam("PLAYER_BUFFER_FOR_PLAY", "PLAYER_BUFFER_SIZE_IN_SECOND", playSec);
                av.setBufferingParam("PLAYER_BUFFER_FOR_RESUME", "PLAYER_BUFFER_SIZE_IN_SECOND", resumeSec);
                if (portal) TV.log("stalker buffer targets: play=" + playSec + "s resume=" + resumeSec + "s");
            } catch (e) { TV.log("buffer configuration failed: " + e.message); }
            if (opts.live) { try { av.setTimeoutForBuffering(20); } catch (e) {} }
            av.prepareAsync(function () {
                if (!cur || cur.token !== my) return;
                if (opts.start && !opts.live) { try { av.seekTo(Math.floor(opts.start * 1000)); } catch (e) {} }
                emit("onReady");                                   // audio tracks and subtitles are known now
                try { av.play(); emit("onPlaying"); } catch (e) { fail("play: " + e.message); }
            }, function (err) {
                if (!cur || cur.token !== my) return;
                var why = String(err && (err.name || err.message) || err);
                TV.log("prepare failed " + why);
                // refused in 4K mode: the next try without it, once; remembered if it plays then (#27)
                if (opts.uhd && TV.TIZEN && !opts._was4k) { opts.uhd = false; opts._was4k = true; opts._try2k = true; TV.log("next try without the 4K mode"); }
                // a movie that cannot open: its error stays, the start timer does not add a "timeout" later
                if (again || opts.live || refusedConn(why)) reconnect("prepare " + why); else fail(why);
            });
        } catch (e) {
            TV.log("open failed " + e.message);
            emit("onError", e.message);
        }
    }

    function stop() {
        noteLeft();
        token++;
        clearTimeout(watchdog); clearTimeout(retryTimer); clearInterval(stallTimer);
        closeAv();
        shelved = null;
        if (video) {
            video._token = 0; textOff(); lgShow(false);
            try { video.pause(); video.removeAttribute("src"); while (video.firstChild) video.removeChild(video.firstChild); video.load(); } catch (e) {}
        }
        cur = null;
        setVideoState();
    }

    function state() {
        if (!cur) return "NONE";
        if (useAv) { try { return av.getState(); } catch (e) { return "NONE"; } }
        return video && !video.paused ? "PLAYING" : "PAUSED";
    }
    function pause() { userPaused = true; try { if (useAv) av.pause(); else video.pause(); } catch (e) {} }
    function resume() { userPaused = false; try { if (useAv) av.play(); else video.play(); } catch (e) {} }
    function toggle() { if (state() === "PLAYING") { pause(); return false; } resume(); return true; }
    function position() { return lastTime / 1000; }
    function duration() {
        try { return useAv ? (av.getDuration() || 0) / 1000 : (video && isFinite(video.duration) ? video.duration : 0); } catch (e) { return 0; }
    }
    function seekTo(sec, ok, fail) {
        sec = Math.max(0, sec);
        var before = lastTime;
        try {
            if (useAv) av.seekTo(Math.floor(sec * 1000), function () { tickAt = Date.now(); if (ok) ok(); }, function (e) { TV.log("seek failed " + e); lastTime = before; if (fail) fail(e); });
            else { video.currentTime = sec; if (ok) setTimeout(ok, 300); }
            lastTime = sec * 1000;
            tickAt = Date.now();
        } catch (e) { TV.log("seek: " + e.message); lastTime = before; if (fail) fail(e); }
    }
    /* The <video>'s own audio tracks and subtitles (LG reads them from HLS, MP4, MKV…). Subtitles are
       not drawn by the TV: their text goes to the app, which draws it in its own style, as with AVPlay. */
    var textOn = null;
    function onCue() {
        if (!mine() || this !== textOn) return;
        var cues = this.activeCues, parts = [], end = 0;
        for (var i = 0; cues && i < cues.length; i++) { parts.push(cues[i].text); end = Math.max(end, cues[i].endTime); }
        emit("onSubtitle", { text: parts.join("\n"), dur: parts.length ? Math.max(0, (end - video.currentTime) * 1000) : 0 });
    }
    function textOff() {
        var t = video && video.textTracks;
        for (var i = 0; t && i < t.length; i++) { t[i].mode = "disabled"; t[i].oncuechange = null; }
        textOn = null;
    }
    /* LG: the subtitles inside a file (MKV, MP4…) are not given to the page, but LG's own player reads and
       draws them (luna://com.webos.media). Their list comes from its "sourceInfo"; the video's id changes
       while it opens, so each new id is listened to. Until the list comes (4 s at most) the app waits to
       choose the tracks, so your subtitle language is found there too. */
    var lgSubs = [], lgOn = -1, lgId = null, lgBridges = [], lgWatch = null, lgPending = false, lgInfo = {};
    function lgCall(method, p) {
        if (!lgId) return;
        p = p || {}; p.mediaId = lgId;
        TV.luna("luna://com.webos.media/" + method, p, function (r) { if (r && r.returnValue === false) TV.log("LG subtitles " + method + ": " + (r.errorText || "refused")); });
    }
    function lgListen(my) {
        clearInterval(lgWatch);
        lgBridges.forEach(function (b) { try { b.cancel(); } catch (e) {} });
        lgSubs = []; lgOn = -1; lgId = null; lgBridges = []; lgPending = false; lgInfo = {};
        if (!TV.WEBOS || !video || !global.PalmServiceBridge) return;
        var old = video.mediaId, last = null, n = 0;
        lgPending = true;
        lgWatch = setInterval(function () {
            if (!cur || cur.token !== my) { clearInterval(lgWatch); return; }
            if (++n > 80) { clearInterval(lgWatch); if (lgPending) { lgPending = false; emit("onReady"); } return; }
            var id = video.mediaId;
            if (!id || id === old || id === last || String(id).charAt(0) === "<") return;
            last = id;
            lgBridges.push(TV.luna("luna://com.webos.media/subscribe", { mediaId: id, subscribe: true }, function (m) {
                // what Stream Info shows: the picture as LG decodes it, and the file's tracks
                if (m && cur && cur.token === my) {
                    if (m.videoInfo) lgInfo.video = m.videoInfo;
                    if (m.sourceInfo) { lgInfo.prog = (m.sourceInfo.programInfo || [])[0] || {}; lgInfo.container = m.sourceInfo.container || ""; }
                }
                if (!m || !m.sourceInfo || !cur || cur.token !== my) return;
                clearInterval(lgWatch);
                lgId = id;
                var p = (m.sourceInfo.programInfo || [])[0] || {};
                lgSubs = (p.subtitleTrackInfo || []).map(function (s, i) { return { num: s.trackNum !== undefined ? s.trackNum : i, lang: s.language || "", label: s.languageName || "" }; });
                TV.log("LG subtitles in the file: " + (lgSubs.map(function (s) { return s.lang || "?"; }).join(",") || "none"));
                lgPending = false;
                emit("onReady");                               // the app chooses the tracks now
            }));
        }, 50);
    }
    function lgShow(on) { if (lgId) lgCall("setSubtitleEnable", { enable: !!on }); if (!on) lgOn = -1; }
    function htmlTracks() {
        if (lgPending) return [];
        var out = [], a = video && video.audioTracks, t = video && video.textTracks, i, n = 0;
        for (i = 0; a && i < a.length; i++) out.push({ index: i, type: "AUDIO", lang: a[i].language || "", name: a[i].label || "", codec: "", channels: "" });
        for (i = 0; t && i < t.length; i++) if (t[i].kind === "subtitles" || t[i].kind === "captions") { out.push({ index: i, type: "TEXT", lang: t[i].language || "", name: t[i].label || "", codec: "", channels: "" }); n++; }
        // LG's own: numbered after the page's (100, 101…), drawn by the TV
        if (!n) lgSubs.forEach(function (s, j) { out.push({ index: 100 + j, type: "TEXT", lang: s.lang || "", name: s.label || "", codec: "", channels: "", tv: true }); });
        return out;
    }
    function htmlCurrent(type) {
        var i, a = video && video.audioTracks, t = video && video.textTracks;
        if (type === "AUDIO") { for (i = 0; a && i < a.length; i++) if (a[i].enabled) return i; return -1; }
        if (lgOn >= 0) return 100 + lgOn;
        for (i = 0; t && i < t.length; i++) if (t[i] === textOn) return i;
        return -1;
    }
    function htmlSelect(type, index) {
        var i, a = video && video.audioTracks, t = video && video.textTracks;
        if (type === "AUDIO") {
            if (!a || !a[index]) return false;
            for (i = 0; i < a.length; i++) a[i].enabled = i === index;
            return true;
        }
        if (index >= 100 && lgSubs[index - 100]) {
            textOff();
            lgOn = index - 100;
            lgCall("setSubtitleEnable", { enable: true });
            lgCall("selectTrack", { type: "text", index: lgSubs[lgOn].num });
            lgStyle();
            return true;
        }
        if (!t || !t[index]) return false;
        textOff();
        textOn = t[index];
        textOn.mode = "hidden";                       // read, not drawn by the TV
        textOn.oncuechange = onCue;
        return true;
    }

    /* A track's details: JSON as Samsung's player documents it, or its pairs read one by one when a TV gives
       something that is not quite JSON (issue #9: subtitles named "Track 1, 2" on a QE65S90C) */
    var loggedTracks = false;
    function trackInfo(raw) {
        if (raw && typeof raw === "object") return raw;
        try { return JSON.parse(raw || "{}") || {}; } catch (e) {}
        var x = {}, re = /"?([A-Za-z_]+)"?\s*[:=]\s*"?([^",}]*)"?/g, m;
        while ((m = re.exec(String(raw || "")))) x[m[1]] = m[2].trim();
        return x;
    }
    function infoValue(x, names) {
        var keys = Object.keys(x || {}), i, j;
        for (i = 0; i < names.length; i++) if (x && x[names[i]] !== undefined && x[names[i]] !== null) return x[names[i]];
        for (i = 0; i < keys.length; i++) for (j = 0; j < names.length; j++) if (keys[i].toLowerCase() === names[j].toLowerCase()) return x[keys[i]];
        return "";
    }
    function infoNumber(x, names) { var n = parseFloat(infoValue(x, names)); return isFinite(n) ? n : 0; }
    /* Audio tracks and subtitles: [{ index, type: "AUDIO"|"TEXT", lang, name }] */
    function tracks() {
        if (!cur) return [];
        if (!useAv) { try { return htmlTracks(); } catch (e) { return []; } }
        try {
            var list = (av.getTotalTrackInfo() || []).filter(function (t) { return t.type === "AUDIO" || t.type === "TEXT"; });
            if (!loggedTracks && list.length) { loggedTracks = true; TV.log("tracks as the TV gives them: " + list.map(function (t) { return t.type + " " + String(t.extra_info || "").slice(0, 160); }).join(" | ")); }
            var out = list.map(function (t) {
                var x = trackInfo(t.extra_info);
                return { index: t.index, type: t.type, lang: x.language || x.track_lang || x.lang || x.Language || "", name: x.label || x.track_name || x.name || x.title || "",
                         codec: x.fourCC || "", channels: x.channels || "" };
            });
            // What the TV leaves empty, from the .mkv file itself (#34: no subtitle languages on a QE65S90C)
            return TV.mkv ? TV.mkv.fill(out, cur.url) : out;
        } catch (e) { return []; }
    }
    function currentTrack(type) {
        if (!useAv) { try { return htmlCurrent(type); } catch (e) { return -1; } }
        try { var c = av.getCurrentStreamInfo() || []; for (var i = 0; i < c.length; i++) if (c[i].type === type) return c[i].index; } catch (e) {}
        return -1;
    }
    function selectTrack(type, index) {
        try { return useAv ? (av.setSelectTrack(type, index), true) : htmlSelect(type, index); } catch (e) { TV.log("track: " + e.message); return false; }
    }
    function subtitlesOff(off) {
        if (!useAv) { if (off) { textOff(); lgShow(false); emit("onSubtitle", { text: "", dur: 0 }); } return; }
        try { av.setSilentSubtitle(!!off); } catch (e) {}
    }
    /* The video's own subtitles earlier or later (ms; positive = later) */
    var LG_SYNC_UNIT = 1;                                  // ms per unit of LG's setSubtitleSync (to confirm on the G5)
    function subtitleDelay(ms) {
        if (!cur) return;
        if (!useAv) { if (lgOn >= 0) { lgCall("setSubtitleSync", { sync: Math.round(ms / LG_SYNC_UNIT) }); TV.log("LG subtitles delay " + ms + " ms"); } return; }
        try { av.setSubtitlePosition(Math.round(ms)); } catch (e) { TV.log("subtitle delay: " + e.message); }
    }
    /* Subtitle Style for the subtitles LG draws itself (Settings > Subtitle Style). Seen on the G5: font
       sizes 0 to 4 (4 is huge, so Extra Large is 3), the colour by name, position 0 at the bottom and
       higher above. The background stays LG's own. */
    var LG_SIZE = { s: 0, m: 1, l: 2, xl: 3 }, LG_POS = { low: 0, high: 2 };
    function lgStyle() {
        if (lgOn < 0) return;
        var size = LG_SIZE[TV.pref("subSize")], pos = LG_POS[TV.pref("subPos")], color = TV.pref("subColor");
        lgCall("setSubtitleFontSize", { fontSize: size !== undefined ? size : 1 });
        lgCall("setSubtitleCharacterColor", { charColor: /^(white|yellow|cyan|green)$/.test(color) ? color : "white" });
        lgCall("setSubtitlePosition", { position: pos !== undefined ? pos : 0 });
    }
    TV.onPref(function (k) { if (/^sub(Size|Color|Pos|Bg)$/.test(k)) lgStyle(); });

    /* ---------- Stream Info: the picture, the sound and the connection, as the player sees them ----------
       Each value may be missing (each TV says different things). */
    function formatOf(url) {
        var u = String(url || "").toLowerCase().split("?")[0];
        return /\.m3u8$|\/hls\//.test(u) || /format=m3u8/.test(String(url)) ? "HLS" : /\.mpd$/.test(u) ? "DASH" : /\.mkv$/.test(u) ? "MKV" : /\.(mp4|m4v)$/.test(u) ? "MP4" :
               /\.avi$/.test(u) ? "AVI" : /\.ts$/.test(u) || /\/live\//.test(u) ? "MPEG-TS" : "";
    }
    function stats() {
        if (!cur) return null;
        var s = { format: formatOf(cur.url), engine: TV.ANDROID ? "ExoPlayer" : useAv ? "Samsung AVPlay" : TV.WEBOS ? "LG webOS" : "HTML5" };
        var B = global.APLAndroid;
        // the Android app from 1.0.11 tells everything (the connection, the buffer, the lost frames)
        if (TV.ANDROID && B && typeof B.stats === "function") {
            try { var a = JSON.parse(B.stats() || "{}"); for (var k in a) if (a.hasOwnProperty(k)) s[k] = a[k]; return s; } catch (e) {}
        }
        if (useAv) {
            try {
                (av.getCurrentStreamInfo() || []).forEach(function (t) {
                    var x = trackInfo(t.extra_info);
                    if (t.type === "VIDEO") { s.w = infoNumber(x, ["Width", "VideoWidth", "width"]); s.h = infoNumber(x, ["Height", "VideoHeight", "height"]); s.fps = infoNumber(x, ["FrameRate", "Frame_Rate", "fps"]); s.vcodec = infoValue(x, ["fourCC", "codec", "VideoCodec"]); s.vbitrate = infoNumber(x, ["Bit_rate", "Bitrate", "VideoBitrate"]); }
                    if (t.type === "AUDIO") { s.acodec = infoValue(x, ["fourCC", "codec", "AudioCodec"]); s.channels = infoNumber(x, ["channels", "ChannelCount"]); s.rate = infoNumber(x, ["sample_rate", "SampleRate"]); s.abitrate = infoNumber(x, ["bit_rate", "Bitrate", "AudioBitrate"]); }
                });
            } catch (e) {}
            if (s.fps > 1000) s.fps = s.fps / 1000;
            s.bandwidth = bandwidth();
            s.streamRate = cur.streamRate;
            s.relay = /\/px\/f\//.test(cur.url);
            return s;
        }
        if (video) {
            s.w = video.videoWidth || 0; s.h = video.videoHeight || 0;
            try { var q = video.getVideoPlaybackQuality && video.getVideoPlaybackQuality(); if (q) { s.dropped = q.droppedVideoFrames; s.frames = q.totalVideoFrames; } } catch (e) {}
            try { var b = video.buffered; if (b && b.length) s.buffered = Math.max(0, b.end(b.length - 1) - video.currentTime); } catch (e) {}
            var v = lgInfo.video, p = lgInfo.prog, vt = p && (p.videoTrackInfo || [])[0], at = p && (p.audioTrackInfo || [])[0];
            if (v) { s.w = v.width || s.w; s.h = v.height || s.h; s.fps = v.frameRate || 0; if (v.hdrType && v.hdrType !== "NONE") s.hdr = v.hdrType; }
            if (vt) { s.vcodec = vt.codec || ""; s.vbitrate = vt.bitRate || 0; if (!s.fps) s.fps = vt.frameRate || 0; }
            if (at) { s.acodec = at.codec || ""; s.channels = at.channels || 0; s.rate = at.sampleRate || 0; s.abitrate = at.bitRate || 0; }
            if (!s.format && lgInfo.container) s.format = lgInfo.container;
        }
        return s;
    }

    /* ---------- Quality: the qualities of a stream that has several ----------
       Android (the app from 1.0.11): its own player's list, changed without a break. Elsewhere, an HLS stream's
       master playlist is read once; a quality chosen plays that quality's own playlist (a movie where it was).
       Not offered when the sound comes in separate playlists (it would be lost). */
    var qCache = {};
    function absUrl(base, rel) {
        if (/^[a-z][a-z0-9+.-]*:\/\//i.test(rel)) return rel;
        var m = /^([a-z][a-z0-9+.-]*:\/\/[^\/?#]+)([^?#]*)/i.exec(base);
        if (!m) return rel;
        return rel.charAt(0) === "/" ? m[1] + rel : m[1] + m[2].replace(/[^\/]*$/, "") + rel;
    }
    function parseMaster(text, base, known) {
        if (!/#EXT-X-STREAM-INF/i.test(text) || /#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*URI=/i.test(text)) return null;
        var lines = String(text).split(/\r?\n/), out = [], byH = {};
        for (var i = 0; i < lines.length; i++) {
            var m = /^#EXT-X-STREAM-INF:(.*)$/i.exec(lines[i].trim());
            if (!m) continue;
            var j = i + 1;
            while (j < lines.length && (!lines[j].trim() || lines[j].trim().charAt(0) === "#")) j++;
            if (j >= lines.length) break;
            var uri = lines[j].trim(), res = /RESOLUTION=(\d+)x(\d+)/i.exec(m[1]) || [], bw = +((/(?:^|,)BANDWIDTH=(\d+)/i.exec(m[1]) || [])[1] || 0);
            if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(uri) && !known) return null;      // a relative address, but where the master really is is not known
            var q = { url: absUrl(base, uri), w: +res[1] || 0, h: +res[2] || 0, bw: bw };
            var key = q.h ? "h" + q.h : "b" + bw;                                  // one per height: the best of each
            if (byH[key] && byH[key].bw >= bw) continue;
            if (byH[key]) out.splice(out.indexOf(byH[key]), 1);
            byH[key] = q; out.push(q);
        }
        out.sort(function (a, b) { return (b.h - a.h) || (b.bw - a.bw); });
        out.forEach(function (q, k) { q.id = k; });
        return out.length > 1 ? out : null;
    }
    /* #54: an HLS master whose sound is a separate track (RAI 1: EXT-X-MEDIA TYPE=AUDIO). Samsung's player keeps its
       smallest picture with it (720x408 while it says 5.6 Mb/s). When the picture shown is well below the master's best,
       it is opened again through the helper's copy with the best picture only, its sound kept (/hls/best: seen on the
       M8, 1920x1080 with the sound); remembered for that link. A helper from before 1.4.17 can't: left as it is. */
    var bestOf = {}, bestTried = {};
    function bestPicture(url, opts, h, my, ms) {
        if (!useAv || opts._best || adaptiveKind(url) !== "m3u8" || bestTried[url] || !TV.helper || !TV.helper.best) return;
        // The Tizen 5 Pluto workaround uses the sound already in the video.
        if (TV.tizen5Pluto && TV.tizen5Pluto(url)) return;
        bestTried[url] = 1;
        TV.http(url, { timeout: 6000 }).then(function (r) {
            var t = r && r.status >= 200 && r.status < 300 ? String(r.text || "") : "";
            if (!/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*URI=/i.test(t)) return;
            var top = 0;
            t.replace(/RESOLUTION=\d+x(\d+)/gi, function (m, y) { top = Math.max(top, +y); return m; });
            if (top < h + 200) return;
            return TV.helper.best(url).then(function (b) {
                if (!cur || cur.token !== my) return;
                TV.log("sound apart and " + h + "p shown of " + top + "p: the best picture through the helper");
                bestOf[url] = b;
                opts._best = true;
                if (!opts.live) opts.start = ms / 1000;
                open(b, opts, true);
            });
        }).catch(function (e) { TV.log("best picture: " + ((e && e.message) || e)); });
    }
    function readMaster(url) {
        return TV.http(url, { timeout: 8000 }).then(function (r) {
            if (r.status >= 200 && r.status < 300 && r.text) return parseMaster(r.text, r.url || url, true);
            if (r.status === 0 && TV.helper) return TV.helper.fetch(url, 8000).then(function (t) { return parseMaster(t, url, false); });
            return null;
        }).catch(function () { return null; });
    }
    function qualities() {
        if (!cur) return Promise.resolve(null);
        var c = cur, B = global.APLAndroid;
        if (TV.ANDROID && B && typeof B.videoTracks === "function") {
            try {
                var v = JSON.parse(B.videoTracks() || "{}");
                if (v.list && v.list.length > 1) return Promise.resolve({ native: true, current: v.override >= 0 ? v.override : "auto",
                    list: v.list.map(function (t) { return { id: t.index, w: t.w, h: t.h, bw: t.bitrate }; }).sort(function (a, b) { return (b.h - a.h) || (b.bw - a.bw); }) });
            } catch (e) {}
        }
        var master = c.opts._master || c.url;
        if (adaptiveKind(master) !== "m3u8") return Promise.resolve(null);
        var got = qCache[master] !== undefined ? Promise.resolve(qCache[master]) : readMaster(master).then(function (l) { qCache[master] = l; return l; });
        return got.then(function (l) {
            if (!l || cur !== c) return null;
            return { native: false, current: c.opts._variant !== undefined ? c.opts._variant : "auto", list: l };
        });
    }
    function setQuality(id) {
        if (!cur) return;
        var o = cur.opts, B = global.APLAndroid;
        if (TV.ANDROID && B && typeof B.selectVideo === "function" && o._master === undefined) {
            B.selectVideo(id === "auto" ? -1 : id | 0);
            TV.log("quality " + id);
            return;
        }
        var master = o._master || cur.url, l = qCache[master];
        if (!l) return;
        if (!o.live) o.start = position();
        if (id === "auto" || !l[id]) { delete o._master; delete o._variant; TV.log("quality: automatic"); open(master, o, true); }
        else { o._master = master; o._variant = id; TV.log("quality " + (l[id].h ? l[id].h + "p" : l[id].bw)); open(l[id].url, o, true); }
    }

    /* The video plane under the page: setting the window does not restart the stream */
    function setRect(r) { if (cur) cur.opts.rect = r; place(r); }

    /* Android: a live channel back from standby, or from another app after a while, starts again live. The stream
       paused for minutes or hours came back as a still picture, and the frozen picture made APL TV take HLS for the
       whole account (a KickPi box on Android TV 14, whose provider has no HLS). */
    var hiddenAt = 0, aliveAt = Date.now(), backAt = 0;
    function backLive(gap) {
        backAt = Date.now();
        if (!TV.ANDROID || !cur || !cur.opts.live || cur.opts.onHide) return false;
        TV.log("back after " + Math.round(gap / 1000) + " s: the channel starts again live");
        open(cur.url, cur.opts, true);
        return true;
    }
    // the page's timers stop while the box sleeps: a gap between two ticks is the box waking up
    if (TV.ANDROID) setInterval(function () {
        var now = Date.now(), gap = now - aliveAt;
        aliveAt = now;
        if (gap > 30000 && !document.hidden && now - backAt > 10000) backLive(gap);
    }, 5000);

    /* Samsung: in the background or in standby the player is closed, not only suspended. A suspended player kept the
       TV's decoder, and restored hours later, or after an error, it could leave Samsung's player stuck for every app
       until the TV was restarted (#27, a 2021 AU7000 on Tizen 6.0). Back in front, the video opens again where it
       was, paused if it was; a channel starts again live; a portal's link is asked again. */
    var shelved = null;
    function shelve() {
        var st = "NONE";
        try { st = av.getState(); } catch (e) {}
        clearTimeout(watchdog); clearTimeout(retryTimer);
        if (cur.failed) { closeAv(); return; }            // given up: nothing to open again
        if (!cur.opts.live && lastTime > 0) cur.opts.start = lastTime / 1000;
        shelved = { paused: st === "PAUSED" || userPaused };
        closeAv();
        TV.log("in the background: player closed");
    }
    function unshelve() {
        var s = shelved, c = cur;
        shelved = null;
        if (!c) return;
        TV.log("back in front: the " + (c.opts.live ? "channel" : "video") + " opens again");
        attempts = 0;
        c.opts._paused = s.paused;
        emit("onReconnect", 0);
        /* a link still being asked for (Stremio's app opened for its engine hides APL TV for a few seconds) is asked
           again; a portal's link, which lasts a short time only, too */
        var again = /^(stalker|media|stremio|free):/.test(c.url) ? c.url : /^stalker:/.test(c.opts._via || "") ? c.opts._via : "";
        if (again) play(again, c.opts);
        else open(c.url, c.opts, true);
    }

    document.addEventListener("visibilitychange", function () {
        var now = Date.now();
        if (document.hidden) hiddenAt = now;
        else tickAt = now;                  // the picture is given time to come back before "no picture" counts
        if (document.hidden && cur) {
            if (cur.opts.onHide) emit("onHide");
            else if (useAv && TV.TIZEN) shelve();
            else if (useAv) { try { av.suspend(); } catch (e) {} }
            else if (video && TV.WEBOS) { try { video.pause(); } catch (e) {} }
        } else if (!document.hidden && cur && useAv && shelved) {
            unshelve();
        } else if (!document.hidden && cur && useAv && !TV.TIZEN) {
            if (!(hiddenAt && now - hiddenAt > 30000 && now - backAt > 10000 && backLive(now - hiddenAt))) { try { av.restore(); } catch (e) {} }
        } else if (!document.hidden && cur && video && TV.WEBOS) {
            // Back in front on LG: a channel starts again live, a movie goes on where it was
            if (cur.opts.live) open(cur.url, cur.opts, true);
            else { try { video.play(); } catch (e) {} }
        }
    });

    TV.player = {
        play: play, stop: stop, state: state, pause: pause, resume: resume, toggle: toggle, position: position, duration: duration, seekTo: seekTo,
        tracks: tracks, currentTrack: currentTrack, selectTrack: selectTrack, subtitlesOff: subtitlesOff, subtitleDelay: subtitleDelay, setRect: setRect, setPicture: setPicture,
        current: function () { return cur; }, isBuffering: function () { return buffering; }, FULL: FULL, native: useAv,
        backAt: function () { return backAt; },
        streamInfo: function () { return useAv && cur ? streamInfo() : null; },
        stats: stats, qualities: qualities, setQuality: setQuality
    };
})(window);

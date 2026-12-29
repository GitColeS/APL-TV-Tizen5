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
    var T = TV.t;                // (2.4.2) as in core.js: its texts are found for the translations (tools/check.py)
    var av = global.webapis && global.webapis.avplay;
    var useAv = !!av && !TV.PREVIEW;
    var AV0 = useAv;           // the screen's own player, when there is one (useAv can leave it for one video: engineFor)
    var video = null;
    var cur = null;            // { url, opts, token }
    var held = null;                   // (3.0) hold() below
    var token = 0, rect = null, watchdog = null, lastTime = 0, buffering = false;
    var FULL = [0, 0, 1920, 1080];

    function emit(name, a) { if (name === "onPlaying" && TV.tidy && document.body.classList.contains("is-fullscreen")) TV.tidy("behind the video", 12000);          // (2.5)
        if (name === "onPlaying" && TV.motion) TV.motion.shown();
        if (cur && cur.opts && cur.opts[name]) { try { cur.opts[name](a); } catch (e) { TV.log("player cb " + name + ": " + e.message); } } }
    function setVideoState() { document.body.classList.toggle("has-video", !!cur); }

    /* The HTML <video>: the player on LG (webOS, whose own media pipeline reads HLS, MPEG-TS, MP4, MKV…)
       and on the PC preview. Its events only count for the stream it is playing now. */
    function mine() { return !!cur && !!video && video._token === cur.token; }
    /* (2.0) Paused on purpose with its picture there (a Watch Together party joined while it is paused, a jump made in
       pause): not loading. LG says "waiting" and nothing more until Play: the spinner stayed, the party was never told
       of the jump, and 40 s later "This video cannot be played (timeout)" stood over a movie ready to play. */
    function pausedReady() {
        if (!mine() || !userPaused || !video.paused || video.readyState < 2) return;
        if (!started) { started = true; goodSince = tickAt = Date.now(); TV.log("ready, paused before its first picture moved"); }
        if (buffering) { buffering = false; emit("onBuffering", false); }
    }
    function ensureVideo() {
        if (video) return video;
        video = document.createElement("video");
        video.className = "pvideo";
        video.autoplay = true;
        video.setAttribute("playsinline", ""); video.playsInline = true;      // (2.0, iPhone) in the page, not iOS's own full screen
        document.body.insertBefore(video, document.body.firstChild.nextSibling);
        video.addEventListener("waiting", function () { if (!mine()) return; buffering = true; emit("onBuffering", true); });
        video.addEventListener("playing", function () {
            if (!mine()) return;
            buffering = false;
            if (!started) { started = true; goodSince = Date.now(); TV.log("picture " + video.videoWidth + "x" + video.videoHeight); startLog(); }
            tickAt = Date.now();
            emit("onBuffering", false); emit("onPlaying");
        });
        video.addEventListener("loadedmetadata", function () { if (mine()) emit("onReady"); });
        video.addEventListener("canplay", pausedReady);
        video.addEventListener("seeked", pausedReady);
        video.addEventListener("timeupdate", function () {
            if (!mine()) return;
            var ms = video.currentTime * 1000;
            /* (2.0) LG says "timeupdate" once more after an error (at 0, nothing moving): not a picture. It hid the
               error's message, and "You're watching" (the pause screen) stood over a movie that never played. */
            if (video.error || (!started && !(ms > 0)) || (ms === lastTime && video.paused)) return;
            if (ms !== lastTime) {
                tickAt = Date.now();
                // LG does not always say "playing" again after a short wait: the picture moving is enough
                if (buffering && lastTime > 0 && !video.paused) { buffering = false; emit("onBuffering", false); }
                if (!started && ms > 0 && !video.paused) { started = true; goodSince = Date.now(); emit("onPlaying"); startLog(); }
            }
            lastTime = ms; emit("onTime", ms);
        });
        video.addEventListener("ended", function () { if (!mine()) return; if (cur.opts.live) reconnect("stream ended"); else emit("onEnded"); });
        video.addEventListener("error", function () {
            if (!mine() || !video.error) return;
            var why = "video error " + video.error.code + (video.error.message ? " " + video.error.message : "");
            TV.log(why);
            if (global.APLSound && global.APLSound.failed(video)) return;      // (3.0) its Dolby sound's way to the file (below): the file itself instead
            // (2.1, #97) a computer: a link that is not what its player was chosen for is first played the right way
            if (deskRescue(why, video.error.code)) return;
            videoFailed(why, video.error.code);
        });
        return video;
    }
    /* What a <video> error does (known: the HTTP status a computer's check of the link already found, deskRescue) */
    function videoFailed(why, code, known, asked) {
        if (!cur || cur.failed) return;
        if (askAgain(why)) return;                             // (3.0)
        if (!asked && !known && deskWhy(why, code, cur.url, function (w, s) { if (w === why) videoFailed(why, code, s, true); else if (started || cur.opts.live || /^HTTP (429|45[689]|46[12]|50[39])/.test(w)) reconnect(w); else emit("onError", w); })) return;       // (3.4)
        // LG refuses some MPEG-TS streams (4K HEVC channels): the same channel in HLS goes through LG's
        // own player, which reads them. Tried at once, and remembered for that channel.
        if (TV.WEBOS && code === 4 && !started && !cur.opts._hls && /\.ts(\?|$)/i.test(cur.url)) {
            var c = cur;
            c.opts._hls = true;
            // (2.0) a refusal of the provider (its answer read as a broken video) is said, not tried in HLS (above)
            refusedFor(toHls(c.url), function (s) {
                if (cur !== c || c.failed) return;
                if (s) { TV.log("the provider refuses this stream (HTTP " + s + ")"); fail("HTTP " + s); return; }
                TV.log("LG refused this stream: trying it in HLS");
                rememberHls(c.url);
                open(toHls(c.url), c.opts, true);
            });
            return;
        }
        if (started || cur.opts.live) { reconnect(why); return; }
        // (2.0) LG reads a refusal of the provider as a broken file ("Format error"): which one it is, is said
        // (a computer's player too: a Steam Deck said "Format error" for every movie of an ended subscription, 401)
        if ((TV.WEBOS || TV.MSE_PLAYER) && code === 4) {
            var cv = cur;
            if (known !== undefined) { emit("onError", known === 401 || known === 404 || known === 410 ? "HTTP " + known : why); return; }
            refusedFor(cv.url, function (s) { if (cur === cv && !cv.failed) emit("onError", s ? "HTTP " + s : why); }, true);
            return;
        }
        emit("onError", why);
    }
    /* What the <video> plays. On LG, a stream with several qualities (HLS, DASH) is told it may go up to
       4K and should start at the best quality (by default LG stops at 1080p and starts low). */
    var MIME = { m3u8: "application/vnd.apple.mpegurl", mpd: "application/dash+xml" };
    function adaptiveKind(url) { return /\.mpd(\?|$)/i.test(url) ? "mpd" : (/\.m3u8(\?|$)|\/hls\/|format=m3u8/i.test(url) ? "m3u8" : ""); }
    /* (2.0) a computer (desktop/): Chromium plays MP4, WebM and many .mkv files itself; HLS goes through hls.js and a
       live MPEG-TS stream (most IPTV channels) through mpegts.js, loaded with the page (desktop/build.js) */
    var desk = null;
    function deskStop() { detach(desk); desk = null; if (global.APLSound) global.APLSound.stop(); }
    /* (2.1, #97) Which of the three a link goes to is read from its address (.m3u8, .ts, .mp4…). A link whose address
       says nothing (a broadcaster's link that sends the player on to an HLS playlist, a panel's channel without an
       extension) goes to mpegts.js when it is a channel, to the <video> when it is a movie; when that way finds
       something else before any picture, the link is asked what it is (deskRescue) and the way that worked is
       remembered for it (a short fingerprint, never the address), so it goes the right way at once next time. */
    var WAYS = { hls: "hls.js", ts: "mpegts.js", file: "the video itself" };
    function saysKind(url) { return !!adaptiveKind(url) || /\.(ts|mp4|m4v|mkv|webm|avi|mov|mp3|aac|m4a|flv)$/i.test(String(url).split(/[?#]/)[0]); }
    function knownWay(url) { var w = (TV.load("deskWay", {}) || {})[fp(url)]; return WAYS[w] ? w : ""; }
    function rememberWay(url, w) { var m = TV.load("deskWay", {}) || {}, k = Object.keys(m); if (k.length > 400) delete m[k[0]]; m[fp(url)] = w; TV.save("deskWay", m); }
    /* (2.3) Safari on an iPhone or an iPad (web.aplsuite.com): its own player reads HLS (AirPlay and its full screen
       with it); hls.js would only lay it over Apple's stand-in for MediaSource */
    var IOS_WEB = false;
    try { IOS_WEB = TV.WEB && (/iP(hone|ad|od)/.test(global.navigator.userAgent) || (global.navigator.platform === "MacIntel" && global.navigator.maxTouchPoints > 1)); } catch (e) {}
    function deskWay(url, opts) {
        var H = global.Hls, M = global.mpegts, kind = adaptiveKind(url), w = !saysKind(url) && knownWay(url);
        if (IOS_WEB) H = null;
        if (w === "hls" && !(H && H.isSupported())) w = "";
        if (w === "ts" && !(M && M.isSupported())) w = "";
        if (w) return w;
        if (kind === "m3u8" && H && H.isSupported()) return "hls";
        if ((opts.live || /\.ts(\?|$)/i.test(url)) && !kind && M && M.isSupported() && !/\.(mp4|mkv|webm|m4v|avi|mov)(\?|$)/i.test(url)) return "ts";
        return "file";
    }
    /* (2.1.3, #97) The codecs hls.js found no decoder for ("one or more CODECS in variant not supported: [...]"), kept
       in the error ("CODECS: hvc1.2.4.L153.B0, ec-3"); codecInfo says which ones this computer lacks, by their names:
       Chromium has no Dolby Digital nor DTS at all, and HEVC only with a graphics card that decodes it. */
    var VIDEO_CODEC = /^(hvc1|hev1|dvh1|dvhe|avc1|avc3|av01|vp09|vp8|vp9)\b/i;
    var CODEC_NAMES = [[/^ec-?3/i, "Dolby Digital Plus"], [/^ac-?3/i, "Dolby Digital"], [/^ac-4/i, "Dolby AC-4"], [/^dts/i, "DTS"],
        [/^(dvh1|dvhe)/i, "Dolby Vision"], [/^(hvc1|hev1)/i, "HEVC"], [/^av01/i, "AV1"], [/^vp0?9/i, "VP9"], [/^(avc1|avc3)/i, "H.264"]];
    function codecName(c) { for (var i = 0; i < CODEC_NAMES.length; i++) if (CODEC_NAMES[i][0].test(c)) return CODEC_NAMES[i][1]; return c; }
    function codecsSaid(reason) {
        var list = [], i = String(reason || "").indexOf("supported:");
        (i >= 0 ? String(reason).slice(i).match(/"[^"]*"/g) || [] : []).forEach(function (q) {
            q.slice(1, -1).split(",").forEach(function (c) { c = c.trim(); if (c && list.indexOf(c) < 0) list.push(c); });
        });
        return "CODECS" + (list.length ? ": " + list.join(", ") : "");
    }
    function codecInfo(e) {
        var m = /^CODECS(?:: (.*))?$/.exec(String(e || "")), MS = global.MediaSource, pic = [], snd = [];
        if (!m) return null;
        (m[1] || "").split(", ").forEach(function (c) {
            if (!c) return;
            var video = VIDEO_CODEC.test(c), ok = false, to = video ? pic : snd, n = codecName(c);
            try { ok = !!(MS && MS.isTypeSupported((video ? "video" : "audio") + '/mp4; codecs="' + c + '"')); } catch (x) {}
            if (!ok && to.indexOf(n) < 0) to.push(n);
        });
        return { picture: pic.join(", "), sound: snd.join(", ") };
    }
    /* A source on a <video>: hls.js, mpegts.js or the file itself on a computer; LG's own options for an adaptive stream.
       Returns what detach() frees. Also used by the multiview's silent tiles (js/multiview.js). */
    function attach(v, url, opts, onErr) {
        opts = opts || {};
        v.removeAttribute("src");
        while (v.firstChild) v.removeChild(v.firstChild);
        var kind = adaptiveKind(url);
        if (TV.MSE_PLAYER) {
            var H = global.Hls, M = global.mpegts, way = deskWay(url, opts);
            if (way === "hls") {
                var AH = global.APLSound, look = function (c) { return AH && AH.hlsConfig ? AH.hlsConfig(c) : c; };      // (3.0) a channel in Dolby Digital
                var h = new H(opts.small ? { maxBufferLength: 10, startLevel: -1, capLevelToPlayerSize: true, enableWorker: true, subtitleDisplay: false }
                                         : look({ maxBufferLength: 30, startLevel: -1, capLevelToPlayerSize: false, enableWorker: true }));
                h.on(H.Events.ERROR, function (ev, d) {
                    if (!d || !d.fatal) return;
                    TV.log("hls.js: " + d.type + " " + d.details + (d.reason ? " (" + d.reason + ")" : ""));
                    // (2.1.3, #97) no version of the stream in a format the computer decodes (a 4K channel in HEVC with
                    // Dolby Digital Plus): said as such, not as a channel that is not available (js/live.js, js/osd.js)
                    if (d.details === "manifestIncompatibleCodecsError") { onErr(codecsSaid(d.reason)); return; }
                    onErr("HLS " + d.details, d.url || (d.frag && d.frag.url) || (d.context && d.context.url) || url);
                });
                h.loadSource(url); h.attachMedia(v);
                return { way: way, hls: h };
            }
            if (way === "ts") {
                var set = { enableWorker: true, liveBufferLatencyChasing: false, lazyLoad: false }, AS = global.APLSound;
                if (AS && AS.config && !opts.small) set = AS.config(set, soundKeys(url, opts));          // (3.0) a channel in Dolby Digital
                var p = M.createPlayer({ type: "mpegts", isLive: !!opts.live, url: url }, set);
                p.on(M.Events.ERROR, function (type, detail, info) { TV.log("mpegts.js: " + type + " " + detail); if (AS && AS.dropped && !opts.small && /MSEError/.test(detail) && AS.dropped(String((info && info.msg) || ""))) return; onErr(detail === "HttpStatusCodeInvalid" && info && info.code >= 400 ? "HTTP " + info.code : "TS " + detail, url); });
                p.attachMediaElement(v); p.load();
                return { way: way, ts: p };
            }
            v.src = url;
            return { way: way };
        }
        if (!TV.WEBOS || !kind) { v.src = url; return null; }
        var o = { option: {} };
        o.option.adaptiveStreaming = { maxWidth: opts.small ? 1920 : 3840, maxHeight: opts.small ? 1080 : 2160, adaptiveResolution: true, seamlessPlay: true, bps: { start: opts.small ? 6000000 : 40000000 } };
        if (opts.start && !opts.live) o.option.transmission = { playTime: { start: Math.floor(opts.start * 1000) } };
        var s = document.createElement("source");
        s.setAttribute("src", url);
        s.setAttribute("type", MIME[kind] + ";mediaOption=" + encodeURI(JSON.stringify(o)));
        v.appendChild(s);
        v.load();
        return null;
    }
    function detach(d) {
        if (!d) return;
        try { if (d.hls) d.hls.destroy(); if (d.ts) { d.ts.unload(); d.ts.detachMediaElement(); d.ts.destroy(); } } catch (e) {}
    }
    // (3.0) what a film, a series or a channel is remembered by as being in Dolby Digital: short fingerprints, never the address
    function soundKeys(url, opts) { return [fp(url)].concat(opts.shapeKey ? [fp(opts.shapeKey)] : []); }
    function setSource(v, url, opts) {
        deskStop();
        /* (3.0, #96, #122) a computer: a movie's Dolby Digital sound, which Chromium can't decode, is decoded by the app itself
           (desktop/sound/page.js): the address given here is then the relay's, which passes the same bytes on */
        var S = global.APLSound, from = url, hs = S && TV.MSE_PLAYER && {
            keys: soundKeys(url, opts),
            // a channel, a .ts film: opened again the same way, now that it is known to be in Dolby Digital
            again: function () { if (cur && cur.url === url && video === v) { var k = v.paused; setSource(v, url, opts); if (!k) try { var y = v.play(); if (y && y.catch) y.catch(function () {}); } catch (e) {} } },
            ready: function () { if (cur && cur.url === url) { emit("onReady"); if (TV.osd && TV.osd.popChanged) TV.osd.popChanged("audio"); } },
            silent: function (names) { if (cur && cur.url === url) noSound(names.join(", ")); }
        };
        if (hs && !opts.live && deskWay(url, opts) === "file") from = S.source(v, url, hs);
        // (2.1.3, #97) a format this computer can't decode is given up at once: trying it again after the start timeout
        // only played the same refusal again, 25 s later, behind the message
        var d = desk = attach(v, from, opts, function (msg, at) { if (/^CODECS/.test(msg)) fail(msg); else if (!deskRescue(msg, undefined, d) && !deskWhy(msg, undefined, at || url, function (w) { emit("onError", w); })) emit("onError", msg); });
        if (hs && S.stream) S.stream(v, url, d, hs);
        if (TV.audiofx && TV.MSE_PLAYER) TV.audiofx.source(v, url, d && d.way);       // (2.5) Channel Volume and Night Mode (js/audiofx.js)
    }
    function freshVideo() {
        var old = video;
        try { old._token = 0; old.pause(); old.removeAttribute("src"); old.load(); if (old.parentNode) old.parentNode.removeChild(old); } catch (e) {}
        video = null;
        return ensureVideo();
    }
    /* What a link is, from its answer (cut off as soon as it is known): the address it ends at after its redirects and
       its type, else its first bytes. cb(way, status): "hls", "ts", "file", or "" when it does not say. */
    function sniff(url, cb) {
        var x = new XMLHttpRequest(), done = false, t = null;
        function end(w) {
            if (done) return;
            done = true; clearTimeout(t);
            var s = 0;
            try { s = x.status; } catch (e) {}
            try { x.abort(); } catch (e) {}
            cb(w || "", s);
        }
        function byHead() {
            var ct = String(x.getResponseHeader("Content-Type") || "").toLowerCase(), to = String(x.responseURL || url), path = to.split(/[?#]/)[0];
            if (/mpegurl/.test(ct) || adaptiveKind(to) === "m3u8") return "hls";
            if (/mp2t|mpegts/.test(ct) || /\.ts$/i.test(path)) return "ts";
            if (/^(video|audio)\/(mp4|webm|x-matroska|matroska|quicktime|x-m4v|mpeg|mp3|aac|ogg)/.test(ct) || /\.(mp4|m4v|mkv|webm|mov)$/i.test(path)) return "file";
            return "";
        }
        // (a text answer read byte by byte: each byte is a character, 0xF700 + the byte above 127)
        function byBytes(all) {
            var s = x.responseText || "";
            if (s.length < 376 && !all) return null;
            var b = function (i) { return s.charCodeAt(i) & 255; };
            if (/^(\uF7EF\uF7BB\uF7BF)?\s*#EXTM3U/.test(s.slice(0, 64))) return "hls";
            if (b(0) === 0x47 && (s.length < 189 || b(188) === 0x47)) return "ts";
            if (s.slice(4, 8) === "ftyp" || (b(0) === 0x1A && b(1) === 0x45 && b(2) === 0xDF && b(3) === 0xA3)) return "file";
            return "";
        }
        t = setTimeout(function () { end(""); }, 6000);
        try {
            x.open("GET", url, true);
            x.overrideMimeType("text/plain; charset=x-user-defined");
            x.onreadystatechange = function () {
                if (done || x.readyState < 2) return;
                if (x.status < 200 || x.status > 299) { end(""); return; }
                var w = byHead();
                if (w) { end(w); return; }
                if (x.readyState >= 3) { var r = byBytes(x.readyState === 4); if (r !== null) end(r); }
            };
            x.onerror = function () { end(""); };
            x.send();
        } catch (e) { end(""); }
    }
    /* (2.1, #97) A computer, before any picture: mpegts.js found no MPEG-TS in the link ("FormatUnsupported"), the
       <video> could not read it (error 4), or hls.js found no playlist there. When the link's address says nothing of
       what it is, it is asked once (sniff), then played the way its answer says, if that way was not tried yet for
       this video. The errors of the moment are held meanwhile (the <video> says the same failure after mpegts.js);
       when nothing else can be tried, they go on as before. Returns true when it holds the failure. */
    function deskRescue(why, code, d) {
        var c = cur;
        d = d || desk;
        if (!TV.MSE_PLAYER || useAv || !c || !d || d !== desk || !d.way || started || c.failed || d.sniffed) return false;
        if (d.sniffing) { d.held.push([why, code]); return true; }
        if (!/^https?:\/\//i.test(c.url) || saysKind(c.url)) return false;
        var o = c.opts, tried = o._ways || (o._ways = { asked: 0 });
        tried[d.way] = 1;
        var wrong = d.way === "file" ? code === 4 : d.way === "ts" ? code === 4 || (code === undefined && /FormatUnsupported/.test(why)) : code === undefined && /manifestParsingError/.test(why);
        // (asked twice at most for one video: its reconnections don't ask again and again)
        if (!wrong || tried.asked >= 2) return false;
        tried.asked++;
        d.sniffing = true; d.held = [[why, code]];
        TV.log("not for " + WAYS[d.way] + " (" + why + "): what the link answers decides");
        sniff(c.url, function (w, status) {
            if (cur !== c || desk !== d || c.failed) return;
            d.sniffing = false; d.sniffed = true;
            if (w && !tried[w]) {
                TV.log("the link answers " + (w === "hls" ? "an HLS playlist" : w === "ts" ? "MPEG-TS" : "a file") + ": played with " + WAYS[w] + ", remembered for this link");
                rememberWay(c.url, w);
                open(c.url, o, false);
                return;
            }
            TV.log("the link answers " + (w ? "what was tried (" + WAYS[w] + ")" : status && (status < 200 || status > 299) ? "HTTP " + status : "nothing clear") + ": nothing else to try");
            var held = d.held;
            d.held = [];
            held.forEach(function (e) {
                if (cur !== c || c.failed) return;
                if (e[1] === undefined) { if (!deskWhy(e[0], undefined, c.url, function (w) { emit("onError", w); })) emit("onError", e[0]); }
                else videoFailed(e[0], e[1], status);
            });
        });
        return true;
    }
    /* (3.4, #221) A computer, before any picture: the player only says that nothing came ("TS Exception", "video error 4
       Format error"). The app asks the server itself (desktop/certs.js): a certificate that is not valid is let in, as it was
       for the list, and the video starts again; else what the server or the network answered is said ("HTTP 403", "NET
       ERR_CONNECTION_RESET"). at: what failed (a piece of an HLS stream can be on another server). then(why): what goes on.
       Returns true when it holds the failure; an app from before 3.4 has no such question. */
    function deskWhy(why, code, at, then) {
        var A = global.APLDesktop, c = cur, o = c && c.opts;
        if (!A || !A.why || useAv || !c || started || c.failed || !/^https?:\/\//i.test(String(at))) return false;
        if (c.asking) return true;                            // (the <video> says the same failure after mpegts.js)
        if (!(code === 4 || (code === undefined && /^(TS Exception|TS ConnectingTimeout|HLS (manifest|level|frag|key)Load)/.test(why)))) return false;
        if (o._why >= 3) { if (o._whyIs) then(o._whyIs); return !!o._whyIs; }      // (its reconnections don't ask again and again)
        o._why = (o._why || 0) + 1;
        c.asking = true;
        A.why(String(at)).then(null, function () { return null; }).then(function (r) {
            if (cur !== c || c.failed) return;
            c.asking = false;
            if (r && r.again) {
                TV.log("this server's certificate is not valid (" + r.cert + "): its video is asked without the check, as its list was");
                open(c.url, o, false);
                return;
            }
            if (r && r.error) TV.log("this server can't be reached from here: " + r.error);
            o._whyIs = r && r.error ? "NET " + r.error : r && r.status >= 400 ? "HTTP " + r.status : "";
            then(o._whyIs || why, r ? r.status : undefined);      // (its status: not asked a second time)
        });
        return true;
    }
    /* (2.1) A computer: a server that only lets some players in gets the name it lets in, as Samsung's and Android's
       players send it (core.js remembered it, or you gave it in the playlist's settings). The window sends it with that
       server's requests, and to the addresses that server sends the player on to (desktop/main.js). */
    var uaSent = {};
    function deskUa(url) {
        var A = global.APLDesktop, o = /^https?:\/\/[^\/?#]+/i.exec(String(url || "")), h = o && o[0].toLowerCase();
        if (!TV.MSE_PLAYER || !A || typeof A.userAgent !== "function" || !h) return;
        var ua = TV.vidUaFor(url);
        if ((uaSent[h] || "") === ua) return;
        uaSent[h] = ua;
        try { A.userAgent(h, ua); TV.log(ua ? "this server's streams asked as " + ua : "this server's streams asked as APL TV again"); } catch (e) {}
    }
    /* (2.1, #96) A computer's Chromium has no decoder for Dolby Digital (AC-3, E-AC-3), DTS or TrueHD, and no switch
       turns one on: a movie whose sound is only in those plays without sound, and those tracks are not even listed.
       When a movie's picture has moved for three checks in a row (6 s) with no sound decoded at all, the next audio
       track it lists is tried; with none left, it is said once, so nobody waits for a sound that won't come. Not for a
       channel, and not while it waits, is paused or seeks.
       (3.0) Dolby Digital plays since: desktop/sound/. DTS and TrueHD do not (an app installed before 3.0: none of them) */
    var soundSaid = "";
    function noSound(what, why) {
        var c = cur;
        if (!c || soundSaid === c.url) return;                 // (said once for a movie, not again at each reconnection)
        soundSaid = c.url;
        TV.log("no sound this computer can play in the video (" + what + (why ? "; " + why : "") + ")");
        // (the other player's row is in Settings only when one is installed; the Flatpak can't start one)
        var X = TV.external && TV.external.names ? TV.external.names() : [], D = global.APLDesktop || {};
        // a web browser, or a computer's program from before 3.0 (its pages are newer than it): the one of today has the decoder
        TV.toast([TV.t("{format} sound doesn't play here.", { format: what }), !global.APLSound ? TV.t("The newest APL TV app for computers plays Dolby: {link}", { link: "aplsuite.com/download" }) : X.length ? TV.t("{name} can play it: Settings > Playback > Player.", { name: X[0] }) : D.flatpak ? "" : TV.t("Install VLC, then choose it in Settings > Playback > Player.")].join(" ").trim(), true);
    }
    function deskSound() {
        var c = cur, v = video;
        if (!TV.MSE_PLAYER || useAv || !c || !v || c.opts.live || c.sound === "ok" || v.paused || v.seeking || buffering) return;
        var a = v.webkitAudioDecodedByteCount, p = v.webkitVideoDecodedByteCount, t = v.audioTracks, i, on = -1;
        if (typeof a !== "number" || typeof p !== "number") { c.sound = "ok"; return; }
        var s = c.sound;
        if (!s) { c.sound = { a: a, p: p, at: v.currentTime, n: 0, tried: {} }; return; }
        if (a > s.a) { c.sound = "ok"; return; }                     // sound decoded: nothing to do
        if (p > s.p && v.currentTime !== s.at) s.n++;
        s.p = p; s.at = v.currentTime;
        if (s.n < 3 || s.said) return;
        for (i = 0; t && i < t.length; i++) if (t[i].enabled) on = i;
        s.tried[on] = 1;
        for (i = 0; t && i < t.length; i++) if (!s.tried[i]) {
            TV.log("no sound decoded from audio track " + (on + 1) + " of " + t.length + ": track " + (i + 1) + " tried");
            htmlSelect("AUDIO", i);
            s.n = 0;
            return;
        }
        s.said = true;
        // (3.0) Dolby Digital: decoded by the app (desktop/sound/page.js, which says itself when it can't)
        if (global.APLSound && global.APLSound.rescue(v)) return;
        noSound(global.APLSound ? "DTS / Dolby TrueHD" : "Dolby / DTS", "no sound decoded in 6 s of picture, " + (t ? t.length : 0) + " audio tracks the computer reads");
    }
    /* (2.0) The sound on or off without stopping the picture: the multiview gives the sound to another tile at once
       (a <video> on LG and computers, Android's player). Samsung's AVPlay has no such switch: false there. */
    var muted = false;
    function canMute() { return !useAv || (TV.ANDROID && !!(global.APLAndroid && global.APLAndroid.volume)); }
    function setMuted(on) {
        muted = !!on;
        if (!canMute()) return false;
        if (!useAv) { if (video) video.muted = muted; }
        else { try { global.APLAndroid.volume(muted ? 0 : 1); } catch (e) { return false; } }
        return true;
    }
    // (2.5) its level, 0 to 1, for the radio's commentary over it (js/radio.js); an iPhone keeps its own
    function setLevel(v) {
        try { if (!useAv) { if (video) video.volume = v; } else if (canMute()) { if (!muted) global.APLAndroid.volume(v); } } catch (e) {}
    }
    /* (2.4.9, #175) A channel or a title whose picture is squeezed or stretched (its stream says a wrong shape): 4:3, 16:9 or
       2.35:1, chosen in the player and kept for that one only (a series: all its episodes). The picture is drawn stretched
       to a window of that shape, the largest one that fits: every player can do that, Samsung's too */
    var RATIOS = { "4:3": 4 / 3, "16:9": 16 / 9, "2.35:1": 2.35 }, shape = "", shapeKey = "";
    function shapes() { return TV.load("shapes", {}) || {}; }
    function shapeFor(url, opts) { opts._shapeOf = opts._shapeOf || opts.shapeKey || url; shapeKey = fp(opts._shapeOf); shape = shapes()[shapeKey] || ""; if (!RATIOS[shape]) shape = ""; }
    function setShape(s) {
        var m = shapes(), k = Object.keys(m);
        shape = RATIOS[s] ? s : "";
        if (!shapeKey) return;
        if (k.length > 300) delete m[k[0]];
        if (shape) m[shapeKey] = shape; else delete m[shapeKey];
        TV.save("shapes", m);
        if (cur) { place(rect); applyPicture(); }
    }
    function shaped(at) {
        var r = RATIOS[shape], w = at[2], h = at[3];
        if (!r || !(w > 0 && h > 0)) return at;
        if (w / h > r) w = Math.round(h * r / 2) * 2; else h = Math.round(w / r / 2) * 2;
        return [at[0] + Math.round((at[2] - w) / 2), at[1] + Math.round((at[3] - h) / 2), w, h];
    }
    function place(r) {
        rect = held || r || FULL;
        if (useAv) {
            // (2.3) the screen's own picture in a window (Live TV, the Guide, the corner) inside the margins (js/margins.js)
            var at = shaped(TV.margins ? TV.margins.rect(rect, FULL) : rect);
            // Apply the display method first. Older Samsung AVPlay can reset the output rectangle when it changes.
            if (TV.TIZEN) applyPicture();
            try { av.setDisplayRect(at[0], at[1], at[2], at[3]); } catch (e) { TV.log("setDisplayRect: " + e.message); }
        } else if (video) {
            var on = shaped(rect);
            video.style.left = on[0] + "px"; video.style.top = on[1] + "px";
            video.style.width = on[2] + "px"; video.style.height = on[3] + "px";
        }
    }

    /* Picture Size (Settings > Playback, or the player's third button) */
    var METHODS = { fit: "PLAYER_DISPLAY_MODE_LETTER_BOX", fill: "PLAYER_DISPLAY_MODE_FULL_SCREEN", auto: "PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO", zoom: "PLAYER_DISPLAY_MODE_ZOOM" };
    /* (2.1.2) Zoom: the picture fills the whole screen of a phone, its edges cut off, as YouTube's pinch (Fill the Screen
       stretches it). The phone apps' players from 2.1.2 do it (APLAndroid.canZoom: iOS past the 16:9 stage of a video
       held sideways, Android's ExoPlayer); a page's own <video> with object-fit: cover. Elsewhere: Fit */
    function canZoom() {
        if (!useAv) return !!TV.PHONE;
        try { return !!(global.APLAndroid && typeof APLAndroid.canZoom === "function" && APLAndroid.canZoom()); } catch (e) { return false; }
    }
    /* (2.4, mail from a Samsung owner: ghosting and double images on movement, the same stream smooth in other apps)
       Samsung: a 16:9 picture in a 16:9 window (full screen above all) shown in FULL_SCREEN, as other apps open it:
       the same size as LETTER_BOX there, without Samsung's letterbox path. Other shapes keep Fit (LETTER_BOX). */
    var wide169 = false;
    function is169(w, h) { return w > 0 && h > 0 && Math.abs(w / h - 16 / 9) < 0.03; }
    function displayMethod(mode) {
        var at = TV.margins && rect ? TV.margins.rect(rect, FULL) : rect || FULL;
        if (TV.TIZEN && TV.TIZEN_MAJOR < 6 && (at[2] < FULL[2] || at[3] < FULL[3])) return METHODS.fit;
        if (shape) return METHODS.fill;
        return mode === "fit" && TV.TIZEN && wide169 && is169(at[2], at[3]) ? METHODS.fill : METHODS[mode];
    }
    // Samsung: how the picture is shown, said once in the log at its first picture (a report then says it)
    function samsungPicture(si) {
        if (!TV.TIZEN || !cur) return;
        wide169 = !!(si && is169(si.w, si.h));
        place(rect);
        var mode = METHODS[TV.pref("pictureMode")] ? TV.pref("pictureMode") : "fit", at = TV.margins && rect ? TV.margins.rect(rect, FULL) : rect || FULL;
        var full = at[0] <= 0 && at[1] <= 0 && at[2] >= FULL[2] && at[3] >= FULL[3];
        TV.log("Samsung picture: " + displayMethod(mode).replace("PLAYER_DISPLAY_MODE_", "") + " (Picture Size " + (shape || mode) + ")" + ", " + (full ? "full screen" : "window " + at.join(",")) +
               ", 4K mode " + (cur.opts && cur.opts.uhd && canUhd() ? "on" : "off") + (cur.opts && cur.opts._best ? ", best picture through the helper" : "") +
               (TV.pref("screenMargin") ? ", margins " + TV.pref("screenMargin") + " %" : "") + (document.body.classList.contains("is-fullscreen") ? ", the player full screen" : ", in a page"));
    }
    function applyPicture() {
        var mode = METHODS[TV.pref("pictureMode")] ? TV.pref("pictureMode") : "fit";
        // (2.1.2) the zoom fills a screen held sideways, as YouTube's: upright, a 16:9 picture cut to a tall screen would
        // keep a third of it, so it is shown whole there and zooms again once turned (TV.turned below)
        if (mode === "zoom" && (!canZoom() || TV.PORTRAIT)) mode = "fit";
        if (useAv) {
            try { av.setDisplayMethod(displayMethod(mode)); } catch (e) {
                TV.log("picture " + mode + ": " + e.message);
                try { av.setDisplayMethod(METHODS.fit); } catch (e2) {}
            }
        } else if (video) video.style.objectFit = shape || mode === "fill" ? "fill" : mode === "zoom" ? "cover" : "contain";
    }
    function setPicture(mode) { TV.setPref("pictureMode", mode); if (cur) applyPicture(); }
    if (TV.turned) TV.turned(function () { if (cur && TV.pref("pictureMode") === "zoom") applyPicture(); });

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
    function refusedConn(why) {
        var w = String(why || "");
        /* (2.1.2) an iPhone names every network error CONNECTION_FAILED (ios Player.swift why): a channel or a film that
           is not there (HTTP 404, no such file) is not a refusal, and is not tried again for a minute */
        if (/CoreMediaErrorDomain -12938|NSURLErrorDomain -1100\b|HTTP 404/.test(w)) return false;
        /* (2.4, Reddit) Android says the server's answer now (android Player.java): a film refused with 403, 429, 458, 503
           or 509 (an account for one screen still counting the last video) is waited out like a refused connection,
           as a live channel always was; before, it said "cannot be played" at once */
        return /CONNECTION_FAILED|InvalidAccess|CONNECTION|HTTP (403|429|458|503|509)\b/i.test(w);
    }
    /* #27 again: an episode left before its end (Next pressed), and the provider counted it some five minutes more. The
       next episode was refused, then every channel of that provider, until then; APL TV gave up after a minute. Right
       after a video of the same server was left, a refusal is tried again for about five minutes, and said.
       (2.1.2) Only for a film or an episode, about two minutes, and not said while it tries: a live channel that did not
       start right after another one said "your provider still counts the video you just left" and tried for five
       minutes, when another channel played at once (an iPhone: its every network error looks like a refusal) */
    var LEFT_DELAYS = [3000, 7000, 15000, 25000, 30000, 40000];
    /* (3.8.1) A channel that doesn't start right after another one of the same server, on an account for one screen (opts.one,
       js/live.js) or refused outright: the provider still counts the one just left, for some seconds */
    var COUNTED_DELAYS = [2000, 4000, 6000, 10000, 15000];
    var left = null;                                           // { host, at }: the last video that played, when it was closed
    function hostOf(u) { var m = /^https?:\/\/([^\/?#]+)/i.exec(String(u || "")); return m ? m[1].toLowerCase() : ""; }
    function noteLeft() { var lu = cur && (cur.opts && cur.opts._mk ? cur.opts._mk.url : cur.url); if (cur && started && !cur.failed && hostOf(lu)) left = { host: hostOf(lu), at: Date.now(), live: !!(cur.opts && cur.opts.live) }; }
    function justLeft(u) { return !!left && Date.now() - left.at < 6 * 60000 && left.host === hostOf(u); }
    var retrying = null;          // the stream a retry is already planned for: its other errors of the moment count once
    /* A stream given up: Samsung's player is closed at once, never left open behind the message. A player left in
       error could keep the TV's decoder, and every app failed to play until the TV was restarted (#27). */
    function fail(why) {
        if (cur && cur.failed) return;                         // one message for one stream given up
        if (askAgain(why)) return;
        if (cur) cur.failed = true;
        clearTimeout(watchdog); clearTimeout(retryTimer);
        closeAv();
        emit("onError", why);
    }
    /* (2.4.4) A video the server refuses to the screen's player: asked for under the names of players panels let in, as its
       lists already are (core.js askAgain). An iPhone (report PYK2U8): the lists and the guide came, every movie answered
       HTTP 401, and four versions were tried for nothing. The name that works is kept for that server, and the video opens
       again with it. None: said as it is ("REFUSED"), the other versions of the same server not tried one by one. Once
       per video, and not again for a server that refused them all in the last 10 minutes. */
    var bufPct = -1, stuckTimer = null;           // what Samsung's player said it had received (open)
    /* (2.4.5, #148) A movie in MKV that Samsung's player never starts though it has received it: the helper on the TV gives
       it the same pictures and sound in another box (HLS, service.js mkReady; nothing encoded again, one connection to
       the provider). The one that works is remembered for that file; when that one doesn't start either, the file is
       noted (js/mkv.js neverStarts) and the next version opens. true: being tried. */
    /* (2.4.7, #148) its box: MPEG-TS (as this TV's live channels), a 4K HEVC picture described as an ordinary one ("ts":
       Green Book is 3836x1916 cut out of 3840x1920, "High tier"; another 4K film plays on the same TV), then the same
       without the notes between the pictures ("bare", 2.4.9: HDR10+, Dolby Vision; the colours stay HDR10. It replaces
       "ts0", the film's own description, which changed nothing). The one that played is kept (a 1: 2.4.5's, in MP4).
       (2.5) "bare" first, it has all that "ts" has; and for a file known not to start as it is, at once: played directly
       first, it took the one connection of the provider, which then left the helper without an answer (report SCIJYY) */
    var BOXES = ["bare", "ts"];
    function knownBox(url) { var b = (TV.load("mkBox", {}) || {})[fp(url)]; return b === 1 ? "mp4" : b || ""; }
    function rememberBox(url, box) { var m = TV.load("mkBox", {}) || {}, k = Object.keys(m); if (m[fp(url)] === box) return; if (k.length > 200) delete m[k[0]]; m[fp(url)] = box; TV.save("mkBox", m); }
    function forgetBox(url) { var m = TV.load("mkBox", {}) || {}; if (m[fp(url)]) { delete m[fp(url)]; TV.save("mkBox", m); } }
    function viaHelper(url, opts) {
        if (!useAv || !TV.TIZEN || opts.live || opts._mkTried || !TV.helper || !TV.helper.mkOpen || !TV.mkv || !TV.mkv.canBox(url) || /^http:\/\/127\.0\.0\.1/.test(url)) return false;
        opts._mkTried = true;
        opts._box = opts._box || knownBox(url) || BOXES[0];
        opts._stuck = opts._stuck || (bufPct >= 90 && !!cur && cur.url === url);            // received, and not started: the file itself (boxFailed)
        clearTimeout(watchdog); clearInterval(stuckTimer);
        closeAv();
        var mine = ++token, keep = lastTime;
        cur = { url: url, opts: opts, token: mine };
        buffering = true; emit("onBuffering", true);
        TV.log("the same file through the helper (its MKV given as HLS, " + opts._box + ")");
        TV.helper.mkOpen(url, TV.vidUaFor(url), opts._box).then(function (o) {
            if (!cur || cur.token !== mine) return;
            if (!o.hls) throw new Error((o.kind || "") + " " + (o.error || o.what || ""));
            opts._mk = { url: url, hls: o.hls, subs: o.subs || [], box: opts._box };
            boxOn = -1; boxText = "";
            open(o.hls, opts, true);
            lastTime = keep;
        }).catch(function (e) {
            if (!cur || cur.token !== mine) return;
            TV.log("through the helper: " + (e && e.message));
            // no answer in time: the provider still counts the connection that was just closed; once more, a little later
            if (!opts._mkWaited && /timeout|out of time/i.test(String(e && e.message))) {
                opts._mkWaited = true;
                TV.log("the same file through the helper again in 5 s");
                setTimeout(function () { if (cur && cur.token === mine) { opts._mkTried = false; viaHelper(url, opts); } }, 5000);
                return;
            }
            // the helper can't: as before, once without the 4K mode, else the next version
            if (opts.uhd && !opts._was4k) { opts.uhd = false; opts._was4k = true; opts._try2k = true; TV.log("same file again without the 4K mode"); open(url, opts, true); }
            else fail("timeout");
        });
        return true;
    }
    function boxClose(mk) { boxOn = -1; boxText = ""; boxCues = null; if (mk && TV.helper && TV.helper.mkClose) TV.helper.mkClose(mk.hls); }
    function boxFailed(opts) {
        var mk = opts._mk, url = mk.url, stuck = opts._stuck;
        opts._mk = null;
        // (2.4.7, #148) what the player asked for: the log says where it stops
        if (TV.helper.mkAsked) TV.helper.mkAsked(mk.hls).then(function (a) { TV.log("the player asked the helper: " + (a.asked || []).join(" ") + " · " + a.got + " pieces given, " + Math.round((a.bytes || 0) / 1048576 * 10) / 10 + " MB"); if (a.sps) TV.log("the film says of its picture: " + a.sps); if (a.parts) TV.log("its first pictures (" + mk.box + "): " + a.parts); if (a.enc) TV.log("made with: " + a.enc); }, function () {}).then(function () { boxClose(mk); });
        else boxClose(mk);
        // it played that way a moment ago (the helper was closed while APL TV was away): made again, once
        if (mk.ok && !opts._mkAgain) { opts._mkAgain = true; opts._mkTried = false; if (viaHelper(url, opts)) return; }
        // the next box, when the player received this one and still did nothing with it
        var nextBox = BOXES[BOXES.indexOf(mk.box) + 1];
        if (!mk.ok && stuck && nextBox) { opts._box = nextBox; opts._mkTried = false; if (viaHelper(url, opts)) return; }
        TV.log("not through the helper either");
        // the provider, or the helper: nothing to say about the file
        if (mk.ok || !stuck) { forgetBox(url); fail("timeout"); return; }
        TV.mkv.neverStarts(url);
        fail("NOT_SUPPORTED_HERE start " + ((TV.mkv.cantOf(url) || {}).codec || "MKV"));
    }
    /* that movie's subtitles written as text (SRT, ASS): read by the helper as the film goes, asked a minute at a time */
    var BOX_SUB = 500, boxOn = -1, boxCues = null, boxText = "", boxHidden = false, boxDelay = 0;
    function boxSub(ms) {
        var c = cur, mk = c && c.opts._mk, t = (ms - boxDelay) / 1000;
        if (!mk || boxOn < 0) return;
        if (!boxCues || boxCues.track !== boxOn || t < boxCues.from || t > boxCues.ask) {
            var from = Math.max(0, t - 5), track = boxOn, ask = { track: track, from: from, ask: t + 4, list: boxCues && boxCues.track === track ? boxCues.list : [] };
            boxCues = ask;
            TV.helper.mkCues(mk.hls, track, from, t + 60).then(function (o) { if (boxCues === ask && o && o.cues) ask.list = o.cues; }, function () {});
        }
        var now = boxCues.list.filter(function (q) { return q[0] <= t && t < q[1]; }), text = boxHidden ? "" : now.map(function (q) { return q[2]; }).join("\n");
        if (text !== boxText) { boxText = text; emit("onSubtitle", { text: text, dur: text ? Math.max(200, (now[now.length - 1][1] - t) * 1000) : 0 }); }
    }
    var refusedAll = {};
    function tryNames(why, url, opts, my) {
        var h = hostOf(url), R = TV.helper && TV.helper.who;
        if (!R || !useAv || started || opts._named || !h || /^(127\.0\.0\.1|localhost)(:|$)/.test(h) || /^stalker:/.test(opts._via || "")) return false;
        // (Android's player says a refusal without its number: the helper's own request reads it)
        if (!/HTTP (401|403|406|451)\b|IO_BAD_HTTP_STATUS|NSURLErrorDomain -(1005|1011|1013)\b/.test(why)) return false;
        // a movie or an episode of this server has just played: the name is right, the provider still counts that one (#27)
        var held = !opts.live && justLeft(url);
        if (held && !left.live) return false;
        opts._named = true;
        // (3.2, #218) a replay's other address, or another version's: the names were tried on the first one
        if (opts.replay) { if (opts.replay.named) return false; opts.replay.named = true; }
        if (refusedAll[h] && Date.now() - refusedAll[h].at < 600000) { if (!opts.live) { fail("REFUSED " + refusedAll[h].status); return true; } return false; }
        var known = TV.vidUaFor(url), names = [known, ""].concat(TV.playerNames()).filter(function (n, i, l) { return l.indexOf(n) === i; });
        TV.log("refused (" + why.slice(0, 60) + "): asked for under other players' names");
        retrying = cur;
        clearTimeout(watchdog);
        emit("onBuffering", true);
        TV.helper.who(url, names).then(function (r) {
            if (!cur || cur.token !== my) return;
            retrying = null;
            TV.log("names tried: " + (r.tried || []).map(function (x) { return (x[0] || "APL TV").split("/")[0] + " " + x[1]; }).join(", "));
            if (r.ua !== null && r.ua !== undefined) { TV.keepVidUa(url, r.ua); open(url, opts, true); return; }
            if (!held && /^(401|403|406|451)$/.test(String(r.status))) { if (!opts.replay) refusedAll[h] = { at: Date.now(), status: r.status }; if (!opts.live) { fail("REFUSED " + r.status); return; } }
            next();
        }, function (e) { if (!cur || cur.token !== my) return; retrying = null; TV.log("other names: " + (e && e.message)); next(); });
        // as before: another version, a wait, or the error
        function next() { if (opts.live || refusedConn(why) || opts._orig || opts.quickFail) reconnect(why); else fail(why); }
        return true;
    }
    function reconnect(why) {
        if (!cur) return;
        var c = cur;
        // Samsung's player says one failure two or three times (an error, then the prepare failing): one try (#27: the five
        // tries were used up in 8 s)
        if (retrying === c || c.failed) return;
        if (!started && c.opts._fpsDirect) {
            TV.log("FPS relay failed: returning to direct playback");
            stopFpsRelay();
            return;
        }               // and once given up, the rest of its errors are not said again
        if (askAgain(why)) return;
        /* The best picture through the helper (#54) that never showed a picture here: back to the stream as it is, at once,
           not five more tries of the same copy under a spinner (Reddit: a Samsung "waiting for the picture" on HLS) */
        if (c.opts && c.opts._orig && c.url !== c.opts._orig && !started) {
            var orig = c.opts._orig;
            c.opts._orig = null; c.opts._best = false;      // (2.4.2) its log said "best picture through the helper" still
            delete bestOf[orig]; bestTried[orig] = 1;
            rememberBest(orig, c.opts, false);                // (2.4.2) not straight there next time
            TV.log("the best picture through the helper did not play (" + why + "): back to the stream as it is");
            open(orig, c.opts, true);
            return;
        }
        // (2.4.2, #153) the 48 kHz sound through the helper that never showed a picture here: the stream as it is, at once
        if (c.opts && c.opts._mpa && c.url !== c.opts._mpa && !started) {
            var o44 = c.opts._mpa;
            c.opts._mpa = null; mpaNo[o44] = 1; mpaRemember(o44, false);
            TV.log("the 48 kHz sound through the helper did not play (" + why + "): back to the stream as it is");
            open(o44, c.opts, true);
            return;
        }
        // another address is waiting for this video (a replay's other format): given up at once, the other one is tried
        if (c.opts && c.opts.quickFail) { TV.log("not playing (" + why + "): its other address next"); fail(why); return; }
        // (3.1) a file of this device (js/folders.js): no provider counts it, and the device is asked first whether it is still there
        var own = /^media:[^:]+:fd:/.test(c.opts && c.opts._via || ""), held = !own && refusedConn(why) && !(c.opts && c.opts.live) && justLeft(c.url), list;
        c.counted = !own && !!(c.opts && c.opts.live) && !c.opts.waited && !started && (refusedConn(why) || !!c.opts.one) && !!left && left.host === hostOf(c.url) && Date.now() - left.at < 60000;
        list = held ? LEFT_DELAYS : c.counted ? COUNTED_DELAYS : !own && refusedConn(why) ? BUSY_DELAYS : DELAYS;
        if (attempts >= list.length) { TV.log("giving up after " + attempts + " reconnections (" + why + ")"); fail(held ? "held " + why : why); return; }
        if (held && !c.heldSaid) {
            c.heldSaid = true;
            TV.log("refused right after a video of this server was left: the provider may still count it, trying for about 2 minutes");
        }
        var wait = list[attempts++];
        retrying = c;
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
            if (/^stalker:/.test(o._via || "")) { TV.log("asking the portal for a new link"); play(o._via, o); return; }
            if (own) { play(o._via, o); return; }
            if (o._mk) { var mkUrl = o._mk.url; o._mkTried = false; if (viaHelper(mkUrl, o)) return; }      // (2.4.5) its reader made again, where it was
            // (2.4, #134) a link that sends the player on (RAI's relinker): asked again, the stream's token runs out
            if (o._hop) { rehop(c); return; }
            open(c.url, o, true);
        }, wait);
    }
    function watchStall() {
        clearInterval(stallTimer);
        stallTimer = setInterval(function () {
            // hidden (another app, standby): the player is paused, no picture is expected (it reopened the channel in the background)
            if (!cur || !started || TV.pageHidden()) return;
            if (TV.MSE_PLAYER) deskSound();
            /* The spinner itself: on, without the picture moving, for 15 s (a movie 30 s), the stream is opened again,
               whatever the TV says. An LG UR7500 kept a channel "buffering" for good on a black screen while its
               player said the video was paused or seeking, which the check below leaves alone (#30). Never after
               a pause of yours. */
            var now = Date.now();
            bufAt = buffering ? bufAt || now : 0;
            if (bufAt && !userPaused && now - Math.max(bufAt, tickAt) > (cur.opts.live ? 15000 : 30000)) {
                reconnect("spinner for " + Math.round((now - bufAt) / 1000) + " s");
                bufAt = 0;
                return;
            }
            if (useAv) { var st = "NONE"; try { st = av.getState(); } catch (e) {} if (st !== "PLAYING") return; }
            else if (!video || video.paused || video.ended || video.seeking) return;
            var limit = cur.opts.live ? 10000 : 20000;
            if (Date.now() - tickAt > limit) {
                /* (2.0) A movie at its very end whose player never said it ended (a Samsung M8, after Resume): it ended.
                   Opened again, it started over from the beginning, again and again */
                var dur = cur.opts.live ? 0 : duration();
                if (dur > 0 && position() >= dur - 3) {
                    TV.log("no picture at the end (" + Math.round(position()) + " of " + Math.round(dur) + " s): ended");
                    clearInterval(stallTimer);
                    emit("onEnded");
                    return;
                }
                reconnect("no picture for " + Math.round((Date.now() - tickAt) / 1000) + " s");
            }
            if (goodSince && Date.now() - goodSince > 60000) attempts = 0;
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
    /* hard: (2.4, crash reports #125 #150 #198) APL TV closed by itself (a native crash) during a 4K picture here: 4K is
       not played at all on this screen any more (Player.java noUhd), a channel or a movie only in 4K says so, until
       it is turned back on (Settings > Playback). A frozen picture (js/live.js) only puts HD first. */
    TV.noUhd = function (hard) { TV.save("no4k", 1); uhdPanel = false; if (hard) { TV.save("uhdOff", 1); uhdJava(); } };
    TV.uhdOn = function () { TV.save("uhdOff", 2); TV.save("no4k", 0); uhdPanel = null; uhdJava(); };
    function uhdJava() { if (TV.ANDROID) { try { global.APLAndroid.uhdOff(TV.load("uhdOff", 0) === 1); } catch (e) {} } }
    if (TV.ANDROID && TV.load("uhdOff", 0) === 1) uhdJava();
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
    function streamInfo() {
        try {
            var info = av.getCurrentStreamInfo() || [];
            for (var i = 0; i < info.length; i++) if (info[i].type === "VIDEO") {
                var x = trackInfo(info[i].extra_info);
                return { w: infoNumber(x, ["Width", "VideoWidth", "Video_Width"]), h: infoNumber(x, ["Height", "VideoHeight", "Video_Height"]),
                         fps: infoNumber(x, ["FrameRate", "Frame_Rate", "fps"]), codec: infoValue(x, ["fourCC", "codec", "VideoCodec"]),
                         bitrate: infoNumber(x, ["Bit_rate", "Bitrate", "VideoBitrate"]) };
            }
        } catch (e) {}
        return null;
    }

    /* Streams found to be 4K once are opened in 4K mode next time (a short fingerprint, never the address) */
    function fp(url) { var h = 0, s = String(url); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); }
    function knownUhd(url) { return !!(TV.load("uhd", {}) || {})[fp(url)]; }
    /* (3.8.1) a kept part of a channel (its time is in the address, new at each press) is not remembered: 400 presses pushed the channels out */
    function rememberUhd(url) { if (/^http:\/\/127\.0\.0\.1:\d+\/ts\//.test(url)) return; var m = TV.load("uhd", {}) || {}, k = Object.keys(m); if (k.length > 400) delete m[k[0]]; m[fp(url)] = 1; TV.save("uhd", m); }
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
    /* (2.0) A live stream its provider refuses for good (an account that ended: 401; a channel taken off: 404, 410):
       LG's player says nothing and waits under its spinner, 25 s a try and five tries (2.5 min on a G5, a TF1 of an
       ended account). Its HLS playlist (a few lines) is asked for once, headers only, and a refusal is said at once.
       Not 403 or 429: a provider says those to a second connection of a one-screen account (#27), a later try passes. */
    function refusedFor(url, cb, any) {
        // (any: a movie's own file, asked for its headers only and cut off at once)
        if (!(any ? /^https?:\/\//i : /^https?:\/\/[^?#]+\.m3u8([?#]|$)/i).test(String(url))) { cb(0); return; }
        var x = new XMLHttpRequest(), done = false, t = null;
        function end(s) { if (done) return; done = true; clearTimeout(t); try { x.abort(); } catch (e) {} cb(s === 401 || s === 404 || s === 410 ? s : 0); }
        t = setTimeout(function () { end(0); }, 4000);
        try { x.open("GET", url); x.onreadystatechange = function () { if (x.readyState >= 2) end(x.status); }; x.onerror = function () { end(0); }; x.send(); } catch (e) { end(0); }
    }
    /* (2.0) Playback speed (the player's menu): Android's player and LG's <video>; Samsung's AVPlay only has fast
       forward without sound. Back to normal for each new video. */
    var speed = 1;
    // (2.0.1) not with Tunneled Playback on Android (Player.java): the TV's chip keeps the normal speed
    function canSpeed() { return !useAv || (TV.ANDROID && !TV.pref("tunnel")); }
    function setSpeed(r) {
        speed = r;
        try {
            if (useAv) { if (TV.ANDROID) av.setStreamingProperty("SPEED", String(r)); }
            else if (video) video.playbackRate = r;
        } catch (e) { TV.log("speed: " + e.message); }
    }
    /* (2.0) The picture on screen now, small, for a channel's card: Android's player copies it (PixelCopy, Android 7
       and later); LG's and the PC's <video> are drawn on a canvas when the stream lets it be read. Samsung's AVPlay
       shows its video on a layer of its own that no app can read: nothing. A black picture is not kept. */
    var snapCbs = {}, snapId = 0;
    /* (2.5) Not on a Realtek chip (TCL Smart TV and Smart TV Pro, KTC...): copying its video's picture closes the app.
       Ten of the 11 native crashes of these TVs since 2.1 (#125 #150 #198 #316) come right after a channel's picture is
       taken, 12 s after it starts (js/live.js), in 4K or not: one TV's video stopped at that very second (#198), and
       Android's trace is in Realtek's own unpacking of a video's picture, in the thread that makes that copy (#316:
       libEGL_realtek, decomp4::stream_unpack, RenderThread). 4K was thought to be the cause and turned off there. Nor where the app
       crashed that way with another chip (js/crash.js, "noShots"), nor with an app too old to name its decoder. */
    var decoder = "";
    function realtek(name) { return /realtek|\brtk\b/i.test(name); }
    function canCopy() { return !!decoder && !realtek(decoder) && !TV.load("noShots", 0); }
    function onDecoder(name) {
        decoder = String(name || "");
        // 4K turned off by those crashes: played again, once (a crash in 4K would turn it off again)
        if (realtek(decoder) && !TV.load("uhdBack", 0)) {
            TV.save("uhdBack", 1);
            if (TV.load("uhdOff", 0) === 1) { TV.uhdOn(); TV.log("4K on again: APL TV closed here because of the channels' pictures, no longer taken on this chip"); }
        }
    }
    function dark(c) {
        var d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, s = 0, n = 0;
        for (var i = 0; i < d.length; i += 4 * 7) { s += d[i] + d[i + 1] + d[i + 2]; n++; }
        return !n || s / n / 3 < 12;
    }
    function snapshot(cb) {
        var A = global.APLAndroid;
        if (useAv) {
            if (!TV.ANDROID || !A || typeof A.snapshot !== "function" || !canCopy()) { cb(null); return; }
            var id = ++snapId;
            snapCbs[id] = cb;
            setTimeout(function () { if (snapCbs[id]) { delete snapCbs[id]; cb(null); } }, 4000);
            try { A.snapshot(id); } catch (e) { delete snapCbs[id]; cb(null); }
            return;
        }
        try {
            if (!video || !video.videoWidth) { cb(null); return; }
            var c = document.createElement("canvas");
            c.width = 384; c.height = Math.round(384 * video.videoHeight / video.videoWidth) || 216;
            c.getContext("2d").drawImage(video, 0, 0, c.width, c.height);
            cb(dark(c) ? null : c.toDataURL("image/jpeg", 0.72));
        } catch (e) { cb(null); }        // a stream from another site without CORS: the canvas can't be read
    }
    function gotSnap(a) {
        var cb = a && snapCbs[a.id];
        if (!cb) return;
        delete snapCbs[a.id];
        if (!a.img) { cb(null); return; }
        var im = new Image();
        im.onload = function () { try { var c = document.createElement("canvas"); c.width = 48; c.height = 27; c.getContext("2d").drawImage(im, 0, 0, 48, 27); cb(dark(c) ? null : a.img); } catch (e) { cb(a.img); } };
        im.onerror = function () { cb(null); };
        im.src = a.img;
    }
    /* (3.0) How long a start took, in the log: the link asked, then the player */
    function startLog() {
        var o = cur && cur.opts, now = Date.now();
        if (!o || !o._t0) return;
        TV.log("start: picture after " + (now - o._t0) + " ms" + (o._t1 ? " (its link " + (o._t1 - o._t0) + (o._early ? ", ready before OK" : "") + ", the player " + (now - o._t1) + ")" : ""));
        if (o._again) { o._again = false; TV.instant.spoil(o._via); }          // the new one plays: that server's links do not wait
        o._t0 = o._t1 = 0; o._early = false;
    }
    /* (3.0) js/instant.js: a link asked before OK and refused before any picture (a portal's can be good for seconds, or
       once): a new one at once, without the wait of a reconnection. Not for a video that never answered: it is not the link */
    function askAgain(why) {
        var c = cur, o = c && c.opts;
        // (3.1, #205) a Jellyfin .strm whose address only the server can reach: the server's own stream (js/media.js), once
        if (o && o._via && !started && TV.media && TV.media.strmFailed && TV.media.strmFailed(o._via)) { o._early = false; anew(o); return true; }
        if (!o || !o._early || !o._via || started || /^(NOT_SUPPORTED|UHD_BLOCKED)/.test(String(why)) || Date.now() - o._t1 > 15000) return false;
        o._early = false; o._again = true;
        TV.log("the link asked before OK was refused (" + why + "): a new one");
        anew(o);
        return true;
    }
    function anew(o) {
        closeAv();
        clearTimeout(watchdog); clearTimeout(retryTimer);
        // (a new number: Samsung's player says one failure two or three times; a tick later: it has finished telling it)
        var c = cur = { url: cur.url, opts: o, token: ++token };
        setTimeout(function () { if (cur === c) play(o._via, o); }, 0);
    }
    function play(url, opts) {
        opts = opts || {};
        if (/^(stalker|media|stremio|free):/.test(url) || !(opts._via || opts._hop)) { opts._t0 = Date.now(); opts._t1 = 0; }
        if (TV.audiofx && !opts.live) TV.audiofx.channel(null);          // (2.5) only a channel has its own volume
        // (2.0) a video in the corner (picture in picture, js/osd.js): another picture closes it first, its own stays there
        if (TV.osd && TV.osd.pipYield) TV.osd.pipYield(opts);
        if (speed !== 1) setSpeed(1);
        loggedTracks = false;
        if (!cur || cur.url !== url) noteLeft();
        // A Stalker portal's channel or movie, a media server's (Jellyfin, Emby, Plex), a Stremio title or a public
        // domain movie: its real link is asked first (a portal's lasts a short time only; a server's carries its key;
        // Stremio's addons are asked for their streams, chosen in a list)
        var via = /^stalker:/.test(url) ? TV.stalker : /^media:/.test(url) ? TV.media : /^stremio:/.test(url) ? TV.stremio : /^free:/.test(url) ? TV.freeFilms : null;
        shapeFor(url, opts);                                       // (2.4.9, #175)
        if (via) {
            var my = ++token;
            clearTimeout(watchdog); clearTimeout(retryTimer);
            if (!opts._via) lastTime = 0;                      // (3.1) its link may never come (a drive away): not where the last video was
            opts._via = url;                                   // a portal's link is asked again after a while in the background (unshelve)
            cur = { url: url, opts: opts, token: my };
            buffering = true; emit("onBuffering", true);
            (TV.instant ? TV.instant.resolve(via, url, opts) : via.resolve(url)).then(function (real) { if (cur && cur.token === my) play(real, opts); },
                function (e) { if (cur && cur.token === my) { TV.log("link: " + e.message); emit("onError", e.cancel ? "cancelled" : e.message); } });
            return;
        }
        // (2.4, #134) a link whose address names a page, not a video: where it leads first (hop below)
        if (AV0 && (TV.TIZEN || TV.ANDROID) && !opts._hop && looksHop(url)) {
            var hm = ++token;
            clearTimeout(watchdog); clearTimeout(retryTimer);
            closeAv();
            cur = { url: url, opts: opts, token: hm };
            buffering = true; emit("onBuffering", true);
            opts._hop = url;
            ((TV.instant && TV.instant.take(url)) || hop(url)).then(function (r) { if (cur && cur.token === hm) { opts._adaptive = r.hls; play(r.to || url, opts); } });
            return;
        }
        // (2.4.2) the address itself now: what was noted about another one's helper copy (a portal's link asked again, a
        // relinker's new address) no longer holds (its log said "best picture through the helper", bestPicture never ran)
        opts._best = false; opts._orig = null;
        opts._mpa = null;                                      // (2.4.2, #153)
        if (cur && cur.opts && cur.opts._mk) boxClose(cur.opts._mk);      // the film before: its connection to the provider let go
        opts._mk = null; opts._box = ""; opts._stuck = false; opts._mkTried = opts._mkAgain = false;           // (2.4.5, #148)
        attempts = 0;
        opts._ways = null;                                     // (a computer: the ways a link was tried, deskRescue)
        if (!opts.uhd && knownUhd(url)) opts.uhd = true;
        if (opts.uhd && TV.TIZEN && knownNoUhd(url)) { opts.uhd = false; opts._was4k = true; }
        if (TV.WEBOS && /\.ts(\?|$)/i.test(url) && knownHls(url)) { opts._hls = true; url = toHls(url); }
        /* (2.4.5, #148) a file that only starts through the helper here, or that never started as it is: the helper at once,
           before anything else has opened a connection to the provider (its tracks read first, then the player, then the
           helper: three in a row, and the third had no answer, report SCIJYY) */
        if (!opts.live && useAv && TV.TIZEN && TV.mkv && !TV.mkv.cantOf(url) && (knownBox(url) || TV.mkv.stuckBefore(url))) {
            opts._stuck = TV.mkv.stuckBefore(url);
            if (viaHelper(url, opts)) return;
        }
        // A movie or an episode in .mkv: its tracks' languages and names read from the file first, the player closed
        // meanwhile, so the provider sees one connection at a time (js/mkv.js, #34)
        // (2.0) APL TV's own torrent engine: no connection limit there, so the tracks are read while the video opens
        // (waiting for them held an episode up to 15 s on a slow torrent)
        if (useAv && TV.mkv && /^http:\/\/[^\/]+:876\d\/bt\//.test(url) && TV.mkv.wanted(url, opts)) { TV.mkv.read(url); open(url, opts, false); return; }
        if (useAv && TV.mkv && TV.mkv.wanted(url, opts)) {
            var mine = ++token;
            clearTimeout(watchdog); clearTimeout(retryTimer);
            closeAv();
            cur = { url: url, opts: opts, token: mine };
            buffering = true; emit("onBuffering", true);
            TV.mkv.read(url).then(function () { if (cur && cur.token === mine && !cantHere(url, opts)) open(url, opts, false); });
            return;
        }
        if (cantHere(url, opts)) return;                       // (2.5, #148) its file read before
        // a link already seen keeping its smallest picture (#54): straight to the helper's copy with the best one
        if (useAv && bestOf[url]) { opts._best = true; opts._orig = url; open(bestOf[url], opts, false); return; }
        if (bestFirst(url, opts, false)) return;               // (2.5, #134) or seen so on this screen before
        if (mpaFirst(url, opts)) return;                       // (2.4.2, #153) its 44.1 kHz sound converted here before
        open(url, opts, false);
    }
    /* (2.5, #148) A movie's file this screen can't play, known from the file itself (js/mkv.js cantOf): its sound only in
       DTS or TrueHD (Samsung's player has no decoder for them since 2018: a 4K copy waited 40 s and never started), or
       Dolby Vision with no HDR10 picture under it (green and purple). Another version waiting: given up at once, and said
       (js/osd.js, js/detail.js). None: a sound it can't play is said at once; a picture it shows wrong plays all the same. */
    function cantHere(url, opts) {
        var no = useAv && TV.TIZEN && !opts.live && TV.mkv && TV.mkv.cantOf ? TV.mkv.cantOf(url) : null;
        if (!no) return false;
        if (no.what === "start" && !opts.quickFail) return false;      // (2.4.5) the only version there is: tried all the same
        if (no.what === "picture" && !opts.quickFail) {
            TV.log("this screen can't show this file's picture as it is (" + no.codec + "): played all the same");
            if (!opts._cantSaid) { opts._cantSaid = true; TV.toast(T("This version is in Dolby Vision only: its colors may look wrong on this TV."), true); }
            return false;
        }
        TV.log("this screen can't play this file's " + no.what + " (" + no.codec + ")" + (opts.quickFail ? ": the next version" : ""));
        if (!cur || cur.url !== url || cur.opts !== opts) { closeAv(); cur = { url: url, opts: opts, token: ++token }; }
        fail("NOT_SUPPORTED_HERE " + no.what + " " + no.codec);
        return true;
    }
    /* (2.4, #134) A link whose address names a page, not a video (RAI's ".../relinkerServlet.htm?cont=..." in Italian
       playlists): it only sends the player on to the real stream, most often an HLS playlist. Samsung's player took it
       for a file and stayed at its smallest picture (768x432), Android's could not read it at all
       ("PARSING_CONTAINER_UNSUPPORTED"). Asked first where it leads (the answer's headers only, then cut), the screen's
       player gets that address; a reconnection asks again (the stream's address carries a token that runs out). */
    function looksHop(url) {
        var u = String(url || ""), path = u.split(/[?#]/)[0];
        // (not a .php: some providers' own stream links end so, and asking one first would be a second connection)
        return /^https?:\/\//i.test(u) && !saysKind(u) && (/\.s?html?$/i.test(path) || /relinker/i.test(path));
    }
    function hop(url) {
        return new Promise(function (res) {
            var x = new XMLHttpRequest(), done = false, t = setTimeout(function () { end("", false); }, 8000);
            function end(to, hls) { if (done) return; done = true; clearTimeout(t); try { x.abort(); } catch (e) {} res({ to: to, hls: hls }); }
            try {
                x.open("GET", url, true);
                x.onreadystatechange = function () {
                    if (done || x.readyState < 2) return;
                    var to = String(x.responseURL || ""), ct = String(x.getResponseHeader("Content-Type") || "").toLowerCase(), hls = /mpegurl/.test(ct) || adaptiveKind(to) === "m3u8";
                    if (x.status < 200 || x.status > 299) { TV.log("link sent on: HTTP " + x.status + ", played as it is"); end("", false); return; }
                    TV.log("link sent on to " + (to === url ? "itself" : to.replace(/^(https?:\/\/[^\/]+).*?([^\/?#]*)([?#].*)?$/, "$1/…/$2")) + (ct ? " (" + ct.split(";")[0] + ")" : ""));
                    end(to && to !== url ? to : "", hls);
                };
                x.onerror = function () { end("", false); };
                x.send();
            } catch (e) { end("", false); }
        });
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
    /* (2.0, iPhone) a WebM (1045 of the Public Domain Movies, from Wikimedia Commons): iOS's own player cannot open it,
       the page's <video> can (iOS 17 and later, VP9): that video plays there; the next one goes back to iOS's player */
    function engineFor(url) {
        var want = AV0 && !(TV.IOS && /\.webm([?#]|$)/i.test(url));
        if (want === useAv) return;
        if (useAv) closeAv();
        else if (video) { video._token = 0; textOff(); try { video.pause(); video.removeAttribute("src"); video.load(); } catch (e) {} }
        useAv = want;
        TV.log("player: " + (want ? "the screen's own player" : "the page's video") + " for this one");
    }
    /* (2.4, #139) Samsung, a live MPEG-TS stream whose video came late or in a burst: AVPlay shows the frames it kept fast
       until the picture catches the sound up (more than 1.3 times as fast for 3 s), or jumps back. js/live.js gives such a
       channel a bigger cushion (onHiccup). */
    var pace = null;
    function evenTick(ms, my) {
        var now = Date.now();
        if (!pace || pace.my !== my || ms < lastTime - 1500) {
            if (pace && pace.my === my && ms < lastTime - 1500) emit("onHiccup", "jumped back");
            pace = { my: my, ms: ms, at: now };
            return;
        }
        if (now - pace.at < 3000) return;
        var rate = (ms - pace.ms) / (now - pace.at);
        pace = { my: my, ms: ms, at: now };
        if (rate > 1.3 && !buffering) emit("onHiccup", "played " + rate.toFixed(1) + " times as fast");
    }
    function open(url, opts, again) {
        if (TV.mark) TV.mark("player");
        engineFor(url);
        var my = ++token;
        clearTimeout(watchdog); clearTimeout(retryTimer);
        closeAv();
        shelved = null;
        cur = { url: url, opts: opts, token: my };
        if (opts._t0 && !opts._t1) opts._t1 = Date.now();
        if (!again) lastTime = 0;
        buffering = true; started = false; tickAt = Date.now(); goodSince = 0; bufAt = 0; userPaused = false;
        if (!again) wide169 = false;                       // (2.4) samsungPicture
        setVideoState();
        emit("onBuffering", true);
        // (2.4.2) the helper's copy without its query: it held the stream's whole address, token and all (#134's report)
        TV.log((again ? "reopen " : "play ") + (opts.live ? "live " : "") + (opts.uhd ? "4K " : "") + url.replace(/^(https?:\/\/[^\/]+).*?([^\/]*)$/, "$1/…/$2").replace(/^(http:\/\/127\.0\.0\.1:\d+\/…\/[^?]*)\?.*$/, "$1"));
        watchStall();
        /* (2.4.4, #148) Samsung, a 4K movie: its player can wait with no picture and no error in its 4K mode (Green Book on
           an S95F: 40 s, then the HD version). The same file is opened once more without that mode, as when it is refused
           (#27), and remembered if it plays then; only after that another version. What the player had received by then
           is in the log: a server that sends nothing, or a picture that never starts. */
        var in4k = !!(useAv && TV.TIZEN && !opts.live && opts.uhd && !opts._was4k && !opts._orig && !opts._mk);
        bufPct = -1;
        /* (2.4.5, #148) Samsung, a movie: nearly everything asked for has come (90 % or more), nothing more for 10 s, and the
           player is still not ready: it will not be (Green Book in 4K stayed at 99 %, 25 s in its 4K mode and 25 s without) */
        clearInterval(stuckTimer);
        if (useAv && TV.TIZEN && !opts.live) {
            var pct0 = -1, moved = Date.now();
            stuckTimer = setInterval(function () {
                if (!cur || cur.token !== my || started) { clearInterval(stuckTimer); return; }
                if (bufPct !== pct0) { pct0 = bufPct; moved = Date.now(); }
                if (bufPct >= 90 && Date.now() - moved >= (opts._mk ? 7000 : 10000) && state() === "IDLE" && !TV.pageHidden()) {
                    clearInterval(stuckTimer);
                    TV.log("the player has " + bufPct + " % of what it asked for and doesn't start");
                    if (opts._mk || viaHelper(url, opts)) { clearTimeout(watchdog); if (opts._mk && cur && cur.token === my) boxFailed(opts); }
                }
            }, 1000);
        }
        watchdog = setTimeout(function () {
            if (cur && cur.token === my && !started) {
                TV.log("start timeout" + (useAv && TV.TIZEN ? ", player " + state() + ", " + (bufPct < 0 ? "nothing received" : "buffer at " + bufPct + " %") : ""));
                if (opts._mk) { boxFailed(opts); return; }                 // (2.4.5)
                if (bufPct >= 0 && viaHelper(url, opts)) return;
                if (in4k) {
                    opts.uhd = false; opts._was4k = true; opts._try2k = true;
                    TV.log("same file again without the 4K mode");
                    open(url, opts, true);
                    return;
                }
                if (!opts.live) probeLink(url, opts);
                // (2.0) LG, a live HLS stream: refused for good (above), said now rather than after five more tries
                if (TV.WEBOS && opts.live && !useAv && /\.m3u8([?#]|$)/i.test(url)) {
                    var c = cur;
                    refusedFor(url, function (s) {
                        if (cur !== c || started || c.failed) return;
                        if (s) { TV.log("the provider refuses this stream (HTTP " + s + ")"); fail("HTTP " + s); }
                        else reconnect("start timeout");
                    });
                    return;
                }
                // (2.4.4) this second opening (above): the next version now, not five more tries of this one
                if ((again && !opts._try2k) || opts.live || opts._orig) reconnect("start timeout"); else emit("onError", "timeout");
            }
        }, opts._mk ? 20000 : opts.live || in4k || (opts._try2k && !opts.live) ? 25000 : 40000);                     // a movie or an episode: some providers are slow to start them
        if (!useAv) {
            var v = ensureVideo();
            // (2.5) a file from another address in an element whose sound is already in Web Audio would go silent: a new element
            if (TV.audiofx && TV.MSE_PLAYER && v._fx && TV.audiofx.silentFor(v, url, deskWay(url, opts))) { deskStop(); v = freshVideo(); }
            v._token = my;
            textOff();
            place(opts.rect);
            applyPicture();
            lgListen(my);
            v.muted = muted;
            deskUa(url);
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
            av.open(url);
            // A server that only lets some players in (core.js remembered which): the same name for its streams
            // (2.5, #134) the helper's copy of a master: the name its server wants, for the helper's request and the player's
            var ua = TV.vidUaFor(opts._best && opts._orig ? opts._orig : url);
            if (ua || TV.ANDROID) { try { av.setStreamingProperty("USER_AGENT", ua); } catch (e) { TV.log("user agent: " + e.message); } }
            if (muted && canMute()) setMuted(true);
            av.setListener({
                onbufferingstart: function () {
                    if (!cur || cur.token !== my) return;
                    buffering = true; emit("onBuffering", true);
                    if (started && opts.live && TV.TIZEN) emit("onHiccup", "buffering");          // (2.4, #139)
                },
                onbufferingprogress: function (p) { if (cur && cur.token === my) bufPct = +p || 0; },
                onbufferingcomplete: function () { if (cur && cur.token === my) { buffering = false; emit("onBuffering", false); } },
                oncurrentplaytime: function (ms) {
                    if (!cur || cur.token !== my) return;
                    if (TV.DEV && Math.floor(ms / 5000) !== Math.floor(lastTime / 5000)) TV.log("playing " + (ms / 1000).toFixed(1) + " s, " + av.getState());
                    if (!started) {
                        started = true; goodSince = Date.now();
                        var si = streamInfo();
                        if (si) TV.log("picture " + si.w + "x" + si.h + " " + si.codec + " " + si.fps + "fps");
                        startLog();
                        samsungPicture(si);                        // (2.4)
                        if (si && si.h) bestPicture(url, opts, si.h, my, ms);
                        if (opts._best && opts._orig && si && si.h) rememberBest(opts._orig, opts, true);      // (2.5, #134)
                        mpaCheck(url, opts, my);                   // (2.4.2, #153)
                        if (opts._mk && !opts._mk.ok) { opts._mk.ok = true; rememberBox(opts._mk.url, opts._mk.box); TV.log("plays through the helper (its MKV given as HLS, " + opts._mk.box + "): remembered"); }      // (2.4.5, #148)
                        if (opts._try2k) { opts._try2k = false; rememberNoUhd(url); TV.log("plays without the 4K mode: remembered"); }
                        if (si && si.w >= 3000 && !opts.uhd && !opts._was4k && canUhd() && TV.TIZEN) {
                            // a 4K picture without Samsung's 4K mode: opened again in 4K mode, where it was
                            TV.log("4K stream without the 4K mode: opened again in 4K mode");
                            opts.uhd = true; rememberUhd(url);
                            if (!opts.live) opts.start = ms / 1000;
                            setTimeout(function () { if (cur && cur.token === my) open(url, opts, true); }, 0);
                            return;
                        }
                        if (si && si.w >= 3000) rememberUhd(opts._mk ? opts._mk.url : url);
                        // opened again after the background while it was paused: paused again on its first picture
                        if (opts._paused) { opts._paused = false; userPaused = true; try { av.pause(); } catch (e) {} }
                    }
                    if (ms !== lastTime) tickAt = Date.now();
                    if (opts.live && TV.TIZEN && started) evenTick(ms, my);
                    lastTime = ms; emit("onTime", ms);
                    if (opts._mk) boxSub(ms);
                },
                onstreamcompleted: function () { if (cur && cur.token === my) { if (opts.live) reconnect("stream ended"); else emit("onEnded"); } },
                onerror: function (type) {
                    if (!cur || cur.token !== my) return;
                    TV.log("avplay error " + type);
                    /* (2.0) the same failure said again once its prepare failed and a new try is planned: that try stays.
                       It gave up at once (M8 07/12: the toast said "APL TV keeps trying", then "This video cannot be played") */
                    if (retrying === cur) return;
                    // (2.4) a 4K picture this screen doesn't play any more (TV.noUhd hard): no tries, js/live.js takes an HD copy
                    if (/^UHD_BLOCKED/.test(String(type))) { fail(String(type)); return; }
                    if (opts._mk && !started) { boxFailed(opts); return; }           // (2.4.5)
                    if (tryNames(String(type), url, opts, my)) return;               // (2.4.4)
                    // a movie's first open the provider refused (the episode before still counted): tried again too (#27)
                    if (started || opts.live || refusedConn(type) || opts._orig) reconnect(String(type)); else fail(String(type));
                },
                // (2.5) PLAYER_SPARSE_TRACK_DETECT (a stream with timed notes): said once a video, it came every 5 s and filled the reports (#310)
                onevent: function (type, data) {
                    if (!cur || cur.token !== my) return;
                    if (type === "PLAYER_MSG_BITRATE_CHANGE") {
                        var rate = /BITRATE\s*:\s*(\d+)/i.exec(String(data || ""));
                        if (rate) cur.streamRate = Number(rate[1]);
                    }
                    if (type === "PLAYER_MSG_RESOLUTION_CHANGED") {
                        var dimensions = /(\d{2,5})\s*[xX×]\s*(\d{2,5})/.exec(String(data || ""));
                        if (dimensions) cur.pictureSize = [Number(dimensions[1]), Number(dimensions[2])];
                        return;
                    }
                    if (type === "PLAYER_SPARSE_TRACK_DETECT" && cur._sparse) return;
                    if (type === "PLAYER_SPARSE_TRACK_DETECT") { if (cur) cur._sparse = 1; data = "(timed notes in the stream)"; }
                    TV.log("avplay event " + type + " " + (data || ""));
                },
                onsubtitlechange: function (dur, text) { if (cur && cur.token === my) emit("onSubtitle", { text: text, dur: +dur || 0 }); },
                ondrmevent: function () {}
            });
            if (!TV.TIZEN) applyPicture();
            place(opts.rect);
            if (opts.uhd && canUhd()) { try { av.setStreamingProperty("SET_MODE_4K", "TRUE"); } catch (e) { TV.log("4K mode: " + e.message); } }
            // A stream with several qualities (HLS, DASH): the best one from the start, never the lowest
            // (by default the TV starts low and can stay there: the picture looked compressed)
            if (opts._adaptive || /\.(m3u8|mpd)(\?|$)|\/hls\/|format=m3u8/i.test(url)) {
                try { av.setStreamingProperty("ADAPTIVE_INFO", "STARTBITRATE=HIGHEST|SKIPBITRATE=LOWEST"); } catch (e) { TV.log("adaptive: " + e.message); }
            }
            // A cushion against small network hiccups: 3 s before starting, 8 s after a pause in the stream
            // (2.4, #139) a live channel that comes unevenly: the bigger one js/live.js chose for it (opts.buf)
            try {
                // (2.4.3, #156) Settings > Playback > Movie Buffer: Long
                var lb = opts.live && opts.buf ? opts.buf : !opts.live && TV.pref("vodBuffer") === "long" ? [10, 15] : null;
                av.setBufferingParam("PLAYER_BUFFER_FOR_PLAY", "PLAYER_BUFFER_SIZE_IN_SECOND", lb ? lb[0] : opts.live ? 3 : 4);
                av.setBufferingParam("PLAYER_BUFFER_FOR_RESUME", "PLAYER_BUFFER_SIZE_IN_SECOND", lb ? lb[1] : opts.live ? 8 : 10);
                if (lb && lb[0] > 3 && !TV.ANDROID) TV.log((opts.live ? "live" : "movie") + " cushion " + lb[0] + " s");
            } catch (e) {}
            // (2.4.3, #156) Android's player: the same choices (Player.java Cushion)
            if (TV.ANDROID && global.APLAndroid && global.APLAndroid.canBuffer) {
                var more = TV.pref(opts.live ? "liveBuffer" : "vodBuffer") === "long";
                try { av.setStreamingProperty("BUFFER_MS", more ? "10000" : "0"); } catch (e) {}
                if (more) TV.log((opts.live ? "live" : "movie") + " cushion 10 s");
            }
            // a replay whose program is still on: from its beginning, not from now (Player.java fromStart)
            if (TV.ANDROID && opts.replay) { try { av.setStreamingProperty("FROM_START", opts.replay.from ? opts.replay.from + "," + opts.replay.to : "1"); } catch (e) {} }
            if (opts.live) { try { av.setTimeoutForBuffering(15); } catch (e) {} }
            av.prepareAsync(function () {
                if (!cur || cur.token !== my) return;
                if (opts.start && !opts.live) { try { av.seekTo(Math.floor(opts.start * 1000)); } catch (e) {} }
                emit("onReady");                                   // audio tracks and subtitles are known now
                try { av.play(); emit("onPlaying"); } catch (e) { fail("play: " + e.message); }
            }, function (err) {
                if (!cur || cur.token !== my) return;
                var why = String(err && (err.name || err.message) || err);
                TV.log("prepare failed " + why);
                if (/^UHD_BLOCKED/.test(why)) { fail(why); return; }          // (2.4) above
                if (opts._mk) { boxFailed(opts); return; }                    // (2.4.5)
                // refused in 4K mode: the next try without it, once; remembered if it plays then (#27)
                if (opts.uhd && TV.TIZEN && !opts._was4k) { opts.uhd = false; opts._was4k = true; opts._try2k = true; TV.log("next try without the 4K mode"); }
                if (tryNames(why, url, opts, my)) return;                              // (2.4.4) under another player's name
                // a movie that cannot open: its error stays, the start timer does not add a "timeout" later
                if (again || opts.live || refusedConn(why) || opts._orig) reconnect("prepare " + why); else fail(why);
            });
        } catch (e) {
            TV.log("open failed " + e.message);
            emit("onError", e.message);
        }
    }

    function stop() {
        noteLeft();
        token++;
        clearTimeout(watchdog); clearTimeout(retryTimer); clearInterval(stallTimer); clearInterval(stuckTimer);
        closeAv();
        if (cur && cur.opts && cur.opts._mk) boxClose(cur.opts._mk);
        shelved = null;
        if (video) {
            video._token = 0; textOff(); lgShow(false);
            deskStop();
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
    function pause() { userPaused = true; try { if (useAv) av.pause(); else { video.pause(); pausedReady(); } } catch (e) {} }
    // (2.1.2) the page's video: its play() answers later, a pause or another video before that is not an error (#113's log)
    function quietPlay() { var p = video.play(); if (p && p.catch) p.catch(function () {}); }
    function resume() { userPaused = false; try { if (useAv) av.play(); else quietPlay(); } catch (e) {} }
    function toggle() { if (state() === "PLAYING") { pause(); return false; } resume(); return true; }
    function position() { return lastTime / 1000; }
    function duration() {
        var d = 0;
        try { d = useAv ? (av.getDuration() || 0) / 1000 : (video && isFinite(video.duration) ? video.duration : 0); } catch (e) { d = 0; }
        // (2.0) a recording still being written (js/recordings.js): the file says nothing true about its length (49 days
        // on a computer, -1193:02:40 left): what is written so far, which keeps growing as it plays
        var h = cur && cur.opts && cur.opts.lengthNow ? +cur.opts.lengthNow() || 0 : 0;
        if (h > 0 && (!d || d > h + 30)) return h;
        return d;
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
        // an .mp4's tracks often carry the name of the program that made them ("SoundHandler", "Core Media Audio"): no name
        function nm(x) { x = x || ""; return /^(sound|video|subtitle|text)\s*(media\s*)?handler$|^core media|^iso media|^gpac|^l-smash|^mainconcept|^apple (sound|video)/i.test(x) ? "" : x; }
        for (i = 0; a && i < a.length; i++) out.push({ index: i, type: "AUDIO", lang: a[i].language || "", name: nm(a[i].label), codec: "", channels: "" });
        if (global.APLSound) out = out.concat(global.APLSound.tracks());           // (3.0) the Dolby ones, decoded by the app
        for (i = 0; t && i < t.length; i++) if (t[i].kind === "subtitles" || t[i].kind === "captions") { out.push({ index: i, type: "TEXT", lang: t[i].language || "", name: nm(t[i].label), codec: "", channels: "" }); n++; }
        // LG's own: numbered after the page's (100, 101…), drawn by the TV
        if (!n) lgSubs.forEach(function (s, j) { out.push({ index: 100 + j, type: "TEXT", lang: s.lang || "", name: s.label || "", codec: "", channels: "", tv: true }); });
        return out;
    }
    function htmlCurrent(type) {
        var i, a = video && video.audioTracks, t = video && video.textTracks;
        if (type === "AUDIO") {
            if (global.APLSound && global.APLSound.on()) return global.APLSound.current();
            for (i = 0; a && i < a.length; i++) if (a[i].enabled) return i;
            return -1;
        }
        if (lgOn >= 0) return 100 + lgOn;
        for (i = 0; t && i < t.length; i++) if (t[i] === textOn) return i;
        return -1;
    }
    function htmlSelect(type, index) {
        var i, a = video && video.audioTracks, t = video && video.textTracks;
        if (type === "AUDIO") {
            if (global.APLSound && global.APLSound.select(index)) return true;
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
            // (2.4.5, #148) through the helper: the file's text subtitles, which are not in what the player reads
            var mk = cur.opts._mk;
            if (mk) {
                out = out.filter(function (t) { return t.type === "AUDIO"; });
                mk.subs.forEach(function (s, i) { out.push({ index: BOX_SUB + i, type: "TEXT", lang: s.lang || "", name: s.name || "", codec: "", channels: "" }); });
            }
            // What the TV leaves empty, from the .mkv file itself (#34: no subtitle languages on a QE65S90C)
            return TV.mkv ? TV.mkv.fill(out, mk ? mk.url : cur.url) : out;
        } catch (e) { return []; }
    }
    function currentTrack(type) {
        if (!useAv) { try { return htmlCurrent(type); } catch (e) { return -1; } }
        if (type === "TEXT" && cur && cur.opts._mk) return boxOn >= 0 ? BOX_SUB + boxOn : -1;
        try { var c = av.getCurrentStreamInfo() || []; for (var i = 0; i < c.length; i++) if (c[i].type === type) return c[i].index; } catch (e) {}
        return -1;
    }
    function selectTrack(type, index) {
        if (type === "TEXT" && cur && cur.opts._mk) { boxOn = index - BOX_SUB; boxHidden = false; boxCues = null; boxSub(lastTime); return true; }
        try { return useAv ? (av.setSelectTrack(type, index), true) : htmlSelect(type, index); } catch (e) { TV.log("track: " + e.message); return false; }
    }
    function subtitlesOff(off) {
        if (!useAv) { if (off) { textOff(); lgShow(false); emit("onSubtitle", { text: "", dur: 0 }); } return; }
        if (cur && cur.opts._mk) { boxHidden = !!off; if (off) boxText = ""; }
        try { av.setSilentSubtitle(!!off); } catch (e) {}
    }
    /* The video's own subtitles earlier or later (ms; positive = later) */
    var LG_SYNC_UNIT = 1;                                  // ms per unit of LG's setSubtitleSync (to confirm on the G5)
    function subtitleDelay(ms) {
        if (!cur) return;
        if (!useAv) { if (lgOn >= 0) { lgCall("setSubtitleSync", { sync: Math.round(ms / LG_SYNC_UNIT) }); TV.log("LG subtitles delay " + ms + " ms"); } return; }
        boxDelay = Math.round(ms) || 0;
        try { av.setSubtitlePosition(Math.round(ms)); } catch (e) { TV.log("subtitle delay: " + e.message); }
    }
    /* Subtitle Style for the subtitles LG draws itself (Settings > Subtitle Style). Seen on the G5: font
       sizes 0 to 4 (4 is huge, so Extra Large is 3), the colour by name, position 0 at the bottom and
       higher above. The background stays LG's own. */
    var LG_SIZE = { s: 0, m: 1, l: 2, xl: 3 }, LG_POS = { low: 0, mid: 1, high: 2, higher: 3, top: 4 };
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
    function canMeasureFps() {
        return !!(cur && cur.opts && cur.opts.live && !cur.opts._fpsDirect && !cur.fpsSwitching &&
            !cur.opts._hop && !cur.opts._best && !cur.opts._mpa && TV.TIZEN && useAv && started &&
            TV.helper && TV.helper.relay && /^https?:\/\//i.test(cur.url) &&
            !/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/)/i.test(cur.url) &&
            /^(HLS|MPEG-TS)$/.test(formatOf(cur.url)));
    }
    function measureFps() {
        if (!canMeasureFps()) return Promise.resolve(false);
        var c = cur, headers = {}, ua = TV.vidUaFor(c.url);
        if (ua) headers["User-Agent"] = ua;
        c.fpsSwitching = true;
        return TV.helper.relay(c.url, "fps-" + Date.now().toString(36) + "-" + c.token, headers).then(function (url) {
            if (cur !== c) return false;
            var opts = {};
            Object.keys(c.opts).forEach(function (k) { opts[k] = c.opts[k]; });
            opts._fpsDirect = c.url;
            opts._fpsMeasureAt = Date.now();
            opts.start = 0;
            open(url, opts, false);
            return true;
        }, function () { c.fpsSwitching = false; return false; });
    }
    function stopFpsRelay() {
        if (!cur || !cur.opts || !cur.opts._fpsDirect) return;
        var opts = {};
        Object.keys(cur.opts).forEach(function (k) { opts[k] = cur.opts[k]; });
        var url = opts._fpsDirect;
        delete opts._fpsDirect;
        delete opts._fpsMeasureAt;
        opts.start = 0;
        open(url, opts, false);
    }
    function relayStats(c) {
        if (!TV.helper || !TV.helper.relayFps || !/\/(px|mpa)\/f\//.test(c.url)) return;
        var match = /[?&]f=([a-z0-9]{8,40})(?:&|$)/.exec(c.url);
        if (!match || (c.fpsAsked && Date.now() - c.fpsAsked < 2500)) return;
        c.fpsAsked = Date.now();
        TV.helper.relayFps(match[1]).then(function (fps) { if (cur === c) c.estimatedFps = fps; });
    }
    function stats(wantFps) {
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
                    if (t.type === "VIDEO") {
                        s.w = infoNumber(x, ["Width", "VideoWidth", "Video_Width"]);
                        s.h = infoNumber(x, ["Height", "VideoHeight", "Video_Height"]);
                        s.fps = infoNumber(x, ["FrameRate", "Frame_Rate", "fps"]);
                        s.vcodec = infoValue(x, ["fourCC", "codec", "VideoCodec"]);
                        s.vbitrate = infoNumber(x, ["Bit_rate", "Bitrate", "VideoBitrate"]);
                    }
                    if (t.type === "AUDIO") {
                        s.acodec = infoValue(x, ["fourCC", "codec", "AudioCodec"]);
                        s.channels = infoNumber(x, ["channels", "ChannelCount"]);
                        s.rate = infoNumber(x, ["sample_rate", "SampleRate"]);
                        s.abitrate = infoNumber(x, ["bit_rate", "Bitrate", "AudioBitrate"]);
                    }
                });
            } catch (e) {}
            if ((!s.w || !s.h) && cur.pictureSize) {
                s.w = cur.pictureSize[0];
                s.h = cur.pictureSize[1];
            }
            if (s.fps > 1000) s.fps = s.fps / 1000;
            try { s.bandwidth = +av.getStreamingProperty("CURRENT_BANDWIDTH") || 0; } catch (e) {}
            s.streamRate = cur.streamRate;
            if (wantFps && !(s.fps > 0)) relayStats(cur);
            if (!(s.fps > 0)) s.estimatedFps = cur.estimatedFps;
            return s;
        }
        if (video) {
            s.w = video.videoWidth || 0; s.h = video.videoHeight || 0;
            try { var q = video.getVideoPlaybackQuality && video.getVideoPlaybackQuality(); if (q) { s.dropped = q.droppedVideoFrames; s.frames = q.totalVideoFrames; } } catch (e) {}
            try { var b = video.buffered; if (b && b.length) s.buffered = Math.max(0, b.end(b.length - 1) - video.currentTime); } catch (e) {}
            var v = lgInfo.video, p = lgInfo.prog, vt = p && (p.videoTrackInfo || [])[0], at = p && (p.audioTrackInfo || [])[0];
            if (v) { s.w = v.width || s.w; s.h = v.height || s.h; s.fps = v.frameRate || 0; if (v.hdrType && v.hdrType !== "NONE") s.hdr = v.hdrType; else if (v.hdrType === "NONE") s.sdr = true; }
            if (vt) { s.vcodec = vt.codec || ""; s.vbitrate = vt.bitRate || 0; if (!s.fps) s.fps = vt.frameRate || 0; }
            if (at) { s.acodec = at.codec || ""; s.channels = at.channels || 0; s.rate = at.sampleRate || 0; s.abitrate = at.bitRate || 0; }
            if (!s.format && lgInfo.container) s.format = lgInfo.container;
            var ds = global.APLSound && global.APLSound.stats();           // (3.0)
            if (ds) { s.acodec = ds.acodec; s.channels = ds.channels; s.rate = ds.rate; }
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
        // (2.4.2) on Samsung, a relinker's address that says nothing but answered HLS (opts._adaptive) too
        if (!useAv || opts._best || (adaptiveKind(url) !== "m3u8" && !(opts._adaptive && TV.TIZEN)) || bestTried[url] || !TV.helper || !TV.helper.best) return;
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
                opts._best = true; opts._orig = url;
                if (!opts.live) opts.start = ms / 1000;
                open(b, opts, true);
            });
        }).catch(function (e) { TV.log("best picture: " + ((e && e.message) || e)); });
    }
    /* (2.5, #134) The links whose best picture came through the helper here: straight to its copy next time, and at a
       reconnection, without their smallest picture first and a second start ("a few frames, then it loads, then the
       picture"). Kept on this screen by a short fingerprint of the link itself, or of the relinker's link that led to it
       (where that one leads changes each time, with its token). A copy that does not play is forgotten (reconnect). */
    function bestKey(url, opts) { return fp((opts && opts._hop) || url); }
    function knownBest(url, opts) { return !!(TV.load("bestHls", {}) || {})[bestKey(url, opts)]; }
    function rememberBest(url, opts, on) {
        var m = TV.load("bestHls", {}) || {}, k = bestKey(url, opts), ks = Object.keys(m);
        if (!!m[k] === !!on) return;
        if (on) { if (ks.length > 200) delete m[ks[0]]; m[k] = 1; } else delete m[k];
        TV.save("bestHls", m);
    }
    function bestFirst(url, opts, again) {
        if (!useAv || !TV.TIZEN || opts._best || bestTried[url] || !TV.helper || !TV.helper.best || (adaptiveKind(url) !== "m3u8" && !opts._adaptive) || !knownBest(url, opts)) return false;
        var my = ++token, done = false, t = null;
        clearTimeout(watchdog); clearTimeout(retryTimer);
        closeAv();
        cur = { url: url, opts: opts, token: my };
        buffering = true; emit("onBuffering", true);
        function go(b, why) {
            if (done || !cur || cur.token !== my) return;
            done = true; clearTimeout(t);
            if (!b) { TV.log("best picture: " + why + ", the stream as it is"); open(url, opts, again); return; }
            TV.log("the best picture through the helper at once (seen so on this screen before)");
            bestOf[url] = b; opts._best = true; opts._orig = url;
            open(b, opts, again);
        }
        // a helper slow to answer (still starting with APL TV) does not hold the channel up: the stream as it is, and the
        // helper's copy after its first picture, as before (bestPicture)
        t = setTimeout(function () { go(null, "no answer from the helper in 4 s"); }, 4000);
        TV.helper.best(url).then(function (b) { go(b); }, function (e) { go(null, (e && e.message) || String(e)); });
        return true;
    }
    /* (2.4.2, #153) Some Samsung TVs (an S85H of 2020) stutter on a live channel whose sound is MPEG at 44.1 kHz, in every
       app; the same sound at 48 kHz plays well, and Samsung's player has no setting for it. Seen at its first picture (an
       MPEG-TS channel only), the channel is opened again through the helper, which makes that sound 48 kHz (service.js
       mpa). Remembered for that link: straight there next time. A copy that does not play goes back to the stream as it
       is (reconnect). Settings > Playback > Convert 44.1 kHz MPEG Sound: Off leaves the sound as it comes. */
    var mpaNo = {};
    function mpaWanted(url, opts) {
        return useAv && TV.TIZEN && !!opts.live && !opts._mpa && !mpaNo[url] && TV.pref("mpa48") === "auto" && !!TV.helper && !!TV.helper.mpa &&
            /^https?:\/\//i.test(String(url)) && !opts._adaptive && !adaptiveKind(url);
    }
    function mpaKnown(url) { return !!(TV.load("mpa44", {}) || {})[fp(url)]; }
    function mpaRemember(url, on) {
        var m = TV.load("mpa44", {}) || {}, k = fp(url), ks = Object.keys(m);
        if (!!m[k] === !!on) return;
        if (on) { if (ks.length > 200) delete m[ks[0]]; m[k] = 1; } else delete m[k];
        TV.save("mpa44", m);
    }
    function soundInfo() {
        try {
            var info = av.getCurrentStreamInfo() || [];
            for (var i = 0; i < info.length; i++) if (info[i].type === "AUDIO") {
                var x = JSON.parse(info[i].extra_info || "{}");
                return { codec: String(x.fourCC || ""), rate: +x.sample_rate || 0 };
            }
        } catch (e) {}
        return null;
    }
    function mpaCheck(url, opts, my) {
        if (opts._mpa && url !== opts._mpa) { mpaSure(opts._mpa); return; }
        if (!mpaWanted(url, opts)) return;
        var a = soundInfo();
        // another sound (AAC, Dolby): never; an MPEG sound that is not Layer II passes the helper as it is (mpaSure)
        if (!a || a.rate !== 44100 || /aac|mp4a|ac-?3|eac|ec-?3|dts|opus|vorbis|flac|pcm|wma|truehd|alac/i.test(a.codec)) return;
        var to = TV.helper.mpa(url);
        if (!to) return;                                       // a helper from before 2.4.2, or not known yet
        TV.log("MPEG sound at 44.1 kHz (" + (a.codec || "?") + "): 48 kHz through the helper");
        opts._mpa = url; mpaRemember(url, true);
        setTimeout(function () { if (cur && cur.token === my) open(to, opts, true); }, 0);
    }
    // what the helper did, a few seconds in: not MPEG Layer II at 44.1 kHz after all, or too slow here: not next time
    function mpaSure(orig) {
        setTimeout(function () {
            TV.helper.mpaInfo(orig).then(function (st) {
                if (st && st !== "convert") { TV.log("the helper passed this sound as it is (" + st + "): not through it next time"); mpaRemember(orig, false); }
            });
        }, 8000);
    }
    function mpaFirst(url, opts) {
        if (!mpaWanted(url, opts) || !mpaKnown(url)) return false;
        var to = TV.helper.mpa(url);
        if (!to) return false;
        TV.log("MPEG sound at 44.1 kHz on this channel before: 48 kHz through the helper at once");
        opts._mpa = url;
        open(to, opts, false);
        return true;
    }
    // (2.5, #134) a relinker's link asked again (a reconnection, back in front): its new address, through the helper's
    // copy when its best picture came that way before
    function rehop(c) {
        var o = c.opts, h = o._hop;
        o._best = false; o._orig = null;
        hop(h).then(function (r) {
            if (cur !== c) return;
            o._adaptive = r.hls;
            var to = r.to || h;
            if (!bestFirst(to, o, true)) open(to, o, true);
        });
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
        // (2.1) a computer: a link without .m3u8 that hls.js plays (deskRescue) has its qualities too
        if (adaptiveKind(master) !== "m3u8" && !(TV.MSE_PLAYER && !saysKind(master) && knownWay(master) === "hls")) return Promise.resolve(null);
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
    /* (3.8.1) not started, and the provider may still count the channel just left (COUNTED_DELAYS): waited out, this channel
       is not at fault (js/live.js) */
    function stillCounted() { return !!(cur && cur.counted); }
    function setRect(r) { if (cur) cur.opts.rect = r; place(r); }
    /* (3.0) js/matchview.js: the picture small beside the match. While it is held there, whatever opens the channel again (a
       zap, a pause, another server) goes to that place too; null: back where the page wants it */
    function hold(r) { held = r; place(r || (cur && cur.opts.rect)); }

    /* Android: a live channel back from standby, or from another app after a while, starts again live. The stream
       paused for minutes or hours came back as a still picture, and the frozen picture made APL TV take HLS for the
       whole account (a KickPi box on Android TV 14, whose provider has no HLS). */
    var hiddenAt = 0, aliveAt = Date.now(), backAt = 0;
    /* (iPhone) the video went on in iOS's small window (Picture in Picture) while APL TV was away: it never stopped,
       so nothing starts again (a channel watched 30 s and more in the window started over on return) */
    function pipWent() { var A = global.APLiOS; try { return !!(A && typeof A.pipUsed === "function" && A.pipUsed()); } catch (e) { return false; } }
    function backLive(gap) {
        backAt = Date.now();
        if (pipWent()) { TV.log("back from iOS's small window: the video goes on"); return false; }
        if (!TV.ANDROID || !cur || !cur.opts.live || cur.opts.onHide) return false;
        TV.log("back after " + Math.round(gap / 1000) + " s: the channel starts again live");
        open(cur.url, cur.opts, true);
        return true;
    }
    // the page's timers stop while the box sleeps: a gap between two ticks is the box waking up
    if (TV.ANDROID) setInterval(function () {
        var now = Date.now(), gap = now - aliveAt;
        aliveAt = now;
        // (2.0.1) the page hidden over the video (js/osd.js still) has its timers slowed down: not a box waking up
        if (TV.STILL || now - (TV.stillEndAt || 0) < 90000) return;
        if (gap > 30000 && !TV.pageHidden() && now - backAt > 10000) backLive(gap);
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
        /* (2.5, #148) what the closed player still says (its prepare failing once closed) is not this video's failure:
           on a Tizen 10 S95F the helper's start hid APL TV for a second, the 4K copy being prepared was taken for one
           that does not play, and its HD version opened instead */
        cur.token = ++token;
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
        else if (c.opts._hop) rehop(c);                       // (2.5, #134) its token may have run out meanwhile
        else if (!cantHere(c.url, c.opts) && !bestFirst(c.url, c.opts, true)) open(c.url, c.opts, true);
    }

    var stillHidden = false;
    document.addEventListener("visibilitychange", function () {
        var now = Date.now();
        // (2.0.1) the page hidden by APL TV itself over the video (js/osd.js still): the video goes on, nothing to do
        if (document.hidden && TV.STILL) { stillHidden = true; return; }
        if (!document.hidden && stillHidden) { stillHidden = false; tickAt = now; return; }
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
            else { try { quietPlay(); } catch (e) {} }
        }
    });

    TV.player = { stillCounted: stillCounted, known4k: knownUhd,
        hop: hop, looksHop: function (u) { return !!AV0 && (TV.TIZEN || TV.ANDROID) && looksHop(u); },          // (3.0) js/instant.js
        play: play, stop: stop, state: state, pause: pause, resume: resume, toggle: toggle, position: position, duration: duration, seekTo: seekTo,
        // (2.5) js/phonesubs.js: the picture's time (ms) asked now, not the last one the player told
        exact: function () { try { return (useAv ? av.getCurrentTime() : video && mine() ? video.currentTime * 1000 : 0) || lastTime; } catch (e) { return lastTime; } },
        tracks: tracks, currentTrack: currentTrack, selectTrack: selectTrack, subtitlesOff: subtitlesOff, subtitleDelay: subtitleDelay, setRect: setRect, hold: hold, setPicture: setPicture, setShape: setShape, shape: function () { return shape; }, canZoom: canZoom,
        current: function () { return cur; }, isBuffering: function () { return buffering; }, codecInfo: codecInfo, FULL: FULL, native: useAv,
        // (2.4, #139) the same stream opened again (a live channel's new cushion, js/live.js), on the screen's own player
        // (2.5, #134) a relinker's link asked again first: the address it led to carries a token that runs out in minutes
        reopen: function () { if (cur && useAv && !cur.failed) { if (cur.opts._hop) rehop(cur); else open(cur.url, cur.opts, true); } },
        backAt: function () { return backAt; },
        texts: function () { return !useAv && video && cur ? video.textTracks : null; },          // (2.6) js/learn.js: the subtitles a page can read whole
        canSpeed: canSpeed, setSpeed: setSpeed, speed: function () { return speed; },
        snapshot: snapshot, onSnap: gotSnap, onDecoder: onDecoder,
        streamInfo: function () { return useAv && cur ? streamInfo() : null; },
        stats: stats, canMeasureFps: canMeasureFps, measureFps: measureFps, stopFpsRelay: stopFpsRelay, qualities: qualities, setQuality: setQuality,
        attach: attach, detach: detach, canMute: canMute, setMuted: setMuted, setLevel: setLevel, muted: function () { return muted; }
    };
})(window);

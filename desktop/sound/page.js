/* (3.0, #96, #122) Dolby Digital and Dolby Digital Plus on a computer (Windows, macOS, Linux): Chromium has no decoder for them,
   so a movie whose sound is in those was silent. The sound is ours: the movie goes to its <video> through relay.js (the main
   process), which takes the Dolby frames out of the same bytes (never a second connection to the server), worker.js decodes them
   (ac3.js) and player.js plays them in time with the picture. This file is the one that decides and keeps the time.

   - A movie or an episode plays as it always did. Only when the <video> finds no sound at all in it (its audioTracks list is
     empty: Chromium lists what it can decode) is it opened again through the relay, at once, where it was; that is remembered
     for the film or the series (a short fingerprint, never the address), so the next time and the next episodes go straight there.
   - A file that also has an AAC sound keeps the browser's own way, until the person takes a Dolby track in the player's Audio menu.
   - Channels, and films in .ts: mpegts.js and hls.js play them, and drop a sound the browser can't decode. The Dolby frames are
     taken from the bytes these two already have (ts.js), with their times: stream() below. Never a second connection either.
   - The picture's clock is the one that counts: play, pause, seek, buffering, speed, volume and mute are read from the <video>.
   js/player.js calls source() for each file it plays, js/osd.js lists tracks(). Loaded by computers only (desktop/build.js copies
   it to www/js/sound.desktop.js); an older shell without the relay (preload.js) leaves APLSound undefined, and nothing changes. */
(function () {
    "use strict";
    const B = window.APLDesktop && window.APLDesktop.sound;
    if (!B || !window.AudioContext || !window.AudioWorkletNode) return;
    const OURS = 200, NAMES = { ac3: "Dolby Digital", eac3: "Dolby Digital Plus", dts: "DTS", truehd: "Dolby TrueHD" };
    let S = null, wired = false;                                      // S: the file on the <video> now
    const fails = {}, looked = new Map();
    let lag = 0.04;                                                   // how late a picture shows after its time (watch())

    const TV = () => window.TV;
    const say = (t) => TV().log("sound: " + t);
    function known(k) { return !!(TV().load("dolby", {}) || {})[k]; }
    function remember(k) { if (!k || known(k)) return; const m = TV().load("dolby", {}) || {}, l = Object.keys(m); if (l.length > 400) delete m[l[0]]; m[k] = 1; TV().save("dolby", m); }
    function natives(v) { return v.audioTracks ? v.audioTracks.length : -1; }

    /* js/player.js: this file goes on this <video>. The address to give it: its own, or the relay's.
       h: { keys: the fingerprints it is remembered by, ready(): its tracks are known now, silent(names): no sound we can play } */
    function begin(v, url, h) {
        stop();
        wire();
        const s = S = { v, url, h, id: "", sound: "", info: null, meta: false, on: null, run: 0, off: [], media: [], ctx: null, tries: 0, want: undefined, fed: null };
        const on = (n, f) => { const g = (e) => { if (S === s) f(e); }; v.addEventListener(n, g); s.off.push(() => v.removeEventListener(n, g)); };
        on("loadedmetadata", () => { s.meta = true; decide(s); });
        on("seeking", () => { hold(s); restart(s); });
        on("playing", () => { s.media = []; s.quick = 10; s.from = performance.now() + 60; });
        on("waiting", () => hold(s));
        on("pause", () => hold(s));
        on("ended", () => hold(s));
        on("ratechange", () => { s.media = []; s.quick = 8; if (s.lagged) s.lagged = -1; beat(s); });
        on("volumechange", () => level(s));
        return s;
    }
    function source(v, url, h) {
        const s = begin(v, url, h);
        if ((fails[url] || 0) < 2 && (h.keys || []).some(known)) return through(s, false) || url;
        return url;
    }
    // through the relay from now on. just: the <video> lets go of its own connection now
    function through(s, just) {
        const r = B.open({ url: s.url, just });
        if (!r) return "";
        s.id = r.id; s.sound = r.sound; s.info = null; s.meta = false;
        return r.video;
    }
    // the same movie, opened again where it is
    function reopen(s, just) {
        const v = s.v, at = v.currentTime, rate = v.playbackRate, paused = v.paused && s.meta && at > 0, src = through(s, just);
        if (!src) return false;
        put(v, src, at, rate, paused);
        return true;
    }
    function put(v, src, at, rate, paused) {
        v.src = src;
        if (at > 0) v.currentTime = at;
        v.defaultPlaybackRate = rate; v.playbackRate = rate;
        if (!paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
    }

    /* What this file has, and what plays its sound */
    function decide(s) {
        if (!s.meta) return;
        const n = natives(s.v);
        if (s.fed) { if (n === 0 && !s.on && s.fed.size) { const l = list(); pick(s, l[0]); s.h.ready(); } return; }
        if (!s.id) {                                                  // its own way
            if (n === 0 && s.v.videoWidth && (fails[s.url] || 0) < 2) { say("the video finds no sound it can play in this file: opened through the relay, to look for Dolby Digital"); reopen(s, true); }
            else if (n > 0) look(s);
            return;
        }
        if (!s.info || s.decided === s.id) return;                    // (its tracks come with its first bytes)
        s.decided = s.id;
        learn(s.url, s.info);
        const ours = s.info.tracks.filter((t) => t.ours);
        if (s.info.tracks.length) say("in the file: " + s.info.tracks.map((t) => (NAMES[t.codec] || t.codec) + " " + (t.lang || "?") + (t.channels ? " " + t.channels + "ch" : "")).join(", "));
        if (ours.length) (s.h.keys || []).forEach((k) => { if (n === 0) remember(k); });
        if (s.want !== undefined) { const t = ours.filter((x) => x.id === s.want)[0]; s.want = undefined; if (t) { pick(s, t); s.h.ready(); return; } }
        if (n === 0 && ours.length) pick(s, ours.filter((t) => t.def)[0] || ours[0]);
        else if (n === 0 && s.info.tracks.length) s.h.silent(s.info.tracks.map((t) => NAMES[t.codec] || t.codec.toUpperCase()).filter((x, i, a) => a.indexOf(x) === i));
        s.h.ready();
    }
    B.on((m) => {
        if (!S || m.id !== S.id || m.what !== "tracks") return;
        S.info = m;
        decide(S);
    });
    /* The Dolby tracks of a file that plays with its own AAC sound, read beside it: only where a second connection is no harm
       (js/filetext.js mayRead: the home network, your own server). Elsewhere the Audio menu offers to look (more()). */
    function look(s) {
        const F = TV().fileText, u = F && F.mayRead && TV().osd && TV().osd.vodNow ? F.mayRead(TV().osd.vodNow()) : "";
        if (looked.has(s.url)) { s.side = looked.get(s.url); return; }
        if (!u || u !== s.url) return;
        B.look(u).then((r) => {
            if (!r || !r.tracks) return;
            learn(s.url, r);
            if (S !== s || s.id) return;
            s.side = r;
            if (r.tracks.some((t) => t.ours)) { say("Dolby sound in this file too: " + r.tracks.filter((t) => t.ours).map((t) => NAMES[t.codec] + " " + t.lang).join(", ")); if (TV().osd.popChanged) TV().osd.popChanged("audio"); }
        }, () => {});
    }
    function learn(url, r) { if (looked.size > 50) looked.delete(looked.keys().next().value); looked.set(url, r); }

    /* ---------- our sound ---------- */
    function pick(s, t) {
        if (s.on && s.on.id === t.id) return;
        s.on = t;
        say("Dolby sound decoded here: " + NAMES[t.codec] + " " + (t.lang || "?") + " " + (t.channels || "?") + "ch");
        const a = s.v.audioTracks;
        for (let i = 0; a && i < a.length; i++) a[i].enabled = false;
        if (s.ctx) restart(s); else graph(s, t.rate || 48000);
    }
    function quiet(s) {                                               // back to the browser's own sound
        s.on = null; s.run++;
        if (s.worker) { s.worker.terminate(); s.worker = null; }
        clearInterval(s.timer); s.timer = null;
        if (s.ctx) { const c = s.ctx; s.ctx = null; s.node = null; setTimeout(() => c.close().catch(() => {}), 60); }
        s.chain = null;
    }
    const base = () => { const c = document.querySelector("script[src*='sound.desktop.js']"); return new URL("sound/", c ? c.src : location.href).href; };
    async function graph(s, rate) {
        const t = s.on, c = s.ctx = new AudioContext({ sampleRate: rate, latencyHint: "balanced" });
        try {
            await c.audioWorklet.addModule(base() + "player.js");
            if (S !== s || s.ctx !== c) { c.close().catch(() => {}); return; }
            // real 5.1 when the computer's output has it (and Night Mode is off: its compressor is a stereo one)
            const o = c.destination;
            let six = o.maxChannelCount >= 6 && t.channels > 2 && mode() === "off";
            if (six) try { o.channelCount = 6; o.channelCountMode = "explicit"; o.channelInterpretation = "speakers"; } catch (e) { six = false; }
            s.out = six ? 6 : 2;
            s.node = new AudioWorkletNode(c, "apl-sound", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [s.out], processorOptions: { channels: s.out } });
            s.gain = c.createGain();
            if (six) { s.node.connect(s.gain); s.gain.connect(c.destination); }
            else { s.chain = TV().audiofx.makeChain(c, s.node, s.gain); s.gain.connect(c.destination); }
            night(s, false);
            level(s, true);
            s.worker = new Worker(base() + "worker.js");
            s.worker.onerror = (e) => { say("worker: " + (e.message || "not loaded")); };
            s.worker.onmessage = (e) => heard(s, e.data);
            s.node.port.onmessage = (e) => { if (S === s) state(s, e.data); };
            const ch = new MessageChannel();
            s.node.port.postMessage({ port: ch.port1 }, [ch.port1]);
            s.worker.postMessage({ port: ch.port2 }, [ch.port2]);
            c.onstatechange = () => { if (S === s && s.ctx === c && c.state !== "closed") { s.media = []; s.quick = 6; if (c.state !== "running") c.resume().catch(() => {}); } };
            s.held = 0;
            restart(s);
            watch(s);
            clearInterval(s.timer);
            s.timer = setInterval(() => { if (s.quick > 0 || ++s.beats % 5 === 0) beat(s); }, 40);
            s.beats = 0;
        } catch (e) { say("not started: " + (e && e.message || e)); if (S === s && s.ctx === c) { quiet(s); s.h.silent([NAMES[t.codec]]); } }
    }
    // the frames from where the picture is
    function restart(s) {
        if (!s.on || !s.worker || !(s.id || s.fed)) return;
        const n = ++s.run, t = s.v.currentTime;
        s.media = []; s.first = null; s.since = performance.now(); s.end = false; s.cut = 0;
        s.node.port.postMessage({ run: n });
        if (s.fed) {
            s.worker.postMessage({ start: { n, t, out: s.out } });
            s.worker.postMessage({ n, f: s.on.f.filter((x) => x.t > t - 0.1) });
            return;
        }
        s.worker.postMessage({ start: { n, t, out: s.out, url: s.sound + "?track=" + s.on.id + "&t=" + t.toFixed(3) } });
    }
    function heard(s, m) {
        if (S !== s || m.n !== s.run) return;
        if (m.first) {
            s.first = m;
            if (m.rate !== s.ctx.sampleRate) { say("its sound is at " + m.rate + " Hz"); const t = s.on, at = s.off; quiet(s); s.off = at; s.on = t; graph(s, m.rate); }
        } else if (m.bad) { say("this Dolby sound can't be decoded"); const n = s.on; quiet(s); s.h.silent([NAMES[n.codec]]); }
        else if (m.end) s.end = true;
        else if (m.cut) { if (++s.cut < 4 && s.id) setTimeout(() => { if (S === s && m.n === s.run) { const k = s.cut; restart(s); s.cut = k; } }, 300 * s.cut); }
    }

    /* ---------- the time ---------- */
    const median = (l) => { const a = l.slice().sort((x, y) => x - y); return a[a.length >> 1]; };
    function delay() { const d = +TV().pref("audioDelay") || 0; return Math.max(-2000, Math.min(2000, d)) / 1000; }
    // where the picture is when the sound card plays the clock's time c: media = off + c * rate
    function beat(s) {
        const c = s.ctx, v = s.v;
        if (!c || !s.node) return;
        if (v.paused || v.seeking || v.ended || v.readyState < 3 || c.state !== "running") { hold(s); return; }
        const o = c.getOutputTimestamp(), now = performance.now(), r = v.playbackRate, m = v.currentTime;
        if (!(o.performanceTime > 0) || !(o.contextTime > 0)) return;
        // (a picture that stands still without saying so)
        if (m === s.at && now - s.atNow > 150) { hold(s); s.media = []; return; }
        if (m !== s.at) { s.at = m; s.atNow = now; }
        // (the two clocks' first moments, as the picture starts and as the sound card does, can be 50 ms off)
        if (now < s.from || o.contextTime < 0.15) { s.quick = Math.max(s.quick, 6); return; }
        const off = m - (o.contextTime + (now - o.performanceTime) / 1000) * r;
        s.media.push(off);
        if (s.media.length > 11) s.media.shift();
        if (s.quick > 0) s.quick--;
        // (a file's first sound: once the first pictures have said how late they show)
        if (s.media.length < 3 || (!s.lagged && s.watching && ++s.held < 18)) { s.quick = Math.max(s.quick, 4); return; }
        s.node.port.postMessage({ anchor: { off: median(s.media) - (delay() + lag - (s.late || 0)) * r, r, play: true } });
        s.play = true;
    }
    /* A picture shows a little after its time: it waits for the screen (35 to 50 ms here, measured in Chromium's own AAC playback
       too). The sound follows the pictures as they show, not only the clock: the difference is measured on the frames themselves */
    function watch(s) {
        const v = s.v, seen = [];
        if (!v.requestVideoFrameCallback) return;
        const f = (now, m) => {
            if (S !== s || !s.on) { s.watching = false; return; }
            v.requestVideoFrameCallback(f);
            if (v.seeking || v.paused) { seen.length = 0; return; }
            const r = v.playbackRate, late = (v.currentTime - m.mediaTime) / r + (m.expectedDisplayTime - performance.now()) / 1000;
            if (late > -0.05 && late < 0.25) seen.push(late);
            if (seen.length < (s.lagged === s.run ? 24 : s.lagged ? 12 : 6)) return;
            const one = !s.lagged;
            s.lagged = s.run;
            const l = Math.max(0, median(seen.splice(0)));
            if (one || Math.abs(l - lag) > 0.006) lag = l;
        };
        if (s.watching) return;
        s.watching = true;
        v.requestVideoFrameCallback(f);
    }
    function hold(s) { if (s.node && s.play !== false) { s.play = false; s.node.port.postMessage({ anchor: { off: 0, r: 1, play: false } }); } }
    /* What the player says about 12 times a second. A picture that moves and no sound for it for 2.5 s: the frames are asked
       again; still none: the movie is opened again here (what the <video> had kept is no longer known to the relay) */
    function state(s, m) {
        if (m.n !== s.run) return;
        s.last = m;
        if (m.on || !s.play || s.end) { s.since = performance.now(); if (m.on) s.tries = 0; return; }
        if (performance.now() - s.since < 2500) return;
        s.since = performance.now();
        const k = s.tries = (s.tries || 0) + 1;
        if (s.fed) { if (k < 20) restart(s); }
        else if (k % 2) restart(s);
        else if (k < 8) { say("no sound came for this place: the movie is opened again here"); s.want = s.on.id; const p = s.on; quiet(s); s.on = null; if (!reopen(s, true)) { s.on = p; } }
    }
    const db = () => TV().audiofx.db ? TV().audiofx.db() : 0;         // the volume kept for this channel (Channel Volume)
    function level(s, now) {
        if (!s.gain) return;
        const g = (s.v.muted ? 0 : s.v.volume) * (s.chain ? 1 : Math.pow(10, db() / 20));
        if (now) s.gain.gain.value = g; else s.gain.gain.setTargetAtTime(g, s.ctx.currentTime, 0.02);
    }
    function mode() { const m = TV().pref("nightMode"); return m === "night" || m === "voice" ? m : "off"; }
    function night(s, ramp) {
        const m = mode();
        if (!s.chain) { if (m !== "off" && s.out === 6) { const t = s.on; quiet(s); s.on = t; graph(s, t.rate || 48000); } return; }
        s.chain.set({ db: db(), mode: m }, ramp);
        const late = m !== "off" ? 0.012 : db() > 0 ? 0.006 : 0;      // each of its compressors looks 6 ms ahead
        if (late !== s.late) { s.late = late; s.media = []; s.quick = 4; }
    }
    function wire() {
        if (wired) return;
        wired = true;
        TV().onPref((k) => { if (!S || !S.on || !S.ctx) return; if (k === "audioDelay") { S.media = []; S.quick = 4; } });
    }

    /* ---------- channels and .ts films: the sound beside mpegts.js or hls.js ---------- */
    /* js/player.js: d is what plays this address, { ts: mpegts.js' player } or { hls: hls.js' }. again(): opens it anew the same way */
    const join = (a, b) => { const j = new Uint8Array(a.length + b.length); j.set(a); j.set(b, a.length); return j; };
    function stream(v, url, d, h) {
        if (!window.APLTs || !(d && (d.ts || d.hls))) return;
        const s = begin(v, url, h), T = window.APLTs;
        s.fed = new Map(); s.size = 0;
        // one frame of a stream: t in seconds on the <video>'s clock
        const frame = (k, t, b, i) => {
            if (S !== s) return;
            const l = k.f, z = l.length - 1;
            if (i.extra) { if (z >= 0) l[z].d = join(l[z].d, b); }    // more channels for the frame before it: kept with it
            else {
                if (!k.channels) { k.channels = i.channels; k.rate = i.rate; }
                let at = z + 1;
                while (at > 0 && l[at - 1].t > t - 0.005) at--;
                if (at <= z) {                                        // read again (a step back in an HLS channel): at its place
                    if (Math.abs(l[at].t - t) < 0.005) return;
                    l.splice(at, 0, { t, d: b });
                    if (s.on === k) { clearTimeout(s.again); s.again = setTimeout(() => { if (S === s) restart(s); }, 60); }
                    s.size += b.length;
                    return;
                }
                l.push({ t, d: b });
            }
            // (kept for a step back in the channel: 32 MB, about ten minutes; of one that is not heard, what is still to come)
            for (s.size += b.length; l.length > 1 && (s.size > 33554432 || (s.on !== k && l[0].t < v.currentTime - 5));) s.size -= l.shift().d.length;
            if (s.on === k && s.worker) s.worker.postMessage({ n: s.run, f: [{ t, d: b }] });
        };
        const track = (id, codec, lang) => {
            const k = { id, codec, lang: lang || "und", name: "", channels: 0, rate: 0, def: !s.fed.size, ours: true, f: [] };
            s.fed.set(id, k);
            // (said once its first frames are there, which tell the channels)
            setTimeout(() => { if (S !== s) return; say("in the stream: " + NAMES[codec] + " " + k.lang + " " + (k.channels || "?") + "ch"); decide(s); if (s.on !== k && TV().osd && TV().osd.popChanged) TV().osd.popChanged("audio"); }, 60);
            return k;
        };
        if (d.ts) {
            const E = window.mpegts.Events, langs = {}, no = {};
            d.ts.on(E.PES_PRIVATE_DATA_DESCRIPTOR, (m) => { langs[m.pid] = T.lang(m.descriptor); });
            d.ts.on(E.PES_PRIVATE_DATA_ARRIVED, (m) => {
                if (S !== s || no[m.pid] > 20) return;
                let k = s.fed.get(m.pid);
                if (!k) {                                             // (teletext, subtitles... come this way too)
                    const x = T.head(m.data, 0);
                    if (!x) { no[m.pid] = (no[m.pid] || 0) + 1; return; }
                    k = track(m.pid, x.eac3 ? "eac3" : "ac3", langs[m.pid]);
                    k.split = new T.Split((at, b, i) => frame(k, at / 90000, b, i));
                }
                k.split.push(m.data, m.pts === undefined ? undefined : m.pts * 90);
            });
            // a sound marked the American way: mpegts.js takes it for its own and drops it. Opened again with that mark changed
            s.dropped = (why) => {
                if (S !== s || s.fed.size || !/codecs=.{0,3}(ac|ec)-?3/i.test(why || "") || !(h.keys || []).length || h.keys.some(known)) return false;
                h.keys.forEach(remember);
                say("a Dolby sound the browser can't play: the stream is opened again to read it");
                setTimeout(() => { if (S === s) h.again(); }, 0);
                return true;
            };
        } else {
            const H = window.Hls.Events, zero = {};
            let ts = null, cc = 0, wait = [];
            // (the times of a stream start again from 0 every 26 h 30)
            const give = (x) => { const t = x.at / 90000 - zero[x.cc]; frame(x.k, t < v.currentTime - 47721 ? t + 8589934592 / 90000 : t, x.b, x.i); };
            const each = (t, at, b, i) => { const k = s.fed.get(t.pid) || track(t.pid, t.codec, t.lang), x = { k, at, b, i, cc }; if (zero[cc] === undefined) { if (wait.length < 4000) wait.push(x); } else give(x); };
            d.hls.on(H.INIT_PTS_FOUND, (e, m) => {
                if (m.id !== "main") return;
                zero[m.frag.cc] = m.initPTS / m.timescale;
                const l = wait; wait = [];
                l.forEach((x) => { if (zero[x.cc] === undefined) wait.push(x); else give(x); });
            });
            const tap = d.hls.config && d.hls.config.dolbyTap;
            if (tap) tap.on = (g, data) => {
                if (S !== s || g.type !== "main" || g.sn === "initSegment" || !(data instanceof ArrayBuffer)) return;
                if (!ts || cc !== g.cc) { cc = g.cc; ts = new T.Dolby({ each }); }
                ts.push(new Uint8Array(data));
            };
        }
    }
    /* hls.js' settings, with a look at each segment before it is given away. (Not for an encrypted channel: it is opened further in) */
    function hlsConfig(c) {
        const H = window.Hls, tap = c.dolbyTap = { on: null };
        if (!window.APLTs || !H.DefaultConfig || !H.DefaultConfig.loader) return c;
        c.fLoader = class extends H.DefaultConfig.loader {
            load(x, set, cb) {
                const ok = cb.onSuccess;
                super.load(x, set, Object.assign({}, cb, { onSuccess: (r, st, y, net) => { try { if (tap.on && x.frag) tap.on(x.frag, r.data); } catch (e) { tap.on = null; say("HLS: " + e.message); } ok(r, st, y, net); } }));
            }
        };
        return c;
    }
    /* mpegts.js' settings for this address: with a way to its bytes that changes the mark, when it is known to need it */
    function config(c, keys) {
        const M = window.mpegts, T = window.APLTs;
        if (!T || !M || !M.BaseLoader || !(keys || []).some(known)) return c;
        c.enableWorker = false;                                       // (a Worker can't be given a loader)
        c.customLoader = class extends M.BaseLoader {
            constructor() { super("dolby"); this._needStash = true; }
            destroy() { this.abort(); super.destroy(); }
            abort() { this.over = true; if (this.ctl) this.ctl.abort(); this._status = M.LoaderStatus.kComplete; }
            async open(src, range) {
                const L = M.LoaderStatus, ctl = this.ctl = new AbortController(), fix = new T.Rename(), from = range.from || 0;
                const fail = (code, msg) => { if (this.over) return; this._status = L.kError; if (this._onError) this._onError(code, msg); };
                this._status = L.kConnecting;
                try {
                    let r = null;
                    for (let k = 0; ; k++) {
                        r = await fetch(src.redirectedURL || src.url, { headers: from || range.to > 0 ? { Range: "bytes=" + from + "-" + (range.to > 0 ? range.to : "") } : {}, cache: "default", signal: ctl.signal });
                        // (a server that still counts the connection just closed: a little later)
                        if (r.ok || k >= 6 || ![401, 403, 429, 456, 458, 459, 461, 462, 503, 509].includes(r.status)) break;
                        await new Promise((ok) => setTimeout(ok, [250, 500, 900, 1500, 2200, 2800][k]));
                        if (this.over) return;
                    }
                    if (!r.ok) { fail("HttpStatusCodeInvalid", { code: r.status, msg: r.statusText }); return; }
                    const size = +r.headers.get("Content-Length"), rd = r.body.getReader();
                    if (size && this._onContentLengthKnown) this._onContentLengthKnown(size);
                    let n = 0;
                    const out = (b) => { if (!b.length || !this._onDataArrival) return; const at = from + n; n += b.length; this._status = L.kBuffering; this._onDataArrival(b.buffer.byteLength === b.length ? b.buffer : b.slice().buffer, at, n); };
                    for (;;) {
                        const x = await rd.read();
                        if (this.over) return;
                        if (x.done) break;
                        out(fix.push(x.value));
                    }
                    out(fix.rest());
                    if (size && n < size) { fail("EarlyEof", { code: -1, msg: "Fetch stream meet Early-EOF" }); return; }
                    this._status = L.kComplete;
                    if (this._onComplete) this._onComplete(from, from + n - 1);
                } catch (e) { fail(this._status === L.kBuffering ? "EarlyEof" : "Exception", { code: -1, msg: String(e && e.message || e) }); }
            }
        };
        return c;
    }

    /* ---------- js/player.js ---------- */
    function stop() {
        const s = S;
        if (!s) return;
        S = null;
        s.off.forEach((f) => f());
        quiet(s);
        if (s.id) B.close(s.id);
    }
    // the <video> says it can't play what the relay gives it: the file's own way again, once
    function failed(v) {
        const s = S;
        if (!s || s.v !== v || !s.id || s.fed) return false;
        fails[s.url] = (fails[s.url] || 0) + 1;
        if (v.currentTime > 0 && s.meta) return false;               // (it was playing: js/player.js opens it again, as for any other)
        say("the relay's copy does not play: the file itself");
        const at = v.currentTime;
        quiet(s); B.close(s.id); s.id = ""; s.sound = ""; s.meta = false; fails[s.url] = 2;
        put(v, s.url, at, v.playbackRate, false);
        return true;
    }
    // mpegts.js says it dropped something (js/player.js): true when it is a Dolby sound, seen to here
    function dropped(why) { return !!(S && S.dropped && S.dropped(why)); }
    /* js/player.js deskSound, 6 s of picture without a sound decoded: true when it is seen to here */
    function rescue(v) {
        const s = S;
        if (!s || s.v !== v) return false;
        if (s.fed) return !!s.on;
        if (s.on || (s.id && (!s.info || s.decided !== s.id))) return true;
        if (s.id || (fails[s.url] || 0) >= 2) return !!s.id;
        say("no sound decoded from this file: opened through the relay, to look for Dolby Digital");
        s.anyway = true;
        return reopen(s, true);
    }
    function list() { const s = S; if (s && s.fed) return [...s.fed.values()]; const i = s && (s.id ? s.info : s.side); return i && i.tracks ? i.tracks.filter((t) => t.ours) : []; }
    // as js/player.js htmlTracks gives them
    function tracks() { return list().map((t) => ({ index: OURS + t.id, type: "AUDIO", lang: t.lang === "und" ? "" : t.lang, name: t.name, codec: t.codec === "ac3" ? "ac-3" : "ec-3", channels: t.channels || "" })); }
    function current() { return S && S.on ? OURS + S.on.id : -1; }
    function select(index) {
        const s = S;
        if (!s) return false;
        if (index < OURS) { if (s.on) { quiet(s); say("the browser's own sound again"); } return false; }      // (js/player.js turns that track on)
        const t = list().filter((x) => x.id === index - OURS)[0];
        if (!t) return false;
        if (s.fed) { pick(s, t); return true; }
        (s.h.keys || []).forEach(remember);                           // (the next episodes: their Dolby tracks are listed at once)
        if (s.id) pick(s, t); else { s.want = t.id; reopen(s, true); }
        return true;
    }
    /* The Audio menu of a file that plays its own way and whose other tracks are not known: true when it can look for them.
       go: looks (the movie is opened again through the relay, where it is) */
    function more(go) {
        const s = S, can = !!s && !s.fed && !s.id && !s.side && s.meta && natives(s.v) > 0 && (fails[s.url] || 0) < 2 && /^https?:/i.test(s.url);
        if (can && go) reopen(s, true);
        return can;
    }
    // js/audiofx.js: Night Mode or the channel's volume changed
    function fx(ramp) { if (S && S.on && S.ctx && S.node) { night(S, ramp); level(S); } }
    // Stream Info
    function stats() {
        const s = S;
        return s && s.on ? { acodec: s.on.codec, channels: (s.first && s.first.channels) || s.on.channels, rate: (s.first && s.first.rate) || s.on.rate } : null;
    }
    window.APLSound = { source, stream, config, hlsConfig, dropped, stop, failed, rescue, tracks, current, select, more, stats, fx, on: () => !!(S && S.on), look: () => S };
})();

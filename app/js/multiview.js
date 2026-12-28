/* ============================================================
   multiview.js: up to 4 channels at once (TiviMate's Multiview).
   One tile is played by the main player (its reconnections, its sound on
   Samsung); the others are extra players: AVPlayStore on recent Samsung
   screens, more ExoPlayers on Android (Tiles.java), a <video> on LG and
   computers (hls.js / mpegts.js there). Whether a screen can decode several
   streams at once depends on its chip: a tile that cannot play says so.
   Arrows: choose a tile. OK: empty tile -> pick a channel; full tile ->
   its sound (the tile stays where it is). OK held: full screen, change,
   remove, the sound that follows the selection, save this multiview.
   Back: full screen on the channel you hear.
   (2.0) Saved multiviews ("Sport x4"): kept in the settings (each profile
   its own, synced with the account), opened again from a channel's menu.
   (2.3, asked on r/APLSuite) A movie or an episode in a tile too: from a
   title's menu, the player's, or Continue Watching and My List in the
   tile's list; it starts where you stopped and keeps where you are. And a
   layout with one big tile and two small ones.
   (3.3, asked on r/APLSuite) And one big with one small.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data, K = TV.KEY, B = global.APLAndroid;
    var root, slots = [null, null, null, null], players = [null, null, null, null], tiles = [], focus = 0, open = false, layout = 2;
    var main = 0;          // the tile the main player shows
    var audio = 0;         // the tile you hear
    var saved = -1;        // the saved multiview on screen (its place in the list), -1: none
    var picker = null, followTimer = null, hintUntil = 0, hintTimer = null;

    // (3.3) the layout "one big, one small": 5, as the versions before open a saved one side by side
    var PAIR = 5;
    function pairFits() { return !slots[2] && !slots[3]; }
    /* (3.6, asked on Reddit) 6: one on the whole screen, a small one on top of it, in its lower right corner. Where a video can lie
       over another one: a page's own videos (computers, browsers; on iPhone and iPad they lie over the app's player), Android from the package that has it (Tiles.java
       top). Not on a Samsung (its players' order is not said anywhere) nor an LG (one video at a time) */
    var OVER = 6;
    function overOk() { return !TV.TIZEN && !TV.WEBOS && (TV.ANDROID && !TV.IOS ? !!(B && typeof B.mvTop === "function") : true) && !!(TV.player.canMute && TV.player.canMute()); }
    function overFits() { return pairFits() && overOk(); }
    /* (3.6.2, asked on Reddit: "3.6 on my Fire TV, no small one on top") the pages are up to date, the app itself not yet: the
       layout is in the list all the same, and says how to install the new app */
    function overOld() { return TV.ANDROID && !TV.IOS && !overOk() && !!(B && typeof B.mvTop !== "function") && !!(TV.updater && TV.updater.newerApp && TV.updater.newerApp()); }
    /* (3.8.1, #223) 7: two of the same size, one above the other. On a phone, a foldable or a tablet it follows the screen as it is
       held (the others turn it sideways): upright, each is as wide as the screen */
    var STACK = 7;
    function turnPhone() { if (TV.PHONE && TV.videoTurn) TV.videoTurn(layout !== STACK); }
    // the page's size: 1920 x 1080 on a TV, the whole window on a computer of another shape (TV.player.FULL)
    function rects() {
        var F = TV.player.FULL || [0, 0, 1920, 1080], W = F[2], H = F[3], w = Math.round(W / 2), h = Math.round(H / 2);
        if (layout === 2) return [[0, Math.round(H / 4), w, h], [w, Math.round(H / 4), W - w, h]];
        if (layout === STACK) {
            var F2 = TV.PORTRAIT ? TV.safe : { top: 0, bottom: 0 }, room = H - F2.top - F2.bottom, sw = Math.min(W, Math.floor(room / 2 * 16 / 9)), sh2 = Math.round(sw * 9 / 16), sx = Math.round((W - sw) / 2), sy = F2.top + Math.round((room - sh2 * 2) / 2);
            return [[sx, sy, sw, sh2], [sx, sy + sh2, sw, sh2]];
        }
        // (3.3) one big tile on the left (three quarters), one small one on the right, their lower edges on one line
        if (layout === PAIR) { var pw = Math.round(W * 3 / 4), ph = Math.round(H * 3 / 4), pt = Math.round((H - ph) / 2), qh = Math.round(H / 4); return [[0, pt, pw, ph], [pw, pt + ph - qh, W - pw, qh]]; }
        if (layout === OVER) { var ow = Math.round(W * 0.3), oh = Math.round(ow * 9 / 16), gap = Math.round(W / 48); return [[0, 0, W, H], [W - ow - gap, H - oh - gap, ow, oh]]; }
        // (2.3) one big tile on the left (two thirds), two small ones on the right, one above the other
        if (layout === 3) { var bw = Math.round(W * 2 / 3), bh = Math.round(H * 2 / 3), t = Math.round((H - bh) / 2), sh = Math.round(bh / 2); return [[0, t, bw, bh], [bw, t, W - bw, sh], [bw, t + sh, W - bw, bh - sh]]; }
        return [[0, 0, w, h], [w, 0, W - w, h], [0, h, w, H - h], [w, h, W - w, H - h]];
    }
    function nameOf(s) { return s.label || (s.vod ? vodName(s.vod) : TV.chTitle(s.ch)); }
    /* ---------- (2.3) a movie or an episode in a tile: { vod: { item, ep, url, want: { id } | { s, e } }, pos, dur } ---------- */
    function epLabel(ep) { return T("S{s} E{e}", { s: ep.season, e: ep.episode }); }
    function epLine(ep) { return epLabel(ep) + ((ep._name || ep.title) ? " · " + (ep._name || ep.title) : ""); }      // as js/detail.js playEp
    function vodName(v) { return (v.item.title || v.item.name || "") + (v.ep ? "  ·  " + epLabel(v.ep) : ""); }
    // the episode: the one asked for (a saved multiview, Continue Watching), else the one you are on, else the first not watched
    function episodeOf(v) {
        if (v.ep) return Promise.resolve(v.ep);
        return D.seriesInfo(v.item).then(function (info) {
            var all = [], w = v.want || {}, r = D.resumeOf(v.item.id), hit = null;
            Object.keys((info && info.seasons) || {}).sort(function (a, b) { return a - b; }).forEach(function (k) { all = all.concat(info.seasons[k] || []); });
            all.forEach(function (e) { if (!hit && e && ((w.id && String(e.id) === String(w.id)) || (w.s !== undefined && +e.season === +w.s && +e.episode === +w.e))) hit = e; });
            if (!hit && !v.want && r && r.ep) all.forEach(function (e) { if (!hit && String(e.id) === String(r.ep)) hit = e; });
            if (!hit && !v.want) hit = all.filter(function (e) { return !D.watched(v.item, e); })[0] || all[0] || null;
            if (hit) v.ep = hit;
            return hit;
        });
    }
    // where it starts: where you are in this tile, else the resume point (a minute in at least, not finished)
    function startOf(s) {
        if (s.pos > 0) return s.pos;
        var v = s.vod, r = D.resumeOf(v.ep ? v.item.id + "|" + v.ep.id : v.item.id);
        return v.start > 0 ? v.start : r && !r.done && r.pos > D.BEGUN ? r.pos : 0;
    }
    // a portal's, a media server's, a Stremio title's or a public domain movie's real link (the main player asks it itself)
    function realUrl(url) {
        var via = /^stalker:/.test(url) ? TV.stalker : /^media:/.test(url) ? TV.media : /^stremio:/.test(url) ? TV.stremio : /^free:/.test(url) ? TV.freeFilms : null;
        return via ? via.resolve(url) : Promise.resolve(url);
    }
    // where a tile's video is now (the extra players that can tell), kept on the tile before it stops or moves
    function keepPlace(i) {
        var s = slots[i], x = players[i];
        if (!s || !s.vod || !s.on) return;
        var p = i === main ? TV.player.position() : x && x.pos ? x.pos() : 0, d = i === main ? TV.player.duration() : x && x.dur ? x.dur() : 0;
        if (p > 0) s.pos = p;
        if (d > 0) s.dur = d;
    }
    // its resume point, as the player keeps it (js/osd.js save): finished, the episode only gets its tick
    function saveVod(s) {
        var v = s && s.vod;
        if (!v || !v.ep && v.item.kind !== "movie" || !(s.pos > 5) || !s.dur) return;
        var it = v.item, ep = v.ep, done = D.finished(s.pos, s.dur, !ep), key = ep ? it.id + "|" + ep.id : it.id;
        D.setResume(key, done ? { pos: s.dur, dur: s.dur, item: it.id, ep: ep ? ep.id : null, done: true } : { pos: s.pos, dur: s.dur, item: it.id, ep: ep ? ep.id : null, epLabel: ep ? epLine(ep) : it.year ? String(it.year) : "" });
        if (ep && !done) D.setResume(it.id, { pos: s.pos, dur: s.dur, item: it.id, ep: ep.id, epLabel: epLine(ep), series: true });
    }
    function firstFull(not) { for (var i = 0; i < 4; i++) if (slots[i] && i !== not) return i; return -1; }

    /* ---------- extra players ---------- */
    function Extra(i) { this.i = i; this.kind = ""; this.p = null; this.v = null; this.obj = null; this.h = null; }
    // (2.3) o: { start (s), vod } for a movie or an episode (live otherwise)
    Extra.prototype.play = function (url, r, onErr, o) {
        this.stop();
        o = o || {};
        var store = global.webapis && global.webapis.avplaystore;
        var self = this;
        if (store && store.getPlayer && !TV.PREVIEW) {
            try {
                this.obj = el("object"); this.obj.type = "application/avplayer";
                this.obj.style.cssText = "position:fixed;left:0;top:0;width:1920px;height:1080px";
                TV.$("mv").appendChild(this.obj);
                this.p = store.getPlayer();
                this.p.open(url);
                this.p.setListener({ onerror: function (e) { TV.log("multiview extra error " + e); onErr(String(e)); }, onbufferingstart: function () {}, onbufferingcomplete: function () {} });
                var at = TV.margins ? TV.margins.rect(r, TV.player.FULL) : r;        // (2.3) inside the margins (js/margins.js)
                this.p.setDisplayRect(at[0], at[1], at[2], at[3]);
                this.p.prepareAsync(function () { try { if (o.start > 0) self.p.seekTo(Math.floor(o.start * 1000), function () {}, function () {}); self.p.play(); } catch (e) { onErr(e.message); } }, function (e) { TV.log("multiview extra prepare " + (e && e.name)); onErr(String(e && e.name || e)); });
                this.kind = "store";
                TV.log("multiview: tile " + this.i + " with AVPlayStore");
                return;
            } catch (e) { TV.log("avplaystore unavailable: " + e.message); this.stop(); }
        }
        // (2.0) Android: one more ExoPlayer under the page (an HTML <video> there reads no MPEG-TS)
        if (TV.ANDROID && B && B.mvPlay) {
            this.onErr = onErr;
            this.kind = "native";
            this.at = r;
            // an older package cannot move a tile (place, below): it is given again, and starts again
            this.again = B.mvPlace ? null : function (q) { try { if (o.vod && B.mvPlayAt) B.mvPlayAt(self.i, String(url), q[0], q[1], q[2], q[3], self.pos() || o.start || 0); else B.mvPlay(self.i, String(url), q[0], q[1], q[2], q[3]); } catch (e) {} };
            // (2.3) a movie: from where you stopped (an older app without it: from the beginning)
            try { if (B.mvTop) B.mvTop(this.i, !!o.top); } catch (e) {}            // (3.6) before it is made: over the main video
            try { if (o.vod && B.mvPlayAt) B.mvPlayAt(this.i, String(url), r[0], r[1], r[2], r[3], o.start || 0); else B.mvPlay(this.i, String(url), r[0], r[1], r[2], r[3]); } catch (e) { onErr(e.message); }
            TV.log("multiview: tile " + this.i + " with ExoPlayer");
            return;
        }
        var v = this.v = el("video", "pvideo");
        v.muted = true; v.autoplay = true;
        v.style.left = r[0] + "px"; v.style.top = r[1] + "px"; v.style.width = r[2] + "px"; v.style.height = r[3] + "px";
        TV.$("mv").appendChild(v);
        if (o.top) v.className += " is-top";
        v.addEventListener("error", function () { onErr("video " + (v.error && v.error.code)); });
        // the same ways in as the main player: hls.js and mpegts.js on a computer, LG's adaptive options
        if (TV.player.attach) this.h = TV.player.attach(v, url, { live: !o.vod, small: true, start: o.start || 0 }, onErr);
        else v.src = url;
        // (2.3) a movie: where you stopped, once it knows its length
        if (o.start > 0) v.addEventListener("loadedmetadata", function at() { v.removeEventListener("loadedmetadata", at); try { if (v.currentTime < o.start - 5) v.currentTime = o.start; } catch (e) {} });
        var pr = v.play(); if (pr && pr.catch) pr.catch(function (e) { if (e && e.name !== "AbortError") onErr(e.message); });
        // (2.0) LG plays one video at a time: the new one pauses the other without an error (seen on a G5), and the
        // tile stayed black without a word. This tile says so and the channel already there goes on.
        if (TV.WEBOS) {
            var mainOn = TV.player.state() === "PLAYING";
            var lost = function () { if (self.v !== v) return; self.stop(); try { TV.player.resume(); } catch (e) {} onErr("one video at a time"); };
            v.addEventListener("playing", function first() {
                v.removeEventListener("playing", first);
                setTimeout(function () { if (mainOn && TV.player.state() === "PAUSED") lost(); }, 800);
                v.addEventListener("pause", function () { if (open) lost(); });           // the main player started after it
            });
        }
        this.kind = "video";
        TV.log("multiview: tile " + this.i + " with <video>");
    };
    /* the window changed size (a computer), or the phone turned: the same tile, elsewhere. (3.6) On an Android phone held upright,
       the first places were the upright page's, and the other videos stayed there once the page had turned */
    Extra.prototype.place = function (r) {
        var self = this;
        if (this.v) { this.v.style.left = r[0] + "px"; this.v.style.top = r[1] + "px"; this.v.style.width = r[2] + "px"; this.v.style.height = r[3] + "px"; }
        else if (this.p) { var at = TV.margins ? TV.margins.rect(r, TV.player.FULL) : r; try { this.p.setDisplayRect(at[0], at[1], at[2], at[3]); } catch (e) {} }
        else if (this.kind === "native" && String(this.at) !== String(r)) {
            this.at = r;
            // (its view has its new width a little after the page: Tiles.java place)
            if (this.again) setTimeout(function () { if (self.kind === "native" && self.at === r && self.again) self.again(r); }, 700); else try { B.mvPlace(this.i, r[0], r[1], r[2], r[3]); } catch (e) {}
        }
    };
    // (2.3) where its video is and how long it is, in seconds (0: it cannot tell)
    Extra.prototype.pos = function () { try { return this.v ? this.v.currentTime : this.p ? this.p.getCurrentTime() / 1000 : this.kind === "native" && B.mvPos ? B.mvPos(this.i) : 0; } catch (e) { return 0; } };
    Extra.prototype.dur = function () { try { var d = this.v ? this.v.duration : this.p ? this.p.getDuration() / 1000 : this.kind === "native" && B.mvDur ? B.mvDur(this.i) : 0; return isFinite(d) ? d : 0; } catch (e) { return 0; } };
    // whether this tile can give its sound without starting again (Samsung's extra players stay silent)
    Extra.prototype.canSound = function () { return this.kind === "video" || this.kind === "native"; };
    Extra.prototype.sound = function (on) {
        if (this.kind === "video" && this.v) this.v.muted = !on;
        else if (this.kind === "native") { try { B.mvVolume(this.i, !!on); } catch (e) {} }
    };
    Extra.prototype.stop = function () {
        if (this.p) { try { this.p.stop(); } catch (e) {} try { this.p.close(); } catch (e) {} this.p = null; }
        if (this.obj && this.obj.parentNode) this.obj.parentNode.removeChild(this.obj);
        if (this.kind === "native") { try { B.mvStop(this.i); } catch (e) {} }
        if (this.h) { TV.player.detach(this.h); this.h = null; }
        if (this.v) { try { this.v.pause(); this.v.removeAttribute("src"); while (this.v.firstChild) this.v.removeChild(this.v.firstChild); this.v.load(); } catch (e) {} if (this.v.parentNode) this.v.parentNode.removeChild(this.v); this.v = null; }
        this.obj = null; this.kind = ""; this.onErr = null; this.again = null;
    };

    /* ---------- tiles ---------- */
    /* (3.6) the list of channels open over the tiles stays: drawn again 6 s after Multiview opened (its hint goes), or
       when a tile failed, the tiles took the list away with them, and its keys stayed there for nothing to see */
    var listBox = null;
    /* (3.6.2, asked on r/APLSuite) Names on the Videos off (the menu's): a few seconds after a choice, then the videos alone.
       A drawing that changes nothing (the hint gone) does not bring them back. */
    var namesTimer = null, namesOf = "";
    function showNames() {
        clearTimeout(namesTimer);
        if (!root) return;
        root.classList.remove("is-bare");
        if (TV.pref("mvNames") === false) namesTimer = setTimeout(function () { if (root) root.classList.add("is-bare"); }, 4000);
    }
    function draw() {
        if (!root) return;
        var what = [layout, focus, audio].concat(slots.map(function (s) { return s ? nameOf(s) : ""; })).join("|");
        if (what !== namesOf) { namesOf = what; showNames(); }
        for (var n = root.lastChild, p; n; n = p) { p = n.previousSibling; if (n !== listBox) root.removeChild(n); }
        if (listBox && listBox.parentNode !== root) listBox = null;
        tiles = [];
        var rs = rects();
        rs.forEach(function (r, i) {
            var s = slots[i];
            var t = el("div", "mvt" + (s && i === audio ? " is-audio" : "") + (layout === OVER && i ? " is-top" : "") + (s && s.err ? " is-err" : ""));
            t.style.left = r[0] + "px"; t.style.top = r[1] + "px"; t.style.width = r[2] + "px"; t.style.height = r[3] + "px";
            t.setAttribute("data-i", String(i));
            if (!s) t.innerHTML = "<div class='mvt__empty'><div class='mvt__plus'>" + TV.icon("plus", 44) + "</div><span>" + esc(T("Add a channel or a video")) + "</span></div>";
            else {
                t.innerHTML = "<div class='mvt__label'><span class='mvt__audio'>" + TV.icon("speaker", 22) + "</span><span>" + esc(nameOf(s)) + "</span></div>" +
                    (s.err ? "<div class='mvt__err'>" + esc(s.vod ? T("This screen cannot play one more video at once.") : T("This screen cannot play one more channel at once.")) + "</div>" : "");
            }
            if (i === focus) t.classList.add("is-focused");
            root.insertBefore(t, listBox);
            tiles.push(t);
        });
        screen.tiles = tiles; screen.index = focus;          // a tap or a held finger on a tile (js/touch.js byTile)
        // the keys' hint for a few seconds (it would cover the bottom tiles' names)
        if (Date.now() > hintUntil || listBox) return;
        // (3.6) tiles down to the bottom (four, one big and two small): at the top, it was over a tile's name
        var low = rs.some(function (r) { return r[1] + r[3] > (TV.player.FULL || [0, 0, 0, 1080])[3] - 60; });
        var name = saved >= 0 && list()[saved] ? list()[saved].name : "";
        root.insertBefore(el("div", "mvui__hint" + (low ? " is-top" : ""), (name ? "<b>" + esc(name) + "</b> · " : "") + esc(T("OK: sound or add · Hold OK: options · Back: full screen"))), listBox);
    }
    function start(i) {
        var s = slots[i], r = rects()[i];
        if (!s) return;
        s.err = false;
        if (s.vod) { startVod(i, s, r); return; }
        if (i === main) {
            TV.player.play(D.streamUrl(s.ch), { live: true, rect: r, onError: function (e) { TV.log("multiview main: " + e); } });
            D.pushRecent(s.ch.id);
        } else {
            players[i] = players[i] || new Extra(i);
            players[i].play(D.streamUrl(s.ch), r, function (e) { TV.log("multiview tile " + i + ": " + e); if (slots[i] === s && !s.err) { s.err = true; draw(); } }, { top: layout === OVER });
        }
    }
    /* (2.3) a movie or an episode: its episode found first (a series), then the main player (it asks the real link itself)
       or an extra one (asked here); a tile changed meanwhile is left alone */
    function startVod(i, s, r) {
        var v = s.vod;
        s.on = false;
        (v.item.kind === "series" ? episodeOf(v) : Promise.resolve(null)).then(function (ep) {
            if (slots[i] !== s || !open) return;
            if (v.item.kind === "series" && !ep) { TV.toast(T("This episode is no longer in your playlist."), true); remove(i); return; }
            draw();
            var url = v.url || D.vodUrl(v.item, ep || undefined), at = startOf(s);
            if (!url) { s.err = true; draw(); return; }
            if (i === main) {
                TV.player.play(url, { live: false, start: at, rect: r, onError: function (e) { TV.log("multiview main: " + e); },
                    onPlaying: function () { if (slots[i] === s) s.on = true; } });
                return;
            }
            realUrl(url).then(function (real) {
                if (slots[i] !== s || !open || i === main) return;
                players[i] = players[i] || new Extra(i);
                players[i].play(real, r, function (e) { TV.log("multiview tile " + i + ": " + e); if (slots[i] === s && !s.err) { s.err = true; draw(); } }, { vod: true, start: at, top: layout === OVER });
                s.on = true;
                applySound();
            }, function (e) { TV.log("multiview tile " + i + ": " + e.message); if (slots[i] === s && !s.err) { s.err = true; draw(); } });
        }, function () { if (slots[i] === s) { s.err = true; draw(); } });
    }
    // who you hear: the main player and the extra players that have a switch for it
    function applySound() {
        if (TV.player.canMute && TV.player.canMute()) TV.player.setMuted(audio !== main);
        for (var i = 0; i < 4; i++) if (players[i] && i !== main) players[i].sound(i === audio);
    }
    function restartAll() {
        for (var k = 0; k < 4; k++) keepPlace(k);              // (2.3) a movie starts again where it was
        for (var i = 0; i < 4; i++) if (players[i]) players[i].stop();
        TV.player.stop();
        var n = rects().length;
        if (!slots[main] || main >= n) main = Math.max(0, firstFull(-1));
        if (layout === OVER && slots[0]) main = 0;             // (3.6) the main player below, the extra one on top
        if (!slots[audio] || audio >= n) audio = main;
        if (audio !== main && !(TV.player.canMute && TV.player.canMute())) audio = main;
        slots.forEach(function (c, i) { if (c && i < n) start(i); });
        applySound();
    }
    /* The sound to tile k; the tile stays where it is. Where the players have a sound switch it moves at once;
       on Samsung (only the main player is heard) the main player takes that tile and the old one becomes a silent
       tile: those two start again, the others go on. */
    function giveSound(k) {
        var s = slots[k];
        if (!s || k === audio) return;
        var x = players[k], canMain = TV.player.canMute && TV.player.canMute();
        if (k === main || (canMain && x && x.canSound())) { audio = k; applySound(); draw(); TV.log("multiview: sound on tile " + k); return; }
        var old = main;
        keepPlace(k); keepPlace(old);                          // (2.3) the two movies go on where they were
        if (x) x.stop();
        TV.player.stop();
        main = k; audio = k;
        start(k); start(old);
        applySound();
        draw();
        TV.log("multiview: sound on tile " + k + " (the main player moved there)");
    }
    function followSoon() {
        clearTimeout(followTimer);
        if (!TV.pref("mvFollow")) return;
        followTimer = setTimeout(function () { if (open && !picker && slots[focus]) giveSound(focus); }, 700);
    }
    function setLayout() {
        var n = slots.filter(Boolean).length, before = layout;
        if (layout === 3 && !slots[3]) return false;          // (2.3) one big, two small: kept while it holds them
        if ((layout === PAIR || layout === STACK) && pairFits()) return false;
        if (layout === OVER && overFits()) {                  // its small one alone: the whole screen for it
            if (!slots[0] && slots[1]) { slots[0] = slots[1]; slots[1] = null; slots[0].on = false; audio = main = 0; return true; }
            return false;
        }
        layout = n > 2 || (slots[2] || slots[3]) ? 4 : 2;
        return before !== layout;
    }

    // channels, or { ch, label } (a match from Sports: its teams before the channel)
    function slotOf(x) { return !x ? null : x.vod ? { vod: x.vod, label: "", err: false } : x.ch ? { ch: x.ch, label: x.label || "", err: false } : { ch: x, label: "", err: false }; }
    function openMv(chans, o) {
        o = o || {};
        if (!root) root = TV.$("mvui");
        TV.osd.close();
        slots = [null, null, null, null];
        (chans || []).slice(0, 4).forEach(function (c, i) { slots[i] = slotOf(c); });
        saved = o.saved >= 0 ? o.saved : -1;
        audio = o.audio >= 0 && slots[o.audio] ? o.audio : Math.max(0, firstFull(-1));
        main = audio;
        // one channel: the empty tile beside it, to add another
        focus = firstFull(audio) >= 0 ? audio : audio === 0 ? 1 : 0;
        layout = o.layout === 4 || (o.layout === 3 && !slots[3]) || ((o.layout === PAIR || o.layout === STACK) && pairFits()) || (o.layout === OVER && overFits()) ? o.layout : 2;
        if (layout === 2) setLayout();
        turnPhone();                                         // (2.0) sideways on a phone (js/core.js)
        open = true;
        hintUntil = Date.now() + 6000;
        clearTimeout(hintTimer);
        hintTimer = setTimeout(function () { if (open) draw(); }, 6100);
        root.classList.add("is-on");
        document.body.classList.add("is-fullscreen");
        TV.pushNav(screen);
        draw();
        restartAll();
    }
    function closeMv(toFull, at) {
        // (2.3) the movies and episodes keep where you are (Continue Watching)
        for (var k = 0; k < 4; k++) { keepPlace(k); saveVod(slots[k]); }
        D.resumeChanged();
        open = false;
        if (picker) picker.close();                // (3.6) closed with its list open (another page asked for): the list too
        clearTimeout(followTimer); clearTimeout(namesTimer); namesOf = "";
        if (!toFull && TV.PHONE && TV.videoTurn) TV.videoTurn(false);
        for (var i = 0; i < 4; i++) if (players[i]) players[i].stop();
        if (TV.player.setMuted) TV.player.setMuted(false);
        root.classList.remove("is-on");
        document.body.classList.remove("is-fullscreen");
        TV.popNav(screen);
        var keep = slots[at >= 0 ? at : audio] || slots[main];
        // (2.3) a movie or an episode: on in the player, where it was
        if (toFull && keep && keep.vod) { TV.player.stop(); if (keep.vod.ep) TV.detail.playVersion(keep.vod.item, keep.vod.ep, keep.pos || startOf(keep)); else TV.detail.play(keep.vod.item, keep.pos || startOf(keep)); }
        else if (toFull && keep) { TV.player.stop(); TV.live.play(keep.ch); }
        else { TV.player.stop(); if (TV.shell) TV.shell.refreshView(); }
    }

    /* ---------- saved multiviews ---------- */
    function list() { var l = TV.pref("mvSaved"); return Array.isArray(l) ? l : []; }
    function store(l) { TV.setPref("mvSaved", l.slice(0, 12)); }
    function entryOf(s) {
        if (s && s.vod) return { vod: D.titleRef(s.vod.item), ep: s.vod.ep ? { id: s.vod.ep.id, s: s.vod.ep.season, e: s.vod.ep.episode } : null, name: nameOf(s) };   // (2.3)
        return s ? { id: s.ch.id, key: s.ch.key || "", name: s.ch.name, label: s.label || "" } : null;
    }
    // a channel saved on this screen or another one (ids change with the playlist: then its name in its language)
    function findCh(e) {
        if (!e) return null;
        var ch = D.channel(e.id);
        if (ch) return ch;
        if (!e.key && !e.name) return null;
        var all = D.channelsIn("all"), best = null;
        for (var i = 0; i < all.length; i++) {
            var c = all[i];
            if (e.key && c.key === e.key) { if (c.name === e.name) return c; best = best || c; }
            else if (!best && !e.key && c.name === e.name) best = c;
        }
        return best;
    }
    // "Sport x4" when the channels share a category, else their names
    function autoName() {
        var full = slots.filter(Boolean), cat = D.catalog(), cats = {}, c0 = full[0] && full[0].ch && full[0].ch.cat;
        if (cat) cat.live.cats.forEach(function (c) { cats[c.id] = c.name; });
        if (full.length > 1 && c0 && cats[c0] && full.every(function (s) { return s.ch && s.ch.cat === c0; }))
            return String(cats[c0]).replace(/^[A-Z]{2,3}\s*[|:\-]\s*/, "").trim() + " x" + full.length;
        var names = full.map(function (s) { return s.ch ? s.ch.name : s.vod.item.title || s.vod.item.name; });
        return names.slice(0, 2).join(" + ") + (names.length > 2 ? " +" + (names.length - 2) : "");
    }
    function snapshot(name) { return { name: name, n: layout, audio: audio, chans: slots.map(entryOf) }; }
    function saveNew() {
        TV.prompt({ title: T("Save This Multiview"), value: autoName(), placeholder: autoName(), onDone: function (v) {
            var name = String(v || "").trim() || autoName(), l = list().slice();
            l.unshift(snapshot(name));
            store(l);
            saved = 0;
            draw();
            TV.toast(T("“{name}” saved: open it from a channel's menu (hold OK)", { name: name }));
        } });
    }
    function update() {
        var l = list().slice(), cur = l[saved];
        if (!cur) return;
        l[saved] = snapshot(cur.name);
        store(l);
        TV.toast(T("“{name}” updated", { name: cur.name }));
    }
    function rename() {
        var l = list().slice(), cur = l[saved];
        if (!cur) return;
        TV.prompt({ title: T("Rename"), value: cur.name, placeholder: cur.name, onDone: function (v) {
            var name = String(v || "").trim();
            if (!name) return;
            l[saved] = Object.assign({}, cur, { name: name });
            store(l); draw();
        } });
    }
    function forget(i) {
        var l = list().slice(), cur = l[i];
        if (!cur) return;
        l.splice(i, 1);
        store(l);
        if (saved === i) saved = -1; else if (saved > i) saved--;
        if (open) draw();
        TV.toast(T("“{name}” deleted", { name: cur.name }));
    }
    function openSaved(i, before) {
        var cur = list()[i];
        if (!cur) return;
        var chans = (cur.chans || []).map(function (e) {
            if (e && e.vod) { var it = D.fromRef(e.vod); return it ? { vod: { item: it, want: e.ep || null } } : null; }        // (2.3)
            var ch = findCh(e); return ch ? { ch: ch, label: e.label || "" } : null;
        });
        var found = chans.filter(Boolean).length, wanted = (cur.chans || []).filter(Boolean).length;
        if (!found) { TV.toast(T("None of these channels is in your lists now."), true); return; }
        if (before) before();
        openMv(chans, { saved: i, layout: cur.n, audio: cur.audio });     // the tiles where they were saved (an empty one stays empty)
        if (found < wanted) TV.toast(T("{n} of its channels are not in your lists now.", { n: wanted - found }));
    }
    /* A channel's menu (Live TV, the Guide, Home, the player): Watch in Multiview, and the saved ones */
    function items(ch, before) {
        var out = [{ label: T("Watch in Multiview"), icon: "grid", run: function () { if (before) before(); openMv([ch]); } }];
        var l = list();
        if (l.length) out.push({ label: T("Saved Multiviews"), icon: "grid", run: function () {
            TV.menu(T("Saved Multiviews"), l.map(function (s, i) {
                var n = (s.chans || []).filter(Boolean).length;
                return { label: s.name + "  ·  " + (n > 1 ? T("{n} channels", { n: n }) : T("1 channel")), icon: "grid", run: function () { openSaved(i, before); } };
            }).concat([{ label: T("Delete a Saved Multiview"), icon: "trash", danger: true, run: function () {
                TV.menu(T("Delete a Saved Multiview"), list().map(function (s, i) { return { label: s.name, icon: "trash", danger: true, run: function () { forget(i); } }; }));
            } }]));
        } });
        return out;
    }

    /* (2.3) A movie's or a series' menu (OK held on a title, the player's menu): Watch in Multiview. A series: the
       episode given (the player's, the page's), else the one you are on, else the first one not watched. */
    function titleItem(it, o, before) {
        if (!it || (it.kind !== "movie" && it.kind !== "series") || /^(rec|replay):/.test(String(it.id))) return null;
        o = o || {};
        return { label: T("Watch in Multiview"), icon: "grid", run: function () {
            if (before) before();
            openMv([{ vod: { item: it, ep: o.ep || null, url: o.url || "", start: o.start || 0, want: o.want || null } }]);
        } };
    }

    /* ---------- channel picker ---------- */
    /* (2.1.3, asked on Reddit) every channel: ◀ ▶ go through your favorites and recent ones, the category you were in,
       all channels, then each category (it was only the favorites, the recent ones and one category: a short list) */
    function pick(i) {
        var seen = {}, mine = [], ms = {}, catalog = D.catalog(), adult = TV.pref("showAdult"), cur = TV.pref("liveCat");
        slots.forEach(function (s, k) { if (s && k !== i) seen[s.vod ? s.vod.item.id : s.ch.id] = 1; });      // not one already on screen
        D.favChannels().concat(D.recentChannels()).forEach(function (c) { if (!ms[c.id] && !c.own) { ms[c.id] = 1; mine.push(c); } });
        var cats = (catalog ? catalog.live.cats : []).filter(function (c) { return (adult || !c.adult) && !c.off; });
        var curCat = cats.filter(function (c) { return c.id === cur; })[0], groups = [];
        if (mine.length) groups.push({ name: T("Favorites and Recent"), list: mine });
        /* (2.3) next to the channels: Continue Watching (where you are) and My List (a series: the episode you are on) */
        var cw = D.continueWatching().map(function (x) {
            var r = x.resume || {}, it = x.item;
            return { id: it.id, vod: { item: it, want: it.kind === "series" && r.ep ? { id: r.ep } : null, start: r.upNext ? 0 : r.pos || 0 }, sub: it.kind === "series" ? r.epLabel || "" : T("{n} min left", { n: Math.max(1, Math.round(((r.dur || 0) - (r.pos || 0)) / 60)) }) };
        });
        var ml = D.itemsIn("movies", "mylist").concat(D.itemsIn("series", "mylist")).map(function (it) { return { id: it.id, vod: { item: it }, sub: it.kind === "series" ? T("Series") : it.year ? String(it.year) : "" }; });
        if (cw.length) groups.push({ name: T("Continue Watching"), list: cw });
        if (ml.length) groups.push({ name: T("My List"), list: ml });
        if (curCat) groups.push({ name: curCat.name, id: curCat.id });
        groups.push({ name: T("All Channels"), id: "all" });
        cats.forEach(function (c) { if (c !== curCat) groups.push({ name: c.name, id: c.id }); });
        var gi = 0, items = [];
        function itemsOf(g) { return (g.list || D.channelsIn(g.id)).filter(function (c) { return !seen[c.id]; }); }
        var box = el("div", "osd__list");
        // pointer-events: a finger reaches its lines (on a phone they were under the tile behind, and a tap chose nothing)
        var ri = rects()[i], W = (TV.player.FULL || [0, 0, 1920])[2], right = !!ri && ri[0] + ri[2] / 2 > W / 2;
        box.style.cssText = "opacity:1;transform:none;z-index:5;pointer-events:auto;left:" + (right ? 1160 : 40) + "px";
        if (right === !!TV.RTL) box.className += " is-start";          // (3.6) where Back is: it goes beside the list (js/touch.js)
        var head = el("div", "osd__listhead");
        box.appendChild(head);
        var clip = el("div", "osd__listclip");
        box.appendChild(clip);
        root.appendChild(box);
        listBox = box;
        var hint = root.querySelector(".mvui__hint");
        if (hint) root.removeChild(hint);
        var vl = new TV.VList({ clip: clip, rowH: 100, viewH: clip.clientHeight > 900 ? clip.clientHeight : 880, render: function (c) {
            // (2.3) a movie or a series: its picture, its name, where you are
            if (c.vod) {
                var rv = el("div", "crow"), pic = el("div", "crow__logo crow__logo--pic"), it = c.vod.item, u = it.backdrop || it.poster;
                if (u) pic.style.backgroundImage = TV.cssUrl(u);
                else if (TV.meta.enabled()) TV.meta.want(it, function (m) { var p = m && (m.backdrop || m.poster); if (p) pic.style.backgroundImage = TV.cssUrl(TV.sized(p, "w342")); });
                rv.appendChild(el("div", "crow__num", TV.icon(it.kind === "series" ? "tv" : "film", 24))); rv.appendChild(pic);
                rv.appendChild(el("div", "crow__txt", "<div class='crow__name'>" + esc(it.title || it.name || "") + "</div><div class='crow__prog'>" + (c.sub ? esc(c.sub) : "&nbsp;") + "</div>"));
                return rv;
            }
            var r = el("div", "crow"), logo = el("div", "crow__logo"); TV.logoBox(logo, c);
            if (TV.chNum(c)) r.appendChild(el("div", "crow__num", TV.chNum(c)));
            r.appendChild(logo);
            var n = TV.epg.now(c);
            r.appendChild(el("div", "crow__txt", "<div class='crow__name'>" + esc(c.name) + "</div><div class='crow__prog'>" + (n && n.cur ? esc(n.cur[2]) : "&nbsp;") + "</div>"));
            return r;
        } });
        function show() {
            var g = groups[gi];
            items = itemsOf(g);
            /* (3.6, asked on Reddit, an iPad) the finger and the mouse: the list before, the list's name (all of them in a
               menu), the list after. They were drawn arrows, for the remote's Left and Right: nothing answered a tap */
            if ((TV.TOUCH || TV.DESKTOP || TV.WEB) && groups.length > 1) {
                head.innerHTML = "<div class='mvh mvh--prev' data-step='-1'>" + TV.icon("chevron", 26) + "</div><div class='mvh mvh--name'><b>" + esc(g.name) + "</b></div><div class='mvh' data-step='1'>" + TV.icon("chevron", 26) + "</div><small>" + items.length + "</small>";
                vl.set(items, 0);
                return;
            }
            head.innerHTML = "<span>" + esc(T("Add a channel or a video")) + "</span><em>" + (groups.length > 1 ? "◀ " : "") + esc(g.name) + (groups.length > 1 ? " ▶" : "") + "</em><small>" + items.length + "</small>";
            vl.set(items, 0);
        }
        show(); vl.setActive(true);
        function step(n) { gi = (gi + n + groups.length) % groups.length; TV.sound.tick(); show(); }
        function chooseList() { TV.menu(T("Add a channel or a video"), groups.map(function (g, n) { return { label: g.name, check: n === gi, focus: n === gi, run: function () { gi = n; show(); } }; })); }
        var hit = null;                         // (3.6) what of the head a tap is on (js/touch.js), pressed by its OK
        picker = {
            pointAt: function (t, click) { hit = null; if (!t.classList.contains("mvh")) return false; if (click) hit = t; return true; },
            close: function () { done(null); },
            swipe: function (n) { if (groups.length > 1) step(n); return true; },          // a finger to the side: the list after or before
            key: function (code) {
                hit = null;
                if (code === K.UP) vl.move(-1); else if (code === K.DOWN) vl.move(1);
                else if ((code === K.LEFT || code === K.RIGHT) && groups.length > 1) step(code === K.LEFT ? -1 : 1);
                else if (TV.isBack(code)) done(null);
            },
            ok: function () {
                var h = hit; hit = null;
                if (!h) { done(vl.current()); return; }
                if (h.getAttribute("data-step")) step(+h.getAttribute("data-step")); else chooseList();
            }
        };
        function done(c) {
            TV.popNav(picker); picker = null; listBox = null;
            if (box.parentNode) box.parentNode.removeChild(box);
            if (!c) return;
            var was = slots[i];
            if (was && was.vod) { keepPlace(i); saveVod(was); }          // (2.3) the movie it replaces keeps where it was
            slots[i] = slotOf(c.vod ? { vod: { item: c.vod.item, want: c.vod.want || null, start: c.vod.start || 0 } } : c);
            if (!was && firstFull(i) < 0) { main = i; audio = i; }      // the only channel: the main player, heard
            if (setLayout()) { draw(); restartAll(); return; }
            if (players[i]) players[i].stop();
            if (i === main) TV.player.stop();
            draw(); start(i); applySound();
        }
        TV.pushNav(picker);
    }
    function remove(i) {
        keepPlace(i); saveVod(slots[i]);                       // (2.3)
        if (players[i]) players[i].stop();
        slots[i] = null;
        if (i === main) { TV.player.stop(); main = Math.max(0, firstFull(-1)); audio = main; }
        else if (i === audio) audio = main;
        if (!slots.some(Boolean)) { closeMv(false); return; }
        setLayout(); draw(); restartAll();
    }

    var screen = {
        tiles: [], index: 0,
        focus: function (i) { if (i >= 0 && i < rects().length && i !== focus) { focus = i; draw(); } },
        key: function (code) {
            var n = rects().length, cols = 2;
            showNames();
            // (2.3) one big, two small: Right from the big one to the top small one, Left back to the big one
            if (layout === 3 && (code === K.LEFT || code === K.RIGHT || code === K.UP || code === K.DOWN)) {
                var to = code === K.RIGHT ? (focus === 0 ? 1 : -1) : code === K.LEFT ? (focus ? 0 : -1) : code === K.DOWN ? (focus === 1 ? 2 : -1) : (focus === 2 ? 1 : -1);
                if (to < 0) { TV.sound.edge(); return; }
                focus = to; TV.sound.tick(); draw(); followSoon(); return;
            }
            if (layout === PAIR && (code === K.UP || code === K.DOWN)) { TV.sound.edge(); return; }
            if (layout === STACK && (code === K.UP || code === K.DOWN || code === K.LEFT || code === K.RIGHT)) {
                if (code === K.LEFT || code === K.RIGHT || (focus === 1) === (code === K.DOWN)) { TV.sound.edge(); return; }
                focus = 1 - focus; TV.sound.tick(); draw(); followSoon(); return;
            }
            // (3.6) the small one is below and on the right of the big one's middle
            if (layout === OVER && (code === K.UP || code === K.DOWN || code === K.LEFT || code === K.RIGHT)) {
                var small = code === K.DOWN || code === K.RIGHT;
                if ((focus === 1) === small) { TV.sound.edge(); return; }
                focus = small ? 1 : 0; TV.sound.tick(); draw(); followSoon(); return;
            }
            if (code === K.LEFT && focus % cols === 1) focus--;
            else if (code === K.RIGHT && focus % cols === 0 && focus + 1 < n) focus++;
            else if (code === K.UP && focus >= cols) focus -= cols;
            else if (code === K.DOWN && focus + cols < n) focus += cols;
            else if (code === K.DOWN && layout === 2) { layout = 4; draw(); restartAll(); focus = 2; }
            else if (TV.isBack(code)) { closeMv(true); return; }
            else { TV.sound.edge(); return; }
            TV.sound.tick();
            draw();
            followSoon();
        },
        ok: function () {
            clearTimeout(followTimer);
            if (!slots[focus]) { pick(focus); return; }
            giveSound(focus);
        },
        canHold: function () { return slots.some(Boolean); },
        longOk: function () {
            var s = slots[focus], i = focus, cur = saved >= 0 ? list()[saved] : null, menu = [];
            if (s) menu.push(
                { label: T("Full Screen"), icon: "tv", run: function () { closeMv(true, i); } },
                { label: s.vod ? T("Change") : T("Change Channel"), icon: "list", run: function () { pick(i); } },
                { label: T("Remove"), icon: "trash", danger: true, run: function () { remove(i); } });
            // (2.3) one big, two small: this tile in the big place
            if (s && (layout === 3 || layout === PAIR || layout === OVER) && i > 0) menu.push({ label: T("Show It Big"), icon: "aspect", run: function () { arrange(layout, i); } });
            menu.push({ label: T("Layout"), icon: "grid", run: layoutMenu });
            menu.push({ label: T("Sound Follows the Selection"), icon: "speaker", check: !!TV.pref("mvFollow"), run: function () {
                var on = !TV.pref("mvFollow");
                TV.setPref("mvFollow", on);
                TV.toast(on ? T("The sound follows the tile you choose") : T("OK gives the sound to a tile"));
                if (on && slots[focus]) giveSound(focus);
            } });
            menu.push({ label: T("Names on the Videos"), icon: "eye", check: TV.pref("mvNames") !== false, run: function () {
                var on = TV.pref("mvNames") === false;
                TV.setPref("mvNames", on);
                TV.toast(on ? T("The names stay on the videos") : T("The names show for a few seconds when you choose a video"));
                showNames();
            } });
            if (cur) menu.push(
                { label: T("Update “{name}”", { name: cur.name }), icon: "check", run: update },
                { label: T("Rename “{name}”", { name: cur.name }), icon: "pencil", run: rename },
                { label: T("Delete “{name}”", { name: cur.name }), icon: "trash", danger: true, run: function () { forget(saved); } });
            else menu.push({ label: T("Save This Multiview"), icon: "plus", run: saveNew });
            TV.menu(s ? nameOf(s) : T("Multiview"), menu);
        }
    };

    /* (2.3) The layout: two side by side, one big and one small (3.3), one big and two small, or four. The full tiles in order (the one given first:
       the big one), the empty ones after; a layout with fewer tiles than are full is not offered. */
    function arrange(n, first) {
        if (n === OVER && first < 0) first = Math.max(0, firstFull(-1));
        // where each one is, read before they move (the players stay with their old places until they start again)
        for (var k = 0; k < 4; k++) { keepPlace(k); if (slots[k]) slots[k].on = false; }
        var heard = slots[audio], order = [];
        if (first >= 0 && slots[first]) order.push(slots[first]);
        slots.forEach(function (x) { if (x && order.indexOf(x) < 0) order.push(x); });
        slots = [null, null, null, null];
        order.forEach(function (x, j) { slots[j] = x; });
        layout = n;
        turnPhone();
        audio = Math.max(0, slots.indexOf(heard)); main = n === OVER ? 0 : audio;
        focus = Math.min(first >= 0 ? 0 : focus, rects().length - 1);
        draw(); restartAll();
        TV.log("multiview: layout " + n);
    }
    function layoutMenu() {
        var full = slots.filter(Boolean).length;
        TV.menu(T("Layout"), [[2, T("Two Side by Side")], [STACK, T("One Above the Other")], [PAIR, T("One Big, One Small")], [OVER, T("A Small One on Top")], [3, T("One Big, Two Small")], [4, T("Four Squares")]].filter(function (l) { return l[0] === OVER ? full <= 2 && (overOk() || overOld()) : full <= (l[0] === PAIR || l[0] === STACK ? 2 : l[0]); }).map(function (l) {
            return { label: l[1], icon: "grid", check: layout === l[0], focus: layout === l[0], run: function () { if (l[0] === OVER && !overOk()) TV.updater.tellApp(true); else if (layout !== l[0]) arrange(l[0], l[0] === 3 || l[0] === PAIR || l[0] === OVER ? audio : -1); } };
        }));
    }

    // Android: an extra player that cannot go on (no decoder left, a dead stream)
    function tileError(i, why) {
        var p = players[i], s = slots[i];
        if (!open || !p || p.kind !== "native" || !s) return;
        TV.log("multiview tile " + i + ": " + why);
        if (!s.err) { s.err = true; draw(); }
    }
    function refit() {
        if (!open) return;
        var rs = rects();
        draw();
        if (slots[main] && rs[main]) TV.player.setRect(rs[main]);
        for (var i = 0; i < 4; i++) if (players[i] && rs[i] && i !== main) players[i].place(rs[i]);
    }
    global.addEventListener("resize", function () { setTimeout(refit, 50); });
    if (TV.turned) TV.turned(refit);

    TV.multiview = {
        open: openMv, isOpen: function () { return open; }, close: function () { if (open) closeMv(false); },
        items: items, openSaved: openSaved, saved: list, tileError: tileError, titleItem: titleItem
    };
})(window);

/* ============================================================
   learn.js (2.6): Learn with Your Series (Supporter).
   In the player, for a movie or an episode with subtitles: the line in the
   language you learn, big, with the same line in yours under it. The
   picture pauses at the end of each line if you want; Left says it again,
   Right goes on, OK opens its words; OK on a word gives what it means in
   that line and keeps it (OK again lets it go).
   - The lines: the video's own subtitles (all of them at once where they can
     be read whole: an HLS film's, a browser's, an .mkv's through the helper;
     else as the player gives them) and OpenSubtitles', in each language.
   - What a word means: our server (tools/account/worker.js /v1/word), which
     gets the word and its line alone; and always the line in your language,
     already on the screen. Nothing to download.
   - The words kept are the profile's ("learnWords"), sent to its other
     screens like its lists (encrypted, js/account.js), and come back as
     small cards: today, tomorrow, 3 days later... (My Words).
   Free as before: two subtitles at once, "What Did They Say?".
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc;
    var K = TV.KEY, MAX = 500, DAY = 86400000;
    // a card known: when it comes back. 6 times: learned, it stays in the list only
    var STEPS = [10 * 60000, DAY, 3 * DAY, 7 * DAY, 21 * DAY, 60 * DAY];

    /* ---------- the words kept: { "en|bank": { w, t: its translation, b: its dictionary form, x: the line, y: the line in
       your language, f, g: the two languages, s: where it was heard, n: how many times known, d: when it comes back, at } }
       at: the last change, by which the screens of an account agree (js/account.js merges each one whole) */
    function words() { var o = TV.load("learnWords", {}); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; }
    function good(e) { return !!e && typeof e === "object" && typeof e.w === "string" && typeof e.f === "string"; }
    function keyOf(w, f) { return f + "|" + String(w).toLowerCase(); }
    function save(o) {
        var ks = Object.keys(o);
        // the small storage of a TV: the ones learned longest ago go first
        if (ks.length > MAX) ks.sort(function (a, b) { return (o[b].n || 0) - (o[a].n || 0) || (o[a].at || 0) - (o[b].at || 0); }).slice(0, ks.length - MAX).forEach(function (k) { delete o[k]; });
        TV.save("learnWords", o);
    }
    function cut(s, n) { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
    function keep(e) {
        var o = JSON.parse(JSON.stringify(words())), k = keyOf(e.w, e.f), had = o[k];
        o[k] = { w: cut(e.w, 40), t: cut(e.t, 48), b: cut(e.b, 40), x: cut(e.x, 110), y: cut(e.y, 110), f: e.f, g: e.g, s: cut(e.s, 50), n: had ? had.n || 0 : 0, d: had ? had.d : Date.now() + STEPS[0], at: Date.now() };
        save(o);
    }
    function forget(k) { var o = JSON.parse(JSON.stringify(words())); delete o[k]; TV.save("learnWords", o); }
    function list() { var o = words(); return Object.keys(o).filter(function (k) { return good(o[k]); }).map(function (k) { var e = o[k]; return { id: "word:" + k, k: k, e: e }; }); }
    function due() { var now = Date.now(); return list().filter(function (x) { return (x.e.n || 0) < STEPS.length && (x.e.d || 0) <= now; }).sort(function (a, b) { return (a.e.d || 0) - (b.e.d || 0); }); }
    function answered(k, knew) {
        var o = JSON.parse(JSON.stringify(words())), e = o[k];
        if (!e) return;
        e.n = knew ? Math.min(STEPS.length, (e.n || 0) + 1) : 0;
        e.d = Date.now() + (e.n >= STEPS.length ? 3650 * DAY : STEPS[e.n]); e.at = Date.now();
        TV.save("learnWords", o);
    }

    /* ---------- what a word means, in its line ---------- */
    var memo = {};
    function means(w, line, from, to) {
        var k = [from, to, w.toLowerCase(), line].join("|");
        if (memo[k]) return memo[k];
        memo[k] = TV.account.call("/v1/word", { body: { w: w.slice(0, 40), x: line.slice(0, 240), from: from, to: to } }).then(function (r) {
            return { t: typeof r.t === "string" ? r.t.slice(0, 60) : "", b: typeof r.b === "string" ? r.b.slice(0, 40) : "" };
        }, function (e) { delete memo[k]; TV.log("learn: no translation (" + ((e && (e.code || e.message)) || "?") + ")"); return { t: "", b: "", why: e && e.code }; });
        return memo[k];
    }

    /* A line cut into words and what is between them. Japanese, Chinese and Thai have no spaces: the screen's own cutter
       where it has one (Chromium 87 and newer), else each run of the same writing */
    var OUT = /[\s.,!?;:"\u201c\u201d\u201e\u00ab\u00bb()\[\]{}<>\u2026\u00bf\u00a1\u2010-\u2015/\\|*#~+=\u266a\u266b\u060c\u061b\u061f\u3000-\u303f\uff01-\uff0f\uff1a-\uff1f]/;
    function pieces(text, lang) {
        var out = [], cur = "", i, c;
        function add(w, is) { if (w) out.push({ t: w, w: is && /[^\d\s'\u2019-]/.test(w) }); }
        if (/^(ja|zh|th)$/.test(lang)) {
            if (global.Intl && global.Intl.Segmenter) {
                var it = new global.Intl.Segmenter(lang, { granularity: "word" }).segment(text)[global.Symbol.iterator](), s;
                while (!(s = it.next()).done) add(s.value.segment, !!s.value.isWordLike);
                return out;
            }
            (text.match(/[\u3040-\u309f]+|[\u30a0-\u30ff]+|[\u4e00-\u9fff]+|[^\u3040-\u30ff\u4e00-\u9fff]+/g) || []).forEach(function (x) { add(x, !OUT.test(x)); });
            return out;
        }
        for (i = 0; i < text.length; i++) {
            c = text.charAt(i);
            if (OUT.test(c)) { add(cur, true); cur = ""; add(c, false); } else cur += c;
            // French and Italian: "l'homme" is two words
            if ((c === "'" || c === "\u2019") && /^(fr|it)$/.test(lang) && cur.length < 7 && text.charAt(i + 1)) { add(cur, true); cur = ""; }
        }
        add(cur, true);
        return out;
    }
    function plain(h) { return String(h || "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/^[-\s]+$/, "").trim(); }
    // something said: not a music note, not only "[door closes]"
    function spoken(t) { return /[^\d\s.,!?'"\-\u2026\u266a\u266b#*]/.test(t.replace(/\[[^\]]*\]|\([^)]*\)|\u266a[^\u266a]*\u266a?/g, "")); }

    /* ---------- where the lines come from ----------
       A source: { lang, own (the video's own: exactly in time, no delay), list(): [{ s, e, t }] in ms, so far } */
    function P() { return TV.osd.lines; }
    function sorted(l) { return l.filter(function (c) { return c.t; }).sort(function (a, b) { return a.s - b.s; }); }
    // the video's own subtitles the page can read as a whole (a browser, a computer, an iPhone)
    function fromTracks(lang) {
        var tt = TV.player.texts ? TV.player.texts() : null, i, hit = null;
        for (i = 0; tt && i < tt.length; i++) if (/^(subtitles|captions)$/.test(tt[i].kind) && P().norm(tt[i].language) === lang && !P().forced({ name: tt[i].label }) && !hit) hit = tt[i];
        if (!hit) return null;
        var n = -1, memoL = [];
        if (hit.mode === "disabled") hit.mode = "hidden";
        return { lang: lang, own: true, list: function () {
            var c = hit.cues, j;
            if (hit.mode === "disabled") hit.mode = "hidden";
            if (c && c.length !== n) { n = c.length; memoL = []; for (j = 0; j < c.length; j++) memoL.push({ s: Math.round(c[j].startTime * 1000), e: Math.round(c[j].endTime * 1000), t: plain(c[j].text) }); memoL = sorted(memoL); }
            return memoL;
        } };
    }
    /* An HLS film with its subtitles beside it (#EXT-X-MEDIA TYPE=SUBTITLES): their .vtt pieces, read here one after the
       other, whatever the player does with them (hls.js and the TVs load one language at a time) */
    function fromHls(lang, my) {
        var c = TV.player.current(), u = c ? String(c.url || "") : "";
        if (!/\.m3u8(\?|$)/i.test(u)) return Promise.resolve(null);
        function full(x, base) { try { return new global.URL(x, base).href; } catch (e) { return x; } }
        return TV.fetchText(u, { timeout: 12000 }).then(function (m) {
            var hit = "";
            m.split("\n").forEach(function (l) {
                if (!/^#EXT-X-MEDIA:.*TYPE=SUBTITLES/.test(l) || /FORCED=YES/.test(l) || hit) return;
                var g = /LANGUAGE="([^"]*)"/.exec(l), r = /URI="([^"]*)"/.exec(l);
                if (g && r && P().norm(g[1]) === lang) hit = full(r[1], u);
            });
            return hit ? TV.fetchText(hit, { timeout: 12000 }).then(function (pl) {
                if (!/#EXT-X-ENDLIST/.test(pl)) return null;
                var parts = pl.split("\n").map(function (x) { return x.trim(); }).filter(function (x) { return x && x.charAt(0) !== "#"; }).slice(0, 3000), l = [], seen = {}, i = 0;
                (function next() {
                    if (i >= parts.length || on !== my) return;
                    TV.fetchText(full(parts[i++], hit), { timeout: 12000 }).then(function (t) {
                        TV.subtitles.parse(t.replace(/^WEBVTT[^\n]*\n/, "\n")).forEach(function (x) { var k = x.s + x.h; if (!seen[k]) { seen[k] = 1; l.push({ s: x.s, e: x.e, t: plain(x.h) }); } });
                        l = sorted(l); next();
                    }, next);
                })();
                return { lang: lang, own: true, list: function () { return l; } };
            }) : null;
        }).then(null, function () { return null; });
    }
    // the ones inside the .mkv, read by APL TV's helper (js/osd.js fileSubs), filled in as the file comes
    function fromFile(lang, my) {
        var t = P().fileSubs().filter(function (x) { return P().norm(x.lang) === lang && !P().forced(x); })[0], u = t && P().fileUrl(t);
        if (!u) return null;
        var l = [], raw = -1;
        (function ask() {
            if (on !== my) return;
            TV.http(u, { timeout: 6000 }).then(function (r) {
                var j = {}; try { j = JSON.parse(r.text || "{}"); } catch (e) {}
                if ((j.cues || []).length !== raw) { raw = (j.cues || []).length; l = P().fileCues(j.cues || []).map(function (c) { return { s: c.s, e: c.e, t: plain(c.h) }; }); }
                if (!j.done && !j.bad && !j.none) setTimeout(ask, 2500);
            }, function () { setTimeout(ask, 5000); });
        })();
        return { lang: lang, own: true, list: function () { return l; } };
    }
    // the track the player draws itself: its lines as they come (Samsung, LG, Android)
    function fromPlayer(lang) {
        var hit = null;
        TV.player.tracks().forEach(function (t) { if (!hit && t.type === "TEXT" && !t.tv && P().norm(t.lang) === lang && !P().forced(t)) hit = t; });
        if (!hit) return null;
        TV.player.subtitlesOff(false); TV.player.selectTrack("TEXT", hit.index);
        var l = [];
        return { lang: lang, own: true, live: true, list: function () { return l; }, heard: function (o) {
            var t = plain(o && o.text), now = P().now(), last = l[l.length - 1], i;
            if (!t) { if (last && last.e > now && last.s <= now) last.e = now; return; }
            // said again (Left): the same line, not a second one
            for (i = l.length - 1; i >= 0; i--) if (l[i].t === t && Math.abs(l[i].s - now) < 1500) { if (o.dur > 0) l[i].e = Math.max(l[i].e, now + o.dur); return; }
            l.push({ s: now, e: now + (o.dur > 0 ? o.dur : 3000), t: t });
            l.sort(function (a, b) { return a.s - b.s; });
        } };
    }
    // OpenSubtitles' (js/osd.js findOS: found once per video, the ones made for this very file first)
    function fromWeb(lang) {
        var tries = 0;
        return new Promise(function (done) {
            (function look() {
                var o = P().os();
                if (o.state === "loading" || o.state === "idle") { if (++tries < 80) setTimeout(look, 300); else done(null); return; }
                var l = (o.list || []).filter(function (s) { return s.lang === lang; }).slice(0, 3), i = 0;
                (function next() {
                    if (i >= l.length) { done(null); return; }
                    var s = l[i++];
                    TV.fetchText(s.url, { timeout: 20000 }).then(function (txt) {
                        var c = TV.subtitles.parse(txt), k = c.length && !s.exact ? P().speed(s, c) : 1;
                        if (c.length < 5) { next(); return; }
                        var out = sorted(c.map(function (x) { return { s: Math.round(x.s * k), e: Math.round(x.e * k), t: plain(x.h) }; }));
                        done({ lang: lang, own: false, list: function () { return out; } });
                    }, next);
                })();
            })();
        });
    }
    function source(lang, my) {
        return fromHls(lang, my).then(function (h) {
            if (on !== my) return null;
            // (the player draws one track at a time: the second language can't come from it when the first one does)
            return h || fromTracks(lang) || fromFile(lang, my) || (my.a && my.a.live ? null : fromPlayer(lang)) || fromWeb(lang);
        });
    }
    // the languages this video can be learned in: its own subtitles', then the one it is spoken in
    function offered() {
        var seen = {}, out = [], mine = TV.lang;
        function add(l) { l = P().norm(l); if (l && l !== mine && !seen[l] && TV.langs.list.indexOf(l) >= 0) { seen[l] = 1; out.push(l); } }
        var tr = TV.player.tracks(), a = TV.player.currentTrack("AUDIO");
        tr.forEach(function (t) { if (t.type === "AUDIO" && t.index === a) add(t.lang); });
        tr.forEach(function (t) { if (t.type === "TEXT") add(t.lang); });
        P().fileSubs().forEach(function (t) { add(t.lang); });
        tr.forEach(function (t) { if (t.type === "AUDIO") add(t.lang); });
        return out;
    }

    /* ---------- in the player ---------- */
    var on = null, layer = null, again = null, elA, elB, elTop, elBtns;       // on: what is learned now; again: the series to go on with
    function can() { return !!P() && !!P().video() && !(TV.simple && TV.simple.on()); }
    function start(lang) {
        if (!can()) return;
        if (!TV.supporter()) { TV.becomeSupporter(T("Learn with Your Series")); return; }
        if (TV.party && TV.party.active()) { TV.toast(T("Not during Watch Together: the pauses would stop everybody.")); return; }
        var l = offered();
        if (!lang) {
            var was = TV.pref("learnLang");
            if (was && was !== TV.lang && l.indexOf(was) >= 0) lang = was;
            else { chooseLang(l, start); return; }
        }
        TV.setPref("learnLang", lang);
        if (on) stop(true);
        var my = on = { lang: lang, a: null, b: null, i: -1, line: null, held: false, done: "", video: P().video(), nav: null, since: Date.now() };
        build();
        draw();
        P().quiet(true);
        TV.pushNav(screen);
        layer.classList.add("is-on");
        if (P().root()) P().root().classList.add("is-learning");
        TV.log("learn: " + lang + " with " + TV.lang);
        source(lang, my).then(function (s) {
            if (on !== my) return;
            my.a = s;
            if (!s) { TV.toast(T("No subtitles in {lang} for this video.", { lang: TV.langs.name(lang) }), true); stop(); return; }
            draw();
            return source(TV.lang, my).then(function (b) { if (on === my) { my.b = b; my.noB = !b; my.drawn = ""; draw(); } });
        });
        clearInterval(timer);
        timer = setInterval(tick, 40);
    }
    function chooseLang(l, then) {
        var more = TV.langs.list.filter(function (c) { return c !== TV.lang && l.indexOf(c) < 0; });
        function row(c, sub) { return { label: TV.langs.name(c), sub: sub || "", run: function () { then(c); } }; }
        TV.menu(T("Which language do you learn?"), l.map(function (c) { return row(c, T("In this video")); }).concat(l.length ? [{ header: T("Other Languages") }] : [], more.map(function (c) { return row(c); })));
    }
    var timer = null;
    function stop(quiet) {
        var was = on;
        if (!was) return;
        on = null;
        clearInterval(timer);
        TV.popNav(screen);
        if (was.nav) { TV.popNav(was.nav); was.nav = null; }
        if (layer) layer.classList.remove("is-on");
        if (P().root()) P().root().classList.remove("is-learning");
        P().quiet(false);
        if (was.slow) TV.player.setSpeed(1);
        if (quiet) return;
        if (P().video()) { if (TV.player.state() === "PAUSED") TV.player.resume(); P().back(); }
    }
    /* The player closed (js/osd.js closeOsd): the next episode of the same series goes on learning */
    function left(v) { if (!on) return; again = v && v.item && v.ep ? { id: v.item.id, lang: on.lang, at: Date.now() } : null; stop(true); }
    function playing(v) {
        var w = again;
        if (!w || on || !v || !v.item || !v.ep || v.item.id !== w.id || Date.now() - w.at > 60000) return;
        again = null;
        setTimeout(function () { if (P().video() === v && !on) start(w.lang); }, 1200);
    }
    // a line of the track the player draws (js/osd.js): taken here while learning, nothing drawn twice
    function heard(o) { if (!on) return false; if (on.a && on.a.live) on.a.heard(o); else if (on.b && on.b.live) { on.b.heard(o); on.drawn = ""; draw(); } return true; }

    function lineAt(src, t) {              // the line at t, or the last one before it (their place in the list)
        var l = src.list(), lo = 0, hi = l.length - 1, m, at = -1;
        while (lo <= hi) { m = (lo + hi) >> 1; if (l[m].s <= t) { at = m; lo = m + 1; } else hi = m - 1; }
        return at;
    }
    function timeOf(src) { return P().now() - (src && !src.own ? P().delay() : 0); }
    /* The same moment in your language: the lines of the other subtitles that share the most of it */
    function pair(c) {
        if (!on.b || !c) return "";
        var shift = (on.a.own ? 0 : P().delay()) - (on.b.own ? 0 : P().delay()), l = on.b.list(), out = [], i = Math.max(0, lineAt(on.b, c.s + shift) - 2);
        for (; i < l.length && l[i].s < c.e + shift; i++) {
            var both = Math.min(l[i].e, c.e + shift) - Math.max(l[i].s, c.s + shift);
            if (both > 0 && (both > 0.4 * (l[i].e - l[i].s) || both > 0.6 * (c.e - c.s))) out.push(l[i].t);
        }
        return out.join("\n");
    }
    function pauseOn() { return TV.pref("learnPause") !== false; }
    var LEAD = 50;                         // ms before its end: a player takes that long to stop
    function tick() {
        if (!on || !on.a || TV.topNav() !== screen && !on.nav) return;
        if (on.nav) return;                                                    // its words are open: nothing moves
        if (Date.now() < (on.jump || 0)) return;                               // on its way to a line
        var t = timeOf(on.a), l = on.a.list(), i = lineAt(on.a, t), c = l[i], st = TV.player.state();
        if (on.held) { if (st === "PLAYING") { on.held = false; draw(); } else return; }
        if (c && c !== on.line && t < c.e + 400) { on.line = c; on.i = i; draw(); }
        else if (on.line && t > on.line.e + 2500 && !on.empty) { on.empty = true; draw(); }
        var x = on.line;
        if (x && pauseOn() && st === "PLAYING" && on.done !== x.s && t >= x.e - LEAD && t < x.e + 900 && spoken(x.t)) {
            on.done = x.s; on.held = true;
            TV.player.pause();
            draw();
        }
    }
    function go(c, back) {
        if (!c) { TV.sound.edge(); return; }
        TV.sound.tick();
        on.line = c; on.i = on.a.list().indexOf(c); on.done = ""; on.held = false; on.empty = false; on.at = Date.now();
        on.jump = Date.now() + 250;
        var to = (c.s + (on.a.own ? 0 : P().delay())) / 1000 - (back ? 0.12 : 0.05);
        TV.player.seekTo(Math.max(0, to));
        if (TV.player.state() !== "PLAYING") TV.player.resume();
        draw();
    }
    // Left: this line again; twice in a row, the one before
    function repeat() { var l = on.a ? on.a.list() : []; if (!l.length || !on.line) { TV.sound.edge(); return; } go(Date.now() - (on.at || 0) < 1300 && on.i > 0 ? l[on.i - 1] : on.line, true); }
    function next() {
        if (on.held || TV.player.state() !== "PLAYING") { on.held = false; TV.sound.tick(); TV.player.resume(); draw(); return; }
        go(on.a && on.a.list()[on.i + 1]);
    }

    /* ---------- its words ---------- */
    function openWords(at) {
        if (!on.line || !on.a) { TV.sound.edge(); return; }
        if (TV.player.state() === "PLAYING") TV.player.pause();
        on.held = true;
        // (drawn again: the word touched is found by its place)
        var i = at ? [].indexOf.call(elA.querySelectorAll(".osd-lrn__w"), at) : 0;
        draw(true);
        var tiles = [].slice.call(elA.querySelectorAll(".osd-lrn__w"));
        if (!tiles.length) { TV.sound.edge(); return; }
        if (!on.nav) {
            on.nav = new TV.Nav({ onFocus: function (i, e) { show(e, false); }, onSelect: function (i, e) { show(e, true); }, onBack: closeWords, onEdge: function (d) { if (d === "down") { closeWords(); return true; } },
                onKey: function (c) { if (c === K.PLAY || c === K.PLAYPAUSE) { closeWords(); return true; } } });
            TV.pushNav(on.nav);
        }
        on.nav.setTiles(tiles, Math.max(0, i));
        layer.classList.add("is-words");
        hints();
    }
    function closeWords() {
        if (!on || !on.nav) return;
        TV.popNav(on.nav); on.nav = null;
        layer.classList.remove("is-words");
        on.held = false; on.done = on.line ? on.line.s : "";
        TV.player.resume();
        draw();
    }
    // the word on the focus: what is known of it; ok: its translation asked, and it is kept (or let go)
    function show(e, ok) {
        var w = e.textContent, k = keyOf(w, on.lang), had = words()[k], line = on.line, my = on;
        function bubble(t, base, note) {
            elTop.innerHTML = "<div class='osd-lrn__card'><b>" + esc(w) + "</b>" + (t ? "<i dir='auto'>" + esc(t) + "</i>" : "") + (base && base.toLowerCase() !== w.toLowerCase() ? "<small>" + esc(base) + "</small>" : "") +
                (note ? "<em>" + (note === 1 ? TV.icon("check", 24) + esc(T("Kept in My Words")) : esc(note)) + "</em>" : "") + "</div>";
        }
        if (!ok) { if (had) bubble(had.t, had.b, 1); else elTop.innerHTML = "<div class='osd-lrn__card is-hint'>" + esc(T("OK: what it means, and keep it")) + "</div>"; return; }
        if (had) { forget(k); e.classList.remove("is-kept"); TV.sound.tick(); elTop.innerHTML = "<div class='osd-lrn__card is-hint'>" + esc(T("No longer kept")) + "</div>"; return; }
        bubble("", "", T("One moment…"));
        means(w, line.t.replace(/\n/g, " "), on.lang, TV.lang).then(function (r) {
            if (on !== my || my.line !== line) return;
            var v = P().video() || {};
            keep({ w: w, t: r.t, b: r.b, x: line.t, y: pair(line), f: my.lang, g: TV.lang, s: (v.item && TV.folders.own(v.item) ? TV.folders.named(v.item) : v.title || "") + (v.sub ? " · " + v.sub : "") });
            e.classList.add("is-kept");
            if (my.nav && my.nav.current() === e) { bubble(r.t || "", r.b, r.t ? 1 : r.why === "day" ? T("Kept. No more translations today.") : T("Kept. No translation right now: read your line below.")); if (!r.t) shown(true); }
        });
    }
    function shown(yes) { on.see = !!yes; elB.classList.toggle("is-off", TV.pref("learnHide") === true && !on.see); }

    /* ---------- what is drawn: a card for the word, the line, yours, the buttons (one under the other: nothing is ever on
       top of something else) ---------- */
    function build() {
        if (layer) return;
        layer = el("div", "osd-lrn");
        layer.setAttribute("data-own-touch", "");              // its taps are its own (js/touch.js)
        layer.innerHTML = "<div class='osd-lrn__in'><div class='osd-lrn__top'></div><div class='osd-lrn__a' dir='auto'></div><div class='osd-lrn__b' dir='auto'></div><div class='osd-lrn__btns'></div></div>";
        elTop = layer.querySelector(".osd-lrn__top"); elA = layer.querySelector(".osd-lrn__a"); elB = layer.querySelector(".osd-lrn__b"); elBtns = layer.querySelector(".osd-lrn__btns");
        layer.addEventListener("click", function (e) {
            if (!on) return;
            e.stopPropagation();
            var t = e.target, b = t.closest ? t.closest("[data-b]") : null, w = t.closest ? t.closest(".osd-lrn__w") : null;
            if (b) { press(b.getAttribute("data-b")); return; }
            if (w) { if (!on.nav) openWords(w); else on.nav.focus(on.nav.tiles.indexOf(w)); show(on.nav.current(), true); return; }
            if (on.nav) { closeWords(); return; }
            press("play");
        });
        document.body.appendChild(layer);
    }
    function press(b) {
        if (b === "again") { if (on.nav) closeQuiet(); repeat(); }
        else if (b === "words") { if (on.nav) closeWords(); else openWords(); }
        else if (b === "next") { if (on.nav) closeWords(); else next(); }
        else if (b === "more") options();
        else if (b === "end") stop();
        else if (b === "play") { if (TV.player.state() === "PLAYING") { TV.player.pause(); on.held = true; } else { on.held = false; TV.player.resume(); } draw(); }
    }
    function closeQuiet() { TV.popNav(on.nav); on.nav = null; layer.classList.remove("is-words"); }
    function hints() {
        var touch = TV.TOUCH || TV.DESKTOP || TV.WEB, w = !!on.nav, l = w ? [["again", "\u25c0 \u25b6", T("Another Word")], ["words", "OK", T("Translate")], ["next", "\u25bc", T("Go On")]] : [["again", "\u25c0", T("Again")], ["words", "OK", T("Words")], ["next", "\u25b6", on.held ? T("Go On") : T("Next Line")], ["more", "\u25b2", T("Options")]];
        if (touch && w) l = [["next", "\u25bc", T("Go On")]];
        if (touch) l.push(["end", "", T("Close")]);
        elBtns.innerHTML = l.map(function (x) { return "<span data-b='" + x[0] + "'>" + (x[1] ? "<b>" + x[1] + "</b>" : "") + esc(x[2]) + "</span>"; }).join("");
    }
    function draw(force) {
        if (!on || !layer) return;
        var c = on.line, wait = !on.a, k = (c ? c.s : "-") + "|" + wait + "|" + !!on.empty + "|" + !!(on.b && c);
        if (k !== on.drawn || force) {
            on.drawn = k; on.see = false;
            var kept = words(), hide = on.empty && !on.held;
            elTop.innerHTML = "";
            elA.className = "osd-lrn__a" + (c && c.t.length > 90 ? " is-long" : "") + (hide ? " is-past" : "");
            elA.innerHTML = wait ? "<span class='osd-lrn__wait'>" + esc(T("Looking for the subtitles…")) + "</span>" : !c ? "<span class='osd-lrn__wait'>" + esc(T("The next line comes here.")) + "</span>" :
                c.t.split("\n").map(function (row) { return pieces(row, on.lang).map(function (p) { return p.w ? "<span class='osd-lrn__w" + (kept[keyOf(p.t, on.lang)] ? " is-kept" : "") + "'>" + esc(p.t) + "</span>" : esc(p.t); }).join(""); }).join("<br>");
            elB.className = "osd-lrn__b" + (hide ? " is-past" : "");
            var y = c && !wait ? pair(c) : "";
            elB.innerHTML = y ? esc(y).replace(/\n/g, "<br>") : on.noB && c ? "<span class='osd-lrn__wait'>" + esc(T("No subtitles in your language for this video.")) + "</span>" : "";
        }
        shown(on.see);
        layer.classList.toggle("is-held", !!on.held);
        hints();
    }
    function options() {
        var p = pauseOn(), h = TV.pref("learnHide") === true, sp = TV.player.canSpeed && TV.player.canSpeed();
        TV.menu(T("Learn with Your Series"), [
            { label: T("Pause After Each Line"), value: "", sub: p ? T("On") : T("Off"), icon: "pause", run: function () { TV.setPref("learnPause", !p); draw(true); } },
            { label: T("Hide My Language"), sub: h ? T("On") + " \u00b7 " + T("Shown with a word's translation") : T("Off"), icon: "eyeOff", run: function () { TV.setPref("learnHide", !h); draw(true); } }
        ].concat(sp ? [{ label: T("Speak Slower"), sub: on.slow ? T("On") : T("Off"), icon: "speed", run: function () { on.slow = !on.slow; TV.player.setSpeed(on.slow ? 0.75 : 1); } }] : [], [
            { label: T("Language I Learn"), sub: TV.langs.name(on.lang), icon: "words", run: function () { chooseLang(offered(), start); } },
            { label: T("My Words"), sub: String(list().length), icon: "list", run: function () { TV.player.pause(); on.held = true; open(); } },
            { label: T("Stop Learning"), icon: "close", run: function () { stop(); } }
        ]));
    }
    var screen = {
        key: function (c) {
            if (!on) return;
            if (TV.isBack(c)) { stop(); return; }
            if (c === K.LEFT || c === K.RW) repeat();
            else if (c === K.RIGHT || c === K.FF) next();
            else if (c === K.UP) options();
            else if (c === K.DOWN) openWords();
            else if (c === K.PLAY || c === K.PAUSE || c === K.PLAYPAUSE) press("play");
            else if (c === K.STOP) { stop(true); TV.osd.close(); }
        },
        ok: function () { openWords(); }
    };
    // the player's menus (js/osd.js): one line, a lock without Supporter
    function item() { return { label: T("Learn with Your Series"), sub: T("The line in two languages, a pause after each one, its words translated"), icon: TV.supporter() ? "words" : "lock", run: function () { start(); } }; }

    /* ---------- My Words: the cards ---------- */
    var page = null, nav = null, deck = [], turned = false, didN = 0;
    function open(first) {
        deck = due();
        if (first) deck = [first].concat(deck.filter(function (x) { return x.k !== first.k; }));
        didN = 0; turned = false;
        if (!page) { page = el("div", "lcards"); document.body.appendChild(page); }
        if (!nav) nav = new TV.Nav({ onSelect: function (i, e) { e._run(); }, onBack: close });
        page.classList.add("is-open");
        TV.pushNav(nav);
        card();
    }
    function close() { page.classList.remove("is-open"); TV.popNav(nav); if (TV.homeRows && TV.homeRows.later) TV.homeRows.later(); if (TV.settingsApply && TV.shell && TV.shell.current() === "settings") TV.settingsApply.redraw(); }
    // the word lit in its line
    function lit(x, w) { var i = x.toLowerCase().indexOf(w.toLowerCase()); return i < 0 ? esc(x) : esc(x.slice(0, i)) + "<b>" + esc(x.slice(i, i + w.length)) + "</b>" + esc(x.slice(i + w.length)); }
    function card() {
        var x = deck[0], all = list(), box = el("div", "lcards__in"), btns = el("div", "lcards__btns"), tiles = [];
        function btn(label, icon, run, cls) { var b = el("div", "btn" + (cls || ""), (icon ? TV.icon(icon, 30) : "") + "<span>" + esc(label) + "</span>"); b._run = run; btns.appendChild(b); tiles.push(b); }
        page.innerHTML = "";
        box.appendChild(el("div", "lcards__head", "<h1>" + esc(T("My Words")) + "</h1><p>" + esc(all.length ? T("{n} to review · {all} kept", { n: deck.length, all: all.length }) : T("None yet")) + "</p>"));
        if (!x) {
            box.appendChild(el("div", "lcards__card is-done", all.length ? TV.icon("check", 90) + "<div class='lcards__w'>" + esc(didN ? T("All done for now") : T("Nothing to review now")) + "</div><p>" + esc(T("The words come back by themselves, less and less often.")) + "</p>"
                : TV.icon("words", 90) + "<p>" + esc(T("In a movie or an episode, open Subtitles, then Learn with Your Series. OK on a word keeps it here.")) + "</p>"));
        } else {
            var e = x.e, c = el("div", "lcards__card" + (turned ? " is-turned" : ""));
            c.innerHTML = "<div class='lcards__w' dir='auto'>" + esc(e.w) + "</div>" + (e.x ? "<div class='lcards__x' dir='auto'>" + lit(e.x, e.w) + "</div>" : "") +
                (turned ? "<div class='lcards__t' dir='auto'>" + esc(e.t || e.y || T("No translation kept")) + (e.b && e.b.toLowerCase() !== e.w.toLowerCase() ? "<small>" + esc(e.b) + "</small>" : "") + "</div>" + (e.y && e.t ? "<div class='lcards__x' dir='auto'>" + esc(e.y) + "</div>" : "") : "") +
                (e.s ? "<div class='lcards__s' dir='auto'>" + esc(e.s) + "</div>" : "");
            c._run = function () { if (!turned) { turned = true; card(); } };
            box.appendChild(c);
            if (!turned) btn(T("Show the Translation"), "eye", c._run); else { btn(T("Not Yet"), "restart", function () { say(false); }); btn(T("I Knew It"), "check", function () { say(true); }); }
            if (TV.TOUCH || TV.WEB || TV.DESKTOP) c.addEventListener("click", function () { c._run(); });
        }
        if (all.length) btn(T("All My Words"), "list", everything);
        btn(T("Close"), "close", close);
        box.appendChild(btns);
        page.appendChild(box);
        nav.setTiles(tiles, turned ? 1 : 0);
    }
    function say(knew) { answered(deck[0].k, knew); deck.shift(); didN++; turned = false; card(); }
    function everything() {
        var l = list().sort(function (a, b) { return (b.e.at || 0) - (a.e.at || 0); });
        TV.menu(T("All My Words"), l.map(function (x) {
            return { label: x.e.w + (x.e.t ? "  \u00b7  " + x.e.t : ""), sub: x.e.x, icon: (x.e.n || 0) >= STEPS.length ? "check" : undefined, run: function () {
                TV.menu(x.e.w, [{ label: T("Review It Now"), icon: "eye", run: function () { deck = [x].concat(deck.filter(function (y) { return y.k !== x.k; })); turned = false; card(); } },
                    { label: T("Take It Out"), icon: "trash", danger: true, run: function () { forget(x.k); deck = deck.filter(function (y) { return y.k !== x.k; }); turned = false; card(); } }], { onCancel: everything });
            } };
        }));
    }
    // Home's row (js/home.js), there only when words are to review
    function small(x) {
        var c = el("div", "card card--channel card--word"), art = el("div", "card__art");
        art.appendChild(el("div", "card--word__in", "<b dir='auto'>" + esc(x.e.w) + "</b><span dir='auto'>" + esc(cut(x.e.x, 60)) + "</span>"));
        c.appendChild(art);
        c.appendChild(el("div", "card__cap", esc(x.e.s || "")));
        c._art = function () {};
        return c;
    }
    function row() { var n = due().length, all = list().length; return { label: T("My Words"), value: all ? (n ? T("{n} to review", { n: n }) : String(all)) : T("None"), acc: "chevron", icon: "words", desc: T("The words you kept with Learn with Your Series, a menu of the player: they come back as cards until you know them."), run: function () { open(); } }; }

    TV.learn = { start: start, stop: stop, on: function () { return !!on; }, heard: heard, left: left, playing: playing, item: item, can: can, open: open, due: due, count: function () { return list().length; }, card: small, row: row,
                 pieces: pieces, state: function () { return on ? { line: on.line, held: on.held, i: on.i, words: !!on.nav, n: on.a ? on.a.list().length : 0, own: on.a && on.a.own, b: !!on.b } : null; }, keep: keep, answered: answered, words: words };
})(window);

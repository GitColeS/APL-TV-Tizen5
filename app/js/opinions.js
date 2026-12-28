/* ============================================================
   opinions.js: (3.0) the opinions after an episode or a film.

   How it felt, in one press: six feelings and, for an episode, who was the
   best; then everyone's percentages. Nothing can be written, so there is
   nothing to moderate. And what people say: short cards from Trakt,
   Bluesky, Mastodon and TMDB, each with who, where and when (which ones
   are shown: js/opinions.rules.js).

   Where: near the end of the video, beside the Next Episode card, which
   keeps the focus (the same one press starts the next episode); on leaving
   during the credits, a small window over the page; and later on the
   title's page. What is not watched yet: the percentages, no name and no
   text. Never on a kids profile nor with Simple TV.

   What leaves the screen: the title and the episode's number, nothing about
   the person. A vote goes to APL TV's account server (tools/account,
   /v1/feel) under a random number made for this only, hashed WITH the title:
   two votes can't be put together. While that server has not learned it yet
   (any answer but a 200), votes are kept here and sent later, and no number
   is shown. ES5 only.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc, K = TV.KEY, C = TV.tracker, R = TV.opinionRules;
    // the feelings: their name on the server, Lucide's icon, what is said, the color
    var FEELS = [["love", "heart", T("Loved It"), "#ff375f"], ["laugh", "laugh", T("Funny"), "#ff9f0a"], ["wow", "sparkles", T("Wow"), "#bf5af2"],
                 ["sad", "frown", T("Sad"), "#409cff"], ["scared", "ghost", T("Scary"), "#30b48c"], ["bored", "annoyed", T("Boring"), "#8e8e93"]];
    var TICK = "<em>" + TV.icon("check", 18) + "</em>";
    var MIN = 5, KEEP = 150, FRESH = 5 * 60 * 1000, TALK = 12 * 60 * 1000;
    var SRC = { trakt: ["Trakt", "#ed2224"], bsky: ["Bluesky", "#1185fe"], masto: ["Mastodon", "#6364ff"], tmdb: ["TMDB", "#01b4e4"] };

    /* ---------- on, only reactions, off ---------- */
    function mode() {
        if (!TV.profiles || TV.profiles.isKid() || (TV.profiles.isSimple && TV.profiles.isSimple())) return "off";
        var p = TV.pref("opinions");
        return p === "off" || p === "react" ? p : "on";
    }
    // a film or an episode with a number, of the catalog (a channel's replay or a recording is none), and nothing for adults
    function about(item, ep) {
        if (!item || (item.kind !== "movie" && item.kind !== "series") || (item.kind === "series" && !(ep && +ep.season >= 0 && +ep.episode > 0))) return null;
        try { if ((TV.data.catOf(item) || {}).adult) return null; } catch (e) {}
        return { item: item, ep: item.kind === "series" ? ep : null };
    }
    function keyFor(ab, id) { return ab.ep ? "s" + id + "." + +ab.ep.season + "." + +ab.ep.episode : "m" + id; }
    function identify(ab) {
        if (ab.key) return Promise.resolve(ab);
        return C.tmdbOf(ab.item).then(function (id) { if (!id) throw new Error("no TMDB id"); ab.tmdb = +id; ab.key = keyFor(ab, id); return ab; });
    }
    function keyNow(ab) { if (!ab.key) { var id = C.tmdbNow(ab.item); if (id) { ab.tmdb = +id; ab.key = keyFor(ab, id); } } return ab.key || ""; }
    function seen(ab) { return !!ab.done || TV.data.watched(ab.item, ab.ep || undefined); }

    /* ---------- your votes ----------
       "feels", for each profile: { me: a random number, "s95396.2.3": "love,1158,1766666666,1" } (the feeling, who was the
       best, when, sent) */
    function votes() { return TV.load("feels", {}) || {}; }
    function mine(key) { var v = votes()[key], p = v ? String(v).split(",") : null; return p && p[0] ? { e: p[0], b: +p[1] || 0, t: +p[2] || 0, sent: p[3] === "1" } : null; }
    function put(key, v) {
        var all = votes(), l;
        all[key] = [v.e, v.b || 0, v.t, v.sent ? 1 : 0].join(",");
        l = Object.keys(all).filter(function (k) { return /^[ms]\d/.test(k); });
        if (l.length > KEEP) l.sort(function (a, b) { return +String(all[a]).split(",")[2] - +String(all[b]).split(",")[2]; }).slice(0, l.length - KEEP).forEach(function (k) { delete all[k]; });
        TV.save("feels", all);
    }
    function myself() {
        var all = votes();
        if (!all.me) {
            var b = new Uint8Array(24), s = "";
            (global.crypto || global.msCrypto).getRandomValues(b);
            for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
            all.me = btoa(s).replace(/\+/g, "-").replace(/\//g, "_");
            TV.save("feels", all);
        }
        return all.me;
    }
    /* SHA-256 (FIPS 180-4): crypto.subtle is missing on the oldest TVs and on a page in http */
    function sha(text) {
        var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19], k = [], w = [], m = [], i, j, n = 2, ok, a, t1, t2, s = "";
        function frac(x) { return ((x - Math.floor(x)) * 4294967296) | 0; }
        while (k.length < 64) { ok = true; for (i = 2; i * i <= n; i++) if (n % i === 0) { ok = false; break; } if (ok) k.push(frac(Math.pow(n, 1 / 3))); n++; }
        for (i = 0; i < text.length; i++) m.push(text.charCodeAt(i) & 255);          // (letters and digits only here)
        var bits = m.length * 8;
        m.push(128);
        while (m.length % 64 !== 56) m.push(0);
        m.push(0, 0, 0, 0, bits >>> 24 & 255, bits >>> 16 & 255, bits >>> 8 & 255, bits & 255);
        function r(x, c) { return x >>> c | x << (32 - c); }
        for (j = 0; j < m.length; j += 64) {
            for (i = 0; i < 16; i++) w[i] = m[j + i * 4] << 24 | m[j + i * 4 + 1] << 16 | m[j + i * 4 + 2] << 8 | m[j + i * 4 + 3];
            for (i = 16; i < 64; i++) w[i] = (r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ w[i - 2] >>> 10) + w[i - 7] + (r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ w[i - 15] >>> 3) + w[i - 16] | 0;
            a = h.slice();
            for (i = 0; i < 64; i++) {
                t1 = a[7] + (r(a[4], 6) ^ r(a[4], 11) ^ r(a[4], 25)) + (a[4] & a[5] ^ ~a[4] & a[6]) + k[i] + w[i] | 0;
                t2 = (r(a[0], 2) ^ r(a[0], 13) ^ r(a[0], 22)) + (a[0] & a[1] ^ a[0] & a[2] ^ a[1] & a[2]) | 0;
                a = [t1 + t2 | 0, a[0], a[1], a[2], a[3] + t1 | 0, a[4], a[5], a[6]];
            }
            for (i = 0; i < 8; i++) h[i] = h[i] + a[i] | 0;
        }
        for (i = 0; i < 8; i++) s += String.fromCharCode(h[i] >>> 24 & 255, h[i] >>> 16 & 255, h[i] >>> 8 & 255, h[i] & 255);
        return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }

    /* ---------- everyone's votes ----------
       tally[key] = { at, n, e, b, mine: what of yours is counted in them } */
    var tally = {}, asking = {}, downUntil = 0, sending = {};
    function api(key, body) {
        if (Date.now() < downUntil) return Promise.reject(new Error("not yet"));
        return TV.http(C.server() + "/v1/feel/" + key, { method: body ? "POST" : "GET", headers: body ? { "Content-Type": "application/json" } : {}, timeout: 8000, body: body ? JSON.stringify(body) : undefined }).then(function (r) {
            var j = null;
            if (r.status === 200) try { j = JSON.parse(r.text); } catch (e) {}
            if (!j || typeof j.n !== "number") {
                // an account server without these routes (401 or 404), or one that is tired: not asked for a while
                downUntil = Date.now() + (r.status === 429 ? 10 * 60000 : r.status >= 500 || r.status === 200 ? 5 * 60000 : 6 * 3600000);
                throw new Error("HTTP " + r.status);
            }
            return j;
        }, function (e) { downUntil = Date.now() + 2 * 60000; throw e; });
    }
    function keepTally(key, j, counted) {
        var b = {};
        (j.b || []).forEach(function (x) { if (x && +x[0]) b[+x[0]] = +x[1] || 0; });
        return (tally[key] = { at: Date.now(), n: j.n, e: j.e || null, b: j.b ? b : null, mine: counted });
    }
    function everyone(key) {
        var t = tally[key];
        if (t && Date.now() - t.at < FRESH) return Promise.resolve(t);
        if (asking[key]) return asking[key];
        return (asking[key] = api(key).then(function (j) { var v = mine(key); delete asking[key]; sendLater(); return keepTally(key, j, v && v.sent ? { e: v.e, b: v.b } : null); }, function (e) { delete asking[key]; throw e; }));
    }
    // the votes with yours as it is now, whether the server has it yet or not
    function counts(key) {
        var t = tally[key], v = mine(key), o, k;
        if (!t) return null;
        o = { n: t.n, e: {}, b: {}, nb: 0, known: !!t.e, best: !!t.b };
        for (k in t.e || {}) o.e[k] = t.e[k];
        for (k in t.b || {}) o.b[k] = t.b[k];
        if (t.mine) { o.n--; if (o.e[t.mine.e]) o.e[t.mine.e]--; if (t.mine.b && o.b[t.mine.b]) o.b[t.mine.b]--; }
        if (v) { o.n++; o.e[v.e] = (o.e[v.e] || 0) + 1; if (v.b) o.b[v.b] = (o.b[v.b] || 0) + 1; }
        for (k in o.b) o.nb += o.b[k];
        o.ok = o.known && o.n >= MIN;                          // so few: a percentage would be somebody's own choice
        return o;
    }
    function send(key) {
        var v = mine(key);
        if (!v || v.sent) return Promise.resolve(false);
        return api(key, { v: sha(myself() + "|" + key), e: v.e, b: v.b || undefined }).then(function (j) {
            var now = mine(key);
            keepTally(key, j, { e: v.e, b: v.b });
            if (now && now.e === v.e && now.b === v.b) { now.sent = true; put(key, now); }
            return true;
        });
    }
    // (a moment later: the feeling then the best one, or a change of mind, are one message)
    function vote(key, e, b, then) {
        put(key, { e: e, b: b || 0, t: Math.round(Date.now() / 1000), sent: false });
        clearTimeout(sending[key]);
        sending[key] = setTimeout(function () { delete sending[key]; send(key).then(function (ok) { if (ok && then) then(); }, function (x) { TV.log("opinions: the vote waits (" + (x && x.message) + ")"); }); }, 1600);
    }
    // the server answers: the votes that waited, a few at a time
    var laterT = null;
    function sendLater() {
        if (laterT) return;
        laterT = setTimeout(function () {
            var all = votes(), l = Object.keys(all).filter(function (k) { return /^[ms]\d/.test(k) && !sending[k] && /,0$/.test(all[k]); }).slice(0, 4);
            laterT = null;
            (function next() { var k = l.shift(); if (k) send(k).then(function () { setTimeout(next, 1500); }, function () {}); })();
        }, 4000);
    }

    /* ---------- the people of the episode: "Who was the best?" ---------- */
    var casts = {};
    function people(ab) {
        if (!ab.ep || !TV.meta || !TV.meta.episodeCast) return Promise.resolve([]);
        if (casts[ab.key]) return Promise.resolve(casts[ab.key]);
        return TV.meta.episodeCast(ab.tmdb, ab.ep.season, ab.ep.episode).then(function (l) {
            if (!l || !l.length) { var m = TV.meta.known(ab.item); l = m && m.cast || []; }
            // (a face each, six of them: the regulars, and a guest)
            l = l.filter(function (c) { return c && c.id && c.photo; });
            var main = l.filter(function (c) { return !c.guest; }), guests = l.filter(function (c) { return c.guest; });
            return (casts[ab.key] = main.slice(0, guests.length ? 5 : 6).concat(guests).slice(0, 6));
        }).catch(function () { return []; });
    }
    // their name in the story ("Mark Scout / Mark S." is one); a long one: the first word, as people say it
    function called(c, max) {
        var n = String(c.role || "").replace(/\s*\([^)]*\)/g, "").split(/\s*\/\s*/)[0].trim() || c.name, w = n.split(" ");
        // "Dr. John H. Watson": "Dr. Watson"
        if (max && n.length > max && w.length > 2 && /^(dr|mr|mrs|ms|prof|sgt|lt|capt|col|gen|det)\.?$/i.test(w[0])) return w[0] + " " + w[w.length - 1];
        return max && n.length > max && w.length > 1 && w[0].length > 2 && !/^(the|mrs|miss|sir|lady|lord|king|queen|prince|princess|captain|agent|doctor|detective|sergeant|officer|father|mother|uncle|aunt)$|\.$/i.test(w[0]) ? w[0] : n;
    }

    /* ---------- the feelings on the screen ----------
       o.size: "s" beside the Next Episode card, "m" in the small window, "l" on the page. o.vote: false when it is not
       watched yet. The color grows behind the icon with its share (transform only) */
    function board(ab, o) {
        var me = { root: el("div", "opb opb--" + o.size), feels: [], faces: [], cast: [] }, head = el("div", "opb__h"), row = el("div", "opb__r"), head2 = el("div", "opb__h"), row2 = el("div", "opb__r opb__r--who"), part2 = el("div", "opb__who");
        head.innerHTML = "<b dir='auto'>" + esc(o.vote === false ? T("How Everyone Felt") : T("How was it?")) + "</b><span dir='auto'></span>";
        head2.innerHTML = "<b dir='auto'>" + esc(T("Who was the best?")) + "</b><span dir='auto'></span>";
        FEELS.forEach(function (f, i) {
            var d = el("div", "opf", "<i class='opf__d'><u style='background:" + f[3] + "'></u>" + TV.icon(f[1], o.size === "l" ? 46 : 36) + TICK + "</i><b dir='auto'>" + esc(f[2]) + "</b><s dir='ltr'></s>");
            d.style.color = f[3]; d._i = i;
            row.appendChild(d); me.feels.push(d);
        });
        me.root.appendChild(el("div", "opb__how")); me.root.firstChild.appendChild(head); me.root.firstChild.appendChild(row);
        part2.appendChild(head2); part2.appendChild(row2);
        // "52%", or "52 %" where it is written so (between two marks that keep "<1%" in this order in Arabic too)
        function share(p) { try { return (p / 100).toLocaleString(TV.locale, { style: "percent" }); } catch (e) { return p + "%"; } }
        function pct(d, n, of, show) {
            var p = show && of ? Math.round(100 * n / of) : 0, u = d.querySelector("u");
            d.lastChild.textContent = show ? (n && !p ? "<" + share(1) : share(p)) : "";
            if (u) { u.style.transform = "scale(" + (show && p ? (0.5 + 0.5 * Math.min(1, n / (of || 1) / 0.5)).toFixed(3) : 0) + ")"; }
        }
        me.paint = function () {
            var v = ab.key ? mine(ab.key) : null, c = ab.key ? counts(ab.key) : null, show = !!(c && c.ok && (v || o.open)), vb = v ? v.b : 0;
            me.root.classList.toggle("is-told", show);
            me.root.classList.toggle("is-voted", !!v);
            me.feels.forEach(function (d) { var k = FEELS[d._i][0]; d.classList.toggle("is-mine", !!v && v.e === k); pct(d, c && c.e[k] || 0, c && c.n, show); });
            // the faces: once you said how it was
            var tell = !!(c && c.best && c.nb >= MIN && show);
            if (me.cast.length && (v || (o.open && tell)) && !part2.parentNode) { me.root.appendChild(part2); if (o.onGrow) o.onGrow(); }
            part2.classList.toggle("is-told", tell);
            me.faces.forEach(function (d) { d.classList.toggle("is-mine", d._id === vb); pct(d, c && c.b[d._id] || 0, c && c.nb, tell); });
            // too few votes, or a server that does not count them yet: said in words, never a number made up
            me.say = o.vote === false ? (show ? T("{n} votes", { n: num(c.n) }) : T("Not Enough Votes Yet")) : v && !show ? (c ? T("You're Among the First") : T("Thank You!"))
                : show ? (o.size === "s" ? "" : T("{n} votes", { n: num(c.n) })) : c && !c.ok && o.size !== "s" ? T("Be Among the First") : "";
            me.label();
        };
        // beside the question: what has the focus, else how many voted
        me.label = function () {
            var f = me.root.querySelector(".is-focused"), a = "", b = "";
            if (f && f._i !== undefined) a = FEELS[f._i][2]; else if (f && f._name) b = f._name;
            head.lastChild.textContent = o.size === "s" && a && !(me.say && f.classList.contains("is-mine")) ? a : me.say;
            // in the player the keys are elsewhere at first: ▲ comes here
            if (o.size === "s" && !f && !me.say && !TV.PHONE && !me.root.classList.contains("is-voted")) head.lastChild.innerHTML = TV.icon("up", 24);
            head2.lastChild.textContent = o.size === "s" ? b : "";
        };
        me.act = function (d) {
            var v = mine(ab.key);
            if (o.vote === false || !ab.key) { TV.sound.edge(); return; }
            if (d._i !== undefined) {
                if (v && v.e === FEELS[d._i][0]) return;
                vote(ab.key, FEELS[d._i][0], v ? v.b : 0, me.paint);
            } else {
                if (!v) return;
                vote(ab.key, v.e, v.b === d._id ? 0 : d._id, me.paint);
            }
            unskip();
            me.paint();
            var ic = d.querySelector("svg");
            ic.classList.remove("is-pop"); void d.offsetWidth; ic.classList.add("is-pop");
            if (o.onVote) o.onVote();
        };
        identify(ab).then(function () {
            me.paint();
            everyone(ab.key).then(me.paint, me.paint);
            // (not watched yet: no name, who is in it may be a surprise)
            if (o.vote !== false) people(ab).then(function (l) {
                me.cast = l.slice(0, 6);
                me.cast.forEach(function (c) {
                    var d = el("div", "opf opf--who", "<i class='opf__d' style=\"background-image:" + esc(TV.cssUrl(TV.sized(c.photo, "w185"))) + "\">" + TICK + "</i><b dir='auto'>" + esc(called(c, o.size === "m" ? 10 : 12)) + "</b><s dir='ltr'></s>");
                    d._id = +c.id; d._name = called(c);
                    row2.appendChild(d); me.faces.push(d);
                });
                me.paint();
            });
        }, function () {});
        return me;
    }
    // a tap beside a window closes it; not the end of the very tap that opened it (a phone sends its click afterwards)
    function beside(root, close) { var at = Date.now(); root.addEventListener("click", function (e) { if (e.target === root) { e.stopPropagation(); if (Date.now() - at > 600) close(); } }); }
    function num(n) { try { return Number(n).toLocaleString(TV.locale); } catch (e) { return String(n); } }

    /* ---------- the keys: rows of things, ▲ ▼ from one to the other, ◀ ▶ along ----------
       rows(): [{ els, act(element), strip }]. leave(code): a way out of the last row (or undefined: the edge) */
    function pad(rows, leave) {
        var me = { r: 0, i: 0, on: true };
        function clean() { var l = rows(); if (me.r >= l.length) me.r = Math.max(0, l.length - 1); var w = l[me.r]; if (w && me.i >= w.els.length) me.i = Math.max(0, w.els.length - 1); return l; }
        me.paint = function () {
            clean().forEach(function (w, r) {
                if (w.strip) { if (w.strip.active !== (me.on && r === me.r)) w.strip.setActive(me.on && r === me.r); return; }
                w.els.forEach(function (e, i) { var y = me.on && r === me.r && i === me.i; if (e.classList.contains("is-focused") !== y) e.classList.toggle("is-focused", y); });
            });
            if (me.after) me.after();
        };
        // the thing under or over this one: the nearest across
        function near(from, to) {
            var a = from.els[from.strip ? from.strip.index : me.i], x, best = 0, d = 1e9;
            if (!a || to.strip) return to.strip ? to.strip.index : 0;
            a = a.getBoundingClientRect(); x = a.left + a.width / 2;
            to.els.forEach(function (e, i) { var q = e.getBoundingClientRect(), v = Math.abs(q.left + q.width / 2 - x); if (v < d) { d = v; best = i; } });
            return best;
        }
        me.key = function (code) {
            var l = clean(), w = l[me.r], fwd;
            if (!w) return false;
            if (code === K.LEFT || code === K.RIGHT) {
                fwd = code === K.RIGHT;
                if (w.strip) { if (!w.strip.move(fwd ? 1 : -1)) TV.sound.edge(); if (me.after) me.after(); return true; }
                if (me.i + (fwd ? 1 : -1) < 0 || me.i + (fwd ? 1 : -1) >= w.els.length) { if (!(leave && leave(code))) TV.sound.edge(); return true; }
                me.i += fwd ? 1 : -1; TV.sound.tick(); me.paint(); return true;
            }
            if (code === K.UP || code === K.DOWN) {
                var to = me.r + (code === K.DOWN ? 1 : -1);
                if (to < 0 || to >= l.length) { if (!(leave && leave(code))) TV.sound.edge(); return true; }
                me.i = near(w, l[to]); me.r = to; TV.sound.tick(); me.paint(); return true;
            }
            return false;
        };
        me.ok = function () { var w = clean()[me.r]; if (w) w.act(w.els[w.strip ? w.strip.index : me.i]); };
        me.all = function () { var a = []; rows().forEach(function (w, r) { w.els.forEach(function (e, i) { a.push([e, r, i]); }); }); return a; };
        me.go = function (n) { var a = me.all()[n], w; if (!a) return; w = rows()[a[1]]; me.r = a[1]; me.i = a[2]; if (w.strip) w.strip.focus(a[2], true); me.paint(); };
        me.at = function () { var a = me.all(), w = rows()[me.r], x = w && w.els[w.strip ? w.strip.index : me.i]; for (var i = 0; i < a.length; i++) if (a[i][0] === x) return i; return 0; };
        me.to = function (e) { me.all().forEach(function (a, n) { if (a[0] === e) me.go(n); }); };
        return me;
    }
    // a screen of the remote's from it; the finger and the mouse go straight to what they touch (js/touch.js byTile)
    function screenOf(p, o) {
        var s = { key: function (code) { if (o.any) o.any(); if (TV.isBack(code)) { o.back(); return; } p.key(code); }, ok: function () { if (o.any) o.any(); p.ok(); },
                  backPress: function () { o.back(); }, focus: function (n) { if (o.any) o.any(); p.go(n); } };
        Object.defineProperty(s, "tiles", { get: function () { return p.all().map(function (a) { return a[0]; }); } });
        Object.defineProperty(s, "index", { get: function () { return p.at(); } });
        return s;
    }

    /* ---------- what people say: asked when the page opens ---------- */
    var talk = {};
    function ask(url, headers) {
        return TV.http(url, { headers: headers || {}, timeout: 7000 }).then(function (r) { if (r.status !== 200) throw new Error("HTTP " + r.status); return JSON.parse(r.text); });
    }
    function none() { return null; }
    var TRAKT = function () { return C.ls("apltv.traktApi") || "https://api.trakt.tv"; }, BSKY = function () { return C.ls("apltv.bskyApi") || "https://api.bsky.app"; }, MASTO = function () { return C.ls("apltv.mastoApi") || "https://mastodon.social"; };
    function traktHead() { return C.appId("trakt", "").then(function (id) { return { "Content-Type": "application/json", "trakt-api-version": "2", "trakt-api-key": id }; }); }
    // what is spoken of, for the rules
    function subject(ab, english) {
        return (TV.meta.known(ab.item) ? Promise.resolve(TV.meta.known(ab.item)) : TV.meta.lookup(ab.item)).then(null, none).then(function (m) {
            m = m || {};
            var w = { kind: ab.ep ? "tv" : "movie", titles: [], year: m.year || ab.item.year || 0, people: [] };
            [english, m.original && !/[^\u0000-\u024f]/.test(m.original) ? m.original : "", m.title || ab.item.title || ab.item.name, m.original].forEach(function (t) { if (t && !w.titles.some(function (x) { return R.fold(x) === R.fold(t); })) w.titles.push(t); });
            (m.cast || []).slice(0, 8).forEach(function (c) { if (c && c.name) { w.people.push(c.name); if (c.role && c.role.length > 6) w.people.push(called(c)); } });
            (m.director || []).forEach(function (d) { w.people.push(d); });
            if (!ab.ep) return w;
            w.s = +ab.ep.season; w.e = +ab.ep.episode; w.epName = ab.ep._name || ab.ep.title || "";
            return TV.meta.season(ab.tmdb, w.s).then(null, none).then(function (s) {
                var e = s && s.eps && s.eps[w.e];
                if (e) { w.epName = e.name || w.epName; w.air = e.air || ""; w.last = !s.eps[w.e + 1]; }
                return w;
            });
        });
    }
    /* { list, rate: { v, n } } in a few seconds: what a slow source brings later goes at the end (more(cards)), and one that
       does not answer is not waited for */
    function gather(ab, more) {
        var had = talk[ab.key];
        if (had && Date.now() - had.at < TALK) return Promise.resolve(had);
        var out = { at: Date.now(), list: [], rate: null, asked: 0, failed: 0 }, lang = TV.lang, head = null, tid = 0, shown = false, raw = [], left = 0, done, timer = null;
        var ready = new Promise(function (r) { done = r; });
        function settle() {
            if (shown) return;
            shown = true; clearTimeout(timer);
            out.list = clean(R.order(raw, lang));
            if (out.list.length || out.failed < out.asked) talk[ab.key] = out;
            TV.log("opinions: " + ab.key + ", " + out.list.length + " cards of " + raw.length + (out.failed ? ", " + out.failed + " of " + out.asked + " sources silent" : ""));
            done(out);
        }
        function came(cards) {
            left--;
            if (!shown) { raw = raw.concat(cards || []); if (left <= 0) settle(); else if (raw.length && !timer) timer = setTimeout(settle, 2600); return; }
            if (!cards || !cards.length) return;
            var have = {}, text = {};
            out.list.forEach(function (o) { have[o.id] = have[o.key] = 1; text[R.fold(o.text).slice(0, 90)] = 1; });
            cards = clean(R.order(cards, lang)).filter(function (o) { return !have[o.id] && !have[o.key] && !text[R.fold(o.text).slice(0, 90)]; }).slice(0, Math.max(0, 40 - out.list.length));
            if (cards.length) { out.list = out.list.concat(cards); if (more) more(cards); }
        }
        function from(name, p) { left++; out.asked++; p.then(came, function (e) { out.failed++; TV.log("opinions: " + name + ": " + (e && e.message)); came(null); }); }
        traktHead().then(function (h) { head = h; return ask(TRAKT() + "/search/tmdb/" + ab.tmdb + "?type=" + (ab.ep ? "show" : "movie"), h); }).then(function (l) {
            var x = l && l[0] && (l[0].show || l[0].movie);
            tid = x && x.ids && x.ids.trakt || 0;
            return x && x.title || "";
        }).then(null, function (e) { TV.log("opinions: Trakt: " + (e && e.message)); return ""; }).then(function (english) { return subject(ab, english); }).then(function (w) {
            var q = R.asks(w, lang), t = TRAKT() + (ab.ep ? "/shows/" + tid + "/seasons/" + w.s + "/episodes/" + w.e : "/movies/" + tid);
            if (tid) {
                from("Trakt", ask(t + "/comments/likes?limit=30", head).then(function (l) { return R.fromTrakt(l, w); }));
                left++;
                ask(t + "/ratings", head).then(function (r) { if (r && r.votes >= 20 && r.rating) { out.rate = { v: r.rating, n: r.votes }; if (shown && more) more([]); } came(null); }, function () { came(null); });
            }
            q.bsky.forEach(function (s, i) { from("Bluesky", ask(BSKY() + "/xrpc/app.bsky.feed.searchPosts?sort=" + (i && /^#/.test(s) ? "latest" : "top") + "&limit=25&q=" + encodeURIComponent(s)).then(function (j) { return R.fromBsky(j, w); })); });
            if (q.masto) from("Mastodon", ask(MASTO() + "/api/v1/timelines/tag/" + encodeURIComponent(q.masto) + "?limit=40").then(function (j) { return R.fromMasto(j, w); }));
            // TMDB's reviews speak of a whole series: once its last episode is watched
            if (!ab.ep || (w.last && allSeen(ab))) (lang === "en" ? ["en-US"] : [TV.askLocale, "en-US"]).forEach(function (loc) {
                from("TMDB", TV.meta.ask("/" + (ab.ep ? "tv" : "movie") + "/" + ab.tmdb + "/reviews", "language=" + loc).then(function (j) { return R.fromTmdb(j, w); }));
            });
            if (left <= 0) settle();
        }).then(null, function (e) { TV.log("opinions: " + (e && e.message)); settle(); });
        setTimeout(settle, 9000);
        return ready;
    }
    function allSeen(ab) { var m = TV.meta.known(ab.item); return !m || !m.seasons || +ab.ep.season >= m.seasons; }
    // the people you don't want to read again
    function hidden() { return TV.load("opHide", []) || []; }
    function clean(l) { var h = hidden(); return h.length ? l.filter(function (o) { return h.indexOf(o.key) < 0 && h.indexOf(o.id) < 0; }) : l; }

    /* ---------- a card ---------- */
    function when(at) {
        if (!at) return "";
        var d = new Date(at);
        try { return d.toLocaleDateString(TV.locale, { day: "numeric", month: "short", year: "numeric" }); } catch (e) { return d.getFullYear() + ""; }
    }
    function facts(o) {
        return "<div class='opc__top'><i style='background:" + SRC[o.src][1] + "'></i><b>" + SRC[o.src][0] + "</b><span>" + esc(when(o.at)) + "</span>" + (o.rate ? "<em>" + TV.icon("star", 20) + esc(TV.meta.fmt ? TV.meta.fmt(o.rate) : o.rate) + "</em>" : "") + "</div>";
    }
    function who(o) { return "<div class='opc__by'><b dir='auto'>" + esc(o.by) + "</b>" + (o.likes > 0 ? "<span>" + TV.icon("heart", 20) + num(o.likes) + "</span>" : "") + "</div>"; }
    function card(o) {
        var d = el("div", "opc"), n = o.text.length, hid = o.spoil && !o._shown;
        // (the text of a hidden one is not on the page at all until it is asked for)
        d.innerHTML = facts(o) + (hid ? "<div class='opc__hid'>" + TV.icon("eyeOff", 40) + "<span>" + esc(T("Spoiler")) + "</span><b>" + esc(T("Show")) + "</b></div>"
            : "<p class='opc__t" + (n < 70 ? " is-xl" : n < 170 ? " is-l" : "") + "' dir='auto'>" + esc(n > 700 ? o.text.slice(0, 700) + "\u2026" : o.text).replace(/\n+/g, "<br>") + "</p>") + who(o);
        d._o = o;
        return d;
    }

    /* ---------- a long one, all of it ---------- */
    function read(o, gone) {
        var root = el("div", "opr"), box = el("div", "opr__box glass"), txt = el("div", "opr__t"), btn = el("div", "btn", TV.icon("eyeOff", 26) + esc(T("Hide This Author"))), onBtn = false, scr;
        box.innerHTML = facts(o);
        txt.innerHTML = "<p dir='auto'>" + esc(o.text).replace(/\n+/g, "</p><p dir='auto'>") + "</p>";
        box.appendChild(txt);
        var foot = el("div", "opr__foot", who(o));
        foot.appendChild(btn);
        box.appendChild(foot); root.appendChild(box); document.body.appendChild(root);
        // where it was written: its own page, for a phone's camera
        if (o.url && TV.qr && TV.qr.canvas && !TV.PHONE) try { var q = el("div", "opr__qr ltr"); q.appendChild(TV.qr.canvas(o.url, 132)); foot.insertBefore(q, btn); } catch (e) {}
        function close() { TV.popNav(scr); root.classList.remove("is-in"); setTimeout(function () { if (root.parentNode) root.parentNode.removeChild(root); }, 130); }
        function paint() { btn.classList.toggle("is-focused", onBtn); }
        function run() { var h = hidden(); if (h.indexOf(o.key) < 0) h.push(o.key); TV.save("opHide", h.slice(-200)); close(); for (var k in talk) talk[k].list = clean(talk[k].list); gone(o); }
        function step(d) {
            var max = txt.scrollHeight - txt.clientHeight, at = txt.scrollTop;
            if (d > 0 && at >= max - 2) { if (!onBtn) { onBtn = true; TV.sound.tick(); paint(); } else TV.sound.edge(); return; }
            if (onBtn) { onBtn = false; TV.sound.tick(); paint(); return; }
            if (d < 0 && at <= 0) { TV.sound.edge(); return; }
            txt.scrollTop = Math.max(0, Math.min(max, at + d * 220)); TV.sound.tick();
        }
        scr = { key: function (c) { if (TV.isBack(c)) close(); else if (c === K.UP) step(-1); else if (c === K.DOWN) step(1); }, ok: function () { if (onBtn) run(); else close(); }, backPress: close,
                tiles: [btn], focus: function () { onBtn = true; paint(); } };
        Object.defineProperty(scr, "index", { get: function () { return onBtn ? 0 : -1; } });          // (a finger on the button: its focus first, js/touch.js)
        beside(root, close);
        TV.pushNav(scr);
        void root.offsetWidth; root.classList.add("is-in");
        paint();
    }

    /* ---------- the page: how it felt, and what people say ----------
       o.next: { label, run } the next episode, first when it comes from the player */
    var page = null;
    function open(ab, o) {
        o = o || {};
        if (page || !ab || mode() === "off") return;
        var root = el("div", "opn"), it = ab.item, m = TV.meta.known(it) || {}, all = seen(ab), text = all && mode() === "on", art = m.backdrop || it.backdrop || it.poster || "", strip = null, cards = [], list = null, p, scr, b;
        root.id = "opinions";
        var name = m.title || it.title || it.name || "", ep = ab.ep, epName = ep ? ep._name || ep.title || "" : "", tag = ep ? T("S{s} E{e}", { s: ep.season, e: ep.episode }) : (m.year || it.year || "");
        root.innerHTML = "<div class='opn__bg'></div><div class='opn__shade'></div><div class='opn__in'><div class='opn__head'><div class='opn__name'><small dir='auto'>" + esc(ep && epName ? name + "  \u00b7  " + tag : tag) + "</small><h1 dir='auto'>" + esc(ep && epName ? epName : name) +
            "</h1></div><div class='opn__rate'></div></div><div class='opn__band'></div><div class='opn__say'></div></div>";
        if (art) root.querySelector(".opn__bg").style.backgroundImage = TV.cssUrl(TV.sized(art, "w1280"));
        var inn = root.querySelector(".opn__in"), band = root.querySelector(".opn__band"), say = root.querySelector(".opn__say"), rate = root.querySelector(".opn__rate"), next = null;
        if (o.next) { next = el("div", "btn btn--primary", TV.icon("play", 28) + esc(T("Next Episode"))); root.querySelector(".opn__head").appendChild(next); }
        b = board(ab, { size: "l", open: true, vote: all, onGrow: function () { if (p) p.paint(); } });
        band.appendChild(b.root);
        function rows() {
            var l = [];
            if (next) l.push({ els: [next], act: function () { close(); o.next.run(); } });
            if (all) l.push({ els: b.feels.concat(b.root.querySelector(".opb__who") ? b.faces : []), act: b.act });
            if (strip && strip.cards.length) l.push({ els: strip.cards, strip: strip, act: pick });
            else if (list && cards.length) l.push({ els: cards, act: pick });
            return l;
        }
        function pick(c) {
            var x = c._o, i = cards.indexOf(c);
            if (x.spoil && !x._shown) {
                x._shown = true;
                var n = card(x), was = c.className;
                c.innerHTML = n.innerHTML; c.className = was; c.classList.add("is-told"); TV.sound.select();
                return;
            }
            read(x, function (gone) { var l = (talk[ab.key] || {}).list || cards.map(function (k) { return k._o; }).filter(function (k) { return k.key !== gone.key; }); draw(l, Math.max(0, i - 1)); p.paint(); });
        }
        function draw(l, at) {
            say.innerHTML = ""; strip = null; list = null; cards = [];
            if (!l.length) {
                say.appendChild(el("div", "opn__none", TV.icon("quote", 44) + "<span dir='auto'>" + esc(T("Nothing to read about it yet.")) + "</span>"));
                return;
            }
            if (TV.PORTRAIT) {
                say.appendChild(el("div", "row__title", "<span>" + esc(T("What People Say")) + "</span>"));
                list = el("div", "opn__list"); say.appendChild(list);
                l.forEach(function (x) { var c = card(x); list.appendChild(c); cards.push(c); });
                return;
            }
            strip = new TV.Strip({ title: T("What People Say"), items: l, height: 428, gap: 28, make: card });
            say.appendChild(strip.root); cards = strip.cards;
            if (at) strip.focus(Math.min(at, l.length - 1), true);
        }
        function rated(r) { if (r && r.rate) rate.innerHTML = "<b>" + TV.icon("star", 30) + esc(TV.meta.fmt ? TV.meta.fmt(r.rate.v) : r.rate.v.toFixed(1)) + "</b><span>" + esc(T("{n} votes", { n: num(r.rate.n) })) + "  \u00b7  Trakt</span>"; }
        function close() {
            page = null;
            TV.popNav(scr);
            root.classList.remove("is-open");
            setTimeout(function () { if (root.parentNode && !root.classList.contains("is-open")) root.parentNode.removeChild(root); }, 420);
            if (o.onClose) o.onClose();
        }
        p = pad(rows);
        p.after = function () {
            b.label();
            // a phone's page follows the focus of the arrows (a finger scrolls it itself)
            if (TV.PORTRAIT && !TV.NATIVE) { var f = inn.querySelector(".is-focused"); if (f && f.scrollIntoView) f.scrollIntoView(false); }
        };
        scr = screenOf(p, { back: close });
        page = { root: root, close: close };
        document.body.appendChild(root);
        if (TV.motionWatch) TV.motionWatch(root);
        root.classList.add("is-open");
        TV.pushNav(scr);
        p.paint();
        // an episode opened before its name was known
        if (ep && !epName) identify(ab).then(function () { return TV.meta.season(ab.tmdb, +ep.season); }).then(function (s) {
            var e = s && s.eps && s.eps[+ep.episode];
            if (e && e.name && page && page.root === root) { root.querySelector(".opn__name h1").textContent = e.name; root.querySelector(".opn__name small").textContent = name + "  \u00b7  " + tag; }
        }).then(null, none);
        if (!all) { say.appendChild(el("div", "opn__none", TV.icon("eyeOff", 44) + "<span dir='auto'>" + esc(T("What people say comes here once you have watched it.")) + "</span>")); return; }
        if (!text) return;
        say.innerHTML = "<div class='opn__wait'>" + TV.spinner(64) + "</div>";
        identify(ab).then(function () {
            return gather(ab, function (extra) {
                if (!page || page.root !== root) return;
                rated(talk[ab.key]);
                if (!extra.length) return;
                if (strip) { extra.forEach(function (x) { if (strip.items.indexOf(x) < 0) strip.items.push(x); }); strip.grow(strip.index + 9); }
                else if (list) extra.forEach(function (x) { var c = card(x); list.appendChild(c); cards.push(c); });
                else { draw(extra); p.paint(); }
            });
        }).then(function (r) {
            if (!page || page.root !== root) return;
            var l = r.list.slice();
            rated(r); draw(l); p.paint();
        }, function () { if (page && page.root === root) draw([]); });
    }

    /* ---------- after the end: a small window over the page ----------
       The video left during its credits, or finished, with no vote yet and nothing asked during it. The next episode has the
       focus: OK starts it, as on the page. It goes by itself when nobody touches it, and is not shown any more after
       three times without an answer (the page still has it) */
    function skips() { return +votes().skip || 0; }
    function unskip() { if (skips()) { var a = votes(); delete a.skip; TV.save("feels", a); } }
    function small(ab, o) {
        var root = el("div", "ops"), box = el("div", "ops__box glass"), it = ab.item, m = TV.meta.known(it) || {}, ep = ab.ep, timer = null, scr, p, b, next = null, talkB = null, closed = false, foot = el("div", "ops__btns");
        box.appendChild(el("small", "ops__of", "<span dir='auto'>" + esc((m.title || it.title || it.name || "") + (ep ? "  \u00b7  " + T("S{s} E{e}", { s: ep.season, e: ep.episode }) : "")) + "</span>"));
        b = board(ab, { size: "m", onGrow: function () { p.paint(); } });
        box.appendChild(b.root);
        if (o.next) { next = el("div", "btn btn--primary", TV.icon("play", 26) + esc(T("Next Episode"))); foot.appendChild(next); }
        if (mode() === "on") { talkB = el("div", "btn", TV.icon("quote", 26) + esc(T("What People Say"))); foot.appendChild(talkB); }
        box.appendChild(foot); root.appendChild(box);
        function rows() {
            var l = [{ els: b.feels, act: b.act }], f = [next, talkB].filter(Boolean);
            if (b.root.querySelector(".opb__who")) l.push({ els: b.faces, act: b.act });
            if (f.length) l.push({ els: f, act: function (e) { close(); if (e === next) o.next.run(); else open(ab, { next: o.next }); } });
            return l;
        }
        function close(quiet) {
            if (closed) return;
            closed = true; clearTimeout(timer);
            if (!mine(ab.key || "") && !quiet) { var a = votes(); a.skip = String(skips() + 1); TV.save("feels", a); }
            TV.popNav(scr); root.classList.remove("is-in");
            setTimeout(function () { if (root.parentNode) root.parentNode.removeChild(root); }, 140);
        }
        p = pad(rows);
        p.after = function () { b.label(); };
        scr = screenOf(p, { back: close, any: function () { clearTimeout(timer); } });
        beside(root, close);
        document.body.appendChild(root);
        TV.pushNav(scr);
        if (next) { p.r = 1; }
        p.paint();
        void root.offsetWidth; root.classList.add("is-in");
        timer = setTimeout(function () { close(); }, 14000);
        return close;
    }

    /* ---------- in the player (js/osd.js) ----------
       In the last 40 seconds (60 without a next episode), or from the credits your media server knows: the panel beside the
       Next Episode card, which keeps the focus. ◀ or ▲ goes into it, and the countdown waits; Back, ▼ or ▶ comes out. */
    var P = null;
    function panel(vod, root, ab) {
        var box = el("div", "osd__op"), b, p, more = null;
        b = board(ab, { size: "s", onGrow: function () { if (P) P.pad.paint(); } });
        box.appendChild(b.root);
        if (mode() === "on") { more = el("div", "osd__opmore", TV.icon("quote", 24) + "<span dir='auto'>" + esc(T("What People Say")) + "</span>"); box.appendChild(more); }
        p = pad(function () {
            var l = [{ els: b.feels, act: b.act }];
            if (b.root.querySelector(".opb__who")) l.push({ els: b.faces, act: b.act });
            if (more) l.push({ els: [more], act: function () { toPage(); } });
            return l;
        }, function (code) { if (code !== K.RIGHT && code !== K.DOWN) return false; out(); return true; });
        p.on = false;
        p.after = function () { b.label(); };
        // the finger and the mouse: what they touch, without the player's own taps (js/osd.js)
        ["pointerdown", "pointerup", "touchstart", "touchend", "mousedown", "mouseup", "dblclick"].forEach(function (n) { box.addEventListener(n, function (e) { e.stopPropagation(); }); });
        box.addEventListener("click", function (e) {
            e.stopPropagation();
            for (var t = e.target; t && t !== box; t = t.parentNode) if (p.all().some(function (a) { return a[0] === t; })) { p.on = true; p.to(t); p.ok(); if (P && !P.inside) { p.on = false; p.paint(); } return; }          // (the keys stay where they were, and so does the countdown)
        });
        root.appendChild(box);
        P = { vod: vod, root: root, box: box, pad: p, ab: ab, inside: false, board: b };
        root.classList.toggle("has-opnext", !!vod.next);
        p.paint();
        void box.offsetWidth; box.classList.add("is-in");
        vod._opAsked = true;
    }
    function out() { if (P && P.inside) { P.inside = false; P.root.classList.remove("is-opin"); P.pad.on = false; P.pad.r = 0; P.pad.i = 0; P.pad.paint(); TV.sound.tick(); } }
    // vod: the Next Episode card sent away (Back or ▼): not asked again for this one
    function drop(vod) {
        if (vod) { vod._op = null; vod._opAsked = true; }
        if (!P) return;
        var box = P.box;
        P.root.classList.remove("is-opin"); P.root.classList.remove("has-opnext");
        P = null;
        box.classList.remove("is-in");
        setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 130);
    }
    function nextOf(vod) { return vod.next && vod.onEpisode ? { run: function () { vod.onEpisode(vod.next.ep); } } : null; }
    // the page from the player: the video is over (watched), and the next episode is there first
    function toPage() {
        var vod = P.vod, ab = P.ab;
        vod.ended = true; vod._opAsked = true; ab.done = true;
        TV.osd.leave();
        setTimeout(function () { open(ab, { next: nextOf(vod) }); }, 60);
    }
    function wanted(vod) { return mode() !== "off" && vod && !vod.noResume && !vod.external && !(TV.party && TV.party.active && TV.party.active()) && !(TV.showtime && TV.showtime.isOn && TV.showtime.isOn()); }
    function tick(vod, root, credits) {
        if (P && P.vod !== vod) drop();
        if (vod._op === undefined) vod._op = wanted(vod) ? about(vod.item, vod.ep) : null;
        var ab = vod._op, dur = TV.player.duration(), pos = TV.player.position(), left = dur - pos, at;
        if (!ab || !dur || dur < 300 || (mine(keyNow(ab)) && !P)) return;
        at = credits > dur * 0.6 ? dur - credits : vod.next ? 40 : 60;
        if (left > at + 90) { return; }
        // a little before: whose film it is, everyone's votes, the faces
        if (!vod._opReady) { vod._opReady = 1; identify(ab).then(function () { vod._opReady = 2; everyone(ab.key).then(none, none); people(ab); }, function () { vod._op = null; }); }
        if (P && left > at + 4 && !P.inside) { drop(); return; }
        if (!P && vod._opReady === 2 && left <= at && left > 3 && wanted(vod)) panel(vod, root, ab);
    }
    // the player's keys, asked first: true when they are the panel's
    function key(code, zone, shown) {
        if (!P) return false;
        if (P.inside) { if (TV.isBack(code)) out(); else P.pad.key(code); return true; }
        if ((zone === "next" && (code === K.UP || code === K.LEFT)) || (code === K.UP && (zone === "icons" || zone === "skip" || (zone === "track" && !shown)))) {
            P.inside = true; P.root.classList.add("is-opin"); P.pad.on = true; TV.sound.tick(); P.pad.paint();
            return true;
        }
        return false;
    }
    function ok() { if (!P || !P.inside) return false; P.pad.ok(); return true; }
    /* The player closes: what to show once it is gone, or null (js/osd.js finish) */
    function leaving(vod, going) {
        drop();
        if (going || !vod || vod._opAsked || !wanted(vod) || skips() >= 3) return null;
        var ab = vod._op || about(vod.item, vod.ep), dur = TV.player.duration(), pos = TV.player.position();
        if (!ab || !(vod.ended || (dur >= 300 && TV.data.finished(pos, dur, !vod.ep))) || mine(keyNow(ab))) return null;
        ab.done = true;
        return function () {
            identify(ab).then(function () {
                var under = TV.topNav();
                setTimeout(function () { if (TV.topNav() === under && !TV.osd.isOpen()) small(ab, { next: nextOf(vod) }); }, 500);
            }, none);
        };
    }

    /* ---------- on the title's page (js/detail.js) ----------
       A button once something of it is watched (a series: its last episode watched), and beside the year and the rating what
       most people felt */
    function offer(add, it, eps, main) {
        var ab = null, md = mode();
        if (md === "off") return;
        if (it.kind === "movie") ab = about(it, null);
        else for (var i = (eps || []).length - 1; i >= 0 && !ab; i--) if (TV.data.watched(it, eps[i])) ab = about(it, eps[i]);
        if (!ab) return;
        if (seen(ab)) add("", TV.icon("quote", 28) + esc(md === "on" ? T("What People Say") : T("Reactions")), function () { open(ab, {}); });
        if (!keyNow(ab)) return;
        var line = main && main.querySelector(".detail__meta");
        function tell() {
            var c = counts(ab.key), top = null;
            if (!c || !c.ok || !line || line.querySelector(".detail__felt")) return;
            FEELS.forEach(function (f) { if (c.e[f[0]] && (!top || c.e[f[0]] > c.e[top[0]])) top = f; });
            if (!top) return;
            var h = line.offsetHeight, dot = line.appendChild(el("span", "dot"));
            var felt = line.appendChild(el("span", "detail__felt", "<i style='color:" + top[3] + "'>" + TV.icon(top[1], 26) + "</i>" + esc((ab.ep ? T("S{s} E{e}", { s: ab.ep.season, e: ab.ep.episode }) + ": " : "") + Math.round(100 * c.e[top[0]] / c.n) + "% " + top[2])));
            if (line.offsetHeight > h + 4) { line.removeChild(dot); line.removeChild(felt); }          // no room on the line: the page would jump
        }
        if (tally[ab.key]) tell();
        everyone(ab.key).then(tell, none);
    }
    // an episode's own menu (OK held)
    function item(it, ep) {
        var ab = mode() === "off" ? null : about(it, ep);
        // not watched yet: only everyone's votes, so nothing at all while the server does not count them
        if (ab && !seen(ab) && Date.now() < downUntil) return null;
        return ab ? { label: mode() === "on" && seen(ab) ? T("What People Say") : T("Reactions"), icon: "quote", run: function () { open(ab, {}); } } : null;
    }

    TV.opinions = { mode: mode, about: about, open: open, offer: offer, item: item, tick: tick, key: key, ok: ok, leaving: leaving, drop: drop, inside: function () { return !!(P && P.inside); }, visible: function () { return !!P; },
                    // for the tests (tools/opinions-check.js)
                    _: { sha: sha, counts: counts, tally: tally, votes: votes, mine: mine, small: small, gather: gather } };
})(window);

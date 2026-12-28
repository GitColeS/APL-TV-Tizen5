/* ============================================================
   stadium.js: (2.5, Supporter) Stadium Mode, over js/scores.js.

   1. The goal alert when YOUR picture shows it. A provider's channel is
   often 20 to 60 seconds behind the stadium: the score in the corner told
   the goal before the picture did. During a match, the player's menu >
   Stadium Mode > The Goal Is Now, pressed once when a goal is on your
   screen: how late this channel is, kept for it on this screen, corrected
   by a second or reset. From then on everything the corner says over that
   channel waits for the picture: the goal, the score, "Final".
   When the goal really happened: ESPN's page of the match says it to the
   second ("wallclock"); a match without it: when our scores moved, and
   then on the late side (never before the picture). A goal taken back
   before it was shown is never shown. Behind live (a pause): that much
   later. Hide Scores stays the master: no alert, and no lights.

   2. Your team scores: the lamps of the room take its colors, then come
   back exactly as they were. Philips Hue (the bridge of the home, its
   local API v1), WLED (its JSON API) and Home Assistant (the address of a
   webhook: the person's own automation does the rest), asked by the helper
   (/nv/fetch with "lan": service.js and Helper.java, as they are), so not
   in the web version. Soft changes only, NEVER a flash (epilepsy): each
   color comes in over a second and a half. What the lamps were is kept on
   the screen until they are back (APL TV closed in between: at its next
   start). Nothing of it leaves the home.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc;
    var FADE = 1500, HALF = 4500, HOLD = 9000, BACK = 2000, LATE_MAX = 240000;
    // d: { ch: { key: { d, n, at } }, hue: { ip, key, room, name }, wled: [{ ip, name }], ha: "address", off, dark }
    function mem() { var m = TV.load("stadium", null); if (!m || typeof m !== "object") m = {}; if (!m.ch) m.ch = {}; return m; }
    function keep(m) { TV.save("stadium", m); }
    function fan() { return !!(TV.supporter && TV.supporter()); }
    function kid() { return !!(TV.profiles && TV.profiles.isKid && TV.profiles.isKid()); }
    function spoil() { return !!TV.pref("spoilerFree"); }
    function chan() { return TV.osd && TV.osd.isOpen && TV.osd.isOpen() && !(TV.osd.vodNow && TV.osd.vodNow()) && TV.osd.current ? TV.osd.current() : null; }
    function keyOf(ch) { return String((ch && (ch.key || ch.id)) || ""); }
    function own(ch) { return ch ? mem().ch[keyOf(ch)] || null : null; }
    // how much later than the stadium the picture of now is (ms); null: this channel has no delay of its own
    function late() { var o = fan() ? own(chan()) : null; return o ? o.d + (TV.osd.lateBy ? TV.osd.lateBy() : 0) : null; }
    function whole(ms) { return Math.max(0, Math.round(ms / 1000)); }
    function secs(ms) { return T("{n} s", { n: whole(ms) }); }

    /* ---------- what the corner says waits for the picture ----------
       Each match has its line of looks: { t: when we read it, w: when its goal happened (0: not known), up, b: what the
       corner shows (null: it is over) }. The corner shows the last one whose time has come. */
    var line = {}, shown = {}, order = [], soon = [], tell = null, timer = null, liveN = 0, favLive = false, looks = {};
    function newer(b, p) { return +b.sa > +p.sa || +b.sb > +p.sb; }
    function older(b, p) { return +b.sa < +p.sa || +b.sb < +p.sb; }
    // js/scores.js: this look, given to got() now or when the picture is there
    function pass(r, got) {
        var now = Date.now(), d = late(), here = {};
        tell = got; soon = r.soon; liveN = r.live.length; favLive = r.live.some(function (b) { return b.fa || b.fb; });
        r.live.forEach(function (b) {
            var p = looks[b.id], up = p && newer(b, p);
            // a goal of ours: between the look before and this one (The Goal Is Now, for a match whose page says no time)
            looks[b.id] = { t: now, sa: b.sa, sb: b.sb, from: up ? p.t : p ? p.from : 0, rose: up ? now : p ? p.rose : 0 };
        });
        if (d === null) {
            line = {}; shown = {}; order = [];
            r.live.forEach(function (b) { shown[b.id] = b; order.push(b.id); });
            got(r);
            return;
        }
        r.live.forEach(function (b) {
            var q = line[b.id] || (line[b.id] = []), p = q.length ? q[q.length - 1].b : shown[b.id];
            here[b.id] = 1;
            if (order.indexOf(b.id) < 0) order.push(b.id);
            // taken back before its time came: the corner never says it
            if (p && older(b, p)) line[b.id] = q = q.filter(function (x) { return !x.up || !older(b, x.b); });
            q.push({ t: now, w: 0, b: b, up: !!(p && newer(b, p)) });
            if (q.some(function (x) { return x.up && !x.w; }) && b.m) when(b.id, b.m);
        });
        order.forEach(function (id) { var q = line[id] || (line[id] = []); if (!here[id] && (q.length ? q[q.length - 1].b : shown[id])) q.push({ t: now, w: 0, b: null }); });
        flush(true);
    }
    // the goals of a match, dated by its page: each goal of the line with the last one before we read it
    function when(id, m) {
        TV.sports.goalTimes(m).then(function (l) {
            (line[id] || []).forEach(function (x) {
                if (!x.up || x.w) return;
                l.forEach(function (g) { if (g.t <= x.t + 5000 && x.t - g.t < LATE_MAX) x.w = g.t; });
            });
            flush();
        });
    }
    function flush(always) {
        clearTimeout(timer);
        var now = Date.now(), d = late(), moved = always === true, wait = false;
        Object.keys(line).forEach(function (id) {
            var q = line[id], at = -1;
            q.forEach(function (x, i) { if (d === null || (x.w || x.t) + d <= now) at = i; });
            if (at >= 0) {
                if (q[at].b) shown[id] = q[at].b; else { delete shown[id]; order = order.filter(function (o) { return o !== id; }); }
                line[id] = q.slice(at + 1);
                moved = true;
            }
            if (line[id].length) wait = true; else delete line[id];
        });
        if (moved && tell) { tell({ live: order.map(function (id) { return shown[id]; }).filter(Boolean), soon: soon }); soon = []; }
        if (wait) timer = setTimeout(flush, 500);
    }

    /* ---------- The Goal Is Now ---------- */
    var asking = null;
    // a match in play this channel shows, else the ones you follow
    function matchesHere(ch) {
        var l = TV.sports && TV.sports.liveOn ? TV.sports.liveOn(ch) : [];
        if (!l.length) l = TV.scores.debug().data.live.map(function (b) { return b.m; });
        return l.filter(function (m) { return m && !m.ev; }).slice(0, 6);
    }
    function goalNow() {
        var ch = chan(), at = Date.now() - (TV.osd.lateBy ? TV.osd.lateBy() : 0), list = matchesHere(ch), n = 0, my = {};
        if (!list.length) { TV.toast(T("No match in play here that APL TV knows. Open Sports once, then try again."), true); return false; }
        asking = my;
        TV.toast(T("Got it. The score takes up to a minute to come: keep watching."), true);
        (function look() {
            if (asking !== my) return;
            Promise.all(list.map(function (m) { return TV.sports.goalTimes(m); })).then(function (all) {
                if (asking !== my) return;
                var best = 0, seen = null;
                all.forEach(function (l) { l.forEach(function (g) { if (g.t <= at + 60000 && at - g.t < LATE_MAX && g.t > best) best = g.t; }); });
                // no time on its page: our own look before the score moved (the late side), after a minute's wait for the page
                if (!best) list.forEach(function (m) { var x = looks[m.id]; if (x && x.rose && x.rose > at - LATE_MAX) seen = Math.max(0, at - x.from); });
                if (best || (seen !== null && n > 1)) { asking = null; set(ch, best ? at - best : seen, true); return; }
                if (++n > 14) { asking = null; TV.toast(T("No goal came in the scores. Press it again at the next goal."), true); return; }
                setTimeout(look, 20000);
            });
        })();
        return true;
    }
    function set(ch, d, say) {
        var m = mem(), k = keyOf(ch), ks;
        if (d === null) delete m.ch[k];
        else m.ch[k] = { d: Math.max(-60000, Math.min(LATE_MAX, Math.round(d))), n: ch.name || "", at: Date.now() };
        ks = Object.keys(m.ch);
        if (ks.length > 150) ks.sort(function (a, b) { return m.ch[a].at - m.ch[b].at; }).slice(0, 30).forEach(function (x) { delete m.ch[x]; });
        keep(m);
        TV.log("stadium: " + ch.name + " " + (d === null ? "reset" : Math.round(d / 1000) + " s behind"));
        if (say) TV.toast(T("{ch} is {n} s behind the stadium. Goal alerts now wait for your picture.", { ch: ch.name, n: whole(d) }), true);
        if (d === null) flush(true);
    }

    /* The panel over the picture: The Goal Is Now under the thumb, the delay corrected next to it */
    var panel = null;
    function openPanel() {
        var ch = chan(), nav, box, acts;
        if (!ch) return;
        if (!fan()) { TV.becomeSupporter(T("Stadium Mode")); return; }
        if (spoil()) { TV.alert({ title: T("Stadium Mode"), message: T("Hide Scores is on: no goal alert shows, and no light changes. Turn it off in Sports, Options.") }); return; }
        if (!TV.pref("sportsOverlay") && !lightsOn()) TV.setPref("sportsOverlay", true);          // it is about the scores over the video: on
        box = el("div", "stad glass");
        box.setAttribute("data-own-touch", "");
        document.body.appendChild(box);
        document.body.classList.add("has-mpanel");               // the player's bar out of the way
        function close() { if (!panel) return; panel = null; document.body.classList.remove("has-mpanel"); TV.popNav(nav); if (box.parentNode) box.parentNode.removeChild(box); }
        function draw(at) {
            var o = own(ch), btns = el("div", "stad__btns"), tiles = [];
            acts = [];
            box.innerHTML = "<div class='stad__t'><b>" + esc(T("Stadium Mode")) + "</b><span>" + esc(ch.name) + "</span></div><div class='stad__d'>" +
                esc(o ? T("Your picture is {n} s behind the stadium: goal alerts wait for it.", { n: whole(o.d) }) : T("When a goal is on your screen, press The Goal Is Now. Once is enough for this channel.")) + "</div>";
            function b(label, cls, run) {
                var x = el("div", "btn" + cls, label), i = tiles.length;
                btns.appendChild(x); tiles.push(x); acts.push(run);
                x.addEventListener("click", function (e) { e.stopPropagation(); nav.focus(i); run(); });
            }
            b(TV.icon("bell", 26) + esc(T("The Goal Is Now")), " btn--primary", function () { if (goalNow()) close(); });
            if (o) {
                b("- " + esc(secs(1000)), "", function () { set(ch, own(ch).d - 1000); draw(1); });
                b("+ " + esc(secs(1000)), "", function () { set(ch, own(ch).d + 1000); draw(2); });
                b(esc(T("Reset")), "", function () { set(ch, null); draw(0); });
            }
            b(esc(T("Close")), "", close);
            box.appendChild(btns);
            nav.setTiles(tiles, at || 0);
        }
        nav = new TV.Nav({ onSelect: function (i) { acts[i](); }, onBack: close });
        panel = { close: close };
        TV.pushNav(nav);
        draw(0);
    }
    // the channel left while the panel was open: it goes too
    setInterval(function () { if (panel && !chan()) panel.close(); }, 1500);

    /* ---------- the lamps ---------- */
    function can() { return TV.HELPED && !!(TV.helper && TV.helper.nvFetch); }
    function lamps() { var m = mem(); return !!(m.hue && m.hue.key && m.hue.room) || !!(m.wled && m.wled.length) || !!m.ha; }
    function lightsOn() { return can() && fan() && !mem().off && lamps(); }
    // a request to the home's own network, by the helper. -> the answer read as JSON
    function lan(url, method, body) {
        return TV.helper.nvFetch({ url: url, method: method || "GET", headers: body === undefined ? {} : { "Content-Type": "application/json" }, body: body === undefined ? "" : JSON.stringify(body), lan: true, t: 6000 }).then(function (r) {
            if (r.status < 200 || r.status > 299) throw new Error("HTTP " + r.status);
            try { return JSON.parse(r.body || "{}"); } catch (e) { return {}; }
        });
    }
    function host(v) { return String(v || "").trim().replace(/^https?:\/\//i, "").replace(/[\/?#].*$/, ""); }
    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function quiet(p, who) { return p.then(null, function (e) { TV.log("lights: " + who + ": " + (e && e.message)); return null; }); }
    function rgb(hex) { var n = parseInt(String(hex || "").replace("#", ""), 16); return isNaN(n) ? null : [n >> 16 & 255, n >> 8 & 255, n & 255]; }
    // a color a lamp can show: a black club's is its second one, and a dark one is made lighter
    function vivid(a, b) {
        var c = rgb(a), hi;
        if (!c || Math.max(c[0], c[1], c[2]) < 40) c = rgb(b) || [255, 255, 255];
        hi = Math.max(c[0], c[1], c[2]);
        return hi < 1 ? [255, 255, 255] : c.map(function (v) { return Math.round(v * 255 / hi); });
    }
    // sRGB to the CIE x and y a Hue lamp wants (Philips' published conversion)
    function xy(c) {
        var l = c.map(function (v) { v /= 255; return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92; });
        var X = l[0] * 0.664511 + l[1] * 0.154324 + l[2] * 0.162028, Y = l[0] * 0.283881 + l[1] * 0.668433 + l[2] * 0.047685, Z = l[0] * 0.000088 + l[1] * 0.07231 + l[2] * 0.986039, s = X + Y + Z || 1;
        return [Math.round(X / s * 10000) / 10000, Math.round(Y / s * 10000) / 10000];
    }
    /* Philips Hue: the room's lamps one by one (what each one was is put back lamp by lamp), 80 ms apart: a bridge
       takes ten orders a second. A lamp without color, or out of reach, is left alone. */
    function each(list, fn) { return list.reduce(function (p, x) { return p.then(function () { return quiet(fn(x), "Hue"); }).then(function () { return wait(80); }); }, Promise.resolve()); }
    function hueUrl(h) { return "http://" + h.ip + "/api/" + h.key; }
    function hueRead(h, dark) {
        return Promise.all([lan(hueUrl(h) + "/groups/" + h.room), lan(hueUrl(h) + "/lights")]).then(function (r) {
            return { h: h, l: ((r[0] && r[0].lights) || []).map(function (id) { return { id: id, s: (r[1][id] || {}).state }; }).filter(function (x) { return x.s && x.s.xy && x.s.reachable !== false && (x.s.on || dark); }) };
        });
    }
    function hueState(h, id, b) { return lan(hueUrl(h) + "/lights/" + id + "/state", "PUT", b); }
    function huePaint(k, cs) { return each(k.l, function (x) { return hueState(k.h, x.id, { on: true, bri: Math.max(x.s.on ? x.s.bri || 0 : 0, 200), xy: xy(cs[k.l.indexOf(x) % cs.length]), transitiontime: FADE / 100 }); }); }
    function hueBack(k) {
        return each(k.l, function (x) {
            var s = x.s, b = { on: true, bri: s.bri, transitiontime: BACK / 100 };
            if (s.colormode === "ct") b.ct = s.ct; else if (s.colormode === "hs") { b.hue = s.hue; b.sat = s.sat; } else b.xy = s.xy;
            return hueState(k.h, x.id, b);
        }).then(function () {
            // the ones that were off go off again once they have their own color back; a color loop goes on
            var l = k.l.filter(function (x) { return !x.s.on || (x.s.effect && x.s.effect !== "none"); });
            return l.length ? wait(BACK).then(function () { return each(l, function (x) { return hueState(k.h, x.id, x.s.on ? { effect: x.s.effect } : { on: false, transitiontime: 10 }); }); }) : null;
        });
    }
    /* WLED: its whole state read, and written back; "tt": the fade of this one order */
    function wledUrl(w) { return "http://" + w.ip + "/json/state"; }
    function wledRead(w, dark) { return lan(wledUrl(w)).then(function (s) { return s && s.seg && (s.on || dark) ? { w: w, s: s } : null; }); }
    function segs(s) { return s.seg.filter(function (g) { return g && g.id !== undefined && !(g.stop <= g.start); }); }
    function wledPaint(k, cs) {
        return lan(wledUrl(k.w), "POST", { on: true, bri: Math.max(k.s.on ? k.s.bri || 0 : 0, 180), tt: FADE / 100, seg: segs(k.s).map(function (g, i) {
            return { id: g.id, on: true, bri: Math.max(g.bri || 0, 200), fx: 0, pal: 0, frz: false, col: [cs[i % cs.length], cs[(i + 1) % cs.length], [0, 0, 0]] };
        }) });
    }
    function wledBack(k) {
        var u = wledUrl(k.w), s = k.s, l = segs(s).map(function (g) { var o = {}; Object.keys(g).forEach(function (x) { if (x !== "len") o[x] = g[x]; }); return o; });
        if (s.on) return lan(u, "POST", s.pl > 0 ? { ps: s.pl } : { on: true, bri: s.bri, tt: BACK / 100, seg: l });
        // it was off: off first, then its own colors under it
        return lan(u, "POST", { on: false, tt: BACK / 100 }).then(function () { return wait(BACK + 300); }).then(function () { return lan(u, "POST", { on: false, bri: s.bri, tt: 0, seg: l }); });
    }
    function hex(c) { return "#" + c.map(function (v) { return (v < 16 ? "0" : "") + v.toString(16); }).join(""); }

    /* A goal: the lamps read once, then painted; another goal meanwhile paints again, and what they were is kept */
    var on = null;
    function glow(cs, who) {
        var m = mem(), my, first = !on;
        if (first) on = {};
        my = on.run = {};
        TV.log("lights: " + (who.team || "test") + " " + cs.map(hex).join(" "));
        function ha(what) {
            return m.ha ? quiet(lan(m.ha, "POST", { event: what, team: who.team || "", opponent: who.other || "", league: who.league || "", sport: who.sport || "", color: hex(cs[0]), color2: hex(cs[1]), rgb: cs[0], rgb2: cs[1], seconds: HOLD / 1000 }), "Home Assistant") : null;
        }
        function mine() { return !!on && on.run === my; }
        function paint(k, c) { return Promise.all(k.hue.map(function (x) { return quiet(huePaint(x, c), "Hue"); }).concat(k.wled.map(function (x) { return quiet(wledPaint(x, c), "WLED"); }))); }
        if (first) on.read = Promise.all([m.hue && m.hue.key && m.hue.room ? quiet(hueRead(m.hue, !m.dark), "Hue") : null].concat((m.wled || []).map(function (w) { return quiet(wledRead(w, !m.dark), "WLED"); }))).then(function (r) {
            var k = { at: Date.now(), hue: r.slice(0, 1).filter(Boolean), wled: r.slice(1).filter(Boolean) };
            if (k.hue.length || k.wled.length) TV.save("stadiumBack", k);
            return k;
        });
        ha(who.team ? "goal" : "test");
        return on.read.then(function (k) {
            var n = k.hue.reduce(function (a, x) { return a + x.l.length; }, 0) + k.wled.length;
            return paint(k, cs).then(function () { return wait(HALF); }).then(function () { return mine() && n ? paint(k, [cs[1], cs[0]]) : null; }).then(function () { return wait(HOLD - HALF); }).then(function () {
                if (!mine()) return n;
                ha("end");
                return back(k).then(function () { if (mine()) on = null; return n || (m.ha ? 1 : 0); });
            });
        });
    }
    function back(k) {
        return Promise.all((k.hue || []).map(function (x) { return quiet(hueBack(x), "Hue"); }).concat((k.wled || []).map(function (x) { return quiet(wledBack(x), "WLED"); }))).then(function () {
            if (TV.load("stadiumBack", null)) TV.save("stadiumBack", null);
            TV.log("lights: as they were");
        });
    }
    // js/scores.js: a goal of this side is on the screen now
    function scored(b, side) {
        if (!lightsOn() || spoil() || kid() || !(side === "a" ? b.fa : b.fb) || !b.m) return;
        var l = TV.sports.look(b.m), i = side === "a" ? 0 : 1, t = (l.flip ? [b.m.away, b.m.home] : [b.m.home, b.m.away])[i], c = TV.sports.kit(t) || [];
        glow([vivid(c[0], c[1]), vivid(c[1], c[0])], { team: l.names[i], other: l.names[1 - i], league: l.league, sport: b.sport });
    }
    // APL TV closed (or the TV off) while the lamps had a team's colors: as they were, at the next start
    setTimeout(function () {
        var k = TV.load("stadiumBack", null);
        if (!k || on) return;
        if (Date.now() - k.at > 3600000 || !can()) { TV.save("stadiumBack", null); return; }
        back(k);
    }, 12000);

    /* ---------- Settings > Stadium Mode ---------- */
    var kit = null;
    function title() { return T("Stadium Mode"); }
    function about() { return can() ? T("The goal alert at the moment your picture shows it, and your lights in your team's colors.") : T("The goal alert at the moment your picture shows it."); }
    function redraw() { if (kit) kit.redraw(title()); }
    function change(fn) { var m = mem(); fn(m); keep(m); redraw(); }
    function hueLink(ip) {
        var stop = false, shut;
        function end() { stop = true; shut(); }
        shut = TV.alert({ title: "Philips Hue", message: T("Press the round button on your Hue bridge. APL TV sees it by itself."), buttons: [{ label: T("Cancel"), run: function () { stop = true; } }], onCancel: function () { stop = true; } });
        (function ask(n) {
            if (stop) return;
            lan("http://" + ip + "/api", "POST", { devicetype: "apl_tv#screen" }).then(function (r) {
                var x = r && r[0];
                if (stop) return;
                if (x && x.success && x.success.username) { end(); change(function (m) { m.hue = { ip: ip, key: x.success.username, room: "", name: "" }; }); hueRooms(); return; }
                if (!x || !x.error || x.error.type !== 101) throw new Error((x && x.error && x.error.description) || "not a bridge");
                if (n >= 45) { end(); TV.toast(T("The button was not pressed. Try again."), true); return; }
                setTimeout(function () { ask(n + 1); }, 2000);
            }).then(null, function (e) { if (stop) return; end(); TV.toast(T("No Hue bridge answers at {ip}.", { ip: ip }), true); TV.log("lights: Hue: " + (e && e.message)); });
        })(0);
    }
    function hueRooms() {
        var h = mem().hue;
        lan(hueUrl(h) + "/groups").then(function (g) {
            var l = Object.keys(g || {}).filter(function (id) { return /^(Room|Zone)$/.test(g[id].type) && (g[id].lights || []).length; });
            if (!l.length) { TV.toast(T("This bridge has no room with lights yet: make one in the Hue app."), true); return; }
            TV.menu(T("Which room is your screen in?"), l.map(function (id) { return { label: g[id].name, sub: T("Lights") + " · " + g[id].lights.length, check: h.room === id, focus: h.room === id, run: function () { change(function (m) { m.hue.room = id; m.hue.name = g[id].name; }); } }; }));
        }).then(null, function () { TV.toast(T("No Hue bridge answers at {ip}.", { ip: h.ip }), true); });
    }
    function typeIp(o, done) { TV.prompt({ title: o, message: T("Its address on your network, like 192.168.1.20."), placeholder: "192.168.1.20", url: true, onDone: function (v) { v = host(v); if (/^[A-Za-z0-9._:\[\]-]+$/.test(v)) done(v); else TV.toast(T("This is not an address."), true); } }); }
    function hueFind() {
        TV.toast(T("Looking for your bridge…"));
        // Philips' own page: the bridges seen from this home's connection
        TV.helper.nvFetch({ url: "https://discovery.meethue.com/", method: "GET", headers: {}, t: 10000 }).then(function (r) {
            var l = (JSON.parse(r.body) || []).filter(function (x) { return x && x.internalipaddress; });
            if (!l.length) throw new Error("none");
            if (l.length === 1) hueLink(l[0].internalipaddress); else TV.menu("Philips Hue", l.map(function (x) { return { label: x.internalipaddress, run: function () { hueLink(x.internalipaddress); } }; }));
        }).then(null, function () { TV.toast(T("No bridge found by itself: type its address."), true); typeIp("Philips Hue", hueLink); });
    }
    function hueMenu() {
        var h = mem().hue;
        if (!h || !h.key) { TV.menu("Philips Hue", [{ label: T("Find My Bridge"), sub: T("Asks Philips' site which bridge your home has"), icon: "refresh", run: hueFind }, { label: T("Type Its Address"), icon: "pencil", run: function () { typeIp("Philips Hue", hueLink); } }]); return; }
        TV.menu("Philips Hue", [{ label: T("Choose the Room"), icon: "home", run: hueRooms }, { label: T("Remove"), icon: "trash", danger: true, run: function () { change(function (m) { delete m.hue; }); } }]);
    }
    function wledMenu() {
        var l = mem().wled || [], items = l.map(function (w, i) {
            return { label: w.name, sub: w.ip, icon: "trash", run: function () {
                TV.alert({ title: T("Remove {name}?", { name: w.name }), buttons: [{ label: T("Cancel") }, { label: T("Remove"), danger: true, run: function () { change(function (m) { m.wled.splice(i, 1); }); } }] });
            } };
        });
        if (l.length < 4) items.push({ label: T("Add a WLED Light"), icon: "plus", run: function () {
            typeIp("WLED", function (ip) {
                lan("http://" + ip + "/json/info").then(function (j) {
                    if (!j || !j.ver || !j.leds) throw new Error("WLED");
                    change(function (m) { m.wled = (m.wled || []).filter(function (w) { return w.ip !== ip; }).concat([{ ip: ip, name: String(j.name || "WLED").slice(0, 40) }]); });
                    TV.toast(T("“{name}” added", { name: j.name || "WLED" }));
                }).then(null, function () { TV.toast(T("No WLED light answers at {ip}.", { ip: ip }), true); });
            });
        } });
        TV.menu("WLED", items);
    }
    function haMenu() {
        var a = mem().ha;
        function type() {
            TV.prompt({ title: "Home Assistant", message: T("The address of a webhook of your Home Assistant."), value: a || "", placeholder: "http://192.168.1.30:8123/api/webhook/goal", url: true, onDone: function (v) {
                v = String(v).trim();
                if (!/^https?:\/\/[^\/\s]+\/\S+$/i.test(v)) { TV.toast(T("This is not an address."), true); return; }
                change(function (m) { m.ha = v; });
            } });
        }
        if (!a) { type(); return; }
        TV.menu("Home Assistant", [{ label: T("Change the Address"), icon: "pencil", run: type }, { label: T("Remove"), icon: "trash", danger: true, run: function () { change(function (m) { delete m.ha; }); } }]);
    }
    function test() {
        TV.toast(T("Your lights change for a few seconds…"));
        glow([[0, 90, 255], [255, 40, 60]], {}).then(function (n) { if (!n) TV.toast(T("No light changed. Check that they are on and in reach."), true); });
    }
    function delayMenu(k) {
        function step(s) { return { label: (s < 0 ? "- " : "+ ") + secs(Math.abs(s) * 1000), keep: true, run: function () { change(function (m) { if (m.ch[k]) m.ch[k].d = Math.max(0, Math.min(LATE_MAX, m.ch[k].d + s * 1000)); }); } }; }
        TV.menu(mem().ch[k].n, function () {
            return [{ header: T("{n} s behind the stadium", { n: whole(mem().ch[k].d) }) }, step(1), step(5), step(-1), step(-5),
                    { label: T("Reset"), icon: "trash", danger: true, run: function () { change(function (m) { delete m.ch[k]; }); } }];
        });
    }
    function rows() {
        var m = mem(), ks = Object.keys(m.ch).sort(function (a, b) { return m.ch[a].n < m.ch[b].n ? -1 : 1; }), out = [{ section: T("Goal Alerts Wait for Your Picture") }];
        if (!ks.length) out.push({ label: T("No Channel Set Yet"), desc: T("During a match, open the player's menu, then Stadium Mode. When a goal is on your screen, press The Goal Is Now: once for each channel.") });
        ks.forEach(function (k) { out.push({ label: m.ch[k].n, value: secs(m.ch[k].d), acc: "chevron", desc: T("How late this channel is, compared with the stadium. Goal alerts over it wait that long."), run: function () { delayMenu(k); } }); });
        if (!can()) return out;
        out.push({ section: T("Lights When Your Team Scores") });
        if (lamps()) out.push({ label: T("Lights"), value: m.off ? T("Off") : T("On"), desc: T("Your team scores: your lights take its colors for a few seconds, then come back as they were. Soft changes only, never flashes: each color comes in over more than a second."), run: function () { change(function (x) { x.off = !x.off; }); } });
        out.push({ label: "Philips Hue", value: m.hue && m.hue.key ? m.hue.name || T("Choose the Room") : T("Not Set"), acc: "chevron", desc: T("The bridge of your home and the room your screen is in. The lights are asked on your own network. Soft changes only, never flashes."), run: hueMenu });
        out.push({ label: "WLED", value: (m.wled || []).length ? m.wled.map(function (w) { return w.name; }).join(", ") : T("Not Set"), acc: "chevron", desc: T("LED strips with WLED, by their address on your network. Soft changes only, never flashes."), run: wledMenu });
        out.push({ label: "Home Assistant", value: m.ha ? T("On") : T("Not Set"), acc: "chevron", desc: T("At each goal, APL TV calls a webhook of yours with the team and its colors: your automation does the rest. A second call says when it ends."), run: haMenu });
        if ((m.hue && m.hue.room) || (m.wled || []).length) out.push({ label: T("Lights That Are Off"), value: m.dark ? T("Stay Off") : T("Light Up Too"), desc: T("Lights that were off go off again after the goal."), run: function () { change(function (x) { x.dark = !x.dark; }); } });
        if (lamps()) out.push({ label: T("Test the Lights"), icon: "eye", desc: T("Two colors for a few seconds, softly, then as they were."), run: test });
        return out;
    }
    function page() { return { title: title(), icon: "bell", desc: about(), rows: rows(), rebuild: page }; }

    TV.stadium = {
        pass: pass, scored: scored, lights: lightsOn, late: late,          // (3.0) late: js/matchview.js
        // the scores asked every 25 s: a delay of this channel, or The Goal Is Now waiting, with a match in play; the lights, your team in play
        fast: function () { return !!asking || (liveN > 0 && late() !== null) || (favLive && lightsOn()); },
        // js/osd.js: in the player's menu, during a match
        playerItems: function (ch) {
            if (kid() || !TV.scores || TV.pref("sportsTab") === false) return [];
            if (!own(ch) && !liveN && !(TV.sports.liveOn && TV.sports.liveOn(ch).length)) return [];
            return [{ label: T("Stadium Mode"), icon: fan() ? "bell" : "lock", run: openPanel }];
        },
        // js/settings.js, under the scores over the video
        row: function (k) {
            kit = k;
            return { label: title(), value: fan() ? "" : T("Supporter"), acc: "chevron", icon: fan() ? "bell" : "lock", desc: about(),
                run: function () { if (!fan()) { TV.becomeSupporter(T("Stadium Mode"), redraw); return; } k.push(page()); } };
        },
        page: page, open: openPanel,
        debug: function () { return { late: late(), line: line, shown: shown, asking: !!asking, on: !!on, mem: mem() }; },
        test: TV.DEV ? { xy: xy, vivid: vivid, glow: glow, goalNow: goalNow, set: set, back: back } : undefined
    };
})(window);

/* ============================================================
   family.js (2.5): Family Mode, for a kids profile (Settings > Profiles >
   the child's profile). Minutes a day and a bedtime, school days and
   weekend apart. It limits APL TV, not the whole TV, and says so.
   - The TV never cuts: a movie or an episode with 20 minutes left at most
     goes to its end; else the child is told 10 and 2 minutes before, then
     the picture falls asleep slowly and a friendly page says good night.
   - What was watched comes from js/watchlog.js (the minutes of every
     screen, each once), the limits from the profile itself: both follow
     the child from one screen to the other with the account.
   - "One more episode?": the question goes to the account's server sealed
     (js/account.js: it cannot read who asks nor for what); the parent
     answers in APL TV on their phone (js/remote.js's link, or asked when
     APL TV opens), or with the two buttons of an alert of the ntfy app,
     which says no name and no title. Without Internet, the grown-up's code
     (Settings > Lock the Settings) gives more time on the TV.
   - Around it: the grown-ups' profiles ask that code when APL TV opens;
     the hour is the server's, in the family's time zone, whatever the
     screen's clock says; closing APL TV changes nothing.
   The limits are kept with the profile: { s, w: minutes a day (school,
   weekend), bs, bw: bedtime (minutes since midnight, past 1440 after it),
   ks, kw: wake-up, d: the school days (0 Sunday), z: the time zone }. The
   extra time given is "family" ("family@p2"): { id: { at, m } }.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, W = TV.watchlog;
    var MIN = 60000, LAST = 20, TICK = 5000, SCHOOL = [1, 2, 3, 4, 5], ALL_DAY = 1440;

    /* ---------- the limits ---------- */
    function me() { return TV.profiles.current(); }
    function profile(id) { return TV.profiles.list().filter(function (p) { return p.id === id; })[0] || null; }
    function rulesOf(p) { var f = p && p.kid && p.fam; return f && (f.s || f.w || f.bs || f.bw) ? f : null; }
    function on() { return !!rulesOf(me()); }
    function anyKid() { return TV.profiles.list().some(rulesOf); }
    function key(pid) { return pid === "main" ? "family" : "family@" + pid; }
    function supporter() { return !!(TV.supporter && TV.supporter()); }

    /* ---------- the family's clock ----------
       wall(ms): minutes since 1970 as the clock on the wall counts them, in the family's zone. The night the clocks go
       back, the same hour comes twice */
    var fmts = {};
    function wall(ms, z) {
        if (z) try {
            var f = fmts[z] || (fmts[z] = new global.Intl.DateTimeFormat("en-US", { timeZone: z, hour12: false, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }));
            var m = f.format(new Date(ms)).match(/\d+/g).map(Number);
            return Date.UTC(m[2], m[0] - 1, m[1]) / MIN + (m[3] % 24) * 60 + m[4];
        } catch (e) {}
        var d = new Date(ms);
        return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / MIN + d.getHours() * 60 + d.getMinutes();
    }
    function weekday(n) { return (n + 4) % 7; }                       // 1 January 1970 was a Thursday
    function school(f, n) { return (f.d || SCHOOL).indexOf(weekday(n)) >= 0; }
    function bed(f, n) { return (school(f, n + 1) ? f.bs : f.bw) || 0; }          // the evening before a school day
    function wake(f, n) { return (school(f, n) ? f.ks || 420 : f.kw || 480); }
    function starts(f, n) { return f.bs || f.bw ? wake(f, n) : 300; }             // a child's day starts at the wake-up, else at 5
    function dayAt(f, w) { var n = Math.floor(w / ALL_DAY); return w - n * ALL_DAY < starts(f, n) ? n - 1 : n; }
    // the night w falls in: its day, or null
    function nightAt(f, w) {
        var n = Math.floor(w / ALL_DAY);
        for (var i = n - 1; i <= n; i++) { var b = bed(f, i); if (b && w >= i * ALL_DAY + b && w < (i + 1) * ALL_DAY + wake(f, i + 1)) return i; }
        return null;
    }
    // the moment a wall minute happened, near a known moment
    function momentOf(f, w, ms, ws) { var t = ms - (w - ws) * MIN; return t - (wall(t, f.z) - ws) * MIN; }

    /* Where a child is now: { left: minutes (Infinity: no limit now), why: "time" | "bed", night, used, allow, day, wakes } */
    function state(p, at) {
        p = p || me();
        var f = rulesOf(p);
        if (!f) return { left: Infinity, used: 0, allow: 0 };
        var now = at || W.now(), w = wall(now, f.z), was = wall(now - 60 * MIN, f.z), day = dayAt(f, w), night = nightAt(f, w);
        // the clocks go back: the hour that comes twice does not start the evening again
        if (night === null && was >= w) night = nightAt(f, Math.floor(w / 60) * 60 + 59);
        if (night !== null) day = night;
        var from = momentOf(f, w, now, day * ALL_DAY + starts(f, day)), used = W.minutes(p.id, from, now), allow = (school(f, day) ? f.s : f.w) || 0;
        var nextBed = Infinity, i, b;
        for (i = day - 1; i <= day + 1; i++) { b = bed(f, i); if (b && i * ALL_DAY + b > w) nextBed = Math.min(nextBed, i * ALL_DAY + b); }
        var bedAt = night !== null ? night * ALL_DAY + bed(f, night) : nextBed;
        // the extra time given today: added to the day, and from when it was given at least that long
        var more = 0, inDay = 0, inNight = 0, l = TV.load(key(p.id), null) || {};
        Object.keys(l).forEach(function (k) {
            var x = l[k];
            if (!x || !x.at || !x.m || x.at > now + 5 * MIN || x.at < from) return;
            var left = x.m >= ALL_DAY ? Infinity : Math.max(0, x.m - W.minutes(p.id, x.at, now)), ends = x.m >= ALL_DAY || now < x.at + (x.m + 90) * MIN;
            more += x.m;
            inDay = Math.max(inDay, left);
            if (x.m >= ALL_DAY || (ends && wall(x.at, f.z) >= bedAt - 60)) inNight = Math.max(inNight, left);
        });
        var byTime = allow ? Math.max(allow + more - used, inDay) : Infinity, byBed = night !== null ? inNight : Math.max(nextBed - w, inNight);
        var left = Math.max(0, Math.min(byTime, byBed));
        return { left: left, why: byBed <= byTime ? "bed" : "time", night: night !== null && !inNight, used: used, allow: allow ? allow + more : 0, day: day, wakes: ((day + 1) * ALL_DAY + wake(f, day + 1)) % ALL_DAY };
    }

    /* ---------- what plays ---------- */
    function playing() {
        var cur = TV.player && TV.player.current && TV.player.current(), v = TV.osd && TV.osd.vodNow && TV.osd.vodNow();
        if (v && v.item) {
            var dur = TV.player.duration() || 0, pos = TV.player.position() || 0, it = v.item;
            return { id: it.id + "|" + (v.ep ? v.ep.id : ""), item: it, ep: v.ep, pos: pos, rem: dur > 60 && !/^rec:/.test(String(it.id)) ? Math.max(0, dur - pos) / 60 : null,
                     title: (it.title || it.name || "") + (v.ep && v.ep.season !== undefined ? " · " + T("S{s} E{e}", { s: v.ep.season, e: v.ep.episode }) : ""), len: dur / 60 };
        }
        // (3.0) a story listened to counts as a film does: its end may be heard
        var pod = !cur && TV.podcasts && TV.podcasts.playing() ? TV.podcasts.now() : null;
        if (pod) return { id: pod.id, item: null, rem: pod.len > 60 ? Math.max(0, pod.len - pod.pos) / 60 : null, title: pod.ep.t, pos: pod.pos, len: pod.len / 60 };
        if (!cur) return null;
        var ch = (TV.osd && TV.osd.playing() && TV.osd.current()) || (TV.live && TV.live.playingNow && TV.live.playingNow()) || null;
        return { id: "live", ch: ch, rem: null, title: ch ? ch.name : "", pos: 0, len: 0 };
    }
    function stopAll() {
        try {
            if (TV.osd.pip && TV.osd.pip.on()) TV.osd.pip.end();
            if (TV.multiview && TV.multiview.isOpen()) TV.multiview.close();
            if (TV.osd.playing()) TV.osd.close();
            TV.player.stop();
            if (TV.podcasts) TV.podcasts.stop();                      // (3.0)
        } catch (e) { TV.log("family: " + e.message); }
        W.flush();
    }

    /* ---------- the time goes by ---------- */
    var grace = null, told = 0, dozing = null, asleep = null, page = null;
    function busy() { return document.body.classList.contains("is-booting") || !TV.$("boot").classList.contains("is-hidden") || TV.$("alert").classList.contains("is-open") || TV.$("menu").classList.contains("is-open"); }
    function tick() {
        if (!on()) { if (page) closePage(); grace = null; told = 0; return; }
        if (dozing) return;
        var st = state(), cur = playing();
        if (st.left > 0) {
            grace = null;
            if (page && page.mode === "yes" && cur) closePage();          // started another way
            if (page && page.mode !== "yes") { closePage(); say(st.left === Infinity ? T("You can watch again.") : T("You can watch again: {n} minutes.", { n: Math.round(st.left) })); }
            if (st.left > 12) told = 0;
            else if (cur) warn(st.left, cur);
            return;
        }
        if (cur) {
            if (page) { stopAll(); return; }                        // started behind the page (a phone's remote…)
            if (grace && grace.id === cur.id && Date.now() < grace.until) return;
            if (!grace && cur.rem !== null && cur.rem <= LAST) {
                grace = { id: cur.id, until: Date.now() + (cur.rem + 10) * MIN };
                say(T("Time is up, but you can finish this one."));
                TV.log("family: time is up, " + Math.round(cur.rem) + " min left of this one: to its end");
                return;
            }
            doze(cur);
            return;
        }
        var mode = st.why === "bed" ? "bed" : "time";
        if (!page) { if (!busy()) open(mode); return; }
        // the extra time went by unused, or bedtime came while the page showed
        if (page.mode === "yes" || (page.mode === "time" && mode === "bed") || (page.mode === mode && canAsk() !== page.can) || (/^(no|late|off)$/.test(page.mode) && Date.now() - page.at > 5 * MIN)) draw(mode);
    }
    function warn(left, cur) {
        var level = left <= 2 ? 2 : left <= 10 ? 1 : 0;
        if (!level || told >= level) return;
        told = level;
        var n = Math.max(2, Math.round(left));
        say(cur.rem !== null && cur.rem <= left + LAST ? T("{n} minutes left: you can finish this one, then it's time to stop.", { n: n }) : T("{n} minutes left, then it's time to stop.", { n: n }));
    }
    // the time will be up by the end of what plays: no next episode after it (js/osd.js)
    function last() {
        if (!on()) return false;
        var c = playing();
        return !!grace || state().left <= (c && c.rem !== null ? c.rem : 0);
    }
    // a word on the picture, at the top, for the child
    var sayEl = null, sayT = null;
    function say(text) {
        if (!sayEl) { sayEl = el("div", "fam__say"); document.body.appendChild(sayEl); }
        sayEl.innerHTML = MOON + "<span>" + esc(text) + "</span>";
        void sayEl.offsetWidth;
        sayEl.classList.add("is-on");
        clearTimeout(sayT);
        sayT = setTimeout(function () { sayEl.classList.remove("is-on"); }, 9000);
        TV.log("family: said \"" + text + "\"");
    }
    /* The picture falls asleep: black comes over it in five seconds, then the video stops where it is (its place is
       kept) and the good night page shows */
    function doze(cur) {
        var veil = el("div", "fam__veil"), quick = !!TV.pref("reduceMotion"), hush = { key: function () { return true; }, ok: function () {}, noBack: function () { return true; } };
        dozing = veil;
        if (quick) veil.classList.add("is-quick");
        document.body.appendChild(veil);
        TV.pushNav(hush);
        void veil.offsetWidth;
        veil.classList.add("is-on");
        TV.log("family: the picture falls asleep (" + state().why + ")");
        setTimeout(function () {
            var again = playing();
            asleep = again && again.id === cur.id ? again : cur;
            grace = null;
            stopAll();
            TV.popNav(hush);
            dozing = null;
            open(state().why === "bed" ? "bed" : "time");
            veil.classList.add("is-off");
            setTimeout(function () { if (veil.parentNode) veil.parentNode.removeChild(veil); }, quick ? 60 : 1300);
        }, quick ? 700 : 5200);
    }
    // nothing starts once the time is up: the page instead (the next episode, a channel, a phone's Watch on TV)
    function shut() {
        if (!on() || state().left > 0) return false;
        TV.player.stop();
        if (!page) open(state().why === "bed" ? "bed" : "time");
        return true;
    }
    ["vod", "live"].forEach(function (k) { var f = TV.osd[k]; TV.osd[k] = function () { if (!shut()) return f.apply(this, arguments); }; });

    /* ---------- the good night page ---------- */
    var MOON = "<svg class='fam__moon' viewBox='0 0 120 120' aria-hidden='true'><defs><radialGradient id='famM' cx='0.38' cy='0.32' r='0.8'><stop offset='0' stop-color='#fff7d8'/><stop offset='0.6' stop-color='#ffe28a'/><stop offset='1' stop-color='#eab54a'/></radialGradient></defs>" +
        "<circle cx='60' cy='60' r='46' fill='url(#famM)'/><circle cx='38' cy='82' r='6' fill='#e2ad45' opacity='0.45'/><circle cx='88' cy='44' r='5' fill='#e2ad45' opacity='0.4'/><circle cx='74' cy='92' r='4' fill='#e2ad45' opacity='0.35'/>" +
        "<g class='fam__shut' fill='none' stroke='#6b4a17' stroke-width='4' stroke-linecap='round'><path d='M36 56q7 7 14 0'/><path d='M68 56q7 7 14 0'/></g>" +
        "<g class='fam__open' fill='#6b4a17'><circle cx='43' cy='56' r='5'/><circle cx='75' cy='56' r='5'/></g>" +
        "<path class='fam__smile' d='M48 73q11 9 22 0' fill='none' stroke='#6b4a17' stroke-width='4' stroke-linecap='round'/><circle cx='34' cy='68' r='5.5' fill='#ff9f7a' opacity='0.5'/><circle cx='84' cy='68' r='5.5' fill='#ff9f7a' opacity='0.5'/></svg>";
    function stars() {
        // the same sky every time (their places from a small series of numbers), never behind the words
        var s = "", x = 7, y = 3;
        for (var i = 0; i < 90; i++) { x = (x * 37 + 11) % 101; y = (y * 53 + 29) % 97; if (y * 0.62 > 13 && (TV.PORTRAIT || (x > 17 && x < 83))) continue; s += "<i style='left:" + x * 0.99 + "%;top:" + y * 0.62 + "%;animation-delay:" + (i % 9) * 0.45 + "s' class='" + (i % 7 === 0 ? "is-big" : "") + "'></i>"; }
        return s;
    }
    function hour(min) { return TV.hhmm(new Date(2001, 0, 1, Math.floor(min / 60) % 24, min % 60)); }
    function open(mode) {
        if (page) { draw(mode); return; }
        var root = el("div", "fam"), sky = el("div", "fam__sky", stars()), box = el("div", "fam__box");
        root.appendChild(sky); root.appendChild(box);
        document.body.appendChild(root);
        page = { root: root, box: box, mode: "", nav: new TV.Nav({ onSelect: function (i, t) { t._run(); }, onBack: function () { TV.sound.edge(); } }) };
        page.nav.noBack = function () { return true; };
        TV.pushNav(page.nav);
        TV.log("family: the page (" + mode + ")");
        draw(ask && ask.until > Date.now() ? "wait" : mode);
        void root.offsetWidth;
        root.classList.add("is-on");
        if (TV.haptic) TV.haptic("light");
    }
    function closePage() {
        if (!page) return;
        var p = page;
        page = null;
        clearInterval(p.dots);
        TV.popNav(p.nav);
        p.root.classList.remove("is-on");
        setTimeout(function () { if (p.root.parentNode) p.root.parentNode.removeChild(p.root); }, 420);
    }
    function canAsk() { return !!(TV.account && TV.account.signedIn() && TV.account.can()) && !(ask && ask.no > Date.now()); }
    function draw(mode, n) {
        var p = me(), st = state(), name = p.name || "", title, text, btns = [], pin = ["code", T("Grown-Up's Code"), code];
        page.mode = mode; page.at = Date.now(); page.can = canAsk();
        if (mode === "yes") {
            title = T("Yes!"); text = n >= ALL_DAY ? T("No more limit until tomorrow.") : T("{n} more minutes for you.", { n: n });
            btns.push(["go", asleep ? T("Keep Watching") : T("Let's Go"), wakeUp]);
        } else if (mode === "wait") {
            title = T("Your question is on its way"); text = T("The answer shows here in a moment.");
            btns.push(pin, ["cancel", T("Cancel"), function () { cancelAsk(); draw(state().why === "bed" ? "bed" : "time"); }]);
        } else {
            title = mode === "no" ? T("Not this time") : mode === "bed" ? (name ? T("Good night, {name}", { name: name }) : T("Good night")) : T("That's all for today");
            text = mode === "no" ? T("The answer is no. Sleep well, there is always tomorrow!") : mode === "late" ? T("No answer yet. You can ask again, or call a grown-up.") : mode === "off" ? T("The question could not leave: no Internet. A grown-up can type their code here.")
                : mode === "bed" ? T("APL TV is asleep until {t}.", { t: hour(st.wakes) }) : T("You watched {t} today. See you tomorrow!", { t: TV.runtime(st.used) || TV.runtime(1) });
            if (canAsk() && mode !== "no") btns.push(["ask", asleep && asleep.rem !== null && !asleep.ep ? T("Can I See the End?") : T("One More Episode?"), askMore]);
            btns.push(pin, ["who", T("Change Profile"), function () { TV.askWho(true); }]);
        }
        page.root.className = "fam is-" + mode + (page.root.classList.contains("is-on") ? " is-on" : "");
        page.box.innerHTML = "<div class='fam__face'>" + MOON + "<b class='fam__z'>z</b><b class='fam__z'>z</b><b class='fam__z'>z</b></div><h1 class='fam__title'>" + esc(title) + "</h1><p class='fam__text'>" + esc(text) + "</p>";
        var row = el("div", "fam__btns"), tiles = btns.map(function (b) { var d = el("div", "alert__btn fam__btn", esc(b[1])); d._run = b[2]; d.setAttribute("data-k", b[0]); row.appendChild(d); return d; });
        page.box.appendChild(row);
        page.nav.setTiles(tiles, 0);
    }
    // back to what fell asleep, at the same place
    function wakeUp() {
        var a = asleep;
        asleep = null;
        closePage();
        if (!a) return;
        if (a.ch) { TV.live.play(a.ch); return; }
        if (a.item && (a.item.kind === "movie" || a.item.kind === "series")) TV.detail.playVersion(a.item, a.ep ? { season: +a.ep.season, episode: +a.ep.episode } : null, Math.max(0, a.pos - 5));
    }

    /* ---------- more time ---------- */
    function give(pid, m, id) {
        var l = TV.load(key(pid), null) || {}, now = W.now(), out = {};
        Object.keys(l).forEach(function (k) { if (l[k] && now - l[k].at < 3 * 86400000) out[k] = l[k]; });
        out[id || TV.uid()] = { at: now, m: m };
        TV.save(key(pid), out);
        TV.log("family: " + m + " more minutes");
    }
    // a menu of minutes; back: what Back does there
    function pickTime(done) {
        TV.menu(T("How much more time?"), [15, 30, 60, 90].map(function (m) { return { label: T("{n} Minutes", { n: m }), focus: m === 30, run: function () { done(m); } }; }).concat([{ label: T("Until Tomorrow"), run: function () { done(ALL_DAY); } }]));
    }
    var wrong = 0, shutUntil = 0;
    // (3.3) the grown-up's code (the Settings' one), for more time and for a kids profile's All Settings
    function grown(why, then) {
        var pin = TV.pref("settingsPin");
        if (!pin) { TV.alert({ title: T("No Code Yet"), message: T("A grown-up chooses it on their own profile: Settings > Privacy > Lock the Settings.") }); return; }
        if (Date.now() < shutUntil) { TV.toast(T("Too many wrong codes: wait a few minutes.")); return; }
        var close = TV.askPin({ title: T("Grown-Up's Code"), message: why,
            check: function (c) {
                if (TV.pinHash(c) === pin) { wrong = 0; return true; }
                if (++wrong >= 5) { wrong = 0; shutUntil = Date.now() + 5 * MIN; setTimeout(function () { close(); TV.toast(T("Too many wrong codes: wait a few minutes.")); }, 0); }
                return false;
            },
            onDone: then });
    }
    function code() { grown(T("Type the code of the Settings to give more time."), function () { pickTime(function (m) { cancelAsk(); give(me().id, m); if (page) draw("yes", m); }); }); }

    /* ---------- the question to the parent ----------
       ask: { id, m, until, no }, kept so that closing APL TV does not lose the answer */
    var ask = null, askT = null;
    try { ask = JSON.parse(global.localStorage.getItem("apltv.famAsk") || "null"); } catch (e) {}
    function keepAsk(a) { ask = a; try { if (a) global.localStorage.setItem("apltv.famAsk", JSON.stringify(a)); else global.localStorage.removeItem("apltv.famAsk"); } catch (e) {} }
    // how long: the end of the movie that fell asleep, else an episode as long as the one before
    function minutesWanted() { var a = asleep; return Math.max(10, Math.min(120, Math.round(a ? (a.rem !== null && a.rem > 1 ? a.rem : a.len) || 30 : 30))); }
    function askMore() {
        var A = TV.account, p = me(), m = minutesWanted();
        draw("wait");
        A.remote.seal(JSON.stringify({ n: p.name || "", c: p.color || "", p: /^e:/.test(p.pic || "") ? p.pic : "", m: m, t: asleep && !(asleep.item && TV.folders.own(asleep.item) && !TV.folders.named(asleep.item)) ? String(asleep.title || "").slice(0, 80) : "" })).then(function (box) {
            return A.call("/v1/family/ask", { body: { box: box } });
        }).then(function (r) {
            W.setTime(r.now);
            keepAsk({ id: r.id, m: m, pid: p.id, until: Date.now() + (r.expires - r.now) });
            tell({ q: r.id });
            alertPhone(r.code, m);
            look(3000);
        }).catch(function (e) {
            TV.log("family: the question did not leave: " + (e && (e.code || e.message)));
            if (page && page.mode === "wait") draw("off");
        });
    }
    function look(ms) { clearTimeout(askT); askT = setTimeout(answered, ms); }
    // the answer: asked every 4 s at first, every 10 s after three minutes
    function answered() {
        var a = ask;
        clearTimeout(askT);
        if (!a || !a.id || !TV.account || !TV.account.signedIn()) return;
        TV.account.call("/v1/family/ask/" + a.id).then(function (r) {
            W.setTime(r.now);
            if (!ask || ask.id !== a.id) return;
            if (r.state === "asked") { look(a.until - Date.now() > 17 * MIN ? 4000 : 10000); return; }
            keepAsk(r.state === "no" ? { no: Date.now() + 30 * MIN } : null);
            if (r.state === "yes") { give(a.pid, r.m || a.m, a.id); if (page && me().id === a.pid) draw("yes", r.m || a.m); }
            else if (page) draw(r.state === "no" ? "no" : "late");
            TV.log("family: the answer is " + r.state);
        }, function (e) {
            if (e.status === 404) { keepAsk(null); if (page && page.mode === "wait") draw("late"); return; }
            if (Date.now() < a.until) look(10000); else { keepAsk(null); if (page && page.mode === "wait") draw("late"); }
        });
    }
    function cancelAsk() {
        clearTimeout(askT);
        if (ask && ask.id) { TV.account.call("/v1/family/cancel", { body: { id: ask.id } }).catch(function () {}); tell({ off: ask.id }); }
        if (ask && !ask.no) keepAsk(null);
    }
    /* The alert of the ntfy app: no name, no title (the topic goes through ntfy's server), two buttons that answer the
       account's server with this question's code */
    function alertPhone(c, m) {
        var topic = TV.pref("familyTopic"), at = TV.account.server() + "/v1/family/" + c;
        if (!topic) return;
        send(topic, { title: T("One More Episode?"), message: T("A child asks for about {n} more minutes on APL TV.", { n: m }), priority: 4, tags: ["crescent_moon"], actions: [
            { action: "http", label: T("Yes"), url: at + "/yes", method: "POST", clear: true }, { action: "http", label: T("No"), url: at + "/no", method: "POST", clear: true }] });
    }
    function send(topic, o) {
        o.topic = topic;
        return TV.http("https://ntfy.sh/", { method: "POST", body: JSON.stringify(o), timeout: 10000 }).then(function (r) { if (r.status !== 200) throw new Error("HTTP " + r.status); return true; }).catch(function (e) { TV.log("family: ntfy: " + e.message); return false; });
    }
    // to the account's other screens now open (js/remote.js)
    function tell(x) { x.k = "fam"; if (TV.remote && TV.remote.tell) TV.remote.tell(x); }

    /* ---------- the parent's side: any screen of the account on a grown-up's profile ---------- */
    function parent() { return !!(TV.account && TV.account.signedIn() && !TV.profiles.isKid() && !TV.profiles.isSimple() && anyKid()); }
    var shown = {}, closeAsk = null, pulledAt = 0;
    function pull() {
        if (!parent() || document.hidden) return;
        pulledAt = Date.now();
        TV.account.call("/v1/family/asks").then(function (r) { (r.asks || []).forEach(show); }, function () {});
    }
    function show(a) {
        if (!parent() || shown[a.id]) return;
        if (TV.$("alert").classList.contains("is-open") || document.body.classList.contains("is-booting")) { setTimeout(function () { if (Date.now() - pulledAt > 2500) pull(); }, 3000); return; }
        shown[a.id] = 1;
        TV.account.remote.open(a.box).then(function (t) {
            var q = JSON.parse(t), done = false;
            function answer(yes) {
                done = true; closeAsk = null;
                TV.account.call("/v1/family/answer", { body: { id: a.id, yes: yes } }).then(function () { tell({ a: a.id }); TV.toast(T("Answer sent")); }, function (e) {
                    TV.toast(e.status === 409 ? T("Someone already answered.") : e.status === 410 ? T("Too late: the question waited more than 20 minutes.") : TV.account.why(e), true);
                });
            }
            var face = el("div", "fam__who", TV.profileBadge({ name: q.n, color: q.c, pic: q.p }, 120));
            if (TV.haptic) TV.haptic("heavy");
            var close = TV.alert({ title: q.n ? T("{name} asks for one more episode", { name: q.n }) : T("A child asks for one more episode"), message: T("About {n} minutes.", { n: +q.m || 30 }) + (q.t ? "\n" + String(q.t).slice(0, 80) : ""), node: face,
                buttons: [{ label: T("Yes"), run: function () { answer(true); } }, { label: T("No"), run: function () { answer(false); } }], onCancel: function () { closeAsk = null; done = true; } });
            closeAsk = { id: a.id, close: close };
            // answered elsewhere, or too late: the question goes from this screen
            (function still() { setTimeout(function () { if (done) return; TV.account.call("/v1/family/ask/" + a.id).then(function (r) { if (done) return; if (r.state === "asked") still(); else gone(a.id); }, still); }, 8000); })();
        }).catch(function (e) { TV.log("family: a question that does not open (" + e.message + ")"); });
    }
    function gone(id) { if (closeAsk && closeAsk.id === id) { var c = closeAsk.close; closeAsk = null; c(); } }
    // a word from another screen of the account (js/remote.js): a question, an answer, a question taken back, new limits
    function heard(x) {
        if (x.q) pull();
        if (x.a && ask && ask.id === x.a) answered();
        if (x.off) gone(x.off);
        if (x.s && TV.account) TV.account.syncNow().catch(function () {});
    }
    // new limits or more time from here: on the child's screen at once
    function spread() { if (TV.account && TV.account.signedIn()) TV.account.syncNow().then(function () { tell({ s: 1 }); }, function () {}); }

    /* ---------- the profiles (js/ui.js Who's Watching) ----------
       the code a profile asks: a grown-up's one when APL TV opens, and another child's once this one's time is up */
    function codeFor(p) {
        var pin = TV.pref("settingsPin");
        if (!pin || p.pin || !anyKid()) return "";
        // (a phone last used on a grown-up's profile is a grown-up's phone)
        // (3.4) and a kids profile is never left without it: its limits would hold nobody
        if (!p.kid && !p.simple) return !TV.profiles.isKid() && (TV.profiles.wasPicked() || TV.PHONE) ? "" : pin;
        return p.kid && p.id !== me().id && on() && state().left <= 0 ? pin : "";
    }

    /* ---------- the parent's pages (Settings > Profiles > the child's profile) ---------- */
    function bedText(m) { return m ? hour(m % ALL_DAY) : T("Off"); }
    function perDay(m) { return m ? TV.runtime(m) : T("No Limit"); }
    function summary(f) { return f ? [f.s ? TV.runtime(f.s) : "", f.bs ? hour(f.bs % ALL_DAY) : ""].filter(Boolean).join(" · ") || T("On") : T("Off"); }
    function row(p, k) {
        var f = rulesOf(p), locked = !supporter() && !f;
        return { label: T("Family Mode"), value: summary(f), icon: locked ? "lock" : "moon", acc: "chevron",
            desc: T("Minutes a day, a bedtime, and “one more episode?” answered from your phone. It limits APL TV, not the whole TV."),
            run: function () { if (locked) TV.becomeSupporter(T("Family Mode"), function () { k.redraw(p.name || T("Me")); }); else k.push(rulesPage(p.id, k)); } };
    }
    // the first limit: a code first, or the child opens the Settings and takes it away
    function withCode(then) {
        if (TV.pref("settingsPin")) { then(); return; }
        TV.alert({ title: T("Choose a Grown-Up's Code"), message: T("Four digits. It opens the Settings and the grown-ups' profiles, and gives more time on the TV. Without it, a child could take the limits away."), buttons: [{ label: T("Choose the Code"), run: function () {
            TV.askPin({ title: T("Choose a Code"), message: T("Four digits you will remember."), onDone: function (a) { setTimeout(function () {
                TV.askPin({ title: T("Type It Again"), wrong: T("Not the same code: type it again."), check: function (b) { return b === a; }, onDone: function () { TV.setPref("settingsPin", TV.pinHash(a)); TV.settingsOpenUntil = Date.now() + 10 * MIN; TV.setPref("whoAtStart", true); then(); } });
            }, 60); } });
        } }, { label: T("Cancel") }] });
    }
    function rulesPage(id, k) {
        var p = profile(id), title = T("Family Mode");
        if (!p) return { title: title, rows: [] };
        var f = p.fam || {}, rows = [];
        function set(name, v) {
            withCode(function () {
                var n = Object.assign({}, (profile(id) || p).fam);
                if (v) n[name] = v; else delete n[name];
                if (!n.z) try { n.z = global.Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
                TV.profiles.update(id, { fam: n.s || n.w || n.bs || n.bw ? n : null });
                spread();
                k.redraw(title);
            });
        }
        function pick(label, name, list, text, desc, usual) {
            var now = f[name] || usual || 0;
            rows.push({ label: label, value: text(now), acc: "chevron", desc: desc, run: function () {
                TV.menu(label, list.map(function (v) { return { label: text(v), check: now === v, focus: now === v, run: function () { set(name, v); } }; }));
            } });
        }
        var mins = [0, 20, 30, 45, 60, 75, 90, 120, 150, 180, 240], beds = [0], wakes = [], i;
        for (i = 1080; i <= 1560; i += 15) beds.push(i);
        for (i = 300; i <= 660; i += 15) wakes.push(i);
        rows.push({ section: T("School Days") });
        pick(T("Time a Day"), "s", mins, perDay, T("How long this profile can watch on a school day, all your screens together. A movie or an episode with 20 minutes left at most goes to its end."));
        pick(T("Bedtime"), "bs", beds, bedText, T("The evenings before a school day."));
        if (f.bs || f.bw) pick(T("Wake-Up Time"), "ks", wakes, hour, T("APL TV stays asleep from bedtime until then."), 420);
        rows.push({ section: T("Weekend") });
        pick(T("Time a Day"), "w", mins, perDay, T("How long this profile can watch on a day without school, all your screens together."));
        pick(T("Bedtime"), "bw", beds, bedText, T("The evenings before a day without school."));
        if (f.bs || f.bw) pick(T("Wake-Up Time"), "kw", wakes, hour, T("APL TV stays asleep from bedtime until then."), 480);
        if (rulesOf(p)) {
            rows.push({ section: T("Settings") });
            var names = [0, 1, 2, 3, 4, 5, 6].map(function (n) { return new Date(2001, 0, 7 + n, 12).toLocaleDateString(TV.locale, { weekday: "long" }); }), order = [1, 2, 3, 4, 5, 6, 0], days = f.d || SCHOOL;
            rows.push({ label: T("School Days"), value: T("{n} days", { n: days.length }), acc: "chevron", desc: order.filter(function (n) { return days.indexOf(n) >= 0; }).map(function (n) { return names[n]; }).join(", "), run: function () {
                TV.menu(T("School Days"), function () {
                    var now = ((profile(id) || p).fam || {}).d || SCHOOL;
                    return order.map(function (n) { return { label: names[n], check: now.indexOf(n) >= 0, keep: true, run: function () { set("d", now.indexOf(n) >= 0 ? now.filter(function (x) { return x !== n; }) : now.concat([n]).sort()); } }; });
                });
            } });
            rows.push({ label: T("Give More Time Now"), icon: "plus", acc: "chevron", desc: leftText(p), run: function () { pickTime(function (m) { give(id, m); spread(); TV.toast(T("More time given")); k.redraw(title); }); } });
            rows.push({ label: T("This Week"), icon: "calendar", acc: "chevron", desc: T("The minutes of each day, and what was watched most."), run: function () { k.push(weekPage(id)); } });
            rows.push(topicRow(title, k));
            // the evening follows the family's zone, whatever the TV's clock says; a trip: this screen's again
            if (f.z) rows.push({ label: T("Time Zone"), value: String(f.z).split("/").pop().replace(/_/g, " "), desc: T("Bedtime follows this time zone, even if the TV's clock is changed. On a trip, OK takes this screen's."), run: function () { try { set("z", global.Intl.DateTimeFormat().resolvedOptions().timeZone); } catch (e) {} } });
            rows.push({ label: T("Turn Off Family Mode"), icon: "close", danger: true, desc: T("The limits of this profile are taken away."), run: function () { TV.profiles.update(id, { fam: null }); spread(); k.redraw(title); } });
        }
        return { title: title, icon: "moon", rows: rows, rebuild: function () { return rulesPage(id, k); }, preview: function () { return "<div class='fam__pv'>" + MOON + "</div>"; },
            desc: T("It limits APL TV, not the whole TV. The TV never cuts: it lets the end play, then says good night. Another child's profile can have its own code too.") };
    }
    function leftText(p) {
        var s = state(p);
        return (s.left > 0 ? (s.left === Infinity ? T("No limit now.") : T("Time left now: {t}.", { t: TV.runtime(Math.round(s.left)) })) : s.why === "bed" ? T("Asleep until {t}.", { t: hour(s.wakes) }) : T("Time is up for today.")) + " " + T("Watched today: {t}.", { t: TV.runtime(s.used) || "0 min" });
    }
    /* The ntfy app: a topic made here (its name is the key: nobody can guess it), shown as a code to scan */
    function topicRow(title, k) {
        var t = TV.pref("familyTopic") || "";
        function made() { var s = "apltv-", a = global.crypto.getRandomValues(new Uint8Array(14)); for (var i = 0; i < a.length; i++) s += "abcdefghijkmnpqrstuvwxyz23456789".charAt(a[i] % 32); return s; }
        function code() {
            var q = el("div", "alert__qr"), link = "https://ntfy.sh/" + TV.pref("familyTopic");
            q.appendChild(TV.qr.canvas(link, 300));
            q.appendChild(el("div", "alert__qrurl", esc(link.replace("https://", ""))));
            TV.alert({ title: T("The ntfy App"), message: T("Install the free ntfy app on your phone, then scan this code to follow the topic. Keep its name for the grown-ups."), node: q, buttons: [
                { label: T("Send a Test"), run: function () { send(TV.pref("familyTopic"), { title: "APL TV", message: T("It works: a child's question will come here, with Yes and No."), tags: ["crescent_moon"] }).then(function (ok) { TV.toast(ok ? T("Sent: look at your phone.") : T("It did not leave: check the Internet connection."), !ok); }); } }, { label: T("Close") }] });
        }
        return { label: T("Ask on My Phone"), value: t ? "ntfy" : "APL TV", icon: "phone", acc: "chevron",
            desc: T("Open APL TV on your phone with this account: the child's question shows there. With the free ntfy app, it comes as an alert with Yes and No, wherever you are; it never says the child's name nor a title."),
            run: function () {
                if (!t) { TV.setPref("familyTopic", made()); k.redraw(title); code(); return; }
                TV.menu(T("Ask on My Phone"), [{ label: T("Show the Code"), icon: "phone", run: code }, { label: T("New Topic"), icon: "refresh", run: function () { TV.setPref("familyTopic", made()); k.redraw(title); code(); } },
                    { label: T("Turn Off"), icon: "close", danger: true, run: function () { TV.setPref("familyTopic", ""); k.redraw(title); } }]);
            } };
    }
    /* The seven days until now: minutes of each, and the titles most watched */
    function week(id) {
        var p = profile(id), f = rulesOf(p) || {}, now = W.now(), w = wall(now, f.z), today = dayAt(f, w), log = W.read(id), days = [], by = {}, names = {}, total = 0, i;
        for (i = 6; i >= 0; i--) {
            var n = today - i, a = momentOf(f, w, now, n * ALL_DAY + starts(f, n)), b = i ? momentOf(f, w, now, (n + 1) * ALL_DAY + starts(f, n + 1)) - 1 : now, m = W.minutes(id, a, b), d = new Date(n * 86400000), utc = { timeZone: "UTC" };
            total += m;
            days.push({ min: m, max: (school(f, n) ? f.s : f.w) || 0, name: d.toLocaleDateString(TV.locale, Object.assign({ weekday: "long", day: "numeric", month: "long" }, utc)), ch: d.toLocaleDateString(TV.locale, Object.assign({ weekday: "narrow" }, utc)) });
            var o = log.days[W.dayOf(a + 6 * 3600000)];
            if (o) Object.keys(o.t).forEach(function (t) { by[t] = (by[t] || 0) + o.t[t][0]; });
        }
        log.titles.forEach(function (t) { names[t.key] = t.name; });
        return { days: days, total: total, most: Object.keys(by).filter(function (t) { return names[t]; }).sort(function (a, b) { return by[b] - by[a]; }).slice(0, 5).map(function (t) { return { name: names[t], min: by[t] }; }) };
    }
    function weekPage(id) {
        var x = week(id), top = Math.max.apply(null, x.days.map(function (d) { return Math.max(d.min, d.max); }).concat([30])), rows = [];
        rows.push({ label: T("In Seven Days"), value: TV.runtime(x.total) || "0 min", desc: T("About {t} a day, on all your screens.", { t: TV.runtime(Math.round(x.total / 7)) || "0 min" }) });
        rows.push({ section: T("Watched Most") });
        if (!x.most.length) rows.push({ label: T("Nothing watched yet"), desc: T("This page fills up as this profile watches.") });
        x.most.forEach(function (m) { rows.push({ label: m.name, value: TV.runtime(m.min) || "0 min" }); });
        rows.push({ section: T("Day by Day") });
        x.days.slice().reverse().forEach(function (d) { rows.push({ label: d.name, value: TV.runtime(d.min) || "0 min", desc: d.max ? T("Limit: {t}.", { t: TV.runtime(d.max) }) : "" }); });
        return { title: T("This Week"), icon: "calendar", rows: rows, rebuild: function () { return weekPage(id); }, desc: T("The last seven days of this profile, only on your screens."),
            preview: function () {
                return "<div class='fam__week'>" + x.days.map(function (d) { return "<span><u" + (d.max && d.min > d.max ? " class='is-over'" : "") + " style='height:" + Math.round(d.min / top * 150) + "px'></u><em>" + esc(d.ch) + "</em></span>"; }).join("") + "</div>";
            } };
    }
    // on Sunday, once: the week is ready
    function sunday() {
        if (!parent() || document.hidden || busy() || (TV.osd && TV.osd.playing())) return;
        var f = rulesOf(TV.profiles.list().filter(rulesOf)[0]), w = wall(W.now(), f.z), n = Math.floor(w / ALL_DAY);
        if (weekday(n) !== 0 || w % ALL_DAY < 600 || TV.load("famWeek", 0) === n) return;
        TV.save("famWeek", n);
        TV.toast(T("The children's week is ready: Settings > Profiles > Family Mode."), true);
    }
    // the child's own page (Settings on a kids profile)
    function kidRow() {
        if (!on()) return null;
        var s = state();
        return { label: T("Time Left Today"), value: s.left === Infinity ? T("No Limit") : TV.runtime(Math.round(s.left)) || "0 min", icon: "moon", desc: T("Chosen by your grown-ups.") };
    }

    /* ---------- when ---------- */
    // the right time for a child's screen: from the server at the start, after a clock change, and every half hour
    function askTime() { if ((on() || parent()) && TV.account && TV.account.signedIn()) TV.account.call("/v1/family/asks").then(function (r) { if (r.now) W.setTime(r.now); if (parent()) (r.asks || []).forEach(show); }, function () {}); }
    setInterval(tick, TICK);
    setInterval(function () { askTime(); }, 30 * MIN);
    setInterval(function () { if (parent() && !document.hidden && Date.now() - pulledAt > (TV.remote && TV.remote.live && TV.remote.live() ? 5 * MIN : 40000)) pull(); }, 20000);
    setInterval(sunday, 5 * MIN); setTimeout(sunday, 60000);
    setTimeout(function () { askTime(); if (ask && ask.id) answered(); }, 4000);
    W.onJump(askTime);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) { setTimeout(tick, 300); askTime(); if (parent() && TV.remote && TV.remote.wake) TV.remote.wake(); } });

    TV.family = {
        on: on, last: last, codeFor: codeFor, row: row, kidRow: kidRow, grown: grown, heard: heard,
        // a parent's phone keeps the link of js/remote.js open while APL TV is in front
        waits: function () { return parent() && !document.hidden; },
        blocked: function () { return on() && state().left <= 0; },
        // tests
        _state: state, _tick: tick, _week: week, _page: function () { return page ? page.mode : ""; }, _give: give, _wall: wall, _asleep: function () { return asleep; }, _pull: pull
    };
})(window);

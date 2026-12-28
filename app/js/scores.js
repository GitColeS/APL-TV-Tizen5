/* ============================================================
   scores.js: (2.3) the scores over a video.

   While a channel, a movie or an episode plays full screen, the live
   score of the matches you follow (Sports, Favorites) in a small card
   at the top right, and a bubble when one of them scores: OK while it
   shows, the match's channel (Sports finds it in your lists).
   15 minutes before a match of one of your teams: a message, Watch
   (its channel, or its page when none shows it) or Not Now.

   Settings (next to Hide Scores) and Sports' Options: Scores Over the
   Video and Reminder Before a Match, each off at first. js/sports.js
   reads the scores, one request a minute at most, none without
   favourites. Hide Scores: no score at all, the reminder still comes.
   Never on a kids profile. The card goes away while the player's bar,
   a list, a menu or a message is open; it never covers the subtitles
   (they are at the bottom).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc;
    var EVERY = 60000, ROWS = 3;
    var GOAL = { soccer: 1, hockey: 1, handball: 1 }, POINTS = { football: 1, rugby: 1, baseball: 1 };     // a bubble for these (a basket every minute: not)
    var box = null, card = null, bubble = null, remind = null;
    var data = { live: [], soon: [] }, asked = 0, asking = false, last = {}, told = {}, bubbleFor = null, bubbleTimer = null, fastTimer = null;
    var peekUntil = 0, peekSig = "", sig = "";

    function kid() { return !!(TV.profiles && TV.profiles.isKid && TV.profiles.isKid()); }
    function wantScores() { return !!TV.pref("sportsOverlay") && !kid(); }
    function wantAlert() { return !!TV.pref("sportsAlert") && !kid(); }
    function spoil() { return !!TV.pref("spoilerFree"); }
    function full() { return !!(TV.osd && TV.osd.isOpen && TV.osd.isOpen()) && !(TV.multiview && TV.multiview.isOpen && TV.multiview.isOpen()); }
    // nothing over the player's bar, its lists, a menu or a message (its own screen in front, the bar hidden)
    function clear() {
        var o = TV.$("osd");
        return full() && TV.topNav() === TV.osd.screenNav && !!o && !o.classList.contains("is-shown") && !o.classList.contains("has-list");
    }

    function build() {
        if (box) return;
        box = el("div", "scores");
        card = el("div", "scores__card");
        bubble = el("div", "scores__bubble");
        box.appendChild(card); box.appendChild(bubble);
        document.body.appendChild(box);
        // a click or a tap on the bubble: its channel, as OK
        bubble.addEventListener("click", function (e) { e.stopPropagation(); goBubble(); }, false);
    }

    /* ---------- the minute's scores ---------- */
    function check() {
        // (2.5) js/stadium.js: the lights want the scores too, and a channel with its own delay wants them more often
        var S = TV.stadium;
        if (!(wantScores() || wantAlert() || (S && S.lights() && !kid())) || !TV.sports || !TV.sports.pulse || !full()) { hide(); return; }
        if (!asking && Date.now() - asked >= (S && S.fast() ? 25000 : EVERY)) ask();
        paint();
    }
    function ask() {
        asking = true;
        asked = Date.now();
        // (2.5) held back until the picture of this channel is there (js/stadium.js), else shown at once
        TV.sports.pulse(!!(TV.stadium && TV.stadium.fast())).then(function (r) { asking = false; r = r || { live: [], soon: [] }; if (TV.stadium) TV.stadium.pass(r, got); else got(r); }, function (e) { asking = false; TV.log("scores: " + (e && e.message)); });
    }
    function got(r) {
        var was = last;
        data = r;
        last = {};
        r.live.forEach(function (b) {
            last[b.id] = [b.sa, b.sb];
            var p = was[b.id];
            if (!p || b.ev || !(GOAL[b.sport] || POINTS[b.sport])) return;
            // its score went up since the last minute: a goal (the first look at it says nothing)
            if (+b.sa > +p[0] || +b.sb > +p[1]) { goal(b, +b.sa > +p[0] ? b.a : b.b); if (TV.stadium && !spoil()) TV.stadium.scored(b, +b.sa > +p[0] ? "a" : "b"); }
        });
        if (wantAlert()) r.soon.forEach(function (b) { if (!told[b.id]) { told[b.id] = 1; reminder(b); } });
        paint();
    }

    /* ---------- the card ---------- */
    function row(b) {
        var st = "<span class='scores__st" + (b.live ? " is-live" : "") + "'>" + esc(b.st) + "</span>";
        if (b.ev) return "<div class='scores__row is-ev'><i style='background-image:" + esc(b.la) + "'></i><span class='scores__n'>" + esc(b.a) + "</span>" + st + "</div>";
        return "<div class='scores__row'><i style='background-image:" + esc(b.la) + "'></i><span class='scores__n'>" + esc(b.a) + "</span><b>" + esc(b.sa) + "</b>" +
               "<b>" + esc(b.sb) + "</b><span class='scores__n'>" + esc(b.b) + "</span><i style='background-image:" + esc(b.lb) + "'></i>" + st + "</div>";
    }
    function paint() {
        build();
        var list = wantScores() && !spoil() ? data.live : [];
        if (TV.league && list.length) TV.league.want(list);
        var html = list.slice(0, ROWS).map(function (b) { return row(b) + (TV.league ? TV.league.line(b) : ""); }).join("") + (list.length > ROWS ? "<div class='scores__more'>" + esc("+" + T("{n} more", { n: list.length - ROWS }).replace(/^\+/, "")) + "</div>" : "");
        if (html !== sig) { sig = html; card.innerHTML = html; }
        /* Light Mode on an Android TV hides the page over a still video (js/osd.js stillOk): there the card shows for
           12 s when a score changes or the video starts, then goes; elsewhere it stays */
        var k = list.map(function (b) { return b.id + b.sa + "-" + b.sb; }).join(",");
        if (k !== peekSig) { peekSig = k; peekUntil = Date.now() + 12000; }
        var on = !!list.length && clear() && (!TV.SMALL || Date.now() < peekUntil);
        card.classList.toggle("is-on", on);
        bubble.classList.toggle("is-on", !!bubbleFor && clear());
        box.classList.toggle("is-on", on || (!!bubbleFor && clear()));
        // while something shows: hidden at once when the bar or a menu opens
        clearTimeout(fastTimer);
        if (on || bubbleFor || remind) fastTimer = setTimeout(paint, 700);
    }
    function hide() {
        if (!box) return;
        clearTimeout(fastTimer);
        card.classList.remove("is-on"); bubble.classList.remove("is-on"); box.classList.remove("is-on");
        if (!full()) { endBubble(); peekSig = ""; }
    }

    /* ---------- a goal ---------- */
    function goal(b, who) {
        if (!wantScores() || spoil()) return;
        clearTimeout(bubbleTimer);
        bubbleFor = b;
        bubble.innerHTML = "<div class='scores__big'>" + esc(GOAL[b.sport] ? T("Goal!") : T("Score!")) + "</div><div class='scores__who'>" + esc(who) + "</div>" +
            "<div class='scores__line'><i style='background-image:" + esc(b.la) + "'></i>" + esc(b.a + " " + b.sa + " - " + b.sb + " " + b.b) + "<i style='background-image:" + esc(b.lb) + "'></i></div>" +
            "<div class='scores__hint'>" + esc(TV.PHONE ? T("Tap to Watch") : T("OK to Watch")) + "</div>";
        bubbleTimer = setTimeout(endBubble, 12000);
        paint();
        // its channels looked for now: OK plays at once. (2.5) Already on one of them: nothing to press
        TV.sports.channels(b.m).then(function (chs) {
            var now = playingChannel(), h = bubble.querySelector(".scores__hint");
            if (bubbleFor === b && h && now && chs.some(function (c) { return c.id === now.id; })) h.style.display = "none";
        }, function () {});
    }
    function endBubble() { clearTimeout(bubbleTimer); bubbleFor = null; if (bubble) bubble.classList.remove("is-on"); }
    function goBubble() {
        var b = bubbleFor;
        if (!b) return false;
        endBubble();
        paint();
        watch(b);
        return true;
    }
    // OK while the bubble shows (the bar hidden): its channel
    TV.addHotkey(function (code) {
        if (code !== TV.KEY.ENTER || !bubbleFor || !clear()) return false;
        TV.sound.select();
        goBubble();
        return true;
    });

    /* ---------- the match's channel (or its page) ---------- */
    function playingChannel() { return TV.osd.vodNow && TV.osd.vodNow() ? null : (TV.osd.current && TV.osd.current()) || null; }
    function watch(b) {
        TV.sports.channels(b.m).then(function (chs) {
            var now = playingChannel();
            if (chs.length && now && chs.some(function (c) { return c.id === now.id; })) return;          // already on it
            if (TV.osd.isOpen()) TV.osd.close();
            setTimeout(function () {
                if (chs.length) TV.live.play(chs[0], chs);
                else TV.sports.open(b.m);
            }, 60);
        });
    }

    /* ---------- 15 minutes before a match of your teams ---------- */
    function reminder(b) {
        build();
        var now = playingChannel();
        // its channel already on
        TV.sports.channels(b.m).then(function (chs) {
            if (now && chs.some(function (c) { return c.id === now.id; })) return;
            if (!full() || remind) return;
            var mins = Math.max(1, Math.round((b.start - Date.now()) / 60000));
            var r = el("div", "scores__remind glass");
            r.innerHTML = "<div class='scores__when'>" + esc(T("In {n} min", { n: mins })) + " · " + esc(b.league) + "</div>" +
                "<div class='scores__line'><i style='background-image:" + esc(b.la) + "'></i>" + esc(b.ev ? b.a + " · " + b.b : b.a + " - " + b.b) + (b.lb ? "<i style='background-image:" + esc(b.lb) + "'></i>" : "") + "</div>" +
                (chs.length ? "<div class='scores__on'>" + esc(T("On {name}", { name: chs[0].name })) + "</div>" : "");
            var btns = el("div", "scores__btns"), watchBtn = el("div", "btn btn--primary", TV.icon("play", 26) + esc(T("Watch"))), notBtn = el("div", "btn", esc(T("Not Now")));
            btns.appendChild(watchBtn); btns.appendChild(notBtn);
            r.appendChild(btns);
            box.appendChild(r);
            var timer = null, nav = new TV.Nav({
                onSelect: function (i) { done(); if (i === 0) watch(b); },
                onBack: function () { done(); }
            });
            function done() { clearTimeout(timer); TV.popNav(nav); if (r.parentNode) r.parentNode.removeChild(r); remind = null; box.classList.remove("has-remind"); paint(); }
            remind = { b: b, done: done };
            box.classList.add("has-remind");
            TV.pushNav(nav);
            nav.setTiles([watchBtn, notBtn], 0);
            timer = setTimeout(done, 30000);                    // Not Now, by itself after 30 s
            TV.log("scores: reminder for " + b.a + " - " + b.b);
        });
    }

    // the player closed: the reminder goes with it
    function tick() {
        check();
        if (remind && !full()) remind.done();
    }
    setInterval(tick, 5000);

    TV.scores = {
        // js/osd.js: the page stays over the video while something shows in a corner
        busy: function () { return !!box && (box.classList.contains("is-on") || !!remind); },
        // Settings and Sports' Options: a switch changed
        changed: function () { asked = 0; tick(); },
        // development: what the corner knows
        debug: function () { return { data: data, last: last, told: told, bubble: !!bubbleFor, remind: !!remind, asked: asked }; },
        test: TV.DEV ? function (b, who) { build(); if (who) goal(b, who); else reminder(b); } : undefined
    };
})(window);

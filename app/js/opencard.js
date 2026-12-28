/* ============================================================
   opencard.js: (3.0) opening cards, as on Netflix's TV home. A
   poster you stay on (0.8 s) in a row of Home, in Movies or in
   Series widens into a wide card in its own row: its picture, its
   name, one line (new episode or time left, rating, year or
   seasons), then its trailer inside it. The others in the row step
   aside. Moving on closes it at once (120 ms).
   How it moves: the wide card is laid over the poster at its final
   size and shown through a window that slides open; the neighbors
   slide with it. Only transform and opacity change, so the page is
   never laid out again. Nothing is made, read or asked while keys
   come: a timer, and that is all.
   Not on phones (no title is "selected" there) nor while the mouse
   leads (the row would slide away under it), not in Light Mode
   unless asked for (Settings > Display > Appearance), not over the
   wide cards (js/look.js Movie and Series Cards: Wide Pictures).
   (3.2, #211) Large: one and a half times as wide and as high, 2.25
   times the picture. It grows from the poster's own height while its
   window opens, and the rows under it step down with it.
   The trailer is js/preview.js's, with all its rules.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data, html = document.documentElement;
    var LOOK = 350, OPEN = 800, LATE = 3500, OUT = 120, AIR = 18;
    var cur = null, looks = null, opens = null, lates = null, closing = null;

    // Settings: on at first, except in Light Mode and with Reduce Motion (the row would jump)
    function wanted() {
        var v = TV.pref("openCards");
        return v === undefined || v === null ? !TV.SMALL && !TV.pref("reduceMotion") : !!v;
    }
    // (3.2, #211) how much bigger than the poster's height it may be
    var BIG = 1.5;
    function large() { return TV.pref("openCards") === "large"; }
    function on() { return wanted() && !TV.PHONE && !TV.PORTRAIT && !TV.NATIVE && !html.classList.contains("is-mouse"); }
    function live() { return html.classList.contains("is-lively"); }

    /* want(owner, item, still, card, box): the page "owner" has this title selected now, on this card of this row or grid
       (box: a TV.Strip or a TV.Grid). true: the card opens and has the trailer, the page's own preview stays away.
       item null: nothing is selected there any more (under a title's page or a menu, the card waits as it is) */
    function want(owner, item, still, card, box) {
        if (!item && cur && cur.owner === owner && TV.topNav() !== TV.shell.screen) return true;
        var can = !!item && !!card && card.classList.contains("card--poster") && (item.kind === "movie" || item.kind === "series") && on();
        if (can && cur && cur.card === card && cur.item === item && card.parentNode) {
            cur.still = still;
            if (cur.o) trailer(cur); else if (!looks && !opens && !lates) arm(cur);
            return !cur.plain;
        }
        drop();
        if (!can) return false;
        cur = { owner: owner, item: item, still: still, card: card, box: box };
        arm(cur);
        return true;
    }
    function leave(owner) { if (cur && (!owner || cur.owner === owner)) drop(true); }
    // (3.1, #211) Preview Delay on Right Away: the card itself opens sooner too
    function soon() { return !!TV.preview && TV.preview.delay() < 1000; }
    function openAt() { return soon() ? 450 : OPEN; }
    function arm(w) {
        clear();
        looks = setTimeout(function () { looks = null; if (ok(w)) look(w); }, soon() ? 150 : LOOK);
        opens = setTimeout(function () { opens = null; w.due = true; open(w); }, openAt());
        // no picture of it: it stays a poster, and the page's own preview has it (Trailer Previews)
        lates = setTimeout(function () { lates = null; if (cur === w && !w.o) plain(w); }, LATE);
    }
    function clear() { clearTimeout(looks); clearTimeout(opens); clearTimeout(lates); looks = opens = lates = null; }
    function ok(w) { return cur === w && !document.hidden && !!w.card.parentNode && w.card.classList.contains("is-focused") && w.still(); }
    function plain(w) {
        clearTimeout(lates); lates = null;
        if (cur !== w || w.plain) return;
        w.plain = true;
        if (TV.preview && w.still()) TV.preview.want(w.owner, w.item, w.still);
    }

    /* ---------- before it opens: what TMDB knows, the picture and the name's drawing, downloaded and decoded ---------- */
    function look(w) {
        var it = w.item, done = function (m) {
            if (cur !== w || w.asked) return;
            w.asked = true;
            w.meta = m || null;
            var own = D.ownInfo && D.ownInfo(it), url = (own && it.backdrop) || (m && m.backdrop) || it.backdrop || "";
            if (!url) { w.none = true; open(w); return; }
            picture(TV.sized(url, large() ? "w1280" : "w780"), function (im) { w.pic = im; w.none = !im; open(w); });
            // the title's own drawing; its name in letters when there is none, or when your playlist's words come first
            if (m && m.logo && !own) picture(TV.sized(m.logo, "w500"), function (im) { w.logo = im; if (w.o && im) naming(w); });
        };
        if (TV.meta.enabled()) TV.meta.lookup(it).then(done, function () { done(null); }); else done(null);
    }
    function picture(url, then) {
        var im = new Image();
        im.onload = function () {
            if (im.naturalWidth < 60) { then(null); return; }
            if (im.decode) im.decode().then(function () { then(im); }, function () { then(im); }); else then(im);
        };
        im.onerror = function () { then(null); };
        im.src = url;
    }

    /* ---------- the line under it ---------- */
    function left(r) { return r && r.dur && !r.done && !r.upNext ? T("{n} min left", { n: Math.max(1, Math.round((r.dur - r.pos) / 60)) }) : ""; }
    // { text, cls }: what is new, or where you are. The same rules as the covers' own marks (js/ui.js seenMark, tags)
    function state(it) {
        var r = D.resumeOf(it.id), marks = TV.pref("coverMarks") !== false, st, air, ep;
        if (it.kind === "movie") return { text: !marks || D.watched(it) ? "" : left(r) };
        st = marks ? D.seriesState(it) : null;
        if (st && st.st === "new") return { text: st.season ? T("New Season") : T("New Episode"), cls: " is-mine" };
        air = TV.airing ? TV.airing(it.id) : null;
        if (air && air.isNew && !(r && r.at > air.when)) return { text: T("New Episode"), cls: " is-new" };
        ep = marks && left(r) && String(r.epLabel || "").split(" · ")[0];
        return { text: ep ? ep + " · " + left(r) : "" };
    }
    function line(w) {
        var it = w.item, m = w.meta || {}, s = state(it), bits = [], rate = w.card.querySelector(".card__rate .imdb"), y = m.year || it.year;
        // (3.1) in the Calendar, the day and the episode its cover says
        if (w.card._said) return "<span class='oc__state is-mine'>" + esc(w.card._said) + "</span>" + (m.imdb ? "<span class='dot'></span>" + TV.meta.imdbBadge(m.imdb) : "");
        if (s.text) bits.push("<span class='oc__state" + (s.cls || "") + "'>" + esc(s.text) + "</span>");
        // the mark the poster shows (yours when your playlist's words come first), else IMDb's
        if (rate) bits.push(rate.outerHTML); else if (m.imdb) bits.push(TV.meta.imdbBadge(m.imdb));
        if (it.kind === "series" && m.seasons) bits.push("<span>" + esc(m.seasons > 1 ? T("{n} seasons", { n: m.seasons }) : T("1 season")) + "</span>");
        else if (y) bits.push("<span>" + esc(String(y)) + "</span>");
        return bits.join("<span class='dot'></span>");
    }
    function naming(w) {
        var n = w.o.querySelector(".oc__name"), im = w.logo;
        if (!n) return;
        n.innerHTML = "";
        if (im) { im.className = "oc__logo"; im.alt = ""; n.appendChild(im); }
        else n.appendChild(el("div", "oc__title", esc(w.item.title || w.item.name || "")));
    }

    /* ---------- open ---------- */
    function open(w) {
        if (!w.due || w.o || cur !== w) return;
        if (w.none) { plain(w); return; }
        if (!w.pic) return;                              // still coming: it opens then
        if (!ok(w)) return;                              // (Back from a page: want() starts again)
        clear();
        tidy();
        var card = w.card, art = card.querySelector(".card__art"), w0 = art.offsetWidth, h0 = art.offsetHeight, k = w0 ? grown(w, art, h0) : 1, h = Math.round(h0 * k), W = Math.round(h * 16 / 9);
        // the window, closed: the poster's width, as the card is then as high as the poster (k times smaller)
        var extra = W - Math.round(w0 * k);
        if (!w0 || extra < 40) { plain(w); return; }
        var o = el("div", "oc" + (k > 1 ? " oc--large" : "")), txt = card.querySelector(".card__linetxt"), bar = art.querySelector(".card__bar"), line0 = line(w);
        o.style.width = W + "px"; o.style.height = h + "px";
        o.innerHTML = "<div class='oc__clip'><div class='oc__win'><div class='oc__in'><div class='oc__pic'></div><div class='oc__tv'></div><div class='oc__shade'></div>" +
            "<div class='oc__name" + (bar ? " is-up" : "") + "'></div></div></div></div><div class='card__art oc__ring'></div><div class='oc__meta'>" + line0 + "</div>" +
            "<div class='oc__meta oc__meta--named'><b dir='auto'>" + esc(w.item.title || w.item.name || "") + "</b>" + (line0 ? "<span class='dot'></span>" + line0 : "") + "</div>";
        o.querySelector(".oc__pic").appendChild(w.pic);
        if (bar) o.querySelector(".oc__in").appendChild(bar.cloneNode(true));
        if (txt) [].forEach.call(o.querySelectorAll(".oc__meta"), function (x) { TV.start(x, txt.offsetLeft + "px"); });          // (the Top 10: after its rank)
        w.o = o;
        naming(w);
        w.win = o.querySelector(".oc__win"); w.inn = o.querySelector(".oc__in");
        w.extra = extra; w.k = k;
        shut(w);
        card.appendChild(o);
        var go = aside(w, w0, W);
        if (k > 1) {
            under(w, go, h - h0);
            if (w.box.cols === undefined) { w.room = w.box.root; w.room.classList.add("has-open"); }
        }
        if (live()) o.offsetWidth;                       // the closed window is where the move starts from
        else o.classList.add("is-still");
        w.win.style.transform = w.inn.style.transform = o.style.transform = "none";
        o.classList.add("is-on");
        card.classList.add("is-open");
        w.moved = go;
        go.forEach(function (g) { g.c.classList.add("is-aside"); g.c.style.transform = g.t; });
        setTimeout(function () { room(w); }, live() ? 340 : 0);
        trailer(w);
    }
    // the window at the poster's width, the middle of the picture in it
    function shut(w) {
        w.win.style.transform = TV.tx(-w.extra, w.card);
        w.inn.style.transform = TV.tx(Math.round(w.extra / 2), w.card);
        if (w.k > 1) w.o.style.transform = "scale(" + (1 / w.k).toFixed(4) + ")";
    }
    /* How much bigger the selected card is than the others (css/tv.css and css/worlds.css, .card.is-focused). (3.4, #211, thanks
       Upper2810) It was asked of the screen, and what a Samsung S95F shows is what comes when the answer is "none": the others
       made too little room and the next poster was over the wide card. It is written here, and the open card is given it (aside):
       what is counted is what is drawn */
    function scaleOf() { return html.classList.contains("w-on") ? 1.045 : 1.1; }
    // what a pixel of the page measures on this screen: read on what holds the cards, which only slides
    function pixel(c) { var p = c.parentNode, h = p.offsetHeight; return h && p.getBoundingClientRect().height / h || 1; }
    /* Large: as big as there is room for under it (its line of words included) and across the page; a row at the bottom of
       the screen, or a window that is not high, keeps the usual size */
    function grown(w, art, h) {
        if (!large() || !w.box) return 1;
        var b = w.box, r = art.getBoundingClientRect(), s = scaleOf(), px = pixel(w.card), s0 = r.height / (h * px), grid = b.cols !== undefined;
        var top = r.top - (s - s0) * w.card.offsetHeight / 2 * px;          // (where it is once the card has its size)
        var end = global.innerHeight, page = grid ? b.clip.offsetWidth || 1920 : b.width, side = grid ? 96 : b.left;
        if (grid) end = Math.min(end, b.clip.getBoundingClientRect().bottom);
        var k = Math.min(BIG, ((end - top) / px - 84) / (h * s), (page - 2 * side) / (h * 16 / 9 * s));
        return k < 1.15 ? 1 : k;
    }
    // Large: what is under it goes down by what it grew, the next lines of a grid or the next rows of a page
    function under(w, go, more) {
        var b = w.box, s = scaleOf(), t = "translateY(" + Math.round(more * s) + "px)", k, r, i;
        if (b.cols !== undefined) {
            var next = b.index - b.index % b.cols + b.cols;
            for (k in b.cards) if (+k >= next && +k < next + 3 * b.cols) go.push({ c: b.cards[k], t: t });
        } else for (r = b.root.nextElementSibling, i = 0; r && i < 3; r = r.nextElementSibling, i++) go.push({ c: r, t: t });
    }
    /* Where the others go: those after it make room, and the whole row slides back when the wide card would pass the page's
       margin. Counted from the row's own numbers (js/ui.js), nothing is measured */
    function aside(w, w0, W) {
        var b = w.box, list = b.cards, i = b.index, grid = b.cols !== undefined, s = scaleOf();
        var step = grid ? b.cw : b.step(), at = grid ? i % b.cols : i, from = grid ? i - at : 0, page = grid ? b.clip.offsetWidth || 1920 : b.width, side = grid ? 96 : b.left;
        // end: where the last card of a row ends
        var x = side + at * step - (grid ? 0 : b.scroll), more = Math.round((W - w0) * s), end = grid ? side + (b.cols - 1) * step + w0 : page - side;
        var over = Math.max(0, Math.round(x + w0 + more - end)), out = [];
        for (var k = 0; k < (grid ? b.cols : list.length); k++) {
            var c = list[from + k], cx = side + k * step - (grid ? 0 : b.scroll), by = (k > at ? more + AIR : 0) - over;           // (3.1, #211) AIR: its shadow and its trailer stay clear of the next one
            if (!c || !by && k !== at || cx > page + more || cx < -step) continue;
            out.push({ c: c, t: TV.tx(by, c) + (k === at ? " scale(" + s + ")" : ""), by: k > at ? by : null });
        }
        return out;
    }
    /* (3.4, #211) Once it is open and nothing moves any more, the room beside it is looked at, once: a screen that draws
       it otherwise than counted gets what is missing, and the log says so */
    function room(w, was) {
        requestAnimationFrame(function () {
            var after = cur === w && w.o ? w.moved.filter(function (g) { return typeof g.by === "number"; }) : [];
            if (!after.length || document.hidden) return;
            var r = w.o.querySelector(".oc__clip").getBoundingClientRect(), n = after[0].c.querySelector(".card__art").getBoundingClientRect();
            var gap = Math.round((n.left + n.right < r.left + r.right ? r.left - n.right : n.left - r.right) / pixel(w.card));
            if (gap !== was) { if ((w.looks = (w.looks || 0) + 1) < 9) setTimeout(function () { room(w, gap); }, 150); return; }      // (still moving, or the first look)
            if (gap >= AIR) return;
            after.forEach(function (g) { g.c.style.transform = TV.tx(g.by + AIR + 24 - gap, g.c); });
            TV.log("opening card: " + gap + " px beside it, " + (AIR + 24 - gap) + " more given (" + Math.round(r.width) + " x " + Math.round(r.height) + ", the style says " + getComputedStyle(w.card).transform + ")");
        });
    }
    function trailer(w) {
        if (!TV.preview || !w.o) return;
        TV.preview.want("card", w.item, function () { return cur === w && !!w.o && w.still(); }, w.o.querySelector(".oc__tv"));
    }

    // js/preview.js: its picture is there, or gone. The title's logo leaves the video (which often has the name written in it
    // too) and the name goes to the line under the card
    function playing(yes) { if (cur && cur.o) cur.o.classList.toggle("is-playing", yes); }

    /* ---------- closed ---------- */
    // now: nothing is seen of it (another page came): no movement
    function drop(now) {
        var w = cur;
        clear();
        cur = null;
        if (!w || !w.o) return;
        tidy();
        if (TV.preview) TV.preview.leave("card");
        now = now || !live();
        w.moved.forEach(function (g) { g.c.classList.remove("is-aside"); if (!now) g.c.classList.add("is-back"); g.c.style.transform = ""; });
        w.card.classList.remove("is-open");
        if (!now) w.card.classList.add("is-back");
        w.o.classList.remove("is-on"); w.o.classList.add("is-off");
        if (!now) shut(w);
        closing = w;
        if (now) tidy(); else w.timer = setTimeout(tidy, OUT + 60);
    }
    // the one that just closed, taken out of the page
    function tidy() {
        var w = closing;
        closing = null;
        if (!w) return;
        clearTimeout(w.timer);
        w.card.classList.remove("is-back");
        w.moved.forEach(function (g) { g.c.classList.remove("is-back"); });
        if (w.room) w.room.classList.remove("has-open");
        if (w.o.parentNode) w.o.parentNode.removeChild(w.o);
    }

    // the setting changed, a phone turned, the mouse took the lead
    TV.onPref(function (k) { if (k === "openCards" || k === "cardShape" || k === "theme" || k === "reduceMotion") leave(); });

    TV.openCard = { playing: playing,
        want: want, leave: leave,
        wanted: wanted,                                                 // Settings shows it
        moving: function () { return !!cur && !cur.plain; },            // js/home.js: the page's picture waits for it
        // js/ui.js TV.Grid: covers made again or moved while one is open
        // (3.2) gone to another cover: it closes with its movement, as in a row (it vanished at once)
        moved: function (box, card) { if (cur && cur.box === box && cur.card !== card) drop(!cur.card.parentNode); },
        // js/preview.js: the trailer as long after you came as Preview Delay says (3.1, #211: 2 s always before), never
        // before the card has finished opening
        delay: function () { return Math.max(320, TV.preview.delay() - openAt()); }
    };
})(window);

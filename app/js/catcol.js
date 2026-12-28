/* ============================================================
   catcol.js (3.6, #222 #223, asked by paulosantosnovosistema-blip): the
   categories in a column on the left of Live TV and of the TV Guide, the
   channels on its right, instead of the row of buttons at the top.
   Settings > Playback > Categories. The same categories, in the same order
   (yours pinned first, the hidden ones left out), as the row.
   - up and down: the category you stay on shows its channels;
   - right or OK: to its channels; left or Back from them: here again;
   - OK held: its menu, as on a button of the row.
   Not on a phone, which has no room for it; on a foldable open or a tablet
   held upright (TV.ROOMY), beside the channels, under the video. ES5 only.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t;
    var ROW = 68, SEEN = 13;                     // css/tv2.css .catcol: 13 whole lines in sight

    function big() { return { l: 1.15, xl: 1.3 }[TV.pref("textSize")] || 1; }          // (js/settings.js Text Size)
    var pen = null;
    function wide(t, font) { if (!pen) pen = document.createElement("canvas").getContext("2d"); if (!pen) return 0; pen.font = font; return pen.measureText(t).width; }
    function can() { return !TV.PORTRAIT || !!TV.ROOMY; }
    function on() { return TV.pref("catsPlace") === "left" && can(); }

    /* host: the view; o: pick(category) shows its channels, leave() goes to them (false: there is none), act(id) opens a
       line that is not a category (Search, the list by country) */
    function CatCol(host, o) {
        var self = this;
        this.o = o; this.cur = null; this.sig = ""; this.timer = null; this.shown = false;
        this.el = el("div", "catcol");
        var clip = el("div", "catcol__clip");
        this.el.appendChild(clip);
        host.appendChild(this.el);
        this.list = new TV.VList({ clip: clip, rowH: ROW, viewH: ROW * SEEN, render: function (x) { return self.row(x); } });
        // the category whose channels show keeps its mark while the list scrolls under a finger or the mouse
        this.list.mark = function () {
            for (var k in this.rows) {
                var x = this.items[k], f = this.active && +k === this.index;
                if (!x || x.head) continue;
                if (f) TV.lift(this.rows[k]);
                this.rows[k].classList.toggle("is-focused", f);
                this.rows[k].classList.toggle("is-current", !f && x.id === self.cur);
            }
        };
    }
    CatCol.prototype.row = function (x) {
        if (x.head) return el("div", "catcol__head", "<span>" + esc(x.name) + "</span>");
        // a name too long for its line: on two lines, whole ("General Entertain…")
        var fam = this.fam || (this.fam = global.getComputedStyle(this.el).fontFamily || "sans-serif"),
            room = (this.room || 286) - (x.icon ? 34 : 0) - (x.tag ? 26 + wide(x.tag, "700 16px " + fam) : 0) - (x.count ? 14 + wide(String(x.count), "500 18px " + fam) : 0),
            long = wide(x.name, "600 23px " + fam) * big() > room;
        return el("div", "lrow" + (long ? " is-long" : ""), (x.icon ? "<span class='lrow__ico'>" + TV.icon(x.icon, 22) + "</span>" : "") + (x.tag ? "<span class='lrow__flag'>" + esc(x.tag) + "</span>" : "") +
            "<span class='lrow__label catcol__t'>" + esc(x.name) + "</span>" + (x.act ? "" : x.count ? "<span class='lrow__n'>" + x.count + "</span>" : ""));
    };
    CatCol.prototype.show = function (yes) {
        this.shown = yes; this.el.style.display = yes ? "" : "none";
        if (!yes) clearTimeout(this.timer); else this.fit();
    };
    // (3.6.2) as many lines as its place holds: 13 on a TV, fewer upright on a foldable, down to the tabs (css .is-roomy)
    CatCol.prototype.fit = function () {
        var h = this.el.offsetHeight, n = h ? Math.max(3, Math.floor((h - 24) / ROW)) : SEEN;
        var room = (this.el.offsetWidth || 350) - 64, other = this.room && (room !== this.room || n !== this.seen);
        this.room = room; this.seen = n; this.list.viewH = TV.ROOMY && h ? h - 24 : ROW * n;
        if (other && this.list.items.length) { this.list.set(this.list.items, this.list.index); if (!this.list.nat) this.go(this.list.index); }
    };
    CatCol.prototype.where = function (id) { for (var i = 0; i < this.list.items.length; i++) if (!this.list.items[i].head && this.list.items[i].id === id) return i; return -1; };
    /* The rows made again only when they changed; id: the category whose channels show */
    CatCol.prototype.set = function (items, id) {
        var sig = items.map(function (x) { return x.id + ":" + (x.count || "") + ":" + x.name + ":" + (x.icon || ""); }).join("|") + big();
        clearTimeout(this.timer);
        this.cur = id;
        if (sig === this.sig) { this.home(); return; }
        this.sig = sig;
        this.list.items = items;
        this.list.set(items, Math.max(0, this.where(id)));
        if (!this.list.nat) this.go(this.list.index);
    };
    /* The line in use, with one more in sight above and below it; whole lines only, and a list that fits never moves (a finger or
       the wheel leaves it where it stops) */
    CatCol.prototype.go = function (i) {
        var l = this.list, f = Math.round(l.scroll / ROW), n = l.items.length, see = this.seen || SEEN;
        l.index = i;
        if (!l.nat) l.scroll = Math.max(0, Math.min(Math.max(i - see + 2, Math.min(f, i - 1)), n - see)) * ROW;
        l.free = true; l.draw(); l.free = false;
    };
    // the category in use says so; back on it, unless you are moving in the column
    CatCol.prototype.used = function (id) { this.cur = id; if (this.list.active) this.list.mark(); else this.home(); };
    CatCol.prototype.home = function () { var i = this.where(this.cur); if (i >= 0) this.go(i); };
    CatCol.prototype.focus = function (yes) {
        if (yes === this.list.active) { this.list.mark(); return; }
        this.list.active = yes;
        this.home(); this.list.mark();
    };
    CatCol.prototype.item = function () { var x = this.list.current(); return x && !x.head ? x : null; };
    CatCol.prototype.move = function (d) {
        var l = this.list, i = l.index + d;
        while (l.items[i] && l.items[i].head) i += d;
        if (!l.items[i]) return false;
        this.go(i);
        return true;
    };
    // what you stopped on, shown at once
    CatCol.prototype.now = function () { clearTimeout(this.timer); var x = this.item(); if (x && !x.act && x.id !== this.cur) { this.cur = x.id; this.o.pick(x); } };
    // true: done; false: up from the first line (to the tabs)
    CatCol.prototype.key = function (code) {
        var K = TV.KEY, self = this;
        if (code === K.UP || code === K.DOWN) {
            if (!this.move(code === K.UP ? -1 : 1)) { if (code === K.UP) return false; TV.sound.edge(); return true; }
            TV.sound.tick();
            clearTimeout(this.timer);
            this.timer = setTimeout(function () { if (self.shown && self.list.active) self.now(); }, 380);
            return true;
        }
        if (code === K.RIGHT) { this.now(); if (this.o.leave()) TV.sound.tick(); else TV.sound.edge(); return true; }
        if (code === K.LEFT) { TV.sound.edge(); return true; }
        return null;
    };
    CatCol.prototype.ok = function () {
        var x = this.item();
        if (!x) return;
        clearTimeout(this.timer);
        if (x.act) { this.o.act(x.id); return; }
        this.now(); this.o.leave();
    };
    // the mouse or a finger on a line (js/touch.js): it takes the focus there, its channels show with the click
    CatCol.prototype.over = function (e) {
        if (!this.shown || !e || !this.el.contains(e)) return false;
        for (var k in this.list.rows) if (this.list.rows[k].contains(e)) {
            if (this.list.items[k].head) return false;
            clearTimeout(this.timer);
            this.list.active = true;
            this.list.index = +k; this.list.mark();
            return true;
        }
        return false;
    };

    /* The lines: Search (or Search the Guide), the list by country when there are many, then the row's own
       (js/live.js categories): Favorites, Recent, All Channels, your groups, the pinned ones, the playlist's; the name of each
       playlist before its own when there are several */
    var ICONS = { fav: "star", recent: "history", all: "tv", own: "film" };
    function lines(cats, find, pinned) {
        var out = [find], several = TV.live.severalLists(cats), last = "";
        cats.forEach(function (c) {
            if (c.id === "pick") { if (cats.length > 24) out.push({ id: "pick", name: c.name, icon: "list", act: true }); return; }
            var pin = pinned(c);
            if (several && c.srcName && c.srcName !== last && !pin) { last = c.srcName; out.push({ head: true, id: "", name: last }); }
            out.push({ id: c.id, name: c.name, tag: c.tag, count: c.count, icon: ICONS[c.id] || (c.mine ? "folder" : pin ? "pin" : "") });
        });
        return out;
    }
    TV.catCol = { on: on, can: can, lines: lines, make: function (host, o) { return new CatCol(host, o); } };
})(window);

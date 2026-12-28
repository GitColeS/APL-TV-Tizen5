/* ============================================================
   ui.js: interface pieces shared by the screens.
   - VList: a long vertical list (categories, channels) that only builds
     the rows near the focus: 5,000 channels scroll as fast as 50.
   - Strip: a row of cards (Home, search, episodes), scrolled tvOS style.
   - Grid: covers in 7 columns, built row by row as you go down.
   - Cards: cover, wide picture, channel (logo + what's on + progress).
   - Backdrop, menu (OK held), alert, text input (the screen's keyboard).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t;

    /* ---------- backdrop ---------- */
    var bgFlip = false, bgUrl = "", bgTimer = null, bgDark = false, bgDrop = null;
    /* (2.0) A phone: the backdrop's shade is baked into its picture (one layer to draw instead of four: the screen's
       own backdrop, two pictures crossfading and the shade over them); a smaller picture, the shade hiding its detail */
    var SHADE = "linear-gradient(" + (TV.RTL ? 270 : 90) + "deg, rgba(6,7,11,0.92) 0%, rgba(6,7,11,0.70) 35%, rgba(6,7,11,0.15) 70%, rgba(6,7,11,0.05) 100%), " +
                "linear-gradient(180deg, rgba(6,7,11,0.35) 0%, rgba(6,7,11,0) 22%, rgba(6,7,11,0) 50%, rgba(6,7,11,0.85) 78%, #06070b 100%)";
    var SHADE_DARK = "linear-gradient(180deg, rgba(10,13,20,0.55) 0%, rgba(10,13,20,0.72) 50%, rgba(10,13,20,0.86) 100%)";
    /* (iPhone 08/12) upright, the picture is a banner at the top (css/tv2.css .is-portrait .bg__img), at its own shape: the
       status bar's words readable over it, its foot darker for the title written there. Before, a 780 picture covered
       the whole tall screen: 2.3 times enlarged and its sides cut off. */
    var SHADE_TALL = "linear-gradient(180deg, rgba(6,7,11,0.55) 0%, rgba(6,7,11,0) 24%, rgba(6,7,11,0) 48%, rgba(6,7,11,0.62) 82%, rgba(6,7,11,0.9) 100%)";
    var SHADE_TALL_DARK = "linear-gradient(180deg, rgba(10,13,20,0.6) 0%, rgba(10,13,20,0.55) 40%, rgba(10,13,20,0.9) 100%)";
    function bgPicture(url) {
        if (!TV.PHONE) return TV.cssUrl(url);
        return (TV.PORTRAIT && !TV.WIDE ? (bgDark ? SHADE_TALL_DARK : SHADE_TALL) : (bgDark ? SHADE_DARK : SHADE)) + ", " + TV.cssUrl(url);
    }
    // turned: the picture on screen takes the shade of its new shape
    if (TV.turned) TV.turned(function () { var on = TV.$(bgFlip ? "bgImgB" : "bgImgA"); if (on && bgUrl && on.classList.contains("is-on")) on.style.backgroundImage = bgPicture(bgUrl); });
    // (2.6) the rows of Home and of a library: the one you are on comes to the top, the one before is quite out (it was cut in two there)
    TV.rowTop = function () { return TV.worlds && TV.worlds.on() ? 92 : 44; };
    // soon (2.6): the picture goes with words that arrive now (the banner's, a row you come back to): it does not wait for the remote
    TV.bg = function (url, mode, soon) {
        var calm = soon ? 60 : 380;
        url = TV.sized(url, TV.PHONE ? "w780" : "w1280");
        var b = TV.$("bg"), dark = mode === "dark";
        b.classList.toggle("is-dark", dark);
        if (TV.PHONE && dark !== bgDark) {
            bgDark = dark;
            var on = TV.$(bgFlip ? "bgImgB" : "bgImgA");         // the picture on screen: its shade follows
            if (bgUrl && on.classList.contains("is-on")) on.style.backgroundImage = bgPicture(bgUrl);
        }
        if (TV.worlds && !document.body.classList.contains("in-rows")) TV.worlds.light(url);             // (2.6) the film's light on a theme's hall
        if (url === bgUrl) return;
        // under a theme the rows and the grids are in the lobby: their pictures are not seen. The banner's stays, and is there when you come back up
        if (!TV.PHONE && TV.worlds && TV.worlds.on() && (dark || document.body.classList.contains("in-rows"))) return;
        bgUrl = url;
        TV.uncalm(bgTimer);
        bgTimer = TV.calm(function () {
            var a = TV.$(bgFlip ? "bgImgA" : "bgImgB"), o = TV.$(bgFlip ? "bgImgB" : "bgImgA");
            if (!url) { clearTimeout(bgDrop); a.classList.remove("is-on"); o.classList.remove("is-on"); b.classList.remove("has-img"); return; }
            var im = new Image();
            im.onload = function () {
                var swap = function () {
                    if (bgUrl !== url) return;
                    TV.calm(function () {
                        if (bgUrl !== url) return;
                        if (TV.mark) TV.mark("bg");
                        a.style.backgroundImage = bgPicture(url);
                        /* (2.6) only one of the two fades, over the other: the one on top comes in, or goes out. Both at once let
                           the dark behind them through, half-way */
                        clearTimeout(bgDrop);
                        if (a.id === "bgImgB" && o.classList.contains("is-on")) { a.classList.add("is-on"); bgDrop = setTimeout(function () { o.classList.remove("is-on"); }, 480); }
                        else { a.classList.toggle("is-under", o.classList.contains("is-on")); void a.offsetWidth; a.classList.add("is-on"); o.classList.remove("is-on"); }
                        b.classList.add("has-img");
                        if (TV.motion && !TV.PORTRAIT) TV.motion.settle(a);       // (2.6) it comes to rest (a phone's banner drifts already)
                        bgFlip = !bgFlip;
                    }, calm);
                };
                if (im.decode) im.decode().then(swap, swap); else swap();
            };
            im.src = url;
        }, url ? calm : 0);               // (2.6) no picture: gone with the page it was behind
    };

    /* (2.1) A phone or a tablet (TV.NATIVE): a list scrolls with the phone's own scrolling, its glide and its bounce,
       and stops where the finger leaves it. Its frame scrolls (css/tv2.css .nat-y, .nat-x) instead of the list being
       moved by the remote's steps, and what comes into view is made as it scrolls: fn(where it is now) */
    function natScroll(clip, axis, move, end, pick) {
        function ax() { return typeof axis === "function" ? axis() : axis; }
        clip.classList.add(ax() === "y" ? "nat-y" : "nat-x");
        clip._natList = true;                    // (js/touch.js: a list that keeps its own focus in sight)
        clip._natPick = pick || null;            // a tap on one of its items: the focus straight to it (js/touch.js)
        var t = null;
        clip.addEventListener("scroll", function () {
            move(ax() === "y" ? clip.scrollTop : clip.scrollLeft);
            if (end) { clearTimeout(t); t = setTimeout(end, 160); }
        }, { passive: true });
    }
    // the index of the item that holds el, in a list's own map of what it has made (rows, cards); -1: none
    function natIndex(map, el) { for (var k in map) if (map[k] && map[k].contains(el)) return +k; return -1; }
    TV.natScroll = natScroll;

    /* ---------- VList ----------
       Rows are placed at their own height (absolute positions): moving one row adds the one coming into view
       and removes the one leaving it, nothing else is rebuilt. Only the row that loses the focus and the one
       that gets it change class. */
    function VList(opts) {
        this.clip = opts.clip;
        this.inner = el("div", "live__list");
        this.inner.style.position = "relative";
        this.clip.appendChild(this.inner);
        this.rowH = opts.rowH;
        this.render = opts.render;
        this.onFocus = opts.onFocus || function () {};
        this.top = opts.top || 0;
        this.items = [];
        this.index = 0;
        this.scroll = 0;
        this.active = false;
        this.rows = {};
        this.marked = -1;
        this.viewH = opts.viewH || 900;
        var self = this;
        this.nat = !!TV.NATIVE;
        if (this.nat) {
            var ts = this.touchScroll();
            natScroll(this.clip, "y", function (v) { ts.set(v); }, function () { ts.settle(); },
                      function (el) { var i = self.active ? natIndex(self.rows, el) : -1; if (i < 0) return false; if (i !== self.index) self.focus(i); return true; });
        } else this.clip._tscroll = this.inner._tscroll = this.touchScroll();  // (2.0) js/touch.js
    }
    VList.prototype.set = function (items, index) {
        this.items = items || [];
        this.index = TV.clamp(index || 0, 0, Math.max(0, this.items.length - 1));
        this.inner.innerHTML = "";
        this.rows = {}; this.marked = -1;
        this.inner.style.height = (this.top + this.items.length * this.rowH) + "px";
        this.scroll = Math.max(0, this.top + this.index * this.rowH - this.viewH / 3);
        if (this.nat) { this.clip.scrollTop = this.scroll; this.scroll = this.clip.scrollTop; }
        this.draw();
    };
    VList.prototype.current = function () { return this.items[this.index]; };
    VList.prototype.makeRow = function (i) {
        var r = this.render(this.items[i], i);
        r.style.position = "absolute"; r.style.left = "0"; r.style.right = "0";
        r.style.top = (this.top + i * this.rowH) + "px";
        this.rows[i] = r;
        this.inner.appendChild(r);
        return r;
    };
    VList.prototype.draw = function () {
        var n = this.items.length, rowH = this.rowH, y = this.top + this.index * rowH, s = this.scroll;
        if (!this.nat && !this.free) {                     // (a phone: where the finger left it; the mouse: below)
            if (y - s > this.viewH - rowH * 2.2) s = y - this.viewH + rowH * 2.2;
            if (y - s < rowH * 1.2) s = Math.max(0, y - rowH * 1.2);
        }
        this.scroll = s;
        var first = Math.max(0, Math.floor((s - this.top) / rowH) - 3), last = Math.min(n, Math.ceil((s + this.viewH - this.top) / rowH) + 3);
        for (var k in this.rows) { var i = +k; if (i < first || i >= last) { this.inner.removeChild(this.rows[k]); delete this.rows[k]; if (i === this.marked) this.marked = -1; } }
        for (var j = first; j < last; j++) if (!this.rows[j]) this.makeRow(j);
        if (!this.nat) this.inner.style.transform = "translateY(" + (-s) + "px)";
        this.mark();
    };
    VList.prototype.mark = function () {
        var old = this.rows[this.marked];
        if (old) { old.classList.remove("is-focused"); old.classList.remove("is-current"); }
        var row = this.rows[this.index];
        if (row) { TV.lift(row); row.classList.toggle("is-focused", this.active); row.classList.toggle("is-current", !this.active); }
        this.marked = this.index;
    };
    VList.prototype.setHead = function (node) { this.head = node; };
    VList.prototype.focus = function (i, silent) {
        if (!this.items.length) return false;
        i = TV.clamp(i, 0, this.items.length - 1);
        var moved = i !== this.index;
        this.index = i;
        this.draw();
        if (!silent) this.onFocus(this.index, this.current());
        return moved;
    };
    VList.prototype.move = function (d) {
        if (!this.items.length) return false;
        var i = this.index + d;
        if (i < 0 || i >= this.items.length) {
            if (Math.abs(d) > 1) i = TV.clamp(i, 0, this.items.length - 1);
            else return false;
        }
        if (i === this.index) return false;
        this.focus(i);
        TV.sound.tick();
        return true;
    };
    VList.prototype.setActive = function (on) { this.active = on; this.mark(); };
    /* The rows on screen made again (new guide data): the others are made when they come into view */
    VList.prototype.refresh = function () {
        for (var k in this.rows) { this.inner.removeChild(this.rows[k]); }
        this.rows = {}; this.marked = -1;
        this.draw();
    };
    VList.prototype.rowOf = function (i) { return this.rows[i] || null; };
    /* (2.0) A touch screen or a mouse wheel (js/touch.js): the list follows the finger, the rows coming into view are
       made, and the focus stays on a row in sight (told once the list stops) */
    VList.prototype.touchScroll = function () {
        var self = this;
        return { axis: "y", el: this.inner,
            get: function () { return self.scroll; },
            max: function () { return Math.max(0, self.top + self.items.length * self.rowH - self.viewH + self.rowH * 1.2); },
            // (2.3) keep: the focus stays where it is (the mouse over a line only partly in sight: js/touch.js hoverFocus)
            set: function (s, keep) {
                var n = self.items.length, h = self.rowH;
                if (!n) return;
                s = TV.clamp(s, 0, this.max());
                var lo = s <= 0 ? 0 : Math.ceil((s + h * 1.2 - self.top) / h), hi = Math.floor((s + self.viewH - h * 2.2 - self.top) / h);
                if (!keep) self.index = TV.clamp(self.index, Math.max(0, lo), Math.min(n - 1, Math.max(lo, hi)));
                self.scroll = s;
                self.free = !!keep; self.draw(); self.free = false;
            },
            // a glide the screen plays by itself (js/touch.js): the rows on its way made first
            prepare: function (a, b) {
                var lo = Math.min(a, b), hi = Math.max(a, b), h = self.rowH, n = self.items.length;
                var f = Math.max(0, Math.floor((lo - self.top) / h) - 2), l = Math.min(n, Math.ceil((hi + self.viewH - self.top) / h) + 2);
                for (var j = f; j < l; j++) if (!self.rows[j]) self.makeRow(j);
            },
            settle: function () { self.onFocus(self.index, self.current()); } };
    };
    TV.VList = VList;

    /* ---------- HList: a long row of cards (Live TV channels), built as it scrolls ---------- */
    function HList(opts) {
        this.clip = opts.clip;
        this.inner = opts.inner || el("div");
        if (!opts.inner) this.clip.appendChild(this.inner);
        this.step = opts.step; this.viewW = opts.viewW || 1728;
        this.render = opts.render; this.onFocus = opts.onFocus || function () {};
        this.items = []; this.index = 0; this.scroll = 0; this.active = false; this.cards = {}; this.marked = -1; this.spare = null;
        this.onWindow = opts.onWindow || null;
        this.vert = !!opts.vert;          // (2.0, iPhone) down instead of across (Live TV on a phone held upright): step and viewW are heights
        this.lead = 1;                    // the cards kept before the one you are on
        var self = this;
        this.nat = !!TV.NATIVE;
        if (this.nat) {
            // (2.1) a phone: the channels stay as they are while they scroll (the one playing at the top changes only
            // with a tap, not with the scroll); down or across, as the screen is held
            natScroll(this.clip, function () { return self.vert ? "y" : "x"; }, function (v) { self.scroll = v; self.draw(); }, null,
                      function (el) { var i = self.active ? natIndex(self.cards, el) : -1; if (i < 0) return false; if (i !== self.index) self.focus(i); return true; });
        } else this.clip._tscroll = this.inner._tscroll = this.touchScroll();  // (2.0) js/touch.js
    }
    HList.prototype.at = function (v) { return this.vert ? "translateY(" + (-v) + "px)" : TV.tx(-v, this.clip); };
    HList.prototype.set = function (items, index) {
        this.items = items || []; this.index = TV.clamp(index || 0, 0, Math.max(0, this.items.length - 1));
        this.inner.innerHTML = ""; this.cards = {}; this.marked = -1;
        if (this.nat) {
            // (2.1) a phone: the list as long as its cards, the one in use second from the top (or the left)
            this.natSize();
            var to = Math.max(0, (this.index - 1) * this.step);
            if (this.vert) { this.clip.scrollTop = to; this.scroll = this.clip.scrollTop; } else { this.clip.scrollLeft = to; this.scroll = this.clip.scrollLeft; }
        }
        this.draw();
    };
    HList.prototype.natSize = function () {
        var v = this.vert, c = this.clip.classList, size = this.items.length * this.step + (v && TV.barRoom ? TV.barRoom() + 20 : 0) + "px";
        c.toggle("nat-y", v); c.toggle("nat-x", !v);
        if (this._natSz !== size + v) { this._natSz = size + v; this.inner.style.height = v ? size : ""; this.inner.style.width = v ? "" : size; }
    };
    HList.prototype.current = function () { return this.items[this.index]; };
    HList.prototype.draw = function () {
        var n = this.items.length, step = this.step;
        // The focused card stays second from the left once the row has moved, as in the Apple TV app (a phone: where
        // the finger left it)
        if (!this.nat) {
            this.scroll = Math.max(0, Math.min((this.index - this.lead) * step, n * step - this.viewW + step * 0.4));
            if (this.scroll < 0 || n * step <= this.viewW) this.scroll = 0;
        }
        // The cards on screen now; spare cards on each side a moment later, once the move is drawn
        var first = Math.max(0, Math.floor(this.scroll / step)), last = Math.min(n, Math.ceil((this.scroll + this.viewW) / step) + 1);
        if (TV.mark) for (var m = first; m < last; m++) if (!this.cards[m]) { TV.mark("make"); break; }
        this.fill(first, last, false);
        if (!this.nat) this.inner.style.transform = this.at(this.scroll); else this.natSize();
        this.mark();
        var self = this;
        TV.uncalm(this.spare);
        this.spare = TV.calm(function () {
            var a = Math.max(0, first - 3), b = Math.min(n, last + 4), todo = [];
            for (var k in self.cards) { var i = +k; if (i < a || i >= b) { self.inner.removeChild(self.cards[k]); delete self.cards[k]; if (i === self.marked) self.marked = -1; } }
            for (var j = a; j < b; j++) if (!self.cards[j]) todo.push(j);
            var gen = self.gen = (self.gen || 0) + 1;
            (function step() {
                if (self.gen !== gen || !todo.length) return;
                var x = todo.shift();
                if (Date.now() - TV.keyAt < 300) return;   // a new move started: the next calm moment goes on
                if (TV.mark) TV.mark("spare");
                self.fill(x, x + 1, false);
                requestAnimationFrame(step);
            })();
        }, 320);
        if (this.onWindow) this.onWindow(Math.max(0, first - 6), Math.min(n, last + 10));
    };
    HList.prototype.fill = function (first, last, prune) {
        if (prune) for (var k in this.cards) { var i = +k; if (i < first || i >= last) { this.inner.removeChild(this.cards[k]); delete this.cards[k]; if (i === this.marked) this.marked = -1; } }
        for (var j = first; j < last; j++) if (!this.cards[j]) {
            var c = this.render(this.items[j], j);
            TV.start(c, this.vert ? "" : (j * this.step) + "px");
            c.style.top = this.vert ? (j * this.step) + "px" : "";
            this.cards[j] = c; this.inner.appendChild(c);
            if (j === this.index && this.active) { c.classList.add("is-focused"); this.marked = j; }
        }
    };
    HList.prototype.mark = function () {
        var old = this.cards[this.marked];
        if (old) old.classList.remove("is-focused");
        var c = this.cards[this.index];
        if (c) TV.lift(c);
        if (c && this.active) c.classList.add("is-focused");
        this.marked = this.index;
    };
    HList.prototype.focus = function (i, silent) {
        if (!this.items.length) return;
        this.index = TV.clamp(i, 0, this.items.length - 1);
        this.draw();
        if (!silent) this.onFocus(this.index, this.current());
    };
    HList.prototype.move = function (d) {
        var i = this.index + d;
        if (i < 0 || i >= this.items.length) return false;
        this.focus(i); TV.sound.tick();
        return true;
    };
    HList.prototype.setActive = function (on) { this.active = on; var c = this.cards[this.index]; if (c) c.classList.toggle("is-focused", on); this.marked = this.index; };
    HList.prototype.refresh = function () { for (var k in this.cards) this.inner.removeChild(this.cards[k]); this.cards = {}; this.marked = -1; this.draw(); };
    /* (2.0) A touch screen (js/touch.js): the row follows the finger; once it stops, the card nearest the left edge takes
       the focus and the row settles on it, as a press would have left it */
    HList.prototype.touchScroll = function () {
        var self = this;
        return { get axis() { return self.vert ? "y" : "x"; }, el: this.inner,
            get: function () { return self.scroll; },
            max: function () { return Math.max(0, self.items.length * self.step - self.viewW + self.step * 0.4); },
            set: function (x) {
                var n = self.items.length, st = self.step;
                if (!n) return;
                x = TV.clamp(x, 0, this.max());
                self.scroll = x;
                self.fill(Math.max(0, Math.floor(x / st)), Math.min(n, Math.ceil((x + self.viewW) / st) + 1), false);
                self.inner.style.transform = self.at(x);
            },
            prepare: function (a, b) {
                var lo = Math.min(a, b), hi = Math.max(a, b), st = self.step, n = self.items.length;
                self.fill(Math.max(0, Math.floor(lo / st)), Math.min(n, Math.ceil((hi + self.viewW) / st) + 1), false);
            },
            settle: function () {
                var n = self.items.length;
                if (!n) return;
                var i = self.scroll <= 0 ? 0 : TV.clamp(Math.round(self.scroll / self.step) + self.lead, 0, n - 1);
                if (i !== self.index) self.focus(i); else self.draw();
            } };
    };
    TV.HList = HList;

    /* ---------- Strip (a row of cards) ---------- */
    function Strip(opts) {
        this.root = el("div", "row");
        this.kind = opts.kind || "poster";
        this.items = opts.items || [];
        this.make = opts.make;
        this.onFocus = opts.onFocus || function () {};
        this.onSelect = opts.onSelect || function () {};
        this.onLong = opts.onLong || null;
        this.onEnd = opts.onEnd || null;
        this.index = 0; this.scroll = 0; this.active = false;
        /* (2.0, iPhone 08/12) a phone held upright: the rows in its 760 (TV.PW), from the page's margin, closer together */
        var tall = TV.PORTRAIT;
        this.gap = tall ? Math.min(opts.gap || 36, 22) : (opts.gap || 36);
        var pad = 30 + TV.safe.left;
        // a phone: at the page's margin (sideways, past the notch), unless the row sits in a page that has one (left 0)
        this.left = tall ? (opts.left === 0 ? 0 : pad) : opts.left === undefined ? 96 : opts.left;
        var fixedW = tall ? Math.min(opts.width || 1920, TV.PW) : (opts.width || 1920), self0 = this;
        /* (2.3) a computer's window wider than 16:9 (the web, a Steam Deck's desktop): a row as wide as the page shows more
           cards than 1920 (Search); counted 1920 wide, a card past it was "out of sight", and the mouse over it slid the
           row and put another card under the mouse. Its own width, read once per window size (a page not shown: 1920). */
        var own = !tall && !opts.width && (TV.DESKTOP || TV.WEB);
        Object.defineProperty(this, "width", { configurable: true, get: function () {
            if (!own) return fixedW;
            if (self0._rw === undefined || self0._rwAt !== TV.fitN) { var ow = self0.root.offsetWidth || 0; if (!ow) return fixedW; self0._rw = Math.max(fixedW, ow); self0._rwAt = TV.fitN; }
            return self0._rw;
        } });
        // (2.4) the title in a span: without flex gap (Tizen 4.0 to 6.0) a bare text got no margin, its count touched it
        if (opts.title) this.root.appendChild(el("div", "row__title", "<span>" + esc(opts.title) + "</span>" + (opts.sub ? " <small>" + esc(opts.sub) + "</small>" : "")));
        this.clipEl = el("div", "row__clip");
        this.clipEl.style.setProperty("--row-h", (opts.height || 300) + "px");
        this.strip = el("div", "row__strip");
        TV.start(this.strip, this.left + "px");
        this.clipEl.appendChild(this.strip);
        this.root.appendChild(this.clipEl);
        this.cards = [];
        this.far = !!opts.far;
        this.build();
        var self = this;
        this.nat = !!TV.NATIVE;
        if (this.nat) {
            // (2.1) a phone: the row scrolls itself; its next cards are made as they come, and its end keeps the margin
            this.strip.style[TV.RTL ? "paddingLeft" : "paddingRight"] = this.left + "px";
            var ts = this.touchScroll();
            natScroll(this.clipEl, "x", function (x) { ts.set(x); }, function () { ts.settle(); },
                      function (el) { if (!self.active) return false; for (var i = 0; i < self.cards.length; i++) if (self.cards[i].contains(el)) { if (i !== self.index) self.focus(i); return true; } return false; });
        } else this.clipEl._tscroll = this.strip._tscroll = this.touchScroll(); // (2.0) js/touch.js
    }
    Strip.prototype.build = function () {
        this.strip.innerHTML = ""; this.cards = []; this._cw = 0;
        this.grow(9);
        this.lazy();
    };
    /* Cards are made as the row is scrolled: a Home with 15 rows does not make 400 cards at once */
    Strip.prototype.grow = function (upTo) {
        // (3.0, #159) onEnd: a row whose next items are asked for as its end comes near (js/ytchannels.js)
        if (this.onEnd && this.cards.length && upTo >= this.items.length) this.onEnd(this);
        for (var i = this.cards.length; i < Math.min(this.items.length, upTo); i++) {
            var c = this.make(this.items[i], i);
            this.cards.push(c); this.strip.appendChild(c);
        }
    };
    // items put after the last one, their count beside the row's title; the focus and the place stay
    Strip.prototype.add = function (list, sub) {
        for (var i = 0; i < list.length; i++) this.items.push(list[i]);
        var n = this.root.querySelector(".row__title small");
        if (n && sub !== undefined) n.textContent = sub;
        if (list.length) { this.grow(Math.max(this.index + 9, this.cards.length + 6)); this.lazy(); }
    };
    Strip.prototype.cardW = function () {         // measured once: reading it on every press made the screen lay out again
        if (!this._cw && this.cards[0]) this._cw = this.cards[0].offsetWidth;
        return this._cw || 230;
    };
    Strip.prototype.step = function () {
        if (!this._step && this.cards.length > 1 && this.cards[1].offsetLeft > this.cards[0].offsetLeft) this._step = this.cards[1].offsetLeft - this.cards[0].offsetLeft;
        return this._step || (this.cardW() + this.gap);
    };
    Strip.prototype.lazy = function () {
        if (this.far) return;                              // (3.6) a row still far below: its pictures wait (js/podcastpages.js)
        var w = this.cardW() + this.gap, first = Math.floor(this.scroll / w) - 1, last = first + Math.ceil(this.width / w) + 3;
        for (var i = Math.max(0, first); i < Math.min(this.cards.length, last); i++) {
            var c = this.cards[i];
            if (c._art && !c._loaded) { c._loaded = true; c._art(); }
        }
    };
    Strip.prototype.focus = function (i, silent) {
        if (!this.cards.length) return;
        if (i >= this.cards.length - 4) this.grow(i + 9);
        i = TV.clamp(i, 0, this.cards.length - 1);
        var c = this.cards[i];
        /* Where the card is: the step from one card to the next measured once per row (on TVs without flex gap,
           Tizen 6.0, it is not width + gap), then counted. Reading the card's place at every press made the
           screen lay out the whole page again first: 50 to 140 ms on the M8 at each ▲ ▼ in Sports. */
        var w = this.step(), x = i * w, right = this.width - this.left - 140;
        if (this.cards[this.index]) this.cards[this.index].classList.remove("is-focused");
        this.index = i;
        TV.lift(c);
        if (this.active) c.classList.add("is-focused");
        if (!this.nat) {                                   // (a phone: the row stays where the finger left it)
            if (x - this.scroll + w > right) this.scroll = x + w - right;
            if (x - this.scroll < 0) this.scroll = x;
            this.strip.style.transform = TV.tx(-this.scroll, this.strip);
        }
        this.lazy();
        if (!silent) this.onFocus(i, this.items[i], c);
    };
    Strip.prototype.setActive = function (on) {
        this.active = on;
        var c = this.cards[this.index];
        if (c) c.classList.toggle("is-focused", on);
        if (on) this.focus(this.index);
    };
    Strip.prototype.move = function (d) {
        var i = this.index + d;
        if (i < 0 || i >= this.items.length) return false;
        this.focus(i); TV.sound.tick();
        return true;
    };
    Strip.prototype.current = function () { return this.items[this.index]; };
    /* (2.0) A touch screen or a mouse (js/touch.js): the row follows the finger, its next cards are made as they come,
       and the focus stays on a card in sight (told once the row stops, when the row is the one in use) */
    Strip.prototype.touchScroll = function () {
        var self = this;
        function right() { return self.width - self.left - 140; }
        return { axis: "x", el: this.strip,
            get: function () { return self.scroll; },
            max: function () { return Math.max(0, self.items.length * self.step() - right()); },
            // (2.3) keep: the focus stays where it is (the mouse over a card only partly in sight: js/touch.js hoverFocus)
            set: function (x, keep) {
                var n = self.items.length, w = self.step();
                if (!n) return;
                x = TV.clamp(x, 0, this.max());
                var need = Math.ceil((x + self.width) / w) + 2;
                if (need >= self.cards.length) self.grow(need + 9);
                var lo = Math.ceil(x / w), hi = Math.floor((x + right() - w) / w);
                var i = keep ? self.index : TV.clamp(self.index, Math.max(0, lo), Math.min(self.cards.length - 1, Math.max(lo, hi)));
                self.scroll = x;
                if (i !== self.index) self.focus(i, true);           // in sight: focus() leaves the row where it is
                if (!self.nat) self.strip.style.transform = TV.tx(-x, self.strip);
                self.lazy();
            },
            prepare: function (a, b) {
                var w = self.step(), lo = Math.min(a, b), hi = Math.max(a, b), need = Math.ceil((hi + self.width) / w) + 2;
                if (need >= self.cards.length) self.grow(need + 9);
                for (var i = Math.max(0, Math.floor(lo / w) - 1); i < Math.min(self.cards.length, need); i++) {
                    var c = self.cards[i];
                    if (c._art && !c._loaded) { c._loaded = true; c._art(); }
                }
            },
            settle: function () { if (self.active) self.onFocus(self.index, self.items[self.index], self.cards[self.index]); } };
    };
    TV.Strip = Strip;
    /* (2.1) A phone: a tap on a card of one of a page's rows takes the focus straight there, the page left where the
       finger put it (js/touch.js byTile; arrow presses walked there one row a frame). list: the rows; go(i): the page
       makes row i the one in use. true: done */
    /* (2.3) also the mouse (a computer, the web): the card under it takes the focus at once, the page and the row left
       where they are (js/touch.js hoverFocus); the arrows' walk there moved the row and the page under the mouse */
    TV.pointStrips = function (list, el, go) {
        if (!el) return false;
        for (var i = 0; i < list.length; i++) {
            var s = list[i];
            if (!s || !s.root || !s.root.contains(el)) continue;
            for (var j = 0; j < s.cards.length; j++) if (s.cards[j].contains(el)) { go(i); if (s.index !== j || !s.active) s.focus(j); return true; }
            return false;
        }
        return false;
    };

    /* ---------- Grid (covers, 7 columns) ---------- */
    function Grid(opts) {
        this.clip = opts.clip;
        this.inner = el("div", "vod__gridin");
        this.inner.style.display = "block";
        this.clip.appendChild(this.inner);
        this.cols = opts.cols || 7;
        this.cw = opts.cw || 256; this.ch = opts.ch || 440;
        this.make = opts.make;
        this.onFocus = opts.onFocus || function () {};
        this.items = []; this.index = 0; this.scroll = 0; this.active = false; this.cards = {}; this.marked = -1; this.spare = null;
        this.viewH = opts.viewH || 840;
        this.onScroll = opts.onScroll || null;
        var self = this;
        this.nat = !!TV.NATIVE;
        if (this.nat) {
            var ts = this.touchScroll();
            natScroll(this.clip, "y", function (v) { ts.set(Math.max(0, v - (self.natTop || 0))); }, function () { ts.settle(); },
                      function (el) { var i = self.active ? natIndex(self.cards, el) : -1; if (i < 0) return false; if (i !== self.index) self.focus(i); return true; });
        } else this.clip._tscroll = this.inner._tscroll = this.touchScroll();  // (2.0) js/touch.js
    }
    Grid.prototype.set = function (items, index) {
        this.items = items || []; this.index = TV.clamp(index || 0, 0, Math.max(0, this.items.length - 1));
        this.scroll = 0; this.inner.innerHTML = ""; this.cards = {}; this.marked = -1;     // as VList and HList do (#4)
        this.inner.style.height = Math.ceil(this.items.length / this.cols) * this.ch + "px";
        if (this.nat) {
            // (2.1) a phone: its last row can come up above the tab bar
            this.inner.style.height = Math.ceil(this.items.length / this.cols) * this.ch + (TV.barRoom ? TV.barRoom() + 20 : 0) + "px";
            this.clip.scrollTop = 0; this.natTop = this.inner.offsetTop || 0; this.natH = this.clip.clientHeight || this.viewH;
        }
        this.draw();
    };
    Grid.prototype.draw = function () {
        var row = Math.floor(this.index / this.cols), y = (row - (this.lead || 0)) * this.ch;          // (3.6.2) lead: whole rows kept above the one you are on (js/live.js)
        if (!this.nat && !this.free) {                     // (a phone: where the finger left it; the mouse: below)
            // (2.6) whole rows: the one you are on at the top, the last ones together at the end (the row above was cut in two)
            this.scroll = Math.max(0, Math.min(y, (Math.ceil(this.items.length / this.cols) - Math.max(1, Math.floor(this.viewH / this.ch))) * this.ch));
        }
        /* The rows on screen are made now; the spare rows above and below a moment later, once the move is drawn */
        var viewH = this.nat ? Math.max(this.natH || 0, this.viewH) : this.viewH;
        var seeFirst = Math.floor(this.scroll / this.ch), seeLast = Math.ceil((this.scroll + viewH) / this.ch);
        this.fill(seeFirst, seeLast);
        var self = this;
        TV.uncalm(this.spare);
        this.spare = TV.calm(function () { self.fillSlowly(Math.max(0, seeFirst - 2), seeLast + 3); }, 320);
        TV.lift(this.cards[this.index]);
        if (this.cards[this.marked]) this.cards[this.marked].classList.remove("is-focused");
        if (this.cards[this.index]) this.cards[this.index].classList.toggle("is-focused", this.active);
        this.marked = this.index;
        if (TV.openCard) TV.openCard.moved(this, this.cards[this.index]);      // (3.0) js/opencard.js: its card made again
        if (!this.nat) this.inner.style.transform = "translateY(" + (-this.scroll) + "px)";
        // (2.1) told where the grid is and which way it went (js/vod.js: a phone's categories go away going down)
        if (this.onScroll && this.scroll !== this._sAt) { var d = this.scroll - (this._sAt || 0); this._sAt = this.scroll; this.onScroll(this.scroll, d); }
    };
    /* Spare cards made a couple per frame: the screen never has to make a whole row in one frame */
    Grid.prototype.fillSlowly = function (firstRow, lastRow) {
        var self = this, todo = [], keep = {};
        for (var i = Math.max(0, firstRow) * this.cols; i < Math.min(this.items.length, lastRow * this.cols); i++) { keep[i] = 1; if (!this.cards[i]) todo.push(i); }
        for (var k in this.cards) if (!keep[k]) { this.inner.removeChild(this.cards[k]); delete this.cards[k]; }
        var gen = this.gen = (this.gen || 0) + 1;
        (function step() {
            if (self.gen !== gen) return;
            var n = 0;
            if (Date.now() - TV.keyAt < 300) return;       // a new move started: the next draw goes on
            if (TV.mark) TV.mark("spare");
            while (todo.length && n < 2) { var j = todo.shift(); if (!self.cards[j]) { self.fill(Math.floor(j / self.cols), Math.floor(j / self.cols) + 1, false, j); n++; } }
            if (todo.length) requestAnimationFrame(step);
        })();
    };
    Grid.prototype.fill = function (firstRow, lastRow, prune, only) {
        var keep = {};
        for (var i = Math.max(0, firstRow) * this.cols; i < Math.min(this.items.length, lastRow * this.cols); i++) {
            if (only !== undefined && i !== only) continue;
            var c = this.cards[i];
            if (!c) {
                c = this.make(this.items[i], i);
                c.style.position = "absolute";
                TV.start(c, (i % this.cols) * this.cw + "px");
                c.style.top = Math.floor(i / this.cols) * this.ch + "px";
                this.inner.appendChild(c);
                if (c._art) c._art();
                this.cards[i] = c;
                if (i === this.index && this.active) c.classList.add("is-focused");
            }
            keep[i] = 1;
        }
        if (prune) for (var k in this.cards) if (!keep[k]) { this.inner.removeChild(this.cards[k]); delete this.cards[k]; }
    };
    Grid.prototype.focus = function (i) {
        if (!this.items.length) return false;
        i = TV.clamp(i, 0, this.items.length - 1);
        var t0 = Date.now(), had = Object.keys(this.cards).length;
        this.index = i; this.draw();
        this.onFocus(i, this.items[i], this.cards[i]);
        if (TV.DEV && Date.now() - t0 > 12) TV.log("grid move " + (Date.now() - t0) + " ms, cards " + had + " -> " + Object.keys(this.cards).length);
        return true;
    };
    Grid.prototype.move = function (dir) {
        var i = this.index, c = this.cols;
        if (dir === "left") { if (i % c === 0) return false; i--; }
        else if (dir === "right") { if (i % c === c - 1 || i + 1 >= this.items.length) return false; i++; }
        else if (dir === "up") { if (i < c) return false; i -= c; }
        else if (dir === "down") { if (Math.floor(i / c) >= Math.floor((this.items.length - 1) / c)) return false; i = Math.min(this.items.length - 1, i + c); }
        this.focus(i); TV.sound.tick();
        return true;
    };
    Grid.prototype.setActive = function (on) { this.active = on; if (this.cards[this.index]) this.cards[this.index].classList.toggle("is-focused", on); this.draw(); if (on) this.onFocus(this.index, this.items[this.index], this.cards[this.index]); };
    Grid.prototype.current = function () { return this.items[this.index]; };
    /* The same list with titles added or removed in the background (a genre such as Netflix still being
       found on TMDB): the focused title stays focused, on the same line of the screen, and the covers
       that did not move stay. Returns false when nothing changed. */
    Grid.prototype.update = function (items) {
        items = items || [];
        var old = this.items, cur = old[this.index], oldRow = Math.floor(this.index / this.cols), i;
        if (items.length === old.length) {
            for (i = 0; i < items.length && items[i] === old[i]; i++) {}
            if (i === items.length) return false;
        }
        var idx = cur ? items.indexOf(cur) : -1;
        if (idx < 0 && cur) for (i = 0; i < items.length; i++) if (items[i] && items[i].id === cur.id) { idx = i; break; }
        if (idx < 0) idx = Math.min(this.index, items.length - 1);
        if (this.cards[this.index]) this.cards[this.index].classList.remove("is-focused");
        for (var k in this.cards) if (items[k] !== old[k]) { this.inner.removeChild(this.cards[k]); delete this.cards[k]; }
        this.items = items;
        this.index = Math.max(0, idx);
        if (!this.nat) this.scroll = Math.max(0, this.scroll + (Math.floor(this.index / this.cols) - oldRow) * this.ch);
        this.inner.style.height = Math.ceil(items.length / this.cols) * this.ch + (this.nat && TV.barRoom ? TV.barRoom() + 20 : 0) + "px";     // (a phone: as in set)
        this.marked = -1;
        this.draw();
        return true;
    };
    /* One cover made again (watched, progress): the others stay */
    Grid.prototype.refreshCard = function (i) {
        var c = this.cards[i];
        if (!c) return;
        this.inner.removeChild(c);
        delete this.cards[i];
        var row = Math.floor(i / this.cols);
        this.fill(row, row + 1, false, i);
        if (i === this.index) this.marked = i;
    };
    Grid.prototype.cardAt = function (i) { return this.cards[i]; };
    /* (2.0) A touch screen or a mouse wheel (js/touch.js): the covers follow the finger, the rows coming into view are
       made, and the focus stays on a cover in sight (same column), told once the grid stops */
    Grid.prototype.touchScroll = function () {
        var self = this;
        return { axis: "y", el: this.inner,
            get: function () { return self.scroll; },
            max: function () { return Math.max(0, Math.ceil(self.items.length / self.cols) * self.ch - self.viewH + self.ch * 0.1); },
            // (2.3) keep: the focus stays where it is (the mouse over a cover only partly in sight: js/touch.js hoverFocus)
            set: function (s, keep) {
                var n = self.items.length, ch = self.ch, cols = self.cols;
                if (!n) return;
                s = TV.clamp(s, 0, this.max());
                var lo = Math.ceil(s / ch), hi = Math.floor((s + self.viewH - ch * 1.1) / ch);
                var row = TV.clamp(Math.floor(self.index / cols), lo, Math.max(lo, hi));
                if (!keep) self.index = Math.min(n - 1, row * cols + self.index % cols);
                self.scroll = s;
                self.free = !!keep || !!self.lead; self.draw(); self.free = false;          // (3.6.2) lead: it follows the wheel, whole rows once it stops (settle)
            },
            prepare: function (a, b) {
                var lo = Math.min(a, b), hi = Math.max(a, b), ch = self.ch;
                self.fill(Math.floor(lo / ch) - 1, Math.ceil((hi + self.viewH) / ch) + 1, false);
            },
            settle: function () {
                if (self.lead && !self.nat && self.items.length) {
                    var ch = self.ch, see = Math.max(1, Math.round(self.viewH / ch)), rows = Math.ceil(self.items.length / self.cols), r = TV.clamp(Math.round(self.scroll / ch), 0, Math.max(0, rows - see));
                    self.scroll = r * ch;
                    self.index = Math.min(self.items.length - 1, TV.clamp(Math.floor(self.index / self.cols), r, r + see - 1) * self.cols + self.index % self.cols);
                    self.free = true; self.draw(); self.free = false;
                }
                if (self.active) self.onFocus(self.index, self.items[self.index], self.cards[self.index]);
            } };
    };
    TV.Grid = Grid;

    /* ---------- cards ---------- */
    function putArt(node, im) {
        var old = node.querySelector(".card__img");
        if (old) node.removeChild(old);
        im.className = "card__img";
        node.insertBefore(im, node.firstChild);
        var fb = node.querySelector(".card__fallback");
        if (fb) fb.style.display = "none";
    }
    /* keep(): asked when the picture has come, false when another one was shown first (it is then left out) */
    var tmdbPics = { ok: 0, bad: 0 };
    function artLoader(node, url, size, onFail, keep) {
        url = TV.sized(url, size || "w342");
        return function () {
            if (!url) { if (onFail) onFail(); return; }
            // (2.4, #136) the picture kept on this screen (js/imgcache.js), else downloaded once and kept for the next time
            if (TV.imgcache && TV.imgcache.on()) TV.imgcache.get(url, function (blob, hit, keepIt) { load(blob, keepIt); });
            else load(null);
        };
        function load(blob, keepIt) {
            var im = new Image(), tm = url.indexOf("image.tmdb.org") >= 0;
            function free() {}            // (2.4.2, #149) a blob: picture is js/imgcache.js's, kept for the next card that shows it
            im.onerror = function () { free(); if (blob) { load(null); return; } if (tm) tmdbPics.bad++; if (onFail) onFail(); };
            im.onload = function () {
                // a provider's "no picture" image (a few pixels, or a tiny logo) counts as no cover
                if (im.naturalWidth < 60 || im.naturalHeight < 60) { free(); if (onFail) onFail(); return; }
                if (tm) tmdbPics.ok++;
                if (keepIt) keepIt();
                if (keep && !keep()) { free(); return; }
                if (TV.DEV) {
                    var st = TV._artStats = TV._artStats || { n: 0, w: 0, big: 0, tmdb: 0, max: 0 };
                    st.n++; st.w += im.naturalWidth; if (im.naturalWidth > 400) st.big++; if (url.indexOf("image.tmdb.org") >= 0) st.tmdb++; if (im.naturalWidth > st.max) st.max = im.naturalWidth;
                    if (st.n % 40 === 0) TV.log("art stats: " + st.n + " pictures, average width " + Math.round(st.w / st.n) + " px, wider than 400: " + st.big + ", widest " + st.max + ", from TMDB: " + st.tmdb);
                }
                var go = function () { TV.later(function () { putArt(node, im); free(); }); };
                if (im.decode) im.decode().then(go, go); else go();
            };
            im.src = blob || url;
        }
    }
    /* (2.1.3, #111) A cover's TMDB poster: the title's own, then its others (TV.meta.posters: your language, English,
       without words), until one loads. Those others are not asked when no TMDB picture has loaded on this screen and
       several did not (a network that blocks TMDB's pictures: asking more would change nothing) */
    /* (2.4.4, #149) The covers' addresses that gave no picture (the provider's own, gone or never answering): kept three
       days, so that a page opened again goes straight to TMDB's cover. Each visit waited 5 to 10 s for the same dead
       address before, and only those covers stayed empty meanwhile. */
    var deadArt = {}, deadDirty = null, DEAD_FOR = 3 * 86400000;
    function artKey(u) { var h = 0, s = String(u); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); }
    function isDead(u) { var at = u && deadArt[artKey(u)]; return !!at && Date.now() - at < DEAD_FOR; }
    function markDead(u, off) {
        var k = artKey(u);
        if (off ? !deadArt[k] : deadArt[k]) return;
        if (off) delete deadArt[k]; else deadArt[k] = Date.now();
        clearTimeout(deadDirty);
        deadDirty = setTimeout(function () {
            var l = Object.keys(deadArt);
            if (l.length > 3000) l.sort(function (a, b) { return deadArt[a] - deadArt[b]; }).slice(0, l.length - 2500).forEach(function (x) { delete deadArt[x]; });
            if (TV.idb) TV.idb.set("deadArt", deadArt);
        }, 3000);
    }
    if (TV.idb) TV.idb.get("deadArt").then(function (m) { if (m) Object.keys(m).forEach(function (k) { if (!deadArt[k] && Date.now() - m[k] < DEAD_FOR) deadArt[k] = m[k]; }); }, function () {});
    function tmdbPoster(node, item, m, keep, none) {
        var tried = {};
        function more() {
            if (!keep(true)) return;
            if (!m.tmdbId || (!tmdbPics.ok && tmdbPics.bad >= 6)) { if (none) none(); return; }
            TV.meta.posters(item, m).then(function (list) {
                var i = 0;
                (function next() {
                    while (i < list.length && tried[list[i]]) i++;
                    if (!keep(true)) return;
                    if (i >= list.length) { if (none) none(); return; }
                    tried[list[i]] = 1;
                    artLoader(node, list[i++], null, next, keep)();
                })();
            });
        }
        if (m.poster) { tried[m.poster] = 1; artLoader(node, m.poster, null, more, keep)(); }
        else more();
    }
    // (2.4.7, #169) the next episode of a series you had finished: new since then, or simply next
    function upNextWord(r) { return r.isNew === "season" ? T("New Season") : r.isNew ? T("New Episode") : T("Up Next"); }
    /* (2.0) "Watched", plain to see at the bottom of a cover. (2.5.5, #189) A series says more: Completed (it is over and you saw
       it all), Up to Date (you saw all there is, more may come), New Season or New Episode (your playlist has it now), or the
       episode you are at with a bar of what you watched. Settings > Display > Appearance > Watch Status turns them off */
    function seenMark(item, r) {
        var out = { mark: null, bar: 0, fresh: false }, st, w, bar;
        if (TV.pref("coverMarks") === false) return out;
        function badge(cls, icon, text) { return el("div", "card__seen" + cls, TV.icon(icon, 20) + "<span>" + esc(text) + "</span>"); }
        if (item.kind === "movie") {
            if (TV.data.watched(item)) out.mark = badge("", "check", T("Watched"));
            else if (r && r.dur) out.bar = r.pos / r.dur;
            return out;
        }
        st = item.kind === "series" ? TV.data.seriesState(item) : null;
        if (!st) return out;
        if (st.st === "new") { out.fresh = true; out.mark = badge(" card__seen--new", "star", st.season ? T("New Season") : T("New Episode")); }
        else if (st.st === "done") out.mark = st.ended ? badge("", "check", T("Completed")) : badge(" card__seen--all", "check", T("Up to Date"));
        else {
            w = st.ep ? String(st.ep).replace(/\s+/, " ") : "";
            if (w) out.mark = badge(" card__seen--ep", st.next ? "play" : "eye", w);
            if (st.of && st.n) { bar = Math.min(1, st.n / st.of); out.bar = Math.max(0.04, bar); if (out.mark) out.mark.classList.add("is-up"); }
        }
        return out;
    }
    function barOf(p) { var b = el("div", "card__bar"); b.innerHTML = "<i style='width:" + Math.round(100 * p) + "%'></i>"; return b; }
    TV.card = {
        poster: function (item) {
            var c = el("div", "card card--poster"), art = el("div", "card__art");
            art.appendChild(el("div", "card__fallback", esc(item.title || item.name)));
            var rate = el("div", "card__rate");
            art.appendChild(rate);
            c.appendChild(art);
            c.appendChild(el("div", "card__cap", esc(item.title || item.name)));
            var sub = el("div", "card__sub", item.year ? String(item.year) : "");
            c.appendChild(sub);
            var mk = seenMark(item, TV.data.resumeOf(item.id));
            if (mk.bar) art.appendChild(barOf(mk.bar));
            if (mk.mark) art.appendChild(mk.mark);
            var tags = TV.card.tags(item, null, mk.fresh);
            if (tags) art.insertBefore(tags, rate);      // before the IMDb mark, which steps down for "New Episode" (css/tv2.css)
            // (2.2, #104) Playlist Information First: the playlist's rating with its own mark, never TMDB's as IMDb
            var ownRate = item.rating > 0 && TV.data.ownInfo && TV.data.ownInfo(item);
            if (ownRate) rate.innerHTML = "<span class='imdb'><b>★</b><span>" + TV.meta.fmt(item.rating) + "</span></span>";
            c._art = function () {
                /* The provider's cover first; if it is missing, broken or still not there after 5 s (a server that does
                   not answer; (2.4.4, #149) and known so from another time: markDead), TMDB's, then TMDB's others (#111: covers stayed empty with their title, TMDB's poster
                   missing or not loading). The first picture that comes stays. */
                var dead = isDead(item.poster), found = null, failed = !item.poster || dead, swapped = false, shown = false;
                /* (2.5.3, #188) the playlist's cover is Quebec's, or in another language than yours: TMDB's right one, in its
                   place at once when it is known, else over it; its own again if that one does not load */
                var wrong = TV.meta.enabled() && TV.meta.wrongCover(item, TV.meta.known(item));
                function keep(peek) { if (shown) return false; if (!peek) shown = true; return true; }
                function own() { artLoader(art, item.poster, null, function () { failed = true; markDead(item.poster); fromTmdb(); }, function (p) { if (wrong) return false; var k = keep(p); if (k && !p) markDead(item.poster, true); return k; })(); }
                // nothing at TMDB either: the provider's address once more, it may be back
                function again() { if (dead && !shown) { dead = false; own(); } }
                function fromTmdb() { if (failed && found && !swapped && !shown) { swapped = true; tmdbPoster(art, item, found, keep, again); } }
                function right(m) {
                    wrong = true;
                    artLoader(art, m.poster, null, function () { wrong = false; if (!shown) own(); }, function (p) { if (!p) shown = true; return true; })();
                }
                if (wrong) right(TV.meta.known(item));
                else if (item.poster && !(dead && TV.meta.enabled())) {
                    dead = false;
                    own();
                    setTimeout(function () { if (!shown && !failed && !wrong && c.parentNode) { failed = true; markDead(item.poster); fromTmdb(); } }, 5000);
                }
                if (TV.meta.enabled()) TV.meta.want(item, function (m) {
                    if (!m) { again(); return; }
                    found = m;
                    if (!wrong && TV.meta.wrongCover(item, m)) right(m); else if (!wrong) fromTmdb();
                    if ((m.imdb && !ownRate) || (!item.year && m.year)) TV.later(function () {
                        if (m.imdb && !ownRate) rate.innerHTML = TV.meta.imdbBadge(m.imdb);
                        if (!item.year && m.year && sub.className.indexOf("is-cal") < 0) sub.textContent = m.year;
                    });
                });
            };
            c._item = item;
            return c;
        },
        wide: function (item, opts) {
            opts = opts || {};
            var c = el("div", "card card--wide"), art = el("div", "card__art");
            art.appendChild(el("div", "card__fallback", esc(item.title || item.name)));
            var txt = el("div", "card__wtxt");
            txt.innerHTML = "<div class='card__wtitle'>" + esc(opts.title || item.title || item.name) + "</div><div class='card__wsub'>" + esc(opts.sub || "") + "</div>";
            art.appendChild(txt);
            if (opts.progress) { var b = el("div", "card__bar"); b.innerHTML = "<i style='width:" + Math.round(opts.progress * 100) + "%'></i>"; art.appendChild(b); }
            c.appendChild(art);
            c._art = function () {
                var url = opts.image || item.backdrop, failed = !url, found = null, swapped = false;
                if (url && isDead(url) && TV.meta.enabled() && (item.kind === "movie" || item.kind === "series")) { url = ""; failed = true; }      // (2.4.4, #149)
                function next() {
                    if (!failed || swapped) return;
                    if (found === null && TV.meta.enabled() && (item.kind === "movie" || item.kind === "series")) return;     // TMDB not answered yet
                    // TMDB's backdrop, else the cover; (2.1.3, #111) the next one when a picture does not load, TMDB's poster last
                    var list = [found && found.backdrop ? [found.backdrop, "w780"] : null, item.poster ? [item.poster] : null, found && found.poster ? [found.poster] : null].filter(Boolean);
                    swapped = true;
                    (function go(i) { if (i < list.length) artLoader(art, list[i][0], list[i][1], function () { go(i + 1); })(); })(0);
                }
                function plain() {
                    if (url) artLoader(art, url, "w780", function () { failed = true; markDead(url); next(); })();
                    if (TV.meta.enabled() && (item.kind === "movie" || item.kind === "series")) TV.meta.lookup(item).then(function (m) { found = m || false; next(); });
                    else next();
                }
                /* (2.0) a series under way: the picture of its episode (TMDB), as Netflix and the Apple TV app show it;
                   the series' own picture if TMDB has none, or after 1.5 s (then the episode's takes its place) */
                var ep = opts.episode;
                if (!ep || item.kind !== "series" || !TV.meta.enabled()) { plain(); return; }
                var fell = false, wait = setTimeout(function () { fell = true; plain(); }, 1500);
                function fall() { clearTimeout(wait); if (!fell) { fell = true; plain(); } }
                TV.meta.lookup(item).then(function (m) {
                    if (!m || !m.tmdbId) throw new Error("no page");
                    return TV.meta.season(m.tmdbId, ep.s);
                }).then(function (s) {
                    var e = s && s.eps && s.eps[ep.e];
                    if (!e || !e.still) throw new Error("no picture");
                    clearTimeout(wait);
                    artLoader(art, e.still, "w500", fall)();
                }).catch(fall);
            };
            c._item = item;
            return c;
        },
        /* (2.0) Settings > Display > Appearance > Movie and Series Cards (js/look.js): a wide picture of the movie with its
           title instead of the poster, in the rows of Home and the grids of Movies and Series. Light Mode keeps the posters
           (a wide picture weighs about twice a poster). */
        land: function () { return TV.pref("cardShape") === "landscape" && !TV.SMALL; },
        landscape: function (item) {
            var mk = seenMark(item, TV.data.resumeOf(item.id));
            var c = TV.card.wide(item, { sub: item.year ? String(item.year) : "", progress: mk.bar });
            c.classList.add("card--land");
            var art = c.querySelector(".card__art"), rate = el("div", "card__rate"), wide = c._art;
            var tags = TV.card.tags(item, mk.mark, mk.fresh);
            if (tags) art.appendChild(tags);
            art.appendChild(rate);
            c._art = function () {
                wide();
                if (TV.meta.enabled()) TV.meta.want(item, function (m) { if (m && m.imdb) TV.later(function () { rate.innerHTML = TV.meta.imdbBadge(m.imdb); }); });
            };
            return c;
        },
        /* (2.0, n°79) top left of a cover: a new episode out these last days (js/home.js, TMDB's dates), 4K, your
           language (js/data.js badges); on a landscape card, after its Watched */
        // (2.5.5) fresh: the cover already says its new season or episode at the bottom, the one your playlist has
        tags: function (item, seenEl, fresh) {
            var b = TV.data.badges(item), bits = [], air = item.kind === "series" && TV.airing ? TV.airing(item.id) : null;
            if (air && air.isNew && !fresh) { var r = TV.data.resumeOf(item.id); if (!(r && r.at > air.when)) bits.push("<span class='card__tag card__tag--new'>" + esc(T("New Episode")) + "</span>"); }
            if (b.uhd) bits.push("<span class='card__tag'>4K</span>");
            if (b.lang) bits.push("<span class='card__tag'>" + esc(b.lang) + "</span>");
            if (!bits.length && !seenEl) return null;
            var d = el("div", "card__tags" + (bits.length && bits[0].indexOf("card__tag--new") > 0 ? " has-new" : ""), bits.join(""));
            if (seenEl) d.insertBefore(seenEl, d.firstChild);
            return d;
        },
        // a movie or a series in a row or a grid: its poster, or its wide picture (above)
        title: function (item) { return TV.card.land() && (item.kind === "movie" || item.kind === "series") ? TV.card.landscape(item) : TV.card.poster(item); },
        /* (2.4.7, Reddit) the same line on the title's poster (Settings > Display > Appearance > Continue Watching): the bar on
           it, and under it the episode and the time left (no badge over the poster's own words) */
        resumePoster: function (x) {
            var c = TV.card.poster(x.item), r = x.resume, art = c.querySelector(".card__art"), sub = c.querySelector(".card__sub"), seen = art.querySelector(".card__seen");
            var had = art.querySelector(".card__bar");
            if (had && x.item.kind === "series") art.removeChild(had);                       // the episode's own bar here, not the series'
            var left = r.dur && !r.upNext ? T("{n} min left", { n: Math.max(1, Math.round((r.dur - r.pos) / 60)) }) : "", ep = x.item.kind === "series" ? String(r.epLabel || "").split(" · ")[0] : "";
            if (seen) art.removeChild(seen);
            sub.textContent = (r.upNext ? [upNextWord(r), ep] : [ep, left]).filter(Boolean).join(" · ");
            sub.classList.add("is-cal");                                    // (TMDB's year does not take its place)
            if (r.dur && !r.upNext && !art.querySelector(".card__bar")) { var b = el("div", "card__bar"); b.innerHTML = "<i style='width:" + Math.round(100 * r.pos / r.dur) + "%'></i>"; art.appendChild(b); }
            return c;
        },
        // a Continue Watching line ({ item, resume } of TV.data.continueWatching): where you are, the episode's picture
        resume: function (x) {
            // a movie's label is only its year: the time left says more
            var r = x.resume, left = r.dur ? T("{n} min left", { n: Math.max(1, Math.round((r.dur - r.pos) / 60)) }) : "", label = x.item.kind === "movie" && left ? "" : r.epLabel;
            // (2.4.7, #169) a series you had finished, back with a new season or episode
            var sub = r.upNext ? upNextWord(r) + " · " + (r.epLabel || "") : (label || left);
            // the episode's numbers, season first in every language ("S6 É1 · …", "T1 E8", "S2 O3")
            var se = x.item.kind === "series" && /^\D*(\d+)\D+(\d+)/.exec(String(r.epLabel || "").split(" · ")[0]);
            return TV.card.wide(x.item, { sub: sub, progress: r.upNext ? 0 : (r.dur ? r.pos / r.dur : 0), episode: se ? { s: +se[1], e: +se[2] } : null });
        },
        /* opts.prog: a programme to come instead of what is on now (js/tonight.js): no LIVE badge nor progress, opts.cap under
           the card, opts.pic() its picture's address, opts.item what the card stands for */
        channel: function (ch, opts) {
            var prog = opts && opts.prog, c = el("div", "card card--channel"), art = el("div", "card__art");
            // a long name without a logo ("EVENT 01 : ALBANIE VS FINLANDE 20:45") in smaller letters, under the LIVE badge
            var txt = " card__logo--txt" + (String(ch.name).length > 16 ? " is-long" : "");
            var logo = el("div", "card__logo" + (ch.logo ? "" : txt), ch.logo ? "" : esc(ch.name));
            art.appendChild(logo);
            var now = el("div", "card__now"), bar = el("div", "card__bar");
            bar.innerHTML = "<i style='width:0'></i>";
            art.appendChild(now); art.appendChild(bar);
            if (!prog) art.appendChild(el("div", "card__live", "<span class='badge badge--live'>" + esc(T("LIVE")) + "</span>"));
            c.appendChild(art);
            c.appendChild(el("div", "card__cap", esc(prog && opts.cap || ch.name)));
            c._art = function () {
                c._shown = true;
                loadShot();
                cardLogo(logo, ch, txt);
            };
            /* A picture of what is on now (the guide's, or TMDB's for a movie or a series: js/epg.js artOf), on every TV.
               (2.2, #105) Before it, and when there is none, the last picture seen on this channel (Recently Watched
               Channels, Android; read again each time Home comes back): it showed even over the programme's own picture
               before, an ad break or a transition sometimes */
            function loadShot() {
                loadProg();
                if (!(opts && opts.shot && TV.shots)) return;
                TV.shots.get(ch.id).then(function (img) {
                    if (!img || img === art._shot) return;
                    art._shot = img;
                    if (!art._progUrl) TV.later(function () { if (!art._progUrl) { art.style.backgroundImage = "url(\"" + img + "\")"; art.classList.add("has-shot"); } });
                });
            }
            // the programme's picture gone or broken: the channel's last picture, or its logo
            function fallBack() {
                art._progUrl = "";
                TV.later(function () {
                    if (art._progUrl) return;
                    if (art._shot) { art.style.backgroundImage = "url(\"" + art._shot + "\")"; art.classList.add("has-shot"); }
                    else { art.style.backgroundImage = ""; art.classList.remove("has-shot"); }
                });
            }
            function loadProg() {
                if (!TV.epg.artOf) return;
                // the picture's address is in the key: a guide refreshed with a corrected one is tried at once
                var n = prog ? null : TV.epg.now(ch), p = prog || n && n.cur, key = p ? p[0] + "|" + p[2] + "|" + (p[5] || "") : "";
                if (key === art._prog) return;
                art._prog = key;
                if (!p) { if (art._progUrl) fallBack(); return; }
                (prog && opts.pic ? opts.pic() : TV.epg.artOf(ch, p)).then(function (url) {
                    if (art._prog !== key) return;
                    if (!url) { if (art._progUrl) fallBack(); return; }
                    var im = new Image();
                    im.onload = function () {
                        if (art._prog !== key) return;
                        art._progUrl = url;
                        TV.later(function () { if (art._progUrl === url) { art.style.backgroundImage = TV.cssUrl(url); art.classList.add("has-shot"); } });
                    };
                    im.onerror = function () { if (art._prog === key) fallBack(); };
                    im.src = url;
                });
            }
            c._update = function () {
                if (c._shown) loadShot();
                if (prog) { now.textContent = prog[2]; bar.style.display = "none"; return; }
                var n = TV.epg.now(ch);
                now.textContent = n && n.cur ? n.cur[2] : "";
                bar.style.display = n && n.cur ? "" : "none";
                bar.firstChild.style.width = Math.round(TV.epg.progress(n && n.cur) * 100) + "%";
            };
            c._update();
            c._item = opts && opts.item || ch;
            return c;
        }
    };
    var logoOk = {}, logoBad = {}, logoWait = {}, logoSaid = 0, logoAlt = {}, pxHosts = {}, pxNo = {}, pxSaid = false;
    /* (2.1, #84) A Stalker portal's logo that is not in its 320 folder: its 240, 160 and 120 ones (js/stalker.js) before
       the channel's name. The one that worked is kept for the next cards */
    function realLogo(u) { return logoAlt[u] || u; }
    /* (2.1.3, #66) A logo on a plain http server, which some screens refuse (a Samsung on Tizen 10 showed none of a
       provider's 53,000 logos, its movie posters fine): the same picture through the helper on the TV (its relay /px,
       at the TV's own address, which the screen lets in). Once a server's logo came that way, that server's next ones go
       that way first. Samsung and LG, the helper being there.
       (2.5.7, #84) An https one too. Imgur, which has 3 of 4 logos of the public lists, refuses every LG TV by the name its
       browser gives (429 to "Web0S", the same picture given to a Fire TV Stick beside it): through the helper from the
       start there. Another https server's: after it failed, given up for a server once 3 failed that way too. */
    function hostOf(u) { var m = /^https?:\/\/([^\/?#]+)/i.exec(u); return m ? m[1].toLowerCase() : ""; }
    function viaHelper(u) {
        if (!(TV.TIZEN || TV.WEBOS) || !/^https?:\/\//i.test(u) || (/^https/i.test(u) && pxNo[hostOf(u)] >= 3) || !TV.helper || !TV.helper.base || (TV.helper.down && TV.helper.down())) return "";
        return TV.helper.base() + "/px?u=" + encodeURIComponent(u);
    }
    /* A logo's address loaded once a session: done(the address that shows it, or null). Its other sizes (a Stalker
       portal), then through the helper (http), before it counts as not shown; the cards waiting for the same address
       wait together (never one load per card) */
    function loadLogo(u, done, decode) {
        if (logoBad[u]) { done(null); return; }
        if (logoOk[u]) { done(realLogo(u)); return; }
        if (logoWait[u]) { logoWait[u].push(done); return; }
        var waiting = logoWait[u] = [done], host = hostOf(u);
        var direct = [u].concat(TV.stalker && TV.stalker.logoAlternatives ? TV.stalker.logoAlternatives(u) : []);
        var relayed = direct.map(viaHelper).filter(Boolean), list = pxHosts[host] || (TV.WEBOS && /(^|\.)imgur\.com$/.test(host)) ? relayed.concat(direct) : direct.concat(relayed);
        function finish(a) {
            delete logoWait[u];
            if (a) { logoOk[u] = 1; if (a !== u) logoAlt[u] = a; } else badLogo(u);
            waiting.forEach(function (f) { try { f(a); } catch (e) {} });
        }
        (function next(i) {
            if (i >= list.length) { finish(null); return; }
            var im = new Image(), a = list[i];
            im.onload = function () {
                if (relayed.indexOf(a) >= 0 && !pxHosts[host]) {
                    pxHosts[host] = 1;
                    if (!pxSaid) { pxSaid = true; TV.log("logos: a server's logos shown through the helper"); }
                }
                if (decode && im.decode) im.decode().then(function () { finish(a); }, function () { finish(a); });
                else finish(a);
            };
            im.onerror = function () { if (relayed.indexOf(a) >= 0 && !pxHosts[host]) pxNo[host] = (pxNo[host] || 0) + 1; next(i + 1); };
            im.src = a;
        })(0);
    }
    /* (2.1.3, #66 #84) A channel's logo: its own; else (none, or the screen can't show it) the same channel's in the
       public guides, found by its name (js/epg.js guideLogo: asked once, kept); else nothing, and its name is shown.
       show(address or null), at once when known */
    function chanLogo(ch, show) {
        var u = ch.logo;
        if (u) loadLogo(u, function (a) { if (a) show(a); else fromGuide(); }); else fromGuide();
        function fromGuide() {
            if (!TV.epg || !TV.epg.guideLogo) { show(null); return; }
            TV.epg.guideLogo(ch, function (g) {
                if (!g) { show(null); return; }
                // found, but a dead link: the next one its name has
                loadLogo(g, function (a) { if (a || !TV.epg.otherLogo) show(a); else TV.epg.otherLogo(ch, g, loadLogo, show); });
            });
        }
    }
    TV.chanLogo = chanLogo;
    TV.loadLogo = loadLogo;          // (2.4.2, #151) Change Logo > Search by Name: only the logos that show here
    // a channel card's logo box: the logo, else the name in letters (txt: its class then)
    function cardLogo(box, ch, txt) {
        chanLogo(ch, function (a) {
            if (a) { box.className = "card__logo"; box.textContent = ""; box.style.backgroundImage = TV.cssUrl(a); }
            else { box.className = "card__logo" + txt; box.textContent = ch.name; box.style.backgroundImage = ""; }
        });
    }
    TV.cardLogo = cardLogo;
    /* The first logos the screen could not show, in the log (#66: a TV that showed no logo at all) */
    function badLogo(u) {
        logoBad[u] = 1;
        if (logoSaid++ < 3) TV.log("logo not shown: " + String(u).replace(/^(https?:\/\/)([^\/@]*@)?/i, "$1").replace(/[?#].*$/, "").slice(0, 90));
    }
    /* A logo fetched and decoded before its card appears: the move itself then costs nothing */
    /* (2.0) A line of facts with dots that wraps on a phone (js/home.js's banner, js/detail.js): where it breaks, the
       dot becomes the break (it ended the first line or began the next one) */
    TV.trimDots = function (box) {
        if (!box || !TV.PHONE) return;
        requestAnimationFrame(function () {
            var kids = [].slice.call(box.children);
            kids.forEach(function (k) { if (k.classList.contains("dot")) k.classList.remove("is-br"); else k.style[TV.RTL ? "marginRight" : "marginLeft"] = ""; });
            if (TV.PORTRAIT) kids.forEach(function (k, i) {
                var a = kids[i - 1], b = kids[i + 1];
                if (!k.classList.contains("dot") || !a || !b || b.offsetTop <= a.offsetTop + 4) return;
                k.classList.add("is-br");
                b.style[TV.RTL ? "marginRight" : "marginLeft"] = "0";
            });
        });
    };
    if (TV.turned) TV.turned(function () { [].forEach.call(document.querySelectorAll(".hero__meta, .detail__meta"), function (b) { TV.trimDots(b); }); });
    TV.prefetchLogo = function (u) {
        if (!u || logoOk[u] || logoBad[u] || logoWait[u]) return;
        loadLogo(u, function () {}, true);
    };
    /* The picture of a programme, large and faded at the top right behind its title, as in Google TV's guide: Live TV and the
       Guide (css/tv2.css .lv__art: gone while a channel plays behind, and on a phone). None for it: the plain page.
       wait: ms on a programme before its picture is asked (the Guide, crossed quickly) */
    TV.progBack = function (wait) {
        var box = el("div", "lv__art", "<div class='lv__artimg'></div><div class='lv__artimg'></div>"), shown = "", key = "", flip = 0, timer = null;
        function paint(url) {
            if (url === shown) return;
            shown = url;
            var a = box.children[flip = 1 - flip], o = box.children[1 - flip];
            if (url) a.style.backgroundImage = TV.cssUrl(url);
            a.classList.toggle("is-on", !!url);
            o.classList.remove("is-on");
        }
        function ask(ch, p, k) {
            function none() { if (key === k) paint(""); }
            TV.epg.picOf(ch, p).then(function () { return TV.epg.artOf(ch, p); }).then(function (url) {
                if (key !== k) return;
                if (!url) { paint(""); return; }
                var im = new Image();
                im.onload = function () { TV.calm(function () { if (key === k) paint(url); }, 220); };
                im.onerror = none;
                im.src = url;
            }).then(null, none);
        }
        return { el: box, show: function (ch, p) {
            if (TV.PHONE || TV.PORTRAIT || !TV.epg.artOf) return;
            var k = ch && p ? ch.id + "|" + p[0] + "|" + p[2] : "";
            if (k && k === key) return;
            key = k;
            clearTimeout(timer);
            if (!k) paint("");
            else if (wait) timer = setTimeout(function () { ask(ch, p, k); }, wait);
            else ask(ch, p, k);
        } };
    };
    TV.logoBox = function (node, ch) {
        node.textContent = "";
        node.style.backgroundImage = "";
        var u = ch.logo, mine = node._logoOf = {};
        node.classList.remove("is-ink");
        if (u && logoOk[u]) { node.style.backgroundImage = TV.cssUrl(realLogo(u)); inkLook(node, realLogo(u)); return; }
        if (!u || logoBad[u]) node.textContent = ch.name;         // the name meanwhile (the guide's logo may follow)
        chanLogo(ch, function (a) {
            if (node._logoOf !== mine) return;                    // the box shows another channel by now
            if (a) { node.textContent = ""; node.style.backgroundImage = TV.cssUrl(a); inkLook(node, a); } else node.textContent = ch.name;
        });
    };
    /* (2.5) A logo drawn in black only (A&E, Adult Swim, Magnolia) could not be seen on the dark tiles: shown in white (css
       .is-ink). Looked at once, small, when nothing moves: every lit point dark and without a colour; one light or coloured
       point in thirty (a name written on a black square) and it stays as it is. A logo that cannot be read (its server does
       not allow it) stays too. Only the black ones are remembered. */
    var inks = TV.load("logoInk", {}) || {}, inkSeen = {}, inkQ = [], inkOn = false;
    function inkLook(node, url) {
        if (inks[url]) { node.classList.add("is-ink"); return; }
        if (inkSeen[url] || !/^https?:/.test(url) || !global.Image) return;
        inkQ.push([node, url, node._logoOf]);
        if (inkQ.length > 60) inkQ.shift();
        inkNext();
    }
    function inkNext() {
        if (inkOn || !inkQ.length) return;
        inkOn = true;
        TV.calm(function () {
            var j = inkQ.shift(), done = false, t;
            function end(ink) {
                if (done) return;
                done = true; clearTimeout(t); inkOn = false; inkSeen[j[1]] = 1;
                if (ink) {
                    if (Object.keys(inks).length > 400) inks = {};
                    inks[j[1]] = 1; TV.save("logoInk", inks);
                    if (j[0]._logoOf === j[2]) j[0].classList.add("is-ink");
                }
                inkNext();
            }
            // (2.5.2) several cards with that logo, asked together (CBS on 40 American stations): only the first one was whitened
            if (j && inks[j[1]] && j[0]._logoOf === j[2]) j[0].classList.add("is-ink");
            if (!j || inkSeen[j[1]] || j[0]._logoOf !== j[2] || !document.body.contains(j[0])) { inkOn = false; inkNext(); return; }
            t = setTimeout(end, 6000);
            var im = new global.Image();
            im.crossOrigin = "anonymous";
            im.onerror = function () { end(); };
            im.onload = function () {
                try {
                    var c = document.createElement("canvas"), x, px, n = 0, other = 0, i, hi, lo;
                    c.width = 48; c.height = 27;
                    x = c.getContext("2d"); x.drawImage(im, 0, 0, 48, 27);
                    px = x.getImageData(0, 0, 48, 27).data;
                    for (i = 0; i < px.length; i += 4) {
                        if (px[i + 3] < 140) continue;
                        n++; hi = Math.max(px[i], px[i + 1], px[i + 2]); lo = Math.min(px[i], px[i + 1], px[i + 2]);
                        if (hi > 84 || hi - lo > 40) other++;
                    }
                    // all of its square filled: a black tile, not a drawing
                    end(n > 12 && other / n < 0.034 && n < 48 * 27 * 0.93);
                } catch (e) { end(); }
            };
            im.src = j[1];
        }, 500);
    }

    /* ---------- menu (OK held) ---------- */
    /* OK held on a movie or a series: More Info, My List, watched, hide it */
    TV.titleMenu = function (it, after, opts) {
        if (!it) return;
        opts = opts || {};
        var D = TV.data, inl = D.inMyList(it.id), name = it.title || it.name;
        function done() { if (after) after(); }
        var items = [
            { label: T("More Info"), icon: "info", run: function () { TV.detail.open(it, { push: TV.detail.isOpen() }); } },
            { label: inl ? T("Remove from My List") : T("Add to My List"), icon: inl ? "check" : "plus", run: function () { var on = D.toggleMyList(it.id); TV.toast(on ? T("Added to My List") : T("Removed from My List")); done(); } }
        ];
        if (it.kind === "movie") {
            var seen = D.watched(it);
            items.push({ label: seen ? T("Mark as Unwatched") : T("Mark as Watched"), icon: "eyeCheck", run: function () { D.markWatched(it, null, !seen); done(); } });
        }
        if (TV.collections && (it.kind === "movie" || it.kind === "series")) items.push({ label: T("Add to a Collection"), icon: "grid", run: function () { TV.collections.addMenu(it, done); } });    // (2.0, n°5)
        var oc = TV.own && TV.own.addItem ? TV.own.addItem(it, done) : null;       // (3.1, #200) js/ownedit.js
        if (oc) items.push(oc);
        // (2.3) the movie, or the series' episode (Continue Watching's), in a multiview tile beside channels (js/multiview.js)
        var mv = TV.multiview && TV.multiview.titleItem ? TV.multiview.titleItem(it, { want: opts.continueRow && opts.resume && opts.resume.ep ? { id: opts.resume.ep } : null }) : null;
        if (mv) items.push(mv);
        if (opts.continueRow) {
            // (2.0, n°69) where you are: from the beginning again; a series' episode marked watched, the row then offers the next one
            var cr = opts.resume || D.resumeOf(it.id);
            if (cr && !cr.upNext && cr.pos > 0) items.unshift({ label: T("Start Over"), icon: "restart", run: function () {
                if (it.kind === "movie") TV.detail.play(it, 0);
                else if (cr.ep) TV.detail.open(it, { playEp: cr.alias && cr.sn !== undefined ? { season: cr.sn, episode: cr.en, pos: -1 } : { id: cr.ep, pos: -1 } });
            } });
            if (it.kind === "series" && cr && cr.ep) items.push({ label: T("Mark This Episode as Watched"), icon: "eyeCheck", run: function () {
                D.finishEpisode(it).then(function (ok) { if (!ok) TV.toast(T("This episode is no longer in your playlist.")); else done(); });
            } });
            items.push({ label: T("Remove from Continue Watching"), icon: "trash", run: function () { D.forget(it); TV.toast(T("Removed from Continue Watching")); done(); } });
            // (2.4.7, #169) not for you: out of the row for good (a new season does not bring it back), and rated down, so out of your suggestions
            items.push({ label: T("Not for Me"), icon: "thumbDown", sub: T("Removed for good, and not suggested again"), run: function () {
                D.forget(it); TV.likes.set(it.id, -1, it.kind); TV.toast(T("“{name}” won't be suggested again", { name: name })); done();
            } });
        }
        items = items.concat(TV.kidsItems(it, done));
        items.push({ label: T("Hide This Title"), icon: "eyeOff", run: function () {
            TV.alert({ title: T("Hide “{name}”?", { name: name }), message: T("It will no longer appear anywhere in APL TV. You can bring it back in Settings, Hidden Titles."), buttons: [
                { label: T("Cancel") },
                { label: T("Hide"), run: function () { D.setHidden(it, true); TV.toast(T("“{name}” is hidden", { name: name })); done(); } }
            ] });
        } });
        TV.menu(name, items);
    };
    /* OK held on a channel: hide it (out of the lists, the guide, Home and search; favorites and groups keep it), or show it
       again where it still is (Favorites, a group of yours) */
    TV.channelHideItem = function (ch, after) {
        var D = TV.data;
        function done() { if (after) after(); }
        if (D.isChanHidden(ch)) return { label: T("Show This Channel Again"), icon: "eyeCheck", run: function () {
            D.setChanHidden(ch, false); TV.toast(T("“{name}” is back", { name: ch.name })); done();
        } };
        return { label: T("Hide This Channel"), icon: "eyeOff", run: function () {
            TV.alert({ title: T("Hide “{name}”?", { name: ch.name }), message: T("It will no longer appear in your channel lists, the guide, Home or search. Your favorites and groups keep it. You can bring it back in Settings, Hidden Channels."), buttons: [
                { label: T("Cancel") },
                { label: T("Hide"), run: function () { D.setChanHidden(ch, true); TV.toast(T("“{name}” is hidden", { name: ch.name })); done(); } }
            ] });
        } };
    };
    /* OK held on a category of the playlist (Live TV, Movies, Series): hide it, or everything from its country */
    TV.categoryMenu = function (c, after, first) {
        if (!c || !c.kind) return;
        var D = TV.data, name = (c.tag ? c.tag + " · " : "") + c.name;
        function done() { if (after) after(); }
        var items = [];
        // the first choices of the screen that asks (Live TV: pin it to the front, all its channels in Favorites)
        (first ? [].concat(first) : []).forEach(function (f) { items.push({ label: f.label, icon: f.icon, run: function () { f.run(done); } }); });
        items.push({ label: T("Hide This Category"), icon: "eyeOff", run: function () {
            TV.alert({ title: T("Hide “{name}”?", { name: name }), message: T("Its channels, movies and series will no longer appear anywhere in APL TV. You can bring it back in Settings, Countries and Categories."), buttons: [
                { label: T("Cancel") },
                { label: T("Hide"), run: function () { D.setCatOff(c, true); TV.toast(T("“{name}” is hidden", { name: name })); done(); } }
            ] });
        } });
        if (c.grp) {
            var g = D.offGroups().filter(function (x) { return x.id === c.grp; })[0], country = D.groupLabel ? D.groupLabel(c.grp) : TV.smart.groupName(c.grp);
            items.push({ label: T("Hide Everything from {name}", { name: country }), icon: "eyeOff", run: function () {
                TV.alert({ title: T("Hide everything from {name}?", { name: country }), message: T("Its {n} categories will no longer appear anywhere in APL TV, nor the ones it adds later. You can bring them back in Settings, Countries and Categories.", { n: g ? g.cats.length : 1 }), buttons: [
                    { label: T("Cancel") },
                    { label: T("Hide"), run: function () { D.setGroupOff(c.grp, true); TV.toast(T("“{name}” is hidden", { name: country })); done(); } }
                ] });
            } });
        }
        TV.menu(name, items);
    };
    /* A menu longer than the screen (subtitle languages, versions…) scrolls inside its panel: the title
       stays, the chosen line is always in view, and a half line at the bottom shows there is more. */
    TV.menu = function (title, items, o) {
        var root = TV.$("menu"), panel = root.firstChild;
        panel.innerHTML = "";
        if (title) panel.appendChild(el("div", "menu__title", esc(title)));
        var list = el("div", "menu__list");
        panel.appendChild(list);
        // (3.0) tag: a word at the right of the choice ("Ready")
        // { header: "…" }: a heading between the choices (a playlist's name, Stremio), never focused
        var tiles = [], open = true;
        /* (2.4.9, #174) items as a function: the menu stays open on a choice marked keep (Move Up, Move Down). It is run,
           the choices are made again (a move may give a Promise) and the focus stays on the same one: OK again and again
           moves on. off: a choice that can do nothing now (the first row can't go up): dimmed, still under the focus */
        var make = typeof items === "function" ? items : null;
        function draw() {
        if (make) items = make() || [];
        list.innerHTML = ""; tiles = [];
        items.forEach(function (it) {
            if (it.header) { list.appendChild(el("div", "menu__head", esc(it.header))); return; }
            // (2.4.2, #151) img: a picture at the left of the choice (a logo found for a channel)
            var r = el("div", "menu__item" + (it.off ? " is-off" : "") + (it.danger ? " is-danger" : "") + (it.img ? " menu__item--pic" : "") + (it.tag ? " menu__item--tag" : ""), (it.img ? "<span class='menu__pic'></span>" : "") + "<span class='menu__label'>" + esc(it.label) + (it.sub ? "<small class='menu__sub'>" + esc(it.sub) + "</small>" : "") + "</span>" + (it.tag ? "<em class='menu__tag'>" + esc(it.tag) + "</em>" : "") + (it.check ? "<span class='menu__check'>" + TV.icon("check", 30) + "</span>" : (it.icon ? TV.icon(it.icon, 30) : "")));
            if (it.img) (function (pic) { loadLogo(it.img, function (a) { if (!a) return; var im = new Image(); im.alt = ""; im.src = a; pic.appendChild(im); }); })(r.firstChild);
            list.appendChild(r);
            tiles.push(r);
        });
        items = items.filter(function (it) { return !it.header; });
        }
        draw();
        function again(i) {
            if (!open) return;
            var s = list.scrollTop;
            draw();
            if (!tiles.length) { close(); return; }
            list.scrollTop = s;
            nav.setTiles(tiles, Math.min(i, tiles.length - 1));
        }
        function inView(t) {
            var top = t.offsetTop, h = t.offsetHeight, view = list.clientHeight, s = list.scrollTop, room = 44;
            if (list.scrollHeight <= view + 1) return;
            if (top - room < s) list.scrollTop = Math.max(0, top - room);
            else if (top + h + room > s + view) list.scrollTop = top + h + room - view;
        }
        var nav = new TV.Nav({
            onFocus: function (i, t) { inView(t); },
            onSelect: function (i) {
                var it = items[i], r;
                if (it.off) { TV.sound.edge(); return; }
                if (it.keep && make) {
                    r = it.run();
                    if (r && r.then) r.then(function () { again(i); }, function () { again(i); }); else again(i);
                    return;
                }
                close(); if (it.run) it.run();
            },
            onBack: function () { close(); if (o && o.onCancel) o.onCancel(); }
        });
        function close() { open = false; root.classList.remove("is-open"); TV.popNav(nav); }
        // (2.4.9, #174) o.side: over the left of a page of Settings, whose list stays in sight while its row moves
        root.classList.toggle("is-side", !!(o && o.side) && !TV.PORTRAIT);
        root.classList.add("is-open");
        TV.pushNav(nav);
        nav.setTiles(tiles, Math.max(0, items.map(function (x) { return !!x.focus; }).indexOf(true)));
        return close;
    };

    /* Move Up and Move Down, for a menu that stays open: at: its place now, n: how many, move(-1 or 1) */
    TV.moveItems = function (at, n, move, icon) {
        return [{ label: T("Move Up"), icon: icon, keep: true, off: at <= 0, run: function () { return move(-1); } },
                { label: T("Move Down"), icon: icon, keep: true, off: at < 0 || at >= n - 1, run: function () { return move(1); } }];
    };

    /* ---------- alert ---------- */
    TV.alert = function (o) {
        var root = TV.$("alert");
        root.innerHTML = "";
        var box = el("div", "alert__box" + (o.cls ? " " + o.cls : ""));
        box.appendChild(el("h2", "alert__title", esc(o.title || "")));
        if (o.message) box.appendChild(el("p", "alert__msg", esc(o.message)));
        if (o.node) box.appendChild(o.node);                     // a QR code, a picture…
        var btns = el("div", "alert__buttons");
        var buttons = o.buttons || [{ label: T("OK") }];
        var tiles = buttons.map(function (b) { var d = el("div", "alert__btn" + (b.danger ? " is-danger" : ""), esc(b.label)); btns.appendChild(d); return d; });
        box.appendChild(btns);
        root.appendChild(box);
        var nav = new TV.Nav({
            onSelect: function (i) { close(); if (buttons[i].run) buttons[i].run(); },
            onBack: function () { close(); if (o.onCancel) o.onCancel(); }
        });
        // soft: the page stays in sight behind, blurred (the word on support); taken off once it has faded away
        function close() { root.classList.remove("is-open"); TV.popNav(nav); if (o.soft) setTimeout(function () { if (root.firstChild !== box || !root.classList.contains("is-open")) root.classList.remove("is-soft"); }, 260); }
        root.classList.toggle("is-soft", !!o.soft);
        root.classList.add("is-open");
        TV.pushNav(nav);
        nav.setTiles(tiles, o.focus || 0);
        return close;
    };

    /* ---------- (2.0) Supporter: what it adds, its price, where to take it ----------
       APL TV stays free; Supporter adds what is in SUPPORTS (2.5: one place, for this window). It is taken
       on the site (its QR code on a TV), with the APL TV account of the screen: js/account.js then turns it on here by
       itself (or at once with Check Again). what: the feature that was asked for; after: called when it closes. */
    var SUPPORT_URL = "https://aplsuite.com/supporter";
    // (2.6) China pays in yuan, once a year or once for good (Alipay and WeChat Pay, both open at Stripe since 12/27/2026: no monthly payment there).
    // YUAN: the site takes yuan since 12/25/2026 (CN_PAY of its payment server); false: dollars for all, as when it is closed there
    var YUAN = true;
    function yuan() { return YUAN && TV.lang === "zh" && !TV.hant; }
    // (3.6) both said with their own logos, as on the site (in Chinese only: nobody else sees the yuan)
    var ALIPAY = "<svg viewBox='0 0 48 48'><rect width='48' height='48' rx='11' fill='#1677ff'/><path fill='#fff' fill-rule='evenodd' transform='translate(24 24) scale(.0435) translate(-512 -512)' d='M557.2 129a6.68 6.68 0 016.72 6.65V250.2h243.8a6.74 6.74 0 016.65 6.84c.02 23.92-6.05 54.69-19.85 54.69H563.94v81.1h166.18c7.69 0 13.8 6.51 13.25 14.18l-.11 1.51c-.7 90.2-30.63 180.64-79.52 259.65l8.71 3.82c77.3 33.48 162.15 60.85 267.15 64.14a21.08 21.08 0 0120.38 22.07l-.2 3.95c-3.34 59.57-20 132.85-79.85 132.85-8.8 0-17.29-.55-25.48-1.61-78.04-9.25-156.28-57.05-236.32-110.27l-17.33-11.57-13.15-8.83a480.83 480.83 0 01-69.99 57.25 192.8 192.8 0 01-19.57 11.08c-65.51 39.18-142.21 62.6-227.42 62.62-118.2 0-204.92-77.97-206.64-175.9l-.03-2.95.03-1.7c1.66-98.12 84.77-175.18 203-176.72l3.64-.03c102.92 0 186.66 33.54 270.48 73.14l.44.38 1.7-3.47c21.27-44.14 36.44-94.95 42.74-152.06h-324.8a6.64 6.64 0 01-6.63-6.62c-.04-21.86 6-54.91 19.85-54.91h162.1v-81.1H191.92a6.71 6.71 0 01-6.64-6.85c-.01-22.61 6.06-54.68 19.86-54.68h231.4v-64.85l.02-1.99c.9-30.93 23.72-54.36 120.64-54.36M256.9 619c-74.77 0-136.53 39.93-137.88 95.6l-.02 1.26.08 3.24a92.55 92.55 0 001.58 13.64c20.26 96.5 220.16 129.71 364.34-36.59l-8.03-4.72C405.95 650.11 332.94 619 256.9 619'/></svg>",
        WECHAT = "<svg viewBox='0 0 48 48'><rect width='48' height='48' rx='11' fill='#07c160'/><path fill='#fff' transform='translate(24 24) scale(1.5) translate(-12 -11.17)' d='M9.001 14.278a.73.73 0 0 1-.97-.296l-2.05-4.5a.367.367 0 0 1 .551-.448l2.363 1.683a1.1 1.1 0 0 0 .977.111l11.113-4.946C18.993 3.534 15.713 2 12 2C5.925 2 1 6.104 1 11.167c0 2.762 1.482 5.248 3.8 6.929a.73.73 0 0 1 .27.83l-.496 1.85c-.023.087-.059.177-.059.268c0 .202.164.367.367.367c.08 0 .144-.03.212-.069l2.408-1.39a1.15 1.15 0 0 1 .584-.17q.169.001.323.05a13 13 0 0 0 3.591.502c6.075 0 11-4.104 11-9.167c0-1.534-.454-2.978-1.253-4.248L9.081 14.232z'/></svg>";
    function cnPay() { return "<p class='supn__cn'><span>\u652f\u6301</span>" + ALIPAY + "<b>\u652f\u4ed8\u5b9d</b><span>\u548c</span>" + WECHAT + "<b>\u5fae\u4fe1\u652f\u4ed8</b></p>"; }
    // the page opens on the prices this window says, wherever the screen is
    function supportLink() { return SUPPORT_URL + (yuan() ? "?pay=cn" : ""); }
    function usd(n) { try { return new Intl.NumberFormat(TV.locale, { style: "currency", currency: "USD" }).format(n); } catch (e) { return "$" + n; } }
    function openSite(link) {
        try {
            if (TV.DESKTOP || TV.WEB) { global.open(link, "_blank"); return true; }                  // desktop/main.js: the computer's browser (2.3: or this one)
            if (TV.ANDROID && global.APLAndroid && typeof global.APLAndroid.openPage === "function") return !!global.APLAndroid.openPage(link);
        } catch (e) {}
        return false;
    }
    TV.openSite = openSite;
    /* (3.7.1) The word on support (js/app.js supportNote, now and then; Settings > About on a TV): a card over the page, a
       few posters of the page you are on, APL TV's icon, one sentence. On a phone or a computer a button opens the site;
       on a TV, its code to scan. It was a black screen with six lines of text. */
    TV.supportCard = function () {
        var here = TV.DESKTOP || TV.TOUCH, node = el("div", "give"), mine = !!(TV.supporter && TV.supporter()), art = el("div", "give__art"), fan = el("div", "give__ps"), src = [], buttons = [];
        Array.prototype.forEach.call(document.querySelectorAll("#v-home img"), function (i) {
            if (src.length < 5 && i.complete && i.naturalHeight > i.naturalWidth * 1.3 && src.indexOf(i.currentSrc || i.src) < 0) src.push(i.currentSrc || i.src);
        });
        if (src.length > 2) src.slice(0, src.length > 4 ? 5 : 3).forEach(function (u, i, l) {
            var im = el("img", "give__p is-" + (i - (l.length - 1) / 2 + 3)); im.alt = ""; im.src = u; fan.appendChild(im);
        });
        else art.classList.add("is-bare");
        art.appendChild(fan);
        var ic = el("img", "give__ic"); ic.alt = ""; ic.onerror = function () { ic.style.display = "none"; }; ic.src = "icon-square.png"; art.appendChild(ic);
        node.appendChild(art);
        node.appendChild(el("h2", "give__t", esc(T("Support APL TV"))));
        node.appendChild(el("p", "give__m", esc(mine ? T("Scan the code with your phone's camera to open the Supporter page on aplsuite.com. Thank you!")
            : T("Free, no ads, made by one person. Supporters pay for its servers and for what comes next."))));
        if (here) buttons.push({ label: T("Become a Supporter"), run: function () { if (!openSite(supportLink())) TV.toast(SUPPORT_URL.replace(/^https:\/\//, "")); } });
        else {
            var q = el("div", "give__qr"); q.appendChild(TV.qr.canvas(supportLink(), 190));
            q.appendChild(el("div", "give__q", "<b>" + esc(mine ? T("Supporter") : T("Become a Supporter")) + "</b>" + (mine ? "" : "<span>" + esc(T("Scan it with your phone's camera")) + "</span>") + "<i dir='ltr'>" + esc(SUPPORT_URL.replace(/^https:\/\//, "")) + "</i>"));
            node.appendChild(q);
        }
        buttons.push({ label: T("Close") });
        return TV.alert({ title: "", cls: "is-give" + (here ? " is-here" : ""), soft: true, node: node, buttons: buttons });
    };
    // what it adds, by the names these things have in the app; the ones this screen cannot do are left out
    function supports() {
        return [["film", T("Showtime")], ["grid", T("Video Store"), !TV.store3d], ["tv", T("Your Channels"), !TV.own], ["thumbUp", T("Choose Together")], ["mic", T("Talk While You Watch")], ["phone", T("Subtitles on Your Phone")],
                ["findline", T("Find the Scene")], ["person", T("Who Is That?")], ["ask", T("Ask APL TV")], ["words", T("Learn with Your Series")], ["bell", T("Stadium Mode")], ["matchview", T("Match View"), !TV.matchview], ["radio", T("Radio Commentary"), TV.NO_HELPER], ["cup", "Couch Cup"],
                ["globe", T("Cinema Passport")], ["moon", T("Family Mode")], ["ticket", T("Lobby Poster")], ["quality", T("Sharper Picture"), !TV.sharper], ["friends", T("Six Profiles, Kids Profiles")], ["starLine", T("Map of Episode Ratings")], ["cc", T("Automatic Subtitle Timing")], ["speaker", T("Theme Music"), !TV.themeMusic || TV.PHONE], ["star", T("3D Themes"), !(TV.worlds && TV.worlds.can)]
        ].filter(function (x) { return !x[2]; });
    }
    // the six shown first (those this screen has, then the next ones of the list)
    var FIRST = ["star", "film", "bell", "mic", "friends", "ask"];
    function few(all) { return FIRST.map(function (k) { return all.filter(function (x) { return x[0] === k; })[0]; }).filter(Boolean).concat(all.filter(function (x) { return FIRST.indexOf(x[0]) < 0; })).slice(0, 6); }
    TV.becomeSupporter = function (what, after) {
        var A = TV.account, inn = !!(A && A.signedIn()), here = TV.DESKTOP || TV.TOUCH;
        /* a store's package (Google Play, Amazon, the App Store): what it is, and that an account which has it turns it on
           here. No price, no address: the stores forbid sending people to buy elsewhere */
        if (TV.STORE) {
            TV.alert({ title: T("Supporter"), message: (what ? T("{what} comes with Supporter.", { what: what }) + "\n\n" : "") + T("Signed in with an APL TV account that has Supporter, it turns on here by itself."),
                buttons: [inn ? { label: T("Check Again"), run: function () { A.refreshPlan(true).then(function (p) { TV.toast(p.plan === "free" ? T("This account is not a Supporter yet.") : T("Thank you! Supporter is on.")); if (after) after(); }, function (e) { TV.toast(A.why(e), true); if (after) after(); }); } }
                              : { label: T("Sign In"), run: function () { if (TV.setup && TV.setup.account) TV.setup.account(); else if (after) after(); } },
                          { label: T("Later"), run: function () { if (after) after(); } }], onCancel: function () { if (after) after(); } });
            return;
        }
        /* (3.0) few words: six of the things it adds, the prices in large, the code to scan. The whole list is one press away */
        var all = supports(), node = el("div", "supn", "<div class='supn__l is-few'>" + few(all).map(line).join("") + "</div>"), side = el("div", "supn__r");
        function line(x) { return "<span>" + TV.icon(x[0], 30) + "<b>" + esc(x[1]) + "</b></span>"; }
        function price(n, l) { return "<span><b dir='ltr'>" + esc(String(n).replace(/[\u200e\u200f]/g, "")) + "</b><i>" + esc(l) + "</i></span>"; }
        if (!here) side.appendChild(TV.qr.canvas(supportLink(), 176));
        side.appendChild(el("div", "supn__t", "<div class='supn__p'>" + (yuan() ? price("¥100", T("a year")) + price("¥200", T("for life")) : price(usd(2.49), T("a month")) + price(usd(14.99), T("a year")) + price(usd(29.99), T("for life"))) + "</div>" + (yuan() ? cnPay() : "") + "<p class='is-soft'>" +
            esc(SUPPORT_URL.replace(/^https:\/\//, "")) + (yuan() ? "" : " <span class='dot'></span> " + esc(T("VAT not included"))) + "</p>" + (inn ? "<p class='is-soft'>" + esc(T("Sign in there with {email}.", { email: A.email() })) + "</p>" : "")));
        node.appendChild(side);
        var msg = what ? T("{what} comes with Supporter.", { what: what }) : T("APL TV stays free. Supporter adds more.");
        function back() { if (after) after(); }
        var buttons = [];
        if (inn) buttons.push({ label: T("Check Again"), run: function () {
            TV.toast(T("Checking…"));
            A.refreshPlan(true).then(function (p) {
                TV.toast(p.plan === "free" ? T("This account is not a Supporter yet.") : T("Thank you! Supporter is on."));
                back();
            }, function (e) { TV.toast(A.why(e), true); back(); });
        } });
        else buttons.push({ label: T("Sign In"), run: function () { if (TV.setup && TV.setup.account) TV.setup.account(); else back(); } });
        if (here) buttons.push({ label: T("Open the Site"), run: function () { if (!openSite(supportLink())) TV.toast(SUPPORT_URL.replace(/^https:\/\//, "")); back(); } });
        function again() { TV.becomeSupporter(what, after); }
        if (all.length > 6) buttons.push({ label: T("See Everything"), run: function () {
            TV.alert({ title: T("Supporter"), cls: "is-sup", node: el("div", "supn", "<div class='supn__l'>" + all.map(line).join("") + "</div>"), buttons: [{ label: T("Back"), run: again }], onCancel: again });
        } });
        buttons.push({ label: T("Later"), run: back });
        TV.alert({ title: T("Become a Supporter"), cls: "is-sup", message: msg, node: node, buttons: buttons, onCancel: back });
    };
    // a kids profile's ages, each one asking for Supporter when it isn't on (Off always works)
    TV.kidChoices = function (cur, set, back) {
        var KID = [[0, T("Off")], [7, T("Up to 7 years")], [12, T("Up to 12 years")], [15, T("Up to 15 years")]], sup = TV.supporter && TV.supporter();
        return KID.map(function (k) {
            var locked = k[0] && !sup && k[0] !== cur;
            return { label: k[1], check: (cur || 0) === k[0], icon: locked ? "lock" : undefined,
                run: function () { if (locked) TV.becomeSupporter(T("A kids profile"), back); else set(k[0]); } };
        });
    };

    /* ---------- (2.0) Who's Watching: the profiles in a row, as on Apple TV; a profile with a code asks it ----------
       o.onPick(profile); o.canCancel: Back closes it */
    /* (#164) its picture: "e:" and an emoji of the screen's own, "i:" and a photo made small here (pickFace), else its
       letter on its color */
    TV.profileBadge = function (p, size) {
        var name = p.name || T("Me"), pic = String(p.pic || ""), n = String(name).trim().charAt(0).toUpperCase() || "?", cls = "pbadge", k = 0.44, bg = "";
        if (/^i:data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(pic)) { cls += " pbadge--pic"; n = ""; bg = ";background-image:url(" + pic.slice(2) + ")"; }
        else if (/^e:/.test(pic) && pic.length < 12) { cls += " pbadge--face"; n = pic.slice(2); k = 0.56; }
        return "<span class='" + cls + "' style='width:" + size + "px;height:" + size + "px;font-size:" + Math.round(size * k) + "px;background-color:" + esc(p.color || "#0a84ff") + bg + "'>" + esc(n) + "</span>";
    };
    var FACES = "🦊 🐼 🦁 🐯 🐨 🐸 🐵 🦄 🐙 🦉 🐧 🐶 🐱 🐰 🐢 🐬 👩 👨 👧 👦 👵 👴 👸 🤴 🤖 👻 👽 🎬 🎮 ⚽ 🎸 🍿".split(" ");
    // a phone, a computer, a browser: they can give a photo (Android's app from the one that opens its gallery)
    function canPhoto() { return !!(TV.DESKTOP || TV.WEB || TV.IOS || (TV.ANDROID && global.APLAndroid && typeof global.APLAndroid.canPick === "function" && APLAndroid.canPick())); }
    function takePhoto(done) {
        var inp = document.createElement("input");
        inp.type = "file"; inp.accept = "image/*";
        inp.onchange = function () {
            var f = inp.files && inp.files[0], im = new Image(), u;
            if (!f) return;
            u = URL.createObjectURL(f);
            im.onload = function () {
                // the middle square, 192 points: some 10 KB, it goes with the profiles to your other screens
                var c = document.createElement("canvas"), s = Math.min(im.naturalWidth, im.naturalHeight), out = "";
                c.width = c.height = 192;
                try {
                    c.getContext("2d").drawImage(im, (im.naturalWidth - s) / 2, (im.naturalHeight - s) / 2.4, s, s, 0, 0, 192, 192);
                    out = c.toDataURL("image/jpeg", 0.82);
                } catch (e) {}
                URL.revokeObjectURL(u);
                if (/^data:image\/jpeg/.test(out) && out.length < 40000) done("i:" + out); else TV.toast(T("This picture can't be used."), true);
            };
            im.onerror = function () { URL.revokeObjectURL(u); TV.toast(T("This picture can't be used."), true); };
            im.src = u;
        };
        inp.click();
    }
    /* o: { p: the profile, photo: false for a child, onPick(pic, null: its letter), onCancel } */
    TV.pickFace = function (o) {
        var root = TV.$("alert"), p = o.p, tiles = [], picks = [];
        root.innerHTML = "";
        var box = el("div", "who faces");
        box.appendChild(el("div", "who__title", esc(T("Profile Picture"))));
        var grid = el("div", "faces__grid"), acts = el("div", "who__acts");
        function tile(html, pic, into, cls) { var b = el("div", cls, html); into.appendChild(b); tiles.push(b); picks.push(pic); return b; }
        FACES.forEach(function (f) { tile(TV.profileBadge({ name: p.name, color: p.color, pic: "e:" + f }, 116), "e:" + f, grid, "faces__p"); });
        box.appendChild(grid);
        tile("<span>" + esc(T("Its Letter")) + "</span>", null, acts, "who__manage");
        if (o.photo !== false && canPhoto()) tile("<span>" + esc(T("Choose a Photo")) + "</span>", "photo", acts, "who__manage");
        box.appendChild(acts);
        root.appendChild(box);
        function close() { root.classList.remove("is-open"); TV.popNav(nav); }
        var nav = new TV.Nav({
            onSelect: function (i) {
                var pic = picks[i];
                // (the photo is asked in the press itself: a browser opens its window only then)
                if (pic === "photo") { takePhoto(function (x) { close(); o.onPick(x); }); return; }
                close(); o.onPick(pic);
            },
            onBack: function () { close(); if (o.onCancel) o.onCancel(); }
        });
        root.classList.add("is-open");
        TV.pushNav(nav);
        nav.setTiles(tiles, Math.max(0, picks.indexOf(p.pic || "")));
    };
    // what a row says of it
    TV.faceName = function (p) { var x = String(p.pic || ""); return /^e:/.test(x) ? x.slice(2) : /^i:/.test(x) ? T("Photo") : T("Its Letter"); };
    /* (2.0, #82) A title's menu, for a grown-up when a kids profile exists: chosen for the kids profiles, or hidden from them */
    TV.kidsItems = function (it, after) {
        if (!it || !it.kind || TV.profiles.isKid() || !TV.profiles.list().some(function (p) { return p.kid; })) return [];
        var v = TV.data.kidsPick(it), name = it.title || it.name || "";
        function set(n, msg) { TV.data.setKidsPick(it, n); TV.toast(msg); if (after) after(); }
        return [
            { label: v === 1 ? T("No Longer Chosen for Kids") : T("Choose for Kids Profiles"), icon: "check",
              run: function () { set(v === 1 ? 0 : 1, v === 1 ? T("“{name}” is no longer chosen for kids", { name: name }) : T("“{name}” is chosen for kids profiles", { name: name })); } },
            { label: v === -1 ? T("Show to Kids Profiles") : T("Hide from Kids Profiles"), icon: "eyeOff",
              run: function () { set(v === -1 ? 0 : -1, v === -1 ? T("“{name}” is shown to kids profiles again", { name: name }) : T("“{name}” is hidden from kids profiles", { name: name })); } }
        ];
    };

    /* As on Netflix: + Add a Profile after the profiles, and Manage Profiles under them (each one's name, color, kids
       setting, or deleted). A kids profile in use sees neither; a code on the Settings is asked first. */
    TV.whoIsWatching = function (o) {
        var root = TV.$("alert"), editing = !!o._edit, list = editing ? TV.profiles.list() : TV.profiles.visible(), at = 0, curId = TV.profiles.current().id;
        var grownUp = !TV.profiles.isKid() && !TV.profiles.isSimple(), canAdd = grownUp && TV.profiles.list().length < 6;
        root.innerHTML = "";
        var box = el("div", "who" + (editing ? " who--edit" : ""));
        box.appendChild(el("div", "who__title", esc(editing ? T("Manage Profiles") : T("Who's Watching?"))));
        var row = el("div", "who__row"), btns = [];
        list.forEach(function (p, i) {
            var b = el("div", "who__p" + (p.id === curId ? " is-current" : ""), TV.profileBadge(p, 170) + "<div class='who__name'>" + esc(p.name || T("Me")) + "</div>" +
                (p.kid ? "<div class='who__kid'>" + esc(T("Kids")) + "</div>" : p.simple ? "<div class='who__kid'>" + esc(T("Simple TV")) + "</div>" : "") + (p.pin && !editing ? "<div class='who__lock'>" + TV.icon("lock", 22) + "</div>" : "") +
                (editing && TV.profiles.hidden(p.id) ? "<div class='who__kid who__sup'>" + TV.icon("lock", 18) + " " + esc(T("Supporter")) + "</div>" : "") +
                (editing ? "<div class='who__pen'>" + TV.icon("pencil", 54) + "</div>" : ""));
            row.appendChild(b); btns.push(b);
            if (p.id === (o._focus || curId)) at = i;
        });
        if (canAdd && !editing) {
            var add = el("div", "who__p who__add", "<span class='who__plus'>" + TV.icon("plus", 76) + "</span><div class='who__name'>" + esc(T("Add a Profile")) + "</div>");
            row.appendChild(add); btns.push(add);
            if (o._focus === "add") at = btns.length - 1;
        }
        box.appendChild(row);
        var manage = grownUp ? el("div", "who__manage", esc(editing ? T("Done") : T("Manage Profiles"))) : null;
        /* (2.1.3) opened from your picture at the top of a phone's page: the profiles, + and a gear for the Settings
           (12/12: the picture opened the Settings straight away, and changing profile was two pages away) */
        var gear = o.settings && !editing ? el("div", "who__manage who__gear", TV.icon("gear", 30) + "<span>" + esc(T("Settings")) + "</span>") : null;
        // (2.3) a phone: its Remote for the TV of the account, beside the gear (js/remote.js)
        var rem = gear && TV.remote && TV.remote.can() ? el("div", "who__manage who__gear who__remote", TV.icon("remote", 30) + "<span>" + esc(T("Remote")) + "</span>") : null;
        // (2.3) the friends of the profile in use (js/friends.js), one press away
        var friendsB = o.canCancel && !editing && TV.friends && TV.friends.shown() ? el("div", "who__manage who__gear", TV.icon("friends", 30) + "<span>" + esc(TV.friends.whoLabel()) + "</span>") : null;
        var acts = manage || gear || friendsB ? el("div", "who__acts") : null;
        if (manage) { acts.appendChild(manage); btns.push(manage); if (o._focus === "manage") at = btns.length - 1; }
        if (friendsB) { acts.appendChild(friendsB); btns.push(friendsB); }
        if (rem) { acts.appendChild(rem); btns.push(rem); }
        if (gear) { acts.appendChild(gear); btns.push(gear); }
        if (acts) box.appendChild(acts);
        // (2.1.3) a phone: a close button where your picture was (a tap there opened it)
        if (o.canCancel && TV.PHONE) box.appendChild(el("div", "who__close", TV.icon("close", 34)));
        root.appendChild(box);
        var nRow = btns.length - (manage ? 1 : 0) - (gear ? 1 : 0) - (rem ? 1 : 0) - (friendsB ? 1 : 0);
        // is-focused too: a finger or the mouse finds the profiles (js/touch.js)
        function paint() { btns.forEach(function (b, i) { b.classList.toggle("is-on", i === at); b.classList.toggle("is-focused", i === at); }); }
        function close() { root.classList.remove("is-open"); TV.popNav(scr); }
        function again(focus, edit) { TV.whoIsWatching(Object.assign({}, o, { _edit: edit === undefined ? editing : edit, _focus: focus })); }
        // a code on the Settings: asked before profiles are added or changed (then open 10 minutes, as the Settings)
        function grown(fn, back) {
            // (3.4, #220) as the Settings do; but APL TV just opened and nobody chosen yet: always the code, a child may hold the remote
            var pin = TV.profiles.wasPicked() || TV.PHONE ? TV.settingsCode() : TV.pref("settingsPin");
            if (!pin || TV.settingsOpenUntil > Date.now()) { fn(); return; }
            close();
            TV.askPin({ title: T("Settings Are Locked"), message: T("Type the code to open them."), check: function (c) { return TV.pinHash(c) === pin; },
                onDone: function () { TV.settingsOpenUntil = Date.now() + 10 * 60000; fn(); }, onCancel: function () { again(back); } });
        }
        function addProfile() {
            close();
            // (2.0) a fourth profile and more: Supporter
            if (!TV.profiles.canAdd()) { TV.becomeSupporter(T("A fourth profile"), function () { again("add"); }); return; }
            var color = TV.profiles.COLORS[TV.profiles.list().length % TV.profiles.COLORS.length], pic = null;
            if (TV.REAL_TYPE) { pic = el("div", "who__new"); pic.innerHTML = TV.profileBadge({ name: "+", color: color }, 150); }
            TV.prompt({ title: T("New Profile"), top: pic, message: T("A profile of its own: its Continue Watching, My List, likes and favorites."),
                label: T("Profile Name"), placeholder: T("Name"), okLabel: T("Create Profile"),
                onInput: function (v) { if (pic) pic.innerHTML = TV.profileBadge({ name: v.trim() || "+", color: color }, 150); },
                onCancel: function () { again("add"); }, onDone: function (v) {
                v = String(v).trim().slice(0, 30);
                // back from Become a Supporter (an age with a lock): the ages again, the name typed is kept
                (function ages() {
                    TV.menu(T("Kids Profile"), TV.kidChoices(0, function (age) {
                        var np = TV.profiles.add({ name: v, kid: age || null });
                        TV.toast(T("Profile “{name}” added", { name: v }));
                        if (TV.paintProfile) TV.paintProfile();
                        again(np.id, false);
                    }, ages).concat(simpleItem(function () {
                        // (2.3) Simple TV: the profile made, then its channels chosen
                        var np = TV.profiles.add({ name: v });
                        TV.toast(T("Profile “{name}” added", { name: v }));
                        if (TV.paintProfile) TV.paintProfile();
                        TV.simple.menu(np.id, function () { again(np.id, false); });
                    })), { onCancel: function () { again("add"); } });
                })();
            } });
        }
        // (2.3) Simple TV (js/simpletv.js): only when there are channels to choose from
        function simpleItem(run) { return TV.simple && TV.simple.canEdit() ? [{ label: T("Simple TV"), sub: T("Only the channels you choose, full screen."), icon: "tv", run: run }] : []; }
        function editProfile(p) {
            close();
            function upd(f) { TV.profiles.update(p.id, f); if (TV.paintProfile) TV.paintProfile(); again(p.id, true); }
            var items = [
                { label: T("Rename"), icon: "pencil", run: function () {
                    TV.prompt({ title: T("Rename"), value: p.name || "", placeholder: T("Name"), onCancel: function () { again(p.id, true); },
                        onDone: function (v) { upd({ name: String(v).trim().slice(0, 30) }); } });
                } },
                { label: T("Color"), run: function () {
                    TV.menu(T("Color"), TV.profiles.COLORS.map(function (c, i) { return { label: [T("Blue"), T("Pink"), T("Green"), T("Orange"), T("Purple"), T("Light Blue")][i], check: p.color === c, run: function () { upd({ color: c }); } }; }),
                        { onCancel: function () { again(p.id, true); } });
                } },
                { label: T("Profile Picture"), icon: "person", run: function () { TV.pickFace({ p: p, onPick: function (x) { upd({ pic: x }); }, onCancel: function () { again(p.id, true); } }); } },
                { label: T("Kids Profile"), run: function () {
                    TV.menu(T("Kids Profile"), TV.kidChoices(p.kid || 0, function (age) { upd({ kid: age || null }); }, function () { again(p.id, true); }),
                        { onCancel: function () { again(p.id, true); } });
                } }
            ].concat(p.id === "main" ? [] : simpleItem(function () { TV.simple.menu(p.id, function () { if (TV.paintProfile) TV.paintProfile(); again(p.id, true); }); }));
            // (2.4, #119) the playlists this person sees (js/settings.js): Back comes here again
            if (TV.profileSrcsMenu && TV.data.sources().length > 1) items.push({ label: T("Playlists"), icon: "list", run: function () { TV.profileSrcsMenu(p.id, null, function () { again(p.id, true); }); } });
            if (p.id !== "main" && p.id !== curId) items.push({ label: T("Delete This Profile"), icon: "trash", danger: true, run: function () {
                TV.alert({ title: T("Delete “{name}”?", { name: p.name || T("Me") }), message: T("Its Continue Watching, My List, likes, favorites and reminders go with it."),
                    buttons: [{ label: T("Cancel"), run: function () { again(p.id, true); } },
                              { label: T("Delete"), danger: true, run: function () { if (TV.friends) TV.friends.forget(p.id); TV.profiles.remove(p.id); if (TV.paintProfile) TV.paintProfile(); again(curId, true); } }],
                    onCancel: function () { again(p.id, true); } });
            } });
            TV.menu(p.name || T("Me"), items, { onCancel: function () { again(p.id, true); } });
        }
        var scr = {
            // (2.0) at the start, Back does nothing here: no Back button at the top left (js/touch.js)
            noBack: function () { return !editing && !o.canCancel; },
            /* (2.3.2) a finger or the mouse: the focus straight to the button under it (js/touch.js). On a phone the
               buttons under the profiles take two lines (Manage Profiles, Friends, then Settings): arrow presses toward
               Settings found no way down, and a tap on it only made the buttons blink */
            pointAt: function (target) {
                for (var i = 0; i < btns.length; i++) if (btns[i] === target || (btns[i].contains && btns[i].contains(target))) { if (at !== i) { at = i; paint(); } return true; }
                return false;
            },
            key: function (code) {
                var K = TV.KEY;
                if (code === K.LEFT || code === K.RIGHT) {
                    if (at >= nRow) { var m = at + (code === K.LEFT ? -1 : 1); if (m < nRow || m >= btns.length) { TV.sound.edge(); return; } at = m; TV.sound.tick(); paint(); return; }
                    var n = at + (code === K.LEFT ? -1 : 1); if (n < 0 || n >= nRow) { TV.sound.edge(); return; } at = n; TV.sound.tick(); paint(); return;
                }
                if (code === K.DOWN && acts && at < nRow) { at = nRow; TV.sound.tick(); paint(); return; }
                if (code === K.UP && at >= nRow) { at = 0; list.forEach(function (p, i) { if (p.id === curId) at = i; }); TV.sound.tick(); paint(); return; }
                if (TV.isBack(code)) {
                    if (editing) { close(); again(curId, false); return; }
                    if (o.canCancel) { close(); if (o.onCancel) o.onCancel(); }
                }
            },
            ok: function () {
                if (gear && btns[at] === gear) { close(); if (o.onSettings) o.onSettings(); return; }
                if (rem && btns[at] === rem) { close(); TV.remote.open(); return; }
                if (friendsB && btns[at] === friendsB) { close(); if (TV.setup && TV.setup.friends) TV.setup.friends(); return; }
                if (manage && btns[at] === manage) { if (editing) { close(); again("manage", false); } else grown(function () { close(); again("manage", true); }, "manage"); return; }
                if (at >= list.length) { grown(addProfile, "add"); return; }
                var p = list[at];
                if (editing) { editProfile(p); return; }
                // a code on the profile, or, leaving a kids profile for a grown-up one, the code of the Settings
                // (2.3) as leaving a Simple TV profile for another kind of profile
                // (3.4, #219) a kids profile left without it, when a grown-up chose so (Settings > Privacy); never with Family Mode (codeFor)
                var need = p.pin || (((TV.profiles.isKid() && TV.pref("kidLeaveCode") !== false) || TV.profiles.isSimple()) && !p.kid && !p.simple && p.id !== curId ? TV.pref("settingsPin") : "") || (TV.family ? TV.family.codeFor(p) : "");      // (2.5) js/family.js
                if (!need) { close(); o.onPick(p); return; }
                close();
                TV.askPin({ title: p.name || T("Me"), message: T("Type this profile's code."), check: function (c) { return TV.pinHash(c) === need; },
                    onDone: function () { o.onPick(p); }, onCancel: function () { TV.whoIsWatching(o); } });
            }
        };
        root.classList.add("is-open");
        TV.pushNav(scr);
        paint();
    };

    /* ---------- (2.0) rate a title like Netflix: three thumbs in a row, the words of the one in focus above it ----------
       OK picks; the same one again takes the rating off. o.onPick(-1 | 1 | 2 | 0) */
    TV.rate = function (o) {
        var root = TV.$("alert");
        root.innerHTML = "";
        var CH = [[-1, "thumbDown", T("I Don't Like It")], [1, "thumbUp", T("I Like It")], [2, "thumbsUp", T("I Love It")]];
        var box = el("div", "rate");
        if (o.title) box.appendChild(el("div", "rate__title", esc(o.title)));
        var row = el("div", "rate__row"), btns = [], at = 1;
        CH.forEach(function (c, i) {
            var b = el("div", "rate__b" + (c[0] === o.value ? " is-chosen" : ""), "<div class='rate__tip'>" + esc(c[2]) + "</div><div class='rate__c'>" + TV.icon(c[1], 58) + "</div>");
            row.appendChild(b); btns.push(b);
            if (c[0] === o.value) at = i;
        });
        box.appendChild(row);
        // (2.4.7, #170) liked by itself: your own thumb takes its place
        if (o.auto) box.appendChild(el("div", "rate__hint", esc(T("Liked by itself, because you watched it. Choose your own rating to change it."))));
        if (o.value) box.appendChild(el("div", "rate__hint", esc(TV.PHONE ? T("Tap your rating again to take it off.") : T("OK on your rating again takes it off."))));
        root.appendChild(box);
        function paint() { scr.index = at; btns.forEach(function (b, i) { b.classList.toggle("is-on", i === at); }); }
        var scr = {
            key: function (code) {
                var K = TV.KEY;
                if (code === K.LEFT || code === K.RIGHT) {
                    var n = at + (code === K.LEFT ? -1 : 1);
                    if (n < 0 || n >= CH.length) { TV.sound.edge(); return; }
                    at = n; TV.sound.tick(); paint(); return;
                }
                if (TV.isBack(code)) close();
            },
            ok: function () { var v = CH[at][0]; close(); if (o.onPick) o.onPick(v === o.value ? 0 : v); },
            // a click or a finger on a thumb picks it (js/touch.js)
            tiles: btns, index: at, focus: function (i) { at = i; paint(); }
        };
        function close() { root.classList.remove("is-open"); TV.popNav(scr); }
        root.classList.add("is-open");
        TV.pushNav(scr);
        paint();
    };

    /* ---------- (2.0) a four-digit code: the remote's digits, or ▲ ▼ to change a digit and ◀ ▶ to move ----------
       o.check(code) -> false: wrong, typed again; then o.onDone(code). Back: o.onCancel. */
    TV.askPin = function (o) {
        var root = TV.$("alert");
        root.innerHTML = "";
        var box = el("div", "alert__box" + (o.cls ? " " + o.cls : ""));
        box.appendChild(el("h2", "alert__title", esc(o.title || "")));
        if (o.message) box.appendChild(el("p", "alert__msg", esc(o.message)));
        var row = el("div", "pin"), cells = [], digits = [null, null, null, null], at = 0;
        for (var i = 0; i < 4; i++) { var c = el("div", "pin__d"); row.appendChild(c); cells.push(c); }
        box.appendChild(row);
        var err = el("p", "pin__err");
        box.appendChild(err);
        // a phone, a tablet or a mouse: digits to press on the screen (a finger had no way to type the code)
        var pad = TV.DESKTOP || TV.TOUCH ? el("div", "pin__pad") : null, keys = [], padAt = -1;
        if (pad) ["1", "2", "3", "4", "5", "6", "7", "8", "9", "del", "0", "ok"].forEach(function (k) {
            var b = el("div", "pin__k" + (k === "ok" ? " pin__k--ok" : ""), k === "del" ? "⌫" : k === "ok" ? esc(T("OK")) : k);
            b._k = k; pad.appendChild(b); keys.push(b);
        });
        if (pad) box.appendChild(pad);
        if (!TV.TOUCH) box.appendChild(el("p", "pin__hint", esc(T("The remote's digits, or ▲ ▼ and ◀ ▶. OK when the four are there."))));
        root.appendChild(box);
        function paint() {
            cells.forEach(function (c, i) {
                c.textContent = digits[i] === null ? "" : (i === at ? String(digits[i]) : "•");
                c.classList.toggle("is-on", i === at);
            });
        }
        function full() { return digits.every(function (x) { return x !== null; }); }
        function finish() {
            var code = digits.join("");
            if (o.check && !o.check(code)) {
                digits = [null, null, null, null]; at = 0;
                err.textContent = o.wrong || T("Wrong code");
                TV.sound.edge(); paint();
                return;
            }
            close();
            if (o.onDone) o.onDone(code);
        }
        var scr = {
            key: function (code) {
                var K = TV.KEY, d = TV.digit(code);
                if (d >= 0) { digits[at] = d; err.textContent = ""; if (at < 3) { at++; TV.sound.tick(); paint(); } else if (full()) finish(); else paint(); return; }
                if (code === K.UP || code === K.DOWN) {
                    var cur = digits[at] === null ? -1 : digits[at];
                    digits[at] = code === K.UP ? (cur + 1) % 10 : (cur <= 0 ? 9 : cur - 1);
                    err.textContent = ""; TV.sound.tick(); paint(); return;
                }
                if (code === K.LEFT) { if (at > 0) { at--; TV.sound.tick(); paint(); } else TV.sound.edge(); return; }
                if (code === K.RIGHT) { if (at < 3 && digits[at] !== null) { at++; TV.sound.tick(); paint(); } else TV.sound.edge(); return; }
                if (TV.isBack(code)) { close(); if (o.onCancel) o.onCancel(); }
            },
            ok: function () {
                if (padAt >= 0) { var k = keys[padAt]._k; padAt = -1; press(k); return; }
                if (full()) finish(); else if (digits[at] !== null && at < 3) { at++; TV.sound.tick(); paint(); } else TV.sound.edge();
            },
            // a key of the pad pressed by a finger or the mouse (js/touch.js): chosen, then OK
            tiles: keys, index: -1, focus: function (i) { padAt = i; }
        };
        function press(k) {
            if (k === "ok") { if (full()) finish(); else TV.sound.edge(); return; }
            if (k === "del") {
                if (digits[at] === null && at > 0) at--;
                digits[at] = null; err.textContent = ""; TV.sound.tick(); paint(); return;
            }
            scr.key(48 + parseInt(k, 10));
        }
        function close() { root.classList.remove("is-open"); TV.popNav(scr); }
        root.classList.add("is-open");
        TV.pushNav(scr);
        paint();
        return close;
    };

    /* ---------- (2.1) real text fields on a phone ----------
       On an Android phone or tablet a field is a real <input>, typed where it is with the phone's own keyboard: its
       caret, its selection, paste, suggestions and a password manager, as in any phone app. The page asks Android for
       the keyboard while a field has the focus (APLAndroid.editing). Return, Back, or a tap anywhere else ends it
       (js/touch.js): nothing waits for a Done any more. (2.0.3: Back closed the keyboard of the hidden field, its
       typing never ended, and every tap after it did nothing.) A TV keeps the hidden field below.
       (2.1.2) An iPhone and an iPad too. They typed into a field of iOS's own, out of sight, and the page only showed
       the text in its row: an address was cut to "http…" while you typed it, nothing could be corrected in the middle,
       and a password could not be shown. Now the same real field as Android's, with iOS's own caret, magnifier, Paste
       menu and Passwords. */
    // (2.3) a browser too: its own field (paste, the browser's passwords, its spelling)
    TV.REAL_TYPE = !!TV.PHONE || TV.WEB;
    var editingOn = false, editOffT = null, iosBackT = null;
    /* (2.1.2) iOS lifts the page above its keyboard while a field types; the keyboard gone, the page is put back where
       it was, whole (the app's page never scrolls itself) */
    function iosBack() {
        clearTimeout(iosBackT);
        iosBackT = setTimeout(function () {
            if (TV.typingField()) return;
            var se = document.scrollingElement || document.documentElement;
            if (global.scrollY || (se && se.scrollTop) || document.body.scrollTop) { global.scrollTo(0, 0); if (se) se.scrollTop = 0; document.body.scrollTop = 0; }
        }, 120);
    }
    function androidEditing(on) {
        clearTimeout(editOffT);
        if (TV.IOS) { if (!on) iosBack(); else clearTimeout(iosBackT); return; }
        if (!TV.ANDROID) return;
        if (!on) {
            // a moment later: the focus going from one field to the next keeps the keyboard up
            editOffT = setTimeout(function () { if (TV.typingField() || !editingOn) return; editingOn = false; try { global.APLAndroid.editing(false); } catch (e) {} }, 90);
            return;
        }
        if (editingOn) return;
        editingOn = true;
        try { global.APLAndroid.editing(true); } catch (e) {}
    }
    TV.typingField = function () { var a = document.activeElement; return a && a.classList && a.classList.contains("tf__in") ? a : null; };
    TV.endTyping = function () { var a = TV.typingField(); if (a) a.blur(); };
    /* o: value, placeholder, kind ("text", "url", "secret", "email", "search", "number", "name"), icon, max, enter (the
       keyboard's Return: "done", "next", "search", "go"), onInput(v), onDone(v) on Return, onFocus, onBlur(v) */
    TV.textField = function (o) {
        var kind = o.kind || (o.secret ? "secret" : o.url ? "url" : "text");
        var wrap = el("div", "tf" + (o.cls ? " " + o.cls : "")), inp = document.createElement("input"), api;
        inp.className = "tf__in";
        // (2.1) "id": a user name, a MAC address: typed as an e-mail is, the only way an Android keyboard (SwiftKey, Gboard)
        // puts no capital at its start nor corrects it (autocapitalize "off" was not enough: "moi" became "Moi")
        inp.type = kind === "secret" ? "password" : kind === "url" ? "url" : kind === "email" || kind === "id" ? "email" : kind === "number" ? "tel" : "text";
        inp.setAttribute("autocapitalize", kind === "name" ? "words" : "off");
        inp.setAttribute("autocorrect", "off");
        inp.setAttribute("spellcheck", "false");
        inp.setAttribute("autocomplete", o.autocomplete || (kind === "secret" ? "current-password" : "off"));
        inp.setAttribute("enterkeyhint", o.enter || (kind === "search" ? "search" : "done"));
        if (kind === "search") inp.setAttribute("inputmode", "search");
        inp.value = o.value || "";
        inp.placeholder = o.placeholder || "";
        if (o.max) inp.maxLength = o.max;
        if (o.icon) wrap.appendChild(el("i", "tf__icon", TV.icon(o.icon, 34)));
        wrap.appendChild(inp);
        wrap.appendChild(el("i", "tf__x", TV.icon("close", 20)));
        var eye = null;
        if (kind === "secret") { eye = el("i", "tf__eye", TV.icon("eye", 30)); wrap.appendChild(eye); }
        function has() { wrap.classList.toggle("has-text", !!inp.value); }
        has();
        inp.addEventListener("focus", function () { wrap.classList.add("is-on"); androidEditing(true); if (o.onFocus) o.onFocus(api); });
        inp.addEventListener("blur", function () { wrap.classList.remove("is-on"); androidEditing(false); if (o.onBlur) o.onBlur(inp.value, api); });
        inp.addEventListener("input", function () { has(); if (o.onInput) o.onInput(inp.value, api); });
        inp.addEventListener("keydown", function (e) {
            var c = e.keyCode;
            // (Backspace is a Back for the remote's pages, never here: it erases)
            if (c === 13) { e.preventDefault(); e.stopPropagation(); if (o.onDone) o.onDone(inp.value, api); if (!o.keepOpen) inp.blur(); }
            else if (c === TV.KEY.RETURN || c === 27) { e.preventDefault(); e.stopPropagation(); inp.blur(); }
        });
        // a tap on the field's own parts (js/touch.js): the ✕ empties it, the eye shows the password, anywhere else types
        wrap._tap = function (t) {
            if (t.closest && t.closest(".tf__x")) { inp.value = ""; has(); if (o.onInput) o.onInput("", api); inp.focus(); return; }
            if (eye && t.closest && t.closest(".tf__eye")) {
                var shown = inp.type === "password";
                inp.type = shown ? "text" : "password";
                eye.innerHTML = TV.icon(shown ? "eyeOff" : "eye", 30);
                inp.focus();
                return;
            }
            inp.focus();
        };
        api = { el: wrap, input: inp, value: function () { return inp.value; }, set: function (v) { inp.value = v || ""; has(); },
                focus: function () { try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); } }, blur: function () { inp.blur(); } };
        return api;
    };
    /* (2.1) A phone: what TV.editText types (a renamed group, an address, the guide's search…) in a bar at the top of the
       screen, a real field under the status bar, the page's row showing what you type. Return or OK keeps it, Cancel
       puts the text back; a tap elsewhere keeps it too. The remote's keys wait meanwhile, as on a TV. */
    function typeSheet(o) {
        var box = TV.$("typesheet");
        if (!box) { box = el("div", "typesheet"); box.id = "typesheet"; document.body.appendChild(box); }
        box.innerHTML = "";
        var ended = false, before = o.value || "";
        var tf = TV.textField({ value: before, kind: o.secret ? "secret" : o.url ? "url" : (o.kind || "text"), placeholder: o.placeholder || "", cls: "tf--sheet",
            onInput: function (v) { if (o.onInput) o.onInput(v); },
            onDone: function () { end(true); },
            onBlur: function () { setTimeout(function () { if (!ended && !TV.typingField()) end(true); }, 0); } });
        var cancel = el("div", "typesheet__btn", esc(T("Cancel"))), ok = el("div", "typesheet__btn typesheet__btn--ok", esc(T("OK")));
        if (o.title) box.appendChild(el("div", "typesheet__title", esc(o.title)));
        var line = el("div", "typesheet__line");
        line.appendChild(tf.el); line.appendChild(cancel); line.appendChild(ok);
        box.appendChild(line);
        cancel._tap = function () { end(false); };
        ok._tap = function () { end(true); };
        var blocker = { key: function (code) { if (TV.isBack(code)) end(false); return true; } };
        function end(keep) {
            if (ended) return;
            ended = true;
            box.classList.remove("is-on");
            TV.popNav(blocker);
            var v = tf.value();
            tf.blur();
            if (keep) { if (o.onDone) o.onDone(v.trim()); }
            else { if (o.onInput) o.onInput(before); if (o.onCancel) o.onCancel(); }
        }
        TV.pushNav(blocker);
        box.classList.add("is-on");
        setTimeout(function () { tf.focus(); }, 30);
    }

    /* ---------- text input with the screen's keyboard ----------
       The hidden <input> takes the focus: the Samsung keyboard opens over the app.
       Done (or OK on it) keeps the text, Back / Cancel puts it back. */
    TV.editText = function (o) {
        if (TV.REAL_TYPE) { typeSheet(o); return; }
        var inp = TV.$("ime"), before = o.value || "";
        inp.type = o.secret ? "password" : (o.url ? "url" : "text");
        inp.value = before;
        /* Nothing else moves while typing, but Back always ends it (#17): a keyboard that opens in full screen
           (Fire TV's) can take the field's focus before its blur is listened to, and Back then reached nothing. */
        var blocker = { key: function (code) { if (TV.isBack(code) || code === TV.KEY.CANCEL) finish(code !== TV.KEY.CANCEL && code !== 27); return true; },
                        // (2.1) a touch anywhere (js/touch.js) ends it with the text: a keyboard closed by the phone's Back
                        // told nobody, and every tap after it did nothing (an iPhone, a TV with a touch screen)
                        endTyping: function () { finish(true); } };
        TV.pushNav(blocker);
        var finished = false;
        /* Android with a recent .apk: the keyboard types into a field of Android's own (MainActivity typeText), which
           sends the text here a letter at a time. A keyboard typing into the page waited for the page at every letter,
           and Fire TV's froze while the page was busy (#40). */
        var nat = TV.ANDROID && global.APLAndroid && typeof global.APLAndroid.typeText === "function";
        function finish(keep, fromAndroid) {
            if (finished) return;
            finished = true;
            if (nat) {
                global.__aplTyped = global.__aplTypeEnd = null;
                if (!fromAndroid) { try { global.APLAndroid.typeEnd(); } catch (e) {} }
            }
            inp.removeEventListener("keydown", onKey);
            inp.removeEventListener("input", onInput);
            inp.removeEventListener("blur", onBlur);
            try { inp.blur(); } catch (e) {}
            if (TV.ANDROID && !nat) { try { global.APLAndroid.editing(false); } catch (e) {} }
            TV.popNav(blocker);
            if (keep) { if (o.onDone) o.onDone(inp.value.trim()); }
            else { if (o.onInput) o.onInput(before); if (o.onCancel) o.onCancel(); }
        }
        function onKey(e) {
            var c = e.keyCode;
            // OK still held from the press that opened this keyboard: its repeats are not a "Done"
            if (c === 13 && e.repeat) { e.preventDefault(); return; }
            if (c === 13 || c === TV.KEY.DONE) { e.preventDefault(); e.stopPropagation(); if (TV.swallowEnter) TV.swallowEnter(); finish(true); }
            else if (c === TV.KEY.CANCEL || c === TV.KEY.RETURN || c === 27) { e.preventDefault(); e.stopPropagation(); if (TV.swallowEnter) TV.swallowEnter(); finish(c === TV.KEY.RETURN ? true : false); }
        }
        function onInput() { if (o.onInput) o.onInput(inp.value); }
        function onBlur() { setTimeout(function () { finish(true); }, 50); }
        if (nat) {
            global.__aplTyped = function (v) { if (finished) return; inp.value = String(v || ""); onInput(); };
            // OK on the keyboard's Done: its key up may still reach the page, which must not open a result
            global.__aplTypeEnd = function (keep, v) { if (finished) return; inp.value = String(v || ""); if (TV.swallowEnter) TV.swallowEnter(); finish(keep, true); };
            try { global.APLAndroid.typeText(before, o.secret ? "secret" : (o.url ? "url" : "text")); return; }
            catch (e) { nat = false; global.__aplTyped = global.__aplTypeEnd = null; }
        }
        inp.addEventListener("keydown", onKey);
        inp.addEventListener("input", onInput);
        setTimeout(function () { inp.addEventListener("blur", onBlur); }, 300);
        // Android: the keys go to the keyboard while typing, and the keyboard is asked to open
        if (TV.ANDROID) { try { global.APLAndroid.editing(true); } catch (e) {} }
        setTimeout(function () { try { inp.focus(); if (inp.setSelectionRange) inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {} }, 30);
    };

    /* A short text typed with the screen's keyboard, shown in a box while you type (a group's name...) */
    TV.prompt = function (o) {
        var root = TV.$("alert");
        root.innerHTML = "";
        var box = el("div", "alert__box");
        /* (2.1.3) a phone: what is being made, above its title (a new profile's picture, its initial as you type) */
        if (TV.REAL_TYPE && o.top) box.appendChild(o.top);
        box.appendChild(el("h2", "alert__title", esc(o.title || "")));
        /* (2.1) a phone: a real field in the box, the phone's keyboard up at once, Cancel and OK under it */
        if (TV.REAL_TYPE) {
            var closed = false, nav = null;
            // (2.1.3) what it is for, and the field's name over it (12/12: a new profile was one field "Name", nothing said it was one)
            if (o.message) box.appendChild(el("p", "alert__msg alert__msg--top", esc(o.message)));
            if (o.label) box.appendChild(el("div", "alert__label", esc(o.label)));
            var tf = TV.textField({ value: o.value || "", placeholder: o.placeholder || "", kind: o.url ? "url" : "text", cls: "tf--box",
                onInput: function (v) { if (o.onInput) o.onInput(String(v || "")); },
                onDone: function () { finish(true); } });
            box.appendChild(tf.el);
            var bs = el("div", "alert__buttons"), bc = el("div", "alert__btn", esc(T("Cancel"))), bo = el("div", "alert__btn" + (o.okLabel ? " alert__btn--primary" : ""), esc(o.okLabel || T("OK")));
            bs.appendChild(bc); bs.appendChild(bo); box.appendChild(bs);
            root.appendChild(box);
            root.classList.add("is-open", "has-field");
            var finish = function (keep) {
                if (closed) return;
                closed = true;
                var v = String(tf.value() || "").trim();
                tf.blur();
                root.classList.remove("is-open", "has-field");
                TV.popNav(nav);
                if (keep && v && o.onDone) o.onDone(v); else if (o.onCancel) o.onCancel();
            };
            nav = new TV.Nav({ onSelect: function (i) { finish(i === 1); }, onBack: function () { finish(false); } });
            TV.pushNav(nav);
            nav.setTiles([bc, bo], 1);
            setTimeout(function () { tf.focus(); }, 60);
            return;
        }
        var field = el("div", "alert__field");
        function show(v) { field.innerHTML = v ? esc(v) : "<span class='alert__ph'>" + esc(o.placeholder || "") + "</span>"; }
        show(o.value || "");
        box.appendChild(field);
        box.appendChild(el("p", "alert__msg", esc(T("Type it with the keyboard, then OK."))));
        root.appendChild(box);
        root.classList.add("is-open");
        TV.editText({ value: o.value || "", url: o.url, onInput: show,
            onDone: function (v) { root.classList.remove("is-open"); v = String(v || "").trim(); if (v && o.onDone) o.onDone(v); else if (o.onCancel) o.onCancel(); },
            onCancel: function () { root.classList.remove("is-open"); if (o.onCancel) o.onCancel(); } });
    };

    /* ---------- the network, next to the clock (asked on Reddit: some screens lose their connection) ----------
       Wi-Fi, a cable, or a red crossed Wi-Fi when the screen has no network; a message when it goes and when it
       comes back. Samsung: webapis.network; LG: the connection manager; Android and elsewhere: the browser's own. */
    var netState = null, netSub = null;
    function showNet(state) {
        var s = TV.$("status"), n = TV.$("net");
        if (!s) return;
        if (!n) { n = document.createElement("span"); n.id = "net"; s.insertBefore(n, s.firstChild); }
        if (state === netState) return;
        var before = netState;
        netState = state;
        n.className = "status__net" + (state === "off" ? " is-off" : "");
        n.innerHTML = TV.icon(state === "lan" ? "lan" : state === "off" ? "wifiOff" : "wifi", 28);
        TV.log("network: " + state);
        if (before && state === "off") TV.toast(T("No network connection"), true);
        else if (before === "off") TV.toast(T("Connected again"));
    }
    function readNet() {
        if (TV.WEBOS) return;                                  // LG tells it below
        var w = global.webapis && global.webapis.network;
        if (w && w.getActiveConnectionType) {
            try {
                var type = w.getActiveConnectionType(), gw = true;   // 0 none, 1 Wi-Fi, 2 cellular, 3 cable
                try { gw = w.isConnectedToGateway(); } catch (e) {}
                showNet(!type || !gw ? "off" : type === 3 ? "lan" : "wifi");
                return;
            } catch (e) {}
        }
        var c = global.navigator.connection;
        if (global.navigator.onLine === false || (c && c.type === "none")) showNet("off");
        else showNet(c && c.type === "ethernet" ? "lan" : "wifi");
    }
    if (TV.WEBOS && TV.luna) netSub = TV.luna("luna://com.palm.connectionmanager/getStatus", { subscribe: true }, function (m) {
        if (!m || m.returnValue === false || (!m.wired && !m.wifi)) { if (!netState) showNet("wifi"); return; }
        var wired = m.wired && m.wired.state === "connected", wifi = m.wifi && m.wifi.state === "connected";
        showNet(wired ? "lan" : wifi || m.isInternetConnectionAvailable === true ? "wifi" : "off");
    });
    global.addEventListener("online", readNet);
    global.addEventListener("offline", readNet);

    /* ---------- clock ---------- */
    /* Written only when the minute changes: written again every 10 s, the same time made the whole bar at the top
       be painted again (40 ms of an LG G5's graphics chip each time) */
    function tick() { var c = TV.$("clock"), t = TV.hhmm(new Date()); if (c && c.textContent !== t) c.textContent = t; readNet(); }
    tick(); setInterval(tick, 10000);
})(window);

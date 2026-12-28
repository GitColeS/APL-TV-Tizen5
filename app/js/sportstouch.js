/* ============================================================
   sportstouch.js (2.5): the finger and the mouse on Sports' calendar
   (js/sportscal.js, which gives its own parts in k). js/touch.js leaves
   them to this file (data-own-touch, data-own-wheel).
   - A tap or a click: a day, a match, a crest, a button; held on a match:
     its menu.
   - A swipe on the month: the next one (the next week, once folded), the
     finger leading.
   - The day pushed up on a phone: the month folds into its week, then
     the list goes on; pulled down from its top: unfolded.
   - A mouse: the line under it is lit, the wheel on the month turns it,
     the right button goes back.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV;
    TV.calHands = function (r, k) {
        var d = null, dead = 0, glide = 0, wheelAt = 0, press0, c = k.c, g = k.g, q = k.q, foldMax = k.foldMax, setFold = k.setFold;
        // the month beside (the week, once folded), made as the finger starts; both follow it
        function hold(d) {
            var n = d.dx < 0 ? 1 : -1, box = q("month");
            if (d.n === n) return;
            if (d.p) box.removeChild(d.p);
            d.n = n; d.p = null;
            d.t = c.fold > foldMax() / 2 ? k.plus(c.at, 7 * n) : k.beside(n);
            if (!k.inRange(d.t)) { d.t = 0; return; }
            d.p = k.pane(d.t); k.point(d.p, d.t); k.foldPane(d.p, k.placeOf(d.t).row, "0s");
            box.appendChild(d.p);
        }
        function slide(d, x, ms) { [[c.pane, x], [d.p, x + d.n * (g.mw + 40)]].forEach(function (a) { if (a[0]) { a[0].style.transition = "transform " + ms + k.EASE; a[0].style.transform = TV.tx(a[1], a[0]); } }); }
        // whether a finger going up (or down) folds (or unfolds) the month; else it moves the list
        function folds(up) { return !g.side && (up ? c.fold < foldMax() : c.fold > 0 && q("list").scrollTop <= 0); }
        function start(e) {
            var p = e.touches[0], row = e.target.closest(".scal__r[data-r]"), x = row && k.line(+row.getAttribute("data-r"));
            cancelAnimationFrame(glide); clearTimeout(press0);
            d = e.touches.length > 1 ? null : { x: p.clientX, y: p.clientY, dx: 0, z: g.mw / q("month").getBoundingClientRect().width, month: !!e.target.closest(".scal__month"), day: !!e.target.closest(".scal__day"), fold: c.fold, top: q("list").scrollTop, s: [] };
            if (d && x && x.k === "m") press0 = setTimeout(function () { if (d && !d.axis) { dead = Date.now() + 700; d = null; TV.sports.cal.menu(x.m); } }, 520);
        }
        function move(e) {
            if (!d) return;
            var p = e.touches[0], dx = TV.along(p.clientX - d.x) * d.z, dy = (d.y - p.clientY) * d.z, ax = Math.abs(dx), ay = Math.abs(dy);
            if (!d.axis && Math.max(ax, ay) > 6) { clearTimeout(press0); d.axis = ax > ay ? (d.month ? "x" : "no") : folds(dy > 0) || d.month && !g.side ? "y" : d.month ? "no" : "list"; }
            d.s.push([Date.now(), dx, dy]); if (d.s.length > 6) d.s.shift();
            if (d.axis === "x") { d.dx = dx; hold(d); slide(d, d.t ? dx : dx / 4, 0); }
            else if (d.axis === "y") { setFold(d.fold + dy); if (d.fold + dy > foldMax()) q("list").scrollTop = d.top + d.fold + dy - foldMax(); }
            if (e.cancelable && (d.axis ? d.axis !== "list" : d.day && ay >= ax && folds(dy > 0))) e.preventDefault();
        }
        function end() {
            var x = d, a, b, v = 0, go, ms = k.moving() ? 260 : 0;
            clearTimeout(press0); d = null;
            if (!x || !x.axis) return;
            dead = Date.now() + (x.axis === "list" ? 80 : 350);
            a = x.s[0]; b = x.s[x.s.length - 1];
            if (Date.now() - b[0] < 90 && b[0] > a[0]) v = (x.axis === "x" ? b[1] - a[1] : b[2] - a[2]) / (b[0] - a[0]);
            if (x.axis === "x") {
                go = x.t && (Math.abs(x.dx) > g.mw * 0.3 || v * x.dx > 0 && Math.abs(v) > 0.25 && Math.abs(x.dx) > 40);
                slide(x, go ? -x.n * (g.mw + 40) : 0, ms);
                setTimeout(function () { if (c.open) { if (go) k.goTo(x.t, 0); k.drawMonth(0); } }, ms + 20);
            } else if (x.axis === "y") {
                if (c.fold >= foldMax() && v > 0.05) fling(v); else setFold((Math.abs(v) > 0.3 ? v > 0 : c.fold > foldMax() / 2) ? foldMax() : 0, true);
            }
        }
        // the finger folded the month and went on: the list keeps its speed
        function fling(v) { var t = performance.now(), e = q("list"); (function f() { glide = requestAnimationFrame(function (n) { var dt = Math.min(40, n - t); t = n; e.scrollTop += v * dt; v *= Math.pow(0.9966, dt); if (v > 0.03) f(); }); })(); }
        function click(e) {
            var x = e.target, b = false, v;
            function is(k) { v = x.getAttribute("data-" + k); return v !== null; }
            for (; Date.now() > dead && x && x !== r; x = x.parentNode) {
                if (is("b")) b = true;
                else if (is("d")) { c.zone = "month"; if (k.goTo(+v, 0)) TV.sound.tick(); return; }
                else if (is("r")) { c.zone = "list"; c.line = +v; c.act = b; k.paint(); k.press(k.line(+v), b); return; }
                else if (is("n")) { k.toMatch(c.more[+v]); return; }
                else if (is("p")) { c.zone = "teams"; TV.sound.tick(); k.team(+v); k.paint(); return; }
                else if (is("a")) { k.topPress(x); return; }
            }
        }
        r.addEventListener("touchstart", start, { passive: true });
        r.addEventListener("touchmove", move, { passive: false });
        r.addEventListener("touchend", end); r.addEventListener("touchcancel", end);
        r.addEventListener("click", click);
        // a mouse: the line under it is lit, its wheel turns the months (the list scrolls by itself), its right button goes back
        r.addEventListener("pointermove", function (e) {
            var x = e.pointerType === "mouse" && !TV.PORTRAIT && e.target.closest(".scal__r[data-r]"), i = x ? +x.getAttribute("data-r") : -1, b = !!(x && e.target.closest(".scal__b"));
            if (x && (c.zone !== "list" || c.line !== i || c.act !== b)) { c.zone = "list"; c.line = i; c.act = b; k.paint(); }
        });
        r.addEventListener("wheel", function (e) {
            var v = e.deltaY || TV.along(e.deltaX);
            if (k.NAT && Math.abs(v) > 3 && e.target.closest(".scal__month") && Date.now() - wheelAt > 320) { wheelAt = Date.now(); k.turn(v > 0 ? 1 : -1); }
        }, { passive: true });
        r.addEventListener("pointerdown", function (e) { if (e.button === 2 || e.button === 3) { e.preventDefault(); TV.sound.back(); k.close(); } });
    };
})(window);

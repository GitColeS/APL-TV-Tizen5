/* ============================================================
   showhall.js (3.1, #197): the opening of Showtime (js/showtime.js).

   A dark cinema seen from a seat: the title on a red curtain, the lights
   that go out ring after ring, the curtain that opens, the trailers if you
   want some (js/beforemovie.js), five numbers with a lamp that goes by
   behind them, and the film: it is on that screen already, and you go
   towards it until it is the whole screen. 16 seconds without a trailer.

   The hall is modelled and lit in 3D (tools/looks/showtime.py) and kept as
   one picture per light (looks/showtime.json), so a light that goes down is
   a picture that fades. The sounds are made here. Any key goes on to the
   next step; Back goes to the film.

   Smooth on a TV: everything is in place and drawn while the screen is
   black, then only moved and faded by the graphics chip. The stage is a
   hole in the picture of the hall: the film, or Samsung's video under the
   page, is seen through it, and nothing has to be made bigger but the hall.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc;
    var LOOK = { id: "showtime", v: 1 }, KEPT = "hall";
    // the opening of the stage in the picture of the hall (1920 x 1080), and where you look
    var OX = 340, OY = 196, OW = 1240, OH = 540, FX = OX + OW / 2, FY = OY + OH / 2;
    var EVEN = "cubic-bezier(0.45,0,0.35,1)", REST = "cubic-bezier(0.25,1,0.5,1)";
    var OPENING = 3700, BEAT = 960, INTO = 2700;

    /* ---------- its pictures ---------- */
    // from the package, else from where the updates come (js/worlds.js); kept, apart from the theme's own
    function load() { return TV.worlds && TV.worlds.load ? TV.worlds.load(LOOK, KEPT) : Promise.reject(new Error("no loader")); }
    // brought before it is asked for (a title's page is open): only once a version
    function warm() { if (TV.load("hallV", 0) >= LOOK.v) return; load().then(function () { TV.save("hallV", LOOK.v); }, function () {}); }
    function pictures(p) {
        var urls = [], out = {}, left = 0;
        return new Promise(function (done, no) {
            Object.keys(p.art).forEach(function (k) {
                var u = TV.worlds.url(p.art[k], "image/webp"), im = new Image();
                urls.push(u); out[k] = u; left++;
                im.onload = function () { if (!--left) done({ at: out, cuts: p.cuts, seats: p.seats, drop: function () { urls.forEach(function (x) { URL.revokeObjectURL(x); }); } }); };
                im.onerror = function () { urls.forEach(function (x) { URL.revokeObjectURL(x); }); no(new Error("a picture of the hall does not open")); };
                im.src = u;
            });
        });
    }

    /* ---------- the curtain ----------
       Each half is cut in its hollows into 8 pieces. The one at the middle is pulled: its folds close first and push the
       next ones, then the whole goes into the wings. A heavy cloth: it starts slowly, and its foot comes after its top. */
    function soft(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }
    // where the pieces are, p from 0 (closed) to 1 (out of sight): [x, how wide (1: flat)] from the wing to the middle
    function gathered(cuts, p) {
        var n = cuts.length - 1, W = OW / 2, TIGHT = 0.24, PUSH = 3.4, head = Math.min(1, p / 0.94) * (n + PUSH - 1), x = -(W * TIGHT + 40) * soft((p - 0.36) / 0.64), out = [], k;
        for (k = 0; k < n; k++) { var s = 1 - (1 - TIGHT) * soft((head - (n - 1 - k)) / PUSH); out.push([x, s]); x += (cuts[k + 1] - cuts[k]) * W * s; }
        out.edge = x;
        return out;
    }
    function drape(cuts, ms) {
        var K = 44, W = OW / 2, n = cuts.length - 1, end = gathered(cuts, 1).edge, dt = ms / K / 1000, sway = 0, v = 0, last = [W, W], frames = [], f, k;
        for (k = 0; k < n; k++) frames.push([]);
        for (f = 0; f <= K; f++) {
            var t = f / K, want = W + (end - W) * (1 - Math.pow(1 - Math.pow(t, 1.9), 2.2)), a = 0, b = 1, m, i;
            for (i = 0; i < 22; i++) { m = (a + b) / 2; if (gathered(cuts, m).edge > want) a = m; else b = m; }
            var g = gathered(cuts, m);
            // the foot of the cloth: a pendulum pulled by its top
            if (f > 1) { var pull = (g.edge - 2 * last[1] + last[0]) / (dt * dt); v += (-3.6 * 3.6 * sway - 2 * 0.3 * 3.6 * v - pull) * dt; sway += v * dt; }
            last = [last[1], g.edge];
            for (k = 0; k < n; k++) {
                var lean = Math.atan(sway * (0.45 + 0.55 * (k + 1) / n) / OH) * 180 / Math.PI;
                frames[k].push({ transform: "translate3d(" + g[k][0].toFixed(2) + "px,0,0) skewX(" + lean.toFixed(3) + "deg) scaleX(" + g[k][1].toFixed(4) + ")" });
            }
        }
        return frames;
    }

    /* ---------- the sound ----------
       A low chord that opens slowly while the numbers go by, a soft blow with each of them, air drawn in before the film, and
       one deep note as you go in. a: { ctx(), out(), tone(at, hz, s, loud, kind, to), noise(at, s, filter, f0, f1, q, [[s, loud]]) } */
    function rise(a, len) {
        var c = a.ctx();
        if (!c) return null;
        try {
            var t = c.currentTime + 0.02, g = c.createGain(), f = c.createBiquadFilter(), all = [];
            f.type = "lowpass"; f.Q.value = 0.8;
            f.frequency.setValueAtTime(190, t); f.frequency.exponentialRampToValueAtTime(460, t + len * 0.5); f.frequency.exponentialRampToValueAtTime(2100, t + len);
            g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.13, t + len * 0.4); g.gain.linearRampToValueAtTime(0.32, t + len);
            // (a TV's own speakers say little under 100 Hz: the chord is above, its foundation for those with a bar or an amplifier)
            [[36.71, 0.34, "sine"], [73.42, 0.3, "sawtooth"], [73.86, 0.3, "sawtooth"], [110, 0.34, "sawtooth"], [146.4, 0.3, "sawtooth"], [147.2, 0.3, "sawtooth"], [220.4, 0.22, "sawtooth"], [293.2, 0.12, "sawtooth"]].forEach(function (n) {
                var o = c.createOscillator(), k = c.createGain(); o.type = n[2]; o.frequency.value = n[0]; k.gain.value = n[1]; o.connect(k); k.connect(f); o.start(t); all.push(o);
            });
            f.connect(g); g.connect(a.out());
            return { stop: function (s) { var x = c.currentTime, v = g.gain.value; try { g.gain.cancelScheduledValues(x); g.gain.setValueAtTime(v, x); g.gain.setTargetAtTime(0.0001, x, s / 3); all.forEach(function (o) { o.stop(x + s * 2); }); } catch (e) {} } };
        } catch (e) { return null; }
    }
    function blow(a, k) { a.tone(0, 96, 0.62, 0.34 + k * 0.05, "sine", 41); a.tone(0, 233, 0.30, 0.17 + k * 0.02, "triangle", 110); a.noise(0, 0.2, "lowpass", 1300, 220, 0.6, [[0.006, 0.2 + k * 0.015], [0.2, 0]]); }
    function breath(a, s) { a.noise(0, s, "bandpass", 260, 2600, 0.9, [[s * 0.7, 0.07], [s * 0.96, 0.24], [s, 0]]); }
    function into(a) {
        a.tone(0, 73.4, 2.6, 0.62, "sine", 36.7); a.tone(0, 220, 1.5, 0.26, "triangle", 110); a.noise(0, 1.5, "lowpass", 620, 90, 0.7, [[0.01, 0.3], [0.4, 0.12], [1.5, 0]]);
        [146.83, 220, 293.66, 440, 659.26].forEach(function (f, i) { a.tone(0.03 * i, f, 3.2 - i * 0.25, 0.11 - i * 0.013, i < 2 ? "triangle" : "sine"); });
    }

    /* ---------- the hall ----------
       c, from js/showtime.js: { s (its stage), o (the title), more (words under it), later, every, settled, anim, sound (above, and
       chime, cloth), trailers (js/beforemovie.js, or null), open() the player, ready() its first picture is there, play() it moves,
       film() to the film through black, done() all of this goes } */
    function run(c, P) {
        var s = c.s, root = s.root, at = P.at, W = s.W, H = s.H, a = c.sound, tall = H > W;
        // the hall over the whole screen; on a phone held upright the curtain has its width, black over and under it
        var base = tall ? W / 1330 : Math.max(W / 1920, H / 1080), px = W / 2, py = tall ? H * 0.44 : Math.max(H - (1080 - FY) * base, Math.min(FY * base, H * 0.45));
        var LAST = 1.045 * Math.max(W / (OW * base), H / (OH * base)), z = 1, now = "", step = 0, wave = null, live = [], drawn = false, dimmed = false;
        var sc = s.scene; sc.className = "st__scene hall" + (tall ? " hall--tall" : "");
        sc.innerHTML = "<div class='hall__world'><div class='hall__stage'><i class='hall__dark'></i><div class='hall__nums'></div><div class='hall__cloth'><div class='hall__half'></div><div class='hall__half hall__half--r'></div></div><i class='hall__lamps'></i>" +
            "<div class='hall__card'><div class='hall__over'>" + esc(T("Now Showing")) + "</div><div class='hall__name'>" + esc(c.o.title) + "</div>" + (c.more ? "<div class='hall__sub'>" + esc(c.more) + "</div>" : "") + "</div></div>" +
            ["base", "lit1", "lit2", "lit3", "lit4", "screen"].map(function (n) { return "<i class='hall__pic' data-n='" + n + "'></i>"; }).join("") + "<i class='hall__pic hall__seats' data-n='seats'></i>" + (tall ? "<i class='hall__edge'></i>" : "") + "</div>";
        function q(x) { return sc.querySelector(x); }
        var world = q(".hall__world"), pics = {}, nums = [], halves = sc.querySelectorAll(".hall__half"), pieces = [[], []], card = q(".hall__card"), lamps = q(".hall__lamps"), dark = q(".hall__dark"), cloth = q(".hall__cloth");
        [].forEach.call(sc.querySelectorAll(".hall__pic"), function (x) { var n = x.getAttribute("data-n"); pics[n] = x; x.style.backgroundImage = "url(" + at[n] + ")"; });
        pics.seats.style.top = P.seats + "px"; pics.seats.style.height = 1080 - P.seats + "px"; pics.seats.style.webkitTransformOrigin = pics.seats.style.transformOrigin = "960px " + (1080 - P.seats) + "px";
        lamps.style.backgroundImage = "url(" + at.lamps + ")";
        card.style.webkitMaskImage = card.style.maskImage = "url(" + at.folds + ")";
        [].forEach.call(halves, function (h, j) {
            for (var k = 0; k < P.cuts.length - 1; k++) {
                // (each one goes on a little under the next: no light between two pieces that lean)
                var x = P.cuts[k] * OW / 2, i = el("i", "hall__piece"); i.style.width = ((P.cuts[k + 1] - P.cuts[k]) * OW / 2 + 9).toFixed(2) + "px"; i.style.backgroundImage = "url(" + at.curtain + ")"; i.style.backgroundPosition = -x.toFixed(2) + "px 0";
                i.style.transform = "translate3d(" + x.toFixed(2) + "px,0,0)"; h.appendChild(i); pieces[j].push(i);
            }
        });
        for (var n = 5; n > 0; n--) ["", "b"].forEach(function (b) { var i = el("i", "hall__num"); i.style.backgroundImage = "url(" + at["n" + n + b] + ")"; q(".hall__nums").appendChild(i); nums.push(i); });
        // a long name: smaller, never cut
        var name = q(".hall__name"), big = parseFloat(getComputedStyle(name).fontSize) || 76;
        while (name.scrollHeight > name.clientHeight + 3 && big > 38) { big -= 5; name.style.fontSize = big + "px"; }
        // its logo rather than its name, when it comes in time
        if (c.o.logo) { var im = new Image(); im.className = "hall__logo"; im.onload = function () { var nm = q(".hall__name"); if (nm && im.naturalWidth > 40) nm.parentNode.replaceChild(im, nm); }; im.src = c.o.logo; }

        function pose(k) { var u = LAST > 1 ? (k - 1) / (LAST - 1) : 0, X = px + (W / 2 - px) * u, Y = py + (H / 2 - py) * u; return "translate3d(" + (X - FX * base * k).toFixed(2) + "px," + (Y - FY * base * k).toFixed(2) + "px,0) scale(" + (base * k).toFixed(5) + ")"; }
        // the row in front of you is nearer than the rest: it goes by faster
        function near(k) { return "translate3d(0," + ((k - 1) * 150).toFixed(1) + "px,0) scale(" + (1 + (k - 1) * 0.5).toFixed(4) + ")"; }
        function go(k, ms, ease) { move(world, [{ transform: pose(z) }, { transform: pose(k) }], ms, 0, ease); move(pics.seats, [{ transform: near(z) }, { transform: near(k) }], ms, 0, ease); z = k; }
        function move(e, frames, ms, delay, ease) { var x = c.anim(e, frames, ms, delay, ease); if (x) live.push(x); return x; }
        // from the light it has now (a key may have come in the middle of a fade)
        function light(e, to, ms, delay) { var o = +getComputedStyle(e).opacity; move(e, [{ opacity: isNaN(o) ? 0 : o }, { opacity: to }], ms, delay, "ease-in-out"); }
        function set(e, o) { e.style.opacity = o; }
        // what follows belongs to this step: a key that goes on to the next one leaves it out
        function to(name) { now = name; step++; }
        function after(ms, fn) { var k = step; c.later(ms, function () { if (k === step) fn(); }); }

        // (a light that goes down is a picture of the hall fading over the one without that light: tools/looks/showtime_pack.py)
        set(pics.lit4, 1); [pics.lit3, pics.lit2, pics.lit1, pics.screen].forEach(function (x) { set(x, 0.02); });
        nums.forEach(function (x) { set(x, 0.02); });                       // (seen by the chip under the black: they are ready when their turn comes)
        world.style.transform = pose(1); pics.seats.style.transform = near(1);
        set(card, 0);

        function title() {
            to("title");
            nums.concat([pics.lit3, pics.lit2, pics.lit1, pics.screen]).forEach(function (x) { set(x, 0); });
            move(s.house, [{ opacity: 0.985 }, { opacity: 0 }], 1500, 0, "ease-in-out");
            go(1.045, 9000, "cubic-bezier(0.3,0,0.4,1)");
            move(card, [{ opacity: 0 }, { opacity: 1 }], 1100, 850, "ease-in-out");
            a.chime(1.0);
            after(4100, part);
        }
        function part() {
            to("part");
            light(s.house, 0, 300);
            light(card, 0, 620);
            // the lights: the back of the hall first, then towards the stage
            // (each picture is there only from the moment the one over it starts to fade)
            set(pics.lit3, 1); light(pics.lit4, 0, 1300, 100);
            after(440, function () { set(pics.lit2, 1); light(pics.lit3, 0, 1300, 40); });
            after(860, function () { light(pics.lit2, 0, 1500, 40); dimmed = true; });
            if (c.trailers) c.trailers.get();
            after(620, function () { draw(OPENING / 1000 - 0.3); after(OPENING - 150, parted); });
        }
        // heard: how long the cloth is, in seconds
        function draw(heard) {
            var d = drape(P.cuts, OPENING);
            drawn = true;
            pieces.forEach(function (h) { h.forEach(function (x, i) { move(x, d[i], OPENING, 0, "linear"); }); });
            a.cloth(0, heard);
            set(pics.lit1, 1); light(pics.lit1, 0, 2500, 900);
            light(lamps, 0, 1500, 1900);
        }
        function parted() {
            to("parted");
            cloth.style.display = lamps.style.display = card.style.display = "none";
            [pics.lit1, pics.lit2, pics.lit3, pics.lit4].forEach(function (x) { x.style.display = "none"; });
            if (!c.trailers) { count(); return; }
            to("trailers");
            var k = step;
            c.trailers.show(function () { if (k === step) count(); });
        }
        function count() {
            to("count");
            c.open();
            if (!s.scene) return;                                           // nothing to play: its message is on the page
            wave = rise(a, 5 * BEAT / 1000 + 0.4);
            go(1.045 + (LAST - 1.045) * 0.16, 5 * BEAT + 200, "cubic-bezier(0.4,0,0.7,1)");
            for (var i = 0; i < 5; i++) (function (i) {
                after(i * BEAT, function () {
                    var x = nums[2 * i], y = nums[2 * i + 1];
                    move(x, [{ opacity: 0 }, { opacity: 1 }], i ? 150 : 320, 0, "ease-out");
                    move(y, [{ opacity: 0 }, { opacity: 1 }], BEAT * 0.72, 170, "linear");
                    if (i) after(BEAT * 0.4, function () { nums[2 * i - 1].style.visibility = nums[2 * i - 2].style.visibility = "hidden"; });
                    // the screen lights the hall, a little more with each number
                    move(pics.screen, [{ opacity: 0.28 + i * 0.05 }, { opacity: 0.80 + i * 0.05, offset: 0.16 }, { opacity: 0.36 + i * 0.05 }], BEAT, 0, "linear");
                    blow(a, i);
                });
            })(i);
            after(5 * BEAT - 1250, function () { breath(a, 1.25); });
            after(5 * BEAT, reveal);
        }
        // the film on the screen of the hall, and you go to it
        function reveal() {
            to("reveal");
            nums.forEach(function (x) { if (x.style.visibility !== "hidden" && +getComputedStyle(x).opacity > 0) light(x, 0, 260); });
            light(pics.screen, 0.12, 320);
            var t0 = Date.now(), wait = el("div", "hall__wait", TV.spinner(70)), going = false, k = step;
            function look() {
                if (going || k !== step) return;
                if (!c.ready()) { if (Date.now() - t0 > 900 && !wait.parentNode) q(".hall__stage").appendChild(wait); return; }
                going = true;
                if (wait.parentNode) wait.parentNode.removeChild(wait);
                if (wave) { wave.stop(0.5); wave = null; }
                into(a);
                c.play();
                move(dark, [{ opacity: 1 }, { opacity: 0 }], 700, 0, "ease-in-out");
                light(pics.screen, 0.55, 700);
                after(260, function () { go(LAST, INTO, "cubic-bezier(0.55,0,0.2,1)"); light(pics.screen, 0.2, 1300, 1200); after(INTO + 60, end); });
            }
            after(280, look); c.every(60, look);
        }
        function end() { to("end"); c.done(); }

        return {
            begin: function () { c.settled(title); },
            // OK or any key: the next step, at once but not cut: what was moving ends quickly
            skip: function (code) {
                if (now === "trailers") { c.trailers.key(code); return; }
                if (now === "title") part();
                else if (now === "part") {
                    to("hurry");
                    if (!dimmed) { set(pics.lit2, 1); light(pics.lit3, 0, 420); light(pics.lit2, 0, 420, 90); }
                    if (!drawn) draw(0.6);
                    // the same movements, seven times faster (a curtain worked out for half a second would fly)
                    live.forEach(function (x) { try { x.playbackRate = 7; } catch (e) {} });
                    after(560, parted);
                }
                else if (now === "count") reveal();
                else if (now === "reveal" && +getComputedStyle(dark).opacity < 0.05) end();
            },
            tap: function (e) { return now === "trailers" && c.trailers.tap(e); },
            step: function () { return now; },
            // to the film by the black (Back, the screen turned): nothing of this goes on
            quit: function () { to("quit"); if (wave) { wave.stop(0.4); wave = null; } if (c.trailers) c.trailers.stop(); }
        };
    }

    TV.showhall = { load: load, pictures: pictures, run: run, warm: warm, _: { drape: drape, gathered: gathered, rise: rise, blow: blow, breath: breath, into: into, BEAT: BEAT } };
})(window);

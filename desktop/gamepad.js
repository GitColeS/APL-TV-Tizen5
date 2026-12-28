/* APL TV on a computer: every gamepad works like the TV's remote, with nothing to set up.
   - Xbox (360, One, Series), PlayStation (DualShock 4, DualSense), Switch Pro, 8BitDo…: Chromium knows them and gives
     the "standard" layout. In Steam's Game Mode, the Steam Deck's controls and the Steam Controller come as Steam's
     own gamepad, standard too.
   - Any other gamepad (generic USB or Bluetooth pads): its D-pad read from its hat (axes 6/7, or the single POV axis),
     its first buttons as OK and Back.
   Standard layout: D-pad or left stick = arrows · A (Cross) = OK, held = OK held · B (Circle) = Back ·
   X (Square) = Play/Pause · Y (Triangle) = Info · LB/RB (L1/R1) = previous/next tab (in the player: channel down/up) ·
   L3/R3 (stick press) = the keyboard (the Steam Deck's L4/L5/R4/R5 can be given this in Steam) · LT/RT (L2/R2) = back/forward ·
   Menu/Options = Guide · View/Share = channel list (the Home button stays with Steam or the system).
   Each press becomes the key event the TV's remote gives (keydown, keyup; held: repeated keydowns). A keyboard key
   that comes with the same press (Steam's desktop layout turns the Deck's D-pad into arrow keys) is not doubled. */
(function (global) {
    "use strict";
    // LB/RB: 1201/1202 (previous/next tab, or channel down/up in the player: js/app.js), L3/R3: 1203 (the keyboard)
    var STANDARD = { 12: 38, 13: 40, 14: 37, 15: 39, 0: 13, 1: 10009, 2: 10252, 3: 457, 4: 1201, 5: 1202, 6: 412, 7: 417, 9: 458, 8: 10073, 10: 1203, 11: 1203 };
    var GENERIC = { 0: 13, 1: 10009, 2: 10252, 3: 457, 4: 1201, 5: 1202, 9: 458, 8: 10073, 10: 1203, 11: 1203 };
    var held = {}, lastPad = {}, REPEAT_FIRST = 420, REPEAT = 110, DEAD = 0.55, seen = {};
    function fire(type, code, rep) {
        var e;
        try { e = new KeyboardEvent(type, { bubbles: true, cancelable: true, repeat: !!rep }); } catch (x) { return; }
        Object.defineProperty(e, "keyCode", { get: function () { return code; } });
        Object.defineProperty(e, "which", { get: function () { return code; } });
        e._aplPad = true;
        (document.activeElement || document.body || document).dispatchEvent(e);
    }
    // the same key from the keyboard within 120 ms of the gamepad's: the keyboard's is dropped
    var SAME = { 38: 38, 40: 40, 37: 37, 39: 39, 13: 13, 27: 10009, 8: 10009 };
    document.addEventListener("keydown", function (e) {
        if (e._aplPad) return;
        // F2: the keyboard key (give it to the Steam Deck's L4, L5, R4 or R5 in Steam's controller settings)
        if (e.keyCode === 113) { e.preventDefault(); e.stopImmediatePropagation(); fire("keydown", 1203); fire("keyup", 1203); return; }
        var c = SAME[e.keyCode];
        if (c && Date.now() - (lastPad[c] || 0) < 120) { e.stopImmediatePropagation(); e.preventDefault(); }
    }, true);
    function press(code, on, now) {
        var h = held[code];
        if (on && !h) { held[code] = { at: now, next: now + REPEAT_FIRST }; lastPad[code] = now; fire("keydown", code, false); }
        else if (on && h && now >= h.next) { h.next = now + REPEAT; lastPad[code] = now; fire("keydown", code, true); }
        else if (!on && h) { delete held[code]; fire("keyup", code, false); }
    }
    /* A generic pad's hat: two axes (6/7, sometimes 4/5 or 9/10), or one POV axis giving 8 directions as -1 … +1 */
    function hat(p, want) {
        var a = p.axes;
        if (a.length >= 10 && Math.abs(a[9]) <= 1.01 && a[9] !== 0 && Math.abs(a[9] - 1.2857) > 0.01) {
            var d = Math.round((a[9] + 1) * 3.5);                    // 0 up, 1 up-right, 2 right … 7 up-left
            if (d === 7 || d === 0 || d === 1) want[38] = true;
            if (d >= 1 && d <= 3) want[39] = true;
            if (d >= 3 && d <= 5) want[40] = true;
            if (d >= 5 && d <= 7) want[37] = true;
        }
        [[6, 7], [4, 5]].forEach(function (xy) {
            if (a.length <= xy[1]) return;
            var x = a[xy[0]], y = a[xy[1]];
            if (Math.abs(x) === 1 || Math.abs(y) === 1) {           // a hat gives exactly -1, 0 or 1
                if (x < -0.5) want[37] = true; else if (x > 0.5) want[39] = true;
                if (y < -0.5) want[38] = true; else if (y > 0.5) want[40] = true;
            }
        });
    }
    function loop() {
        var pads = navigator.getGamepads ? navigator.getGamepads() : [], now = Date.now(), want = {};
        for (var i = 0; i < pads.length; i++) {
            var p = pads[i];
            if (!p || !p.connected) continue;
            if (!seen[p.id]) { seen[p.id] = 1; try { if (global.TV && TV.log) TV.log("gamepad: " + p.id + " (" + (p.mapping || "own layout") + ")"); } catch (x) {} }
            var map = p.mapping === "standard" ? STANDARD : GENERIC;
            for (var b in map) if (p.buttons[b] && p.buttons[b].pressed) want[map[b]] = true;
            var x = p.axes[0] || 0, y = p.axes[1] || 0;
            if (x < -DEAD) want[37] = true; else if (x > DEAD) want[39] = true;
            if (y < -DEAD) want[38] = true; else if (y > DEAD) want[40] = true;
            if (p.mapping !== "standard") hat(p, want);
        }
        var all = {};
        Object.keys(held).forEach(function (c) { all[c] = 1; });
        Object.keys(want).forEach(function (c) { all[c] = 1; });
        Object.keys(all).forEach(function (c) { press(+c, !!want[c], now); });
        global.requestAnimationFrame(loop);
    }
    global.requestAnimationFrame(loop);
})(window);

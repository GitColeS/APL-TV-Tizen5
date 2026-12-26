/* APL TV on a computer (Linux, Steam Deck, Windows, macOS): the keyboard as a computer's own, on top of the remote's
   keys the app already knows (the arrows, Enter = OK, Escape or Backspace = Back):
   - in the player: Space or K = play/pause, J / L = 10 s back / forward, F = full screen, Page Up / Page Down = the
     channel up / down;
   - the media keys (play/pause, next, previous, stop), everywhere;
   - Space = OK outside the player and Search;
   - Ctrl+F or / = Search; a letter typed anywhere else opens Search with that letter typed (accents as typed);
   - on Search, the letters go straight into the search (é is not a digit, as its key code says on AZERTY), and
     Backspace erases one (Ctrl+Backspace a word) instead of going back.
   - Ctrl or Alt pressed alone (a Steam Deck's L and R in Steam's desktop layout): the tab before / after (in the
     player: the channel down / up), as the gamepad's LB / RB; Page Down / Page Up (its R4 / R5) outside the player:
     the list glides by a screen; Tab (its View button): between the tabs and the page.
   Each becomes the remote's key, the same event the gamepad sends (desktop/gamepad.js). */
(function (global) {
    "use strict";
    var MEDIA = { MediaPlayPause: 10252, MediaStop: 413, MediaTrackNext: 10233, MediaTrackPrevious: 10232 };
    function fire(code) {
        ["keydown", "keyup"].forEach(function (type) {
            var e;
            try { e = new KeyboardEvent(type, { bubbles: true, cancelable: true }); } catch (x) { return; }
            Object.defineProperty(e, "keyCode", { get: function () { return code; } });
            Object.defineProperty(e, "which", { get: function () { return code; } });
            e._aplKey = true;
            (document.activeElement || document.body || document).dispatchEvent(e);
        });
    }
    function plain(e) { return !e.ctrlKey && !e.altKey && !e.metaKey; }
    // Ctrl or Alt pressed and let go with no other key between: a Steam Deck's L or R (app.js: 1201 / 1202)
    var solo = null;
    document.addEventListener("keyup", function (e) {
        var s = solo;
        if (!s || e.key !== s.key) return;
        solo = null;
        var TV = global.TV;
        if (Date.now() - s.at > 900 || !TV || (TV.keyboardOpen && TV.keyboardOpen())) return;
        var ae = document.activeElement;
        if (ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA")) return;
        e.preventDefault();
        fire(s.key === "Control" ? 1201 : 1202);
    }, true);
    document.addEventListener("keydown", function (e) {
        var TV = global.TV;
        if (e._aplPad || e._aplKey || !e.isTrusted || !TV || !TV.shell || !TV.KEY) return;
        if (e.key === "Control" || e.key === "Alt") { if (!e.repeat) solo = { key: e.key, at: Date.now() }; if (e.key === "Alt") e.preventDefault(); return; }
        solo = null;
        if (TV.keyboardOpen && TV.keyboardOpen()) return;                       // a text being typed has the keys
        var ae = document.activeElement;
        if (ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA")) return;
        var k = e.key || "", player = !!(TV.osd && TV.osd.isOpen()), onScreen = TV.topNav && TV.topNav() === TV.shell.screen;
        var tab = TV.shell.current(), code = 0;
        if (MEDIA[k]) {
            // (2.3) the browser may also give the key to the media session (app/js/mediasession.js): done once
            if (Date.now() - (TV.mediaAt || 0) < 500) { e.preventDefault(); e.stopImmediatePropagation(); return; }
            TV.mediaKeyAt = Date.now();
            code = MEDIA[k];
        }
        else if (player && plain(e)) {
            if (k === " " || k === "k" || k === "K") code = TV.KEY.PLAYPAUSE;
            else if (k === "j" || k === "J") code = TV.KEY.LEFT;
            else if (k === "l" || k === "L") code = TV.KEY.RIGHT;
            else if (k === "PageUp") code = TV.KEY.CH_UP;
            else if (k === "PageDown") code = TV.KEY.CH_DOWN;
            else if (k === "f" || k === "F") { e.preventDefault(); e.stopImmediatePropagation(); try { (global.APLDesktop || global.APLWeb).fullscreen(); } catch (x) {} return; }   // (2.3) also a browser's (js/web.js)
        } else if ((e.ctrlKey && (k === "f" || k === "F")) || (k === "/" && plain(e))) code = 1203;        // app.js: Search
        else if ((k === "PageDown" || k === "PageUp") && plain(e) && TV.scrollPage) {
            e.preventDefault(); e.stopImmediatePropagation();
            TV.scrollPage(k === "PageDown" ? 1 : -1);
            return;
        } else if (k === "Tab" && !e.ctrlKey && !e.altKey) {
            e.preventDefault(); e.stopImmediatePropagation();
            if (onScreen) { if (TV.shell.focusOn() === "tabs") TV.shell.toView(); else TV.shell.toTabs(); }
            return;
        }
        else if (onScreen && tab === "search" && TV.shell.focusOn() === "view" && k === "Backspace" && !e.altKey && !e.metaKey && TV.search.query && TV.search.query()) {
            // Search with a text: Backspace erases (Ctrl+Backspace: a word), as in any search field; empty, it is Back again
            e.preventDefault(); e.stopImmediatePropagation();
            if (e.ctrlKey) { var q = TV.search.query().replace(/\S*\s*$/, ""); TV.search.type("clear"); if (q) TV.search.type(q); }
            else TV.search.type("del");
            return;
        } else if (onScreen && tab === "search" && (e.ctrlKey || e.metaKey) && !e.altKey && /^v$/i.test(k) && global.APLDesktop && global.APLDesktop.paste) {
            // (3.4) Search: what the computer has copied, letter by letter ("clear" pasted is a word, not the Clear key)
            e.preventDefault(); e.stopImmediatePropagation();
            var pt = ""; try { pt = String(global.APLDesktop.paste() || "").replace(/\s+/g, " ").trim().slice(0, 60).toLowerCase(); } catch (x) {}
            for (var pi = 0; pi < pt.length; pi++) TV.search.type(pt.charAt(pi) === " " ? "space" : pt.charAt(pi));
            return;
        } else if (onScreen && tab === "search" && plain(e) && k.length === 1) {
            // Search open: what is typed goes in as typed (its page knows A-Z by key code only)
            e.preventDefault(); e.stopImmediatePropagation();
            TV.search.type(k === " " ? "space" : k.toLowerCase());
            return;
        } else if (onScreen && plain(e) && k.length === 1 && /[^\s0-9]/.test(k) && TV.search && TV.search.type) {
            // a letter anywhere else: a new Search, with it typed (the digits stay the channels' numbers); the last
            // search's text goes (it was kept: "metropolis" then "s" searched "metropoliss")
            e.preventDefault(); e.stopImmediatePropagation();
            TV.shell.go("search");
            if (TV.shell.toView) TV.shell.toView();
            if (TV.search.query && TV.search.query()) TV.search.type("clear");
            TV.search.type(k.toLowerCase());
            return;
        } else if (k === " " && plain(e) && tab !== "search") code = TV.KEY.ENTER;
        if (code) { e.preventDefault(); e.stopImmediatePropagation(); fire(code); }
    }, true);
})(window);

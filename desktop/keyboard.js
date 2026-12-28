/* APL TV on a computer: a keyboard on the screen for every text to type (a playlist's address, a password, a search).
   It opens by itself when a text is asked, and works with the gamepad, the touch screen, the mouse and the arrows;
   a real keyboard (or Steam's: the "Steam keyboard" key, or R3 / F2 at any time) types into it too.
   AZERTY when APL TV is in French, QWERTY otherwise; a key for symbols (: / . @ for addresses). */
(function (global) {
    "use strict";
    var LET = {
        azerty: ["azertyuiop", "qsdfghjklm", "wxcvbn"],
        qwerty: ["qwertyuiop", "asdfghjkl", "zxcvbnm"]
    };
    var SYM = ["!?@#&%=+*", ":/._-~$€£", "()[];,'\"\\"];
    function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
    var st = document.createElement("style");
    st.textContent =
        ".dk{position:fixed;left:0;right:0;bottom:0;z-index:9000;display:none;padding:26px 0 34px;background:rgba(14,15,20,.96);border-top:1px solid rgba(255,255,255,.12);box-shadow:0 -20px 60px rgba(0,0,0,.6)}" +
        ".dk.is-open{display:block}.dk__field{margin:0 auto 22px;width:1500px;height:76px;border-radius:20px;background:rgba(255,255,255,.08);display:flex;align-items:center;padding:0 30px;font-size:34px;color:#fff;overflow:hidden;white-space:nowrap}" +
        ".dk__field i{display:inline-block;width:3px;height:42px;background:#0a84ff;margin-left:2px;animation:dkb 1s steps(2) infinite}@keyframes dkb{50%{opacity:0}}" +
        ".dk__title{width:1500px;margin:0 auto 10px;font-size:24px;color:rgba(255,255,255,.6)}" +
        ".dk__row{display:flex;justify-content:center;margin-bottom:12px}" +
        ".dk__k{min-width:104px;height:78px;margin:0 6px;border-radius:18px;background:rgba(255,255,255,.1);color:#fff;font-size:32px;font-weight:600;display:flex;align-items:center;justify-content:center;padding:0 18px;transition:transform .12s,background .12s}" +
        ".dk__k.is-wide{min-width:200px;font-size:24px}.dk__k.is-space{min-width:520px}.dk.has-steam .dk__k.is-space{min-width:300px}.dk__k.is-ok{background:#0a84ff;min-width:200px;font-size:26px}" +
        ".dk__k.is-on{background:rgba(255,255,255,.28)}.dk__k.is-focused{background:#fff;color:#000;transform:scale(1.08)}.dk__k.is-ok.is-focused{background:#fff;color:#0a84ff}" +
        ".dk.is-compact{padding:22px 0 26px}.dk__input{display:block;border:0;outline:0;font:inherit;font-size:34px;color:#fff;caret-color:#0a84ff;box-sizing:border-box;padding:0 30px;user-select:text;-webkit-user-select:text}.dk__hint{width:1500px;margin:0 auto 14px;font-size:22px;color:rgba(255,255,255,.55)}";
    (document.head || document.documentElement).appendChild(st);

    var root = null, open = null;
    /* (2.0) A real keyboard in use (a letter, a digit or a sign typed: the Steam Deck's D-pad sent as arrow keys does not
       count): a text is typed in a plain field, as in any computer's app, without the keys on the screen (one press shows
       them). The gamepad or a finger brings the keys back.
       (3.4, a mail) So does a mouse, except on a Steam Deck (its trackpad is one): the plain field at once. With the keys
       on the screen, nothing took Ctrl+V: an address had to be typed by hand, or a letter first, which nobody guesses. */
    var physical = false, mouse = false, DK = global.APLDesktop || {}, DECK = !!(DK.steamDeck || DK.deck);
    global.addEventListener("keydown", function (e) {
        if (e._aplTouch && mouse) return;                  // a click made into keys (js/touch.js), not a gamepad
        if (e._aplPad) { physical = false; if (open && open.toKeys) open.toKeys(); return; }
        if (!e._aplKey && e.isTrusted && e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey) physical = true;
    }, true);
    global.addEventListener("pointerdown", function (e) {
        mouse = e.pointerType === "mouse";
        if (!mouse) physical = false; else if (!DECK) physical = true;
        if (open && open.outside) open.outside(e);
    }, true);
    // the text the computer has copied, on one line ("" : none, or an app from before 3.4)
    function copied() { try { return String((DK.paste && DK.paste()) || "").replace(/[\r\n]+/g, " ").trim(); } catch (e) { return ""; } }
    function layout() { return /^fr/.test((global.TV && TV.lang) || "") ? "azerty" : "qwerty"; }

    function editText(o) {
        if (open) open.cancel();
        var TV = global.TV, value = String(o.value || ""), before = value, caps = false, sym = false, nav, done = false, compact = physical;
        if (!root) { root = el("div", "dk" + (DK.steam && DK.paste ? " has-steam" : "")); document.body.appendChild(root); }
        function show() {
            return o.secret ? new Array(value.length + 1).join("•") : value;
        }
        function changed() { if (o.onInput) o.onInput(value); paintField(); }
        var field, keys = [];
        function paintField() {
            if (!field) return;
            if (field.tagName === "INPUT") { if (field.value !== value) field.value = value; return; }
            field.textContent = show(); field.appendChild(el("i")); field.scrollLeft = field.scrollWidth;
        }
        function press(k) {
            if (k === "ok") return finish(true);
            if (k === "back") { value = value.slice(0, -1); changed(); return; }
            if (k === "space") { value += " "; changed(); return; }
            if (k === "caps") { caps = !caps; build(); return; }
            if (k === "sym") { sym = !sym; build(); return; }
            if (k === "steam") { try { global.APLDesktop.steamKeyboard(); } catch (e) {} return; }
            if (k === "clear") { value = ""; changed(); return; }
            if (k === "showkeys") { compact = false; build(); return; }
            if (k === "paste") { paste(copied()); return; }
            value += caps ? k.toUpperCase() : k;
            changed();
        }
        // in the plain field: where its caret is, over what is selected; with the keys on the screen: at the end
        function paste(t) {
            if (field && field.tagName === "INPUT") {
                if (t) { field.setRangeText(t, field.selectionStart, field.selectionEnd, "end"); value = field.value; if (o.onInput) o.onInput(value); }
                try { field.focus(); } catch (x) {}
                return;
            }
            if (t) { value += t; changed(); }
        }
        function build(keep) {
            root.innerHTML = "";
            root.classList.toggle("is-compact", compact);
            if (o.title) root.appendChild(el("div", "dk__title", o.title));
            if (compact) {
                /* a computer's own text field: its caret, selection, dead keys (ê), Ctrl+A, Ctrl+Z and paste are the
                   system's; Enter is Done, Escape cancels */
                field = el("input", "dk__field dk__input");
                field.type = o.secret ? "password" : "text";
                field.autocomplete = "off"; field.spellcheck = false;
                field.value = value;
                root.appendChild(field);
                field.addEventListener("input", function () { value = field.value; if (o.onInput) o.onInput(value); });
                field.addEventListener("keydown", function (e) {
                    if (e.key === "Enter") { e.preventDefault(); finish(true); }
                    else if (e.key === "Escape") { e.preventDefault(); finish(false); }
                    e.stopPropagation();
                });
                setTimeout(function () { try { field.focus(); field.setSelectionRange(field.value.length, field.value.length); } catch (x) {} }, 0);
            } else { field = el("div", "dk__field"); root.appendChild(field); paintField(); }
            if (compact) {
                var T = function (x) { return global.TV ? TV.t(x) : x; };
                root.appendChild(el("div", "dk__hint", T("Enter: done · Esc: cancel · Ctrl+V: paste")));
                var row0 = el("div", "dk__row"), more = el("div", "dk__k is-wide", "⌨  " + T("Keys on Screen"));
                more._k = "showkeys";
                keys = [more];
                if (DK.paste) { var pk = el("div", "dk__k is-wide", T("Paste")); pk._k = "paste"; row0.appendChild(pk); keys.unshift(pk); }
                row0.appendChild(more); root.appendChild(row0);
                if (nav) nav.setTiles(keys, 0);
                return;
            }
            var rows = [("1234567890").split("")].concat((sym ? SYM : LET[layout()]).map(function (r) { return r.split(""); }));
            if (!sym && o.url) rows[rows.length - 1] = rows[rows.length - 1].concat([".", "/", ":"]);
            if (!sym && !o.url) rows[rows.length - 1] = rows[rows.length - 1].concat(["@", ".", "-"]);
            keys = [];
            rows.forEach(function (r) {
                var row = el("div", "dk__row");
                r.forEach(function (c) { var b = el("div", "dk__k", caps ? c.toUpperCase() : c); b._k = c; row.appendChild(b); keys.push(b); });
                root.appendChild(row);
            });
            var last = el("div", "dk__row");
            [["caps", "⇧", "is-wide" + (caps ? " is-on" : "")], ["sym", sym ? "abc" : "#+=", "is-wide"], ["space", "", "is-space"], ["back", "⌫", "is-wide"],
             ["clear", (global.TV ? TV.t("Clear") : "Clear"), "is-wide"], ["paste", (global.TV ? TV.t("Paste") : "Paste"), "is-wide"], ["steam", "⌨ Steam", "is-wide"], ["ok", (global.TV ? TV.t("Done") : "Done"), "is-ok"]].forEach(function (a) {
                if (a[0] === "steam" && !DK.steam) return;
                if (a[0] === "paste" && !DK.paste) return;
                var b = el("div", "dk__k " + a[2], a[1]); b._k = a[0]; last.appendChild(b); keys.push(b);
            });
            root.appendChild(last);
            var at = keep != null ? Math.min(keep, keys.length - 1) : 0;
            if (nav) nav.setTiles(keys, at);
        }
        nav = new TV.Nav({
            onSelect: function (i, t) { press(t._k); },
            onBack: function () { finish(false); },
            onKey: function (code) {
                // the remote's channel keys and the gamepad's LB: delete; RB: space
                if (code === TV.KEY.CH_DOWN || code === 1201) { press("back"); return true; }
                if (code === TV.KEY.CH_UP || code === 1202) { press("space"); return true; }
                if (code === 1203) { press("steam"); return true; }
                return false;
            }
        });
        build();
        nav.setTiles(keys, 0);
        root.classList.add("is-open");
        if (DK.editWords) DK.editWords([TV.t("Cut"), TV.t("Copy"), TV.t("Paste"), TV.t("Select All")]);
        TV.pushNav(nav);
        /* a real keyboard (or Steam's on-screen one): its letters go in, Enter is Done, Escape cancels */
        function onKey(e) {
            if (field && field.tagName === "INPUT" && e.target === field) return;        // the text field types by itself
            if (e._aplPad) return;
            // (3.4) Ctrl+V, Cmd+V, Shift+Insert with the keys on the screen: no field has the focus, so no "paste" comes
            if (DK.paste && (((e.ctrlKey || e.metaKey) && !e.altKey && /^v$/i.test(e.key || "")) || (e.shiftKey && e.key === "Insert"))) {
                e.preventDefault(); e.stopImmediatePropagation();
                paste(copied()); if (!compact) { compact = true; build(); }
                return;
            }
            if (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
                value += e.key; changed(); e.preventDefault(); e.stopImmediatePropagation();
                if (!compact) { compact = true; build(); }                // typing on a keyboard: the keys on the screen step aside
                return;
            }
            // Ctrl+Backspace: the last word, as in any text field
            if (e.key === "Backspace" && e.ctrlKey) { value = value.replace(/\S*\s*$/, ""); changed(); e.preventDefault(); e.stopImmediatePropagation(); return; }
            if (e.key === "Backspace") { press("back"); e.preventDefault(); e.stopImmediatePropagation(); return; }
            // Enter on a real keyboard (Steam's too): Done (the gamepad's A and the arrows still choose keys on the screen)
            if (e.key === "Enter" && e.isTrusted && !e.repeat) { finish(true); e.preventDefault(); e.stopImmediatePropagation(); }
        }
        function onPaste(e) { if (field && field.tagName === "INPUT" && e.target === field) return; var t = (e.clipboardData && e.clipboardData.getData("text")) || ""; if (t) { value += t.replace(/[\r\n]+/g, " "); changed(); } e.preventDefault(); }
        global.addEventListener("keydown", onKey, true);
        global.addEventListener("paste", onPaste, true);
        function finish(keep) {
            if (done) return;
            done = true; open = null;
            if (field && field.tagName === "INPUT") { try { field.blur(); } catch (x) {} }     // the keys back to the app
            global.removeEventListener("keydown", onKey, true);
            global.removeEventListener("paste", onPaste, true);
            root.classList.remove("is-open");
            TV.popNav(nav);
            if (TV.swallowEnter) TV.swallowEnter();
            if (keep) { if (o.onDone) o.onDone(value.trim()); }
            else { value = before; if (o.onInput) o.onInput(before); if (o.onCancel) o.onCancel(); }
        }
        // a gamepad press while the plain field is on: the keys on the screen again (the field gives the keys back)
        // (3.4) the plain field on: it keeps the keys, so a press on the keys under it is answered here, not by js/touch.js.
        // A click elsewhere keeps the text, as on a phone, then does what it does (the next line opens at once); the right
        // button, or the arrow back, puts the text back as it was
        open = { cancel: function () { finish(false); },
            outside: function (e) {
                if (!compact || !e.target || !e.target.closest || e.target === field) return;
                var k = e.target.closest(".dk__k");
                if (!k && !e.target.closest(".dk") && e.button === 0 && !e.target.closest(".tback")) { finish(true); return; }
                e.preventDefault(); e.stopImmediatePropagation();
                if (k) { if (e.button === 0) setTimeout(function () { if (!done) press(k._k); }, 0); return; }
                if (!e.target.closest(".dk")) setTimeout(function () { finish(false); }, 0);
            },
            toKeys: function () { if (!compact) return; compact = false; try { field.blur(); } catch (x) {} build(); } };
    }
    /* After the app's own scripts: every text it asks for goes through this keyboard */
    // the app's scripts come after this one (boot.js loads them): put in as soon as TV.editText is there
    var tries = 0;
    (function install() {
        if (global.TV && TV.editText && TV.KEY && TV.Nav) {
            if (!TV.DESKTOP) return;
            TV.editText = editText;
            TV.keyboardOpen = function () { return !!open; };
            return;
        }
        if (++tries < 300) setTimeout(install, 100);
    })();
})(window);

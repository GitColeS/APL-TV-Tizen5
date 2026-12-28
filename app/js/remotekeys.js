/* ============================================================
   remotekeys.js (2.4, #84): Settings > Playback > Remote Buttons.
   The colour keys of the remote and its other free keys (PRE-CH, CH LIST,
   GUIDE) given a function: a tab, Search, the previous channel, the last
   channel, the categories. js/app.js runs them (TV.keyMap, TV.mapKey,
   TV.action); over a channel playing, the previous channel, the Guide and
   the categories work too (js/osd.js liveKey). Only the keys the screen's
   remote has are listed, and only on a TV (a phone or a computer has none).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, K = TV.KEY;

    // the remote's own keys that are free: [code, name]
    function keys() {
        var dev = TV.PREVIEW && !TV.DESKTOP && !TV.WEB;              // the preview on the PC, to try the page
        if (!(TV.TIZEN || TV.WEBOS || (TV.ANDROID && !TV.TOUCH && !TV.IOS) || dev)) return [];
        var out = [[K.RED, T("Red Key")], [K.GREEN, T("Green Key")], [K.YELLOW, T("Yellow Key")], [K.BLUE, T("Blue Key")]];
        // LG's remotes have no PRE-CH nor CH LIST key; Android's KEYCODE_TV_INPUT comes as CH LIST (an Input key)
        if (!TV.WEBOS) out.push([K.PREV_CH, T("PRE-CH Key")]);
        if (TV.TIZEN || dev) out.push([K.CH_LIST, T("CH LIST Key")]);
        if (!TV.WEBOS) out.push([K.GUIDE, T("Guide Key")]);
        return out;
    }
    // what a key can do: the functions of js/app.js, the tabs by their names (Search: the quick search, which opens it)
    function choices() {
        return TV.actions().filter(function (a) { return a !== "home" && a !== "tab:search" && !!TV.actionLabel(a); });
    }
    function now(code) { var m = TV.keyMap(); return Object.prototype.hasOwnProperty.call(m, code) ? m[code] : ""; }
    function label(name) { return name ? TV.actionLabel(name) || name : T("Nothing"); }

    function page(redraw) {
        var rows = keys().map(function (k) {
            var code = k[0], cur = now(code), def = TV.keyDefault(code);
            return { label: k[1], value: label(cur), acc: "chevron", desc: def && def !== cur ? T("At first: {name}", { name: label(def) }) : "",
                run: function () {
                    function set(name) {
                        // the key's own function again: nothing kept for it (a later version may give it a better one)
                        TV.mapKey(code, name === def ? null : name);
                        TV.log("remote key " + code + ": " + (name || "nothing"));
                        redraw();
                    }
                    TV.menu(k[1], choices().map(function (a) {
                        return { label: label(a), check: a === cur, focus: a === cur, run: function () { set(a); } };
                    }).concat([{ label: T("Nothing"), check: !cur, focus: !cur, run: function () { set(""); } }]));
                } };
        });
        return { title: T("Remote Buttons"), icon: "remote", rebuild: function () { return page(redraw); },
                 // (2.4) an LG remote: only its colour keys are free (keys() above)
                 desc: TV.WEBOS ? T("Give the color keys of your remote a function. Over a channel, the previous channel, the Guide and the categories work too.") : T("Give the color keys and the other free keys of your remote a function. Over a channel, the previous channel, the Guide and the categories work too."),
                 rows: rows };
    }

    TV.remoteKeys = { can: function () { return keys().length > 0; }, page: page };
})(window);

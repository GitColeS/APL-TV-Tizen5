/* ============================================================
   margins.js (2.3): Settings > Display > Screen Margins, for a TV that cuts the
   edges of the picture (overscan). The whole interface is made smaller around
   the middle of the screen (2, 4 or 6 % on each side), so nothing is cut.
   A video full screen stays whole on Samsung and Android (their own player);
   their picture in a window (Live TV, the Guide, the corner, Multiview) follows
   the interface (js/player.js place). On LG, a computer or a browser the picture
   is part of the page: it shrinks with it. Not on a phone (no overscan there).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV;
    function pct() { return TV.PHONE ? 0 : Math.max(0, Math.min(10, +TV.pref("screenMargin") || 0)); }
    function apply() {
        var m = pct(), st = document.documentElement.style;
        // the page's own box (1920 x 1080, or a computer's window): its middle stays where it is
        st.transform = m ? "scale(" + (1 - 2 * m / 100) + ")" : "";
        st.transformOrigin = m ? "50% 50%" : "";
        var cur = TV.player && TV.player.current && TV.player.current();
        if (cur && cur.opts && TV.player.setRect) TV.player.setRect(cur.opts.rect || TV.player.FULL);
    }
    // a picture's window in the page, where it is on the screen once the page is made smaller; full screen stays whole
    function rect(r, full) {
        var m = pct();
        if (!m || !r || !full) return r;
        if (r[0] <= 0 && r[1] <= 0 && r[2] >= full[2] && r[3] >= full[3]) return r;
        var s = 1 - 2 * m / 100, cx = full[2] / 2, cy = full[3] / 2;
        return [Math.round(cx + (r[0] - cx) * s), Math.round(cy + (r[1] - cy) * s), Math.round(r[2] * s), Math.round(r[3] * s)];
    }
    TV.onPref(function (k) { if (k === "screenMargin") apply(); });
    if (pct()) apply();
    TV.margins = { rect: rect, apply: apply, on: function () { return !TV.PHONE; } };
})(window);

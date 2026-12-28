/* ============================================================
   APL TV: reactions and messages in Watch Together (2.3)
   In a party, the player's menu has Reactions and Messages: six
   reactions and short messages of a list, shown to everyone in the
   party for a few seconds with the sender's name, without stopping
   the movie. A message typed on a phone or a computer; on a TV, on
   the phone (its QR code opens the party's page on APL TV's server,
   where reactions and messages can be sent too). They go through
   the party (js/party.js): nothing more is asked of the server.
   The reactions are drawn here (an old TV has no colour emoji).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc;
    var SHOW_MS = 5000, MAX = 4;
    var KINDS = ["laugh", "wow", "love", "clap", "scream", "like"];
    var Y = "#ffcc33", B = "#6b3e00";
    var ART = {
        laugh: "<circle cx='32' cy='32' r='27' fill='" + Y + "'/><path d='M18 26q5-6 10 0M36 26q5-6 10 0' stroke='" + B + "' stroke-width='3.6' fill='none' stroke-linecap='round'/>" +
               "<path d='M17 34h30q-2 15-15 15T17 34z' fill='" + B + "'/><path d='M23 43q9 7 18 0q-9-4-18 0z' fill='#ff6b81'/>" +
               "<path d='M9 29q-5 9 2 13q6-4-2-13zM55 29q5 9-2 13q-6-4 2-13z' fill='#5ac8fa'/>",
        wow: "<circle cx='32' cy='32' r='27' fill='" + Y + "'/><ellipse cx='23' cy='27' rx='4' ry='5.5' fill='" + B + "'/><ellipse cx='41' cy='27' rx='4' ry='5.5' fill='" + B + "'/>" +
             "<path d='M17 17q5-4 10-2M37 15q5-2 10 2' stroke='" + B + "' stroke-width='3' fill='none' stroke-linecap='round'/><ellipse cx='32' cy='45' rx='6.5' ry='8.5' fill='" + B + "'/>",
        love: "<path d='M32 56C14 43 6 33 6 22a13 13 0 0 1 26-5a13 13 0 0 1 26 5c0 11-8 21-26 34z' fill='#ff375f'/>" +
              "<path d='M15 19q4-6 10-4' stroke='#fff' stroke-opacity='0.55' stroke-width='3.6' fill='none' stroke-linecap='round'/>",
        clap: "<rect x='13' y='16' width='21' height='38' rx='10.5' fill='#ff9f0a' transform='rotate(-18 24 35)'/>" +
              "<rect x='28' y='14' width='21' height='38' rx='10.5' fill='" + Y + "' transform='rotate(14 38 33)'/>" +
              "<path d='M9 14l-4-5M16 8l-1-6M49 7l3-5M56 13l5-3' stroke='" + Y + "' stroke-width='3.4' stroke-linecap='round'/>",
        scream: "<ellipse cx='32' cy='33' rx='21' ry='26' fill='#b7d0ff'/><circle cx='24' cy='26' r='6' fill='#fff'/><circle cx='40' cy='26' r='6' fill='#fff'/>" +
                "<circle cx='24' cy='27' r='2.4' fill='#2b2110'/><circle cx='40' cy='27' r='2.4' fill='#2b2110'/><ellipse cx='32' cy='45' rx='6' ry='9' fill='#2b2110'/>" +
                "<path d='M5 47q2-15 9-13q3 7-2 19zM59 47q-2-15-9-13q-3 7 2 19z' fill='" + Y + "'/>",
        like: "<circle cx='32' cy='32' r='27' fill='#0a84ff'/><path d='M19 30h6v18h-6zM28 30l7-12q4-2 5 3l-2 7h9q4 0 3 5l-3 11q-1 4-5 4H28z' fill='#fff'/>"
    };
    function art(k, size) { return "<svg class='rart' width='" + size + "' height='" + size + "' viewBox='0 0 64 64'>" + (ART[k] || "") + "</svg>"; }
    // the messages of the list, by their number: each screen shows them in its own language
    function preset(i) {
        return [T("This is so good!"), T("Wait for it…"), T("Pause, please!"), T("Who is that?"), T("Did you see that?"), T("I'll be right back"), T("Haha!"), T("Good night!")][+i] || "";
    }

    /* ---------- what the others sent: a bubble at the right for 5 seconds ---------- */
    var feed = null;
    function show(x) {
        if (!feed || !feed.parentNode) { feed = el("div", "rfeed"); document.body.appendChild(feed); }
        var body = x.k === "r" ? art(x.v, TV.PHONE ? 40 : 56) : "<span class='rbub__msg'>" + esc(x.k === "p" ? preset(x.v) : String(x.v || "")) + "</span>";
        if (x.k !== "r" && !/\S/.test(body.replace(/<[^>]*>/g, ""))) return;
        var b = el("div", "rbub" + (x.k === "r" ? " rbub--r" : ""), "<span class='rbub__who'>" + esc(x.n || "") + "</span>" + body);
        feed.appendChild(b);
        while (feed.children.length > MAX) feed.removeChild(feed.firstChild);
        void b.offsetWidth;
        b.classList.add("is-on");
        setTimeout(function () { b.classList.remove("is-on"); setTimeout(function () { if (b.parentNode) b.parentNode.removeChild(b); }, 400); }, SHOW_MS);
    }
    if (TV.party && TV.party.onSay) TV.party.onSay(show);

    function send(k, v) {
        if (!TV.party.active()) return;
        show({ n: T("You"), k: k, v: v });                  // at once here; the others see it at their next look (2 s)
        TV.party.say(k, v).catch(function (e) {
            TV.toast(e && e.code === "slow" ? T("Slow down a little: try again in a few seconds.") : T("It did not reach the party. Try again."));
        });
    }
    function phoneQr() {
        var box = el("div", "fadd"), url = TV.account.server() + "/party?c=" + TV.party.code() + "&n=";
        box.appendChild(TV.qr.canvas(url, 300));
        TV.alert({ title: T("Messages From Your Phone"), message: T("Scan the code with your phone: type messages and send reactions to the party from it. Your name is asked there."), node: box });
    }
    function typeIt() {
        TV.prompt({ title: T("Message"), label: T("Your Message"), placeholder: T("Say something…"), okLabel: T("Send"),
            onDone: function (v) { v = String(v || "").trim().slice(0, 100); if (v) send("t", v); } });
    }

    /* ---------- the panel at the bottom of the picture: the reactions, the messages, a message of your own ---------- */
    var root = null, nav = null;
    function close() { if (!root) return; root.classList.remove("is-on"); var r = root; root = null; TV.popNav(nav); setTimeout(function () { if (r.parentNode) r.parentNode.removeChild(r); }, 300); }
    function open() {
        if (root || !TV.party.active()) return;
        root = el("div", "rpanel");
        root.setAttribute("data-own-touch", "");
        var box = el("div", "rpanel__box"), tiles = [], acts = [];
        box.appendChild(el("div", "rpanel__title", esc(T("Reactions and Messages"))));
        var line = el("div", "rpanel__row");
        KINDS.forEach(function (k) {
            var t = el("div", "rpanel__r", art(k, TV.PHONE ? 52 : 76));
            line.appendChild(t); tiles.push(t); acts.push(function () { send("r", k); });
        });
        box.appendChild(line);
        var msgs = el("div", "rpanel__msgs");
        for (var i = 0; i < 8; i++) (function (i) {
            var t = el("div", "rpanel__m", esc(preset(i)));
            msgs.appendChild(t); tiles.push(t); acts.push(function () { send("p", i); });
        })(i);
        var own = el("div", "rpanel__m rpanel__own", TV.icon(TV.REAL_TYPE ? "keyboard" : "phone", 26) + "<span>" + esc(TV.REAL_TYPE ? T("Type a Message") : T("From Your Phone")) + "</span>");
        msgs.appendChild(own); tiles.push(own); acts.push(TV.REAL_TYPE ? typeIt : phoneQr);
        box.appendChild(msgs);
        root.appendChild(box);
        document.body.appendChild(root);
        tiles.forEach(function (t, i) { t.addEventListener("click", function (e) { e.stopPropagation(); if (!root) return; close(); acts[i](); }); });
        root.addEventListener("click", function (e) { if (e.target === root) close(); });
        nav = new TV.Nav({ onSelect: function (i) { close(); acts[i](); }, onBack: close });
        TV.pushNav(nav);
        nav.setTiles(tiles, 0);
        void root.offsetWidth;
        root.classList.add("is-on");
    }

    TV.reactions = { open: open, show: show, art: art };
})(window);

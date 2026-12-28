/* ============================================================
   talk.js (2.5): Talk While You Watch. In a Watch Together party,
   the phones are the microphones and the speakers, never the TV: the
   TV shows a QR code, the phone's page (APL TV's server, /talk) asks
   for the microphone only after a press on a button, and the voices go
   from phone to phone (WebRTC, at most 6 phones, STUN only, no relay).

   Opened by a Supporter; whoever scans the code joins free, with no
   account. The room is a room of js/room.js (kind "talk"): the phones
   pass each other their signals there, sealed with the room's key,
   which stays after "#" in the address. Nothing is recorded and no
   voice passes through our server. This screen only holds the room:
   it shows who is in the call, takes one out (the server closes its
   socket and does not let its number in again) and closes the room.
   It closes by itself when this screen leaves the party.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el, R = TV.room;
    if (!R || !TV.party) return;
    var ref = null, room = null, names = {}, on = [], kicked = [], watch = null, busy = false;

    function open() { return !!ref; }
    function shut(say) {
        clearInterval(watch); watch = null;
        if (room) { try { room.end(200); } catch (e) {} }
        ref = null; room = null; names = {}; on = []; kicked = [];
        if (say) TV.toast(T("The call is closed"));
    }
    function who() { return on.filter(function (m) { return kicked.indexOf(m) < 0; }); }
    function nameOf(m) { return (names[m] && names[m].n) || T("Guest"); }

    function link() { return R.link(ref, "talk"); }
    function showCode() {
        if (!ref) return;
        var box = el("div", "fadd");
        box.appendChild(TV.qr.canvas(link(), 300));
        TV.alert({ title: T("Talk While You Watch"), message: T("Scan the code with your phone: it joins the call with its microphone. The phone is the microphone and the speaker, never this TV. Nothing is recorded. The people in the call can see each other's network address."), node: box,
                   buttons: [{ label: T("OK") }, { label: T("Who Is in the Call"), run: manage }] });
    }
    function manage() {
        if (!ref) return;
        TV.menu(T("Talk While You Watch"), function () {
            var l = [{ label: T("Show the QR Code"), icon: "phone", run: showCode }];
            var w = who();
            if (!w.length) l.push({ header: T("Nobody has joined yet") });
            else { l.push({ header: T("In the call") }); w.forEach(function (m) { l.push({ label: nameOf(m), sub: names[m] && names[m].mu ? T("Muted") : "", icon: "person", run: function () { one(m); } }); }); }
            l.push({ label: T("Close the Call"), icon: "close", danger: true, run: function () { shut(true); } });
            return l;
        });
    }
    function one(m) {
        TV.menu(nameOf(m), [{ label: T("Remove from the Call"), icon: "trash", danger: true, run: function () { remove(m); } }]);
    }
    function remove(m) {
        if (!room) return;
        var n = nameOf(m);
        kicked.push(m); room.put("kick", { ids: kicked.slice(-30) }); room.kick(m);
        TV.toast(T("{name} was removed from the call", { name: n }));
    }
    function start() {
        if (busy) return;
        busy = true;
        R.make("talk").then(function (r) {
            busy = false;
            ref = r; names = {}; on = []; kicked = [];
            room = R.enter(r, { put: function (k, o) { if (k.indexOf("m:") === 0) names[k.slice(2)] = o; }, who: function (l) { on = l || []; } });
            // the call ends with the party: this screen left it, or went to another one
            var code = TV.party.code();
            clearInterval(watch);
            watch = setInterval(function () { if (!TV.party.active() || TV.party.code() !== code) shut(true); }, 4000);
            showCode();
        }, function (e) { busy = false; TV.toast(R.why(e)); });
    }
    // the player's menu and Settings > Watch Together
    function go() {
        if (!TV.party.active()) { TV.toast(T("Start a party first")); return; }
        if (ref) { manage(); return; }
        if (!TV.supporter()) { TV.becomeSupporter(T("Talking while you watch")); return; }
        start();
    }
    function item() {
        if (!TV.party.active() || !R.can()) return null;
        return { label: T("Talk") + (ref ? "  ·  " + who().length : ""), icon: !ref && !TV.supporter() ? "lock" : "mic", run: go };
    }
    TV.talk = { remove: remove, link: function () { return ref ? link() : ""; }, ids: who, item: item, go: go, open: open, close: function () { shut(false); }, people: function () { return who().map(nameOf); } };
})(window);

/* ============================================================
   APL TV: friends (2.3)
   Each profile of an APL TV account has a friend code of 6 letters
   and numbers. A friend types it on their APL TV (or on their phone,
   with the QR code the TV shows), and the other one accepts. Then:
   who is on APL TV now, what they watch if they allow it, and
   invitations to watch together ("Alex invites you to watch ..."):
   Join opens a Watch Together party (js/party.js) on the same title,
   found by its name in each one's own playlists.
   APL TV's account server keeps it all (tools/account/worker.js,
   /v1/friends/*). This screen asks lightly: once at the start, then
   every minute or so while it has friends, less when nobody uses it
   or it is in the background, and never in a loop when it fails. A
   server before 2.3: Friends says it is not available yet, and
   nothing more is asked for an hour.
   Not on a kids profile, never an e-mail address.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc;
    var INVITE_MS = 15 * 60000, BANNER_MS = 20000, OFF_MS = 3600000;
    var st = blank();
    var avail = null;                   // null: not known yet; true; false: the server has no friends yet (before 2.3)
    var denied = false;                 // the account's sign in refused (401): asked again when the account changes
    var timer = null, busy = false, fails = 0, lastAt = 0, seeded = false, opened = 0, fastUntil = 0;
    var seenInv = {}, outSeen = {}, mineSent = {}, kit = null;
    var seenAsk = TV.load("friendsAsked", {}) || {};       // the requests already shown in a banner (once each)

    function blank() { return { me: null, friends: [], asked: [], sent: [], invites: [], out: [] }; }
    function prof() { return TV.profiles.current(); }
    function pid() { return prof().id; }
    function myName() { return TV.party && TV.party.name ? TV.party.name() : (prof().name || "APL TV"); }
    function kid() { return !!(TV.profiles.isKid && TV.profiles.isKid()); }
    function ready() { return !!(TV.account && TV.account.signedIn() && !kid() && avail !== false && !denied); }
    function shown(c) { return c ? c.slice(0, 3) + " " + c.slice(3) : ""; }
    function modalOpen() {
        var a = TV.$("alert"), m = TV.$("menu"), ae = document.activeElement;
        return !!((a && a.classList.contains("is-open")) || (m && m.classList.contains("is-open")) || (ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA")));
    }
    function badge(f, size, online) {
        return "<span class='fbadge'>" + TV.profileBadge({ name: f.name, color: f.color }, size) + (online ? "<i class='fbadge__on'></i>" : "") + "</span>";
    }
    function why(e) {
        var c = e && (e.code || e.message);
        return c === "no_code" ? T("No profile has this friend code.") : c === "self" ? T("This is your own friend code.")
             : c === "full" ? T("This list of friends is full.") : c === "slow" ? T("Too many tries. Try again in a while.")
             : c === "no_party" ? T("No party has this code (or it ended).") : c === "no_friend" ? T("These friends are no longer on your list.")
             : /Failed to fetch|NetworkError|Load failed/i.test(String(c)) ? T("No connection to APL TV's server.") : T("It did not work: {e}", { e: c });
    }

    /* ---------- what this profile is watching, for friends who may see it ---------- */
    function adult(x) { try { var c = TV.data.catOf(x); return !!(c && c.adult); } catch (e) { return false; } }
    function watchingNow() {
        if (kid()) return "";
        try {
            var v = TV.osd && TV.osd.vodNow ? TV.osd.vodNow() : null;
            if (v && v.item && TV.folders.own(v.item) && !TV.folders.named(v.item)) return "";          // (3.1) a video of this device that TMDB does not know: said to no one
            if (v && v.item) return adult(v.item) || /^(rec|replay):/.test(String(v.item.id)) ? "" : TV.party.label(TV.party.titleOf(v));
            var c = TV.osd && TV.osd.isOpen && TV.osd.isOpen() && TV.osd.current ? TV.osd.current() : null;
            if (c && c.name && !adult(c)) return c.name;
        } catch (e) {}
        return "";
    }

    /* ---------- asking the server, lightly ---------- */
    function next(ms) { clearTimeout(timer); timer = ms > 0 ? setTimeout(function () { poll(false); }, ms) : null; }
    // Android (Notify.java): a notification can be shown in the background (a TV, or no yes on Android 13 and later: not)
    function notifyOk() { var a = global.APLAndroid; try { return !!(TV.ANDROID && a && a.notifyCan && a.notifyCan()); } catch (e) { return false; } }
    // how long until the next look
    function pace() {
        if (!ready() || !st.me) return 0;                   // no card yet: nothing can come; Friends opened makes it
        if (opened || Date.now() < fastUntil) return 15000;  // Friends, Add a Friend open, or an invitation just sent
        var hid = TV.pageHidden(), any = st.friends.length + st.asked.length + st.sent.length + st.invites.length;
        if (!any) return hid ? 15 * 60000 : 5 * 60000;
        if (hid) return notifyOk() ? 3 * 60000 : 10 * 60000;
        var used = Date.now() - (TV.keyAt || 0) < 10 * 60000 || (TV.osd && TV.osd.isOpen && TV.osd.isOpen());
        return used ? 60000 : 2 * 60000;
    }
    // peek: only looks (no card made, nothing written): the start of a profile that never opened Friends
    function poll(peek) {
        clearTimeout(timer); timer = null;
        if (!ready() || busy) return Promise.resolve(null);
        busy = true;
        var p = prof(), b = { pid: p.id, name: myName(), color: p.color || "#0a84ff" };
        if (peek) b.peek = true;
        else if (st.me && st.me.share) b.watching = watchingNow();
        return TV.account.call("/v1/friends/poll", { body: b }).then(function (j) {
            busy = false; fails = 0; lastAt = Date.now();
            if (avail !== true) { avail = true; TV.save("friendsOff", 0); }
            got(j);
            next(pace());
            return j;
        }, function (e) { busy = false; failed(e); return null; });
    }
    function failed(e) {
        var s = e && e.status;
        if (s === 404 && e.code === "not_found") {           // a server before 2.3
            if (avail !== false) TV.log("friends: not on APL TV's server yet");
            avail = false; TV.save("friendsOff", Date.now()); repaint(); return;
        }
        if (s === 401) { denied = true; TV.log("friends: the account's sign in was refused"); return; }
        fails++;
        var wait = s === 429 ? 10 * 60000 : [60000, 120000, 240000, 480000, 900000][Math.min(fails, 5) - 1];
        if (fails === 1) TV.log("friends: no answer (" + (e && (e.code || e.message)) + "), again in " + Math.round(wait / 60000) + " min");
        next(wait);
    }
    // a look soon (back on screen, Friends opened), unless one was just made
    function kick(peek) { if (ready() && !busy && Date.now() - lastAt > 20000) poll(peek); }
    // a card for this profile, made if needed (Friends opened, an invitation)
    function ensure() {
        if (st.me) return Promise.resolve(st);
        if (avail === false) { avail = null; denied = false; }
        return poll(false).then(function () { if (!st.me) throw new Error(avail === false ? "off" : "no"); return st; });
    }
    function ids(l) { var o = {}; l.forEach(function (x) { o[x.id] = x; }); return o; }
    function got(j) {
        var wasSent = ids(st.sent), wasFriend = ids(st.friends);
        if (!j.me) { st = blank(); repaint(); return; }
        st = { me: j.me, friends: j.friends || [], asked: j.asked || [], sent: j.sent || [], invites: j.invites || [], out: j.out || [] };
        if (seeded) {
            st.friends.forEach(function (f) { if (wasSent[f.id] && !wasFriend[f.id]) TV.toast(T("{name} accepted your friend request", { name: f.name })); });
            // a request sent from the phone (the QR code of Add a Friend)
            st.sent.forEach(function (f) { if (!wasSent[f.id] && !mineSent[f.id]) TV.toast(T("Friend request sent to {name}", { name: f.name })); });
        }
        st.asked.forEach(function (a) {
            if (seenAsk[a.id]) return;
            seenAsk[a.id] = Date.now();
            offer({ kind: "ask", key: "a" + a.id, from: a, ask: a, text: T("{name} wants to be your friend", { name: a.name }) });
        });
        var keep = {}; Object.keys(seenAsk).forEach(function (k) { if (Date.now() - seenAsk[k] < 30 * 86400000) keep[k] = seenAsk[k]; });
        seenAsk = keep; TV.save("friendsAsked", seenAsk);
        st.invites.forEach(function (v) {
            if (seenInv[v.id]) return;
            seenInv[v.id] = 1;
            offer({ kind: "invite", key: "i" + v.id, from: v.from, inv: v, text: inviteText(v) });
        });
        st.out.forEach(function (o) {
            var was = outSeen[o.id];
            outSeen[o.id] = o.state;
            if (!seeded || was === o.state) return;
            if (o.state === "declined") TV.toast(T("{name} can't join right now", { name: o.to.name }));
            if (o.state === "missing") TV.toast(T("{name} doesn't have {title} in their playlists", { name: o.to.name, title: o.label }), true);
        });
        seeded = true;
        repaint();
    }
    function inviteText(v) {
        var t = v.title ? TV.party.label(v.title) : v.label;
        return v.wait ? T("{name} wants to watch {title} with you!", { name: v.from.name, title: t }) : T("{name} invites you to watch {title}", { name: v.from.name, title: t });
    }

    /* ---------- answers ---------- */
    function call(what, body) { body.pid = pid(); return TV.account.call("/v1/friends/" + what, { body: body }); }
    function reply(inv, state) {
        st.invites = st.invites.filter(function (x) { return x.id !== inv.id; });
        call("reply", { id: inv.id, state: state }).catch(function (e) { TV.log("friends: reply " + (e && (e.code || e.message))); });
    }
    function joinInvite(inv) {
        var name = inv.from.name;
        // not in this screen's playlists: said kindly here, and the friend is told
        if (inv.title && TV.party.has && !TV.party.has(inv.title)) {
            reply(inv, "missing");
            TV.alert({ title: T("Not in Your Playlists"), message: T("{title} is not in your playlists, so you can't watch it with {name} this time.", { title: TV.party.label(inv.title), name: name }) });
            return;
        }
        TV.party.join(inv.party, function (r) { if (r === "joined" || r === "missing") reply(inv, r); });
    }
    function answer(a, yes) {
        st.asked = st.asked.filter(function (x) { return x.id !== a.id; });
        call("answer", { id: a.id, yes: yes }).then(function () {
            if (yes) TV.toast(T("{name} is now your friend", { name: a.name }));
            poll(false);
        }, function (e) { TV.toast(why(e)); });
    }
    function addCode(code, back) {
        var c = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (c.length !== 6) { TV.toast(T("A friend code has 6 letters and numbers.")); if (back) back(); return; }
        var p = prof();
        call("add", { code: c, name: myName(), color: p.color || "#0a84ff" }).then(function (j) {
            mineSent[j.friend.id] = 1;
            TV.toast(j.state === "friends" ? T("{name} is now your friend", { name: j.friend.name }) : T("Friend request sent to {name}", { name: j.friend.name }));
            poll(false);
            if (back) back();
        }, function (e) { TV.toast(why(e)); if (back) back(); });
    }

    /* ---------- the banner at the top right: an invitation, a request ----------
       It takes the remote only when nothing else is open and the remote was left alone for a moment (an OK meant for
       the movie never joins by mistake): ◀ ▶ between its buttons, OK, Back for Not Now; any other key gives the remote
       back to the page. 20 seconds, then it goes (the invitation stays in Settings > Friends). */
    var queue = [], cur = null, banEl = null, banTimer = null, grabTimer = null;
    function offer(b) {
        queue.push(b);
        if (TV.pageHidden() && notifyOk()) {
            try { global.APLAndroid.notify(b.key, b.text, b.kind === "invite" ? T("Open APL TV to join.") : T("Open APL TV to answer."), T("Friends")); } catch (e) {}
        }
        showNext();
    }
    function still(b) {
        if (b.kind === "ask") return st.asked.some(function (x) { return x.id === b.ask.id; });
        if (Date.now() - b.inv.at > INVITE_MS - 30000) return false;
        if (TV.party.active() && TV.party.code() === b.inv.party) return false;
        return st.invites.some(function (x) { return x.id === b.inv.id; });
    }
    function showNext() {
        if (cur || !queue.length || TV.pageHidden()) return;
        var b = queue.shift();
        if (!still(b)) { showNext(); return; }
        cur = b; b.at = 0; b.focus = false; b.released = false;
        banEl = el("div", "fban");
        banEl.setAttribute("data-own-touch", "");
        banEl.innerHTML = "<div class='fban__pic'>" + badge(b.from, TV.PHONE ? 44 : 64) + "</div><div class='fban__body'><div class='fban__txt'>" + esc(b.text) + "</div>" +
            "<div class='fban__btns'><div class='fban__btn'>" + esc(b.kind === "invite" ? T("Join") : T("Accept")) + "</div><div class='fban__btn'>" + esc(T("Not Now")) + "</div></div></div>" +
            "<i class='fban__time'></i>";
        var bt = banEl.querySelectorAll(".fban__btn");
        Array.prototype.forEach.call(bt, function (x, i) { x.addEventListener("click", function (e) { e.stopPropagation(); if (cur === b) act(i === 0); }); });
        document.body.appendChild(banEl);
        TV.sound.chime();
        void banEl.offsetWidth;
        banEl.classList.add("is-on");
        banTimer = setTimeout(function () { if (cur === b) hide(); }, BANNER_MS);
        grab();
        grabTimer = setInterval(grab, 500);
    }
    function paint() {
        if (!cur || !banEl) return;
        banEl.classList.toggle("is-focus", cur.focus);
        Array.prototype.forEach.call(banEl.querySelectorAll(".fban__btn"), function (x, i) { x.classList.toggle("is-focused", cur.focus && i === cur.at); });
    }
    function grab() {
        if (!cur || cur.focus || cur.released || (TV.TOUCH && !TV.keyAt)) return;      // a finger: its buttons are touched
        if (modalOpen() || Date.now() - (TV.keyAt || 0) < 2500) return;
        cur.focus = true; cur.focusAt = Date.now(); paint();
    }
    function hide() {
        clearTimeout(banTimer); clearInterval(grabTimer);
        var e = banEl; banEl = null; cur = null;
        if (e) { e.classList.remove("is-on"); setTimeout(function () { if (e.parentNode) e.parentNode.removeChild(e); }, 400); }
        setTimeout(showNext, 600);
    }
    function act(yes) {
        var b = cur;
        if (!b) return;
        hide();
        if (b.kind === "invite") { if (yes) joinInvite(b.inv); else reply(b.inv, "declined"); }
        else if (yes) answer(b.ask, true);
    }
    TV.addHotkey(function (code) {
        if (!cur || !cur.focus) return false;
        if (modalOpen()) { cur.focus = false; cur.released = true; paint(); return false; }
        var K = TV.KEY;
        if (code === K.LEFT || code === K.RIGHT) {
            var n = cur.at + (code === K.LEFT ? -1 : 1);
            if (n < 0 || n > 1) TV.sound.edge(); else { cur.at = n; TV.sound.tick(); paint(); }
            return true;
        }
        if (code === K.ENTER) { if (Date.now() - cur.focusAt > 600) { TV.sound.select(); act(cur.at === 0); } return true; }
        if (TV.isBack(code)) { TV.sound.back(); act(false); return true; }
        cur.focus = false; cur.released = true; paint();       // another key: the page has the remote again
        return false;
    });
    document.addEventListener("visibilitychange", function () {
        if (TV.pageHidden()) return;
        try { if (notifyOk() && global.APLAndroid.notifyCancel) global.APLAndroid.notifyCancel(""); } catch (e) {}
        showNext();
        if (st.me) kick(false);
    });

    /* ---------- choosing friends to invite ---------- */
    function noFriends() {
        TV.alert({ title: T("No Friends Yet"), message: T("Add a friend with their friend code first. Each profile has its own friends."),
            buttons: [{ label: T("Add a Friend"), run: function () { addDialog(); } }, { label: T("OK") }] });
    }
    function pick(what, done) {
        var fl = st.friends.slice(0, 8);
        if (!fl.length) { noFriends(); return; }
        var root = TV.$("alert"), chosen = {}, tiles = [], nav = null;
        if (fl.length === 1) chosen[fl[0].id] = true;
        root.innerHTML = "";
        var box = el("div", "alert__box setup fpick");
        box.appendChild(el("h2", "alert__title", esc(T("Watch With a Friend"))));
        box.appendChild(el("p", "alert__msg", esc(T("Who do you want to watch {title} with? Each one plays it from their own playlists.", { title: what }))));
        var list = el("div", "setup__list");
        fl.forEach(function (f) {
            var r = el("div", "setup__row");
            function draw() {
                r.innerHTML = badge(f, 52, f.online) + "<span class='setup__txt'><b>" + esc(f.name) + "</b><small>" + esc(f.online ? T("On APL TV now") : T("Not on APL TV now")) + "</small></span>" +
                    "<em class='fpick__box" + (chosen[f.id] ? " is-on" : "") + "'>" + (chosen[f.id] ? TV.icon("check", 30) : "") + "</em>";
            }
            draw();
            r._toggle = function () { chosen[f.id] = !chosen[f.id]; draw(); TV.sound.tick(); };
            list.appendChild(r); tiles.push(r);
        });
        box.appendChild(list);
        var btns = el("div", "alert__buttons"), ok = el("div", "alert__btn", esc(T("Send Invitation"))), no = el("div", "alert__btn", esc(T("Cancel")));
        btns.appendChild(ok); btns.appendChild(no); box.appendChild(btns);
        tiles.push(ok, no);
        root.appendChild(box);
        root.classList.add("is-open");
        function close() { root.classList.remove("is-open"); TV.popNav(nav); }
        nav = new TV.Nav({
            onSelect: function (i) {
                if (i < fl.length) { tiles[i]._toggle(); return; }
                if (i === fl.length + 1) { close(); return; }
                var to = fl.filter(function (f) { return chosen[f.id]; }).map(function (f) { return f.id; });
                if (!to.length) { TV.toast(T("Choose at least one friend")); return; }
                close();
                done(to, fl.filter(function (f) { return chosen[f.id]; }).map(function (f) { return f.name; }).join(", "));
            },
            onBack: close
        });
        TV.pushNav(nav);
        nav.setTiles(tiles, fl.length === 1 ? fl.length : 0);
    }
    function send(to, names, wait) {
        var t = TV.party.titleNow();
        if (!t) return;
        call("invite", { to: to, party: TV.party.code(), title: t, label: TV.party.label(t), wait: !!wait }).then(function () {
            TV.toast(T("Invitation sent to {names}", { names: names }));
            fastUntil = Date.now() + 5 * 60000; next(15000);
        }, function (e) { TV.toast(why(e)); });
    }
    function withFriends(fn) {
        ensure().then(fn, function () { TV.toast(avail === false ? T("Friends are not available yet.") : T("No connection to APL TV's server.")); });
    }
    // the player's menu: what plays now (the party's, if this screen is in one)
    function invitePlaying() {
        withFriends(function () {
            // the party of this screen, if it is the one playing here (another title now: a new party for it)
            var same = TV.party.active() && TV.party.playing(), what = same ? TV.party.title() : watchingNowAny();
            pick(what, function (to, names) {
                var go = same ? Promise.resolve() : TV.party.start({ quiet: true });
                go.then(function () { send(to, names, false); }, function () {});
            });
        });
    }
    function watchingNowAny() {
        try {
            var v = TV.osd.vodNow();
            if (v && v.item) return TV.party.label(TV.party.titleOf(v));
            var c = TV.osd.current();
            return c ? c.name : "";
        } catch (e) { return ""; }
    }
    // a title's page: the party starts paused at its minute, here and at the friends' (who are told it waits for them)
    function inviteFor(item, ep, pos) {
        withFriends(function () {
            var t = TV.party.titleOf({ item: item, ep: ep });
            pick(TV.party.label(t), function (to, names) {
                TV.party.startFor(item, ep, pos).then(function () { send(to, names, true); }, function () {});
            });
        });
    }
    // a channel of Live TV: it plays full screen, each one on the same channel of their own playlists
    function inviteChannel(ch) {
        withFriends(function () {
            pick(ch.name, function (to, names) {
                TV.party.startLive(ch, { quiet: true }).then(function () { send(to, names, false); }, function () {});
            });
        });
    }

    /* ---------- Add a Friend: the code typed, or (a TV) on the phone with the QR code ---------- */
    function typeCode(back) {
        TV.prompt({ title: T("Add a Friend"), message: T("Type the friend code your friend's APL TV shows in Settings > Friends."), label: T("Friend Code"),
            placeholder: "ABC 123", okLabel: T("Send Request"), onDone: function (v) { addCode(v, back); }, onCancel: function () { if (back) back(); } });
    }
    function addDialog(back) {
        withFriends(function () {
            if (TV.REAL_TYPE) { typeCode(back); return; }
            var box = el("div", "fadd"), qr = el("div", "fadd__qr"), done = false;
            box.appendChild(qr);
            box.appendChild(el("div", "fadd__mine", esc(T("Your friend code: {code}", { code: shown(st.me.code) }))));
            opened++; fastUntil = 0; next(15000);
            function end() { if (done) return; done = true; opened = Math.max(0, opened - 1); next(pace()); }
            call("ticket", {}).then(function (j) {
                if (!done) qr.appendChild(TV.qr.canvas(TV.account.server() + "/friend?t=" + encodeURIComponent(j.ticket), 300));
            }, function () { qr.style.display = "none"; });
            TV.alert({ title: T("Add a Friend"), message: T("Scan the code with your phone and type your friend's code there, or type it here with the remote."), node: box,
                buttons: [{ label: T("Type the Code"), run: function () { end(); typeCode(back); } }, { label: T("Done"), run: function () { end(); if (back) back(); } }],
                onCancel: function () { end(); if (back) back(); } });
        });
    }

    /* ---------- Settings > Friends (js/settings.js draws it: kit.push, kit.redraw) ---------- */
    function repaint() { if (kit && !modalOpen()) kit.redraw(T("Friends")); }
    function friendRows() {
        var rows = [], A = TV.account;
        if (!A.signedIn()) {
            rows.push({ label: T("Sign In"), acc: "chevron", icon: "person", desc: T("Friends need an APL TV account: sign in, then add your friends with their friend code."), run: function () { TV.setup.account(); } });
            return rows;
        }
        if (avail === false) {
            rows.push({ label: T("Not Available Yet"), desc: T("Friends are not ready yet on APL TV's server. Try again later."), run: function () { avail = null; ensure().then(repaint, repaint); } });
            return rows;
        }
        if (!st.me) { rows.push({ label: T("Loading…"), desc: "" }); return rows; }
        rows.push({ label: T("Your Friend Code"), value: shown(st.me.code), icon: "friends",
            desc: T("Give this code to your friends: on their APL TV, they go to Settings > Friends > Add a Friend and type it.") });
        rows.push({ label: T("Add a Friend"), acc: "chevron", icon: "plus", desc: T("Type your friend's code, or scan a code with your phone and type it there."), run: function () { addDialog(); } });
        if (st.asked.length) {
            rows.push({ section: T("Requests") });
            st.asked.forEach(function (a) {
                rows.push({ label: a.name, badge: badge(a, 34), value: T("Wants to Be Your Friend"), acc: "chevron", desc: T("Accept, and you see each other on APL TV and can watch together."),
                    run: function () { TV.menu(a.name, [{ label: T("Accept"), icon: "check", run: function () { answer(a, true); } }, { label: T("Decline"), icon: "close", run: function () { answer(a, false); } }]); } });
            });
        }
        var live = st.invites.filter(function (v) { return Date.now() - v.at < INVITE_MS; });
        if (live.length) {
            rows.push({ section: T("Invitations") });
            live.forEach(function (v) {
                rows.push({ label: inviteText(v), badge: badge(v.from, 34), acc: "chevron", desc: T("Join, and the title plays here at the same moment as your friend."),
                    run: function () { TV.menu(v.from.name, [{ label: T("Join"), icon: "play", run: function () { joinInvite(v); } }, { label: T("Not Now"), icon: "close", run: function () { reply(v, "declined"); repaint(); } }]); } });
            });
        }
        rows.push({ section: T("Your Friends") });
        if (!st.friends.length) rows.push({ label: T("No Friends Yet"), desc: T("Add a friend with their friend code, or give them yours.") });
        st.friends.forEach(function (f) {
            rows.push({ label: f.name, badge: badge(f, 34, f.online), value: f.online ? (f.watching ? T("Watching {title}", { title: f.watching }) : T("Online")) : "", acc: "chevron",
                desc: f.online ? T("On APL TV now.") : T("Not on APL TV now."),
                run: function () {
                    TV.menu(f.name, [{ label: T("Remove Friend"), icon: "trash", danger: true, run: function () {
                        TV.alert({ title: T("Remove {name}?", { name: f.name }), message: T("{name} is taken off your friends, and you off theirs.", { name: f.name }),
                            buttons: [{ label: T("Cancel") }, { label: T("Remove"), danger: true, run: function () {
                                st.friends = st.friends.filter(function (x) { return x.id !== f.id; }); repaint();
                                call("remove", { id: f.id }).then(function () { poll(false); }, function (e) { TV.toast(why(e)); });
                            } }] });
                    } }]);
                } });
        });
        if (st.sent.length) {
            rows.push({ section: T("Waiting for an Answer") });
            st.sent.forEach(function (f) {
                rows.push({ label: f.name, badge: badge(f, 34), value: T("Request Sent"), acc: "chevron", desc: T("Your friend has not answered yet."),
                    run: function () { TV.menu(f.name, [{ label: T("Cancel Request"), icon: "close", run: function () { call("remove", { id: f.id }).then(function () { poll(false); }, function (e) { TV.toast(why(e)); }); } }]); } });
            });
        }
        rows.push({ section: T("Privacy") });
        rows.push({ label: T("Show What I Watch to Friends"), value: st.me.share ? T("On") : T("Off"),
            desc: T("Your friends see the title you are watching while you watch it. Off: they only see that you are on APL TV."),
            run: function () {
                var on = !st.me.share;
                st.me.share = on; repaint();
                call("share", { on: on }).then(function () { poll(false); }, function (e) { st.me.share = !on; repaint(); TV.toast(why(e)); });
            } });
        return rows;
    }
    function page(k) {
        kit = k;
        // a phone: Android 13 and later ask once before showing APL TV's notifications
        try { if (TV.ANDROID && TV.TOUCH && global.APLAndroid.notifyAsk) global.APLAndroid.notifyAsk(); } catch (e) {}
        var first = !opened;
        opened++;
        if (first) { if (st.me) kick(false); else ensure().then(repaint, repaint); next(15000); }
        var p = { title: T("Friends"), icon: "friends", desc: T("Your friends on APL TV: who is on now, and invitations to watch together. Each one plays from their own playlists."),
                  rows: friendRows(), rebuild: function () { var n = { title: p.title, icon: p.icon, desc: p.desc, rows: friendRows(), rebuild: p.rebuild, onLeave: p.onLeave }; return n; },
                  onLeave: function () {
                      opened = Math.max(0, opened - 1);
                      // no friend yet: the code was perhaps just given, their request comes in the next minutes
                      if (st.me && !st.friends.length) fastUntil = Math.max(fastUntil, Date.now() + 10 * 60000);
                      next(pace());
                  } };
        return p;
    }
    function count() { return st.asked.length + st.invites.length; }

    // the start: one look, without making anything (a profile that never opened Friends has no card)
    setTimeout(function () {
        var off = +TV.load("friendsOff", 0) || 0;
        if (off && Date.now() - off < OFF_MS) { avail = false; return; }
        if (ready()) poll(true);
    }, 9000);
    // signed in, out, or to another account (the account says it changed after each sync too: nothing then)
    function who() { return TV.account.signedIn() ? TV.account.email() : ""; }
    var whoWas = TV.account ? who() : "";
    if (TV.account && TV.account.onChange) TV.account.onChange(function () {
        var w = who();
        if (w === whoWas) return;
        whoWas = w; st = blank(); seeded = false; denied = false; next(0);
        if (w) setTimeout(function () { if (!busy) poll(true); }, 3000);
        repaint();
    });

    TV.friends = {
        // Settings > Friends, Who's Watching: shown for a grown-up profile (signed out: Friends says what it needs)
        shown: function () { return !!TV.account && !kid(); },
        can: function () { return ready(); },
        canInvite: function () { return ready() && avail === true && st.friends.length > 0; },
        row: function (k) {
            kit = k;
            var n = count();
            return { label: T("Friends"), acc: "chevron", icon: "friends", value: n ? T("{n} New", { n: n }) : st.friends.length ? String(st.friends.length) : "",
                desc: T("Add your friends, see who is on APL TV, and invite them to watch with you."), run: function () { k.push(page(k)); } };
        },
        page: page, whoLabel: function () { var n = count(); return n ? T("Friends") + " · " + n : T("Friends"); },
        // the player's menu (js/osd.js): reactions in a party, and inviting friends to what plays
        playerItems: function () {
            var l = [];
            if (TV.reactions && TV.party.active() && TV.party.canSay() && TV.party.playing()) l.push({ label: T("Reactions and Messages"), icon: "smile", run: function () { TV.reactions.open(); } });
            if (ready()) l.push({ label: T("Watch With a Friend"), icon: "friends", run: invitePlaying });
            return l;
        },
        inviteFor: inviteFor, inviteChannel: inviteChannel, add: addDialog,
        list: function () { return ready() ? st.friends.slice() : []; },              // (2.5) js/league.js: friends asked to a league
        // a profile deleted (js/ui.js): its card goes from the server, and from its friends' lists
        forget: function (id) { if (TV.account && TV.account.signedIn() && avail !== false) TV.account.call("/v1/friends/forget", { body: { pid: id } }).catch(function () {}); },
        look: function () { return poll(false); },
        debug: function () { return { avail: avail, denied: denied, me: st.me, friends: st.friends.length, asked: st.asked.length, sent: st.sent.length, invites: st.invites.length, next: pace(), opened: opened }; }
    };
})(window);

/* ============================================================
   settings.js: Settings, in APL Launcher's split view (a large icon and
   what the row does on the left, pill rows on the right).
   - Playlists: yours (channels, movies, series counted, Xtream end date),
     add one from your phone (QR code) or with the remote, rename, guide
     address, refresh, delete.
   - Playback, Display, TV guide, About.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data;
    var root, heroIcon, heroDesc, listWrap, listEl, ptitle, nav, pages = [], visible = false, pollTimer = null;
    /* (2.1) A phone, upright: Settings as an iPhone's. A page's name in big letters at its top, rows in rounded groups,
       what each row does written under it, a green switch for what turns on and off (it said On or Off, and a tap
       changed it with nothing to see), the first page a short list of categories, a form's fields typed in place. */
    function phoneLook() { return !!TV.PORTRAIT; }
    function switches() { return !!(TV.PORTRAIT || TV.TOUCH); }

    function build() {
        root = TV.$("v-settings");
        root.innerHTML = "";
        var hero = el("div", "sheet__hero");
        heroIcon = el("div", "sheet__icon");
        heroDesc = el("div", "sheet__desc");
        hero.appendChild(heroIcon); hero.appendChild(heroDesc);
        listWrap = el("div", "sheet__listwrap");
        listEl = el("div", "sheet__list");
        listWrap.appendChild(listEl);
        ptitle = el("div", "sheet__ptitle");
        root.appendChild(ptitle); root.appendChild(hero); root.appendChild(listWrap);
    }

    /* ---------- pages ---------- */
    function fmtCount(src) {
        if (src.off) return T("Off");
        var ld = D.loadingOf && D.loadingOf(src.id);
        if (ld && ld.share) return T("Loading {p} %", { p: Math.round(ld.share * 100) });
        if (src.type === "stremio" && !src.error) return T("{n} addons", { n: (src.addons || []).length });
        if (src.error) return T("Error");
        var c = src.counts;
        if (!c) return T("Not loaded");
        var bits = [];
        if (c.live) bits.push(c.live === 1 ? T("1 channel") : T("{n} channels", { n: c.live.toLocaleString(TV.locale) }));
        if (c.movies) bits.push(c.movies === 1 ? T("1 movie") : T("{n} movies", { n: c.movies.toLocaleString(TV.locale) }));
        if (c.series) bits.push(c.series === 1 ? T("1 series") : T("{n} series", { n: c.series.toLocaleString(TV.locale) }));
        // (2.4.2) more than this device holds: the newest in memory, the others read when a category or Search asks (js/data.js)
        var cap = D.cappedOf && D.cappedOf(src.id);
        if (cap) bits.push(T("{n} in memory, the rest on demand", { n: cap.kept.toLocaleString(TV.locale) }));
        return bits.join(" · ") || T("Empty");
    }
    function toggleRow(label, key, desc, after) {
        return { label: label, value: TV.pref(key) ? T("On") : T("Off"), desc: desc, run: function () { TV.setPref(key, !TV.pref(key)); if (after) after(); redraw(); } };
    }
    var cacheSize = null;           // (2.4, #136) the Picture Cache's size, read once Settings shows it
    // (2.1.3, #114 #116) a setting each profile has its own (js/core.js PER_PREF): said under it when there are several
    function ownDesc(desc) { return TV.profiles.visible().length > 1 ? desc + " " + T("For this profile.") : desc; }
    /* (2.1) the first page on a phone: your account and your playlists as they are, the rest a category each, its rows
       on its own page (90 rows one under the other before). No coloured icons: no icon at all in a phone's rows */
    var CATS = [["Playback", "play"], ["Display", "eye"], ["TV Guide", "calendar"], ["Movie and Series Information", "film"],
                ["Voice", "speaker"], ["Profiles", "person"], ["Privacy", "lock"], ["Updates", "download"], ["About", "info"]];
    function catOf(name) { for (var i = 0; i < CATS.length; i++) if (T(CATS[i][0]) === name) return CATS[i]; return null; }
    /* (2.4.7, #84) the same on a TV, as in the Apple TV's own Settings: the list had grown past a hundred rows. All of it on
       one page again: Settings > Display > All Settings on One Page */
    function catDesc(n) {
        return n === "Playback" ? (TV.NO_HELPER ? T("Languages, subtitles, live TV, previews and the remote's buttons.") : T("Languages, subtitles, live TV, previews, recordings and the remote's buttons."))
             : n === "Display" ? T("The colors, the text size, Home, the tabs and the language of APL TV.")
             : n === "TV Guide" ? T("The programs, your own guides, the channels' logos and your reminders.")
             : n === "Movie and Series Information" ? T("Synopses, ratings, age ratings and suggestions.") : "";
    }
    function phoneRoot(rows, PH) {
        var out = [], cat = null, cats = [];
        rows.forEach(function (r) {
            if (r.section) { cat = catOf(r.section); if (cat) { if (cats.indexOf(cat) < 0) cats.push(cat); return; } out.push(r); return; }
            if (!cat) out.push(r);
        });
        out = grouped(out);                              // (2.5) My Cinema: one row for the passport and the tickets
        out.push({ section: PH ? "" : T("Settings") });
        cats.forEach(function (c) {
            out.push({ label: T(c[0]), acc: "chevron", icon: c[1], desc: PH ? "" : catDesc(c[0]), run: function () { push(catPage(T(c[0]))); } });
        });
        return out;
    }
    function catPage(name) {
        var all = mainPage().rows, rows = [], on = false;
        all.forEach(function (r) { if (r.section) { on = r.section === name; return; } if (on) rows.push(r); });
        var c = catOf(name);
        return { title: name, icon: c ? c[1] : "gear", rows: grouped(rows), rebuild: function () { return catPage(name); } };
    }
    /* (2.4.7, #171) In Playback and Display, the rows that go together open a page of their own: the languages and the
       subtitles, live TV, the trailers, sports, what is hidden. Named as the rows are; All Settings on One Page keeps them
       where they were */
    function groupsOf() {
        return [
            { id: "lang", label: T("Languages and Subtitles"), icon: "cc", desc: T("The language of the sound and of the subtitles, and how they look."),
              has: ["Audio Language", "Second Audio Language", "Subtitles", "Second Subtitle Language", "Two Subtitles at Once", "Subtitles When Going Back", "Subtitles Without [Sounds]", "Automatic Subtitle Timing", "Subtitle Style", "My Words"] },
            { id: "cinema", label: T("My Cinema"), icon: "film", desc: T("Your passport, with the countries, the decades and the people of what you watched, and the tickets of your shows."),
              has: ["Cinema Passport", "Your Year", "My Tickets"] },
            { id: "live", label: T("Live TV"), icon: "tv", desc: TV.NO_HELPER ? T("The order and the names of the channels, the preview, the stream's format.") : T("The order and the names of the channels, the preview, pausing live TV, the stream's format."),
              has: ["Categories in Live TV", "Channels in Live TV", "Channel Numbers", "Automatic Preview", "Keep Playing in the Channel List", "Up Arrow: Next Channel", "Keep the Channel in the Guide", "Sort the Categories", "Tidy the Names", "Group HD, FHD and 4K", "Channel Order", "Stop Live TV When Idle",
                    "Pause Live TV (Timeshift)", "Automatic Timeshift", "Live Stream Format", "Live Buffer"] },
            { id: "trailers", label: T("Trailers"), icon: "film", desc: T("The trailer behind a movie or a series: when it starts, its sound, the whole screen."),
              has: ["Trailers on Home", "Trailers in APL TV", "Trailer Previews", "Preview Delay", "Preview Sound", "Full-Screen Trailers"] },
            { id: "sports", label: T("Sports"), icon: "star", desc: T("Your sports channels and competitions, the scores, the reminders."),
              has: ["Hide Scores", "Sports Channels", "Countries First", "Sports Competitions", "Sports Tab", "Scores Over the Video", "Reminder Before a Match", "Stadium Mode", "Radio Commentary", "Couch Cup"] },
            { id: "hidden", label: T("Hidden Content"), icon: "eyeOff", desc: T("What you hid, to bring it back: countries, categories, themes, titles, channels, adult content."),
              has: ["Adult Content", "Countries and Categories", "Hidden Themes", "Hidden Words", "Hidden Titles", "Hidden Channels"] }
        ];
    }
    function inGroup(g, r) { return g.has.some(function (l) { return T(l) === r.label; }); }
    function grouped(rows) {
        var out = [], gs = groupsOf(), done = {};
        rows.forEach(function (r) {
            var g = gs.filter(function (x) { return inGroup(x, r); })[0];
            // a group with a single row here (a phone, a browser): the row itself
            // (3.2, #219) but for the trailers of a box with little memory: turned on, their other choices come, on the same page
            if (!g || rows.filter(function (x) { return inGroup(g, x); }).length < (g.id === "trailers" && TV.YT_TIGHT && !TV.SMALL ? 1 : 2)) { out.push(r); return; }
            if (done[g.id]) return;
            done[g.id] = 1;
            out.push({ label: g.label, icon: g.icon, acc: "chevron", desc: g.desc, run: function () { push(groupPageOf(g.id)); } });
        });
        return out;
    }
    function groupPageOf(id) {
        var g = groupsOf().filter(function (x) { return x.id === id; })[0];
        return { title: g.label, icon: g.icon, desc: g.desc, rows: mainPage().rows.filter(function (r) { return !r.section && inGroup(g, r); }), rebuild: function () { return groupPageOf(id); } };
    }
    function typeLabel(s) {
        return s.type === "debrid" ? T("Debrid Service") : s.type === "folder" ? (s.usb ? T("USB Drive") : T("On this device")) : s.type === "xtream" ? T("Xtream account") : s.type === "stalker" ? T("Stalker Portal (MAG)") : s.type === "plex" ? T("Plex server") :
               s.type === "stremio" ? (s.local && !s.authKey ? T("Stremio addons, no account") : T("Stremio account")) : s.type === "free" ? T("Free of rights, from Wikidata") :
               s.type === "jellyfin" ? (s.kind === "emby" ? T("Emby server") : T("Jellyfin server")) : T("M3U playlist");
    }
    function ownLibrary(s) { return s.type === "jellyfin" || s.type === "plex" || s.type === "stremio" || s.type === "free" || s.type === "folder"; }
    function typeIcon(s) { return s.type === "debrid" ? "cloud" : s.type === "folder" ? "folder" : s.type === "m3u" ? "list" : ownLibrary(s) ? "film" : "link"; }
    /* (2.4.9, #172) A kids profile: what Settings shows there. Its Home and its look, kept on its profile, and the way to
       another profile (a grown-up's asks its code). No playlist, no account, nothing that changes the others' screens.
       asKid: as the profile was when Settings opened (a grown-up who has just made this one a kids profile stays here) */
    var asKid = false;
    /* (3.3, #219, asked by Upper2810) Every setting on a kids profile too, behind the grown-up's code: Settings as on the
       other profiles, for this one, until you leave the page (10 minutes at most) */
    var allUntil = 0;
    function openAll() { TV.family.grown(T("Type the code to open all the settings."), function () { asKid = false; allUntil = Date.now() + 10 * 60000; pages = [mainPage()]; redraw(0); }); }
    function shutAll() { if (allUntil) { allUntil = 0; asKid = TV.profiles.isKid(); pages = []; } }
    function kidPage() {
        return { title: T("My Space"), icon: "star", desc: T("Your Home, your colors and your cards. The rest asks for a grown-up's code."), rebuild: kidPage, rows: [
            { label: T("Home"), acc: "chevron", icon: "grid", desc: T("Show, hide, move and rename the rows of your Home."), run: function () { push(homePage()); } },
            { label: T("Appearance"), acc: "chevron", icon: "star", desc: T("Your colors and your cards."), run: function () { push(TV.look.page(push, choose, redraw, true)); } },
            { label: T("Profile Picture"), acc: "chevron", icon: "person", value: TV.faceName(TV.profiles.current()), desc: T("The picture of your profile."),
              run: function () { TV.pickFace({ p: TV.profiles.current(), photo: false, onPick: function (x) { TV.profiles.update(TV.profiles.current().id, { pic: x }); if (TV.paintProfile) TV.paintProfile(); redraw(); } }); } },
            { label: T("Change Profile"), acc: "chevron", icon: "restart", value: TV.profiles.current().name || T("Me"), desc: T("Another person on this screen."), run: function () { TV.askWho(true); } }
        ].concat((TV.family && TV.family.kidRow()) || [], TV.passport ? [TV.passport.row()] : [], TV.year ? [TV.year.row()] : [],
            TV.family && TV.family.grown ? [{ label: T("All Settings"), acc: "chevron", icon: "lock", desc: T("Every setting, as on a grown-up's profile. It asks for the grown-up's code."), run: openAll }] : []) };       // (2.5) js/family.js, js/passport.js
    }
    function whenLabel(t) { return new Date(t).toLocaleString(TV.locale, { weekday: "short", hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" }); }
    function mainPage() {
        if (asKid) return kidPage();
        var rows = [];
        // (2.0) the account first, as on a phone: everything that follows a person from screen to screen
        if (TV.account) {
            var A = TV.account;
            rows.push(A.signedIn()
                ? { label: A.email(), value: syncedLabel(), acc: "chevron", icon: "person", desc: TV.pref("syncSources") ? T("Your APL TV account. Continue Watching, your history, favorites, My List, profiles, settings and playlists are the same on all your screens.") : T("Your APL TV account. Continue Watching, your history, favorites, My List, profiles and settings are the same on all your screens. Your playlists stay on each screen, unless you turn on Sync Playlists and Accounts."), run: function () { push(accountPage()); } }
                : { label: T("APL TV Account"), value: T("Not Signed In"), acc: "chevron", icon: "person", desc: T("Sign in, and Continue Watching, your history, favorites and settings follow you on all your screens: start on the TV, go on on your phone."), run: function () { push(accountPage()); } });
        }
        // (2.3) js/friends.js: friends of this profile, just under the account
        if (TV.friends && TV.friends.shown()) rows.push(TV.friends.row(friendsKit));
        // (2.5) js/downloads.js: what is kept on this device (a phone, a tablet, a computer), only with a server of your own
        if (TV.downloads && TV.downloads.can() && (TV.downloads.shown() || D.sources().some(function (s) { return s.type === "jellyfin" || s.type === "plex"; }))) rows.push(TV.downloads.row());
        // (2.6) js/ask.js: a sentence said or typed
        if (TV.ask && TV.ask.can()) rows.push({ label: T("Ask APL TV"), acc: "chevron", icon: "ask", desc: T("Say what you want to watch, what to change, or what does not work."), run: function () { TV.ask.open(); } });
        // (2.0) Trakt, for this profile: the watchlist, the history, what you watch (js/trakt.js)
        if (TV.trakt) {
            var K = TV.trakt, ku = K.user();
            rows.push({ label: "Trakt", value: K.linked() ? (ku ? ku.name || ku.username : T("Linked")) : T("Not Linked"), acc: "chevron", icon: "link",
                desc: T("Your Trakt watchlist becomes My List, what you watch goes to your Trakt history, and what you watched elsewhere gets its tick here."), run: function () { push(traktPage()); } });
        }
        // (2.5) js/passport.js, js/showtime.js: what is left of the movies you watched, one page of their own (groupsOf)
        if (TV.passport) rows.push(TV.passport.row());
        if (TV.year) rows.push(TV.year.row());                    // (3.0) js/year.js
        var tk = TV.showtime && TV.showtime.row(); if (tk) rows.push(tk);
        // (2.0, n°128) everything of this screen to a new one, playlists included
        if (TV.account && TV.account.moveOut) rows.push({ label: T("Move to Another Screen"), acc: "chevron", icon: "tv",
            desc: T("A new TV: your playlists, profiles, lists and settings go to it with a code, in a minute."), run: function () { push(movePage()); } });
        // (2.3) a phone signed in: its Remote for the TV of the account (js/remote.js)
        if (TV.remote && TV.remote.can()) rows.push({ label: T("Remote"), acc: "chevron", icon: "remote",
            desc: T("This phone as the remote of APL TV on your TV: arrows, OK, Back, play and pause, the channels, and typing."), run: function () { TV.remote.open(); } });
        rows.push({ section: T("Playlists") });
        D.sources().forEach(function (s) {
            rows.push({ label: s.name, value: fmtCount(s), acc: "chevron", icon: typeIcon(s),
                desc: typeLabel(s) + (D.forProfile(s) ? "" : "\n" + T("Not on this profile: Manage Profiles > Playlists.")) + (s.error ? "\n" + s.error : "") + (s.at ? "\n" + T("Updated {d}", { d: new Date(s.at).toLocaleString(TV.locale) }) : "") +
                      (s.account && s.account.exp ? "\n" + T("Subscription ends {d}", { d: new Date(s.account.exp).toLocaleDateString(TV.locale) }) : ""),
                run: function () { push(sourcePage(s.id)); } });
        });
        // (iPhone 08/12) not on a phone itself: its own menus rename, hide and group (OK held on a channel)
        if (D.sources().length && !TV.PHONE && TV.HELPED) rows.push({ label: T("Edit on Your Phone"), acc: "chevron", icon: "phone", desc: T("Hide and order your categories, make your groups of channels, order your favorites, rename or hide channels on your phone, then send it all to the TV."),
            run: function () { push(editPhonePage()); } });
        // (2.4, #133) js/safety.js: the copies of your favorites and hidden categories kept on the screen
        if (TV.safety && D.sources().length) rows.push({ label: T("Restore Favorites and Hidden Categories"), acc: "chevron", icon: "recall",
            desc: T("Your favorites, their order, hidden categories and groups as they were on an earlier day. APL TV keeps a copy each day, and before a sync or the phone changes them."),
            run: function () { TV.safety.choose(redraw); } });
        // (2.0, n°7) js/party.js
        if (TV.party) rows.push({ label: T("Watch Together"), acc: "chevron", icon: "person", value: TV.party.active() ? TV.party.code() : "",
            desc: T("With friends, each on their own APL TV at the same moment, or here in front of this one: choose a movie together, talk, a poster at the door."),
            run: function () { push(partyPage()); } });
        rows.push({ label: T("Add a Playlist"), acc: "chevron", icon: "plus", desc: T("Your M3U playlist, your Xtream account, a Stalker portal, or your own media server (Jellyfin, Emby, Plex)."), run: function () { push(addPage()); } });
        // (2.0) the addons, in sight: their page, or how to start with them
        var st = stremioSrc(), sts = D.sources().filter(function (x) { return x.type === "stremio"; }), nAll = 0;
        sts.forEach(function (x) { nAll += (x.addons || []).length; });
        // (2.5, #84) a Stremio account and a list without one (your Nuvio account's addons): which one, both counted
        rows.push({ label: T("Addons"), value: sts.length > 1 ? String(nAll) : st ? String((st.addons || []).length) : T("None"), acc: "chevron", icon: "grid",
            desc: T("Catalogs, streams and subtitles from the same addons as Stremio and Nuvio. No account needed."),
            run: function () {
                if (sts.length > 1) TV.menu(T("Addons"), sts.map(function (x) { return { label: x.name, sub: T("{n} addons", { n: (x.addons || []).length }), run: function () { push(addonsPage(x.id)); } }; }));
                else push(st ? addonsPage(st.id) : stremioGuidePage());
            } });
        // (2.4) js/nuvio.js: your Nuvio account and Nuvio's providers, next to the addons
        if (TV.nuvio) rows.push(TV.nuvio.row(nuvioKit));
        rows.push({ section: T("Playback") });
        // (2.4, #96, #122) js/external.js: another player of this screen (VLC, MX Player, mpv…), where there is one
        var extRow = TV.external && TV.external.row(redraw);
        if (extRow) rows.push(extRow);
        rows.push(toggleRow(T("Automatic Preview"), "autoPreview", T("In Live TV, staying on a channel plays it behind the list. Off: a channel only plays when you press OK.")));
        // (2.4.9, #177)
        rows.push(toggleRow(T("Keep Playing in the Channel List"), "liveKeep", T("Back from full screen, the channel goes on behind the list of channels. Off: it stops at once, picture and sound, until you press OK on a channel.")));
        // (iPhone 08/12) a phone: the featured title's trailer at the top of Home (js/home.js), on unless turned off
        if (TV.PHONE) rows.push({ label: T("Trailers on Home"), value: TV.pref("homeTrailers") !== false ? T("On") : T("Off"),
            desc: T("On a phone, the featured title's trailer plays at the top of Home, without sound until you turn it on."),
            run: function () { TV.setPref("homeTrailers", TV.pref("homeTrailers") === false); redraw(); } });
        /* (2.4.2, #154) js/preview.js: the trailer of the title you stay on, behind the page (a TV, a computer, a tablet on its
           side), off at first; its delay and its sound once it is on */
        // (3.2, #219) a box with little memory: said here, with the choice (js/core.js TV.ytRoom); nothing below it does anything until then
        if (TV.YT_TIGHT && !TV.SMALL) rows.push(toggleRow(T("Trailers in APL TV"), "ytTight", !TV.pref("ytTight") && TV.load("ytClosed", 0) ? T("APL TV closed during a trailer on this screen. Leave this off: trailers open in YouTube.") :
            T("This screen has little memory: trailers open in YouTube and don't start by themselves. On: they play in APL TV, which may close if memory runs out.")));
        if (TV.preview && !TV.PORTRAIT && (TV.ytRoom() || TV.SMALL)) {
            rows.push(toggleRow(T("Trailer Previews"), "trailerPreviews", T("When you stay on a movie or a series, its trailer plays in the picture behind it, as on Netflix, and stops as soon as you move. Not with Light Mode.")));
            var delayRow = choiceRow(T("Preview Delay"), "previewDelay", [0, 1, 2, 3, 5, 10].map(function (n) { return [n, n > 1 ? T("{n} seconds", { n: n }) : n ? T("1 second") : T("Right Away")]; }), T("How long a title stays highlighted before its trailer starts."));
            if (TV.pref("trailerPreviews")) {
                rows.push(delayRow);
                rows.push(choiceRow(T("Preview Sound"), "previewSound", [["off", T("Muted")], ["on", T("On")]]));
                rows.push(toggleRow(T("Full-Screen Trailers"), "previewFull", T("After a few seconds without the remote, the page steps aside and the trailer fills the screen. Any key brings the page back.")));
            // (3.0) the trailers inside the opening cards (js/opencard.js) have the same choice
            } else if (TV.openCard && TV.openCard.wanted()) rows.push(delayRow, choiceRow(T("Preview Sound"), "previewSound", [["off", T("Muted")], ["on", T("On")]]));
        }
        var bmRow = TV.beforeMovie && TV.beforeMovie.row(choiceRow); if (bmRow) rows.push(bmRow);          // (3.1, #197) Showtime's trailers
        if (TV.rec && TV.HELPED) rows.push({ label: T("Recordings"), acc: "chevron", icon: "rec", desc: T("Channels recorded to a USB drive plugged into the screen: now, or a program of the guide (OK held on it). The screen stays on while it records."),
            run: function () { TV.rec.refresh().then(function () { push(recordingsPage()); }); } });
        // (iPhone 08/12) no remote on a phone: there it only turned the swipe the other way
        if (!TV.PHONE) rows.push(toggleRow(T("Up Arrow: Next Channel"), "zapUpNext", T("While a channel plays, Up goes to the next channel and Down to the previous one, as on many TV remotes. Off: Up goes up the list. CH+ and CH- always go to the next and the previous channel.")));
        // (2.4, #84) js/remotekeys.js: the colour keys and the other free keys of the remote (a TV's remote only)
        if (TV.remoteKeys && TV.remoteKeys.can()) rows.push({ label: T("Remote Buttons"), acc: "chevron", icon: "remote",
            desc: TV.WEBOS ? T("What the color keys of your remote do: a tab, Search, the previous channel, the categories.") : T("What the color keys and the other free keys of your remote do: a tab, Search, the previous channel, the categories."),
            run: function () { push(TV.remoteKeys.page(redraw)); } });
        rows.push(toggleRow(T("Keep the Channel in the Guide"), "guideKeep", T("In the TV Guide, the channel you were watching keeps playing behind it while you look at the others. OK changes the channel.")));
        // (3.6, #222 #223) js/catcol.js; a phone has no room for the column (3.6.2: a foldable open or a tablet has)
        if (TV.catCol.can()) rows.push(choiceRow(T("Categories in Live TV"), "catsPlace", [["top", T("Row at the Top")], ["left", T("Column on the Left")]],
            T("In Live TV and the TV Guide. Column on the left: every category in sight beside the channels; Left or Back goes to it.")));
        // (3.6.2, #239) js/live.js layGrid
        if (!TV.PORTRAIT) rows.push(choiceRow(T("Channels in Live TV"), "liveLook", [["row", T("One Row")], ["list", T("List")], ["grid", T("Large Pictures")]],
            T("List: one under the other, long names read whole, the picture beside them. Large Pictures: a wall of channels, each with the picture of what is on now.")));
        // (3.6, #223)
        rows.push({ label: T("Channel Numbers"), value: TV.pref("chanNums") === false ? T("Off") : T("On"), desc: T("Off: a channel's logo and name only. The digits of your remote still go to it."),
            run: function () { TV.setPref("chanNums", TV.pref("chanNums") === false); redraw(); } });
        rows.push(toggleRow(T("Sort the Categories"), "tidyCats", T("Your screen's language first, adult ones last. Off: the order of your playlist."), function () { D.rebuild(); }));
        rows.push(toggleRow(T("Tidy the Names"), "tidyNames", T("Country and quality tags (FR|, FHD, 4K…) taken out of the names. Off: the names of your playlist."), function () { D.rebuild(); }));
        rows.push(toggleRow(T("Group HD, FHD and 4K"), "mergeQuality", T("One line per channel, the best quality first. Hold OK on it to choose another."), function () { D.rebuild(); }));
        rows.push({ label: T("Channel Order"), value: TV.pref("chanOrder") === "az" ? T("A to Z") : T("Playlist Order"),
            desc: T("In Live TV, the TV Guide and your favorites. A to Z: by name. Playlist order: as your provider ordered them (and you, for your favorites and groups)."),
            run: function () { TV.setPref("chanOrder", TV.pref("chanOrder") === "az" ? "list" : "az"); D.rebuild(); redraw(); } });
        rows.push({ label: T("Audio Language"), value: langLabel(TV.pref("audioLang")), acc: "chevron", desc: ownDesc(T("The language movies and series start in, when the video has it.")),
            run: function () { choose(T("Audio Language"), "audioLang", [["auto", T("Screen Language")], ["orig", T("Original Version")]].concat(langChoices())); } });
        rows.push({ label: T("Second Audio Language"), value: langLabel(TV.pref("audioLang2")), acc: "chevron", desc: ownDesc(T("Used when the first language is not in the video.")),
            run: function () { choose(T("Second Audio Language"), "audioLang2", [["none", T("None")], ["orig", T("Original Version")]].concat(langChoices())); } });
        rows.push({ label: T("Subtitles"), value: langLabel(TV.pref("subLang"), true), acc: "chevron", desc: ownDesc(T("Automatic: subtitles in your language only when the sound is in another language.")),
            run: function () { choose(T("Subtitles"), "subLang", [["auto", T("Automatic")], ["off", T("Off")]].concat(langChoices())); } });
        rows.push({ label: T("Second Subtitle Language"), value: langLabel(TV.pref("subLang2"), true), acc: "chevron", desc: ownDesc(T("Used when the first subtitle language is not in the video.")),
            run: function () { choose(T("Second Subtitle Language"), "subLang2", [["off", T("None")]].concat(langChoices())); } });
        if (TV.learn) rows.push(TV.learn.row());
        // (2.6) js/thememusic.js: only with a Jellyfin, Emby or Plex server
        if (TV.themeMusic && TV.themeMusic.can()) rows.push(TV.supporter && TV.supporter() ? toggleRow(T("Theme Music"), "themeMusic", T("The page of a series plays its music, softly, when your Jellyfin, Emby or Plex server has it."))
            : { label: T("Theme Music"), icon: "lock", acc: "chevron", desc: T("The page of a series plays its music, softly, when your Jellyfin, Emby or Plex server has it."), run: function () { TV.becomeSupporter(T("Theme music"), redraw); } });
        // (2.6) js/subtools.js, js/osd.js sayAgain
        rows.push(toggleRow(T("Subtitles When Going Back"), "subBack", T("Go back a few seconds in a movie or an episode, and those seconds play again with their subtitles. Then they go away.")));
        rows.push(toggleRow(T("Subtitles Without [Sounds]"), "subNeat", T("Only what is said: no [door slams], no (tense music), no name before a line. For the subtitles APL TV draws.")));
        var syncOn = !!(TV.supporter && TV.supporter());
        rows.push(syncOn ? toggleRow(T("Automatic Subtitle Timing"), "subSync", T("Subtitles found online that come too early or too late are set in time by themselves, from the video's own lines."))
            : { label: T("Automatic Subtitle Timing"), icon: "lock", acc: "chevron", desc: T("Subtitles found online that come too early or too late are set in time by themselves, from the video's own lines."),
                run: function () { TV.becomeSupporter(T("Automatic subtitle timing"), redraw); } });
        rows.push(toggleRow(T("Two Subtitles at Once"), "subDual", T("For two people watching together: the video's own subtitles stay on when you choose OpenSubtitles', and show above them. In the player: Subtitles, choose both.")));
        rows.push({ label: T("Subtitle Style"), acc: "chevron", icon: "cc", desc: ownDesc(T("Size, color, background and position of the subtitles.")), run: function () { push(subStylePage()); } });
        // (2.0) a channel when APL TV opens
        var lastCh = D.channel(TV.pref("lastChannel")), sp = TV.pref("startPlay"), spCh = sp && sp !== "last" ? D.channel(sp) : null,
            pages = TV.shell.pages(), spTab = /^tab:/.test(sp || "") ? pages.filter(function (t) { return "tab:" + t.id === sp; })[0] : null;          // (3.6.2, #223)
        var spIt = /^title:/.test(sp || "") ? D.titleById(sp.slice(6)) : null;          // (3.8.1, #223)
        rows.push({ label: T("When APL TV Opens"), value: !sp ? T("The Last Page") : sp === "resume" ? T("Where You Left Off") : sp === "last" ? T("The Last Channel") : spTab ? spTab.label : spIt ? spIt.title || spIt.name : (spCh ? spCh.name : T("The Last Page")), acc: "chevron",
            desc: sp === "resume" ? T("The movie, the episode, the channel or the video you were watching goes on by itself, at the minute you stopped. Nothing to go on with: the page you left, Live TV and the TV Guide too.") :
                T("The page you left or always the same one, or a channel playing at once: the last one you watched, or always the same."),
            run: function () {
                var l = [["", T("The Last Page")], ["resume", T("Where You Left Off")], ["last", T("The Last Channel")]];
                if (spIt) l.push([sp, T("Always {name}", { name: spIt.title || spIt.name })]);
                if (lastCh) l.push([lastCh.id, T("Always {name}", { name: lastCh.name })]);
                if (spCh && (!lastCh || spCh.id !== lastCh.id)) l.push([spCh.id, T("Always {name}", { name: spCh.name })]);
                choose(T("When APL TV Opens"), "startPlay", l.concat(pages.map(function (t) { return ["tab:" + t.id, T("Always {name}", { name: t.label })]; }), [["@title", T("A Movie or a Series…")]]), function () {
                    if (TV.pref("startPlay") !== "@title") return;
                    TV.setPref("startPlay", sp || "");
                    startTitle();
                });
            } });
        rows.push(toggleRow(T("Pick Up Where You Left Off"), "resumePrompt", T("When APL TV opens, it offers the movie or episode you were watching at the minute you stopped, or the last channel.")));
        rows.push({ label: T("Skip Intros"), value: { button: T("Show a Button"), auto: T("Automatic"), off: T("Off") }[TV.pref("skipIntro")] || T("Show a Button"), acc: "chevron",
            desc: T("Intros and recaps of episodes, from IntroDB (timestamps shared by viewers): a Skip Intro button, or skipped by themselves."),
            run: function () { choose(T("Skip Intros"), "skipIntro", [["button", T("Show a Button")], ["auto", T("Automatic")], ["off", T("Off")]]); } });
        // (2.0) IMAX, 70 mm, Dolby Vision and Atmos first among a title's versions
        rows.push(toggleRow(T("Quality Beside the Title"), "qualityMarks", T("In the player: the picture, HDR and sound that really play now (4K, Dolby Vision, Atmos, the language, the bitrate), under the title.")));
        rows.push(toggleRow(T("Premium Formats First"), "premiumFirst", TV.TIZEN ? T("When a title has versions in IMAX, 70 mm, HDR10+ or Dolby Atmos, they come first. Samsung screens don't show Dolby Vision: those copies are not preferred here.")
            : T("When a title has versions in IMAX, 70 mm, Dolby Vision, HDR10+ or Dolby Atmos, they come first.")));
        // (2.6, asked on Reddit) a title both your playlists and your addons have: whose copy Play starts (js/data.js versionScore)
        if (TV.stremio && TV.stremio.account() && TV.data.sources().some(function (x) { return x.type !== "stremio" && !x.off; }))
            rows.push(choiceRow(T("Playlists or Addons First"), "playFirst", [["", T("Your Playlists")], ["addons", T("Your Addons")]],
                T("When a movie or a series is in your playlists and in your addons, Play starts the one you choose here. The others stay in Versions."), TV.data.reRank));
        /* (2.1.3, asked on Reddit) H.265 (HEVC), AV1 or H.264 first among a title's versions; one this screen cannot decode: last */
        var VC = [["auto", T("Automatic")], ["hevc", "H.265 (HEVC)"], ["av1", "AV1"], ["h264", "H.264"]];
        rows.push({ label: T("Video Format"), value: (VC.filter(function (x) { return x[0] === (TV.pref("videoCodec") || "auto"); })[0] || VC[0])[1], acc: "chevron",
            desc: T("When a title has versions in several formats, the one you choose comes first. This screen decodes: {list}.", { list: ["H.264"].concat(TV.codecPlays("HEVC") ? ["HEVC"] : [], TV.codecPlays("AV1") ? ["AV1"] : []).join(", ") }),
            run: function () { choose(T("Video Format"), "videoCodec", VC); } });
        // (2.2) Back sends the video into the corner instead of stopping it (js/osd.js cornerOnBack); not on a phone
        if (!TV.PHONE) rows.push(toggleRow(T("Back Keeps Playing"), "backToCorner", T("Back in the player keeps the movie or channel playing in a corner while you browse. Stop closes it. Off: Back stops it, as before.")));
        // (3.4, #224) Android's own small window, on a phone or a tablet (js/osd.js sysPip, Pip.java)
        if (TV.osd.sysCan()) rows.push(toggleRow(T("Picture in Picture"), "leavePip", T("When you leave APL TV during a video, it keeps playing in a small window over your other apps.")));
        rows.push({ label: T("Player Buttons"), acc: "chevron", desc: T("Show, hide and move the buttons of the player. A button shows when what plays has a use for it."), run: function () { push(buttonsPage()); } });
        // (3.5) js/osd.js skipSec
        rows.push(choiceRow(T("Skip Back and Forward"), "skipSec", [10, 15, 20, 30].map(function (n) { return [n, T("{n} seconds", { n: n })]; }), T("How far one press or a double tap goes in a movie, an episode or live TV you paused. Hold the arrow to go faster.")));
        // (2.5.5, #190) js/osd.js tickStay
        rows.push(choiceRow(T("Clock Over the Video"), "videoClock", [["", T("Off")], ["left", T("Top Left")], ["right", T("Top Right")]],
            T("A small dim clock that stays in a corner while a video plays full screen. It moves by a few pixels, so it never marks the screen.")));
        rows.push(toggleRow(T("Autoplay Next Episode"), "autoNext", T("Off: near the end of an episode, the next one is only offered (with the series' picture, never a spoiler).")));
        // (3.0, #208) js/osd.js autoNext
        if (TV.pref("autoNext")) rows.push({ label: T("Ask If You Are Still Watching"), value: TV.pref("stillAsk") === false ? T("Off") : T("On"), desc: T("After three episodes in a row without a key, the next one waits for your answer. Off: they go on by themselves."),
            run: function () { TV.setPref("stillAsk", TV.pref("stillAsk") === false); redraw(); } });
        // (3.0) js/opinions.js
        if (TV.opinions && !TV.profiles.isKid()) rows.push(choiceRow(T("Opinions"), "opinions", [["on", T("On")], ["react", T("Only Reactions")], ["off", T("Off")]],
            T("At the end of an episode or a movie: how it felt, in one press, and what people say about it. Only its title is sent, never who you are.")));
        // (2.3) js/idle.js: a channel left on for hours with nobody there
        rows.push(choiceRow(T("Stop Live TV When Idle"), "idleStop", [[0, T("Off")], [2, T("2 Hours")], [4, T("4 Hours")], [6, T("6 Hours")]],
            T("After this long without the remote, APL TV asks if you are still watching. No answer within a minute: the channel stops, which spares your connection and your screen.")));
        // (2.4, #84) LG: the screen turned off as well (webOS's own, as Screen Protection's Turn the Screen Off)
        if (TV.idle && TV.idle.screenOff && TV.idle.screenOff() && +TV.pref("idleStop")) rows.push(toggleRow(T("Turn the Screen Off Too"), "idleScreenOff",
            T("When live TV stops this way, the screen turns off as well, to save power. Any key turns it back on.")));
        // (2.5, #84) js/saver.js: a video paused, or nothing playing, that long without the remote: the screen off (LG), black elsewhere
        if (TV.saver && TV.saver.wake && !TV.WEB) rows.push(choiceRow(T("Turn the Screen Off When Idle"), "screenOffIdle",
            [[0, T("Off")]].concat([5, 10, 15, 30].map(function (n) { return [n, T("{n} Minutes", { n: n })]; }), [[60, T("1 Hour")]]),
            TV.saver.realOff ? T("When a video is paused or nothing plays for this long without the remote, the screen turns off to save power, as with the TV's own Screen Off. The sound and APL TV stay on, and any key turns the screen back on where you were.")
                : T("When a video is paused or nothing plays for this long without the remote, the screen goes black to save power (on an OLED screen its pixels are off). Any key brings it back where you were.")));
        // (2.3) not in a browser: the helper keeps the channel (no helper there)
        if (TV.HELPED) rows.push(toggleRow(T("Pause Live TV (Timeshift)"), "timeshift", T("Pause a channel and go back in it (◀ ▶ 10 s): APL TV keeps it from the moment you pause, up to an hour. Play/Pause or the first button of the bar pauses, Stop goes back to live.")));
        // (2.4.7, Reddit) js/osd.js tsAuto
        if (TV.HELPED && !TV.IOS && TV.pref("timeshift") !== false) rows.push(toggleRow(T("Automatic Timeshift"), "autoTimeshift", T("Every channel you open full screen is kept from its first second: ◀ goes back in it without pausing first, a few minutes on a TV. Channels take a little longer to start, and it uses this screen's memory.")));
        // (Supporter) js/ownchannels.js: your movies and series as channels
        if (TV.own) rows.push({ label: T("Your Channels"), value: TV.pref("ownHide") ? T("Hidden") : String(TV.own.count()), acc: "chevron", icon: TV.supporter() ? "tv" : "lock",
            desc: T("Your movies and series as TV channels: you open one and something is already playing. Make your own, rename, hide or delete them."), run: function () { TV.own.manage(function () { redraw(); }); } });
        rows.push({ label: T("Live Stream Format"), value: TV.pref("liveFormat") === "m3u8" ? "HLS (m3u8)" : "MPEG-TS", desc: T("For Xtream accounts. Try HLS if channels stutter or do not start."),
            // your choice: APL TV no longer changes it by itself (a frozen picture, HLS refused; js/live.js)
            run: function () { TV.setPref("liveFormat", TV.pref("liveFormat") === "m3u8" ? "ts" : "m3u8"); TV.setPref("liveFormatMine", 1); redraw(); } });
        // (2.4, #139) Samsung: the cushion of live channels (js/live.js), bigger by itself for a channel that comes unevenly
        if (TV.TIZEN) rows.push(choiceRow(T("Live Buffer"), "liveBuffer", [["auto", T("Automatic")], ["short", T("Short")], ["long", T("Long")]],
            T("Automatic: channels start quickly, and one whose picture races or stops for a moment gets a few more seconds of cushion. Short: always quick to start. Long: always 10 seconds, a steadier picture a little behind live.")));
        // (2.4.3, #156) Android: the same choice, and the movies' and series' one on both (js/player.js, Player.java Cushion)
        var andBuf = TV.ANDROID && global.APLAndroid && global.APLAndroid.canBuffer;
        if (andBuf) rows.push(choiceRow(T("Live Buffer"), "liveBuffer", [["auto", T("Automatic")], ["long", T("Long")]],
            T("Automatic: channels start quickly. Long: always 10 seconds, a steadier picture a little behind live.")));
        if (TV.TIZEN || andBuf) rows.push(choiceRow(T("Movie Buffer"), "vodBuffer", [["auto", T("Automatic")], ["long", T("Long")]],
            T("For movies and series. Automatic: they start quickly. Long: 10 seconds are loaded before the picture starts, for a slow or uneven connection.")));
        // (2.4.2, #153) Samsung: a channel whose MPEG sound is at 44.1 kHz played at 48 kHz through the helper (js/player.js mpaCheck)
        if (TV.TIZEN && TV.HELPED) rows.push(choiceRow(T("Convert 44.1 kHz MPEG Sound"), "mpa48", [["off", T("Off")], ["auto", T("Automatic")]],
            T("Some Samsung TVs stutter on channels whose MPEG sound is at 44.1 kHz. Automatic: APL TV converts that sound to 48 kHz on those channels. Off: the sound as it comes.")));
        rows.push({ label: T("Picture Size"), value: { fit: T("Fit to Screen"), fill: T("Fill the Screen"), auto: T("Original Shape") }[TV.pref("pictureMode")] || T("Fit to Screen"), acc: "chevron", icon: "aspect",
            desc: T("How movies, series and channels fill the screen. Also in the player, third button at the top right."),
            run: function () { choose(T("Picture Size"), "pictureMode", [["fit", T("Fit to Screen")], ["fill", T("Fill the Screen")], ["auto", T("Original Shape")]]); } });
        if (TV.sharper) rows.push(TV.sharper.row(redraw));                    // a computer or a browser: js/sharper.js
        // Android's player can shift the sound against the picture (Samsung's and LG's can't: their own sound settings do it)
        // (3.0) a computer: the Dolby sound the app decodes itself (desktop/sound/page.js); the browser's own can't be shifted
        if ((TV.ANDROID && global.APLAndroid && global.APLAndroid.audioDelay) || global.APLSound) rows.push({ label: T("Sound Delay (AV Sync)"), value: delayLabel(+TV.pref("audioDelay") || 0), acc: "chevron",
            desc: global.APLSound ? T("For Dolby sound. Later if you hear the words before the lips move, earlier if after.") : T("When the sound and the picture don't match: later if you hear the words before the lips move, earlier if after. Applies at once, even while watching."),
            run: function () { choose(T("Sound Delay (AV Sync)"), "audioDelay", delaySteps().map(function (n) { return [n, delayLabel(n)]; })); } });
        // (2.0.1) Android: the TV's chip shows the picture in step with the sound (Player.java), where a decoder can
        if (TV.ANDROID && (canTunnel() || TV.pref("tunnel"))) rows.push(toggleRow(T("Smoother Video (Tunneling)"), "tunnel", T("The TV's own chip shows each picture in step with the sound: smoother movies on some Android TVs, 24 fps movies above all. Playback speed and Sound Delay don't work with it. If a video stays black or silent, turn it off.")));
        // (2.4, Reddit) Android TV: the screen at the video's own frame rate (Player.java rateFound), where it has several
        if (TV.ANDROID && (canMatchRate() || TV.pref("matchRate") === "start")) rows.push(choiceRow(T("Match Frame Rate"), "matchRate", [["off", T("Off")], ["start", T("On Start and Stop")]],
            T("The screen switches to the frame rate of each video when it starts (a 24 fps movie at 24 Hz) and back when it stops: no stutter in slow pans. The screen can stay black for a second at each switch.")));
        // (2.4, crash reports #150 #198) 4K turned off on this screen after APL TV closed during a 4K picture (js/player.js TV.noUhd)
        if (TV.ANDROID && TV.load("uhdOff", 0)) rows.push({ label: T("4K Videos"), value: TV.load("uhdOff", 0) === 1 ? T("Off") : T("On"),
            desc: T("Turned off after APL TV closed during a 4K picture on this screen: 4K videos are not played, an HD copy is chosen when there is one. Turn it back on to try again."),
            run: function () { if (TV.load("uhdOff", 0) === 1) TV.uhdOn(); else TV.noUhd(true); if (TV.data && TV.data.regroup) TV.data.regroup(); redraw(); } });
        rows.push({ section: T("Display") });
        // (2.0) js/look.js: theme, accent colour, glass, cards, top bar, animated background
        if (TV.look) rows.push({ label: T("Appearance"), acc: "chevron", icon: "star", desc: T("The colors of APL TV, its glass, its cards and its top bar."),
            run: function () { push(TV.look.page(push, choose, redraw)); } });
        if (!phoneLook()) rows.push(toggleRow(T("All Settings on One Page"), "settingsOnePage", T("Off: Playback, Display, TV Guide and the others each open their own page. On: every setting in one long list.")));
        // (2.1, asked on Reddit) the words you read a size or two larger: plots, the guide, Live TV, lists, Settings
        rows.push(choiceRow(T("Text Size"), "textSize", [["m", T("Normal")], ["l", T("Large")], ["xl", T("Extra Large")]],
            T("The plots, the TV guide, what plays on a channel, the lists and Settings, larger to read from the sofa."), applyTextSize));
        // (2.3) js/margins.js: a TV that cuts the edges of the picture (overscan); not on a phone
        if (TV.margins && TV.margins.on()) rows.push(choiceRow(T("Screen Margins"), "screenMargin", [[0, T("None")], [2, "2 %"], [4, "4 %"], [6, "6 %"]],
            T("If your TV cuts the edges of APL TV, a margin brings everything back inside the screen.")));
        // (2.1, asked on Reddit) Movies and Series on a TV: the plot of the poster you are on, at the top (js/vod.js)
        if (!TV.PORTRAIT) rows.push({ label: T("Plot Above the Posters"), value: TV.pref("vodInfo") !== false ? T("On") : T("Off"),
            desc: T("In Movies and Series, the title, details and plot of the poster you are on, at the top of the screen once you go down into the posters."),
            run: function () { TV.setPref("vodInfo", TV.pref("vodInfo") === false); redraw(); } });
        // (2.2.1, #124 #125) the provider's own categories in the row of Movies and Series (js/vod.js)
        rows.push(choiceRow(T("Categories in Movies and Series"), "vodCatMode", [["apl", T("APL TV's")], ["provider", T("Provider's")], ["both", T("Both")]],
            T("The row at the top of Movies and Series: APL TV's (New, Top 100, genres…), your provider's own categories in their order, or both.")));
        // (2.0) Reduce Motion: no animations nor slides, solid panels instead of glass (slow TVs, or a calmer screen)
        rows.push(toggleRow(T("Reduce Motion"), "reduceMotion", T("No animations nor slides, and solid panels instead of glass. Lighter for a slow TV."), function () { document.body.classList.toggle("reduce", !!TV.pref("reduceMotion")); }));
        // js/core.js TV.SMALL: Automatic follows the memory of the device; a change restarts APL TV
        var LIGHT = [["auto", T("Automatic")], ["on", T("On")], ["off", T("Off")]], ram = TV.RAM_MB ? (TV.RAM_MB / 1024).toFixed(1).replace(".", TV.lang === "en" ? "." : ",") + " " + T("GB") : "";
        if (TV.LIGHT_HERE) rows.push({ label: T("Light Mode"), acc: "chevron",
            value: TV.pref("lightMode") === "on" ? T("On") : TV.pref("lightMode") === "off" ? T("Off") : T("Automatic") + " · " + (TV.AUTO_LIGHT ? T("On") : T("Off")),
            // (2.1.3) Automatic: a TV of 2.5 GB or less, or one APL TV found slow (js/core.js TV.AUTO_LIGHT)
            desc: T("For a TV or a stick with little memory, or one that lags: Home with 2 catalogs, smaller covers, the playlist refreshed only when nothing plays, the TV guide and the animations off. Automatic: on for a TV with 2.5 GB of memory or less (a phone or a tablet: 1.5 GB), or a TV found slow; off otherwise.") +
                  (ram ? " " + T("This screen: {ram}.", { ram: ram }) : "") + " " + T("APL TV restarts to apply it."),
            run: function () {
                var was = TV.pref("lightMode");
                choose(T("Light Mode"), "lightMode", LIGHT, function () { if (TV.pref("lightMode") !== was) setTimeout(function () { global.location.reload(); }, 300); });
            } });
        /* (2.5.8) the interface in 4K, or in 1080p on a screen where 4K is slow. An Android TV that draws its apps in 4K: at once
           (js/core.js TV.uiRes). LG: APL TV's other package, installed by the Homebrew Channel (js/updater.js ipkSwitch).
           Samsung and most Android TVs draw every app in 1080p: no row. A computer, a phone: the screen's own pixels. */
        if (TV.uiRes && TV.uiRes.can()) rows.push({ label: T("Interface Resolution"), acc: "chevron",
            value: TV.pref("uiRes") === "uhd" ? "4K" : TV.pref("uiRes") === "hd" ? "1080p" : T("Automatic") + " · " + (TV.uiRes.half() ? "1080p" : "4K"),
            desc: T("4K: sharper words, posters and icons. 1080p: smoother menus. Your videos keep their own quality either way.") + " " + T("Automatic: 4K, or 1080p in Light Mode."),
            run: function () {
                choose(T("Interface Resolution"), "uiRes", [["auto", T("Automatic")], ["uhd", T("4K (Sharp)")], ["hd", T("1080p (Smooth)")]], function () { TV.uiRes.apply(); });
            } });
        else if (TV.WEBOS && !TV.STORE && TV.updater && TV.updater.ipkSwitch) rows.push({ label: T("Interface Resolution"), acc: "chevron", value: TV.UHD_PAGE ? "4K" : "1080p",
            desc: T("4K: sharper words, posters and icons. 1080p: smoother menus. Your videos keep their own quality either way.") + " " + T("For a 4K TV. LG sets it when an app is installed: APL TV installs its other version and closes."),
            run: lgResolution });
        rows.push(toggleRow(T("Hide Scores"), "spoilerFree", T("Scores, results and scorers stay hidden in Sports, for the matches you will watch later. On a match's page, Show the Score."), function () { document.body.classList.toggle("no-spoil", !!TV.pref("spoilerFree")); }));
        rows.push({ label: T("Home"), acc: "chevron", icon: "grid", desc: ownDesc(T("Show, hide, move and rename the rows of Home, and make your own collections.")), run: function () { push(homePage()); } });     // (2.4, #137) each profile its own
        var spc = sportsChans();
        rows.push({ label: T("Sports Channels"), value: spc.length ? String(spc.length) : T("None"), acc: "chevron", icon: "tv",
            desc: T("Your channels first on every match, in your order: the first one that shows the match is the one OK plays."), run: function () { push(sportsChannelsPage()); } });
        // (2.5.2, #185) the countries whose channels come first
        if (TV.sports && TV.sports.countries && TV.pref("sportsTab") !== false) rows.push({ label: T("Countries First"), value: TV.sports.countriesLine(), acc: "chevron", icon: "globe",
            desc: T("The channels of these countries come first on every match, in your order: the United Kingdom's for the Premier League, even if you live elsewhere."), run: function () { TV.sports.countries("", redraw); } });
        // (2.4.2, Reddit) the competitions Sports shows, from all of ESPN's (a country, a region, a search)
        if (TV.sports && TV.sports.competitions && TV.pref("sportsTab") !== false) {
            var spn = TV.sports.followed();
            rows.push({ label: T("Sports Competitions"), value: spn ? String(spn) : T("Suggested"), acc: "chevron", icon: "list",
                desc: T("The competitions Sports shows, from every country: tick the ones you follow, or search for one."), run: function () { TV.sports.competitions(); } });
        }
        rows.push({ label: T("Streaming Services"), value: platformsOn() ? T("On") : T("Off"), acc: "chevron", icon: "film",
            desc: ownDesc(T("Netflix, Prime Video, Disney+ and the others on Home: each one opens its series and movies that your playlists have.")), run: function () { push(platformsPage()); } });
        // (2.4.3, #128) YouTube channels found by name and kept (js/ytchannels.js)
        if (TV.ytChannels && TV.ytChannels.can()) rows.push({ label: T("YouTube Channels"), value: TV.ytChannels.mine().length ? String(TV.ytChannels.mine().length) : T("None"), acc: "chevron", icon: "play",
            desc: T("Search any YouTube channel by its name and add it: a row on Home, its live broadcasts and its latest videos."), run: function () { TV.ytChannels.open(); } });
        rows.push(toggleRow(T("Sports Tab"), "sportsTab", ownDesc(T("The Sports tab in the top bar. Off: it goes away, and Sports loads nothing at all.")), function () { TV.shell.retab(); }));
        // (2.3) the live scores over a video, the reminder before your teams' matches (js/scores.js), the match behind Sports' banner
        if (TV.scores) {
            rows.push(toggleRow(T("Scores Over the Video"), "sportsOverlay", T("While you watch something full screen, the live score of the matches you follow in a corner, and a message when one of them scores: OK to watch it."), TV.scores.changed));
            rows.push(toggleRow(T("Reminder Before a Match"), "sportsAlert", T("While you watch something full screen, a message 15 minutes before a match of a team you follow: Watch or Not Now."), TV.scores.changed));
        }
        // (2.5) Supporter: js/stadium.js (goal alerts in time with the picture, the lights), js/radio.js, js/league.js
        [TV.stadium, TV.radio, TV.league].forEach(function (x) { var r = x && x.row(friendsKit); if (r) rows.push(r); });
        if (TV.sports && TV.sports.behindOk && TV.sports.behindOk()) rows.push({ label: T("Match Behind the Banner"), value: TV.pref("sportsNoBehind") ? T("Off") : T("On"),
            desc: T("When a match you follow is live on one of your channels, it plays without sound behind the banner of Sports. Watch, or its page: with sound."),
            run: function () { TV.setPref("sportsNoBehind", !TV.pref("sportsNoBehind")); TV.sports.behindOff(); redraw(); } });
        // #48: the Guide tab can go too; Live TV and the player keep showing what's on
        /* (3.0, #159) in Light Mode the tab goes with the TV Guide itself (js/app.js buildTabs), and this row still said On:
           the tab as it is, and On brings the TV Guide back with it */
        var gtab = TV.pref("guideTab") !== false && !(TV.SMALL && TV.pref("tvGuide") === false);
        // (3.8.1, #223) or Live TV's: both tabs, or one of the two
        var ltab = !gtab ? "live" : TV.pref("liveTabs") === "guide" ? "guide" : "both";
        if (TV.pref("liveTabs") !== ltab) TV.setPref("liveTabs", ltab);
        rows.push(choiceRow(T("Live TV and TV Guide"), "liveTabs", [["both", T("Both")], ["live", T("Live TV")], ["guide", T("TV Guide")]],
            T("Their tabs: both, or only one of the two. Without the TV Guide's, Live TV and the player still show what's on."), function () {
                var g = TV.pref("liveTabs") !== "live";
                TV.setPref("guideTab", g);
                if (g && TV.pref("tvGuide") === false) { TV.setPref("tvGuide", true); TV.epg.loadAll(true); }
                TV.shell.retab();
            }));
        var servers = TV.library ? TV.library.serverNames() : "";
        if (servers) rows.push(toggleRow(T("{name} Tab", { name: servers }), "serverTab", ownDesc(T("The tab of your media server in the top bar. Off: it goes away; its movies and series stay on Home, in Movies and in Series.")), function () { TV.shell.retab(); }));
        if (TV.podcasts) rows.push(toggleRow(T("Podcasts Tab"), "podcastsTab", ownDesc(T("Podcasts in the top bar and on Home. Off: they go away, and nothing is loaded for them.")), function () { TV.shell.retab(); if (TV.homeRows) TV.homeRows.changed(); }));      // (3.0)
        rows.push({ label: T("Adult Content"), value: TV.pref("showAdult") ? T("Shown") : T("Hidden"), desc: T("Categories and channels for adults are hidden everywhere."),
            run: function () {
                if (TV.pref("showAdult")) { TV.setPref("showAdult", false); D.rebuild(); redraw(); return; }
                TV.alert({ title: T("Show adult content?"), message: T("Adult categories will appear in Live TV, Movies, Series and search."), buttons: [
                    { label: T("Cancel") }, { label: T("Show"), run: function () { TV.setPref("showAdult", true); D.rebuild(); redraw(); } }] });
            } });
        rows.push({ label: T("Age Ratings"), value: TV.pref("ageRegion") && TV.pref("ageRegion") !== "auto" ? countryName(TV.pref("ageRegion")) : T("Automatic") + " (" + countryName(TV.meta.ageCountry()) + ")", acc: "chevron",
            desc: T("Each country has its own ratings (France: -12, -16; United States: PG-13, R…). Automatic: the screen's country."),
            run: function () { choose(T("Age Ratings"), "ageRegion", [["auto", T("Automatic")]].concat(TV.meta.ageCountries.map(function (c) { return [c, countryName(c)]; }))); } });
        rows.push({ label: T("Countries and Categories"), value: D.offCats() ? T("{n} hidden", { n: D.offCats() }) : T("All Shown"), acc: "chevron", icon: "eyeOff",
            desc: T("Hide the countries and categories of your playlists you never watch: their channels, movies and series disappear everywhere."), run: function () { push(countriesPage()); } });
        rows.push({ label: T("Hidden Themes"), value: String(D.themesOn().length), acc: "chevron", icon: "eyeOff",
            desc: T("Choose themes you never want to see: the movies and series TMDB tags with them disappear everywhere."), run: function () { push(themesPage()); } });
        rows.push({ label: T("Hidden Words"), value: String(D.words().length), acc: "chevron", icon: "eyeOff",
            desc: T("Movies, series and channels with one of your words in their name disappear everywhere."), run: function () { push(wordsPage()); } });          // (2.6)
        rows.push({ label: T("Hidden Titles"), value: String(D.hiddenList().length), acc: "chevron", icon: "eyeOff", desc: T("Movies and series you chose to hide. OK to see them and bring one back."),
            run: function () { push(hiddenPage()); } });
        rows.push({ label: T("Hidden Channels"), value: String(D.hiddenChanList().length), acc: "chevron", icon: "eyeOff", desc: T("Channels you chose to hide. OK to see them and bring one back."),
            run: function () { push(hiddenChansPage()); } });
        rows.push(toggleRow(T("Interface Sounds"), "sounds", T("The sounds of APL Launcher when you move and press OK.")));
        rows.push(toggleRow(T("Animations"), "motion", T("Off: everything appears at once."), applyMotion));
        rows.push(toggleRow(T("Search Suggestions"), "searchSuggest", T("In Search, after each letter the cursor moves to the letter most titles continue with (any language). Off: it stays on the letter you typed.")));
        if (TV.saver) {
            var scr = TV.saver.screen(), sp = TV.pref("screenSaver"), om = TV.pref("oledMode");
            // (2.0) true black, on every screen: on by itself for the OLED screens APL TV knows (the Steam Deck OLED too)
            rows.push({ label: T("OLED Mode"), acc: "chevron",
                value: om === "on" ? T("On") : om === "off" ? T("Off") : T("Automatic") + " (" + (scr.oled ? T("On") : T("Off")) + ")",
                desc: T("True black everywhere: on an OLED screen a black pixel is off, for deeper blacks and less wear."),
                run: function () { choose(T("OLED Mode"), "oledMode", [["auto", T("Automatic")], ["on", T("On")], ["off", T("Off")]]); } });
            rows.push({ label: T("Screen Protection (OLED)"), acc: "chevron",
                value: sp === "on" ? T("On") : sp === "off" ? T("Off") : sp === "screenoff" && TV.WEBOS ? T("Turn the Screen Off") : T("Automatic") + " (" + (scr.oled ? T("On") : T("Off")) + ")",
                desc: T("Against burn-in on OLED screens: the interface moves a few pixels every 2 minutes, and after 5 minutes without the remote while nothing plays, pictures from your catalog move slowly with the time. Automatic: on for screens recognized as OLED.") + "\n" +
                      (scr.oled ? T("This screen: OLED ({model})", { model: scr.model }) : T("This screen: not recognized as OLED ({model})", { model: scr.model || "?" })),
                // LG: the screen itself turned off after 5 minutes without the remote while nothing plays (#49)
                run: function () { choose(T("Screen Protection (OLED)"), "screenSaver", [["auto", T("Automatic")], ["on", T("On")], ["off", T("Off")]].concat(TV.WEBOS ? [["screenoff", T("Turn the Screen Off")]] : [])); } });
        }
        rows.push({ label: T("Time Format"), value: TV.pref("timeFormat") === "12" ? "12 h" : "24 h", desc: ownDesc(T("How the time is written everywhere in APL TV.")), run: function () { TV.setPref("timeFormat", TV.pref("timeFormat") === "12" ? "24" : "12"); redraw(); } });
        /* (2.4.9, Reddit) some TVs give their apps a time an hour off their own clock (js/clock.js corrects the ones it is
           sure of): the right one chosen here, for the clock, the guide and the days. Each choice says the time it makes */
        if (TV.clock && ((!TV.PHONE && !TV.WEB) || TV.clock.how() === "hand")) rows.push({ label: T("Clock"), acc: "chevron", value: TV.hhmm(new Date()) + (TV.clock.how() === "hand" ? " (" + shiftName(TV.clock.shift()) + ")" : ""),
            desc: T("The time APL TV shows, in its clock and in the guide. Some TVs give their apps a time an hour off their own clock: choose the right one here. APL TV restarts with it."),
            run: function () {
                var hand = TV.clock.how() === "hand" ? TV.clock.shift() : null, l = [], m;
                for (m = -180; m <= 180; m += 30) l.push(m);      // (0: as the TV gives it to its apps, whatever its own clock says)
                TV.menu(T("Clock"), [null].concat(l).map(function (v) {
                    return { label: (v === null ? T("Automatic") : TV.hhmm(TV.clock.at(v))), sub: v === null ? TV.hhmm(TV.clock.at(null)) : shiftName(v), check: v === hand, focus: v === hand, run: function () {
                        if (v === hand) return;
                        TV.setPref("clockShift", v);
                        setTimeout(function () { global.location.reload(); }, 300);
                    } };
                }));
            } });
        // A list rather than OK going round the languages: each change restarts APL TV
        var LANGUAGES = [["auto", T("Automatic")], ["en", "English"], ["fr", "Français"], ["es", "Español"], ["ca", "Català"], ["it", "Italiano"], ["pl", "Polski"], ["pt-pt", "Português (Portugal)"], ["pt", "Português (Brasil)"], ["de", "Deutsch"], ["tr", "Türkçe"], ["ar", "العربية"], ["zh", "简体中文"], ["zh-hant", "繁體中文"]];
        rows.push({ label: T("Language"), acc: "chevron", value: { auto: T("Automatic"), en: "English", fr: "Français", es: "Español", ca: "Català", it: "Italiano", pl: "Polski", "pt-pt": "Português (Portugal)", pt: "Português (Brasil)", de: "Deutsch", tr: "Türkçe", ar: "العربية", zh: "简体中文", "zh-hant": "繁體中文" }[TV.pref("language")] || T("Automatic"), desc: ownDesc(T("APL TV restarts in the new language.")),
            run: function () {
                var was = TV.pref("language");
                choose(T("Language"), "language", LANGUAGES, function () {
                    if (TV.pref("language") !== was) setTimeout(function () { global.location.reload(); }, 300);
                });
            } });
        rows.push({ section: T("TV Guide") });
        // (2.0) reminders also on your phone, through your own ntfy topic (the ntfy app, free)
        rows.push({ label: T("Phone Alerts (ntfy)"), value: TV.pref("ntfyTopic") || T("Off"), acc: "chevron",
            desc: T("Your reminders on your phone too: install the free ntfy app, subscribe to a topic of your own (a long name nobody can guess), and type it here."),
            run: function (row) { edit(row, { value: TV.pref("ntfyTopic") || "", onDone: function (v) { v = String(v || "").trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64); TV.setPref("ntfyTopic", v); if (v) TV.notifyPhone(T("APL TV will send your reminders here."), "APL TV"); redraw(); } }); } });
        rows.push(toggleRow(T("TV Guide"), "tvGuide", T("Off: no programs are downloaded or shown. Lighter on a slow TV, where a large guide keeps the processor busy for minutes."),
            // (3.0, #159) turned on: its tab too, whatever hid it before
            function () { if (TV.pref("tvGuide")) { TV.setPref("guideTab", true); TV.epg.loadAll(true); } else TV.epg.clear(); if (TV.shell && TV.shell.retab) TV.shell.retab(); }));
        // (3.6, #223)
        if (TV.pref("tvGuide")) rows.push(choiceRow(T("Row Height in the Guide"), "guideRows", [["normal", T("Normal")], ["compact", T("Compact")]], T("Compact: smaller rows, more channels at once.")));
        // (3.8.1, #223) the words of its rows alone
        if (TV.pref("tvGuide")) rows.push(choiceRow(T("Text Size in the Guide"), "guideText", [["auto", T("As Everywhere")], ["s", T("Small")], ["m", T("Normal")], ["l", T("Large")], ["xl", T("Extra Large")]],
            T("The channels' names and the programs, whatever the Text Size of APL TV. Small: long names read whole.")));
        // a phone held upright has no room for the names: its guide shows the logos only (css/tv2.css .is-portrait .grow__txt)
        if (TV.pref("tvGuide") && !TV.PORTRAIT) rows.push(toggleRow(T("Channel Names in the Guide"), "guideNames", T("The channel's name next to its logo in the TV Guide. Off: a larger logo and the number only; a channel without a logo keeps its name.")));
        // (3.6.2, #223) channels named after their match
        if (TV.pref("tvGuide") && !TV.PORTRAIT && TV.pref("guideNames")) rows.push(choiceRow(T("Channel Column in the Guide"), "guideCol", [["normal", T("Normal")], ["wide", T("Wide")]], T("Wide: more room for long channel names, and a little less for the programs.")));
        // (2.4, #84) a channel without a logo of its own: one of the public lists' (js/epg.js guideLogo), by its name
        rows.push({ label: T("Logos for Channels Without One"), value: TV.pref("logoLibrary") === false ? T("Off") : T("On"),
            desc: T("A channel your provider gives no logo gets the one of the public TV guides or of iptv-org's list of channels, found by its name and its country. Off: its name is shown instead."),
            run: function () { TV.setPref("logoLibrary", TV.pref("logoLibrary") === false); redraw(); } });
        // (2.4.7, Reddit) js/logopack.js: lists of logos of your own, for Change Logo
        if (TV.logoPacks) rows.push({ label: T("Your Logo Packs"), value: TV.logoPacks.list().length ? String(TV.logoPacks.list().length) : T("None"), acc: "chevron", icon: "grid",
            desc: T("The address of a list of channel logos. A channel without a logo takes its own from the list. Hold OK on a channel, then Change Logo, to choose another."), run: function () { push(logoPacksPage()); } });
        // (#179)
        if (TV.pref("tvGuide")) rows.push({ label: T("Automatic Update"), value: TV.pref("guideEvery") ? everyLabel(+TV.pref("guideEvery")) : T("Automatic"), acc: "chevron",
            desc: T("How often the programs are downloaded again while APL TV is open. Automatic: every 3 hours."),
            run: function () { choose(T("Automatic Update"), "guideEvery", [[0, T("Automatic")]].concat([1, 3, 6, 12].map(function (h) { return [h, everyLabel(h)]; }))); } });
        // how far the guide goes (js/epg.js backH, aheadH); not in a browser nor in the package without a helper: they read its usual hours
        if (TV.pref("tvGuide") && !TV.WEB && !TV.readers) [["guideBack", T("Past Programs"), 2, T("How far back the TV guide goes, to choose a replay from the days before. More days take more memory; a very large playlist keeps fewer.")],
            ["guideAhead", T("Upcoming Programs"), 24, T("How far ahead the TV guide goes. More days take more memory; a very large playlist keeps fewer.")]].forEach(function (g) {
            var was = +TV.pref(g[0]) || 0, name = function (h) { return h > 24 ? T("{n} days", { n: h / 24 }) : T("{n} hours", { n: h || g[2] }); };
            rows.push({ label: g[1], value: name(was), acc: "chevron", desc: g[3], run: function () {
                choose(g[1], g[0], (g[2] === 2 ? [0, 24, 72, 168] : [0, 72, 168]).map(function (h) { return [h, name(h)]; }), function () { if ((+TV.pref(g[0]) || 0) !== was) guideAgain(); });
            } });
        });
        // (3.4, #223) as on a playlist's page
        if (TV.pref("tvGuide") && TV.epg.updatedAt()) rows.push({ label: T("Last Updated"), value: whenLabel(TV.epg.updatedAt()) });
        if (TV.pref("tvGuide")) rows.push({ label: T("Update the TV Guide"), icon: "refresh", desc: +TV.pref("guideAhead") ? undefined : T("Downloads the programs of the next 24 hours again."), run: guideAgain });
        // (2.3) not in a browser: an XMLTV guide is read by the helper (no helper there; the provider's guide is shown)
        if (TV.pref("tvGuide") && !TV.WEB) rows.push({ label: T("Your Guides"), value: (TV.pref("myGuides") || []).length ? String((TV.pref("myGuides") || []).length) : T("None"), acc: "chevron", icon: "plus",
            desc: T("Add the address of an XMLTV guide (.xml or .xml.gz): its programs fill the channels your provider's guide misses. Matched by channel name."), run: function () { push(guidesPage()); } });
        rows.push({ section: T("Movie and Series Information") });
        /* (2.5.3, #188) France's titles and posters, not Quebec's; Latin America's Spanish, Portugal's Portuguese; or the
           original ones (js/meta.js artNow) */
        if (TV.meta.enabled()) {
            var artName = function (c) { return c === "orig" ? T("Original Titles") : c === "MX" ? T("Latin America") : countryName(c); }, artIn = TV.meta.artIn[TV.lang] || [], artWas = TV.pref("titleArt");
            rows.push({ label: T("Titles and Posters"), acc: "chevron", icon: "film", value: artWas === "orig" || artIn.indexOf(artWas) >= 0 ? artName(artWas) : artIn.length ? artName(TV.meta.artHere()) : T("Automatic"),
                desc: ownDesc(T("The titles, the logos and the posters of movies and series: those of your country, or the original ones. APL TV restarts to apply it.")),
                run: function () {
                    choose(T("Titles and Posters"), "titleArt", [["auto", T("Automatic")]].concat(artIn.map(function (c) { return [c, artName(c)]; }), [["orig", artName("orig")]]), function () {
                        if (TV.pref("titleArt") !== artWas) setTimeout(function () { global.location.reload(); }, 300);
                    });
                } });
        }
        if (TV.canFineBackdrops()) rows.push(choiceRow(T("Backdrop Quality"), "backdropQuality", [["standard", T("Standard")], ["high", T("High")]],
            T("The large pictures behind Home, the lists and a title's page. High: 1920 x 1080 instead of 1280 x 720, sharper on a big screen, with more memory and data used.")));
        var src = TV.meta.keySource();
        rows.push({ label: T("TMDB Key"), value: src === "setup" ? T("From APL Launcher Setup") : src === "server" ? T("Not Needed") : (src ? "••••••••" : T("Not set")), acc: src === "setup" ? undefined : "chevron",
            // (2.0) APL TV's server has its own key: nobody needs one; a key typed here is used first
            desc: src === "server" ? T("Plots, pictures, ratings, genres and More Like This come from TMDB through APL TV's server: no key needed. A key of your own, typed here, is used first.")
                : T("Plots, pictures, ratings, genres and More Like This come from TMDB. Get a free key at themoviedb.org › Settings › API, then type it here."),
            run: function (row) {
                if (src === "setup") return;
                if (TV.WEB) return remote(row);                  // (2.3) a browser: its own keyboard, no phone page
                // typed with the remote here, or on the phone (the key alone: the playlist fields stay empty)
                TV.menu(T("TMDB Key"), [{ label: T("With the Remote"), icon: "keyboard", run: function () { remote(row); } },
                                        { label: T("From Your Phone"), icon: "phone", run: function () { push(phonePage()); } }]);
            } });
        function remote(row) {
                edit(row, { value: TV.load("tmdbKey", ""), onDone: function (v) {
                    v = String(v || "").replace(/\s+/g, "");
                    if (!v) { TV.save("tmdbKey", ""); TV.meta.setKey(""); redraw(); return; }
                    TV.meta.testKey(v).then(function (ok) {
                        if (!ok) { TV.toast(T("TMDB did not accept this key.")); redraw(); return; }
                        TV.save("tmdbKey", v); TV.meta.setKey(v);
                        TV.toast(T("TMDB key saved"));
                        redraw();
                    });
                } });
        }
        // (2.4, #136) the covers kept on this screen (js/imgcache.js): their size, cleared on demand
        if (TV.imgcache && TV.imgcache.on()) {
            var pc = { label: T("Picture Cache"), value: cacheSize === null ? "…" : T("{n} MB", { n: Math.round(cacheSize / 1e6) }), icon: "download",
                desc: T("The covers you have seen are kept on this screen: they show at once the next time, even after a restart. The oldest ones go by themselves when it is full."),
                run: function () {
                    TV.alert({ title: T("Clear the Picture Cache?"), message: T("The covers will be downloaded again as you browse."), buttons: [{ label: T("Cancel") },
                        { label: T("Clear"), danger: true, run: function () { TV.imgcache.clear().then(function () { cacheSize = 0; TV.toast(T("Picture Cache cleared")); redraw(); }); } }] });
                } };
            rows.push(pc);
            if (cacheSize === null) TV.imgcache.size().then(function (s) { cacheSize = s.bytes; redraw(); });
        }
        rows.push({ section: T("Voice") });
        /* (2.5, #129) Samsung: the remote's microphone types in the TV's own keyboard (Bixby keeps "Search ..." for the apps
           registered with Samsung's search); "Select" and a title on the screen opens it (js/voice.js) */
        if (TV.TIZEN) rows.push({ label: T("Search With the Remote's Microphone"),
            desc: T("In Search, go up to the search field and hold OK: the TV's keyboard opens. Hold the microphone button of the remote, say what you are looking for, then let go: channels, movies, series and your addons' titles come up. With Bixby, say “Select” and a title on the screen to open it.") });
        var code = TV.voice ? TV.voice.relayCode() : "";
        rows.push({ label: T("Alexa Skill"), value: code ? T("On") : T("Off"), acc: "chevron",
            desc: code ? T("Say: “Alexa, ask APL TV to search Dragon Ball”. The code to put in your APL TV skill:") + "\n" + code
                       : T("With your own APL TV skill for Alexa (see the README): “Alexa, ask APL TV to search Dragon Ball”. Pause, play and next episode work without it."),
            run: function () {
                var items = [{ label: code ? T("New Code") : T("Turn On"), run: function () { TV.voice.newRelayCode(); redraw(); } }];
                if (code) items.push({ label: T("Turn Off"), danger: true, run: function () { TV.voice.setRelayCode(""); redraw(); } });
                TV.menu(T("Alexa Skill"), items);
            } });
        // (2.0) Profiles: each person their own lists, languages and start; a kids profile sees only what is for children
        rows.push({ section: T("Profiles") });
        TV.profiles.list().forEach(function (p) {
            var on = p.id === TV.profiles.current().id, hid = TV.profiles.hidden(p.id);
            // (2.0) Supporter: a profile beyond the third is kept, hidden from Who's Watching while Supporter is off
            rows.push({ label: (p.name || T("Me")) + (on ? "  ✓" : ""), value: hid ? T("Supporter") : p.kid ? T("Kids, up to {n}", { n: p.kid }) : (p.pin ? T("With a code") : ""), acc: "chevron",
                icon: hid ? "lock" : undefined,
                desc: hid ? T("Kept, hidden from Who's Watching: profiles 4 to 6 come with Supporter. Its settings stay open here.") : on ? T("The profile in use.") : T("OK: its settings. Switch to it from Who's Watching."),
                run: function () { push(profilePage(p.id)); } });
        });
        if (TV.profiles.list().length < 6) rows.push({ label: T("Add a Profile"), icon: TV.profiles.canAdd() ? "plus" : "lock", acc: "chevron",
            value: TV.profiles.canAdd() ? "" : T("Supporter"),
            desc: TV.profiles.canAdd() ? T("Up to 6. Each one has its own Continue Watching, My List, likes, favorites, reminders, languages and start page.")
                : T("Three profiles for everyone; profiles 4 to 6 come with Supporter."),
            run: !TV.profiles.canAdd() ? function () { TV.becomeSupporter(T("A fourth profile"), function () { redraw(); }); } : function (row) { edit(row, { value: "", onDone: function (v) { v = String(v || "").trim().slice(0, 30); if (!v) return; var p = TV.profiles.add({ name: v }); TV.toast(T("Profile “{name}” added", { name: v })); if (TV.paintProfile) TV.paintProfile(); push(profilePage(p.id)); } }); } });
        if (TV.profiles.visible().length > 1) {
            rows.push({ label: T("Switch Profile"), icon: "restart", run: function () { TV.askWho(true); } });
            rows.push(toggleRow(T("Ask Who's Watching at Start"), "whoAtStart", T("Opened from APL Launcher, APL TV takes its profile by itself and asks nothing.")));
        }
        // (2.0) Privacy: a session that keeps nothing, Settings locked by a code
        rows.push({ section: T("Privacy") });
        rows.push({ label: T("Private Session"), value: TV.privateSession ? T("On") : T("Off"),
            desc: T("Until APL TV closes, what you watch is not kept: no history, no Continue Watching, no last channel."),
            run: function () { TV.privateSession = !TV.privateSession; document.body.classList.toggle("is-private", !!TV.privateSession); TV.toast(TV.privateSession ? T("Private Session: nothing is kept until APL TV closes") : T("Private Session ended")); redraw(); } });
        rows.push({ label: T("Watch History"), acc: "chevron", icon: "restart", desc: T("What you watched, the latest first: open it again, or take a title out."), run: function () { push(historyPage()); } });
        // (2.5) js/imports.js: what you watched on Letterboxd, Netflix or IMDb, ticked here
        if (TV.imports && TV.imports.available()) rows.push({ label: T("Bring Your History"), acc: "chevron", icon: "upload", desc: T("Tick what you watched on Letterboxd, Netflix or IMDb, and fill My List from their watchlists, with the file they gave you."), run: function () { TV.imports.open(); } });
        if (TV.watchlog) rows.push(TV.watchlog.row(function () { redraw(); }));       // (2.5) js/watchlog.js
        // (2.4, #84) the words you looked for, shown in Search before you type
        if (TV.search && TV.search.recents && TV.search.recents().length) rows.push({ label: T("Clear Recent Searches"), icon: "trash",
            desc: T("The words you searched for leave Search."),
            run: function () { TV.search.clearRecents(); TV.toast(T("Recent Searches cleared")); redraw(); } });
        // (2.3) Android TV and Google TV: Play Next and the APL TV channel on the TV's Home (HomeScreen.java); a new package only
        if (TV.ANDROID && !TV.TOUCH && global.APLAndroid.homeScreen && global.APLAndroid.homeScreen())
            rows.push({ label: T("On the TV's Home Screen"), value: TV.pref("homeOff") ? T("Off") : T("On"),
                desc: T("The movies and episodes you're watching, and your favorite channels, on the TV's Home screen. Off takes them away."),
                run: function () { TV.setPref("homeOff", !TV.pref("homeOff")); if (TV.pushShelf) TV.pushShelf(); redraw(); } });
        rows.push({ label: T("Lock the Settings"), value: TV.pref("settingsPin") ? T("On") : T("Off"), icon: "lock",
            desc: T("A four-digit code to open Settings: children can watch, but can't change or delete your playlists."),
            run: function () {
                if (TV.pref("settingsPin")) {
                    TV.askPin({ title: T("Lock the Settings"), message: T("Type the code to take the lock off."), check: function (p) { return TV.pinHash(p) === TV.pref("settingsPin"); },
                        onDone: function () { TV.setPref("settingsPin", ""); TV.setPref("kidsCodeOnly", false); TV.toast(T("Settings no longer locked")); redraw(); } });
                    return;
                }
                TV.askPin({ title: T("Choose a Code"), message: T("Four digits you will remember."), onDone: function (p1) {
                    setTimeout(function () {
                        TV.askPin({ title: T("Type It Again"), wrong: T("Not the same code: type it again."), check: function (p2) { return p2 === p1; },
                            onDone: function () { TV.setPref("settingsPin", TV.pinHash(p1)); TV.settingsOpenUntil = Date.now() + 10 * 60000; TV.toast(T("Settings locked with your code")); redraw(); } });
                    }, 60);
                } });
            } });
        // (3.4, #219) the same code to go from a kids profile to a grown-up's: some parents only want the Settings locked
        if (TV.pref("settingsPin") && TV.profiles.list().some(function (p) { return p.kid; })) {
            // (3.4, #220) the code on the kids profiles alone (js/core.js settingsCode)
            rows.push(toggleRow(T("Code for Kids Profiles Only"), "kidsCodeOnly", T("On: a grown-up's profile opens its Settings without the code. A kids profile still asks for it.")));
            rows.push(toggleRow(T("Code to Leave a Kids Profile"), "kidLeaveCode", TV.pref("kidsCodeOnly")
                ? T("Off: a kids profile can switch to a grown-up's without the code, and open the Settings there. With Family Mode, the code is always asked.")
                : T("Off: a kids profile can switch to a grown-up's without the code. The Settings stay locked. With Family Mode, the code is always asked.")));
        }
        // (2.0) none in the App Store's iPhone version (js/updater.js): the App Store updates it
        if (TV.updater && !TV.WEB) {             // (2.3) a browser always has the last version
            rows.push({ section: T("Updates") });
            rows.push(toggleRow(T("Automatic Updates"), "autoUpdate", T("APL TV checks GitHub every 6 hours and updates itself, then restarts when nothing is playing. Your playlists and settings stay.")));
            // (2.0) the new versions a few days early (the "beta" branch on GitHub)
            if (TV.updater && TV.updater.setChannel) rows.push({ label: T("Update Channel"), acc: "chevron", value: TV.updater.channel() === "beta" ? T("Beta") : T("Stable"),
                desc: T("Stable: the versions everyone gets. Beta: the new versions a few days early, to try them and tell on GitHub what does not work. Back to Stable, the stable version comes back."),
                run: function () {
                    TV.menu(T("Update Channel"), [["stable", T("Stable")], ["beta", T("Beta")]].map(function (o) {
                        var on = TV.updater.channel() === o[0];
                        return { label: o[1], check: on, focus: on, run: function () { TV.updater.setChannel(o[0]); redraw(); } };
                    }));
                } });
            rows.push({ label: T("Check for Updates"), icon: "refresh", run: function () { if (TV.updater) TV.updater.check(true); } });
            // (2.4.6) Android: the pages update themselves, the app around them did not (Play Protect); what it lacks, and how
            if (TV.ANDROID && !TV.IOS && TV.updater.newerApp && TV.updater.newerApp()) rows.push({ label: T("Install the New APL TV App"), value: TV.updater.installed(), icon: "download", acc: "chevron",
                desc: T("The app installed on this device is an old one. The new one brings fixes for the sound, the picture and devices with little memory."), run: function () { TV.updater.tellApp(true); } });
            if (TV.updater && TV.updater.fromBundle()) rows.push({ label: T("Back to the Installed Version"), value: TV.updater.installed(), acc: "chevron",
                desc: TV.TIZEN ? T("Runs the version installed with APL Launcher Setup again, until the next update.") : T("Runs the installed version again, until the next update."), run: function () { TV.updater.reset(); } });
        }
        rows.push({ section: T("About") });
        rows.push({ label: T("Refresh All Playlists"), icon: "refresh", run: function () { refreshAll(); } });
        // js/crash.js: after a stop without warning, a report for the developer
        var CRASH = [["ask", T("Ask")], ["always", T("Always Send")], ["never", T("Never")]];
        rows.push({ label: T("Crash Reports"), acc: "chevron", value: { ask: T("Ask"), always: T("Always Send"), never: T("Never") }[TV.pref("crashReports")] || T("Ask"),
            desc: T("When APL TV stopped unexpectedly, the next start offers to send a report to the developer: the last lines of APL TV's log, your TV's model and the app's version. Never a password or a playlist address."),
            run: function () { choose(T("Crash Reports"), "crashReports", CRASH); } });
        if (TV.crash) rows.push({ label: T("Send a Report"), acc: "chevron",
            desc: T("Something doesn't work? Right after the problem, send the developer what APL TV did: the last lines of its log, your TV's model and the app's version, with a code to give on GitHub."),
            run: function () { TV.crash.manual(); } });
        // (2.2.1) the Supporter page on aplsuite.com (was Ko-fi)
        var fan = !!(TV.supporter && TV.supporter());
        // (2.4) a phone or a computer: no code to scan with itself, the page opens in its browser (js/ui.js TV.openSite)
        if (TV.DONATE && TV.TOUCH) rows.push({ label: T("Support APL TV"), acc: "chevron", icon: "star",
            desc: fan ? T("You're a Supporter: thank you! The Supporter page on aplsuite.com is where you manage it.")
                      : T("APL TV is free and made by one person. Becoming a Supporter keeps its servers running and new versions coming: the Supporter page is on aplsuite.com."),
            run: function () { if (!(TV.openSite && TV.openSite(TV.DONATE))) TV.toast(TV.DONATE.replace(/^https?:\/\//, "")); } });
        else if (TV.DONATE) rows.push({ label: T("Support APL TV"), acc: "chevron", icon: "star",
            desc: fan ? T("You're a Supporter: thank you! OK shows the Supporter page, to manage it from your phone.")
                      : T("APL TV is free and made by one person. Becoming a Supporter keeps its servers running and new versions coming: OK shows a code to scan with your phone."),
            run: function () { TV.supportCard(); } });
        rows.push({ label: "APL TV", value: T("Version {v}", { v: TV.VERSION }) + (TV.updater && TV.updater.runsBeta() ? " " + T("Beta") : "") + (TV.ANDROID ? (phoneLook() ? "\n" : " · ") + T("Package {v}", { v: apkVersion() || T("older than 1.0.15") }) : ""), two: true,   // (3.4) a phone: on two lines, the package's number was cut
                    desc: T("Created by Knikt (Gero Corp.)") + "\n" + T("A player for your own playlists. APL TV comes with no channels.") });
        // (2.5.8) asked by the TV stores: the policy reached from the app itself
        rows.push({ label: T("Privacy Policy"), acc: "chevron", icon: "lock", desc: T("What APL TV does with your data. In short: your playlists stay on your screens unless you choose to sync them, encrypted. No ads and no tracking."), run: function () {
            var link = "https://aplsuite.com/privacy", box = el("div", "alert__qr"), buttons = [];
            if (TV.TOUCH) { if (!(TV.openSite && TV.openSite(link))) TV.toast("aplsuite.com/privacy"); return; }     // (a phone: no code to scan with itself)
            box.appendChild(TV.qr.canvas(link, 360));
            box.appendChild(el("div", "alert__qrurl", esc("aplsuite.com/privacy")));
            if (TV.DESKTOP) buttons.push({ label: T("Open the Site"), run: function () { if (!TV.openSite(link)) TV.toast("aplsuite.com/privacy"); } });
            buttons.push({ label: T("Close") });
            TV.alert({ title: T("Privacy Policy"), message: T("Read it on aplsuite.com: scan the code with your phone's camera."), node: box, buttons: buttons });
        } });
        rows.push({ label: T("Credits"), desc: T("Film and series data and pictures: TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.") + "\n" + T("IMDb ratings: Stremio's Cinemeta. Subtitles: OpenSubtitles. TV guides: your provider, epg.pw and iptv-epg.org.") + "\n" +
            T("Sports: scores, match photos and broadcasters by ESPN, other sports by 365Scores, Ligue 1 and Ligue 2 channels by the LFP, stadium photos from Wikipedia (Wikimedia Commons, free licenses), video summaries on YouTube from the official channels.") });
        return { title: T("Settings"), icon: "gear", desc: T("Your playlists and how APL TV works."), rows: rows };
    }

    /* ---------- (2.0) a profile's page ---------- */
    /* ---------- (2.0) the APL TV account (js/account.js) ----------
       Signed out: sign in from the phone (a QR code), sign in or create the account with the remote, forgotten password.
       Signed in: sync now, the screens signed in, password, sign out, delete. */
    function ago(t) {
        if (!t) return T("Never");
        var m = Math.round((Date.now() - t) / 60000);
        return m < 1 ? T("Just now") : m < 60 ? T("{n} min ago", { n: m }) : new Date(t).toLocaleString(TV.locale, { weekday: "short", hour: "2-digit", minute: "2-digit" });
    }
    function syncedLabel() {
        var A = TV.account, t = A.lastSync(), m = Math.round((Date.now() - t) / 60000);
        if (A.lastError() || !t) return T("Not Synced");
        return m < 1 ? T("Synced just now") : m < 60 ? T("Synced {n} min ago", { n: m }) : T("Synced {when}", { when: ago(t) });
    }
    function busyToast(msg) { TV.toast(msg, true); }
    /* ---------- (2.0, #80) Recordings: where, and each one (play, stop, delete) ---------- */
    function recordingsPage() {
        var w = TV.rec.where(), rows = [];
        // "this drive" only for a USB drive: a computer (Videos folder) or a phone's own memory said nothing true with it
        rows.push({ label: T("Where"), value: w.dir || T("No USB Drive"), desc: w.dir ? (w.usb ? T("The recordings and their list stay on this drive: plugged into another screen with APL TV, they are there too.") : "")
            : T("Plug a USB drive into the screen (or a computer: its Videos folder), then come back here.") });
        var list = TV.rec.list();
        if (list.length) rows.push({ section: T("Recordings") });
        list.forEach(function (r) {
            var st = r.state === "scheduled" ? T("To Come") : r.state === "recording" ? T("Recording…") : r.state === "failed" ? T("Failed") : "";
            rows.push({ label: r.title, value: st, desc: TV.rec.label(r) + (r.err && r.state !== "done" ? " · " + TV.rec.errText(r) : ""), acc: "chevron",
                run: function () { TV.rec.menu(r, function () { redraw(); }); } });
        });
        if (!list.length) rows.push({ label: T("No recordings yet"), desc: T("In Live TV or the Guide, hold OK on a channel or a program, then Record.") });
        // (2.0, n°10) the series recorded by themselves
        var rl = TV.rec.rules();
        if (rl.length) rows.push({ section: T("Recorded Every Time") });
        rl.forEach(function (r) {
            rows.push({ label: r.title, value: r.name, acc: "chevron", desc: T("Every airing on {name}, the guide's next two days planned as they come.", { name: r.name }),
                run: function () { TV.menu(r.title, [{ label: T("Stop Recording Every Airing"), icon: "trash", danger: true, run: function () { TV.rec.dropRule(r); redraw(); } }]); } });
        });
        return { title: T("Recordings"), icon: "rec", rows: rows, rebuild: recordingsPage,
            desc: T("Channels recorded to a USB drive plugged into the screen: now, or a program of the guide (OK held on it). The screen stays on while it records.") };
    }
    // "+1 h", "-30 min" (Clock)
    function shiftName(m) { if (!m) return "0 h"; var a = Math.abs(m), h = Math.floor(a / 60), r = a % 60; return (m < 0 ? "-" : "+") + (h ? h + " h" : "") + (r ? (h ? " " : "") + r + " min" : ""); }
    /* ---------- (2.0, #65) Home: its rows as you want them, and your own collections ---------- */
    function homePrefsCopy() { var p = TV.pref("homeRows") || {}; return { order: (p.order || []).slice(), hidden: JSON.parse(JSON.stringify(p.hidden || {})), names: JSON.parse(JSON.stringify(p.names || {})), shown: JSON.parse(JSON.stringify(p.shown || {})) }; }
    // shift: a row moved up (-1) or down (1), the focus goes with it
    function saveHome(p, shift) { TV.setPref("homeRows", p); if (TV.homeRows) TV.homeRows.changed(); redraw(shift ? (nav ? nav.index : 0) + shift : undefined); }
    function colList() { var l = TV.pref("collections"); return Array.isArray(l) ? l.filter(function (c) { return c && c.id; }) : []; }
    function homePage() {
        var rows = [], list = TV.homeRows ? TV.homeRows.list() : [], p = homePrefsCopy();
        rows.push({ section: T("Rows on Home") });
        list.forEach(function (r, i) {
            // (2.5, #147) a streaming service's row is off until turned on (shown), the others on until hidden
            var svc = r.id.indexOf("svc:") === 0, hidden = svc ? !p.shown[r.id] : !!p.hidden[r.id], name = p.names[r.id] || r.name;
            rows.push({ label: name, value: hidden ? T("row|Hidden") : T("row|Shown"), acc: "chevron", run: function () { TV.menu(name, function () {
                // (2.4.9, #174) made again after each move: its place in the list as it is now
                var ids = TV.homeRows.list().map(function (x) { return x.id; }), at = ids.indexOf(r.id);
                function move(d) {
                    if (at + d < 0 || at + d >= ids.length) return;
                    ids.splice(at + d, 0, ids.splice(at, 1)[0]);
                    var q = homePrefsCopy(); q.order = ids; saveHome(q, d);
                }
                var items = [
                    { label: hidden ? T("Show") : T("Hide"), icon: hidden ? "eye" : "eyeOff", run: function () { var q = homePrefsCopy(), m = svc ? q.shown : q.hidden; if (m[r.id]) delete m[r.id]; else m[r.id] = 1; saveHome(q); } }
                ].concat(TV.moveItems(at, ids.length, move));
                if (r.id !== "genres" && r.id !== "live" && r.id.indexOf("u:") !== 0) items.push({ label: T("Rename"), icon: "pencil", run: function () {
                    TV.prompt({ title: T("Rename"), value: name, placeholder: r.name, onDone: function (v) {
                        var q = homePrefsCopy(); v = String(v || "").trim();
                        if (!v || v === r.name) delete q.names[r.id]; else q.names[r.id] = v.slice(0, 60);
                        saveHome(q);
                    } });
                } });
                return items;
            }, { side: true }); } });
        });
        // (2.5, #147) "Netflix Movies", "HBO Max Series"…: turned on with the services
        if (TV.catalog && TV.platforms && TV.meta.enabled()) rows.push({ label: T("Rows of the Streaming Services"), acc: "chevron", icon: "film", desc: T("A row of a service's movies or of its series, such as Netflix Movies or HBO Max Series."), run: function () { push(platformsPage()); } });
        // (2.4.3, #158) the genres and the years you like, for Top Picks for You (js/home.js taste)
        if (TV.meta.enabled() && !TV.SMALL) rows.push({ label: T("Top Picks for You"), acc: "chevron", icon: "star", desc: T("Your favorite genres in order, and from which year: your picks follow them."), run: function () { push(picksPage()); } });
        // (3.1, #196) js/home.js pickFeatured
        rows.push({ label: T("My List in the Banner"), value: TV.pref("bannerMine") ? T("On") : T("Off"), desc: ownDesc(T("The big titles at the top of Home also show what you keep in My List and have not watched yet.")),
            run: function () { TV.setPref("bannerMine", !TV.pref("bannerMine")); if (TV.homeRows) TV.homeRows.changed(); redraw(); } });
        // (2.4.9, #172) the collections are the whole screen's: a kids profile shows, hides and moves their rows, no more
        if (asKid) {
            rows.push({ label: T("Back to the Usual Home"), icon: "restart", desc: T("Every row shown again, in its usual order and with its usual name."), run: function () { TV.setPref("homeRows", null); if (TV.homeRows) TV.homeRows.changed(); TV.toast(T("Home is back as usual")); redraw(); } });
            return { title: T("Home"), icon: "grid", rows: rows, rebuild: homePage, desc: T("Show, hide, move and rename the rows of your Home.") };
        }
        rows.push({ section: T("Your Collections") });
        colList().forEach(function (c) { rows.push({ label: c.name, value: c.manual || c.kind === "mixed" ? T("Movies and Series") : c.kind === "series" ? T("Series") : T("Movies"), acc: "chevron", run: function () { push(collectionPage(c.id)); } }); });
        rows.push({ label: T("New Collection"), icon: "plus", acc: "chevron", desc: T("A row of Home made from what you choose: an original language, a genre, a minimum rating, years. It fills itself with what your playlists have, and keeps up when new titles come."), run: function () { push(collectionPage(null)); } });
        rows.push({ label: T("Back to the Usual Home"), icon: "restart", desc: T("Every row shown again, in its usual order and with its usual name. Your collections stay."), run: function () { TV.setPref("homeRows", null); if (TV.homeRows) TV.homeRows.changed(); TV.toast(T("Home is back as usual")); redraw(); } });
        return { title: T("Home"), icon: "grid", rows: rows, rebuild: homePage, desc: ownDesc(T("Show, hide, move and rename the rows of Home, and make your own collections.")) };
    }
    var COL_LANGS = ["en", "fr", "es", "de", "it", "pt", "nl", "sv", "da", "no", "fi", "pl", "tr", "ar", "hi", "ja", "ko", "zh", "ru", "el", "he", "th", "id"];
    var colGenres = {};
    function picksPage() {
        var rows = [], gl = colGenres.movie, mine = TV.pref("picksGenres"), from = +TV.pref("picksFrom") || 0;
        mine = Array.isArray(mine) ? mine : [];
        if (!gl) TV.meta.genres("movie").then(function (l) {
            colGenres.movie = (l || []).filter(function (g) { return typeof g.id === "number" || /^\d+$/.test(String(g.id)); });
            if (pages[pages.length - 1].rebuild === picksPage) redraw();
        });
        function nameOf(id) { return ((gl || []).filter(function (g) { return +g.id === +id; })[0] || {}).name || String(id); }
        function save(l, shift) { TV.setPref("picksGenres", l.length ? l : null); if (TV.homeRows) TV.homeRows.changed(); redraw(shift ? (nav ? nav.index : 0) + shift : undefined); }
        mine.forEach(function (id, i) {
            rows.push({ label: (i + 1) + ".  " + nameOf(id), acc: "chevron", run: function () {
                TV.menu(nameOf(id), function () {
                    var l = (TV.pref("picksGenres") || []).slice(), at = l.indexOf(id);
                    return TV.moveItems(at, l.length, function (d) { l.splice(at + d, 0, l.splice(at, 1)[0]); save(l, d); }).concat([
                        { label: T("Remove"), icon: "trash", danger: true, run: function () { l.splice(at, 1); save(l); } }]);
                }, { side: true });
            } });
        });
        if (mine.length < 8) rows.push({ label: T("Add a Genre"), icon: "plus", acc: "chevron", desc: T("The first one counts the most."), run: function () {
            var left = (gl || []).filter(function (g) { return mine.map(Number).indexOf(+g.id) < 0; });
            if (left.length) TV.menu(T("Genre"), left.map(function (g) { return { label: g.name, run: function () { save(mine.concat([+g.id]), 1); } }; }));
        } });
        var years = [[0, T("Any")]], now = new Date().getFullYear();
        [now - 1, 2020, 2015, 2010, 2000, 1990, 1980, 1970].forEach(function (y) { years.push([y, String(y)]); });
        rows.push({ label: T("Released From"), value: from ? String(from) : T("Any"), acc: "chevron", run: function () {
            TV.menu(T("Released From"), years.map(function (o) { return { label: o[1], check: from === o[0], focus: from === o[0], run: function () { TV.setPref("picksFrom", o[0]); if (TV.homeRows) TV.homeRows.changed(); redraw(); } }; }));
        } });
        rows.push(toggleRow(T("What You Watched Counts as Liked"), "autoLike", T("A movie watched to the end, or a series with three episodes watched, counts as liked until you give it your own rating on its page."), function () { if (TV.homeRows) TV.homeRows.changed(); }));
        return { title: T("Top Picks for You"), icon: "star", rows: rows, rebuild: picksPage,
            desc: T("Top Picks come from what you liked and watched. The genres you choose here go first, in your order, and only titles released from the year you choose are shown.") };
    }
    function collectionPage(id) {
        var all = colList(), c = all.filter(function (x) { return x.id === id; })[0], draft = c ? JSON.parse(JSON.stringify(c)) : { id: "", name: "", kind: "movies", lang: "", genre: 0, rating: 0, from: 0, to: 0, sort: "popular" };
        function page() {
            var rows = [], kind = draft.kind === "series" ? "tv" : "movie", gl = colGenres[kind];
            if (!gl) TV.meta.genres(kind).then(function (l) { colGenres[kind] = (l || []).filter(function (g) { return typeof g.id === "number" || /^\d+$/.test(String(g.id)); }); redraw(); });
            function pick(title, list, key) {
                TV.menu(title, list.map(function (o) { return { label: o[1], check: draft[key] === o[0], focus: draft[key] === o[0], run: function () { draft[key] = o[0]; if (key === "kind") draft.genre = 0; redraw(); } }; }));
            }
            var genreName = !draft.genre ? T("Any") : ((gl || []).filter(function (g) { return +g.id === +draft.genre; })[0] || {}).name || String(draft.genre);
            var sorts = [["popular", T("Most Popular")], ["rating", T("Best Rated")], ["new", T("Newest")], ["added", T("Recently Added")]];
            var years = [[0, T("Any")]], now = new Date().getFullYear();
            [now - 1, 2020, 2015, 2010, 2000, 1990, 1980, 1970, 1960, 1950].forEach(function (y) { years.push([y, String(y)]); });
            var untilYears = [[0, T("Any")]];
            [now - 1, 2020, 2015, 2010, 2000, 1990, 1980, 1970].forEach(function (y) { untilYears.push([y, String(y)]); });
            rows.push({ label: T("Name"), value: draft.name || T("name|Not Chosen"), acc: "chevron", run: function () {
                TV.prompt({ title: T("Name of the Collection"), value: draft.name, placeholder: T("Top Swedish Movies"), onDone: function (v) { draft.name = String(v || "").trim().slice(0, 60); redraw(); } });
            } });
            // (2.0, n°5) its cover, and the titles you added yourself (a title's menu, Add to a Collection)
            if (c && TV.collections) {
                var cov = draft.cover && TV.data.fromRef(draft.cover);
                rows.push({ label: T("Cover"), value: cov ? (cov.title || cov.name) : T("The First Four Covers"), acc: "chevron", run: function () {
                    TV.collections.coverMenu(Object.assign({}, c, { cover: draft.cover }), function (nc) { draft.cover = nc.cover; redraw(); });
                } });
                var picks = (draft.picks || []).map(function (p) { return { p: p, it: TV.data.fromRef(p) }; }).filter(function (x) { return x.it; });
                if (picks.length || draft.manual) rows.push({ label: T("Titles You Added"), value: String(picks.length), acc: "chevron", run: function () {
                    if (!picks.length) { TV.toast(T("Nothing in this collection yet: hold OK on a movie or a series, then Add to a Collection.")); return; }
                    TV.menu(T("Remove a Title"), picks.map(function (x) { return { label: x.it.title || x.it.name, icon: "trash", run: function () {
                        draft.picks = (draft.picks || []).filter(function (p) { return p !== x.p; });
                        if (draft.cover && TV.data.fromRef(draft.cover) === x.it) draft.cover = null;
                        redraw();
                    } }; }));
                } });
            }
            if (draft.manual) {
                rows.push({ label: T("Save the Changes"), icon: "check", run: function () {
                    if (!draft.name) { TV.toast(T("Give the collection a name first.")); return; }
                    TV.collections.save(draft);
                    TV.toast(T("“{name}” is on Home", { name: draft.name }));
                    pop();
                } });
                rows.push({ label: T("Delete the Collection"), icon: "trash", danger: true, run: function () {
                    TV.alert({ title: T("Delete “{name}”?", { name: c.name }), message: T("Only the row goes: your playlists don't change."), buttons: [{ label: T("Cancel") },
                        { label: T("Delete"), danger: true, run: function () { TV.setPref("collections", colList().filter(function (x) { return x.id !== c.id; })); if (TV.homeRows) TV.homeRows.changed(); pop(); } }] });
                } });
                return { title: c.name, icon: "grid", rows: rows, rebuild: page, desc: T("A collection of yours: the movies and series you add to it from their menu (hold OK on one).") };
            }
            rows.push({ label: T("Movies or Series"), value: draft.kind === "series" ? T("Series") : T("Movies"), acc: "chevron", run: function () { pick(T("Movies or Series"), [["movies", T("Movies")], ["series", T("Series")]], "kind"); } });
            rows.push({ label: T("Original Language"), value: draft.lang ? (TV.langs ? TV.langs.name(draft.lang) : draft.lang) : T("Any"), acc: "chevron", run: function () {
                pick(T("Original Language"), [["", T("Any")]].concat(COL_LANGS.map(function (l) { return [l, TV.langs ? TV.langs.name(l) : l]; })), "lang");
            } });
            rows.push({ label: T("Genre"), value: genreName, acc: "chevron", run: function () {
                pick(T("Genre"), [[0, T("Any")]].concat((gl || []).map(function (g) { return [+g.id, g.name]; })), "genre");
            } });
            rows.push({ label: T("Minimum Rating"), value: draft.rating ? String(draft.rating).replace(".", TV.locale.indexOf("en") === 0 ? "." : ",") + "+" : T("Any"), acc: "chevron", run: function () {
                pick(T("Minimum Rating"), [[0, T("Any")], [6, "6+"], [6.5, "6.5+"], [7, "7+"], [7.5, "7.5+"], [8, "8+"], [8.5, "8.5+"]], "rating");
            } });
            rows.push({ label: T("Released From"), value: draft.from ? String(draft.from) : T("Any"), acc: "chevron", run: function () { pick(T("Released From"), years, "from"); } });
            rows.push({ label: T("Released Until"), value: draft.to ? String(draft.to) : T("Any"), acc: "chevron", run: function () { pick(T("Released Until"), untilYears, "to"); } });
            rows.push({ label: T("Order"), value: (sorts.filter(function (o) { return o[0] === draft.sort; })[0] || sorts[0])[1], acc: "chevron", run: function () { pick(T("Order"), sorts, "sort"); } });
            rows.push({ label: c ? T("Save the Changes") : T("Make the Collection"), icon: "check", run: function () {
                if (!draft.name) { TV.toast(T("Give the collection a name first.")); return; }
                var l = colList();
                if (!draft.id) draft.id = Date.now().toString(36);
                else { TV.data.forgetGenre(draft.kind, "u:" + draft.id); if (c && c.kind !== draft.kind) TV.data.forgetGenre(c.kind, "u:" + draft.id); }
                var i = -1; l.forEach(function (x, j) { if (x.id === draft.id) i = j; });
                if (i >= 0) l[i] = draft; else l.push(draft);
                TV.setPref("collections", l);
                if (TV.homeRows) TV.homeRows.changed();
                TV.toast(T("“{name}” is on Home", { name: draft.name }));
                pop();
            } });
            if (c) rows.push({ label: T("Delete the Collection"), icon: "trash", danger: true, run: function () {
                TV.alert({ title: T("Delete “{name}”?", { name: c.name }), message: T("Only the row goes: your playlists don't change."), buttons: [{ label: T("Cancel") },
                    { label: T("Delete"), danger: true, run: function () { TV.setPref("collections", colList().filter(function (x) { return x.id !== c.id; })); if (TV.homeRows) TV.homeRows.changed(); pop(); } }] });
            } });
            return { title: c ? c.name : T("New Collection"), icon: "grid", rows: rows, rebuild: page,
                desc: T("Titles from TMDB that fit your choices, the ones your playlists have. Examples: Swedish movies rated 7 and up; thrillers since 2015; series rated 8 and up.") };
        }
        return page();
    }
    /* ---------- (2.0, #76) Streaming Services on Home: the row, and which services it shows ---------- */
    /* (3.0, #159) On: the row is really on Home. It can also be hidden in Settings > Home; On here shows it again there
       too, and Home is made again (it kept its rows of before until the next start) */
    function platformsOn() { return TV.pref("platformRow") !== false && !(homePrefsCopy().hidden || {}).platforms; }
    function homeAgain() { if (TV.homeRows) TV.homeRows.changed(); }
    function platformsPage() {
        var rows = [], off = TV.pref("platformOff") || {};
        rows.push({ label: T("On Home"), value: platformsOn() ? T("On") : T("Off"), desc: T("The Streaming Services row on Home."), run: function () {
            var on = !platformsOn(), q = homePrefsCopy();
            TV.setPref("platformRow", on);
            if (on && q.hidden.platforms) { delete q.hidden.platforms; TV.setPref("homeRows", q); }
            homeAgain(); redraw();
        } });
        // (#159) js/home.js platformsMore
        rows.push({ label: T("The Services of Your Playlists"), value: TV.pref("platformMore") === false ? T("Off") : T("On"), desc: T("Hulu, Crunchyroll, Globoplay, Movistar Plus+ and some sixty others: the ones your playlists have a category for show here and on Home, with its titles."),
            run: function () { TV.setPref("platformMore", TV.pref("platformMore") === false); if (TV.homeRows) TV.homeRows.changed(); redraw(); } });
        (TV.platforms ? TV.platforms.all() : []).forEach(function (p) {
            rows.push({ label: p.name, value: off[p.id] ? T("Hidden") : T("Shown"), desc: T("OK held on a service on Home moves it."), run: function () {
                var o = {}, k, now = TV.pref("platformOff") || {};
                for (k in now) o[k] = now[k];
                if (o[p.id]) delete o[p.id]; else o[p.id] = 1;
                TV.setPref("platformOff", o); homeAgain(); redraw();
            } });
        });
        /* (2.5, #147) a row on Home for a service's movies, another for its series ("Netflix Movies"): none at first. Not
           the ones known to have nothing in your playlists. Moved and renamed in Settings > Home, like the other rows. */
        if (TV.catalog && TV.platforms && TV.meta.enabled()) {
            var shown = homePrefsCopy().shown, svcRows = [];
            TV.platforms.all().forEach(function (p) {
                ["movies", "series"].forEach(function (k) {
                    var id = "svc:" + p.id + ":" + k, l = TV.catalog.titles(p, k), on = !!shown[id];
                    if (l && !l.length && !on) return;
                    svcRows.push({ label: TV.catalog.rowName(p, k), value: on ? T("On") : T("Off"), desc: l ? (l.length === 1 ? T("1 title") : T("{n} titles", { n: l.length })) : "", run: function () {
                        var q = homePrefsCopy();
                        if (q.shown[id]) delete q.shown[id]; else q.shown[id] = 1;
                        saveHome(q);
                        // its titles found now, if they were not yet: said under it once they are
                        if (!l) TV.catalog.load(p, k).then(function () { if (pages[pages.length - 1].rebuild === platformsPage) redraw(); });
                    } });
                });
            });
            if (svcRows.length) rows.push({ section: T("Rows on Home") });
            rows.push.apply(rows, svcRows);
        }
        return { title: T("Streaming Services"), icon: "film", rows: rows, rebuild: platformsPage,
            desc: T("Netflix, Prime Video, Disney+ and the others on Home: each one opens its series and movies that your playlists have.") };
    }
    /* ---------- (2.0, #69) Sports Channels: yours first on every match, in your order ---------- */
    function sportsChans() { var p = TV.pref("sportsChannels"); return Array.isArray(p) ? p.filter(function (c) { return c && c.k; }) : []; }
    function sportsChannelsPage() {
        var list = sportsChans(), rows = [];
        function save(l, shift) { TV.setPref("sportsChannels", l); redraw(shift ? (nav ? nav.index : 0) + shift : undefined); }
        list.forEach(function (c, i) {
            rows.push({ label: (i + 1) + ".  " + c.n, acc: "chevron", run: function () {
                TV.menu(c.n, function () {
                    var l = sportsChans(), at = l.map(function (x) { return x.k; }).indexOf(c.k);
                    return TV.moveItems(at, l.length, function (d) { l.splice(at + d, 0, l.splice(at, 1)[0]); save(l, d); }).concat([
                        { label: T("Remove"), icon: "trash", danger: true, run: function () { l.splice(at, 1); save(l); } }]);
                }, { side: true });
            } });
        });
        rows.push({ label: T("Add a Channel"), icon: "plus", acc: "chevron", desc: T("Type a few letters of its name (Sky Sports, Canal+ Foot, beIN…), then choose it."), run: addSportsChannel });
        return { title: T("Sports Channels"), icon: "tv", rows: rows, rebuild: sportsChannelsPage,
            desc: T("Your channels first on every match, in your order: the first one that shows the match is the one OK plays. The others follow, by language.") };
    }
    function addSportsChannel() {
        TV.prompt({ title: T("Add a Channel"), placeholder: T("Sky Sports, Canal+ Foot, beIN…"), onDone: function (v) {
            var q = TV.smart.fold(String(v || "")).replace(/\s+/g, " ").trim(), cat = D.catalog(), seen = {}, found = [];
            if (!q || !cat || !TV.sports) return;
            sportsChans().forEach(function (c) { seen[c.k] = 1; });
            for (var i = 0; i < cat.live.chans.length && found.length < 40; i++) {
                var ch = cat.live.chans[i], nm = ch.cname || ch.name, k = TV.sports.channelKey(nm);
                if (!k || seen[k] || TV.smart.fold(nm).indexOf(q) < 0) continue;
                seen[k] = 1;
                found.push({ k: k, n: nm, cat: (D.catOf(ch) || {}).name || "" });
            }
            if (!found.length) { TV.toast(T("No channel with this name.")); return; }
            TV.menu(T("Choose the Channel"), found.map(function (c) {
                return { label: c.n + (c.cat ? "  ·  " + c.cat : ""), run: function () { var l = sportsChans(); l.push({ k: c.k, n: c.n }); TV.setPref("sportsChannels", l); redraw(); } };
            }));
        } });
    }
    /* ---------- (2.0) Trakt: this profile's Trakt account (js/trakt.js) ---------- */
    function traktPage() {
        var K = TV.trakt, rows = [], u = K.user(), notice = T("APL TV uses Trakt but is not endorsed or certified by Trakt.");
        function sw(label, key, desc) {
            return { label: label, value: K.opt(key) ? T("On") : T("Off"), desc: desc, run: function () { K.setOpt(key, !K.opt(key)); if (key === "ticks" || key === "history") D.ticksChanged(); redraw(); } };
        }
        if (!K.linked()) {
            rows.push({ label: T("Link Trakt"), icon: "link", acc: "chevron", desc: (TV.PHONE || TV.DESKTOP || TV.WEB ? T("A code shown here, typed on Trakt's page: APL TV opens it for you.") : T("A code shown here, typed on Trakt's page with your phone or computer. Nothing to type with the remote.")) + " " + notice,
                run: function () { push(traktLinkPage()); } });
            return { title: "Trakt", icon: "link", rows: rows, rebuild: traktPage,
                desc: T("Your Trakt watchlist becomes My List, what you watch goes to your Trakt history, and what you watched elsewhere gets its tick here.") + " " + notice };
        }
        rows.push({ label: T("Trakt Account"), value: u ? (u.name || u.username) : T("Linked"), desc: T("For this profile only: each profile links its own Trakt account.") + " " + notice });
        rows.push(sw(T("My List and the Watchlist"), "list", T("My List and your Trakt watchlist are one list: a title added or taken out on one side is on the other too.")));
        rows.push(sw(T("Tell Trakt What I Watch"), "scrobble", T("What you finish goes to your Trakt history; where you stopped is kept for Trakt's other apps.")));
        rows.push(sw(T("Ticks From Trakt"), "ticks", T("What Trakt says you watched, here or in another app, is ticked here. Mark as Watched goes to Trakt too.")));
        // (2.3, #123) js/trakt.js: your Trakt history and pauses for Home and Continue Watching
        rows.push(sw(T("What I Watched Elsewhere"), "history", T("What you watched in Trakt's other apps counts here too: in Because You Watched and Top Picks, and in Continue Watching where Trakt says you stopped.")));
        rows.push({ label: T("Sync Now"), icon: "refresh", desc: T("APL TV syncs by itself: when it opens, every 15 minutes, and a few seconds after My List changes."),
            run: function () { busyToast(T("Syncing…")); K.syncNow().then(function () { TV.toast(T("Synced")); redraw(); }); } });
        rows.push({ label: T("Unlink Trakt"), icon: "signOut", desc: T("Your Trakt account keeps everything. This profile no longer talks to it."), run: function () {
            TV.alert({ title: T("Unlink Trakt?"), message: T("Your Trakt account keeps everything. This profile no longer talks to it."), buttons: [{ label: T("Cancel") },
                { label: T("Unlink"), danger: true, run: function () { K.unlink(); TV.toast(T("Trakt unlinked")); redraw(); } }] }); } });
        return { title: "Trakt", icon: "link", rows: rows, rebuild: traktPage, desc: T("For this profile only: each profile links its own Trakt account.") + " " + notice };
    }
    function traktLinkPage() {
        var here = TV.PHONE || TV.DESKTOP || TV.WEB, scan = T("On your phone or computer, scan the code (or go to the address under it) and sign in to Trakt.");
        return codePage({ title: T("Link Trakt"), log: "trakt", start: TV.trakt.startLink, scan: scan,
            one: TV.PHONE ? T("Open Trakt's page (the button below) and sign in to Trakt.") : here ? T("Open Trakt's page (the button below, or the address under the code) and sign in to Trakt.") : scan,
            two: T("Type the code shown here, then allow APL TV."), open: T("Open Trakt's Page"),
            linked: function () { var u = TV.trakt.user(); return u ? T("Trakt linked: {name}", { name: u.name || u.username }) : T("Trakt linked"); },
            failed: function (e) { return T("Trakt does not answer right now ({e}).", { e: e.message }); } });
    }
    /* A page with a code to scan or to type on a service's own page, its steps beside it (Trakt).
       o: { title, log, start() -> { code, url, site (the address shown, else url), expires, wait(), check() }, one, two (the
       steps), scan (said when the page can't be opened here), open (the button), linked() and failed(e) (what is said);
       (3.0) three (the third step), other { label, run } (another button), taken(what check() gave), a Promise: the
       caller keeps it and shows the next page itself } */
    var codeLink = null;
    function codePage(o) { return { title: o.title, custom: function () { drawCodeLink(o); }, onLeave: stopCodeLink, rows: [] }; }
    function stopCodeLink() { if (codeLink) { clearTimeout(codeLink.timer); codeLink.stop = true; } codeLink = null; }
    function drawCodeLink(o) {
        stopCodeLink();
        var me = codeLink = { stop: false, timer: null }, here = TV.PHONE || TV.DESKTOP || TV.WEB;
        customTop();
        var qr = el("div", TV.PHONE ? "qr qr--here" : "qr");
        var box = el("div", "qr__box", "<div style='width:400px;height:400px;display:flex;align-items:center;justify-content:center;color:#888;font-size:24px'>" + esc(T("Starting…")) + "</div>");
        var url = el("div", "qr__url"), pin = el("div", "qr__pin qr__pin--big"), state = el("div", "qr__state");
        qr.appendChild(box); qr.appendChild(url); qr.appendChild(pin); qr.appendChild(state);
        var steps = el("div", "steps");
        steps.innerHTML =
            "<div class='step'><b>1</b><span>" + esc(o.one) + "</span></div>" +
            "<div class='step'><b>2</b><span>" + esc(o.two) + "</span></div>" +
            "<div class='step'><b>3</b><span>" + esc(o.three || T("This screen links by itself: My List, your history and your ticks follow.")) + "</span></div>";
        var other = o.other ? el("div", "btn", esc(o.other.label)) : null;
        var open = here ? el("div", "btn", esc(o.open)) : null, back = el("div", "btn", esc(T("Cancel"))), btns = el("div", "steps__btns"), link = "";
        if (open) btns.appendChild(open);
        if (other) btns.appendChild(other);
        if (other && TV.PHONE) back = null;                          // (3.0) three don't fit on a phone, whose page has its Back arrow
        if (back) btns.appendChild(back);
        steps.appendChild(btns);
        root.appendChild(qr); root.appendChild(steps);
        nav = new TV.Nav({ onSelect: function (i, t) {
            if (t === open) { if (!link || !openPage(link)) TV.toast(o.scan); return; }
            stopCodeLink();
            if (other && t === other) o.other.run(); else pop();
        } });
        nav.setTiles([open, other, back].filter(Boolean));
        if (TV.shell.focusOn() !== "view") nav.blur();
        o.start().then(function (L) {
            if (me.stop) return;
            link = L.url;
            box.innerHTML = "";
            box.appendChild(TV.qr.canvas(L.url, 400));
            url.textContent = (L.site || L.url).replace(/^https?:\/\//, "");
            pin.textContent = L.code;
            state.innerHTML = "<i></i>" + esc(T("Waiting for the code…"));
            (function poll() {
                if (me.stop) return;
                if (Date.now() > L.expires - 5000) { drawCodeLink(o); return; }          // a new code before this one ends
                me.timer = setTimeout(function () {
                    L.check().then(function (st) {
                        if (me.stop) return;
                        if (!st) { poll(); return; }
                        stopCodeLink();
                        if (o.taken) { state.innerHTML = "<i></i>" + esc(T("Received! Loading…")); o.taken(st).then(null, function (e) { TV.toast(e.message, true); pop(); }); return; }
                        TV.toast(o.linked());
                        pop();
                    }, function (e) {
                        if (me.stop) return;
                        if (e.again) { drawCodeLink(o); return; }
                        if (e.end) { state.textContent = e.message; return; }
                        TV.log(o.log + " link: " + e.message);
                        poll();
                    });
                }, L.wait());
            })();
        }).catch(function (e) {
            if (me.stop) return;
            box.innerHTML = "<div style='width:400px;height:400px;display:flex;align-items:center;justify-content:center;text-align:center;color:#555;font-size:24px;padding:20px'>" +
                esc(e.notReady ? e.message : o.failed(e)) + "</div>";
        });
    }
    function accountPage() {
        var A = TV.account, rows = [];
        if (!A.can()) return { title: T("APL TV Account"), icon: "person", desc: T("This screen cannot encrypt your data, so it cannot use an account."), rows: [] };
        if (!A.signedIn()) {
            // a phone types itself (a code shown on it can't be scanned by it); a computer has its keyboard
            /* (2.3) a browser (http://web.aplsuite.com): no password typed on this page; the sign-in is on aplsuite.com (its
               own https page, opened here or scanned), which gives this page its keys the way a TV gets them */
            if (TV.WEB) {
                rows.push({ label: T("Sign In"), icon: "person", acc: "chevron",
                    desc: T("Sign in on aplsuite.com, in a tab of this browser or with your phone: no password typed on this page."), run: function () { push(linkPage()); } });
                return { title: T("APL TV Account"), icon: "person", rows: rows, rebuild: accountPage,
                    desc: T("One account for all your screens: TVs, phone, tablet, computer. Encrypted on your screen before it leaves: nobody else can read it, not even APL TV.") };
            }
            if (!TV.PHONE) rows.push({ label: T("Sign In With Your Phone"), icon: "phone", acc: "chevron", desc: T("Scan the code with your phone and sign in there: nothing to type with the remote."), run: function () { push(linkPage()); } });
            rows.push({ label: TV.PHONE ? T("Sign In") : TV.DESKTOP ? T("Sign In With the Keyboard") : T("Sign In With the Remote"), icon: TV.PHONE ? "person" : "keyboard", acc: "chevron",
                desc: TV.PHONE || TV.DESKTOP || TV.WEB ? T("Your e-mail address and your password.") : T("Your e-mail address and your password, typed here."), run: function () { push(accountForm({ mode: "in" })); } });
            rows.push({ label: T("Create an Account"), icon: "plus", acc: "chevron", desc: T("Free. An e-mail address and a password: what is on this screen becomes your account's."), run: function () { push(accountForm({ mode: "new" })); } });
            rows.push({ label: T("Forgot Your Password?"), icon: "lock", acc: "chevron", desc: T("With the recovery code given when you created the account, choose a new password. Your data stays."), run: function () { push(accountForm({ mode: "forgot" })); } });
            return { title: T("APL TV Account"), icon: "person", rows: rows, rebuild: accountPage,
                desc: T("One account for all your screens: TVs, phone, tablet, computer. Encrypted on your screen before it leaves: nobody else can read it, not even APL TV.") };
        }
        rows.push({ label: T("E-mail"), value: A.email() });
        // (2.0) Supporter: the plan of the account (js/account.js), asked again with OK
        var pl = A.plan();
        rows.push({ label: T("Supporter"), icon: "star", acc: pl.plan === "free" ? "chevron" : undefined,
            value: pl.plan === "lifetime" ? T("Lifetime") : pl.plan === "supporter" ? T("Until {d}", { d: new Date(pl.until).toLocaleDateString(TV.locale) }) : T("Not Yet"),
            desc: pl.plan === "free" ? T("The Showtime curtain, your own channels, Family Mode, the passport, the video store and more. What is free stays free.")
                : T("Thank you! Everything is on, on every screen of this account. OK: check again."),
            run: function () {
                if (pl.plan === "free") { TV.becomeSupporter("", function () { redraw(); }); return; }
                busyToast(T("Checking…"));
                A.refreshPlan(true).then(function () { TV.toast(T("Checked")); redraw(); }, function (e) { TV.toast(A.why(e), true); });
            } });
        rows.push({ label: T("Sync Now"), value: syncedLabel(), icon: "refresh", desc: A.lastError() || T("Your screens sync by themselves: as soon as a video stops and when APL TV opens. Stop on the TV, go on on your phone."),
            run: function () { busyToast(T("Syncing…")); A.syncNow().then(function () { TV.toast(T("Synced")); redraw(); }, function (e) { TV.toast(A.why(e), true); redraw(); }); } });
        // (2.1.1) your playlists and accounts on your other screens too, when you ask (js/account.js syncs)
        rows.push(toggleRow(T("Sync Playlists and Accounts"), "syncSources", (TV.NO_TORRENTS ? T("Your playlists, their accounts and your TV guides on your other screens too, encrypted like the rest: the server cannot read them. Each screen chooses.") : T("Your playlists, your TV guides, your Plex, Jellyfin and Stremio accounts and your debrid and TMDB keys on your other screens too, encrypted like the rest: the server cannot read them. Each screen chooses. MAC portals stay on their screen.")),
            function () { if (TV.pref("syncSources")) { busyToast(T("Syncing…")); A.syncNow().then(function () { TV.toast(T("Synced")); redraw(); }, function (e) { TV.toast(A.why(e), true); redraw(); }); } }));
        rows.push({ label: T("Your Screens"), icon: "tv", acc: "chevron", desc: T("The screens signed in to your account. Sign one out from here."), run: function () { push(screensPage()); } });
        // (2.3) a TV: APL TV on a phone of the account can control it and send it what it plays (js/remote.js)
        if (TV.remote && TV.remote.there() && !TV.PHONE) rows.push(toggleRow(T("Remote From Your Phone"), "phoneRemote", T("APL TV on a phone signed in to this account can be this screen's remote, and send it a channel, a movie or an episode.")));
        rows.push({ label: T("Sign In Another TV"), icon: "phone", acc: "chevron", desc: T("On the other TV: Settings > APL TV Account > Sign In With Your Phone, then scan its code."), run: function () {
            TV.alert({ title: T("Sign In Another TV"), message: T("On the other TV: Settings > APL TV Account > Sign In With Your Phone, then scan its code."), buttons: [{ label: T("OK") }] }); } });
        rows.push({ label: T("Change Password"), icon: "lock", acc: "chevron", desc: T("Your other screens will have to sign in again."), run: function () { push(accountForm({ mode: "password" })); } });
        rows.push({ label: T("Sign Out"), icon: "signOut", desc: T("What is on this screen stays on it. It no longer follows your account."), run: function () {
            TV.alert({ title: T("Sign Out?"), message: T("What is on this screen stays on it. It no longer follows your account."), buttons: [{ label: T("Cancel") },
                { label: T("Sign Out"), danger: true, run: function () { A.logOut().then(function () { TV.toast(T("Signed out")); pop(); }); } }] }); } });
        // (2.0) an account is deleted on the site only: a Supporter subscription stops there first
        rows.push({ label: T("Delete the Account"), icon: "trash", acc: "chevron", desc: T("On aplsuite.com, signed in with this account: a Supporter subscription stops first, then the account and everything synced are deleted. What is on your screens stays on them."),
            run: function () {
                var link = "https://aplsuite.com/account", here = TV.DESKTOP || TV.TOUCH, node = el("div", "alert__qr"), buttons = [];
                if (!here) node.appendChild(TV.qr.canvas(link, 240));
                node.appendChild(el("div", "alert__qrurl", esc("aplsuite.com/account")));
                if (here) buttons.push({ label: T("Open the Site"), run: function () { if (!TV.openSite(link)) TV.toast("aplsuite.com/account"); } });
                buttons.push({ label: T("OK") });
                TV.alert({ title: T("Delete the Account"), message: T("On aplsuite.com, signed in with this account: a Supporter subscription stops first, then the account and everything synced are deleted. What is on your screens stays on them."), node: node, buttons: buttons });
            } });
        return { title: T("APL TV Account"), icon: "person", rows: rows, rebuild: accountPage,
            desc: T("One account for all your screens: TVs, phone, tablet, computer. Encrypted on your screen before it leaves: nobody else can read it, not even APL TV.") };
    }
    /* (2.5.5, #192) Just signed in: "your screens are in sync" was said while the playlists stayed on the other screen
       (Sync Playlists and Accounts is off until you turn it on) and nothing said so. The account holds playlists this
       screen lacks: asked at once; none anywhere: where to send them from; said as it is otherwise */
    function signedInNow(said) {
        var w = TV.account.waiting();
        if (!w) { TV.toast(said || T("Signed in: your screens are in sync")); return; }
        if (w.miss) {
            TV.alert({ title: T("Bring Your Playlists to This Screen?"), message: T("Your account holds playlists this screen does not have yet. They come with your Plex, Jellyfin and Stremio accounts and your keys, and this screen's go to your account too. To change it later: Settings > APL TV Account > Sync Playlists and Accounts."),
                buttons: [{ label: T("Bring Them"), run: function () {
                    TV.setPref("syncSources", true);
                    busyToast(T("Syncing…"));
                    TV.account.syncNow().then(function () { TV.toast(T("Your playlists are here: APL TV starts again with them.")); setTimeout(function () { global.location.reload(); }, 1200); },
                        function (e) { TV.toast(TV.account.why(e), true); redraw(); });
                } }, { label: T("Not Now") }] });
            return;
        }
        if (!w.there && !D.sources().length) {
            TV.alert({ title: T("Signed In"), message: T("Your history, favorites and settings are here. Your account holds no playlist: on the screen that has yours, turn on Settings > APL TV Account > Sync Playlists and Accounts, then do the same here. Or add your playlist on this screen."), buttons: [{ label: T("OK") }] });
            return;
        }
        TV.toast(said || T("Signed in: history, favorites and settings are in sync. Playlists stay on each screen."));
    }
    function accountForm(f) {
        var A = TV.account, rows = [];
        function field(label, key, opts) {
            opts = opts || {};
            var shown = f[key] ? (opts.secret ? new Array(Math.min(f[key].length, 12) + 1).join("•") : f[key]) : T("Not set");
            rows.push({ label: label, value: shown, acc: "chevron", desc: opts.desc, secret: opts.secret, run: function (row) {
                // an e-mail has no space: a phone's keyboard adds one after a dot ("apltv. s7@…") and the address was refused
                edit(row, { value: f[key] || "", secret: opts.secret, onDone: function (v) { f[key] = key === "email" ? String(v || "").replace(/\s+/g, "") : String(v || "").trim(); replaceTop(accountForm(f)); } });
            } });
        }
        var titles = { "in": T("Sign In"), "new": T("Create an Account"), forgot: T("Forgot Your Password?"), password: T("Change Password"), "delete": T("Delete the Account") };
        if (f.mode === "in" || f.mode === "new" || f.mode === "forgot") field(T("E-mail"), "email");
        if (f.mode === "forgot") field(T("Recovery Code"), "code", { desc: T("The code of 20 letters and digits given when you created the account.") });
        if (f.mode === "password" || f.mode === "delete") field(T("Current Password"), "old", { secret: true });
        if (f.mode === "in") field(T("Password"), "pass", { secret: true });
        if (f.mode === "new" || f.mode === "forgot" || f.mode === "password") {
            field(f.mode === "new" ? T("Password") : T("New Password"), "pass", { secret: true, desc: T("8 characters or more. Only your screens know it: APL TV never sees it.") });
            field(T("Password Again"), "pass2", { secret: true });
        }
        var go = { "in": T("Sign In"), "new": T("Create the Account"), forgot: T("Choose This Password"), password: T("Change Password"), "delete": T("Delete the Account") }[f.mode];
        rows.push({ label: go, action: true, danger: f.mode === "delete", run: function () {
            var needEmail = f.mode === "in" || f.mode === "new" || f.mode === "forgot";
            if (needEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email || "")) { TV.toast(T("This e-mail address does not look right.")); return; }
            if ((f.mode === "password" || f.mode === "delete") && !f.old) { TV.toast(T("Type your current password.")); return; }
            if (f.mode === "in" && !f.pass) { TV.toast(T("Type your password.")); return; }
            if (f.mode === "forgot" && String(f.code || "").replace(/[^A-Za-z0-9]/g, "").length !== 20) { TV.toast(T("The recovery code has 20 letters and digits.")); return; }
            if (f.mode === "new" || f.mode === "forgot" || f.mode === "password") {
                if (String(f.pass || "").length < 8) { TV.toast(T("The password needs 8 characters or more.")); return; }
                if (f.pass !== f.pass2) { TV.toast(T("The two passwords are not the same.")); return; }
            }
            busyToast({ "in": T("Signing in…"), "new": T("Creating your account…"), forgot: T("Choosing your new password…"), password: T("Changing your password…"), "delete": T("Deleting your account…") }[f.mode]);
            var job = f.mode === "in" ? A.logIn(f.email, f.pass) : f.mode === "new" ? A.signUp(f.email, f.pass) : f.mode === "forgot" ? A.recover(f.email, f.code, f.pass)
                : f.mode === "password" ? A.changePassword(f.old, f.pass) : A.deleteAccount(f.old);
            job.then(function (res) {
                if (f.mode === "new") { replaceTop(recoveryPage(res)); return; }
                if (f.mode === "in" || f.mode === "forgot") signedInNow(f.mode === "forgot" ? T("New password chosen: you are signed in") : "");
                else TV.toast({ password: T("Password changed"), "delete": T("Account deleted") }[f.mode]);
                pop();                                     // back on the account's page, built again
            }, function (e) { TV.toast(A.why(e), true); });
        } });
        return { title: titles[f.mode], icon: f.mode === "delete" ? "trash" : "person", rows: rows, keep: true,
            desc: f.mode === "new" ? T("What is on this screen (Continue Watching, history, favorites, settings) goes into your new account. Your playlists stay on this screen.")
                : f.mode === "in" ? T("Your account's Continue Watching, history, favorites and settings join what this screen has. If your account holds playlists, APL TV offers to bring them too.")
                : f.mode === "delete" ? T("Your account and everything synced are deleted from APL TV's server. What is on your screens stays on them.")
                : T("OK on a line opens the keyboard. Done to keep the text.") };
    }
    // shown once, after the account is made: the only way back in after a forgotten password
    function recoveryPage(code) {
        return { title: T("Your Recovery Code"), icon: "lock", rows: [
            { label: code, value: "", desc: T("Write it down or take a photo of it, and keep it safe. If you forget your password, it is the only way to get your data back: nobody can do it for you, not even APL TV.") },
            { label: T("I Wrote It Down"), action: true, run: function () { TV.toast(T("Your account is ready: your screens are in sync")); pop(); } }],
            desc: T("Write it down or take a photo of it, and keep it safe. If you forget your password, it is the only way to get your data back: nobody can do it for you, not even APL TV.") };
    }
    function screensPage() {
        var A = TV.account, page = { title: T("Your Screens"), icon: "tv", rows: [{ label: T("Loading…"), value: "" }], desc: T("The screens signed in to your account. Sign one out from here.") };
        A.me().then(function (r) {
            page.rows = (r.devices || []).sort(function (a, b) { return (b.me ? 1 : 0) - (a.me ? 1 : 0) || b.seen - a.seen; }).map(function (d) {
                return { label: (d.device || T("A Screen")) + (d.me ? "  ✓" : ""), value: d.me ? T("This Screen") : ago(d.seen), acc: d.me ? undefined : "chevron",
                    desc: T("Signed in {when}", { when: new Date(d.created).toLocaleDateString(TV.locale) }),
                    run: d.me ? null : function () {
                        TV.alert({ title: T("Sign Out “{name}”?", { name: d.device || T("A Screen") }), message: T("It keeps what is on it, and no longer follows your account."), buttons: [{ label: T("Cancel") },
                            { label: T("Sign Out"), danger: true, run: function () { A.removeDevice(d.id).then(function () { replaceTop(screensPage()); }, function (e) { TV.toast(A.why(e), true); }); } }] });
                    } };
            });
            if (pages[pages.length - 1] === page) replaceTop(page);
        }, function (e) { page.rows = [{ label: A.why(e), value: "" }]; if (pages[pages.length - 1] === page) replaceTop(page); });
        return page;
    }
    /* Signed in from the phone: a code and a QR code on the TV; the phone signs in on APL TV's page and sends this
       screen its key, encrypted for it alone */
    var linkJob = null, linkCodes = 0;
    // a code lasts 10 minutes, then a new one; after the third (30 minutes) the page stops asking the server (a screen
    // left on it asked every 2 seconds all day long)
    function linkPage() { linkCodes = 0; return { title: T("Sign In With Your Phone"), custom: drawLink, onLeave: stopLink, rows: [] }; }
    function stopLink() { if (linkJob) { linkJob.cancel(); linkJob = null; } }
    function drawLink() {
        customTop();
        var qr = el("div", "qr");
        var box = el("div", "qr__box", "<div style='width:400px;height:400px;display:flex;align-items:center;justify-content:center;color:#888;font-size:24px'>" + esc(T("Starting…")) + "</div>");
        var url = el("div", "qr__url"), pin = el("div", "qr__pin qr__pin--big"), state = el("div", "qr__state");
        qr.appendChild(box); qr.appendChild(url); qr.appendChild(pin); qr.appendChild(state);
        var steps = el("div", "steps");
        steps.innerHTML =
            "<div class='step'><b>1</b><span>" + esc(TV.WEB ? T("Open the site, or scan the code with your phone's camera and tap the link.") : T("Scan the code with your phone's camera and tap the link.")) + "</span></div>" +
            "<div class='step'><b>2</b><span>" + esc(TV.WEB ? T("Check that the code on the site is the one shown here, then sign in to your APL TV account (or create it).") : T("Check that the code on the phone is the one shown here, then sign in to your APL TV account (or create it).")) + "</span></div>" +
            "<div class='step'><b>3</b><span>" + esc(T("This screen signs in by itself and gets your Continue Watching, history, favorites and settings.")) + "</span></div>";
        var back = el("div", "btn", esc(T("Cancel"))), site = null, siteUrl = "";
        // (2.3) a browser: the site's page opened in a tab of its own, here (the QR code for a phone still works)
        if (TV.WEB) { site = el("div", "btn", esc(T("Open the Site"))); steps.appendChild(site); }
        steps.appendChild(back);
        root.appendChild(qr); root.appendChild(steps);
        nav = new TV.Nav({ onSelect: function (i, t) { if (t === site) { if (siteUrl) openPage(siteUrl); return; } stopLink(); pop(); } });
        nav.setTiles(site ? [site, back] : [back]);
        if (TV.shell.focusOn() !== "view") nav.blur();
        stopLink();
        var job = linkJob = TV.account.startLink(function () {
            if (linkJob !== job) return;
            linkJob = null;
            signedInNow("");
            pop();
        }, function (e) {
            if (linkJob !== job) return;
            linkJob = null;
            if (e && e.message === "expired") {
                if (++linkCodes < 3) { drawLink(); return; }                      // a code lasts 10 minutes: a new one
                box.innerHTML = "<div style='width:400px;height:400px;display:flex;align-items:center;justify-content:center;text-align:center;color:#555;font-size:24px;padding:20px'>" + esc(T("The code has expired. Open this page again for a new one.")) + "</div>";
                pin.textContent = ""; url.textContent = ""; state.innerHTML = "";
                return;
            }
            state.innerHTML = "<i></i>" + esc(TV.account.why(e));
        });
        job.ready.then(function (info) {
            if (linkJob !== job) return;
            box.innerHTML = "";
            box.appendChild(TV.qr.canvas(info.url, 400));
            url.textContent = info.url.replace(/^https?:\/\//, "").replace(/\?.*$/, "");
            pin.textContent = info.code;
            siteUrl = info.url;
            state.innerHTML = "<i></i>" + esc(T("Waiting for your phone…"));
        }, function (e) {
            box.innerHTML = "<div style='width:400px;height:400px;display:flex;align-items:center;justify-content:center;text-align:center;color:#555;font-size:24px;padding:20px'>" + esc(TV.account.why(e)) + "</div>";
        });
    }

    /* (2.4, #119) the playlists one profile sees: a tick each, at least one; changed on the profile in use, APL TV starts again with them */
    function profileSrcsMenu(pid, after, back) {
        var p = TV.profiles.list().filter(function (x) { return x.id === pid; })[0];
        if (!p) return;
        var all = D.sources(), mine = D.profileSrcs(p), on = mine ? all.filter(function (x) { return mine.indexOf(x.id) >= 0; }).map(function (x) { return x.id; }) : all.map(function (x) { return x.id; });
        function done(ids) {
            D.setProfileSrcs(pid, ids);
            if (after) after();
            if (pid === TV.profiles.current().id) { TV.toast(T("APL TV starts again with this profile's playlists.")); setTimeout(function () { global.location.reload(); }, 1200); }
            else profileSrcsMenu(pid, after, back);
        }
        TV.menu(T("Playlists for {name}", { name: p.name || T("Me") }), [{ label: T("All"), check: !mine, run: function () { done(null); } }].concat(all.map(function (x) {
            var has = on.indexOf(x.id) >= 0;
            return { label: x.name, check: has, run: function () {
                if (has && on.length === 1) { TV.toast(T("A profile sees at least one playlist.")); profileSrcsMenu(pid, after, back); return; }
                done(has ? on.filter(function (y) { return y !== x.id; }) : on.concat([x.id]));
            } };
        })), back ? { onCancel: back } : undefined);
    }
    TV.profileSrcsMenu = profileSrcsMenu;          // Who's Watching > Manage Profiles (js/ui.js)
    // a playlist's page: the profiles that see it
    // at: (2.4) the profile just changed keeps the focus when the menu comes again
    function srcProfilesMenu(sid, after, at) {
        var ps = TV.profiles.list();
        TV.menu(T("Profiles"), ps.map(function (p) {
            var mine = D.profileSrcs(p), has = D.forProfile({ id: sid }, p);
            return { label: p.name || T("Me"), check: has, focus: p.id === at, run: function () {
                var all = D.sources().map(function (x) { return x.id; }), on = mine ? all.filter(function (id) { return mine.indexOf(id) >= 0; }) : all.slice();
                if (has && on.length === 1) { TV.toast(T("A profile sees at least one playlist.")); srcProfilesMenu(sid, after, p.id); return; }
                D.setProfileSrcs(p.id, has ? on.filter(function (id) { return id !== sid; }) : on.concat([sid]));
                if (after) after();
                if (p.id === TV.profiles.current().id) { TV.toast(T("APL TV starts again with this profile's playlists.")); setTimeout(function () { global.location.reload(); }, 1200); }
                else srcProfilesMenu(sid, after, p.id);
            } };
        }));
    }
    function profilePage(id) {
        var p = TV.profiles.list().filter(function (x) { return x.id === id; })[0];
        if (!p) return mainPage();
        var rows = [];
        function upd(f) { TV.profiles.update(id, f); if (TV.paintProfile) TV.paintProfile(); redraw(); }
        rows.push({ label: T("Name"), value: p.name || T("Me"), acc: "chevron", run: function (row) { edit(row, { value: p.name || "", onDone: function (v) { v = String(v || "").trim().slice(0, 30); if (v) upd({ name: v }); } }); } });
        rows.push({ label: T("Color"), value: "", acc: "chevron", run: function () {
            TV.menu(T("Color"), TV.profiles.COLORS.map(function (c, i) { return { label: [T("Blue"), T("Pink"), T("Green"), T("Orange"), T("Purple"), T("Light Blue")][i], check: p.color === c, run: function () { upd({ color: c }); } }; }));
        } });
        rows.push({ label: T("Profile Picture"), value: TV.faceName(p), acc: "chevron", desc: T("An emoji, or a photo chosen on a phone or a computer. It follows the profile on all the screens of your account."),
            run: function () { TV.pickFace({ p: p, onPick: function (x) { upd({ pic: x }); } }); } });
        /* (2.4, #119) its own playlists (two subscriptions, one for each person): only those on this profile, with its
           own favorites and hidden categories; synced with the profiles */
        if (D.sources().length > 1) {
            var mineS = D.profileSrcs(p);
            rows.push({ label: T("Playlists"), value: mineS ? T("{n} of {t}", { n: D.sources().filter(function (x) { return mineS.indexOf(x.id) >= 0; }).length, t: D.sources().length }) : T("All"), acc: "chevron", icon: "list",
                desc: T("The playlists this profile sees. Each one can have its own subscription: the others are not shown nor searched on it, and it keeps its own favorites and hidden categories."),
                run: function () { profileSrcsMenu(id, redraw); } });
        }
        // (#119) and without playlists of its own, its own hidden categories all the same: a copy, changed on its side only
        if (id !== "main" && !(p.srcs && p.srcs.length)) rows.push({ label: T("Its Own Categories"), value: p.own ? T("On") : T("Off"),
            desc: T("On: the countries and categories hidden, their order and the pinned ones are this profile's own. They start as they are now, and the other profiles never change with them."),
            run: function () { upd({ own: p.own ? null : true }); if (id === TV.profiles.current().id) D.rebuild(); } });
        // (2.0, #82) a kids profile that shows only what a grown-up chose
        if (p.kid) rows.push({ label: T("Only Titles You Choose"), value: p.only ? T("On") : T("Off"),
            desc: T("This kids profile shows only the films and series a grown-up chose for kids (a title's menu, from a grown-up's profile: Choose for Kids Profiles). Its channels stay the children's ones."),
            run: function () { upd({ only: p.only ? null : true }); } });
        // (2.4, #114) a kids profile can't open Settings: its Sports tab is chosen here, off until a grown-up turns it on
        if (p.kid) rows.push({ label: T("Sports Tab"), value: p.sports ? T("On") : T("Off"),
            desc: T("The Sports tab on this kids profile: scores and times of the matches. The sports channels stay hidden there."),
            run: function () { upd({ sports: p.sports ? null : true }); if (id === TV.profiles.current().id && TV.shell && TV.shell.retab) TV.shell.retab(); } });
        // (3.1, #212) and its Podcasts tab: on as on the first profile, until a grown-up chooses here
        if (p.kid && TV.podcasts) {
            var podsOn = typeof p.pods === "boolean" ? p.pods : (TV.load("prefs", {}) || {}).podcastsTab !== false;
            rows.push({ label: T("Podcasts Tab"), value: podsOn ? T("On") : T("Off"),
                desc: T("The Podcasts tab on this kids profile, with only podcasts made for children."),
                run: function () { upd({ pods: !podsOn }); if (id === TV.profiles.current().id && TV.shell && TV.shell.retab) TV.shell.retab(); } });
        }
        // (2.4.9, #172) its Home, its colors and its cards: the child's own, unless a grown-up says no
        if (p.kid) rows.push({ label: T("Can Change Its Home and Colors"), value: p.fixed ? T("Off") : T("On"),
            desc: T("On this kids profile, Settings opens a small page with its Home, its colors and its cards, and nothing else. Off: Settings only changes profile."),
            run: function () { upd({ fixed: p.fixed ? null : true }); } });
        rows.push({ label: T("Kids Profile"), value: p.kid ? T("Up to {n} years", { n: p.kid }) : T("Off"), acc: "chevron",
            desc: T("Only the children's categories of your playlists, and the films and series TMDB rates for that age. No adult content, and Settings ask a grown-up's code."),
            run: function () { TV.menu(T("Kids Profile"), TV.kidChoices(p.kid || 0, function (age) { upd({ kid: age || null }); if (id === TV.profiles.current().id) TV.toast(T("Starts again on this profile when you change profile.")); }, function () { redraw(); })); } });
        if (p.kid && TV.family) rows.push(TV.family.row(p, friendsKit));          // (2.5) js/family.js
        // (2.3) Simple TV (js/simpletv.js): only the channels chosen, full screen, for someone who just wants the TV
        // never the first profile: Who's Watching always has a way out of Simple TV
        if (TV.simple && id !== "main" && (p.simple || TV.simple.canEdit())) rows.push({ label: T("Simple TV"), value: p.simple ? T("{n} channels", { n: p.simple.length }) : T("Off"), acc: "chevron",
            desc: T("For someone who just wants to watch TV: APL TV opens full screen on the channels you choose, up to 30, and nothing else. OK or Back shows them in a big list. Leaving the profile asks the code of the Settings, when there is one."),
            run: function () { TV.simple.menu(id, function () { if (TV.paintProfile) TV.paintProfile(); redraw(); }); } });
        rows.push({ label: T("Profile Code"), value: p.pin ? T("On") : T("Off"), icon: "lock",
            desc: T("Four digits to open this profile from Who's Watching. Put one on the grown-ups' profiles: a kids profile can't open them without it."),
            run: function () {
                if (p.pin) { TV.askPin({ title: p.name || T("Me"), message: T("Type the code to take it off."), check: function (c) { return TV.pinHash(c) === p.pin; }, onDone: function () { upd({ pin: null }); } }); return; }
                TV.askPin({ title: T("Choose a Code"), message: T("Four digits you will remember."), onDone: function (c1) {
                    setTimeout(function () { TV.askPin({ title: T("Type It Again"), wrong: T("Not the same code: type it again."), check: function (c2) { return c2 === c1; }, onDone: function () { upd({ pin: TV.pinHash(c1) }); TV.toast(T("Profile code saved")); } }); }, 60);
                } });
            } });
        if (p.launcher) rows.push({ label: "APL Launcher", value: T("Linked"), desc: T("Opened from APL Launcher with this person's profile, APL TV opens on this one.") });
        if (id !== TV.profiles.current().id) rows.push({ label: T("Use This Profile"), icon: "restart", run: function () { TV.profiles.switchTo(id); } });
        if (id !== "main") rows.push({ label: T("Delete This Profile"), icon: "trash", danger: true, run: function () {
            TV.alert({ title: T("Delete “{name}”?", { name: p.name || T("Me") }), message: T("Its Continue Watching, My List, likes, favorites and reminders go with it."), buttons: [{ label: T("Cancel") },
                { label: T("Delete"), danger: true, run: function () { var was = id === TV.profiles.current().id; TV.profiles.remove(id); if (was) TV.profiles.switchTo("main"); else { if (TV.paintProfile) TV.paintProfile(); pop(); } } }] });
        } });
        return { title: p.name || T("Me"), icon: "eye", desc: p.kid ? T("Kids profile, up to {n} years.", { n: p.kid }) : p.simple ? T("Simple TV") : T("A profile of this screen."), rows: rows, rebuild: function () { return profilePage(id); } };
    }

    /* ---------- (2.0) the watch history ---------- */
    function dayLabel(t) {
        var d = new Date(t), now = new Date(), a = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        if (t >= a) return T("Today");
        if (t >= a - 86400000) return T("Yesterday");
        return d.toLocaleDateString(TV.locale, { weekday: "long", day: "numeric", month: "long" });
    }
    function historyPage() {
        var rows = [], list = D.history(), lastDay = "";
        if (list.length) rows.push({ label: T("Clear History"), icon: "trash", danger: true,
            desc: T("Recently Watched and Continue Watching are cleared. What you marked watched by hand stays."),
            run: function () {
                TV.alert({ title: T("Clear History?"), message: T("This can't be undone."), buttons: [{ label: T("Cancel") },
                    { label: T("Clear"), danger: true, run: function () { D.clearHistory(); redraw(0); } }] });
            } });
        else rows.push({ label: T("Nothing watched yet") });
        // (2.0, n°69) only the row of titles started: the history and the ticks stay
        if (D.continueWatching(true).length) rows.push({ label: T("Clear Continue Watching"), icon: "trash",
            desc: T("The titles you started leave Continue Watching. What you finished stays ticked."),
            run: function () {
                TV.alert({ title: T("Clear Continue Watching?"), buttons: [{ label: T("Cancel") },
                    { label: T("Clear"), danger: true, run: function () { var n = D.clearContinue(); TV.toast(T("Removed from Continue Watching") + " (" + n + ")"); redraw(0); } }] });
            } });
        list.forEach(function (h) {
            var day = dayLabel(h.at);
            if (day !== lastDay) { rows.push({ section: day }); lastDay = day; }
            var name = h.item.title || h.item.name;
            rows.push({ label: name + (h.ep ? "  ·  " + h.ep : ""), value: TV.hhmm(h.at) + (h.done ? "  ✓" : ""), run: function () {
                TV.menu(name, [
                    { label: T("Open the Page"), icon: "info", run: function () { TV.detail.open(h.item); } },
                    { label: T("Remove from History"), icon: "trash", danger: true, run: function () { D.forgetHistory(h.item); redraw(); } }
                ]);
            } });
        });
        return { title: T("Watch History"), icon: "restart", desc: T("What you watched, the latest first: open it again, or take a title out."), rows: rows, rebuild: historyPage };
    }

    /* ---------- languages, subtitles, hidden titles ---------- */
    function countryName(c) {
        var n = { FR: "France", BE: "Belgique / België", CH: "Suisse / Schweiz", CA: "Canada", US: "United States", GB: "United Kingdom", DE: "Deutschland", ES: "España", IT: "Italia", NL: "Nederland", PT: "Portugal", BR: "Brasil" };
        return n[c] || c;
    }
    function langChoices() { return TV.langs.list.map(function (c) { return [c, TV.langs.name(c)]; }); }
    function langLabel(v, subs) {
        if (v === "auto") return subs ? T("Automatic") : T("Screen Language");
        if (v === "orig") return T("Original Version");
        if (v === "off" || v === "none") return subs ? T("Off") : T("None");
        return TV.langs.name(v);
    }
    // (2.1) a choice among a few: chips under its name on a phone, a menu elsewhere
    /* (3.8.1, #223) the buttons of the player's bar (js/osd.js barList): shown or not, moved, with shortcuts of its menu */
    function buttonsPage() {
        var rows = [];
        [["live", T("Live TV")], ["vod", T("Movies and Series")]].forEach(function (m) {
            function change(fn, shift) {
                var all = JSON.parse(JSON.stringify(TV.pref("osdButtons") || {})), c = all[m[0]] || (all[m[0]] = {});
                c.off = c.off || {}; c.on = c.on || {}; c.order = TV.osd.barList(m[0]).map(function (x) { return x.id; });
                fn(c); TV.setPref("osdButtons", all); redraw(shift ? (nav ? nav.index : 0) + shift : undefined);
            }
            rows.push({ section: m[1] });
            TV.osd.barList(m[0]).forEach(function (b) {
                rows.push({ label: b.label, icon: b.icon, value: b.on ? T("On") : T("Off"), acc: "chevron", run: function () { TV.menu(b.label, function () {
                    var ids = TV.osd.barList(m[0]).map(function (x) { return x.id; }), at = ids.indexOf(b.id);
                    function move(d) { if (at + d >= 0 && at + d < ids.length) change(function (c) { c.order.splice(at + d, 0, c.order.splice(at, 1)[0]); }, d); }
                    return (b.lock ? [] : [{ label: b.on ? T("Hide") : T("Show"), icon: b.on ? "eyeOff" : "eye", run: function () { change(function (c) {
                        if (b.short) { if (b.on) delete c.on[b.id]; else c.on[b.id] = 1; } else if (b.on) c.off[b.id] = 1; else delete c.off[b.id];
                    }); } }]).concat(TV.moveItems(at, ids.length, move));
                }, { side: true }); } });
            });
        });
        if (TV.pref("osdButtons")) rows.push({ label: T("Back to the Usual Buttons"), icon: "restart", run: function () { TV.setPref("osdButtons", null); redraw(); } });
        return { title: T("Player Buttons"), icon: "grid", rows: rows, rebuild: buttonsPage, desc: T("Show, hide and move the buttons of the player. A button shows when what plays has a use for it.") };
    }
    // (3.8.1, #223) the movie or the series whose page APL TV opens on: one of My List, or one you are watching
    function startTitle() {
        var seen = {}, l = [];
        D.continueWatching().map(function (x) { return x.item; }).concat(D.itemsIn("movies", "mylist"), D.itemsIn("series", "mylist")).forEach(function (it) {
            if (it && !seen[it.id]) { seen[it.id] = 1; l.push(["title:" + it.id, it.title || it.name]); }
        });
        if (l.length) setTimeout(function () { choose(T("When APL TV Opens"), "startPlay", l); }, 60);
        else TV.toast(T("Put it in My List first: hold OK on a movie or a series."));
    }
    function choiceRow(label, key, list, desc, after) {
        var cur = TV.pref(key), v = list[0][1];
        list.forEach(function (o) { if (o[0] === cur) v = o[1]; });
        if (phoneLook()) return { label: label, desc: desc, chips: list.map(function (o) {
            return { label: o[1], on: (cur === undefined || cur === null ? list[0][0] : cur) === o[0], run: function () { TV.setPref(key, o[0]); if (after) after(); redraw(); } }; }) };
        return { label: label, value: v, acc: "chevron", desc: desc, run: function () { choose(label, key, list, after); } };
    }
    function guideAgain() {
        TV.toast(T("Updating the TV guide…"));
        TV.epg.loadAll(true).then(function () { TV.toast(T("TV guide updated")); if (visible && !TV.$("menu").classList.contains("is-open") && !pages[pages.length - 1].custom) redraw(); });
    }
    function choose(title, key, list, after) {
        TV.menu(title, list.map(function (o) {
            // opened on the value in use (the sound delay's list has 41 steps: "None" is in its middle)
            // ("": never chosen yet, the value in use has its check mark all the same)
            var on = (TV.pref(key) === undefined || TV.pref(key) === null ? "" : TV.pref(key)) === o[0];
            return { label: o[1], check: on, focus: on, run: function () { TV.setPref(key, o[0]); if (after) after(); redraw(); } };
        }));
    }
    /* (2.5.9, #84) On an LG TV of 1.2 GB the 4K version made the menus slow and a movie's page empty for 40 s: said before
       switching, and once at the start where that version is installed (js/app.js uhdHint) */
    var UHD_SLOW = "This TV has little memory, and in 4K it has four times as much to draw: menus can be slow, and pages slow to appear. 1080p is smoother, and your videos keep their own quality.";
    function lgResolution() {
        function row(uhd) { return { label: uhd ? T("4K (Sharp)") : T("1080p (Smooth)"), check: !!TV.UHD_PAGE === uhd, focus: !!TV.UHD_PAGE === uhd, run: function () { if (!!TV.UHD_PAGE !== uhd) ask(uhd); } }; }
        function ask(uhd) { askUhd(uhd, uhd && TV.AUTO_LIGHT); }
        TV.menu(T("Interface Resolution"), [row(false), row(true)]);
    }
    function askUhd(uhd, slow) {
        return TV.alert({ title: uhd ? T("Switch to 4K?") : T("Switch to 1080p?"),
            message: (slow ? T(UHD_SLOW) + "\n" : "") + T("APL TV installs its other version, closes, and can be opened again about a minute later. Your playlists and settings stay."),
            buttons: [{ label: T("Switch"), run: function () {
                TV.toast(T("Installing. APL TV closes by itself."));
                TV.updater.ipkSwitch(uhd).then(function (r) {
                    if (r === "no-hbc") TV.alert({ title: T("Interface Resolution"), message: T("From here, it needs the Homebrew Channel on the TV. Without it, install {file} from github.com/Knikt/APL-TV/releases.", { file: uhd ? "apl-tv-lg-webos-4k.ipk" : "apl-tv-lg-webos.ipk" }), buttons: [{ label: T("OK") }] });
                    else if (r !== "going") TV.toast(T("This version isn't online yet. Try again later."));
                });
            } }, { label: T("Cancel") }], focus: uhd && slow ? 1 : 0 });
    }
    function subStylePage() {
        var O = TV.subtitles.options;
        var SW = { white: "#fff", yellow: "#ffd60a", cyan: "#64d2ff", green: "#30d158" };
        function row(label, key, list) {
            // (2.1) a phone: every choice in sight under its name, the preview above changing at once (a menu over it hid it)
            if (phoneLook()) return { label: label, chips: list.map(function (o) {
                return { label: T(o[1]), swatch: key === "subColor" ? SW[o[0]] : "", on: TV.pref(key) === o[0], run: function () { TV.setPref(key, o[0]); TV.subtitles.apply(); redraw(); } }; }) };
            var v = ""; list.forEach(function (o) { if (o[0] === TV.pref(key)) v = T(o[1]); });
            return { label: label, value: v, acc: "chevron", run: function () { choose(label, key, list.map(function (o) { return [o[0], T(o[1])]; }), TV.subtitles.apply); } };
        }
        return { title: T("Subtitle Style"), icon: "cc", desc: T("What subtitles look like in movies and series."), preview: subPreview, rebuild: subStylePage, rows: [
            row(T("Size"), "subSize", O.size), row(T("Color"), "subColor", O.color), row(T("Background"), "subBg", O.bg), row(T("Position"), "subPos", O.pos)
        ] };
    }
    /* ---------- (2.0, n°128) to another screen (js/account.js moveOut, moveIn) ---------- */
    function takeIt(pk, sum) {
        // the first 4 named (account.js summary), "…" when there are more: "5 playlists" named 4 as if that were all
        var what = sum.playlists ? T("{n} playlists", { n: sum.playlists }) + (sum.names.length ? " (" + sum.names.join(", ") + (sum.playlists > sum.names.length ? ", …" : "") + ")" : "") : T("No playlist");
        TV.alert({ title: T("Replace What Is on This Screen?"),
            message: T("From {from}: {what}, {p} profiles, their lists and settings. What this screen holds now is replaced, then APL TV starts again.", { from: sum.from || "APL TV", what: what, p: sum.profiles || 1 }),
            buttons: [{ label: T("Cancel") }, { label: T("Replace"), danger: true, run: function () {
                try { TV.account.unpackAll(pk); } catch (e) { TV.toast(e.message, true); return; }
                TV.toast(T("Everything is here. APL TV starts again…"), true);
                setTimeout(function () { global.location.reload(); }, 1200);
            } }] });
    }
    function movePage() {
        var rows = [];
        rows.push({ label: T("Send to Another Screen"), icon: "upload", acc: "chevron",
            desc: T("This screen shows a code; type it on the new screen. The code works for one hour, once, and your data travels encrypted: only the code opens it."),
            run: function () {
                TV.toast(T("Sealing your data…"));
                TV.account.moveOut().then(function (r) {
                    var node = el("div", "party"); node.appendChild(el("div", "party__code move__code", esc(r.code)));
                    TV.alert({ title: T("Your Code"), node: node,
                        message: T("On the new screen: Settings, Move to Another Screen, Receive from Another Screen, then type this code. It works until {time}.", { time: TV.hhmm(r.expires) }),
                        buttons: [{ label: T("Done") }] });
                }, function (e) { TV.toast(TV.account.why(e), true); });
            } });
        rows.push({ label: T("Receive from Another Screen"), icon: "download", acc: "chevron",
            desc: T("Type the code the other screen shows. What this screen holds is replaced by what comes."),
            run: function () {
                TV.prompt({ title: T("The Other Screen's Code"), placeholder: "ABCD-EFGH-JK", value: "", onDone: function (v) {
                    TV.toast(T("Opening…"));
                    TV.account.moveIn(v).then(function (r) { takeIt(r.pack, r.sum); }, function (e) { TV.toast(e.code ? TV.account.why(e) : e.message, true); });
                } });
            } });
        // a computer: in a file too (its playlists' addresses and logins are in it)
        if (TV.DESKTOP || TV.WEB) {
            rows.push({ section: T("Backup File") });
            rows.push({ label: T("Save a Backup File"), icon: "download", desc: T("Everything above in one file, in your Downloads. It holds your playlists' logins: keep it for yourself."), run: function () {
                var pk = TV.account.packAll(), a = document.createElement("a"), d = new Date();
                a.href = URL.createObjectURL(new Blob([JSON.stringify(pk)], { type: "application/json" }));
                a.download = "APL TV " + d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2) + ".apltv.json";
                document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
                TV.toast(T("Backup saved"));
            } });
            rows.push({ label: T("Open a Backup File"), icon: "upload", desc: T("A file saved by APL TV on this computer or another one."), run: function () {
                var inp = document.createElement("input");
                inp.type = "file"; inp.accept = ".json,application/json";
                inp.onchange = function () {
                    var f = inp.files && inp.files[0];
                    if (!f) return;
                    var rd = new FileReader();
                    rd.onload = function () {
                        try { var pk = JSON.parse(rd.result); if (!pk || pk.app !== "APL TV") throw 0; takeIt(pk, TV.account.summary(pk)); }
                        catch (e) { TV.toast(T("This is not something of APL TV."), true); }
                    };
                    rd.readAsText(f);
                };
                inp.click();
            } });
        }
        return { title: T("Move to Another Screen"), icon: "tv", rows: rows, rebuild: movePage,
            desc: T("Your playlists, profiles, Continue Watching, My List, favorites and settings, from this screen to another. Signed in to an APL TV account, the new screen gets all but the playlists by itself.") };
    }
    /* (2.0, n°7) Watch Together: join with a code; the party this screen is in, and leave it */
    function partyPage() {
        var P = TV.party, rows = [];
        if (P.active()) {
            rows.push({ label: T("Party Code"), value: P.code().slice(0, 3) + " " + P.code().slice(3), acc: "chevron", desc: T("Show the code to give your friends."), run: function () { P.show(); } });
            rows.push({ label: T("Playing"), value: P.title(), desc: T("Each screen plays it from its own playlists.") });
            if (TV.talk && TV.talk.item()) rows.push({ label: T("Talk While You Watch"), icon: TV.supporter() ? "mic" : "lock", acc: "chevron", desc: T("Your phones carry the voices, never the TV."), run: function () { TV.talk.go(); } });
            if (P.canQueue()) rows.push({ label: T("Watch Next"), value: P.queueSize() ? String(P.queueSize()) : "", icon: "list", acc: "chevron", desc: T("The list for the evening: each title starts for everybody when the one before ends."), run: function () { P.queueMenu(); } });
            if (!P.playing()) rows.push({ label: T("Back to the Party"), icon: "play", acc: "chevron", desc: T("The title starts again here, at the same moment as the others."), run: function () { P.back(); } });
            P.members().forEach(function (n) { rows.push({ label: n, icon: "person", desc: T("In the party.") }); });
            rows.push({ label: T("Leave the Party"), danger: true, desc: T("The others go on without this screen."), run: function () { P.leave(); redraw(); } });
        } else {
            rows.push({ label: T("Join a Party"), acc: "chevron", icon: "plus", desc: T("Type the code of 6 letters and numbers a friend's APL TV shows."), run: function () { P.ask(); } });
            rows.push({ label: T("Start a Party"), desc: T("Play a movie or an episode, hold OK (or open the player's menu), then Watch Together: a code shows, to give your friends.") });
        }
        // (2.5) js/choose.js, js/lobby.js: the friends who are here, in front of this TV
        if (TV.room && TV.room.can() && (TV.choose || TV.lobby)) {
            rows.push({ section: T("In Front of This TV") });
            if (TV.choose) rows.push(TV.choose.row());
            if (TV.lobby) rows.push(TV.lobby.row(push, redraw));
        }
        return { title: T("Watch Together"), icon: "person", desc: T("Friends each on their own APL TV watch the same title at the same moment. Each one plays it from their own playlists."), rows: rows, rebuild: partyPage };
    }
    function subPreview() {
        return "<div class='subprev subSize-" + TV.pref("subSize") + " subColor-" + TV.pref("subColor") + " subBg-" + TV.pref("subBg") + " subPos-" + TV.pref("subPos") + "'>" +
            "<div class='osd__subs'><span>" + esc(T("This is how subtitles look.")) + "</span></div></div>";
    }
    /* (2.6) Hidden Words (js/data.js wordHit) */
    function wordsPage() {
        var l = D.words();
        function said(back) { var n = D.wordCount(); TV.toast((back ? T("“{name}” shown again", { name: back }) + " · " : "") + T("Titles and channels hidden by your words: {n}", { n: n })); }
        var rows = [{ label: T("Add a Word"), icon: "plus", acc: "chevron", desc: T("Only whole words count: “war” hides “War Horse”, not “Wardrobe”. Accents and capitals don't matter."), run: function () {
            TV.prompt({ title: T("Add a Word"), value: "", placeholder: T("Christmas"), onDone: function (v) {
                var w = String(v || "").trim().slice(0, 60), now = D.words();
                if (w.length < 2 && !/[\u3040-\u9fff]/.test(w)) { if (w) TV.toast(T("Two letters at least.")); return; }
                if (now.some(function (x) { return x.toLowerCase() === w.toLowerCase(); }) || now.length >= 100) return;
                D.setWords(now.concat([w])); said(); replaceTop(wordsPage());
            } });
        } }];
        l.forEach(function (w) {
            rows.push({ label: w, icon: "eyeOff", value: T("Hidden"), desc: T("OK takes this word off the list: its titles come back."), run: function () { D.setWords(D.words().filter(function (x) { return x !== w; })); said(w); replaceTop(wordsPage()); } });
        });
        return { title: T("Hidden Words"), icon: "eyeOff", desc: T("Movies, series and channels with one of your words in their name disappear everywhere."), rows: rows, rebuild: wordsPage };
    }
    function themesPage() {
        var on = D.themesOn();
        var rows = TV.meta.themes().map(function (t) {
            var hid = on.indexOf(t.id) >= 0;
            return { label: t.name, value: hid ? T("Theme Hidden") : T("Visible"), desc: T("Titles TMDB tags with this theme disappear from Home, the grids, search and More Like This. A title that is not tagged can still appear: hide it with OK held."),
                run: function () {
                    var l = D.themesOn().slice(), i = l.indexOf(t.id);
                    if (i >= 0) l.splice(i, 1); else l.push(t.id);
                    TV.setPref("hiddenThemes", l);
                    TV.toast(i >= 0 ? T("“{name}” shown again", { name: t.name }) : T("“{name}” hidden", { name: t.name }));
                    D.buildThemes();
                    replaceTop(themesPage());
                } };
        });
        return { title: T("Hidden Themes"), icon: "eyeOff", desc: T("Themes you hide disappear from APL TV."), rows: rows, rebuild: themesPage };
    }
    /* Your own XMLTV guides (#26): an address typed with the remote; OK on one removes it */
    /* An address as typed: "https://" typed twice or not at all (the field showed nothing while typing) */
    function guideUrl(t) {
        t = String(t || "").replace(/\s+/g, "");
        t = t.replace(/^(?:https?:\/*)+(https?:\/\/)/i, "$1");
        if (t && !/^https?:\/\//i.test(t)) t = "https://" + t.replace(/^\/+/, "");
        return t;
    }
    function guidesPage() {
        var list = TV.pref("myGuides") || [];
        // guides added before the fix with "https://https://..." are put right
        var fixed = list.map(guideUrl).filter(function (u, i, a) { return u && a.indexOf(u) === i; });
        if (fixed.join("\n") !== list.join("\n")) { list = fixed; TV.setPref("myGuides", list); TV.epg.loadAll(true); }
        var rows = list.map(function (u) {
            return { label: u.split("/")[2] || u, desc: u, run: function () {
                TV.alert({ title: T("Remove this guide?"), message: u, buttons: [{ label: T("Cancel") }, { label: T("Remove"), run: function () {
                    TV.setPref("myGuides", (TV.pref("myGuides") || []).filter(function (x) { return x !== u; }));
                    TV.epg.loadAll(true);
                    replaceTop(guidesPage());
                } }] });
            } };
        });
        rows.push({ label: T("Add a Guide"), acc: "chevron", icon: "plus", desc: T("The address of an XMLTV guide, .xml or .xml.gz, for example from epgshare01.online."), run: function () {
            // shown in a box while typing (the hidden field alone showed nothing), empty: "https://" is added if missing
            TV.prompt({ title: T("Add a Guide"), placeholder: "https://…", url: true, onDone: function (t) {
                t = guideUrl(t);
                if (!/^https?:\/\/\S+\.\S+/i.test(t)) { TV.toast(T("The address must start with http:// or https://")); return; }
                var l = (TV.pref("myGuides") || []).slice();
                if (l.indexOf(t) < 0) l.push(t);
                TV.setPref("myGuides", l);
                TV.toast(T("Guide added: its programs arrive in a moment"));
                TV.epg.loadAll(true);
                replaceTop(guidesPage());
            } });
        } });
        rows.push(toggleRow(T("Your Guides First"), "myGuidesFirst", T("On: a channel your guide has shows its programs instead of your provider's. Off: your guides only fill the channels without programs."),
            function () { TV.epg.loadAll(true); }));
        return { title: T("Your Guides"), desc: T("XMLTV guides you add, for the channels your provider's guide misses."), rows: rows, rebuild: guidesPage };
    }
    /* (2.4.7, Reddit) Your Logo Packs (js/logopack.js) */
    function logoPacksPage() {
        var P = TV.logoPacks, rows = P.list().map(function (p) {
            return { label: P.nameOf(p.url), value: T("{n} logos", { n: p.n || 0 }), desc: p.url, acc: "chevron", run: function () {
                TV.menu(P.nameOf(p.url), [
                    { label: T("Read It Again"), icon: "refresh", run: function () { TV.toast(T("Reading the logos…")); P.add(p.url).then(function (n) { TV.toast(n ? T("{n} logos", { n: n }) : T("No logo found at this address")); redraw(); }, function () { TV.toast(T("This address doesn't answer")); }); } },
                    { label: T("Remove"), icon: "trash", danger: true, run: function () { P.remove(p.url); redraw(); } }
                ]);
            } };
        });
        rows.push({ label: T("Add a Logo Pack"), acc: "chevron", icon: "plus", desc: T("A folder of logos on GitHub, a JSON list, an M3U playlist, an XMLTV guide, or a text file with one address per line."), run: function () {
            TV.prompt({ title: T("Add a Logo Pack"), placeholder: "https://…", url: true, onDone: function (t) {
                t = guideUrl(t);
                if (!/^https?:\/\/\S+\.\S+/i.test(t)) { TV.toast(T("The address must start with http:// or https://")); return; }
                TV.toast(T("Reading the logos…"));
                P.add(t).then(function (n) { TV.toast(n ? T("{n} logos added: hold OK on a channel, then Change Logo", { n: n }) : T("No logo found at this address"), true); if (pages[pages.length - 1].rebuild === logoPacksPage) redraw(); },
                    function (e) { TV.log("logo pack: " + (e && e.message)); TV.toast(T("This address doesn't answer")); });
            } });
        } });
        return { title: T("Your Logo Packs"), icon: "grid", rows: rows, rebuild: logoPacksPage, desc: T("Your own logos for the channels. Each address is read once, then again after a week.") };
    }
    /* Countries and Categories: the countries and regions of your playlists, most channels and titles first */
    function countriesPage() {
        var rows = D.offGroups().map(function (g) {
            var all = g.off === g.cats.length;
            return { label: g.name + (g.id && g.name !== g.id ? " (" + g.id + ")" : ""), acc: "chevron",
                value: all ? T("Hidden") : g.off ? T("{n} of {m} hidden", { n: g.off, m: g.cats.length }) : T("Visible"),
                desc: g.id ? T("{n} categories. OK: hide the whole country, or only some of its categories.", { n: g.cats.length }) : T("{n} categories without a country in their name. OK: choose the ones to hide.", { n: g.cats.length }),
                run: function () { push(groupPage(g.id)); } };
        });
        if (!rows.length) rows.push({ label: T("No playlist yet"), desc: T("Add one in Settings.") });
        else {
            // (3.5) a playlist of a hundred countries: all of it hidden, then the few you watch shown again
            var gs = D.offGroups(), off = gs.reduce(function (n, g) { return n + g.off; }, 0), total = gs.reduce(function (n, g) { return n + g.cats.length; }, 0), top = [];
            if (off < total) top.push(allRow(true));
            if (off) top.push(allRow(false));
            rows = top.concat([{ section: "" }], rows);
        }
        return { title: T("Countries and Categories"), icon: "eyeOff", desc: T("What you hide here disappears from Live TV, the guide, Movies, Series, Home and search. Your favorite channels stay."), rows: rows, rebuild: countriesPage };
    }
    function allRow(on) {
        var name = on ? T("Hide Everything") : T("Show Everything");
        return { label: name, action: true, desc: on ? T("Every category disappears. Then open a country and show only what you want.") : T("Every country and category comes back."), run: function () {
            TV.alert({ title: name, message: on ? T("Every category disappears. Then open a country and show only what you want.") : T("Every country and category comes back. What you hid one by one is forgotten."),
                buttons: [{ label: T("Cancel") }, { label: on ? T("Hide") : T("Show"), run: function () { D.setAllOff(on); replaceTop(countriesPage()); } }] });
        } };
    }
    function groupPage(id) {
        var g = D.offGroups().filter(function (x) { return x.id === id; })[0];
        if (!g) return countriesPage();
        var whole = (TV.pref("hiddenGroups") || []).indexOf(id) >= 0, rows = [], last = "";
        var KIND = { live: T("Live TV"), movie: T("Movies"), series: T("Series") };
        rows.push({ label: whole ? T("Show Everything from {name}", { name: g.name }) : T("Hide Everything from {name}", { name: g.name }), action: true,
            desc: whole ? T("All its categories come back.") : T("All its categories disappear, and the ones it adds later too."),
            run: function () {
                D.setGroupOff(id, !whole);
                TV.toast(whole ? T("“{name}” shown again", { name: g.name }) : T("“{name}” is hidden", { name: g.name }));
                replaceTop(groupPage(id));
            } });
        g.cats.forEach(function (c) {
            if (c.kind !== last) { last = c.kind; rows.push({ section: KIND[c.kind] || "" }); }
            rows.push({ label: (c.tag ? c.tag + " · " : "") + c.name, value: c.off ? T("Hidden") : T("Visible"),
                desc: (c.kind === "live" ? T("{n} channels.", { n: c.count }) : c.kind === "movie" ? T("{n} movies.", { n: c.count }) : T("{n} series.", { n: c.count })) + " " + T("OK: hide or show this category."),
                run: function () { D.setCatOff(c, !c.off); replaceTop(groupPage(id)); } });
        });
        return { title: g.name, icon: "eyeOff", desc: T("Hidden categories disappear from APL TV. Your favorite channels stay."), rows: rows, rebuild: function () { return groupPage(id); } };
    }
    function hiddenChansPage() {
        var rows = D.hiddenChanList().map(function (h) {
            return { label: h.t, value: new Date(h.at).toLocaleDateString(TV.locale), desc: T("OK: show this channel again."),
                run: function () { D.unhideChan(h.key); TV.toast(T("“{name}” is back", { name: h.t })); replaceTop(hiddenChansPage()); } };
        });
        if (!rows.length) rows.push({ label: T("No hidden channels"), desc: T("Hold OK on a channel, then choose Hide This Channel.") });
        return { title: T("Hidden Channels"), icon: "eyeOff", desc: T("Hidden channels leave your lists, the guide, Home and search. Your favorites and groups keep them. OK on one brings it back."), rows: rows, rebuild: hiddenChansPage };
    }
    function hiddenPage() {
        var rows = D.hiddenList().map(function (h) {
            return { label: h.t, value: h.kind === "series" ? T("Series") : T("Movie"), desc: T("OK: show this title again."),
                run: function () { D.unhide(h.key); TV.toast(T("“{name}” is back", { name: h.t })); replaceTop(hiddenPage()); } };
        });
        if (!rows.length) rows.push({ label: T("No hidden titles"), desc: T("Hold OK on a movie or a series, then choose Hide This Title.") });
        return { title: T("Hidden Titles"), icon: "eyeOff", desc: T("Hidden titles appear nowhere in APL TV. OK on one brings it back."), rows: rows, rebuild: hiddenPage };
    }

    function sourcePage(id) {
        var s = D.sources().filter(function (x) { return x.id === id; })[0];
        if (!s) return mainPage();
        if (s.type === "debrid") return TV.debrid.page(id);            // (3.0) js/debrid.js
        var rows = [];
        /* Off: its channels, movies and series leave APL TV, its catalog stays saved and comes back as it was (#36) */
        rows.push({ label: T("Use This Playlist"), value: s.off ? T("Off") : T("On"),
            desc: T("Off: its channels, movies and series leave APL TV until you turn it on again. Nothing is deleted."),
            run: function () {
                var off = !s.off; s.off = off;
                D.updateSource(id, { off: off });
                D.rebuild();
                // (2.4.2) its saved catalog first: a playlist turned off is not read at the start any more (js/data.js start)
                if (!off && !D.catalogOf(id)) loadWithProgress(s, function () { replaceTop(sourcePage(id)); }, false, true);
                else replaceTop(sourcePage(id));
            } });
        // how far a big portal has got in the background (#36): drawn again every 2 seconds while it loads
        var ld = D.loadingOf && D.loadingOf(id);
        if (ld) rows.push({ label: T("Loading in the Background"), value: ld.share ? Math.round(ld.share * 100) + " %" : "…", desc: ld.text || "" });
        rows.push({ label: T("Name"), value: s.name, acc: "chevron", run: function (row) {
            edit(row, { value: s.name, onDone: function (v) { if (v) { D.updateSource(id, { name: v }); D.rebuild(); } redraw(); } });
        } });
        // (2.4, #119) the profiles that see it (Manage Profiles > a profile > Playlists, the other way round)
        if (TV.profiles.list().length > 1 && D.sources().length > 1) {
            var seeing = TV.profiles.list().filter(function (p) { return D.forProfile(s, p); });
            rows.push({ label: T("Profiles"), value: seeing.length === TV.profiles.list().length ? T("All") : seeing.map(function (p) { return p.name || T("Me"); }).join(", "), acc: "chevron", icon: "person",
                desc: T("The profiles that see this playlist. Taken off a profile, it is not shown nor searched there; its favorites and hidden categories are kept."),
                // (2.4) the page made again: this page has no rebuild, redraw() alone left "All" after a profile was taken off
                run: function () { srcProfilesMenu(id, function () { replaceTop(sourcePage(id)); }); } });
        }
        if (s.type === "xtream") {
            rows.push({ label: T("Server"), value: s.server });
            rows.push({ label: T("Username"), value: s.user });
            rows.push({ label: T("Password"), value: "••••••••", secret: true });
            if (s.account && s.account.max) rows.push({ label: T("Screens at Once"), value: String(s.account.max) });
            // (2.2, #104) its own plots, genres, cast, runtimes, ratings and backdrops first, TMDB's only for what it lacks
            rows.push({ label: T("Playlist Information First"), value: s.ownInfo ? T("On") : T("Off"),
                desc: T("On a title's page, an episode and a cover: this playlist's own plot, genres, director, cast, runtime, year, rating and backdrop, TMDB only filling what it lacks. Off: TMDB's first."),
                run: function () { var on = !s.ownInfo; s.ownInfo = on; D.updateSource(id, { ownInfo: on }); redraw(); } });
            // (2.4, #127) its channels in HLS or MPEG-TS, whatever the other playlists use (js/data.js liveFormatOf)
            var LF = [["", T("Automatic")], ["m3u8", "HLS (m3u8)"], ["ts", "MPEG-TS"]], lfNow = D.liveFormatOf(s).f === "m3u8" ? "HLS" : "MPEG-TS";
            rows.push({ label: T("Live Stream Format"), value: s.liveFmt === "m3u8" ? LF[1][1] : s.liveFmt === "ts" ? LF[2][1] : T("Automatic") + " (" + lfNow + ")", acc: "chevron",
                desc: T("For this playlist's channels. Automatic: the format of Settings > Playback, or the one APL TV found plays best with this provider."),
                run: function () {
                    TV.menu(T("Live Stream Format"), LF.map(function (o) {
                        var on = (s.liveFmt || "") === o[0];
                        // a choice of yours: what APL TV had found for this playlist is forgotten
                        return { label: o[1], check: on, focus: on, run: function () { s.liveFmt = o[0] || undefined; D.updateSource(id, { liveFmt: o[0] || undefined }); D.setLiveFormatAuto(s, ""); redraw(); } };
                    }));
                } });
        } else if (s.type === "stalker") {
            /* (2.0) both can be typed again here: a portal that refused the MAC said "check your details and try again",
               and this page had no way to change them (the playlist had to be deleted and added again) */
            rows.push({ label: T("Portal Address"), value: String(s.portal || "").replace(/^(https?:\/\/[^\/]+).*$/, "$1/…"), acc: "chevron",
                desc: T("For example http://example.com:8080/c/"), run: function (row) {
                    edit(row, { value: s.portal || "", url: true, onCancel: function () { redraw(); }, onDone: function (v) {
                        v = String(v || "").trim();
                        if (!v || v === s.portal) { redraw(); return; }
                        s.portal = v; D.updateSource(id, { portal: v });
                        loadWithProgress(s, function () { replaceTop(sourcePage(id)); });
                    } });
                } });
            rows.push({ label: T("MAC Address"), value: s.mac || "", acc: "chevron",
                desc: T("The one your provider registered, like 00:1A:79:12:34:56."), run: function (row) {
                    edit(row, { value: s.mac || "", onCancel: function () { redraw(); }, onDone: function (v) {
                        var m = TV.stalker && TV.stalker.normMac ? TV.stalker.normMac(v) : "";
                        if (!m) { TV.toast(T("The MAC address must look like 00:1A:79:12:34:56.")); redraw(); return; }
                        if (m === s.mac) { redraw(); return; }
                        s.mac = m; D.updateSource(id, { mac: m });
                        loadWithProgress(s, function () { replaceTop(sourcePage(id)); });
                    } });
                } });
            // (2.0, #82) the MAG box the portal is told it talks to
            if (TV.stalker && TV.stalker.MODELS) rows.push({ label: T("Box Model"), value: TV.stalker.modelOf(s), acc: "chevron",
                desc: T("The MAG box APL TV says it is to the portal. MAG250 suits most portals; if a portal refuses it, choose the model your provider registered (MAG270, MAG322…)."),
                run: function () {
                    TV.menu(T("Box Model"), TV.stalker.MODELS.map(function (mdl) { return { label: mdl, check: TV.stalker.modelOf(s) === mdl, run: function () {
                        s.stb = mdl; D.updateSource(id, { stb: mdl });
                        loadWithProgress(s, function () { replaceTop(sourcePage(id)); });
                    } }; }));
                } });
            // a MAG box's serial number and device IDs, for the portals that check them (issue #19)
            [["sn", T("Serial Number")], ["id1", T("Device ID 1")], ["id2", T("Device ID 2")]].forEach(function (k) {
                rows.push({ label: k[1], value: s[k[0]] || T("Not set"), acc: "chevron", desc: T("Only if your provider asks for it: the serial number and device IDs of the MAG box it registered."), run: function (row) {
                    edit(row, { value: s[k[0]] || "", onDone: function (v) {
                        var ch = {}; ch[k[0]] = String(v || "").trim(); s[k[0]] = ch[k[0]];
                        D.updateSource(id, ch);
                        loadWithProgress(s, function () { replaceTop(sourcePage(id)); });
                    } });
                } });
            });
        } else if (s.type === "jellyfin") {
            rows.push({ label: T("Server"), value: s.server });
            rows.push({ label: T("Username"), value: s.user });
            // changed on the server: typed again here, then signed in once with it (js/media.js stops trying by
            // itself after a refusal). Nothing typed (Back closes the keyboard and keeps the text, js/ui.js): a
            // password already set stays as it is, and no sign-in is sent. The page is built again after, so the
            // row and the source's state show what is now true
            rows.push({ label: T("Password"), value: s.pass ? "••••••••" : T("None"), secret: true, acc: "chevron", run: function (row) {
                edit(row, { value: "", secret: true, onCancel: function () { redraw(); }, onDone: function (v) {
                    if (!v && s.pass) { redraw(); return; }
                    s.pass = v; s.refused = false;
                    D.updateSource(id, { pass: v, refused: false });
                    loadWithProgress(s, function () { replaceTop(sourcePage(id)); });
                } });
            } });
            // (2.1) Quick Connect: signed in again without the password (js/media.js quickConnect)
            if (s.kind !== "emby") rows.push({ label: T("Sign In with Quick Connect"), icon: "phone", acc: "chevron",
                desc: T("No password: a code to type in Jellyfin on your phone or computer (your picture, then Quick Connect)."),
                run: function () { push(qcPage({ server: s.server, name: s.name }, id)); } });
        } else if (s.type === "plex") {
            rows.push({ label: T("Server"), value: s.name });
            rows.push({ label: T("Link the Screen Again"), icon: "link", acc: "chevron", desc: T("If Plex asks for it, or after you changed your Plex password."), run: function () { push(plexPage(s.id)); } });
        } else if (s.type === "stremio") {
            rows.push({ label: T("Account"), value: s.local && !s.authKey ? T("None Needed") : s.email || "Stremio" });
            rows.push({ label: T("How to Add an Addon"), icon: "info", acc: "chevron", desc: T("Step by step: from the catalog, with a link, with an addon's settings."), run: function () { push(stremioGuidePage(id)); } });
            rows.push({ label: T("Your Addons"), value: String((s.addons || []).length), acc: "chevron", desc: T("See, set up, order or remove the addons of your Stremio account, without Stremio's app."), run: function () { push(addonsPage(id)); } });
            rows.push({ label: T("Add an Addon"), icon: "plus", acc: "chevron", desc: T("From Stremio's catalog in a press, or its link pasted from your phone."), run: function () { push(addAddonPage(id)); } });
            // (2.2, #106) the catalogs of the addons (Cinemeta's Popular, New, Featured…) as chips in Movies and Series
            rows.push({ label: T("Catalogs in Movies and Series"), value: s.noCatalogs ? T("Off") : T("On"),
                desc: T("The lists of your addons (Popular, New, Featured, a catalog addon's) in Movies and Series, under Genres. Off: their titles only show in Search."),
                run: function () { var off = !s.noCatalogs; s.noCatalogs = off; D.updateSource(id, { noCatalogs: off }); loadWithProgress(s, function () { replaceTop(sourcePage(id)); }); } });
            // (2.4, #128) Stremio's YouTube addon: its channels and videos (js/ytaddon.js)
            if (TV.ytAddon && TV.ytAddon.addon()) rows.push({ label: T("YouTube Channels"), icon: "tv", acc: "chevron",
                desc: T("The channels and videos of Stremio's YouTube addon, played in APL TV's YouTube player."), run: function () { TV.ytAddon.open(); } });
            // (2.4, #144) your addons asked ahead for the titles of Home's lists: only when you choose it (js/stremio.js wantHas)
            rows.push({ label: T("Check Titles Ahead"), value: TV.pref("addonCheck") === true ? T("On") : T("Off"),
                desc: (TV.NO_TORRENTS ? T("Off: your addons are asked only when you open or play a title. On: up to 40 titles a day are checked ahead, and the ones your addons don't have leave the lists.") : T("Off: your addons are asked for a title's streams only when you open or play it, and Home shows the titles of its lists as Stremio does. On: up to 40 titles a day are checked ahead, one at a time, never with an aggregator or a debrid addon, and the ones your addons don't have leave the lists.")),
                run: function () { TV.setPref("addonCheck", TV.pref("addonCheck") !== true); redraw(); } });
            // your debrid services: the torrents of every addon as direct links
            // (2.0) none of it in the iPhone and iPad App Store build (TV.NO_TORRENTS)
            if (!TV.NO_TORRENTS) {
            // (3.0) js/debrid.js: they have their own pages, in Settings > Playlists too
            rows.push({ label: T("Debrid Service"), value: TV.debrid.names(), icon: "cloud", acc: "chevron",
                desc: T("TorBox, Real-Debrid, AllDebrid or Premiumize: the torrents of all your addons play as direct links, without Stremio's app."),
                run: function () { push(TV.debrid.list().length ? TV.debrid.listPage() : TV.debrid.addPage()); } });
            // torrents play only through a Stremio streaming server (Stremio's app on a computer of your network)
            // Samsung: the torrents play through Stremio's app (its engine), which APL TV opens in the background
            // (2.0) APL TV's own torrent engine (its helper service), or Stremio's app when it is on this TV
            if ((TV.TIZEN || TV.WEBOS || TV.ANDROID || TV.DESKTOP) && !TV.NO_HELPER) {
                var stOk = TV.TIZEN && TV.stremio.stremioInstalled(), mine = TV.pref("torrentEngine") !== "stremio" || !stOk;
                rows.push({ label: T("Torrent Engine"), value: mine ? "APL TV" : T("Stremio on this TV"), acc: stOk ? "chevron" : undefined,
                    desc: mine ? T("APL TV plays the torrents of your addons itself: nothing to install, no debrid needed. A torrent starts in about 10 seconds; the pieces are kept a short while, then deleted.")
                               : T("APL TV opens Stremio in the background when a torrent plays."),
                    run: stOk ? function () { TV.menu(T("Torrent Engine"), [{ label: "APL TV", sub: T("Built in, nothing to install"), check: mine, run: function () { TV.setPref("torrentEngine", "apl"); TV.stremio.reset && TV.stremio.reset(); redraw(); } },
                        { label: T("Stremio on this TV"), sub: T("Stremio's own engine"), check: !mine, run: function () { TV.setPref("torrentEngine", "stremio"); TV.stremio.reset && TV.stremio.reset(); redraw(); } }]); } : undefined });
            }
            rows.push({ label: T("Streaming Server"), value: s.server || T("None"), acc: "chevron",
                desc: T("For the torrents: the address of Stremio's app on a computer of your network, like 192.168.1.20:11470. Direct links play without it."),
                run: function (row) { edit(row, { value: s.server || "", url: true, onDone: function (v) { v = String(v || "").trim(); s.server = v; D.updateSource(id, { server: v }); redraw(); } }); } });
            }
            if (s.local && !s.authKey) rows.push({ label: T("Use a Stremio Account Instead"), icon: "link", acc: "chevron", desc: T("The addons of your Stremio account replace the ones kept here."), run: function () { push(stremioPage(s.id)); } });
            else rows.push({ label: T("Link the Screen Again"), icon: "link", acc: "chevron", desc: T("If Stremio asks for it, or to use another Stremio account."), run: function () { push(stremioPage(s.id)); } });
        } else if (s.type === "free") {
            rows.push({ label: T("Where They Come From"), value: "Wikidata", desc: T("Every movie marked public domain on Wikidata (in the United States for most of them) whose video is on the Internet Archive or Wikimedia Commons. Rights differ from one country to another: check yours before showing a movie in public.") });
        } else if (s.file) {
            rows.push({ label: T("File"), value: s.file, acc: "chevron", desc: T("Choose another file for this playlist: your favorites, the order and the names stay. It is kept on this screen only."), run: function () { chooseList(id); } });
        } else if (s.type !== "folder") rows.push({ label: T("Address"), value: String(s.url || "").replace(/^(https?:\/\/[^\/]+).*$/, "$1/…") });
        if (!ownLibrary(s) && !TV.WEB) rows.push({ label: T("TV Guide Address"), value: s.epg ? s.epg.replace(/^(https?:\/\/[^\/]+).*$/, "$1/…") : (s.type === "xtream" ? T("From the server") : T("From the playlist")), acc: "chevron",
            desc: T("An XMLTV address (.xml or .xml.gz), if your provider gives you one."),
            run: function (row) { edit(row, { value: s.epg || "", url: true, onDone: function (v) { D.updateSource(id, { epg: v }); D.rebuild(); TV.epg.loadAll(true); redraw(); } }); } });
        // the subscription's end, for every playlist that gives it (Xtream, Stalker), as OTT Navigator shows it (#36)
        if (s.account && s.account.exp) rows.push({ label: T("Subscription Ends"), value: new Date(s.account.exp).toLocaleDateString(TV.locale) });
        // (2.4.6, Reddit) when it was read last: people refreshed by hand at each start, not knowing it was up to date
        if (s.at && s.type !== "free") rows.push({ label: T("Last Updated"), value: whenLabel(s.at),
            desc: s.file || s.type === "folder" ? undefined : T("APL TV reads it again by itself when it starts, if the list is a few hours old. Refresh Now does it at once.") });
        // (#179) how often it is read again by itself, and what is taken from it
        if (s.type !== "free" && !s.file && s.type !== "folder") rows.push({ label: T("Automatic Refresh"), value: everyLabel(s.every), acc: "chevron",
            desc: T("How often APL TV reads this playlist again by itself, while nothing plays. The movies and series of a very big playlist come once a day at most."),
            run: function () { TV.menu(T("Automatic Refresh"), [undefined, 1, 3, 6, 12, 24, 72, 0].map(function (h) {
                return { label: everyLabel(h), check: s.every === h, focus: s.every === h, run: function () { s.every = h; D.updateSource(id, { every: h }); redraw(); } };
            })); } });
        if (s.type === "xtream" || s.type === "m3u" || s.type === "stalker") rows.push({ label: T("What to Load"), value: loadLabel(s.skip), acc: "chevron",
            desc: T("Live TV, movies, series: only what you use of this playlist. Less to load, and lighter on the screen."), run: function () { push(loadPage(id)); } });
        // (2.0) how many of the account's connections are in use, as the provider said at the last loading
        if (s.account && +s.account.max) rows.push({ label: T("Connections"), value: (s.account.active !== undefined ? s.account.active + " / " : "") + s.account.max, desc: T("In use / allowed by your subscription, when the playlist was last loaded.") });
        /* The name APL TV gives the provider's server (Reddit: a portal wanted a player's name). Empty: automatic, the
           TV's own, then the players' names if the server refuses it. Not for Stalker (a MAG box's name, always). */
        if (s.type === "xtream" || s.type === "m3u") rows.push({ label: T("User Agent"), value: TV.uaLabel(s.ua), acc: "chevron",
            desc: T("The name APL TV gives your provider's server, for its lists and its streams. Automatic: APL TV tries the names players use if the server refuses it."),
            run: function (row) { uaMenu(row, s.ua, function (v) { D.updateSource(id, { ua: v }); redraw(); }); } });
        // (2.1.3, Reddit) the provider's other addresses for the same account (js/data.js nextServer)
        if (s.type === "xtream" || (s.type === "m3u" && !s.file)) rows.push({ label: T("Backup Servers"), value: (s.backups || []).length ? String(s.backups.length) : T("None"), acc: "chevron",
            desc: T("Other addresses your provider gives for the same account. When the server doesn't answer, APL TV tries them one after the other."),
            run: function () { push(backupsPage(id)); } });
        // (2.3) its guide an hour or more off (js/epg.js shiftOf); a channel can have its own (hold OK on it > TV Guide)
        if (s.type === "xtream" || s.type === "m3u" || s.type === "stalker") rows.push({ label: T("Guide Time Shift"), value: TV.shiftLabel(+s.guideShift || 0), acc: "chevron",
            desc: T("When this playlist's guide is off by an hour or more (a program it shows at 20:00 is on at 21:00), move it here."),
            run: function () {
                var cur = +s.guideShift || 0, list = [];
                [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6].forEach(function (h) {
                    list.push({ label: TV.shiftLabel(h), check: cur === h, run: function () { s.guideShift = h || undefined; D.updateSource(id, { guideShift: h || undefined }); redraw(); } });
                });
                TV.menu(T("Guide Time Shift"), list);
            } });
        rows.push({ label: fmtCount(s), desc: s.error || "" });
        if (s.type === "folder") rows = rows.concat(TV.folders.rows(s, { again: function () { loadWithProgress(D.sources().filter(function (x) { return x.id === id; })[0], function () { replaceTop(sourcePage(id)); }); } }));          // (3.1)
        if (!s.file) rows.push({ label: T("Refresh Now"), icon: "refresh",
            desc: TV.pref("tvGuide") && (s.type === "xtream" || s.type === "m3u" || s.type === "stalker") ? T("This playlist's channels, movies and series. The programs have their own update: Settings, TV Guide.") : undefined, run: function () {
            // asked for here: a Jellyfin or Emby server that refused the password gets one more try (even when the
            // refusal came in the background after this page was drawn)
            if (s.type === "jellyfin" || s.type === "stremio") { s.refused = false; D.updateSource(id, { refused: false }); }
            refreshQuiet([s]);
        } });
        /* (2.1, #84) a big account's channels again in a minute, without its movies and series (a Stalker portal's take
           thousands of pages) */
        if ((s.type === "xtream" || s.type === "stalker") && s.counts && (s.counts.movies || s.counts.series)) rows.push({ label: T("Refresh Channels Only"), icon: "refresh",
            desc: T("Faster: the channels and their categories again, the movies and series stay as they are."),
            run: function () { refreshQuiet([s], true); } });
        rows.push({ label: T("Delete This Playlist"), danger: true, run: function () {
            TV.alert({ title: T("Delete “{name}”?", { name: s.name }), message: T("Its channels, favorites and guide will be removed from APL TV."), buttons: [
                { label: T("Cancel") }, { label: T("Delete"), danger: true, run: function () { D.removeSource(id); pop(); } }] });
        } });
        /* (2.4.4) made again by each redraw: without it a value just changed was saved, and the row still showed the old one
           ("VLC" typed as the User Agent, and "Automatic" came back) */
        var page = { title: s.name, icon: typeIcon(s), desc: typeLabel(s), rows: rows, rebuild: function () { return sourcePage(id); } };
        if (ld) {
            var again = setTimeout(function () { if (pages[pages.length - 1] === page) replaceTop(sourcePage(id)); }, 2000);
            page.onLeave = function () { clearTimeout(again); };
        }
        return page;
    }

    function everyLabel(h) {
        return typeof h !== "number" ? T("Automatic") : !h ? T("Only When I Ask") : h === 1 ? T("Every Hour") : h === 24 ? T("Once a Day") : h % 24 === 0 ? T("Every {n} Days", { n: h / 24 }) : T("Every {n} Hours", { n: h });
    }
    /* (#179) What to Load: a switch each for live TV, movies and series, done once you leave the page (each of them would
       start the playlist's loading again) */
    var LOADS = [["live", "Live TV"], ["movies", "Movies"], ["series", "Series"]];
    function loadLabel(skip) {
        var on = LOADS.filter(function (k) { return !(skip && skip[k[0]]); });
        return on.length === 3 ? T("Everything") : on.map(function (k) { return T(k[1]); }).join(" · ");
    }
    function loadPage(id, skip) {
        var s = D.sources().filter(function (x) { return x.id === id; })[0];
        if (!s) return mainPage();
        if (!skip) { skip = {}; LOADS.forEach(function (k) { skip[k[0]] = !!(s.skip && s.skip[k[0]]); }); }
        var page = { title: T("What to Load"), icon: "download", desc: s.name, rebuild: function () { return loadPage(id, skip); }, rows: LOADS.map(function (k) {
            return { label: T(k[1]), value: skip[k[0]] ? T("Off") : T("On"), run: function () {
                if (!skip[k[0]] && LOADS.filter(function (x) { return !skip[x[0]]; }).length === 1) { TV.toast(T("Keep at least one of the three.")); return; }
                skip[k[0]] = !skip[k[0]]; redraw();
            } };
        }) };
        page.onLeave = function () {
            if (!LOADS.some(function (k) { return skip[k[0]] !== !!(s.skip && s.skip[k[0]]); })) return;
            D.setSkip(id, skip).then(function (more) {
                var now = D.sources().filter(function (x) { return x.id === id; });
                if (skip.live && TV.epg) TV.epg.loadAll(true);
                if (more) refreshQuiet(now, false, function () { if (!skip.live) TV.epg.loadAll(true); });
            });
        };
        return page;
    }

    /* (2.4.4) The User Agent, chosen in a list (it had to be typed): automatic, the players' names, or another one typed.
       done(ua): "" is automatic. The name a server's videos had asked for is forgotten, your choice comes first. */
    function uaMenu(row, cur, done) {
        cur = TV.uaFull(cur);
        function keep(v) { v = TV.uaFull(String(v || "").slice(0, 200)); TV.save("vidUA", {}); done(v); }
        var own = !!cur && !TV.UA_NAMES.some(function (n) { return n[1] === cur; });
        TV.menu(T("User Agent"), [{ label: T("Automatic"), check: !cur, run: function () { keep(""); } }].concat(TV.UA_NAMES.map(function (n) {
            return { label: n[0], check: cur === n[1], run: function () { keep(n[1]); } };
        })).concat([{ label: own ? T("Another Name…") + " (" + cur.slice(0, 24) + ")" : T("Another Name…"), check: own, run: function () {
            edit(row, { value: own ? cur : "", onDone: keep });
        } }]));
    }

    /* (2.1.3, Reddit) A playlist's backup servers: the one in use checked, each one can be used now or deleted, eight at most */
    function backupsPage(id) {
        var s = D.sources().filter(function (x) { return x.id === id; })[0];
        if (!s) return mainPage();
        var list = (s.backups || []).slice(), all = D.servers(s), now = D.serverInUse(s), rows = [];
        function host(u) { return String(u || "").replace(/^https?:\/\//i, "").replace(/^([^\/?#]+).*$/, "$1"); }
        function save(l) { s.backups = l; D.updateSource(id, { backups: l }); if (l.indexOf(now) < 0 && now !== all[0]) D.useServer(s, all[0]); redraw(); }
        all.forEach(function (u, i) {
            rows.push({ label: (i ? T("Backup Server {n}", { n: i }) : T("Main Server")) + (u === now ? "  ✓" : ""), value: host(u), acc: i ? "chevron" : undefined,
                desc: u === now ? T("In use") : "",
                run: i ? function () {
                    TV.menu(host(u), [
                        { label: T("Use It Now"), run: function () { D.useServer(s, u); TV.toast(T("{name} now uses {server}", { name: s.name, server: host(u) })); redraw(); } },
                        { label: T("Delete"), danger: true, run: function () { save(list.filter(function (x) { return x !== u; })); } }]);
                } : function () { if (now !== u) { D.useServer(s, u); redraw(); } } });
        });
        if (list.length < 8) rows.push({ label: T("Add a Backup Server"), icon: "plus", acc: "chevron",
            desc: s.type === "xtream" ? T("Its address, like http://example.com:8080. The same username and password are used.") : T("The playlist's other address (M3U)."),
            run: function (row) { edit(row, { value: "", url: true, onDone: function (v) {
                v = String(v || "").trim().slice(0, 400);
                if (!v) return;
                if (s.type === "xtream") v = D.normServer(v);
                else if (!/^https?:\/\//i.test(v)) v = "http://" + v;
                if (all.indexOf(v) >= 0) { TV.toast(T("This address is already there")); return; }
                save(list.concat([v]));
            } }); } });
        return { title: T("Backup Servers"), icon: "link", desc: s.name, rows: rows, rebuild: function () { return backupsPage(id); } };
    }

    function addPage() {
        /* (2.0) a phone or a computer types the playlist itself first: the QR code only on a computer, no remote */
        var here = TV.PHONE || TV.DESKTOP || TV.WEB;
        var phone = { label: T("From Your Phone"), icon: "phone", acc: "chevron", desc: T("Recommended: scan a QR code, then type or paste your playlist on your phone."), run: function () { push(phonePage()); } };
        var typed = here ? { label: T("Type or Paste Your Playlist"), icon: "keyboard", acc: "chevron", desc: T("Xtream: server, username and password. M3U: one address. Stalker: the portal's address and a MAC address."), run: function () { push(formPage({ type: "xtream" })); } }
            : { label: T("With the Remote"), icon: "keyboard", acc: "chevron", desc: T("Type the address or your Xtream details with the screen's keyboard."), run: function () { push(formPage({ type: "xtream" })); } };
        // (2.5.5, #191) an M3U file: chosen here, or on the phone when the screen has nothing to choose a file with
        var file = { label: T("From a File"), icon: "upload", acc: "chevron", desc: picks() ? T("An M3U playlist kept as a file (.m3u, .m3u8), on this device or a USB drive.") : T("An M3U playlist kept as a file (.m3u, .m3u8): scan a QR code, then choose the file on your phone."), run: function () { chooseList(); } };
        var head = !here ? [phone, typed, file] : TV.DESKTOP ? [typed, phone, file] : [typed, file];
        return { title: T("Add a Playlist"), icon: "plus", desc: here ? T("Your M3U playlist, your Xtream account, a Stalker portal, or your own media server (Jellyfin, Emby, Plex).") : T("Scan the code with your phone to type or paste your playlist there, or use the remote."), rows: head.concat([
            { label: T("Your Media Server"), icon: "film", acc: "chevron", desc: T("Jellyfin, Emby, Plex or Stremio: the movies and series of your own server or account."), run: function () { push(mediaPage()); } }
        ], TV.folders.can() ? [
            // (3.1) js/folders.js
            { label: TV.folders.row().label, icon: "folder", acc: "chevron", desc: TV.folders.row().desc, run: addFolder }
        ] : [], [
            { label: T("Stremio and Nuvio Addons"), icon: "film", acc: "chevron", desc: T("Catalogs, streams and subtitles from the same addons as Stremio and Nuvio. No account needed."), run: addLocalStremio }
        ], TV.NO_TORRENTS ? [] : [
            // (3.0) js/debrid.js
            { label: T("Debrid Service"), icon: "cloud", acc: "chevron", desc: T("Real-Debrid, AllDebrid, Premiumize or TorBox: your addons' torrents as direct links, and your cloud as a library."), run: function () { push(TV.debrid.addPage()); } }
        ], [
            { label: T("Public Domain Movies"), icon: "film", acc: "chevron", desc: T("Hundreds of movies, shorts and cartoons free of rights, from the Internet Archive and Wikimedia Commons. One press."), run: addFree }
        ]) };
    }
    // (3.1, #210) js/folders.js: chosen in the system's own window; one that is there already is only read again
    function addFolder() { TV.folders.addNew(function (src, had) { if (had) { push(sourcePage(had.id)); refreshQuiet([had]); } else addAndLoad(src, null, "m-files"); }); }
    /* (2.5.5, #191) A playlist from a file. A phone, a computer, a browser, an Android TV with a file app: the system's own
       window; another TV: the phone's page sends it. id: a playlist already there, its file changed */
    function picks() {
        if (TV.DESKTOP || TV.WEB || TV.IOS || (TV.ANDROID && TV.TOUCH)) return true;
        try { return !!(TV.ANDROID && global.APLAndroid && global.APLAndroid.filePicker && global.APLAndroid.filePicker()); } catch (e) { return false; }
    }
    function chooseList(id) {
        function phone() { push(phonePage(null, null, { id: id || "" })); }
        if (!picks()) { phone(); return; }
        if (TV.ANDROID && !TV.TOUCH) { TV.menu(T("From a File"), [{ label: T("On This TV or a USB Drive"), icon: "upload", run: pick }, { label: T("From Your Phone"), icon: "phone", run: phone }]); return; }
        pick();
        function pick() {
            var inp = document.createElement("input"), f, old = false, rd;
            inp.type = "file";
            // iPhone and iPad: every file, .m3u is greyed out there otherwise
            if (!TV.IOS) inp.accept = ".m3u,.m3u8,.txt,audio/x-mpegurl,application/x-mpegurl,application/vnd.apple.mpegurl";
            inp.onchange = function () {
                f = inp.files && inp.files[0];
                if (!f) return;
                if (f.size > 100000000) { TV.toast(T("This file is too big (100 MB at most)."), true); return; }
                rd = new FileReader();
                rd.onerror = function () { TV.toast(T("This file could not be read."), true); };
                rd.onload = function () {
                    var s = String(rd.result || "");
                    if (!old && s.indexOf("\uFFFD") >= 0) { old = true; rd.readAsText(f, "windows-1252"); return; }      // an old file, not in UTF-8
                    takeList(id, f.name, s);
                };
                rd.readAsText(f);
            };
            inp.click();
        }
    }
    function takeList(id, name, text, o) {
        if (!/#EXTM3U|#EXTINF/i.test(String(text).slice(0, 4096))) { TV.toast(T("This file is not an M3U playlist."), true); return false; }
        name = String(name || "playlist.m3u").slice(0, 120);
        if (!id) { addAndLoad({ type: "m3u", name: (o && o.name) || "", epg: (o && o.epg) || "", ua: (o && o.ua) || undefined, file: name, text: text }); return true; }
        var s = D.sources().filter(function (x) { return x.id === id; })[0];
        if (!s) return false;
        D.changeFile(id, name, text);
        s.file = name;
        loadWithProgress(s, function (ok) { if (ok) TV.toast(T("“{name}” is ready", { name: s.name })); replaceTop(sourcePage(id)); });
        return true;
    }
    /* Stremio's addons without an account (2.0): nothing to type; already there: its page */
    /* stay: from the Addons help, whose next step is "Add an Addon in its page": that page, not Home */
    function addLocalStremio(stay) {
        var had = D.sources().filter(function (x) { return x.type === "stremio"; })[0];
        if (had) { push(sourcePage(had.id)); return; }
        addAndLoad({ type: "stremio", local: true, name: "Stremio" }, stay === true ? addonsPage : null);
    }
    /* The Public Domain Movies: nothing to type. Already there: its page. */
    function addFree() {
        var had = D.sources().filter(function (x) { return x.type === "free"; })[0];
        if (had) { push(sourcePage(had.id)); return; }
        addAndLoad({ type: "free" });
    }
    function mediaPage() {
        return { title: T("Your Media Server"), icon: "film", desc: T("Your own movies and series, from the server where you keep them. They play straight from it."), rows: [
            { label: "Jellyfin / Emby", icon: "film", acc: "chevron", desc: T("The server's address, then Quick Connect (Jellyfin) or your user name and password."), run: function () { push(formPage({ type: "jellyfin" })); } },
            { label: "Plex", icon: "film", acc: "chevron", desc: T("A code appears on the screen: type it on plex.tv/link with your phone or computer."), run: function () { push(plexPage()); } },
            { label: T("Stremio Addons"), icon: "film", acc: "chevron", desc: T("No account and nothing else to install: APL TV keeps your addons. Cinemeta and OpenSubtitles to start with, then the ones you add."), run: addLocalStremio },
            { label: T("Stremio Account"), icon: "film", acc: "chevron", desc: T("A code appears on the screen: type it on link.stremio.com. The catalogs and streams of your Stremio addons."), run: function () { push(stremioPage()); } }
        ] };
    }

    /* ---------- edit on the phone: a QR code, the phone's page (service.js), its changes applied here ---------- */
    var editTimer = null;
    function editPhonePage(opts) { return { title: (opts && opts.title) || T("Edit on Your Phone"), custom: function () { drawEditPhone(opts); }, onLeave: stopEditPhone, rows: [] }; }
    /* (2.4, a mail of 17/12) The phone's changes are taken even after the code screen is left (Back, Done, another page,
       the screen saver): the session goes on in the background for as long as the phone is used (the helper ends it 4
       hours after its last request), and again after APL TV starts again. Each change of the phone comes a few seconds
       after the last one; the lists are made again at most every 6 s. A flow of its own (opts.take: the addons) ends
       with its screen, as before. */
    var editSess = null, editBusy = false, editHeld = null, editApplied = 0, editToastAt = 0, editLast = "";
    function stopEditPhone() {
        if (editSess && editSess.take) { editEnd(); TV.helper.editClose(); return; }
        if (editSess) editSess.state = null;          // the code screen is gone: in the background now
    }
    function editRun(s, state, take) {
        editSess = { token: s.token, key: s.key, state: state || null, take: take || null, at: Date.now() };
        if (!take) TV.save("editSession", { token: s.token, key: s.key, at: Date.now() });
        if (!editTimer) editTimer = setInterval(editTick, 1500);
    }
    function editEnd() { if (editTimer) { clearInterval(editTimer); editTimer = null; } if (editSess && !editSess.take) TV.drop("editSession"); editSess = null; editHeld = null; }
    function editTick() {
        var s = editSess;
        if (!s || editBusy) return;
        if (editHeld && Date.now() - editApplied >= 6000) editApply();
        editBusy = true;
        TV.helper.editPending(s.token, s.key, shownNow(s)).then(function (r) {
            editBusy = false;
            if (editSess !== s) return;
            if (r.expired) {
                TV.log("phone editor: code " + s.token + " over" + (s.state ? ", a new one" : ""));
                var again = shownNow(s) && s.redraw;
                editEnd();
                if (again) again();
                return;
            }
            if (!r.data) return;
            if (s.take) { s.take(r.data, s.state); return; }
            editHeld = r.data;
            if (Date.now() - editApplied >= 6000) editApply();
        }, function () { editBusy = false; });
    }
    function editApply() {
        var d = editHeld, s = editSess, txt = JSON.stringify(d);
        editHeld = null; editApplied = Date.now();
        if (!d || txt === editLast) return;
        editLast = txt;
        if (!D.applyPhoneEdit(d)) return;
        if (shownNow(s)) s.state.innerHTML = "<i></i>" + esc(T("Your changes are on the TV ({time})", { time: TV.hhmm(new Date()) }));
        if (Date.now() - editToastAt > 60000) { editToastAt = Date.now(); TV.toast(T("Your changes from the phone are on the TV")); }
    }
    // its code on screen now (a page left without a word: not)
    function shownNow(s) { return !!(s && s.state && document.body.contains(s.state)); }
    /* (3.5) The phone is at it: its code on screen (30 minutes at most without a change), or a change less than 3 minutes
       ago. The playlists are not read again meanwhile (js/data.js whenQuiet) */
    TV.phoneEdits = function () {
        var s = editSess, last = s ? Math.max(s.at, editApplied) : 0;
        return !!s && !s.take && Date.now() - last < (shownNow(s) ? 30 : 3) * 60000;
    };
    // APL TV started again while the phone was at it: its changes still come (the helper still has the code)
    setTimeout(function () {
        var was = TV.load("editSession", null);
        if (!was || editSess || !TV.helper || !TV.helper.editPending) return;
        if (!(Date.now() - was.at < 4 * 3600000)) { TV.drop("editSession"); return; }
        TV.log("phone editor: code " + was.token + " followed again after the start");
        editRun(was);
    }, 20000);
    function drawEditPhone(opts) {
        opts = opts || {};
        customTop();
        var qr = el("div", "qr");
        var box = el("div", "qr__box", "<div style='width:400px;height:400px;display:flex;align-items:center;justify-content:center;color:#888;font-size:24px'>" + esc(T("Starting…")) + "</div>");
        var url = el("div", "qr__url"), pin = el("div", "qr__pin"), state = el("div", "qr__state");
        qr.appendChild(box); qr.appendChild(url); qr.appendChild(pin); qr.appendChild(state);
        var steps = el("div", "steps");
        steps.innerHTML =
            "<div class='step'><b>1</b><span>" + esc(T("Connect your phone to the same Wi-Fi as the screen.")) + "</span></div>" +
            "<div class='step'><b>2</b><span>" + esc(T("Open the camera and point it at the code. Tap the link that appears.")) + "</span></div>" +
            "<div class='step'><b>3</b><span>" + esc(opts.step || T("Hide or move categories, make your groups, order your favorites: each change comes to the TV a few seconds later, even after you leave this screen.")) + "</span></div>";
        var back = el("div", "btn", esc(T("Done")));
        steps.appendChild(back);
        root.appendChild(qr); root.appendChild(steps);
        nav = new TV.Nav({ onSelect: function () { stopEditPhone(); pop(); } });
        nav.setTiles([back]);
        if (TV.shell.focusOn() !== "view") nav.blur();
        // the code of the session that runs (the phone still at it): kept, so its page goes on
        var again = editSess && !editSess.take && !opts.take ? { token: editSess.token, key: editSess.key } : null;
        if (editSess) { if (editHeld && !editSess.take) editApply(); if (editSess.take || opts.take) TV.helper.editClose(); editEnd(); }
        var t0 = Date.now(), over = false;
        /* (2.4, #125) "Starting…" never left the screen: after 45 s without the helper, what happened and what to do */
        var slow = setTimeout(function () {
            over = true;
            TV.log("phone editor: no answer from the helper in 45 s");
            failed(new Error(T("the TV's helper did not answer")));
        }, 45000);
        function failed(e) {
            if (!box.parentNode) return;
            box.innerHTML = "<div style='width:400px;height:400px;display:flex;align-items:center;justify-content:center;text-align:center;color:#555;font-size:24px;padding:20px'>" +
                esc(e.old ? (TV.ANDROID ? T("Editing on the phone needs the new app package (.apk), installed once: the app updates itself, but not its package ({v}). With Downloader, code {code}.", { v: apkVersion() || T("older than 1.0.11"), code: "9141513" }) : T("Editing on the phone needs the new install once (APL Launcher Setup or the new package).")) :
                    T("The phone page could not start ({e}). Quit APL TV completely and open it again, or use the remote instead.", { e: e.message })) + "</div>";
        }
        TV.helper.editStart(opts.data ? opts.data() : D.editData(), again).then(function (s) {
            clearTimeout(slow);
            if (over) return;
            var link = s.urls && s.urls[0];
            if (!link) throw new Error(T("The screen is not on a network."));
            TV.log("phone editor: code " + s.token + (again && again.token === s.token ? " kept" : "") + " in " + (Date.now() - t0) + " ms");
            box.innerHTML = "";
            box.appendChild(TV.qr.canvas(link, 400));
            url.textContent = link.replace(/\?.*$/, "");
            pin.textContent = T("Code: {code}", { code: s.token });
            state.innerHTML = "<i></i>" + esc(T("Waiting for your phone…"));
            editRun(s, state, opts.take);
            if (editSess) editSess.redraw = function () { if (document.body.contains(state)) drawEditPhone(opts); };
        }).catch(function (e) {
            clearTimeout(slow);
            TV.log("phone editor: " + (e && e.message));
            if (!over) failed(e);
        });
    }

    // AV Sync: a second each way, every 50 ms (issue #5: "up to 1000 each way, in 50 increments")
    function delaySteps() { var out = []; for (var n = -1000; n <= 1000; n += 50) out.push(n); return out; }
    function delayLabel(n) { return !n ? T("None") : (n > 0 ? "+" : "\u2212") + Math.abs(n) + " ms \u00B7 " + (n > 0 ? T("sound later") : T("sound earlier")); }
    // Android: the sound's delay given to the player at the start and at each change
    (function () {
        var A = global.APLAndroid;
        if (!TV.ANDROID || !A || !A.audioDelay) return;
        try { A.audioDelay(+TV.pref("audioDelay") || 0); } catch (e) {}
        TV.onPref(function (k, v) { if (k === "audioDelay") { try { A.audioDelay(+v || 0); } catch (e) {} } });
    })();
    // (2.0.1) Tunneled Playback: whether a decoder of this device can (asked once), and the choice given to the player
    var tunnelCan = null;
    function canTunnel() {
        if (tunnelCan === null) { try { tunnelCan = !!(global.APLAndroid && global.APLAndroid.canTunnel && global.APLAndroid.canTunnel()); } catch (e) { tunnelCan = false; } }
        return tunnelCan;
    }
    (function () {
        var A = global.APLAndroid;
        if (!TV.ANDROID || !A || !A.tunneling) return;
        try { A.tunneling(!!TV.pref("tunnel")); } catch (e) {}
        TV.onPref(function (k, v) { if (k === "tunnel") { try { A.tunneling(!!v); } catch (e) {} } });
    })();
    // (2.4) Match Frame Rate: whether this screen has several refresh rates (asked once), and the choice given to the player
    var rateCan = null;
    function canMatchRate() {
        if (rateCan === null) { try { rateCan = !!(global.APLAndroid && global.APLAndroid.canMatchRate && global.APLAndroid.canMatchRate()); } catch (e) { rateCan = false; } }
        return rateCan;
    }
    (function () {
        var A = global.APLAndroid;
        if (!TV.ANDROID || !A || !A.matchRate) return;
        try { A.matchRate(TV.pref("matchRate") === "start"); } catch (e) {}
        TV.onPref(function (k, v) { if (k === "matchRate") { try { A.matchRate(v === "start"); } catch (e) {} } });
    })();
    // Android: the version of the package (.apk), which the automatic updates don't change; "" for a package before 1.0.15
    function apkVersion() { try { var A = global.APLAndroid; return A && A.version ? String(A.version() || "") : ""; } catch (e) { return ""; } }

    /* ---------- Plex: a code on the screen, typed on plex.tv/link ---------- */
    var plexTimer = null;
    function plexPage(againId) {
        return { title: "Plex", custom: function () { drawPlex(againId); }, onLeave: stopPlex, rows: [] };
    }
    function stopPlex() { clearInterval(plexTimer); plexTimer = null; }
    function drawPlex(againId) {
        customTop();
        /* (2.0) a phone or a computer opens plex.tv/link itself (a phone: no QR code to scan) */
        var here = openable(), open = here ? el("div", "btn", esc(T("Open the Page"))) : null;
        var qr = el("div", here && TV.PHONE ? "qr qr--here" : "qr");
        var box = el("div", "qr__box", "<div style='width:400px;height:400px;display:flex;align-items:center;justify-content:center;color:#888;font-size:24px'>" + esc(T("Starting…")) + "</div>");
        var url = el("div", "qr__url"), pin = el("div", "qr__pin qr__pin--big"), state = el("div", "qr__state");
        qr.appendChild(box); qr.appendChild(url); qr.appendChild(pin); qr.appendChild(state);
        var steps = el("div", "steps");
        steps.innerHTML =
            "<div class='step'><b>1</b><span>" + esc(here ? T("Open plex.tv/link (the button below) and sign in to Plex.") : T("On your phone or computer, go to plex.tv/link (or scan the code) and sign in to Plex.")) + "</span></div>" +
            "<div class='step'><b>2</b><span>" + esc(T("Type the code shown here.")) + "</span></div>" +
            "<div class='step'><b>3</b><span>" + esc(T("APL TV finds your Plex server and loads its movies and series.")) + "</span></div>";
        var back = el("div", "btn", esc(T("Cancel"))), btns = el("div", "steps__btns");
        if (open) btns.appendChild(open);
        btns.appendChild(back);
        steps.appendChild(btns);
        root.appendChild(qr); root.appendChild(steps);
        nav = new TV.Nav({ onSelect: function (i, t) { if (t === open) { openPage("https://plex.tv/link"); return; } stopPlex(); pop(); } });
        nav.setTiles(open ? [open, back] : [back]);
        if (TV.shell.focusOn() !== "view") nav.blur();
        stopPlex();
        TV.media.plex.pin().then(function (p) {
            box.innerHTML = "";
            box.appendChild(TV.qr.canvas("https://plex.tv/link", 400));
            url.textContent = "plex.tv/link";
            pin.textContent = p.code;
            state.innerHTML = "<i></i>" + esc(T("Waiting for the code…"));
            var t0 = Date.now(), busy = false;
            plexTimer = setInterval(function () {
                if (busy) return;
                if (Date.now() - t0 > 14 * 60000) { stopPlex(); drawPlex(againId); return; }       // a code lasts 15 minutes
                busy = true;
                TV.media.plex.check(p).then(function (token) {
                    busy = false;
                    if (!token || !plexTimer) return;
                    stopPlex();
                    state.innerHTML = "<i></i>" + esc(T("Linked! Finding your server…"));
                    return TV.media.plex.servers(token).then(function (list) { plexChosen(list, token, againId, state); });
                }).catch(function (e) { busy = false; TV.log("plex: " + e.message); });
            }, 2000);
        }).catch(function (e) {
            box.innerHTML = "<div style='width:400px;height:400px;display:flex;align-items:center;justify-content:center;text-align:center;color:#555;font-size:24px;padding:20px'>" +
                esc(T("Plex does not answer right now ({e}).", { e: e.message })) + "</div>";
        });
    }
    function plexChosen(list, token, againId, state) {
        if (!list.length) { state.textContent = T("No Plex server on this account. Is Plex Media Server installed and signed in?"); return; }
        function use(sv) {
            var src = { type: "plex", name: sv.name, token: sv.token, uris: sv.uris, serverId: sv.id, plexToken: token, base: "" };
            if (againId) {
                D.updateSource(againId, { token: sv.token, uris: sv.uris, serverId: sv.id, plexToken: token, base: "" });
                var s = D.sources().filter(function (x) { return x.id === againId; })[0];
                pages = [mainPage()];
                loadWithProgress(s, function () { pages = [mainPage(), sourcePage(againId)]; redraw(); });
                return;
            }
            addAndLoad(src);
        }
        if (list.length === 1) { use(list[0]); return; }
        // several servers (yours, a friend's): you choose
        TV.menu(T("Which Plex Server?"), list.map(function (sv) { return { label: sv.name, icon: "film", run: function () { use(sv); } }; }));
    }

    /* ---------- Stremio: a code on the screen, typed on link.stremio.com ---------- */
    var stremioTimer = null;
    function stremioPage(againId) {
        return { title: "Stremio", custom: function () { drawStremio(againId); }, onLeave: stopStremio, rows: [] };
    }
    function stopStremio() { clearInterval(stremioTimer); stremioTimer = null; }
    function drawStremio(againId) {
        customTop();
        /* (2.0) a phone or a computer opens Stremio's page itself (a phone: no QR code to scan) */
        var here = openable(), open = here ? el("div", "btn", esc(T("Open the Page"))) : null, link = "";
        var qr = el("div", here && TV.PHONE ? "qr qr--here" : "qr");
        var box = el("div", "qr__box", "<div style='width:400px;height:400px;display:flex;align-items:center;justify-content:center;color:#888;font-size:24px'>" + esc(T("Starting…")) + "</div>");
        var url = el("div", "qr__url"), pin = el("div", "qr__pin qr__pin--big"), state = el("div", "qr__state");
        qr.appendChild(box); qr.appendChild(url); qr.appendChild(pin); qr.appendChild(state);
        var steps = el("div", "steps");
        steps.innerHTML =
            "<div class='step'><b>1</b><span>" + esc(here ? T("Open link.stremio.com (the button below) and sign in to Stremio.") : T("On your phone or computer, scan the code or go to link.stremio.com, and sign in to Stremio.")) + "</span></div>" +
            "<div class='step'><b>2</b><span>" + esc(T("Type the code shown here, if it asks for it.")) + "</span></div>" +
            "<div class='step'><b>3</b><span>" + esc(T("APL TV loads the catalogs of your Stremio addons. A title plays from the streams they find.")) + "</span></div>" +
            (TV.TIZEN && !TV.NO_HELPER && !TV.stremio.stremioInstalled() ? "<div class='step'><b>4</b><span>" + esc(T("For the torrents, install the Stremio app from the Samsung store too: APL TV opens it in the background when needed.")) + "</span></div>" : "");
        var back = el("div", "btn", esc(T("Cancel"))), btns = el("div", "steps__btns");
        if (open) btns.appendChild(open);
        btns.appendChild(back);
        steps.appendChild(btns);
        root.appendChild(qr); root.appendChild(steps);
        nav = new TV.Nav({ onSelect: function (i, t) { if (t === open) { if (link) openPage(link); return; } stopStremio(); pop(); } });
        nav.setTiles(open ? [open, back] : [back]);
        if (TV.shell.focusOn() !== "view") nav.blur();
        stopStremio();
        TV.stremio.link.create().then(function (p) {
            link = p.link;
            box.innerHTML = "";
            box.appendChild(TV.qr.canvas(p.link, 400));
            url.textContent = "link.stremio.com";
            pin.textContent = p.code;
            state.innerHTML = "<i></i>" + esc(T("Waiting for the code…"));
            var t0 = Date.now(), busy = false;
            stremioTimer = setInterval(function () {
                if (busy) return;
                if (Date.now() - t0 > 9 * 60000) { stopStremio(); drawStremio(againId); return; }       // a fresh code before this one runs out
                busy = true;
                TV.stremio.link.read(p.code).then(function (key) {
                    busy = false;
                    if (!key || !stremioTimer) return;
                    stopStremio();
                    state.innerHTML = "<i></i>" + esc(T("Linked! Loading your addons…"));
                    return TV.stremio.user(key).then(function (u) {
                        var patch = { authKey: key, email: u.email || "", refused: false };
                        if (againId) {
                            D.updateSource(againId, patch);
                            var s = D.sources().filter(function (x) { return x.id === againId; })[0];
                            pages = [mainPage()];
                            loadWithProgress(s, function () { pages = [mainPage(), sourcePage(againId)]; redraw(); });
                            return;
                        }
                        patch.type = "stremio"; patch.name = "Stremio";
                        addAndLoad(patch);
                    });
                }).catch(function (e) { busy = false; TV.log("stremio link: " + e.message); });
            }, 2500);
        }).catch(function (e) {
            box.innerHTML = "<div style='width:400px;height:400px;display:flex;align-items:center;justify-content:center;text-align:center;color:#555;font-size:24px;padding:20px'>" +
                esc(e.message) + "</div>";
        });
    }


    /* ---------- Stremio: your addons, managed here ---------- */
    function stremioSrc(id) { return D.sources().filter(function (x) { return x.id === id; })[0] || D.sources().filter(function (x) { return x.type === "stremio"; })[0]; }
    /* After a change of addons: the streams follow at once, the catalogs are loaded again in the background */
    function addonsChanged(s, msg) {
        if (msg) TV.toast(msg, true);
        D.loadSource(s, function () {}).then(function () { D.rebuild(); }, function (e) { TV.log("stremio reload: " + e.message); });
    }
    /* (2.0, n°30) Every addon link in a text, in order, once each: one per line, run together (a phone's field
       takes the line breaks out), or "Name: link" as the list copied from another screen */
    function addonLinks(text) {
        var out = [], seen = {};
        // (2.4) Nuvio's nuvio:// links too
        String(text || "").replace(/(stremio:\/\/|nuvio:\/\/|https?:\/\/)/gi, " $1").split(/[\s,;]+/).forEach(function (p) {
            p = p.replace(/^[(<"']+|[)>"'.]+$/g, "");
            if (!/^((stremio|nuvio):\/\/\S+|https?:\/\/\S+\/manifest\.json(\?\S*)?)$/i.test(p)) return;
            var u = TV.stremio.addonUrl(p);
            if (u && !seen[u]) { seen[u] = 1; out.push(p); }
        });
        return out;
    }
    /* The addons of a list added one after the other; the ones already there (the same link) left as they are */
    function installMany(s, urls, step) {
        var have = {}, res = { added: [], same: 0, failed: [] }, i = 0;
        (s.addons || []).forEach(function (a) { have[a.url + "/manifest.json"] = 1; });
        function next() {
            if (i >= urls.length) return Promise.resolve(res);
            var u = urls[i++], full = TV.stremio.addonUrl(u);
            if (have[full]) { res.same++; return next(); }
            if (step) step(i, urls.length);
            return TV.stremio.install(s, u).then(function (r) { have[full] = 1; res.added.push(r); }, function (e) { res.failed.push(e.message); }).then(next);
        }
        return next();
    }
    function manyMsg(s, r) {
        var bits = [];
        if (r.added.length === 1) bits.push(addedMsg(s, r.added[0]));
        else if (r.added.length) bits.push(T("{n} addons added", { n: r.added.length }));
        if (r.same) bits.push(T("Already there: {n}", { n: r.same }));
        if (r.failed.length) bits.push(T("Not added: {n} ({why})", { n: r.failed.length, why: r.failed[0] }));
        return bits.join(" · ");
    }
    function addManyHere(s, urls, state) {
        function say(t) { if (state) state.innerHTML = "<i></i>" + esc(t); else TV.toast(t); }
        say(T("Adding the addons… {i} of {n}", { i: 1, n: urls.length }));
        return installMany(s, urls, function (i, n) { say(T("Adding the addons… {i} of {n}", { i: i, n: n })); }).then(function (r) {
            var m = manyMsg(s, r);
            if (state) state.textContent = m;
            if (r.added.length) addonsChanged(s, m); else TV.toast(m, true);
            return r;
        });
    }
    /* Your addons on the phone: the list to copy (another screen of the family), or a list sent from it */
    function hasSettings(u) {
        var p = String(u || "").replace(/^https?:\/\/[^\/]+/i, "").replace(/\/manifest\.json$/i, "");
        return p.split("/").some(function (x) { return x.length >= 16 || /[=|%{}~]/.test(x); });
    }
    /* Text to the clipboard: the computer's own (desktop/main.js), else the page's, else the old way (a phone's WebView) */
    function copyText(text) {
        var A = global.APLDesktop;
        if (A && A.copy) { A.copy(text); return Promise.resolve(); }
        function old() {
            var ta = document.createElement("textarea"), ok = false;
            ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
            document.body.appendChild(ta); ta.select();
            try { ok = document.execCommand("copy"); } catch (e) {}
            document.body.removeChild(ta);
            if (!ok) throw new Error(T("This screen does not let APL TV copy."));
        }
        if (global.navigator && navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).catch(function () { old(); });
        return new Promise(function (done) { old(); done(); });
    }
    // the addons another screen can use too (not this screen's own engine, on 127.0.0.1)
    function addonsPhoneList(s) {
        return ((s && s.addons) || []).filter(function (a) { return /^https?:/i.test(a.url) && !/^https?:\/\/(127\.|localhost|\[::1\])/i.test(a.url); })
            .map(function (a) { return { n: (a.m && a.m.name) || a.url, u: a.url + "/manifest.json", mine: hasSettings(a.url + "/manifest.json") }; });
    }
    function addonsPhonePage(id) {
        return editPhonePage({ title: T("Your Addons on Your Phone"),
            step: T("Copy the list of your addons, or paste a list and tap Add Them on the TV. You can send as many times as you like."),
            data: function () { return { addons: addonsPhoneList(stremioSrc(id)) }; },
            take: function (data, state) {
                var s = stremioSrc(id), urls = addonLinks((Array.isArray(data.addons) ? data.addons : []).slice(0, 60).join("\n"));
                if (!s || !urls.length) return;
                addManyHere(s, urls, state);
            } });
    }
    function addonFromPhone(id, url, state) {
        var s = stremioSrc(id);
        if (!s) { state.textContent = T("Add Stremio first: Add a Playlist › Your Media Server › Stremio Addons."); return; }
        var many = addonLinks(url);
        if (many.length > 1) {
            addManyHere(s, many, state).then(function () { pages = [mainPage(), sourcePage(s.id), addonsPage(s.id)]; redraw(0); });
            return;
        }
        state.innerHTML = "<i></i>" + esc(T("Adding the addon…"));
        TV.stremio.install(s, url).then(function (r) {
            addonsChanged(s, addedMsg(s, r));
            pages = [mainPage(), sourcePage(s.id), addonsPage(s.id)];
            redraw(0);
        }, function (e) { state.textContent = e.message; });
    }
    /* (2.0) How to add an addon, step by step, as this screen does it (a TV: the phone; a phone or a computer: paste) */
    function stremioGuidePage(id) {
        return { title: T("How to Add an Addon"), custom: function () { drawGuide(id); }, rows: [] };
    }
    function drawGuide(id) {
        customTop();
        var s = stremioSrc(id), here = TV.DESKTOP || TV.TOUCH;
        var steps = el("div", "steps steps--wide");
        [T("Addons do everything: some give catalogs (what you see), others streams (what plays), others subtitles. They are the same addons as Stremio and Nuvio, and neither app is needed."),
         s ? T("To add one: Add an Addon, then choose it in Stremio's catalog. One press.")
           : T("To start: Stremio Addons, below. No account needed: Cinemeta and OpenSubtitles come first, then Add an Addon in its page."),
         here ? T("Or use its link, from Stremio, Nuvio or a website: its install link (stremio://…) or its manifest's address (…/manifest.json). Copy it, then Add an Addon › Type or Paste the Link.")
              : T("Or use its link, from Stremio, Nuvio or a website: its install link (stremio://…) or its manifest's address (…/manifest.json). Send it from your phone with the code on the screen, or type it with the remote."),
         TV.NO_TORRENTS ? T("Some addons ask for settings first: open their page, then paste the link it gives you.") : openable() ? T("Some addons ask for settings (languages, quality, your debrid service): APL TV opens their settings page in your browser. Copy the link it gives you at the end, then paste it in APL TV.")
                    : T("Some addons ask for settings (languages, quality, your debrid service): APL TV shows a code that opens their settings page on your phone, then you paste the link it gives you."),
         T("The streams your addons find for a title are its versions: Play takes the best one in your language, Versions on its page lets you choose another. The order of your addons is the order of their streams."),
         TV.NO_TORRENTS ? "" : TV.NO_HELPER ? T("On this TV, torrents play through a debrid service: Settings › Add a Playlist › Debrid Service.") : T("Torrents play with APL TV's own engine, on every screen, with nothing to install. A debrid service (Settings › Add a Playlist) can make them start faster.")
        ].filter(Boolean).forEach(function (t, i) { steps.appendChild(el("div", "step", "<b>" + (i + 1) + "</b><span>" + esc(t) + "</span>")); });
        var row = el("div", "steps__btns"), tiles;
        if (s) tiles = [el("div", "btn", esc(T("Add an Addon"))), el("div", "btn", esc(T("Your Addons")))];
        else tiles = [el("div", "btn", esc(T("Stremio Addons")))];
        tiles.forEach(function (t) { row.appendChild(t); });
        steps.appendChild(row);
        root.appendChild(steps);
        nav = new TV.Nav({ onSelect: function (i) {
            if (!s) { addLocalStremio(true); return; }
            replaceTop(i === 0 ? addAddonPage(s.id) : addonsPage(s.id));
        } });
        nav.setTiles(tiles);
        if (TV.shell.focusOn() !== "view") nav.blur();
    }
    function addonsPage(id) {
        var s = stremioSrc(id), rows = [];
        if (!s) return mainPage();
        (s.addons || []).forEach(function (a, i) {
            rows.push({ label: a.m.name || a.url, value: TV.stremio.kinds(a.m).join(" · "), acc: "chevron", desc: a.m.description || "", run: function () { addonMenu(s, a, i); } });
        });
        rows.push({ label: T("Add an Addon"), icon: "plus", acc: "chevron", run: function () { push(addAddonPage(s.id)); } });
        // (2.0, n°30) the same addons on every screen of the family
        if (!(TV.ANDROID && TV.TOUCH) && !TV.NO_HELPER) rows.push({ label: T("Your Addons on Your Phone"), icon: "phone", acc: "chevron",
            desc: T("Copy the list of your addons to put the same ones on another screen of the family, or send a list from the phone."),
            run: function () { push(addonsPhonePage(s.id)); } });
        // a computer, a phone: the list copied here, then pasted in Type or Paste the Link on the other screen
        if ((TV.DESKTOP || TV.TOUCH) && (s.addons || []).length) rows.push({ label: T("Copy the List of Your Addons"), icon: "list",
            desc: (TV.NO_TORRENTS ? T("To paste in Add an Addon › Type or Paste the Link on another screen. Share it only with your family.") : T("To paste in Add an Addon › Type or Paste the Link on another screen. Addons set up with your debrid key carry it: share it only with your family.")),
            run: function () {
                var list = addonsPhoneList(s);
                function copy(all) {
                    var text = list.filter(function (a) { return all || !a.mine; }).map(function (a) { return a.n + ": " + a.u; }).join("\n");
                    copyText(text).then(function () { TV.toast(T("The list of your addons is copied")); }, function (e) { TV.toast(e.message || String(e), true); });
                }
                // the addons set up with your debrid key carry it: left out unless you say so (as on the phone's page)
                if (!list.some(function (a) { return a.mine; })) { copy(true); return; }
                TV.menu(T("Copy the List of Your Addons"), [
                    { label: T("Leave Out the Addons with Your Settings"), icon: "lock", run: function () { copy(false); } },
                    { label: T("Copy Them All, Settings Included"), icon: "list", run: function () { copy(true); } }]);
            } });
        // (2.0, n°25) the versions you never want (js/stremio.js)
        rows.push({ label: T("Stream Filters"), icon: "quality", acc: "chevron", value: TV.stremio.filtersOn() ? T("On") : T("Off"),
            desc: T("Leave out cinema copies, versions above a quality or a size, Dolby Vision, or with a word you name."),
            run: function () { push(TV.stremio.filterPage(choose, redraw)); } });
        // rebuilt on the way back (2.0: the addons sent from the phone's page were not in the list until you left it)
        return { title: T("Your Addons"), icon: "list", desc: T("The order is the order of their streams. OK on an addon: set it up, move it or remove it."), rows: rows, rebuild: function () { return addonsPage(id); } };
    }
    function addonMenu(s, a) {
        function made() {
        // its place now: moved, the list is another one
        var l = ((D.sources().filter(function (x) { return x.id === s.id; })[0] || s).addons || []), items = [], at = -1;
        l.forEach(function (x, k) { if (x.url === a.url) at = k; });
        function act(p, msg, shift) { return p.then(function () { addonsChanged(s, msg); replaceTop(addonsPage(s.id), shift); }, function (e) { TV.toast(e.message, true); }); }
        if (a.m.configurable) items.push({ label: T("Set Up on Your Phone"), icon: "phone", run: function () { push(configurePage(s.id, a.url, a.m.name)); } });
        if (l.length > 1) items = items.concat(TV.moveItems(at, l.length, function (d) { return act(TV.stremio.move(s, a.url, d), undefined, d); }, "sort"));
        if (!a.locked) items.push({ label: T("Remove from Stremio"), icon: "trash", danger: true, run: function () {
            TV.alert({ title: T("Remove “{name}”?", { name: a.m.name }), message: T("It leaves your Stremio account, on every device. You can add it again later."), buttons: [
                { label: T("Cancel") }, { label: T("Remove"), danger: true, run: function () { act(TV.stremio.remove(s, a.url), T("“{name}” is removed", { name: a.m.name })); } }] });
        } });
        return items;
        }
        if (!made().length) { TV.toast(T("Stremio keeps this addon: it cannot be removed.")); return; }
        TV.menu(a.m.name, made, { side: true });
    }
    /* Stremio's catalog of addons: the official ones, then the community's by what they give */
    function addAddonPage(id) {
        var s = stremioSrc(id);
        if (!s) return stremioGuidePage();
        // (2.0) a link typed or pasted here (a phone, a computer: copy and paste), or sent from the phone (a TV: QR code)
        var how = { label: T("How to Add an Addon"), icon: "info", acc: "chevron", desc: T("Step by step: from the catalog, with a link, with an addon's settings."), run: function () { push(stremioGuidePage(s.id)); } },
            typed = { label: T("Type or Paste the Link"), icon: "keyboard", acc: "chevron", desc: T("An addon's install link (stremio://…) or its manifest's address (…/manifest.json), from Stremio, Nuvio or a website."),
                run: function (row) { edit(row, { value: "", url: true, onDone: function (v) { addonTyped(s, v); } }); } },
            phone = { label: T("Paste a Link from Your Phone"), icon: "phone", acc: "chevron", desc: T("An addon's install link, or the address of its manifest (…/manifest.json)."), run: function () { push(phonePage(s.id)); } },
            // a phone or a tablet is the phone itself: no QR code to scan
            head = (TV.ANDROID && TV.TOUCH) || TV.WEB ? [how, typed] : TV.DESKTOP ? [how, typed, phone] : [how, phone, typed];
        var page = { title: T("Add an Addon"), icon: "plus", desc: openable() ? T("Stremio's catalog, as its app shows it. An addon that needs settings opens them in your browser first.")
                : T("Stremio's catalog, as its app shows it. An addon that needs settings opens them on your phone first."), rows: head.concat([{ label: T("Loading…") }]) };
        TV.stremio.catalog().then(function (list) {
            if (pages[pages.length - 1] !== page) return;
            var mine = {}, rows = page.rows.slice(0, head.length);
            (s.addons || []).forEach(function (a) { mine[a.url] = 1; });
            function add(a) {
                var need = a.m.behaviorHints && a.m.behaviorHints.configurationRequired;
                rows.push({ label: a.m.name, value: mine[a.url] ? T("Added") : TV.stremio.kinds(a.m).join(" · "), acc: "chevron", desc: String(a.m.description || "").slice(0, 200),
                    run: function () {
                        if (need || (mine[a.url] && TV.stremio.configurable(a.m))) { push(configurePage(s.id, a.url, a.m.name)); return; }
                        if (mine[a.url]) { TV.toast(T("“{name}” is already in your addons", { name: a.m.name })); return; }
                        TV.stremio.install(s, a.url + "/manifest.json").then(function (r) {
                            addonsChanged(s, addedMsg(s, r));
                            replaceTop(addAddonPage(s.id));
                        }, function (e) { TV.toast(e.message, true); });
                    } });
            }
            var groups = [[T("Official"), list.filter(function (a) { return a.official; })],
                          [T("Catalogs"), list.filter(function (a) { return !a.official && /catalog/.test(JSON.stringify(a.m.resources || [])); })],
                          [T("Streams"), list.filter(function (a) { return !a.official && !/catalog/.test(JSON.stringify(a.m.resources || [])) && /stream/.test(JSON.stringify(a.m.resources || [])); })],
                          [T("Subtitles"), list.filter(function (a) { return !a.official && !/catalog|stream/.test(JSON.stringify(a.m.resources || [])) && /subtitles/.test(JSON.stringify(a.m.resources || [])); })]];
            groups.forEach(function (g) { if (!g[1].length) return; rows.push({ section: g[0] }); g[1].forEach(add); });
            page.rows = rows;
            replaceTop(page);
        }, function (e) {
            if (pages[pages.length - 1] !== page) return;
            page.rows = page.rows.slice(0, head.length).concat([{ label: e.message }]);
            replaceTop(page);
        });
        return page;
    }
    /* (2.0) A web page opened in the screen's own browser: a computer, a phone or a tablet (a TV: its QR code instead) */
    function openable() { return !!(TV.DESKTOP || TV.WEB || (TV.ANDROID && TV.TOUCH && global.APLAndroid && typeof global.APLAndroid.openPage === "function")); }
    function openPage(link) {
        try {
            if (TV.DESKTOP || TV.WEB) { global.open(link, "_blank"); return true; }            // desktop/main.js: the computer's browser (2.3: or this one)
            if (TV.ANDROID) return !!global.APLAndroid.openPage(link);
        } catch (e) {}
        return false;
    }
    function addedMsg(s, r) {
        if (r.repo) return T("“{name}” is added to your Nuvio providers", { name: r.name });       // (2.4) js/nuvio.js
        return r.replaced ? T("“{name}” is set up", { name: r.name }) : s.local && !s.authKey ? T("“{name}” is added to your addons", { name: r.name })
            : T("“{name}” is added to your Stremio account", { name: r.name });
    }
    /* An addon's link typed or pasted on this screen: added like one from the phone */
    function addonTyped(s, v) {
        v = String(v || "").trim();
        if (!v) return;
        var many = addonLinks(v);
        if (many.length > 1) {
            addManyHere(s, many, null).then(function () { pages = [mainPage(), sourcePage(s.id), addonsPage(s.id)]; redraw(0); });
            return;
        }
        TV.toast(T("Adding the addon…"));
        TV.stremio.install(s, v).then(function (r) {
            addonsChanged(s, addedMsg(s, r));
            pages = [mainPage(), sourcePage(s.id), addonsPage(s.id)];
            redraw(0);
        }, function (e) { TV.toast(e.message, true); });
    }
    /* An addon's settings page, opened on the phone (or in this screen's browser); the link it gives is then pasted back here */
    function configurePage(id, url, name) {
        return { title: name, custom: function () { drawConfigure(id, url, name); }, rows: [] };
    }
    function drawConfigure(id, url, name) {
        customTop();
        var link = TV.stremio.configureUrl(url), here = openable();
        var qr = el("div", "qr"), box = el("div", "qr__box"), u = el("div", "qr__url", esc(link.replace(/^https?:\/\//, "").replace(/^(.{40}).+$/, "$1…")));
        box.appendChild(TV.qr.canvas(link, 400));
        qr.appendChild(box); qr.appendChild(u);
        var steps = el("div", "steps");
        steps.innerHTML =
            "<div class='step'><b>1</b><span>" + esc(here ? T("Open the settings page of “{name}” in your browser: Open the Settings Page, below.", { name: name })
                : T("Scan the code with your phone: the settings page of “{name}” opens.", { name: name })) + "</span></div>" +
            "<div class='step'><b>2</b><span>" + esc(T("Choose your settings, then copy the addon's link it gives you (Copy Link, or hold Install).")) + "</span></div>" +
            "<div class='step'><b>3</b><span>" + esc(here ? T("Come back to APL TV and paste it: Paste the Link, below.") : T("Then paste it here: Paste the Link, below.")) + "</span></div>";
        var open = here ? el("div", "btn", esc(T("Open the Settings Page"))) : null, go = el("div", "btn", esc(T("Paste the Link")));
        var btns = el("div", "steps__btns");
        if (open) btns.appendChild(open);
        btns.appendChild(go);
        steps.appendChild(btns);
        root.appendChild(qr); root.appendChild(steps);
        var s = stremioSrc(id);
        nav = new TV.Nav({ onSelect: function (i, t) {
            if (t === open) { if (!openPage(link)) TV.toast(T("Scan the code with your phone: the settings page of “{name}” opens.", { name: name })); return; }
            // here: the link pasted with this screen's keyboard; a TV: sent from the phone
            if (here && s) TV.editText({ value: "", url: true, onDone: function (v) { addonTyped(s, v); } });
            else replaceTop(phonePage(id));
        } });
        nav.setTiles(open ? [open, go] : [go]);
        if (TV.shell.focusOn() !== "view") nav.blur();
    }

    /* ---------- typing with the remote ---------- */
    function formPage(f) {
        var rows = [], PH = phoneLook() && TV.REAL_TYPE;
        /* the address typed or pasted for one type follows to the next one, if that one has none yet */
        function setType(t) {
            var addrKey = { xtream: "server", m3u: "url", stalker: "portal", jellyfin: "server" }, addr = f[addrKey[f.type] || "url"];
            f.type = t;
            if (addr && !f[addrKey[f.type]]) f[addrKey[f.type]] = addr;
            replaceTop(formPage(f));
        }
        var typeDesc = T("Xtream: server, username and password. M3U: one address. Stalker: the portal's address and a MAC address. Jellyfin and Emby: your server's address, user name and password.");
        // (2.1) a phone: the four kinds side by side, one touch (it went round them one press at a time)
        if (PH) rows.push({ label: T("Type"), desc: typeDesc, chips: [["xtream", "Xtream"], ["m3u", "M3U"], ["stalker", "Stalker"], ["jellyfin", "Jellyfin / Emby"]].map(function (o) {
            return { label: o[1], on: f.type === o[0], run: function () { if (f.type !== o[0]) setType(o[0]); } }; }) });
        else rows.push({ label: T("Type"), value: f.type === "xtream" ? "Xtream" : f.type === "stalker" ? T("Stalker Portal (MAG)") : f.type === "jellyfin" ? "Jellyfin / Emby" : "M3U", acc: "chevron",
            desc: typeDesc, run: function () { setType({ xtream: "m3u", m3u: "stalker", stalker: "jellyfin", jellyfin: "xtream" }[f.type] || "xtream"); } });
        function field(label, key, opts) {
            opts = opts || {};
            // (2.1) a phone: typed in place, under its name, with the phone's own keyboard (js/ui.js TV.textField)
            if (PH) { rows.push({ field: { label: label, key: key, f: f, secret: opts.secret, url: opts.url, kind: opts.kind, desc: opts.desc, ph: opts.ph } }); return; }
            var shown = f[key] ? (opts.secret ? new Array(Math.min(f[key].length, 12) + 1).join("•") : f[key]) : T("Not set");
            rows.push({ label: label, value: shown, acc: "chevron", desc: opts.desc, run: function (row) {
                edit(row, { value: f[key] || "", secret: opts.secret, url: opts.url, onDone: function (v) { f[key] = v; replaceTop(formPage(f)); } });
            } });
        }
        if (f.type === "xtream") {
            field(T("Server"), "server", { url: true, ph: "http://example.com:8080", desc: T("For example http://example.com:8080") });
            field(T("Username"), "user", { kind: "id" });
            field(T("Password"), "pass", { secret: true });
        } else if (f.type === "stalker") {
            field(T("Portal Address"), "portal", { url: true, ph: "http://example.com:8080/c/", desc: T("For example http://example.com:8080/c/") });
            field(T("MAC Address"), "mac", { kind: "id", ph: "00:1A:79:12:34:56", desc: T("The one your provider registered, like 00:1A:79:12:34:56.") });
            var dev = T("Only if your provider asks for it: the serial number and device IDs of the MAG box it registered.");
            field(T("Serial Number (optional)"), "sn", { kind: "id", desc: dev });
            field(T("Device ID 1 (optional)"), "id1", { kind: "id", desc: dev });
            field(T("Device ID 2 (optional)"), "id2", { kind: "id", desc: dev });
        } else if (f.type === "jellyfin") {
            field(T("Server"), "server", { url: true, ph: "http://192.168.1.20:8096", desc: T("Your server's address, for example http://192.168.1.20:8096") });
            // (2.1, asked on Reddit) Jellyfin's Quick Connect: no password typed (js/media.js quickConnect)
            rows.push({ label: T("Sign In with Quick Connect"), icon: "phone", acc: "chevron",
                desc: T("No password: a code to type in Jellyfin on your phone or computer (your picture, then Quick Connect)."),
                run: function () {
                    if (!String(f.server || "").trim()) { TV.toast(T("Type your server's address first.")); return; }
                    push(qcPage(f));
                } });
            rows.push({ section: T("Or With Your Password") });
            field(T("Username"), "user", { kind: "id" });
            field(T("Password"), "pass", { secret: true, desc: T("Leave it empty if this user has none.") });
        } else field(T("Playlist Address"), "url", { url: true, ph: "http://", desc: T("The address of your M3U playlist (http://…).") });
        if (PH) rows.push({ section: "" });
        field(T("Name (optional)"), "name", { kind: "name" });
        // (2.3) not in a browser: an XMLTV file is read by the helper (none there)
        if (f.type !== "jellyfin" && !TV.WEB) field(T("TV Guide Address (optional)"), "epg", { url: true, desc: T("An XMLTV address (.xml or .xml.gz), if your provider gives you one.") });
        // (2.5, #130) a provider that wants a player's name from the first loading (later: the playlist's User Agent)
        if (f.type === "xtream" || f.type === "m3u") rows.push({ label: T("User Agent (optional)"), value: TV.uaLabel(f.ua), acc: "chevron",
            desc: T("The name APL TV gives your provider's server, for its lists and its streams. Automatic: APL TV tries the names players use if the server refuses it."),
            run: function (row) { uaMenu(row, f.ua, function (v) { f.ua = v; replaceTop(formPage(f)); }); } });
        if (PH) rows.push({ section: "" });
        rows.push({ label: T("Add"), action: true, need: PH ? function () { return formReady(f); } : null, run: function () { submit(f); } });
        return PH ? { title: f.type === "jellyfin" ? "Jellyfin / Emby" : T("Add a Playlist"), icon: "plus", rows: rows, keep: true }
                  : { title: T("With the Remote"), icon: "keyboard", desc: T("OK on a line opens the keyboard. Done to keep the text."), rows: rows, keep: true };
    }
    // (2.1) what Add needs before it is lit (a tap on it while grey still says what is missing)
    function formReady(f) {
        function has(k) { return !!String(f[k] || "").trim(); }
        if (f.type === "xtream") return !!D.xtreamFromUrl(f.server) || (has("server") && has("user") && has("pass"));
        if (f.type === "stalker") return has("portal") && has("mac");
        if (f.type === "jellyfin") return has("server") && has("user");
        return /^https?:\/\/./i.test(String(f.url || "").trim());
    }
    /* (2.1) Quick Connect's page: the code in big letters, where to type it, and this screen signed in by itself.
       againId: a Jellyfin source already there, signed in again (its key changes, nothing else) */
    var qcJob = null;
    function stopQc() { if (qcJob) { qcJob.cancel(); qcJob = null; } }
    function qcPage(f, againId) { return { title: "Quick Connect", custom: function () { drawQc(f, againId); }, onLeave: stopQc, rows: [] }; }
    function drawQc(f, againId) {
        customTop();
        var box = el("div", "qr qc");
        var code = el("div", "qc__code", "<i class='qc__wait'></i>"), state = el("div", "qr__state");
        box.appendChild(el("div", "qc__title", esc(T("Sign in to Jellyfin"))));
        box.appendChild(code);
        var steps = el("div", "steps");
        steps.innerHTML =
            "<div class='step'><b>1</b><span>" + esc(T("Open Jellyfin where you are already signed in: its app on your phone, or its website on a computer.")) + "</span></div>" +
            "<div class='step'><b>2</b><span>" + esc(T("Tap your picture, then Quick Connect, and type this code.")) + "</span></div>" +
            "<div class='step'><b>3</b><span>" + esc(T("This screen signs in by itself, without your password.")) + "</span></div>";
        var again = el("div", "btn", esc(T("New Code"))), back = el("div", "btn", esc(T("Cancel")));
        steps.appendChild(state); steps.appendChild(again); steps.appendChild(back);
        root.appendChild(box); root.appendChild(steps);
        nav = new TV.Nav({ onSelect: function (i) { if (i === 0) { drawQc(f, againId); return; } stopQc(); pop(); }, onBack: function () { stopQc(); pop(); } });
        nav.setTiles([again, back], 1);
        if (TV.shell.focusOn() !== "view") nav.blur();
        stopQc();
        var job = qcJob = TV.media.quickConnect(f.server, function (c) {
            if (qcJob !== job) return;
            code.textContent = c;
            state.innerHTML = "<i></i>" + esc(T("Waiting for the code to be typed…"));
        });
        job.done.then(function (res) {
            if (qcJob !== job) return;
            qcJob = null;
            if (againId) {
                var patch = { base: res.base, kind: res.kind, token: res.token, userId: res.userId, user: res.user, qc: true, refused: false, error: "" };
                D.updateSource(againId, patch);
                var src = D.sources().filter(function (x) { return x.id === againId; })[0];
                TV.toast(T("Signed in with Quick Connect"));
                if (src) loadWithProgress(src, function () { pages.pop(); replaceTop(sourcePage(againId)); });
                else pop();
                return;
            }
            addAndLoad({ type: "jellyfin", name: String(f.name || "").trim() || res.serverName || "", server: f.server, user: res.user, pass: "", qc: true,
                         base: res.base, kind: res.kind, token: res.token, userId: res.userId, serverName: res.serverName });
        }, function (e) {
            if (qcJob !== job || (e && e.message === "cancelled")) return;
            qcJob = null;
            code.innerHTML = "<span class='qc__none'>" + esc("\u2013\u2013\u2013\u2013\u2013\u2013") + "</span>";
            state.innerHTML = "<i></i>" + esc(e && e.message ? e.message : T("Quick Connect did not work."));
        });
    }
    function submit(f) {
        var src = { type: f.type, name: f.name || "", epg: f.epg || "" };
        if (f.type === "xtream") {
            var fromUrl = D.xtreamFromUrl(f.server);
            if (fromUrl) { src.server = fromUrl.server; src.user = fromUrl.user; src.pass = fromUrl.pass; }
            else { src.server = f.server; src.user = f.user; src.pass = f.pass; }
            if (!src.server || !src.user || !src.pass) { TV.toast(T("Fill in the server, the username and the password.")); return; }
        } else if (f.type === "stalker") {
            src.portal = f.portal || ""; src.mac = f.mac || "";
            ["sn", "id1", "id2"].forEach(function (k) { if (String(f[k] || "").trim()) src[k] = String(f[k]).trim(); });
            if (!src.portal || !TV.stalker || !TV.stalker.normMac(src.mac)) { TV.toast(T("Fill in the portal's address and a MAC address like 00:1A:79:12:34:56.")); return; }
        } else if (f.type === "jellyfin") {
            src.server = f.server || ""; src.user = f.user || ""; src.pass = f.pass || ""; delete src.epg;
            if (!src.server || !src.user) { TV.toast(T("Fill in the server's address and your user name.")); return; }
        } else {
            src.url = f.url;
            if (!/^https?:\/\//i.test(src.url || "")) { TV.toast(T("The address must start with http:// or https://")); return; }
        }
        var ua = String(f.ua || "").trim().slice(0, 200);
        if (ua && (src.type === "xtream" || src.type === "m3u")) src.ua = ua;       // (2.5, #130)
        addAndLoad(src);
    }
    /* then: the page to show once it is ready (a function of its id), instead of Home */
    function addAndLoad(src, then, tab) {
        var added = D.addSource(src);
        loadWithProgress(added, function (ok) {
            if (!ok) { pages = [mainPage(), sourcePage(added.id)]; redraw(); return; }
            pages = then ? [mainPage(), then(added.id)] : [mainPage()];
            redraw();
            TV.toast(D.stillComing(added.id) ? T("“{name}” is ready. Its other movies and series keep coming in the background.", { name: added.name }) : T("“{name}” is ready", { name: added.name }), true);
            TV.epg.loadAll(true);
            if (!then) TV.shell.go(tab && TV.views[tab] ? tab : "home");
        });
    }

    /* ---------- from the phone (QR code) ---------- */
    /* addonFor: a Stremio source's id, to paste an addon's link (in the phone page's M3U field) instead of a playlist */
    /* (3.0) keyFor { title, step, take(text) }: something else pasted in the phone page's M3U field (a debrid service's key,
       a magnet link: js/debrid.js); take gives a Promise, false when it was not good: asked again */
    /* list { id }: a playlist's file, chosen on the phone (2.5.5); id: the playlist it is for, "" for a new one */
    function phonePage(addonFor, keyFor, list) {
        return { title: list ? T("From a File") : keyFor ? keyFor.title : addonFor ? T("Paste an Addon's Link") : T("From Your Phone"), custom: function () { drawPhone(addonFor, keyFor, list); }, onLeave: stopPhone, rows: [] };
    }
    /* A TMDB key from the phone: checked with TMDB, then kept like one typed in Settings (not over APL Launcher Setup's) */
    function takeTmdbKey(v) {
        v = String(v || "").replace(/\s+/g, "");
        if (!v || TV.meta.keySource() === "setup") return;
        TV.meta.testKey(v).then(function (ok) {
            if (!ok) { TV.toast(T("TMDB did not accept this key.")); return; }
            TV.save("tmdbKey", v); TV.meta.setKey(v);
            TV.toast(T("TMDB key saved"));
        });
    }
    function drawPhone(addonFor, keyFor, list) {
        customTop();
        var qr = el("div", "qr");
        var box = el("div", "qr__box", "<div style='width:400px;height:400px;display:flex;align-items:center;justify-content:center;color:#888;font-size:24px'>" + esc(T("Starting…")) + "</div>");
        var url = el("div", "qr__url"), pin = el("div", "qr__pin"), state = el("div", "qr__state");
        qr.appendChild(box); qr.appendChild(url); qr.appendChild(pin); qr.appendChild(state);
        var steps = el("div", "steps");
        steps.innerHTML =
            // (2.5.9) without a helper, the page is on APL TV's site (samsung/js/nohelper.js): any connection will do
            "<div class='step'><b>1</b><span>" + esc(TV.NO_HELPER ? T("Take your phone: on Wi-Fi or on mobile data, both work.") : T("Connect your phone to the same Wi-Fi as the screen.")) + "</span></div>" +
            "<div class='step'><b>2</b><span>" + esc(T("Open the camera and point it at the code. Tap the link that appears.")) + "</span></div>" +
            "<div class='step'><b>3</b><span>" + esc(list ? T("Tap “Or choose a file on this phone”, then Send to the screen.") : keyFor ? keyFor.step : addonFor ? T("Choose M3U, paste the addon's link in the address field, then tap Send to the screen.")
                : T("Type or paste your Xtream details, your M3U link, or your Jellyfin, Emby or Plex server, then tap Send to the screen.")) + "</span></div>";
        var back = el("div", "btn", esc(addonFor || keyFor || list ? T("Back") : T("Use the Remote Instead")));
        steps.appendChild(back);
        root.appendChild(qr); root.appendChild(steps);
        nav = new TV.Nav({ onSelect: function () { stopPhone(); if (addonFor || keyFor || list) pop(); else replaceTop(formPage({ type: "xtream" })); } });
        nav.setTiles([back]);
        if (TV.shell.focusOn() !== "view") nav.blur();
        TV.helper.session().then(function (s) {
            var link = s.urls && s.urls[0];
            if (!link) throw new Error(T("The screen is not on a network."));
            if (list) {
                // (2.5.5) an older helper, still running since this version arrived: its page can't send a file
                if (!s.files) {
                    box.innerHTML = "<div style='width:400px;height:400px;display:flex;align-items:center;justify-content:center;text-align:center;color:#555;font-size:24px;padding:20px'>" +
                        esc(T("Close APL TV completely and open it again: your phone can send a file then.")) + "</div>";
                    return;
                }
                link = TV.NO_HELPER ? link.replace("#", "?m=m3u#") : link.replace("?k=", "?m=m3u&k=");
            }
            box.innerHTML = "";
            box.appendChild(TV.qr.canvas(link, 400));
            // without a helper: no address to type, the QR code alone holds the key that opens what the phone sends
            if (!TV.NO_HELPER) { url.textContent = link.replace(/\?.*$/, ""); pin.textContent = T("Code: {code}", { code: s.token }); }
            state.innerHTML = "<i></i>" + esc(T("Waiting for your phone…"));
            clearInterval(pollTimer);
            var asking = false;
            pollTimer = setInterval(ask, 1500);
            function ask() {
                if (asking || !pollTimer) return;
                asking = true;
                TV.helper.pending(s.token, s.key).then(function (r) {
                    asking = false;
                    if (!pollTimer) return;
                    if (r.expired) { stopPhone(); drawPhone(addonFor, keyFor, list); return; }
                    // (2.5.5) a file on its way, in pieces: the next ones at once
                    if (r.more && !(r.items && r.items.length)) { state.innerHTML = "<i></i>" + esc(T("Your phone is sending the file…")); setTimeout(ask, 60); return; }
                    if (!r.items || !r.items.length) return;
                    stopPhone();
                    var it = r.items[r.items.length - 1];
                    // what was asked for, pasted in the address field
                    if (keyFor) {
                        var mine = pages[pages.length - 1];
                        state.innerHTML = "<i></i>" + esc(T("Received! Checking…"));
                        keyFor.take(it.url || "").then(function (ok) { if (pages[pages.length - 1] !== mine) return; if (ok) pop(); else drawPhone(addonFor, keyFor); });
                        return;
                    }
                    // (3.0) a magnet link pasted as a playlist: for your debrid service
                    var mg = it.type === "m3u" && TV.debrid ? TV.debrid.fromPhone(it.url) : null;
                    if (mg) { state.innerHTML = "<i></i>" + esc(T("Received! Checking…")); mg.then(function (id) { if (id) replaceTop(sourcePage(id)); else drawPhone(); }); return; }
                    if (it.file) {
                        if (it.tmdb) takeTmdbKey(it.tmdb);
                        if (!it.text) { TV.toast(T("The file did not arrive whole. Try again."), true); drawPhone(addonFor, keyFor, list); return; }
                        state.innerHTML = "<i></i>" + esc(T("Received! Loading…"));
                        if (!takeList(list && list.id, it.file, it.text, it)) drawPhone(addonFor, keyFor, list);
                        return;
                    }
                    // the TMDB key typed on the phone, with the playlist or alone
                    if (it.tmdb) takeTmdbKey(it.tmdb);
                    if (it.type === "key") { state.innerHTML = "<i></i>" + esc(T("Received! Loading…")); setTimeout(function () { pop(); }, 1200); return; }
                    // Plex from the phone: its code on the screen, to type on plex.tv/link
                    if (it.type === "plex") { replaceTop(plexPage()); return; }
                    if (it.type === "jellyfin") { delete it.epg; if (!it.user && !it.server) return; }
                    // a Stremio addon's link (asked for, or pasted as a playlist): added to your Stremio account
                    if (it.type === "m3u" && TV.stremio && (addonFor || TV.stremio.isAddonUrl(it.url) || addonLinks(it.url).length > 1)) { addonFromPhone(addonFor, it.url, state); return; }
                    state.innerHTML = "<i></i>" + esc(T("Received! Loading…"));
                    if (it.type === "xtream") {
                        var x = D.xtreamFromUrl(it.server);
                        if (x) { it.server = x.server; it.user = x.user; it.pass = x.pass; }
                    }
                    addAndLoad(it);
                }).catch(function () { asking = false; });
            }
        }).catch(function (e) {
            box.innerHTML = "<div style='width:400px;height:400px;display:flex;align-items:center;justify-content:center;text-align:center;color:#555;font-size:24px;padding:20px'>" +
                esc(T("The phone page could not start ({e}). Use the remote instead.", { e: e.message })) + "</div>";
        });
    }
    function stopPhone() { clearInterval(pollTimer); pollTimer = null; TV.helper.close(); }

    /* ---------- loading, with progress ---------- */
    // (2.4.2) saved: its saved catalog if there is one (a playlist turned on again), the provider's otherwise
    function loadWithProgress(src, done, liveOnly, saved) {
        var rootA = TV.$("alert");
        rootA.innerHTML = "";
        var box = el("div", "alert__box");
        box.innerHTML = "<div class='osd__spin' style='margin:0 auto 40px'></div><h2 class='alert__title'>" + esc(src.name) + "</h2><p class='alert__msg'></p>";
        rootA.appendChild(box);
        rootA.classList.add("is-open");
        var blocker = { key: function () {} };
        TV.pushNav(blocker);
        var msg = box.querySelector(".alert__msg");
        function fresh() { return D.loadSource(src, function (m) { msg.textContent = m; }, !liveOnly, !!liveOnly); }
        if (saved) msg.textContent = T("Loading…");
        (saved && D.readSaved ? D.readSaved(src.id).then(function (c) { return c || fresh(); }, fresh) : fresh()).then(function () {
            rootA.classList.remove("is-open"); TV.popNav(blocker);
            D.rebuild();
            done(true);
        }, function (e) {
            rootA.classList.remove("is-open"); TV.popNav(blocker);
            // (2.3) a message made clear already says what to do (js/whyfailed.js)
            TV.alert({ title: T("Could not load “{name}”", { name: src.name }), message: e.message + (e.clear ? "" : "\n\n" + T("Check the address and your details, then try again.")) });
            done(false);
        });
    }
    /* (2.4.4, #165) A playlist read again in the background: a small message at its start and at its end, the rest of
       APL TV goes on (a big message covered the screen, and nothing else could be done, for minutes with a big
       playlist). The old lists stay until the new ones are there (js/data.js refresh). */
    var quiet = false;
    function refreshQuiet(list, liveOnly, then) {
        list = list.filter(function (s) { return !s.off; });
        if (!list.length) return;
        if (quiet || (D.busy && D.busy())) { TV.toast(T("Your playlist is already being updated.")); return; }
        quiet = true;
        var one = list.length === 1, page = pages[pages.length - 1], title = page && page.title;
        TV.toast(T("Updating your playlist… You can keep using APL TV."), true);
        function end(e) {
            quiet = false;
            var now = D.sources(), bad = list.map(function (s) { return now.filter(function (x) { return x.id === s.id; })[0]; }).filter(function (s) { return s && s.error; });
            if (e || bad.length) TV.toast(bad.length ? T("Could not load “{name}”", { name: bad[0].name }) + ". " + bad[0].error : e.message, true);
            else TV.toast(one ? T("“{name}” is up to date.", { name: list[0].name }) : T("Your playlists are up to date."));
            if (then) then();
            // the page it was asked from, still in front: its new counts
            var top = pages[pages.length - 1];
            if (visible && top && !top.custom && top.title === title && TV.topNav() && !TV.$("menu").classList.contains("is-open")) redraw();
        }
        D.refresh(list, null, !!liveOnly).then(function () { end(); }, end);
    }
    function refreshAll() { refreshQuiet(D.sources(), false, function () { TV.epg.loadAll(true); }); }

    /* ---------- drawing ---------- */
    function edit(row, o) {
        var r = row._el;
        r.classList.add("is-editing");
        var v = r.querySelector(".srow__value"), was = v ? v.innerHTML : "";
        /* (2.1) a phone: the row's name keeps its width while the text typed shows at its right (the name was squeezed onto
           a second line as the text grew, and the row grew under the finger) */
        if (phoneLook() && v) {
            var cols = String(getComputedStyle(r).gridTemplateColumns || "").split(" ");
            if (cols.length === 3 && /px$/.test(cols[0])) r.style.gridTemplateColumns = cols[0] + " minmax(0, 1fr) auto";
        }
        function ended() { r.classList.remove("is-editing"); r.style.gridTemplateColumns = ""; }
        TV.editText({ value: o.value, secret: o.secret, url: o.url,
            onInput: function (t) { if (v) v.textContent = o.secret ? new Array(Math.min(t.length, 12) + 1).join("•") : t; },
            onDone: function (t) { ended(); o.onDone(t); },
            onCancel: function () { ended(); if (v) v.innerHTML = was; if (o.onCancel) o.onCancel(); } });   // (3.4) "Not set" again, not an empty line
    }
    /* (2.1) a phone: a page opened slides in from the right over the one it leaves, which goes a third of the way to the
       left and darkens; Back, the other way round (iOS). The page left is moved as it is into a layer of its own for the
       time of the slide (leaving: the ghost, its page in sheet__ghostin), the next one is drawn as usual. Only push, pop
       and toTop slide: a page drawn again after a change does not. No slide with Reduce Motion or Animations off, nor on
       a TV */
    var slide = null;
    function canSlide() {
        var b = document.body.classList;
        // is-edging: the page already went with the finger from the left edge (js/touch.js edgeEnd), not a second time
        return phoneLook() && visible && !!root && !!root.parentNode && typeof root.animate === "function" && !b.contains("reduce-motion") && !b.contains("reduce") &&
            !b.contains("is-edging");
    }
    function leaving(fwd) {
        endSlide();
        if (!canSlide() || !root.firstChild) return null;
        // where the page left was scrolled, kept for the way back: the next drawing starts from a new list (redraw)
        if (drawnKey && listWrap && listWrap.parentNode === root) scrolls[drawnKey] = listWrap.scrollTop;
        drawnKey = "";
        var g = el("div", "sheet__ghost"), gin = el("div", "sheet__ghostin view--settings" + (root.classList.contains("is-ph") ? " is-ph" : "")), kids = [], tops = [], c;
        g.style.cssText = "top:" + root.offsetTop + "px;" + (TV.RTL ? "right:" : "left:") + root.offsetLeft + "px;width:" + root.offsetWidth + "px;height:" + root.offsetHeight + "px";
        if (root.scrollTop) gin.style.top = -root.scrollTop + "px";   // (2.4) a page that scrolls itself (customTop), seen as it was left
        for (c = root.firstChild; c; c = c.nextSibling) { kids.push(c); if (c.nodeType === 1 && c.scrollTop) tops.push([c, c.scrollTop]); }
        kids.forEach(function (k) { gin.appendChild(k); });
        g.appendChild(gin);
        // pushed: the new page comes over the one left; back: the one left goes away over the one below
        root.parentNode.insertBefore(g, fwd ? root : root.nextSibling);
        tops.forEach(function (t) { t[0].scrollTop = t[1]; });
        build();
        return g;
    }
    function slideIn(g, fwd) {
        if (!g) return;
        /* Both pages are see-through: the page under is cut where the page over begins, so that their rows never show
           through each other. Its box (overflow hidden) goes a whole width to the left while what is in it comes back
           0.7 of it: it moves 0.3 of a width, cut at the other page's edge. Transforms and opacity only (the phone's
           compositor plays them; an animated clip-path drew the page again at every frame). Keyframes written for a
           push, played the other way round for Back. */
        var W = g.offsetWidth || root.offsetWidth, D = 380, o = { duration: D, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "both" };
        var over = fwd ? root : g, under = fwd ? g : root, s = slide = { g: g, over: over, anims: [] };
        var inner = fwd ? [g.firstChild] : Array.prototype.slice.call(root.children);
        function x(v, op) { var k = { transform: TV.tx(Math.round(v)) }; if (op !== undefined) k.opacity = op; return k; }
        function play(e, a, b) { s.anims.push(e.animate(fwd ? [a, b] : [b, a], o)); }
        try {
            play(over, x(W), x(0));
            play(under, x(0, 1), x(-W, 0.65));
            inner.forEach(function (e) { play(e, x(0), x(0.7 * W)); });
        } catch (e) { endSlide(); return; }
        over.classList.add("is-over");
        root.style.pointerEvents = "none";                   // a tap meanwhile opens nothing: the pages stay as they are
        s.anims[0].onfinish = function () { if (slide === s) endSlide(); };
        s.timer = setTimeout(function () { if (slide === s) endSlide(); }, D + 150);
    }
    function endSlide() {
        var s = slide;
        if (!s) return;
        slide = null;
        clearTimeout(s.timer);
        s.anims.forEach(function (a) { try { a.cancel(); } catch (e) {} });
        if (s.g.parentNode) s.g.parentNode.removeChild(s.g);
        s.over.classList.remove("is-over");
        root.style.pointerEvents = "";
    }
    function push(p) {
        var cur = pages[pages.length - 1]; if (cur && cur.onLeave) cur.onLeave(); p._fresh = true; pages.push(p);
        var g = leaving(true);
        try { redraw(0); } finally { slideIn(g, true); }
    }
    function popState() {
        var cur = pages.pop(); if (cur && cur.onLeave) cur.onLeave();
        if (!pages.length) pages = [mainPage()];
        // pages below are rebuilt (counts, names may have changed)
        // the place in each kept (#48: back from a country's categories, Countries and Categories started again at the top)
        pages = pages.map(function (pg) { if (!pg.rebuild) return pg; var n = pg.rebuild(); n._index = pg._index; return n; });
        var i0 = pages[0]._index;
        pages[0] = mainPage(); pages[0]._index = i0;
        return cur;
    }
    function pop() {
        popState();
        var g = leaving(false);
        try { redraw(pages[pages.length - 1]._index || 0); } finally { slideIn(g, false); }
    }
    /* (2.1) Back with the finger from the left edge (js/touch.js edgeStart): the page below is drawn at once, the page
       left lies over it in its ghost, and both follow the finger as slideIn's frames would place them (move: how far
       the finger went). Let go (finish): it leaves, or it comes back and is put back as it was, where it was scrolled */
    function edgeBack() {
        if (pages.length < 2 || !canSlide()) return null;
        endSlide();
        var idx = nav ? nav.index : 0, cur = popState();
        var g = leaving(false);
        try { redraw(pages[pages.length - 1]._index || 0); } catch (e) {}
        if (!g) return null;
        var W = g.offsetWidth || root.offsetWidth, inner = Array.prototype.slice.call(root.children), s = slide = { g: g, over: g, anims: [] };
        g.classList.add("is-over");
        root.style.pointerEvents = "none";
        function at(p, T) {
            var c = "ms cubic-bezier(0.2, 0.8, 0.2, 1)", tr = T ? "transform " + T + c + ", translate " + T + c + ", opacity " + T + c : "none";
            g.style.transition = root.style.transition = tr;
            g.style.transform = TV.tx(Math.round(p * W));
            // (the view's box: translate, apart from the transform its own animations hold)
            root.style.translate = Math.round(TV.along(-(1 - p) * W)) + "px 0";
            root.style.opacity = String(0.65 + 0.35 * p);
            inner.forEach(function (e) { e.style.transition = tr; e.style.transform = TV.tx(Math.round(0.7 * (1 - p) * W)); });
        }
        at(0);
        return {
            move: function (dx) { at(Math.max(0, Math.min(1, dx / W))); },
            finish: function (go, T, after) {
                at(go ? 1 : 0, T);
                setTimeout(function () {
                    if (slide === s) slide = null;
                    if (g.parentNode) g.parentNode.removeChild(g);
                    root.style.pointerEvents = root.style.opacity = root.style.translate = "";
                    [g, root].concat(inner).forEach(function (e) { e.style.transition = ""; e.style.transform = ""; });
                    if (!go) { pages.push(cur); redraw(idx); }
                    if (after) after();
                }, T + 20);
            } };
    }
    // (2.3) js/friends.js's page: pushed like the others, drawn again when its friends change (if it is the one shown)
    var friendsKit = {
        push: function (p) { push(p); },
        redraw: function (title) { var p = pages[pages.length - 1]; if (visible && root && p && p.title === title) redraw(); }
    };
    // (2.4) js/nuvio.js's pages: pushed, replaced and closed like the others, their fields typed here, drawn again when
    // one of them is the page shown (_nv)
    var nuvioKit = {
        push: function (p) { push(p); },
        pop: function () { pop(); },
        replaceTop: function (p) { replaceTop(p); },
        edit: function (row, o) { edit(row, o); },
        addons: function (id) { push(addonsPage(id)); },              // (2.5, #84) the list your Nuvio account's addons are in
        redraw: function () { var p = pages[pages.length - 1]; if (visible && root && p && p._nv) redraw(); }
    };
    // (3.0) js/debrid.js's pages (_db), the same way; code and phone: the pages with a code to scan
    if (TV.debrid) TV.debrid.kit({
        push: function (p) { push(p); }, pop: function () { pop(); }, replaceTop: function (p) { replaceTop(p); }, edit: function (row, o) { edit(row, o); },
        code: codePage, phone: function (o) { return phonePage(null, o); }, load: function (s, done) { loadWithProgress(s, done); }, open: openPage, openable: openable,
        show: function (id) { pages = [mainPage(), sourcePage(id)]; redraw(0); },
        redraw: function () { var p = pages[pages.length - 1]; if (visible && root && p && p._db) redraw(); }
    });
    function replaceTop(p, shift) { var idx = (nav ? nav.index : 0) + (shift || 0); pages[pages.length - 1] = p; redraw(Math.max(0, idx)); }
    var swWas = {};                                     // (2.1) each switch's last state, to slide it when it changes
    var drawnKey = "", scrolls = {};                    // (2.1) a phone: where each page's list was scrolled
    function isSwitch(r) { return switches() && !r.acc && !r.chips && !r.field && (r.value === T("On") || r.value === T("Off")); }
    function redraw(index) {
        if (!root) build();
        var p = pages[pages.length - 1], fresh = !!p._fresh;
        delete p._fresh;
        if (p.title === T("Settings")) { p = pages[pages.length - 1] = mainPage(); }
        else if (p.rebuild && !p.custom) { var idx0 = p._index; p = pages[pages.length - 1] = p.rebuild(); p._index = idx0; }
        if (p.custom) { p.custom(); return; }
        if (root.classList.contains("is-own")) { root.classList.remove("is-own"); root.scrollTop = 0; }   // (2.4) customTop
        if (!heroIcon.parentNode || !listWrap.parentNode) build();
        var keep = typeof index === "number" ? index : (nav ? nav.index : 0), PH = phoneLook();
        var key = pages.length + "|" + (p.title || ""), top0 = listWrap.scrollTop;
        if (drawnKey && drawnKey !== key) scrolls[drawnKey] = top0;
        var prows = pages.length === 1 && p.title === T("Settings") && (PH || !TV.pref("settingsOnePage")) ? phoneRoot(p.rows, PH) : p.rows;
        root.classList.toggle("is-ph", PH);
        // (2.1) a page below another: room at the left of its name for the Back button, set with the page (html.has-tback
        // came a moment later, and the name jumped aside)
        ptitle.className = "sheet__ptitle" + (PH && pages.length > 1 ? " is-sub" : "");
        ptitle.innerHTML = PH ? "<span>" + esc(p.title || T("Settings")) + "</span>" : "";
        heroIcon.innerHTML = PH ? "" : p.preview ? p.preview() : TV.icon(p.icon || "gear", 190);
        listEl.innerHTML = "";
        if (PH) listEl.style.transform = "";
        var tiles = [], rows = [], group = null, fields = [], needs = [], flips = [];
        // (2.1) a phone: what a page changes, seen at its top (Subtitle Style, Appearance), not shrunk in a corner
        if (PH && p.preview) listEl.appendChild(el("div", "sheet__prev", p.preview()));
        function holder() {
            if (!PH) return listEl;
            if (!group) { group = el("div", "sgroup"); listEl.appendChild(group); }
            return group;
        }
        var saidDesc = "";
        prows.forEach(function (r) {
            if (r.section !== undefined) {
                group = null;
                if (r.section) listEl.appendChild(el("div", "srow__section", esc(r.section)));
                return;
            }
            // (2.1) a field typed in place (a phone's form): its name, the field, what it is for
            if (r.field) {
                var fd = r.field, fr = el("div", "frow");
                fr.appendChild(el("div", "frow__label", esc(fd.label)));
                var tf = TV.textField({ value: fd.f[fd.key] || "", kind: fd.secret ? "secret" : fd.url ? "url" : fd.kind || "text", placeholder: fd.ph || "", cls: "tf--form",
                    keepOpen: true,
                    onInput: function (v) { fd.f[fd.key] = v; needs.forEach(function (n) { n(); }); },
                    onDone: function () { var i = fields.indexOf(tf); if (fields[i + 1]) fields[i + 1].focus(); else tf.blur(); } });
                fr.appendChild(tf.el);
                if (fd.desc) fr.appendChild(el("div", "frow__desc", esc(fd.desc)));
                fields.push(tf);
                holder().appendChild(fr);
                return;
            }
            var sw = isSwitch(r), on = r.value === T("On"), chips = PH && r.chips;
            var e = el("div", "srow" + (r.danger ? " srow--danger" : "") + (r.action ? " srow--action" : "") + (sw ? " srow--sw" : "") + (chips ? " srow--chips" : ""));
            if (PH) {
                // (2.1) no icon on a phone: every row's name starts where the others', the section names and the lines do
                e.innerHTML = "<span class='srow__label'>" + (r.badge || "") + esc(r.label) + "</span>" +
                    (sw ? "" : r.value !== undefined && r.value !== "" ? "<span class='srow__value" + (r.secret ? " is-secret" : "") + (r.two ? " is-two" : "") + "'>" + esc(r.value) + "</span>" : "") +
                    (r.acc === "chevron" ? "<span class='srow__acc'>" + TV.icon("chevron", 24) + "</span>" : "") +
                    (r.desc && r.desc !== saidDesc ? "<span class='srow__desc'>" + esc(r.desc) + "</span>" : "");
                saidDesc = r.desc || "";                      // (2.5) the same text under twenty rows (Hidden Themes): once, under the first
            } else {
                e.innerHTML = "<span class='srow__label'>" + (r.badge || (r.icon ? TV.icon(r.icon, 28) : "")) + "<span>" + esc(r.label) + "</span></span>" +
                    (r.value !== undefined && !sw ? "<span class='srow__value" + (r.secret ? " is-secret" : "") + "'>" + esc(r.value) + "</span>" : "") +
                    (r.acc === "chevron" ? "<span class='srow__acc'>" + TV.icon("chevron", 24) + "</span>" : "");
            }
            // (2.1) On and Off: a switch, green when on, that slides when it changes (iOS's)
            if (sw) {
                var k = (p.title || "") + "|" + r.label, was = swWas[k], swEl = el("span", "sw" + ((was === undefined ? on : was) ? " is-on" : ""), "<i></i>");
                e.appendChild(swEl);
                if (was !== undefined && was !== on) flips.push([swEl, on]);
                swWas[k] = on;
            }
            if (r.need) { var need = r.need; needs.push(function () { e.classList.toggle("is-off", !need()); }); }
            r._el = e;
            holder().appendChild(e);
            if (chips) {
                // (2.1) a few choices side by side under the row's name, one touch each (the subtitles' size, a form's type)
                e.classList.add("is-head");
                var line = el("div", "schips");
                r.chips.forEach(function (c) {
                    var ce = el("div", "schip" + (c.on ? " is-on" : ""), (c.swatch ? "<i style='background:" + c.swatch + "'></i>" : "") + esc(c.label));
                    line.appendChild(ce);
                    tiles.push(ce); rows.push({ run: c.run, desc: r.desc, _el: ce });
                });
                holder().appendChild(line);
                return;
            }
            tiles.push(e); rows.push(r);
        });
        needs.forEach(function (n) { n(); });
        // (2.5) a TV: a long name (German, Italian...) in smaller letters rather than cut with "..."; all read first, then all written
        if (!PH) tiles.filter(function (t) { var l = t.querySelector && t.querySelector(".srow__label"); return l && l.scrollWidth > l.clientWidth + 1; })
            .forEach(function (t) { t.classList.add("is-long"); });
        if (PH) fitTitle();
        if (PH) listWrap.scrollTop = key === drawnKey && !fresh ? top0 : fresh ? 0 : scrolls[key] || 0;
        drawnKey = key;
        if (flips.length) requestAnimationFrame(function () { requestAnimationFrame(function () { flips.forEach(function (f) { f[0].classList.toggle("is-on", f[1]); }); }); });
        nav = new TV.Nav({
            onFocus: function (i, t) {
                var r = rows[i];
                heroDesc.textContent = (r && r.desc) || p.desc || "";
                p._index = i;
                if (PH) return;                              // a phone's list scrolls under the finger (js/touch.js)
                var y = t.offsetTop - 300, q, top = 0;
                // (2.5) from the top of a row, never from its middle (the first one was cut in two)
                if (y > 0) { for (q = 0; q < tiles.length; q++) if (tiles[q].offsetTop >= y - 6) { top = tiles[q].offsetTop + 10; break; } y = top; }
                listEl.style.transform = "translateY(" + (-Math.max(0, y)) + "px)";
            },
            onSelect: function (i) { var r = rows[i]; if (r.run) r.run(r); }
        });
        nav.setTiles(tiles, Math.min(keep, tiles.length - 1));
        if (TV.shell.focusOn() !== "view" || !visible) nav.blur();
        if (!tiles.length) heroDesc.textContent = p.desc || "";
    }
    /* (2.1) a phone: a page's name too long for its line in smaller letters, then on two lines (css/tv2.css is-long,
       is-longer; "Passer sur un autre écran" ran past the screen's edge) */
    function fitTitle() {
        var s = ptitle && ptitle.firstChild;
        if (!s || s.nodeType !== 1 || !s.clientWidth) return;
        ptitle.classList.remove("is-long"); ptitle.classList.remove("is-longer");
        if (s.scrollWidth <= s.clientWidth + 1) return;
        ptitle.classList.add("is-long");
        if (s.scrollWidth <= s.clientWidth + 1) return;
        ptitle.classList.remove("is-long"); ptitle.classList.add("is-longer");
    }
    /* (2.4) a page that draws itself (a code to scan and its steps, How to Add an Addon): emptied, and on a phone its name
       at the top as every other page has it, room for the Back button at its left (Link Trakt, Plex, Quick Connect...
       showed the Back button alone over an empty line) */
    function customTop() {
        root.innerHTML = "";
        root.classList.toggle("is-ph", phoneLook());
        // a phone upright: the page scrolls when it is taller than the screen (css/tv2.css is-own)
        root.classList.add("is-own");
        root.scrollTop = 0;
        customTitle();
    }
    function customTitle() {
        var p = pages[pages.length - 1];
        if (!phoneLook() || !p) return;
        ptitle.className = "sheet__ptitle" + (pages.length > 1 ? " is-sub" : "");
        ptitle.innerHTML = "<span>" + esc(p.title || T("Settings")) + "</span>";
        root.insertBefore(ptitle, root.firstChild);
        fitTitle();
    }
    if (TV.turned) TV.turned(function () {
        var p = pages[pages.length - 1];
        if (!visible || !root || !p) return;
        /* (2.4) an iPad turned between its phone layout (upright) and the TV's (sideways): a page of rows drawn again in
           the other one (its phone title stayed over the TV's layout, its rows without their icons). A page that draws
           itself is not drawn again (a code page would ask for a new code): css/tv2.css hides its title sideways, and
           it gets one upright if it was drawn sideways */
        if (!p.custom && root.classList.contains("is-ph") !== phoneLook()) { redraw(); return; }
        if (p.custom && phoneLook() && ptitle.parentNode !== root) { root.classList.add("is-ph"); customTitle(); return; }
        if (phoneLook()) fitTitle();
    });
    function applyMotion() { document.body.classList.toggle("reduce-motion", !TV.pref("motion")); }
    applyMotion();
    // (2.1) Text Size: css/tv2.css's generated rules (tools/make-build.py text_size_css) read --tx
    function applyTextSize() {
        var k = { l: 1.15, xl: 1.3 }[TV.pref("textSize")] || 1, h = document.documentElement;
        h.classList.toggle("has-tx", k !== 1);
        if (k !== 1) h.style.setProperty("--tx", String(k)); else h.style.removeProperty("--tx");
        // the lists laid out in figures (the guide's rows, Live TV's cards) are drawn again with the new words
        var v = TV.shell && TV.shell.current && TV.views && TV.views[TV.shell.current()];
        if (v && v.relayout) setTimeout(function () { v.relayout(); }, 0);
    }
    applyTextSize();
    TV.settingsApply = { textSize: applyTextSize, motion: applyMotion, redraw: function () { if (visible && root) redraw(); } };          // (2.6) js/ask.js
    // the tile beside the focused one is on the same line (a page's buttons), not a row further down the list
    function sideBySide(dir) {
        var n = nav.neighbour(dir), a = nav.current(), b = n >= 0 ? nav.tiles[n] : null;
        if (!a || !b) return false;
        var ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        return rb.top < ra.bottom && rb.bottom > ra.top;
    }

    var view = {
        show: function () {
            if (!root) build();
            visible = true;
            TV.bg("", "dark");
            if (asKid !== (TV.profiles.isKid() && !allUntil)) { asKid = !asKid; pages = []; }
            if (!pages.length) pages = [mainPage()];
            redraw();
        },
        hide: function () { endSlide(); visible = false; var p = pages[pages.length - 1]; if (p && p.onLeave) p.onLeave(); if (p && p.custom) pages.pop(); TV.$("bg").classList.remove("is-dark"); shutAll(); },
        enter: function () { if (allUntil && Date.now() > allUntil) { shutAll(); pages = [mainPage()]; redraw(0); } if (nav) nav.refocus(); },
        blur: function () { if (nav) nav.blur(); },
        key: function (code) {
            if (!nav) return false;
            var K = TV.KEY;
            if (code === K.UP && nav.neighbour("up") === -1) return false;
            // (2.0) left and right only between buttons side by side (Trakt's page: Open Trakt's Page | Cancel; How to
            // Add an Addon: Add an Addon | Your Addons): the second one was out of reach of the arrows, a mouse's click too
            if (code === K.LEFT || code === K.RIGHT) { if (!sideBySide(code === K.LEFT ? "left" : "right")) { TV.sound.edge(); return true; } }
            nav.key(code);
            return true;
        },
        ok: function () { if (nav) nav.ok(); },
        backHandled: function () { if (pages.length > 1) { pop(); return true; } return false; },
        canBack: function () { return pages.length > 1; },                 // a page of Settings: the Back button shows (js/touch.js)
        // (2.0) its tab touched again while a page of Settings shows: back to Settings' first page, as a phone's tabs do (js/app.js tapTab)
        toTop: function () {
            if (pages.length < 2) return;
            var cur = pages[pages.length - 1]; if (cur && cur.onLeave) cur.onLeave(); pages = [mainPage()];
            var g = leaving(false);                                        // (2.1) a phone: back to it as Back goes
            try { redraw(0); } finally { slideIn(g, false); }
        },
        openPage: function (name) {
            // (2.4.9, #172) asked from anywhere on a kids profile (a phone, an empty Home): its own page, never these
            if (TV.profiles.isKid() && !allUntil) { asKid = true; pages = [mainPage()]; if (visible && root) redraw(0); return; }
            pages = [mainPage(), addPage()];
            if (name === "phone") pages.push(phonePage());
            if (name === "remote") pages.push(formPage({ type: "xtream" }));
            if (name === "media" || name === "plex" || name === "jellyfin" || name === "stremio") pages.push(mediaPage());
            if (name === "plex") pages.push(plexPage());
            if (name === "stremio") pages.push(stremioPage());
            if (name === "jellyfin") pages.push(formPage({ type: "jellyfin" }));
            if (name === "move") pages = [mainPage(), movePage()];         // (2.0, n°128) a new TV, from the old one
            if (name === "account") pages = [mainPage(), accountPage()];
            if (name === "buttons") pages = [mainPage(), buttonsPage()];
            if (name === "history") pages = [mainPage(), historyPage()];          // (2.6) js/ask.js
            if (name === "friends" && TV.friends) pages = [mainPage(), TV.friends.page(friendsKit)];      // (2.3)
            // (2.3.2) asked from a page of the Settings themselves (Friends > Sign In): TV.shell.go has nothing to
            // switch, so the page is drawn here (it was set and never shown: the tap did nothing)
            if (visible && root) redraw(0);
        }
    };

    /* ---------- the first start: how APL TV shows your playlist ----------
       Asked once (also for those who update). The three choices are also in Settings > Playback. Leaving the
       page (Back) or "Keep My Playlist As It Is": everything off, the playlist exactly as the provider made it. */
    TV.playlistSetup = function (done) {
        var opts = [
            { key: "tidyCats", label: T("Sort the Categories"), desc: T("Your screen's language first, adult ones last."), on: true },
            { key: "tidyNames", label: T("Tidy the Names"), desc: T("Country and quality tags (FR|, FHD, 4K…) taken out."), on: true },
            { key: "mergeQuality", label: T("Group HD, FHD and 4K"), desc: T("One card per channel, the best quality first."), on: true }
        ];
        var root = TV.$("alert");
        root.innerHTML = "";
        var box = el("div", "alert__box setup");
        box.appendChild(el("h2", "alert__title", esc(T("How should APL TV show your playlist?"))));
        box.appendChild(el("p", "alert__msg", esc(T("APL TV can tidy your playlist for you, or keep it exactly as your provider made it. You can change this later in Settings."))));
        var list = el("div", "setup__list"), tiles = [];
        opts.forEach(function (o) {
            var r = el("div", "setup__row");
            function paint() { r.innerHTML = "<span class='setup__txt'><b>" + esc(o.label) + "</b><small>" + esc(o.desc) + "</small></span><em>" + esc(o.on ? T("Yes") : T("No")) + "</em>"; }
            paint();
            r._toggle = function () { o.on = !o.on; paint(); TV.sound.tick(); };
            list.appendChild(r); tiles.push(r);
        });
        box.appendChild(list);
        var btns = el("div", "alert__buttons"), ok = el("div", "alert__btn", esc(T("Continue"))), keep = el("div", "alert__btn", esc(T("Keep My Playlist As It Is")));
        btns.appendChild(ok); btns.appendChild(keep);
        box.appendChild(btns);
        tiles.push(ok, keep);
        root.appendChild(box);
        root.classList.add("is-open");
        if (TV.toastRoom) TV.toastRoom();            // (3.1) a message already there goes above the questions
        var nav;
        function finish(apply) {
            root.classList.remove("is-open");
            TV.popNav(nav);
            opts.forEach(function (o) { TV.setPref(o.key, apply ? o.on : false); });
            TV.setPref("setupDone", 1);
            TV.log("playlist setup: " + opts.map(function (o) { return o.key + "=" + (apply ? o.on : false); }).join(" "));
            D.rebuild();
            if (done) done();
        }
        nav = new TV.Nav({ onSelect: function (i) { if (i < opts.length) { tiles[i]._toggle(); return; } finish(i === opts.length); }, onBack: function () { finish(false); } });
        TV.pushNav(nav);
        nav.setTiles(tiles, opts.length);                   // on Continue
    };

    TV.views = TV.views || {};
    TV.views.settings = view;
    TV.settings = { edgeBack: edgeBack, askUhd: askUhd };          // (2.1) js/touch.js
    TV.setup = {
        phone: function () { view.openPage("phone"); TV.shell.go("settings", true); },
        remote: function () { view.openPage("remote"); TV.shell.go("settings", true); },
        media: function (which) { view.openPage(which || "media"); TV.shell.go("settings", true); },
        move: function () { view.openPage("move"); TV.shell.go("settings", true); },
        // the public domain movies in one press (js/home.js empty)
        free: function () { view.openPage("add"); TV.shell.go("settings", true); addFree(); },
        // (2.0) the Supporter screen's Sign In
        account: function () { view.openPage("account"); TV.shell.go("settings", true); },
        // (2.3) Who's Watching's Friends (js/ui.js)
        friends: function () { view.openPage("friends"); TV.shell.go("settings", true); }
    };
})(window);

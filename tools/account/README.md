# APL TV accounts

One account, every screen in sync: Continue Watching, the history, favorites, My List, likes, reminders, profiles
and settings follow the person from a Samsung or LG TV to an Android box, a phone, a Steam Deck or a computer. Stop a
movie on the TV, open APL TV on the phone: it is there, at the same minute, in a second or two. A small Cloudflare
Worker ([worker.js](worker.js)) with a D1 database.

What it holds, and only that:

- the e-mail address and a fingerprint of a key made from the password **on the device** (PBKDF2): the password never
  leaves the device, and the fingerprint is hashed again here;
- the person's data as **one blob encrypted on the device** (AES-GCM) with a key the server never sees: it cannot be
  read here, nor by anyone who reads the database;
- that key twice, encrypted with the password's key and with the recovery code's key (shown once at sign up: with
  it a forgotten password does not lose the data);
- the screens signed in (a name and when) and the plan (free; Supporter later).

**No playlist nor key unless the person asks**: by default no provider's login, no debrid, Plex or TMDB key, not even
encrypted, and each screen keeps its own playlists. With Sync Playlists and Accounts on (2.1.1, each screen's own
choice, off at first), the playlists, accounts and keys go in the same encrypted blob, never readable here; MAC
portals never. The same playlist on two screens is recognised by a mark made from its kind, address and
user name (never its password), so what was watched on the TV's playlist is found in the phone's.

No address, no IP, no history. A TV signs in without typing a password: it shows a code and a QR code, the phone
opens this Worker's `/link` page, signs in there (or creates the account there, with its recovery code), and sends
the TV its key encrypted for that TV alone (ECDH).

In the app: Settings › APL TV Account ([app/js/account.js](../../app/js/account.js) and the account pages of
[app/js/settings.js](../../app/js/settings.js)). What stays on each screen: its playlists and keys, its picture
and light modes, sound delay, screen saver, keyboard, its own guides, caches.

How screens agree: a three-way merge, entry by entry, with what both had at the last sync. A first sign in keeps
both screens' histories; a title taken out on one screen goes from the others; two things added at once are both
kept; a resume point is taken from the screen that played last. Sent as soon as a video stops, when APL TV goes away
and a few seconds after a change (during a video, every 2 minutes); received when APL TV opens or comes back, and
every 10 minutes.

## Set it up (once, a few minutes)

1. On [Cloudflare](https://dash.cloudflare.com) (free plan): **Storage & Databases › D1 › Create** a database named
   `apl-tv-account`.
2. **Workers & Pages › Create › Create Worker**, named `apl-tv-account` › Deploy. Then **Edit code**: replace
   everything with [worker.js](worker.js) › Deploy.
3. The Worker › **Settings › Bindings › Add › D1 database**: variable name `DB`, the database of step 1. Deploy.
4. Open `https://apl-tv-account.<your account>.workers.dev/`: it says `APL TV accounts: ready`. Its tables and its own
   secret are made there, at the first request: nothing to type.
5. In the app: that address in `SERVER` at the top of [app/js/account.js](../../app/js/account.js).

The free plan allows 100,000 requests a day and 5 GB of data; a screen syncs a few times an hour at most.

### Trakt (2.0)

The screens link a Trakt account with a code (Trakt's device flow) and then talk to Trakt themselves: this server only
gives them APL TV's public id on Trakt, and no Trakt token ever comes here.

1. On [Trakt](https://trakt.tv/oauth/applications) › **New Application**: a name (APL TV), the redirect URI
   `urn:ietf:wg:oauth:2.0:oob`, Save. Trakt gives a **Client ID** (public: every screen sends it) and a Client Secret
   (not needed, keep it to yourself).
2. The Worker › **Settings › Variables and Secrets › Add**: a **Text** variable `TRAKT_ID`, the Client ID. Deploy.
3. `https://apl-tv-account.<your account>.workers.dev/v1/trakt/info` answers `{"id": "..."}`.

A new Trakt app lets in its owner and up to 16 invited accounts; for everyone, ask Trakt for "Production access"
(a description, a link, a privacy page, and the sentence "APL TV uses Trakt but is not endorsed or certified by
Trakt"). Production gives a new Client ID: change `TRAKT_ID`, the screens already linked link again once.
Trying it on a PC: `TRAKT_ID=... node local.mjs` with `apltv.traktApi` and `apltv.traktAuth` set to a stand-in.

### The phone as a remote, Watch on TV (2.3)

A phone sends keys, text and "play this" to the account's TVs through a WebSocket: one Durable Object per account
(class `Remote` in worker.js) holds its screens' sockets, hibernating (a socket open costs nothing while nobody speaks).
What the screens say is sealed with a key made from the account's data key: this server cannot read it. Durable
Objects with SQLite are on the free plan; a Durable Object needs a migration, so this is done with wrangler (the
dashboard cannot add one). In the worker's `wrangler.jsonc`, next to the D1 binding:

```jsonc
"durable_objects": { "bindings": [ { "name": "REMOTE", "class_name": "Remote" } ] },
"migrations": [ { "tag": "remote-v1", "new_sqlite_classes": ["Remote"] } ]
```

then `npx wrangler deploy` with this worker.js. `GET /v1/remote` (signed in) then answers `{"ok": true}`. Without the
binding it answers 404 `no_remote`, and the apps hide the phone's Remote and Watch on TV.

### Friends (2.3)

Each profile of an account gets a friend code of 6 letters and numbers, made the first time it opens Settings ›
Friends. A friend types it (or types it on the phone, at this Worker's `/friend` page: the TV's QR code holds a ticket
of 15 minutes that says for which profile), the other one accepts, and they see each other: the profile's name and
colour, whether it is on APL TV now, and the title it is watching only if it turned on Show What I Watch to Friends
(off at first). Never an address. An invitation to watch together points to a Watch Together party and lasts 15
minutes; reactions and short messages during a party go through the party (`/v1/party/<code>/say`), and the phone's
`/party` page sends them too. The `/ticket` page draws a cinema ticket of Showtime on the phone: what it says is in the
address after the `#`, which a browser never sends, so nothing of it reaches this Worker. A screen asks for news every minute or two while it has friends, every few minutes
otherwise, and not at all for a profile that never opened Friends.

The tables (`friend_cards`, `friend_links`, `invites`, `friend_tickets`, `party_says`) are made at the first request
after the new worker.js is deployed, like the others: nothing to type. Limits: 20 codes tried an hour per account, 60
invitations an hour, 200 friends a profile, 5 reactions in 10 seconds per screen and 15 per party.

### Ask APL TV, Learn with Your Series (2.6)

`/v1/ask` turns one sentence said to APL TV into one order of a closed list, `/v1/word` translates one word of a subtitle
in its line, both for a Supporter's account, with Cloudflare's own small model (Workers AI). They need the binding `AI`
in the worker's `wrangler.jsonc`:

```jsonc
"ai": { "binding": "AI" }
```

(or, on the dashboard: the Worker › Settings › Bindings › Add › Workers AI, variable name `AI`). Without it both answer
404 `no_ai`; the sentences APL TV reads on the screen itself go on working. The table `word_memo` is made at the first
request, like the others.

- **The model**: `@cf/google/gemma-4-26b-a4b-it` (0.10 $ a million tokens read, 0.30 $ written), then
  `@cf/meta/llama-3.3-70b-instruct-fp8-fast` when it is busy or gone; for a word, `@cf/meta/m2m100-1.2b` last. Cloudflare
  retires models with a few weeks' notice ([its changelog](https://developers.cloudflare.com/changelog/product/workers-ai/)):
  the variable `ASK_MODEL` names another one without touching the code.
- **What it costs**: about 0.00015 $ a question, 0.00003 $ a word. The account's 10,000 free "neurons" a day are about 750
  questions; past them, 0.011 $ per 1,000 on the paid plan (on the free plan, the model stops until the next day).
- **The limits** (worker.js): 10 questions a minute and 60 a day per account, 200 words a day; for everybody together 5,000
  questions and 20,000 words a day (the variables `ASK_DAY_ALL` and `WORD_DAY_ALL`): at worst about 1.50 $ a day.
- **What is sent and kept**: the sentence and its language, nothing else, and nothing of it is kept. A word: with its line,
  and its translation is kept a year under a fingerprint of both. Cloudflare neither keeps nor learns from what it reads
  ([its page](https://developers.cloudflare.com/workers-ai/platform/data-usage/)).
- **Not a chatbot**: whatever the model answers, only the fields and words of `ASK_LISTS` leave the server, and a name in
  them can only be made of words of the sentence. The app checks the order again (`check` in
  [app/js/ask.js](../../app/js/ask.js)); a genre, a setting or a page added on one side must be added on the other.
### Rooms: Choose Together, subtitles on a phone, the lobby poster (2.5)

A room is a TV and the phones or the screens around it. The TV opens it (`POST /v1/room`: only an account that is a
Supporter, checked here as `/v1/plan` does) and shows a QR code: the address of a page of this Worker (`/choose`,
`/subs`, `/lobby`), the room's code, and after `#` its key, which a browser never sends. Joining needs no account and no
app. Everything said in the room is sealed with that key (AES-GCM): titles, posters, first names, votes, subtitle lines
are only letters here, and the code without the key opens nothing (the room keeps a fingerprint of what the key gives).

It is the same Durable Object class as the Remote's (binding `REMOTE`), under the name `room:<code>`: **no new class, no
migration, no table**: deploying this worker.js is enough. The room is kept in the object's own storage and is not tied to
the account. It ends by itself: Choose Together after 6 hours, a phone's subtitles after 12 hours without use, the lobby
poster after 90 days without use. Limits: 30 rooms an hour per account, 300 connections an hour per address, 12 phones
(8 for subtitles, 5 posters), 60 messages in 5 seconds per phone, 96 KB per slot, 400 KB, 4 MB or 200 KB per room.

A screen without a camera (a TV's browser) opens `/lobby` and shows a code of 6 letters and digits; typed on the TV, the
TV sends it the room's code and key sealed for it alone (ECDH, as a TV's sign-in with a phone).

A shorter address for the poster would help who types it on a TV: `aplsuite.com/lobby` sent to this Worker's `/lobby`.
### Family Mode (2.5)

A child's profile out of time asks for one more episode: the TV sends the question sealed with the account's key (who
asks, for what: this server cannot read it), and an alert on the parent's phone through their own ntfy topic, which says
neither the child's name nor a title. The parent answers in APL TV on their phone (signed in to the account), or with the
alert's Yes and No buttons: these carry a random code, kept here as a fingerprint, good for one answer and 20 minutes. The
question is gone from here 6 hours later. The table (`family_asks`) is made at the first request after the new worker.js is
deployed. Limits: 20 questions an hour per account, 40 answers by button an hour per connection. Its answers also give
the server's time: a child does not win an evening by changing the TV's clock.
### Couch Cup (2.5)

A league of friends who predict scores ([app/js/league.js](../../app/js/league.js), `/v1/league/*`): made by a
Supporter, joined free with its code or by a friend's invitation. The server holds the leagues, who is in them (their
friend card: the name each one chose), each prediction and its points; what the others predicted is given from the
kickoff on, never before. The kickoff and the final score come from the scoreboards of APL TV's data server
([tools/data](../data)), never from one screen; a match it does not have counts once two accounts of the league read
the same final score. Between friends only: no money, no prize, no odds. Predictions and points go after 13 months.

Its tables (`leagues`, `league_members`, `league_games`, `league_picks`, `league_saw`, `league_points`) are made at the
first request. A Worker cannot ask another Worker of the same account by its `workers.dev` address: give it a service
binding named `DATA` (in the worker's `wrangler.jsonc`), then `npx wrangler deploy`:

```jsonc
"services": [ { "binding": "DATA", "service": "apl-tv-data" } ]
```

Without it, only the agreement of two members settles a match. Limits: 5 leagues an account, 10 a profile, 50 people a
league, 300 predictions an hour.

### A new password without the recovery code (2.5.9)

For someone who lost both the password and the recovery code. The server cannot send e-mail or read anyone's data, so the
owner of APL TV makes one link for one person, after checking that the message comes from the account's own address:

    curl -X POST https://<worker>/v1/admin/restart -H "X-Admin-Key: <ADMIN_KEY>" -H "Content-Type: application/json" -d '{"email":"<the account>"}'

It answers `{ticket, expires}`; the link is `https://<worker>/restart#<ticket>`. It works once, for 3 days, for that
address only, and a newer link stops the older one. The page (English, French, Turkish) asks for the address and a new
password, and gives a new recovery code. The copy kept online was locked with the old password, so it is erased and every
screen is signed out; the address, the Supporter plan and the friends stay. Screens keep their own playlists and settings
and send them again when they sign in. Table: `restarts`, made by itself.

### The phone page and YouTube's frame for the package of Samsung's store (2.5.9)

Samsung lets only its partners ship a background service, so the package of Samsung's store has no helper on the TV
([tools/make-samsung.py](../make-samsung.py), [samsung/js/nohelper.js](../../samsung/js/nohelper.js)): what the helper
served on the home network comes from two static pages here. The other versions of APL TV never ask for them.

- `GET /send`: the page behind the QR code of From Your Phone. The key is after the `#`, which a browser never sends.
  The playlist typed there (Xtream, M3U link or file, Stalker, Jellyfin, Emby, Plex, TMDB key) is locked on the phone
  with that key (AES-GCM) and left in boxes of `/v1/move`: given once, an hour at most. This server sees neither the
  key nor what is in the boxes. Nothing new is stored.
- `GET /yt`: YouTube's own player, for the trailers. A packaged app has no http address, and YouTube's frame wants one.

## Opinions (3.0)

`GET /v1/feel/<title>` and `POST /v1/feel/<title>`: how an episode or a film felt, in six feelings, and who was the best.
No account, and no text can be written: nothing to moderate. A vote is kept under a fingerprint made from the title and
a number the profile made for this only, hashed again here: two votes of one person cannot be put together, by nobody.
Under 5 votes only their number is given. Limits: 60 votes an hour a connection, 20 new voters a day a connection for one
title. Until this is deployed the app keeps the votes and sends them later (any answer but a 200 means "not yet").

## Try it on a PC

`node local.mjs --test` runs every step a device takes, with the real cryptography, against a database in memory.
`node local.mjs` runs a test server on port 8789; development builds of APL TV can use it:
`localStorage.setItem("apltv.accountServer", "http://<this PC>:8789")`.
Ask APL TV and the words are answered by a pretend model there (recorded examples; `ASK_ANSWERS=<file.json>` gives others,
`NO_AI=1` a server without it).
It also plays the Durable Object and its WebSockets (2.3), so two pages signed in to one account there can try the
phone's Remote and Watch on TV. `DATA_URL` names the data server Couch Cup asks (`node ../data/local.mjs`, or a stand-in).

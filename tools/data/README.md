# APL TV data server

The public data every screen used to download and read on its own, read once here and given back trimmed to what
the app keeps. A Cloudflare Worker ([worker.js](worker.js)), no database: what it reads stays a while in its memory.
Nothing about the person passes through it: no account, no playlist, no address of a provider.

| What | Before (each screen) | Now |
| --- | --- | --- |
| Sports, one day | about 150 requests to ESPN, 2 MB of JSON read on the screen | 10 requests, 140 KB; 1 or 2 since 2.4.2 (`/v1/boards`) |
| A title's page (movie or series) | TMDB's details with every credit, logo and video, and Cinemeta's page for the IMDb rating: 100 to 400 KB | 3 to 4 KB |
| A season's episodes | TMDB's season with its crews and guest stars | a tenth of it |
| Movie and series information without a TMDB key | nothing (a key had to be typed) | TMDB through the server, with its own key |

The app asks it through `TV.cloud` ([app/js/core.js](../../app/js/core.js)). When it does not answer, the screen asks
ESPN, TMDB and Cinemeta itself, as before, and tries the server again 10 minutes later.

## Set it up

1. On [Cloudflare](https://dash.cloudflare.com) (free plan): **Workers & Pages › Create › Start with Hello World!**,
   named `apl-tv-data` › Deploy.
2. **Edit code**: replace everything with [worker.js](worker.js) › Deploy.
3. `https://apl-tv-data.<your account>.workers.dev/` says `APL TV data: ready`. That address is `URL0` in `TV.cloud`.
4. Its own TMDB key, so no screen needs one: the Worker › **Settings › Variables and Secrets › Add**, Key
   `TMDB_KEY`, **Secret** ticked, the value pasted (your key from themoviedb.org › Settings › API) › Add variable and deploy.
   `/v1/info` then says `{"tmdb":true}`. A screen with a key of its own still asks TMDB itself.

## Motor racing, tennis, golf, MMA and cricket (2.3)

`/v1/events?q=racing/f1/202612,tennis/atp/20261216,cricket/all/20261216,golf/pga/players,...` gives a race weekend
with its sessions and their first ten, a tennis tournament's singles by round, a golf leaderboard's first ten, a fight
night's fights, the day's cricket matches everywhere, and the people a screen can follow (a tour's ranking, a
championship's standings, the golfers and fighters of the events on now). `/v1/info` says `"events":1` when the
deployed Worker has it: the screens show these sports only then. A Worker of before 2.3 keeps working: these sports
are simply not in Sports until it is deployed again (step 2 above, nothing else to set).

The free plan: 100,000 requests a day for all the account's Workers, 10 ms of computing per request (a scoreboard is
read in a fraction of a millisecond). Above that, the paid plan ($5 a month) gives 10 million requests.

Not here yet: the public TV guides (iptv-epg.org, epg.pw). Their files are tens of MB of XML: reading one takes far
more than 10 ms of computing, so they need either the paid plan or another machine that prepares them every few hours.

## All the competitions in one request, and who shows them (2.4.2)

`/v1/boards?d=20261221&l=soccer/eng.1,soccer/tur.1,...` gives the boards of up to 120 competitions for one day (or a
month, `d=202612`) in one answer, in `/v1/espn`'s shape. The screens sort their list: the screens that follow the same
competitions ask the same address, and the answer is kept in each browser (and at Cloudflare's edge on a custom domain;
workers.dev keeps nothing there) as long as the day allows: 15 s with a match in play or about to start, 5 minutes
for the rest of today, 30 minutes for the days ahead, 6 hours for the days gone. The boards also keep ESPN's
broadcasters with their country (`geoBroadcasts`, the United States' only for now).

`/v1/rights` gives [rights.json](rights.json): who shows each competition on TV, country by country, each line with
where it was read. The screens look for those networks in their own lists, on the screen, each channel in its own
country (its tag, its category's name): nothing of a playlist is sent. Edit rights.json and deploy again to change it.

worker.js imports rights.json: deploy both (wrangler bundles them; with the dashboard's editor, add rights.json as a
module beside worker.js). `/v1/info` says `"boards":1,"rights":1` when the deployed Worker has them. A Worker of
before 2.4.2 keeps working: the screens then ask `/v1/espn` 16 boards at a time and use the rights table they carry.

## Try it on a PC

`node local.mjs --test` asks it what the app asks, against ESPN, TMDB and Cinemeta themselves (the TMDB key of
`app/js/keys.local.js`, never printed). `node local.mjs` runs it on port 8790; development builds can use it with
`localStorage.setItem("apltv.dataServer", "http://<this PC>:8790")`.

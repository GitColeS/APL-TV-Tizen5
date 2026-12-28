# APL TV's public TV guides

The guides a screen used to download and read itself when its playlist lacks programmes for some channels
(iptv-epg.org, then epg.pw, country by country: the United States' is 60 MB compressed). Read here every 6 hours
and kept on APL TV's data server ([../data](../data)); a screen asks it for its channels only, by name, and gets
exactly what its helper used to give after reading the whole file. On the Galaxy S7: 12 countries, 96 s of reading,
for 1,421 channels; through the server, a fraction of a second.

- [compile.mjs](compile.mjs): reads the guides (`node compile.mjs fr gb` writes them to `out/`; every country without
  a list), checks every record, and with `--upload <server>` sends them.
- [guides.yml](guides.yml): the GitHub Actions workflow, in the **private** repository `Knikt/apl-tv-guides`
  (`compile.mjs` at its root, the workflow in `.github/workflows/`). Free: about 3 minutes every 6 hours, far
  under the 2,000 minutes a month of a free account.

No password nor key anywhere: the workflow asks GitHub for a signed token of its run (OpenID Connect), and the
server checks GitHub's signature, the repository (`Knikt/apl-tv-guides`) and the branch (`main`).

On the server (D1 database `apl-tv-guides`, bound as `GUIDES` to the Worker `apl-tv-data`): about 250 MB for 41
countries (the free plan allows 500 MB a database). The United States (88 MB) lets its old guide go before sending
the new one, so the two never fill it together.

(2.1.3, #66 #84) The channels' logos too: each guide channel's `<icon>` (https only: iptv-epg.org gives one for
nearly every channel, epg.pw none), under the same names as its programmes, sent after them (`PUT .../logos`), kept in
the table `guide_logos` (one row a country) and given to the screens by `POST /v1/logos` for the channels they show
without a logo (none in the playlist, or one the screen can't show). About 1 to 2 % of a country's programmes: 61 KB for
Germany, 130 KB for the United Kingdom, 1.7 MB for the United States (12,225 logos for 24,151 names, under D1's 2 MB a
row), a few MB for all. A server from before refuses the logos and the programmes are sent all the same: deploy the
Worker first, then copy `compile.mjs`. `node tools/logos-check.mjs` checks all of it without the network.
(2.4, #84) And iptv-org's logos (github.com/iptv-org/database, public domain, "Unlicense"), read once a run from
iptv-org.github.io/api, for the names of a country the guides give no logo. Copy `compile.mjs` to Knikt/apl-tv-guides
for it to run there.

Changing `compile.mjs` here: copy it to the private repository too.

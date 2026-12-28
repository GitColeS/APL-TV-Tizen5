/* ============================================================
   whyfailed.js (2.3): a playlist that does not load, said in one short
   sentence: what is wrong and what to do. The network's and the servers' own
   words ("getaddrinfo ENOTFOUND", "HTTP 503", "bad JSON") stay in the log.
   Used where a playlist fails to load (js/data.js): the message when it is
   added or refreshed, Settings > Playlists, the start's message.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t;
    function why(e) {
        var m = String(e && e.message || e || ""), all = m + " " + String(e && e.body || ""), st = +(e && e.status) || 0;
        // the network's words: the helper's (in e.body), not a web page's that came instead of a list
        var net = /bad JSON/.test(m) ? m : all;
        var h = /^(?:relay: )?HTTP (\d{3})\b/.exec(m);
        if (!st && h) st = +h[1];
        // the Xtream account's own answer (refused, expired, banned): already a sentence; what to do with it
        if (e && e.account) return m === T("The server refused this username or password.") ? T("The server refused your username or password. Check them in the playlist's settings, or ask your provider.") : m + " " + T("Ask your provider about it.");
        if (st === 429 || st === 458 || st === 509 || /max(imum)?[ _-]?conn|too many (conn|users|devices)|connection limit|limit reached/i.test(all))
            return T("Too many screens are using this account right now. Close it on another screen, wait a minute, then try again.");
        if (st === 401) return T("The server refused your username or password. Check them in the playlist's settings, or ask your provider.");
        /* (3.1) the web version: APL TV's relay asks the provider for its list (js/web.js), and many providers refuse a
           relay while they let the app in: said as such, where only the subscription was blamed */
        if (TV.WEB && /error code: 1016\b/.test(all)) return T("This server's address can't be found. Check it for a typo; if it is right, the server may be down, or your internet connection may be off.");       // Cloudflare's words for an unknown name
        if (TV.WEB && st === 403 && /(goes|does not go) through the relay/.test(all)) return T("The server answered, but not with a playlist. Check the address (for an Xtream login, only the server and its port), or try again later.");
        if (TV.WEB && (st === 403 || st === 451)) return T("Your provider refuses the web version (error {code}). Many providers do: use the APL TV app on your TV, phone or computer. If it fails there too, check your subscription.", { code: st });
        if (TV.WEB && (st >= 500 || /^timeout$|timed? ?out|ECONN|EHOSTUNREACH|network ?error|failed to fetch/i.test(net) || /^HTTP 0\b/.test(m)) && !/relay unreachable/.test(m))
            return T("Your provider doesn't answer the web version. Many providers block it: use the APL TV app on your TV, phone or computer. If it fails there too, the server may be down.");
        // 403, 404, 451: the server's refusal, already said with what to do (js/core.js refusedError)
        if (st === 403 || st === 451 || st === 404) {
            if (!/^(relay: )?HTTP \d+$/.test(m)) return m;
            return st === 404 ? T("The server does not know this address (error 404). Check your playlist's address (for an Xtream login, only the server and its port). If it is right, your provider may have closed this account or changed its address.")
                : T("Your provider refused the connection (error {code}). Check that your subscription is active and not already in use on another screen; some providers also block VPNs or other countries.", { code: st });
        }
        if (/^timeout$|timed? ?out|ETIMEDOUT|ESOCKETTIMEDOUT|start timeout/i.test(net))
            return T("The server took too long to answer. It may be busy or down: try again in a few minutes.");
        if (/ENOTFOUND|EAI_AGAIN|getaddrinfo|NAME_NOT_RESOLVED|could not resolve|unknown host|no such host/i.test(net))
            return T("This server's address can't be found. Check it for a typo; if it is right, the server may be down, or your internet connection may be off.");
        if (st >= 500 || /ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ECONNRESET|socket hang up|network ?error|failed to fetch|unreachable/i.test(net) || /^HTTP 0\b/.test(m))
            return st >= 500 && st !== 502 ? T("The server has a problem right now (error {code}). It is on your provider's side: try again later.", { code: st })
                 : T("Can't reach the server. Check your internet connection; if it works, the server may be down: try again later.");
        if (/bad JSON|no list/i.test(m) || m === T("no list") || m === T("This address does not give an M3U playlist."))
            return T("The server answered, but not with a playlist. Check the address (for an Xtream login, only the server and its port), or try again later.");
        if (st >= 400) return T("The server refused the request (error {code}). Check the playlist's address and details.", { code: st });
        return m;
    }
    /* e's message made clear (its first words kept in e.raw, and in the log); e.clear: it says what to do already */
    TV.whyFailed = function (e, src) {
        if (!e || typeof e !== "object" || e.clear || e.raw) return e && e.message || String(e || "");
        var t = why(e), st = +e.status || 0;
        // what the server said itself stays at the end
        if (t && e.said && t.indexOf(e.said) < 0 && !(TV.WEB && /error code: \d|through the relay|the provider did not answer/.test(e.said))) t += " " + T("The server says: “{text}”", { text: e.said });
        if (t && t !== e.message) { TV.log("playlist " + (src && src.name || "") + ": " + e.message); e.raw = e.message; e.message = t; e.clear = true; }
        else if (st === 403 || st === 451 || st === 404) e.clear = true;
        return e.message;
    };
})(window);

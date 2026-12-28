/* APL TV on the web: serves the app at http://web.aplsuite.com:8080 (Cloudflare Workers, static assets from web/www).

   Why http and not https: most IPTV providers send their channels over http, and a browser refuses to play http
   video inside an https page. Served over http, the page plays them, straight from the provider (never through us).
   Nothing sensitive happens on this page: signing in to the APL TV account and paying stay on https://aplsuite.com.

   Why port 8080: browsers now try https first for an http address on the usual port (Chrome 154 and Brave warn, or
   refuse, when the https answer sends them back to http). On port 8080 (one of Cloudflare's http ports) they don't:
   https there doesn't answer, and the address opens as it is, without a warning (checked in Brave, 13/12).

   http://web.aplsuite.com (port 80) is sent to port 8080. https://web.aplsuite.com is sent through
   https://aplsuite.com/web, whose answer (without includeSubDomains any more) updates a browser that still remembers
   aplsuite.com's old "my subdomains too, https only", and which sends it on to port 8080.
   (13/12) That old rule also came back from Cloudflare's cache: images, fonts and scripts cached before the change still
   carried "includeSubDomains", so a visit to aplsuite.com taught it again and the Web Version button opened
   https://web.aplsuite.com:8080 (refused). After any change to the site's Strict-Transport-Security: purge the
   aplsuite.com cache (Cloudflare, Caching > Configuration > Purge Everything). */

const HOME = "http://web.aplsuite.com:8080";

export default {
    async fetch(req, env) {
        const url = new URL(req.url);
        if (url.hostname === "web.aplsuite.com") {
            const to = url.protocol === "https:" ? "https://aplsuite.com/web?to=" + encodeURIComponent(url.pathname + url.search)
                : url.port !== "8080" ? HOME + url.pathname + url.search : "";
            // max-age=0 on https: a browser that still remembers "https only" for web.aplsuite.com itself forgets it here.
            if (to) return new Response(null, { status: 302, headers: Object.assign({ Location: to, "Cache-Control": "no-store" },
                url.protocol === "https:" ? { "Strict-Transport-Security": "max-age=0" } : {}) });
        }
        const res = await env.ASSETS.fetch(req);
        const h = new Headers(res.headers);
        h.delete("Strict-Transport-Security");
        h.set("X-Content-Type-Options", "nosniff");
        h.set("Referrer-Policy", "no-referrer");
        h.set("Permissions-Policy", "camera=(), geolocation=(), payment=()");
        if (/\.(html?)$|\/$/.test(url.pathname)) h.set("Cache-Control", "no-cache");
        return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
    }
};

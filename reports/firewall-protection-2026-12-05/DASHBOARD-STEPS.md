# Cloudflare Free firewall setup for talkthetaste.com

These rules are prepared, not yet active. The current API connection receives HTTP 403 for WAF access. No paid upgrade is required. Keep existing rules; do not replace them without reviewing their purpose.

## 1. Block sensitive-file probes

Open Cloudflare → Websites → talkthetaste.com → Security → Security rules → Create rule → Custom rule.

Name: **TTT: block sensitive-file probes**. Choose **Edit expression**, paste the expression below, select action **Block**, then **Deploy**.

```text
(http.host in {"talkthetaste.com" "www.talkthetaste.com"}) and (lower(http.request.uri.path) contains "/.env" or lower(http.request.uri.path) contains "/.git" or lower(http.request.uri.path) contains "/.svn" or lower(http.request.uri.path) contains "/.hg" or ends_with(lower(http.request.uri.path), ".php") or starts_with(lower(http.request.uri.path), "/wp-admin") or starts_with(lower(http.request.uri.path), "/wp-includes") or starts_with(lower(http.request.uri.path), "/wp-content") or lower(http.request.uri.path) contains "/wp-config.php" or lower(http.request.uri.path) in {"/secrets.yml" "/secrets.yaml" "/aws-credentials.yml" "/mail-keys.env" "/phpinfo" "/phpinfo.php"})
```

## 2. Block identified scanner agents

Create another Custom rule. Name: **TTT: block identified scanners**. Edit expression, paste the following, choose **Block**, then **Deploy**.

```text
(http.host in {"talkthetaste.com" "www.talkthetaste.com"}) and (lower(http.user_agent) contains "tlm-audit-scanner" or lower(http.user_agent) contains "sqlmap" or lower(http.user_agent) contains "nikto" or lower(http.user_agent) contains "nuclei/")
```

This catches the scanner observed in the traffic. User agents can be changed, so this complements the path rule.

## 3. Protect APIs from bursts

Go to Security → Security rules → Create rule → Rate limiting rule. If a rate limiting rule already exists, review it before replacing it: Free permits one.

Name: **TTT: API burst protection**. Paste this expression:

```text
starts_with(http.request.uri.path, "/api/") and not starts_with(http.request.uri.path, "/api/internal/") and not cf.client.bot
```

Set **60 requests**, **10 seconds**, count by **IP**, action **Block**, duration **10 seconds**. Deploy. These fields and periods fit the Free plan. The Free rate limiter is scoped to the zone, so this applies to matching API paths on its subdomains too. Internal synchronisation and Cloudflare-verified bots are excluded. Static files, public page URLs and branded meeting links do not match.

Existing application limits remain stricter for login and booking submissions. Edge limiting prevents some abusive requests reaching Functions; application limits alone run after a Function has been invoked. Distributed requests across IPs can still consume quota, so this is not a guarantee against every flood.

## 4. Verify

Home, Journal, Work, Contact, consultation dates and the admin login should still work. https://talkthetaste.com/.env should return a Cloudflare block response after rule 1 is active. https://talkthetaste.com/robots.txt should remain readable, and https://talkthetaste.com/api/booking/config should still return JSON. Do not test by creating real appointments or flooding the API.

Check Security → Analytics / Events for the new rule names. Do not enable a sitewide challenge or blanket country blocks; do not change Bot Fight Mode as part of these steps.

## Quota distinction

The 100,000 daily free Workers allowance is shared by Workers and Pages Functions in the account and resets at midnight UTC (03:00 Riyadh / 04:00 Dubai). Static asset requests are unlimited when they do not invoke a Function. HTTP traffic totals and blocked requests visible in analytics are not the same as billed Functions usage. Unknown-path routing is being tightened separately to avoid using Functions for junk URLs.

Sources: [Pages pricing](https://developers.cloudflare.com/pages/functions/pricing/), [Function routing](https://developers.cloudflare.com/pages/functions/routing/), [Free rate-limiting availability](https://developers.cloudflare.com/waf/rate-limiting-rules/).

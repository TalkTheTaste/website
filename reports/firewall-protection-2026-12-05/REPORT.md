# Firewall and Functions quota protection

Scope: talkthetaste.com, matching the supplied screenshot and the zone available in the connected account. No TalkTheTech-named zone is visible in this account. No other domain is changed.

## Website protection

The Pages invocation configuration previously included every URL. It now includes supported dynamic endpoints only. Normal static pages, static files and most unknown/scanner paths bypass Functions and use static delivery/404s. Public and authenticated APIs, journal publication, dynamic sitemap, portfolio images, branded meetings, shortlinks and scheduled booking synchronisation remain routed to their existing handlers. Existing login/booking/enquiry application limits remain intact.

Routes are generated from the actual Function files and API handlers during the existing build. Tests cover legitimate endpoint families, observed scanner targets and the Cloudflare route-count/length limits. The current manifest uses 74 includes and 12 excludes, leaving room under the 100-rule limit. An isolated real Cloudflare Pages runtime confirms that tested junk paths do not invoke a Function, while legitimate dynamic paths do.

This is quota routing protection, not a replacement for WAF. An attacker targeting valid dynamic endpoints can still cause invocations; an application rejection or rate limit happens after invocation. Unknown paths beneath retained dynamic families can still invoke Functions.

## Firewall status

Prepared two narrow Block rules and one API burst limit for the Free plan. API requests to read zone rulesets returned HTTP 403 (authentication error), and security-settings reads also returned HTTP 403. Existing firewall rules could not be inspected or safely edited with the current connection. The user selected dashboard setup instead of supplying a new scoped token. No claim is made that the prepared WAF rules are active until dashboard deployment and verification.

Exact setup: [DASHBOARD-STEPS.md](DASHBOARD-STEPS.md). Machine-readable proposal: [prepared-waf-rules.json](prepared-waf-rules.json). Existing rules must be retained, and the single Free rate-limit slot must be checked before adding or replacing a rule. No paid plan, account-wide block, blanket country restriction or sitewide challenge is introduced.

The API limiter uses Free-supported path and verified-bot fields: 60 requests per IP per 10 seconds, Block for 10 seconds. The internal sync path and verified bots are exempt. Free does not allow hostname matching in rate-limit expressions, so matching API paths on subdomains in this zone are also covered.

## Quota facts and limits

The 100,000 free daily allowance applies to Workers/Pages Functions requests across the account, not every HTTP request shown in the domain traffic chart. Static requests that do not invoke Functions are unlimited. Reset: midnight UTC, 03:00 Riyadh / 04:00 Dubai. The referenced warning email could not be retrieved from the connected mailbox, so its exact product/usage wording was not independently verified.

The once-per-minute booking sync is legitimate usage and is preserved. A separate Workers metrics query returned 1,416 booking-sync invocations for 4 December UTC plus small activity from other account workers; that dataset did not provide the Pages usage needed to reconcile the alert. No unsupported estimate of exact quota savings is claimed. Account analytics and future usage should be monitored after routing deployment.

## Validation

- Production build and Cloudflare Functions compilation pass.
- 144 Node/runtime tests pass, including four routing/WAF-plan checks.
- 22 browser checks pass for Journal, native booking, contact, consent, phone inputs, responsive layouts, storage and save recovery.
- Runtime proof uses an isolated Pages fixture with a Function marker; ten static/junk targets bypass the Function and fourteen supported dynamic targets invoke it. No live flood, real appointment or enquiry was created.
- Deployment and live HTTP checks are recorded separately after release. Private before-change routing data is backed up outside Git. No post, customer, booking or media records are modified. Unrelated local AJAX changes and homepage animations are preserved.

Sources: [Cloudflare Pages pricing](https://developers.cloudflare.com/pages/functions/pricing/), [invocation routing](https://developers.cloudflare.com/pages/functions/routing/), [Free rate limiting](https://developers.cloudflare.com/waf/rate-limiting-rules/).

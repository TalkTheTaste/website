# KV quota reduction and security findings

18 December 2026. Production base: ce62aa2.

The supplied email explicitly concerns Workers KV operations, with a 50% notification and reset at 19 December 00:00 UTC (03:00 Riyadh, 04:00 Dubai). It does not identify which operation reached that threshold. It is not the daily Workers invocation allowance or proof that visitors are fake.

## Findings

Cloudflare adaptive account analytics show 8,371 combined Pages/Worker invocations on 15 December UTC, 6,909 on 16 December and 8,369 on 17 December. These are analytics, not billing receipts. The website's KV namespace recorded 28 write HTTP 429 responses on 16 December. The data does not distinguish the daily write allowance from the same-key write-frequency limit. Previously each analytics event wrote a distributed limiter counter and replaced the whole analytics array. Concurrent array updates could also overwrite each other. Temporary portfolio caches also wrote to KV.

A live anonymous POST to /api/internal/booking-sync returns 401, matching its Bearer-secret verification. Its once-per-minute schedule is authentic and unchanged. Nonexistent CRM-status tokens, task-stream paths and the tested PHP scanner targets return 404 on the main site. The CRM receiver's authentication cannot be certified by probing a nonexistent token on a different host. The CRM sender signs readback and webhook requests. UAE is a legitimate target market; geography and user-agent variation alone cannot establish click fraud. The zone also includes the portal subdomain.

## Changes

- Frequent analytics inserts, distributed request limits and temporary portfolio caches use additive site_* tables in the already bound BOOKING_DB. No database or paid product is provisioned. CMS posts, websites, settings, shortlinks and leads remain in KV.
- Analytics are individual inserts, eliminating the previous read/replace collision. Authenticated analytics responses merge current D1 events with the existing historical KV collection, deduplicate IDs, sort and retain the latest 2,500 records. Historical KV data is not modified. Clear Analytics atomically clears current events and permanently hides the historical collection from subsequent dashboard reads, including after restart. The legacy KV collection remains a rollback archive.
- Request limits use an atomic capped D1 upsert across isolates. Existing active legacy counters are carried forward when available. Once a limit is reached, further rejected requests do not increment the database counter. Expired counters/caches and excess analytics are pruned by a global hourly cleanup claim on normal requests; no additional cron or public polling is introduced. Database failure fails closed with a generic 503. Legacy previews with no D1 binding retain the old rate limiter; production already has D1.
- Temporary portfolio cache expiry is preserved in D1. Database cache failures fall back to uncached responses without writing KV. No OneDrive/media record is migrated.
- Static HTTPS responses and HTTPS Function responses advertise a one-day HSTS policy. No includeSubDomains/preload policy is introduced. Existing longer HSTS headers are preserved by the Function middleware.
- /.well-known/security.txt publishes the existing public contact, preferred languages, canonical URL and a six-month expiry. It is served statically, without consuming a Function.

The selected D1 database's prior daily usage was roughly 410,000–418,000 rows read and 37,500–38,500 rows written, below its free allowances. This change has not yet been observed for a full production day; no percentage saving or quota guarantee is claimed. D1 still has its own shared limits and should be monitored after release.

## Validation

201 backend/runtime tests pass. New cases exercise 180 concurrent analytics events, history merge/deduplication, clear/restart semantics, independent-isolate limits, legacy counter carryover, window expiry, database failure, expired caches and bounded maintenance. Tests forbid KV writes and verify tracking/login continue to work when KV writes fail. Real Cloudflare workerd/D1 exercises the complete API handler, HSTS on an authenticated API response, login throttling, analytics privacy and cache writes. A fixture booking table remains untouched by cleanup.

27 Chrome and 27 Safari browser scenarios cover login feedback, publication, native bookings, contact, mobile layouts and Meta consent/confirmed-only tracking. No real appointments, customer enquiries, Meta test conversions or WhatsApp notifications are generated. Production build, Pages Functions compilation and local Pages static security.txt/HSTS checks pass. Existing home/portrait animation sources are unchanged.

## Dashboard items

WAF management still returns HTTP 403, so firewall rules are not asserted to have been changed or enabled. The existing narrowly scoped scanner-block and API burst-rule dashboard instructions remain applicable. Review any existing rule before replacing it. Blanket UAE blocks and empty-user-agent blocks would not be justified by the supplied evidence.

Cloudflare Free Bot Fight Mode operates across the domain and does not support WAF bypass exceptions; it can challenge API clients. It is not enabled as an automatic response to this screenshot. DMARC was absent in the live DNS lookup; its Microsoft 365 SPF/DKIM alignment and rollout need separate mail configuration. The AI crawler suggestion is optional, and broad crawler blocking would conflict with the owner's search-discovery goals. HSTS/security.txt help their respective security findings but do not lower KV writes. Dashboard insight refresh is controlled by Cloudflare.

## Rollback and evidence

An owner-only private backup of legacy analytics was taken outside Git; backup.json contains only its count and checksum. New tables are additive; the release does not alter booking, CRM, attribution, notification or Meta ledgers. Reverting the release restores old KV behaviour while the D1 activity records remain retained for recovery. No secrets, visitor identifiers or customer records are stored in this report. Commit a86df58 deployed successfully as f39b5d8e-3415-48cb-a499-b790244b6c83. Production login, authenticated analytics (2,500 current/historical records), booking configuration, public pages, HSTS and static security.txt all pass. Anonymous analytics and booking-sync requests return 401. The legacy KV analytics checksum is unchanged across the live checks, and all four additive activity tables are present. See deployment.json and live-verification.json. Today’s accumulated KV usage is not reset by a deployment; reduced usage should be assessed over the next complete UTC day. An older Pages project, talkthetaste.pages.dev, also binds the same KV namespace. Its last deployment is from September and its public URL timed out during this audit; its traffic contribution is not established and that separate project was not changed. Its binding is relevant if legacy writes continue after this release.

Sources: https://developers.cloudflare.com/kv/platform/limits/, https://developers.cloudflare.com/d1/platform/pricing/, https://developers.cloudflare.com/pages/functions/pricing/, https://developers.cloudflare.com/bots/get-started/bot-fight-mode/, https://developers.cloudflare.com/ssl/edge-certificates/additional-options/http-strict-transport-security/, https://www.rfc-editor.org/rfc/rfc9116.

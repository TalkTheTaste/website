# Journal scheduling and admin repair, 8 December 2026

## Root cause

The public API and Node preview called posts.filter(isPostLive), but isPostLive accepted an optional second argument named now. Array.filter supplies the element index as that argument, so due dates were compared with 0, 1, 2, etc. Scheduled articles never passed the public API filter. The admin used a separate correct clock check and therefore showed Live while the articles returned 404. This was an implementation bug; the previous tests exercised the helper boundary and future-post exclusion without exercising the real API after the deadline.

## Changes

- A shared publication module provides a unary Array.filter-safe predicate, public representation, status calculation, publication-date sorting and inclusive date-range filtering. Due scheduled posts appear publicly with published status; their saved schedule timestamps remain intact. Invalid schedules stay hidden and display Needs attention in the admin.
- The admin reads the server clock on sync. Due records say Published, future records say Publishes. View opens live URLs; Preview opens authenticated, noindex previews for hidden records. Status/date header actions, status selection, date-from/date-to, newest/oldest/recently updated sorting, Upcoming soonest, search, counters and Reset filters are available.
- Login immediately shows Signing in with an accessible spinner and busy state, prevents duplicate clicks/Enter submissions, then shows Loading admin. A failed content sync offers Retry loading without resubmitting the password; it no longer opens an apparently successful editor backed by incomplete data. Login and sync requests have bounded timeouts.
- Independent sync collection reads run in parallel instead of sequentially. Server-rendered journal, sitemap and legacy image routes read the same CMS binding directly in production, avoiding an extra public API/Function invocation. Temporary data failures return 503 with Retry-After rather than a misleading 404 or an outdated fallback.
- Existing article authors, author defaults and fallback/catalog records use TTT team. BlogPosting recognises TTT team as an Organization; the publisher remains Talk The Taste. A separate explicit, backed-up, idempotent script changes existing stored author fields while preserving content, slugs, IDs, media and schedules.

## Validation

151 Node/runtime tests pass, including real API calls before and after the 6/7/8 December deadlines, due-time boundaries, public status, preview exclusion, public article/listing/sitemap visibility, direct CMS reads, retryable outage behaviour and parallel sync. Eleven Chrome browser checks pass across admin publication/login, all seven editorial layouts, image URL editing, attribution, Journal and save recovery. Six Safari/WebKit checks pass.

A browser test creates a near-future article, checks 404, ends the admin session and confirms automatic public HTTP 200, listing and sitemap inclusion without another save. Future fixtures use relative dates so the old future-only test does not silently become incorrect as time passes. Mobile admin filtering has no document overflow and passes the scoped accessibility scan.

Production data was backed up outside Git before any changes. Deployment, author migration and live HTTP/browser verification are recorded after release in this directory. No appointment, lead, media object, infrastructure setting or firewall rule is changed. Unrelated local AJAX edits and homepage animations are preserved. Publication is request-time eligibility, so it works without a cron job or an open admin session. Future articles remain hidden until their original 10:00 Dubai schedules.

## Production recovery

The public API now contains 12 live articles, including the Instagram (6 December), website pricing (7 December) and clinic marketing (8 December) posts. All three return HTTP 200 and appear in both the Journal listing and dynamic sitemap. The three 9–11 December articles remain HTTP 404 publicly and absent from listing/sitemap until due. Canonicals, one H1 and TTT team Organisation author schema were checked.

All 20 stored author fields were updated to TTT team. Original content, image references, IDs, slugs and schedules were preserved. Author metadata updates have current modified dates. Details: author-update.json and live-verification.json.

A live authenticated check returned login HTTP 200 and complete admin sync HTTP 200 with a server clock and all 20 records. One connection sample took 435 ms for login and 820 ms for the full sync; this is not a guarantee for other networks. Loader, duplicate-click prevention and loading retry were tested with deliberately delayed/error responses in browser fixtures. The editor also says Published on schedule / Published at for past schedules, and avoids unnecessary periodic row redraws while the user is interacting.

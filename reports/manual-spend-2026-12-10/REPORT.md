# Manual expenditure and CSV reporting — 10 December 2026

Implemented and deployed as website commit `4dffb36`, without Marketing API credentials. The saved CRM endpoint/signing secret passed a signed read-only production probe (HTTP 200, available true, zero records requested/found); its three settings are installed server-side for the new deployment. No credentials or customer records are included in this report.

## Functionality

- Bookings, confirmed-only Schedule/CAPI, consented first/last-touch URL attribution and signed CRM delivery/readback remain independent of optional Marketing API reporting.
- Admin → Advertising analytics now accepts actual manual expenditure with platform, account, names/IDs, placement, reporting dates, currency and optional impressions/reach/clicks.
- CSV uploads support delimiter/decimal/date-format selection, automatic suggested column mapping plus manual overrides/defaults, validation and a new/updated/unchanged/duplicate/conflict/invalid preview. Budget and unit-cost columns cannot be used as actual spending. Raw CSV files are not retained.
- Long identifiers remain strings. Exact repeated reports are skipped. Exact date/scope corrections require approval. Overlapping intervals, parent/detail totals, equivalent placements and contradictory Meta identities are blocked. A transactional revision check prevents concurrent or stale imports creating duplicate expenditure. Removed records are soft-deleted and normalized committed previews retain an audit trail.
- Campaign/ad set/ad IDs match actual expenditure to existing consultation/CRM outcomes. Imported readable ad metadata can fill missing admin booking names without replacing captured attribution or changing conversions. Name-only expenditure identity is rejected; untagged bookings remain unknown.
- Reports distinguish manual, CSV and API expenditure. Actual zero differs from unavailable spend. Ratios use recorded outcomes/revenue, and remain unavailable for missing coverage or unallocatable totals. Currencies remain separate; no FX rate or daily spend is invented. Reach remains per record because summing it would double-count people.
- Existing API authorization/reporting is retained. Daily API rows are used when available; imported/manual scope coverage takes precedence and overlapping API amounts are suppressed. Ambiguous partial overlaps cannot silently add historical spend twice. Meta-reported conversions stay separate from website bookings.
- The local Work redesign is excluded from this release and remains pending review.

## Validation

- 188 backend tests passed, including actual Cloudflare D1 runtime atomic/concurrent import checks, currency/locale precision, ID matching, duplicate/overlap/stale-plan rejection and spend-to-booking/CRM calculation tests.
- Seven Chrome entry/import/Meta browser scenarios passed, plus seven consultation-view/attribution regression scenarios. Two Safari/WebKit import scenarios passed. Scoped accessibility checks pass. Responsive import views cover widths 320, 390, 768 and 1440.
- Production build and Pages Functions compilation pass. Browser fixtures use synthetic local data, intercepted providers and isolated databases. No production booking, lead, conversion or expenditure was fabricated.
- Existing booking D1 migration `0002_advertising_spend.sql` was applied remotely. It adds the ledger, revision and preview tables plus an index; it does not add another database or booking store.
- Production verification: authenticated health, reports and spending endpoints return HTTP 200; unauthenticated spending/report endpoints return HTTP 401. CRM is configured and signed readback is available/synced. Six actual booking events are acknowledged, with zero pending/sending/failed events. Microsoft Bookings is synced; CAPI remains configured for the correct dataset with no permanent test code. The production ledger has zero expenditure records, so spending correctly remains unavailable. See `production-verification.json`, `deployment.json` and `public-verification.json`. No Marketing API credentials are required or installed. Live actual CSV import remains the administrator's action using their real exported report.

## Usage and limits

See [manual expenditure guide](../../docs/manual-advertising-spend.md). CSV imports are bounded to 500 data rows / 2 MB per preview, reports to 10,000 active expenditure records. A partial date-range record is excluded rather than prorated; daily exports or matching date ranges are recommended. Account/campaign totals cannot be invented as ad-level spend. Revenue remains explicitly recorded AED; automatic invoice allocation is not introduced by this release. The existing CAPI token remains unchanged per the user's instruction. One completion WhatsApp update was accepted into CallMeBot’s queue (HTTP 200); handset delivery is not independently confirmed.

Primary source: [Meta Insights reporting fields and breakdowns](https://developers.facebook.com/docs/graph-api/reference/adaccount/insights/). CSV headings are explicitly mapped and validated rather than relying on a fixed export layout.

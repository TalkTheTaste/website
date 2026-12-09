# Meta Pixel / Conversions API audit — 9 December 2026

Target: https://talkthetaste.com. Existing dataset: **4512104002403990**. No new dataset, Pixel asset, partner connection or business integration was created.

Release `96442fa` is pushed to main and successfully deployed. Browser tracking is verified live. **CAPI is active: Meta accepted the authorised server-side test with HTTP 200 and `events_received: 1`.** The existing code was redeployed after installing the server-only credential; no duplicate integration was created. See [deployment.json](deployment.json).

## Findings before changes

Production commit `42beb76` contained an inactive conditional `fbq('trackCustom', …)` hook, without Pixel initialisation, SDK installation, a CAPI sender, a standard Schedule event or shared Meta event IDs. Live checks of Home, About and Book Consultation found `fbq` undefined, zero Meta scripts/requests and no Meta cookies. There was no marketing cookie consent control. These observations are consistent with the reported zero events; they do not establish the site's behaviour on every day of the preceding 28 days.

Cloudflare production had masked `META_DATASET_ID` and `META_ALLOWED_HOSTS` settings. Their original secret values could not be read through the management API. No CAPI token setting existed in production, local preview configuration or the saved CMS settings. A missing credential is not a validated or rejected token: **live CAPI authorisation cannot be verified until a token is supplied**.

Evidence: [browser-baseline.json](browser-baseline.json), [configuration-baseline.json](configuration-baseline.json). No access tokens, session cookies, real contact details or customer records are included in these files.

## Fixes deployed

1. Set the existing production dataset setting to `4512104002403990`, and its allowed hosts to `talkthetaste.com,www.talkthetaste.com`. Public browser code and server delivery use this same existing dataset. Dataset values are public identifiers; the CAPI token stays server-side.
2. Install the Pixel once after a separate explicit Meta marketing opt-in. Send one standard PageView per document/view, with a unique event ID. Automatic configuration is disabled so automatic button/metadata collection cannot replace the intentional conversion mapping. Admin pages, private API previews and development domains are excluded.
3. Add consent controls and withdrawal through “Meta cookie preferences.” Denial, DNT and Global Privacy Control prevent tracking. A form's permission to arrange/contact about a consultation is not treated as advertising consent. Booking works without marketing opt-in. The controls govern Meta; this release does not redefine the existing Google Ads/Analytics consent behaviour.
4. Emit standard Schedule only after a booking is confirmed. No Schedule on button clicks, availability requests, pending/uncertain attempts or rejected bookings. Recovery emits only after the provider confirms the existing appointment. Admin-created meetings are excluded.
5. Derive `schedule-<booking reference>` once and return it with a confirmed result. Pixel `eventID` and CAPI `event_id` use that identical value and the identical event name `Schedule`. Client duplicate suppression and atomic server delivery claims prevent repeat confirmation/status checks from creating new conversions. Provider retries reuse the ID and stop at 47 hours, leaving headroom inside Meta's documented 48-hour deduplication window. Stale conversions are not backfilled. Schedule uses the confirmation timestamp, not the future appointment time. Nominal value is 1 AED.
6. Add isolated, bounded server delivery with a private delivery ledger and authenticated retry/status/test endpoints. Meta failures do not change the appointment or CRM result and do not interrupt WhatsApp notification handling. CAPI is disabled while its token is missing. PageView is browser-only in normal production; only confirmed Schedule events use CAPI, avoiding an additional website Function request for every page view.
7. Normalise and hash email/phone server-side only with explicit marketing consent; use consented browser matching IDs where available. No names, notes, form answers, token values or raw customer details are logged or returned by diagnostics. Diagnostic status returns aggregate delivery counts and redacted provider status/error codes.
8. The provided test-event code is accepted only in an authenticated diagnostic POST body and is not stored. Real booking delivery ignores environment test codes. No permanent test mode is configured by this release.

## Verification

| Requirement | Verified result |
| --- | --- |
| Correct dataset | Existing setting updated. Authenticated production status confirms the setting is present and matches 4512104002403990. |
| Valid access token | Installed as a Cloudflare server-only secret. Meta accepted the authenticated test for this dataset with HTTP 200 and one event received. |
| Browser PageView | Live regular Chrome: zero Meta SDK/events before opt-in; SDK and PageView requests receive HTTP 200 after opt-in on Home and Book Consultation. Both requests use the correct dataset and include an event ID. Clicking the booking CTA creates no Schedule event. |
| Server CAPI with supplied test code | Initial diagnostic correctly returned HTTP 503 while the credential was missing. After installation and successful redeployment, the authorised diagnostic using the supplied code received Meta HTTP 200 and `events_received: 1`. No booking/customer data was used. Mocked OAuth error sanitisation also passes. |
| Confirmed-only Schedule | Backend and native browser tests pass for pending, rejected, failed, confirmed and recovered outcomes. |
| Deduplication | Exact matching names/IDs, repeated recovery and concurrent delivery checks pass. Actual Events Manager deduplication statistics have not been inspected. |
| Consent and safety | Separate opt-in, revocation, DNT/GPC, domain restrictions and unauthenticated diagnostic rejection pass. |
| Booking/CRM | Outage test returns confirmed HTTP 201 with one appointment write. Existing booking/contact/Ads regressions pass. |
| Test-code removal | Authenticated production status reports `testCodeConfigured: false`. No permanent test-code setting was present or added. Normal payloads contain no test code, even if a stale environment test setting is supplied. |

Build and Cloudflare Functions compilation passed. **157 Node tests**, **32 Chrome browser tests** (including five new Meta scenarios) and **five Safari Meta scenarios** passed. Fifty focused Meta/booking tests and five Meta browser tests passed after adding the retry-age safeguard. Browser fixtures use intercepted provider/submission endpoints; no fixture conversion was sent to Meta and no real appointment, enquiry or WhatsApp message was created. The live browser check produced ordinary consented PageView events only. Read-only booking health is recorded in [booking-live-health.json](booking-live-health.json).

New application logs whitelist event name, test flag, HTTP status, event receipt count and Meta error/trace codes. A correlated live Cloudflare Functions tail captured `meta_capi_skipped`, `eventName: PageView`, `test: true`, `reason: not_configured`. No headers or customer information were retained. Existing application code had no historical CAPI delivery logging; no claim of reviewing 28 days of retained provider logs is made.

An initial headless browser receipt probe was suppressed by Meta's own BotBlocking configuration, which explicitly contains a HeadlessChrome rule. Regular Chrome verified the actual HTTP 200 PageView receipts. The site's bot protection was not disabled or bypassed in production.

Live evidence: [production-status.json](production-status.json), [browser-live-verification.json](browser-live-verification.json), [capi-live-test.json](capi-live-test.json), [server-log-observations.json](server-log-observations.json). The earlier diagnostic HTTP 503 was an application configuration response. The latest redacted receipt supersedes it and confirms live CAPI acceptance. Final runtime status confirms `tokenConfigured: true` and `testCodeConfigured: false`.

## Required credential and remaining limits

The supplied credential was installed directly into Cloudflare as `META_ACCESS_TOKEN`; it was not written to source code, reports, browser assets or a local configuration file. The successful test receipt is recorded in `capi-live-test.json`. The test code was request-scoped only and was never added to production configuration. One completion update was accepted into the existing CallMeBot queue; handset delivery is not independently confirmed.

Because the credential was pasted into chat, rotate it in Meta and save its replacement securely in local `.env.local` for installation. Do not paste the replacement into chat. The current credential passed the dataset-specific connectivity test; future expiry/revocation remains possible.

Meta Events Manager's account-side integration display, historic event totals, event-match quality and processed deduplication statistics have not been accessed. Local matching-ID tests verify the implementation contract; they do not substitute for those provider-side observations. No real booking was fabricated to force a live Schedule event.

The Work/admin/GSAP redesign remains unpublished at http://localhost:4511/work, on its separate branch. This release changes tracking only and preserves the landing-page copy and portrait animation.

Primary references: [Meta CAPI requests/testing](https://developers.facebook.com/documentation/ads-commerce/conversions-api/using-the-api), [deduplication](https://developers.facebook.com/documentation/ads-commerce/conversions-api/deduplicate-pixel-and-server-events), [Pixel standard events](https://developers.facebook.com/documentation/meta-pixel/reference), [manual-only Pixel configuration](https://developers.facebook.com/documentation/meta-pixel/advanced), [Graph API versions](https://developers.facebook.com/docs/graph-api/changelog/versions/).

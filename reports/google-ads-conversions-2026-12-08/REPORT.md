# Google Ads successful-lead conversions

Destination: `AW-18591564639/hHq6CLTA9r0dEN-Gk6FF`, transcribed from the supplied event snippet. Value: **1 AED**, as explicitly requested instead of the snippet's SAR currency.

Conversions run after the server accepts a contact enquiry or growth-audit request, or after the consultation API confirms an appointment. They do not run on page load, CTA clicks, validation failures, failed submissions, busy slots or uncertain bookings. The existing Analytics/custom events remain in place.

Each conversion includes an opaque lead/booking transaction ID. A bounded local list and an in-memory set suppress repeat confirmations; Google receives the same transaction ID for additional deduplication. Only destination, value, currency and transaction ID are sent in the new Ads event. Customer names, phone numbers and email addresses are not added to that event. This change does not implement enhanced-conversion customer-data collection.

Validation completed before release:

- Production asset build passed.
- 151 Node tests passed.
- 23 Chrome browser tests passed, including booking/contact regressions and five conversion scenarios.
- All five new conversion scenarios passed in Safari/WebKit.
- Exact destination/value/currency, no conversion before server acceptance, recovery deduplication across reloads, invalid IDs and Do Not Track were checked.
- Google transport and lead/booking submission endpoints were intercepted in browser tests. No fixture conversions were sent to Google and no real leads, appointments or WhatsApp messages were created.

This is a tracking-only release. Homepage HTML, styles, portrait assets and animations remain unchanged from the deployed baseline. Pending homepage improvements remain local. Deployment/live verification will be recorded after release; Google Ads account-side reporting has not been inspected.

References: [Google event snippets](https://support.google.com/google-ads/answer/7548399?hl=en), [transaction-ID deduplication](https://support.google.com/google-ads/answer/6386790).

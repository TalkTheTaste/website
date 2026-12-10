# Consultation integrations setup

## CRM connection (one time)

The CRM booking release includes the signed receiver, setup API and minimal status readback. There is no visible setup button in the existing portal UI. These steps use the existing API under your signed-in organization and permissions.

1. Sign into https://portal.talkthetaste.com and select the TalkTheTaste organization.
2. Open the browser's Developer Tools → Console.
3. Run the following once. It checks for an existing connection first and creates one only if none exists. It downloads a local credentials file without printing its contents to the console.

```js
(async () => {
  const read = await fetch('/api/crm/bookings/connection', { credentials: 'same-origin' });
  if (!read.ok) throw new Error('Sign in with CRM lead-import permission. HTTP ' + read.status);
  let { connection } = await read.json();
  if (!connection) {
    const setup = await fetch('/api/crm/bookings/setup', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (!setup.ok) throw new Error('Setup failed. HTTP ' + setup.status);
    ({ connection } = await setup.json());
  }
  if (connection.status !== 'ACTIVE') throw new Error('The existing connection is paused; resume it deliberately before configuring the website.');
  const text = 'CRM_BOOKING_WEBHOOK_URL=' + connection.url + '\nCRM_BOOKING_WEBHOOK_SECRET=' + connection.secret + '\nCRM_WITHDRAWAL_EVENTS=on\n';
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const link = document.createElement('a'); link.href = url; link.download = 'ttt-crm-credentials.txt'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
})();
```

4. Copy the downloaded lines into `/Users/umairdada/Documents/GitHub/website/.env.local`. Do not paste them into chat or commit them. Delete the downloaded credentials file after saving them.
5. Reply **saved**. The server secret installation and deployment can then be completed. No real bookings should be invented to test the connection.

The receiver deduplicates by booking ID/event ID and matches existing leads by normalized email/phone. The website records only acknowledged delivery and returned CRM references. Its current contract supports confirmation, rescheduling, cancellation and named consent withdrawal. The portal release adds signed, minimal readback of the linked booking's actual CRM stage and attendance. The connection requires CRM lead-import and lead-read permission. Use the CRM lead link to change its pipeline through the existing role-controlled interface. Readback does not expose customer contacts, contracts or invoices. Website financial entries remain explicitly recorded booking values; no hidden second CRM is created.

## Optional Meta reporting (separate from CAPI)

Marketing API credentials are optional. You can deploy and use booking tracking, CAPI, CRM and [manual expenditure/CSV reporting](manual-advertising-spend.md) without them.

1. Open Meta Business Settings → Users → System users; select a system user with your existing app assigned.
2. Assign the ad account with View performance access.
3. Generate a token for that app with `ads_read`. If unavailable, enable Marketing API access for the app. Do not create another Pixel/dataset.
4. Copy the ad account ID from Ads Manager.
5. Save `META_MARKETING_ACCESS_TOKEN` and `META_AD_ACCOUNT_ID` in the website `.env.local`, then reply **saved**. The reporting token is never substituted with the CAPI token.

Reports show unavailable spend on missing permission, provider error, incomplete results or currency mismatch. Website conversions and Meta-attributed conversions are separate.

## Campaign parameters

Use the ad platform's URL-parameter tool once per campaign template. The site accepts standard `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, plus `campaign_id`, `campaign_name`, `adset_id`, `adset_name`, `ad_id`, `ad_name`, `platform` and `placement`. The site does not need code changes for new campaigns.

For Meta, add parameters in the existing advertisement's tracking section using its supported dynamic-parameter picker. Use `utm_medium=paid_social`, the actual publisher source, and the campaign/ad-set/ad name and ID fields. Parameter names are namespaced explicitly; a numerical `utm_content` is not presented as an advertisement name. Unresolved template macros are discarded. Without supplied names or authorized account metadata, names remain unavailable.

Only consented attribution is persisted. First touch is preserved; a direct return does not replace the last non-direct touch. Full URL query strings are not stored; landing-page paths and referrer hosts are retained. Matching identifiers are private and never included in reports or CSV exports.

## Current CAPI token

At the user's explicit direction on 9 December 2026, the current server token remains in use. It was exposed in chat earlier and has not been rotated. When rotating, generate the replacement in Meta, save `META_ACCESS_TOKEN` locally, and notify the operator without sharing its value in chat.

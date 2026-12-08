# Google Ads base tag — 8 December 2026

Added `AW-18591564639` alongside the existing Analytics destination `G-7B481RG9KT`. The shared loader still downloads Google’s library once. Existing inline tag configurations in English/Arabic pages and reusable page templates also configure the Ads destination once, so the production build preserves the installation.

The shared loader in the primary workspace was updated too, including its generated local-preview asset. No homepage copy, styles, image assets or animation code changed for this task. No conversion label was supplied, so no Google Ads conversion event was invented or fired on ordinary clicks.

Validation:

- Asset build passed.
- All 35 generated pages/templates containing an inline Analytics config also contain exactly one Ads config.
- Eleven browser checks across the isolated preview and primary workspace preview passed: HTTP 200, one Analytics config, one Ads config and one Google library request per page. The Google transport was stubbed during verification; this checks installation, not receipt/reporting inside the Ads account. Details: [verification.json](verification.json).

The tag changes have been isolated onto `google-ads-live-20261208`, based on production commit `3291a92`, for a tracking-only release. The pending homepage redesign, eight-year stat update and booking CTA changes are excluded: `index.html`, `css/home.css` and `js/consultation.js` match the production baseline. The isolated release asset build passed. Deployment and live verification results will be recorded separately after publishing.

Implementation reference: [Google’s instructions for adding Ads to an existing Google tag](https://support.google.com/google-ads/answer/2476688?hl=en).

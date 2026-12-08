# Google Ads base tag — 8 December 2026

Added `AW-18591564639` alongside the existing Analytics destination `G-7B481RG9KT`. The shared loader still downloads Google’s library once. Existing inline tag configurations in English/Arabic pages and reusable page templates also configure the Ads destination once, so the production build preserves the installation.

The shared loader in the primary workspace was updated too, including its generated local-preview asset. No homepage copy, styles, image assets or animation code changed for this task. No conversion label was supplied, so no Google Ads conversion event was invented or fired on ordinary clicks.

Validation:

- Asset build passed.
- All 35 generated pages/templates containing an inline Analytics config also contain exactly one Ads config.
- Eleven browser checks across the isolated preview and primary workspace preview passed: HTTP 200, one Analytics config, one Ads config and one Google library request per page. The Google transport was stubbed during verification; this checks installation, not receipt/reporting inside the Ads account. Details: [verification.json](verification.json).

The changes remain local with the pending homepage review. Nothing was pushed or deployed. Preview: http://localhost:4510/.

Implementation reference: [Google’s instructions for adding Ads to an existing Google tag](https://support.google.com/google-ads/answer/2476688?hl=en).

# Journal articles through 31 December 2026

Published and scheduled on 14 December 2026 after QA and a successful production deployment. One new article is live; thirteen use the existing automatic server-side schedule at 10:00 AM Dubai time (Asia/Dubai, UTC+4). No articles are backdated.

## Publication plan

| Dubai date | Article | Status |
| --- | --- | --- |
| 2026-12-14 | [Google Business Profile in Dubai: A Checklist for Service Businesses](https://talkthetaste.com/blog/google-business-profile-dubai-service-business/) | Live |
| 2026-12-15 | [LinkedIn for Dubai B2B Companies: Build a Page Buyers Can Use](https://talkthetaste.com/blog/linkedin-company-page-leads-dubai/) | Scheduled, 10:00 AM |
| 2026-12-16 | [Arabic and English Website SEO in Dubai: Plan Both Versions Properly](https://talkthetaste.com/blog/arabic-english-website-seo-dubai/) | Scheduled, 10:00 AM |
| 2026-12-17 | [Google Search Ads or Meta Ads? Choose Around How Your Customers Buy](https://talkthetaste.com/blog/google-search-ads-vs-meta-ads-dubai/) | Scheduled, 10:00 AM |
| 2026-12-18 | [Planning a Business Photoshoot in Dubai: Start with the Shot List](https://talkthetaste.com/blog/business-photoshoot-shot-list-dubai/) | Scheduled, 10:00 AM |
| 2026-12-19 | [WhatsApp Enquiries Going Quiet? Fix the Handover Inside Your Business](https://talkthetaste.com/blog/whatsapp-business-enquiry-workflow-dubai/) | Scheduled, 10:00 AM |
| 2026-12-20 | [Shopify Product Pages in the UAE: Answer the Questions Before Checkout](https://talkthetaste.com/blog/shopify-product-pages-uae-buying-questions/) | Scheduled, 10:00 AM |
| 2026-12-21 | [UTM Tracking for Dubai Businesses: Know Which Campaign Started the Enquiry](https://talkthetaste.com/blog/utm-tracking-guide-dubai-businesses/) | Scheduled, 10:00 AM |
| 2026-12-22 | [Menu Photography for Dubai Restaurants: Plan for Delivery and Your Website](https://talkthetaste.com/blog/restaurant-menu-photography-delivery-dubai/) | Scheduled, 10:00 AM |
| 2026-12-24 | [Redesigning Your Website? Protect the Pages Customers Already Find](https://talkthetaste.com/blog/website-redesign-seo-redirect-checklist-dubai/) | Scheduled, 10:00 AM |
| 2026-12-26 | [A Social Media Approval Process That Does Not Hold Up Every Post](https://talkthetaste.com/blog/social-media-content-approval-workflow/) | Scheduled, 10:00 AM |
| 2026-12-28 | [A Campaign Landing Page or Your Homepage: Where Should the Advert Go?](https://talkthetaste.com/blog/campaign-landing-page-vs-homepage-dubai/) | Scheduled, 10:00 AM |
| 2026-12-30 | [Cost per Lead Is Not Customer Acquisition Cost: Read Your Report Properly](https://talkthetaste.com/blog/cost-per-lead-vs-customer-marketing-report/) | Scheduled, 10:00 AM |
| 2026-12-31 | [New Year, New Marketing Agency? Plan the Handover Before January](https://talkthetaste.com/blog/new-year-new-marketing-agency-handover-dubai/) | Scheduled, 10:00 AM |

## Editorial and search checks

The live Journal and private CMS were audited before authoring: 15 live articles and five archived duplicate records, with no existing unpublished future topics. Exact title/slug collisions are zero. `audit.json` records the closest existing topic and the distinct search intent of every new article. The New Year article focuses on the operational handover to a new agency and its first month, rather than repeating the existing agency-selection or annual strategy guides.

Articles contain 853–931 words each, with a TTT team byline, individual excerpts, SEO/social titles, meta descriptions of 140–160 characters, primary/secondary targets, tagged editable layout blocks and three contextual Book a Free Consultation links. All new article copy excludes em dashes and the requested stock phrases. Examples are identified as examples; no client outcomes, prices, search volumes or ranking guarantees are invented. British English and the existing seven editorial variants are retained.

New consultation URLs carry article and placement context without internal campaign UTMs, so they do not overwrite a prior paid/organic source. The existing click event and confirmed-booking flow are reused. The isolated native-booking test confirms article context and the original campaign/ad IDs survive the journey. Existing article content and its links are preserved.

Only links to existing live articles are inserted; no link points to another not-yet-published article. All 29 distinct referenced service/article/image destinations return HTTP 200 before release. BlogPosting, breadcrumbs, one H1, canonical URLs, alt text and three consultation CTAs are checked. Dynamic article/listing/sitemap publication filtering remains unchanged and uses no-store responses. Future articles remain HTTP 404 and absent from the public posts API and sitemap until due.

The existing licensed, locally hosted photographs and owned website screenshot are reused with their original credits and source links. No generated images, new image subscription or externally hosted runtime image dependency is introduced. `images.json` records provenance and reuse; the Unsplash licence was checked at https://unsplash.com/license.

## Validation

192 backend tests pass, including four new content/metadata/publication-boundary/source-privacy tests. Four Chrome and four Safari/WebKit scenarios pass, including Journal navigation, no-JavaScript reading and a synthetic native booking with article attribution. Every new article is checked at 1440, 768, 390 and 320 pixels in both engines: 112 article viewport checks, zero document overflow, all images loaded, one H1 and three CTAs. Scoped axe checks cover every new article at mobile width in both engines with zero violations. Production build and Pages Functions compilation pass. Screenshots show four representative articles at desktop and mobile sizes; no customer data is used.

## Release safety

No schema migration, new database, paid service, scheduler worker or unrelated UI change is needed. The explicit release script backs up production posts outside Git with owner-only permissions, checks the successful deployed commit and concurrent content changes, and adds only missing release records. It aborts collisions with other articles and preserves all existing records byte-for-byte. Readback verifies one record per new slug. Reruns skip already-imported release records and preserve later CMS edits. The CMS remains editable for publishing, rescheduling and unpublishing. Authoring sources are not copied into public assets.

Full per-article targets, word counts, metadata, image paths, related links and CTA positions are in `articles.json`. Source references appear beside the relevant technical claims within the articles.

## Limits

Search readiness and publishing eligibility can be verified; future calendar execution, indexing, rankings, clicks and booked consultations cannot be claimed in advance. Google/Bing visibility depends on more than posting frequency. No Google Indexing API or unapproved indexing service is used. External Search Console/Bing Webmaster account statistics were not available for a performance comparison. Future dates are tested at their exact server-side boundary, not represented as already observed.

Production commit `506fd09` deployed successfully. The private CMS now has 34 records: the existing 20 are unchanged, and 14 were added once. The public API has 16 live articles, retaining all previous 15. Live verification confirms today’s article returns HTTP 200 with its canonical, TTT team byline and BlogPosting markup; the 13 future articles return HTTP 404 and are absent from the public API and sitemap. Authoring source paths also return HTTP 404. See `deployment.json`, `publication.json` and `live-verification.json` for release receipts. All 14 production articles also pass authenticated preview checks with HTTP 200 and noindex protection, including scheduled articles. See `production-preview.json`.

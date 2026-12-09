# Website portfolio, admin and motion — 9 December 2026

Implemented locally on `work-websites-20261209`, based on production `42beb76`. Nothing from this branch has been pushed. Preview: http://localhost:4511/work; admin: http://localhost:4511/admin.html.

- Removed the three fictional project seeds from stored defaults and browser seeding. A migration recognises only those sample IDs/titles and preserves other records. Empty website collections remain empty.
- Imported the user's 66 unique URLs; the repeated ENV Studio URL appears once. Six main websites and 27 reachable contribution sites are published in the local preview, with 33 genuine homepage screenshots. The other 33 records remain private drafts. Development-preview domains are drafts. Code Nexus Garage did not resolve; World of Dore returned a certificate-date error. Other check results are in the JSON evidence and [WEBSITES.csv](WEBSITES.csv).
- Replaced the admin Projects section with a website editor: URL, screenshot upload, role, description, publication status and featured ordering. Contributions are explicitly credited as a limited contribution/subcontracted scope, never sole authorship. Drafts are excluded from public APIs and rendered HTML.
- Work now has stack/list views, remembered view choice, category filters, direct external website links and local screenshots. Existing OneDrive galleries, stable public image URLs, client-selected banners and image sitemap remain in place.
- Added self-hosted GSAP 3.15.1 and ScrollTrigger for heading/card reveals and image parallax. Reduced-motion preferences revert animations; failures leave content visible. Native scrolling remains. Fixed navigation, forms, dialogs and the homepage portrait are excluded from transformations.
- Added a responsive “Designed & developed in-house by TalkTheTaste” footer credit, with Arabic wording on Arabic pages. No AI images or fabricated performance claims were added.

Validation: production build and Cloudflare Functions compilation passed; 155 Node tests passed; 4 Work/admin/motion browser tests passed in Chrome and Safari; 27 homepage, booking, contact and Ads conversion regressions passed in Chrome. Ten focused website/publication tests passed after final renderer changes. Screens from 320 to 2560px were checked for overflow, menu visibility, filtering, layouts, uploads, draft privacy and reduced motion. Scoped axe scan of Work reports no violations. No real enquiries, bookings or WhatsApp notifications were created in browser tests. Gallery image requests were intercepted in fixtures; original banner selection and crawlable URLs were verified by publication tests.

The preview uses its own runtime data directory. Production CRM, OneDrive and unrelated unpublished workspace changes remain untouched. Availability checks reflect the audit time, not a guarantee that third-party sites stay available. The user can update a URL/screenshot or publish a draft in the admin. This task does not claim Google indexing or conversion uplift.

References: [GSAP matchMedia](https://gsap.com/docs/v3/GSAP/gsap.matchMedia%28%29/), [ScrollTrigger](https://gsap.com/docs/v3/Plugins/ScrollTrigger/).

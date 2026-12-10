# Work: photography first, text-only website list

10 December 2026. Published successfully to https://talkthetaste.com/work, code commit `e2381bb`. Cloudflare deployment and live-browser receipts are included.

Photography and film are the primary portfolio again. The former “The work. In good company.” introduction, configured client banners, project URLs and staggered client grid are restored. All work/Photography/Film act only on client projects.

The right-hand website area is now an independent text-only list: numbered client names, domains, direct links, contribution credits, filters and a count. No website screenshots, thumbnails, placeholders or stack controls are rendered or requested. An old saved stack preference cannot override the new layout. On desktop the list stays beside the client gallery and is keyboard-scrollable; on narrow layouts it follows the gallery and is directly reachable from the introduction. Short landscape viewports use a non-sticky panel to keep the full section reachable.

Motion includes staggered headline/copy entrances, scroll-triggered photo reveals and number details, image parallax, caption reveals, website introduction/list reveals, filter transitions, link underline/arrow motion and a lightbox fade. Fixed navigation and the sidebar container are not transformed. Reduced-motion preferences revert GSAP triggers and disable decorative transitions. Content and links remain available without animation libraries.

Validation:

- 188 backend tests passed, including website publication, image/banner selection, stable public image URLs and safe website links.
- Six Chrome and six Safari/WebKit browser scenarios passed. These cover client-vs-website filtering, text-only rendering and zero website-thumbnail requests, stale stack preference, website editor publication, sticky/scrollable list keyboard access, mobile jump/menu, gallery/lightbox navigation, reduced motion, homepage portrait behavior, footer/navigation and scoped axe accessibility checks.
- Viewports include 320×760, 390×844, 768×1024, 1024×600, 1440×1000 and 2560×1440. This is browser/device emulation, not a claim to have tested every physical device.
- Production build and Cloudflare Pages Functions compilation passed. Real public portfolio imagery was reviewed locally at desktop and touch-phone sizes. Screenshots are in `screenshots/`.
- Existing CRM, actual-expenditure/CSV reporting, Meta tracking and booking code remain from the latest production branch. The unpublished AJAX implementation is excluded.

A production-only motion-restoration error was reproduced with delayed-image loading and repeated preference changes after scrolling past the gallery. Deferred timeline-trigger initialization was replaced with independent tweens, and image-load refreshes are coalesced and safely scheduled. The new regression failed before the correction and passes afterward in Chrome and Safari. See [GSAP refresh guidance](https://gsap.com/docs/v3/Plugins/ScrollTrigger/static.refresh%28%29/).

Live desktop and touch-phone checks pass: HTTP 200, 11 real client projects, text-only website links, six own-build links under their filter, no website images/thumbnail requests, no stack controls, no page errors and no horizontal overflow. The phone menu opens/closes and the website jump clears the fixed navigation. Reduced motion removes all scroll triggers; re-enabling motion restores them without errors.

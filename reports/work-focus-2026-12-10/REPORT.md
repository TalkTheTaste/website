> This initial review design is superseded by the [published text-only website list](../work-published-2026-12-10/REPORT.md). The stack shown in these review screenshots is not part of the final release.

# Work page: photography and film first

Local review build, 10 December 2026. Preview: http://localhost:4512/work

Photography and film are restored as the primary portfolio, using the previous “The work. In good company.” introduction, client banners and staggered image grid. “All work”, Photography and Film act only on client projects. Website records no longer appear ahead of those projects or inflate their count.

Websites live in a smaller right-hand panel on desktop. The default is a compact card stack with previous/next controls, a position indicator and direct website links. An independent List view provides quick browsing; its preference is remembered. Website filters separate all sites, our builds and credited contributions. On narrow screens the panel sits after the client gallery, reachable directly from the introduction. The jump handles focus and avoids image-loading interruptions during long smooth scrolling.

Existing client detail URLs, public image URLs, selected banners, crawlable website links, structured data, website administration and contribution credits are retained. GSAP motion remains on client imagery; the website deck uses its own small transition and respects reduced motion. The homepage portrait animation is unchanged.

Validation: production build; 10 website/publication tests; four Chrome browser scenarios; one Safari/WebKit scenario. Browser scenarios cover widths 320, 390, 768, 1024, 1440 and 2560, independent filtering/views, remembered website preference, next/previous navigation, mobile menu, website editor publication, reduced motion and the existing homepage portrait. Scoped axe accessibility checks pass. A separate touch-device preview verifies the mobile website jump using real published client imagery. Screenshots use public portfolio data.

Changes are isolated in `/tmp/ttt-work-focus-20261210`, branch `work-focus-20261210`. This redesign has not been pushed or deployed to production.

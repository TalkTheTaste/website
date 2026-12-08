# Homepage consultation improvements — 8 December 2026

Status: release prepared after the user's instruction to push the new landing page. The release is based on `0c93703`, preserving the deployed Google Ads tag and 1 AED conversion tracking. Deployment and live verification will be recorded separately.

## Changes

- The hero now prioritises “Book a free consultation”, using the existing wording from the FAQ. The original growth-audit link remains as a secondary action and still opens the audit form.
- The existing “30 minutes · Online · No fee” note also appears beside the hero actions.
- Homepage “Let's Talk” links and the closing “Start a project” link open the native consultation calendar directly. Their labels are unchanged.
- A small mobile booking shortcut appears after the hero. It hides when the menu is open, a booking CTA is visible, an editable field has focus, or the footer is visible. Its position leaves room for WhatsApp.
- Booking links preserve inbound campaign parameters. Completed booking context identifies the homepage placement; CTA clicks remain distinct from confirmed bookings.

## Preservation

Automated comparison against production commit `3291a92` confirms that every original body text node remains, except the subsequently requested update from 6+ to 8+ years in Dubai (both homepage occurrences). The animated counter target is also 8. Every repeated CTA/note uses wording already present on the page. The headline markup, portrait picture elements and image paths, inline styles, and full hero mask/reveal script are identical. All original home.css rules are preserved; additions only style booking actions and the new shortcut.

The portrait still reacts to pointer entry/movement/exit. The image composition and animation were not redesigned. No popup, new animation library, additional image, or third-party request was introduced.

## Validation

- Production asset build: passed.
- Node regression suite: 151 passed.
- Homepage browser checks: 4 passed in Chrome and 4 passed in Safari/WebKit.
- Combined release checks after integration with Ads tracking: 9 tests in Chrome and 9 in Safari/WebKit, covering the homepage plus success-only conversions.
- Booking/contact browser regression: 18 passed in Chrome.
- Viewports: 320, 390, 768, 1024, 1440 and 2560 pixels; no horizontal document overflow. Menu interactions, shortcut visibility, WhatsApp separation, portrait loading and reveal, original audit routing, FAQ links, and booking attribution were checked.
- Accessibility checks on the changed hero actions and mobile shortcut: no axe violations after entrance animations settle. These are scoped checks, not a claim that the entire existing homepage is accessibility-compliant; existing low-contrast microcopy outside the changed controls was not altered.
- Booking tests use intercepted fixture responses. No real appointments, enquiries or WhatsApp messages were created.
- Local preview HTTP 200; both portrait images loaded successfully.

## Review

- [Mobile hero](screenshots/hero-390.png)
- [Laptop hero](screenshots/hero-1024.png)
- [Desktop hero](screenshots/hero-1440.png)
- [Mobile booking shortcut](screenshots/mobile-booking-shortcut.png)

The preview runs from `/tmp/ttt-editorial-20261205`, isolated from unrelated unpublished changes in the main workspace. Actual conversion improvement requires measuring real visitor behaviour after deployment; no uplift is claimed from these tests.

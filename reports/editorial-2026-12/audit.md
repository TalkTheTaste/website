# Journal audit, 5 December 2026

Production baseline: 92127f6. Work isolated from unrelated AJAX changes in the primary checkout.

The private posts store was backed up before changes (outside Git, owner-only permissions). It contains 14 records, including six published copies of the social media pricing article. The original unsuffixed URL will be updated in place; the five numbered duplicates will be retained as archived records with permanent redirects. No article records or media will be deleted.

Existing distinct intents: choosing an agency, restaurant marketing, social media scope, business website features, content calendars, older general strategy/conversion/creative brief notes. New series separates price, Instagram conversion, website price, clinic trust, pre-launch café identity, paid-campaign diagnosis and 2027 planning. Related existing articles will link to the pricing guide once it is live; future articles will not be linked before publication.

Verified pricing on the live pricing page: Social Essentials AED 1,999/month (8 posts including up to two carousels, two edited reels, eight stories, one platform, client-supplied assets, three-month minimum); Signature AED 4,000/month (10 posts, four reels, 15 stories, one UAE shoot); Growth AED 7,000; Elite AED 10,000. Website basic five-page package starts AED 2,000; ecommerce starts AED 5,000. Production, advertising spend and ongoing charges require explicit scope. No invented market averages.

Existing CMS: KV-backed posts API, authenticated server-confirmed saves, R2-backed uploads, 2 GB storage allocation. Structured content is HTML. The image layout builder exists but its classes are stripped by the public sanitiser. Thumbnail upload only; image URL and SEO controls missing. Public social images currently use the generic brand card. Scheduled visibility is checked server-side against scheduledAt, but journal CDN caching can delay visible publication. Static sitemap needs dynamic published-post inclusion.

Brand: existing journal typography, black, white and yellow; restrained motion. Preserve navigation, homepage animations, booking flow, WhatsApp and conversion integrations. Use reusable allowlisted editorial classes, additive post metadata and URL controls. No SQL migration required.

Image sourcing: individual free Unsplash photo pages and standard commercial-use licence; exclude Unsplash+ assets. Stock labelled as illustrative, never client work or patient results. Optimised local derivatives avoid unreliable third-party delivery; URL mode is available separately without server fetching.

# CMS storage

Posts and projects are saved to the server before the admin reports success. Browser localStorage is an optional cache; quota errors fall back to the current page's memory. A failed server save leaves the editor open with its text and images, and a stable record ID lets the user retry without adding another article. The admin does not run the public content refresh, which could overwrite its draft-inclusive dataset.

Uploaded CMS images live in the private Cloudflare R2 bucket `ttt-cms-media`, exposed through public content-addressed `/media/<sha256>.<extension>` routes. Authenticated upload endpoints validate file signatures and accept PNG, JPEG, WebP, GIF and AVIF, up to 20 MiB per image. SVG and mismatched file types are rejected. Existing embedded images are moved to these permanent URLs during save/import without dropping text, article metadata or image bytes. Known legacy artwork exclusions are retained when thumbnails move.

The application enforces a shared **2,000,000,000-byte (2 GB)** media allowance in the `cms_media` D1 index. An atomic reservation includes both completed and in-flight uploads, preventing simultaneous uploads from overbooking the allowance. Identical image bytes use the same key and count once. Uncertain object writes retain their reservation; retries check the object before reclaiming or uploading again. Text metadata remains in the existing CMS store; images no longer inflate that store or the browser cache with base64 data.

The 2 GB allowance is server media capacity. Browser quotas are controlled by the browser and are not relabelled or increased. Settings shows server usage. Clear Browser Cache removes only this browser's cached CMS keys; it never deletes saved images or server content. The old image-deletion and demo-reset storage-recovery paths are removed. Images are retained even when a post is removed, so historical URLs and article revisions do not break. This release does not automatically delete unreferenced media.

Bindings: retain `TTT_DATA` and `BOOKING_DB`, and add `CMS_MEDIA` to the R2 bucket above. The `cms_media` table/index is created lazily. No existing CMS rows or images are deleted during deployment. The Node preview uses the same quota SQL and stores media under the private data directory; tests use isolated temporary data.

Verification includes atomic quota boundaries without allocating 2 GB, concurrent uploads, content type rejection, deduplication, legacy image conversion, ambiguous upload recovery, real D1/R2 bindings in workerd, and Chrome/WebKit editor saves with forced localStorage quota failures. Browser tests also verify that server failures preserve the editor and that clearing browser cache leaves saved images accessible.

When applying this update to an already open old editor, copy any unsaved text before reloading. Browser code already loaded in a tab cannot be replaced remotely. Existing browser content is no longer erased on a data-version change.

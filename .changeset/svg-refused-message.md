---
'@easy-cms/core': patch
---

The error for an SVG upload says why `image/*` doesn't cover it: SVG can carry scripts, so it is accepted only when `upload.mimeTypes` lists `image/svg+xml`.

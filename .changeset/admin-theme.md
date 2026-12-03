---
'@easy-cms/core': minor
'@easy-cms/admin': minor
'@easy-cms/nuxt': minor
'@easy-cms/next': minor
---

Admin theme (#389):
- **Font:** `admin.brand.font: { family, stylesheet?, origins? }`. It comes before the admin's own fonts, so Thai is still drawn. The admin's CSP opens `style-src` and `font-src` only for the stylesheet's origin and `origins`; `https://fonts.gstatic.com` is added for a Google Fonts stylesheet.
- **Favicon:** `admin.brand.favicon`, a path or an `https://` URL. Without one, the admin's icon is drawn in `brand.color` from the first paint.
- **`admin.css`:** stylesheets loaded after the admin's own, on the login page too. Like `admin.modules`, they are files or package exports, served at `<api>/admin/ui/css/<n>.css` with an ETag, and given as code in Studio. Plugins' come first and the config's own last. Nuxt and Next.js builds trace them.
- **The contract:** the admin's CSS variables (`--brand`, `--surface`, `--radius`, `--font`, `--font-base`…) and new `data-ecms` hooks (`app`, `topbar`, `sidebar`, `nav`, `main` with `data-ecms-view`, `page-header`, `edit-sidebar`, `auth`) change only with a changelog note. The brand's color and font are now set in a stylesheet before `admin.css` (not inline), so `admin.css` can change them.

See the new Admin theme guide.

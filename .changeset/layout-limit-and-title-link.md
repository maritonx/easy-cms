---
"@easy-cms/admin": patch
---

A list layout with a `limit` over 100 shows its documents again. The admin asked the REST list for the whole layout page at once, and REST lists at most 100 at a time, so `limit: 200` was refused and the layout stayed empty. A page over 100 now loads in parts of up to 100. In a form of your own (`admin.edit.component`), the error summary's link to the title field (`useAsTitle`) now focuses its `field-<path>` input, as it does for the other fields. Before, it looked for the edit page's own title input, which your form doesn't draw. In the document drawer, the summary's links now go to the field too. Before, they did nothing.

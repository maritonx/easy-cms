---
'@easy-cms/core': minor
'@easy-cms/admin': patch
---

Validation errors name the built-in check that failed: each error from the REST API (and `ValidationError.errors`) has `rule` (`required`, `email`, `number`, `date`, `option`, `minLength`, `maxLength`, `min`, `max`, `minItems`, `maxItems`) and, for limits, `params` (`min` or `max`). The admin says these in its own language, so a Thai editor reads "ต้องเป็นอีเมลที่ถูกต้อง" instead of the server's English; a field's own `validate` message shows as written.

The admin: messages show at the top centre, so an error no longer covers Save; the list actions' More menu takes the focus, moves with the arrow keys, closes with Escape back on More, stays on the screen and has finger-sized items on a phone; saving a view is an outlined button beside New; the row height and columns buttons wrap together; and on a phone the filters are one row that scrolls sideways under the search, so the rows show sooner.

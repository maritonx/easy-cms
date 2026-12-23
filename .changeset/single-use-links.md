---
"@easy-cms/core": patch
---

The links that confirm an email or set a password work once, also when two requests use one at the same time. Before, both were signed in, and of two new passwords both were answered as saved while only one was. If your site confirms emails on its own page (`auth.members.pages.verifyEmail`), send the token when the visitor presses a button, not when the page opens: mail scanners open links too.

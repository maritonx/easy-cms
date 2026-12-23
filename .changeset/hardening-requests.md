---
"@easy-cms/core": minor
"@easy-cms/email-smtp": patch
"@easy-cms/plugin-graphql": patch
---

Security hardening from a review against OWASP ASVS 5.0: update when you can. What you may notice:

- An API key needs **update** on a collection to run its state transitions and actions, also those with an `access` of their own.
- A transition with its own `access` works only on documents its user may read. Its answer leaves out fields they may not read, and `transitionHistory` tells visitors and site members no names or form values.
- `create` access of media fields applies to uploads too.
- Failed sign-ins are also counted per network and per account, and an IPv6 /64 counts as one client.
- A connection in Integrations asks for its secrets again when its address changes. Integrations mark such fields with `destination: true` (the default for `type: 'url'`).
- A GraphQL list counts for at least 10 documents towards `limits.documents`.
- Password links stop working when the account's email changes, and logs leave out the values of failed queries.

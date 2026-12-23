---
'@easy-cms/core': minor
'@easy-cms/auth-oauth': minor
'@easy-cms/db-postgres': minor
'@easy-cms/email-smtp': minor
'@easy-cms/plugin-ai': minor
'@easy-cms/plugin-analytics': minor
'@easy-cms/plugin-ecommerce': minor
'@easy-cms/plugin-seo': minor
'@easy-cms/plugin-social': minor
'create-easy-cms': minor
'easy-cms': minor
---

Safer connections (#170):

- `integrationHosts` lists the private network hosts that addresses typed on the Integrations page may use, e.g. `['localhost']` for Ollama. New projects start with `[]`; without the option they keep working, with a warning in production, and only admins may enter them. `cms.outgoing.fetch` checks addresses in your own integrations.
- Sign-in with OpenID Connect checks the ID token's signature, and reads groups from a claim that is an object.
- `smtp()` needs STARTTLS for a server elsewhere on any port, not only 587. **If your server has no TLS, set `requireTLS: false`.**
- `postgres({ ssl })`, and a warning in production when the database is on another network without encryption or a checked certificate.
- A warning when requests come through a proxy that isn't trusted. `EASY_CMS_TRUST_PROXY` does what `--trust-proxy` does; `false` turns it off in the Docker image.
- The shop limits guests' checkouts per IP and orders waiting for a manual payment per customer (`checkout.rateLimit`, `checkout.maxUnpaidOrders`); consent records are limited per IP.
- The sitemap and `llms.txt` are kept for a minute, and read again after a change.

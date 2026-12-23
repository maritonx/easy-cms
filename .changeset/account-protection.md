---
"@easy-cms/core": minor
"@easy-cms/admin": minor
"@easy-cms/auth-oauth": minor
"@easy-cms/plugin-multi-tenant": patch
"create-easy-cms": minor
"easy-cms": minor
---

Accounts are harder to take over:

- **Sessions of staff end after 24 hours without use** (`auth.idleTimeout`, `false` to turn it off). Account lists where you are signed in, to end one session or all others.
- **A setup code is always asked for the first admin in production**: without `EASY_CMS_SETUP_CODE` the server makes one and writes it to its log. `auth.setupCode: false` asks for none. Sites with an admin aren't affected.
- **`auth.breachedPasswords`** refuses new passwords known from data breaches. Only 5 characters of the password's hash leave the server.
- **Linking or unlinking a provider, setting a first password and ending sessions** need a sign-in of the last 10 minutes, or `POST /auth/confirm`; the API answers `403` with `CONFIRM_REQUIRED`. Changing your own password or email needs the authenticator app's code too (`currentCode`), counts as a login attempt when it is wrong, and the owner gets an email.
- `auth.totp.requiredRoles` counts roles in a tenant, and providers can say whether they ask for a second factor (`mfa`). The dashboard names admins who sign in with a password alone.
- New projects ask admins for an authenticator app in production, refuse breached passwords and keep an audit log.
- Deactivating a user ends their sessions for good, and unlinking a provider ends those started with it.

**Create a migration** (`easy-cms migrate:create session-activity`): it adds three columns to `sessions`.

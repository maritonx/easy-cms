---
"@easy-cms/core": minor
"@easy-cms/admin": minor
"easy-cms": minor
---

Codes from an authenticator app (TOTP) when signing in with a password. Anyone can turn it on in Account, with ten recovery codes, and `auth.totp.requiredRoles`, or Settings → Single sign-on, says which roles must: they set one up at their next login, before they get in. An admin can reset another user's app, and `easy-cms reset-totp <email>` does it on the server. `POST /auth/login` and the other routes that sign in then answer `401` with `totp`, to finish at `POST /auth/totp`. Single sign-on, site members and API keys aren't affected. **Create a migration** (`easy-cms migrate:create authenticator-apps`): it adds the `user-totp` table. After rotating the secret, run `easy-cms secrets:rotate` before removing the old one: it encrypts the apps again too.

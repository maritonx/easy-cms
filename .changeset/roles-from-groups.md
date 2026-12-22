---
"@easy-cms/core": minor
"@easy-cms/auth-oauth": minor
"@easy-cms/admin": minor
"easy-cms": minor
---

Roles from identity-provider groups. `auth.providerRoles`, or Settings → Single sign-on, says which group at Microsoft Entra ID or another OpenID Connect provider gives which role, and people get it again each time they sign in. In none of the groups they get the default role, or can't sign in and lose their sessions; when the provider doesn't send the groups, they can't sign in and nothing else changes. A role that comes from groups can't be changed by hand. Not yet tested with a real Entra ID organization. Also: `auth.locked` no longer logs a warning as an unknown option.

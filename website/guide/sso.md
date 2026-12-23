# Single sign-on

::: info What you'll learn
How people sign in to the admin with Google, Microsoft, GitHub or any OpenID Connect provider,
who gets in, and how to set up each provider.

**Before this page:** [Users & auth](./auth).
:::

<Screenshot name="login-sso" alt="The login page with a Sign in with Company SSO button above the password form" />

Install the providers package and add them to the config:

```sh [pm]
npm install @easy-cms/auth-oauth
```

```ts
import { github, google, microsoft } from '@easy-cms/auth-oauth'

export default defineConfig({
  serverURL: 'https://cms.example.com', // needed in production, for the callback URL
  auth: {
    providers: [google()], // reads GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET
  },
  // …
})
```

The login page gets a **Sign in with Google** button. The provider sends people back to
`<serverURL>/api/cms/auth/<id>/callback`, e.g. `https://cms.example.com/api/cms/auth/google/callback`:
give that URL to the provider (Settings → **Single sign-on** shows it, with a copy button). Single
sign-on is for the admin; your site's visitors are not affected.

<Screenshot name="sso" alt="Settings → Single sign-on: each provider with its callback URL to copy, and who can sign in" />

Turning providers on adds the `user-identities` table: create a migration
(`npx easy-cms migrate:create sso`).

## Who gets in

- **People who already have an account** link the provider first: they sign in with their
  password and choose **Link Google** (or another provider) on their **Account** page; the
  provider's button on the login page doesn't link. After that, the provider's own id for the
  account is used, so a changed email at the provider doesn't matter. Someone who tries the
  provider before linking is told to do so.
- **Matched by email** instead, for a provider whose emails your organization controls (its own
  Google Workspace or Entra ID): `google({ linkByEmail: true })`. Only emails the provider has
  verified count. Site members (`auth.members`) are always matched by email.
- **The first match by email is a fresh start** for a site member, and for staff other than admins
  whose role [their groups](#roles-from-groups) change: the account's password, authenticator app,
  other linked accounts and sessions are removed and its API keys expire, so only the owner of the
  email can use it. They can set a password again with "forgot password". The
  [audit log](./audit-log) records it as `sso.claim`.
- **People from your domains**, when you allow it: they get an account the first time they sign in.

  ```ts
  auth: {
    providers: [google()],
    providerSignUp: { domains: ['example.com'], role: 'editor' }, // never 'admin'
  },
  ```

- Nobody else: an unknown email lands back on the login page with a message to ask an admin.
- Deactivated users can't sign in, whatever the provider says.

To add someone, create their user in **Settings → Users** (with their work email) and invite them;
they link the provider from their account page, or sign in with it at once with `linkByEmail`.

## Roles from groups {#roles-from-groups}

With many people, give roles to groups at Microsoft Entra ID, Okta, Keycloak or another OpenID
Connect provider instead of one person at a time:

```ts
auth: {
  providers: [microsoft()],
  password: false, // or { breakGlass: [...] }: see below
  providerRoles: {
    microsoft: { // the provider's id
      groups: [
        { group: '6f9619ff-8b86-d011-b42d-00c04fc964ff', role: 'admin', name: 'CMS admins' },
        { group: '1b4e28ba-2fa1-11d2-883f-0016d3cca427', role: 'editor', name: 'Newsroom' },
      ],
      default: 'viewer', // optional: people in none of these groups; never 'admin'
    },
  },
},
```

`group` is what the provider sends: Entra ID sends the group's **Object ID**, most others its name
(compared exactly). `name` is a note for you.

- **At each sign-in** with that provider, the person gets the role of the first group in the list
  that they are in. The [audit log](./audit-log) records each change as `sso.role`, with the group.
- **In none of the groups**, they get `default`. Without a default they can't sign in, and the
  sessions they still had end.
- **When the provider doesn't send their groups**, or they are in more than it can send, they can't
  sign in, `default` or not. Their role and sessions stay as they are. The server log and the audit
  log (`sso.failed`) say which it was.
- **The role can't be changed in the admin** for people linked to that provider: it would last until
  their next sign-in. Everything else about the account can, and deactivating it works at once.
- **Groups give roles, not accounts.** New people still need an account or a
  [sign-up domain](#who-gets-in); they then start with their group's role.
- **The last active admin** keeps the role, but can't sign in with groups that give another one.

::: warning Taking someone out of a group works at their next sign-in
The CMS asks the provider only when someone signs in. Until then their session keeps its role, up to
`tokenExpiration` (7 days). To stop someone now, deactivate their account in Settings → Users, which
ends their API keys' access too. And turn passwords off (`password`), or people taken out of every
group can still sign in with theirs.
:::

Keep an admin who doesn't depend on the groups, such as a
[break-glass account](#single-sign-on-for-everyone) that never signs in with the provider. The log
and Settings → Single sign-on warn when there is none. On a site with many tenants, groups give
only the role of the whole site, not roles in a tenant.

Admins can set the same in **Settings → Single sign-on** ([who can sign in](#who-can-sign-in)). How
to make a provider send groups:

- **[Microsoft Entra ID](#entra-groups)**
- **[Any OpenID Connect provider](#oidc-groups)**
- **Google** sends no groups when people sign in, so roles can't come from Google Workspace groups.
- **GitHub** teams aren't supported.

## Passwords

By default people can sign in either way. To make everyone use the provider:

```ts
auth: { providers: [google()], password: false },
```

Then only **admins** can still use a password, as a way in when the provider is down; the login
page folds the password form away for them. Invitations tell people to sign in with the provider
instead of setting a password, and "forgot password" works only for admins.

### Single sign-on for everyone

Organisations that require MFA at their identity provider want no account to get around it with a
password, admins included. List the accounts that may still use one instead, kept for when the
provider is down:

```ts
auth: {
  providers: [microsoft()],
  password: { breakGlass: ['emergency@example.com'] },
},
```

- **Everyone else signs in with the provider**, admins too. Their passwords are refused at sign-in
  and by the API, they can't set one (the admin hides the field), and invitations and "forgot
  password" work as with `false`.
- **The change takes effect at start**, or at once when an admin makes it
  ([in the admin](#who-can-sign-in)). The password sessions of accounts that may no longer use a
  password end, and the [audit log](./audit-log) records the change (`auth.password.policy`).
  People sign in once more with the provider.
- **Break-glass accounts can use an [authenticator app](./auth#authenticator-app)**, and must when
  their role does. Keep its key or the recovery codes with the password.
- **Each break-glass sign-in is recorded** as `login.breakGlass`, and the dashboard shows it for a
  day ([health checks](./health-checks#break-glass-sign-ins)).
- **Keep one that works.** Create the account with `easy-cms admin:create`, keep its password in
  your vault, and test it now and then. The server log warns when none of the listed accounts exists
  with a password.
- **Not affected:** API keys, which never used a password.

## Linking accounts

On their **Account** page, people see the outside accounts they sign in with, can link another
provider (**Link GitHub**) and unlink one. The last way into an account can't be unlinked. Admins see
and unlink a user's accounts on the user's page. Deleting a user forgets their linked accounts.

## In the admin

Admins can also turn providers on in **Settings → Integrations → Sign-in**, without a deploy. The
providers in the config stay the default: they show there too, and an admin can turn them off.

```ts
import { signInPlugin } from '@easy-cms/auth-oauth'

export default defineConfig({
  serverURL: 'https://cms.example.com',
  plugins: [signInPlugin()], // Google, Microsoft, GitHub and OpenID Connect
  // auth: { providers: [google()] } still works, as the default
})
```

Create a migration after adding it (`npx easy-cms migrate:create sign-in`): it adds the
`user-identities` table if the config had no providers.

1. **Connect.** Open Google, Microsoft, GitHub or OpenID Connect and enter the app's keys
   (client ID and secret; secrets are encrypted in the database). Copy the **redirect URL** shown
   there to the provider's console. Google keeps one set of keys for signing in and
   [Google Drive backups](./backups#google-drive): one Google Cloud app, entered once.
2. **Test sign-in.** You sign in at the provider and come back to Integrations with the email it
   gave. Nobody is signed in by a test. Changing the keys or the connection needs a new test.
3. **Use for sign-in.** The login page gets the button. A connection with the id of a provider in
   the config (`google`) takes its place, so the redirect URL doesn't change.

Turning a provider off signs out the people who signed in with it. While a connection signs people
in, it can't be changed or removed: turn it off first. Every change is in the audit log.

**Admins can't lock themselves out.** A change is refused when afterwards no active admin could sign
in: with a password, or with an account linked to a provider that stays on. If it happens anyway
(an expired client secret, a provider's outage), run this where the app runs:

```sh
npx easy-cms reset-sign-in
```

It forgets what admins turned on and off: sign-in is as the config sets it again.

### Who can sign in {#who-can-sign-in}

In **Settings → Single sign-on**, admins also choose who uses a password and who signs themselves up,
over `auth.password` and `auth.providerSignUp`, and which groups give which role
(`auth.providerRoles`). The config's values stay the default: each rule
says whether it comes from the code or was changed there, and **Use the code's value** goes back.
Changes apply to every server within 30 seconds and are in the audit log (`sign-in.rules`).

- **Passwords:** everyone, only admins, or only break-glass accounts. Break-glass accounts are
  chosen from admins with a password. Before saving, the admin is told how many accounts lose
  their password and how many sessions end. Saving is refused when afterwards no admin, or the
  admin saving, could sign in: link a provider on your account page first.
- **The last admin on the break-glass list** can't be deleted, deactivated or made something else
  while no other admin on it has a password.
- **New people:** email domains whose people get an account the first time they sign in, and their
  role. Domains anyone can get an address at (gmail.com, outlook.com and the like) are refused, and
  so are roles that can change other accounts. The same in `auth.providerSignUp` is warned about at
  start and on that page, and will be refused from 2.0. Without a provider on, the rule has no
  effect.

- **Roles from groups:** for each provider that can send groups, which group gives which role,
  [as in the config](#roles-from-groups). The admin is told how many linked accounts it affects.
  Saving is refused when no admin would have a way to sign in that doesn't depend on groups. It
  applies from each person's next sign-in.

- **Authenticator app:** [roles that also need a code](./auth#required-roles) when they sign in with a
  password, over `auth.totp.requiredRoles`. Single sign-on isn't affected.

`easy-cms reset-sign-in` forgets these too.

To keep sign-in as the code sets it, with no changes from the admin:

```ts
auth: { providers: [google()], locked: true }
```

## Setting up providers

### Google

1. In the [Google Cloud console](https://console.cloud.google.com/apis/credentials), create an
   **OAuth client ID** of type **Web application**. Set up the consent screen first if asked: for a
   Google Workspace, choose **Internal**; otherwise **External**, and while it is in **Testing**, add
   the Google accounts that will sign in under **Test users** (others are refused, and Google warns
   that the app isn't verified until you publish it).
2. Add the callback URL under **Authorized redirect URIs**, e.g.
   `https://cms.example.com/api/cms/auth/google/callback` (and `http://localhost:3000/api/cms/auth/google/callback`
   for development).
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and use `google()`. For a Workspace,
   `google({ hd: 'example.com' })` opens the account chooser on your domain.

### Microsoft (Entra ID)

1. In the [Entra admin center](https://entra.microsoft.com), **App registrations** → **New
   registration**: accounts in this organizational directory only; redirect URI of type **Web**:
   `https://cms.example.com/api/cms/auth/microsoft/callback`.
2. Under **Certificates & secrets**, create a client secret.
3. Set `MICROSOFT_TENANT_ID` (the **Directory (tenant) ID**), `MICROSOFT_CLIENT_ID` (the
   **Application (client) ID**) and `MICROSOFT_CLIENT_SECRET`, and use `microsoft()`.

Entra ID doesn't mark emails as verified; your organization manages them, so they count as
verified. Only the `email` claim is used, never the user principal name.

#### Groups from Entra ID {#entra-groups}

For [roles from groups](#roles-from-groups), Entra ID has to be told to send them:

1. In the app registration, **Token configuration** → **Add groups claim**, and choose **Security
   groups**, or **Groups assigned to the application**.
2. Copy each group's **Object ID** (**Groups** → the group → **Overview**) into the config or
   Settings → Single sign-on.

::: warning People in more than 200 groups
Entra ID then sends no groups at all, nested ones counted, and they can't sign in. **Groups assigned
to the application** sends only the groups you assign to the app under **Enterprise applications** →
the app → **Users and groups**. It needs a paid plan (Entra ID P1) and counts only direct members.
:::

**App roles** instead of groups: create them under **App roles** in the app registration, assign
people or groups to them, and use `microsoft({ groupsClaim: 'roles' })`. `group` is then the app
role's **Value**.

This was built from [Microsoft's documentation](https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims)
and tested with a simulated provider, not yet with a real Entra ID organization: try it with one
account before you turn passwords off.

### GitHub

1. In GitHub, **Settings** → **Developer settings** → **OAuth Apps** → **New OAuth App**, with the
   callback URL `https://cms.example.com/api/cms/auth/github/callback`.
2. Generate a client secret, set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, and use `github()`.

People are matched by the primary, verified email of their GitHub account. For GitHub Enterprise
Server: `github({ server: { web: 'https://github.example.com', api: 'https://github.example.com/api/v3' } })`.

### Any OpenID Connect provider

Okta, Keycloak, Auth0, Authentik, Zitadel and others:

```ts
import { oidc } from '@easy-cms/auth-oauth'

oidc({
  id: 'okta', // in the callback URL: <api>/auth/okta/callback
  name: 'Okta', // on the button
  issuer: 'https://example.okta.com',
  clientId: process.env.OKTA_CLIENT_ID ?? '',
  clientSecret: process.env.OKTA_CLIENT_SECRET,
})
```

The provider's `/.well-known/openid-configuration` is read for its endpoints. Its ID token needs
`email` and `email_verified` (the `email` scope).

#### Groups {#oidc-groups}

For [roles from groups](#roles-from-groups), the groups are read from the `groups` claim of the ID
token, or of the userinfo endpoint when the ID token has none. Most providers need to be told to send
it, and some to be asked with a scope:

```ts
oidc({
  // …
  scopes: ['openid', 'email', 'profile', 'groups'], // e.g. Okta
  groupsClaim: 'groups', // the default; e.g. Auth0: 'https://example.com/groups'
})
```

`groupsClaim` is the name of a claim at the top of the token, not a path into one. A claim that is an object
(Zitadel's roles) gives its keys. **Test sign-in** in
Settings → Integrations says how many groups came.

The `id` can't be one of the sign-in actions under `/auth/` (`login`, `logout`, `me`, `init`,
`signup`, `verify-email`, `forgot-password`, `reset-password`, `first-register`), `identities`
or `test`.

## How it is kept safe

- The Authorization Code flow with **PKCE**, a `state` and (OpenID Connect) a `nonce`, kept in a
  short-lived signed cookie; ID tokens are verified with the provider's keys
  ([oauth4webapi](https://github.com/panva/oauth4webapi)).
- After signing in, people only go back to pages of the admin.
- Linking an account needs the session and its CSRF token, and an account already linked to
  someone else can't be linked again.
- Client secrets stay in environment variables, or, entered in the admin, encrypted with
  `secret` in the database (`easy-cms secrets:rotate` after a new secret).
- Providers turned on in the admin need a passed test first, and only admins of the whole site
  change them.

## Next steps

- [Roles from the admin](./roles): what each person may do once they're in.
- [Security](./security): what else is protected.

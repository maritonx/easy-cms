# Users & auth

::: info What you'll learn
Who can log in to the admin, how roles work, how to create users, and how sessions and tokens
authenticate requests from browsers and other apps.

**Before this page:** [Getting started](./getting-started).
:::

The built-in `users` collection holds the people who use the admin: editors, authors,
developers. Customers or members of your site can have accounts in it too, as
[site members](./members): they sign in on the site and never get into the admin.

## The users collection

| Field | |
|---|---|
| `email` | Unique; used to log in. Stored in lowercase. |
| `name` | Shown in the admin (optional). |
| `role` | One of `auth.roles`. Only admins can change it. |
| `active` | Unticking it blocks logins and ends the user's sessions. Only admins can change it. |
| `password` | Write-only: accepted on create and update, never returned. At least 8 characters. |

Add your own fields, access rules or hooks by declaring a `users` collection; they are merged
into the built-in one:

```ts
collections: [
  {
    slug: 'users',
    fields: [
      { name: 'phone', type: 'text' },
      { name: 'avatar', type: 'upload' },
    ],
  },
]
```

By default logged-in users can read users, admins create and delete them, and users can update
themselves (but not their own role or `active`).

## Roles

```ts
auth: { roles: ['admin', 'editor', 'author'] } // default: ['admin', 'editor']
```

`admin` must be one of them; admins can do everything, including managing users. The other
roles mean what your [access rules](./access-control) say, for example:

```ts
{
  slug: 'posts',
  access: {
    read: () => true,
    // Authors create; editors and admins publish anything; authors change only their own posts.
    create: ({ user }) => !!user,
    update: ({ user }) =>
      user?.role === 'author' ? { author: { equals: user.id } } : !!user,
    delete: ({ user }) => user?.role === 'admin' || user?.role === 'editor',
  },
}
```

New users get `editor` when that role exists (otherwise the last role).

To let admins add roles and tick what each may do in the admin, without code, turn on
[roles from the admin](./roles) (`auth: { rbac: true }`). To sign in with Google, Microsoft, GitHub
or another OpenID Connect provider, see [Single sign-on](./sso).

Easy CMS refuses changes that would leave no active admin (deleting, demoting or deactivating
the last one), so nobody gets locked out.

## Creating users

- **The first admin:** when there are no users, the admin shows a form to create one. From a
  terminal or in CI, run `npx easy-cms admin:create` (see [CLI](./cli#admin-create)).
- **Everyone else:** admins add users under **Settings → Users** in the admin, or in code:

```ts
await cms.create('users', { email: 'ann@example.com', password: 'at least 8 chars', role: 'editor' })
```

Passwords are hashed with scrypt and never returned.

## Forgotten passwords and invitations

<Screenshot name="reset-password" alt="Setting a new password from an emailed link" />

With [email](./email) set up, the CMS sends links to set a password:

- **Forgot your password?** on the login page emails a link that works once, within an hour.
  The page answers the same whether or not the email has an account, so nobody can use it to
  find out who has one; a few requests per email and IP are allowed, more are ignored.
- **Invitations:** an admin creates a user and leaves the password empty. The user gets an email
  to choose a password (the link works for 7 days), so nobody else ever knows it.
- **Email a link to set the password** on a user's page sends an invitation, or a reset link if
  they have a password.

Setting the password signs the account out everywhere and in on this browser, and a reset is
followed by a "your password was changed" email.

The link points to `serverURL` (e.g. `https://cms.example.com`), which production needs: a
request's Host can be forged, and a link built from it could send the token to someone else.
In development the request's own address is used. Without `email`, or in production without
`serverURL`, the admin doesn't offer the links: admins set passwords themselves.

```ts
export default defineConfig({
  serverURL: 'https://cms.example.com',
  email: smtp(),
  auth: {
    resetPasswordExpiration: 60 * 60, // seconds; default 1 hour
    inviteExpiration: 7 * 24 * 60 * 60, // default 7 days
    // Your own text; the defaults are in English or Thai (the admin's language).
    emails: {
      invite: ({ user, url }) => ({
        subject: 'Welcome to the Acme content team',
        text: `Hi ${user.name ?? user.email}, set your password here: ${url}`,
      }),
    },
  },
})
```

Over REST: `POST /api/cms/auth/forgot-password` with `{ email }`, then
`POST /api/cms/auth/reset-password` with `{ token, password }` (which logs in);
`GET /api/cms/auth/reset-password?token=…` checks a link first. Admins send links with
`POST /api/cms/users/:id/password-link`. In code: `cms.auth.requestPasswordReset({ email })` and
`cms.auth.sendPasswordLink(userId)`.

## Passwords from data breaches {#breached-passwords}

```ts
auth: { breachedPasswords: true },
```

New passwords are looked up in [Have I Been Pwned](https://haveibeenpwned.com/Passwords)'s list of
leaked passwords, and refused when they are in it. **The password never leaves your server**: only the
first 5 of the 40 characters of its SHA-1 hash do, which hundreds of other passwords share. When the
service can't be reached within 3 seconds, the password is accepted and the log says so. On in projects
made with `create-easy-cms` and the starter; off by default elsewhere. `{ url }` asks a mirror of the
range API instead, for a server without internet access.

## The first admin's setup code {#setup-code}

Until the first admin exists, `/admin` offers to create it. In production it asks for a **setup code**,
so nobody else can claim a fresh site:

- `EASY_CMS_SETUP_CODE`, when you set it (or `auth.setupCode`).
- Otherwise one the server makes and writes to its log when it starts: `No admin exists yet … enter
  this setup code: 1A2B-3C4D-5E6F`. Every server of the site has the same.

`auth.setupCode: false` asks for none, for a site only you can reach. `easy-cms admin:create` on the
server needs no code. Sites that have an admin aren't affected.

## Authenticator app {#authenticator-app}

A password can be asked together with a 6-digit code from an app on the user's phone (TOTP), such as
Google Authenticator, Microsoft Authenticator or 1Password.

<Screenshot name="authenticator-app" alt="Setting up an authenticator app in Account" />

- **Anyone can turn it on** in **Account → Authenticator app**: enter the password, scan the QR code
  and enter the code the app shows. Their other sessions end, and they get an email.
- **Ten recovery codes** are shown once. Each signs in one time in place of the app, and an email
  says so. Only hashes are kept; Account makes ten new ones.
- **A code works once.** Wrong codes count as failed logins ([login limits](#login-limits)): someone
  who has the password can lock the account for that while, but not get in.

### Roles that must use one {#required-roles}

```ts
auth: { totp: { requiredRoles: ['admin'] } },
```

Or tick the roles in **Settings → Single sign-on** (**Sign-in** in a project without providers),
[over the config's value](./sso#who-can-sign-in). Someone with one of these roles and no app sets one
up at their next login, before they get in. There is no grace period: when the rule starts, the
password sessions of accounts without an app end, and before saving the admin is told how many.

The code is asked every time a password starts a session: at login, after "forgot password" or an
invitation, and for break-glass accounts. Not affected: [site members](./members) and
[API keys](./api-keys). With the [multi-tenant plugin](./multi-tenant), a role someone has in one
tenant only counts too.

**With [single sign-on](./sso)** the provider asks for the second factor, so turn it on there. Say how
the CMS knows, with `mfa` on the provider: `mfa: true` when it always asks for one, or
`mfa: 'claims'` to check the `amr` claim at each sign-in, which keeps out people of these roles who
didn't use one. Without `mfa` they get in, and the server's log says that nothing is known.

### A lost phone {#lost-phone}

1. **A recovery code** instead of the app's code, then **Use another phone** in Account.
2. **Another admin** opens the user in Settings → Users and presses **Reset**. The user is signed out
   everywhere, gets an email and signs in with the password; if their role must use an app, they set
   up a new one then. So make sure it is really them asking.
3. **On the server**, when no other admin is left: [`easy-cms reset-totp <email>`](./cli#reset-totp).

Every change is in the [audit log](./audit-log).

## Sessions

Logging in creates a session:

1. `POST /api/cms/auth/login` with `{ email, password }` sets an HttpOnly session cookie (valid
   for 7 days, `auth.tokenExpiration` in seconds) and returns a CSRF token.
2. Browsers send the cookie on their own. Writes must also send the CSRF token in the
   `x-csrf-token` header (see [REST API](./rest-api#authentication)).
3. `POST /api/cms/auth/logout` ends it, and only it.

**A session of staff ends after 24 hours without use** (`auth.idleTimeout`, in seconds; `false`:
never), within its 7 days. An open admin page that nobody touches doesn't count as use. Site members
stay signed in for `tokenExpiration`. Changing the password or deactivating a user ends all of their
sessions, and unlinking a provider ends those started with it.

### Where you are signed in {#your-sessions}

**Account → Where you are signed in** lists your sessions with their browser and last use, to end one
or all others. Over REST: `GET /auth/sessions`, `DELETE /auth/sessions/:id` and
`DELETE /auth/sessions` (all others). IP addresses are not kept with them.

### Confirming it's you {#confirm}

Some changes give somebody a lasting way into an account, so an open session isn't enough: linking or
unlinking a provider, setting a first password, and ending sessions. They work for 10 minutes after
signing in. Later the API answers `403` with the code `CONFIRM_REQUIRED`, and the admin asks for the
password (and code): `POST /auth/confirm` with `{ password, code }`. An account without a password
signs in with its provider again. The owner gets an email when their email address or password changes
or a provider is linked or unlinked (`auth.emails.account`).

Users changing **their own** password or email send their current one too
(`PATCH /api/cms/users/<id>` with `{ password, currentPassword }`, and `currentCode` with an
[authenticator app](#authenticator-app)), so someone who got hold of a
session can't lock them out. Admins changing other users don't. An account without a password
(single sign-on only) can't change its email; an admin can.

### Tokens for other apps

Scripts and apps on other origins can send the session token instead of a cookie:

```bash
curl -s -X POST https://example.com/api/cms/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"bot@example.com","password":"…"}' -c cookies.txt
# Use the session cookie's value from cookies.txt: __Host-ecms-session over HTTPS,
# ecms-session over plain HTTP in development
curl https://example.com/api/cms/posts?draft=true -H "Authorization: Bearer $TOKEN"
```

Requests with `Authorization: Bearer` need no CSRF token. For scripts and apps, prefer
[API keys](./api-keys): they don't expire with a session and can be limited to what the app needs.

### Login limits

After `auth.maxLoginAttempts` failures (5) within `auth.lockWindow` seconds (15 minutes) for an
email (and IP, when the adapter knows it), login answers `429`. The lock lifts by itself.
Without the client's IP the count is per email only, so anyone could lock an account for a while:
see `trustProxy` in [Security](./security).

Two totals, 20 times that limit (100), stop guessing spread over many emails or addresses:

- **One network** over it gets `429` for every email. An IPv6 network (a /64) counts as one client.
- **One email** over it gets one attempt per network instead of five, so its owner still signs in with
  the right password.

## The user in your pages

```ts
const user = await useEasyCMSUser(event) // Nuxt, in a server route
const user = await getEasyCMSUser(config) // Next.js, in a server component or route
```

Both return the logged-in admin user or `null`. Pass it to the Local API to apply that user's
access, for example to show editors drafts:

```ts
const { docs } = await cms.find('posts', { user, overrideAccess: false, draft: user !== null })
```

## Settings

| Option | Default | |
|---|---|---|
| `auth.roles` | `['admin', 'editor']` | Roles a user can have. Must include `admin`. |
| `auth.tokenExpiration` | 7 days | Session lifetime in seconds. |
| `auth.idleTimeout` | 24 hours | Seconds without use after which a session of staff ends; `false`: never. |
| `auth.breachedPasswords` | `false` | Refuses [passwords from data breaches](#breached-passwords). |
| `auth.setupCode` | `EASY_CMS_SETUP_CODE` | The [first admin's code](#setup-code). |
| `auth.maxLoginAttempts` | `5` | Failed logins allowed within `lockWindow`. |
| `auth.lockWindow` | 15 minutes | In seconds. |
| `auth.trustedOrigins` | `[]` | Other origins allowed to send cookie-authenticated requests. |
| `auth.resetPasswordExpiration` | 1 hour | How long a "forgot password" link works, in seconds. |
| `auth.inviteExpiration` | 7 days | How long an invitation link works, in seconds. |
| `auth.totp` | — | `{ requiredRoles }`: roles that must use an [authenticator app](#authenticator-app). |
| `auth.emails` | — | `{ resetPassword, invite, passwordChanged, totp }`: your own email text. |

## Next steps

- [Access control](./access-control): what each role may read and change.
- [Security](./security): what is protected, and a checklist for going live.

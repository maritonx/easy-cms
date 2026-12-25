# Access control

::: info What you'll learn
How to decide who may read, create, update and delete, per collection, per document and per field.

**Before this page:** [Configuration](./configuration), [Users & auth](./auth).
:::

Access rules are functions in the config. They decide what the REST API (and so the admin UI)
lets each user do. The Local API trusts its caller and skips them unless you ask for them.

```ts
import { anyone, isAdmin, isStaff } from '@easy-cms/core'

{
  slug: 'posts',
  access: {
    read: anyone,
    create: isStaff,
    update: ({ user }) => user?.role === 'admin' || { author: { equals: user?.id } },
    delete: isAdmin,
  },
  fields: [/* … */],
}
```

## Rules

A collection has `read`, `create`, `update`, `delete`; a global has `read` and `update`.
Each receives `{ user, id?, data? }` (`user` is `null` when not logged in) and returns:

- `true` / `false`, or
- a **where query**: the operation is allowed for matching documents only. For `read` it filters
  results; for `update`/`delete` the document must match. `create` must return a boolean.

Updating or deleting a document the user may not even read answers `404`, as for an id that
doesn't exist, so ids tell nothing about what exists. One they may read but not change answers
`403`.

A where query for `update` is checked against the document as it is stored, before the change. It
decides which documents a user may change, not what they may change them to: someone allowed to
edit their own branch's orders could set another `branch`. Add
[`checkAfterUpdate`](#check-after-update) to check the result too.

Every value in a where query has to be set: `{ branch: { equals: undefined } }` makes the query fail
with an error. A rule built from the user, such as `user.branch`, should return `false` for users
who don't have one.

**If you define no rule, only logged-in users of the admin are allowed** (`isStaff`):
[site members](./members) such as customers don't count. Make public content public on purpose,
e.g. `read: () => true`, and let members in with `isSignedIn`.

### After an update {#check-after-update}

`checkAfterUpdate` says what a document must match once it is changed:

```ts
access: {
  update: ({ user }) => (user ? { branch: { equals: user.branch } } : false),
  // An order can't be moved to another branch.
  checkAfterUpdate: true,
},
```

| Value | After an update |
|---|---|
| `true` | The document must still match the query `update` returned. With `update` returning `true` there is nothing to check. |
| `false` | Anything goes: users may hand a document over to someone else. |
| a function | Takes what `update` takes, and returns the query the document must match then, or `true` or `false` to allow or refuse. |
| not set | Nothing is checked. 2.0 makes `true` the default; until then the server warns with [`EASY_CMS_DEP011`](./versioning#current-deprecations) when it sees a change take a document out. |

Use a function when the rule depends on something the change is meant to alter, such as the status.
Here authors edit their own drafts and may publish them, which `true` would refuse:

```ts
update: ({ user }) =>
  user ? { and: [{ author: { equals: user.id } }, { status: { equals: 'draft' } }] } : false,
checkAfterUpdate: ({ user }) => (user ? { author: { equals: user.id } } : false),
```

The database checks the document after hooks ran and it was written, in the same transaction. If
it doesn't match, everything is rolled back and the answer is `403` with the code
`OUTSIDE_ACCESS`; the admin says why and keeps what was typed. It covers updates, bulk edits,
unpublishing and restoring a version.

A draft of a published document isn't on the site yet, so it can be saved outside the rule. It is
checked when it is published, when that is scheduled, and when it is edited with a schedule
waiting.

Not covered: `create` (check the values in a `beforeValidate` [hook](./hooks)), calls that skip
access rules (`overrideAccess`), and [state machine](./state-machines) transitions, which have
their own `access`. A custom database adapter has to support it (`checksAfterUpdate`), or the
server refuses to start.

Helpers: `anyone`, `isStaff`, `isAdmin`, and `isSignedIn`. `isStaff` means a user of the admin:
[site members](./members) such as customers don't count, `isSignedIn` counts them too. `isAdmin`
means an admin of the whole site: with the [multi-tenant plugin](./multi-tenant), a tenant's admins
don't count.

### Common patterns

```ts
// Visitors see published posts; editors see everything.
read: ({ user }) => (user ? true : { status: { equals: 'published' } }),

// Authors edit their own posts.
update: ({ user }) => (user?.role === 'admin' ? true : user ? { author: { equals: user.id } } : false),
```

### Branch staff see only their branch's orders under 50,000 {#branch-staff}

Each user of the admin belongs to a branch. Staff see, change and delete their own branch's
orders under 50,000; larger ones go to head office, whose admins see everything.

```ts
import { type AccessArgs, ValidationError } from '@easy-cms/core'

const LIMIT = 50_000

const ownBranch = ({ user }: AccessArgs) => {
  if (user?.role === 'admin') return true
  if (!user?.branch) return false
  return { and: [{ branch: { equals: user.branch } }, { amount: { lt: LIMIT } }] }
}

collections: [
  { slug: 'branches', fields: [{ name: 'name', type: 'text' }] },
  { slug: 'users', fields: [{ name: 'branch', type: 'relationship', to: 'branches' }] },
  {
    slug: 'orders',
    access: {
      read: ownBranch,
      update: ownBranch,
      delete: ownBranch,
      checkAfterUpdate: true,
      create: ({ user }) => user?.role === 'admin' || Boolean(user?.branch),
    },
    hooks: {
      beforeValidate: [
        ({ data, user, slug }) => {
          // Admins, and your own code without a user, save as they like.
          if (!user || user.role === 'admin') return data
          if (typeof data.amount === 'number' && data.amount >= LIMIT)
            throw new ValidationError(slug, [
              { field: 'amount', message: 'Orders of 50,000 or more go to head office' },
            ])
          return { ...data, branch: user.branch }
        },
      ],
    },
    fields: [
      { name: 'number', type: 'text', required: true },
      { name: 'branch', type: 'relationship', to: 'branches', required: true },
      { name: 'amount', type: 'number', required: true, index: true },
    ],
  },
]
```

- **The database does the filtering.** The `read` rule becomes part of the query, so
  `totalDocs`, `totalPages`, `count` and the admin's list and totals count only the orders the
  user may see, and every page is full. Filtering documents after fetching them would leave
  short pages and totals that count what the user can't see.
- **The same rule for `update` and `delete`.** Another branch's order, or one of 50,000 or more,
  answers `404`, as if it didn't exist.
- **The hook keeps what is saved inside the rule**, for new orders too: it puts staff's own branch
  on every order they save and refuses amounts of 50,000 or more (`400`), naming the field.
  `checkAfterUpdate: true` refuses what a hook misses, on updates. Your own code calling the Local API without a `user` isn't held back.
- **Staff without a branch** are refused (`403`), instead of a query that fails for an empty value.
- `user.branch` is the id stored on the user: relationships of the signed-in user aren't
  populated.

The admin still shows staff a branch picker, which the hook overrides. To show it read-only for
them, give the field `access: { update: ({ user }) => user?.role === 'admin' }`
([Field access](#field-access)).

## Field access

```ts
{ name: 'internalNotes', type: 'text', access: { read: ({ user }) => user !== null } }
{ name: 'featured', type: 'boolean', access: { update: ({ user }) => user?.role === 'admin' } }
```

Fields that can't be read are left out of responses (and of the admin), and can't be used to
filter or sort (`403`); fields that can't be updated are ignored in input (and shown read-only in
the admin).

`create` decides who may set the field when creating a document; without it, `update` decides
both. To let anyone fill a field in once but only admins change it later:

```ts
{
  name: 'referrer',
  type: 'text',
  access: { create: () => true, update: ({ user }) => user?.role === 'admin' },
}
```

## Populated documents

When a response includes related documents, the related collection's `read` rule applies too:
documents the user can't read are not populated.

## In the Local API

```ts
const user = await useEasyCMSUser(event) // or getEasyCMSUser(config) in Next.js
await cms.find('posts', { overrideAccess: false, user })
```

Without `overrideAccess: false` the Local API does everything; it's for trusted server code.

## Built-in users collection

Logged-in users can read users; admins create and delete them; users update themselves but not
their own `role` or `active`. The last active admin can't be demoted, deactivated or deleted.

## Next steps

- [Roles from the admin](./roles): let admins tick what each role may do, without code.
- [Hooks](./hooks): run code when content changes.
- [Security](./security): what else is protected.

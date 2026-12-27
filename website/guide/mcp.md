# MCP

::: info What you'll learn
How to let AI assistants such as Claude, Cursor or VS Code read and write your content through
the Model Context Protocol, with an API key that limits what they can do.

**Before this page:** [API keys](./api-keys) and [Plugins](./plugins).
:::

::: warning Experimental
This plugin is experimental. It has the same version number as the rest of Easy CMS, but its
options, endpoints and data may still change in a minor release, after 1.0 too: it is not covered
by the [stability promise](./versioning#experimental). The changelog and the
[upgrade guide](./upgrading) say what changed.
:::

`@easy-cms/plugin-mcp` turns your CMS into an MCP server. An assistant connected to it can
search posts, draft new ones, fix typos across pages or upload images, and only in the
collections and actions its API key allows. Everything it writes goes through the same
validation, hooks and access rules as the admin.

## Set it up

```bash [pm]
npm install @easy-cms/plugin-mcp
```

```ts
import { mcpPlugin } from '@easy-cms/plugin-mcp'

export default defineConfig({
  // …
  apiKeys: true,
  plugins: [mcpPlugin()],
})
```

The server is at `<routes.api>/mcp`, e.g. `https://example.com/api/cms/mcp`. It uses Streamable
HTTP without sessions, so it works on serverless hosts too.

Then create an [API key](./api-keys) for the assistant under **Settings → API keys**, ticking
only what it needs. For a writing assistant, for example: posts read, create and update, but not
publish or delete.

## Connect an assistant

Replace the URL and key with yours.

::: code-group

```bash [Claude Code]
claude mcp add --transport http easy-cms https://example.com/api/cms/mcp \
  --header "Authorization: Bearer ecms_…"
```

```json [Cursor: .cursor/mcp.json]
{
  "mcpServers": {
    "easy-cms": {
      "url": "https://example.com/api/cms/mcp",
      "headers": { "Authorization": "Bearer ecms_…" }
    }
  }
}
```

```json [VS Code: .vscode/mcp.json]
{
  "servers": {
    "easy-cms": {
      "type": "http",
      "url": "https://example.com/api/cms/mcp",
      "headers": { "Authorization": "Bearer ${input:easy-cms-key}" }
    }
  },
  "inputs": [{ "id": "easy-cms-key", "type": "promptString", "description": "Easy CMS API key", "password": true }]
}
```

```json [Claude Desktop: claude_desktop_config.json]
{
  "mcpServers": {
    "easy-cms": {
      "command": "npx",
      "args": ["mcp-remote", "https://example.com/api/cms/mcp", "--header", "Authorization: Bearer ${EASY_CMS_KEY}"],
      "env": { "EASY_CMS_KEY": "ecms_…" }
    }
  }
}
```

:::

Assistants and their settings change often; check your client's documentation for how it adds a
remote MCP server with a header.

::: tip The assistant doesn't see a new tool?
Clients ask for the list of tools when they connect and keep it, in new chats too. After changing
what a key may do, your config or the Easy CMS version, quit the client and open it again (Claude
Desktop: ⌘Q; closing the window isn't enough). The server itself applies the key's new permissions
at once: a tool the key lost is still shown, but refused.
:::

**Claude Desktop** (tried in December 2026): open the file from **Settings → Developer → Edit
Config**, but edit it while Claude is closed (⌘Q). Changes made while it runs can be written
over, and the server then doesn't appear. After reopening Claude, the same page shows `easy-cms` as
**running**. "Server disconnected" with `ECONNREFUSED` in the log (`~/Library/Logs/Claude/mcp-server-easy-cms.log`
on macOS) means the CMS isn't reachable at that URL. In the Claude desktop app, a server added
this way is offered to its Claude Code sessions too.

## The tools

Tools are made for each collection and global, only for what the key allows:

| Tool | Needs | |
|---|---|---|
| `find_<collection>` | read | List with `where`, `sort`, `limit` (≤ 100), `page`, `locale`. Includes drafts. |
| `get_<collection>` | read | One document by id, relationships populated. |
| `create_<collection>` | create | Create; the input schema comes from your fields. |
| `update_<collection>` | update | Change the given fields. |
| `transition_<collection>` | update | Collections with a `stateMachine`: move a document to another state with `transition` (one of its transitions, listed in the tool's description) and, if the transition has a form, `input`. The state field changes only this way, so `create_` and `update_` leave it out. |
| `delete_<collection>` | delete | Delete. |
| `publish_<collection>`, `unpublish_<collection>` | publish | Collections with drafts. |
| `schedule_<collection>` | publish | Publish or unpublish later (collections with `schedule`). The time needs its time zone, e.g. `2030-01-31T09:00:00+07:00`. The answer has the document's `id` and the `job`. |
| `list_schedule_<collection>`, `cancel_schedule_<collection>` | publish | The times set for a document that haven't come yet, and cancelling one by its `job`. |
| `upload_media` | create on Media | A file: its `filename`, its content as `base64`, and in `data` the media document's fields (`alt`, and any you added). |
| `get_global_<slug>`, `update_global_<slug>`, `publish_global_<slug>` | read, update, publish | Globals. |

- **Drafts stay drafts.** In collections with drafts, `create_` and `update_` always save a
  draft, and refuse a `status`; only `publish_` puts it live. With `versions` as well,
  the published page stays as it is until then. (Without versions, updating a published document
  as a draft takes it offline until it is published again, as in the admin; the tool's
  description tells the assistant so.) The answer to such an `update_` has `status: "draft"`, with
  a note that the published version is still on the site.
- **Rich text** accepts plain text (blank lines start new paragraphs) or Tiptap JSON.
- **Relationships and uploads** take ids; the assistant finds them with `find_` or
  `upload_media`.
- **Localized fields** are read and written in `locale` (the default locale when left out).
- Users and API keys are never offered, whatever the key says.
- **Nothing is ignored.** An argument or field that a tool doesn't have is refused by name, e.g.
  `Invalid arguments: data.titel: unknown (use: title, body)`, and nothing is saved.
- Each tool tells the client whether it only reads (`readOnlyHint`), and whether it may change what
  visitors see or lose something (`destructiveHint`), so the client can ask you first.
- Errors come back as messages the assistant can act on, e.g.
  `Invalid data: title: is required`. An error of the server itself (a database that doesn't
  answer, a bug in a hook) goes to its log; in production the assistant only sees that it failed.
- **Files** can be as large as `upload.maxFileSize`. As base64 they are a third larger, so a host
  with its own limit on requests may refuse them earlier.

## Options

| Option | Default | |
|---|---|---|
| `path` | `/mcp` | Where under `routes.api` the server is. |
| `name` | `easy-cms` | The server's name in the assistant. |
| `instructions` | — | Extra guidance for the assistant, e.g. your house style. Added to the built-in notes. |
| `collections` | all | Collections to offer at all (the key still decides). |
| `globals` | all | Globals to offer at all. |

The app doesn't start when `collections` or `globals` names one that doesn't exist, or when a
collection `global_<slug>` and a global `<slug>` would get tools of the same name. List
`mcpPlugin()` after the plugins that add collections or globals.

```ts
mcpPlugin({
  name: 'acme-blog',
  instructions: 'Write in British English. Posts need an excerpt of one sentence.',
  collections: ['posts', 'categories', 'media'],
})
```

## Safety

- Give each assistant its own key, with the fewest actions and an expiry. Leave out publish and
  delete unless you want the assistant to do that on its own.
- Read what the assistant drafted in the admin before publishing; history keeps every version.
- The server never fetches URLs the assistant sends: uploads come as file contents.
- Revoke the key under **Settings → API keys** to cut an assistant off at once.

## Next steps

- [API keys](./api-keys): permissions, expiry and revoking.
- [Access control](./access-control): rules that apply to assistants too.

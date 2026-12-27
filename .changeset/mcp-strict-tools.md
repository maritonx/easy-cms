---
'@easy-cms/plugin-mcp': minor
---

Breaking changes to the experimental MCP plugin, before its names become stable:

- An argument or field that a tool doesn't have is refused by name; it was ignored, and the call answered as if it had worked. `status` is refused too, saying that `publish_` sets it.
- `upload_media` takes the file as `base64` (was `data`) and the media document's fields in `data` (`alt` was an argument of its own), with `locale`.
- The app doesn't start when `collections` or `globals` names one that doesn't exist, or when two tools would share a name. List `mcpPlugin()` after the plugins that add collections or globals.
- `buildTools`, `Tool` and `ToolOptions` are no longer exported.

New: each tool tells the client whether it only reads, and whether it may change what visitors see or lose something (`readOnlyHint`, `destructiveHint`).

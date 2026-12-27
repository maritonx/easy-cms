---
'@easy-cms/plugin-mcp': patch
---

An error of the server itself in an MCP tool (a database that doesn't answer, a bug in a hook) is logged, and in production the assistant no longer sees its text, which could hold addresses or credentials. `upload_media` takes files up to `upload.maxFileSize`, as its description says: anything over about 3 MB was refused. The server tells clients the plugin's version, not `1.0.0`.

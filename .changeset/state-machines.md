---
'@easy-cms/core': minor
'@easy-cms/admin': minor
'@easy-cms/plugin-graphql': minor
'@easy-cms/plugin-mcp': minor
---

State machines (ADR-0076, #511): `stateMachine: { initial, states, transitions }` on a collection adds a state field and one action per transition. `cms.transition()` (also `POST …/<id>/transitions/<name>`, GraphQL `transition<Type>` and an MCP tool) checks the state it starts from, `access`, `requires` and `guard`, runs `before`, and writes with compare and set, so of two concurrent transitions one wins (409). States can `lock` fields; the state changes only through transitions. Each transition is recorded (`cms.transitionHistory`, shown in the edit page's side panel), and its `effect` runs after commit, retried by `runJobs` until it succeeds. Actions get `disabled`: a button greyed out with a reason.

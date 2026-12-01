---
'@easy-cms/core': minor
'@easy-cms/admin': minor
---

A collection with a state machine shows it as a small diagram in the edit page's side panel (ADR-0076): the document's state, the transitions the user may make from it, and those not ready yet (dashed, with the guard's or `requires`' reason), drawn top to bottom with the same layout as Studio's diagram. `layoutStateGraph(graph, { direction: 'down' })` lays a machine out for a narrow panel; `stateGraph` and its types are exported from `@easy-cms/core`, and the admin schema carries each collection's `stateGraph`.

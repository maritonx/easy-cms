---
'@easy-cms/core': minor
---

`@easy-cms/core/state-diagram` (#515): a collection's `stateMachine` as plain data (`stateGraph`: states, transitions, whether each has `access` or `guard`, and warnings for states nothing leads to or nothing leaves) and where to draw it (`layoutStateGraph`: columns from the initial state, curves forward, arcs back). No Node.js imports. Studio draws its State machine panel with it, and the admin will use the same layout.

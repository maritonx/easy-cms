---
'@easy-cms/core': minor
'@easy-cms/admin': minor
---

Board mode (Kanban, #512): `admin.board: { groupBy, fields? }` gives a collection's list a **Board** beside List and Calendar, a column per option of a select field, or per state of its state machine (ADR-0076). Drag a card, or use its **Move to…** button from the keyboard: a select is updated; a state card moves only along a transition the user may make, with its form, confirmation and guard reason. Filters, search and order apply, saved views remember the board (`views: [{ …, board: true }]`), and with `realtime: true` others' moves show live. The admin schema's actions carry their transition's `from` and `to`.

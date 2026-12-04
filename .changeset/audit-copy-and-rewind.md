---
"@easy-cms/core": patch
"@easy-cms/admin": patch
---

The audit log check now finds an entry copied over another, and the id counter set back. Before, entries were signed without their id, which the database assigns after signing. Copying every column but the id from one entry onto another erased the second entry, and the check found nothing. Each entry is now signed with its id as well, in a second write after the insert. Entries written by older versions still check out, and the first check signs them with their ids. Until then, a copy of one is found by its duplicate signature. Deleting the newest entries and setting the counter back (`sqlite_sequence`, Postgres `setval`) let new entries take their ids, so no id was missing. Each server now remembers the ids it wrote and checked lately. When one comes back, it logs an error and records `audit.rewound`, which every check counts as missing. A check also counts the newest entries deleted right away, not one check later. A server remembers ids only while it runs, so compare the last id in the server's log for what happened while none ran. In the admin, the check's result and the dashboard no longer say "1 entries were changed".

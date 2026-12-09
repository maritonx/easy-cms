---
'@easy-cms/core': patch
---

With `writeConnections`, a REST request that may write (anything but `GET` and `HEAD`) now looks up its session or API key, and runs `onRequest`, on the connections for writes too. Before, that lookup waited for a read connection, so saves still queued behind slow reads. Session and API key lookups also no longer count their matches, which was one more query on most requests.

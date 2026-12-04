---
"@easy-cms/admin": patch
---

The board's cards show their fields as the list's columns do: a related document by its title (fetched in one request per related collection, as the signed-in user may read it; one they can't read shows as `#<id>`), and numbers with their digits grouped in the admin's language (`90,000`). Before, a CRM deal's card read "Company 1, Value 90000, Owner 3". The list's number columns are grouped the same way now.

---
'@easy-cms/plugin-analytics': minor
---

`easy-cms analytics:import`: views another tool counted before (Umami, Plausible, GA…), from a CSV of
daily numbers per document (`collection,slug|doc,locale,day,views,uniques`), from a file or the standard
input. Every line is checked before anything is written; each line sets its day, and the document's total
and `views` field follow. Running the same file again changes nothing; a day that has other numbers
already is kept unless `--overwrite`. `--dry-run` shows what would change.

---
"typed-xlsx": minor
---

`validation.list()` takes a column of another table (`v.list(tables.categories.column("name"))`), and `.error()` takes `{ style: "stop" | "warning" | "information", title, message }`: `"warning"` and `"information"` let the reader keep a rejected value.

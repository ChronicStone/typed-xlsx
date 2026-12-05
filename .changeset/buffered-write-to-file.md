---
"typed-xlsx": patch
---

`createWorkbook().writeToFile()` creates missing parent folders and writes through a temporary file renamed on success, like the stream builder. A failed write no longer leaves a truncated file or replaces the previous one; before, a missing folder failed with `ENOENT`.

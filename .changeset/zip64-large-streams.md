---
"typed-xlsx": patch
---

Streamed workbooks larger than 4 GiB are now written as ZIP64 archives. Before, offsets past 4 GiB were cut to 32 bits and the file could not be opened. A single part (one sheet's XML) still has to stay under 4 GiB before compression: a larger one now throws an error naming the part, where it used to record a wrong size without warning. `createWorkbook()`, which builds the file in memory, throws past 4 GiB instead.

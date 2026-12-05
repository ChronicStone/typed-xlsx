---
"typed-xlsx": patch
---

A `bigint` larger than `Number.MAX_SAFE_INTEGER` is now written as its exact digits in `createWorkbookStream`. With `strings: "inline"` the cell pointed at a shared-string table that did not exist, and a summary cell with such a value showed another string of the sheet. The cell is also padded and sized as the text it is written as.

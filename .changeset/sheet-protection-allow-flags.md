---
"typed-xlsx": patch
---

Sheet protection options that allow an action now work. `sort`, `autoFilter`, `formatCells`, `formatColumns`, `formatRows`, `insertColumns`, `insertRows`, `insertHyperlinks`, `deleteColumns`, `deleteRows` and `pivotTables` set to `true` were never written to the file, so Excel kept these actions locked. They are now written as `0`, which is how Excel marks an allowed action.

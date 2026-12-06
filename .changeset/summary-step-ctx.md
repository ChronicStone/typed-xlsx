---
"typed-xlsx": minor
---

A summary reducer's `step` now receives the table context as a fourth argument: `step: (acc, row, rowIndex, { ctx }) => …`, the same `{ ctx }` that `finalize` already gets. A subtotal can weight each record by a value that is not on the row without reading it from a module variable.

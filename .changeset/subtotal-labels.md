---
"typed-xlsx": minor
---

A `groupBy` level takes `subtotalLabel`, a string or `({ key, count, level, ctx }) => string`, for the text of its subtotal rows: `` subtotalLabel: ({ key }) => `${key} total` ``. It replaces the summary row's `s.label()` cells in that level's subtotal rows; when the summary row has none, it goes in the row's first visible cell if that cell is empty. The grand total row keeps the schema's label, and a summary formula that reads a relabelled cell with `refs.summary(id)` gets the text the cell shows. Streamed tables get `count` too, since subtotal rows are written after the group's rows.

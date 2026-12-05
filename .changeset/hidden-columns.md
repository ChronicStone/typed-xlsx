---
"typed-xlsx": minor
---

Columns and column groups accept `hidden: true`. The column is written as usual (formulas, filters, summaries, charts and pivots still read it) and hidden in Excel with `<col hidden="1">`. When tables stacked on one sheet share a worksheet column, it is hidden only if every table hides it.

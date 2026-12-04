---
"typed-xlsx": minor
---

Cells now have padding by default. Excel has no cell padding, so text used to touch the cell borders when a sheet was printed, exported to PDF or opened in LibreOffice. Cells now get an indent on the side their value is aligned to: text on the left, numbers, dates and number formulas on the right. Auto-sized columns get two characters wider per indent level to make room for it.

**Existing exports change:** body, summary and totals cells gain a one-level indent, and auto-sized columns get a little wider. Centred cells (headers and titles by default), booleans, empty cells, pivot tables and any alignment you set yourself are left as they are.

To turn it off, set `cellPadding: 0` on a theme (`defineSpreadsheetTheme({ cellPadding: 0 })` or `theme.extend({ cellPadding: 0 })`) or on a table's defaults (`table(id, { defaults: { cellPadding: 0 } })`). With `0` the file is the same as before this change. `cellPadding: 2` gives a wider gap.

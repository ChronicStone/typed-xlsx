---
"typed-xlsx": minor
---

Existing exports now gain a small indent in their cells by default; set `cellPadding: 0` on a theme or on a table's `defaults` to turn it off and get the same file as before.

Excel has no cell padding, so text used to touch the cell borders when a sheet was printed, exported to PDF or opened in LibreOffice. Cells now get an indent on the side their value is aligned to: text on the left, numbers, dates and number formulas on the right. Auto-sized columns get two characters wider per indent level to make room for it. Centred cells (headers and titles by default), booleans, empty cells, pivot tables, tables on right-to-left sheets and any alignment you set yourself are left as they are.

To turn it off: `defineSpreadsheetTheme({ cellPadding: 0 })`, `theme.extend({ cellPadding: 0 })`, or `table(id, { defaults: { cellPadding: 0 } })`. `cellPadding: 2` gives a wider gap.

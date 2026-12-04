---
"typed-xlsx": minor
---

**Changed default:** cells now get a one-level indent (`cellPadding: 1`), so existing exports change: text and numbers move slightly away from the cell borders and auto-sized columns get two characters wider. Set `cellPadding: 0` on a theme or on a table's `defaults` to get the same file as before.

Excel has no cell padding, so text used to touch the cell borders when a sheet was printed, exported to PDF or opened in LibreOffice. Cells now get an indent on the side their value is aligned to: text on the left, numbers, dates and number formulas on the right. A formula with no cached result pads by what it returns: text functions such as `fx.upper` or `fx.text` on the left, number and date functions on the right, and a copy of a column like that column; a function written with `fx.call` keeps general alignment. Auto-sized columns get two characters wider per indent level to make room for it. Centred cells (headers and titles by default), booleans, empty cells, pivot tables, tables on right-to-left sheets and any alignment you set yourself are left as they are.

To turn it off: `defineSpreadsheetTheme({ cellPadding: 0 })`, `theme.extend({ cellPadding: 0 })`, or `table(id, { defaults: { cellPadding: 0 } })`. `cellPadding: 2` gives a wider gap.

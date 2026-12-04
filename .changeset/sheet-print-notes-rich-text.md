---
"typed-xlsx": minor
---

Add print setup and more sheet options, long dropdown lists, foldable sub-rows, cell notes and rich text.

- Sheets take `print` (orientation, paper size, fit to width or page, scale, margins, header and footer with page number and other fields, header rows repeated on every page, gridlines, centering), and `showGridLines`, `zoom`, `tabColor` and `visibility` (`"hidden"` or `"veryHidden"`). These work in `createWorkbook()` and `createWorkbookStream()`.
- `validation.list()` no longer fails on a list over 255 characters or with commas in its items. Such a list is written to a very hidden `_lists` sheet and the dropdown points at it; shorter lists are written as before.
- Report tables take `groupSubRows: true` or `{ collapsed: true }`, which puts each record's sub-rows in an Excel outline group under its first row.
- Columns take `note` (text, `{ text, author }` or a per-cell callback) and `headerNote`, written as Excel notes. Streamed notes go to a temp file, not memory.
- `richText([...])` writes text with a font per run, as a cell value or a report table title.

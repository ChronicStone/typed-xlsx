---
"typed-xlsx": minor
---

New `sheet.block(id, build)` for the report chrome around a sheet's tables: a logo, a title, a subtitle, label and value lines (period, filters applied) and KPI tiles. `place: { above | below | leftOf | rightOf: id }` puts a block next to a table or block declared earlier on the sheet; without it, the block takes the next layout slot like a table. A KPI is a static value or a live formula over a declared table column, `refs.table("invoices").column("total").sum()` (`sum`, `average`, `min`, `max` on numeric columns, `count` on any), on the same sheet or another one, with its value stored as `formulaValues` says. Over a native Excel table the formula uses a structured reference. Column ids, numeric columns, `place` targets and unknown options are checked by TypeScript.

A block never changes the width of a table column: KPI tiles span the table's columns they need and wrap. `freezePane: { rows: "header" }` and `print.repeatHeaderRows` keep pointing at the first table's header, so a block above it is frozen with it and printed once; `repeatHeaderRows: { includeBlocks: true }` repeats it on every page. Six theme slots style blocks (`blockTitle`, `blockSubtitle`, `blockFieldLabel`, `blockFieldValue`, `blockKpiLabel`, `blockKpiValue`), and `theme` and `style` override them per block.

`createWorkbookStream()` supports blocks too, written when the workbook is finalized: `sheet.block(id, { … })` with KPIs from the table handle, `sales.column("revenue").sum()`, declared before rows are committed to that table. Blocks are part of `typed-xlsx/core`.

Bundle size (minimal `createExcelSchema` + `createWorkbook()` bundle, `bun build --minify`): `typed-xlsx` 230.5 kB (74.6 kB gzip), from 213.0 kB (68.3 kB); `typed-xlsx/core` 176.2 kB (56.6 kB gzip), from 157.5 kB (50.1 kB).

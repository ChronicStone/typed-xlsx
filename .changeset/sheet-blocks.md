---
"typed-xlsx": minor
---

New `sheet.block(id, build)` for the header and the KPIs around a sheet's tables: a logo, a title, a subtitle, label and value lines (period, filters applied) and KPI tiles. `place: { above | below | leftOf | rightOf: id }` puts a block next to a table or block declared earlier on the sheet; without it, the block takes the next layout slot like a table. A KPI is a static value or a live formula over declared tables: `refs.table("invoices")` is the same column object as `tables.x` in schema formulas, so a KPI can be `refs.table("invoices").column("total").sum()`, `column("id").countA()`, a `lookup()`, or a ratio with `fx` such as `fx.safeDiv(revenue.sum(), orders.sum())`, on the same sheet or another one, with its value stored as `formulaValues` says. Over a native Excel table the formula uses a structured reference. Column ids, numeric columns, `place` targets and unknown options are checked by TypeScript.

A block never changes the width of a table column: KPI tiles span the table's columns they need and wrap. `freezePane: { rows: "header" }` and `print.repeatHeaderRows` keep pointing at the first table's header, so a block above it is frozen with it and printed once; `repeatHeaderRows: { includeBlocks: true }` repeats it on every page. Six theme slots style blocks (`blockTitle`, `blockSubtitle`, `blockFieldLabel`, `blockFieldValue`, `blockKpiLabel`, `blockKpiValue`), and `theme` and `style` override them per block.

`createWorkbookStream()` supports blocks too, written when the workbook is finalized: `sheet.block(id, { … })` with KPIs from the table handle, `sales.column("revenue").sum()`, declared before rows are committed to that table. Blocks are part of `typed-xlsx/core`.

Bundle size (a `createExcelSchema` + `createWorkbook()` + `toBlob()` bundle, `bun build --minify` with Bun 1.4.4, `gzip -9`): blocks add 19.8 kB (7.0 kB gzip). With every 6.0 change, `typed-xlsx` is 276.9 kB (89.7 kB gzip), from 213.1 kB (68.3 kB) in 5.4.0, and `typed-xlsx/core` 220.5 kB (71.5 kB gzip), from 157.7 kB (50.1 kB).

---
"typed-xlsx": patch
---

Fix bugs in the core writers:

- A streamed `commit()` is now all or nothing. When a row in the batch throws, none of the batch is written (rows, summary and totals values, shared strings, cell styles), so retrying it no longer duplicates rows and writes the same `styles.xml` and style ids as a batch that never failed. A failure while writing to temporary storage makes the table and the workbook reject later calls with an error that names the original cause. Commits started without awaiting land in call order. To make this possible, a batch is held in memory until it is written, so peak memory grows with the batch size (see the performance notes).
- Row-aware summary formulas (`column.rows()`) stay within Excel's 255-argument limit past 255 records, with the same result. A sum of per-record sums or counts becomes one range. A formula still over Excel's 8,192-character limit throws an error naming the column and summary.
- Function accessors that destructure their parameter, such as `({ row, ctx }) => row.amount * ctx.fx`, receive the row and the context instead of crashing.
- `fx.safeDiv(a, b, refs.column("c"))` uses the column (or any expression) as the fallback instead of 0.
- `sharedStrings.xml` writes the number of shared-string cells in `count`, not the number of distinct strings.
- Rows are no longer written taller than 409 points, Excel's limit. A wrapped cell with hundreds of lines, or a table `rowHeight` over 409, gave a row height Excel rejects; such rows are now 409 points tall in both builders.
- With side-by-side tables (`tablesPerRow`), `createWorkbook()` makes a shared row as tall as the tallest table needs, like the streaming builder. A title, group header, header, summary or totals row written after a taller row of the table beside it reset the row to the default height, cutting off wrapped text or images.
- The streaming builder writes the cell above an ungrouped column's header, beside a group header, as a blank styled cell, like `createWorkbook()`. It wrote an empty text, so `ISBLANK` and `COUNTA` read it differently in the two builders.
- `createWorkbook()` sizes the formula columns of Excel tables (`mode: "excel-table"`) from the value each formula stores, like the streaming builder. A column such as `price * qty` or `fx.concat(...)` kept the width of an empty column in the buffered builder and got a wider one when streamed.

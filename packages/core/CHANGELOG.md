# typed-xlsx

## 5.3.0

### Minor Changes

- [#95](https://github.com/ChronicStone/typed-xlsx/pull/95) [`4ca1e71`](https://github.com/ChronicStone/typed-xlsx/commit/4ca1e717c5c380d70a1c37da1227775ae8f6afe6) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Add `await workbook.toBlob()` to the buffered workbook. In browsers and Workers without Node's `zlib`, `toUint8Array()` stores every part uncompressed, so the file is several times larger (3.7 MB instead of 420 KB for 20,000 rows by 3 columns). `toBlob()` compresses with the Web `CompressionStream` instead, gives the same size as in Node, and returns a `Blob` with the xlsx MIME type. `toBuffer()` and `writeToFile()` now say what to use instead when `Buffer` or the filesystem is missing, and the streaming builder's default temp storage points to `tempStorage: "memory"`.

- [#99](https://github.com/ChronicStone/typed-xlsx/pull/99) [`167080b`](https://github.com/ChronicStone/typed-xlsx/commit/167080b0ffc6a3fd0fe24007e59b705210cab89e) Thanks [@ChronicStone](https://github.com/ChronicStone)! - **Changed default:** cells now get a one-level indent (`cellPadding: 1`), so existing exports change: text and numbers move slightly away from the cell borders and auto-sized columns get two characters wider. Set `cellPadding: 0` on a theme or on a table's `defaults` to get the same file as before.

  Excel has no cell padding, so text used to touch the cell borders when a sheet was printed, exported to PDF or opened in LibreOffice. Cells now get an indent on the side their value is aligned to: text on the left, numbers, dates and number formulas on the right. A formula with no cached result pads by what it returns: text functions such as `fx.upper` or `fx.text` on the left, number and date functions on the right, and a copy of a column like that column; a function written with `fx.call` keeps general alignment. Auto-sized columns get two characters wider per indent level to make room for it. Centred cells (headers and titles by default), booleans, empty cells, pivot tables, tables on right-to-left sheets and any alignment you set yourself are left as they are.

  To turn it off: `defineSpreadsheetTheme({ cellPadding: 0 })`, `theme.extend({ cellPadding: 0 })`, or `table(id, { defaults: { cellPadding: 0 } })`. `cellPadding: 2` gives a wider gap.

- [#97](https://github.com/ChronicStone/typed-xlsx/pull/97) [`96f2d0d`](https://github.com/ChronicStone/typed-xlsx/commit/96f2d0d94bd3bf35e0f0c7ce068293e1182af31e) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Add more formula functions, `fx.call` for any Excel function, and reusable column sets.

  - `fx` gains `ifError`, `ifNa`, `isBlank`, `roundUp`, `roundDown`, `int`, `mod`, `power`, `sqrt`, `concat`, `text`, `left`, `right`, `len`, `upper`, `lower`, `trim`, `date`, `year`, `month`, `day`, `eoMonth`, `today`, `now` and `countA`. Column ids in their arguments stay type-checked.
  - Ranges gain `countA()`, `countBlank()`, `countIf(criteria)`, `sumIf(criteria)` and `averageIf(criteria)`: `row.series(id)` in report formula columns, and `column.cells()` / `row.cells()` in summary formulas.
  - `fx.call("NAME", ...args)` writes any other Excel function, with ranges as arguments, and works as a value or a condition. It adds the `_xlfn.` prefix Excel needs for functions newer than Excel 2007. A lower-case name or a function that spills an array (`FILTER`, `SORT`, `UNIQUE`, …) is a type error.
  - `defineColumns<RowPart, ContextPart>()` defines columns once; `.columns(set)` adds them to a report or Excel table schema, and their ids join the schema's. A row or context field the set needs but the schema lacks, a repeated id, or a set made for the other mode is a type error that names the cause.
  - `row.series(...)` is now a type error in Excel table formulas, conditional styles and validation rules, where it already failed when writing the file.
  - In Excel tables, a formula that reads another formula column with no stored value no longer stores a value computed as if that cell were empty; Excel computes it when the file opens.
  - The error for a formula reference with no earlier columns now says that a group's columns only count when its callback returns the builder.

- [#98](https://github.com/ChronicStone/typed-xlsx/pull/98) [`2dbe407`](https://github.com/ChronicStone/typed-xlsx/commit/2dbe40735d0ff1943843b114472283b3dc58c2c5) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Add print setup and more sheet options, long dropdown lists, foldable sub-rows, cell notes and rich text.

  - Sheets take `print` (orientation, paper size, fit to width or page, scale, margins, header and footer with page number and other fields, header rows repeated on every page, gridlines, centering), and `showGridLines`, `zoom`, `tabColor` and `visibility` (`"hidden"` or `"veryHidden"`). These work in `createWorkbook()` and `createWorkbookStream()`.
  - `validation.list()` no longer fails on a list over 255 characters or with commas in its items. Such a list is written to a very hidden `_lists` sheet and the dropdown points at it; shorter lists are written as before.
  - Report tables take `groupSubRows: true` or `{ collapsed: true }`, which puts each record's sub-rows in an Excel outline group under its first row.
  - Columns take `note` (text, `{ text, author }` or a per-cell callback) and `headerNote`, written as Excel notes. Streamed notes go to a temp file, not memory.
  - `richText([...])` writes text with a font per run, as a cell value or a report table title.

- [#95](https://github.com/ChronicStone/typed-xlsx/pull/95) [`c907e55`](https://github.com/ChronicStone/typed-xlsx/commit/c907e55fafc47d2394c9a7338ba282f35b9b3527) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Add `table.commitPages(source, { signal })` to streamed tables. It commits every page of an array, a generator, an async generator or a `ReadableStream` one at a time, pulls the next page only once the previous commit has resolved, closes the source on abort or error, and resolves with `{ pages, rows }`. A `ReadableStream` also works in browsers that cannot iterate it with `for await` (Safari) and type-checks with lib.dom on TypeScript 5.7 to 5.9. Pass `{ batchSize }` when the source yields one row at a time, such as a database cursor.

  Row inputs accept readonly arrays: `.table({ rows })` on the buffered builder and `.commit({ rows })` on streamed tables take `readonly Row[]`, frozen arrays and `as const` data without a copy.

### Patch Changes

- [#95](https://github.com/ChronicStone/typed-xlsx/pull/95) [`0c2c04b`](https://github.com/ChronicStone/typed-xlsx/commit/0c2c04bbf2a51b6f803fd76281a1118055078e64) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Fix bugs in the core writers:

  - A streamed `commit()` is now all or nothing. When a row in the batch throws, none of the batch is written (rows, summary and totals values, shared strings, cell styles), so retrying it no longer duplicates rows and writes the same `styles.xml` and style ids as a batch that never failed. A failure while writing to temporary storage makes the table and the workbook reject later calls with an error that names the original cause. Commits started without awaiting land in call order. To make this possible, a batch is held in memory until it is written, so peak memory grows with the batch size (see the performance notes).
  - Row-aware summary formulas (`column.rows()`) stay within Excel's 255-argument limit past 255 records, with the same result. A sum of per-record sums or counts becomes one range. A formula still over Excel's 8,192-character limit throws an error naming the column and summary.
  - Function accessors that destructure their parameter, such as `({ row, ctx }) => row.amount * ctx.fx`, receive the row and the context instead of crashing.
  - `fx.safeDiv(a, b, refs.column("c"))` uses the column (or any expression) as the fallback instead of 0.
  - `sharedStrings.xml` writes the number of shared-string cells in `count`, not the number of distinct strings.
  - Rows are no longer written taller than 409 points, Excel's limit. A wrapped cell with hundreds of lines, or a table `rowHeight` over 409, gave a row height Excel rejects; such rows are now 409 points tall in both builders.
  - With side-by-side tables (`tablesPerRow`), `createWorkbook()` makes a shared row as tall as the tallest table needs, like the streaming builder. A title, group header, header, summary or totals row written after a taller row of the table beside it reset the row to the default height, cutting off wrapped text or images.
  - The streaming builder writes the cell above an ungrouped column's header, beside a group header, as a blank styled cell, like `createWorkbook()`. It wrote an empty text, so `ISBLANK` and `COUNTA` read it differently in the two builders.
  - `createWorkbook()` sizes the formula columns of Excel tables (`mode: "excel-table"`) from the value each formula stores, like the streaming builder. A column such as `price * qty` or `fx.concat(...)` kept the width of an empty column in the buffered builder and got a wider one when streamed.

- [#99](https://github.com/ChronicStone/typed-xlsx/pull/99) [`c0fc44b`](https://github.com/ChronicStone/typed-xlsx/commit/c0fc44b2dcafbbb127e3dc24504cbc086b3dca7b) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Auto-sized date columns now take the width of the date as it is displayed. A `yyyy-mm-dd` column was sized for the ISO text (`2026-11-30T00:00:00.000Z`) and came out about three times too wide; it is now sized from its number format.

- [#96](https://github.com/ChronicStone/typed-xlsx/pull/96) [`88d3768`](https://github.com/ChronicStone/typed-xlsx/commit/88d37682811194e50fbbfe76bb2c2ce34d1d2e5d) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Faster exports, and less memory for side-by-side stream tables.

  **Changed behaviour:** a fixed `style` object on a column is now read once per export, when the table writes its first row. Changing that object between stream commits no longer affects later rows; use a style function (`style: (row) => ...`) for styles that change.

  - Stream tables placed side by side (`tablesPerRow`) no longer load every row into memory when the workbook is finalized. Two 100k-row tables side by side peaked at 101 MiB instead of 241 MiB and finalized in 490 ms instead of 1.3 s.
  - Stream tables with a title or group headers finalize as fast as tables without one (200k rows: 423 ms instead of 1,038 ms).
  - A plain formula summary such as a SUM no longer keeps an entry for every committed row. Row-aware summaries (`column.rows()`) keep one number per record, and only when records span sub-rows.
  - `sharedStrings.xml` is written in chunks by the stream writer instead of as one large string.
  - Formulas, fixed column styles, badge and checkbox styles and dot-path accessors do less work per row, and the buffered writer no longer sorts the cells of every row. A 50k-row, 7-column export with formulas and a badge went from about 670 to 430 ms streamed and from 760 to 570 ms buffered.

  Not every export uses less memory. A streamed `commit()` now holds its whole batch, already encoded, until it is written, so that a failing batch leaves nothing behind. For a single stream table whose records span sub-rows, 200k records in batches of 5,000 peaked about 8% higher than 5.2.0 (451 to 488 MiB RSS), with or without cell padding. The extra memory is the batch waiting for the garbage collector, not data kept per row, so smaller batches lower it.

## 5.2.0

### Minor Changes

- [#93](https://github.com/ChronicStone/typed-xlsx/pull/93) [`c822abb`](https://github.com/ChronicStone/typed-xlsx/commit/c822abb48bd568c14ffecc2e8817f45ef6e8af72) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Add a `textOverflow: "truncate"` workbook option that cuts text over Excel's 32,767-character cell limit to 32,767 characters ending with `…`, instead of throwing (`"error"` stays the default).

## 5.1.1

### Patch Changes

- [#90](https://github.com/ChronicStone/typed-xlsx/pull/90) [`529df61`](https://github.com/ChronicStone/typed-xlsx/commit/529df61bdbfbc77415b47b3fe337284955572e75) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Write dates from 1900-01-01 to 1900-02-28 with Excel's serial numbers. They were one day late because Excel counts a 1900-02-29 that never existed.

- [#90](https://github.com/ChronicStone/typed-xlsx/pull/90) [`529df61`](https://github.com/ChronicStone/typed-xlsx/commit/529df61bdbfbc77415b47b3fe337284955572e75) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Keep text such as `_x0041_` as written. Excel and other readers decoded it as a character code. The leading underscore is now written as `_x005F_` in cells, formulas, sheet and table names, table column names, totals labels and pivot labels. A formula or chart that references a sheet, table or column named with such text still finds it.

## 5.1.0

### Minor Changes

- [#83](https://github.com/ChronicStone/typed-xlsx/pull/83) [`4e21a1f`](https://github.com/ChronicStone/typed-xlsx/commit/4e21a1f54a40afda5c168312143645c7b2aa99dd) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Control characters in text no longer make the file invalid, and padded text keeps its spaces. NaN, Infinity, invalid or out-of-range dates, Decimal and other objects now throw an error naming the cell instead of writing a broken or empty cell, `bigint` is written as a number or text, a row value shaped like a formula is no longer written as a formula, and `javascript:`, `vbscript:` and `data:` hyperlinks are rejected.

- [#83](https://github.com/ChronicStone/typed-xlsx/pull/83) [`4e21a1f`](https://github.com/ChronicStone/typed-xlsx/commit/4e21a1f54a40afda5c168312143645c7b2aa99dd) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Workbooks that break an Excel limit now throw an error that names the cause, instead of writing a file Excel repairs or refuses: more than 1,048,576 rows or 16,384 columns, text over 32,767 characters, duplicate excel-table names or headers, duplicate column ids, and inline dropdown lists over 255 characters. Sheet names are now compared ignoring case, `History` is avoided, column widths stop at 255, and brackets in structured-reference headers are escaped the way Excel expects.

### Patch Changes

- [#81](https://github.com/ChronicStone/typed-xlsx/pull/81) [`dce31ef`](https://github.com/ChronicStone/typed-xlsx/commit/dce31efbfc526a0adabfe7f0c51bfb4e834d0cd1) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Tables with no rows no longer throw for row-aware summaries (sums are 0, averages are empty), and a SUM or COUNT over a dynamic block that generated no columns is now 0. AVERAGE, MIN and MAX over an empty block throw an error that names the formula column and the block. A pivot over a table with no rows now throws a clear error instead of reading the summary row as data.

- [#87](https://github.com/ChronicStone/typed-xlsx/pull/87) [`7d696ef`](https://github.com/ChronicStone/typed-xlsx/commit/7d696ef314fde9426e0339f44a38209d5df36c82) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Values stored next to excel-table formulas now follow Excel for rounding (half away from zero), comparisons across text, numbers and booleans, and sums and averages over ranges that contain text or blanks. When Excel would show an error or the result is not certain, no value is stored and Excel computes it on open.

- [#81](https://github.com/ChronicStone/typed-xlsx/pull/81) [`dce31ef`](https://github.com/ChronicStone/typed-xlsx/commit/dce31efbfc526a0adabfe7f0c51bfb4e834d0cd1) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Formula columns in excel-table schemas now receive `ctx`. Before, reading it inside `formula` threw because it was undefined.

- [#81](https://github.com/ChronicStone/typed-xlsx/pull/81) [`dce31ef`](https://github.com/ChronicStone/typed-xlsx/commit/dce31efbfc526a0adabfe7f0c51bfb4e834d0cd1) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Formulas in tables placed below or beside another table, or under a title, no longer have text in quotes, structured-reference headers (like `[Q1]`) or table names rewritten. Only real cell references are moved to the table's position.

- [#78](https://github.com/ChronicStone/typed-xlsx/pull/78) [`eaa912b`](https://github.com/ChronicStone/typed-xlsx/commit/eaa912b697a2b1de52934b187c427f6deb797ca1) Thanks [@ChronicStone](https://github.com/ChronicStone)! - A formula that references a column when no column is declared before it now says so ("No column is declared before this formula…") instead of reporting `never`, and no longer adds a second error about `FormulaOperand<never…>`.

- [#85](https://github.com/ChronicStone/typed-xlsx/pull/85) [`d42d677`](https://github.com/ChronicStone/typed-xlsx/commit/d42d6773377a64d57d6d9bc59dff5d18d0129906) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Sheets with stacked tables no longer write overlapping column definitions, which made Excel repair the file. Each worksheet column now has one definition with the widest width of the tables that use it.

- [#85](https://github.com/ChronicStone/typed-xlsx/pull/85) [`d42d677`](https://github.com/ChronicStone/typed-xlsx/commit/d42d6773377a64d57d6d9bc59dff5d18d0129906) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Buffered report exports ran every summary reducer twice per row, and both builders rebuilt each formula column and resolved each body cell style for every row. Reducers now run once per row, and formula columns and body styles are resolved once per table and column run. A 7-column buffered export with two formula columns and a summary now takes about 0.55 s for 50,000 rows (was about 0.95 s) and about 2.3 s for 200,000 rows (was about 3.5 s); the file is byte-identical.

- [#81](https://github.com/ChronicStone/typed-xlsx/pull/81) [`dce31ef`](https://github.com/ChronicStone/typed-xlsx/commit/dce31efbfc526a0adabfe7f0c51bfb4e834d0cd1) Thanks [@ChronicStone](https://github.com/ChronicStone)! - `select: { include: [...] }` now keeps every column of an included group or dynamic block, including nested groups. Before, it produced a table with no columns.

- [#85](https://github.com/ChronicStone/typed-xlsx/pull/85) [`d42d677`](https://github.com/ChronicStone/typed-xlsx/commit/d42d6773377a64d57d6d9bc59dff5d18d0129906) Thanks [@ChronicStone](https://github.com/ChronicStone)! - In native Excel tables, the calculated column formula stored in the table part now matches the formula written in the cells for scope aggregates over groups and dynamic columns (it used a column range where the cells listed each column). The buffered and stream builders now share one copy of the row, formula and cell reference code.

- [#82](https://github.com/ChronicStone/typed-xlsx/pull/82) [`9500c0b`](https://github.com/ChronicStone/typed-xlsx/commit/9500c0b7000a056a1959e1a767adcead2e39f8ba) Thanks [@ChronicStone](https://github.com/ChronicStone)! - A streamed export that fails now aborts its destination with the error instead of ending it as if it had succeeded, and `writeToFile` keeps the previous file when the export fails. `pipeToNode` rejects when the destination is destroyed, readable streams wait for the reader and stop when it cancels, and committing rows after the workbook is finalized throws.

- [#82](https://github.com/ChronicStone/typed-xlsx/pull/82) [`9500c0b`](https://github.com/ChronicStone/typed-xlsx/commit/9500c0b7000a056a1959e1a767adcead2e39f8ba) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Streamed exports no longer mix rows between tables whose sheet names look alike or between exports started at the same time, and they no longer leave temp files behind. Each workbook now writes its spool files into its own private folder, which is deleted when the export ends, fails, or is disposed.

- [#87](https://github.com/ChronicStone/typed-xlsx/pull/87) [`7d696ef`](https://github.com/ChronicStone/typed-xlsx/commit/7d696ef314fde9426e0339f44a38209d5df36c82) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Text in summary formulas that looked like a cell range (for example "B1:B3") was written as a reference. It is now written as text.

## 5.0.0

### Major Changes

- [#71](https://github.com/ChronicStone/typed-xlsx/pull/71) [`00cce8a`](https://github.com/ChronicStone/typed-xlsx/commit/00cce8a55b512ec538c988cad05ce0b7e3cb3afe) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Type errors now point at the exact mistake and say what would fit. No runtime behaviour changes, but the types are stricter: code that compiled on 4.x can report new errors. See the [v4 → v5 guide](https://typed-xlsx.vercel.app/migration/v4-to-v5) for each case and its fix.

  - `.column()` has a single signature instead of 14 overloads, so a mistake is reported on the key at fault instead of "No overload matches this call". An unknown option lists the options of that column kind, a field typo lists the fields and suggests the closest one, and a column kind checks what its accessor holds (a checkbox needs a boolean field).
  - `.table()` reports unknown options with the options of the schema kind, and `select` lists the column ids.
  - Charts: a non-numeric `y` says which columns are numeric, an unknown mark or chart option is reported (a chart callback returning `titel` used to compile).
  - Pivots: aggregating a text column says it can only be counted, date grouping names the date columns, and unknown options are reported.
  - Report schemas no longer accept Excel table options such as `totalsRow`: `build()` now returns the schema with its kind.

### Patch Changes

- [#74](https://github.com/ChronicStone/typed-xlsx/pull/74) [`aa596cc`](https://github.com/ChronicStone/typed-xlsx/commit/aa596cc5c56926f5b4f815e77c21b5e69d653d4b) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Ship an agent skill for coding agents in `skills/typed-xlsx`: how to shape data for a sheet, which column technique fits, multi-sheet and streamed exports, and how to read type errors. Install it with `npx skills add ChronicStone/typed-xlsx`.

- [#70](https://github.com/ChronicStone/typed-xlsx/pull/70) [`d8df36e`](https://github.com/ChronicStone/typed-xlsx/commit/d8df36e5be4f06ddbbc007a247f291b8c0fd121e) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Refresh the npm README: a runnable first example, measured streaming numbers and a gallery of real workbooks.

- [#76](https://github.com/ChronicStone/typed-xlsx/pull/76) [`bc6b8c9`](https://github.com/ChronicStone/typed-xlsx/commit/bc6b8c96a9770858dbf09aef15de28f35ed53f46) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Helpers generic over a schema's row and context type compile again: a function that forwards `context` to `.table()`, or an app's own sheet interface typed with a generic context. `WorkbookTableStream<Row>` without its column parameters accepts the handle of any table with that row type.

## 4.3.0

### Minor Changes

- [#65](https://github.com/ChronicStone/typed-xlsx/pull/65) [`987d7a1`](https://github.com/ChronicStone/typed-xlsx/commit/987d7a1a741b2dd01b9eb2b9de059ffe7fc08ae9) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Add native Excel charts. Charts are lists of marks (bar, line, area, scatter, pie, doughnut) built from tables declared earlier in the workbook chain with `refs.table(id)` or `refs.sheet(name).table(id)`, or from streamed table handles with `sheet.chart(id, spec)`. Marks from different tables line up on their own x column, combos can use a secondary axis, and dynamic columns can be plotted as series or as categories.

  Schemas now record the value type of every column (after `transform`, `defaultValue`, and for formula results), exposed as `SchemaColumnValues<typeof schema>`. Charts use it to accept only numeric columns as values.

- [#65](https://github.com/ChronicStone/typed-xlsx/pull/65) [`e63eeac`](https://github.com/ChronicStone/typed-xlsx/commit/e63eeac127ccc22653e4d57514809044cc698402) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Add native Excel pivot tables and pivot charts. `refs.table(id).pivot({ rows, columns, values, filters })` describes a pivot over a table declared earlier in the workbook chain, `.pivot(id, …)` places it, and `refs.pivot(id).bar()` (or `line`, `area`, `pie`, `doughnut`) draws a pivot chart that Excel keeps in sync. Fields and aggregations are checked against the source table's columns: only numeric columns can be summed or averaged. Excel refreshes pivots on open, and the library also writes their totals so files read correctly before that. Streamed tables support pivots declared before their first commit.

  Values can be shown as a share of a total with `show: "percentOfTotal" | "percentOfRow" | "percentOfColumn"`. Date columns can be grouped by year, quarter or month with `{ field, by }`, and rows can nest several units such as `by: ["year", "quarter", "month"]`. Only date columns that cannot be blank can be grouped, since Excel drops the grouping when a date is missing.

  Pivots follow spreadsheet themes. A pivot uses its `style` (a built-in Excel pivot style), else its `theme`, else the theme of its source table, else the classic theme tables use, so a pivot looks like the tables around it by default. Themes gain six pivot slots, `pivotBody`, `pivotFrame`, `pivotHeader`, `pivotSubheading`, `pivotTotal` and `pivotStripe`, bound by default to the table slots of the same theme, plus a `stripeFill` token. A themed pivot is written as a custom pivot style, so it stays styled when readers refresh it. `banded` adds banded rows or columns. Pivots now keep their written column widths when Excel refreshes them.

### Patch Changes

- [#65](https://github.com/ChronicStone/typed-xlsx/pull/65) [`06b797f`](https://github.com/ChronicStone/typed-xlsx/commit/06b797fbc5546eb2955319c548416d8c4eb17991) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Columns declared inside `.group()` keep their value type in formulas. They were typed as booleans, so `refs.column("qty").gt(0)` on a grouped number column did not compile.

- [#65](https://github.com/ChronicStone/typed-xlsx/pull/65) [`62a771f`](https://github.com/ChronicStone/typed-xlsx/commit/62a771ff40bb8c49b228991f784984ce62813683) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Streamed workbooks read through `toReadableStream()` or `toNodeReadable()` now fail with the finalization error instead of ending as an empty file. Worksheets now write `<drawing>` before `<tableParts>`, as the spreadsheet schema requires when a sheet holds both images and a native Excel table.

- [#65](https://github.com/ChronicStone/typed-xlsx/pull/65) [`6679149`](https://github.com/ChronicStone/typed-xlsx/commit/6679149ee57f44e34390ad83709e0c2c0698e240) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Streamed summary rows with conditional formatting no longer make Excel repair the file: their styles are now declared in `styles.xml`.

## 4.2.2

### Patch Changes

- [#59](https://github.com/ChronicStone/typed-xlsx/pull/59) [`c774f72`](https://github.com/ChronicStone/typed-xlsx/commit/c774f72619dd5440521756c06a4af89f7fc80e36) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Anchor conditional formats and data validations on the table's real position. Tables below a title, stacked under another table, or placed side by side now get ranges that cover their data rows and formulas that reference their own cells, in both buffered and streamed workbooks.

## 4.2.1

### Patch Changes

- [#56](https://github.com/ChronicStone/typed-xlsx/pull/56) [`1414c54`](https://github.com/ChronicStone/typed-xlsx/commit/1414c54a0099ef5eef10d8c46fa88ce708060e2f) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Speed up chunked exports with bounded spool batching, reusable cell styles, leaner totals statistics and specialized primitive-cell XML serialization. Complete partial file writes safely while preserving workbook output and the existing streaming API.

## 4.2.0

### Minor Changes

- [#54](https://github.com/ChronicStone/typed-xlsx/pull/54) [`5cc00c4`](https://github.com/ChronicStone/typed-xlsx/commit/5cc00c46f8a44e4cb1fe4d41ec26d991cc7ae9b0) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Compress workbook parts with deflate and stream worksheet rows with bounded memory.
  - Streamed workbooks deflate every zip entry through the standard `CompressionStream("deflate-raw")` and fall back to stored entries where it is unavailable, so archives stay valid everywhere and shrink by an order of magnitude where compression is supported.
  - Buffered workbooks deflate entries synchronously through `node:zlib` on Node.js, Bun and Deno, and keep stored entries in browsers.
  - The streaming finalizer now emits vertically stacked tables straight from their spools instead of re-parsing every row into memory, which bounds finalize memory and removes the finalize-time regex pass for the common single-table sheet. Side-by-side layouts keep the shared-row path.
  - CRC32 uses a lookup table, and `writeToFile()` keeps one file handle open instead of reopening the file for every chunk.

## 4.1.1

### Patch Changes

- [#52](https://github.com/ChronicStone/typed-xlsx/pull/52) [`3071ef5`](https://github.com/ChronicStone/typed-xlsx/commit/3071ef576ecaa4becb9615893d5762eb76f762ca) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Preserve streamed worksheet rows when file-backed spool reads split row XML across chunks.

## 4.1.0

### Minor Changes

- [`790d454`](https://github.com/ChronicStone/typed-xlsx/commit/790d454764fc42e76b8bfb5201b35f9fc8aea4b3) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Resolve schema-owned lazy text from the table context at render time, including titles, headers, group headers, summary labels, totals-row labels, validation messages, and hyperlink tooltips.

### Patch Changes

- [`5d09221`](https://github.com/ChronicStone/typed-xlsx/commit/5d092216829923634e5fe7ffc0edff244cca1249) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Escape XML-reserved characters in inline string cells and cached string formula values so generated workbooks remain valid OOXML.

## 4.0.0

### Major Changes

- 4565a53: Promote checkbox renderer columns to native Excel checkbox cells.

  Checkbox columns now write boolean `TRUE` / `FALSE` cells with Excel cell-control metadata instead of portable glyph-formatted `1` / `0` values. Workbooks include the required feature-property-bag parts in both buffered and streaming output, and checkbox formula references are typed as booleans so formulas compare against `true` / `false`.

  This replaces the previous glyph-label customization options on checkbox columns. Use sheet protection with per-cell `style.protection.locked` when some checkbox cells should be editable and others should stay locked.

  Renderer callbacks also gained more complete context support:

  - badge variant labels may be callbacks with access to the row, value, and schema context
  - hyperlink tooltips can be lazy text callbacks
  - table titles and renderer styles resolve with schema context in buffered and streaming workbooks

## 3.1.0

### Minor Changes

- [#49](https://github.com/ChronicStone/typed-xlsx/pull/49) [`1c691d4`](https://github.com/ChronicStone/typed-xlsx/commit/1c691d4a753de0a79ce663540d3d141a28f05e9c) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Add renderer-style badge and checkbox columns.

  Badge columns map status-like values to styled cell labels through `variants`, while checkbox columns render boolean values as portable checked and unchecked glyphs. Both renderers work in buffered and streaming exports and support report-mode sub-row expansion.

  Checkbox columns store formula-friendly `1`/`0` values under their display format, so later formula columns can reference them directly.

- [#49](https://github.com/ChronicStone/typed-xlsx/pull/49) [`de7cf71`](https://github.com/ChronicStone/typed-xlsx/commit/de7cf71c80c2fccb72cd0d37b8eaf54f76bae2de) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Add renderer-style columns for native sparklines, hyperlinks, and images.

  Image columns support embedded PNG/JPEG bytes for portable workbooks and URL-backed Excel `IMAGE()` formulas for lightweight remote previews. Embedded media is written through worksheet drawings, deduplicated across the workbook when identical bytes are reused, and documented with portability and file-size guidance.

## 3.0.1

### Patch Changes

- [#48](https://github.com/ChronicStone/typed-xlsx/pull/48) [`484fd9d`](https://github.com/ChronicStone/typed-xlsx/commit/484fd9db9c24e25c3abb3e15e6bc931603f9641f) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Fix column format definitions so buffered and streamed workbooks apply number formats alongside static and dynamic cell styles.

## 3.0.0

### Major Changes

- [`1a39b5c`](https://github.com/ChronicStone/typed-xlsx/commit/1a39b5cac47165e97c39d19c0b08840f00de33ef) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Restore `typed-xlsx` as the canonical public package name.

  The API stays the same. Consumers only need to update their package install command and import path.

### Patch Changes

- [#47](https://github.com/ChronicStone/typed-xlsx/pull/47) [`4e09990`](https://github.com/ChronicStone/typed-xlsx/commit/4e099901b2ab2a4185b59389a8b95388da44c6ff) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Avoid top-level Node.js built-in imports from the browser-facing package entry.

  Node-only APIs such as `toNodeReadable()` and file-backed streaming still work in Node.js, while browser builds can import and bundle `typed-xlsx` without resolving `node:stream`.

## 2.0.0

### Major Changes

- [#41](https://github.com/ChronicStone/typed-xlsx/pull/41) [`6685d00`](https://github.com/ChronicStone/typed-xlsx/commit/6685d00f0f7600c1ccb99167a135b2a320a63186) Thanks [@ChronicStone](https://github.com/ChronicStone)! - typed-xlsx 2.0 turns the post-v1 engine into a much more complete Excel authoring toolkit.

  The `1.0` line established the rewritten core architecture: typed schemas, buffered and streaming builders, reducer-based summaries, custom OOXML generation, and a consistent schema-first API. This release builds on that foundation and adds the Excel-native features that were still missing from the early `1.x` surface.

  The biggest shift in `2.0` is that the library no longer only produces polished exports. It now models more of Excel itself:

  - live formula columns
  - report-mode formula summaries
  - native Excel tables with totals rows and structured references
  - native conditional formatting
  - native validation rules
  - hyperlinks
  - worksheet and workbook protection metadata
  - editable workbook workflows with locked, unlocked, and hidden cells

  ## Major additions

  ### Typed formula column DSL

  Columns can now emit real Excel formulas through a type-safe DSL with predecessor-aware references.

  New capabilities include:

  - `formula: ({ row, refs, fx }) => ...`
  - selector-first predecessor references via `refs.column("columnId")`
  - structural selectors via `refs.group("groupId")` and `refs.dynamic("dynamicId")`
  - arithmetic operators: `.add()`, `.sub()`, `.mul()`, `.div()`
  - comparison operators: `.eq()`, `.neq()`, `.gt()`, `.gte()`, `.lt()`, `.lte()`
  - boolean composition for conditions
  - `fx` helpers such as `round`, `abs`, `min`, `max`, `if`, `and`, `or`, and `not`
  - configurable guarded division via `fx.safeDiv(left, right, fallback?)` and `fx.safeDiv(left, right, { fallback, when })`
  - formulas that reference earlier formula columns

  This removes a large class of brittle userland string-building and makes formula-driven workbooks much easier to author safely.

  It also finalizes the shipped formula model around `refs.*` selectors instead of the older row-bound selector shape, so ordinary predecessor references, grouped aggregates, and dynamic-scope aggregates now use one consistent API.

  ### Logical-row-aware formula model in report mode

  Report mode already supported sub-row expansion through array-returning accessors. `2.0` adds formula APIs that understand that row model explicitly.

  New concepts include:

  - `refs.column(...)` for current physical-row references
  - `row.series(...)` for full logical-row spans across expanded physical rows
  - formula `expansion` control with `"auto"`, `"single"`, and `"expand"`

  This makes it possible to express both:

  - per-line formulas that repeat on every physical row
  - logical-row formulas that render once and merge across expanded output rows

  ### Formula summary cells

  Report-mode summaries can now emit native Excel formulas in addition to reducer-computed values.

  New capabilities include:

  - `summary.formula("sum")`
  - `summary.formula(({ column, fx }) => ...)`
  - formula-based summary styling
  - multiple summary formula rows

  This is especially useful when summary rows should remain live if workbook users edit cells after export.

  ### Row-aware summary formulas

  Summary formulas now distinguish between physical worksheet ranges and logical source rows.

  New range contexts include:

  - `column.cells()` for physical-cell aggregation
  - `column.rows()` for logical-row-aware aggregation

  This closes an important correctness gap for expanded report layouts where one source row fans out into multiple worksheet rows.

  ### Native Excel table mode

  Schemas can now opt into real Excel table output with `createExcelSchema<T>({ mode: "excel-table" })`.

  New behavior includes:

  - native `<table>` OOXML generation
  - table styles such as `TableStyleMedium2`
  - structured formula references instead of A1 references
  - default autoFilter behavior in excel-table mode
  - totals row support with per-column configuration
  - compatibility with both buffered and streaming builders

  This makes typed-xlsx a better fit for analyst workflows, pivot-table preparation, Power Query ingestion, and general “editable spreadsheet” use cases where native Excel tables matter.

  ### Totals row support in excel-table mode

  Excel-table schemas now support native totals rows through per-column configuration.

  Columns can opt into:

  - static labels
  - `sum`
  - `average`
  - `count`
  - `countNums`
  - `min`
  - `max`
  - `stdDev`
  - `var`

  These totals are emitted using the Excel-native table totals row behavior, so they remain filter-aware inside Excel.

  ### AutoFilter support

  Native worksheet autoFilter support is now available.

  Behavior differs by mode:

  - report mode: opt in with `autoFilter: true`
  - excel-table mode: enabled by default, opt out with `autoFilter: false`

  For report-mode tables with merged expanded rows, autoFilter is disabled automatically because Excel cannot apply filters over invalid merged ranges.

  ### Grouped formula scope and group aggregates

  Formula support now works much better with grouped schemas and runtime-generated columns.

  New capabilities include:

  - group-local predecessor scope
  - outer-scope references from inside groups
  - structural scope selectors via `refs.group(groupId)`
  - group formulas such as `fx.sum(refs.group(...))`, `fx.average(refs.group(...))`, `fx.min(refs.group(...))`, `fx.max(refs.group(...))`, and `fx.count(refs.group(...))`

  This makes dynamic matrices and context-driven grouped exports far more practical while keeping reference rules safe and explicit.

  ### Conditional styling with native Excel conditional formatting

  `conditionalStyle` now emits native Excel conditional formatting rules instead of resolving everything at export time in JavaScript.

  This means workbook styling can remain live after export and continue reacting to:

  - formula results
  - later user edits
  - row-level conditions expressed through the same formula DSL

  Summary cells also support conditional styling with a summary-specific condition context.

  ### Data validation DSL

  Columns can now emit native Excel validation rules.

  Supported validation kinds include:

  - `list([...])`
  - `integer()`
  - `decimal()`
  - `date()`
  - `textLength()`
  - `custom(({ row, fx }) => ...)`

  Additional capabilities include:

  - prompts and error alerts
  - lazy message/title callbacks
  - comparison helpers like `between`, `gte`, `lt`, and others
  - predecessor-aware custom formula validation

  This enables workflow-safe spreadsheets with dropdowns, edit constraints, and better end-user guidance.

  ### Hyperlinks

  Cells can now carry native Excel hyperlink metadata independently from their rendered value.

  Supported forms include:

  - static URL strings
  - `{ target, tooltip?, style? }` objects
  - callback-based hyperlinks that can return a link or `null`

  Both external and internal workbook links are supported.

  ### Worksheet and workbook protection

  The workbook builders now support workbook-level and sheet-level protection metadata, along with cell protection flags in styles.

  New capabilities include:

  - workbook `protection`
  - sheet `protection`
  - cell `protection.locked`
  - cell `protection.hidden`
  - protected-sheet permissions such as `selectUnlockedCells`, `sort`, and `autoFilter`

  This makes editable planning and review workbooks much easier to model directly in the library.

  ### Table-wide style defaults

  Tables now support `defaults` for shared styling across headers, summaries, and cell protection states.

  This includes presets and overrides for:

  - headers
  - summary rows
  - locked cells
  - unlocked cells
  - hidden cells

  These defaults compose with column styles and hyperlink-local overrides, which is especially useful for protected workflow spreadsheets.

  ### Typed spreadsheet theme engine and schema-wide context

  The schema and workbook APIs now use a cleaner model for shared styling and runtime context.

  New capabilities include:

  - `defineSpreadsheetTheme(...)`
  - built-in themes via `spreadsheetThemes.*`
  - `theme.extend(...)` and `theme.slot(...)`
  - schema-level themes with `.theme(theme)`
  - table-level themes with `.table(..., { theme })`
  - global schema context via `createExcelSchema<Row, Context>()`
  - distinct `group()` and `dynamic()` concepts in the schema tree

  This adds a real typed theme engine for spreadsheet styling: reusable semantic slots, layered schema/table theming, and composable defaults that can be shared across headers, summaries, and cell states.

  It also replaces the older selection-correlated context model with a simpler schema-wide contract, which makes runtime-driven grouped and dynamic schemas easier to reason about.

  ### Row-aware formulas and polished examples/docs surface

  The release also significantly expands the examples and documentation surface to match the richer API.

  Notable additions include:

  - showcase workbook examples replacing older legacy samples
  - dedicated docs for formulas, excel-table mode, validation, hyperlinks, protection, streaming, and performance
  - a new formula row-model doc that explains logical rows, physical rows, `refs.column(...)`, `row.series(...)`, and summary range semantics
  - dedicated docs for schema context, structural groups, dynamic columns, spreadsheet themes, cell styles, dynamic styles, and conditional styles
  - an explicit v1-to-v2 migration guide covering report mode vs excel-table mode, formula adoption, conditional formatting, validation, hyperlinks, and protection
  - expanded README and package README guidance that repositions the library against SheetJS and ExcelJS with clearer migration-oriented comparisons
  - a much larger landing-page comparison carousel with concrete SheetJS-to-schema examples for formulas, summaries, grouped headers, dynamic columns, sub-row expansion, excel-table mode, validation, theming, and streaming
  - Mermaid support in the docs app for visual explanations of the formula row model

  ## Constraints and important behavior changes

  There are a few important constraints to keep in mind with the new feature set:

  - formula scope remains predecessor-based; forward references are rejected
  - report-mode summary formulas are report-mode only; excel-table mode should use totals rows instead
  - excel-table mode does not support sub-row expansion
  - structured references depend on unique effective headers inside excel-table mode
  - conditional formatting cannot toggle cell protection flags such as `locked` or `hidden`
  - report-mode autoFilter is disabled when merged expanded rows would produce an invalid filter range

  ## Why this is a major release

  This release changes the practical shape of the library.

  In `1.x`, typed-xlsx was already a strong typed export builder with buffered and stream paths. In `2.0`, it becomes capable of authoring much more spreadsheet-native behavior without abandoning that same schema-first model.

  The end result is one API surface that now covers:

  - polished buffered reports
  - large streamed exports
  - formula-driven financial and operational workbooks
  - native Excel tables
  - editable protected planning sheets
  - validation-driven workflow spreadsheets
  - runtime-driven grouped matrix exports

  That broader surface, plus the amount of new Excel-native behavior added since `1.0.4`, is why this release is marked as major.

## 1.0.4

### Patch Changes

- [`1554b7c`](https://github.com/ChronicStone/typed-xlsx/commit/1554b7c4b04b5deea9ff30d157f34f633ccf2b33) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Improve schema typing and inference across accessors, groups, and table selection.
  - tighten accessor typing so path accessors, callback accessors, and derived transform values stay precisely inferred
  - improve group typing so group ids and group context shapes are preserved from the group callback signature
  - make table context requirements depend on the selected groups, including fine-grained `include` and `exclude` inference
  - align runtime behavior and documentation with the updated grouped schema typing model

## 1.0.3

### Patch Changes

- [#25](https://github.com/ChronicStone/typed-xlsx/pull/25) [`13889a2`](https://github.com/ChronicStone/typed-xlsx/commit/13889a27c85fd5a8ef32a90d2c2c00843d1a38d3) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Fix custom number format emission so buffered and streamed workbooks both write the required OOXML `numFmts` definitions for styled currency and percent cells.

  This also aligns the financial report example's average profit margin formatting with its percentage-point values and refreshes the generated example workbooks.

## 1.0.2

### Patch Changes

- [#22](https://github.com/ChronicStone/typed-xlsx/pull/22) [`500c374`](https://github.com/ChronicStone/typed-xlsx/commit/500c37499d547b82a5f0d565bf790106b0829475) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Improve summary ergonomics by supporting the callback builder form with
  `summary.cell(...)`, `summary.label(...)`, and `summary.empty(...)`, while
  updating the docs and examples to teach the new API.

## 1.0.1

### Patch Changes

- [#19](https://github.com/ChronicStone/typed-xlsx/pull/19) [`44cd7ee`](https://github.com/ChronicStone/typed-xlsx/commit/44cd7eeee3e5adda011731b9a1a48c61edcbdc8b) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Improve the public API developer experience by strongly typing `select.include` and
  `select.exclude` against schema column ids, and tighten the docs navigation to use
  single-open accordion behavior in the sidebar.

- [#20](https://github.com/ChronicStone/typed-xlsx/pull/20) [`ee30976`](https://github.com/ChronicStone/typed-xlsx/commit/ee309766ff097bb70c5d26f60963b8730dc80aa6) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Tighten grouped schema typing so `select.include` and `select.exclude` accept group ids as first-class entries, and require matching `context` when grouped schemas are used. This also updates the groups and reference docs to reflect the V1-style group selection model.

## 1.0.0

### Major Changes

- [#17](https://github.com/ChronicStone/typed-xlsx/pull/17) [`32bf450`](https://github.com/ChronicStone/typed-xlsx/commit/32bf4504deec244e2a9f349b253d21c2592c499e) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Promote the new typed-xlsx API as the main package surface and retire the legacy SheetJS-based builder.

  This was a complete ground-up rewrite of the library. The old SheetJS / `xlsx-js-style` stack is gone, along with the architectural ceilings that came with it. Every layer from schema definition to layout planning to OOXML serialization and ZIP packaging was rebuilt from scratch to support type-safe modeling, deterministic output, and genuinely streamable large exports.

  Why this release mattered:

  - the previous `streaming: true` path still depended on an in-memory workbook model and could not scale predictably for large datasets
  - the old summary model depended on the full `rows: T[]` array, which made true streaming impossible
  - `key` was a typed path but could only point at a single field, forcing computed columns into separate transform steps
  - selection and styling leaked awkward implementation details from the previous stack into the public API
  - long-standing issues like `tablesPerRow`, freeze panes, ESM compatibility, and large-dataset behavior were rooted in the old engine and could not be fixed cleanly without replacing it

  Core API and modeling changes:

  - add `createExcelSchema()` as the new primary schema entry point with typed column ids, typed dot-path accessors, and function accessors at the definition site
  - replace `key` with `accessor`, unifying typed path access and computed value access in the same API
  - replace array-wide summary callbacks with reducer-style summaries built around `init`, `step`, and `finalize`
  - replace boolean-map selection with explicit `include` / `exclude` lists
  - adopt a normalized library-owned `CellStyle` model instead of exposing `xlsx-js-style` internals
  - wire schema group context through workbook builders as part of the new typed schema system

  Workbook engine and output changes:

  - add `createWorkbook()` for rebuilt buffered exports on the new engine
  - add `createWorkbookStream()` for real commit-based large exports with incremental sheet writing
  - implement custom OOXML serialization for worksheets, shared strings, styles, relationships, and workbook metadata
  - implement custom ZIP packaging so XLSX assembly is fully controlled in-process
  - support stream-native outputs for files, Node writable streams, web streams, and readable stream conversion
  - add stream tuning options through `memoryProfile` and string-mode controls

  Layout, styling, and feature improvements:

  - support multi-row summaries and sparse summary rows
  - support row expansion for array-valued cells and the merge planning that goes with it
  - support freeze panes and RTL sheets in both buffered and streamed exports
  - fix `tablesPerRow` layout behavior with a dedicated planner instead of post-hoc sheet mutation
  - normalize and deduplicate styles into a controlled `styles.xml` registry
  - add better width planning, row height estimation, and polished worksheet layout behavior

  Tooling, docs, and examples:

  - move the library into a Bun workspace package structure
  - migrate the docs site into the workspace and rewrite the getting-started, schema, workbook, streaming, performance, reference, and migration guides
  - add benchmark tooling for stream workloads
  - add generated example sources and workbook artifacts including the financial report and kitchen sink examples
  - add broad coverage for the planner, OOXML layer, buffered API, streamed API, and large workbook smoke tests

  Fixed issues called out during the rewrite:

  - fix large dataset performance and memory pressure by introducing a genuinely bounded stream path
  - fix broken `tablesPerRow` layout behavior
  - fix TypeScript ESM compatibility problems in the public package
  - add support for freezing rows and columns

  Migration notes:

  - replace `ExcelSchemaBuilder.create<T>()` with `createExcelSchema<T>()`
  - replace `ExcelBuilder.create()` with `createWorkbook()` and use `createWorkbookStream()` for commit-based exports
  - replace `key` with `accessor`
  - replace summary functions that consumed `rows: T[]` with reducer-style summaries
  - move column selection to `include` / `exclude`
  - update styling objects to the new normalized `CellStyle` shape, including `fill.color` instead of `fill.fgColor`

# typed-xlsx

## 6.0.2

### Patch Changes

- [#112](https://github.com/ChronicStone/typed-xlsx/pull/112) [`5649bbb`](https://github.com/ChronicStone/typed-xlsx/commit/5649bbb0b0282831025ceda3f913e966e03093d6) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Flat tables export faster and use less memory in buffered workbooks, including tables with computed values and dynamic styles, by writing rows directly into UTF-8 byte buffers. Buffered exports reuse each body cell's style when calculating row height. On runtimes with native zlib support, asynchronous exports compress large worksheets while writing rows, and streaming exports compress 512 KiB blocks during commit while keeping streaming peak RSS flat. Compressed file sizes can differ slightly due to block boundaries.

## 6.0.1

### Patch Changes

- [#111](https://github.com/ChronicStone/typed-xlsx/pull/111) [`cdd9460`](https://github.com/ChronicStone/typed-xlsx/commit/cdd9460848a54a38e216ff58c59b4d9bc691a36b) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Report tables with `autoFilter: true` keep their summary rows out of the filter: the range ends at the last data row, so Excel no longer lists the totals in the filter menu or sorts them into the data. Their summary formulas over the column (`sum`, `average`, `count`, `countA`, `min`, `max`) are written as `SUBTOTAL()`, so totals follow the reader's filter; the stored value is unchanged. Filtered tables, report and Excel tables alike, widen auto-sized columns by 3 characters so the filter button does not cover the end of the header. Badge columns with a function `accessor` type `value` in `variants` and `defaultVariant` label callbacks instead of `never`.

- [#109](https://github.com/ChronicStone/typed-xlsx/pull/109) [`e4d97d8`](https://github.com/ChronicStone/typed-xlsx/commit/e4d97d8a7c62ac1997f2f7b36df924644336fb9b) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Excel tables now show their table style's banded rows. Body cells were written with an explicit "no fill", which Excel drew on top of the table style, so banding never showed and the body rows of `TableStyleDark*` tables came out as white text on white.

## 6.0.0

### Major Changes

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`7a2049f`](https://github.com/ChronicStone/typed-xlsx/commit/7a2049fcfdce257a72338cc6aa5ebfd78ccc3eed) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Function accessors are always called as `accessor(row, ctx)`, with the row object itself and the schema context. typed-xlsx no longer reads the function's source to decide whether to pass a view with `row` and `ctx` fields, and no longer wraps rows in a Proxy. `({ row, ctx }) => …`, `({ field, ctx }) => …` and `(c) => c.ctx.x` are type errors; write `(row, ctx) => …`. See the v5 to v6 migration guide.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`43d139a`](https://github.com/ChronicStone/typed-xlsx/commit/43d139ad919c2958997336458f76e11fc434a4ab) Thanks [@ChronicStone](https://github.com/ChronicStone)! - `createWorkbook().toUint8Array()` is async and always compressed: it resolves with the file compressed by `node:zlib`, or by the Web `CompressionStream` in browsers and Workers, where 5.x stored every part uncompressed (8.5 times larger in a 5,000-row test in Chrome). `toUint8ArraySync()` keeps the synchronous build for Node, Bun and Deno and throws without `node:zlib`. `createWorkbookStream()` defaults `tempStorage` to `"memory"` where `node:fs` is missing, instead of throwing. See the v5 to v6 migration guide.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`71da45c`](https://github.com/ChronicStone/typed-xlsx/commit/71da45c5080a9f6a24bc944fe99adb2c953f0f9e) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Throw when the workbook is built, instead of writing a file Excel repairs, for a formula over 8,192 characters, a data validation formula over 255 characters, a font size outside 1 to 409, a font name over 31 characters, a `textRotation` outside 0 to 180 or 255, an `indent` outside 0 to 250, a number format over 255 characters, a column width that is negative or not finite, and a frozen pane outside the sheet. Text values over 255 characters in a formula are split with `&`, which Excel reads. See the v5 to v6 migration guide.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`c78ed21`](https://github.com/ChronicStone/typed-xlsx/commit/c78ed21a97d0f470689a6f422ff81bf3aa77d3f1) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Colors in cell styles, `dataBar`, `colorScale` and `tabColor` accept a bare hex string (`"16A34A"` or `"#16A34A"`), like charts, theme tokens and table defaults. `{ rgb: "16A34A" }` still works and is deprecated. A color literal that is not hex is a type error in a column's `style`, `headerStyle`, `dataBar` and `colorScale`. `ColorStyle` is now `string | { rgb: string }`, so code that reads `.rgb` from a style needs to handle the string form. See the v5 to v6 migration guide.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`e562c13`](https://github.com/ChronicStone/typed-xlsx/commit/e562c13f575bdf7738f7f03b836c05001d0c6eb3) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Require Node.js 22.12 or later. Node.js 20 is past end of life and is no longer tested. See the v5 to v6 migration guide.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`faf0923`](https://github.com/ChronicStone/typed-xlsx/commit/faf0923a8be4d255e7e91c06842c7b9bc211870b) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Remove the deprecated `memoryProfile` option of `createWorkbookStream()` and the `WorkbookStreamMemoryProfile` type. Use `strings`: `"balanced"` is `"auto"`, `"low-memory"` is `"inline"`, `"compact-file"` is `"shared"`. Passing `memoryProfile` throws. See the v5 to v6 migration guide.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`0aa17a5`](https://github.com/ChronicStone/typed-xlsx/commit/0aa17a5f88a0edd62b9876380c82543af455b0ae) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Excel table inputs no longer accept `title` or `render`, which Excel tables never draw (a title or `render: { groupHeaders: true }` threw when the file was built). `autoFilter` is `boolean` in report and Excel table mode alike; the report-only `{ enabled }` form is removed and throws when passed from JavaScript. See the v5 to v6 migration guide.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`c4aee43`](https://github.com/ChronicStone/typed-xlsx/commit/c4aee438d76129b90014218940c4cd7c08703f62) Thanks [@ChronicStone](https://github.com/ChronicStone)! - The validation builder returns a builder per rule kind. A list has no comparisons, only a list has `showDropDown()`, and number, date and text-length rules need exactly one comparison (`between`, `gt`, …), which takes numbers for number and text-length rules. Invalid chains such as `validation.list(["a"]).between(1, 5)` or `validation.integer().showDropDown()` are type errors. `list()` accepts `readonly` arrays. See the v5 to v6 migration guide.

### Minor Changes

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`e00bb2e`](https://github.com/ChronicStone/typed-xlsx/commit/e00bb2e871a78e62d5de8c45eaa69cf00a666411) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Add `place: { before: id }` and `place: { after: id }` to columns, to show a column next to a column, group or dynamic block declared earlier at the same level. A formula column can now sit to the left of the columns it reads: it is declared after them, so the type check and the no-cycle guarantee are unchanged, and its references point at the final positions in report and Excel table mode. Stored formula values are computed in declaration order. An unknown id is a type error that lists the ids declared so far; an id from another group throws when the column is declared.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`ec4fc31`](https://github.com/ChronicStone/typed-xlsx/commit/ec4fc31f766f615bc7563d719818c79f87743a50) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Formulas, summary formulas and validation lists can read other tables of the workbook. A schema declares the tables it reads with `.uses({ rates: ratesSchema })`; columns declared after it get `tables.rates` with column aggregates (`sum`, `average`, `count`, `min`, `max`, `countIf`, `sumIf`, `averageIf`), `lookup({ where, is, take, fallback })` written as `INDEX`/`MATCH`, and `summary(column)`. The workbook binds each name with the `tables` option of `.table()`, from tables declared earlier in the chain (`({ refs }) => ({ rates: refs.sheet("Rates").table("fx") })`), or the streamed tables themselves in `createWorkbookStream()`. TypeScript checks the columns on both sides, and the column type of each aggregate: `sum` and `average` need numbers, `min`, `max` and `count` numbers or dates (`count` is Excel's `COUNT`, which is always 0 on a text column; count rows with `countA`). Native Excel tables are read with structured references, report tables with absolute ranges, and lookups and totals store their computed value like other formulas.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`ebc7ff9`](https://github.com/ChronicStone/typed-xlsx/commit/ebc7ff908096103026cc1c88da84bd5c9e2fe8a1) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Report tables take `groupBy`: records are grouped by the value of a column, up to 7 levels, each group with a label row and, with `subtotals: true`, a copy of the summary rows over the group. Summary formulas become `SUBTOTAL()`, so the grand total does not count the subtotals and follows AutoFilter. Groups fold with Excel's outline buttons (`collapsed: true` writes them folded), can be sorted (`sort`) and can each start a printed page (`pageBreak`). Streamed tables group rows that arrive sorted, and throw when a closed group's key comes back. The theme has two new slots, `rowGroupHeader` and `rowGroupSubtotal`.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`2f0b512`](https://github.com/ChronicStone/typed-xlsx/commit/2f0b5125ed71c7631e3e5d14458da08e2e4e1585) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Add `iconSet` to numeric columns, next to `dataBar` and `colorScale`: Excel's built-in icon sets (`"3-arrows"`, `"3-traffic-lights"`, `"4-ratings"`, `"5-quarters"`, and the Excel 2010 sets `"3-stars"`, `"3-triangles"` and `"5-boxes"`), with `steps`, `unit` (`"number"`, `"percent"` or `"percentile"`), `iconOnly` and `reverse`. `steps` must have one entry fewer than the set has icons, which TypeScript checks; without `steps`, Excel's even split is used. The rule covers the body rows only, in report and Excel table mode, buffered and streamed.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`4b0cb4a`](https://github.com/ChronicStone/typed-xlsx/commit/4b0cb4ac09b24384ed82abae34791f865f49c845) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Turn off Excel's "number stored as text" warning on text columns whose values look like numbers, such as postcodes, SKUs and phone numbers: the sheet gets one `<ignoredErrors>` range per column over its body rows, in both builders and both schema modes. `errorIndicator: true` on a column keeps the warning.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`ebc7ff9`](https://github.com/ChronicStone/typed-xlsx/commit/ebc7ff908096103026cc1c88da84bd5c9e2fe8a1) Thanks [@ChronicStone](https://github.com/ChronicStone)! - The sheet's `print` options take `area`, the ids of the tables and blocks to print (written as the sheet's `Print_Area`), and `pageBreaks: { after: [...] }`, which starts a new printed page below those tables or blocks.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`25045fd`](https://github.com/ChronicStone/typed-xlsx/commit/25045fdaa794a387f5878d31761294ceb3a1fd17) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Add `.rows({ style, conditionalStyle })` to schemas, to style every body cell of a row from one place. `style` is computed at export with the same arguments as a column's `style`; `conditionalStyle` is written as one Excel rule over the whole table body, with each column reference fixed on its column (`$B2="overdue"`). A column's own `style`, `format` and `conditionalStyle` win over the row's. Zebra stripes from `rowIndex % 2` add two cell formats per column, whatever the row count. Works in report and Excel table mode, in `createWorkbook()` and `createWorkbookStream()`.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`ee32edb`](https://github.com/ChronicStone/typed-xlsx/commit/ee32edb5122c9bbff9ad0d283880b5799ff49019) Thanks [@ChronicStone](https://github.com/ChronicStone)! - New `sheet.block(id, build)` for the header and the KPIs around a sheet's tables: a logo, a title, a subtitle, label and value lines (period, filters applied) and KPI tiles. `place: { above | below | leftOf | rightOf: id }` puts a block next to a table or block declared earlier on the sheet; without it, the block takes the next layout slot like a table. A KPI is a static value or a live formula over declared tables: `refs.table("invoices")` is the same column object as `tables.x` in schema formulas, so a KPI can be `refs.table("invoices").column("total").sum()`, `column("id").countA()`, a `lookup()`, or a ratio with `fx` such as `fx.safeDiv(revenue.sum(), orders.sum())`, on the same sheet or another one, with its value stored as `formulaValues` says. A field or KPI can also be computed in TypeScript as the file is built, with `refs.table("invoices").reduce({ init, step, finalize })`, the twin of a summary row's `s.cell`: `step` gets each record as given to the table, and the cell holds the value only. Fields take the same three kinds of value as KPIs: static, formula and `reduce`. Over a native Excel table the formula uses a structured reference. Column ids, numeric columns, `place` targets and unknown options are checked by TypeScript.

  A block never changes the width of a table column: KPI tiles span the table's columns they need and wrap. `freezePane: { rows: "header" }` and `print.repeatHeaderRows` keep pointing at the first table's header, so a block above it is frozen with it and printed once; `repeatHeaderRows: { includeBlocks: true }` repeats it on every page. Six theme slots style blocks (`blockTitle`, `blockSubtitle`, `blockFieldLabel`, `blockFieldValue`, `blockKpiLabel`, `blockKpiValue`), and `theme` and `style` override them per block.

  `createWorkbookStream()` supports blocks too, written when the workbook is finalized: `sheet.block(id, { … })` with values from the table handle, `sales.column("revenue").sum()` or `sales.reduce({ init, step })`, declared before rows are committed to that table; `reduce` steps the rows as they are committed, so one streamed block can mix formulas and values computed in TypeScript. Blocks are part of `typed-xlsx/core`.

  Bundle size (a `createExcelSchema` + `createWorkbook()` + `toBlob()` bundle, `bun build --minify` with Bun 1.4.4, `gzip -9`): blocks add 19.8 kB (7.0 kB gzip). With every 6.0 change, `typed-xlsx` is 283.6 kB (92.2 kB gzip), from 215.7 kB (69.3 kB) in 5.4.1, and `typed-xlsx/core` 227.3 kB (73.8 kB gzip), from 159.2 kB (50.7 kB).

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`fdea387`](https://github.com/ChronicStone/typed-xlsx/commit/fdea38797d170ec70f04542391786123547f4dae) Thanks [@ChronicStone](https://github.com/ChronicStone)! - `.sheet(name, { place: { before: "Data" } })` shows the sheet's tab right before another sheet (`after` right after it), so a summary declared after the data it reads can be the first tab. In `createWorkbook()` it takes a sheet declared earlier in the chain; in `createWorkbookStream()` it takes the sheet's handle or its name. Columns, blocks and sheets all use `place` to sit next to something.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`93a35b8`](https://github.com/ChronicStone/typed-xlsx/commit/93a35b8c04f90f3f2c06ec04019e1b4f06c7b77d) Thanks [@ChronicStone](https://github.com/ChronicStone)! - A `groupBy` level takes `subtotalLabel`, a string or `({ key, count, level, ctx }) => string`, for the text of its subtotal rows: `` subtotalLabel: ({ key }) => `${key} total` ``. It replaces the summary row's `s.label()` cells in that level's subtotal rows; when the summary row has none, it goes in the row's first visible cell if that cell is empty. The grand total row keeps the schema's label, and a summary formula that reads a relabelled cell with `refs.summary(id)` gets the text the cell shows. Streamed tables get `count` too, since subtotal rows are written after the group's rows.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`ec4fc31`](https://github.com/ChronicStone/typed-xlsx/commit/ec4fc31f766f615bc7563d719818c79f87743a50) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Summary formulas get `refs.summary(id)`, the summary cell of an earlier column in the same summary row: `s.formula(({ refs, fx }) => fx.safeDiv(refs.summary("profit"), refs.summary("revenue")))`.

  The summary it reads gets its value even when `place` shows that column after the one reading it.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`02df9d0`](https://github.com/ChronicStone/typed-xlsx/commit/02df9d08731e324251b802c72f3a43eec28c3b80) Thanks [@ChronicStone](https://github.com/ChronicStone)! - A summary reducer's `step` now receives the table context as a fourth argument: `step: (acc, row, rowIndex, { ctx }) => …`, the same `{ ctx }` that `finalize` already gets. A subtotal can weight each record by a value that is not on the row without reading it from a module variable.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`ec4fc31`](https://github.com/ChronicStone/typed-xlsx/commit/ec4fc31f766f615bc7563d719818c79f87743a50) Thanks [@ChronicStone](https://github.com/ChronicStone)! - `validation.list()` takes a column of another table (`v.list(tables.categories.column("name"))`), and `.error()` takes `{ style: "stop" | "warning" | "information", title, message }`: `"warning"` and `"information"` let the reader keep a rejected value.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`937392a`](https://github.com/ChronicStone/typed-xlsx/commit/937392a9f15794181c02abeb6092319baa5f1c78) Thanks [@ChronicStone](https://github.com/ChronicStone)! - New `typed-xlsx/encrypt` entry: `encryptWorkbook(source, { password })` encrypts a finished .xlsx file so that Excel asks for the password before opening it. It writes ECMA-376 Agile Encryption (AES-256-CBC, SHA-512 with 100,000 rounds, HMAC integrity check) in a compound file, using only Web Crypto, so it runs in Node 22.12+, Bun, Deno, Workers and browsers on https pages. The source can be a `Uint8Array`, an `ArrayBuffer`, a `Blob` or a `ReadableStream`, such as the stream builder's `toReadableStream()`. The whole file is held in memory while it is encrypted, and deriving the key takes about 0.7 s. Passwords are 1 to 255 characters, as in Excel. Files were checked in Excel 16 for Mac, LibreOffice and msoffcrypto-tool. The `typed-xlsx` and `typed-xlsx/core` bundles are unchanged.

### Patch Changes

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`04f575a`](https://github.com/ChronicStone/typed-xlsx/commit/04f575adf3bf12712d4220d0038b3426b92b2371) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Sheet blocks write only in visible columns. A block's column count, whether it comes from its content, its `width`, or the table it sits above or below, counts visible columns: every title, field and KPI starts in a visible column, a tile's span counts visible columns only, a merged cell may run over the hidden columns between them, and the logo goes in the first visible column. A block above or below a table spans the table's visible columns. A block over hidden columns of a table without being placed against it takes as many visible columns as it needs, skipping the hidden ones. A block placed above or below a table whose columns are all hidden throws, naming the block and the table. Before, a KPI or field that landed in a hidden column did not show.

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`1382f95`](https://github.com/ChronicStone/typed-xlsx/commit/1382f953c7a4dfc6ab51d9f6ca7f614755d84ed2) Thanks [@ChronicStone](https://github.com/ChronicStone)! - COUNTIF, SUMIF and AVERAGEIF store their value for criteria such as "P-2611", "INV-2026-001" or "SKU-12". Before, any text with a digit next to `-`, `/`, `:` or `.` was taken as a possible date, and the formula stored no value. Now text is a possible date only when it has a digit next to one of those separators or a space, and no letters other than month names and, right after a digit, am/pm. Month names count in English, French, German, Spanish, Italian, Portuguese and Dutch, ignoring case and accents, as any start of 3 letters or more of the full name ("janv", "févr", "Mär", "dez", "ene", "gen", "okt") or Dutch "mrt". So "Jan-26", "5 Jan", "5-janv", "3-Dez", "1-2" and "12:30 pm" still store no value, and so does a code that reads as a month, such as "MAR-12".

- [#107](https://github.com/ChronicStone/typed-xlsx/pull/107) [`5142703`](https://github.com/ChronicStone/typed-xlsx/commit/5142703f28cf6d2a2f6852d88e9e8f2baf43c927) Thanks [@ChronicStone](https://github.com/ChronicStone)! - A rule built with the standalone `validation()` or `conditionalStyle()` helper and no type arguments now fits any schema. It used to fail to type-check in a schema without column groups or with a schema context, which forced `validation<string, never, unknown>()`.

## 5.4.1

### Patch Changes

- [#104](https://github.com/ChronicStone/typed-xlsx/pull/104) [`19fa633`](https://github.com/ChronicStone/typed-xlsx/commit/19fa633a0fd3eea9a393a3fb775e3e7feccb3d11) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Chart value axes without a `format` are written with the number format their source columns share (or the pivot value's format for pivot charts), instead of `General` linked to the source. Excel could show a linked axis as `$250000,0` instead of `$250 000` on a file's first open. The series caches carry the same format.

- [#105](https://github.com/ChronicStone/typed-xlsx/pull/105) [`7d83239`](https://github.com/ChronicStone/typed-xlsx/commit/7d83239802dd5a9b06ba033a0e3b4482e14af385) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Correct the package README: formula cells store their computed value since 5.4.0 (`formulaValues`), and the package description names browsers and edge workers.

- [#104](https://github.com/ChronicStone/typed-xlsx/pull/104) [`55bcf61`](https://github.com/ChronicStone/typed-xlsx/commit/55bcf61e03ecbc2785d1475ef15341f449037e42) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Workbooks that call functions newer than Excel 2007 (`IFNA`, `XLOOKUP`, `STDEV.S`, `IMAGE`, …) now declare each one as a hidden `_xlfn.` defined name, as Excel does when it saves. Without them, Excel offered to repair a file where such a formula reads a cell whose own formula uses one, for example an `fx.ifNa()` column read by another `fx.ifNa()` column, and the repair removed those formulas. In streamed workbooks, `xl/workbook.xml` is now the last part of the archive, written once the worksheets are.

- [#104](https://github.com/ChronicStone/typed-xlsx/pull/104) [`cb765b5`](https://github.com/ChronicStone/typed-xlsx/commit/cb765b5904d07aff9d2c7bb2e35906133c74abdf) Thanks [@ChronicStone](https://github.com/ChronicStone)! - A hyperlink target longer than 255 characters is no longer written as a `HYPERLINK()` formula, which Excel shows as `#VALUE!`: `as: "formula"` throws naming the sheet, column and row, and `as: "auto"` writes a cell hyperlink as before (it throws only if the sheet has no cell hyperlink left). Any target longer than 2,079 characters, Excel's limit for a hyperlink address, throws when the file is built.

- [#104](https://github.com/ChronicStone/typed-xlsx/pull/104) [`2182864`](https://github.com/ChronicStone/typed-xlsx/commit/21828642a7e13b9df552aa2986c301e2389d623b) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Sheet protection options that allow an action now work. `sort`, `autoFilter`, `formatCells`, `formatColumns`, `formatRows`, `insertColumns`, `insertRows`, `insertHyperlinks`, `deleteColumns`, `deleteRows` and `pivotTables` set to `true` were never written to the file, so Excel kept these actions locked. They are now written as `0`, which is how Excel marks an allowed action.

- [#104](https://github.com/ChronicStone/typed-xlsx/pull/104) [`101fd22`](https://github.com/ChronicStone/typed-xlsx/commit/101fd22322f3553c0a30068348042d0b089dec87) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Sparklines without a theme or a `style` color are written with the default theme's colors (series, negative, markers, first, last, high, low, axis). Before, Excel drew no column or win/loss sparkline without a series color.

- [#104](https://github.com/ChronicStone/typed-xlsx/pull/104) [`37c4a8b`](https://github.com/ChronicStone/typed-xlsx/commit/37c4a8b094a6f2674bd0c8e7a710bb5c77c5b65f) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Column auto widths include summary rows and Excel table totals cells: their stored values in their number format, bold, and with their padding indent. An average of whole numbers in a General column (3.333333333) no longer shows `#########` in Excel. No number format is added to summaries; set `format` on the summary or the column to round them.

## 5.4.0

### Minor Changes

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`11821fd`](https://github.com/ChronicStone/typed-xlsx/commit/11821fd07b63ed65c4cf8d32432678ead83027fa) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Function accessors can take the schema context as a second argument: `accessor: (row, ctx) => row.amount * ctx.fxRate`. What changed from 5.3.0:

  - An accessor that declares a second parameter (`(row, ctx) => …`, `({ amount }, ctx) => …`) gets the context there. A one-parameter accessor is still called with one argument, so `(row, sep = "-") => …` keeps its default.
  - `(row, ctx) => …` and other accessors with two or more parameters that do not destructure the first one now get the row object itself as the first argument, not the field view.
  - An accessor that reads `.row` or `.ctx` from its first argument without destructuring it, such as `(c) => c.amount * c.ctx.fxRate`, now gets the row's fields plus `row` and `ctx` instead of the row, where it read `undefined`. A row's own `row` or `ctx` field still wins there. The check ignores strings and comments, and counts an inner function's parameter of the same name.

  Unchanged: one-parameter accessors that neither destructure nor read `.row`/`.ctx` get the row object, and destructuring accessors get the field view. Accessors with no declared parameter (`(...args) => …`) and bound functions get the same first argument as in 5.3.0 (a bound function with one parameter gets the row, others the view); when they do not declare exactly one parameter they now also get the context as the second argument.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`640f7e2`](https://github.com/ChronicStone/typed-xlsx/commit/640f7e20365a85455b2dbf2b6d7097a4ee010556) Thanks [@ChronicStone](https://github.com/ChronicStone)! - New `typed-xlsx/core` entry: `createExcelSchema`, `defineColumns` and a `createWorkbook()` without charts, pivot tables and sparkline columns, so a browser bundle that imports it leaves their code out. A minimal `createExcelSchema` + `createWorkbook()` + `toBlob()` bundle (esbuild 0.27, minified) measures 154.7 kB (50.2 kB gzip) from `typed-xlsx/core` and 209.3 kB (68.4 kB) from `typed-xlsx`. Its sheets have no `chart()` or `pivot()`, and a sparkline column throws with a message naming `typed-xlsx`. The file it writes is identical to the one from `typed-xlsx`. From `typed-xlsx`, the same bundle is 13% larger than with 5.3.0 (184.7 kB, 59.3 kB gzip), from this release's new features: stored formula values, data bars and color scales, time zones, document properties and `HYPERLINK()` links.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`d349562`](https://github.com/ChronicStone/typed-xlsx/commit/d349562905f9f669baca63ff97e13ee15b82c17c) Thanks [@ChronicStone](https://github.com/ChronicStone)! - New column options `dataBar` and `colorScale` write Excel's native data bars and color scales over a numeric column's data rows, in report and Excel-table schemas and in both `createWorkbook` and `createWorkbookStream`.

  - `dataBar`: `color`, `negativeColor`, fixed `min` and `max`, `gradient` (solid by default) and `barOnly`. Written in the Excel 2010 form (solid fill, negative bars in their own color, an axis) with the Excel 2007 rule as fallback.
  - `colorScale`: two or three colors, Excel's presets (`"red-yellow-green"`, `"white-green"`…), fixed `min`, `mid` and `max`.
  - Only columns whose cells hold numbers accept them. An accessor or formula whose value is not a number gets a type error on the key; a column whose `transform` produces a non-number throws when its rows are planned, naming the column. Invalid bounds throw when the column is declared.
  - Title, header, summary and totals rows are not covered. A column's `conditionalStyle` rules come first, then the color scale, then the data bar.
  - Six new theme tokens (`dataBar`, `dataBarNegative`, `dataBarAxis`, `colorScaleLow`, `colorScaleMid`, `colorScaleHigh`) default to Excel's colors, and table `defaults` take `dataBar` and `colorScale` colors.

  Icon sets and a single scale shared across a dynamic block are not included.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`6d71407`](https://github.com/ChronicStone/typed-xlsx/commit/6d714072204424c8f2c076668d4a6a33dee22f3e) Thanks [@ChronicStone](https://github.com/ChronicStone)! - The bundled declarations no longer need `@types/node`. `toBuffer()` is typed as Node's `Buffer` when `@types/node` is loaded and as `Uint8Array` otherwise; `pipeToNode()` accepts any Node writable (exported as `NodeWritableLike`); `toNodeReadable()` still returns `NodeJS.ReadableStream`, declared as an empty interface when Node types are absent. Browser projects with `skipLibCheck: false` and no Node types now compile.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`9c21f8c`](https://github.com/ChronicStone/typed-xlsx/commit/9c21f8cda541a063f46625901bf05e0376f5440d) Thanks [@ChronicStone](https://github.com/ChronicStone)! - An Excel table with no rows now keeps one blank body row under its header, in both `createWorkbook` and `createWorkbookStream`. A table needs at least one body row: before, LibreOffice dropped the table when opening the file, and its totals row showed `#NAME?`. Tables and pivots placed below it move down one row.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`1d527b2`](https://github.com/ChronicStone/typed-xlsx/commit/1d527b2bb24061448ab55ebe2c93b05a9047645b) Thanks [@ChronicStone](https://github.com/ChronicStone)! - `freezePane: { rows: "header" }` freezes every row down to the header of the sheet's first table: its title, group header rows and header row. With a titled table, `rows: 1` froze the title only; `"header"` freezes below the header. It combines with `columns`, and works in both builders.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`c89855c`](https://github.com/ChronicStone/typed-xlsx/commit/c89855ca8d55fb1e16e1dad6e0a87270d66b6e1f) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Columns and column groups accept `hidden: true`. The column is written as usual (formulas, filters, summaries, charts and pivots still read it) and hidden in Excel with `<col hidden="1">`. When tables stacked on one sheet share a worksheet column, it is hidden only if every table hides it.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`06f5ef7`](https://github.com/ChronicStone/typed-xlsx/commit/06f5ef7f4fc6dd3d2a256e8d3460824fee545267) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Hyperlinks take `as: "auto" | "link" | "formula"`, on a hyperlink object or a `type: "hyperlink"` column, in both builders. With the default `"auto"`, a sheet gets worksheet hyperlinks up to Excel's limit of 65,530, counted across its tables, and later links become `HYPERLINK("<target>", <value>)` formula cells with the value cached. Before, every link was written as a worksheet hyperlink, and Excel reported a sheet with more than 65,530 of them as damaged. `"link"` throws at the 65,531st link on a sheet, naming the sheet and column; `"formula"` always writes the formula.

  A formula link has no tooltip (`"formula"` with a `tooltip` throws when the schema is built), shows rich text as plain text, and throws when the formula would pass 8,192 characters; targets longer than 255 characters are split with `&`. In a stream, formula links keep nothing in memory: 1,000,000 rows with one link column peak at 472 MiB instead of 2,322 MiB. Files with 65,530 links or fewer per sheet are unchanged.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`87803b5`](https://github.com/ChronicStone/typed-xlsx/commit/87803b5f1dc8e2c8884f95a79bf2b6152d65b49d) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Auto-sized number columns now take the width of the number as it is displayed. A currency or thousands format such as `#,##0.00 "EUR"` was measured from the bare number and showed `###`; a short format such as `0.00` on `0.1 + 0.2` made the column far too wide. Chinese, Japanese and Korean characters now count as two characters wide, and `bigint` values are measured instead of counting as empty.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`ce9fcee`](https://github.com/ChronicStone/typed-xlsx/commit/ce9fcee45c71e54230cde7865ea40d393143ab2c) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Packaging: `package.json` declares `"engines": { "node": "^20.19.0 || >=22.12.0" }`, so Node 18, Node 20 before 20.19 and Node 22 before 22.12 are no longer supported (they cannot `require()` the ESM build). It also declares `"sideEffects": false` and adds `require` type declarations (`build/index.d.cts`). CommonJS projects compiled with `module: node16` or `node18` no longer fail with TS1479; at runtime they load the ESM build through `require()`. Module-level setup (built-in themes, lookup sets) is marked pure and the CRC table is built on first use, so a bundle that imports only `createExcelSchema` drops from 21.1 kB to 20.1 kB minified (esbuild 0.27).

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`8735908`](https://github.com/ChronicStone/typed-xlsx/commit/8735908b5391f002e2facee44ec37f61e221b6ab) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Formula cells in report tables now store the value typed-xlsx computes at export time, as Excel tables already did. File previews (Quick Look, Gmail, Outlook, Google Drive) and readers that do not recalculate (pandas, openpyxl with `data_only=True`) now show numbers instead of empty cells. Excel recalculates on open, as before.

  - Covers report formula columns and summary formulas over a column (`s.formula("sum")`, `column.cells().sum()` inside `fx`), in `createWorkbook` and `createWorkbookStream`.
  - A value is stored only when it is certain to equal Excel's. Division by zero, `MOD` by zero and `AVERAGE` of no numbers are stored as `#DIV/0!` error cells, and `IFERROR` over them gets its fallback. `fx.call`, `fx.text`, `TODAY`, criteria functions, row-aware summaries (`column.rows()`), formulas that read one of these, and formulas that read a column declared after them store no value.
  - New workbook option `formulaValues`: `"all"` (default) or `"excel-table"`, which stores values in Excel tables only, as before. Measured on 100,000 rows with 2 formula columns out of 7 and one summary formula, `"all"` made the file 22% larger and the export about 16% slower (CPU time) in both builders. Schemas without formulas are unaffected.
  - Report formula columns are now sized from their stored values, like other columns.
  - Fixes: an Excel-table totals row no longer stores a total that skipped formula cells with no stored value, and a formula reading a column placed after it (possible without type checks) no longer stores 0, in Excel tables too.

  The default is `"all"`: the cost is limited to formula cells and opting out takes one option, while empty previews affected every report with formulas.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`548377a`](https://github.com/ChronicStone/typed-xlsx/commit/548377a3dc70d8c2b9d62791c2fa8335195313ca) Thanks [@ChronicStone](https://github.com/ChronicStone)! - `createWorkbookStream()` returns a workbook that supports `await using`. Leaving the scope before an output method has started (for example because a commit threw) removes the temporary spool folder, like `dispose()`. Once an output method has started, leaving the scope does nothing and the output cleans up when it finishes or fails, so returning `new Response(workbook.toReadableStream())` from inside the scope is safe. The method is added only in runtimes that have `Symbol.asyncDispose`, and typed only when the TypeScript lib declares it. As plain JavaScript, `await using` parses on Node.js 24+, Bun and Deno only; compiled TypeScript (a `target` below `esnext`) runs on Node.js 20 and 22 too.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`06f5ef7`](https://github.com/ChronicStone/typed-xlsx/commit/06f5ef7f4fc6dd3d2a256e8d3460824fee545267) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Streams now default to `strings: "auto"`, which shares strings through `sharedStrings.xml` until the table holds 65,536 distinct strings or 4,194,304 characters, then writes new strings inline while strings already in the table stay shared. Before, the default kept every distinct string in memory until the end: on 1,000,000 rows × 6 columns with four unique strings per row, peak memory drops from 821 MiB to 260 MiB and the file from 37.6 MiB to 34.6 MiB (Node 26, median of 5 runs of `node scripts/benchmark-stream-strings.ts` in `packages/benchmark`). Below the limits the file is unchanged. Pass `strings: "shared"` to keep the old behavior.

  `memoryProfile` is deprecated: `"balanced"` is `strings: "auto"`, `"low-memory"` is `strings: "inline"` and `"compact-file"` is `strings: "shared"`.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`7d8839d`](https://github.com/ChronicStone/typed-xlsx/commit/7d8839d22d53801c7cb5234b4b7858938ff6dfb7) Thanks [@ChronicStone](https://github.com/ChronicStone)! - An Excel table's totals row now shows its values in the column's number format, including a format set with `format` (before, only `style.numFmt` was used, so a date column's `max` total showed `46024`). A `count` or `countNums` total is a number of cells, so it gets no number format. Its stored value now also counts formula cells that show `""`, as Excel's `SUBTOTAL(103, …)` does.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`f00d684`](https://github.com/ChronicStone/typed-xlsx/commit/f00d684135cae3ecd129f3cdd2fc4c4fc5e2ea47) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Excel table totals-row formulas now work when a header contains `[`, `]`, `#` or `'`, such as `Price [USD]`, `Order [#1](https://github.com/ChronicStone/typed-xlsx/issues/1)` or `Q1'26`. These characters are escaped with `'` as in calculated columns, and the formula names the table (`SUBTOTAL(109,orders[Amount])`), as Excel stores it. Before, LibreOffice showed `Err:508` or `Err:507` in those totals.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`022eff3`](https://github.com/ChronicStone/typed-xlsx/commit/022eff3d3bc1b85bb4eac521762345119b874fab) Thanks [@ChronicStone](https://github.com/ChronicStone)! - New `timeZone` option on `createWorkbook()`, `createWorkbookStream()` and on columns: `"utc"` (default, unchanged output), `"local"`, or an IANA name such as `"Europe/Paris"`. A `Date` built in local time, such as `new Date(2026, 2, 14)` or a `pg`/`mysql2` DATE value, was written a day early east of UTC; with `timeZone: "local"` it is written as that day. The conversion applies to cell values, auto width, summary cells, totals, pivot date groups, charts and data validation date bounds. An unknown zone name throws when the workbook is created.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`1b3b565`](https://github.com/ChronicStone/typed-xlsx/commit/1b3b565500a2c5ce384b46a12df8840a41986504) Thanks [@ChronicStone](https://github.com/ChronicStone)! - New `properties` option on `createWorkbook()` and `createWorkbookStream()`: `title`, `subject`, `author`, `keywords`, `description`, `category`, `company`, `created` and `modified`, written to `docProps/core.xml` and `docProps/app.xml` and shown in Excel's File > Info. Without it, output is unchanged.

### Patch Changes

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`c58c233`](https://github.com/ChronicStone/typed-xlsx/commit/c58c233845f7feb9492a7829ae35c83421eea61a) Thanks [@ChronicStone](https://github.com/ChronicStone)! - `createWorkbook().writeToFile()` creates missing parent folders and writes through a temporary file renamed on success, like the stream builder. A failed write no longer leaves a truncated file or replaces the previous one; before, a missing folder failed with `ENOENT`.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`cacba05`](https://github.com/ChronicStone/typed-xlsx/commit/cacba05fd50f1cdab21b33b8dfb433f9459e64b9) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Writing a workbook now throws a clear error instead of producing a file Excel repairs or rejects when:

  - it needs more than 65,490 cell formats, Excel's limit. This happens with a style function that returns a new style for most rows, such as one fill colour per row on a large table. The error names the column.
  - it has no sheet (`createWorkbook().toUint8Array()`, or a stream workbook finalized with no sheet).

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`1360d6f`](https://github.com/ChronicStone/typed-xlsx/commit/1360d6fd8b1fd49f5a9c13e64b61a5bc6a89c7ea) Thanks [@ChronicStone](https://github.com/ChronicStone)! - The package `homepage` and the agent skill now link to https://typed-xlsx.chronicstone.dev instead of the old `typed-xlsx.vercel.app` address.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`3507325`](https://github.com/ChronicStone/typed-xlsx/commit/3507325a272e14c576a00bac8def7dc8ce85e86e) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Conditional styles that combine a number format or alignment with a fill or border now write their parts in the order the file format requires (font, number format, fill, alignment, border). The old order (font, fill, border, number format, alignment) could make Excel repair the styles of the file.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`0b61ce6`](https://github.com/ChronicStone/typed-xlsx/commit/0b61ce6b84c9b62b1c0c0db79fb4f5f7e517032a) Thanks [@ChronicStone](https://github.com/ChronicStone)! - A conditional style's number format (`conditionalStyle` with `numFmt`) is now written with its own custom format id, shared with cell formats, instead of id 0, which is Excel's built-in General format. Excel could show the matching cells with the General format.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`60c252e`](https://github.com/ChronicStone/typed-xlsx/commit/60c252e32c59ae0048da5ab6a94ddcc1cb7208eb) Thanks [@ChronicStone](https://github.com/ChronicStone)! - URL image columns (`type: "image", source: "url"`) now write `_xlfn.IMAGE(...)`, the name Excel stores for this newer function, like `fx.call("IMAGE", ...)` already did. Written as `IMAGE(...)`, the cell could show `#NAME?` until it was edited.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`e3a05db`](https://github.com/ChronicStone/typed-xlsx/commit/e3a05dbb6650cbe4c94b65af3cfb65c0767b5222) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Pivot values now use the number format a source column sets with `format`, as they already did with `style.numFmt`. A column declared with `format: "$#,##0.00"` gave a pivot "Sum of" field with no number format.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`a3efcce`](https://github.com/ChronicStone/typed-xlsx/commit/a3efcce1ded61ca197edf4668afebe0e68cd91e7) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Pivot date fields such as `rows: [{ field: "orderedAt", by: ["year", "quarter"] }]` now type-check with TypeScript 5.7 to 5.9. Those versions inferred the `{ field, by }` object as something other than an object and reported it as an unknown column; TypeScript 6 and later were not affected. A field that is not a date column is still rejected.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`06f5ef7`](https://github.com/ChronicStone/typed-xlsx/commit/06f5ef7f4fc6dd3d2a256e8d3460824fee545267) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Faster writing, with the same output. Stream rows no longer build hyperlink and image arrays when no column uses them, `<row>` and formula cells are written without building attribute objects, and ZIP checksums use `zlib.crc32` on Node 20.15 / 22.2 and later (browsers keep the JavaScript version). Measured against 5.3.0 with the benchmark package (medians of 5 runs on one machine): the 200,000-row stream (`scripts/benchmark-stream-throughput.ts --rows 200000`) goes from 1,864 ms to 1,587 ms on Bun and from 2,942 ms to 2,110 ms on Node 26, where committing rows takes 38% less time. The 50,000-row buffered export (`scripts/benchmark-buffered.ts`) stays at about 320 ms while it now also stores formula values.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`8412df6`](https://github.com/ChronicStone/typed-xlsx/commit/8412df6475f026dcdbc69ea851a0b663b936c5e6) Thanks [@ChronicStone](https://github.com/ChronicStone)! - A `bigint` larger than `Number.MAX_SAFE_INTEGER` is now written as its exact digits in `createWorkbookStream`. With `strings: "inline"` the cell pointed at a shared-string table that did not exist, and a summary cell with such a value showed another string of the sheet. The cell is also padded and sized as the text it is written as.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`9182d31`](https://github.com/ChronicStone/typed-xlsx/commit/9182d3176b42016d26177284d227448e42075afb) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Summary conditional styles no longer change text that contains `A1`. `cell.current().eq("Tier A1")` on a summary in B3 was written as `(B3="Tier B3")`; it is now `(B3="Tier A1")`.

- [#102](https://github.com/ChronicStone/typed-xlsx/pull/102) [`8d77e84`](https://github.com/ChronicStone/typed-xlsx/commit/8d77e8419bbe48b5b3487bb29f5e1955b4a87f80) Thanks [@ChronicStone](https://github.com/ChronicStone)! - Streamed workbooks larger than 4 GiB are now written as ZIP64 archives. Before, offsets past 4 GiB were cut to 32 bits and the file could not be opened. A single part (one sheet's XML) still has to stay under 4 GiB before compression: a larger one now throws an error naming the part, where it used to record a wrong size without warning. `createWorkbook()`, which builds the file in memory, throws past 4 GiB instead.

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

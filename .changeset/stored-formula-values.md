---
"typed-xlsx": minor
---

Formula cells in report tables now store the value typed-xlsx computes at export time, as Excel tables already did. File previews (Quick Look, Gmail, Outlook, Google Drive) and readers that do not recalculate (pandas, openpyxl with `data_only=True`) now show numbers instead of empty cells. Excel recalculates on open, as before.

- Covers report formula columns and summary formulas over a column (`s.formula("sum")`, `column.cells().sum()` inside `fx`), in `createWorkbook` and `createWorkbookStream`.
- A value is stored only when it is certain to equal Excel's. Division by zero, `MOD` by zero and `AVERAGE` of no numbers are stored as `#DIV/0!` error cells, and `IFERROR` over them gets its fallback. `fx.call`, `fx.text`, `TODAY`, criteria functions, row-aware summaries (`column.rows()`), formulas that read one of these, and formulas that read a column declared after them store no value.
- New workbook option `formulaValues`: `"all"` (default) or `"excel-table"`, which stores values in Excel tables only, as before. Measured on 100,000 rows with 2 formula columns out of 7 and one summary formula, `"all"` made the file 22% larger and the export about 16% slower (CPU time) in both builders. Schemas without formulas are unaffected.
- Report formula columns are now sized from their stored values, like other columns.
- Fixes: an Excel-table totals row no longer stores a total that skipped formula cells with no stored value, and a formula reading a column placed after it (possible without type checks) no longer stores 0, in Excel tables too.

The default is `"all"`: the cost is limited to formula cells and opting out takes one option, while empty previews affected every report with formulas.

---
"typed-xlsx": patch
---

Workbooks that call functions newer than Excel 2007 (`IFNA`, `XLOOKUP`, `STDEV.S`, `IMAGE`, …) now declare each one as a hidden `_xlfn.` defined name, as Excel does when it saves. Without them, Excel offered to repair a file where such a formula reads a cell whose own formula uses one, for example a `lookup()` with a `fallback` read by another `lookup()` column, and the repair removed those formulas. In streamed workbooks, `xl/workbook.xml` is now the last part of the archive, written once the worksheets are.

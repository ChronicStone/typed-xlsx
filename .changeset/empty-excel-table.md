---
"typed-xlsx": patch
---

An Excel table with no rows now keeps one blank body row under its header, in both `createWorkbook` and `createWorkbookStream`. A table needs at least one body row: before, LibreOffice dropped the table when opening the file, and its totals row showed `#NAME?`. Tables and pivots placed below it move down one row.

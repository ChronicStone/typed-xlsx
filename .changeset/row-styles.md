---
"typed-xlsx": minor
---

Add `.rows({ style, conditionalStyle })` to schemas, to style every body cell of a row from one place. `style` is computed at export with the same arguments as a column's `style`; `conditionalStyle` is written as one Excel rule over the whole table body, with each column reference fixed on its column (`$B2="overdue"`). A column's own `style`, `format` and `conditionalStyle` win over the row's. Zebra stripes from `rowIndex % 2` add two cell formats per column, whatever the row count. Works in report and Excel table mode, in `createWorkbook()` and `createWorkbookStream()`.

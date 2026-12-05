---
"typed-xlsx": patch
---

Writing a workbook now throws a clear error instead of producing a file Excel repairs or rejects when:

- it needs more than 65,490 cell formats, Excel's limit. This happens with a style function that returns a new style for most rows, such as one fill colour per row on a large table. The error names the column.
- it has no sheet (`createWorkbook().toUint8Array()`, or a stream workbook finalized with no sheet).

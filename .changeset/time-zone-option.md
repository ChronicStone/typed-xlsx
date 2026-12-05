---
"typed-xlsx": minor
---

New `timeZone` option on `createWorkbook()`, `createWorkbookStream()` and on columns: `"utc"` (default, unchanged output), `"local"`, or an IANA name such as `"Europe/Paris"`. A `Date` built in local time, such as `new Date(2026, 2, 14)` or a `pg`/`mysql2` DATE value, was written a day early east of UTC; with `timeZone: "local"` it is written as that day. The conversion applies to cell values, auto width, summary cells, totals, pivot date groups, charts and data validation date bounds. An unknown zone name throws when the workbook is created.

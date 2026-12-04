---
"typed-xlsx": patch
---

Rows are no longer written taller than 409 points, Excel's limit. A wrapped cell with hundreds of lines, or a table `rowHeight` over 409, used to give a row height Excel rejects; such rows are now 409 points tall in both builders.

With side-by-side tables (`tablesPerRow`), `createWorkbook()` now makes a shared row as tall as the tallest table needs, like the streaming builder. A title, group header, header, summary or totals row used to reset the row to the default height when it was written after a taller row of the table beside it, cutting off wrapped text or images.

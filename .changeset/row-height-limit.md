---
"typed-xlsx": patch
---

Rows are no longer written taller than 409 points, Excel's limit. A wrapped cell with hundreds of lines, or a table `rowHeight` over 409, used to give a row height Excel rejects; such rows are now 409 points tall in both builders.

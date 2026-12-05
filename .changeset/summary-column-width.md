---
"typed-xlsx": patch
---

Column auto widths include summary rows and Excel table totals cells: their stored values in their number format, bold, and with their padding indent. An average of whole numbers in a General column (3.333333333) no longer shows `#########` in Excel. No number format is added to summaries; set `format` on the summary or the column to round them.

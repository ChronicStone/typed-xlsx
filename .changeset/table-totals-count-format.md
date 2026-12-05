---
"typed-xlsx": minor
---

An Excel table's totals row now shows its values in the column's number format, including a format set with `format` (before, only `style.numFmt` was used, so a date column's `max` total showed `46024`). A `count` or `countNums` total is a number of cells, so it gets no number format. Its stored value now also counts formula cells that show `""`, as Excel's `SUBTOTAL(103, …)` does.

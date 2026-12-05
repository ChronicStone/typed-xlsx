---
"typed-xlsx": patch
---

Pivot values now use the number format a source column sets with `format`, as they already did with `style.numFmt`. A column declared with `format: "$#,##0.00"` gave a pivot "Sum of" field with no number format.

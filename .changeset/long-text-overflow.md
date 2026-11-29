---
"typed-xlsx": minor
---

Add a `textOverflow: "truncate"` workbook option that cuts text over Excel's 32,767-character cell limit to 32,767 characters ending with `…`, instead of throwing (`"error"` stays the default).

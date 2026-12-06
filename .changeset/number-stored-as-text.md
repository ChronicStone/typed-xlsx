---
"typed-xlsx": minor
---

Turn off Excel's "number stored as text" warning on text columns whose values look like numbers, such as postcodes, SKUs and phone numbers: the sheet gets one `<ignoredErrors>` range per column over its body rows, in both builders and both schema modes. `errorIndicator: true` on a column keeps the warning.

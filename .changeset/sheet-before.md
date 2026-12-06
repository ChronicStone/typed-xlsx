---
"typed-xlsx": minor
---

`.sheet(name, { before: "Data" })` shows the sheet's tab before another sheet, so a summary declared after the data it reads can be the first tab. In `createWorkbook()` it takes a sheet declared earlier in the chain.

---
"typed-xlsx": minor
---

`.sheet(name, { place: { before: "Data" } })` shows the sheet's tab right before another sheet (`after` right after it), so a summary declared after the data it reads can be the first tab. In `createWorkbook()` it takes a sheet declared earlier in the chain; in `createWorkbookStream()` it takes the sheet's handle or its name. Columns, blocks and sheets all use `place` to sit next to something.

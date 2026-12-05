---
"typed-xlsx": minor
---

`freezePane: { rows: "header" }` freezes every row down to the header of the sheet's first table: its title, group header rows and header row. With a titled table, `rows: 1` froze the title only; `"header"` freezes below the header. It combines with `columns`, and works in both builders.

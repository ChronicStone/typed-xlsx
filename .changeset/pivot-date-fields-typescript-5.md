---
"typed-xlsx": patch
---

Pivot date fields such as `rows: [{ field: "orderedAt", by: ["year", "quarter"] }]` now type-check with TypeScript 5.7 to 5.9. Those versions inferred the `{ field, by }` object as something other than an object and reported it as an unknown column; TypeScript 6 and later were not affected. A field that is not a date column is still rejected.

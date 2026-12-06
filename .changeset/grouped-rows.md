---
"typed-xlsx": minor
---

Report tables take `groupBy`: records are grouped by the value of a column, up to 7 levels, each group with a label row and, with `subtotals: true`, a copy of the summary rows over the group. Summary formulas become `SUBTOTAL()`, so the grand total does not count the subtotals and follows AutoFilter. Groups fold with Excel's outline buttons (`collapsed: true` writes them folded), can be sorted (`sort`) and can each start a printed page (`pageBreak`). Streamed tables group rows that arrive sorted, and throw when a closed group's key comes back. The theme has two new slots, `rowGroupHeader` and `rowGroupSubtotal`.

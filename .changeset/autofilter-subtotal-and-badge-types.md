---
"typed-xlsx": patch
---

Report tables with `autoFilter: true` keep their summary rows out of the filter: the range ends at the last data row, so Excel no longer lists the totals in the filter menu or sorts them into the data. Their summary formulas over the column (`sum`, `average`, `count`, `countA`, `min`, `max`) are written as `SUBTOTAL()`, so totals follow the reader's filter; the stored value is unchanged. Filtered tables, report and Excel tables alike, widen auto-sized columns by 3 characters so the filter button does not cover the end of the header. Badge columns with a function `accessor` type `value` in `variants` and `defaultVariant` label callbacks instead of `never`.

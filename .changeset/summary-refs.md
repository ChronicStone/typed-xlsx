---
"typed-xlsx": minor
---

Summary formulas get `refs.summary(id)`, the summary cell of an earlier column in the same summary row: `s.formula(({ refs, fx }) => fx.safeDiv(refs.summary("profit"), refs.summary("revenue")))`.

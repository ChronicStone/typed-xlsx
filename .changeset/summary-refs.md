---
"typed-xlsx": minor
---

Summary formulas get `refs.summary(id)`, the summary cell of an earlier column in the same summary row: `s.formula(({ refs, fx }) => fx.safeDiv(refs.summary("profit"), refs.summary("revenue")))`.

The summary it reads gets its value even when `place` shows that column after the one reading it.

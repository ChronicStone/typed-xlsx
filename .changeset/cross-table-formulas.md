---
"typed-xlsx": minor
---

Formulas, summary formulas and validation lists can read other tables of the workbook. A schema declares the tables it reads with `.uses({ rates: ratesSchema })`; columns declared after it get `tables.rates` with column aggregates (`sum`, `average`, `count`, `min`, `max`, `countIf`, `sumIf`, `averageIf`), `lookup({ where, is, take, fallback })` written as `INDEX`/`MATCH`, and `summary(column)`. The workbook binds each name with the `tables` option of `.table()`, from tables declared earlier in the chain (`({ refs }) => ({ rates: refs.sheet("Rates").table("fx") })`), or the streamed tables themselves in `createWorkbookStream()`. TypeScript checks the columns on both sides. Native Excel tables are read with structured references, report tables with absolute ranges, and lookups and totals store their computed value like other formulas.

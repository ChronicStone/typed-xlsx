---
"typed-xlsx": minor
---

Function accessors receive the schema context as a second argument: `accessor: (row, ctx) => row.amount * ctx.fxRate`. The first argument is still the row object itself. An accessor that reads `.row` or `.ctx` from its first argument without destructuring it, such as `(c) => c.amount * c.ctx.fxRate`, now gets the row's fields plus `row` and `ctx` instead of crashing with `undefined`; a row's own `row` or `ctx` field still wins there. Accessors that do neither are unchanged. `(row, ctx) =>` previously received the field view; it now receives the row object.

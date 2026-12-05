---
"typed-xlsx": minor
---

Function accessors can take the schema context as a second argument: `accessor: (row, ctx) => row.amount * ctx.fxRate`. What changed from 5.3.0:

- An accessor that declares a second parameter (`(row, ctx) => …`, `({ amount }, ctx) => …`) gets the context there. A one-parameter accessor is still called with one argument, so `(row, sep = "-") => …` keeps its default.
- `(row, ctx) => …` and other accessors with two or more parameters that do not destructure the first one now get the row object itself as the first argument, not the field view.
- An accessor that reads `.row` or `.ctx` from its first argument without destructuring it, such as `(c) => c.amount * c.ctx.fxRate`, now gets the row's fields plus `row` and `ctx` instead of the row, where it read `undefined`. A row's own `row` or `ctx` field still wins there. The check ignores strings and comments, and counts an inner function's parameter of the same name.

Unchanged: one-parameter accessors that neither destructure nor read `.row`/`.ctx` get the row object, and destructuring accessors get the field view. Accessors with no declared parameter (`(...args) => …`) and bound functions get the same first argument as in 5.3.0 (a bound function with one parameter gets the row, others the view); when they do not declare exactly one parameter they now also get the context as the second argument.

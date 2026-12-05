---
"typed-xlsx": major
---

Function accessors are always called as `accessor(row, ctx)`, with the row object itself and the schema context. typed-xlsx no longer reads the function's source to decide whether to pass a view with `row` and `ctx` fields, and no longer wraps rows in a Proxy. `({ row, ctx }) => …`, `({ field, ctx }) => …` and `(c) => c.ctx.x` are type errors; write `(row, ctx) => …`. See the v5 to v6 migration guide.

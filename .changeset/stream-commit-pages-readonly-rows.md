---
"typed-xlsx": minor
---

Add `table.commitPages(source, { signal })` to streamed tables. It commits every page of an array, a generator, an async generator or a `ReadableStream` one at a time, pulls the next page only once the previous commit has resolved, closes the source on abort or error, and resolves with `{ pages, rows }`. A `ReadableStream` also works in browsers that cannot iterate it with `for await` (Safari) and type-checks with lib.dom on TypeScript 5.7 to 5.9. Pass `{ batchSize }` when the source yields one row at a time, such as a database cursor.

Row inputs accept readonly arrays: `.table({ rows })` on the buffered builder and `.commit({ rows })` on streamed tables take `readonly Row[]`, frozen arrays and `as const` data without a copy.

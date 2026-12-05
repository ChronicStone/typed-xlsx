---
"typed-xlsx": minor
---

`createWorkbookStream()` returns a workbook that supports `await using`. Leaving the scope before an output method has started (for example because a commit threw) removes the temporary spool folder, like `dispose()`. Once an output method has started, leaving the scope does nothing and the output cleans up when it finishes or fails, so returning `new Response(workbook.toReadableStream())` from inside the scope is safe. The method is added only in runtimes that have `Symbol.asyncDispose`, and typed only when the TypeScript lib declares it. As plain JavaScript, `await using` parses on Node.js 24+, Bun and Deno only; compiled TypeScript (a `target` below `esnext`) runs on Node.js 20 and 22 too.

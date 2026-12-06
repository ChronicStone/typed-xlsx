---
"typed-xlsx": major
---

`createWorkbook().toUint8Array()` is async and always compressed: it resolves with the file compressed by `node:zlib`, or by the Web `CompressionStream` in browsers and Workers, where 5.x stored every part uncompressed (8.5 times larger in a 5,000-row test in Chrome). `toUint8ArraySync()` keeps the synchronous build for Node, Bun and Deno and throws without `node:zlib`. `createWorkbookStream()` defaults `tempStorage` to `"memory"` where `node:fs` is missing, instead of throwing. See the v5 to v6 migration guide.

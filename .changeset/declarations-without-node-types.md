---
"typed-xlsx": patch
---

The bundled declarations no longer need `@types/node`. `toBuffer()` is typed as Node's `Buffer` when `@types/node` is loaded and as `Uint8Array` otherwise; `pipeToNode()` accepts any Node writable (exported as `NodeWritableLike`); `toNodeReadable()` still returns `NodeJS.ReadableStream`, declared as an empty interface when Node types are absent. Browser projects with `skipLibCheck: false` and no Node types now compile.

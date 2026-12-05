---
"typed-xlsx": patch
---

The bundled declarations no longer need `@types/node`. `toBuffer()` is typed as Node's `Buffer` when `@types/node` is loaded and as `Uint8Array` otherwise; `pipeToNode()` accepts any Node writable (exported as `NodeWritableLike`); `toNodeReadable()` returns `NodeReadableLike`, which supports `.pipe()`, `stream.pipeline()` and `for await` with `Uint8Array` chunks. Browser projects with `skipLibCheck: false` and no Node types now compile.

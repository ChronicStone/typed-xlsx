---
"typed-xlsx": minor
---

Packaging: `package.json` declares `"engines": { "node": "^20.19.0 || >=22.12.0" }`, so Node 18, Node 20 before 20.19 and Node 22 before 22.12 are no longer supported (they cannot `require()` the ESM build). It also declares `"sideEffects": false` and adds `require` type declarations (`build/index.d.cts`). CommonJS projects compiled with `module: node16` or `node18` no longer fail with TS1479; at runtime they load the ESM build through `require()`. Module-level setup (built-in themes, lookup sets) is marked pure and the CRC table is built on first use, so a bundle that imports only `createExcelSchema` drops from 21.1 kB to 20.1 kB minified (esbuild 0.27).

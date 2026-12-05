---
"typed-xlsx": patch
---

Packaging: `package.json` declares `"engines": { "node": "^20.19.0 || >=22.12.0" }` and `"sideEffects": false`, and adds `require` type declarations (`build/index.d.cts`). CommonJS projects compiled with `module: node16` or `node18` no longer fail with TS1479; at runtime they load the ESM build through `require()`. Module-level setup (built-in themes, the CRC table, lookup sets) is marked pure, so a bundle that imports only `createExcelSchema` drops from 21.1 kB to 20.1 kB minified (esbuild 0.27).

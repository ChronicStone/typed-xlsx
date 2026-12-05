---
"typed-xlsx": minor
---

New `typed-xlsx/core` entry: `createExcelSchema`, `defineColumns` and a `createWorkbook()` without charts, pivot tables and sparkline columns, so a browser bundle that imports it leaves their code out. A minimal `createExcelSchema` + `createWorkbook()` + `toBlob()` bundle (esbuild 0.27, minified) measures 154.7 kB (50.2 kB gzip) from `typed-xlsx/core` and 209.3 kB (68.4 kB) from `typed-xlsx`. Its sheets have no `chart()` or `pivot()`, and a sparkline column throws with a message naming `typed-xlsx`. The file it writes is identical to the one from `typed-xlsx`. From `typed-xlsx`, the same bundle is 13% larger than with 5.3.0 (184.7 kB, 59.3 kB gzip), from this release's new features: stored formula values, data bars and color scales, time zones, document properties and `HYPERLINK()` links.

---
"typed-xlsx": minor
---

New `typed-xlsx/core` entry: `createExcelSchema`, `defineColumns` and a `createWorkbook()` without charts, pivot tables and sparkline columns, so a browser bundle that imports it leaves their code out. A minimal `createWorkbook()` + `toBlob()` bundle measures 138 KB minified (44 KB gzip) instead of 192 KB (62 KB). Its sheets have no `chart()` or `pivot()`, and a sparkline column throws with a message naming `typed-xlsx`. The file it writes is identical to the one from `typed-xlsx`. `typed-xlsx` itself is unchanged.

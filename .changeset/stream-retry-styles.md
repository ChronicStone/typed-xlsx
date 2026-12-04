---
"typed-xlsx": patch
---

A streamed batch that throws no longer keeps the cell styles its rows registered, so retrying it writes the same `styles.xml` and style ids as a batch that never failed.

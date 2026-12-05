---
"typed-xlsx": patch
---

Faster writing, with the same output. Stream rows no longer build hyperlink and image arrays when no column uses them, `<row>` and formula cells are written without building attribute objects, and ZIP checksums use `zlib.crc32` on Node 20.15 / 22.2 and later (browsers keep the JavaScript version). The benchmark's 200,000-row stream goes from 3.6 s to 2.0 s, and the 50,000-row buffered export from 458 ms to 348 ms.

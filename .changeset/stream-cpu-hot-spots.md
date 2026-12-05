---
"typed-xlsx": patch
---

Faster writing, with the same output. Stream rows no longer build hyperlink and image arrays when no column uses them, `<row>` and formula cells are written without building attribute objects, and ZIP checksums use `zlib.crc32` on Node 20.15 / 22.2 and later (browsers keep the JavaScript version). Measured against 5.3.0 with the benchmark package (medians of 5 runs on one machine): the 200,000-row stream (`scripts/benchmark-stream-throughput.ts --rows 200000`) goes from 1,864 ms to 1,587 ms on Bun and from 2,942 ms to 2,110 ms on Node 26, where committing rows takes 38% less time. The 50,000-row buffered export (`scripts/benchmark-buffered.ts`) stays at about 320 ms while it now also stores formula values.

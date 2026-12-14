---
"typed-xlsx": patch
---

Flat tables export faster and use less memory in buffered workbooks, including tables with computed values and dynamic styles, by writing rows directly into UTF-8 byte buffers. Buffered exports reuse each body cell's style when calculating row height. On runtimes with native zlib support, asynchronous exports compress large worksheets while writing rows, and streaming exports compress 512 KiB blocks during commit while keeping streaming peak RSS flat. Compressed file sizes can differ slightly due to block boundaries.

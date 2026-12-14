---
"typed-xlsx": patch
---

Flat tables export faster and use less memory in buffered workbooks, including tables with computed values and dynamic styles. Buffered exports reuse each body cell's style when calculating row height. On runtimes with native zlib support, asynchronous exports can compress large worksheets while writing rows, and streaming exports can compress batches during commit. Streaming may use more peak memory, and compressed file sizes can differ slightly.

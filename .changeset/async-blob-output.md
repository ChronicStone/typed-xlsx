---
"typed-xlsx": minor
---

Add `await workbook.toBlob()` to the buffered workbook. In browsers and Workers without Node's `zlib`, `toUint8Array()` stores every part uncompressed, so the file is several times larger (3.7 MB instead of 420 KB for 20,000 rows by 3 columns). `toBlob()` compresses with the Web `CompressionStream` instead, gives the same size as in Node, and returns a `Blob` with the xlsx MIME type. `toBuffer()` and `writeToFile()` now say what to use instead when `Buffer` or the filesystem is missing, and the streaming builder's default temp storage points to `tempStorage: "memory"`.

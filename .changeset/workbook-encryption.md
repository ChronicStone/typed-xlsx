---
"typed-xlsx": minor
---

New `typed-xlsx/encrypt` entry: `encryptWorkbook(source, { password })` encrypts a finished .xlsx file so that Excel asks for the password before opening it. It writes ECMA-376 Agile Encryption (AES-256-CBC, SHA-512 with 100,000 rounds, HMAC integrity check) in a compound file, using only Web Crypto, so it runs in Node 22.12+, Bun, Deno, Workers and browsers on https pages. The source can be a `Uint8Array`, an `ArrayBuffer`, a `Blob` or a `ReadableStream`, such as the stream builder's `toReadableStream()`. The whole file is held in memory while it is encrypted, and deriving the key takes about 0.7 s. Passwords are 1 to 255 characters, as in Excel. Files were checked in Excel 16 for Mac, LibreOffice and msoffcrypto-tool. The `typed-xlsx` and `typed-xlsx/core` bundles are unchanged.

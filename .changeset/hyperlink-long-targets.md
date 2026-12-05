---
"typed-xlsx": patch
---

A hyperlink target longer than 255 characters is no longer written as a `HYPERLINK()` formula, which Excel shows as `#VALUE!`: `as: "formula"` throws naming the sheet, column and row, and `as: "auto"` writes a cell hyperlink as before (it throws only if the sheet has no cell hyperlink left). Any target longer than 2,079 characters, Excel's limit for a hyperlink address, throws when the file is built.

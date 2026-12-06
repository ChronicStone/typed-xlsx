---
"typed-xlsx": major
---

Throw when the workbook is built, instead of writing a file Excel repairs, for a formula over 8,192 characters, a data validation formula over 255 characters, a font size outside 1 to 409, a font name over 31 characters, a `textRotation` outside 0 to 180 or 255, an `indent` outside 0 to 250, a number format over 255 characters, a column width that is negative or not finite, and a frozen pane outside the sheet. Text values over 255 characters in a formula are split with `&`, which Excel reads. See the v5 to v6 migration guide.

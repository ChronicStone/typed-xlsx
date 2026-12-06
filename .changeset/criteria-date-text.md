---
"typed-xlsx": patch
---

COUNTIF, SUMIF and AVERAGEIF store their value for criteria such as "P-2611" or "INV-2026-001". Before, any text with a digit next to `-`, `/`, `:` or `.` was taken as a possible date and the formula stored no value. Text now counts as a possible date only when it has a digit next to one of those separators or a space, and no letters other than English month names and, after a digit, am/pm: "Jan-26", "5 Jan", "1-2" and "12:30 pm" still store no value.

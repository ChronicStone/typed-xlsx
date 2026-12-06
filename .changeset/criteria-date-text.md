---
"typed-xlsx": patch
---

COUNTIF, SUMIF and AVERAGEIF store their value for criteria such as "P-2611", "INV-2026-001" or "SKU-12". Before, any text with a digit next to `-`, `/`, `:` or `.` was taken as a possible date, and the formula stored no value. Now text is a possible date only when it has a digit next to one of those separators or a space, and no letters other than month names and, right after a digit, am/pm. Month names count in English, French, German, Spanish, Italian, Portuguese and Dutch, ignoring case and accents, as any start of 3 letters or more of the full name ("janv", "févr", "Mär", "dez", "ene", "gen", "okt") or Dutch "mrt". So "Jan-26", "5 Jan", "5-janv", "3-Dez", "1-2" and "12:30 pm" still store no value, and so does a code that reads as a month, such as "MAR-12".

---
"typed-xlsx": patch
---

Excel tables now show their table style's banded rows. Body cells were written with an explicit "no fill", which Excel drew on top of the table style, so banding never showed and the body rows of `TableStyleDark*` tables came out as white text on white.

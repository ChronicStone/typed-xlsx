---
"typed-xlsx": patch
---

Excel tables show their table style's banded rows again. Body cells were written with an explicit "no fill", which Excel drew on top of the table style, so banding never showed and the body rows of `TableStyleDark*` tables came out as white text on white.

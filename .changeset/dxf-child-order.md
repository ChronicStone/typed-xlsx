---
"typed-xlsx": patch
---

Conditional styles that combine a number format or alignment with a fill or border now write their parts in the order the file format requires (font, number format, fill, alignment, border). The old order (font, fill, border, number format, alignment) could make Excel repair the styles of the file.

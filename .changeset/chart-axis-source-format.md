---
"typed-xlsx": patch
---

Chart value axes without a `format` are written with the number format their source columns share (or the pivot value's format for pivot charts), instead of `General` linked to the source. Excel could show a linked axis as `$250000,0` instead of `$250 000` on a file's first open. The series caches carry the same format.

---
"typed-xlsx": patch
---

A conditional style's number format (`conditionalStyle` with `numFmt`) is now written with its own custom format id, shared with cell formats, instead of id 0, which is Excel's built-in General format. Excel could show the matching cells with the General format.

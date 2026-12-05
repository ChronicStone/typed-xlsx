---
"typed-xlsx": patch
---

Summary conditional styles no longer change text that contains `A1`. `cell.current().eq("Tier A1")` on a summary in B3 was written as `(B3="Tier B3")`; it is now `(B3="Tier A1")`.

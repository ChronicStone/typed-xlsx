---
"typed-xlsx": minor
---

Add `place: { before: id }` and `place: { after: id }` to columns, to show a column next to a column, group or dynamic block declared earlier at the same level. A formula column can now sit to the left of the columns it reads: it is declared after them, so the type check and the no-cycle guarantee are unchanged, and its references point at the final positions in report and Excel table mode. Stored formula values are computed in declaration order. An unknown id is a type error that lists the ids declared so far; an id from another group throws when the column is declared.

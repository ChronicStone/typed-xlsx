---
"typed-xlsx": minor
---

Add more formula functions, `fx.call` for any Excel function, and reusable column sets.

- `fx` gains `ifError`, `ifNa`, `isBlank`, `roundUp`, `roundDown`, `int`, `mod`, `power`, `sqrt`, `concat`, `text`, `left`, `right`, `len`, `upper`, `lower`, `trim`, `date`, `year`, `month`, `day`, `eoMonth`, `today`, `now` and `countA`. Column ids in their arguments stay type-checked.
- Ranges gain `countA()`, `countBlank()`, `countIf(criteria)`, `sumIf(criteria)` and `averageIf(criteria)`: `row.series(id)` in report formula columns, and `column.cells()` / `row.cells()` in summary formulas.
- `fx.call("NAME", ...args)` writes any other Excel function, with ranges as arguments, and works as a value or a condition. It adds the `_xlfn.` prefix Excel needs for functions newer than Excel 2007. A lower-case name or a function that spills an array (`FILTER`, `SORT`, `UNIQUE`, …) is a type error.
- `defineColumns<RowPart, ContextPart>()` defines columns once; `.columns(set)` adds them to a report or Excel table schema, and their ids join the schema's. A row or context field the set needs but the schema lacks, a repeated id, or a set made for the other mode is a type error that names the cause.
- `row.series(...)` is now a type error in Excel table formulas, conditional styles and validation rules, where it already failed when writing the file.
- In Excel tables, a formula that reads another formula column with no stored value no longer stores a value computed as if that cell were empty; Excel computes it when the file opens.
- The error for a formula reference with no earlier columns now says that a group's columns only count when its callback returns the builder.

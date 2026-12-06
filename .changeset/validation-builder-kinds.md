---
"typed-xlsx": major
---

The validation builder returns a builder per rule kind. A list has no comparisons, only a list has `showDropDown()`, and number, date and text-length rules need exactly one comparison (`between`, `gt`, …), which takes numbers for number and text-length rules. Invalid chains such as `validation.list(["a"]).between(1, 5)` or `validation.integer().showDropDown()` are type errors. `list()` accepts `readonly` arrays. See the v5 to v6 migration guide.

---
"typed-xlsx": major
---

Colors in cell styles, `dataBar`, `colorScale` and `tabColor` accept a bare hex string (`"16A34A"` or `"#16A34A"`), like charts, theme tokens and table defaults. `{ rgb: "16A34A" }` still works and is deprecated. A color literal that is not hex is a type error in a column's `style`, `headerStyle`, `dataBar` and `colorScale`. `ColorStyle` is now `string | { rgb: string }`, so code that reads `.rgb` from a style needs to handle the string form. See the v5 to v6 migration guide.

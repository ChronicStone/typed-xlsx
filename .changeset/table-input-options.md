---
"typed-xlsx": major
---

Excel table inputs no longer accept `title` or `render`, which Excel tables never draw (a title or `render: { groupHeaders: true }` threw when the file was built). `autoFilter` is `boolean` in report and Excel table mode alike; the report-only `{ enabled }` form is removed and throws when passed from JavaScript. See the v5 to v6 migration guide.

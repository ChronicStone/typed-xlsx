---
"typed-xlsx": minor
---

Hyperlinks take `as: "auto" | "link" | "formula"`, on a hyperlink object or a `type: "hyperlink"` column, in both builders. With the default `"auto"`, a sheet gets worksheet hyperlinks up to Excel's limit of 65,530, counted across its tables, and later links become `HYPERLINK("<target>", <value>)` formula cells with the value cached. Before, every link was written as a worksheet hyperlink, and Excel reported a sheet with more than 65,530 of them as damaged. `"link"` throws at the 65,531st link on a sheet, naming the sheet and column; `"formula"` always writes the formula.

A formula link has no tooltip (`"formula"` with a `tooltip` throws when the schema is built), shows rich text as plain text, and throws when the formula would pass 8,192 characters; targets longer than 255 characters are split with `&`. In a stream, formula links keep nothing in memory: 1,000,000 rows with one link column peak at 472 MiB instead of 2,322 MiB. Files with 65,530 links or fewer per sheet are unchanged.

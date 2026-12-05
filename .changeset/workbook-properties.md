---
"typed-xlsx": minor
---

New `properties` option on `createWorkbook()` and `createWorkbookStream()`: `title`, `subject`, `author`, `keywords`, `description`, `category`, `company`, `created` and `modified`, written to `docProps/core.xml` and `docProps/app.xml` and shown in Excel's File > Info. Without it, output is unchanged.

---
"typed-xlsx": patch
---

A rule built with the standalone `validation()` or `conditionalStyle()` helper and no type arguments now fits any schema. It used to fail to type-check in a schema without column groups or with a schema context, which forced `validation<string, never, unknown>()`.

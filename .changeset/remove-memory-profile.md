---
"typed-xlsx": major
---

Remove the deprecated `memoryProfile` option of `createWorkbookStream()` and the `WorkbookStreamMemoryProfile` type. Use `strings`: `"balanced"` is `"auto"`, `"low-memory"` is `"inline"`, `"compact-file"` is `"shared"`. Passing `memoryProfile` throws. See the v5 to v6 migration guide.

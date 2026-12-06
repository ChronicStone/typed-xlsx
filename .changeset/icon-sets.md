---
"typed-xlsx": minor
---

Add `iconSet` to numeric columns, next to `dataBar` and `colorScale`: Excel's built-in icon sets (`"3-arrows"`, `"3-traffic-lights"`, `"4-ratings"`, `"5-quarters"`, and the Excel 2010 sets `"3-stars"`, `"3-triangles"` and `"5-boxes"`), with `steps`, `unit` (`"number"`, `"percent"` or `"percentile"`), `iconOnly` and `reverse`. `steps` must have one entry fewer than the set has icons, which TypeScript checks; without `steps`, Excel's even split is used. The rule covers the body rows only, in report and Excel table mode, buffered and streamed.

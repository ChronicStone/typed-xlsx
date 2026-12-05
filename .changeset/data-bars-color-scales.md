---
"typed-xlsx": minor
---

New column options `dataBar` and `colorScale` write Excel's native data bars and color scales over a numeric column's data rows, in report and Excel-table schemas and in both `createWorkbook` and `createWorkbookStream`.

- `dataBar`: `color`, `negativeColor`, fixed `min` and `max`, `gradient` (solid by default) and `barOnly`. Written in the Excel 2010 form (solid fill, negative bars in their own color, an axis) with the Excel 2007 rule as fallback.
- `colorScale`: two or three colors, Excel's presets (`"red-yellow-green"`, `"white-green"`…), fixed `min`, `mid` and `max`.
- Only columns whose cells hold numbers accept them. A path accessor or formula whose value is not a number gets a type error on the key; a column with a `transform` or a function accessor that produces a non-number throws when its rows are planned, naming the column. Invalid bounds throw when the column is declared.
- Title, header, summary and totals rows are not covered. A column's `conditionalStyle` rules come first, then the color scale, then the data bar.
- Six new theme tokens (`dataBar`, `dataBarNegative`, `dataBarAxis`, `colorScaleLow`, `colorScaleMid`, `colorScaleHigh`) default to Excel's colors, and table `defaults` take `dataBar` and `colorScale` colors.

Icon sets and a single scale shared across a dynamic block are not included.

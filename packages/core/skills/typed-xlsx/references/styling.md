# Styling

## Contents

- [Which tool](#which-tool)
- [CellStyle](#cellstyle)
- [Number formats](#number-formats)
- [Themes](#themes)
- [Per-row styles](#per-row-styles)
- [Whole-row styles](#whole-row-styles)
- [Conditional styles](#conditional-styles)
- [Data bars and color scales](#data-bars-and-color-scales)
- [Table defaults](#table-defaults)

## Which tool

| Need                                                             | Use                                                          |
| ---------------------------------------------------------------- | ------------------------------------------------------------ |
| The same look for every table of a report, or a brand            | a theme on the schema (`.theme(...)`) or the table (`theme`) |
| A number or date format                                          | `format` (or `style.numFmt`)                                 |
| A fixed look for a column                                        | `style: CellStyle`, `headerStyle`                            |
| A look decided by the row's data at export time                  | `style: ({ row, ctx }) => CellStyle`                         |
| The same look on every cell of a row (highlight, zebra stripes)  | `.rows({ style, conditionalStyle })` on the schema           |
| A look that follows edits in Excel, or styles a formula's result | `conditionalStyle`                                           |
| In-cell bars, a heat map or icons on a number column             | `dataBar`, `colorScale`, `iconSet`                           |
| Input cells vs locked cells, row height, one table's header      | table `defaults`                                             |

Layers stack from theme to cell; a higher layer overrides only the properties it sets.

## CellStyle

Every field is optional. Colors are hex strings: `"RRGGBB"` or `"#RRGGBB"`. `{ rgb: "RRGGBB" }` still works in 6.x but is deprecated.

```ts
import type { CellStyle } from "typed-xlsx";

export const highlight: CellStyle = {
  font: { bold: true, color: "991B1B", size: 11, name: "Calibri", italic: false },
  fill: { color: "FEE2E2" },
  border: { bottom: { style: "thin", color: "CBD5E1" } },
  alignment: { horizontal: "right", vertical: "center", wrapText: false, indent: 0 },
  numFmt: "#,##0.00",
  protection: { locked: true, hidden: false },
};
```

Border styles: `thin`, `medium`, `thick`, `dashed`, `dotted`, `double`, `hair`, `dashDot`, `dashDotDot`. Alignment also takes `shrinkToFit`, `textRotation`, `readingOrder`.

## Number formats

| Format                                   | Shows                                                    |
| ---------------------------------------- | -------------------------------------------------------- |
| `#,##0` / `#,##0.00`                     | 1,234 / 1,234.56                                         |
| `"$"#,##0.00`                            | $1,234.56                                                |
| `#,##0.00 "€"`                           | 1,234.56 €                                               |
| `#,##0;[Red]-#,##0`                      | negatives in red                                         |
| `0%` / `0.0%`                            | 25% / 25.0% (value 0.25)                                 |
| `yyyy-mm-dd`, `dd/mm/yyyy`, `d mmm yyyy` | dates                                                    |
| `yyyy-mm-dd hh:mm`                       | date and time                                            |
| `[h]:mm`                                 | durations over 24 hours (value in days: seconds / 86400) |
| `@`                                      | force text (ids with leading zeros)                      |

Quote literal text inside formats: `'"$"#,##0'`, `'#,##0 "pts"'`.

## Themes

`spreadsheetThemes` has `classic` (default), `slate`, `forest`, `rose`, `ocean`. `defineSpreadsheetTheme({ tokens, slots })` makes your own; `.extend({ slots })` derives one. Slots: `title`, `groupHeader`, `groupHeaderFiller`, `header`, `summary`, `cellBase`, `cellLocked`, `cellUnlocked`, `cellHidden`, `hyperlink`, and pivot slots.

```ts
import { createExcelSchema, defineSpreadsheetTheme, spreadsheetThemes } from "typed-xlsx";

export const brand = defineSpreadsheetTheme({
  tokens: {
    colors: {
      titleFill: "0E3B26",
      headerFill: "17603D",
      headerText: "FFFFFF",
      summaryFill: "E7F4EC",
    },
  },
  slots: { summary: { font: { bold: true } } },
});

export const watchlist = spreadsheetThemes.slate.extend({
  slots: {
    title: { fill: { color: "450A0A" }, font: { color: "FFFFFF", bold: true } },
  },
});

export const accounts = createExcelSchema<{ name: string; arr: number }>()
  .theme(brand)
  .column("name", { accessor: "name" })
  .column("arr", { accessor: "arr", format: '"$"#,##0' })
  .build();
```

A theme on the table (`table(id, { theme })`) overrides the schema's for that table: one schema, several looks. Reuse a slot in a column with `theme.slot("header", overrides)`.

### Cell padding

Excel has no cell padding, so cells get an indent on the side their value is aligned to: text left, numbers, dates and number formulas right. Centred, boolean and empty cells, and any alignment you set, are left alone, and so are tables on a right-to-left sheet. A report formula whose result type can't be told (an `if` mixing text and numbers) is not padded. Auto widths include it. `cellPadding` is the level: `1` by default, `2`, or `0` to turn it off (same file as before padding existed). Set it on a theme or on a table's `defaults`; the table's `defaults` win.

```ts
import { createExcelSchema, createWorkbook, spreadsheetThemes } from "typed-xlsx";

const roomy = spreadsheetThemes.classic.extend({ cellPadding: 2 });

const people = createExcelSchema<{ name: string; age: number }>()
  .theme(roomy)
  .column("name", { accessor: "name" })
  .column("age", { accessor: "age" })
  .build();

createWorkbook()
  .sheet("People")
  .table("people", { schema: people, rows: [], defaults: { cellPadding: 0 } });
```

## Per-row styles

`style` as a function receives `{ row, rowIndex, subRowIndex, ctx }`. It runs at export time.

```ts
import { createExcelSchema, type CellStyle } from "typed-xlsx";

type Account = { name: string; margin: number; depth: number };

const band = (margin: number): CellStyle =>
  margin < 0.1
    ? { fill: { color: "FEE2E2" }, font: { color: "991B1B" } }
    : margin < 0.3
      ? { fill: { color: "FEF3C7" }, font: { color: "92400E" } }
      : { fill: { color: "DCFCE7" }, font: { color: "166534" } };

export const margins = createExcelSchema<Account>()
  .column("name", {
    accessor: "name",
    style: ({ row }) => ({ alignment: { indent: row.depth }, font: { bold: row.depth === 0 } }),
  })
  .column("margin", {
    accessor: "margin",
    style: ({ row }) => ({ ...band(row.margin), numFmt: "0.0%" }),
  })
  .build();
```

Keep the number format in `format` next to a style function; both apply. Define style objects once outside the callback; identical styles are stored once in the file.

## Whole-row styles

`.rows()` styles every body cell of a row, instead of repeating a callback or rule on each column. Call it once per schema, after the columns. Not inside `group()`/`dynamic()` or on a `defineColumns` set (both throw).

```ts
import { createExcelSchema } from "typed-xlsx";

type Order = { id: string; status: "open" | "overdue"; amount: number };

export const orders = createExcelSchema<Order>()
  .column("id", { accessor: "id" })
  .column("status", { accessor: "status" })
  .column("amount", { accessor: "amount", format: "#,##0.00" })
  .rows({
    // Export time, same arguments as a column's style. Zebra stripes add 2 formats per column.
    style: ({ row, rowIndex }) =>
      row.status === "overdue"
        ? { fill: { color: "FEF2F2" } }
        : rowIndex % 2 === 1
          ? { fill: { color: "F8FAFC" } }
          : undefined,
    // Live in Excel: one rule over the whole body, written as ($B2="overdue").
    conditionalStyle: (c) =>
      c.when(({ refs }) => refs.column("status").eq("overdue"), { font: { bold: true } }),
  })
  .build();
```

Order, each layer winning property by property: theme, table `defaults`, row `style`, column `style`/`format`, hyperlink style, then conditional styles (a column's own rules before the row rules). Title, header, summary and totals rows are not covered.

## Conditional styles

Native conditional formats, evaluated by Excel. Use them on formula columns and on cells readers edit. Conditions use the formula DSL; the column's `style` stays the base.

```ts
import { createExcelSchema } from "typed-xlsx";

type Deal = { amount: number; quota: number };

export const attainment = createExcelSchema<Deal>()
  .column("amount", { accessor: "amount" })
  .column("quota", { accessor: "quota" })
  .column("attainment", {
    formula: ({ refs, fx }) => fx.safeDiv(refs.column("amount"), refs.column("quota")),
    format: "0.0%",
    conditionalStyle: (c) =>
      c
        .when(({ refs }) => refs.column("attainment").lt(0.5), {
          fill: { color: "FEE2E2" },
        })
        .when(({ refs }) => refs.column("attainment").gte(1), {
          fill: { color: "DCFCE7" },
        }),
  })
  .build();
```

Rules apply in order and overlay the base style. They can't change protection (locked or hidden).

## Data bars and color scales

`dataBar` and `colorScale` write Excel's native data bars and color scales over a column's data rows (not title, header, summary or totals rows), in both builders and both schema modes. TypeScript accepts them only on columns whose cells hold numbers (accessor or `transform` returning `number`, `null` allowed, or a formula column); text, dates and booleans get an error on the key, and badge, checkbox, hyperlink, image and sparkline columns don't take them.

```ts
import { createExcelSchema } from "typed-xlsx";

type RegionSales = { region: string; revenue: number; margin: number; growth: number };

export const sales = createExcelSchema<RegionSales>()
  .column("region", { header: "Region", accessor: "region" })
  // Solid bar, automatic ends, negatives in red on the other side of an axis.
  .column("revenue", { header: "Revenue", accessor: "revenue", dataBar: {} })
  .column("margin", {
    header: "Margin",
    accessor: "margin",
    format: "0%",
    colorScale: { colors: "white-green", min: 0, max: 0.5 },
  })
  // Three colors, yellow at 0.
  .column("growth", { header: "Growth", accessor: "growth", colorScale: { mid: 0 } })
  .build();
```

- `dataBar`: `color`, `negativeColor` (hex strings), `min`, `max` (fixed ends; default automatic), `gradient` (default `false`: solid), `barOnly` (hide the number).
- `colorScale`: `colors` (presets `"red-yellow-green"`, `"green-yellow-red"`, `"white-green"`, `"white-red"`, `"green-white"`, `"red-white"`, or two or three hex strings), `min`, `mid` (three colors only; default 50th percentile), `max`. `min` must be below `mid` and `max`; violations throw when the column is declared.
- Order on one column: `conditionalStyle` rules first, then the color scale, then the data bar. A conditional fill wins over the scale; the bar draws over both.
- Colors that are not set come from theme tokens `dataBar`, `dataBarNegative`, `dataBarAxis`, `colorScaleLow`, `colorScaleMid`, `colorScaleHigh` (Excel's own colors by default).
- Each dynamic column gets its own rule (no shared scale across a block yet).
- `iconSet: { icons, steps?, unit?, iconOnly?, reverse? }`: Excel's icon sets, number columns only. `icons`: `3-arrows`, `3-arrows-gray`, `3-flags`, `3-traffic-lights`, `3-traffic-lights-rimmed`, `3-signs`, `3-symbols-circled`, `3-symbols`, `3-stars`, `3-triangles`, `4-arrows`, `4-arrows-gray`, `4-red-to-black`, `4-ratings`, `4-traffic-lights`, `5-arrows`, `5-arrows-gray`, `5-ratings`, `5-quarters`, `5-boxes`. `steps` has one entry fewer than the icons (type error otherwise), lowest first: `{ icons: "3-arrows", steps: [0, 0.1] }`. `unit` is `"number"` with steps (cell values), `"percent"` without (Excel's even split); `"percentile"` also works. No colors, so no theme tokens.

## Table defaults

`defaults` on a table restyles that table without touching columns: `header`, `summary`, body cells by protection state (`cells.locked`, `cells.unlocked`, `cells.hidden`), and a minimum `rowHeight`. Presets: `header.accent`, `header.inverse`, `summary.subtle`, `cell.input`, `cell.locked`, `cell.hidden`, or `{ style }`.

```ts
import { createExcelSchema, createWorkbook } from "typed-xlsx";

type Target = { account: string; current: number; target: number };

const targets = createExcelSchema<Target>()
  .column("account", { accessor: "account" })
  .column("current", { accessor: "current" })
  .column("target", { accessor: "target", style: { protection: { locked: false } } })
  .build();

createWorkbook()
  .sheet("Targets", { protection: true })
  .table("targets", {
    schema: targets,
    rows: [],
    defaults: {
      rowHeight: 22,
      header: { preset: "header.accent" },
      cells: { unlocked: { preset: "cell.input" } },
    },
  });
```

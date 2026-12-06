# Columns

## Contents

- [Column options](#column-options)
- [From row to cell](#from-row-to-cell)
- [Widths](#widths)
- [Conditional columns](#conditional-columns)
- [Groups](#groups)
- [Column sets](#column-sets)
- [Dynamic columns](#dynamic-columns)
- [Badges](#badges)
- [Checkboxes](#checkboxes)
- [Hyperlinks](#hyperlinks)
- [Data validation](#data-validation)
- [Notes](#notes)
- [Rich text](#rich-text)
- [Sparklines](#sparklines)
- [Images](#images)

## Column options

`.column(id, options)`. The id must be unique in the schema; it is how formulas, `select`, charts and pivots refer to the column. The header defaults to the id.

| Option                                       | Type                                                              | Purpose                                                                                         |
| -------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `header`                                     | `string \| ({ ctx }) => string`                                   | header text                                                                                     |
| `accessor`                                   | path or `(row, ctx) => value`                                     | where the value comes from                                                                      |
| `transform`                                  | `({ value, row, rowIndex, ctx }) => value`                        | reshape the value                                                                               |
| `defaultValue`                               | cell value                                                        | used when the value is `null` or `undefined`                                                    |
| `formula`                                    | `({ refs, fx, row, ctx }) => …`                                   | write an Excel formula instead of a value ([formulas](formulas.md))                             |
| `format`                                     | number format, or `({ row, ctx }) => string`                      | shorthand for `style.numFmt`                                                                    |
| `style`                                      | `CellStyle \| ({ row, rowIndex, subRowIndex, ctx }) => CellStyle` | body cell style ([styling](styling.md))                                                         |
| `headerStyle`                                | `CellStyle`                                                       | header cell style                                                                               |
| `conditionalStyle`                           | builder                                                           | native conditional formats                                                                      |
| `dataBar`                                    | `{ color, negativeColor, min, max, gradient, barOnly }`           | in-cell bars, number columns only ([styling](styling.md))                                       |
| `colorScale`                                 | `{ colors, min, mid, max }`                                       | heat-map fill, number columns only ([styling](styling.md))                                      |
| `summary`                                    | `(s) => [...]`                                                    | summary rows, report mode                                                                       |
| `totalsRow`                                  | `{ function } \| { label }`                                       | totals row, excel-table mode                                                                    |
| `validation`                                 | builder                                                           | native data validation                                                                          |
| `hyperlink`                                  | string, object or function                                        | link on the cell                                                                                |
| `note`                                       | text, `{ text, author }` or `({ row, value, ctx }) => …`          | Excel note on body cells                                                                        |
| `headerNote`                                 | text or `{ text, author }`                                        | Excel note on the header cell                                                                   |
| `expansion`                                  | `"auto" \| "single" \| "expand"`                                  | where a formula goes on sub-rows                                                                |
| `width`, `minWidth`, `maxWidth`, `autoWidth` | numbers, boolean                                                  | column width in characters                                                                      |
| `condition`                                  | `({ ctx }) => boolean`                                            | include the column for this export                                                              |
| `hidden`                                     | `boolean`                                                         | write the column, hidden in Excel (also `.group(id, { hidden: true }, …)`)                      |
| `timeZone`                                   | `"utc" \| "local" \| IANA name`                                   | how `Date` values are written; overrides the workbook's                                         |
| `place`                                      | `{ before: id } \| { after: id }`                                 | show the column next to an earlier column, group or dynamic block                               |
| `errorIndicator`                             | `boolean`                                                         | keep Excel's "number stored as text" triangle (off by default for text that looks like numbers) |
| `type`                                       | `"badge" \| "checkbox" \| "hyperlink" \| "sparkline" \| "image"`  | a cell type, with its own options                                                               |

A column has an `accessor` or a `formula`, not both. Options that don't fit the column kind are type errors.

## From row to cell

`accessor` → `transform` → `defaultValue` → `format` and `style`.

A function accessor is always called as `accessor(row, ctx)`: the row object itself and the context (`undefined` without one), `(row, ctx) => row.amount * ctx.fxRate`. Since 6.0 the first argument is never a view with `row` and `ctx` fields: `({ row, ctx }) => …` and `(c) => c.ctx.fxRate` are type errors.

```ts
import { createExcelSchema } from "typed-xlsx";

type Employee = {
  firstName: string;
  lastName: string;
  plan: "starter" | "pro";
  department: string | null;
  salary: number;
};

const planLabels = { starter: "Starter", pro: "Pro" } as const;

export const employees = createExcelSchema<Employee>()
  .column("name", { header: "Employee", accessor: (row) => `${row.firstName} ${row.lastName}` })
  .column("plan", { accessor: "plan", transform: ({ value }) => planLabels[value] })
  .column("department", { accessor: "department", defaultValue: "Unassigned" })
  .column("salary", { accessor: "salary", format: '"$"#,##0' })
  .build();
```

`transform` receives the accessor's value with its type, so a typo on `value.` is caught. Its return type becomes the column's value type, which charts and pivots check (a transform that returns text makes the column non-numeric).

## Widths

Columns size to their longest value. `width` fixes it; `minWidth` and `maxWidth` bound the measured width. Measuring ignores wrapping, so wrapped text needs a `maxWidth`.

```ts
import { createExcelSchema } from "typed-xlsx";

export const notes = createExcelSchema<{ title: string; body: string }>()
  .column("title", { accessor: "title", minWidth: 20 })
  .column("body", {
    accessor: "body",
    maxWidth: 60,
    style: { alignment: { wrapText: true, vertical: "top" } },
  })
  .build();
```

## Conditional columns

`condition` decides from the context whether the column exists in this export. It runs once per table. Use it for permissions and feature flags. Groups and dynamic blocks take `condition` in their options object.

```ts
import { createExcelSchema } from "typed-xlsx";

type Deal = { owner: string; amount: number; cost: number };
type Context = { role: "admin" | "sales" };

export const deals = createExcelSchema<Deal, Context>()
  .column("owner", { accessor: "owner" })
  .column("amount", { accessor: "amount" })
  .column("cost", { accessor: "cost", condition: ({ ctx }) => ctx.role === "admin" })
  .build();
```

## Groups

`.group(id, options?, build)` puts columns under a shared header row (report mode; excel-tables keep one flat header row). Formulas can aggregate a group with `fx.sum(refs.group(id))`, `select` can include or exclude it by id.

```ts
import { createExcelSchema } from "typed-xlsx";

type Row = { name: string; q1: number; q2: number; q3: number; q4: number };

export const quarters = createExcelSchema<Row>()
  .column("name", { header: "Account", accessor: "name" })
  .group("quarters", { header: "Revenue" }, (group) => {
    group.column("q1", { header: "Q1", accessor: "q1" });
    group.column("q2", { header: "Q2", accessor: "q2" });
    group.column("q3", { header: "Q3", accessor: "q3" });
    group.column("q4", { header: "Q4", accessor: "q4" });
  })
  .column("year", { header: "Year", formula: ({ refs, fx }) => fx.sum(refs.group("quarters")) })
  .build();
```

The group's column ids reach later formulas and `select` through the builder its callback returns. The block body above returns nothing: the columns are written and `refs.group("quarters")` works, but `refs.column("q1")` after the group is a type error. Write `(group) => group.column(…).column(…)` when later code needs those ids.

## Column sets

`defineColumns<RowPart, ContextPart>()` defines columns once (audit timestamps, money, customer details); `.columns(set)` adds them where it is called. The set's ids join the schema's for formulas, `select` and summaries.

```ts
import { createExcelSchema, defineColumns } from "typed-xlsx";

const audit = defineColumns<{ createdAt: Date; updatedBy: string }>()
  .column("createdAt", { header: "Created", accessor: "createdAt", format: "yyyy-mm-dd" })
  .column("updatedBy", { header: "Updated by", accessor: "updatedBy" });

type Order = { id: string; total: number; createdAt: Date; updatedBy: string };

export const orders = createExcelSchema<Order>()
  .column("id", { header: "Order", accessor: "id" })
  .column("total", { header: "Total", accessor: "total" })
  .columns(audit)
  .column("age", {
    header: "Days old",
    formula: ({ refs, fx }) => fx.int(fx.today().sub(refs.column("createdAt"))),
  })
  .build();
```

- The schema's row must have every field the set reads, with the same type; its context every context field the set declares. Otherwise `.columns(set)` is a type error naming the fields.
- Ids must be new in the schema: a type error names any repeat.
- Formulas in a set reference only the set's own earlier columns.
- A set has a mode like a schema: `defineColumns<Row>({ mode: "excel-table" })` for excel-table schemas. Using it in the other mode is a type error.
- `.columns(set)` also works inside a group callback.

## Dynamic columns

`.dynamic(id, options?, (builder, { ctx }) => …)` generates columns from the context at export time. See [data shapes](data-shapes.md#wide-data-columns-known-at-export-time) for a full example with totals and a sparkline.

When the generated columns' callbacks need the context, use the callback's own `ctx` rather than the outer one: `header: ({ ctx }) => ctx.t("total")`.

## Badges

A styled value per state. Variant keys are matched against `String(value)`; with a literal union, every member needs a variant unless `defaultVariant` is set. A variant is a `CellStyle`, or `{ label, style }` to display different text. `label` can be a function of `{ row, value, ctx }`.

```ts
import { createExcelSchema } from "typed-xlsx";

type Ticket = { id: string; status: string };

export const tickets = createExcelSchema<Ticket>()
  .column("id", { accessor: "id" })
  .column("status", {
    type: "badge",
    accessor: "status",
    variants: {
      blocked: {
        label: "Blocked",
        style: {
          fill: { color: "FEE2E2" },
          font: { color: "991B1B", bold: true },
        },
      },
      done: {
        label: "Done",
        style: {
          fill: { color: "DCFCE7" },
          font: { color: "166534", bold: true },
        },
      },
    },
    defaultVariant: {
      style: { fill: { color: "F1F5F9" }, font: { color: "475569" } },
    },
  })
  .build();
```

## Checkboxes

`type: "checkbox"` needs a boolean accessor and writes a native checkbox cell (`TRUE`/`FALSE`, empty for null). Later formulas can read it: `fx.if(refs.column("done").eq(true), "Done", "Open")`. To let readers toggle some checkboxes and not others, set `style: { protection: { locked: false } }` on the editable ones and protect the sheet.

## Hyperlinks

The cell keeps its value; `hyperlink` adds the link. Return `null` for rows without one. Internal links use `#'Sheet name'!A1`.

Excel reads at most 65,530 hyperlinks per sheet. `as` on the link object or on a `type: "hyperlink"` column decides what happens: `"auto"` (default) writes worksheet hyperlinks up to that count, then `HYPERLINK("<target>", <value>)` formula cells (no tooltip, rich text as plain text); `"link"` throws past the limit; `"formula"` always writes the formula and cannot have a `tooltip`. For one link per row on a large sheet, use `as: "formula"`.

```ts
import { createExcelSchema } from "typed-xlsx";

type Customer = { id: string; name: string; email: string | null };
type Context = { appUrl: string };

export const customers = createExcelSchema<Customer, Context>()
  .column("name", {
    accessor: "name",
    hyperlink: ({ row, ctx }) => ({ target: `${ctx.appUrl}/customers/${row.id}`, tooltip: "Open" }),
  })
  .column("email", {
    accessor: "email",
    hyperlink: ({ row }) => (row.email ? `mailto:${row.email}` : null),
  })
  .build();
```

## Data validation

Native Excel rules that stay active in the file: dropdowns, number and date ranges, custom formulas. Kinds: `list([...])`, `integer()`, `decimal()`, `date()`, `textLength()`, `custom(({ refs, fx }) => condition)`. Comparisons: `between`, `notBetween`, `eq`, `neq`, `gt`, `gte`, `lt`, `lte`. Then `.allowBlank()`, `.prompt({ title, message })`, `.error({ title, message })`.

```ts
import { createExcelSchema } from "typed-xlsx";

type Plan = { account: string; status: "draft" | "active"; seats: number; target: number };

export const plans = createExcelSchema<Plan>()
  .column("account", { accessor: "account" })
  .column("status", {
    accessor: "status",
    validation: (v) =>
      v.list(["draft", "active"]).error({ title: "Status", message: "Pick a status" }),
  })
  .column("seats", { accessor: "seats", validation: (v) => v.integer().between(1, 500) })
  .column("target", {
    accessor: "target",
    validation: (v) => v.custom(({ refs }) => refs.column("target").gte(refs.column("seats"))),
  })
  .build();
```

Custom rules follow the formula rules: they can reference the column itself and earlier columns.

`list()` takes any number of items, with commas or quotes in them. A list over 255 characters in all, or with a comma in an item, is written to a very hidden `_lists` sheet and the dropdown points at it; shorter lists stay inline. Nothing to configure.

## Notes

Excel notes (the yellow box on hover). `headerNote` explains a column; `note` flags cells. The callback runs per cell with `{ row, rowIndex, subRowIndex, ctx, value }`; return `undefined` for no note.

```ts
import { createExcelSchema } from "typed-xlsx";

type Invoice = { id: string; amount: number; previousAmount?: number };

export const invoices = createExcelSchema<Invoice>()
  .column("id", { accessor: "id" })
  .column("amount", {
    accessor: "amount",
    headerNote: "EUR, excluding VAT",
    note: ({ row }) =>
      row.previousAmount === undefined
        ? undefined
        : { text: `Was ${row.previousAmount}`, author: "Finance" },
  })
  .build();
```

Streams spool notes to a temp file per table, so they don't grow memory.

## Rich text

`richText(runs)` puts several fonts in one cell. A run is a string (the cell's font) or `{ text, font }` with `CellStyle` font options. It is a cell value (accessor, `transform`, `defaultValue`) and a report table `title`; headers, sheet names and dropdown items stay plain strings.

```ts
import { createExcelSchema, richText } from "typed-xlsx";

type Invoice = { id: string; dueInDays: number };

export const invoices = createExcelSchema<Invoice>()
  .column("id", { accessor: "id" })
  .column("status", {
    accessor: "dueInDays",
    transform: ({ value }) =>
      value < 0
        ? richText([{ text: "Overdue", font: { bold: true, color: "B91C1C" } }, ` ${-value} days`])
        : "On time",
  })
  .build();
```

Widths, pivots and totals read the plain text.

## Sparklines

A small chart in the cell, drawn by Excel from earlier numeric columns of the same row. `source` is a list of ids, a range `{ from, to }`, a `{ group }` or a `{ dynamic }`. `sparklineType`: `"line"` (default), `"column"`, `"winLoss"`. Set the table option `defaults: { rowHeight: 30 }` to give them room.

```ts
import { createExcelSchema } from "typed-xlsx";

type Row = { account: string; jan: number; feb: number; mar: number };

export const trend = createExcelSchema<Row>()
  .column("account", { accessor: "account" })
  .column("jan", { accessor: "jan" })
  .column("feb", { accessor: "feb" })
  .column("mar", { accessor: "mar" })
  .column("trend", {
    type: "sparkline",
    source: { from: "jan", to: "mar" },
    width: 18,
    style: { line: { color: "#2563EB" }, high: { color: "#16A34A" }, low: { color: "#DC2626" } },
  })
  .build();
```

## Images

`type: "image"` embeds PNG or JPEG bytes (`Uint8Array`) from the accessor. `source: "url"` writes Excel's `IMAGE()` formula instead, which needs a public HTTPS URL and a recent Excel. Options: `alt` (text, a row path, or a function), `size: { width, height }` in pixels, `fit`, and for embedded images `padding` and `mediaType`.

```ts
import { createExcelSchema } from "typed-xlsx";

type Product = { name: string; thumbnail?: Uint8Array; photoUrl: string };

export const catalog = createExcelSchema<Product>()
  .column("thumbnail", {
    type: "image",
    accessor: "thumbnail",
    alt: "name",
    size: { width: 48, height: 48 },
  })
  .column("photo", {
    type: "image",
    source: "url",
    accessor: "photoUrl",
    size: { width: 48, height: 48 },
  })
  .column("name", { accessor: "name" })
  .build();
```

typed-xlsx does not fetch or resize images. Fetch and shrink them before building rows; identical bytes are stored once.

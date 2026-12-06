# Workbooks, sheets and tables

## Contents

- [Structure](#structure)
- [Table options](#table-options)
- [Sheet options](#sheet-options)
- [File properties](#file-properties)
- [Several tables on a sheet](#several-tables-on-a-sheet)
- [Report headers and KPIs: blocks](#report-headers-and-kpis-blocks)
- [Column selection](#column-selection)
- [Excel tables](#excel-tables)
- [Protection and editable sheets](#protection-and-editable-sheets)
- [Password to open (encryption)](#password-to-open-encryption)

## Structure

A workbook holds sheets, a sheet holds tables, a table is a schema plus rows. Schemas are plain immutable objects: define them in their own module and reuse them across workbooks.

```ts
import { createExcelSchema, createWorkbook } from "typed-xlsx";

type Order = { id: string; total: number };
type Product = { sku: string; stock: number };

const orders = createExcelSchema<Order>()
  .column("id", { header: "Order", accessor: "id" })
  .column("total", { header: "Total", accessor: "total", format: '"$"#,##0.00' })
  .build();

const products = createExcelSchema<Product>()
  .column("sku", { header: "SKU", accessor: "sku" })
  .column("stock", { header: "In stock", accessor: "stock" })
  .build();

export async function exportAll(orderRows: Order[], productRows: Product[]) {
  const workbook = createWorkbook();
  workbook
    .sheet("Orders", { freezePane: { rows: 1 } })
    .table("orders", { schema: orders, rows: orderRows });
  workbook.sheet("Inventory").table("products", { schema: products, rows: productRows });
  await workbook.writeToFile("./export.xlsx");
}
```

`.sheet()` returns the sheet, and `.table()` on a buffered sheet returns the sheet again, so calls chain. Charts and pivots need one unbroken chain from the tables they read (see [charts and pivots](charts-and-pivots.md)).

## Table options

`.table(id, options)`. Table ids are unique per sheet.

| Option                       | Purpose                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------- |
| `schema`                     | the schema                                                                            |
| `rows`                       | the rows (buffered builder; streams use `commit`)                                     |
| `context`                    | required when the schema declares a context type                                      |
| `title`                      | a title row above the headers, text or `({ ctx }) => text` (report mode)              |
| `select`                     | `{ include: [...] }` or `{ exclude: [...] }`: column, group or dynamic ids            |
| `theme`                      | overrides the schema's theme for this table                                           |
| `defaults`                   | header, summary and body defaults, `rowHeight` ([styling](styling.md#table-defaults)) |
| `autoFilter`                 | filter buttons (off for reports, on for excel-tables)                                 |
| `groupSubRows`               | fold each record's sub-rows under its first row; `{ collapsed: true }` (report mode)  |
| `name`, `style`, `totalsRow` | excel-table mode only                                                                 |

## Sheet options

| Option                                          | Purpose                                                                                                                                                                |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `freezePane: { rows, columns }`                 | keep the header (and id columns) visible. `rows: "header"` freezes through the first table's header (title and group headers included); a number counts worksheet rows |
| `tablesPerRow`, `tableColumnGap`, `tableRowGap` | layout of several tables                                                                                                                                               |
| `rightToLeft`                                   | mirrored sheet for RTL languages                                                                                                                                       |
| `showGridLines`, `zoom`, `tabColor`             | view: `false`, 10–400, `"1F6FEB"`                                                                                                                                      |
| `visibility`                                    | `"hidden"` or `"veryHidden"`; at least one sheet must stay visible                                                                                                     |
| `place`                                         | `{ before: "Data" }` or `{ after: "Data" }`: show the tab next to an earlier sheet (a stream also takes its handle)                                                    |
| `print`                                         | page setup, see below                                                                                                                                                  |
| `protection`                                    | `true` or permissions                                                                                                                                                  |

```ts
import { createWorkbook, headerFooter } from "typed-xlsx";

createWorkbook().sheet("Invoices", {
  print: {
    orientation: "landscape",
    paperSize: "A4",
    fitTo: "width", // or "page", { width, height }; or scale: 80
    margins: { top: 1 }, // inches; others keep Excel's defaults
    footer: { right: ["Page ", headerFooter.pageNumber, " of ", headerFooter.pageCount] },
    repeatHeaderRows: true, // first table's header rows on every page, title excluded
  },
});
```

Also `gridLines`, `headings`, `center: { horizontal, vertical }`, `header`. Header/footer text is literal (`&` is kept); fields are `headerFooter.pageNumber`, `pageCount`, `date`, `time`, `sheetName`, `fileName`. `repeatHeaderRows: { includeTitle: true }` repeats the title too. `area: ["head", "invoices"]` prints only those tables and blocks of the sheet (one rectangle around all the ids given); `pageBreaks: { after: ["invoices"] }` starts a new page below a table or block. A `groupBy` level with `pageBreak: true` starts each of its groups on a new page.

`createWorkbook({ protection: { password, structure: true } })` locks the tab structure.

## Text over Excel's cell limit

A cell holds at most 32,767 characters. By default longer text (a value, header, title or group header) throws, naming the cell. For free text such as survey answers, `createWorkbook({ textOverflow: "truncate" })` (also accepted by `createWorkbookStream`) cuts it to 32,767 characters ending with `…` and writes the file. Text within the limit is untouched. A native excel table's headers are never cut (they name the columns): one over the limit still throws. Truncation loses text: split the value yourself if all of it must survive.

## Stored formula values

`formulaValues` on `createWorkbook` and `createWorkbookStream`: `"all"` (default) stores the computed value next to every formula typed-xlsx can compute for certain (report and excel-table formula columns, totals rows, summary formulas over a column), so file previews and pandas/openpyxl show numbers. `"excel-table"` stores values only in excel-table mode, as before 5.4; use it for large formula-heavy exports read only in Excel. Excel recalculates on open either way. Details in [formulas.md](formulas.md#formula-columns).

## File properties

`createWorkbook({ properties: { title, subject, author, keywords, description, category, company, created, modified } })` (also `createWorkbookStream`) writes Excel's File > Info properties. All optional; `keywords` may be an array; `created`/`modified` are written only when passed (`new Date()` for the export time). Nothing is written without `properties`.

## Several tables on a sheet

Tables stack top to bottom, one empty row apart. With `tablesPerRow`, they fill each row of the layout left to right: KPI blocks, a dashboard of small tables, sections side by side.

```ts
import { createExcelSchema, createWorkbook } from "typed-xlsx";

type Kpi = { metric: string; value: number };

const kpis = createExcelSchema<Kpi>()
  .column("metric", { header: "Metric", accessor: "metric" })
  .column("value", { header: "Value", accessor: "value", format: "#,##0" })
  .build();

createWorkbook()
  .sheet("Dashboard", { tablesPerRow: 3, tableColumnGap: 1, tableRowGap: 2 })
  .table("revenue", { title: "Revenue", schema: kpis, rows: [{ metric: "MRR", value: 48000 }] })
  .table("customers", {
    title: "Customers",
    schema: kpis,
    rows: [{ metric: "Active", value: 312 }],
  })
  .table("support", {
    title: "Support",
    schema: kpis,
    rows: [{ metric: "Open tickets", value: 17 }],
  });
```

Different schemas can share a sheet; each table keeps its own headers and summary rows. Stacked tables share worksheet columns, so give them similar column widths or place them side by side.

## Report headers and KPIs: blocks

A title, a subtitle, label and value lines (period, filters, currency), a logo and KPI tiles above or beside a table are a `.block()`, not a two-column table. A fake header table becomes the sheet's first table, so `freezePane: { rows: "header" }` and `print.repeatHeaderRows` lock to it instead of the data.

```ts
import { createExcelSchema, createWorkbook } from "typed-xlsx";

type Invoice = { id: string; customer: string; total: number };

const schema = createExcelSchema<Invoice>()
  .column("id", { header: "Invoice", accessor: "id" })
  .column("customer", { header: "Customer", accessor: "customer" })
  .column("total", { header: "Total", accessor: "total", format: "#,##0.00" })
  .build();

createWorkbook()
  .sheet("Invoices", { freezePane: { rows: "header" } })
  .table("invoices", { schema, rows: [] })
  // Declared after the table so its KPIs can read it; `place` puts it above.
  .block("head", ({ refs }) => ({
    place: { above: "invoices" },
    title: "Q1 invoices",
    fields: [{ label: "Period", value: "Jan to Mar 2026" }],
    kpis: [
      { label: "Total", value: refs.table("invoices").column("total").sum(), format: "#,##0" },
      { label: "Invoices", value: refs.table("invoices").column("id").countA() },
      { label: "Late", value: 12 },
    ],
  }));
```

- `place`: `{ above | below | leftOf | rightOf: id }` of a table or block declared earlier on the sheet. Without it, the block takes the next layout slot like a table.
- KPI values: any formula over `refs.table(id)`, the same column object as `tables.x` in schema formulas (`sum`, `average`, `min`, `max`, `count` = COUNT, `countA` = COUNTA, `countBlank`, `countIf`, `sumIf`, `averageIf`, `lookup`, `summary`), combined with `fx` (`({ refs, fx }) => …`, such as `fx.safeDiv(a.sum(), b.sum())`). Count rows with `countA()` on an id column: `count()` on a column with no numbers or dates is a type error (COUNT would show 0). They are live formulas with a stored value; over an Excel table they use structured references.
- Field and KPI values come in three kinds: static (`rows.length`), a formula (above; fields too, such as `column("date").max()`), or computed in TypeScript with `refs.table(id).reduce({ init, step, finalize? })`, the twin of a summary's `s.cell`. `step(acc, row, index)` gets each record as given to the table (typed with the schema's row type), once per record (records only under `groupBy`); the cell holds the plain value with the item's `format`, and has no number format without one: pass `format`, as the unit of the result cannot be guessed. `finalize` is required when the accumulator is not text, a number, a boolean, a date or null. Schema `tables` have no `reduce`: formula columns stay formulas.
- A block never widens a table column: KPI tiles span as many of the table's columns as they need and wrap.
- Theme slots `blockTitle`, `blockSubtitle`, `blockFieldLabel`, `blockFieldValue`, `blockKpiLabel`, `blockKpiValue`; per block, `theme` and `style`.
- `print.repeatHeaderRows: { includeBlocks: true }` repeats the blocks above the table on every page; by default only the header repeats.
- Streaming: `sheet.block(id, { … })` takes an object and values from the handle, `sales.column("revenue").sum()` or `sales.reduce({ init, step })`, mixed in one block. Declare it before committing rows to that table: rows are not kept, so formulas and `reduce` only see rows committed after it.

## Column selection

One schema, several exports. `select` takes ids declared with `.column()`, `.group()` or `.dynamic()`:

```ts
import { createExcelSchema, createWorkbook } from "typed-xlsx";

type User = { name: string; email: string; internalNote: string };

const users = createExcelSchema<User>()
  .column("name", { accessor: "name" })
  .column("email", { accessor: "email" })
  .column("internalNote", { accessor: "internalNote" })
  .build();

const workbook = createWorkbook();
workbook
  .sheet("Public")
  .table("public", { schema: users, rows: [], select: { exclude: ["internalNote"] } });
workbook
  .sheet("Contacts")
  .table("contacts", { schema: users, rows: [], select: { include: ["name", "email"] } });
```

When the caller decides the columns at runtime (a user picks them in your UI), type the list with `SchemaColumnId<typeof schema>` and validate the input against it.

## Excel tables

`createExcelSchema<Row>({ mode: "excel-table" })` writes a native table (Ctrl+T in Excel): filter and sort buttons, banded rows, a totals row, structured references that survive sorting and inserted rows. Power Query and pivots read it by name.

```ts
import { createExcelSchema, createWorkbook } from "typed-xlsx";

type Deal = { id: string; stage: string; amount: number };

const deals = createExcelSchema<Deal>({ mode: "excel-table" })
  .column("id", { header: "Deal", accessor: "id", totalsRow: { label: "Total" } })
  .column("stage", { header: "Stage", accessor: "stage" })
  .column("amount", {
    header: "Amount",
    accessor: "amount",
    format: "#,##0",
    totalsRow: { function: "sum" },
  })
  .build();

createWorkbook().sheet("Pipeline").table("deals", {
  schema: deals,
  rows: [],
  name: "Pipeline",
  style: "TableStyleMedium2",
  totalsRow: true,
});
```

- `style`: `TableStyleLight1`–`21`, `TableStyleMedium1`–`28`, `TableStyleDark1`–`11`. Column styles apply on top.
- No summary rows (use `totalsRow`), no sub-rows (flatten first), one header row (groups stay flat).
- Table `name` must be unique in the workbook; it defaults to the table id.

## Protection and editable sheets

Every cell is locked by default, but locking only applies on a protected sheet. To make an input sheet: unlock the input columns, hide formulas you don't want shown, protect the sheet.

```ts
import { createExcelSchema, createWorkbook } from "typed-xlsx";

type Renewal = { account: string; target: number };

const renewals = createExcelSchema<Renewal>()
  .column("account", { accessor: "account" })
  .column("target", { accessor: "target", style: { protection: { locked: false } } })
  .column("uplift", {
    formula: ({ refs }) => refs.column("target").mul(0.08),
    style: { protection: { hidden: true } },
  })
  .build();

createWorkbook()
  .sheet("Renewals", {
    protection: { password: "ops", selectLockedCells: false, sort: true, autoFilter: true },
  })
  .table("renewals", {
    schema: renewals,
    rows: [],
    defaults: { cells: { unlocked: { preset: "cell.input" } } },
  });
```

Sheet passwords deter accidental edits; they are not encryption. For a password to open the file, see the next section.

## Password to open (encryption)

`encryptWorkbook()` from `typed-xlsx/encrypt` encrypts a finished file (ECMA-376 Agile Encryption: AES-256, SHA-512, 100,000 rounds). Excel asks for the password before opening it. It is a separate entry, so the main bundle doesn't grow.

```ts
import { createExcelSchema, createWorkbook } from "typed-xlsx";
import { encryptWorkbook } from "typed-xlsx/encrypt";

const schema = createExcelSchema<{ name: string }>().column("name", { accessor: "name" }).build();
const workbook = createWorkbook();
workbook.sheet("S").table("t", { schema, rows: [{ name: "Alice" }] });

const bytes: Uint8Array = await encryptWorkbook(await workbook.toUint8Array(), {
  password: "s3cret",
});
```

- The source can be a `Uint8Array`, an `ArrayBuffer`, a `Blob` (`toBlob()`) or a `ReadableStream` (the stream builder's `toReadableStream()`). The result is always a `Uint8Array`.
- Holds the whole file in memory (input plus output); key derivation takes about 0.7 s.
- The password must be 1 to 255 characters; the input must be an .xlsx (ZIP) that isn't already encrypted. Otherwise it throws.
- Only Web Crypto is used: Node 22.12+, Bun, Deno, Workers, and browsers on https pages.

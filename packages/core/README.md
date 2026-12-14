<p align="center">
  <a href="https://typed-xlsx.chronicstone.dev">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ChronicStone/typed-xlsx/main/.github/assets/banner-dark.png" />
      <img alt="typed-xlsx: Excel reports, type-checked. Write one TypeScript schema and get real formulas, styles, native tables and charts, buffered or streamed, from one row to a million." src="https://raw.githubusercontent.com/ChronicStone/typed-xlsx/main/.github/assets/banner-light.png" width="100%" />
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://npmjs.com/package/typed-xlsx"><img alt="npm version" src="https://img.shields.io/npm/v/typed-xlsx?style=flat&colorA=0a1f15&colorB=07844a" /></a>
  <a href="https://npmjs.com/package/typed-xlsx"><img alt="npm downloads" src="https://img.shields.io/npm/dm/typed-xlsx?style=flat&colorA=0a1f15&colorB=07844a" /></a>
  <a href="https://bundlephobia.com/result?p=typed-xlsx"><img alt="bundle size" src="https://img.shields.io/bundlephobia/minzip/typed-xlsx?style=flat&colorA=0a1f15&colorB=07844a&label=minzip" /></a>
  <img alt="zero dependencies" src="https://img.shields.io/badge/dependencies-0-07844a?style=flat&colorA=0a1f15" />
  <a href="https://github.com/ChronicStone/typed-xlsx/blob/main/LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/ChronicStone/typed-xlsx?style=flat&colorA=0a1f15&colorB=07844a" /></a>
</p>

<p align="center">
  <a href="https://typed-xlsx.chronicstone.dev/getting-started/quick-start"><b>Quick start</b></a>
  &nbsp;·&nbsp;
  <a href="https://typed-xlsx.chronicstone.dev/playground">Playground</a>
  &nbsp;·&nbsp;
  <a href="https://typed-xlsx.chronicstone.dev/getting-started/comparison">vs ExcelJS and SheetJS</a>
  &nbsp;·&nbsp;
  <a href="https://typed-xlsx.chronicstone.dev">Docs</a>
</p>

<br />

typed-xlsx is a TypeScript library for generating Excel files. You define the columns of a report once, typed against your row type, and it writes the .xlsx for you: header row, values, number formats and styles. If an accessor points to a field that doesn't exist on your type, it doesn't compile.

It works the same for a simple data export and for a big styled report. Formulas, totals, Excel tables and charts are all optional, you add them to the schema when you need them. For large exports there's a streaming version that takes the same schema.

It only writes .xlsx files, it doesn't read them.

```bash
npm install typed-xlsx
```

No runtime dependencies. Works on Node.js, Bun, Deno, browsers and Workers. `await workbook.toUint8Array()` and `await workbook.toBlob()` compress with Node's zlib where it exists and with the Web `CompressionStream` elsewhere, so the file is the same size in every runtime. See [Installation](https://typed-xlsx.chronicstone.dev/getting-started/installation).

Requires Node.js 22.12+ (or Bun, or Deno) and TypeScript 5.7 or later with `strictNullChecks` on (it is part of `strict`). The type declarations do not need `@types/node`. The package is ESM; CommonJS projects can `require()` it.

Upgrading from 5.x? The [v5 to v6 guide](https://typed-xlsx.chronicstone.dev/migration/v5-to-v6) lists each breaking change with the code before and after.

## Basic export

```ts
import { createExcelSchema, createWorkbook } from "typed-xlsx";

type User = { name: string; email: string; createdAt: Date };

const users: User[] = [
  { name: "Ada Lovelace", email: "ada@example.com", createdAt: new Date("2026-03-14") },
];

const userSchema = createExcelSchema<User>()
  .column("name", { header: "Name", accessor: "name" })
  .column("email", { header: "Email", accessor: "email" })
  .column("signedUp", {
    header: "Signed up",
    accessor: "createdAt",
    style: { numFmt: "yyyy-mm-dd" },
  })
  .build();

const workbook = createWorkbook();
workbook.sheet("Users").table("users", { rows: users, schema: userSchema });
await workbook.writeToFile("./users.xlsx");
```

Dates are written as real Excel dates with the format you give, and column widths are set from the content.

## Formulas, totals and styles

Same idea with more in it. `Total` is an Excel formula (`=(C2*D2)` in the file) and gets a SUM row under the table. If you'd rather not have formulas in the file, `s.cell()` computes the total in TypeScript at export and writes the value. Every computed value works both ways: a formula Excel computes, or a value your code computes when the file is built. Each formula cell also stores the value computed at export, so file previews and libraries that read stored values (pandas, openpyxl with `data_only=True`) show the result; Excel recalculates on open either way. Formulas whose result can't be computed safely (`fx.call`, `TODAY`, `TEXT`, and a few others) are stored without a value. `createWorkbook({ formulaValues: "excel-table" })` limits stored values to Excel table formula columns and totals rows, as before 5.4.

```ts
import { createExcelSchema, createWorkbook } from "typed-xlsx";

type Invoice = {
  id: string;
  customer: { name: string };
  qty: number;
  unitPrice: number;
  status: "paid" | "due" | "late";
};

const money = { numFmt: "$#,##0.00" };

const invoices = createExcelSchema<Invoice>()
  .column("id", { header: "Invoice #", accessor: "id" })
  .column("customer", { header: "Customer", accessor: "customer.name" })
  .column("qty", { header: "Qty", accessor: "qty" })
  .column("price", { header: "Unit price", accessor: "unitPrice", style: money })
  .column("total", {
    header: "Total",
    formula: ({ refs }) => refs.column("qty").mul(refs.column("price")), // written as =(C2*D2)
    style: money,
    summary: (s) => [s.formula("sum")], // a SUM row under the data
  })
  .column("status", {
    header: "Status",
    type: "badge",
    accessor: "status",
    variants: {
      paid: { style: { fill: { color: "DCFCE7" } } },
      due: { style: { fill: { color: "FEF3C7" } } },
      late: { style: { fill: { color: "FEE2E2" } } },
    },
  })
  .build();

const rows: Invoice[] = [
  { id: "INV-001", customer: { name: "Acme Corp" }, qty: 3, unitPrice: 210, status: "due" },
  { id: "INV-002", customer: { name: "Globex" }, qty: 40, unitPrice: 8.5, status: "paid" },
];

const workbook = createWorkbook();
workbook
  .sheet("Invoices", { freezePane: { rows: 1 } })
  .table("invoices", { rows, schema: invoices });

await workbook.writeToFile("./invoices.xlsx"); // or toBuffer() for an HTTP response
```

Typos like `accessor: "customer.nam"` or `refs.column("totl")` are type errors.

## Report header over grouped rows

A block above the table holds the title and KPIs. `groupBy` puts the rows under one label row per region, with a subtotal row per group that Excel can fold.

```ts
type Sale = { region: string; rep: string; amount: number; late: boolean };

const schema = createExcelSchema<Sale>()
  .column("region", { header: "Region", accessor: "region" })
  .column("rep", { header: "Rep", accessor: "rep", summary: (s) => [s.label("Total")] })
  .column("amount", {
    header: "Amount",
    accessor: "amount",
    format: "#,##0",
    summary: (s) => [s.formula("sum")], // SUBTOTAL() per group and for the grand total
  })
  .build();

await createWorkbook()
  .sheet("Sales")
  .table("sales", {
    schema,
    rows: sales,
    groupBy: [{ column: "region", subtotals: true, subtotalLabel: ({ key }) => `${key} total` }],
  })
  .block("head", ({ refs }) => ({
    place: { above: "sales" },
    title: "Sales by region",
    kpis: [
      // An Excel formula over the record rows: =SUM(...)
      { label: "Revenue", value: refs.table("sales").column("amount").sum(), format: "#,##0" },
      // Computed in TypeScript when the file is built
      {
        label: "Late",
        value: refs
          .table("sales")
          .reduce({ init: () => 0, step: (n, row) => n + (row.late ? 1 : 0) }),
        format: "0",
      },
    ],
  }))
  .writeToFile("./sales.xlsx");
```

## Streaming large exports

When rows come from a database cursor, use `createWorkbookStream()` with the same schema. On Node, each batch goes to a temporary file so you can release the rows after `commit()`. Large batches can be compressed before the next page arrives.

```ts
import { createWorkbookStream } from "typed-xlsx";

const workbook = createWorkbookStream();
const table = await workbook.sheet("Invoices").table("invoices", { schema: invoices });

// cursor yields arrays of rows; for one row at a time pass { batchSize: 5_000 }
await table.commitPages(cursor);

await workbook.pipeToNode(response); // or writeToFile(), or a web ReadableStream
```

With `strings: "inline"`, file spooling and 5,000-row batches:

| Rows streamed |   Time | Peak memory (RSS) |
| ------------: | -----: | ----------------: |
|       200,000 | 0.99 s |           200 MiB |
|       500,000 | 2.40 s |           209 MiB |

These are medians of three runs with 11 styled columns on Node 26.12.1 and an Apple M5. At 500,000 rows, 6.0.1 took 7.45 s at the same 209 MiB median RSS. Some features (shared strings, images, merged cells, hyperlinks) still retain metadata in memory, so check peak RSS with your own schema before increasing concurrency.

If the rows are already in memory, the [same benchmark suite](https://github.com/ChronicStone/typed-xlsx/blob/main/packages/benchmark/artifacts/reports/stream/THROUGHPUT_2026-12-14.md) includes a 50,000-row buffered report with two formula columns. `toUint8Array()` took 115 ms, down from 481 ms on 6.0.1, and peak RSS fell from 407 to 130 MiB.

## Features

- Formulas that reference columns by name, summary rows, conditional styles
- Typed formula functions (`fx.ifError`, `fx.text`, `fx.eoMonth`, `countIf`, `sumIf`, ...) and `fx.call` for any other Excel function
- Native Excel tables (filters, totals row, structured references like `[@Revenue]`)
- Charts (bar, line, area, scatter, pie, combo) and pivot tables built from your tables
- Badges, checkboxes, hyperlinks, sparklines, images
- Cell notes and rich text (a font per run of text)
- Dropdowns and data validation, locked columns, freeze panes, themes, cell padding
- Print setup: orientation, paper size, fit to page, margins, headers and footers, repeated header rows, print area and page breaks by table or block
- Dynamic columns, grouped headers, reusable column sets, one row expanding into several sub-rows that fold into an outline
- Streaming from any page source with `table.commitPages()`: arrays, generators, paginated APIs, `ReadableStream`s, database cursors
- Grouped rows with subtotals that fold, up to 7 levels, each with its own subtotal label (`groupBy`, `subtotalLabel`)
- Report headers around a table: logo, title, filter lines, KPIs as Excel formulas or computed in TypeScript (`sheet.block()`, `reduce`)
- Totals and KPIs that read other totals (`refs.summary()`)
- Formulas, totals and lookups that read other tables (`.uses()`), and dropdowns that list another table's column
- Columns shown before or after another one, so a formula column can sit left of the columns it reads (`place: { before | after }`)
- Sheet tabs in any order, whatever order they are declared in (`.sheet(name, { place })`)
- Whole-row styles, icon sets
- No green "number stored as text" triangle on text columns of postcodes, SKUs or phone numbers (`errorIndicator: true` keeps it)
- Validation alerts that block a wrong value or only warn (`.error({ style })`)
- Password-to-open encryption (`typed-xlsx/encrypt`)

## Examples

Click a screenshot to open the workbook and its code in the playground.

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="https://typed-xlsx.chronicstone.dev/playground/customer-statement"><img alt="Customer statement: a letterhead block with logo above the ledger lines" src="https://raw.githubusercontent.com/ChronicStone/typed-xlsx/main/.github/assets/gallery/customer-statement.png" /></a>
      <br /><b>Customer statement</b><br />Header block with logo, row styles, print area
    </td>
    <td width="50%" valign="top">
      <a href="https://typed-xlsx.chronicstone.dev/playground/headcount-report"><img alt="Headcount report: KPI tiles over a summary per department" src="https://raw.githubusercontent.com/ChronicStone/typed-xlsx/main/.github/assets/gallery/headcount-report.png" /></a>
      <br /><b>Headcount report</b><br />KPIs as formulas, reduce and static values, groupBy in three levels
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="https://typed-xlsx.chronicstone.dev/playground/monthly-pnl"><img alt="Monthly P&amp;L: header block and KPIs over accounts grouped by section" src="https://raw.githubusercontent.com/ChronicStone/typed-xlsx/main/.github/assets/gallery/monthly-pnl.png" /></a>
      <br /><b>Monthly P&amp;L</b><br />Grouped rows with subtotals, totals that read other totals
    </td>
    <td width="50%" valign="top">
      <a href="https://typed-xlsx.chronicstone.dev/playground/project-budget-tracker"><img alt="Project budget tracker: budget used and remaining per project" src="https://raw.githubusercontent.com/ChronicStone/typed-xlsx/main/.github/assets/gallery/project-budget-tracker.png" /></a>
      <br /><b>Project budget tracker</b><br />Lookups and SUMIF across sheets, column and sheet place
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="https://typed-xlsx.chronicstone.dev/playground/streaming-fulfillment-export"><img alt="Streaming fulfillment export: 10,000 parcels grouped by warehouse under KPI tiles" src="https://raw.githubusercontent.com/ChronicStone/typed-xlsx/main/.github/assets/gallery/streaming-fulfillment.png" /></a>
      <br /><b>Streaming fulfillment export</b><br />Written in batches with the stream builder, streamed groupBy
    </td>
    <td width="50%" valign="top">
      <a href="https://typed-xlsx.chronicstone.dev/playground/deal-desk-quote-review"><img alt="Deal desk quote review: each quote expands into its line items" src="https://raw.githubusercontent.com/ChronicStone/typed-xlsx/main/.github/assets/gallery/subrow-quote-review.png" /></a>
      <br /><b>Deal desk quote review</b><br />Each quote expanded into its line items
    </td>
  </tr>
</table>

## Charts and pivot tables

```ts
createWorkbook()
  .sheet("2026")
  .table("sales", { schema: salesSchema, rows })
  .table("targets", { schema: targetSchema, rows: targetRows })
  .chart("performance", ({ refs }) => ({
    title: "Revenue vs target",
    marks: [
      refs.table("sales").bar({ x: "month", y: "revenue" }),
      refs.table("targets").line({ x: "month", y: "target", name: "Target" }),
    ],
  }));
```

Pivot tables use the same refs: `refs.table("sales").pivot({ rows: ["region"], values: { revenue: "sum" } })`. See the [charts](https://typed-xlsx.chronicstone.dev/charts/overview) and [pivot tables](https://typed-xlsx.chronicstone.dev/pivots/overview) docs.

## Not the right tool?

If you need to read or edit existing spreadsheets, or other formats than .xlsx, use [SheetJS](https://sheetjs.com) or [ExcelJS](https://github.com/exceljs/exceljs). There's a [comparison page](https://typed-xlsx.chronicstone.dev/getting-started/comparison) in the docs.

## For AI agents

typed-xlsx ships an [agent skill](https://github.com/ChronicStone/typed-xlsx/blob/main/packages/core/skills/typed-xlsx/SKILL.md) for Claude Code, Codex, Cursor and other coding agents: how to shape data for a sheet, which technique fits each column, multi-sheet and streamed exports, and what the type errors mean. Install it with `npx skills add ChronicStone/typed-xlsx`, or copy `node_modules/typed-xlsx/skills/typed-xlsx` into your agent's skills folder.

[`llms-full.txt`](https://typed-xlsx.chronicstone.dev/llms-full.txt) has the whole docs in one file, [`llms.txt`](https://typed-xlsx.chronicstone.dev/llms.txt) is the index. Any docs page is also available as Markdown by adding `.md` to the URL.

## Feedback

If you use typed-xlsx I'd be happy to hear what for, and what was annoying. [Open an issue](https://github.com/ChronicStone/typed-xlsx/issues/new/choose), even for something small.

## License

[MIT](https://github.com/ChronicStone/typed-xlsx/blob/main/LICENSE) © 2023-present [Cyprien Thao](https://github.com/ChronicStone)

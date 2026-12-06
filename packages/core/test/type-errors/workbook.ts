import { createExcelSchema, createWorkbook, createWorkbookStream } from "typed-xlsx";
import { createWorkbook as createCoreWorkbook } from "typed-xlsx/core";

type Sale = {
  month: string;
  region: string;
  revenue: number;
  orders: number;
  closed: boolean;
  orderedAt: Date;
  shippedAt: Date | null;
};

const sales = createExcelSchema<Sale>()
  .column("month", { accessor: "month" })
  .column("region", { accessor: "region" })
  .column("revenue", { accessor: "revenue", summary: (summary) => [summary.formula("sum")] })
  .column("orders", { accessor: "orders" })
  .column("closed", { type: "checkbox", accessor: "closed" })
  .column("orderedAt", { accessor: "orderedAt" })
  .column("shippedAt", { accessor: "shippedAt" })
  .build();

const excelSales = createExcelSchema<Sale>({ mode: "excel-table" })
  .column("month", { accessor: "month" })
  .column("revenue", { accessor: "revenue" })
  .build();

const rows: Sale[] = [];
const book = () => createWorkbook().sheet("Sales").table("sales", { schema: sales, rows });

// ── Valid usage keeps compiling ──────────────────────────────────────────────

book()
  .chart("revenue", ({ refs }) => ({
    title: "Revenue",
    marks: [refs.table("sales").bar({ x: "month", y: ["revenue", "orders"] })],
  }))
  .sheet("Analysis")
  .pivot("byRegion", ({ refs }) =>
    refs
      .sheet("Sales")
      .table("sales")
      .pivot({
        rows: ["region", { field: "orderedAt", by: ["year", "month"] }],
        values: { revenue: "sum", month: "count", orders: { aggregate: "average", name: "Avg" } },
      }),
  );

createWorkbook()
  .sheet("Table")
  .table("t", { schema: excelSales, rows, totalsRow: true, style: "TableStyleMedium2" });

// ── Sheets and tables ────────────────────────────────────────────────────────

// @error freezPane: Did you mean to write 'freezePane'?
createWorkbook().sheet("Sales", { freezPane: { rows: 1 } });

// @error titel: 'titel' is not a table option. Options:
createWorkbook().sheet("Sales").table("sales", { schema: sales, rows, titel: "Sales" });

// @error totalsRow: 'totalsRow' is not a table option
createWorkbook().sheet("Sales").table("sales", { schema: sales, rows, totalsRow: true });

createWorkbook()
  .sheet("Sales")
  // @error {: missing the following properties from type 'Sale'
  .table("sales", { schema: sales, rows: [{ month: "Jan" }] });

createWorkbook()
  .sheet("Sales")
  // @error "revenu": Did you mean '"revenue"'?
  .table("sales", { schema: sales, rows, select: { include: ["revenu"] } });

// ── Charts ───────────────────────────────────────────────────────────────────

book().chart("c", ({ refs }) => ({
  // @error titel: 'titel' is not a chart option. Options:
  titel: "Revenue",
  marks: [refs.table("sales").bar({ x: "month", y: "revenue" })],
}));

book().chart("c", ({ refs }) => ({
  // @error y: 'region' is not a numeric column. Numeric columns: orders, revenue
  marks: [refs.table("sales").bar({ x: "month", y: "region" })],
}));

book().chart("c", ({ refs }) => ({
  // @error y: Did you mean '"revenue"'?
  marks: [refs.table("sales").bar({ x: "month", y: "revenu" })],
}));

book().chart("c", ({ refs }) => ({
  // @error "region": 'region' is not a numeric column
  marks: [refs.table("sales").line({ x: "month", y: ["revenue", "region"] })],
}));

book().chart("c", ({ refs }) => ({
  // @error gapp: 'gapp' is not an option of this mark. Options:
  marks: [refs.table("sales").bar({ x: "month", y: "revenue", gapp: 10 })],
}));

book().chart("c", ({ refs }) => ({
  // @error "tables": '"tables"' is not assignable to parameter of type '"sales"'
  marks: [refs.table("tables").bar({ x: "month", y: "revenue" })],
}));

// ── Pivots ───────────────────────────────────────────────────────────────────

book().pivot("p", ({ refs }) =>
  // @error month: 'month' is not numeric, so it can only be counted
  refs.table("sales").pivot({ rows: ["region"], values: { month: "sum" } }),
);

book().pivot("p", ({ refs }) =>
  // @error revenue: Did you mean '"sum"'?
  refs.table("sales").pivot({ rows: ["region"], values: { revenue: "summ" } }),
);

book().pivot("p", ({ refs }) =>
  // @error "regoin": Did you mean '"region"'?
  refs.table("sales").pivot({ rows: ["regoin"], values: { revenue: "sum" } }),
);

book().pivot("p", ({ refs }) =>
  refs.table("sales").pivot({
    // @error field: 'shippedAt' can be blank
    rows: [{ field: "shippedAt", by: "month" }],
    values: { revenue: "sum" },
  }),
);

book().pivot("p", ({ refs }) =>
  refs.table("sales").pivot({
    // @error field: 'region' is not a date column. Date columns: orderedAt
    rows: [{ field: "region", by: "year" }],
    values: { revenue: "sum" },
  }),
);

book().pivot("p", ({ refs }) =>
  refs.table("sales").pivot({
    rows: ["region"],
    values: { revenue: "sum" },
    // @error sorted: 'sorted' is not a pivot option. Options:
    sorted: "ascending",
  }),
);

// ── Blocks ───────────────────────────────────────────────────────────────────

book()
  .block("head", ({ refs }) => ({
    place: { above: "sales" },
    title: "Sales",
    fields: [{ label: "Period", value: "Q1", format: "@" }],
    kpis: [
      { label: "Revenue", value: refs.table("sales").column("revenue").sum(), format: "#,##0" },
      { label: "Months", value: refs.table("sales").column("month").countA() },
      { label: "Late", value: 12 },
    ],
  }))
  // A KPI is any formula over the tables, with the helpers of schema formulas.
  .block("ratios", ({ refs, fx }) => ({
    place: { below: "sales" },
    kpis: [
      {
        label: "Revenue per order",
        value: fx.safeDiv(
          refs.table("sales").column("revenue").sum(),
          refs.table("sales").column("orders").sum(),
        ),
      },
      { label: "Rounded", value: refs.table("sales").column("revenue").average().round(2) },
      { label: "Closed", value: refs.table("sales").column("closed").countIf(true) },
      {
        label: "January",
        value: refs
          .table("sales")
          .lookup({ where: "month", is: "Jan", take: "revenue", fallback: 0 }),
      },
      { label: "Latest", value: refs.table("sales").column("orderedAt").max() },
    ],
  }))
  .block("note", () => ({ place: { rightOf: "head" }, subtitle: "Draft" }))
  .sheet("Summary")
  .block("kpis", ({ refs }) => ({
    kpis: [{ label: "Orders", value: refs.sheet("Sales").table("sales").column("orders").max() }],
  }));

// A field or KPI value is static, a formula, or computed in TypeScript with reduce().
book().block("totals", ({ refs }) => ({
  fields: [
    {
      label: "Last order",
      value: refs.table("sales").column("orderedAt").max(),
      format: "yyyy-mm-dd",
    },
    {
      label: "Regions",
      value: refs.table("sales").reduce({
        init: () => new Set<string>(),
        step: (seen, row) => seen.add(row.region),
        finalize: (seen) => seen.size,
      }),
    },
  ],
  kpis: [
    { label: "Revenue", value: refs.table("sales").column("revenue").sum() },
    {
      label: "Closed",
      value: refs
        .table("sales")
        .reduce({ init: () => 0, step: (n, row) => n + (row.closed ? 1 : 0) }),
    },
    {
      label: "Months",
      value: refs
        .sheet("Sales")
        .table("sales")
        .reduce({
          init: () => [] as string[],
          step: (months, row, index) => (index < 3 ? [...months, row.month] : months),
          finalize: (months) => months.join(", "),
        }),
    },
  ],
}));

book().block("b", ({ refs }) => ({
  kpis: [
    {
      label: "x",
      // @error revenu: Property 'revenu' does not exist on type 'Sale'
      value: refs.table("sales").reduce({ init: () => 0, step: (n, row) => n + row.revenu }),
    },
  ],
}));

book().block("b", ({ refs }) => ({
  kpis: [
    {
      label: "x",
      // @error {: Property 'finalize' is missing
      value: refs.table("sales").reduce({ init: () => new Set<string>(), step: (seen) => seen }),
    },
  ],
}));

book().block("b", ({ refs }) => ({
  kpis: [
    {
      label: "x",
      value: refs.table("sales").reduce({
        init: () => 0,
        step: (n) => n + 1,
        // @error finalize: Type '(n: number) => { n: number; }' is not assignable
        finalize: (n) => ({ n }),
      }),
    },
  ],
}));

// @error titel: 'titel' is not a block option. Options:
book().block("b", () => ({ titel: "Sales" }));

book().block("b", () => ({
  // @error fromat: 'fromat' is not a KPI option. Options:
  kpis: [{ label: "Revenue", value: 1, fromat: "0" }],
}));

book().block("b", () => ({
  // @error fromat: 'fromat' is not a field option. Options:
  fields: [{ label: "Period", value: "Q1", fromat: "@" }],
}));

// @error above: Type '"orders"' is not assignable to type '"sales"'
book().block("b", () => ({ place: { above: "orders" }, title: "x" }));

book().block("b", ({ refs }) => ({
  // @error refs: 'region' is not a number column, so sum() can't add it up. Use countA() or countIf() on it
  kpis: [{ label: "x", value: refs.table("sales").column("region").sum() }],
}));

// COUNT counts numbers and dates only: on a text column it is always 0.
book().block("b", ({ refs }) => ({
  kpis: [
    // @error refs: 'region' holds no numbers or dates, so count() is always 0. Use countA() to count rows, or countIf()
    { label: "x", value: refs.table("sales").column("region").count() },
    // @error refs: 'closed' holds no numbers or dates, so count() is always 0
    { label: "y", value: refs.sheet("Sales").table("sales").column("closed").count() },
    { label: "Orders", value: refs.table("sales").column("revenue").count() },
    { label: "Shipped", value: refs.table("sales").column("shippedAt").count() },
    { label: "Rows", value: refs.table("sales").column("region").countA() },
  ],
}));

book().block("b", ({ refs }) => ({
  // @error "revenu": is not assignable to parameter of type
  kpis: [{ label: "x", value: refs.table("sales").column("revenu").sum() }],
}));

book().block("b", ({ refs }) => ({
  // @error "tables": '"tables"' is not assignable to parameter of type '"sales"'
  kpis: [{ label: "x", value: refs.table("tables").column("revenue").sum() }],
}));

// @error "sales": is already used on this sheet
book().block("sales", () => ({ title: "x" }));

// ── Streams ──────────────────────────────────────────────────────────────────

export async function stream() {
  const workbook = createWorkbookStream();
  const table = await workbook.sheet("Sales").table("sales", { schema: sales });
  // @error month: Type 'number' is not assignable to type 'string'
  await table.commit({ rows: [{ ...rows[0]!, month: 1 }] });

  workbook.sheet("Dashboard").chart("c", {
    // @error titel: 'titel' is not a chart option
    titel: "x",
    marks: [table.bar({ x: "month", y: "revenue" })],
  });

  workbook.sheet("Sales").block("head", {
    place: { above: "sales" },
    fields: [{ label: "Last order", value: table.column("orderedAt").max() }],
    kpis: [
      { label: "Revenue", value: table.column("revenue").sum() },
      {
        label: "Closed",
        value: table.reduce({ init: () => 0, step: (n, row) => n + (row.closed ? 1 : 0) }),
      },
    ],
  });

  workbook.sheet("Sales").block("r", {
    // @error regoin: Property 'regoin' does not exist on type 'Sale'
    kpis: [{ label: "x", value: table.reduce({ init: () => "", step: (_, row) => row.regoin }) }],
  });

  workbook.sheet("Sales").block("b", {
    // @error titel: 'titel' is not a block option
    titel: "x",
  });

  workbook.sheet("Sales").block("b", {
    // @error table: 'month' is not a number column, so sum() can't add it up
    kpis: [{ label: "x", value: table.column("month").sum() }],
  });

  workbook.sheet("Sales").block("c", {
    // @error table: 'month' holds no numbers or dates, so count() is always 0
    kpis: [{ label: "x", value: table.column("month").count() }],
  });
}

// ── Inputs that used to crash at write time ──────────────────────────────────

book().chart("c", ({ refs }) => ({
  // @error x: Type 'number' is not assignable to type
  marks: [refs.table("sales").bar({ x: 123, y: "revenue" })],
}));

book().pivot("p", ({ refs }) =>
  // @error rows: A pivot needs at least one row field
  refs.table("sales").pivot({ rows: [], values: { revenue: "sum" } }),
);

book().pivot("p", ({ refs }) =>
  // @error revenue: is not assignable to type
  refs.table("sales").pivot({ rows: ["region"], values: { revenue: {} } }),
);

book().pivot("p", ({ refs }) =>
  // @error rows: Pivot fields are a list
  refs.table("sales").pivot({ rows: "region", values: { revenue: "sum" } }),
);

// ── typed-xlsx/core has no sparklines ───────────────────────────────────────

const trend = createExcelSchema<{ jan: number; feb: number }>()
  .column("jan", { accessor: "jan" })
  .column("feb", { accessor: "feb" })
  .column("spark", { type: "sparkline", source: ["jan", "feb"] })
  .build();
// @error {: ✗ column 'spark' is a sparkline, which typed-xlsx/core does not include
createCoreWorkbook().sheet("S").table("t", { schema: trend, rows: [] });

import { createExcelSchema, createWorkbook, createWorkbookStream } from "typed-xlsx";

type Invoice = {
  id: string;
  customer: string;
  region: string;
  amount: number;
  issuedOn: Date;
};

const invoices = createExcelSchema<Invoice>()
  .column("id", { accessor: "id" })
  .column("customer", { accessor: "customer" })
  .column("region", { accessor: "region" })
  .column("amount", { accessor: "amount", summary: (summary) => [summary.formula("sum")] })
  .column("issuedOn", { accessor: "issuedOn" })
  .build();

const excelInvoices = createExcelSchema<Invoice>({ mode: "excel-table" })
  .column("customer", { accessor: "customer" })
  .column("amount", { accessor: "amount" })
  .build();

const rows: Invoice[] = [];

export function valid() {
  return createWorkbook()
    .sheet("Receivables")
    .table("invoices", {
      schema: invoices,
      rows,
      groupBy: [
        {
          column: "region",
          sort: "asc",
          subtotals: true,
          subtotalLabel: ({ key, count }) => `${key?.toUpperCase() ?? "(none)"} total (${count})`,
        },
        {
          column: "customer",
          // The key is typed from the column: a string here.
          label: ({ key, count }) => `${key?.toUpperCase() ?? "(none)"} (${count})`,
          subtotals: true,
          collapsed: true,
          pageBreak: false,
          style: { header: { font: { italic: true } } },
        },
        { column: "issuedOn", label: ({ key }) => key?.toISOString().slice(0, 10) ?? "" },
      ],
    });
}

export function unknownColumn() {
  return createWorkbook()
    .sheet("Receivables")
    .table("invoices", {
      schema: invoices,
      rows,
      // @error column: Type '"custmer"' is not assignable
      groupBy: [{ column: "custmer" }],
    });
}

export function excludedColumn() {
  return createWorkbook()
    .sheet("Receivables")
    .table("invoices", {
      schema: invoices,
      rows,
      select: { exclude: ["region"] },
      // @error column: Type '"region"' is not assignable
      groupBy: [{ column: "region" }],
    });
}

export function tooManyLevels() {
  return createWorkbook()
    .sheet("Receivables")
    .table("invoices", {
      schema: invoices,
      rows,
      groupBy: [
        { column: "region" },
        { column: "customer" },
        { column: "id" },
        { column: "amount" },
        { column: "issuedOn" },
        { column: "region" },
        { column: "customer" },
        // @error {: groupBy takes at most 7 levels
        { column: "id" },
      ],
    });
}

export function excelTable() {
  return createWorkbook()
    .sheet("Receivables")
    .table("invoices", {
      schema: excelInvoices,
      rows,
      // @error groupBy: 'groupBy' is not a table option
      groupBy: [{ column: "customer" }],
    });
}

export function chartOfGroupedTable() {
  return createWorkbook()
    .sheet("Receivables")
    .table("invoices", { schema: invoices, rows, groupBy: [{ column: "region" }] })
    .chart("byRegion", ({ refs }) => ({
      // @error bar: Property 'bar' does not exist on type 'GroupedChartTable'
      marks: [refs.table("invoices").bar({ x: "region", y: "amount" })],
    }));
}

export function pivotOfGroupedTable() {
  return createWorkbook()
    .sheet("Receivables")
    .table("invoices", { schema: invoices, rows, groupBy: [{ column: "region" }] })
    .pivot("byRegion", ({ refs }) =>
      // @error pivot: Property 'pivot' does not exist on type 'GroupedChartTable'
      refs.table("invoices").pivot({ rows: ["region"], values: { amount: "sum" } }),
    );
}

export async function stream() {
  const workbook = createWorkbookStream();
  const table = await workbook.sheet("Receivables").table("invoices", {
    schema: invoices,
    groupBy: [
      {
        column: "customer",
        label: ({ key }) => key ?? "(none)",
        subtotals: true,
        // Subtotal rows are written after the group's rows: the count is known.
        subtotalLabel: ({ key, count }) => `${key ?? "(none)"} total (${count})`,
      },
    ],
  });
  await table.commit({ rows });
  // @error line: Property 'line' does not exist on type 'WorkbookGroupedTableStream<Invoice, { id: string; amount: number; customer: string; region: string; issuedOn: Date; }>'
  table.line({ x: "customer", y: "amount" });

  await workbook.sheet("Other").table("invoices", {
    schema: invoices,
    // @error count: Property 'count' does not exist on type 'StreamRowGroupLabelContext
    groupBy: [{ column: "customer", label: ({ count }) => String(count) }],
  });

  await workbook.sheet("Sorted").table("invoices", {
    schema: invoices,
    // @error sort: 'sort' is not available on a streamed table: its rows are not kept
    groupBy: [{ column: "customer", sort: "asc" }],
  });
}

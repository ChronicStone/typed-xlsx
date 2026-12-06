// Compiled with `declaration: true`: a library that exports a workbook, schemas, a column set, a
// block and a streamed table handle must emit its .d.ts without TS4023, TS4094 or TS7056.
import {
  createExcelSchema,
  createWorkbook,
  createWorkbookStream,
  defineColumns,
  type ReportSchemaDefinition,
} from "typed-xlsx";
import { createWorkbook as createCoreWorkbook } from "typed-xlsx/core";
import { encryptWorkbook } from "typed-xlsx/encrypt";

type Invoice = {
  id: string;
  customer: string;
  region: string;
  postcode: string;
  amount: number;
  status: "open" | "late";
};
type Rate = { code: string; rate: number };
type Context = { fx: number };

export const rates = createExcelSchema<Rate>()
  .column("code", { accessor: "code" })
  .column("rate", { accessor: "rate" })
  .build();

export const audit = defineColumns<Invoice>()
  .uses({ rates })
  .column("rateSum", { formula: ({ tables }) => tables.rates.column("rate").sum() });

export const invoices = createExcelSchema<Invoice, Context>()
  .uses({ rates })
  .column("id", { accessor: "id", summary: (s) => [s.label("Total")] })
  .column("customer", { accessor: "customer" })
  .column("region", { accessor: "region" })
  .column("postcode", { accessor: "postcode", errorIndicator: true })
  .column("amount", {
    accessor: (row, ctx) => row.amount * ctx.fx,
    iconSet: { icons: "3-arrows" },
    summary: (s) => [s.formula("sum")],
  })
  .column("eur", {
    formula: ({ refs, tables }) =>
      refs
        .column("amount")
        .mul(
          tables.rates.lookup({
            where: "code",
            is: refs.column("region"),
            take: "rate",
            fallback: 1,
          }),
        ),
    place: { before: "customer" },
  })
  .column("status", {
    accessor: "status",
    validation: (v) => v.list(["open", "late"]).error({ style: "warning" }),
  })
  .columns(audit)
  .rows({ style: ({ row }) => (row.status === "late" ? { fill: { color: "FEE2E2" } } : undefined) })
  .build();

export const book = createWorkbook()
  .sheet("Rates")
  .table("fx", { schema: rates, rows: [] })
  .sheet("Invoices", { place: { before: "Rates" }, print: { area: ["head", "inv"] } })
  .table("inv", {
    schema: invoices,
    rows: [],
    context: { fx: 1 },
    tables: ({ refs }) => ({ rates: refs.sheet("Rates").table("fx") }),
    groupBy: [{ column: "region", subtotals: true, label: ({ key, count }) => `${key}: ${count}` }],
  })
  .block("head", ({ refs, fx }) => ({
    place: { above: "inv" },
    title: "Invoices",
    kpis: [
      { label: "Total", value: refs.table("inv").column("amount").sum() },
      {
        label: "Average",
        value: fx.safeDiv(
          refs.table("inv").column("amount").sum(),
          refs.table("inv").column("id").countA(),
        ),
      },
    ],
  }));

export const core = createCoreWorkbook()
  .sheet("A")
  .table("fx", { schema: rates, rows: [] })
  .block("b", ({ refs }) => ({
    kpis: [{ label: "n", value: refs.table("fx").column("rate").sum() }],
  }));

export function invoiceReport(
  schema: ReportSchemaDefinition<Invoice, any, any, any, any, any, any>,
  rows: Invoice[],
) {
  return { schema, rows };
}

export async function streamed() {
  const workbook = createWorkbookStream();
  const ratesSheet = workbook.sheet("Rates");
  const fx = await ratesSheet.table("fx", { schema: rates });
  const sheet = workbook.sheet("Invoices", { place: { before: ratesSheet } });
  const table = await sheet.table("inv", {
    schema: invoices,
    context: { fx: 1 },
    tables: { rates: fx },
    groupBy: [{ column: "region" }],
  });
  sheet.block("head", { kpis: [{ label: "Total", value: table.column("amount").sum() }] });
  return { workbook, table };
}

export async function encrypted() {
  return encryptWorkbook(await book.toUint8Array(), { password: "s3cret" });
}

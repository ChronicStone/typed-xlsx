// The code of the Multi-Table Reports recipe (docs/recipes/multi-table-reports), run on sample rows.
import { createExcelSchema, createWorkbook, spreadsheetThemes } from "typed-xlsx";
import { invoices, rates, regionRollup } from "./data";

export type Rate = { currency: string; toEur: number };
export type Invoice = {
  id: string;
  region: string;
  customer: string;
  currency: string;
  amount: number;
  costEur: number;
  overdue: boolean;
};
export type RegionRow = { region: string; revenueEur: number };

const ratesSchema = createExcelSchema<Rate>()
  .theme(spreadsheetThemes.slate)
  .column("currency", { header: "Currency", accessor: "currency" })
  .column("toEur", { header: "To EUR", accessor: "toEur", format: "0.0000" })
  .build();

const invoiceSchema = createExcelSchema<Invoice>()
  .theme(spreadsheetThemes.slate)
  .uses({ rates: ratesSchema })
  .column("id", {
    header: "Invoice",
    accessor: "id",
    summary: (s) => [s.label("Total")],
  })
  .column("region", { header: "Region", accessor: "region" })
  .column("customer", { header: "Customer", accessor: "customer" })
  .column("currency", { header: "CCY", accessor: "currency" })
  .column("amount", { header: "Amount", accessor: "amount", format: "#,##0.00" })
  .column("revenueEur", {
    header: "Revenue (EUR)",
    formula: ({ refs, tables, fx }) =>
      fx.round(
        refs.column("amount").mul(
          tables.rates.lookup({
            where: "currency",
            is: refs.column("currency"),
            take: "toEur",
          }),
        ),
        2,
      ),
    format: '#,##0.00" €"',
    summary: (s) => [s.formula("sum")],
  })
  .column("costEur", {
    header: "Cost (EUR)",
    accessor: "costEur",
    format: '#,##0.00" €"',
    summary: (s) => [s.formula("sum")],
  })
  .column("profitEur", {
    header: "Profit (EUR)",
    formula: ({ refs }) => refs.column("revenueEur").sub(refs.column("costEur")),
    format: '#,##0.00" €"',
    summary: (s) => [s.formula("sum")],
  })
  .column("margin", {
    header: "Margin",
    formula: ({ refs, fx }) =>
      fx.safeDiv(refs.column("profitEur"), refs.column("revenueEur")),
    format: "0.0%",
    summary: (s) => [
      // Total margin is total profit over total revenue, not the sum of row margins.
      s.formula(({ refs, fx }) =>
        fx.safeDiv(refs.summary("profitEur"), refs.summary("revenueEur")),
      ),
    ],
  })
  .rows({
    style: ({ row }) => (row.overdue ? { fill: { color: "FEF2F2" } } : undefined),
  })
  .build();

const regionRollupSchema = createExcelSchema<RegionRow>()
  .theme(spreadsheetThemes.slate)
  .column("region", { header: "Region", accessor: "region" })
  .column("revenueEur", {
    header: "Revenue (EUR)",
    accessor: "revenueEur",
    format: '#,##0" €"',
  })
  .build();

export async function buildMultiTableReport() {
  const workbook = createWorkbook({
    properties: { title: "Q1 Revenue Report", author: "Finance" },
  })
    .sheet("Rates", { visibility: "hidden" })
    .table("rates", { schema: ratesSchema, rows: rates })

    .sheet("Invoices", {
      freezePane: { rows: "header" },
      print: {
        orientation: "landscape",
        fitTo: "width",
        repeatHeaderRows: { includeBlocks: true },
        area: ["head", "invoices"],
      },
    })
    .table("invoices", {
      schema: invoiceSchema,
      rows: invoices,
      tables: ({ refs }) => ({ rates: refs.sheet("Rates").table("rates") }),
      groupBy: [{ column: "region", sort: "asc", subtotals: true }],
    })
    .block("head", ({ refs }) => {
      const table = refs.table("invoices");
      return {
        place: { above: "invoices" },
        title: "Q1 Invoices by Region",
        fields: [{ label: "Currency", value: "EUR (rates from the Rates sheet)" }],
        kpis: [
          // Live Excel formulas over the grouped table's record rows:
          { label: "Revenue", value: table.column("revenueEur").sum(), format: '#,##0" €"' },
          { label: "Invoices", value: table.column("id").countA() },
          // Computed in TypeScript at export time (works in streams too):
          {
            label: "Overdue",
            value: table.reduce({
              init: () => 0,
              step: (n, row) => n + (row.overdue ? 1 : 0),
            }),
            format: "#,##0",
          },
          {
            label: "Customers",
            value: table.reduce({
              init: () => new Set<string>(),
              step: (seen, row) => seen.add(row.customer),
              finalize: (seen) => seen.size,
            }),
            format: "#,##0",
          },
        ],
      };
    })

    // Declared last so it reads Invoices, placed first so Excel opens on it.
    .sheet("Summary", { place: { before: "Rates" } })
    .table("byRegion", {
      title: "Revenue by region",
      schema: regionRollupSchema,
      rows: regionRollup,
    })
    .block("execHead", ({ refs }) => {
      const inv = refs.sheet("Invoices").table("invoices");
      return {
        place: { above: "byRegion" },
        theme: spreadsheetThemes.slate,
        title: "Executive Summary",
        kpis: [
          { label: "Total Revenue", value: inv.summary("revenueEur"), format: '#,##0" €"' },
          { label: "Gross Margin", value: inv.summary("margin"), format: "0.0%" },
        ],
      };
    })
    .chart("regionChart", ({ refs }) => ({
      title: "Revenue by region (EUR)",
      marks: [refs.table("byRegion").bar({ x: "region", y: "revenueEur" })],
    }));

  return workbook.toUint8Array();
}

export const buildArtifact = buildMultiTableReport;

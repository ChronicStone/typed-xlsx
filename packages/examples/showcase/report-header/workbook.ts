import { createWorkbook, spreadsheetThemes } from "typed-xlsx";
import { companyLogo } from "../../src/_shared/logo";
import { AS_OF, createInvoices } from "./data";
import { invoiceSchema } from "./schema";

/**
 * The open invoices of the receivables example, with a header above the table: a logo, a title,
 * the filters the export used, and KPIs computed three ways: Excel formulas that stay live, values
 * computed in TypeScript with reduce, and a static value the export already knows.
 */
export function buildReportHeader() {
  const invoices = createInvoices();
  return (
    createWorkbook()
      .sheet("Open invoices", {
        freezePane: { rows: "header", columns: 1 },
        print: { orientation: "landscape", repeatHeaderRows: true },
      })
      .table("invoices", {
        schema: invoiceSchema,
        rows: invoices,
        theme: spreadsheetThemes.rose,
        autoFilter: true,
      })
      // Declared after the table, so its KPIs can read it; `place` puts it above.
      .block("header", ({ refs }) => {
        const table = refs.table("invoices");
        return {
          place: { above: "invoices" },
          logo: { data: companyLogo("#BE123C"), height: 36 },
          title: "Accounts receivable",
          subtitle: "All customers, all collectors",
          fields: [
            { label: "As of", value: AS_OF, format: "dd mmm yyyy" },
            { label: "Filters applied", value: "Open invoices only" },
          ],
          kpis: [
            // Formulas: Excel recomputes them when someone edits a line.
            { label: "Open amount", value: table.column("open").sum(), format: "#,##0" },
            {
              label: "Average days late",
              value: table.column("daysOverdue").average(),
              format: "0",
            },
            { label: "Oldest (days)", value: table.column("daysOverdue").max() },
            // TypeScript, over the records: what Excel has no plain function for.
            {
              label: "Customers",
              value: table.reduce({
                init: () => new Set<string>(),
                step: (seen, row) => seen.add(row.customer),
                finalize: (seen) => seen.size,
              }),
              format: "#,##0",
            },
            {
              label: "Over 90 days",
              value: table.reduce({
                init: () => 0,
                step: (sum, row) => sum + (row.bucket === "90+" ? row.amount - row.paid : 0),
              }),
              format: "#,##0",
            },
            // Static: the rows in hand.
            { label: "Invoices", value: invoices.length },
          ],
        };
      })
      .toUint8Array()
  );
}

export const buildArtifact = buildReportHeader;

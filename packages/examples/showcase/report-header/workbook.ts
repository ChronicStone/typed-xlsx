import { createWorkbook, spreadsheetThemes } from "typed-xlsx";
import { AS_OF, createInvoices } from "../receivables-aging/data";
import { invoiceSchema } from "../receivables-aging/schema";

/**
 * The open invoices of the receivables example, with a header above the table: a title, the
 * filters the export used, and KPIs that stay live formulas over the table's columns.
 */
export function buildReportHeader() {
  return (
    createWorkbook()
      .sheet("Open invoices", {
        freezePane: { rows: "header", columns: 1 },
        print: { orientation: "landscape", repeatHeaderRows: true },
      })
      .table("invoices", {
        schema: invoiceSchema,
        rows: createInvoices(),
        theme: spreadsheetThemes.rose,
        autoFilter: true,
      })
      // Declared after the table, so its KPIs can read it; `place` puts it above.
      .block("header", ({ refs }) => {
        const invoices = refs.table("invoices");
        return {
          place: { above: "invoices" },
          title: "Accounts receivable",
          subtitle: "All customers, all collectors",
          fields: [
            { label: "As of", value: AS_OF, format: "dd mmm yyyy" },
            { label: "Filters applied", value: "Open invoices only" },
          ],
          kpis: [
            { label: "Open amount", value: invoices.column("open").sum(), format: "#,##0" },
            { label: "Invoices", value: invoices.column("invoice").count() },
            {
              label: "Average days late",
              value: invoices.column("daysOverdue").average(),
              format: "0",
            },
            { label: "Oldest (days)", value: invoices.column("daysOverdue").max() },
          ],
        };
      })
      .toUint8Array()
  );
}

export const buildArtifact = buildReportHeader;

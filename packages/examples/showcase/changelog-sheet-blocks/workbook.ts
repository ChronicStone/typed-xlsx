import { createExcelSchema, createWorkbook } from "typed-xlsx";

/**
 * The 6.0 changelog's sheet blocks example: a title, a period line and two KPIs that stay live
 * formulas over the invoice table below. The changelog shows this code next to this file.
 */
type Invoice = { id: string; customer: string; total: number };

const schema = createExcelSchema<Invoice>()
  .column("id", { header: "Invoice", accessor: "id", width: 14 })
  .column("customer", { header: "Customer", accessor: "customer", width: 22 })
  .column("total", { header: "Total", accessor: "total", width: 14, format: "#,##0.00" })
  .build();

const customers = ["Acme Corp", "Globex", "Initech", "Umbrella", "Hooli", "Stark Industries"];
const rows: Invoice[] = Array.from({ length: 37 }, (_, i) => ({
  id: `INV-${String(i + 1).padStart(3, "0")}`,
  customer: customers[i % customers.length]!,
  total: [630, 340, 1280, 2150, 975, 1420, 860][i % 7]! + i * 10,
}));

export function buildArtifact() {
  return createWorkbook()
    .sheet("Q1 invoices")
    .table("invoices", { schema, rows })
    .block("head", ({ refs }) => ({
      place: { above: "invoices" },
      title: "Q1 invoices",
      fields: [{ label: "Period", value: "Jan to Mar 2026" }],
      kpis: [
        {
          label: "Billed",
          value: refs.table("invoices").column("total").sum(),
          format: "#,##0.00",
        },
        { label: "Invoices", value: refs.table("invoices").column("id").countA() },
      ],
    }))
    .toUint8Array();
}

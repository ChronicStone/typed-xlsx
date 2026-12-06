import { createExcelSchema } from "typed-xlsx";

// Table styles: setting a style
export const styleSchema = createExcelSchema<{ name: string; amount: number }>({
  mode: "excel-table",
})
  .column("name", { accessor: "name" })
  .column("amount", { accessor: "amount", style: { numFmt: "$#,##0.00" } })
  .build();

// Table styles: per-cell styles over the table style
export const accountsSchema = createExcelSchema<{
  account: string;
  mrr: number;
  churnRisk: number;
}>({ mode: "excel-table" })
  .column("account", { header: "Account", accessor: "account" })
  .column("mrr", { header: "MRR", accessor: "mrr", style: { numFmt: "$#,##0.00" } })
  .column("churnRisk", {
    header: "Churn Risk",
    accessor: "churnRisk",
    style: ({ row }) => ({
      numFmt: "0%",
      font: {
        bold: row.churnRisk >= 0.7,
        color: row.churnRisk >= 0.7 ? "B42318" : "166534",
      },
    }),
  })
  .build();

// Totals row: enabled without per-column totals
export const ordersSchema = createExcelSchema<{
  orderId: string;
  customer: string;
  amount: number;
  units: number;
}>({ mode: "excel-table" })
  .column("orderId", { header: "Order ID", accessor: "orderId" })
  .column("customer", { header: "Customer", accessor: "customer" })
  .column("amount", { header: "Amount", accessor: "amount", style: { numFmt: "$#,##0.00" } })
  .column("units", { header: "Units", accessor: "units" })
  .build();

// Totals row: per-column totals
export const dealsSchema = createExcelSchema<{
  dealId: string;
  account: string;
  stage: string;
  amount: number;
  probability: number;
}>({ mode: "excel-table" })
  .column("dealId", { header: "Deal ID", accessor: "dealId", totalsRow: { label: "Totals" } })
  .column("account", { header: "Account", accessor: "account", totalsRow: { function: "count" } })
  .column("stage", { accessor: "stage" })
  .column("amount", {
    header: "Amount",
    accessor: "amount",
    style: { numFmt: "$#,##0.00" },
    totalsRow: { function: "sum" },
  })
  .column("probability", {
    header: "Probability",
    accessor: "probability",
    style: { numFmt: "0%" },
    totalsRow: { function: "average" },
  })
  .build();

// Totals row: SaaS metrics worked example
export const metricsSchema = createExcelSchema<{
  workspace: string;
  plan: string;
  mrr: number;
  seats: number;
  activatedSeats: number;
  churnRisk: number;
}>({ mode: "excel-table" })
  .column("workspace", {
    header: "Workspace",
    accessor: "workspace",
    totalsRow: { label: "Totals" },
  })
  .column("plan", { header: "Plan", accessor: "plan", totalsRow: { function: "count" } })
  .column("mrr", {
    header: "MRR",
    accessor: "mrr",
    style: { numFmt: "$#,##0.00" },
    totalsRow: { function: "sum" },
  })
  .column("seats", { header: "Seats", accessor: "seats", totalsRow: { function: "sum" } })
  .column("activatedSeats", {
    header: "Activated",
    accessor: "activatedSeats",
    totalsRow: { function: "sum" },
  })
  .column("churnRisk", {
    header: "Churn Risk",
    accessor: "churnRisk",
    style: { numFmt: "0%" },
    totalsRow: { function: "average" },
  })
  .build();

// Style gallery: the style's name in the first header, so each table says which style it is
export function galleryTableSchema(styleName: string) {
  return createExcelSchema<{ name: string; amount: number }>({ mode: "excel-table" })
    .column("name", { header: styleName, accessor: "name" })
    .column("amount", { header: "Amount", accessor: "amount", style: { numFmt: "$#,##0" } })
    .build();
}

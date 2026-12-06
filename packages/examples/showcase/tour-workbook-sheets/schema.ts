import { createExcelSchema } from "typed-xlsx";

export type User = { name: string; email: string; role: string };
export const users = createExcelSchema<User>()
  .column("name", { header: "Name", accessor: "name" })
  .column("email", { header: "Email", accessor: "email" })
  .column("role", { header: "Role", accessor: "role" })
  .build();

export const orders = createExcelSchema<{ orderId: string; total: number }>()
  .column("orderId", { header: "Order ID", accessor: "orderId" })
  .column("total", { header: "Total", accessor: "total", style: { numFmt: '"$"#,##0.00' } })
  .build();

export const products = createExcelSchema<{ sku: string; stock: number }>()
  .column("sku", { header: "SKU", accessor: "sku" })
  .column("stock", { header: "In stock", accessor: "stock" })
  .build();

export type Renewal = { account: string; currentArr: number; targetArr: number };
export const renewals = createExcelSchema<Renewal>()
  .column("account", { accessor: "account" })
  .column("currentArr", { accessor: "currentArr", style: { numFmt: '"$"#,##0' } })
  .column("targetArr", {
    accessor: "targetArr",
    style: { numFmt: '"$"#,##0', protection: { locked: false } },
  })
  .column("uplift", {
    formula: ({ refs, fx }) =>
      fx.safeDiv(refs.column("targetArr"), refs.column("currentArr")).sub(1),
    style: { numFmt: "0.0%", protection: { hidden: true } },
  })
  .build();

export type Account = { account: string; jan: number; feb: number; mar: number };
export const revenue = createExcelSchema<Account>()
  .column("account", { header: "Account", accessor: "account" })
  .column("jan", { header: "Jan", accessor: "jan" })
  .column("feb", { header: "Feb", accessor: "feb" })
  .column("mar", { header: "Mar", accessor: "mar" })
  .build();

export const kpis = createExcelSchema<{ metric: string; value: number }>()
  .column("metric", { header: "Metric", accessor: "metric" })
  .column("value", { header: "Value", accessor: "value" })
  .build();

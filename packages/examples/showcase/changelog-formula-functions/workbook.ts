import { createExcelSchema, createWorkbook } from "typed-xlsx";

/**
 * The 5.3 changelog's formula functions example: fx.upper, fx.eoMonth, fx.roundUp and fx.call
 * columns, written as Excel formulas with the value typed-xlsx computes stored next to them.
 * The changelog shows this code next to this file.
 */
type Order = { customer: string; orderedOn: Date; amount: number };

const schema = createExcelSchema<Order>()
  .column("customer", { header: "Customer", accessor: "customer", width: 12 })
  .column("orderedOn", {
    header: "Ordered",
    accessor: "orderedOn",
    width: 11,
    format: "yyyy-mm-dd",
  })
  .column("amount", { header: "Amount", accessor: "amount", width: 10, format: "#,##0.00" })
  .column("name", {
    header: "Name",
    width: 12,
    formula: ({ refs, fx }) => fx.upper(refs.column("customer")),
  })
  .column("dueOn", {
    header: "Due",
    width: 11,
    format: "yyyy-mm-dd",
    formula: ({ refs, fx }) => fx.eoMonth(refs.column("orderedOn"), 1),
  })
  .column("rounded", {
    header: "Rounded",
    width: 9,
    format: "#,##0",
    formula: ({ refs, fx }) => fx.roundUp(refs.column("amount"), -1),
  })
  .column("tax", {
    header: "Tax",
    width: 9,
    format: "#,##0.00",
    formula: ({ refs, fx }) => fx.call("ROUND", refs.column("amount").mul(0.2), 2),
  })
  .build();

const rows: Order[] = [
  { customer: "acme corp", orderedOn: new Date(Date.UTC(2026, 0, 14)), amount: 1284.5 },
  { customer: "globex", orderedOn: new Date(Date.UTC(2026, 1, 3)), amount: 342.75 },
  { customer: "initech", orderedOn: new Date(Date.UTC(2026, 1, 27)), amount: 2210 },
  { customer: "umbrella", orderedOn: new Date(Date.UTC(2026, 2, 9)), amount: 96.4 },
];

export function buildArtifact() {
  return createWorkbook().sheet("Orders").table("orders", { schema, rows }).toUint8Array();
}

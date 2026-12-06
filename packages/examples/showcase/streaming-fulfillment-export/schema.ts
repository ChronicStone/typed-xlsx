import { createExcelSchema } from "typed-xlsx";
import type { CarrierService, Shipment } from "./data";

/** The carrier contracts: the SLA of each service, which the shipments look up. */
export const servicesSchema = createExcelSchema<CarrierService>()
  .column("service", { header: "Service", accessor: "service", width: 10 })
  .column("carrier", { header: "Carrier", accessor: "carrier", width: 9 })
  .column("name", { header: "Service name", accessor: "name", width: 22 })
  .column("slaDays", { header: "SLA (days)", accessor: "slaDays", width: 11 })
  .build();

/** One line per parcel. The same schema works with createWorkbook() and createWorkbookStream(). */
export const shipmentsSchema = createExcelSchema<Shipment>()
  .uses({ services: servicesSchema })
  .column("shipmentId", {
    header: "Shipment",
    accessor: "shipmentId",
    width: 18,
    summary: (s) => [s.label("Total")],
  })
  .column("orderNo", { header: "Order", accessor: "orderNo", width: 11 })
  .column("customer", { header: "Customer", accessor: "customer", width: 28 })
  .column("service", { header: "Service", accessor: "service", width: 10 })
  .column("shippedOn", { header: "Shipped", accessor: "shippedOn", format: "dd mmm", width: 9 })
  .column("units", {
    header: "Units",
    accessor: "units",
    width: 7,
    summary: (s) => [s.formula("sum")],
  })
  .column("weightKg", {
    header: "Weight (kg)",
    accessor: "weightKg",
    format: "#,##0.0",
    width: 11,
    summary: (s) => [s.formula("sum")],
  })
  .column("freight", {
    header: "Freight",
    accessor: "freight",
    format: "#,##0.00",
    width: 10,
    summary: (s) => [s.formula("sum")],
  })
  .column("transitDays", {
    header: "Transit",
    accessor: "transitDays",
    width: 8,
    summary: (s) => [s.formula("average")],
  })
  .column("slaDays", {
    header: "SLA",
    formula: ({ refs, tables }) =>
      tables.services.lookup({ where: "service", is: refs.column("service"), take: "slaDays" }),
    width: 6,
  })
  .column("delay", {
    header: "Days late",
    formula: ({ refs, fx }) => fx.max(0, refs.column("transitDays").sub(refs.column("slaDays"))),
    width: 10,
    // Green on time, amber one day late, red beyond.
    iconSet: { icons: "3-symbols", steps: [1, 2], reverse: true },
    summary: (s) => [s.formula("sum")],
  })
  // Grouping key, hidden: the group label rows show it. Kept last so a header block above
  // the table never lands on a hidden column.
  .column("warehouse", { header: "Warehouse", accessor: "warehouse", hidden: true })
  .build();

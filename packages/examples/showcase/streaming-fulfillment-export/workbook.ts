import { createWorkbook, spreadsheetThemes } from "typed-xlsx";
import { SERVICES, shipmentPages } from "./data";
import { servicesSchema, shipmentsSchema } from "./schema";

/**
 * The same schemas with the buffered builder, for a first page of 200 rows: nothing to change
 * in the schema when an export outgrows memory and moves to stream.ts.
 */
export function buildFulfillmentPreview() {
  const firstPage = shipmentPages(200, 200).next().value ?? [];
  return createWorkbook()
    .sheet("Carrier SLAs")
    .table("services", { schema: servicesSchema, rows: SERVICES, theme: spreadsheetThemes.slate })
    .sheet("Shipments", { freezePane: { rows: "header", columns: 2 } })
    .table("shipments", {
      schema: shipmentsSchema,
      rows: firstPage,
      theme: spreadsheetThemes.slate,
      tables: ({ refs }) => ({ services: refs.sheet("Carrier SLAs").table("services") }),
      groupBy: [{ column: "warehouse", subtotals: true }],
    })
    .toUint8Array();
}

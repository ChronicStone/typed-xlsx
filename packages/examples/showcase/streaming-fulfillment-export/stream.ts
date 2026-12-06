import { createWorkbookStream, spreadsheetThemes } from "typed-xlsx";
import { SERVICES, SLA_DAYS, shipmentPages } from "./data";
import { servicesSchema, shipmentsSchema } from "./schema";

/**
 * 10,000 shipments streamed in pages of 500: rows are written as they arrive and never held in
 * memory together. The order of the calls matters, see the comments.
 */
export async function buildStreamingFulfillmentExport() {
  const theme = spreadsheetThemes.slate;
  const workbook = createWorkbookStream({
    tempStorage: "memory",
    // Each cell holds its own text, so no string table grows in memory as pages arrive. The cost
    // is size: 846 KB here, against 755 KB when repeated customers and services are shared.
    strings: "inline",
  });

  const services = await workbook.sheet("Carrier SLAs").table("services", {
    title: "Carrier services and SLAs",
    schema: servicesSchema,
    theme,
  });

  const sheet = workbook.sheet("Shipments", { freezePane: { rows: "header", columns: 2 } });
  // 1. Declare the table that reads the services before any services row is committed.
  const shipments = await sheet.table("shipments", {
    schema: shipmentsSchema,
    theme,
    tables: { services },
    // Rows come ordered by warehouse; each warehouse opens folded on its subtotal.
    groupBy: [{ column: "warehouse", subtotals: true, collapsed: true }],
  });

  // 2. Declare the header before committing shipments: its formulas and reducers see every row.
  sheet.block("head", {
    place: { above: "shipments" },
    title: "November 2026 shipments",
    subtitle: "Three warehouses, six carrier services. Open a warehouse to see its parcels.",
    kpis: [
      // Formulas over the 10,000 rows: Excel computes them.
      { label: "Units shipped", value: shipments.column("units").sum(), format: "#,##0" },
      { label: "Freight", value: shipments.column("freight").sum(), format: "#,##0" },
      {
        label: "Avg transit (days)",
        value: shipments.column("transitDays").average(),
        format: "0.0",
      },
      // TypeScript, stepped as pages are committed: the rows are never all in memory.
      {
        label: "On time",
        value: shipments.reduce({
          init: () => ({ onTime: 0, all: 0 }),
          step: (acc, row) => ({
            onTime: acc.onTime + (row.transitDays <= SLA_DAYS[row.service] ? 1 : 0),
            all: acc.all + 1,
          }),
          finalize: (acc) => acc.onTime / acc.all,
        }),
        format: "0.0%",
      },
      {
        label: "Customers",
        value: shipments.reduce({
          init: () => new Set<string>(),
          step: (seen, row) => seen.add(row.customer),
          finalize: (seen) => seen.size,
        }),
        format: "#,##0",
      },
    ],
  });

  // 3. Commit every row of the table that is read, then the rows of the table that reads it.
  await services.commit({ rows: SERVICES });
  for (const page of shipmentPages()) {
    await shipments.commit({ rows: page });
  }

  return new Uint8Array(await new Response(workbook.toReadableStream()).arrayBuffer());
}

export const buildArtifact = buildStreamingFulfillmentExport;

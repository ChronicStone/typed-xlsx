import { createWorkbook } from "typed-xlsx";
import { kpis, orders, products, renewals, revenue, users } from "./schema";

/** Each tab runs one example of the Workbook docs on sample rows; the docs preview these tabs. */
export async function buildSheetsTour() {
  const workbook = createWorkbook();

  // Building workbooks: one sheet, one table
  workbook.sheet("Users").table("users", {
    schema: users,
    rows: [
      { name: "Alice Martin", email: "alice@acme.com", role: "Admin" },
      { name: "Bob Chen", email: "bob@acme.com", role: "Viewer" },
    ],
  });

  // Building workbooks: several sheets
  workbook.sheet("Orders").table("orders", {
    schema: orders,
    rows: [
      { orderId: "ORD-001", total: 4200 },
      { orderId: "ORD-002", total: 875.5 },
    ],
  });
  workbook.sheet("Inventory").table("products", {
    schema: products,
    rows: [
      { sku: "SKU-100", stock: 42 },
      { sku: "SKU-205", stock: 7 },
    ],
  });

  // Building workbooks: table defaults on a protected sheet
  workbook
    .sheet("Renewals", { protection: true })
    .table("renewals", {
      schema: renewals,
      rows: [
        { account: "Acme", currentArr: 100000, targetArr: 112000 },
        { account: "Globex", currentArr: 64000, targetArr: 60000 },
      ],
      defaults: {
        rowHeight: 24,
        header: { preset: "header.accent" },
        summary: { preset: "summary.subtle" },
        cells: {
          unlocked: { preset: "cell.input" },
          locked: { preset: "cell.locked" },
          hidden: { preset: "cell.hidden" },
        },
      },
    });

  // Sheet options: freeze the title, the header and the first column
  workbook
    .sheet("Revenue", { freezePane: { rows: "header", columns: 1 } })
    .table("revenue", {
      title: "Monthly revenue",
      schema: revenue,
      rows: [
        { account: "Acme", jan: 4200, feb: 4400, mar: 4900 },
        { account: "Globex", jan: 8750, feb: 8100, mar: 9300 },
        { account: "Initech", jan: 1200, feb: 1300, mar: 1250 },
      ],
    });

  // Sheet options: no gridlines, 85% zoom, a blue tab
  workbook
    .sheet("Summary", { showGridLines: false, zoom: 85, tabColor: "1F6FEB" })
    .table("kpis", {
      title: "Q1",
      schema: kpis,
      rows: [
        { metric: "MRR", value: 48000 },
        { metric: "ARR", value: 576000 },
      ],
    });

  return workbook.toUint8Array();
}

export const buildArtifact = buildSheetsTour;

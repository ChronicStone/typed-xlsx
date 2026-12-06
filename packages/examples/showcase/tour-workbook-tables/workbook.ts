import { createWorkbook } from "typed-xlsx";
import { accounts, deals, orders, styleSamples, workspaces } from "./data";
import {
  accountsSchema,
  dealsSchema,
  galleryTableSchema,
  metricsSchema,
  ordersSchema,
  styleSchema,
} from "./schema";

const GALLERY = [
  "TableStyleMedium2",
  "TableStyleMedium3",
  "TableStyleMedium7",
  "TableStyleLight9",
  "TableStyleLight15",
  "TableStyleDark1",
] as const;

/** Each tab runs one example of the Excel Tables docs on real rows; the docs preview these tabs. */
export async function buildTablesTour() {
  const workbook = createWorkbook();

  // Table styles: the same table in six built-in styles, three per row
  const gallery = workbook.sheet("Style gallery", { tablesPerRow: 3, tableColumnGap: 1 });
  for (const style of GALLERY) {
    gallery.table(style, {
      schema: galleryTableSchema(style.replace("TableStyle", "")),
      rows: styleSamples,
      name: style.replace("TableStyle", ""),
      style,
    });
  }

  workbook.sheet("Report").table("data", {
    schema: styleSchema,
    rows: [{ name: "Acme Corp", amount: 12500 }],
    style: "TableStyleMedium2",
  });

  workbook.sheet("Accounts").table("accounts", {
    schema: accountsSchema,
    rows: accounts,
    style: "TableStyleMedium6",
  });

  workbook.sheet("Orders").table("orders", {
    schema: ordersSchema,
    rows: orders,
    totalsRow: true,
  });

  workbook.sheet("Pipeline").table("deals", {
    schema: dealsSchema,
    rows: deals,
    totalsRow: true,
    style: "TableStyleMedium6",
  });

  workbook.sheet("SaaS metrics").table("metrics", {
    schema: metricsSchema,
    rows: workspaces,
    totalsRow: true,
  });

  return workbook.toUint8Array();
}

export const buildArtifact = buildTablesTour;

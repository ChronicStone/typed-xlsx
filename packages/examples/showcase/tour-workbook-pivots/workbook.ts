import { createWorkbook, spreadsheetThemes } from "typed-xlsx";
import { datedSales, productSales, sales } from "./data";
import { datedSalesSchema, productSalesSchema, salesSchema } from "./schema";

const navy = { style: "medium" as const, color: "0B1220" };
const line = { style: "thin" as const, color: "CBD5E1" };

const reportTheme = spreadsheetThemes.slate.extend({
  slots: {
    pivotFrame: { border: { top: navy, right: navy, bottom: navy, left: navy } },
    pivotBody: { border: { top: line, right: line, bottom: line, left: line } },
    pivotTotal: { fill: { color: "C7D2FE" } },
  },
});

/** Each tab runs one example of the Pivot Tables docs on real rows; the docs preview these tabs. */
export async function buildPivotsTour() {
  const workbook = createWorkbook()
    // Overview: rows, columns, values and a filter, on another sheet
    .sheet("Sales")
    .table("sales", { schema: salesSchema, rows: sales })
    .sheet("Analysis")
    .pivot("byRegion", ({ refs }) =>
      refs
        .sheet("Sales")
        .table("sales")
        .pivot({
          rows: ["region"],
          columns: ["month"],
          values: { revenue: "sum" },
          filters: ["channel"],
          sort: "source",
        }),
    )
    // Values: nested rows, several aggregations, a count
    .sheet("Values")
    .table("sales", { schema: productSalesSchema, rows: productSales })
    .pivot("summary", ({ refs }) =>
      refs.table("sales").pivot({
        rows: ["region", "product"],
        values: {
          revenue: ["sum", { aggregate: "average", name: "Average sale", format: "#,##0.00" }],
          orders: { aggregate: "max", name: "Biggest order" },
          product: "count",
        },
      }),
    )
    // Percentages: the amount, then each channel's share of the region's revenue
    .sheet("Percentages")
    .table("sales", { schema: salesSchema, rows: sales })
    .pivot("channelMix", ({ refs }) =>
      refs.table("sales").pivot({
        rows: ["region"],
        columns: ["channel"],
        values: {
          revenue: ["sum", { aggregate: "sum", show: "percentOfRow" }],
        },
      }),
    )
    // Dates: grouped by year and month, and by year as columns
    .sheet("Orders")
    .table("sales", { schema: datedSalesSchema, rows: datedSales })
    .sheet("Dates")
    .pivot("byMonth", ({ refs }) =>
      refs
        .sheet("Orders")
        .table("sales")
        .pivot({
          rows: [{ field: "orderedAt", by: ["year", "month"] }],
          columns: ["region"],
          values: { revenue: "sum" },
        }),
    )
    .pivot("byYear", ({ refs }) =>
      refs
        .sheet("Orders")
        .table("sales")
        .pivot({
          rows: ["region"],
          columns: [{ field: "orderedAt", by: "year" }],
          values: { revenue: { aggregate: "sum", show: "percentOfColumn" } },
        }),
    )
    // Styling: the source table's theme, then a theme of its own with banded rows
    .sheet("Themes")
    .table("sales", {
      schema: productSalesSchema,
      rows: productSales,
      theme: spreadsheetThemes.slate,
    })
    .pivot("byRegion", ({ refs }) =>
      refs
        .table("sales")
        .pivot({ rows: ["region"], columns: ["product"], values: { revenue: "sum" } }),
    )
    .pivot("framed", ({ refs }) =>
      refs.table("sales").pivot({
        rows: ["region"],
        columns: ["product"],
        values: { revenue: "sum" },
        theme: reportTheme,
        banded: true,
      }),
    )
    // Pivot chart
    .sheet("Pivot chart")
    .pivot("byRegion", ({ refs }) =>
      refs
        .sheet("Sales")
        .table("sales")
        .pivot({
          rows: ["region"],
          columns: ["month"],
          values: { revenue: "sum" },
          sort: "source",
        }),
    )
    .chart("byRegionChart", ({ refs }) => ({
      title: "Revenue by region",
      marks: [refs.pivot("byRegion").bar({ stack: true })],
    }));

  return workbook.toUint8Array();
}

export const buildArtifact = buildPivotsTour;

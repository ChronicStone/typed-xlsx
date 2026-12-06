import { createWorkbook } from "typed-xlsx";
import {
  deals,
  regions,
  sales2025,
  sales2026,
  salesWithMargin,
  salesWithRate,
  salesWithTarget,
  targets2026,
  territories,
  territoryMonths,
} from "./data";
import {
  dealsSchema,
  regionsSchema,
  sales,
  salesMargin,
  salesRate,
  salesTarget,
  targets,
  territoriesSchema,
} from "./schema";

/** Each tab runs one example of the Charts docs on real rows; the docs preview these tabs. */
export async function buildChartsTour() {
  const workbook = createWorkbook()
    // Charts overview: a bar mark and a line mark from two tables
    .sheet("2026")
    .table("sales", { schema: sales, rows: sales2026 })
    .table("targets", { schema: targets, rows: targets2026 })
    .chart("revenue", ({ refs }) => ({
      title: "Revenue vs target",
      marks: [
        refs.table("sales").bar({ x: "month", y: "revenue" }),
        refs.table("targets").line({ x: "month", y: "target", name: "Target" }),
      ],
    }))
    // Charts overview: marks from tables of other sheets
    .sheet("2025")
    .table("sales", { schema: sales, rows: sales2025 })
    .sheet("Dashboard")
    .chart("yearOverYear", ({ refs }) => ({
      title: "Revenue 2026 vs 2025",
      marks: [
        refs.sheet("2026").table("sales").bar({ x: "month", y: "revenue", name: "2026" }),
        refs.sheet("2025").table("sales").bar({ x: "month", y: "revenue", name: "2025" }),
      ],
    }))
    // Marks: bar
    .sheet("Bar")
    .table("sales", { schema: sales, rows: sales2026 })
    .chart("grouped", ({ refs }) => ({
      title: "Grouped",
      marks: [refs.table("sales").bar({ x: "month", y: ["revenue", "cost"] })],
    }))
    .chart("stacked", ({ refs }) => ({
      title: "stack: true",
      marks: [refs.table("sales").bar({ x: "month", y: ["revenue", "cost"], stack: true })],
    }))
    .chart("ranked", ({ refs }) => ({
      title: "horizontal: true",
      marks: [refs.table("sales").bar({ x: "month", y: "revenue", horizontal: true })],
    }))
    // Marks: line and area
    .sheet("Line and area")
    .table("sales", { schema: salesMargin, rows: salesWithMargin })
    .chart("trend", ({ refs }) => ({
      title: "Lines: smooth, dashed",
      marks: [
        refs.table("sales").line({ x: "month", y: "revenue", smooth: true }),
        refs.table("sales").line({ x: "month", y: "cost", dashed: true, markers: false }),
      ],
    }))
    .chart("composition", ({ refs }) => ({
      title: "Stacked areas",
      marks: [refs.table("sales").area({ x: "month", y: ["cost", "margin"], stack: true })],
    }))
    // Marks: scatter
    .sheet("Scatter")
    .table("deals", { schema: dealsSchema, rows: deals })
    .chart("discounts", ({ refs }) => ({
      title: "Discount vs win rate",
      marks: [refs.table("deals").scatter({ x: "discount", y: "winRate" })],
    }))
    // Marks: pie and doughnut
    .sheet("Pie and doughnut")
    .table("regions", { schema: regionsSchema, rows: regions })
    .chart("share", ({ refs }) => ({
      title: "Pie, percent labels",
      marks: [
        refs.table("regions").pie({ label: "region", value: "revenue", labels: { percent: true } }),
      ],
    }))
    .chart("shareRing", ({ refs }) => ({
      title: "Doughnut, hole: 60",
      marks: [refs.table("regions").doughnut({ label: "region", value: "revenue", hole: 60 })],
    }))
    // Marks: several series
    .sheet("Several series")
    .table("sales", { schema: sales, rows: sales2026 })
    .chart("series", ({ refs }) => ({
      marks: [
        refs.table("sales").bar({
          x: "month",
          y: ["revenue", { column: "cost", name: "Costs", color: "#94A3B8" }],
        }),
      ],
    }))
    // Marks: dynamic columns
    .sheet("Dynamic columns")
    .table("territories", {
      schema: territoriesSchema,
      rows: territories,
      context: { months: territoryMonths },
    })
    .chart("trend", ({ refs }) => ({
      title: "One line per territory",
      marks: [refs.table("territories").line({ x: { dynamic: "months" }, series: "territory" })],
    }))
    .chart("mix", ({ refs }) => ({
      title: "One stacked series per month",
      marks: [
        refs.table("territories").bar({ x: "territory", y: { dynamic: "months" }, stack: true }),
      ],
    }))
    // Marks: combining marks on two axes
    .sheet("Combining marks")
    .table("sales", { schema: salesRate, rows: salesWithRate })
    .chart("combo", ({ refs }) => ({
      marks: [
        refs.table("sales").bar({ x: "month", y: "revenue" }),
        refs.table("sales").line({ x: "month", y: "marginRate", axis: "y2" }),
      ],
      axes: { y2: { format: "0%" } },
    }))
    // Axes and styling
    .sheet("Axes and styling")
    .table("sales", { schema: salesTarget, rows: salesWithTarget })
    .chart("performance", ({ refs }) => ({
      title: "Revenue, target and margin",
      marks: [
        refs.table("sales").bar({ x: "month", y: "revenue", color: "#2563EB" }),
        refs.table("sales").line({ x: "month", y: "target", color: "#94A3B8", dashed: true }),
        refs.table("sales").line({ x: "month", y: "marginRate", color: "#F59E0B", axis: "y2" }),
      ],
      axes: {
        y: { title: "EUR", min: 0 },
        y2: { title: "Margin", format: "0%" },
      },
      legend: "top",
    }))
    .sheet("Colors")
    .table("regions", { schema: regionsSchema, rows: regions })
    .chart("share", ({ refs }) => ({
      marks: [refs.table("regions").pie({ label: "region", value: "revenue" })],
      colors: ["#2563EB", "#10B981", "#F59E0B", "#8B5CF6"],
    }))
    .sheet("Data labels")
    .table("regions", { schema: regionsSchema, rows: regions })
    .chart("ranked", ({ refs }) => ({
      marks: [
        refs.table("regions").bar({
          x: "region",
          y: "revenue",
          horizontal: true,
          labels: { value: true, format: "#,##0" },
        }),
      ],
    }));

  return workbook.toUint8Array();
}

export const buildArtifact = buildChartsTour;

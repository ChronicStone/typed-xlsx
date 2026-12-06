import { createExcelSchema } from "typed-xlsx";
import type { Deal, Month, Region, Target, Territory } from "./data";

// Charts overview: revenue and cost, with number formats
export const sales = createExcelSchema<Month>()
  .column("month", { header: "Month", accessor: "month" })
  .column("revenue", { header: "Revenue", accessor: "revenue", style: { numFmt: "#,##0" } })
  .column("cost", { header: "Cost", accessor: "cost", style: { numFmt: "#,##0" } })
  .build();

export const targets = createExcelSchema<Target>()
  .column("month", { header: "Month", accessor: "month" })
  .column("target", { header: "Target", accessor: "target", style: { numFmt: "#,##0" } })
  .build();

// Marks: line and area
export const salesMargin = createExcelSchema<Month & { margin: number }>()
  .column("month", { header: "Month", accessor: "month" })
  .column("revenue", { header: "Revenue", accessor: "revenue", style: { numFmt: "#,##0" } })
  .column("cost", { header: "Cost", accessor: "cost", style: { numFmt: "#,##0" } })
  .column("margin", { header: "Margin", accessor: "margin", style: { numFmt: "#,##0" } })
  .build();

export const dealsSchema = createExcelSchema<Deal>()
  .column("name", { header: "Deal", accessor: "name" })
  .column("discount", { header: "Discount", accessor: "discount", style: { numFmt: "0%" } })
  .column("winRate", { header: "Win rate", accessor: "winRate", style: { numFmt: "0%" } })
  .build();

export const regionsSchema = createExcelSchema<Region>()
  .column("region", { header: "Region", accessor: "region" })
  .column("revenue", { header: "Revenue", accessor: "revenue", style: { numFmt: "#,##0" } })
  .build();

export const territoriesSchema = createExcelSchema<Territory, { months: string[] }>()
  .column("territory", { header: "Territory", accessor: "territory" })
  .dynamic("months", (builder, { ctx }) => {
    for (const month of ctx.months) {
      builder.column(month, {
        header: month,
        accessor: (row) => row.byMonth[month] ?? 0,
        style: { numFmt: "#,##0" },
      });
    }
  })
  .build();

// Combining marks: margin rate on a second axis
export const salesRate = createExcelSchema<{ month: string; revenue: number; marginRate: number }>()
  .column("month", { header: "Month", accessor: "month" })
  .column("revenue", { header: "Revenue", accessor: "revenue", style: { numFmt: "#,##0" } })
  .column("marginRate", { header: "Margin %", accessor: "marginRate", style: { numFmt: "0%" } })
  .build();

// Axes and styling
export const salesTarget = createExcelSchema<{
  month: string;
  revenue: number;
  target: number;
  marginRate: number;
}>()
  .column("month", { header: "Month", accessor: "month" })
  .column("revenue", { header: "Revenue", accessor: "revenue", style: { numFmt: "#,##0" } })
  .column("target", { header: "Target", accessor: "target", style: { numFmt: "#,##0" } })
  .column("marginRate", { header: "Margin %", accessor: "marginRate", style: { numFmt: "0%" } })
  .build();

import { createExcelSchema } from "typed-xlsx";
import type { CommissionPlan, Rep } from "./data";

const eur = "#,##0";

/** The leaderboard: ranked by attainment, computed in TypeScript; ratios are Excel formulas. */
export const repsSchema = createExcelSchema<Rep, CommissionPlan>()
  .column("rank", { header: "#", accessor: "rank", width: 5 })
  .column("rep", { header: "Rep", accessor: "rep", width: 22 })
  .column("region", { header: "Region", accessor: "region", width: 14 })
  .column("segment", { header: "Segment", accessor: "segment", width: 12 })
  .column("quota", {
    header: "Quota",
    accessor: "quota",
    format: eur,
    width: 11,
    summary: (s) => [s.formula("sum")],
  })
  .column("bookings", {
    header: "Bookings",
    accessor: "bookings",
    format: eur,
    width: 12,
    dataBar: { color: "#2563EB" },
    summary: (s) => [s.formula("sum")],
  })
  .column("attainment", {
    header: "Attainment",
    formula: ({ refs, fx }) => fx.safeDiv(refs.column("bookings"), refs.column("quota")),
    format: "0%",
    width: 12,
    // Red under 70% of quota, amber to 100%, green above.
    iconSet: { icons: "3-traffic-lights-rimmed", steps: [0.7, 1] },
    summary: (s) => [
      s.formula(({ refs, fx }) => fx.safeDiv(refs.summary("bookings"), refs.summary("quota"))),
    ],
  })
  .column("dealsWon", {
    header: "Won",
    accessor: "dealsWon",
    width: 7,
    summary: (s) => [s.formula("sum")],
  })
  .column("dealsLost", {
    header: "Lost",
    accessor: "dealsLost",
    width: 7,
    summary: (s) => [s.formula("sum")],
  })
  .column("winRate", {
    header: "Win rate",
    formula: ({ refs, fx }) =>
      fx.safeDiv(refs.column("dealsWon"), refs.column("dealsWon").add(refs.column("dealsLost"))),
    format: "0%",
    width: 10,
    iconSet: { icons: "5-ratings", steps: [0.2, 0.3, 0.4, 0.5] },
  })
  .column("lastYear", {
    header: "Last year",
    accessor: "lastYear",
    format: eur,
    width: 11,
    hidden: true,
  })
  .column("growth", {
    header: "vs last year",
    formula: ({ refs, fx }) => fx.safeDiv(refs.column("bookings"), refs.column("lastYear")).sub(1),
    format: "+0%;-0%;0%",
    width: 12,
    iconSet: { icons: "3-arrows", steps: [-0.05, 0.05] },
  })
  .column("csat", {
    header: "CSAT",
    accessor: "csat",
    format: "0.0",
    width: 7,
    iconSet: { icons: "3-stars", steps: [3.5, 4.3] },
  })
  .column("commission", {
    header: "Est. commission",
    // Computed in TypeScript with the plan passed as ctx: the rate, with the accelerator
    // on the bookings above quota.
    accessor: (row, ctx) => {
      const above = Math.max(0, row.bookings - row.quota * ctx.acceleratorAbove);
      return Math.round((row.bookings - above) * ctx.rate + above * ctx.rate * ctx.accelerator);
    },
    format: eur,
    width: 15,
    summary: (s) => [s.formula("sum")],
  })
  .rows({
    // Zebra stripes by row index: two cell formats per column, whatever the row count.
    style: ({ rowIndex, row }) =>
      row.rank <= 3
        ? { font: { bold: true }, fill: { color: "#FEF9C3" } }
        : rowIndex % 2 === 1
          ? { fill: { color: "#F1F5F9" } }
          : undefined,
  })
  .build();

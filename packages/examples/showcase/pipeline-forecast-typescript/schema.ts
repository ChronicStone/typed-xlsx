import { createExcelSchema } from "typed-xlsx";
import type { Opportunity, Stage } from "./data";

const eur = "#,##0";

/** What the export needs to know that is not on the row: the probability of each stage. */
export type ForecastContext = { probability: Record<Stage, number> };

const weightedOf = (row: Opportunity, ctx: ForecastContext) =>
  Math.round(row.amount * ctx.probability[row.stage]);

/** A summary reducer: TypeScript adds up the records of each group, and of the whole table. */
const total = (value: (row: Opportunity, ctx: ForecastContext) => number) => ({
  init: () => 0,
  step: (sum: number, row: Opportunity, _rowIndex: number, { ctx }: { ctx: ForecastContext }) =>
    sum + value(row, ctx),
  finalize: (sum: number) => sum,
  format: eur,
});

/**
 * The same pipeline as the formulas version, with every number computed in TypeScript as the
 * file is written: the cells hold values, not formulas, so nothing moves if someone edits a
 * stage. That is what a snapshot sent to the board needs.
 */
export const pipelineSchema = createExcelSchema<Opportunity, ForecastContext>()
  .column("id", {
    header: "Opportunity",
    accessor: "id",
    width: 13,
    summary: (s) => [s.label("Total")],
  })
  .column("account", { header: "Account", accessor: "account", width: 28 })
  .column("product", { header: "Product", accessor: "product", width: 16 })
  .column("stage", { header: "Stage", accessor: "stage", width: 14 })
  .column("closeOn", {
    header: "Close date",
    accessor: "closeOn",
    format: "dd mmm yyyy",
    width: 12,
  })
  .column("amount", {
    header: "Amount",
    accessor: "amount",
    format: eur,
    width: 12,
    summary: (s) => [s.cell(total((row) => row.amount))],
  })
  .column("weighted", {
    header: "Weighted",
    accessor: weightedOf,
    format: eur,
    width: 12,
    style: { font: { bold: true } },
    // The reducer gets the same ctx as the accessor, so both weight by the same probabilities.
    summary: (s) => [s.cell(total(weightedOf))],
  })
  .column("probability", {
    header: "Probability",
    accessor: (row, ctx) => ctx.probability[row.stage],
    format: "0%",
    width: 12,
  })
  .column("nextStep", { header: "Next step", accessor: "nextStep", width: 30 })
  // The grouping key, hidden: the group label rows show it. Kept last so the header block
  // above the table never lands on a hidden column.
  .column("owner", { header: "Owner", accessor: "owner", hidden: true })
  .rows({
    // Decided in TypeScript, once per row, when the file is written.
    style: ({ row }) =>
      row.stage === "Closed won"
        ? { fill: { color: "#DCFCE7" }, font: { color: "#166534" } }
        : row.stage === "Closed lost"
          ? { font: { color: "#94A3B8", strike: true } }
          : undefined,
  })
  .build();

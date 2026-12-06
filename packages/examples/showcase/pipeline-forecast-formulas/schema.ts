import { createExcelSchema } from "typed-xlsx";
import type { Opportunity, Owner, StageRule } from "./data";

const eur = "#,##0";

/** Sales ops' table: the probability of each stage. Change one and the forecast follows. */
export const stagesSchema = createExcelSchema<StageRule>()
  .column("stage", { header: "Stage", accessor: "stage", width: 16 })
  .column("probability", {
    header: "Probability",
    accessor: "probability",
    format: "0%",
    width: 12,
  })
  .build();

/** One line per opportunity. Probability and weighted amount are formulas over the stages table. */
export const pipelineSchema = createExcelSchema<Opportunity>()
  .uses({ stages: stagesSchema })
  .column("id", { header: "Opportunity", accessor: "id", width: 13 })
  .column("account", { header: "Account", accessor: "account", width: 28 })
  .column("owner", { header: "Owner", accessor: "owner", width: 17 })
  .column("product", { header: "Product", accessor: "product", width: 16 })
  .column("stage", {
    header: "Stage",
    accessor: "stage",
    width: 14,
    validation: (v, { tables }) =>
      v
        .list(tables.stages.column("stage"))
        .error({ title: "Unknown stage", message: "Pick a stage from the list." }),
  })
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
    summary: (s) => [s.formula("sum")],
  })
  .column("probability", {
    header: "Probability",
    formula: ({ refs, tables }) =>
      tables.stages.lookup({
        where: "stage",
        is: refs.column("stage"),
        take: "probability",
        fallback: 0,
      }),
    format: "0%",
    width: 12,
    iconSet: { icons: "3-traffic-lights", steps: [0.25, 0.6] },
  })
  // Declared after the probability it reads, shown right after the amount.
  .column("weighted", {
    header: "Weighted",
    place: { after: "amount" },
    formula: ({ refs }) => refs.column("amount").mul(refs.column("probability")).round(0),
    format: eur,
    width: 12,
    style: { font: { bold: true } },
    summary: (s) => [s.formula("sum")],
  })
  .column("nextStep", { header: "Next step", accessor: "nextStep", width: 30 })
  .rows({
    // Live in Excel: change a stage and the whole line follows.
    conditionalStyle: (c) =>
      c
        .when(({ refs }) => refs.column("stage").eq("Closed won"), {
          fill: { color: "#DCFCE7" },
          font: { color: "#166534" },
        })
        .when(({ refs }) => refs.column("stage").eq("Closed lost"), {
          font: { color: "#94A3B8", strike: true },
        }),
  })
  .build();

/** One line per rep, read from the pipeline sheet with SUMIF and COUNTIF. */
export const ownersSchema = createExcelSchema<Owner>()
  .uses({ pipeline: pipelineSchema })
  .column("owner", {
    header: "Owner",
    accessor: "owner",
    width: 18,
    summary: (s) => [s.label("Team")],
  })
  .column("team", { header: "Team", accessor: "team", width: 12 })
  .column("deals", {
    header: "Deals",
    formula: ({ refs, tables }) => tables.pipeline.column("owner").countIf(refs.column("owner")),
    width: 8,
    summary: (s) => [s.formula("sum")],
  })
  .column("pipeline", {
    header: "Pipeline",
    formula: ({ refs, tables }) =>
      tables.pipeline.column("amount").sumIf({ where: "owner", is: refs.column("owner") }),
    format: eur,
    width: 13,
    summary: (s) => [s.formula("sum")],
  })
  .column("weighted", {
    header: "Weighted",
    formula: ({ refs, tables }) =>
      tables.pipeline.column("weighted").sumIf({ where: "owner", is: refs.column("owner") }),
    format: eur,
    width: 13,
    style: { font: { bold: true } },
    summary: (s) => [s.formula("sum")],
  })
  .column("quota", {
    header: "Q4 quota",
    accessor: "quota",
    format: eur,
    width: 12,
    summary: (s) => [s.formula("sum")],
  })
  .column("coverage", {
    header: "Forecast / quota",
    formula: ({ refs, fx }) => fx.safeDiv(refs.column("weighted"), refs.column("quota")),
    format: "0%",
    width: 15,
    iconSet: { icons: "3-symbols-circled", steps: [0.7, 1] },
    // The team's ratio is total over total, not the sum of the reps' ratios.
    summary: (s) => [
      s.formula(({ refs, fx }) => fx.safeDiv(refs.summary("weighted"), refs.summary("quota"))),
    ],
  })
  .column("share", {
    header: "Share of forecast",
    formula: ({ refs, tables, fx }) =>
      fx.safeDiv(refs.column("weighted"), tables.pipeline.summary("weighted")),
    format: "0.0%",
    width: 15,
    dataBar: { color: "#0EA5E9" },
  })
  .build();

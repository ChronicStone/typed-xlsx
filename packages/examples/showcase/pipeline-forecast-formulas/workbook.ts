import { createWorkbook, spreadsheetThemes } from "typed-xlsx";
import { createPipeline, EXPORTED_ON, OWNERS, STAGES } from "./data";
import { ownersSchema, pipelineSchema, stagesSchema } from "./schema";

/** Every number below the pipeline's amounts is an Excel formula: edit a stage and it all moves. */
export function buildPipelineForecastFormulas() {
  const theme = spreadsheetThemes.forest;
  return (
    createWorkbook()
      .sheet("Stages")
      .table("stages", { title: "Stage probabilities", schema: stagesSchema, rows: STAGES, theme })
      .sheet("Pipeline", {
        freezePane: { rows: "header", columns: 2 },
        print: { orientation: "landscape", fitTo: "width", repeatHeaderRows: true },
      })
      .table("pipeline", {
        schema: pipelineSchema,
        rows: createPipeline(),
        theme,
        autoFilter: true,
        tables: ({ refs }) => ({ stages: refs.sheet("Stages").table("stages") }),
      })
      // Reads the pipeline, so it is declared after it, and shown as the first tab.
      .sheet("Forecast", { place: { before: "Stages" } })
      .table("owners", {
        schema: ownersSchema,
        rows: OWNERS,
        theme,
        tables: ({ refs }) => ({ pipeline: refs.sheet("Pipeline").table("pipeline") }),
      })
      .block("head", ({ refs, fx }) => {
        const pipeline = refs.sheet("Pipeline").table("pipeline");
        return {
          place: { above: "owners" },
          title: "Q4 2026 sales forecast",
          subtitle:
            "Computed by Excel: every figure is a formula over the Pipeline and Stages tabs.",
          fields: [
            { label: "CRM export", value: EXPORTED_ON, format: "dd mmm yyyy" },
            {
              label: "Quarter ends",
              value: new Date(Date.UTC(2026, 11, 31)),
              format: "dd mmm yyyy",
            },
          ],
          kpis: [
            {
              label: "Weighted forecast",
              value: pipeline.column("weighted").sum(),
              format: "#,##0",
            },
            { label: "Pipeline", value: pipeline.column("amount").sum(), format: "#,##0" },
            {
              label: "Closed won",
              value: pipeline.column("amount").sumIf({ where: "stage", is: "Closed won" }),
              format: "#,##0",
            },
            {
              label: "Forecast / quota",
              value: fx.safeDiv(
                pipeline.column("weighted").sum(),
                refs.table("owners").summary("quota"),
              ),
              format: "0%",
            },
          ],
        };
      })
      .toUint8Array()
  );
}

export const buildArtifact = buildPipelineForecastFormulas;

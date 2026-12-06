import { createWorkbook, spreadsheetThemes } from "typed-xlsx";
import { createPipeline, EXPORTED_ON, OWNERS, STAGES } from "./data";
import { pipelineSchema, type ForecastContext } from "./schema";

/** The forecast as a snapshot: one sheet, every figure computed in TypeScript. */
export function buildPipelineForecastTypescript() {
  const deals = createPipeline();
  const quota = OWNERS.reduce((sum, o) => sum + o.quota, 0);
  const context: ForecastContext = {
    probability: Object.fromEntries(
      STAGES.map((s) => [s.stage, s.probability]),
    ) as ForecastContext["probability"],
  };

  return createWorkbook()
    .sheet("Forecast", {
      freezePane: { rows: "header", columns: 2 },
      print: { orientation: "landscape", fitTo: "width", repeatHeaderRows: true },
    })
    .table("pipeline", {
      schema: pipelineSchema,
      rows: deals,
      context,
      theme: spreadsheetThemes.forest,
      groupBy: [
        {
          column: "owner",
          sort: "asc",
          label: ({ key, count }) => `${key} · ${count} deals`,
          subtotals: true,
        },
      ],
    })
    .block("head", ({ refs }) => {
      const pipeline = refs.table("pipeline");
      const weighted = (row: (typeof deals)[number]) => row.amount * context.probability[row.stage];
      return {
        place: { above: "pipeline" },
        title: "Q4 2026 sales forecast",
        subtitle: "Computed in TypeScript: a snapshot of the CRM, with values instead of formulas.",
        fields: [
          { label: "CRM export", value: EXPORTED_ON, format: "dd mmm yyyy" },
          // Static: computed from the rows in hand.
          { label: "Deals", value: deals.length },
        ],
        kpisPerRow: 5,
        kpis: [
          {
            label: "Weighted forecast",
            value: pipeline.reduce({ init: () => 0, step: (sum, row) => sum + weighted(row) }),
            format: "#,##0",
          },
          {
            label: "Forecast / quota",
            value: pipeline.reduce({
              init: () => 0,
              step: (sum, row) => sum + weighted(row),
              finalize: (sum) => sum / quota,
            }),
            format: "0%",
          },
          {
            label: "Closed won",
            value: pipeline.reduce({
              init: () => 0,
              step: (sum, row) => sum + (row.stage === "Closed won" ? row.amount : 0),
            }),
            format: "#,##0",
          },
          // Written as plain numbers: a distinct count needs UNIQUE (Excel 365) or a
          // SUMPRODUCT(1/COUNTIF()) array that recalculates slowly on long lists.
          {
            label: "Accounts",
            value: pipeline.reduce({
              init: () => new Set<string>(),
              step: (seen, row) => seen.add(row.account),
              finalize: (seen) => seen.size,
            }),
            format: "#,##0",
          },
          {
            label: "Largest open deal",
            value: pipeline.reduce({
              init: () => ({ id: "", amount: 0 }),
              step: (best, row) =>
                !row.stage.startsWith("Closed") && row.amount > best.amount ? row : best,
              finalize: (best) => best.id,
            }),
            // A deal id: text, shown as written.
            format: "@",
          },
        ],
      };
    })
    .toUint8Array();
}

export const buildArtifact = buildPipelineForecastTypescript;

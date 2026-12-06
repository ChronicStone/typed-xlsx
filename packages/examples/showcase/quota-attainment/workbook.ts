import { createWorkbook, spreadsheetThemes } from "typed-xlsx";
import { createReps, PLAN_2026, QUARTER } from "./data";
import { repsSchema } from "./schema";

export function buildQuotaAttainment() {
  const reps = createReps();
  return (
    createWorkbook()
      .sheet("Leaderboard", { freezePane: { rows: "header", columns: 2 }, tabColor: "#2563EB" })
      .table("reps", {
        title: `Quota attainment, ${QUARTER}`,
        schema: repsSchema,
        rows: reps,
        context: PLAN_2026,
        theme: spreadsheetThemes.ocean,
      })
      // A KPI panel beside the leaderboard, on its rows: the table's columns keep their widths.
      .block("panel", ({ refs, fx }) => {
        const board = refs.table("reps");
        return {
          place: { rightOf: "reps" },
          title: "Team",
          kpisPerRow: 1,
          kpis: [
            {
              label: "Team attainment",
              value: fx.safeDiv(board.column("bookings").sum(), board.column("quota").sum()),
              format: "0%",
            },
            { label: "Bookings", value: board.column("bookings").sum(), format: "#,##0" },
            {
              label: "Reps at quota",
              value: board.reduce({
                init: () => 0,
                step: (n, row) => n + (row.bookings >= row.quota ? 1 : 0),
              }),
              format: "#,##0",
            },
            {
              label: "Top rep",
              value: board.reduce({
                init: () => "",
                step: (top, row) => (row.rank === 1 ? row.rep : top),
              }),
              format: "@",
            },
            { label: "Average CSAT", value: board.column("csat").average(), format: "0.0" },
          ],
        };
      })
      .toUint8Array()
  );
}

export const buildArtifact = buildQuotaAttainment;

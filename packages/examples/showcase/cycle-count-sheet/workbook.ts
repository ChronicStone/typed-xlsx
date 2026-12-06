import { createWorkbook, spreadsheetThemes } from "typed-xlsx";
import { COUNT_DATE, createCountLines } from "./data";
import { countSchema } from "./schema";

export function buildCycleCountSheet() {
  return createWorkbook()
    .sheet("Count sheet", {
      freezePane: { rows: "header" },
      // Counters can only type in the yellow cells.
      protection: { selectLockedCells: true, selectUnlockedCells: true },
      print: {
        area: ["head", "count"],
        // The header row repeats on every page; each zone starts a new page (groupBy below).
        repeatHeaderRows: true,
        orientation: "portrait",
        fitTo: "width",
      },
    })
    .table("count", {
      schema: countSchema,
      rows: createCountLines(),
      theme: spreadsheetThemes.forest,
      // One printed page per zone, so each counter takes their own sheet of paper.
      groupBy: [{ column: "zone", subtotals: true, pageBreak: true }],
    })
    .block("head", ({ refs }) => {
      const count = refs.table("count");
      return {
        place: { above: "count" },
        title: "Cycle count · Lyon warehouse",
        fields: [
          { label: "Count date", value: COUNT_DATE, format: "dddd dd mmmm yyyy" },
          {
            label: "Instructions",
            value:
              "Count every bin, write the quantity and your initials. Do not move stock during the count.",
          },
          { label: "Supervisor", value: "Karim Haddad" },
        ],
        kpis: [
          { label: "Bins", value: count.column("bin").countA() },
          { label: "Expected units", value: count.column("expected").sum(), format: "#,##0" },
          { label: "Counted units", value: count.column("counted").sum(), format: "#,##0" },
          {
            label: "Variance value",
            value: count.column("varianceValue").sum(),
            format: "+#,##0;[Red]-#,##0",
          },
        ],
      };
    })
    .toUint8Array();
}

export const buildArtifact = buildCycleCountSheet;

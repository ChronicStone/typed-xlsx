import { createWorkbook } from "typed-xlsx";
import { createRenewalOpportunities } from "./data";
import { renewalOpsSchema } from "./schema";

export function buildRenewalOpsWorkbook() {
  const workbook = createWorkbook({
    protection: {
      password: "renewal-ops",
      structure: true,
    },
  });

  workbook
    .sheet("Renewal Planner", {
      freezePane: { rows: 1, columns: 4 },
      protection: {
        password: "renewal-sheet",
        selectLockedCells: false,
        selectUnlockedCells: true,
      },
    })
    .table("renewals", {
      title: "Renewal Plan",
      rows: createRenewalOpportunities(),
      schema: renewalOpsSchema,
      defaults: {
        header: { preset: "header.accent", style: { fill: { color: "E0F2FE" } } },
        summary: { preset: "summary.subtle", style: { fill: { color: "E0F2FE" } } },
        cells: {
          base: { style: { alignment: { vertical: "top" } } },
          unlocked: { preset: "cell.input" },
          locked: { preset: "cell.locked", style: { fill: { color: "F8FAFC" } } },
          hidden: { preset: "cell.hidden", style: { fill: { color: "E2E8F0" } } },
        },
      },
    });

  return workbook.toUint8Array();
}

export const buildArtifact = buildRenewalOpsWorkbook;

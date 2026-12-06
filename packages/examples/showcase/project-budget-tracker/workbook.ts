import { createWorkbook, spreadsheetThemes } from "typed-xlsx";
import { createTimesheets, PROJECTS, RATE_CARD } from "./data";
import { projectsSchema, ratesSchema, timesheetSchema } from "./schema";

export function buildProjectBudgetTracker() {
  const theme = spreadsheetThemes.rose;
  return (
    createWorkbook()
      .sheet("Rate card")
      .table("rates", { title: "Rate card 2026", schema: ratesSchema, rows: RATE_CARD, theme })
      .sheet("Timesheets", { freezePane: { rows: "header" } })
      .table("timesheets", {
        schema: timesheetSchema,
        rows: createTimesheets(),
        theme,
        autoFilter: true,
        tables: ({ refs }) => ({ rates: refs.sheet("Rate card").table("rates") }),
      })
      // Reads the timesheets, so it comes last in the chain and first in the tabs.
      .sheet("Projects", { place: { before: "Rate card" }, freezePane: { rows: 2, columns: 1 } })
      .table("projects", {
        title: "Project budgets, September to November 2026",
        schema: projectsSchema,
        rows: PROJECTS,
        theme,
        tables: ({ refs }) => ({ timesheets: refs.sheet("Timesheets").table("timesheets") }),
      })
      .toUint8Array()
  );
}

export const buildArtifact = buildProjectBudgetTracker;

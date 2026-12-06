import { createExcelSchema } from "typed-xlsx";
import type { Project, RoleRate, TimeEntry } from "./data";

const eur = "#,##0";

/** The rate card: what an hour of each role is billed and costs. */
export const ratesSchema = createExcelSchema<RoleRate>()
  .column("role", { header: "Role", accessor: "role", width: 20 })
  .column("billRate", { header: "Bill rate (EUR/h)", accessor: "billRate", format: eur, width: 17 })
  .column("costRate", { header: "Cost rate (EUR/h)", accessor: "costRate", format: eur, width: 17 })
  .build();

/** Timesheets priced with a lookup into the rate card: change a rate and every line reprices. */
export const timesheetSchema = createExcelSchema<TimeEntry>()
  .uses({ rates: ratesSchema })
  .column("week", { header: "Week of", accessor: "week", format: "dd mmm yyyy", width: 12 })
  .column("consultant", { header: "Consultant", accessor: "consultant", width: 18 })
  .column("role", { header: "Role", accessor: "role", width: 18 })
  .column("project", { header: "Project", accessor: "project", width: 9 })
  .column("hours", {
    header: "Hours",
    accessor: "hours",
    format: "0.0",
    width: 8,
    summary: (s) => [s.formula("sum")],
  })
  .column("billed", {
    header: "Billed",
    formula: ({ refs, tables }) =>
      refs
        .column("hours")
        .mul(tables.rates.lookup({ where: "role", is: refs.column("role"), take: "billRate" })),
    format: eur,
    width: 10,
    summary: (s) => [s.formula("sum")],
  })
  .column("cost", {
    header: "Cost",
    formula: ({ refs, tables }) =>
      refs
        .column("hours")
        .mul(tables.rates.lookup({ where: "role", is: refs.column("role"), take: "costRate" })),
    format: eur,
    width: 10,
    summary: (s) => [s.formula("sum")],
  })
  .build();

/** One line per project: hours, billed and cost are SUMIFs over the timesheets. */
export const projectsSchema = createExcelSchema<Project>()
  .uses({ timesheets: timesheetSchema })
  .column("code", {
    header: "Project",
    accessor: "code",
    width: 9,
    summary: (s) => [s.label("Portfolio")],
  })
  .column("client", { header: "Client", accessor: "client", width: 20 })
  .column("name", { header: "Engagement", accessor: "name", width: 24 })
  .column("manager", { header: "Manager", accessor: "manager", width: 15 })
  .column("budget", {
    header: "Budget",
    accessor: "budget",
    format: eur,
    width: 11,
    summary: (s) => [s.formula("sum")],
  })
  .column("hours", {
    header: "Hours",
    formula: ({ refs, tables }) =>
      tables.timesheets.column("hours").sumIf({ where: "project", is: refs.column("code") }),
    format: "#,##0.0",
    width: 9,
    summary: (s) => [s.formula("sum")],
  })
  .column("billed", {
    header: "Billed to date",
    formula: ({ refs, tables }) =>
      tables.timesheets.column("billed").sumIf({ where: "project", is: refs.column("code") }),
    format: eur,
    width: 14,
    summary: (s) => [s.formula("sum")],
  })
  .column("cost", {
    header: "Cost to date",
    formula: ({ refs, tables }) =>
      tables.timesheets.column("cost").sumIf({ where: "project", is: refs.column("code") }),
    format: eur,
    width: 13,
    summary: (s) => [s.formula("sum")],
  })
  .column("margin", {
    header: "Margin",
    formula: ({ refs, fx }) =>
      fx.safeDiv(refs.column("billed").sub(refs.column("cost")), refs.column("billed")),
    format: "0%",
    width: 9,
    summary: (s) => [
      s.formula(({ refs, fx }) =>
        fx.safeDiv(refs.summary("billed").sub(refs.summary("cost")), refs.summary("billed")),
      ),
    ],
  })
  // Declared after billed, which it reads; shown next to the budget it is compared with.
  .column("burn", {
    header: "Budget used",
    place: { after: "budget" },
    formula: ({ refs, fx }) => fx.safeDiv(refs.column("billed"), refs.column("budget")),
    format: "0%",
    width: 12,
    iconSet: { icons: "4-traffic-lights", steps: [0.75, 0.9, 1], reverse: true },
    summary: (s) => [
      s.formula(({ refs, fx }) => fx.safeDiv(refs.summary("billed"), refs.summary("budget"))),
    ],
  })
  .column("remaining", {
    header: "Remaining",
    place: { after: "burn" },
    formula: ({ refs }) => refs.column("budget").sub(refs.column("billed")),
    format: "#,##0;[Red]-#,##0",
    width: 11,
    summary: (s) => [s.formula(({ refs }) => refs.summary("budget").sub(refs.summary("billed")))],
  })
  .rows({
    conditionalStyle: (c) =>
      c.when(({ refs }) => refs.column("billed").gt(refs.column("budget")), {
        fill: { color: "#FEE2E2" },
        font: { color: "#991B1B" },
      }),
  })
  .build();

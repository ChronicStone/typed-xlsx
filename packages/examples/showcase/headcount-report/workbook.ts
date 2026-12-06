import { createWorkbook, spreadsheetThemes } from "typed-xlsx";
import { companyLogo } from "../../src/_shared/logo";
import { AS_OF, createEmployees, DEPARTMENTS, OPEN_ROLES } from "./data";
import { employeesSchema, orgSchema, summarySchema } from "./schema";

export function buildHeadcountReport() {
  const employees = createEmployees();
  const theme = spreadsheetThemes.slate;

  return (
    createWorkbook()
      // The data first: the other tabs read it.
      .sheet("Employees", { freezePane: { rows: "header", columns: 2 } })
      .table("employees", { schema: employeesSchema, rows: employees, theme, autoFilter: true })
      .sheet("By organisation", { freezePane: { rows: "header" } })
      .table("org", {
        title: "Headcount by division, department and team",
        schema: orgSchema,
        rows: employees,
        theme,
        groupBy: [
          // Each subtotal row names its group; the grand total keeps the schema's "Total".
          {
            column: "division",
            sort: "asc",
            subtotals: true,
            subtotalLabel: ({ key }) => `${key} total`,
          },
          {
            column: "department",
            sort: "asc",
            subtotals: true,
            subtotalLabel: ({ key }) => `${key} total`,
          },
          // Teams open folded: a reader sees each department's teams with their totals.
          {
            column: "team",
            sort: "asc",
            label: ({ key, count }) => `${key} (${count})`,
            subtotals: true,
            subtotalLabel: ({ key }) => `${key} team total`,
            collapsed: true,
          },
        ],
      })
      // Declared last, since it reads the employee list, and shown as the first tab.
      .sheet("Summary", { place: { before: "Employees" } })
      .table("summary", {
        schema: summarySchema,
        rows: DEPARTMENTS,
        theme,
        tables: ({ refs }) => ({ employees: refs.sheet("Employees").table("employees") }),
      })
      .block("head", ({ refs }) => {
        const people = refs.sheet("Employees").table("employees");
        return {
          place: { above: "summary" },
          logo: { data: companyLogo("#7C3AED"), height: 36 },
          title: "Headcount report",
          subtitle: "Lumen SAS and subsidiaries",
          fields: [
            { label: "As of", value: AS_OF, format: "dd mmm yyyy" },
            { label: "Source", value: "HRIS export, active contracts and leaves" },
          ],
          kpis: [
            // Formulas over the Employees tab.
            { label: "Headcount", value: people.column("employeeNo").countA() },
            { label: "FTE", value: people.column("fte").sum(), format: "0.0" },
            { label: "Avg tenure (yrs)", value: people.column("tenure").average(), format: "0.0" },
            { label: "On leave", value: people.column("status").countIf("On leave") },
            // TypeScript: a plain number. In Excel this needs UNIQUE (365 only) or a
            // SUMPRODUCT(1/COUNTIF()) array, which is slow on long lists.
            {
              label: "Locations",
              value: people.reduce({
                init: () => new Set<string>(),
                step: (seen, row) => seen.add(row.location),
                finalize: (seen) => seen.size,
              }),
              format: "#,##0",
            },
            // Static: from the recruiting tool, not from this file.
            { label: "Open roles", value: OPEN_ROLES },
          ],
          kpisPerRow: 6,
        };
      })
      .toUint8Array()
  );
}

export const buildArtifact = buildHeadcountReport;

import { createExcelSchema, createWorkbook } from "typed-xlsx";

/**
 * The 6.0 changelog's grouped rows example: one label row per team and a subtotal Excel folds
 * with its outline buttons. The changelog shows this code next to this file.
 */
type Employee = { team: string; name: string; salary: number };

const schema = createExcelSchema<Employee>()
  .column("team", {
    header: "Team",
    accessor: "team",
    width: 22,
    summary: (s) => [s.label("Total")],
  })
  .column("name", { header: "Name", accessor: "name", width: 20 })
  .column("salary", {
    header: "Salary",
    accessor: "salary",
    width: 12,
    format: "#,##0",
    summary: (s) => [s.formula("sum")],
  })
  .build();

const rows: Employee[] = [
  { team: "Platform", name: "Ada Lovelace", salary: 92000 },
  { team: "Platform", name: "Alan Turing", salary: 88500 },
  { team: "Design", name: "Susan Kare", salary: 81000 },
  { team: "Design", name: "Dieter Rams", salary: 79500 },
  { team: "Design", name: "Paula Scher", salary: 80300 },
  { team: "Sales", name: "Mary Kay", salary: 64000 },
  { team: "Sales", name: "Dale Carnegie", salary: 61200 },
];

export function buildArtifact() {
  return createWorkbook()
    .sheet("Salaries")
    .table("salaries", {
      schema,
      rows,
      groupBy: [
        {
          column: "team",
          subtotals: true,
          subtotalLabel: ({ key }) => `${key} team total`,
        },
      ],
    })
    .toUint8Array();
}

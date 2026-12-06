import { createExcelSchema } from "typed-xlsx";
import { AS_OF, type Department, type Employee } from "./data";

/** Years since hire, as of the report date: computed in TypeScript. */
const tenureOf = (row: Employee) =>
  Math.round(((AS_OF.getTime() - row.hiredOn.getTime()) / (365.25 * 86_400_000)) * 10) / 10;

/** The employee list: one row per person, the table the other tabs read. */
export const employeesSchema = createExcelSchema<Employee>()
  .column("employeeNo", { header: "Employee no.", accessor: "employeeNo", width: 13 })
  .column("name", { header: "Name", accessor: "name", width: 24 })
  .column("division", { header: "Division", accessor: "division", width: 22 })
  .column("department", { header: "Department", accessor: "department", width: 18 })
  .column("team", { header: "Team", accessor: "team", width: 20 })
  .column("location", { header: "Location", accessor: "location", width: 10 })
  .column("hiredOn", { header: "Hired", accessor: "hiredOn", format: "dd mmm yyyy", width: 12 })
  .column("tenure", { header: "Tenure (yrs)", accessor: tenureOf, format: "0.0", width: 12 })
  .column("fte", { header: "FTE", accessor: "fte", format: "0.0", width: 6 })
  .column("status", { header: "Status", accessor: "status", width: 10 })
  .build();

/** The same people grouped division › department › team, with a subtotal per group. */
export const orgSchema = createExcelSchema<Employee>()
  .column("name", {
    header: "Name",
    accessor: "name",
    width: 26,
    summary: (s) => [s.label("Total")],
  })
  .column("employeeNo", { header: "Employee no.", accessor: "employeeNo", width: 13 })
  .column("location", { header: "Location", accessor: "location", width: 10 })
  .column("headcount", {
    header: "Headcount",
    // One per person, so a subtotal can add people up with SUBTOTAL(9, …).
    accessor: () => 1,
    width: 11,
    summary: (s) => [s.formula("sum")],
  })
  .column("fte", {
    header: "FTE",
    accessor: "fte",
    format: "0.0",
    width: 7,
    summary: (s) => [s.formula("sum")],
  })
  .column("tenure", {
    header: "Avg tenure",
    accessor: tenureOf,
    format: "0.0",
    width: 11,
    summary: (s) => [s.formula("average", { format: "0.0" })],
  })
  // Grouping key, hidden: the group label rows show it. Kept last so a header block above
  // the table never lands on a hidden column.
  .column("division", { accessor: "division", hidden: true })
  .column("department", { accessor: "department", hidden: true })
  .column("team", { accessor: "team", hidden: true })
  .build();

/** One line per department, every figure a COUNTIF, SUMIF or AVERAGEIF over the employee list. */
export const summarySchema = createExcelSchema<Department>()
  .uses({ employees: employeesSchema })
  .column("division", { header: "Division", accessor: "division", width: 22 })
  .column("department", {
    header: "Department",
    accessor: "department",
    width: 18,
    summary: (s) => [s.label("Company")],
  })
  .column("headcount", {
    header: "Headcount",
    formula: ({ refs, tables }) =>
      tables.employees.column("department").countIf(refs.column("department")),
    width: 11,
    summary: (s) => [s.formula("sum")],
  })
  .column("fte", {
    header: "FTE",
    formula: ({ refs, tables }) =>
      tables.employees.column("fte").sumIf({ where: "department", is: refs.column("department") }),
    format: "0.0",
    width: 8,
    summary: (s) => [s.formula("sum")],
  })
  .column("budgetedFte", {
    header: "Budgeted FTE",
    accessor: "budgetedFte",
    format: "0.0",
    width: 13,
    summary: (s) => [s.formula("sum")],
  })
  .column("fill", {
    header: "Budget filled",
    formula: ({ refs, fx }) => fx.safeDiv(refs.column("fte"), refs.column("budgetedFte")),
    format: "0%",
    width: 13,
    iconSet: { icons: "3-traffic-lights", steps: [0.85, 0.95] },
    summary: (s) => [
      s.formula(({ refs, fx }) => fx.safeDiv(refs.summary("fte"), refs.summary("budgetedFte"))),
    ],
  })
  .column("tenure", {
    header: "Avg tenure (yrs)",
    formula: ({ refs, tables }) =>
      tables.employees
        .column("tenure")
        .averageIf({ where: "department", is: refs.column("department") }),
    format: "0.0",
    width: 15,
  })
  .column("share", {
    header: "Share of company",
    formula: ({ refs, tables, fx }) =>
      fx.safeDiv(refs.column("headcount"), tables.employees.column("employeeNo").countA()),
    format: "0.0%",
    width: 16,
    dataBar: { color: "#8B5CF6" },
  })
  .build();

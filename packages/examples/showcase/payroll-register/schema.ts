import { createExcelSchema } from "typed-xlsx";
import type { Employee, PayrollContext } from "./data";

const eur = "#,##0.00";

const gross = (row: Employee, ctx: PayrollContext) => {
  const base = row.baseSalary * row.fte;
  const overtime = (row.baseSalary / ctx.hoursPerMonth) * ctx.overtimePremium * row.overtimeHours;
  return Math.round((base + overtime + row.bonus) * 100) / 100;
};
const contributions = (row: Employee, ctx: PayrollContext) =>
  Math.round(gross(row, ctx) * ctx.employeeContributions * 100) / 100;
const withholding = (row: Employee, ctx: PayrollContext) =>
  Math.round((gross(row, ctx) - contributions(row, ctx)) * row.withholdingRate * 100) / 100;

/**
 * The payroll register: what each employee is paid this month. Every amount is computed in
 * TypeScript with the month's rates (`ctx`), the way the payroll engine computed it.
 */
export const payrollSchema = createExcelSchema<Employee, PayrollContext>()
  .column("employeeNo", {
    header: "Employee no.",
    accessor: "employeeNo",
    width: 13,
    summary: (s) => [s.label("Total")],
  })
  .column("name", { header: "Name", accessor: "name", width: 24 })
  .column("jobTitle", { header: "Job title", accessor: "jobTitle", width: 24 })
  .column("fte", { header: "FTE", accessor: "fte", format: "0.0", width: 6 })
  .column("baseSalary", {
    header: "Base salary",
    accessor: (row) => row.baseSalary * row.fte,
    format: eur,
    width: 12,
    summary: (s) => [s.formula("sum")],
  })
  .column("overtime", {
    header: "Overtime",
    accessor: (row, ctx) =>
      Math.round(
        (row.baseSalary / ctx.hoursPerMonth) * ctx.overtimePremium * row.overtimeHours * 100,
      ) / 100,
    format: eur,
    width: 10,
    summary: (s) => [s.formula("sum")],
  })
  .column("bonus", {
    header: "Bonus",
    accessor: "bonus",
    format: eur,
    width: 10,
    summary: (s) => [s.formula("sum")],
  })
  .column("gross", {
    header: "Gross pay",
    accessor: gross,
    format: eur,
    width: 12,
    style: { font: { bold: true } },
    summary: (s) => [s.formula("sum")],
  })
  .column("contributions", {
    header: "Social contrib.",
    accessor: contributions,
    format: eur,
    width: 13,
    summary: (s) => [s.formula("sum")],
  })
  .column("withholding", {
    header: "Income tax",
    accessor: withholding,
    format: eur,
    width: 11,
    summary: (s) => [s.formula("sum")],
  })
  .column("net", {
    header: "Net pay",
    accessor: (row, ctx) =>
      Math.round((gross(row, ctx) - contributions(row, ctx) - withholding(row, ctx)) * 100) / 100,
    format: eur,
    width: 12,
    style: { font: { bold: true, color: "#0F766E" } },
    summary: (s) => [s.formula("sum")],
  })
  .column("employerCost", {
    header: "Employer cost",
    accessor: (row, ctx) =>
      Math.round(gross(row, ctx) * (1 + ctx.employerContributions) * 100) / 100,
    format: eur,
    width: 13,
    summary: (s) => [s.formula("sum")],
  })
  .column("iban", { header: "Paid to", accessor: (row) => `FR76 •••• ${row.ibanLast4}`, width: 15 })
  // Grouping key, hidden: the group label rows show it. Kept last so a header block above
  // the table never lands on a hidden column.
  .column("department", { header: "Department", accessor: "department", hidden: true })
  .build();

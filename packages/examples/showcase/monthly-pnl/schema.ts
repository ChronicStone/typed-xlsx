import { createExcelSchema } from "typed-xlsx";
import type { ConsolidationContext, LedgerLine } from "./data";

const eur = "#,##0;[Red]-#,##0";
const pct = "+0.0%;[Red]-0.0%;0.0%";

/**
 * One line per GL account. Amounts arrive in the entity's currency and are converted to EUR in
 * TypeScript with the month's rates (`ctx`); the variances are Excel formulas over those columns.
 */
export const pnlSchema = createExcelSchema<LedgerLine, ConsolidationContext>()
  .column("account", {
    header: "Account",
    accessor: "account",
    width: 10,
    summary: (s) => [s.label("Total")],
  })
  .column("accountName", { header: "Description", accessor: "accountName", width: 28 })
  .column("entity", { header: "Entity", accessor: "entity", width: 12 })
  .column("actual", {
    header: "Actual",
    accessor: (row, ctx) => Math.round(row.actual * ctx.toEur[row.currency]),
    format: eur,
    width: 13,
    summary: (s) => [s.formula("sum")],
  })
  .column("budget", {
    header: "Budget",
    accessor: (row, ctx) => Math.round(row.budget * ctx.toEur[row.currency]),
    format: eur,
    width: 13,
    style: { font: { color: "#64748B" } },
    summary: (s) => [s.formula("sum")],
  })
  .column("variance", {
    header: "Variance",
    formula: ({ refs }) => refs.column("actual").sub(refs.column("budget")),
    format: eur,
    width: 12,
    summary: (s) => [s.formula("sum")],
  })
  .column("variancePct", {
    header: "Var. %",
    formula: ({ refs, fx }) =>
      fx.safeDiv(refs.column("variance"), fx.abs(refs.column("budget")), 0),
    format: pct,
    width: 10,
    // Up arrow: more than 5% better than budget. Down: more than 5% worse.
    iconSet: { icons: "3-arrows", steps: [-0.05, 0.05] },
    summary: (s) => [
      s.formula(({ refs, fx }) =>
        fx.safeDiv(refs.summary("variance"), fx.abs(refs.summary("budget")), 0),
      ),
    ],
  })
  .column("actualYtd", {
    header: "Actual YTD",
    accessor: (row, ctx) => Math.round(row.actualYtd * ctx.toEur[row.currency]),
    format: eur,
    width: 14,
    summary: (s) => [s.formula("sum")],
  })
  .column("budgetYtd", {
    header: "Budget YTD",
    accessor: (row, ctx) => Math.round(row.budgetYtd * ctx.toEur[row.currency]),
    format: eur,
    width: 14,
    style: { font: { color: "#64748B" } },
    summary: (s) => [s.formula("sum")],
  })
  .column("variancePctYtd", {
    header: "YTD var. %",
    formula: ({ refs, fx }) =>
      fx.safeDiv(
        refs.column("actualYtd").sub(refs.column("budgetYtd")),
        fx.abs(refs.column("budgetYtd")),
        0,
      ),
    format: pct,
    width: 11,
    iconSet: { icons: "3-arrows", steps: [-0.05, 0.05] },
    summary: (s) => [
      s.formula(({ refs, fx }) =>
        fx.safeDiv(
          refs.summary("actualYtd").sub(refs.summary("budgetYtd")),
          fx.abs(refs.summary("budgetYtd")),
          0,
        ),
      ),
    ],
  })
  // Grouping keys, hidden: the group label rows show them. Kept last so a header block
  // above the table never lands on a hidden column.
  .column("section", { accessor: "section", hidden: true })
  .column("department", { accessor: "department", hidden: true })
  .build();

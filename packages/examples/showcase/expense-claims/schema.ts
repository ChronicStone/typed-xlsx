import { createExcelSchema } from "typed-xlsx";
import type { Claim, ClaimContext, Policy } from "./data";
import { NOVEMBER_RUN } from "./data";

const eur = "#,##0.00";

/** The expense policy: one line per category, the table the claims read. */
export const policySchema = createExcelSchema<Policy>()
  .column("category", { header: "Category", accessor: "category", width: 22 })
  .column("limit", {
    header: "Limit per line (EUR)",
    accessor: "limit",
    format: "#,##0",
    width: 18,
  })
  .column("needsReceipt", { header: "Receipt required", accessor: "needsReceipt", width: 16 })
  .column("glAccount", { header: "GL account", accessor: "glAccount", width: 11 })
  .build();

/** Claims that reach the payroll run: anything submitted after the 25th waits for December. */
const CUTOFF = new Date(NOVEMBER_RUN.getTime() - 5 * 86_400_000);

/**
 * One line per receipt. The EUR amount and the payroll run are computed in TypeScript; the policy
 * limit, the status and what is reimbursed are formulas over the policy sheet, so finance can
 * change a limit and see every claim update.
 */
export const claimsSchema = createExcelSchema<Claim, ClaimContext>()
  .uses({ policy: policySchema })
  .column("claimId", { header: "Claim", accessor: "claimId", width: 12 })
  .column("submittedOn", {
    header: "Submitted",
    accessor: "submittedOn",
    format: "dd mmm",
    width: 10,
  })
  .column("run", {
    header: "Payroll run",
    accessor: (row) => (row.submittedOn > CUTOFF ? "December" : "November"),
    width: 12,
    headerNote: "Claims submitted after 25 November are paid in the December run.",
    // Shown when the pointer rests on a late claim's cell; no note on the others.
    note: ({ row }) =>
      row.submittedOn > CUTOFF
        ? `Submitted ${row.submittedOn.toISOString().slice(0, 10)}, after the cut-off.`
        : undefined,
  })
  .column("employeeId", { header: "Employee no.", accessor: "employeeId", width: 12 })
  .column("employee", { header: "Employee", accessor: "employee", width: 22 })
  .column("costCenter", { header: "Cost centre", accessor: "costCenter", width: 11 })
  .column("category", {
    header: "Category",
    accessor: "category",
    width: 20,
    // The dropdown offers the policy's categories; another value gets a warning, not a block.
    validation: (v, { tables }) =>
      v
        .list(tables.policy.column("category"))
        .error({
          style: "warning",
          title: "Not in the policy",
          message: "Pick a policy category.",
        }),
  })
  .column("merchant", { header: "Merchant", accessor: "merchant", width: 24 })
  .column("currency", { header: "Cur.", accessor: "currency", width: 6 })
  .column("amount", { header: "Amount", accessor: "amount", format: eur, width: 11 })
  .column("amountEur", {
    header: "Amount (EUR)",
    accessor: (row, ctx) => Math.round(row.amount * ctx.toEur[row.currency] * 100) / 100,
    format: eur,
    width: 13,
    summary: (s) => [s.formula("sum")],
  })
  .column("receipt", {
    header: "Receipt",
    accessor: (row) => (row.receipt ? "Yes" : "No"),
    width: 9,
  })
  .column("limit", {
    header: "Policy limit",
    formula: ({ refs, tables }) =>
      tables.policy.lookup({
        where: "category",
        is: refs.column("category"),
        take: "limit",
        fallback: 0,
      }),
    format: "#,##0",
    width: 12,
    style: { font: { color: "#64748B" } },
    headerNote: {
      text: "Looked up on the Policy sheet. 0 when the category is not in the policy.",
      author: "Finance",
    },
  })
  // Reads the columns above, and is shown right after the claim number.
  .column("status", {
    header: "Status",
    place: { after: "claimId" },
    formula: ({ refs, tables, fx }) =>
      fx.if(
        refs.column("run").eq("December"),
        "Next run",
        fx.if(
          fx.and(
            tables.policy
              .lookup({
                where: "category",
                is: refs.column("category"),
                take: "needsReceipt",
                fallback: "No",
              })
              .eq("Yes"),
            refs.column("receipt").eq("No"),
          ),
          "Receipt missing",
          fx.if(refs.column("amountEur").gt(refs.column("limit")), "Over limit", "OK"),
        ),
      ),
    width: 16,
  })
  // Nothing is paid this month without a receipt or after the cutoff; otherwise up to the limit.
  .column("reimbursed", {
    header: "Reimbursed",
    place: { after: "limit" },
    formula: ({ refs, fx }) =>
      fx.if(
        fx.or(refs.column("status").eq("Receipt missing"), refs.column("status").eq("Next run")),
        0,
        fx.min(refs.column("amountEur"), refs.column("limit")),
      ),
    format: eur,
    width: 12,
    style: { font: { bold: true } },
    summary: (s) => [s.formula("sum")],
  })
  .rows({
    // Computed at export: claims after the cutoff are greyed, as they wait for the next run.
    style: ({ row }) =>
      row.submittedOn > CUTOFF ? { font: { italic: true, color: "#94A3B8" } } : undefined,
    // Live in Excel: the whole line turns amber or red when its status changes.
    conditionalStyle: (c) =>
      c
        .when(({ refs }) => refs.column("status").eq("Receipt missing"), {
          fill: { color: "#FEE2E2" },
          font: { color: "#991B1B" },
        })
        .when(({ refs }) => refs.column("status").eq("Over limit"), {
          fill: { color: "#FEF3C7" },
        }),
  })
  .build();

export { CUTOFF };

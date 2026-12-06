import { createWorkbook, spreadsheetThemes } from "typed-xlsx";
import { createClaims, NOVEMBER_RUN, POLICY, RATES } from "./data";
import { claimsSchema, CUTOFF, policySchema } from "./schema";

export function buildExpenseClaims() {
  const theme = spreadsheetThemes.ocean;
  return (
    createWorkbook()
      // The policy is declared first, since the claims read it…
      .sheet("Policy")
      .table("policy", { title: "Expense policy 2026", schema: policySchema, rows: POLICY, theme })
      // …and the claims tab is shown first.
      .sheet("Claims", {
        place: { before: "Policy" },
        freezePane: { rows: "header", columns: 2 },
        print: { orientation: "landscape", fitTo: "width", repeatHeaderRows: true },
      })
      .table("claims", {
        schema: claimsSchema,
        rows: createClaims(),
        context: RATES,
        theme,
        autoFilter: true,
        tables: ({ refs }) => ({ policy: refs.sheet("Policy").table("policy") }),
      })
      .block("head", ({ refs }) => {
        const claims = refs.table("claims");
        return {
          place: { above: "claims" },
          title: "Expense claims for the November payroll",
          fields: [
            { label: "Payroll run", value: NOVEMBER_RUN, format: "dd mmm yyyy" },
            { label: "Cutoff", value: CUTOFF, format: "dd mmm yyyy" },
            { label: "Rates", value: "ECB reference rates of 2 Nov 2026" },
          ],
          kpis: [
            {
              label: "Claimed this run (EUR)",
              value: claims.column("amountEur").sumIf({ where: "run", is: "November" }),
              format: "#,##0",
            },
            {
              label: "Reimbursed (EUR)",
              value: claims.column("reimbursed").sum(),
              format: "#,##0",
            },
            { label: "Over limit", value: claims.column("status").countIf("Over limit") },
            { label: "Receipt missing", value: claims.column("status").countIf("Receipt missing") },
            { label: "Next run", value: claims.column("status").countIf("Next run") },
          ],
        };
      })
      .toUint8Array()
  );
}

export const buildArtifact = buildExpenseClaims;

import { createWorkbook, spreadsheetThemes } from "typed-xlsx";
import { companyLogo } from "../../src/_shared/logo";
import { createLedgerLines, OCTOBER_RATES, PERIOD_END, PREPARED_ON } from "./data";
import { pnlSchema } from "./schema";

export function buildMonthlyPnl() {
  const lines = createLedgerLines();
  const theme = spreadsheetThemes.slate;

  return createWorkbook()
    .sheet("P&L October 2026", {
      freezePane: { rows: "header", columns: 3 },
      print: {
        // The header block and the table, nothing else; a page per section.
        area: ["head", "pnl"],
        orientation: "landscape",
        fitTo: "width",
        repeatHeaderRows: true,
      },
    })
    .table("pnl", {
      schema: pnlSchema,
      rows: lines,
      context: OCTOBER_RATES,
      theme,
      groupBy: [
        { column: "section", subtotals: true, pageBreak: true },
        {
          column: "department",
          label: ({ key, count }) => `${key} · ${count} ${count === 1 ? "account" : "accounts"}`,
          subtotals: true,
          // Read the department subtotals first; open a department to see its accounts.
          collapsed: true,
        },
      ],
    })
    .block("head", ({ refs, fx }) => {
      const pnl = refs.table("pnl");
      const eurToUsd = 1 / OCTOBER_RATES.toEur.USD;
      return {
        place: { above: "pnl" },
        logo: { data: companyLogo("#334155"), height: 36 },
        title: "Monthly P&L by department",
        subtitle: "Lumen Group, consolidated in EUR. Management accounts, unaudited.",
        fields: [
          { label: "Period", value: "October 2026 (month 10 of 12)" },
          { label: "Period end", value: PERIOD_END, format: "dd mmm yyyy" },
          { label: "Entities", value: "Lumen SAS (EUR), Lumen Inc. (USD), Lumen Ltd (GBP)" },
          { label: "Prepared on", value: PREPARED_ON, format: "dd mmm yyyy" },
        ],
        kpisPerRow: 4,
        kpis: [
          // Formulas: Excel recomputes them when someone edits a line.
          { label: "Operating income", value: pnl.column("actual").sum(), format: "#,##0" },
          {
            label: "vs budget",
            value: fx.safeDiv(
              pnl.column("actual").sum().sub(pnl.column("budget").sum()),
              fx.abs(pnl.column("budget").sum()),
              0,
            ),
            format: "+0.0%;[Red]-0.0%",
          },
          // TypeScript: SUMIF can't read a grouped table, so these are computed at export.
          {
            label: "Revenue",
            value: pnl.reduce({
              init: () => 0,
              step: (sum, row) =>
                row.section === "Revenue"
                  ? sum + Math.round(row.actual * OCTOBER_RATES.toEur[row.currency])
                  : sum,
            }),
            format: "#,##0",
          },
          {
            label: "Lines behind budget",
            value: pnl.reduce({
              init: () => 0,
              step: (count, row) => count + (row.actual < row.budget ? 1 : 0),
            }),
            format: "#,##0",
          },
          // Static: the rate used, for the reader's reference.
          { label: "EUR/USD used", value: eurToUsd, format: "0.0000" },
        ],
      };
    })
    .toUint8Array();
}

export const buildArtifact = buildMonthlyPnl;

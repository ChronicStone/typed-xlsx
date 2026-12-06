import { createWorkbook, spreadsheetThemes } from "typed-xlsx";
import { companyLogo } from "../../src/_shared/logo";
import {
  createRemittance,
  createStatementLines,
  CUSTOMER,
  NOTES,
  OPENING_BALANCE,
  STATEMENT_DATE,
} from "./data";
import { notesSchema, remittanceSchema, statementSchema } from "./schema";

export function buildCustomerStatement() {
  const lines = createStatementLines();
  const theme = spreadsheetThemes.classic;

  return (
    createWorkbook()
      .sheet("Statement", {
        print: {
          // The letter on page 1, the remittance slip on page 2: the notes are not printed.
          area: ["head", "lines", "due", "remit"],
          pageBreaks: { after: ["due"] },
          fitTo: "width",
        },
      })
      .table("lines", { schema: statementSchema, rows: lines, theme })
      .block("head", () => ({
        place: { above: "lines" },
        logo: { data: companyLogo("#B45309"), height: 40 },
        title: "Statement of account",
        subtitle: "Lumen Supplies SAS · 8 rue des Halles, 75001 Paris · VAT FR 41 912334556",
        fields: [
          { label: "Customer", value: CUSTOMER.name },
          { label: "Account", value: CUSTOMER.account },
          { label: "Address", value: CUSTOMER.address },
          { label: "Attention", value: CUSTOMER.contact },
          { label: "Statement date", value: STATEMENT_DATE, format: "dd mmmm yyyy" },
          { label: "Opening balance", value: OPENING_BALANCE, format: "#,##0.00 €" },
        ],
      }))
      // Below the table: what the customer owes, read from the table's totals.
      .block("due", ({ refs, fx }) => {
        const statement = refs.table("lines");
        return {
          place: { below: "lines" },
          fields: [
            { label: "Pay to", value: "IBAN FR76 3000 4000 0312 3456 7890 143 · BIC BNPAFRPP" },
            {
              label: "Terms",
              value: "30 days from invoice date. Late payments bear interest at 3x the legal rate.",
            },
          ],
          kpis: [
            {
              label: "Balance due",
              value: fx.round(
                fx
                  .sum(OPENING_BALANCE, statement.summary("debit"))
                  .sub(statement.summary("credit")),
                2,
              ),
              format: "#,##0.00 €",
            },
            {
              label: "Of which overdue",
              value: statement.reduce({
                init: () => 0,
                step: (sum, row) => sum + (row.daysOverdue > 0 ? row.debit : 0),
              }),
              format: "#,##0.00 €",
            },
            { label: "Oldest open item (days)", value: statement.column("daysOverdue").max() },
          ],
        };
      })
      .table("remit", {
        title: `Remittance advice · ${CUSTOMER.account} · return with your payment`,
        schema: remittanceSchema,
        rows: createRemittance(lines),
        theme,
      })
      .table("notes", {
        title: "Internal: collector notes (not printed)",
        schema: notesSchema,
        rows: NOTES,
        theme,
      })
      .toUint8Array()
  );
}

export const buildArtifact = buildCustomerStatement;

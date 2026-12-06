import { createExcelSchema, richText } from "typed-xlsx";
import type { CollectorNote, RemittanceLine, StatementLine } from "./data";

const eur = '#,##0.00;[Red]-#,##0.00;""';

export const statementSchema = createExcelSchema<StatementLine>()
  .column("postedOn", { header: "Date", accessor: "postedOn", format: "dd/mm/yyyy", width: 12 })
  .column("document", { header: "Document", accessor: "document", width: 15 })
  .column("type", { header: "Type", accessor: "type", width: 12 })
  .column("poNumber", { header: "Your PO", accessor: "poNumber", width: 13 })
  .column("dueOn", { header: "Due", accessor: "dueOn", format: "dd/mm/yyyy", width: 12 })
  .column("debit", {
    header: "Debit",
    accessor: "debit",
    format: eur,
    width: 12,
    summary: (s) => [s.formula("sum")],
  })
  .column("credit", {
    header: "Credit",
    accessor: "credit",
    format: eur,
    width: 12,
    summary: (s) => [s.formula("sum")],
  })
  .column("balance", { header: "Balance", accessor: "balance", format: "#,##0.00", width: 13 })
  .column("daysOverdue", {
    header: "Days late",
    accessor: "daysOverdue",
    format: '0;-0;""',
    width: 10,
  })
  .rows({
    // At export: payments and credit notes in green.
    style: ({ row }) => (row.type === "Invoice" ? undefined : { font: { color: "#15803D" } }),
    // In Excel: an invoice past its due date is red and bold, whatever the column.
    conditionalStyle: (c) =>
      c.when(({ refs }) => refs.column("daysOverdue").gt(0), {
        font: { color: "#B91C1C", bold: true },
      }),
  })
  .build();

/** The slip the customer sends back: an input column for what they are paying. */
export const remittanceSchema = createExcelSchema<RemittanceLine>()
  .column("document", {
    header: "Invoice",
    accessor: "document",
    width: 15,
    summary: (s) => [s.label("Total paid")],
  })
  .column("amount", { header: "Amount", accessor: "amount", format: "#,##0.00", width: 12 })
  .column("paying", {
    header: "Amount paid",
    accessor: (row) => (row.paying === "" ? null : Number(row.paying)),
    format: "#,##0.00",
    width: 14,
    style: { fill: { color: "#FEF9C3" } },
    summary: (s) => [s.formula("sum")],
  })
  .build();

export const notesSchema = createExcelSchema<CollectorNote>()
  // The CRM stores UTC; the collectors work in Paris, so the cell shows Paris time.
  .column("at", {
    header: "Logged",
    accessor: "at",
    format: "dd/mm/yyyy hh:mm",
    width: 17,
    timeZone: "Europe/Paris",
  })
  .column("by", { header: "Collector", accessor: "by", width: 15 })
  // The invoice number in bold, then the note, in one cell.
  .column("note", {
    header: "Note",
    accessor: (row) => richText([{ text: row.invoice, font: { bold: true } }, ` · ${row.note}`]),
    width: 60,
  })
  .build();

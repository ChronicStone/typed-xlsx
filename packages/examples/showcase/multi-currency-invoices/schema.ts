import { createExcelSchema } from "typed-xlsx";
import type { Client, Invoice, Rate } from "./data";

/** One rate per currency, a native Excel table the other sheets read. */
export const ratesSchema = createExcelSchema<Rate>({ mode: "excel-table" })
  .column("currency", { header: "Currency", accessor: "currency" })
  .column("toEur", { header: "To EUR", accessor: "toEur", format: "0.000" })
  .build();

export const clientsSchema = createExcelSchema<Client>({ mode: "excel-table" })
  .column("name", { header: "Client", accessor: "name" })
  .column("segment", { header: "Segment", accessor: "segment" })
  .build();

/**
 * Invoices in their own currency, converted with a lookup into the rates table. The client
 * column offers the clients table as a dropdown; a name that is not there gets a warning.
 */
export const invoicesSchema = createExcelSchema<Invoice>()
  .uses({ rates: ratesSchema, clients: clientsSchema })
  .column("number", { header: "Invoice", accessor: "number" })
  .column("issuedAt", { header: "Issued", accessor: "issuedAt", format: "yyyy-mm-dd" })
  .column("client", {
    header: "Client",
    accessor: "client",
    validation: (v, { tables }) =>
      v
        .list(tables.clients.column("name"))
        .error({ style: "warning", title: "Unknown client", message: "Add the client first." }),
  })
  .column("currency", { header: "Currency", accessor: "currency" })
  .column("amount", { header: "Amount", accessor: "amount", format: "#,##0" })
  .column("rate", {
    header: "Rate",
    format: "0.000",
    formula: ({ refs, tables }) =>
      tables.rates.lookup({ where: "currency", is: refs.column("currency"), take: "toEur" }),
  })
  .column("amountEur", {
    header: "Amount (EUR)",
    format: "#,##0",
    formula: ({ refs }) => refs.column("amount").mul(refs.column("rate")).round(0),
    summary: (s) => [s.formula("sum")],
  })
  .build();

export type ClientTotal = Client;

/** One line per client: its invoices, read from the invoices table with SUMIF and COUNTIF. */
export const clientTotalsSchema = createExcelSchema<Client>()
  .uses({ invoices: invoicesSchema })
  .column("name", { header: "Client", accessor: "name" })
  .column("segment", { header: "Segment", accessor: "segment" })
  .column("invoices", {
    header: "Invoices",
    formula: ({ refs, tables }) => tables.invoices.column("client").countIf(refs.column("name")),
    summary: (s) => [s.formula("sum")],
  })
  .column("revenue", {
    header: "Revenue (EUR)",
    format: "#,##0",
    formula: ({ refs, tables }) =>
      tables.invoices.column("amountEur").sumIf({ where: "client", is: refs.column("name") }),
    summary: (s) => [s.formula("sum")],
  })
  .column("share", {
    header: "Share",
    format: "0.0%",
    formula: ({ refs, tables, fx }) =>
      fx.safeDiv(refs.column("revenue"), tables.invoices.summary("amountEur")),
    summary: (s) => [
      s.formula(({ refs, tables, fx }) =>
        fx.safeDiv(refs.summary("revenue"), tables.invoices.summary("amountEur")),
      ),
    ],
  })
  .build();

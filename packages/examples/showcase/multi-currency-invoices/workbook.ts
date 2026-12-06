import { createWorkbook } from "typed-xlsx";
import { CLIENTS, createInvoices, RATES } from "./data";
import { clientsSchema, clientTotalsSchema, invoicesSchema, ratesSchema } from "./schema";

export function buildMultiCurrencyInvoices() {
  return (
    createWorkbook()
      // Reference data first: the tables the other sheets read.
      .sheet("Rates")
      .table("rates", { schema: ratesSchema, rows: RATES })
      .table("clients", { schema: clientsSchema, rows: CLIENTS })
      // Invoices convert to EUR with a lookup into the rates table.
      .sheet("Invoices", { freezePane: { rows: 1 } })
      .table("invoices", {
        schema: invoicesSchema,
        rows: createInvoices(),
        tables: ({ refs }) => ({
          rates: refs.sheet("Rates").table("rates"),
          clients: refs.sheet("Rates").table("clients"),
        }),
      })
      // Declared last, since it reads the invoices, and shown as the first tab.
      .sheet("By client", { place: { before: "Rates" } })
      .table("totals", {
        title: "Revenue by client",
        schema: clientTotalsSchema,
        rows: CLIENTS,
        tables: ({ refs }) => ({ invoices: refs.sheet("Invoices").table("invoices") }),
      })
      .toUint8Array()
  );
}

export const buildArtifact = buildMultiCurrencyInvoices;

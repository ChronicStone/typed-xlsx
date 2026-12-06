import type { Invoice, Rate, RegionRow } from "./workbook";

export const rates: Rate[] = [
  { currency: "EUR", toEur: 1 },
  { currency: "USD", toEur: 0.9234 },
  { currency: "GBP", toEur: 1.1712 },
];

export const invoices: Invoice[] = [
  {
    id: "INV-1001",
    region: "EMEA",
    customer: "Acme GmbH",
    currency: "EUR",
    amount: 18400,
    costEur: 11200,
    overdue: false,
  },
  {
    id: "INV-1002",
    region: "EMEA",
    customer: "Brightline Ltd",
    currency: "GBP",
    amount: 9600,
    costEur: 7100,
    overdue: true,
  },
  {
    id: "INV-1003",
    region: "EMEA",
    customer: "Acme GmbH",
    currency: "EUR",
    amount: 7250,
    costEur: 4300,
    overdue: false,
  },
  {
    id: "INV-1004",
    region: "AMER",
    customer: "Globex Corp",
    currency: "USD",
    amount: 26800,
    costEur: 15900,
    overdue: false,
  },
  {
    id: "INV-1005",
    region: "AMER",
    customer: "Initech",
    currency: "USD",
    amount: 12100,
    costEur: 8800,
    overdue: true,
  },
  {
    id: "INV-1006",
    region: "APAC",
    customer: "Kaito KK",
    currency: "USD",
    amount: 15300,
    costEur: 9400,
    overdue: false,
  },
  {
    id: "INV-1007",
    region: "APAC",
    customer: "Southwind Pty",
    currency: "USD",
    amount: 6900,
    costEur: 5200,
    overdue: false,
  },
];

export const regionRollup: RegionRow[] = ["AMER", "APAC", "EMEA"].map((region) => ({
  region,
  revenueEur: Math.round(
    invoices
      .filter((invoice) => invoice.region === region)
      .reduce(
        (sum, invoice) =>
          sum + invoice.amount * rates.find((rate) => rate.currency === invoice.currency)!.toEur,
        0,
      ),
  ),
}));

import { createShowcaseFaker } from "../../src/_shared/faker";

export type Rate = { currency: string; toEur: number };
export type Client = { name: string; segment: "Enterprise" | "Mid-market" | "SMB" };
export type Invoice = {
  number: string;
  client: string;
  currency: string;
  amount: number;
  issuedAt: Date;
};

export const RATES: Rate[] = [
  { currency: "EUR", toEur: 1 },
  { currency: "USD", toEur: 0.92 },
  { currency: "GBP", toEur: 1.17 },
  { currency: "CHF", toEur: 1.05 },
  { currency: "SEK", toEur: 0.088 },
];

export const CLIENTS: Client[] = [
  { name: "Atelier Lumière", segment: "Mid-market" },
  { name: "Brightwater Ltd", segment: "Enterprise" },
  { name: "Café Été", segment: "SMB" },
  { name: "Helvetia Tools AG", segment: "Enterprise" },
  { name: "Nordlys AB", segment: "Mid-market" },
  { name: "Riverside Studio", segment: "SMB" },
];

const CURRENCY_OF: Record<string, string> = {
  "Atelier Lumière": "EUR",
  "Brightwater Ltd": "GBP",
  "Café Été": "EUR",
  "Helvetia Tools AG": "CHF",
  "Nordlys AB": "SEK",
  "Riverside Studio": "USD",
};

export function createInvoices(count = 40): Invoice[] {
  const faker = createShowcaseFaker(42);
  return Array.from({ length: count }, (_, index) => {
    const client = faker.helpers.arrayElement(CLIENTS).name;
    const currency = CURRENCY_OF[client]!;
    const amount = Math.round(
      faker.number.float({ min: 400, max: 18_000 }) * (currency === "SEK" ? 11 : 1),
    );
    return {
      number: `INV-${String(2401 + index)}`,
      client,
      currency,
      amount,
      issuedAt: new Date(Date.UTC(2026, Math.floor(index / 8), 1 + (index % 8) * 3)),
    };
  });
}

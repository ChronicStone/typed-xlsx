import { createShowcaseFaker } from "../../src/_shared/faker";

export type Category =
  | "Airfare"
  | "Hotel"
  | "Meals"
  | "Ground transport"
  | "Client entertainment"
  | "Software"
  | "Training";

export type Policy = {
  category: Category;
  /** Most the company reimburses per claim line, in EUR. */
  limit: number;
  needsReceipt: "Yes" | "No";
  glAccount: string;
};

export type Claim = {
  claimId: string;
  submittedOn: Date;
  /** Payroll number, zero-padded text. */
  employeeId: string;
  employee: string;
  costCenter: string;
  category: Category;
  merchant: string;
  currency: "EUR" | "USD" | "GBP";
  amount: number;
  receipt: boolean;
};

export type ClaimContext = { toEur: Record<Claim["currency"], number> };

export const RATES: ClaimContext = { toEur: { EUR: 1, USD: 0.9214, GBP: 1.1683 } };

export const POLICY: Policy[] = [
  { category: "Airfare", limit: 900, needsReceipt: "Yes", glAccount: "6251" },
  { category: "Hotel", limit: 220, needsReceipt: "Yes", glAccount: "6256" },
  { category: "Meals", limit: 45, needsReceipt: "No", glAccount: "6257" },
  { category: "Ground transport", limit: 120, needsReceipt: "No", glAccount: "6252" },
  { category: "Client entertainment", limit: 300, needsReceipt: "Yes", glAccount: "6257" },
  { category: "Software", limit: 150, needsReceipt: "Yes", glAccount: "6511" },
  { category: "Training", limit: 1_200, needsReceipt: "Yes", glAccount: "6333" },
];

const MERCHANTS: Record<Category, string[]> = {
  Airfare: ["Air France", "Lufthansa", "easyJet", "British Airways"],
  Hotel: ["Hôtel Mercure Lyon", "Motel One Berlin", "Premier Inn London", "NH Collection Milano"],
  Meals: ["Pret A Manger", "Le Petit Bistrot", "Vapiano", "Café de la Gare"],
  "Ground transport": ["Uber", "SNCF", "G7 Taxi", "Heathrow Express"],
  "Client entertainment": ["Brasserie Lipp", "Dishoom", "Restaurant Kronenhalle"],
  Software: ["Figma", "JetBrains", "Notion", "Zoom"],
  Training: ["O'Reilly Learning", "Coursera", "AWS Training"],
};

/** Typical spend per category, in the claim's currency. */
const TYPICAL: Record<Category, [number, number]> = {
  Airfare: [180, 960],
  Hotel: [95, 238],
  Meals: [12, 52],
  "Ground transport": [8, 128],
  "Client entertainment": [80, 330],
  Software: [12, 162],
  Training: [150, 1_260],
};

export const NOVEMBER_RUN = new Date(Date.UTC(2026, 10, 30));

/** November expense claims, as exported from the expense tool before the monthly payroll run. */
export function createClaims(): Claim[] {
  const faker = createShowcaseFaker(4417);
  const people = Array.from({ length: 14 }, (_, i) => ({
    employeeId: String(1200 + i * 37).padStart(6, "0"),
    employee: `${faker.person.firstName()} ${faker.person.lastName()}`,
    costCenter: faker.helpers.arrayElement(["0410", "0420", "0510", "0610", "0710"]),
    currency: faker.helpers.arrayElement(["EUR", "EUR", "EUR", "GBP", "USD"] as const),
  }));
  const categories = POLICY.map((p) => p.category);
  return Array.from({ length: 58 }, (_, i) => {
    const person = faker.helpers.arrayElement(people);
    const category = faker.helpers.arrayElement(categories);
    const [min, max] = TYPICAL[category];
    return {
      claimId: `EXP-${String(30_412 + i)}`,
      submittedOn: new Date(Date.UTC(2026, 10, 1 + Math.floor((i * 29) / 58))),
      employeeId: person.employeeId,
      employee: person.employee,
      costCenter: person.costCenter,
      category,
      merchant: faker.helpers.arrayElement(MERCHANTS[category]),
      currency: person.currency,
      amount: faker.number.float({ min, max, fractionDigits: 2 }),
      receipt: faker.datatype.boolean({ probability: 0.86 }),
    };
  });
}

/**
 * October 2026 management accounts of a software group with a French parent and US and UK
 * subsidiaries. Each line is one GL account of one department, in the entity's own currency:
 * revenue is positive, costs are negative, so the grand total is the operating income.
 */
export type Currency = "EUR" | "USD" | "GBP";
export type Section = "Revenue" | "Cost of sales" | "Operating expenses";

export type LedgerLine = {
  section: Section;
  department: string;
  /** GL account number: text that looks like a number. */
  account: string;
  accountName: string;
  entity: "Lumen SAS" | "Lumen Inc." | "Lumen Ltd";
  currency: Currency;
  /** In the entity's currency. */
  actual: number;
  budget: number;
  actualYtd: number;
  budgetYtd: number;
};

export type ConsolidationContext = {
  /** Average October rates, one unit of currency in EUR. */
  toEur: Record<Currency, number>;
};

export const OCTOBER_RATES: ConsolidationContext = {
  toEur: { EUR: 1, USD: 0.9214, GBP: 1.1683 },
};

export const PERIOD_END = new Date(Date.UTC(2026, 9, 31));
export const PREPARED_ON = new Date(Date.UTC(2026, 10, 6));

type Plan = [
  section: Section,
  department: string,
  account: string,
  name: string,
  entity: LedgerLine["entity"],
  budget: number,
  actualVsBudget: number,
];

const ENTITY_CURRENCY: Record<LedgerLine["entity"], Currency> = {
  "Lumen SAS": "EUR",
  "Lumen Inc.": "USD",
  "Lumen Ltd": "GBP",
};

// [section, department, GL account, name, entity, monthly budget, actual / budget]
const PLAN: Plan[] = [
  ["Revenue", "Subscriptions", "7061", "Platform subscriptions", "Lumen SAS", 1_180_000, 1.034],
  ["Revenue", "Subscriptions", "7062", "Platform subscriptions", "Lumen Inc.", 940_000, 0.962],
  ["Revenue", "Subscriptions", "7063", "Usage overage", "Lumen Inc.", 85_000, 1.21],
  ["Revenue", "Services", "7064", "Onboarding services", "Lumen SAS", 142_000, 0.88],
  ["Revenue", "Services", "7065", "Training", "Lumen Ltd", 38_000, 1.07],
  ["Cost of sales", "Hosting", "6051", "Cloud infrastructure", "Lumen SAS", -214_000, 1.06],
  ["Cost of sales", "Hosting", "6052", "Cloud infrastructure", "Lumen Inc.", -168_000, 1.11],
  ["Cost of sales", "Support", "6411", "Support salaries", "Lumen SAS", -96_000, 0.98],
  ["Cost of sales", "Support", "6412", "Support salaries", "Lumen Ltd", -41_000, 1.02],
  ["Operating expenses", "Sales", "6413", "Sales salaries", "Lumen Inc.", -232_000, 1.01],
  ["Operating expenses", "Sales", "6414", "Commissions", "Lumen Inc.", -88_000, 1.19],
  ["Operating expenses", "Sales", "6251", "Travel and entertainment", "Lumen Inc.", -27_000, 1.34],
  ["Operating expenses", "Sales", "6415", "Sales salaries", "Lumen SAS", -118_000, 0.97],
  ["Operating expenses", "Marketing", "6231", "Paid acquisition", "Lumen SAS", -94_000, 1.12],
  [
    "Operating expenses",
    "Marketing",
    "6232",
    "Events and sponsorships",
    "Lumen Ltd",
    -36_000,
    0.71,
  ],
  ["Operating expenses", "Marketing", "6416", "Marketing salaries", "Lumen SAS", -71_000, 1.0],
  ["Operating expenses", "R&D", "6417", "Engineering salaries", "Lumen SAS", -412_000, 0.99],
  ["Operating expenses", "R&D", "6418", "Engineering salaries", "Lumen Ltd", -126_000, 1.03],
  ["Operating expenses", "R&D", "6226", "Contractors", "Lumen SAS", -58_000, 1.27],
  ["Operating expenses", "R&D", "6511", "Software licences", "Lumen SAS", -31_000, 0.94],
  ["Operating expenses", "G&A", "6419", "Finance and HR salaries", "Lumen SAS", -84_000, 1.0],
  ["Operating expenses", "G&A", "6132", "Rent and facilities", "Lumen SAS", -63_000, 1.0],
  ["Operating expenses", "G&A", "6227", "Legal and audit fees", "Lumen Inc.", -22_000, 1.46],
  ["Operating expenses", "G&A", "6616", "Bank charges", "Lumen SAS", -4_500, 0.82],
];

export function createLedgerLines(): LedgerLine[] {
  return PLAN.map(([section, department, account, accountName, entity, budget, ratio], i) => {
    // Ten months to date, with a small drift per account so YTD differs from the month.
    const drift = 1 + (((i * 37) % 11) - 5) / 200;
    return {
      section,
      department,
      account,
      accountName,
      entity,
      currency: ENTITY_CURRENCY[entity],
      actual: Math.round(budget * ratio),
      budget,
      actualYtd: Math.round(budget * 10 * drift * (0.5 + ratio / 2)),
      budgetYtd: budget * 10,
    };
  });
}

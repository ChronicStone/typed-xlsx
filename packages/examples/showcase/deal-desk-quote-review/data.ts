import { createShowcaseFaker } from "../../src/_shared/faker";

export type QuoteLine = {
  sku: string;
  description: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
};

export type QuoteReview = {
  quoteId: string;
  account: {
    name: string;
    vertical: "Fintech" | "Healthcare" | "Retail" | "Manufacturing";
    legalEntity: string;
  };
  owner: {
    name: string;
    region: "AMER" | "EMEA" | "APAC";
  };
  stage: "Draft" | "Approval" | "Negotiation";
  discountRate: number;
  notes: string;
  lineItems: QuoteLine[];
};

/** The price book the quotes draw from: a seat licence on every quote, then add-ons and services. */
const PRICE_BOOK = [
  {
    sku: "PLT-ENT-12",
    description: "Platform licence, Enterprise, per seat, 12 months",
    unitCost: 38,
    unitPrice: 240,
    qty: [50, 400],
  },
  {
    sku: "PLT-SSO-12",
    description: "SSO and SCIM add-on, per seat, 12 months",
    unitCost: 4,
    unitPrice: 36,
    qty: [50, 400],
  },
  {
    sku: "SUP-PRM-12",
    description: "Premium support, 24/7, 12 months",
    unitCost: 9000,
    unitPrice: 18000,
    qty: [1, 1],
  },
  {
    sku: "SVC-IMP-D",
    description: "Implementation services, per consultant day",
    unitCost: 820,
    unitPrice: 1450,
    qty: [5, 40],
  },
  {
    sku: "SVC-TRN-S",
    description: "Admin training, per session",
    unitCost: 600,
    unitPrice: 1200,
    qty: [1, 6],
  },
  {
    sku: "DAT-ARC-1T",
    description: "Archive storage, per TB, 12 months",
    unitCost: 1100,
    unitPrice: 2900,
    qty: [1, 10],
  },
] as const;

export function createQuoteReviews(): QuoteReview[] {
  const faker = createShowcaseFaker(707);
  const stages: QuoteReview["stage"][] = ["Draft", "Approval", "Negotiation"];

  return Array.from({ length: 7 }, (_, index) => {
    const discountRate = faker.number.float({ min: 0.03, max: 0.22, fractionDigits: 2 });
    const [licence, ...addOns] = PRICE_BOOK;
    const seats = faker.number.int({ min: 5, max: 40 }) * 10;
    const picked = faker.helpers.arrayElements(addOns, { min: 1, max: 3 });
    const lineItems = [licence, ...picked].map((item) => {
      const perSeat = item.qty[1] === 400;
      return {
        sku: item.sku,
        description: item.description,
        quantity: perSeat ? seats : faker.number.int({ min: item.qty[0], max: item.qty[1] }),
        unitPrice: item.unitPrice,
        unitCost: item.unitCost,
      } satisfies QuoteLine;
    });

    return {
      quoteId: `QUOTE-${4100 + index}`,
      account: {
        name: faker.company.name(),
        vertical: faker.helpers.arrayElement(["Fintech", "Healthcare", "Retail", "Manufacturing"]),
        legalEntity: `${faker.company.name()} Holdings`,
      },
      owner: {
        name: `${faker.person.firstName()} ${faker.person.lastName()}`,
        region: faker.helpers.arrayElement(["AMER", "EMEA", "APAC"]),
      },
      stage: faker.helpers.arrayElement(stages),
      discountRate,
      notes: faker.helpers.arrayElement([
        "Procurement asked for commercial flexibility on the rollout phase.",
        "Services line is under margin review before approval routing.",
        "Security review is complete; pricing now depends on legal redlines.",
        "Partner delivery assumptions need sign-off before final submission.",
      ]),
      lineItems,
    } satisfies QuoteReview;
  });
}

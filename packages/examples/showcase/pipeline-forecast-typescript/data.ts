import { createShowcaseFaker } from "../../src/_shared/faker";

export type Stage =
  | "Prospecting"
  | "Discovery"
  | "Proposal"
  | "Negotiation"
  | "Closed won"
  | "Closed lost";

export type StageRule = { stage: Stage; probability: number; order: number };

/** The win probability sales ops assigns to each stage. */
export const STAGES: StageRule[] = [
  { stage: "Prospecting", probability: 0.1, order: 1 },
  { stage: "Discovery", probability: 0.2, order: 2 },
  { stage: "Proposal", probability: 0.5, order: 3 },
  { stage: "Negotiation", probability: 0.75, order: 4 },
  { stage: "Closed won", probability: 1, order: 5 },
  { stage: "Closed lost", probability: 0, order: 6 },
];

export type Opportunity = {
  id: string;
  account: string;
  owner: string;
  stage: Stage;
  product: "Platform" | "Analytics add-on" | "Services";
  amount: number;
  closeOn: Date;
  nextStep: string;
};

export type Owner = { owner: string; team: "Enterprise" | "Mid-market"; quota: number };

/** Q4 2026 quota per rep, in EUR. */
export const OWNERS: Owner[] = [
  { owner: "Camille Laurent", team: "Enterprise", quota: 620_000 },
  { owner: "Jonas Weber", team: "Enterprise", quota: 580_000 },
  { owner: "Aisha Khan", team: "Mid-market", quota: 340_000 },
  { owner: "Marco Bianchi", team: "Mid-market", quota: 310_000 },
  { owner: "Elena Popescu", team: "Mid-market", quota: 290_000 },
];

const NEXT_STEPS = [
  "Security review with IT",
  "Send revised proposal",
  "Pricing call with procurement",
  "Demo for the CFO",
  "Legal redlines on MSA",
  "Champion to present to board",
  "Waiting for budget approval",
  "Kick-off scheduled",
];

const Q4_START = new Date(Date.UTC(2026, 9, 1));
/** The day the CRM export ran. */
export const EXPORTED_ON = new Date(Date.UTC(2026, 10, 15));
const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000);

/** The Q4 2026 pipeline as exported from the CRM on 15 November 2026. */
export function createPipeline(): Opportunity[] {
  const faker = createShowcaseFaker(2026_11);
  return Array.from({ length: 46 }, (_, i) => {
    const owner = OWNERS[i % OWNERS.length]!;
    const stage = faker.helpers.weightedArrayElement<Stage>([
      { weight: 3, value: "Prospecting" },
      { weight: 4, value: "Discovery" },
      { weight: 4, value: "Proposal" },
      { weight: 3, value: "Negotiation" },
      { weight: 2, value: "Closed won" },
      { weight: 1, value: "Closed lost" },
    ]);
    const enterprise = owner.team === "Enterprise";
    const amount =
      Math.round(faker.number.int({ min: enterprise ? 40 : 12, max: enterprise ? 260 : 90 }) * 10) *
      100;
    return {
      id: `OPP-${String(2_480 + i * 7)}`,
      account: faker.company.name(),
      owner: owner.owner,
      stage,
      product: faker.helpers.arrayElement([
        "Platform",
        "Platform",
        "Analytics add-on",
        "Services",
      ] as const),
      amount,
      // Closed deals closed in Q4 before the export; open ones are due between the export and 31 Dec.
      closeOn: stage.startsWith("Closed")
        ? addDays(Q4_START, faker.number.int({ min: 0, max: 45 }))
        : addDays(EXPORTED_ON, faker.number.int({ min: 1, max: 46 })),
      nextStep: stage.startsWith("Closed") ? "" : faker.helpers.arrayElement(NEXT_STEPS),
    };
  }).sort((a, b) => a.owner.localeCompare(b.owner) || b.amount - a.amount);
}

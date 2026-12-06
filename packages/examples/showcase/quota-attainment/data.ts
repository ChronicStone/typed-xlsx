import { createShowcaseFaker } from "../../src/_shared/faker";

export type Rep = {
  /** Position in the leaderboard, by attainment. */
  rank: number;
  rep: string;
  region: "France" | "DACH" | "UK & Ireland" | "Benelux" | "Nordics";
  segment: "Enterprise" | "Mid-market";
  quota: number;
  bookings: number;
  dealsWon: number;
  dealsLost: number;
  /** Bookings of the same quarter last year. */
  lastYear: number;
  /** Customer satisfaction of the rep's accounts, 1 to 5. */
  csat: number;
};

export const QUARTER = "Q3 2026";

export function createReps(): Rep[] {
  const faker = createShowcaseFaker(9303);
  const regions: Rep["region"][] = ["France", "DACH", "UK & Ireland", "Benelux", "Nordics"];
  return Array.from({ length: 24 }, (_, i) => {
    const segment: Rep["segment"] = i % 3 === 0 ? "Enterprise" : "Mid-market";
    const quota = segment === "Enterprise" ? 450_000 : 210_000;
    const attainment = faker.number.float({ min: 0.48, max: 1.42 });
    const bookings = Math.round((quota * attainment) / 500) * 500;
    const dealsWon = faker.number.int({
      min: segment === "Enterprise" ? 3 : 7,
      max: segment === "Enterprise" ? 9 : 18,
    });
    return {
      rank: 0,
      rep: `${faker.person.firstName()} ${faker.person.lastName()}`,
      region: regions[i % regions.length]!,
      segment,
      quota,
      bookings,
      dealsWon,
      dealsLost: faker.number.int({ min: 2, max: dealsWon + 6 }),
      lastYear: Math.round((bookings * faker.number.float({ min: 0.7, max: 1.3 })) / 500) * 500,
      csat: Math.round(faker.number.float({ min: 3.1, max: 4.9 }) * 10) / 10,
    };
  })
    .sort((a, b) => b.bookings / b.quota - a.bookings / a.quota)
    .map((rep, i) => ({ ...rep, rank: i + 1 }));
}

/** The commission plan, passed to the schema as its context. */
export type CommissionPlan = { rate: number; acceleratorAbove: number; accelerator: number };

export const PLAN_2026: CommissionPlan = { rate: 0.06, acceleratorAbove: 1, accelerator: 1.5 };

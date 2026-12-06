import { createShowcaseFaker } from "../../src/_shared/faker";

export type ExecutiveAccount = {
  accountName: string;
  region: "AMER" | "EMEA" | "APAC";
  sector: "Fintech" | "Healthcare" | "Retail" | "Manufacturing";
  csm: string;
  arr: number;
  expansionRatio: number;
  nrr: number;
  seatsPurchased: number;
  seatsActivated: number;
  healthScore: number;
  nextRenewalDate: Date;
  executiveSummary: string;
};

function month(monthIndex: number, day: number) {
  return new Date(Date.UTC(2026, monthIndex, day));
}

export function createExecutiveAccounts(): ExecutiveAccount[] {
  const faker = createShowcaseFaker(101);
  const accounts: Array<[string, ExecutiveAccount["sector"]]> = [
    ["Northstar Payments", "Fintech"],
    ["Bluebird Health", "Healthcare"],
    ["Delta Retail Group", "Retail"],
    ["Cinder Robotics", "Manufacturing"],
    ["Atlas Commerce", "Retail"],
    ["Meridian Bio", "Healthcare"],
  ];
  const regions: ExecutiveAccount["region"][] = ["AMER", "EMEA", "APAC"];

  return accounts.map(([accountName, sector], index) => {
    const arr = faker.number.int({ min: 300000, max: 1200000 });
    const seatsPurchased = faker.number.int({ min: 420, max: 2200 });
    const seatsActivated = faker.number.int({
      min: Math.floor(seatsPurchased * 0.65),
      max: seatsPurchased,
    });

    return {
      accountName,
      region: regions[index % regions.length]!,
      sector,
      csm: `${faker.person.firstName()} ${faker.person.lastName()}`,
      arr,
      expansionRatio: faker.number.float({ min: 0.03, max: 0.24, fractionDigits: 2 }),
      nrr: faker.number.float({ min: 0.94, max: 1.2, fractionDigits: 2 }),
      seatsPurchased,
      seatsActivated,
      healthScore: faker.number.int({ min: 58, max: 96 }),
      nextRenewalDate: month(1 + index, faker.number.int({ min: 8, max: 24 })),
      executiveSummary: faker.helpers.arrayElement([
        "Expansion path tied to a live rollout and executive sponsorship.",
        "Healthy usage trend, but commercial alignment still needs work before renewal.",
        "Operational adoption is strong and the account is positioned for expansion.",
        "Risk is manageable if onboarding debt is reduced before procurement review.",
      ]),
    } satisfies ExecutiveAccount;
  });
}

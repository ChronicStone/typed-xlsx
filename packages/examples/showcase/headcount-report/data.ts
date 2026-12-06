import { createShowcaseFaker } from "../../src/_shared/faker";

export type Employee = {
  employeeNo: string;
  name: string;
  division: string;
  department: string;
  team: string;
  location: "Paris" | "Lyon" | "London" | "Berlin" | "Remote";
  hiredOn: Date;
  fte: number;
  status: "Active" | "On leave";
};

export type Department = { department: string; division: string; budgetedFte: number };

export const AS_OF = new Date(Date.UTC(2026, 10, 30));
export const OPEN_ROLES = 14;

// division → department → teams, with the FTE budget per department
const ORG: Array<[string, string, string[], number]> = [
  ["Product & Engineering", "Engineering", ["Platform", "Data", "Mobile", "Payments"], 46],
  ["Product & Engineering", "Product", ["Product management", "Design"], 12],
  ["Go-to-market", "Sales", ["Enterprise", "Mid-market", "Sales development"], 32],
  ["Go-to-market", "Marketing", ["Growth", "Brand"], 11],
  ["Go-to-market", "Customer Success", ["Onboarding", "Support"], 21],
  ["Operations", "Finance", ["Accounting", "FP&A"], 9],
  ["Operations", "People", ["HR", "Recruiting"], 7],
];

/** Everyone on the payroll at the end of November 2026, ordered by division, department, team. */
export function createEmployees(): Employee[] {
  const faker = createShowcaseFaker(3011);
  const rows: Employee[] = [];
  let n = 1_000;
  for (const [division, department, teams, budget] of ORG) {
    const size = Math.round(budget * faker.number.float({ min: 0.82, max: 1.02 }));
    for (let i = 0; i < size; i++) {
      n += faker.number.int({ min: 1, max: 5 });
      const yearsAgo = faker.number.float({ min: 0.05, max: 9 });
      rows.push({
        employeeNo: String(n).padStart(6, "0"),
        name: `${faker.person.firstName()} ${faker.person.lastName()}`,
        division,
        department,
        team: teams[i % teams.length]!,
        location: faker.helpers.arrayElement([
          "Paris",
          "Paris",
          "Paris",
          "Lyon",
          "London",
          "Berlin",
          "Remote",
        ] as const),
        hiredOn: new Date(AS_OF.getTime() - Math.round(yearsAgo * 365.25) * 86_400_000),
        fte: faker.helpers.arrayElement([1, 1, 1, 1, 1, 0.8, 0.6]),
        status: faker.datatype.boolean({ probability: 0.06 }) ? "On leave" : "Active",
      });
    }
  }
  return rows.sort(
    (a, b) =>
      a.division.localeCompare(b.division) ||
      a.department.localeCompare(b.department) ||
      a.team.localeCompare(b.team) ||
      a.name.localeCompare(b.name),
  );
}

export const DEPARTMENTS: Department[] = ORG.map(([division, department, , budgetedFte]) => ({
  division,
  department,
  budgetedFte,
}));

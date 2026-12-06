import { createShowcaseFaker } from "../../src/_shared/faker";

export type Employee = {
  /** Payroll number: zero-padded text. */
  employeeNo: string;
  name: string;
  department: string;
  jobTitle: string;
  fte: number;
  /** Monthly base salary for a full-time position, EUR. */
  baseSalary: number;
  overtimeHours: number;
  bonus: number;
  /** Personal income tax withholding rate set by the tax office. */
  withholdingRate: number;
  ibanLast4: string;
};

/** Rates the payroll engine applies; passed to the schema as its context. */
export type PayrollContext = {
  employeeContributions: number;
  employerContributions: number;
  overtimePremium: number;
  hoursPerMonth: number;
};

export const NOVEMBER_2026: PayrollContext = {
  employeeContributions: 0.22,
  employerContributions: 0.42,
  overtimePremium: 1.25,
  hoursPerMonth: 151.67,
};

export const PAY_DATE = new Date(Date.UTC(2026, 10, 27));
export const PASSWORD = "Payroll-Nov-2026";

const DEPARTMENTS: Array<[string, string[], [number, number], number]> = [
  [
    "Customer Success",
    ["Customer Success Manager", "Support Engineer", "Team Lead"],
    [3_100, 4_900],
    22,
  ],
  [
    "Engineering",
    ["Software Engineer", "Senior Engineer", "Staff Engineer", "Engineering Manager"],
    [4_200, 7_600],
    48,
  ],
  ["Finance", ["Accountant", "Payroll Specialist", "Financial Controller"], [3_300, 6_200], 9],
  ["Marketing", ["Content Lead", "Growth Marketer", "Designer"], [3_200, 5_400], 14],
  ["People", ["HR Business Partner", "Recruiter"], [3_400, 5_200], 6],
  ["Sales", ["Account Executive", "Sales Development Rep", "Sales Director"], [3_000, 7_200], 31],
];

/**
 * The November payroll as the HR system returns it: ordered by department, then name, which is
 * the order a streamed groupBy needs. Yields pages, as a database cursor would.
 */
export function* payrollPages(pageSize = 25): Generator<Employee[]> {
  const faker = createShowcaseFaker(1127);
  const all: Employee[] = [];
  let n = 4_100;
  for (const [department, titles, [min, max], headcount] of DEPARTMENTS) {
    const people = Array.from({ length: headcount }, () => {
      const jobTitle = faker.helpers.arrayElement(titles);
      n += faker.number.int({ min: 1, max: 9 });
      return {
        employeeNo: String(n).padStart(6, "0"),
        name: `${faker.person.lastName()}, ${faker.person.firstName()}`,
        department,
        jobTitle,
        fte: faker.helpers.arrayElement([1, 1, 1, 1, 0.8, 0.5]),
        baseSalary: Math.round(faker.number.int({ min, max }) / 10) * 10,
        overtimeHours: faker.helpers.arrayElement([0, 0, 0, 0, 0, 0, 0, 0, 2, 4, 7.5]),
        bonus: faker.helpers.arrayElement([0, 0, 0, 0, 0, 250, 500, 1_200]),
        withholdingRate: faker.helpers.arrayElement([0.031, 0.052, 0.074, 0.098, 0.121]),
        ibanLast4: String(faker.number.int({ min: 0, max: 9999 })).padStart(4, "0"),
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
    all.push(...people);
  }
  for (let i = 0; i < all.length; i += pageSize) yield all.slice(i, i + pageSize);
}

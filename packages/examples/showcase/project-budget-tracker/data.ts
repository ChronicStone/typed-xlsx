import { createShowcaseFaker } from "../../src/_shared/faker";

export type Role = "Partner" | "Manager" | "Senior consultant" | "Consultant" | "Analyst";
export type RoleRate = { role: Role; billRate: number; costRate: number };

export type Project = {
  code: string;
  client: string;
  name: string;
  budget: number;
  manager: string;
};

export type TimeEntry = {
  week: Date;
  consultant: string;
  role: Role;
  project: string;
  hours: number;
};

export const RATE_CARD: RoleRate[] = [
  { role: "Partner", billRate: 340, costRate: 205 },
  { role: "Manager", billRate: 240, costRate: 112 },
  { role: "Senior consultant", billRate: 185, costRate: 84 },
  { role: "Consultant", billRate: 140, costRate: 63 },
  { role: "Analyst", billRate: 95, costRate: 36 },
];

export const PROJECTS: Project[] = [
  {
    code: "P-2611",
    client: "Groupe Ardent",
    name: "ERP selection",
    budget: 84_000,
    manager: "Sofia Moreau",
  },
  {
    code: "P-2614",
    client: "Helvetia Tools AG",
    name: "Pricing review",
    budget: 98_000,
    manager: "Lukas Brandt",
  },
  {
    code: "P-2620",
    client: "Nordlys AB",
    name: "Finance transformation",
    budget: 96_000,
    manager: "Sofia Moreau",
  },
  {
    code: "P-2623",
    client: "Café Été",
    name: "Store network study",
    budget: 62_000,
    manager: "Inès Garcia",
  },
  {
    code: "P-2627",
    client: "Brightwater Ltd",
    name: "Carve-out readiness",
    budget: 74_000,
    manager: "Lukas Brandt",
  },
  {
    code: "P-2631",
    client: "Atelier Lumière",
    name: "Procurement savings",
    budget: 56_000,
    manager: "Inès Garcia",
  },
];

const TEAM: Array<[string, Role]> = [
  ["Claire Dubois", "Partner"],
  ["Sofia Moreau", "Manager"],
  ["Lukas Brandt", "Manager"],
  ["Inès Garcia", "Manager"],
  ["Tom Becker", "Senior consultant"],
  ["Priya Nair", "Senior consultant"],
  ["Hugo Martin", "Consultant"],
  ["Emma Svensson", "Consultant"],
  ["Noah Klein", "Consultant"],
  ["Léa Fontaine", "Analyst"],
  ["Omar Haddad", "Analyst"],
];

/** Weekly timesheets from September to November 2026, one line per person, project and week. */
export function createTimesheets(): TimeEntry[] {
  const faker = createShowcaseFaker(2612);
  const entries: TimeEntry[] = [];
  // Projects run hotter or cooler than planned, so burn ranges from 60% to 120%.
  const intensity = [1.05, 1.25, 0.8, 1.35, 0.7, 0.95];
  for (let w = 0; w < 13; w++) {
    const week = new Date(Date.UTC(2026, 8, 7 + w * 7));
    for (const [consultant, role] of TEAM) {
      const projects = faker.helpers.arrayElements(
        PROJECTS,
        role === "Partner" ? 3 : faker.number.int({ min: 1, max: 2 }),
      );
      for (const project of projects) {
        const base = role === "Partner" ? 3 : role === "Manager" ? 12 : 18;
        const hours =
          Math.round(
            base *
              intensity[PROJECTS.indexOf(project)]! *
              faker.number.float({ min: 0.5, max: 1.1 }) *
              2,
          ) / 2;
        if (hours > 0) entries.push({ week, consultant, role, project: project.code, hours });
      }
    }
  }
  return entries;
}

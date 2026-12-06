export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];

export type Month = { month: string; revenue: number; cost: number };
export type Target = { month: string; target: number };

export const sales2026: Month[] = [
  { month: "Jan", revenue: 182000, cost: 121000 },
  { month: "Feb", revenue: 195000, cost: 128000 },
  { month: "Mar", revenue: 211000, cost: 133000 },
  { month: "Apr", revenue: 204000, cost: 131000 },
  { month: "May", revenue: 226000, cost: 139000 },
  { month: "Jun", revenue: 241000, cost: 144000 },
];

export const sales2025: Month[] = [
  { month: "Jan", revenue: 161000, cost: 112000 },
  { month: "Feb", revenue: 168000, cost: 115000 },
  { month: "Mar", revenue: 179000, cost: 120000 },
  { month: "Apr", revenue: 183000, cost: 122000 },
  { month: "May", revenue: 190000, cost: 125000 },
  { month: "Jun", revenue: 198000, cost: 129000 },
];

export const targets2026: Target[] = [
  { month: "Jan", target: 180000 },
  { month: "Feb", target: 190000 },
  { month: "Mar", target: 200000 },
  { month: "Apr", target: 210000 },
  { month: "May", target: 220000 },
  { month: "Jun", target: 230000 },
];

export const salesWithMargin = sales2026.map((row) => ({
  ...row,
  margin: row.revenue - row.cost,
}));

export const salesWithRate = sales2026.map((row) => ({
  month: row.month,
  revenue: row.revenue,
  marginRate: Math.round(((row.revenue - row.cost) / row.revenue) * 1000) / 1000,
}));

export const salesWithTarget = sales2026.map((row, i) => ({
  month: row.month,
  revenue: row.revenue,
  target: targets2026[i]!.target,
  marginRate: Math.round(((row.revenue - row.cost) / row.revenue) * 1000) / 1000,
}));

export type Deal = { name: string; discount: number; winRate: number };
export const deals: Deal[] = [
  { name: "Acme renewal", discount: 0.05, winRate: 0.82 },
  { name: "Globex expansion", discount: 0.1, winRate: 0.74 },
  { name: "Initech pilot", discount: 0.15, winRate: 0.69 },
  { name: "Umbrella suite", discount: 0.2, winRate: 0.61 },
  { name: "Hooli seats", discount: 0.08, winRate: 0.77 },
  { name: "Stark upgrade", discount: 0.25, winRate: 0.52 },
  { name: "Wayne platform", discount: 0.12, winRate: 0.71 },
  { name: "Tyrell add-on", discount: 0.3, winRate: 0.44 },
];

export type Region = { region: string; revenue: number };
export const regions: Region[] = [
  { region: "AMER", revenue: 612000 },
  { region: "EMEA", revenue: 455000 },
  { region: "APAC", revenue: 298000 },
  { region: "LATAM", revenue: 141000 },
];

export type Territory = { territory: string; byMonth: Record<string, number> };
export const territoryMonths = ["Jan", "Feb", "Mar", "Apr"];
export const territories: Territory[] = [
  { territory: "North", byMonth: { Jan: 42000, Feb: 46000, Mar: 51000, Apr: 55000 } },
  { territory: "South", byMonth: { Jan: 38000, Feb: 37000, Mar: 41000, Apr: 44000 } },
  { territory: "West", byMonth: { Jan: 29000, Feb: 33000, Mar: 31000, Apr: 36000 } },
];

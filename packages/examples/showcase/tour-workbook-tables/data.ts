export const styleSamples = [
  { name: "Acme Corp", amount: 12500 },
  { name: "Globex Inc", amount: 8750 },
  { name: "Initech", amount: 4300 },
];

export const accounts = [
  { account: "Acme Corp", mrr: 4200, churnRisk: 0.15 },
  { account: "Globex Inc", mrr: 850, churnRisk: 0.82 },
  { account: "Initech", mrr: 2300, churnRisk: 0.41 },
  { account: "Umbrella", mrr: 1250, churnRisk: 0.74 },
];

export const orders = [
  { orderId: "ORD-001", customer: "Acme Corp", amount: 4200, units: 12 },
  { orderId: "ORD-002", customer: "Globex Inc", amount: 8750, units: 25 },
  { orderId: "ORD-003", customer: "Initech", amount: 1980, units: 6 },
];

export const deals = [
  { dealId: "D-001", account: "Acme", stage: "Proposal", amount: 24000, probability: 0.6 },
  { dealId: "D-002", account: "Globex", stage: "Closed Won", amount: 18500, probability: 1 },
  { dealId: "D-003", account: "Initech", stage: "Discovery", amount: 9200, probability: 0.2 },
  { dealId: "D-004", account: "Umbrella", stage: "Negotiation", amount: 31000, probability: 0.75 },
];

export const workspaces = [
  {
    workspace: "acme-hq",
    plan: "Enterprise",
    mrr: 4200,
    seats: 120,
    activatedSeats: 112,
    churnRisk: 0.08,
  },
  {
    workspace: "globex-ops",
    plan: "Team",
    mrr: 850,
    seats: 25,
    activatedSeats: 14,
    churnRisk: 0.62,
  },
  {
    workspace: "initech-dev",
    plan: "Business",
    mrr: 2300,
    seats: 60,
    activatedSeats: 51,
    churnRisk: 0.21,
  },
  {
    workspace: "umbrella-lab",
    plan: "Team",
    mrr: 640,
    seats: 20,
    activatedSeats: 9,
    churnRisk: 0.77,
  },
];

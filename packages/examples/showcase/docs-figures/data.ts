/** A few fixed rows per docs example: small enough to read in a preview, varied enough to show it. */

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

/* ---------- Getting started › Quick start ---------- */

export type QuickStartInvoice = {
  invoiceId: string;
  customer: string;
  qty: number;
  unitPrice: number;
  taxRate: number;
  status: "paid" | "pending" | "overdue";
};

export const quickStartRows: QuickStartInvoice[] = [
  {
    invoiceId: "INV-001",
    customer: "Acme Corp",
    qty: 10,
    unitPrice: 299,
    taxRate: 0.2,
    status: "paid",
  },
  {
    invoiceId: "INV-002",
    customer: "Globex Inc",
    qty: 5,
    unitPrice: 850,
    taxRate: 0.2,
    status: "pending",
  },
  {
    invoiceId: "INV-003",
    customer: "Initech",
    qty: 2,
    unitPrice: 1200,
    taxRate: 0.2,
    status: "overdue",
  },
];

export type IntroInvoice = {
  id: string;
  customer: string;
  qty: number;
  unitPrice: number;
  status: "paid" | "pending" | "overdue";
};

export const introRows: IntroInvoice[] = [
  { id: "INV-001", customer: "Acme", qty: 10, unitPrice: 299, status: "paid" },
  { id: "INV-002", customer: "Globex", qty: 5, unitPrice: 850, status: "pending" },
  { id: "INV-003", customer: "Initech", qty: 2, unitPrice: 1200, status: "overdue" },
];

/* ---------- Core concepts ---------- */

export const timeZoneRows = [
  { event: "Midnight in Paris", at: new Date(Date.UTC(2026, 2, 13, 23, 0)) },
  { event: "Noon in Paris", at: new Date(Date.UTC(2026, 2, 14, 11, 0)) },
  { event: "Clocks go forward", at: new Date(Date.UTC(2026, 2, 29, 1, 30)) },
];

export type RegionDeal = { amount: number; region: "EMEA" | "AMER" | "APAC" };

export const regionDeals: RegionDeal[] = [
  { region: "EMEA", amount: 48200 },
  { region: "AMER", amount: 61900 },
  { region: "EMEA", amount: 12750 },
  { region: "APAC", amount: 30400 },
];

export type UnitRow = { id: string; qty: number; unitPrice: number };

export const placedOrders: UnitRow[] = [
  { id: "ORD-101", qty: 4, unitPrice: 320 },
  { id: "ORD-102", qty: 10, unitPrice: 140 },
  { id: "ORD-103", qty: 6, unitPrice: 45 },
];

/* ---------- Columns ---------- */

export type SalesRow = { q1: number; q2: number; q3: number; q4: number };

export const quarterRows: SalesRow[] = [
  { q1: 12400, q2: 13900, q3: 15100, q4: 17800 },
  { q1: 8800, q2: 9100, q3: 8700, q4: 10200 },
  { q1: 21300, q2: 19800, q3: 22600, q4: 24900 },
];

export const rateRows = [
  { baseRate: 120, units: 14 },
  { baseRate: 95, units: 30 },
  { baseRate: 150, units: 8 },
];

export const auditedOrders = [
  { id: "ORD-201", total: 1840, createdAt: day("2026-03-02"), updatedBy: "amira" },
  { id: "ORD-202", total: 560, createdAt: day("2026-03-04"), updatedBy: "jonas" },
  { id: "ORD-203", total: 2210, createdAt: day("2026-03-09"), updatedBy: "amira" },
];

export const auditedInvoices = [
  { number: "F-2026-014", createdAt: day("2026-03-05"), updatedBy: "jonas", paid: true },
  { number: "F-2026-015", createdAt: day("2026-03-11"), updatedBy: "lena", paid: false },
  { number: "F-2026-016", createdAt: day("2026-03-12"), updatedBy: "amira", paid: true },
];

/* ---------- Cell types ---------- */

export type InvoiceNote = { id: string; amount: number; previousAmount?: number };

export const noteRows: InvoiceNote[] = [
  { id: "INV-1", amount: 1200 },
  { id: "INV-2", amount: 860, previousAmount: 920 },
  { id: "INV-3", amount: 2400 },
  { id: "INV-4", amount: 315 },
];

export type InvoiceStatus = { id: string; dueInDays: number };

export const richTextRows: InvoiceStatus[] = [
  { id: "INV-1", dueInDays: -3 },
  { id: "INV-2", dueInDays: 12 },
  { id: "INV-3", dueInDays: -21 },
  { id: "INV-4", dueInDays: 4 },
];

/* ---------- Styling ---------- */

export const ownerRows = [
  { owner: "Amira", amount: 42000 },
  { owner: "Jonas", amount: 31500 },
  { owner: "Lena", amount: 27800 },
];

export type LedgerRow = { name: string; amount: number; createdAt: Date; notes: string };

export const ledgerRows: LedgerRow[] = [
  {
    name: "Northwind",
    amount: 1840.5,
    createdAt: day("2026-03-02"),
    notes: "Paid by wire. Remittance advice attached to the March statement.",
  },
  { name: "Contoso", amount: 560, createdAt: day("2026-03-04"), notes: "Card payment." },
  {
    name: "Fabrikam",
    amount: 12210.75,
    createdAt: day("2026-03-09"),
    notes: "Partial delivery: the second pallet ships on 20 March, invoice follows.",
  },
];

export type StatusOrder = { status: "paid" | "pending" | "overdue"; amount: number };

export const statusOrders: StatusOrder[] = [
  { status: "paid", amount: 1840 },
  { status: "overdue", amount: 920 },
  { status: "pending", amount: 2310 },
  { status: "overdue", amount: 455 },
  { status: "paid", amount: 780 },
];

export type StyledOrder = { id: string; status: "open" | "overdue" | "paid"; amount: number };

export const styledOrders: StyledOrder[] = [
  { id: "ORD-301", status: "paid", amount: 1840 },
  { id: "ORD-302", status: "overdue", amount: 920 },
  { id: "ORD-303", status: "open", amount: 2310 },
  { id: "ORD-304", status: "overdue", amount: 455 },
  { id: "ORD-305", status: "open", amount: 780 },
];

export type StripedOrder = { id: string; amount: number };

export const stripedOrders: StripedOrder[] = [
  { id: "ORD-401", amount: 1840 },
  { id: "ORD-402", amount: 920 },
  { id: "ORD-403", amount: 2310 },
  { id: "ORD-404", amount: 455 },
  { id: "ORD-405", amount: 780 },
  { id: "ORD-406", amount: 1290 },
];

export type DealStatus = "open" | "won" | "at-risk";
export type Deal = { amount: number; quota: number; status: DealStatus };

export const dealRows: Deal[] = [
  { amount: 18000, quota: 50000, status: "at-risk" },
  { amount: 54000, quota: 50000, status: "won" },
  { amount: 41000, quota: 50000, status: "open" },
  { amount: 52000, quota: 50000, status: "open" },
  { amount: 22000, quota: 60000, status: "open" },
];

export type RegionSales = { region: string; revenue: number; margin: number; growth: number };

export const regionSales: RegionSales[] = [
  { region: "North", revenue: 184000, margin: 0.42, growth: 0.12 },
  { region: "South", revenue: 96000, margin: 0.18, growth: -0.06 },
  { region: "East", revenue: 142000, margin: 0.31, growth: 0.03 },
  { region: "West", revenue: 61000, margin: 0.09, growth: -0.14 },
  { region: "Central", revenue: 120000, margin: 0.27, growth: 0.21 },
];

export type Account = { name: string; balance: number; usage: number };

export const accounts: Account[] = [
  { name: "Northwind", balance: 12400, usage: 82 },
  { name: "Contoso", balance: -3100, usage: 35 },
  { name: "Fabrikam", balance: 7800, usage: 100 },
  { name: "Tailspin", balance: -6200, usage: 12 },
  { name: "Litware", balance: 2900, usage: 64 },
];

export type Store = { store: string; returns: number; nps: number; stock: number };

export const stores: Store[] = [
  { store: "Lyon", returns: 12, nps: 41, stock: 820 },
  { store: "Lille", returns: 31, nps: -12, stock: 240 },
  { store: "Nantes", returns: 18, nps: 8, stock: 610 },
  { store: "Bordeaux", returns: 44, nps: -27, stock: 90 },
  { store: "Paris", returns: 9, nps: 56, stock: 1180 },
];

export type RegionGrowth = { region: string; growth: number; score: number };

export const regionGrowth: RegionGrowth[] = [
  { region: "North", growth: 0.14, score: 92 },
  { region: "South", growth: -0.05, score: 38 },
  { region: "East", growth: 0.04, score: 61 },
  { region: "West", growth: 0.11, score: 77 },
  { region: "Central", growth: -0.12, score: 15 },
];

/* ---------- Formulas ---------- */

export type RateRow = { currency: string; toEur: number };

export const rates: RateRow[] = [
  { currency: "USD", toEur: 0.92 },
  { currency: "GBP", toEur: 1.17 },
  { currency: "CHF", toEur: 1.04 },
];

export const foreignInvoices = [
  { number: "INV-1", currency: "USD", amount: 1200 },
  { number: "INV-2", currency: "GBP", amount: 800 },
  { number: "INV-3", currency: "CHF", amount: 2500 },
  { number: "INV-4", currency: "USD", amount: 430 },
];

/* ---------- Reports ---------- */

export const blockInvoices = [
  { id: "F-1041", customer: "Northwind", total: 1840.5 },
  { id: "F-1042", customer: "Contoso", total: 560 },
  { id: "F-1043", customer: "Fabrikam", total: 12210.75 },
  { id: "F-1044", customer: "Northwind", total: 3120 },
  { id: "F-1045", customer: "Tailspin", total: 980.2 },
];

export const blockOrders = [
  {
    id: "ORD-501",
    customer: "Northwind",
    total: 1840.5,
    late: false,
    shippedAt: day("2026-03-03"),
  },
  { id: "ORD-502", customer: "Contoso", total: 560, late: true, shippedAt: day("2026-03-06") },
  { id: "ORD-503", customer: "Northwind", total: 3120, late: false, shippedAt: day("2026-03-10") },
  { id: "ORD-504", customer: "Tailspin", total: 980.2, late: true, shippedAt: day("2026-03-12") },
];

export type GroupedInvoice = { id: string; customer: string; region: string; amount: number };

/** Two regions and three customers, as the grouped rows page describes. */
export const groupedInvoices: GroupedInvoice[] = [
  { id: "INV-1", customer: "Acme", region: "North", amount: 100 },
  { id: "INV-2", customer: "Acme", region: "North", amount: 50 },
  { id: "INV-3", customer: "Beta", region: "North", amount: 30 },
  { id: "INV-4", customer: "Cobalt", region: "South", amount: 70 },
];

export type Sale = { region: string; units: number; revenue: number };

export const sales: Sale[] = [
  { region: "North", units: 120, revenue: 48000 },
  { region: "South", units: 80, revenue: 29500 },
  { region: "East", units: 150, revenue: 61200 },
];

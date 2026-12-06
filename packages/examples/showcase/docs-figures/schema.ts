/**
 * The schemas of the docs examples, as each page shows them. Every sheet of this workbook is the
 * output of one example, drawn on its page by `::workbook-preview`. Keep a schema in step with the
 * code block on its page: the preview claims to be that code's output.
 */
import {
  createExcelSchema,
  defineColumns,
  defineSpreadsheetTheme,
  richText,
  type CellStyle,
} from "typed-xlsx";
import type {
  Account,
  Deal,
  GroupedInvoice,
  InvoiceNote,
  IntroInvoice,
  InvoiceStatus,
  LedgerRow,
  QuickStartInvoice,
  RateRow,
  RegionDeal,
  RegionGrowth,
  RegionSales,
  Sale,
  SalesRow,
  StatusOrder,
  Store,
  StripedOrder,
  StyledOrder,
  UnitRow,
} from "./data";

/* ---------- Getting started › Quick start ---------- */

const money = { numFmt: "$#,##0.00" };

export const quickStartSchema = createExcelSchema<QuickStartInvoice>()
  .column("invoiceId", { header: "Invoice #", accessor: "invoiceId" })
  .column("customer", { header: "Customer", accessor: "customer" })
  .column("qty", { header: "Qty", accessor: "qty" })
  .column("unitPrice", { header: "Unit price", accessor: "unitPrice", style: money })
  .column("subtotal", {
    header: "Subtotal",
    formula: ({ refs, fx }) => fx.round(refs.column("qty").mul(refs.column("unitPrice")), 2),
    style: money,
    summary: (s) => [s.formula("sum")],
  })
  .column("taxRate", { header: "Tax", accessor: "taxRate", style: { numFmt: "0%" } })
  .column("total", {
    header: "Total",
    formula: ({ refs, fx }) =>
      fx.round(refs.column("subtotal").mul(fx.literal(1).add(refs.column("taxRate"))), 2),
    style: money,
    summary: (s) => [s.formula("sum")],
  })
  .column("status", {
    header: "Status",
    type: "badge",
    accessor: "status",
    variants: {
      paid: { style: { fill: { color: "DCFCE7" }, font: { color: "166534" } } },
      pending: { style: { fill: { color: "FEF3C7" }, font: { color: "92400E" } } },
      overdue: { style: { fill: { color: "FEE2E2" }, font: { color: "991B1B" } } },
    },
  })
  .build();

/* ---------- Getting started › Introduction ---------- */

export const introInvoicesSchema = createExcelSchema<IntroInvoice>()
  .column("id", { header: "Invoice #", accessor: "id" })
  .column("customer", { header: "Customer", accessor: "customer" })
  .column("qty", { header: "Qty", accessor: "qty" })
  .column("unitPrice", {
    header: "Unit price",
    accessor: "unitPrice",
    style: { numFmt: "$#,##0.00" },
  })
  .column("total", {
    header: "Total",
    formula: ({ refs, fx }) => fx.round(refs.column("qty").mul(refs.column("unitPrice")), 2),
    style: { numFmt: "$#,##0.00" },
    summary: (s) => [s.formula("sum")],
  })
  .column("status", {
    header: "Status",
    type: "badge",
    accessor: "status",
    variants: {
      paid: { fill: { color: "DCFCE7" }, font: { color: "166534" } },
      pending: { fill: { color: "FEF3C7" }, font: { color: "92400E" } },
      overdue: { fill: { color: "FEE2E2" }, font: { color: "991B1B" } },
    },
  })
  .build();

/* ---------- Core concepts › Dates and time zones ---------- */

/** One instant written twice: in UTC (the default) and as the clock in Paris. */
export const timeZonesSchema = createExcelSchema<{ event: string; at: Date }>()
  .column("event", { header: "Event", accessor: "event" })
  .column("utc", { header: "Default (UTC)", accessor: "at", format: "yyyy-mm-dd hh:mm" })
  .column("paris", {
    header: "timeZone: Europe/Paris",
    accessor: "at",
    format: "yyyy-mm-dd hh:mm",
    timeZone: "Europe/Paris",
  })
  .build();

/* ---------- Core concepts › Schema context ---------- */

type SchemaContext = { featuredRegion: RegionDeal["region"]; currencySymbol: string };

export const schemaContextSchema = createExcelSchema<RegionDeal, SchemaContext>()
  .column("regionOnly", {
    accessor: "region",
    condition: ({ ctx }) => ctx.featuredRegion === "EMEA",
  })
  .column("amount", {
    header: ({ ctx }) => `${ctx.currencySymbol} amount`,
    accessor: "amount",
    format: ({ ctx }) => `${ctx.currencySymbol}#,##0.00`,
    style: ({ row, ctx }) => ({ font: { bold: row.region === ctx.featuredRegion } }),
  })
  .build();

/* ---------- Core concepts › References and placement ---------- */

export const placedOrdersSchema = createExcelSchema<UnitRow>()
  .column("id", { header: "Order", accessor: "id" })
  .column("qty", { header: "Qty", accessor: "qty" })
  .column("unitPrice", { header: "Unit price", accessor: "unitPrice" })
  .column("total", {
    header: "Total",
    place: { before: "qty" },
    formula: ({ refs }) => refs.column("qty").mul(refs.column("unitPrice")),
  })
  .build();

/* ---------- Columns › Column groups ---------- */

export const quarterGroupSchema = createExcelSchema<SalesRow>()
  .group("quarters", { header: "Quarterly Revenue" }, (group) => {
    group.column("q1", { header: "Q1", accessor: "q1" });
    group.column("q2", { header: "Q2", accessor: "q2" });
    group.column("q3", { header: "Q3", accessor: "q3" });
    group.column("q4", { header: "Q4", accessor: "q4" });
  })
  .build();

export const derivedGroupSchema = createExcelSchema<{ baseRate: number; units: number }>()
  .column("baseRate", { accessor: "baseRate" })
  .column("units", { accessor: "units" })
  .group("derived", (group) => {
    const withGrossRevenue = group.column("grossRevenue", {
      header: "Gross",
      formula: ({ refs, fx }) => fx.round(refs.column("units").mul(refs.column("baseRate")), 2),
      style: { numFmt: "$#,##0.00" },
    });

    withGrossRevenue.column("commission", {
      header: "Commission",
      formula: ({ refs, fx }) => fx.round(refs.column("grossRevenue").mul(0.1), 2),
      style: { numFmt: "$#,##0.00" },
    });
  })
  .column("groupTotal", {
    header: "Group Total",
    formula: ({ refs, fx }) => fx.sum(refs.group("derived")),
    style: { numFmt: "$#,##0.00", font: { bold: true } },
  })
  .build();

/* ---------- Columns › Column sets ---------- */

const audit = defineColumns<{ createdAt: Date; updatedBy: string }>()
  .column("createdAt", { header: "Created", accessor: "createdAt", format: "yyyy-mm-dd" })
  .column("updatedBy", { header: "Updated by", accessor: "updatedBy" });

type AuditedOrder = { id: string; total: number; createdAt: Date; updatedBy: string };
type AuditedInvoice = { number: string; createdAt: Date; updatedBy: string; paid: boolean };

export const auditedOrdersSchema = createExcelSchema<AuditedOrder>()
  .column("id", { header: "Order", accessor: "id" })
  .column("total", { header: "Total", accessor: "total" })
  .columns(audit)
  .build();

export const auditedInvoicesSchema = createExcelSchema<AuditedInvoice>()
  .column("number", { header: "Invoice", accessor: "number" })
  .columns(audit)
  .column("paid", { type: "checkbox", header: "Paid", accessor: "paid" })
  .build();

/* ---------- Cell types › Notes ---------- */

export const notesSchema = createExcelSchema<InvoiceNote>()
  .column("id", { header: "Invoice", accessor: "id" })
  .column("amount", {
    header: "Amount",
    accessor: "amount",
    headerNote: "In EUR, excluding VAT",
    note: ({ row }) =>
      row.previousAmount === undefined
        ? undefined
        : { text: `Changed by hand, was ${row.previousAmount}`, author: "Finance" },
  })
  .build();

/* ---------- Cell types › Rich text ---------- */

export const richTextSchema = createExcelSchema<InvoiceStatus>()
  .column("id", { header: "Invoice", accessor: "id" })
  .column("status", {
    header: "Status",
    accessor: "dueInDays",
    transform: ({ value }) =>
      value < 0
        ? richText([
            { text: "Overdue", font: { bold: true, color: "B91C1C" } },
            ` since ${-value} days`,
          ])
        : "On time",
  })
  .build();

/* ---------- Styling › Themes ---------- */

export const ownerAmountSchema = createExcelSchema<{ owner: string; amount: number }>()
  .column("owner", { header: "Owner", accessor: "owner", summary: (s) => [s.label("Total")] })
  .column("amount", {
    header: "Amount",
    accessor: "amount",
    format: "#,##0",
    summary: (s) => [s.formula("sum")],
  })
  .build();

export const boardTheme = defineSpreadsheetTheme({
  tokens: { colors: { headerFill: "0B1220", headerText: "F8FAFC" } },
  slots: {
    title: ({ tokens }) => ({
      fill: { color: tokens.colors.headerFill },
      font: { color: tokens.colors.headerText, bold: true, size: 14 },
    }),
    summary: { font: { bold: true } },
  },
});

export const watchlistTheme = boardTheme.extend({
  slots: {
    title: { fill: { color: "450A0A" } },
    groupHeader: { fill: { color: "FECACA" }, font: { color: "9F1239" } },
  },
});

export const boardSchema = createExcelSchema<{ owner: string; amount: number }>()
  .theme(boardTheme)
  .column("owner", { accessor: "owner", summary: (s) => [s.label("Total")] })
  .column("amount", { accessor: "amount", summary: (s) => [s.formula("sum")] })
  .build();

/* ---------- Styling › Cell styles ---------- */

const moneyStyle: CellStyle = { numFmt: "$#,##0.00", alignment: { horizontal: "right" } };
const dateStyle: CellStyle = { numFmt: "dd/mm/yyyy", alignment: { horizontal: "center" } };
const darkHeader: CellStyle = {
  fill: { color: "1E3A5F" },
  font: { bold: true, color: "FFFFFF" },
  alignment: { horizontal: "center" },
};

export const cellStylesSchema = createExcelSchema<LedgerRow>()
  .column("name", { accessor: "name", headerStyle: darkHeader, width: 25 })
  .column("amount", { accessor: "amount", headerStyle: darkHeader, style: moneyStyle })
  .column("createdAt", { accessor: "createdAt", headerStyle: darkHeader, style: dateStyle })
  .column("notes", {
    accessor: "notes",
    headerStyle: darkHeader,
    width: 60,
    style: { alignment: { wrapText: true } },
  })
  .build();

/* ---------- Styling › Dynamic styles ---------- */

const statusColors: Record<StatusOrder["status"], string> = {
  paid: "166534",
  pending: "A16207",
  overdue: "B42318",
};

export const dynamicStylesSchema = createExcelSchema<StatusOrder>()
  .column("status", {
    accessor: "status",
    style: ({ row }) => ({
      font: { bold: row.status === "overdue", color: statusColors[row.status] },
      fill: { color: row.status === "overdue" ? "FEF2F2" : "FFFFFF" },
    }),
  })
  .column("amount", {
    accessor: "amount",
    style: ({ row }) => ({ numFmt: "$#,##0.00", font: { bold: row.status === "overdue" } }),
  })
  .build();

/* ---------- Styling › Row styles ---------- */

export const rowStylesSchema = createExcelSchema<StyledOrder>()
  .column("id", { accessor: "id" })
  .column("status", { accessor: "status" })
  .column("amount", { accessor: "amount", format: "#,##0.00" })
  .rows({
    style: ({ row }) => (row.status === "overdue" ? { fill: { color: "FEF2F2" } } : undefined),
    conditionalStyle: (c) =>
      c.when(({ refs }) => refs.column("status").eq("overdue"), { font: { bold: true } }),
  })
  .build();

export const stripedRowsSchema = createExcelSchema<StripedOrder>()
  .column("id", { accessor: "id" })
  .column("amount", { accessor: "amount", format: "#,##0.00" })
  .rows({
    style: ({ rowIndex }) => (rowIndex % 2 === 1 ? { fill: { color: "F8FAFC" } } : undefined),
  })
  .build();

/* ---------- Styling › Conditional styles ---------- */

export const conditionalStylesSchema = createExcelSchema<Deal>()
  .column("amount", {
    accessor: "amount",
    style: { numFmt: "$#,##0.00", alignment: { horizontal: "right" } },
  })
  .column("quota", {
    accessor: "quota",
    style: { numFmt: "$#,##0.00", alignment: { horizontal: "right" } },
  })
  .column("status", { accessor: "status" })
  .column("attainment", {
    formula: ({ refs, fx }) => fx.safeDiv(refs.column("amount"), refs.column("quota")),
    style: { numFmt: "0.0%", alignment: { horizontal: "right" } },
    conditionalStyle: (conditional) =>
      conditional
        .when(({ refs }) => refs.column("attainment").lt(0.5), {
          fill: { color: "FEE2E2" },
          font: { color: "991B1B", bold: true },
        })
        .when(
          ({ refs, fx }) =>
            fx.and(refs.column("attainment").gte(1), refs.column("status").eq("won")),
          { fill: { color: "DCFCE7" }, font: { color: "166534", bold: true } },
        ),
  })
  .build();

/* ---------- Styling › Data bars and color scales ---------- */

export const salesVisualsSchema = createExcelSchema<RegionSales>()
  .column("region", { header: "Region", accessor: "region" })
  .column("revenue", { header: "Revenue", accessor: "revenue", format: "#,##0", dataBar: {} })
  .column("margin", {
    header: "Margin",
    accessor: "margin",
    format: "0%",
    colorScale: { colors: "white-green", min: 0, max: 0.5 },
  })
  .column("growth", {
    header: "Growth",
    accessor: "growth",
    format: "0%",
    colorScale: { colors: "red-yellow-green", mid: 0 },
  })
  .build();

export const accountsSchema = createExcelSchema<Account>()
  .column("name", { header: "Account", accessor: "name" })
  .column("balance", {
    header: "Balance",
    accessor: "balance",
    dataBar: { color: "16A34A", negativeColor: "DC2626" },
  })
  .column("usage", {
    header: "Usage",
    accessor: "usage",
    // A percentage: the bar is full at 100, whatever the highest value is.
    dataBar: { min: 0, max: 100, barOnly: true },
  })
  .build();

export const storesSchema = createExcelSchema<Store>()
  .column("store", { header: "Store", accessor: "store" })
  // Fewer returns is better, so low values get green.
  .column("returns", {
    header: "Returns",
    accessor: "returns",
    colorScale: { colors: "green-yellow-red" },
  })
  // Net promoter score: red below 0, green above, yellow at 0.
  .column("nps", { header: "NPS", accessor: "nps", colorScale: { mid: 0 } })
  .column("stock", {
    header: "Stock",
    accessor: "stock",
    colorScale: { colors: ["FFFFFF", "2563EB"], min: 0 },
  })
  .build();

export const iconSetsSchema = createExcelSchema<RegionGrowth>()
  .column("region", { accessor: "region" })
  // Red arrow below 0, yellow from 0, green from 10%.
  .column("growth", {
    accessor: "growth",
    format: "0.0%",
    iconSet: { icons: "3-arrows", steps: [0, 0.1] },
  })
  // Excel's even split in fifths, icon only.
  .column("score", { accessor: "score", iconSet: { icons: "5-ratings", iconOnly: true } })
  .build();

/* ---------- Formulas › Cross-table formulas ---------- */

export const ratesSchema = createExcelSchema<RateRow>()
  .column("currency", { accessor: "currency" })
  .column("toEur", { accessor: "toEur", format: "#,##0.00" })
  .build();

export const convertedInvoicesSchema = createExcelSchema<{
  number: string;
  currency: string;
  amount: number;
}>()
  .uses({ rates: ratesSchema })
  .column("number", { accessor: "number" })
  .column("currency", { accessor: "currency" })
  .column("amount", { accessor: "amount", format: "#,##0.00" })
  .column("amountEur", {
    format: "#,##0.00",
    formula: ({ refs, tables }) =>
      refs
        .column("amount")
        .mul(
          tables.rates.lookup({ where: "currency", is: refs.column("currency"), take: "toEur" }),
        ),
  })
  .build();

/* ---------- Reports › Sheet blocks ---------- */

export const blockInvoicesSchema = createExcelSchema<{
  id: string;
  customer: string;
  total: number;
}>()
  .column("id", { header: "Invoice", accessor: "id" })
  .column("customer", { header: "Customer", accessor: "customer" })
  .column("total", { header: "Total", accessor: "total", format: "#,##0.00" })
  .build();

export const blockOrdersSchema = createExcelSchema<{
  id: string;
  customer: string;
  total: number;
  late: boolean;
  shippedAt: Date;
}>()
  .column("id", { accessor: "id" })
  .column("customer", { accessor: "customer" })
  .column("total", { accessor: "total", format: "#,##0.00" })
  .column("shippedAt", { accessor: "shippedAt", format: "yyyy-mm-dd" })
  .build();

/* ---------- Reports › Grouped rows ---------- */

export const groupedInvoicesSchema = createExcelSchema<GroupedInvoice>()
  .column("id", { header: "Invoice", accessor: "id", summary: (s) => [s.label("Total")] })
  .column("customer", { header: "Customer", accessor: "customer" })
  .column("region", { header: "Region", accessor: "region" })
  .column("amount", {
    header: "Amount",
    accessor: "amount",
    format: "#,##0.00",
    summary: (s) => [s.formula("sum")],
  })
  .build();

/* ---------- Reports › Summary rows ---------- */

export const summaryRowsSchema = createExcelSchema<Sale>()
  .column("region", {
    header: "Region",
    accessor: "region",
    summary: (s) => [s.label("Total"), s.label("Best revenue")],
  })
  .column("units", {
    header: "Units",
    accessor: "units",
    summary: (s) => [s.formula("sum"), s.empty()],
  })
  .column("revenue", {
    header: "Revenue",
    accessor: "revenue",
    style: { numFmt: '"$"#,##0' },
    summary: (s) => [
      s.formula("sum"),
      s.cell({
        init: () => 0,
        step: (max, row) => Math.max(max, row.revenue),
        finalize: (max) => max,
      }),
    ],
  })
  .build();

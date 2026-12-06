import { createWorkbook, richText, spreadsheetThemes } from "typed-xlsx";
import { companyLogo } from "../../src/_shared/logo";
import {
  accounts,
  auditedInvoices,
  auditedOrders,
  blockInvoices,
  blockOrders,
  dealRows,
  foreignInvoices,
  groupedInvoices,
  introRows,
  ledgerRows,
  noteRows,
  ownerRows,
  placedOrders,
  quarterRows,
  quickStartRows,
  rateRows,
  rates,
  regionDeals,
  regionGrowth,
  regionSales,
  richTextRows,
  sales,
  statusOrders,
  stores,
  stripedOrders,
  styledOrders,
  timeZoneRows,
} from "./data";
import {
  accountsSchema,
  auditedInvoicesSchema,
  auditedOrdersSchema,
  blockInvoicesSchema,
  blockOrdersSchema,
  boardSchema,
  cellStylesSchema,
  conditionalStylesSchema,
  convertedInvoicesSchema,
  derivedGroupSchema,
  dynamicStylesSchema,
  groupedInvoicesSchema,
  iconSetsSchema,
  introInvoicesSchema,
  notesSchema,
  ownerAmountSchema,
  placedOrdersSchema,
  quarterGroupSchema,
  quickStartSchema,
  ratesSchema,
  richTextSchema,
  rowStylesSchema,
  salesVisualsSchema,
  schemaContextSchema,
  storesSchema,
  stripedRowsSchema,
  summaryRowsSchema,
  timeZonesSchema,
  watchlistTheme,
} from "./schema";

/**
 * One sheet per docs example, named after its page. The docs draw each sheet under the code that
 * wrote it, so a change here must match the code block on that page.
 */
export function buildDocsFigures() {
  const workbook = createWorkbook();

  // Getting started › Quick start
  workbook.sheet("Quick start", { freezePane: { rows: 2 } }).table("invoices", {
    title: "Invoices, Q1 2025",
    rows: quickStartRows,
    schema: quickStartSchema,
  });

  // Getting started › Introduction
  workbook
    .sheet("Introduction", { freezePane: { rows: 1 } })
    .table("invoices", { rows: introRows, schema: introInvoicesSchema });

  // Core concepts › Dates and time zones
  workbook.sheet("Time zones").table("events", { rows: timeZoneRows, schema: timeZonesSchema });

  // Core concepts › Schema context
  workbook.sheet("Schema context").table("deals", {
    rows: regionDeals,
    schema: schemaContextSchema,
    context: { featuredRegion: "EMEA", currencySymbol: "€" },
  });

  // Core concepts › References and placement
  workbook
    .sheet("Placement")
    .table("orders", { schema: placedOrdersSchema, rows: placedOrders })
    .block("head", ({ refs }) => ({
      place: { above: "orders" },
      title: "Orders",
      kpis: [{ label: "Total", value: refs.table("orders").column("total").sum() }],
    }));

  // Columns › Column groups
  workbook.sheet("Column groups").table("sales", { schema: quarterGroupSchema, rows: quarterRows });
  workbook.sheet("Group formulas").table("rates", { schema: derivedGroupSchema, rows: rateRows });

  // Columns › Column sets: one set, two schemas
  workbook
    .sheet("Column sets", { tablesPerRow: 2, tableColumnGap: 1 })
    .table("orders", { title: "Orders", schema: auditedOrdersSchema, rows: auditedOrders })
    .table("invoices", { title: "Invoices", schema: auditedInvoicesSchema, rows: auditedInvoices });

  // Cell types › Notes and Rich text
  workbook.sheet("Notes").table("invoices", { schema: notesSchema, rows: noteRows });
  workbook.sheet("Rich text").table("invoices", {
    title: richText([{ text: "Q1", font: { bold: true } }, " invoices"]),
    schema: richTextSchema,
    rows: richTextRows,
  });

  // Styling › Themes: the five presets, then a theme derived with .extend()
  const themes = workbook.sheet("Themes", { tablesPerRow: 3, tableColumnGap: 1, tableRowGap: 1 });
  for (const name of ["classic", "slate", "forest", "rose", "ocean"] as const) {
    themes.table(name, {
      title: name,
      schema: ownerAmountSchema,
      rows: ownerRows,
      theme: spreadsheetThemes[name],
    });
  }
  workbook.sheet("Theme slots").table("deals", {
    title: "Executive Watchlist",
    rows: ownerRows,
    schema: boardSchema,
    theme: watchlistTheme,
  });

  // Styling › Cell, dynamic, row and conditional styles
  workbook.sheet("Cell styles").table("ledger", { schema: cellStylesSchema, rows: ledgerRows });
  workbook
    .sheet("Dynamic styles")
    .table("orders", { schema: dynamicStylesSchema, rows: statusOrders });
  workbook.sheet("Row styles").table("orders", { schema: rowStylesSchema, rows: styledOrders });
  workbook.sheet("Row stripes").table("orders", { schema: stripedRowsSchema, rows: stripedOrders });
  workbook
    .sheet("Conditional styles")
    .table("deals", { schema: conditionalStylesSchema, rows: dealRows });

  // Styling › Data bars, color scales and icon sets
  workbook.sheet("Data bars").table("sales", { schema: salesVisualsSchema, rows: regionSales });
  workbook.sheet("Data bar options").table("accounts", { schema: accountsSchema, rows: accounts });
  workbook.sheet("Color scales").table("stores", { schema: storesSchema, rows: stores });
  workbook.sheet("Icon sets").table("regions", { schema: iconSetsSchema, rows: regionGrowth });

  // Formulas › Cross-table formulas: both tables on one sheet, so the lookup shows next to its source
  workbook
    .sheet("Cross-table", { tablesPerRow: 2, tableColumnGap: 1 })
    .table("rates", { schema: ratesSchema, rows: rates })
    .table("invoices", {
      schema: convertedInvoicesSchema,
      rows: foreignInvoices,
      tables: ({ refs }) => ({ rates: refs.table("rates") }),
    });

  // Reports › Sheet blocks
  workbook
    .sheet("Sheet blocks", { freezePane: { rows: "header" } })
    .table("invoices", { schema: blockInvoicesSchema, rows: blockInvoices })
    .block("head", ({ refs }) => ({
      place: { above: "invoices" },
      logo: { data: companyLogo("#17603D"), height: 40 },
      title: "Q1 invoices",
      subtitle: "Acme SAS",
      fields: [
        { label: "Period", value: "Jan to Mar 2026" },
        { label: "Generated", value: new Date(Date.UTC(2026, 3, 1)), format: "yyyy-mm-dd" },
      ],
      kpis: [
        {
          label: "Total billed",
          value: refs.table("invoices").column("total").sum(),
          format: "#,##0.00",
        },
        { label: "Invoices", value: refs.table("invoices").column("id").countA() },
        { label: "Late", value: 12 },
      ],
    }));

  workbook
    .sheet("Block KPIs")
    .table("orders", { schema: blockOrdersSchema, rows: blockOrders })
    .block("head", ({ refs }) => {
      const orders = refs.table("orders");
      return {
        place: { above: "orders" },
        fields: [
          { label: "Last shipped", value: orders.column("shippedAt").max(), format: "yyyy-mm-dd" },
          { label: "Orders", value: blockOrders.length },
        ],
        kpis: [
          { label: "Total", value: orders.column("total").sum(), format: "#,##0.00" },
          {
            label: "Late",
            value: orders.reduce({ init: () => 0, step: (n, row) => n + (row.late ? 1 : 0) }),
            format: "#,##0",
          },
          {
            label: "Customers",
            value: orders.reduce({
              init: () => new Set<string>(),
              step: (seen, row) => seen.add(row.customer),
              finalize: (seen) => seen.size,
            }),
            format: "#,##0",
          },
        ],
      };
    });

  // Reports › Grouped rows
  workbook.sheet("Grouped rows").table("invoices", {
    schema: groupedInvoicesSchema,
    rows: groupedInvoices,
    groupBy: [
      {
        column: "region",
        sort: "asc",
        subtotals: true,
        subtotalLabel: ({ key }) => `${key} total`,
      },
      {
        column: "customer",
        label: ({ key, count }) => `${key}: ${count}`,
        subtotals: true,
        subtotalLabel: ({ key }) => `${key} total`,
        collapsed: false,
      },
    ],
  });

  // Reports › Summary rows
  workbook.sheet("Summary rows").table("sales", { schema: summaryRowsSchema, rows: sales });

  return workbook.toUint8Array();
}

export const buildArtifact = buildDocsFigures;

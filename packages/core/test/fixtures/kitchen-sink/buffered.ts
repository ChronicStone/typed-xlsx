import { createExcelSchema, createWorkbook, headerFooter } from "../../../src";
import {
  createKitchenSinkOrders,
  createKitchenSinkOrderLineRows,
  createKitchenSinkProductImageRows,
  createKitchenSinkRegionSummaryRows,
  createKitchenSinkSparklineRows,
} from "./data";
import {
  kitchenSinkPivotTheme,
  kitchenSinkFormulaColumnSchema,
  kitchenSinkFormulaSummarySchema,
  kitchenSinkGroupedFormulaSchema,
  kitchenSinkGroupedRowsSchema,
  kitchenSinkGroupedFormulaContext,
  kitchenSinkHyperlinkSchema,
  kitchenSinkProductImageSchema,
  kitchenSinkOrderLineSchema,
  kitchenSinkProtectedInputSchema,
  kitchenSinkRegionSummarySchema,
  kitchenSinkSchema,
  kitchenSinkSparklineGallerySchema,
  kitchenSinkOffices,
  kitchenSinkValidationSchema,
  sparklineGalleryDefaults,
} from "./schema";

type KitchenSinkHyperlinkRow = {
  customerId: string;
  customerName: string;
  email: string;
  hasPortal: boolean;
};

type KitchenSinkProtectedInputRow = {
  approvedBudget: number;
  owner: string;
  requestedBudget: number;
};

type KitchenSinkValidationRow = {
  amount: number;
  office: string;
  owner: string;
  startDate: Date;
  status: "draft" | "active" | "archived";
};

const kitchenSinkNativeExcelTableSchema = createExcelSchema<{
  orderId: string;
  customerName: string;
  accountLabel: string;
  email: string;
  itemCount: number;
  lineTotal: number;
  createdAt: Date;
}>({ mode: "excel-table" })
  .column("orderId", {
    header: "Order",
    accessor: "orderId",
    width: 12,
    totalsRow: { label: "TOTAL" },
  })
  .column("customerName", { header: "Customer", accessor: "customerName", minWidth: 18 })
  .column("accountLabel", { header: "Account", accessor: "accountLabel", minWidth: 18 })
  .column("email", { header: "Email", accessor: "email", minWidth: 20 })
  .column("itemCount", {
    header: "Items",
    accessor: "itemCount",
    width: 8,
    style: { alignment: { horizontal: "right" } },
  })
  .column("lineTotal", {
    header: "Line Total",
    accessor: "lineTotal",
    minWidth: 12,
    style: { numFmt: '"$"#,##0.00', alignment: { horizontal: "right" } },
    totalsRow: { function: "sum" },
  })
  .column("createdAt", {
    header: "Created",
    accessor: "createdAt",
    width: 22,
    style: { numFmt: "yyyy-mm-dd hh:mm" },
    totalsRow: { function: "max" },
  })
  .build();

/** Totals per customer, read from the native Excel table with COUNTIF and SUMIF. */
const kitchenSinkCustomerTotalsSchema = createExcelSchema<{ customerName: string }>()
  .uses({
    orders: {
      schema: kitchenSinkNativeExcelTableSchema,
      select: { include: ["customerName", "lineTotal"] },
    },
  })
  .column("customerName", { header: "Customer", accessor: "customerName", minWidth: 18 })
  .column("orders", {
    header: "Orders",
    formula: ({ refs, tables }) =>
      tables.orders.column("customerName").countIf(refs.column("customerName")),
  })
  .column("revenue", {
    header: "Revenue",
    style: { numFmt: '"$"#,##0.00' },
    formula: ({ refs, tables }) =>
      tables.orders
        .column("lineTotal")
        .sumIf({ where: "customerName", is: refs.column("customerName") }),
  })
  .build();

function buildKitchenSinkBufferedWorkbook() {
  const workbook = createWorkbook({
    protection: {
      password: "kitchen-sink-workbook",
      structure: true,
    },
    textOverflow: "truncate",
  });
  const orders = createKitchenSinkOrders();
  const nativeExcelTableRows = orders.slice(0, 5).map((order) => ({
    orderId: order.orderId,
    customerName: order.customer.name,
    accountLabel: `${order.customer.tier.toUpperCase()} / ${order.region}`,
    email: order.customer.email,
    itemCount: order.items.length,
    lineTotal: order.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
    createdAt: order.createdAt,
  }));

  workbook
    .sheet("Sparkline Gallery", {
      freezePane: { rows: 3, columns: 1 },
    })
    .table("sparkline-gallery", {
      title: "Sparkline Gallery",
      schema: kitchenSinkSparklineGallerySchema,
      rows: createKitchenSinkSparklineRows(),
      defaults: sparklineGalleryDefaults,
    });

  workbook
    .sheet("Kitchen Sink Grid", {
      tablesPerRow: 2,
      tableColumnGap: 2,
      tableRowGap: 2,
      freezePane: { rows: 1, columns: 4 },
    })
    .table("all-orders", {
      title: "Orders Overview",
      schema: kitchenSinkSchema,
      rows: orders,
    })
    .table("enterprise-only", {
      title: "Enterprise Accounts",
      schema: kitchenSinkSchema,
      rows: orders.filter((order) => order.customer.tier === "enterprise"),
      select: {
        include: [
          "orderId",
          "customerName",
          "accountLabel",
          "sku",
          "description",
          "quantity",
          "lineTotal",
          "notes",
        ],
      },
    })
    .table("operations-view", {
      title: "Operations View",
      schema: kitchenSinkSchema,
      rows: orders,
      // Each order's extra line items fold under its first line.
      groupSubRows: true,
      select: {
        exclude: ["email", "tagList"],
      },
    });

  workbook
    .sheet("RTL Review", {
      rightToLeft: true,
      freezePane: { rows: 1, columns: 2 },
    })
    .table("rtl-orders", {
      title: "RTL Snapshot",
      schema: kitchenSinkSchema,
      rows: orders.slice(0, 2),
    });

  workbook
    .sheet("Filtered Review", {
      freezePane: { rows: 1 },
    })
    .table("filtered-orders", {
      title: "Filtered Snapshot",
      autoFilter: true,
      schema: kitchenSinkSchema,
      rows: orders.slice(0, 5),
      select: {
        include: [
          "orderId",
          "customerName",
          "accountLabel",
          "email",
          "notes",
          "tagList",
          "createdAt",
        ],
      },
    })
    // Report chrome: a header block above the table, with a KPI that counts its rows.
    .block("review-header", ({ refs }) => ({
      place: { above: "filtered-orders" },
      title: "Order review",
      fields: [{ label: "Filters applied", value: "First five orders" }],
      kpis: [{ label: "Orders", value: refs.table("filtered-orders").column("orderId").countA() }],
    }));

  workbook
    .sheet("Formula Summaries", {
      freezePane: { rows: 1 },
    })
    .table("formula-summary-orders", {
      title: "Formula Summary Snapshot",
      rows: orders.slice(0, 5).map((order) => ({
        amount: order.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
        createdAt: order.createdAt,
        customerName: order.customer.name,
        fulfilledRatio:
          order.items.filter((item) => item.fulfilled).length / Math.max(order.items.length, 1),
        itemCount: order.items.length,
      })),
      schema: kitchenSinkFormulaSummarySchema,
    });

  workbook
    .sheet("Formula Columns", {
      freezePane: { rows: 1 },
      showGridLines: false,
      zoom: 90,
      tabColor: { rgb: "2563EB" },
      print: {
        orientation: "landscape",
        paperSize: "A4",
        fitTo: "width",
        footer: { right: ["Page ", headerFooter.pageNumber, " of ", headerFooter.pageCount] },
        repeatHeaderRows: true,
      },
    })
    .table("formula-column-orders", {
      title: "Formula Column Snapshot",
      rows: orders.slice(0, 5).map((order) => ({
        activatedSeats: order.items.reduce(
          (sum, item) => sum + (item.fulfilled ? item.quantity : Math.max(0, item.quantity - 1)),
          0,
        ),
        customerName: order.customer.name,
        discountRate:
          order.customer.tier === "enterprise"
            ? 0.18
            : order.customer.tier === "growth"
              ? 0.1
              : 0.03,
        qty: order.items.reduce((sum, item) => sum + item.quantity, 0),
        unitPrice:
          order.items.reduce((sum, item) => sum + item.unitPrice, 0) /
          Math.max(order.items.length, 1),
        segment: order.customer.tier,
      })),
      schema: kitchenSinkFormulaColumnSchema,
    });

  workbook
    .sheet("Validation", {
      freezePane: { rows: 1 },
    })
    .table("validation-orders", {
      title: "Validation Snapshot",
      rows: orders.slice(0, 5).map(
        (order, index) =>
          ({
            amount: Math.round(
              order.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
            ),
            office: kitchenSinkOffices[index % kitchenSinkOffices.length]!,
            owner: order.customer.name,
            startDate: order.createdAt,
            status:
              order.customer.tier === "enterprise"
                ? "active"
                : order.customer.tier === "growth"
                  ? "draft"
                  : "archived",
          }) satisfies KitchenSinkValidationRow,
      ),
      schema: kitchenSinkValidationSchema,
    });

  workbook
    .sheet("Protected Input", {
      freezePane: { rows: 1 },
      protection: {
        password: "kitchen-sink-sheet",
        selectLockedCells: false,
        selectUnlockedCells: true,
      },
    })
    .table("protected-input-orders", {
      title: "Editable Budget Overrides",
      rows: orders.slice(0, 5).map(
        (order) =>
          ({
            approvedBudget: Math.round(
              order.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0) * 0.9,
            ),
            owner: order.customer.name,
            requestedBudget: Math.round(
              order.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
            ),
          }) satisfies KitchenSinkProtectedInputRow,
      ),
      schema: kitchenSinkProtectedInputSchema,
    });

  workbook
    .sheet("Hyperlinks", {
      freezePane: { rows: 1 },
    })
    .table("hyperlink-orders", {
      title: "Linked Customer Records",
      rows: orders.slice(0, 5).map(
        (order, index) =>
          ({
            customerId: order.customer.email.split("@")[0] ?? `customer-${index + 1}`,
            customerName: order.customer.name,
            email: order.customer.email,
            hasPortal: index % 2 === 0,
          }) satisfies KitchenSinkHyperlinkRow,
      ),
      schema: kitchenSinkHyperlinkSchema,
    });

  workbook
    .sheet("Images", {
      freezePane: { rows: 1 },
    })
    .table("product-images", {
      title: "Product Image Renderer",
      rows: createKitchenSinkProductImageRows(),
      schema: kitchenSinkProductImageSchema,
    });

  workbook
    .sheet("Native Excel Table", {
      freezePane: { rows: 1 },
    })
    .table("native-orders", {
      autoFilter: true,
      name: "KitchenSinkOrders",
      rows: nativeExcelTableRows,
      schema: kitchenSinkNativeExcelTableSchema,
      style: "TableStyleMedium2",
      totalsRow: true,
    })
    .table("customer-totals", {
      schema: kitchenSinkCustomerTotalsSchema,
      rows: [...new Set(nativeExcelTableRows.map((row) => row.customerName))].map(
        (customerName) => ({ customerName }),
      ),
      tables: ({ refs }) => ({ orders: refs.table("native-orders") }),
    });

  workbook
    .sheet("Grouped Formula Scope", {
      freezePane: { rows: 1 },
    })
    .table("grouped-formula-orders", {
      rows: orders.slice(0, 5).map((order) => ({
        amount: order.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
        customerName: order.customer.name,
        region: order.region,
      })),
      schema: kitchenSinkGroupedFormulaSchema,
      context: kitchenSinkGroupedFormulaContext,
      style: "TableStyleLight9",
      totalsRow: true,
    });

  workbook
    .sheet("Grouped Rows", {
      freezePane: { rows: "header" },
      print: { area: ["grouped-orders"], pageBreaks: { after: ["grouped-orders"] } },
    })
    .table("grouped-orders", {
      rows: orders.slice(0, 12).map((order) => ({
        amount: order.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
        customerName: order.customer.name,
        region: order.region,
      })),
      schema: kitchenSinkGroupedRowsSchema,
      autoFilter: true,
      groupBy: [
        { column: "region", sort: "asc", subtotals: true, pageBreak: true },
        {
          column: "customerName",
          label: ({ key, count }) => `${key} (${count})`,
          subtotals: true,
          collapsed: true,
        },
      ],
    });

  workbook
    .sheet("Charts")
    .table("region-summary", {
      title: "Revenue by Region",
      schema: kitchenSinkRegionSummarySchema,
      rows: createKitchenSinkRegionSummaryRows(orders),
    })
    .chart("region-performance", ({ refs }) => ({
      title: "Revenue and average order by region",
      marks: [
        refs.table("region-summary").bar({ x: "region", y: "revenue", color: "#2563EB" }),
        refs.table("region-summary").line({ x: "region", y: "averageOrder", axis: "y2" }),
      ],
      axes: { y: { title: "Revenue", min: 0 }, y2: { title: "Avg order" } },
    }));

  workbook
    .sheet("Pivot")
    .table("order-lines", {
      title: "Order Lines",
      schema: kitchenSinkOrderLineSchema,
      rows: createKitchenSinkOrderLineRows(orders),
    })
    .pivot("revenue-by-region", ({ refs }) =>
      refs.table("order-lines").pivot({
        rows: ["region"],
        columns: ["tier"],
        values: { lineTotal: "sum" },
        filters: ["sku"],
      }),
    )
    .chart("revenue-by-region-chart", ({ refs }) => ({
      title: "Line totals by region and tier",
      marks: [refs.pivot("revenue-by-region").bar({ stack: true })],
    }))
    .pivot("shipments-by-quarter", ({ refs }) =>
      refs.table("order-lines").pivot({
        rows: [{ field: "shippedAt", by: ["year", "quarter"] }],
        values: { lineTotal: ["sum", { aggregate: "sum", show: "percentOfTotal" }] },
        theme: kitchenSinkPivotTheme,
        banded: true,
      }),
    );

  return workbook;
}

export function buildKitchenSinkBufferedExample() {
  return buildKitchenSinkBufferedWorkbook().toUint8ArraySync();
}

/** The same workbook as a `Blob`, compressed in browsers and Workers too. */
export function buildKitchenSinkBufferedBlob() {
  return buildKitchenSinkBufferedWorkbook().toBlob();
}

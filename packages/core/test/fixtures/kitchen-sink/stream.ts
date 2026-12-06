import { createExcelSchema, createWorkbookStream, headerFooter } from "../../../src";
import {
  createKitchenSinkOrders,
  createKitchenSinkProductImageRows,
  createKitchenSinkSparklineRows,
  createKitchenSinkRegionSummaryRows,
  createKitchenSinkOrderLineRows,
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
  kitchenSinkProtectedInputSchema,
  kitchenSinkSchema,
  kitchenSinkSparklineGallerySchema,
  kitchenSinkOffices,
  kitchenSinkValidationSchema,
  sparklineGalleryDefaults,
  kitchenSinkRegionSummarySchema,
  kitchenSinkOrderLineSchema,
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

function repeatOrders(multiplier: number) {
  const orders = createKitchenSinkOrders();

  return Array.from({ length: multiplier }, (_, batchIndex) =>
    orders.map((order, rowIndex) => ({
      ...order,
      createdAt: new Date(order.createdAt.getTime() + batchIndex * 86_400_000),
      orderId: `${order.orderId}-${String(batchIndex * orders.length + rowIndex + 1).padStart(3, "0")}`,
    })),
  );
}

function toNativeExcelTableRows(orders: Array<ReturnType<typeof createKitchenSinkOrders>[number]>) {
  return orders.map((order) => ({
    orderId: order.orderId,
    customerName: order.customer.name,
    accountLabel: `${order.customer.tier.toUpperCase()} / ${order.region}`,
    email: order.customer.email,
    itemCount: order.items.length,
    lineTotal: order.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
    createdAt: order.createdAt,
  }));
}

export async function buildKitchenSinkStreamExample() {
  const workbook = createWorkbookStream({
    protection: {
      password: "kitchen-sink-workbook",
      structure: true,
    },
    textOverflow: "truncate",
    tempStorage: "memory",
  });
  const allOrderBatches = repeatOrders(8);
  const allOrders = allOrderBatches.flat();
  const enterpriseOrders = allOrders.filter((order) => order.customer.tier === "enterprise");

  const sparklineGalleryTable = await workbook
    .sheet("Sparkline Gallery", {
      freezePane: { rows: 3, columns: 1 },
    })
    .table("sparkline-gallery", {
      title: "Sparkline Gallery",
      schema: kitchenSinkSparklineGallerySchema,
      defaults: sparklineGalleryDefaults,
    });
  await sparklineGalleryTable.commit({ rows: createKitchenSinkSparklineRows() });

  const gridSheet = workbook.sheet("Kitchen Sink Grid", {
    tablesPerRow: 2,
    tableColumnGap: 2,
    tableRowGap: 2,
    freezePane: { rows: 1, columns: 4 },
  });

  const allOrdersTable = await gridSheet.table("all-orders", {
    schema: kitchenSinkSchema,
  });
  const enterpriseTable = await gridSheet.table("enterprise-only", {
    schema: kitchenSinkSchema,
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
  });
  const operationsTable = await gridSheet.table("operations-view", {
    schema: kitchenSinkSchema,
    // Each order's extra line items fold under its first line.
    groupSubRows: true,
    select: {
      exclude: ["email", "tagList"],
    },
  });

  for (const rows of allOrderBatches) {
    await allOrdersTable.commit({ rows });
    await operationsTable.commit({ rows });
  }

  // A source of single rows, committed in pages of three.
  await enterpriseTable.commitPages(enterpriseOrders, { batchSize: 3 });

  const rtlTable = await workbook
    .sheet("RTL Review", {
      rightToLeft: true,
      freezePane: { rows: 1, columns: 2 },
    })
    .table("rtl-orders", {
      schema: kitchenSinkSchema,
    });
  await rtlTable.commit({ rows: allOrders.slice(0, 6) });

  const filteredSheet = workbook.sheet("Filtered Review", {
    freezePane: { rows: 1 },
  });
  const filteredTable = await filteredSheet.table("filtered-orders", {
    autoFilter: true,
    schema: kitchenSinkSchema,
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
  });
  // Declared before the commit, so its KPI counts the rows as they arrive.
  filteredSheet.block("review-header", {
    place: { above: "filtered-orders" },
    title: "Order review",
    fields: [{ label: "Filters applied", value: "First twelve orders" }],
    kpis: [{ label: "Orders", value: filteredTable.column("orderId").countA() }],
  });
  await filteredTable.commit({ rows: allOrders.slice(0, 12) });

  const formulaSummaryTable = await workbook
    .sheet("Formula Summaries", {
      freezePane: { rows: 1 },
    })
    .table("formula-summary-orders", {
      schema: kitchenSinkFormulaSummarySchema,
    });
  for (const rows of allOrderBatches) {
    await formulaSummaryTable.commit({
      rows: rows.map((order) => ({
        amount: order.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
        createdAt: order.createdAt,
        customerName: order.customer.name,
        fulfilledRatio:
          order.items.filter((item) => item.fulfilled).length / Math.max(order.items.length, 1),
        itemCount: order.items.length,
      })),
    });
  }

  const formulaColumnTable = await workbook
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
      schema: kitchenSinkFormulaColumnSchema,
    });
  for (const rows of allOrderBatches) {
    await formulaColumnTable.commit({
      rows: rows.map((order) => ({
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
    });
  }

  const validationTable = await workbook
    .sheet("Validation", {
      freezePane: { rows: 1 },
    })
    .table("validation-orders", {
      schema: kitchenSinkValidationSchema,
    });
  for (const rows of allOrderBatches) {
    await validationTable.commit({
      rows: rows.map(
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
    });
  }

  const protectedInputTable = await workbook
    .sheet("Protected Input", {
      freezePane: { rows: 1 },
      protection: {
        password: "kitchen-sink-sheet",
        selectLockedCells: false,
        selectUnlockedCells: true,
      },
    })
    .table("protected-input-orders", {
      schema: kitchenSinkProtectedInputSchema,
    });
  for (const rows of allOrderBatches) {
    await protectedInputTable.commit({
      rows: rows.map(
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
    });
  }

  const hyperlinkSheet = workbook.sheet("Hyperlinks", {
    freezePane: { rows: 1 },
  });
  const hyperlinkTable = await hyperlinkSheet.table("hyperlink-orders", {
    schema: kitchenSinkHyperlinkSchema,
  });
  for (const rows of allOrderBatches) {
    await hyperlinkTable.commit({
      rows: rows.map(
        (order, index) =>
          ({
            customerId: order.customer.email.split("@")[0] ?? `customer-${index + 1}`,
            customerName: order.customer.name,
            email: order.customer.email,
            hasPortal: index % 2 === 0,
          }) satisfies KitchenSinkHyperlinkRow,
      ),
    });
  }
  const productImageTable = await workbook
    .sheet("Images", {
      freezePane: { rows: 1 },
    })
    .table("product-images", {
      schema: kitchenSinkProductImageSchema,
    });
  await productImageTable.commit({ rows: createKitchenSinkProductImageRows() });

  const nativeSheet = workbook.sheet("Native Excel Table", {
    freezePane: { rows: 1 },
  });
  const nativeTable = await nativeSheet.table("native-orders", {
    autoFilter: true,
    name: "KitchenSinkOrders",
    schema: kitchenSinkNativeExcelTableSchema,
    style: "TableStyleMedium2",
    totalsRow: true,
  });
  // Declared before the orders are committed: a streamed table keeps only what its readers need.
  const customerTotals = await nativeSheet.table("customer-totals", {
    schema: kitchenSinkCustomerTotalsSchema,
    tables: { orders: nativeTable },
  });
  for (const rows of allOrderBatches) {
    await nativeTable.commit({ rows: toNativeExcelTableRows(rows) });
  }
  await customerTotals.commit({
    rows: [...new Set(allOrderBatches.flat().map((order) => order.customer.name))].map(
      (customerName) => ({ customerName }),
    ),
  });

  const groupedFormulaTable = await workbook
    .sheet("Grouped Formula Scope", {
      freezePane: { rows: 1 },
    })
    .table("grouped-formula-orders", {
      schema: kitchenSinkGroupedFormulaSchema,
      context: kitchenSinkGroupedFormulaContext,
      style: "TableStyleLight9",
      totalsRow: true,
    });
  for (const rows of allOrderBatches) {
    await groupedFormulaTable.commit({
      rows: rows.map((order) => ({
        amount: order.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
        customerName: order.customer.name,
        region: order.region,
      })),
    });
  }

  const groupedRowsTable = await workbook
    .sheet("Grouped Rows", {
      freezePane: { rows: "header" },
      print: { area: ["grouped-orders"] },
    })
    .table("grouped-orders", {
      schema: kitchenSinkGroupedRowsSchema,
      autoFilter: true,
      // Streamed rows must arrive sorted by every level.
      groupBy: [
        { column: "region", subtotals: true },
        { column: "customerName", label: ({ key }) => `${key}`, subtotals: true, collapsed: true },
      ],
    });
  await groupedRowsTable.commit({
    rows: allOrderBatches
      .flat()
      .map((order) => ({
        amount: order.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
        customerName: order.customer.name,
        region: order.region,
      }))
      .sort(
        (a, b) => a.region.localeCompare(b.region) || a.customerName.localeCompare(b.customerName),
      ),
  });

  const chartsSheet = workbook.sheet("Charts");
  const regionSummary = await chartsSheet.table("region-summary", {
    title: "Revenue by Region",
    schema: kitchenSinkRegionSummarySchema,
  });
  await regionSummary.commit({
    rows: createKitchenSinkRegionSummaryRows(allOrderBatches.flat()),
  });
  chartsSheet.chart("region-performance", {
    title: "Revenue and average order by region",
    marks: [
      regionSummary.bar({ x: "region", y: "revenue", color: "#2563EB" }),
      regionSummary.line({ x: "region", y: "averageOrder", axis: "y2" }),
    ],
    axes: { y: { title: "Revenue", min: 0 }, y2: { title: "Avg order" } },
  });

  const pivotSheet = workbook.sheet("Pivot");
  const orderLines = await pivotSheet.table("order-lines", {
    title: "Order Lines",
    schema: kitchenSinkOrderLineSchema,
  });
  const revenueByRegion = pivotSheet.pivot(
    "revenue-by-region",
    orderLines.pivot({
      rows: ["region"],
      columns: ["tier"],
      values: { lineTotal: "sum" },
      filters: ["sku"],
    }),
  );
  pivotSheet.chart("revenue-by-region-chart", {
    title: "Line totals by region and tier",
    marks: [revenueByRegion.bar({ stack: true })],
  });
  pivotSheet.pivot(
    "shipments-by-quarter",
    orderLines.pivot({
      rows: [{ field: "shippedAt", by: ["year", "quarter"] }],
      values: { lineTotal: ["sum", { aggregate: "sum", show: "percentOfTotal" }] },
      theme: kitchenSinkPivotTheme,
      banded: true,
    }),
  );
  for (const rows of allOrderBatches) {
    await orderLines.commit({ rows: createKitchenSinkOrderLineRows(rows) });
  }

  try {
    const readable = workbook.toNodeReadable();
    const chunks: Buffer[] = [];

    for await (const chunk of readable) {
      chunks.push(Buffer.from(chunk));
    }

    return Buffer.concat(chunks);
  } finally {
    await workbook.dispose();
  }
}

import {
  createExcelSchema,
  defineColumns,
  richText,
  spreadsheetThemes,
  type CellStyle,
  type TableStyleDefaults,
} from "../../../src";
import type { KitchenSinkOrder, KitchenSinkProductImageRow, KitchenSinkSparklineRow } from "./data";

const headerStyle: CellStyle = {
  font: { bold: true, color: { rgb: "1F2937" } },
  fill: { color: { rgb: "DCEBFF" } },
};

const currencyStyle: CellStyle = {
  numFmt: '"$"#,##0.00',
  alignment: { horizontal: "right" },
};

const sparklineGalleryCellBorder: NonNullable<CellStyle["border"]> = {
  top: { style: "thin", color: { rgb: "94A3B8" } },
  right: { style: "thin", color: { rgb: "94A3B8" } },
  bottom: { style: "thin", color: { rgb: "94A3B8" } },
  left: { style: "thin", color: { rgb: "94A3B8" } },
};

const sparklineGalleryHeaderBorder: NonNullable<CellStyle["border"]> = {
  top: { style: "medium", color: { rgb: "334155" } },
  right: { style: "thin", color: { rgb: "64748B" } },
  bottom: { style: "medium", color: { rgb: "334155" } },
  left: { style: "thin", color: { rgb: "64748B" } },
};

export const sparklineGalleryDefaults: TableStyleDefaults = {
  rowHeight: 44,
  // Tall rows read better with a wider gap between text and borders; other sheets keep the default 1.
  cellPadding: 2,
  title: {
    font: { bold: true, color: { rgb: "0F172A" }, size: 12 },
    fill: { color: { rgb: "E0F2FE" } },
    border: sparklineGalleryHeaderBorder,
    alignment: { horizontal: "center", vertical: "center" },
  },
  groupHeader: {
    font: { bold: true, color: { rgb: "1E3A8A" } },
    fill: { color: { rgb: "EAF4FF" } },
    border: sparklineGalleryHeaderBorder,
    alignment: { horizontal: "center", vertical: "center" },
  },
  groupHeaderFiller: {
    fill: { color: { rgb: "F8FBFF" } },
    border: sparklineGalleryCellBorder,
  },
  header: {
    font: { bold: true, color: { rgb: "1E3A8A" } },
    fill: { color: { rgb: "DBEAFE" } },
    border: sparklineGalleryHeaderBorder,
    alignment: { horizontal: "center", vertical: "center" },
  },
  cells: {
    base: {
      border: sparklineGalleryCellBorder,
      alignment: { vertical: "center" },
    },
  },
};

export const kitchenSinkSchema = createExcelSchema<KitchenSinkOrder>()
  .column("orderId", {
    header: "Order",
    accessor: "orderId",
    width: 12,
    headerStyle,
    summary: (summary) => [
      summary.cell({
        init: () => 0,
        step: (acc: number) => acc + 1,
        finalize: (acc: number) => acc,
      }),
    ],
  })
  .column("customerName", {
    header: "Customer",
    accessor: "customer.name",
    minWidth: 18,
    headerStyle,
  })
  .column("accountLabel", {
    header: "Account",
    accessor: (row) => `${row.customer.tier.toUpperCase()} / ${row.region}`,
    minWidth: 18,
    headerStyle,
  })
  .column("tierBadge", {
    type: "badge",
    header: "Tier",
    accessor: "customer.tier",
    width: 14,
    variants: {
      enterprise: {
        label: "Enterprise",
        style: {
          fill: { color: { rgb: "DBEAFE" } },
          font: { color: { rgb: "1D4ED8" }, bold: true },
        },
      },
      growth: {
        label: "Growth",
        style: {
          fill: { color: { rgb: "DCFCE7" } },
          font: { color: { rgb: "166534" }, bold: true },
        },
      },
      starter: {
        label: "Starter",
        style: {
          fill: { color: { rgb: "FEF3C7" } },
          font: { color: { rgb: "92400E" }, bold: true },
        },
      },
    },
    headerStyle,
  })
  .column("email", {
    header: "Email",
    accessor: "customer.email",
    minWidth: 20,
    headerStyle,
  })
  .column("sku", {
    header: "SKU",
    accessor: (row) => row.items.map((item) => item.sku),
    minWidth: 12,
    headerStyle,
  })
  .column("description", {
    header: "Description",
    accessor: (row) => row.items.map((item) => item.description),
    minWidth: 24,
    style: {
      alignment: {
        wrapText: true,
        vertical: "top",
      },
    },
    headerStyle,
  })
  .column("quantity", {
    header: "Qty",
    accessor: (row) => row.items.map((item) => item.quantity),
    width: 8,
    style: {
      alignment: { horizontal: "right" },
    },
    headerStyle,
    summary: (summary) => [
      summary.cell({
        init: () => 0,
        step: (acc: number, row) => acc + row.items.reduce((sum, item) => sum + item.quantity, 0),
        finalize: (acc: number) => acc,
      }),
    ],
  })
  .column("unitPrice", {
    header: "Unit Price",
    accessor: (row) => row.items.map((item) => item.unitPrice),
    minWidth: 12,
    style: currencyStyle,
    headerStyle,
  })
  .column("lineTotal", {
    header: "Line Total",
    accessor: (row) => row.items.map((item) => item.quantity * item.unitPrice),
    minWidth: 12,
    style: ({ row, subRowIndex }) => {
      const item = row.items[subRowIndex];
      return {
        ...currencyStyle,
        font: {
          color: {
            rgb: item?.fulfilled ? "166534" : "B42318",
          },
        },
      };
    },
    headerStyle,
    summary: (summary) => [
      summary.cell({
        init: () => 0,
        step: (acc: number, row) =>
          acc + row.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
        finalize: (acc: number) => acc,
        style: currencyStyle,
      }),
    ],
  })
  .column("fulfilled", {
    header: "Fulfilled",
    accessor: (row) => row.items.map((item) => (item.fulfilled ? "YES" : "PENDING")),
    minWidth: 12,
    style: ({ row, subRowIndex }) => ({
      alignment: { horizontal: "center" },
      font: {
        bold: true,
        color: {
          rgb: row.items[subRowIndex]?.fulfilled ? "166534" : "B42318",
        },
      },
    }),
    headerStyle,
  })
  .column("allFulfilled", {
    type: "checkbox",
    header: "All Done",
    accessor: (row) => row.items.every((item) => item.fulfilled),
    width: 10,
    headerStyle,
  })
  .column("notes", {
    header: "Notes",
    accessor: "notes",
    minWidth: 24,
    style: {
      alignment: {
        wrapText: true,
        vertical: "top",
      },
      font: {
        size: 12,
      },
    },
    headerStyle,
  })
  .column("tagList", {
    header: "Tags",
    accessor: (row) => row.tags.join(", "),
    minWidth: 18,
    headerStyle,
  })
  .column("createdAt", {
    header: "Created",
    accessor: "createdAt",
    width: 22,
    style: {
      numFmt: "yyyy-mm-dd hh:mm",
    },
    headerStyle,
  })
  // Digits kept as text: typed-xlsx turns off Excel's "number stored as text" warning on them.
  .column("orderNumber", {
    header: "Number",
    accessor: (row) => row.orderId.slice(4),
    width: 10,
    headerStyle,
  })
  .build();

export const kitchenSinkSparklineGallerySchema = createExcelSchema<KitchenSinkSparklineRow>()
  .column("segment", {
    header: "Segment",
    accessor: "segment",
    minWidth: 18,
    headerStyle,
  })
  .group("monthly", { header: "Monthly Revenue" }, (group) => {
    group
      .column("jan", { header: "Jan", accessor: "jan", width: 9, headerStyle })
      .column("feb", { header: "Feb", accessor: "feb", width: 9, headerStyle })
      .column("mar", { header: "Mar", accessor: "mar", width: 9, headerStyle })
      .column("apr", { header: "Apr", accessor: "apr", width: 9, headerStyle })
      .column("may", { header: "May", accessor: "may", width: 9, headerStyle })
      .column("jun", { header: "Jun", accessor: "jun", width: 9, headerStyle });
  })
  .column("lineTrend", {
    type: "sparkline",
    header: "Line",
    width: 22,
    source: { group: "monthly" },
    sparklineType: "line",
    emptyCells: "span",
    style: {
      line: { color: "#2563EB", weight: 1.05 },
      dots: false,
      last: { color: "#10B981" },
      low: { color: "#EF4444" },
    },
    headerStyle,
  })
  .column("columnTrend", {
    type: "sparkline",
    header: "Column",
    width: 22,
    source: { group: "monthly" },
    sparklineType: "column",
    style: {
      series: "#0EA5E9",
      high: { color: "#22C55E" },
      low: { color: "#FB923C" },
    },
    headerStyle,
  })
  .group("movement", { header: "MoM Delta" }, (group) => {
    group
      .column("deltaJan", {
        header: "Jan",
        accessor: "deltaJan",
        width: 9,
        style: { numFmt: "+#,##0;-#,##0;0", alignment: { horizontal: "right" } },
        headerStyle,
      })
      .column("deltaFeb", {
        header: "Feb",
        accessor: "deltaFeb",
        width: 9,
        style: { numFmt: "+#,##0;-#,##0;0", alignment: { horizontal: "right" } },
        headerStyle,
      })
      .column("deltaMar", {
        header: "Mar",
        accessor: "deltaMar",
        width: 9,
        style: { numFmt: "+#,##0;-#,##0;0", alignment: { horizontal: "right" } },
        headerStyle,
      })
      .column("deltaApr", {
        header: "Apr",
        accessor: "deltaApr",
        width: 9,
        style: { numFmt: "+#,##0;-#,##0;0", alignment: { horizontal: "right" } },
        headerStyle,
      })
      .column("deltaMay", {
        header: "May",
        accessor: "deltaMay",
        width: 9,
        style: { numFmt: "+#,##0;-#,##0;0", alignment: { horizontal: "right" } },
        headerStyle,
      })
      .column("deltaJun", {
        header: "Jun",
        accessor: "deltaJun",
        width: 9,
        style: { numFmt: "+#,##0;-#,##0;0", alignment: { horizontal: "right" } },
        headerStyle,
      });
  })
  .column("winLoss", {
    type: "sparkline",
    header: "Win/Loss",
    width: 22,
    source: { group: "movement" },
    sparklineType: "winLoss",
    style: {
      series: "#16A34A",
      negative: { color: "#EF4444" },
      axis: { visible: true, color: "#475569" },
    },
    headerStyle,
  })
  .build();

export const kitchenSinkProductImageSchema = createExcelSchema<KitchenSinkProductImageRow>()
  .column("thumbnail", {
    type: "image",
    header: "Photo",
    accessor: "thumbnail",
    alt: "productName",
    size: { width: 42, height: 42 },
    padding: 2,
    width: 10,
    headerStyle,
  })
  .column("sku", {
    header: "SKU",
    accessor: "sku",
    width: 12,
    headerStyle,
  })
  .column("productName", {
    header: "Product",
    accessor: "productName",
    minWidth: 24,
    headerStyle,
  })
  .column("unitPrice", {
    header: "Unit Price",
    accessor: "unitPrice",
    minWidth: 12,
    style: currencyStyle,
    headerStyle,
  })
  .build();

export const kitchenSinkFormulaSummarySchema = createExcelSchema<{
  amount: number;
  fulfilledRatio: number;
  itemCount: number;
  createdAt: Date;
  customerName: string;
}>()
  .column("customerName", {
    header: "Customer",
    accessor: "customerName",
    minWidth: 18,
    headerStyle,
    summary: (summary) => [summary.label("TOTAL"), summary.label("AVERAGE / LATEST")],
  })
  .column("amount", {
    header: "Amount",
    accessor: "amount",
    minWidth: 12,
    style: currencyStyle,
    headerStyle,
    summary: (summary) => [
      summary.formula(({ column, fx }) => fx.round(column.cells().sum(), 2), {
        style: {
          ...currencyStyle,
          font: { bold: true },
        },
        conditionalStyle: (conditional) =>
          conditional.when(({ cell }) => cell.current().gte(40000), {
            fill: { color: { rgb: "DCFCE7" } },
            font: { color: { rgb: "166534" }, bold: true },
          }),
      }),
      summary.formula(({ column, fx }) => fx.round(column.cells().average(), 2), {
        style: {
          ...currencyStyle,
          font: { bold: true },
        },
        conditionalStyle: (conditional) =>
          conditional
            .when(({ cell }) => cell.current().lt(5000), {
              fill: { color: { rgb: "FEE2E2" } },
              font: { color: { rgb: "991B1B" }, bold: true },
            })
            .when(({ cell }) => cell.current().gte(8000), {
              fill: { color: { rgb: "DCFCE7" } },
              font: { color: { rgb: "166534" }, bold: true },
            }),
      }),
    ],
  })
  .column("itemCount", {
    header: "Items",
    accessor: "itemCount",
    width: 9,
    style: {
      alignment: { horizontal: "right" },
    },
    headerStyle,
    summary: (summary) => [summary.formula("sum"), summary.formula("average")],
  })
  .column("fulfilledRatio", {
    header: "Fulfilled %",
    accessor: "fulfilledRatio",
    width: 12,
    style: {
      numFmt: "0.0%",
      alignment: { horizontal: "right" },
    },
    headerStyle,
    summary: (summary) => [
      summary.formula(({ column, fx }) => fx.round(column.cells().average(), 4), {
        style: {
          numFmt: "0.0%",
          alignment: { horizontal: "right" },
          font: { bold: true },
        },
        conditionalStyle: (conditional) =>
          conditional
            .when(({ cell }) => cell.current().lt(0.6), {
              fill: { color: { rgb: "FEE2E2" } },
              font: { color: { rgb: "991B1B" }, bold: true },
            })
            .when(({ cell }) => cell.current().gte(0.85), {
              fill: { color: { rgb: "DCFCE7" } },
              font: { color: { rgb: "166534" }, bold: true },
            }),
      }),
      summary.formula(({ column, fx }) => fx.max(column.cells().max(), 0), {
        style: {
          numFmt: "0.0%",
          alignment: { horizontal: "right" },
          font: { bold: true },
        },
        conditionalStyle: (conditional) =>
          conditional.when(({ cell }) => cell.current().gte(0.95), {
            fill: { color: { rgb: "DBEAFE" } },
            font: { color: { rgb: "1D4ED8" }, bold: true },
          }),
      }),
    ],
  })
  .column("createdAt", {
    header: "Created",
    accessor: "createdAt",
    width: 22,
    style: {
      numFmt: "yyyy-mm-dd hh:mm",
    },
    headerStyle,
    summary: (summary) => [
      summary.empty(),
      summary.formula(({ column, fx }) => fx.max(column.cells().max(), 0)),
    ],
  })
  .build();

// Too long for an inline dropdown, and the items have commas: written to the hidden lookup sheet.
export const kitchenSinkOffices = Array.from(
  { length: 40 },
  (_, index) => `Office ${index + 1}, ${["Paris", "Berlin", "Austin", "Osaka"][index % 4]}`,
);

export const kitchenSinkValidationSchema = createExcelSchema<{
  amount: number;
  office: string;
  owner: string;
  startDate: Date;
  status: "draft" | "active" | "archived";
}>()
  .column("owner", {
    header: () => "Owner",
    accessor: "owner",
    minWidth: 18,
    headerStyle,
    // Archived owners are struck through, as rich text.
    transform: ({ value, row }) =>
      row.status === "archived" ? richText([{ text: value, font: { strike: true } }]) : value,
  })
  .column("office", {
    header: () => "Office",
    accessor: "office",
    minWidth: 18,
    headerStyle,
    validation: (v) => v.list(kitchenSinkOffices),
  })
  .column("status", {
    header: () => "Status",
    accessor: "status",
    width: 12,
    headerStyle,
    validation: (v) =>
      v
        .list(["draft", "active", "archived"])
        .prompt({
          title: () => "Allowed values",
          message: () => "Choose draft, active, or archived",
        })
        .error({
          title: () => "Invalid status",
          message: () => "Use one of the allowed workflow states",
        }),
  })
  .column("amount", {
    header: () => "Amount",
    accessor: "amount",
    minWidth: 12,
    style: currencyStyle,
    headerStyle,
    headerNote: "Whole number between 100 and 100,000",
    note: ({ value }) =>
      typeof value === "number" && value > 50_000
        ? { text: "Above 50,000: needs a second approval", author: "Finance" }
        : undefined,
    validation: (v) => v.integer().between(100, 100000).allowBlank(),
    summary: (summary) => [summary.label(() => "TOTAL"), summary.formula("sum")],
  })
  .column("startDate", {
    header: () => "Start Date",
    accessor: "startDate",
    width: 14,
    style: { numFmt: "yyyy-mm-dd" },
    headerStyle,
    validation: (v) => v.date().gte(new Date(Date.UTC(2025, 0, 1))),
  })
  .build();

export const kitchenSinkProtectedInputSchema = createExcelSchema<{
  approvedBudget: number;
  owner: string;
  requestedBudget: number;
}>()
  .column("owner", {
    header: () => "Owner",
    accessor: "owner",
    minWidth: 18,
    headerStyle,
    style: {
      protection: { locked: true },
    },
  })
  .column("requestedBudget", {
    header: () => "Requested Budget",
    accessor: "requestedBudget",
    minWidth: 16,
    style: {
      ...currencyStyle,
      protection: { locked: false },
    },
    headerStyle,
    validation: (v) =>
      v
        .integer()
        .between(1000, 50000)
        .error({
          title: () => "Invalid budget",
          message: () => "Use a whole number between 1,000 and 50,000",
        }),
  })
  .column("approvedBudget", {
    header: () => "Approved Budget",
    formula: ({ refs, fx }) => fx.round(refs.column("requestedBudget").mul(0.9), 0),
    minWidth: 16,
    style: {
      ...currencyStyle,
      protection: { hidden: true },
    },
    headerStyle,
  })
  .build();

export const kitchenSinkHyperlinkSchema = createExcelSchema<{
  customerId: string;
  customerName: string;
  email: string;
  hasPortal: boolean;
}>()
  .column("customerName", {
    header: () => "Customer",
    accessor: "customerName",
    minWidth: 20,
    headerStyle,
    hyperlink: (row) =>
      row.hasPortal
        ? {
            target: `https://example.com/customers/${row.customerId}`,
            tooltip: "Open customer record",
            style: {
              font: {
                color: { rgb: "7C3AED" },
                underline: false,
                bold: true,
              },
            },
          }
        : null,
  })
  .column("email", {
    header: () => "Email",
    accessor: "email",
    minWidth: 24,
    headerStyle,
    hyperlink: (row) => ({
      target: `mailto:${row.email}`,
      tooltip: "Send email",
    }),
  })
  .build();

/** Column set: quantity and price columns shared by any schema whose rows have them. */
const pricingColumns = defineColumns<{ qty: number; unitPrice: number }>()
  .column("qty", {
    header: "Qty",
    accessor: "qty",
    width: 8,
    style: {
      alignment: { horizontal: "right" },
    },
    headerStyle,
  })
  .column("unitPrice", {
    header: "Unit Price",
    accessor: "unitPrice",
    minWidth: 12,
    style: currencyStyle,
    headerStyle,
  });

export const kitchenSinkFormulaColumnSchema = createExcelSchema<{
  customerName: string;
  qty: number;
  unitPrice: number;
  segment: string;
  discountRate: number;
  activatedSeats: number;
}>()
  .column("customerName", {
    header: "Customer",
    accessor: "customerName",
    minWidth: 18,
    headerStyle,
  })
  .columns(pricingColumns)
  .column("discountRate", {
    header: "Discount",
    accessor: "discountRate",
    width: 10,
    style: {
      numFmt: "0%",
      alignment: { horizontal: "right" },
    },
    headerStyle,
  })
  .column("activatedSeats", {
    header: "Activated",
    accessor: "activatedSeats",
    width: 10,
    style: {
      alignment: { horizontal: "right" },
    },
    headerStyle,
  })
  .column("grossTotal", {
    header: "Gross",
    formula: ({ refs, fx }) => fx.round(refs.column("qty").mul(refs.column("unitPrice")), 2),
    minWidth: 12,
    style: currencyStyle,
    headerStyle,
    summary: (summary) => [summary.formula(({ column, fx }) => fx.round(column.cells().sum(), 2))],
  })
  .column("seatUtilization", {
    header: "Utilization",
    formula: ({ refs, fx }) =>
      fx.round(fx.safeDiv(refs.column("activatedSeats"), refs.column("qty")), 4),
    width: 12,
    style: {
      numFmt: "0.0%",
      alignment: { horizontal: "right" },
    },
    headerStyle,
  })
  .column("lineTotal", {
    header: "Net",
    formula: ({ refs, fx }) =>
      fx.round(refs.column("grossTotal").mul(fx.literal(1).sub(refs.column("discountRate"))), 2),
    minWidth: 12,
    style: currencyStyle,
    conditionalStyle: (c) =>
      c
        .when(({ refs }) => refs.column("lineTotal").lt(1000), {
          fill: { color: { rgb: "FEE2E2" } },
          font: { color: { rgb: "991B1B" }, bold: true },
        })
        .when(
          ({ refs, fx }) =>
            fx.and(refs.column("lineTotal").gte(5000), refs.column("seatUtilization").gte(0.85)),
          {
            fill: { color: { rgb: "DCFCE7" } },
            font: { color: { rgb: "166534" }, bold: true },
          },
        ),
    headerStyle,
    summary: (summary) => [summary.formula(({ column, fx }) => fx.round(column.cells().sum(), 2))],
  })
  .column("segment", {
    header: "Segment",
    formula: ({ refs, fx }) =>
      fx.if(
        refs.column("lineTotal").gte(5000).or(refs.column("seatUtilization").gte(0.85)),
        "HIGH",
        fx.if(refs.column("discountRate").gte(0.15), "WATCH", "STANDARD"),
      ),
    minWidth: 12,
    headerStyle,
  })
  .column("riskFlag", {
    header: "Risk",
    formula: ({ refs, fx }) =>
      fx.if(
        refs.column("segment").eq("WATCH").or(refs.column("seatUtilization").lt(0.5)),
        "REVIEW",
        "OK",
      ),
    minWidth: 10,
    conditionalStyle: (c) =>
      c
        .when(({ refs }) => refs.column("riskFlag").eq("REVIEW"), {
          fill: { color: { rgb: "FFEDD5" } },
          font: { color: { rgb: "9A3412" }, bold: true },
          border: { left: { style: "thick", color: { rgb: "EA580C" } } },
        })
        .when(({ refs }) => refs.column("riskFlag").eq("OK"), {
          fill: { color: { rgb: "DCFCE7" } },
          font: { color: { rgb: "166534" }, bold: true },
        }),
    headerStyle,
    summary: (summary) => [summary.formula(({ column }) => column.cells().countIf("REVIEW"))],
  })
  .column("accountCode", {
    header: "Code",
    formula: ({ refs, fx }) => fx.upper(fx.left(fx.trim(refs.column("customerName")), 3)),
    width: 8,
    headerStyle,
    // Declared after the formulas, shown next to the customer it abbreviates.
    place: { after: "customerName" },
  })
  .column("netPerSeat", {
    header: "Net / Seat",
    formula: ({ refs, fx }) =>
      fx.ifError(fx.roundUp(refs.column("lineTotal").div(refs.column("activatedSeats")), 2), 0),
    minWidth: 12,
    style: currencyStyle,
    headerStyle,
    summary: (summary) => [summary.formula(({ column, fx }) => fx.call("MEDIAN", column.cells()))],
  })
  // Whole rows: zebra stripes computed at export, and one live rule over every column.
  .rows({
    style: ({ rowIndex }) => (rowIndex % 2 === 1 ? { fill: { color: "F8FAFC" } } : undefined),
    conditionalStyle: (c) =>
      c.when(({ refs }) => refs.column("riskFlag").eq("REVIEW"), { font: { italic: true } }),
  })
  .build();

export const kitchenSinkGroupedFormulaSchema = createExcelSchema<
  {
    amount: number;
    customerName: string;
    region: "AMER" | "APAC" | "EMEA";
  },
  {
    labels: {
      amount: string;
      average: string;
      customer: string;
      region: string;
      regionalAverage: string;
      regionalTotal: string;
    };
    regions: Array<"AMER" | "APAC" | "EMEA">;
  }
>({ mode: "excel-table" })
  .column("customerName", {
    header: ({ ctx }) => ctx.labels.customer,
    accessor: "customerName",
    minWidth: 18,
    totalsRow: { label: ({ ctx }) => ctx.labels.average },
  })
  .column("amount", {
    header: ({ ctx }) => ctx.labels.amount,
    accessor: "amount",
    minWidth: 12,
    style: currencyStyle,
    totalsRow: { function: "average" },
  })
  .column("region", {
    header: ({ ctx }) => ctx.labels.region,
    accessor: "region",
    minWidth: 10,
  })
  .dynamic("regions", (builder, { ctx }) => {
    for (const region of ctx.regions) {
      builder.column(`region:${region}`, {
        header: `${region} Amount`,
        formula: ({ refs, fx }) =>
          fx.if(refs.column("region").eq(region), refs.column("amount"), 0),
        minWidth: 14,
        style: currencyStyle,
      });
    }
  })
  .column("regionalTotal", {
    header: ({ ctx }) => ctx.labels.regionalTotal,
    formula: ({ refs, fx }) => fx.sum(refs.dynamic("regions")),
    minWidth: 14,
    style: currencyStyle,
    totalsRow: { function: "sum" },
  })
  .column("regionalAverage", {
    header: ({ ctx }) => ctx.labels.regionalAverage,
    formula: ({ refs, fx }) => fx.round(fx.average(refs.dynamic("regions")), 2),
    minWidth: 14,
    style: currencyStyle,
    totalsRow: { function: "average" },
  })
  .build();

export const kitchenSinkGroupedFormulaContext = {
  labels: {
    amount: "Amount",
    average: "AVERAGE",
    customer: "Customer",
    region: "Region",
    regionalAverage: "Regional Avg",
    regionalTotal: "Regional Total",
  },
  regions: ["AMER", "APAC", "EMEA"] as Array<"AMER" | "APAC" | "EMEA">,
};

export type KitchenSinkRegionSummaryRow = {
  region: string;
  orders: number;
  revenue: number;
};

export const kitchenSinkRegionSummarySchema = createExcelSchema<KitchenSinkRegionSummaryRow>()
  .column("region", { header: "Region", accessor: "region" })
  .column("orders", {
    header: "Orders",
    accessor: "orders",
    iconSet: { icons: "3-arrows" },
  })
  .column("revenue", {
    header: "Revenue",
    accessor: "revenue",
    style: currencyStyle,
    dataBar: {},
  })
  .column("averageOrder", {
    header: "Avg Order",
    formula: ({ refs, fx }) =>
      fx.round(fx.safeDiv(refs.column("revenue"), refs.column("orders"), 0), 2),
    style: currencyStyle,
    colorScale: { colors: "white-green" },
  })
  .build();

export type KitchenSinkOrderLineRow = {
  shippedAt: Date;
  region: string;
  tier: string;
  sku: string;
  quantity: number;
  lineTotal: number;
};

const navyFrame = { style: "medium" as const, color: { rgb: "0B1220" } };

/** Pivot theme: slate's colours, framed in navy. */
export const kitchenSinkPivotTheme = spreadsheetThemes.slate.extend({
  slots: {
    pivotFrame: {
      border: { top: navyFrame, right: navyFrame, bottom: navyFrame, left: navyFrame },
    },
  },
});

export const kitchenSinkOrderLineSchema = createExcelSchema<KitchenSinkOrderLineRow>()
  .column("shippedAt", {
    header: "Shipped At",
    accessor: "shippedAt",
    style: { numFmt: "yyyy-mm-dd" },
  })
  .column("region", { header: "Region", accessor: "region" })
  .column("tier", { header: "Tier", accessor: "tier" })
  .column("sku", { header: "SKU", accessor: "sku" })
  .column("quantity", { header: "Quantity", accessor: "quantity" })
  .column("lineTotal", { header: "Line Total", accessor: "lineTotal", style: currencyStyle })
  .build();

/** Orders grouped by region then customer (`groupBy`), with a subtotal per group. */
export const kitchenSinkGroupedRowsSchema = createExcelSchema<{
  region: string;
  customerName: string;
  amount: number;
}>()
  .column("region", { header: "Region", accessor: "region" })
  .column("customerName", {
    header: "Customer",
    accessor: "customerName",
    summary: (summary) => [summary.label("Total")],
  })
  .column("amount", {
    header: "Amount",
    accessor: "amount",
    style: { numFmt: "#,##0.00" },
    summary: (summary) => [summary.formula("sum")],
  })
  .build();

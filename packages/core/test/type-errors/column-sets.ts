import {
  createExcelSchema,
  createWorkbook,
  defineColumns,
  type SchemaColumnValues,
} from "typed-xlsx";

type Order = {
  id: string;
  amount: number;
  createdAt: Date;
  updatedBy: string;
  customer: { name: string; country: string };
};

const audit = defineColumns<{ createdAt: Date; updatedBy: string }>()
  .column("createdAt", { accessor: "createdAt", format: "yyyy-mm-dd" })
  .column("updatedBy", { accessor: "updatedBy" });

const money = defineColumns<{ amount: number }, { currency: string }>()
  .column("amount", {
    accessor: "amount",
    format: ({ ctx }) => `"${ctx.currency}" #,##0.00`,
  })
  .column("amountWithVat", { formula: ({ refs }) => refs.column("amount").mul(1.2) });

const customer = defineColumns<{ customer: { name: string; country: string } }>().group(
  "customer",
  (g) =>
    g
      .column("customerName", { accessor: "customer.name" })
      .column("country", { accessor: "customer.country" }),
);

// ── Valid sets keep compiling, and their ids join the schema's ───────────────

const schema = createExcelSchema<Order, { currency: string; locale: string }>()
  .column("id", { accessor: "id" })
  .columns(audit)
  .columns(money)
  .columns(customer)
  .column("label", {
    formula: ({ refs, fx }) => fx.concat(refs.column("updatedBy"), " ", refs.column("amount")),
  })
  .column("countries", { formula: ({ refs, fx }) => fx.countA(refs.group("customer")) })
  .build();

export const createdAt: Date = null! as SchemaColumnValues<typeof schema>["createdAt"];

createWorkbook()
  .sheet("S")
  .table("t", {
    schema,
    rows: [],
    context: { currency: "EUR", locale: "fr" },
    select: { include: ["id", "createdAt", "customer"] },
  });

const tableAudit = defineColumns<{ createdAt: Date }>({ mode: "excel-table" }).column("createdAt", {
  header: "Created",
  accessor: "createdAt",
});

createExcelSchema<Order>({ mode: "excel-table" })
  .column("id", { header: "Id", accessor: "id" })
  .columns(tableAudit)
  .column("year", { header: "Year", formula: ({ refs, fx }) => fx.year(refs.column("createdAt")) })
  .build();

createExcelSchema<Order>()
  .group("meta", (g) => g.columns(audit))
  .column("by", { formula: ({ refs }) => refs.column("updatedBy") })
  .build();

// ── The schema's row must have what the set reads ────────────────────────────

type Lead = { id: string; createdAt: string };

// @error audit: The column set reads row fields that this schema's row lacks or types differently
createExcelSchema<Lead>().columns(audit);

// ── The schema's context must have what the set reads ────────────────────────

// @error money: context lacks or types differently: currency
createExcelSchema<Order>().columns(money);

// @error money: context lacks or types differently: currency
createExcelSchema<Order, { currency: number }>().columns(money);

// ── Ids must be new in the schema ────────────────────────────────────────────

// @error audit: Already declared: createdAt
createExcelSchema<Order>().column("createdAt", { accessor: "createdAt" }).columns(audit);

createExcelSchema<Order>()
  .group("customer", (g) => g)
  // @error customer: Already declared: customer
  .columns(customer);

// ── Sets are defined for one mode ────────────────────────────────────────────

// @error tableAudit: This column set was defined for excel-table schemas
createExcelSchema<Order>().columns(tableAudit);

// @error audit: This column set was defined for report schemas
createExcelSchema<Order>({ mode: "excel-table" }).columns(audit);

// ── Formulas in a set only see the set's own columns ─────────────────────────

defineColumns<{ amount: number }>()
  .column("amount", { accessor: "amount" })
  // @error "id": '"id"' is not assignable to parameter of type '"amount"'
  .column("ratio", { formula: ({ refs }) => refs.column("id") });

import { createExcelSchema, createWorkbook, createWorkbookStream, defineColumns } from "typed-xlsx";
import { createWorkbook as createCoreWorkbook } from "typed-xlsx/core";

type Rate = { code: string; rate: number; updated: Date };
type Order = { id: string; currency: string; amount: number; category: string };
type Category = { name: string };

const rates = createExcelSchema<Rate>()
  .column("code", { accessor: "code" })
  .column("rate", { accessor: "rate", summary: (s) => [s.formula("sum")] })
  .column("updated", { accessor: "updated" })
  .build();
const categories = createExcelSchema<Category>({ mode: "excel-table" })
  .column("name", { accessor: "name" })
  .build();

// ── Valid schemas keep compiling ─────────────────────────────────────────────

const orders = createExcelSchema<Order>()
  .uses({ rates, categories })
  .column("id", { accessor: "id" })
  .column("currency", { accessor: "currency" })
  .column("amount", { accessor: "amount", summary: (s) => [s.formula("sum")] })
  .column("eur", {
    formula: ({ refs, tables }) =>
      refs
        .column("amount")
        .mul(tables.rates.lookup({ where: "code", is: refs.column("currency"), take: "rate" })),
    summary: (s) => [s.formula(({ refs, fx }) => fx.safeDiv(refs.summary("amount"), 2))],
  })
  .column("share", {
    formula: ({ refs, tables, fx }) =>
      fx.safeDiv(refs.column("amount"), tables.rates.column("rate").sum()),
  })
  .column("seen", {
    formula: ({ refs, tables }) => tables.rates.column("code").countIf(refs.column("currency")),
  })
  .column("latest", { formula: ({ tables }) => tables.rates.column("updated").max() })
  .column("total", { formula: ({ tables }) => tables.rates.summary("rate") })
  .column("matched", {
    formula: ({ refs, tables }) =>
      tables.rates.column("rate").sumIf({ where: "code", is: refs.column("currency") }),
  })
  .column("category", {
    accessor: "category",
    validation: (v, { tables }) =>
      v.list(tables.categories.column("name")).error({ style: "warning", title: "Unknown" }),
  })
  .build();

// A column set reads tables too, and brings them to the schema that adds it.
const converted = defineColumns<Order>()
  .uses({ rates })
  .column("currency", { accessor: "currency" })
  .column("rate", {
    formula: ({ refs, tables }) =>
      tables.rates.lookup({ where: "code", is: refs.column("currency"), take: "rate" }),
  });
const withSet = createExcelSchema<Order>().columns(converted).build();

// `{ schema, select }` reads only some columns, so a narrower table can be bound.
const narrow = createExcelSchema<Order>()
  .uses({ rates: { schema: rates, select: { include: ["code", "rate"] } } })
  .column("currency", { accessor: "currency" })
  .column("rate", {
    formula: ({ refs, tables }) =>
      tables.rates.lookup({ where: "code", is: refs.column("currency"), take: "rate" }),
  })
  .build();

createWorkbook()
  .sheet("Rates")
  .table("fx", { schema: rates, rows: [] })
  .sheet("Categories")
  .table("cats", { schema: categories, rows: [] })
  .sheet("Summary", { place: { before: "Rates" } })
  .table("orders", {
    schema: orders,
    rows: [],
    tables: ({ refs }) => ({
      rates: refs.sheet("Rates").table("fx"),
      categories: refs.sheet("Categories").table("cats"),
    }),
  })
  .table("set", {
    schema: withSet,
    rows: [],
    tables: ({ refs }) => ({ rates: refs.sheet("Rates").table("fx") }),
  })
  .sheet("Narrow")
  .table("fxNarrow", { schema: rates, rows: [], select: { exclude: ["updated"] } })
  .table("narrow", {
    schema: narrow,
    rows: [],
    tables: ({ refs }) => ({ rates: refs.table("fxNarrow") }),
  });

createCoreWorkbook()
  .sheet("Rates")
  .table("fx", { schema: rates, rows: [] })
  .sheet("Orders")
  .table("orders", {
    schema: withSet,
    rows: [],
    tables: ({ refs }) => ({ rates: refs.sheet("Rates").table("fx") }),
  });

export async function streamed() {
  const workbook = createWorkbookStream();
  const fx = await workbook.sheet("Rates").table("fx", { schema: rates });
  const cats = await workbook.sheet("Categories").table("cats", { schema: categories });
  await workbook
    .sheet("Orders", { place: { before: "Rates" } })
    .table("orders", { schema: orders, tables: { rates: fx, categories: cats } });
  // @error {: ✗ the table bound to 'rates' has no column 'rate'. Its columns: name
  await workbook.sheet("X").table("x", { schema: withSet, tables: { rates: cats } });
}

// ── tables.<name> offers the used schema's columns ───────────────────────────

createExcelSchema<Order>()
  .uses({ rates })
  .column("currency", { accessor: "currency" })
  // @error "rat": '"rat"' is not assignable to parameter of type '"code" | "rate" | "updated"'
  .column("a", { formula: ({ tables }) => tables.rates.column("rat").count() })
  // @error tables: 'code' is not a number column, so sum() can't add it up. Use countA() or countIf() on it
  .column("b", { formula: ({ tables }) => tables.rates.column("code").sum() })
  // @error tables: 'code' holds neither numbers nor dates, so max() has nothing to compare. Use countA() or countIf() on it
  .column("c", { formula: ({ tables }) => tables.rates.column("code").max() })
  // COUNT counts numbers and dates, so count() on a text column would always be 0.
  // @error tables: 'code' holds no numbers or dates, so count() is always 0. Use countA() to count rows, or countIf()
  .column("f", { formula: ({ tables }) => tables.rates.column("code").count() })
  .column("g", { formula: ({ tables }) => tables.rates.column("updated").count() })
  .column("h", { formula: ({ tables }) => tables.rates.column("rate").count() })
  .column("i", { formula: ({ tables }) => tables.rates.column("code").countA() })
  .column("d", {
    formula: ({ refs, tables }) =>
      // @error where: Type '"cod"' is not assignable to type '"code" | "rate" | "updated"'
      tables.rates.lookup({ where: "cod", is: refs.column("currency"), take: "rate" }),
  })
  // @error other: Property 'other' does not exist
  .column("e", { formula: ({ tables }) => tables.other.column("x").sum() });

// A column that mixes text and numbers: COUNT skips its text.
type Ref = { ref: string | number; flag: boolean };
const refsTable = createExcelSchema<Ref>()
  .column("ref", { accessor: "ref" })
  .column("flag", { accessor: "flag" })
  .build();

createExcelSchema<Order>()
  .uses({ refsTable })
  .column("amount", {
    accessor: "amount",
    summary: (s) => [
      // @error tables: 'flag' holds no numbers or dates, so count() is always 0
      s.formula(({ tables }) => tables.refsTable.column("flag").count()),
    ],
  })
  // @error tables: 'ref' can also hold text or booleans, which count() skips. Use countA() to count rows, or countIf()
  .column("a", { formula: ({ tables }) => tables.refsTable.column("ref").count() });

// A formula column stays a formula: reduce() is a block value, not a formula.
createExcelSchema<Order>()
  .uses({ rates })
  .column("a", {
    // @error reduce: Property 'reduce' does not exist
    formula: ({ tables }) => tables.rates.reduce({ init: () => 0, step: (n: number) => n }),
  });

createExcelSchema<Order>()
  .column("amount", { accessor: "amount" })
  // @error rates: Property 'rates' does not exist on type 'FormulaNoTables'
  .column("a", { formula: ({ tables }) => tables.rates.column("rate").sum() });

// ── refs.summary reads an earlier column's summary ───────────────────────────

createExcelSchema<Order>()
  .column("amount", { accessor: "amount", summary: (s) => [s.formula("sum")] })
  .column("share", {
    accessor: "amount",
    summary: (s) => [
      // @error "later": '"later"' is not assignable to parameter of type '"amount"'
      s.formula(({ refs }) => refs.summary("later")),
    ],
  });

// ── Validation alerts ────────────────────────────────────────────────────────

createExcelSchema<Order>().column("category", {
  accessor: "category",
  // @error style: Type '"warn"' is not assignable to type 'ValidationErrorStyle | undefined'
  validation: (v) => v.list(["a"]).error({ style: "warn", title: "Unknown" }),
});

// ── Binding at .table() ──────────────────────────────────────────────────────

const book = createWorkbook()
  .sheet("Rates")
  .table("fx", { schema: rates, rows: [] })
  .table("fxNarrow", { schema: rates, rows: [], select: { exclude: ["rate"] } })
  .table("cats", { schema: categories, rows: [] });

// @error {: Property 'tables' is missing
book.sheet("A").table("a", { schema: withSet, rows: [] });

book.sheet("B").table("b", {
  schema: withSet,
  rows: [],
  // @error "nope": Argument of type '"nope"' is not assignable to parameter of type
  tables: ({ refs }) => ({ rates: refs.sheet("Rates").table("nope") }),
});

// @error {: ✗ the table bound to 'rates' has no column 'rate'. Its columns: code, updated
book.sheet("C").table("c", {
  schema: withSet,
  rows: [],
  tables: ({ refs }) => ({ rates: refs.sheet("Rates").table("fxNarrow") }),
});

// @error {: ✗ the table bound to 'rates' has no column 'code'. Its columns: name
book.sheet("D").table("d", {
  schema: withSet,
  rows: [],
  tables: ({ refs }) => ({ rates: refs.sheet("Rates").table("cats") }),
});

// @error {: ✗ tables binds 'extra', which the schema does not read. It reads: rates
book.sheet("E").table("e", {
  schema: withSet,
  rows: [],
  tables: ({ refs }) => ({
    rates: refs.sheet("Rates").table("fx"),
    extra: refs.sheet("Rates").table("cats"),
  }),
});

book.sheet("F").table("f", {
  schema: rates,
  rows: [],
  // @error tables: 'tables' is not a table option
  // @error refs: Binding element 'refs' implicitly has an 'any' type
  tables: ({ refs }) => ({ rates: refs.table("fx") }),
});

// @error before: Type '"Nope"' is not assignable to type '"Rates"'
book.sheet("G", { place: { before: "Nope" } });

// The schema of a bound table needs the column value types the reading schema was written for.
const textRates = createExcelSchema<{ code: string; rate: string }>()
  .column("code", { accessor: "code" })
  .column("rate", { accessor: "rate" })
  .build();
createWorkbook()
  .sheet("R")
  .table("fx", { schema: textRates, rows: [] })
  // @error {: ✗ the table bound to 'rates' holds another type in column 'rate'
  .table("o", {
    schema: withSet,
    rows: [],
    tables: ({ refs }) => ({ rates: refs.table("fx") }),
  });

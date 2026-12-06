import {
  createExcelSchema,
  createWorkbook,
  type ReportSchemaDefinition,
  type SchemaDefinition,
  type WorkbookTableOptions,
} from "typed-xlsx";

// A schema that reads other tables (`.uses()`) keeps that in its type: typed as one that reads
// none, it does not compile, so `.table()` never forgets to ask for `tables`.

type Rate = { code: string; rate: number };
type Inv = { id: string; region: string };

const rates = createExcelSchema<Rate>()
  .column("code", { accessor: "code" })
  .column("rate", { accessor: "rate" })
  .build();
const inv = createExcelSchema<Inv>()
  .uses({ rates })
  .column("region", { accessor: "region" })
  .column("eur", {
    formula: ({ refs, tables }) =>
      tables.rates.lookup({ where: "code", is: refs.column("region"), take: "rate" }),
  })
  .build();
const rows: Inv[] = [];

// An annotation that leaves the tables out.
// @error annotated: Types of property '"~tables"' are incompatible
const annotated: ReportSchemaDefinition<Inv, "region" | "eur"> = inv;
void annotated;

// A helper parameter typed without the tables.
function report(schema: ReportSchemaDefinition<Inv, any, any, any, any, any>) {
  return createWorkbook().sheet("R").table("t", { schema, rows });
}
// @error inv: Types of property '"~tables"' are incompatible
report(inv);

// `satisfies` without the tables.
// @error satisfies: does not satisfy the expected type
void (inv satisfies ReportSchemaDefinition<Inv, any, any, any, any, any>);

// An array of schemas typed without them.
// @error inv: Types of property '"~tables"' are incompatible
const schemas: SchemaDefinition<Inv, any, any, any, any, any, any>[] = [inv];
void schemas;

// With the tables in the type, `.table()` asks for them.
type InvTables = { rates: { code: string; rate: number } };
const typed: ReportSchemaDefinition<Inv, any, any, any, any, any, InvTables> = inv;
createWorkbook()
  .sheet("Rates")
  .table("fx", { schema: rates, rows: [] })
  .sheet("R")
  // @error {: Property 'tables' is missing
  .table("t", { schema: typed, rows });

// A wrapper that forwards the table options of that schema does not compile without them.
function addTable(options: WorkbookTableOptions<typeof inv>) {
  // @error options: Property 'tables' is missing
  return createWorkbook().sheet("R").table("t", options);
}
void addTable;

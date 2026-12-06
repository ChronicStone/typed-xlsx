import { createExcelSchema, type ReportSchemaDefinition } from "typed-xlsx";

// Compiled with strictFunctionTypes: false (see type-errors-lenient.test.ts).
const rates = createExcelSchema<{ code: string; rate: number }>()
  .column("code", { accessor: "code" })
  .column("rate", { accessor: "rate" })
  .build();
const inv = createExcelSchema<{ id: string }>()
  .uses({ rates })
  .column("id", { accessor: "id" })
  .build();

export const annotated: ReportSchemaDefinition<{ id: string }, "id"> = inv;
export function report(schema: ReportSchemaDefinition<{ id: string }, any, any, any, any, any>) {
  return schema;
}
report(inv);
// Typed with any tables, every schema is still accepted.
export const loose: ReportSchemaDefinition<{ id: string }, any, any, any, any, any, any> = inv;

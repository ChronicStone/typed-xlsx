// Type-checked with `moduleResolution: node10`, which reads `types` and `typesVersions` but not
// `exports`: both entries must resolve.
import { createExcelSchema, createWorkbook } from "typed-xlsx";
import { createWorkbook as createCoreWorkbook } from "typed-xlsx/core";

const schema = createExcelSchema<{ amount: number }>()
  .column("amount", { accessor: "amount" })
  .build();

export const full: Uint8Array = createWorkbook()
  .sheet("S")
  .table("t", { schema, rows: [{ amount: 1 }] })
  .toUint8ArraySync();
export const core: Uint8Array = createCoreWorkbook()
  .sheet("S")
  .table("t", { schema, rows: [{ amount: 1 }] })
  .toUint8ArraySync();

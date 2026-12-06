// Type-checked with `moduleResolution: node10`, which reads `types` and `typesVersions` but not
// `exports`: every entry must resolve.
import { createExcelSchema, createWorkbook } from "typed-xlsx";
import { createWorkbook as createCoreWorkbook } from "typed-xlsx/core";
import { encryptWorkbook } from "typed-xlsx/encrypt";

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
export const encrypted: Promise<Uint8Array> = encryptWorkbook(full, { password: "s3cret" });

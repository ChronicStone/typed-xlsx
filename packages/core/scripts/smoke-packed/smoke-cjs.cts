// A CommonJS file compiled with `module: node16`: it reads the package's `require` types.
import { createExcelSchema, createWorkbook } from "typed-xlsx";

const schema = createExcelSchema<{ id: string }>().column("id", { accessor: "id" }).build();
const workbook = createWorkbook();
workbook.sheet("S").table("t", { rows: [{ id: "A-1" }], schema });
export const bytes: Uint8Array = workbook.toUint8ArraySync();

import { createWorkbook as createCoreWorkbook } from "typed-xlsx/core";
export const coreBytes: Uint8Array = createCoreWorkbook()
  .sheet("S")
  .table("t", { rows: [{ id: "A-1" }], schema })
  .toUint8ArraySync();

import { encryptWorkbook } from "typed-xlsx/encrypt";
export const encrypted: Promise<Uint8Array> = encryptWorkbook(bytes, { password: "s3cret" });

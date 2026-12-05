// Compiled like a browser project: lib.dom, no @types/node and skipLibCheck off, so the bundled
// declarations must not mention Buffer or NodeJS types. Before TypeScript 6,
// lib.dom's ReadableStream is not AsyncIterable, so commitPages needs its own overload for it.
import { createExcelSchema, createWorkbook, createWorkbookStream } from "typed-xlsx";

type Order = { id: string; qty: number };

const orders = createExcelSchema<Order>()
  .column("id", { header: "Order", accessor: "id" })
  .column("qty", { header: "Qty", accessor: "qty" })
  .build();

export async function exportPages(pages: ReadableStream<readonly Order[]>, signal: AbortSignal) {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  const table = await workbook.sheet("Orders").table("orders", { schema: orders });
  const result: { pages: number; rows: number } = await table.commitPages(pages, { signal });
  return { result, blob: await new Response(workbook.toReadableStream()).blob() };
}

export async function exportRows(rows: ReadableStream<Order>) {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  const table = await workbook.sheet("Orders").table("orders", { schema: orders });
  await table.commitPages(rows, { batchSize: 1_000 });
  // @ts-expect-error a stream of single rows needs batchSize
  await table.commitPages(rows);
}

export function nodeFacingSignaturesStillCompile() {
  const workbook = createWorkbook();
  // Without @types/node, toBuffer() is typed as a Uint8Array.
  const bytes: Uint8Array = workbook.toBuffer();
  return bytes;
}

// typed-xlsx/core: the buffered builder without charts, pivot tables and sparkline columns.
import { createWorkbook as createCoreWorkbook, type WorkbookOptions } from "typed-xlsx/core";

export async function coreDownload(options: WorkbookOptions) {
  const sheet = createCoreWorkbook(options)
    .sheet("Orders")
    .table("orders", {
      schema: orders,
      rows: [{ id: "A-1", qty: 2 }],
    });
  // @ts-expect-error charts are not part of typed-xlsx/core
  void sheet.chart;
  return await sheet.toBlob();
}

// typed-xlsx/encrypt: Web Crypto only, typed without @types/node.
import { encryptWorkbook } from "typed-xlsx/encrypt";

export async function encryptedDownload(options: WorkbookOptions) {
  const blob = await coreDownload(options);
  const bytes: Uint8Array = await encryptWorkbook(blob, { password: "s3cret" });
  return new Blob([bytes as Uint8Array<ArrayBuffer>]);
}

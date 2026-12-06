// Runs against the installed tarball with plain JavaScript (no build step).
import { createExcelSchema, createWorkbook, createWorkbookStream } from "typed-xlsx";

const schema = createExcelSchema()
  .column("id", { header: "Order", accessor: "id" })
  .column("qty", { header: "Qty", accessor: "qty" })
  .column("price", { header: "Price", accessor: "price" })
  .column("total", {
    header: "Total",
    formula: ({ refs }) => refs.column("qty").mul(refs.column("price")),
    summary: (s) => [s.formula("sum")],
  })
  .build();

const rows = Array.from({ length: 500 }, (_, index) => ({
  id: `A-${index}`,
  qty: index + 1,
  price: 9.5,
}));

function assertZip(label, bytes) {
  const signature = String.fromCharCode(bytes[0], bytes[1]);
  if (signature !== "PK") throw new Error(`${label}: output does not start with the ZIP signature`);
  if (bytes.length <= 1024) throw new Error(`${label}: output is only ${bytes.length} bytes`);
  console.log(`ok  ${label}: ${bytes.length} bytes`);
}

const buffered = createWorkbook();
buffered.sheet("S").table("orders", { rows, schema });
assertZip("createWorkbook().toUint8ArraySync()", buffered.toUint8ArraySync());

const streamed = createWorkbookStream();
const table = await streamed.sheet("S").table("orders", { schema });
await table.commit({ rows });
const reader = streamed.toReadableStream().getReader();
const chunks = [];
for (;;) {
  const { done, value } = await reader.read();
  if (done) break;
  chunks.push(value);
}
const collected = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
let offset = 0;
for (const chunk of chunks) {
  collected.set(chunk, offset);
  offset += chunk.length;
}
assertZip("createWorkbookStream().toReadableStream()", collected);

const core = await import("typed-xlsx/core");
const coreWorkbook = core.createWorkbook();
coreWorkbook.sheet("S").table("orders", { rows, schema });
assertZip('createWorkbook() from "typed-xlsx/core"', coreWorkbook.toUint8ArraySync());
let chartError = "";
try {
  coreWorkbook.sheet("T").chart("c", () => ({ marks: [] }));
} catch (error) {
  chartError = error.message;
}
if (!chartError.includes('Import createWorkbook from "typed-xlsx"')) {
  throw new Error(`typed-xlsx/core: chart() did not explain the full import (${chartError})`);
}
console.log("ok  typed-xlsx/core: chart() explains the full import");

// typed-xlsx/encrypt: Web Crypto only, so this also runs under Bun and Deno.
const { encryptWorkbook } = await import("typed-xlsx/encrypt");
const encrypted = await encryptWorkbook(await buffered.toUint8Array(), { password: "smoke" });
if (encrypted[0] !== 0xd0 || encrypted[1] !== 0xcf || encrypted.length % 512 !== 0) {
  throw new Error("typed-xlsx/encrypt: output is not a compound file");
}
console.log(`ok  encryptWorkbook() from "typed-xlsx/encrypt": ${encrypted.length} bytes`);

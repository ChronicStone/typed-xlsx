// Peak RSS and file size of a 1,000,000-row × 6-column stream export with four strings unique
// to each row, by `strings` mode. Usage (Node 22.18+): node scripts/benchmark-stream-strings.ts <auto|inline|shared>
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createExcelSchema, createWorkbookStream } from "typed-xlsx";

type Row = { id: number; amount: number; sku: string; customer: string; ref: string; note: string };
const strings = process.argv[2] as "auto" | "inline" | "shared";
const schema = createExcelSchema<Row>()
  .column("id", { accessor: "id" })
  .column("amount", { accessor: "amount" })
  .column("sku", { accessor: "sku" })
  .column("customer", { accessor: "customer" })
  .column("ref", { accessor: "ref" })
  .column("note", { accessor: "note" })
  .build();
const dir = await fs.mkdtemp(path.join(os.tmpdir(), "typed-xlsx-memory-"));
const workbook = createWorkbookStream({ tempStorage: "file", tempDirectory: dir, strings });
const table = await workbook.sheet("Rows").table("rows", { schema });
const rows = 1_000_000;
for (let offset = 0; offset < rows; offset += 5000) {
  await table.commit({
    rows: Array.from({ length: 5000 }, (_, k) => {
      const i = offset + k;
      return {
        id: i,
        amount: (i % 1000) / 4,
        sku: `SKU-${i}`,
        customer: `Customer ${i}`,
        ref: `REF-${i}-X`,
        note: `Order ${i} shipped`,
      };
    }),
  });
}
const out = path.join(dir, "out.xlsx");
await workbook.writeToFile(out);
const size = (await fs.stat(out)).size;
console.log(
  JSON.stringify({
    strings,
    peakRssMiB: process.resourceUsage().maxRSS / 1024,
    fileMiB: size / 1048576,
  }),
);
await fs.rm(dir, { recursive: true, force: true });

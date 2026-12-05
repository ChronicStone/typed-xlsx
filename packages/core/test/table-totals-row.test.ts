import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { libreOfficeCsvRows, SOFFICE } from "./support/libreoffice";
import { readStream } from "./support/xlsx";
import { readWorkbookEntry, unzipWorkbookEntries } from "./support/xlsx";

type Row = { price: number; order: number; quarter: number; plain: number };

const rows: Row[] = [
  { price: 1, order: 2, quarter: 3, plain: 4 },
  { price: 10, order: 20, quarter: 30, plain: 40 },
];

const schema = createExcelSchema<Row>({ mode: "excel-table" })
  .column("price", { header: "Price [USD]", accessor: "price", totalsRow: { function: "sum" } })
  .column("order", { header: "Order #1", accessor: "order", totalsRow: { function: "sum" } })
  .column("quarter", { header: "Q1'26", accessor: "quarter", totalsRow: { function: "max" } })
  .column("plain", { header: "Plain", accessor: "plain", totalsRow: { function: "sum" } })
  .build();

function bufferedBytes() {
  const workbook = createWorkbook();
  workbook.sheet("S").table("t", { schema, rows, totalsRow: true });
  return workbook.toUint8ArraySync();
}

async function streamBytes() {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  const table = await workbook.sheet("S").table("t", { schema, totalsRow: true });
  await table.commit({ rows });
  return readStream(workbook.toReadableStream());
}

describe("excel table totals row with special characters in headers", () => {
  it("escapes [, ], # and ' in the totals formulas of both builders", async () => {
    for (const bytes of [bufferedBytes(), await streamBytes()]) {
      const xml = readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/worksheets/sheet1.xml");
      const formulas = [...xml.matchAll(/<f>([^<]*)<\/f>/g)].map((match) => match[1]);
      expect(formulas).toEqual([
        "SUBTOTAL(109,t[Price &apos;[USD&apos;]])",
        "SUBTOTAL(109,t[Order &apos;#1])",
        "SUBTOTAL(104,t[Q1&apos;&apos;26])",
        "SUBTOTAL(109,t[Plain])",
      ]);
    }
  });

  it.skipIf(!SOFFICE)("computes every total in LibreOffice", { timeout: 180_000 }, async () => {
    for (const bytes of [bufferedBytes(), await streamBytes()]) {
      expect(libreOfficeCsvRows(bytes).at(-1)).toEqual(["11", "22", "30", "44"]);
    }
  });
});

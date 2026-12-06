import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook } from "../src";
import * as Internal from "../src/index-internal";
import { isNumericText } from "../src/ooxml/ignored-errors";
import { MemorySpoolFactory, MemoryWorkbookSink } from "./helpers";
import { expectWorksheetChildOrder } from "./support/ooxml-order";
import {
  expectWorkbookXmlToBeWellFormed,
  readWorkbookEntry,
  unzipWorkbookEntries,
} from "./support/xlsx";

type Customer = { name: string; postcode: string; sku: string; phone: string; amount: number };
const customers: Customer[] = [
  { name: "Acme", postcode: "75001", sku: "000123", phone: "+33 1 23 45 67 89", amount: 10 },
  { name: "Globex", postcode: "69002", sku: "A-77", phone: "n/a", amount: 20 },
  { name: "Initech", postcode: "2A004", sku: "000124", phone: "0612", amount: 30 },
];

const schema = createExcelSchema<Customer>()
  .column("name", { accessor: "name" })
  .column("postcode", { accessor: "postcode" })
  .column("sku", { accessor: "sku", errorIndicator: true })
  .column("phone", { accessor: "phone" })
  .column("amount", { accessor: "amount", summary: (s) => [s.formula("sum")] })
  .build();

function sheetOf(bytes: Uint8Array) {
  const entries = unzipWorkbookEntries(bytes);
  expectWorkbookXmlToBeWellFormed(entries);
  const sheet = readWorkbookEntry(entries, "xl/worksheets/sheet1.xml");
  expectWorksheetChildOrder(sheet);
  return sheet;
}

describe("number stored as text", () => {
  it("tells numeric text from other text", () => {
    for (const text of [
      "75001",
      "000123",
      "-3.5",
      "1e5",
      "1,234.50",
      "12 345",
      "50%",
      " 42 ",
      "(7)",
    ])
      expect(isNumericText(text), text).toBe(true);
    for (const text of ["A-77", "2A004", "n/a", "", "-", "FR76 3000", "1-30", "2026-01-31"])
      expect(isNumericText(text), text).toBe(false);
    expect(isNumericText(75001)).toBe(false);
  });

  it("turns the warning off for text columns that hold numbers, one range per column", async () => {
    const workbook = createWorkbook();
    workbook.sheet("S").table("t", { schema, rows: customers, title: "Customers" });
    const sheet = sheetOf(await workbook.toUint8Array());
    // Title row 1, header row 2, body rows 3 to 5, summary row 6. `sku` keeps its warning;
    // `phone` holds "0612"; `name` and the number column hold no numeric text.
    expect(sheet).toContain(
      '<ignoredErrors><ignoredError sqref="B3:B5 D3:D5" numberStoredAsText="1"/></ignoredErrors>',
    );
  });

  it("writes nothing when no text looks like a number, or the table is empty", async () => {
    const workbook = createWorkbook();
    workbook
      .sheet("S")
      .table("t", { schema, rows: [{ ...customers[1]!, postcode: "2A004", phone: "x" }] });
    workbook.sheet("Empty").table("t", { schema, rows: [] });
    const entries = unzipWorkbookEntries(await workbook.toUint8Array());
    expect(readWorkbookEntry(entries, "xl/worksheets/sheet1.xml")).not.toContain("ignoredError");
    expect(readWorkbookEntry(entries, "xl/worksheets/sheet2.xml")).not.toContain("ignoredError");
  });

  it("writes the ranges of every table on the sheet, before drawings and table parts", async () => {
    const tableSchema = createExcelSchema<Customer>({ mode: "excel-table" })
      .column("name", { accessor: "name" })
      .column("postcode", { accessor: "postcode" })
      .build();
    const workbook = createWorkbook();
    workbook
      .sheet("S", { tablesPerRow: 2, protection: { password: "x" }, rightToLeft: true })
      .table("report", { schema, rows: customers })
      .table("native", { schema: tableSchema, rows: customers, name: "Native" });
    const sheet = sheetOf(await workbook.toUint8Array());
    expect(sheet).toContain('<ignoredError sqref="B2:B4 D2:D4 H2:H4" numberStoredAsText="1"/>');
    expect(sheet.indexOf("<ignoredErrors>")).toBeLessThan(sheet.indexOf("<tableParts"));
  });

  it("collects the columns while streaming and writes the ranges at the end", async () => {
    const sink = new MemoryWorkbookSink();
    const stream = Internal.StreamWorkbookBuilder.create({
      sink,
      spoolFactory: new MemorySpoolFactory(),
    });
    const table = await stream.sheet("S").table("t", { schema });
    // The first batch has no numeric phone; the second does.
    await table.commit({ rows: customers.slice(0, 2) });
    await table.commit({ rows: customers.slice(2) });
    await stream.finish();
    const sheet = sheetOf(sink.toUint8Array());
    expect(sheet).toContain('<ignoredError sqref="B2:B4 D2:D4" numberStoredAsText="1"/>');
  });

  it("forgets the columns a failed batch found", async () => {
    const sink = new MemoryWorkbookSink();
    const stream = Internal.StreamWorkbookBuilder.create({
      sink,
      spoolFactory: new MemorySpoolFactory(),
    });
    const table = await stream.sheet("S").table("t", { schema });
    await table.commit({ rows: [{ ...customers[1]!, postcode: "2A004" }] });
    const failing = { ...customers[0]!, amount: new Date(Number.NaN) as unknown as number };
    await expect(table.commit({ rows: [customers[0]!, failing] })).rejects.toThrow();
    await stream.finish();
    expect(sheetOf(sink.toUint8Array())).not.toContain("ignoredError");
  });
});

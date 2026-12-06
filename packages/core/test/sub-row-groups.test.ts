import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { readWorkbookEntry, unzipWorkbookEntries } from "./support/xlsx";
import { expectWorksheetChildOrder, streamWorkbookBytes } from "./support/ooxml-order";

type Order = { id: string; lines: Array<{ sku: string; qty: number }> };

const orders: Order[] = [
  {
    id: "A",
    lines: [
      { sku: "S1", qty: 1 },
      { sku: "S2", qty: 2 },
      { sku: "S3", qty: 3 },
    ],
  },
  { id: "B", lines: [{ sku: "S4", qty: 4 }] },
  {
    id: "C",
    lines: [
      { sku: "S5", qty: 5 },
      { sku: "S6", qty: 6 },
    ],
  },
];

const schema = createExcelSchema<Order>()
  .column("id", { accessor: "id" })
  .column("sku", { accessor: (row) => row.lines.map((line) => line.sku) })
  .column("qty", { accessor: (row) => row.lines.map((line) => line.qty) })
  .build();

const rowTags = (sheet: string) =>
  [...sheet.matchAll(/<row [^>]*>/g)].map((match) => match[0].replace(/ ht="[^"]+"/, ""));

// Title on row 1, header on row 2, records from row 3. Order A spans 3-5, B is 6, C spans 7-8.
const collapsedRows = [
  '<row r="1" customHeight="1">',
  '<row r="2" customHeight="1">',
  '<row r="3" customHeight="1" collapsed="1">',
  '<row r="4" customHeight="1" hidden="1" outlineLevel="1">',
  '<row r="5" customHeight="1" hidden="1" outlineLevel="1">',
  '<row r="6" customHeight="1">',
  '<row r="7" customHeight="1" collapsed="1">',
  '<row r="8" customHeight="1" hidden="1" outlineLevel="1">',
];

function expectGrouped(sheet: string, rows: string[]) {
  expectWorksheetChildOrder(sheet);
  expect(sheet).toContain('<sheetPr><outlinePr summaryBelow="0"/></sheetPr>');
  expect(sheet).toMatch(/<sheetFormatPr defaultRowHeight="[^"]+" outlineLevelRow="1"\/>/);
  expect(rowTags(sheet).slice(0, rows.length)).toEqual(rows);
}

describe("grouped sub-rows", () => {
  it("groups each record's sub-rows under its first row (buffered)", () => {
    const entries = unzipWorkbookEntries(
      createWorkbook()
        .sheet("Orders")
        .table("orders", {
          title: "Orders",
          schema,
          rows: orders,
          groupSubRows: { collapsed: true },
        })
        .toUint8ArraySync(),
    );
    expectGrouped(readWorkbookEntry(entries, "xl/worksheets/sheet1.xml"), collapsedRows);
  });

  it("leaves groups open with groupSubRows: true", () => {
    const sheet = readWorkbookEntry(
      unzipWorkbookEntries(
        createWorkbook()
          .sheet("Orders")
          .table("orders", { schema, rows: orders, groupSubRows: true })
          .toUint8ArraySync(),
      ),
      "xl/worksheets/sheet1.xml",
    );
    expect(rowTags(sheet).slice(1, 4)).toEqual([
      '<row r="2" customHeight="1">',
      '<row r="3" customHeight="1" outlineLevel="1">',
      '<row r="4" customHeight="1" outlineLevel="1">',
    ]);
  });

  it("keeps the outline when streamed rows move under a title (stream)", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook
      .sheet("Orders")
      .table("orders", { title: "Orders", schema, groupSubRows: { collapsed: true } });
    await table.commit({ rows: orders.slice(0, 2) });
    await table.commit({ rows: orders.slice(2) });
    const entries = unzipWorkbookEntries(await streamWorkbookBytes(workbook));
    expectGrouped(readWorkbookEntry(entries, "xl/worksheets/sheet1.xml"), collapsedRows);
  });

  it("rejects a grouped table that shares sheet rows with another table", async () => {
    const message =
      "Table 'grouped' on sheet 'Orders' groups its sub-rows, but table 'plain' sits beside it on the same rows";
    expect(() =>
      createWorkbook()
        .sheet("Orders", { tablesPerRow: 2 })
        .table("grouped", { schema, rows: orders, groupSubRows: true })
        .table("plain", { schema, rows: orders })
        .toUint8ArraySync(),
    ).toThrow(message);

    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("Orders", { tablesPerRow: 2 });
    const grouped = await sheet.table("grouped", { schema, groupSubRows: { collapsed: true } });
    const plain = await sheet.table("plain", { schema });
    await grouped.commit({ rows: orders });
    await plain.commit({ rows: orders });
    await expect(streamWorkbookBytes(workbook)).rejects.toThrow(message);
  });

  it("allows grouped and plain tables stacked on one sheet (buffered and stream)", async () => {
    const buffered = readWorkbookEntry(
      unzipWorkbookEntries(
        createWorkbook()
          .sheet("Orders")
          .table("grouped", {
            title: "Orders",
            schema,
            rows: orders,
            groupSubRows: { collapsed: true },
          })
          .table("plain", { schema, rows: orders })
          .toUint8ArraySync(),
      ),
      "xl/worksheets/sheet1.xml",
    );
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("Orders");
    const grouped = await sheet.table("grouped", {
      title: "Orders",
      schema,
      groupSubRows: { collapsed: true },
    });
    const plain = await sheet.table("plain", { schema });
    await grouped.commit({ rows: orders });
    await plain.commit({ rows: orders });
    const streamed = readWorkbookEntry(
      unzipWorkbookEntries(await streamWorkbookBytes(workbook)),
      "xl/worksheets/sheet1.xml",
    );
    for (const written of [buffered, streamed]) {
      expectGrouped(written, collapsedRows);
      // The plain table starts after a one-row gap, on row 10: none of its rows are grouped.
      expect(rowTags(written).slice(8)).not.toContainEqual(expect.stringContaining("outlineLevel"));
    }
  });

  it("writes no outline for tables that do not ask for it", () => {
    const sheet = readWorkbookEntry(
      unzipWorkbookEntries(
        createWorkbook()
          .sheet("Orders")
          .table("orders", { schema, rows: orders })
          .toUint8ArraySync(),
      ),
      "xl/worksheets/sheet1.xml",
    );
    expect(sheet).not.toContain("outline");
    expect(sheet).not.toContain("<sheetPr");
  });

  it("is a report-table option only", () => {
    const tableSchema = createExcelSchema<{ id: string }>({ mode: "excel-table" })
      .column("id", { accessor: "id" })
      .build();
    createWorkbook()
      .sheet("T")
      // @ts-expect-error native Excel tables do not take groupSubRows
      .table("t", { schema: tableSchema, rows: [], groupSubRows: true });
  });
});

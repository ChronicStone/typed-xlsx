import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import type { WorkbookFormulaValues } from "../src";
import * as Internal from "../src/index-internal";
import { MemorySpoolFactory, MemoryWorkbookSink } from "./helpers";
import { readWorkbookEntry, unzipWorkbookEntries } from "./support/xlsx";

/**
 * Report formulas store the value typed-xlsx computes, so previews and value readers (pandas,
 * openpyxl `data_only=True`) see numbers instead of empty cells. Both builders must agree.
 */

type Line = { sku: string; qty: number | null; price: number; due: Date; label: string };

const schema = createExcelSchema<Line>()
  .column("sku", { header: "SKU", accessor: "sku", summary: (s) => [s.label("Total")] })
  .column("qty", {
    header: "Qty",
    accessor: "qty",
    summary: (s) => [
      s.formula("sum"),
      s.formula(({ column, fx }) => fx.round(column.cells().average(), 2)),
      s.formula("count"),
    ],
  })
  .column("price", { header: "Price", accessor: "price" })
  .column("due", { header: "Due", accessor: "due", format: "yyyy-mm-dd" })
  .column("label", { header: "Label", accessor: "label" })
  .column("net", {
    header: "Net",
    formula: ({ refs }) => refs.column("qty").mul(refs.column("price")),
    summary: (s) => [
      s.formula("sum"),
      s.formula(({ column }) => column.rows().sum((row) => row.cells().sum())),
      s.formula("max"),
    ],
  })
  .column("ratio", {
    header: "Ratio",
    formula: ({ refs }) => refs.column("price").div(refs.column("qty")),
    summary: (s) => [s.formula("sum"), s.formula("count"), s.formula("average")],
  })
  .column("big", {
    header: "Big",
    formula: ({ refs, fx }) => fx.if(refs.column("qty").gt(2), true, false),
  })
  .column("name", { header: "Name", formula: ({ refs, fx }) => fx.upper(refs.column("label")) })
  .column("next", {
    header: "Next",
    formula: ({ refs, fx }) => fx.eoMonth(refs.column("due"), 1),
    format: "yyyy-mm-dd",
  })
  .column("sign", {
    header: "Sign",
    formula: ({ refs, fx }) => fx.call("SIGN", refs.column("qty")),
  })
  .column("ofSign", { header: "Of sign", formula: ({ refs }) => refs.column("sign").add(1) })
  .build();

const rows: Line[] = [
  { sku: "A", qty: 3, price: 2.5, due: new Date(Date.UTC(2024, 0, 31)), label: "ada" },
  { sku: "B", qty: 0, price: 4, due: new Date(Date.UTC(2024, 1, 15)), label: "bob" },
  { sku: "C", qty: null, price: 1.25, due: new Date(Date.UTC(2024, 2, 1)), label: "cy" },
];

type Cell = { t?: string; f: string; v?: string };

/** Formula cells by reference: their type attribute, formula and stored value. */
function formulaCells(xml: string) {
  const cells = new Map<string, Cell>();
  for (const match of xml.matchAll(
    /<c r="([A-Z]+\d+)"([^>]*)><f>([^<]*)<\/f>(?:<v>([^<]*)<\/v>)?<\/c>/g,
  )) {
    const t = /\bt="([^"]+)"/.exec(match[2]!)?.[1];
    cells.set(match[1]!, {
      ...(t ? { t } : {}),
      f: match[3]!,
      ...(match[4] ? { v: match[4] } : {}),
    });
  }
  return cells;
}

function bufferedSheet(formulaValues?: WorkbookFormulaValues, tableRows = rows) {
  const workbook = createWorkbook(formulaValues ? { formulaValues } : {});
  workbook.sheet("S").table("t", { schema, rows: tableRows });
  return readWorkbookEntry(
    unzipWorkbookEntries(workbook.toUint8ArraySync()),
    "xl/worksheets/sheet1.xml",
  );
}

async function streamSheet(formulaValues?: WorkbookFormulaValues, batches: Line[][] = [rows]) {
  const workbook = createWorkbookStream({
    tempStorage: "memory",
    ...(formulaValues ? { formulaValues } : {}),
  });
  const table = await workbook.sheet("S").table("t", { schema });
  for (const batch of batches) await table.commit({ rows: batch });
  const bytes = new Uint8Array(await new Response(workbook.toReadableStream()).arrayBuffer());
  return readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/worksheets/sheet1.xml");
}

const valueOf = (cells: Map<string, Cell>, ref: string) => {
  const cell = cells.get(ref);
  if (!cell) throw new Error(`no formula cell ${ref}`);
  return cell.t ? `${cell.t}:${cell.v ?? ""}` : cell.v;
};

describe.each([
  ["buffered", async (option?: WorkbookFormulaValues) => bufferedSheet(option)],
  ["stream", async (option?: WorkbookFormulaValues) => streamSheet(option)],
])("stored formula values in report mode (%s)", (_name, build) => {
  it("stores numbers, errors, booleans, text and dates by default", async () => {
    const cells = formulaCells(await build());
    // Columns: F net, G ratio, H big, I name, J next, K sign, L of sign. Rows 2-4 are the body.
    expect(["F2", "F3", "F4"].map((ref) => valueOf(cells, ref))).toEqual(["7.5", "0", "0"]);
    // 4/0 and 1.25/blank are #DIV/0! in Excel; written as error cells.
    expect(["G2", "G3", "G4"].map((ref) => valueOf(cells, ref))).toEqual([
      String(2.5 / 3),
      "e:#DIV/0!",
      "e:#DIV/0!",
    ]);
    expect(["H2", "H3", "H4"].map((ref) => valueOf(cells, ref))).toEqual(["b:1", "b:0", "b:0"]);
    expect(["I2", "I3"].map((ref) => valueOf(cells, ref))).toEqual(["str:ADA", "str:BOB"]);
    // EOMONTH(2024-01-31, 1) = 2024-02-29, EOMONTH(2024-02-15, 1) = 2024-03-31: date serials.
    expect(["J2", "J3"].map((ref) => valueOf(cells, ref))).toEqual(["45351", "45382"]);
    // fx.call is left to Excel, and so is anything that reads it.
    expect(["K2", "L2"].map((ref) => valueOf(cells, ref))).toEqual([undefined, undefined]);
  });

  it("stores summary formula values over the column, and none for row-aware summaries", async () => {
    const cells = formulaCells(await build());
    // Summary rows 5-7. Qty is [3, 0, blank]: SUM 3, ROUND(AVERAGE, 2) 1.5, COUNT 2.
    expect(cells.get("B5")).toEqual({ f: "SUM(B2:B4)", v: "3" });
    expect(cells.get("B6")).toEqual({ f: "ROUND(AVERAGE(B2:B4),2)", v: "1.5" });
    expect(cells.get("B7")).toEqual({ f: "COUNT(B2:B4)", v: "2" });
    expect(valueOf(cells, "F5")).toBe("7.5");
    expect(valueOf(cells, "F6")).toBeUndefined();
    expect(valueOf(cells, "F7")).toBe("7.5");
    // A range holding #DIV/0! sums to #DIV/0!; COUNT skips errors.
    expect(valueOf(cells, "G5")).toBe("e:#DIV/0!");
    expect(valueOf(cells, "G6")).toBe("1");
    expect(valueOf(cells, "G7")).toBe("e:#DIV/0!");
  });

  it('stores no report values with formulaValues: "excel-table"', async () => {
    const xml = await build("excel-table");
    const cells = formulaCells(xml);
    expect(cells.size).toBeGreaterThan(20);
    expect([...cells.values()].filter((cell) => cell.v !== undefined)).toEqual([]);
  });
});

describe("stored formula values: builders and edge cases", () => {
  it("stores the same values from both builders, also across batches", async () => {
    const buffered = formulaCells(bufferedSheet());
    expect(formulaCells(await streamSheet(undefined, [rows]))).toEqual(buffered);
    expect(formulaCells(await streamSheet(undefined, [rows.slice(0, 1), rows.slice(1)]))).toEqual(
      buffered,
    );
  });

  it("stores no summary value for a table without rows", async () => {
    const cells = formulaCells(bufferedSheet(undefined, []));
    expect([...cells.values()].filter((cell) => cell.v !== undefined)).toEqual([]);
    const streamed = formulaCells(await streamSheet(undefined, []));
    expect([...streamed.values()].filter((cell) => cell.v !== undefined)).toEqual([]);
  });

  it("forgets the summary values of a stream batch that throws", async () => {
    const sink = new MemoryWorkbookSink();
    const workbook = Internal.StreamWorkbookBuilder.create({
      sink,
      spoolFactory: new MemorySpoolFactory(),
    });
    const table = await workbook.sheet("S").table("t", { schema });
    const bad = { ...rows[1]!, due: new Date(Number.NaN) };
    await expect(table.commit({ rows: [rows[0]!, bad] })).rejects.toThrow(/invalid Date/);
    await table.commit({ rows });
    await workbook.finish();
    const xml = unzipWorkbookEntries(sink.toUint8Array()).get("xl/worksheets/sheet1.xml")!;
    expect(formulaCells(xml)).toEqual(formulaCells(bufferedSheet()));
  });
});

describe("stored formula values: column order", () => {
  type Order = { qty: number; price: number };
  // The formula sits left of the column it reads, which is planned after it. Types only offer
  // columns declared before, so this takes a cast (or plain JavaScript, or a column set).
  const leftOfInput = createExcelSchema<Order>()
    .column("qty", { header: "Qty", accessor: "qty" })
    .column("total", {
      header: "Total",
      formula: ({ refs }) => refs.column("qty").mul(refs.column("price" as "qty")),
    })
    .column("price", { header: "Price", accessor: "price" })
    .build();
  const tableSchema = createExcelSchema<Order>({ mode: "excel-table" })
    .column("qty", { header: "Qty", accessor: "qty" })
    .column("total", {
      header: "Total",
      formula: ({ refs }) => refs.column("qty").mul(refs.column("price" as "qty")),
    })
    .column("price", { header: "Price", accessor: "price" })
    .build();

  it.each([
    ["report", leftOfInput],
    ["excel-table", tableSchema],
  ])("never stores a value computed from a column not planned yet (%s)", async (_mode, ordered) => {
    const buffered = createWorkbook();
    buffered
      .sheet("S")
      .table("t", { schema: ordered as typeof leftOfInput, rows: [{ qty: 3, price: 2 }] });
    const stream = createWorkbookStream({ tempStorage: "memory" });
    const table = await stream.sheet("S").table("t", { schema: ordered as typeof leftOfInput });
    await table.commit({ rows: [{ qty: 3, price: 2 }] });
    for (const bytes of [
      buffered.toUint8ArraySync(),
      new Uint8Array(await new Response(stream.toReadableStream()).arrayBuffer()),
    ]) {
      const xml = readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/worksheets/sheet1.xml");
      const cell = /<c r="B2"[^>]*><f>[^<]*<\/f>(?:<v>([^<]*)<\/v>)?<\/c>/.exec(xml);
      expect(cell).not.toBeNull();
      expect(cell![1]).toBeUndefined();
    }
  });
});

describe("stored values of numeric text", () => {
  type Code = { code: string };
  const codeSchema = createExcelSchema<Code>()
    .column("code", { accessor: "code" })
    .column("plus", { formula: ({ refs }) => refs.column("code").add(0) })
    .build();
  // Excel reads text as a number to 15 significant digits, so longer text has no certain value.
  const codes = ["123456789012345", "12345678901234567", "0.000000000000012345", "1.5e3"];

  it.each(["buffered", "stream"] as const)(
    "stores only what Excel reads exactly (%s)",
    async (writer) => {
      let xml: string;
      if (writer === "buffered") {
        const workbook = createWorkbook();
        workbook
          .sheet("S")
          .table("t", { schema: codeSchema, rows: codes.map((code) => ({ code })) });
        xml = readWorkbookEntry(
          unzipWorkbookEntries(workbook.toUint8ArraySync()),
          "xl/worksheets/sheet1.xml",
        );
      } else {
        const workbook = createWorkbookStream({ tempStorage: "memory" });
        const table = await workbook.sheet("S").table("t", { schema: codeSchema });
        await table.commit({ rows: codes.map((code) => ({ code })) });
        const bytes = new Uint8Array(await new Response(workbook.toReadableStream()).arrayBuffer());
        xml = readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/worksheets/sheet1.xml");
      }
      const cells = formulaCells(xml);
      expect(["B2", "B3", "B4", "B5"].map((ref) => cells.get(ref)?.v)).toEqual([
        "123456789012345",
        undefined,
        "1.2345e-14",
        "1500",
      ]);
    },
  );
});

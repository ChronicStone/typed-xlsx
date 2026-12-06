import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { r: string; u: number };
const rows: Row[] = [
  { r: "N", u: 3 },
  { r: "S", u: 5 },
  { r: "N", u: 2 },
];
const schema = createExcelSchema<Row>()
  .column("r", { header: "Region", accessor: "r", summary: (s) => [s.label("Average")] })
  .column("u", { header: "Units", accessor: "u", summary: (s) => [s.formula("average")] })
  .build();

function columnWidths(bytes: Uint8Array) {
  const xml = unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!;
  return [...xml.matchAll(/<col min="(\d+)" max="\d+" width="([\d.]+)"/g)].map((m) => Number(m[2]));
}

// Excel shows a General number with up to 11 characters (3.333333333); bold text and the
// padding indent of a summary cell take more room still.
const AVERAGE_WIDTH = 11 + 1 + 2;

describe("summary cells count in the column width", () => {
  it("buffered", () => {
    const bytes = createWorkbook().sheet("S").table("t", { schema, rows }).toUint8ArraySync();
    expect(columnWidths(bytes)[1]).toBeGreaterThanOrEqual(AVERAGE_WIDTH);
  });

  it("stream", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook.sheet("S").table("t", { schema });
    await table.commit({ rows });
    const sink = new MemoryWorkbookSink();
    await workbook.pipeTo(
      new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
    );
    expect(columnWidths(sink.toUint8Array())[1]).toBeGreaterThanOrEqual(AVERAGE_WIDTH);
  });

  it("leaves a fixed width alone", () => {
    const fixed = createExcelSchema<Row>()
      .column("u", { accessor: "u", width: 6, summary: (s) => [s.formula("average")] })
      .build();
    const bytes = createWorkbook()
      .sheet("S")
      .table("t", { schema: fixed, rows })
      .toUint8ArraySync();
    expect(columnWidths(bytes)[0]).toBe(11);
  });
});

describe("Excel table totals cells count in the column width", () => {
  it("buffered", () => {
    const table = createExcelSchema<Row>({ mode: "excel-table" })
      .column("r", { header: "Region", accessor: "r", totalsRow: { label: "Average" } })
      .column("u", { header: "Units", accessor: "u", totalsRow: { function: "average" } })
      .build();
    const bytes = createWorkbook()
      .sheet("S")
      .table("orders", { schema: table, rows, totalsRow: true })
      .toUint8ArraySync();
    expect(columnWidths(bytes)[1]).toBeGreaterThanOrEqual(AVERAGE_WIDTH);
  });
});

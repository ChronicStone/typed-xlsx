import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { revenue: number; units: number; fallback: number };

const reportSchema = createExcelSchema<Row>()
  .column("revenue", { accessor: "revenue" })
  .column("units", { accessor: "units" })
  .column("fallback", { accessor: "fallback" })
  .column("byColumn", {
    formula: ({ refs, fx }) =>
      fx.safeDiv(refs.column("revenue"), refs.column("units"), refs.column("fallback")),
  })
  .column("byExpression", {
    formula: ({ refs, fx }) =>
      fx.safeDiv(refs.column("revenue"), refs.column("units"), refs.column("fallback").mul(2)),
  })
  .build();

const tableSchema = createExcelSchema<Row>({ mode: "excel-table" })
  .column("revenue", { accessor: "revenue" })
  .column("units", { accessor: "units" })
  .column("fallback", { accessor: "fallback" })
  .column("byColumn", {
    formula: ({ refs, fx }) =>
      fx.safeDiv(refs.column("revenue"), refs.column("units"), refs.column("fallback")),
  })
  .build();

const rows: Row[] = [{ revenue: 100, units: 0, fallback: 7 }];

const sheetXml = (bytes: Uint8Array) =>
  unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!;

async function streamXml(
  build: (workbook: ReturnType<typeof createWorkbookStream>) => Promise<void>,
) {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  await build(workbook);
  const sink = new MemoryWorkbookSink();
  await workbook.pipeTo(
    new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
  );
  return sheetXml(sink.toUint8Array());
}

describe("fx.safeDiv with an operand as fallback", () => {
  it("uses the column or expression as the fallback (buffered)", () => {
    const xml = sheetXml(
      createWorkbook().sheet("S").table("t", { schema: reportSchema, rows }).toUint8ArraySync(),
    );
    expect(xml).toContain("<f>IF((B2&lt;&gt;0),(A2/B2),C2)</f>");
    expect(xml).toContain("<f>IF((B2&lt;&gt;0),(A2/B2),(C2*2))</f>");
  });

  it("uses the column or expression as the fallback (stream)", async () => {
    const xml = await streamXml(async (workbook) => {
      const table = await workbook.sheet("S").table("t", { schema: reportSchema });
      await table.commit({ rows });
    });
    expect(xml).toContain("<f>IF((B2&lt;&gt;0),(A2/B2),C2)</f>");
    expect(xml).toContain("<f>IF((B2&lt;&gt;0),(A2/B2),(C2*2))</f>");
  });

  it("caches the fallback column's value in excel-table mode", async () => {
    const buffered = sheetXml(
      createWorkbook().sheet("S").table("t", { schema: tableSchema, rows }).toUint8ArraySync(),
    );
    const streamed = await streamXml(async (workbook) => {
      const table = await workbook.sheet("S").table("t", { schema: tableSchema });
      await table.commit({ rows });
    });
    for (const xml of [buffered, streamed]) {
      expect(xml).toContain(
        "<f>IF((t[[#This Row],[Units]]&lt;&gt;0),(t[[#This Row],[Revenue]]/t[[#This Row],[Units]]),t[[#This Row],[Fallback]])</f><v>7</v>",
      );
    }
  });
});

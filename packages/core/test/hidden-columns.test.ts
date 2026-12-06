import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { id: number; cost: number; margin: number; note: string };

const schema = createExcelSchema<Row>()
  .column("id", { accessor: "id" })
  .column("cost", { accessor: "cost", hidden: true })
  .group("internal", { header: "Internal", hidden: true }, (group) =>
    group.column("margin", { accessor: "margin" }).column("note", { accessor: "note" }),
  )
  .build();
const rows: Row[] = [{ id: 1, cost: 2, margin: 3, note: "n" }];

function cols(sheetXml: string) {
  return [...sheetXml.matchAll(/<col [^>]*\/>/g)].map((match) => match[0]);
}

describe("hidden columns", () => {
  it("writes hidden columns and every column of a hidden group (buffered)", () => {
    const bytes = createWorkbook().sheet("S").table("t", { schema, rows }).toUint8ArraySync();
    const sheet = unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!;
    const hidden = cols(sheet).map((col) => col.includes('hidden="1"'));
    expect(hidden).toEqual([false, true, true, true]);
    // The data is still written, so formulas and filters see it.
    expect(sheet).toContain("<v>2</v>");
  });

  it("writes the same columns from the stream builder", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook.sheet("S").table("t", { schema });
    await table.commit({ rows });
    const sink = new MemoryWorkbookSink();
    await workbook.pipeTo(
      new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
    );
    const sheet = unzipWorkbookEntries(sink.toUint8Array()).get("xl/worksheets/sheet1.xml")!;
    const buffered = unzipWorkbookEntries(
      createWorkbook().sheet("S").table("t", { schema, rows }).toUint8ArraySync(),
    ).get("xl/worksheets/sheet1.xml")!;
    expect(cols(sheet)).toEqual(cols(buffered));
  });

  it("keeps a shared column visible when another table on the sheet shows it", () => {
    const visible = createExcelSchema<Row>()
      .column("id", { accessor: "id" })
      .column("cost", { accessor: "cost" })
      .build();
    const bytes = createWorkbook()
      .sheet("S")
      .table("hiddenCost", { schema, rows })
      .table("visibleCost", { schema: visible, rows })
      .toUint8ArraySync();
    const sheet = unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!;
    expect(cols(sheet)[1]).not.toContain("hidden");
  });
});

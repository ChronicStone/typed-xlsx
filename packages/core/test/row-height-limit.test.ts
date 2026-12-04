import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { note: string };

const schema = createExcelSchema<Row>()
  .column("note", { accessor: "note", style: { alignment: { wrapText: true } } })
  .build();

const longNote = Array.from({ length: 900 }, (_, index) => `line ${index + 1}`).join("\n");

function rowHeights(bytes: Uint8Array) {
  const xml = unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!;
  return [...xml.matchAll(/<row r="(\d+)"[^>]*\bht="([^"]+)"/g)].map((match) => ({
    row: Number(match[1]),
    ht: Number(match[2]),
  }));
}

async function streamed(
  build: (workbook: ReturnType<typeof createWorkbookStream>) => Promise<void>,
) {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  await build(workbook);
  const sink = new MemoryWorkbookSink();
  await workbook.pipeTo(
    new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
  );
  return sink.toUint8Array();
}

describe("row height limit", () => {
  it("caps rows at Excel's 409 points in both builders", async () => {
    const rows = [{ note: longNote }, { note: "short" }];
    const buffered = createWorkbook()
      .sheet("Notes")
      .table("notes", { schema, rows, title: "Notes" })
      .toUint8Array();
    const stream = await streamed(async (workbook) => {
      const table = await workbook.sheet("Notes").table("notes", { schema, title: "Notes" });
      await table.commit({ rows });
    });

    for (const bytes of [buffered, stream]) {
      const heights = rowHeights(bytes);
      expect(Math.max(...heights.map((row) => row.ht))).toBe(409);
      expect(heights.find((row) => row.row === 3)?.ht).toBe(409);
    }
    expect(rowHeights(stream)).toEqual(rowHeights(buffered));
  });

  it("caps a table's rowHeight default at 409 points", async () => {
    const rows = [{ note: "a" }];
    const defaults = { rowHeight: 600 };
    const buffered = createWorkbook()
      .sheet("Notes")
      .table("notes", { schema, rows, defaults })
      .toUint8Array();
    const stream = await streamed(async (workbook) => {
      const table = await workbook.sheet("Notes").table("notes", { schema, defaults });
      await table.commit({ rows });
    });

    for (const bytes of [buffered, stream]) {
      expect(rowHeights(bytes).find((row) => row.row === 2)?.ht).toBe(409);
    }
  });
});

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
      .toUint8ArraySync();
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
      .toUint8ArraySync();
    const stream = await streamed(async (workbook) => {
      const table = await workbook.sheet("Notes").table("notes", { schema, defaults });
      await table.commit({ rows });
    });

    for (const bytes of [buffered, stream]) {
      expect(rowHeights(bytes).find((row) => row.row === 2)?.ht).toBe(409);
    }
  });
});

describe("side-by-side row heights", () => {
  type Item = { name: string; qty: number };
  const notes = createExcelSchema<Row>()
    .column("note", { accessor: "note", style: { alignment: { wrapText: true } } })
    .build();
  const items = createExcelSchema<Item>()
    .column("name", { accessor: "name" })
    .column("qty", { accessor: "qty", summary: (s) => [s.formula("sum")] })
    .build();
  const threeLines = "one\ntwo\nthree";

  async function both(
    left: { rows: Row[]; title?: string },
    right: { rows: Item[]; title?: string },
  ) {
    const buffered = createWorkbook()
      .sheet("S", { tablesPerRow: 2 })
      .table("notes", { schema: notes, ...left })
      .table("items", { schema: items, ...right })
      .toUint8ArraySync();
    const stream = await streamed(async (workbook) => {
      const sheet = workbook.sheet("S", { tablesPerRow: 2 });
      const notesTable = await sheet.table("notes", { schema: notes, title: left.title });
      const itemsTable = await sheet.table("items", { schema: items, title: right.title });
      await notesTable.commit({ rows: left.rows });
      await itemsTable.commit({ rows: right.rows });
    });
    return { buffered: rowHeights(buffered), stream: rowHeights(stream) };
  }

  it("keeps a tall body row beside a title and a header row in the buffered builder", async () => {
    // Row 2: a 3-line body row on the left, the header row of the titled table on the right.
    const { buffered, stream } = await both(
      { rows: [{ note: threeLines }] },
      { rows: [{ name: "a", qty: 1 }], title: "Items" },
    );
    expect(buffered.find((row) => row.row === 2)?.ht).toBe(90);
    expect(buffered).toEqual(stream);
  });

  it("keeps a tall body row beside a summary row in the buffered builder", async () => {
    // Row 3: a 3-line body row on the left, the summary row of the table on the right.
    const { buffered, stream } = await both(
      { rows: [{ note: "a" }, { note: threeLines }] },
      { rows: [{ name: "a", qty: 1 }] },
    );
    expect(buffered.find((row) => row.row === 3)?.ht).toBe(90);
    expect(buffered).toEqual(stream);
  });

  it("keeps tall body rows beside group header rows in the buffered builder", async () => {
    // Rows 2 and 3: 3-line body rows on the left, the group header and header rows on the right.
    const grouped = createExcelSchema<Item>()
      .group("item", { header: "Item" }, (group) =>
        group.column("name", { accessor: "name" }).column("qty", { accessor: "qty" }),
      )
      .build();
    const rows = [{ note: threeLines }, { note: threeLines }];
    const right = [{ name: "a", qty: 1 }];
    const buffered = createWorkbook()
      .sheet("S", { tablesPerRow: 2 })
      .table("left", { schema: notes, rows })
      .table("right", { schema: grouped, rows: right, title: "Items" })
      .toUint8ArraySync();
    const stream = await streamed(async (workbook) => {
      const sheet = workbook.sheet("S", { tablesPerRow: 2 });
      const leftTable = await sheet.table("left", { schema: notes });
      const rightTable = await sheet.table("right", { schema: grouped, title: "Items" });
      await leftTable.commit({ rows });
      await rightTable.commit({ rows: right });
    });
    expect(
      rowHeights(buffered)
        .filter((row) => row.ht === 90)
        .map((row) => row.row),
    ).toEqual([2, 3]);
    expect(rowHeights(buffered)).toEqual(rowHeights(stream));
  });

  it("keeps a tall body row beside an Excel table totals row in the buffered builder", async () => {
    const totals = createExcelSchema<Item>({ mode: "excel-table" })
      .column("name", { accessor: "name", totalsRow: { label: "Total" } })
      .column("qty", { accessor: "qty", totalsRow: { function: "sum" } })
      .build();
    // Row 3: a 3-line body row on the left, the totals row of the Excel table on the right.
    const rows = [{ note: "a" }, { note: threeLines }];
    const right = [{ name: "a", qty: 1 }];
    const buffered = createWorkbook()
      .sheet("S", { tablesPerRow: 2 })
      .table("left", { schema: notes, rows })
      .table("right", { schema: totals, rows: right, totalsRow: true } as never)
      .toUint8ArraySync();
    const stream = await streamed(async (workbook) => {
      const sheet = workbook.sheet("S", { tablesPerRow: 2 });
      const leftTable = await sheet.table("left", { schema: notes });
      const rightTable = await sheet.table("right", { schema: totals, totalsRow: true } as never);
      await leftTable.commit({ rows });
      await (rightTable as { commit(batch: { rows: Item[] }): Promise<void> }).commit({
        rows: right,
      });
    });
    expect(rowHeights(buffered).find((row) => row.row === 3)?.ht).toBe(90);
    expect(rowHeights(buffered)).toEqual(rowHeights(stream));
  });
});

describe("group header filler cells", () => {
  type Item = { sku: string; name: string; qty: number };
  const grouped = createExcelSchema<Item>()
    .column("sku", { accessor: "sku" })
    .group("item", { header: "Item" }, (group) =>
      group.column("name", { accessor: "name" }).column("qty", { accessor: "qty" }),
    )
    .build();
  const rows = [{ sku: "A-1", name: "a", qty: 1 }];

  it("writes the cell above an ungrouped header as a blank, styled cell in both builders", async () => {
    const buffered = createWorkbook()
      .sheet("S")
      .table("t", { schema: grouped, rows })
      .toUint8ArraySync();
    const stream = await streamed(async (workbook) => {
      const table = await workbook.sheet("S").table("t", { schema: grouped });
      await table.commit({ rows });
    });
    const fillerCell = (bytes: Uint8Array) =>
      unzipWorkbookEntries(bytes)
        .get("xl/worksheets/sheet1.xml")!
        .match(/<c r="A1"[^>]*?(\/>|>.*?<\/c>)/)?.[0];

    // Style ids are numbered in a different order by each builder; the cell holds no value in both.
    expect(fillerCell(buffered)).toMatch(/^<c r="A1" s="\d+"\/>$/);
    expect(fillerCell(stream)).toMatch(/^<c r="A1" s="\d+"\/>$/);
  });
});

describe("Excel table formula column widths", () => {
  type Line = { name: string; price: number; qty: number };
  const lineSchema = createExcelSchema<Line>({ mode: "excel-table" })
    .column("name", { accessor: "name" })
    .column("price", { accessor: "price" })
    .column("qty", { accessor: "qty" })
    .column("total", { formula: ({ refs }) => refs.column("price").mul(refs.column("qty")) })
    .column("label", { formula: ({ refs, fx }) => fx.concat(refs.column("name"), " (each)") })
    .build();
  const rows = [
    { name: "Widget", price: 9.5, qty: 3 },
    { name: "Gadget with a long name", price: 1200.125, qty: 7 },
  ];

  it("sizes formula columns from their stored values in both builders", async () => {
    const buffered = createWorkbook()
      .sheet("S")
      .table("t", { schema: lineSchema, rows })
      .toUint8ArraySync();
    const stream = await streamed(async (workbook) => {
      const table = await workbook.sheet("S").table("t", { schema: lineSchema });
      await table.commit({ rows });
    });
    const widths = (bytes: Uint8Array) =>
      [
        ...unzipWorkbookEntries(bytes)
          .get("xl/worksheets/sheet1.xml")!
          .matchAll(/<col min="(\d+)"[^>]*width="([^"]+)"/g),
      ].map((match) => Number(match[2]));

    // "Gadget with a long name (each)" is 30 characters: wider than the 12 of an empty column.
    expect(widths(buffered)[4]).toBeGreaterThan(30);
    expect(widths(buffered)).toEqual(widths(stream));
  });
});

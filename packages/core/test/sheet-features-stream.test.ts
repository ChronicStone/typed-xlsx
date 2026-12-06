import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream, richText } from "../src";
import * as Internal from "../src/index-internal";
import { MemorySpoolFactory, MemoryWorkbookSink } from "./helpers";
import { readWorkbookEntry, unzipWorkbookEntries } from "./support/xlsx";
import { streamWorkbookBytes } from "./support/ooxml-order";

// Notes, rich text and grouped sub-rows on the stream writer's batch, spool and row-merge paths.

type Order = { id: string; lines: string[]; reviewer?: string; when?: Date };

const schema = createExcelSchema<Order>()
  .column("id", {
    accessor: "id",
    note: ({ row }) => (row.reviewer ? { text: `Checked ${row.id}`, author: row.reviewer } : ""),
  })
  .column("label", {
    accessor: "id",
    transform: ({ value }) => richText([{ text: value, font: { bold: true } }, " order"]),
  })
  .column("line", { accessor: "lines", note: ({ subRowIndex }) => (subRowIndex > 0 ? "more" : "") })
  .column("when", { accessor: ({ when }) => when ?? null })
  .build();

const order = (id: string, lines = [`${id}1`], reviewer?: string): Order => ({
  id,
  lines,
  reviewer,
});
const failing = (id: string): Order => ({ ...order(id), when: new Date(Number.NaN) });

const rowTags = (sheet: string) =>
  [...sheet.matchAll(/<row [^>]*>/g)].map((match) => match[0].replace(/ ht="[^"]+"/, ""));

type Batch = { rows: Order[]; fails?: boolean };

async function writeOrders(batches: Batch[]) {
  const sink = new MemoryWorkbookSink();
  const workbook = Internal.StreamWorkbookBuilder.create({
    sink,
    spoolFactory: new MemorySpoolFactory(),
  });
  const table = await workbook.sheet("Orders").table("orders", {
    schema,
    title: richText([{ text: "Orders", font: { bold: true } }]),
    groupSubRows: { collapsed: true },
  });
  for (const batch of batches) {
    const commit = table.commit({ rows: batch.rows });
    if (batch.fails) await expect(commit).rejects.toThrow(/invalid Date/);
    else await commit;
  }
  await workbook.finish();
  return unzipWorkbookEntries(sink.toUint8Array());
}

function expectSameParts(actual: Map<string, string>, expected: Map<string, string>) {
  expect([...actual.keys()].sort()).toEqual([...expected.keys()].sort());
  for (const [path, content] of expected) expect(actual.get(path), path).toBe(content);
}

describe("stream batch retries with notes, rich text and grouped sub-rows", () => {
  it("writes the same workbook after a batch that fails on its last row is retried", async () => {
    const first = [order("A", ["A1", "A2"], "Ops"), order("B")];
    const second = [order("C", ["C1", "C2", "C3"], "Finance"), order("D", ["D1"], "Ops")];

    const clean = await writeOrders([{ rows: first }, { rows: second }]);
    const retried = await writeOrders([
      { rows: first },
      { rows: [...second, failing("E")], fails: true },
      { rows: second },
    ]);

    expectSameParts(retried, clean);
    const sheet = readWorkbookEntry(clean, "xl/worksheets/sheet1.xml");
    expect(sheet).toContain('outlineLevel="1"');
    expect(readWorkbookEntry(clean, "xl/comments1.xml")).toContain("<author>Finance</author>");
  });

  it("drops the notes and authors of a failed batch that the retry does not have", async () => {
    const first = [order("A", ["A1"], "Finance")];
    const clean = await writeOrders([{ rows: first }, { rows: [order("B", ["B1"], "Ops")] }]);
    const retried = await writeOrders([
      { rows: first },
      { rows: [order("B", ["B1", "B2"], "Ghost"), failing("C")], fails: true },
      { rows: [order("B", ["B1"], "Ops")] },
    ]);

    expectSameParts(retried, clean);
    const comments = readWorkbookEntry(clean, "xl/comments1.xml");
    expect(comments).toContain("<author>Finance</author><author>Ops</author>");
    expect(comments).not.toContain("Ghost");
  });
  it("does not count the notes of a failed batch when sizing the VML drawing", async () => {
    // VML shape ids come in blocks of 1,024, so the failed batch's notes alone need a second block.
    const many = Array.from({ length: 1_100 }, (_, index) => order(`N${index}`, ["x"], "Ops"));
    const clean = await writeOrders([{ rows: [order("A", ["A1"], "Ops")] }]);
    const retried = await writeOrders([
      { rows: [...many, failing("Z")], fails: true },
      { rows: [order("A", ["A1"], "Ops")] },
    ]);

    expectSameParts(retried, clean);
  });
});

describe("grouped sub-rows on the stream row paths", () => {
  const plainSchema = createExcelSchema<{ region: string; amount: number }>()
    .column("region", { accessor: "region" })
    .column("amount", { accessor: "amount" })
    .build();
  const regions = [
    { region: "North", amount: 1 },
    { region: "South", amount: 2 },
  ];
  const orders = [order("A", ["A1", "A2", "A3"]), order("B"), order("C", ["C1", "C2"])];

  it("keeps the outline of a grouped table stacked below another one", async () => {
    const buffered = readWorkbookEntry(
      unzipWorkbookEntries(
        createWorkbook()
          .sheet("Orders")
          .table("regions", { schema: plainSchema, rows: regions })
          .table("orders", { schema, rows: orders, groupSubRows: { collapsed: true } })
          .toUint8ArraySync(),
      ),
      "xl/worksheets/sheet1.xml",
    );
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("Orders");
    const plain = await sheet.table("regions", { schema: plainSchema });
    const grouped = await sheet.table("orders", { schema, groupSubRows: { collapsed: true } });
    await plain.commit({ rows: regions });
    await grouped.commit({ rows: orders });
    const streamed = readWorkbookEntry(
      unzipWorkbookEntries(await streamWorkbookBytes(workbook)),
      "xl/worksheets/sheet1.xml",
    );

    expect(rowTags(streamed)).toEqual(rowTags(buffered));
    expect(streamed).toContain('hidden="1" outlineLevel="1"');
  });

  it("keeps the outline when a pivot beside the table makes the sheet merge rows", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const plain = await workbook.sheet("Regions").table("regions", { schema: plainSchema });
    const sheet = workbook.sheet("Orders");
    const grouped = await sheet.table("orders", { schema, groupSubRows: { collapsed: true } });
    sheet.pivot("byRegion", plain.pivot({ rows: ["region"], values: { amount: "sum" }, at: "H1" }));
    await plain.commit({ rows: regions });
    await grouped.commit({ rows: orders });
    const streamed = readWorkbookEntry(
      unzipWorkbookEntries(await streamWorkbookBytes(workbook)),
      "xl/worksheets/sheet2.xml",
    );

    // Header on row 1, order A spans rows 2-4, B is row 5, C spans rows 6-7.
    expect(rowTags(streamed).slice(0, 7)).toEqual([
      '<row r="1" customHeight="1">',
      '<row r="2" customHeight="1" collapsed="1">',
      '<row r="3" customHeight="1" hidden="1" outlineLevel="1">',
      '<row r="4" customHeight="1" hidden="1" outlineLevel="1">',
      '<row r="5" customHeight="1">',
      '<row r="6" customHeight="1" collapsed="1">',
      '<row r="7" customHeight="1" hidden="1" outlineLevel="1">',
    ]);
    expect(streamed).toMatch(/<c r="H1"/);
  });
});

describe("formulas over rich text", () => {
  // Excel table types keep rich text out, so only untyped input reaches the cached-value evaluator.
  it("cache the plain text of a rich text cell they read", () => {
    const tableSchema = createExcelSchema<{ id: string }>({ mode: "excel-table" })
      .column("label", {
        accessor: "id",
        transform: (({ value }: { value: string }) =>
          richText([{ text: value, font: { bold: true } }])) as never,
      })
      .column("copy", { formula: ({ refs }) => refs.column("label") })
      .build();
    const sheet = readWorkbookEntry(
      unzipWorkbookEntries(
        createWorkbook()
          .sheet("S")
          .table("t", { schema: tableSchema, rows: [{ id: "Lyon" }] })
          .toUint8ArraySync(),
      ),
      "xl/worksheets/sheet1.xml",
    );

    expect(sheet).toMatch(/<c r="B2"[^>]*t="str"[^>]*><f>[^<]*<\/f><v>Lyon<\/v><\/c>/);
  });
});

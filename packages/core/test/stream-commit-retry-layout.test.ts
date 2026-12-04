import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema } from "../src";
import * as Internal from "../src/index-internal";
import { MemorySpoolFactory, MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

type Line = { name: string; amounts: number[]; customer: { city: string }; when?: Date };

// `styledSchema` gives records with sub-rows a bold name, so a failed batch can register a style
// the retry does not need.
const styledSchema = createExcelSchema<Line>()
  .column("name", {
    accessor: "name",
    style: (line) => (line.amounts.length > 1 ? { font: { bold: true } } : {}),
  })
  .column("city", { accessor: "customer.city" })
  .column("amount", {
    accessor: (line) => line.amounts,
    summary: (s) => [
      s.formula("sum"),
      s.formula(({ column }) => column.rows().sum((row) => row.cells().average())),
      s.cell({
        init: () => 0,
        step: (acc: number, line) => acc + line.amounts.length,
        finalize: (acc) => acc,
      }),
    ],
  })
  .column("when", { accessor: ({ when }) => when ?? null })
  .build();

const line = (index: number, amounts: number[] = [index]): Line => ({
  name: `line-${index}`,
  amounts,
  customer: { city: `city-${index % 3}` },
});
const badLine = (index: number): Line => ({ ...line(index), when: new Date(Number.NaN) });

const single = (from: number, count: number) =>
  Array.from({ length: count }, (_, offset) => line(from + offset));

type Batch = { table: "left" | "right"; rows: Line[]; fails?: boolean };

async function write(batches: Batch[], schema = styledSchema) {
  const sink = new MemoryWorkbookSink();
  const workbook = Internal.StreamWorkbookBuilder.create({
    sink,
    spoolFactory: new MemorySpoolFactory(),
  });
  const sheet = workbook.sheet("Lines", { tablesPerRow: 2 });
  const tables = {
    left: await sheet.table("left", { schema, title: "Left lines" }),
    right: await sheet.table("right", { schema, title: "Right lines" }),
  };
  for (const batch of batches) {
    const commit = tables[batch.table].commit({ rows: batch.rows });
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

describe("stream commit retry in a titled side-by-side layout", () => {
  it("writes the same workbook after a batch that fails on its last row is retried", async () => {
    // The failed batch holds the table's first record with sub-rows, a new style and new shared
    // strings, so every piece of per-batch state is touched before the last row throws.
    const good = [line(4), line(5, [5, 50, 500]), line(6, [6, 60]), line(7)];
    const failing = [...good.slice(0, 3), badLine(7)];
    const right = [line(100, [1, 2]), line(101)];

    const clean = await write([
      { table: "left", rows: single(1, 3) },
      { table: "right", rows: right },
      { table: "left", rows: good },
    ]);
    const retried = await write([
      { table: "left", rows: single(1, 3) },
      { table: "right", rows: right },
      { table: "left", rows: failing, fails: true },
      { table: "left", rows: good },
    ]);

    expectSameParts(retried, clean);
    const sheet = clean.get("xl/worksheets/sheet1.xml")!;
    expect(sheet).toContain("SUM(AVERAGE(");
    expect(sheet).toContain("<mergeCell ");
  });

  it("registers a style again when the retry needs one the failed batch added", async () => {
    // The bold style the failed batch registered is dropped, so the retry must not reuse its id.
    const rows = [line(4, [4, 40]), line(5)];
    const clean = await write([{ table: "left", rows }]);
    const retried = await write([
      { table: "left", rows: [line(4, [4, 40]), badLine(5)], fails: true },
      { table: "left", rows },
    ]);

    expectSameParts(retried, clean);
  });

  it("writes the same workbook when the retry no longer has the failed batch's sub-rows", async () => {
    // The failed batch registered a bold style for its record with sub-rows; the retry drops it.
    const clean = await write([
      { table: "left", rows: single(1, 3) },
      { table: "left", rows: single(4, 3) },
      { table: "right", rows: single(100, 2) },
    ]);
    const retried = await write([
      { table: "left", rows: single(1, 3) },
      { table: "left", rows: [line(4, [4, 40, 400]), badLine(5)], fails: true },
      { table: "left", rows: single(4, 3) },
      { table: "right", rows: single(100, 2) },
    ]);

    expectSameParts(retried, clean);
  });
});

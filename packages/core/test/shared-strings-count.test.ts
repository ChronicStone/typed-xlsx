import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { name: string; team: string; tags: string[]; amount: number };

const schema = createExcelSchema<Row>()
  .group("person", { header: "Person" }, (group) =>
    group
      .column("name", { accessor: "name", summary: (s) => [s.label("Total")] })
      .column("team", { accessor: "team" }),
  )
  .column("tags", { accessor: "tags" })
  .column("amount", { accessor: "amount", summary: (s) => [s.formula("sum")] })
  .build();

const rows: Row[] = [
  { name: "Ada", team: "Core", tags: ["a", "b"], amount: 1 },
  { name: "Ada", team: "Core", tags: ["a"], amount: 2 },
];

function sharedStringCounts(bytes: Uint8Array) {
  const entries = unzipWorkbookEntries(bytes);
  const sst = entries.get("xl/sharedStrings.xml")!;
  const references = [...entries]
    .filter(([path]) => path.startsWith("xl/worksheets/sheet"))
    .reduce((total, [, xml]) => total + (xml.match(/ t="s"/g)?.length ?? 0), 0);
  return {
    count: Number(/count="(\d+)"/.exec(sst)![1]),
    uniqueCount: Number(/uniqueCount="(\d+)"/.exec(sst)![1]),
    items: sst.match(/<si>/g)!.length,
    references,
  };
}

describe("sharedStrings.xml counts", () => {
  it("counts every reference in count and distinct values in uniqueCount (buffered)", () => {
    const bytes = createWorkbook()
      .sheet("One")
      .table("t", { schema, rows, title: "Team report" })
      .sheet("Two")
      .table("t", { schema, rows })
      .toUint8ArraySync();
    const counts = sharedStringCounts(bytes);
    expect(counts.uniqueCount).toBe(counts.items);
    expect(counts.count).toBe(counts.references);
    expect(counts.count).toBeGreaterThan(counts.uniqueCount);
  });

  it("counts every reference in count and distinct values in uniqueCount (stream)", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory", strings: "shared" });
    const one = await workbook.sheet("One").table("t", { schema, title: "Team report" });
    await one.commit({ rows });
    await one.commit({ rows });
    const two = await workbook.sheet("Two").table("t", { schema });
    await two.commit({ rows });
    const sink = new MemoryWorkbookSink();
    await workbook.pipeTo(
      new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
    );
    const counts = sharedStringCounts(sink.toUint8Array());
    expect(counts.uniqueCount).toBe(counts.items);
    expect(counts.count).toBe(counts.references);
    expect(counts.count).toBeGreaterThan(counts.uniqueCount);
  });

  it("does not count references from a stream batch that failed", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory", strings: "shared" });
    const table = await workbook.sheet("One").table("t", { schema });
    await table.commit({ rows });
    await expect(
      table.commit({ rows: [rows[0]!, { ...rows[0]!, amount: Number.NaN }] }),
    ).rejects.toThrow();
    const sink = new MemoryWorkbookSink();
    await workbook.pipeTo(
      new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
    );
    const counts = sharedStringCounts(sink.toUint8Array());
    expect(counts.count).toBe(counts.references);
  });
});

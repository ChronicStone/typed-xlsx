import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbookStream } from "../src";
import { streamWorkbookBytes } from "./support/ooxml-order";
import * as Internal from "../src/index-internal";
import { MemorySheetSpool, MemorySpoolFactory, MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { id: number; label: string; when?: Date };

const schema = createExcelSchema<Row>()
  .column("id", {
    accessor: "id",
    summary: (s) => [
      s.cell({ init: () => 0, step: (acc: number, row) => acc + row.id, finalize: (acc) => acc }),
    ],
  })
  .column("label", { accessor: "label" })
  .column("when", { accessor: (row) => row.when ?? null })
  .build();

const row = (id: number, extra: Partial<Row> = {}): Row => ({ id, label: `label-${id}`, ...extra });
const badRow = (id: number): Row => row(id, { when: new Date(Number.NaN) });

async function createTable(spoolFactory = new MemorySpoolFactory()) {
  const sink = new MemoryWorkbookSink();
  const workbook = Internal.StreamWorkbookBuilder.create({ sink, spoolFactory });
  const table = await workbook.sheet("Rows").table("rows", { schema });
  return { sink, workbook, table };
}

function sheetXml(sink: MemoryWorkbookSink) {
  return unzipWorkbookEntries(sink.toUint8Array()).get("xl/worksheets/sheet1.xml")!;
}

function idCells(xml: string) {
  return [...xml.matchAll(/<c r="A(\d+)"[^>]*><v>([^<]*)<\/v><\/c>/g)].map((match) => match[2]);
}

describe("stream commit failures", () => {
  it("writes nothing from a batch that throws, so the batch can be retried", async () => {
    const { sink, workbook, table } = await createTable();

    await expect(table.commit({ rows: [row(1), badRow(2)] })).rejects.toThrow(/invalid Date/);
    await table.commit({ rows: [row(1), row(2)] });
    await workbook.finish();

    const xml = sheetXml(sink);
    // Header, rows 1 and 2, then the summary row (1 + 2 = 3). Row 1 is not written twice.
    expect(idCells(xml)).toEqual(["1", "2", "3"]);
    expect(xml).not.toContain('<row r="5"');
    expect(xml).toContain('<dimension ref="A1:C4"/>');
  });

  it("drops the shared strings a failed batch added", async () => {
    const { sink, workbook, table } = await createTable();

    await table.commit({ rows: [row(1)] });
    await expect(
      table.commit({ rows: [row(2, { label: "only-in-failed-batch" }), badRow(3)] }),
    ).rejects.toThrow(/invalid Date/);
    await workbook.finish();

    const sharedStrings = unzipWorkbookEntries(sink.toUint8Array()).get("xl/sharedStrings.xml")!;
    expect(sharedStrings).not.toContain("only-in-failed-batch");
    expect(sharedStrings).toContain("label-1");
  });

  it("makes the table and the workbook unusable after the spool fails, naming the cause", async () => {
    class FailingSpool extends MemorySheetSpool {
      override async append(chunk: Uint8Array) {
        if (this.chunks.length > 0) throw new Error("disk full");
        await super.append(chunk);
      }
    }
    const spoolFactory = new MemorySpoolFactory();
    spoolFactory.create = async (sheetName: string): Promise<MemorySheetSpool> => {
      const spool = new FailingSpool();
      spoolFactory.spools.set(sheetName, spool);
      return spool;
    };
    const { workbook, table } = await createTable(spoolFactory);

    await table.commit({ rows: [row(1)] });
    await expect(table.commit({ rows: [row(2)] })).rejects.toThrow("disk full");
    await expect(table.commit({ rows: [row(3)] })).rejects.toThrow(
      /table 'rows'.*earlier commit failed.*disk full/,
    );
    await expect(workbook.finish()).rejects.toThrow(/earlier commit failed.*disk full/);
  });

  it("keeps concurrent commits in call order", async () => {
    const { sink, workbook, table } = await createTable();
    const first = Array.from({ length: 2_000 }, (_, index) => row(index + 1));
    const second = Array.from({ length: 2_000 }, (_, index) => row(index + 2_001));

    await Promise.all([table.commit({ rows: first }), table.commit({ rows: second })]);
    await workbook.finish();

    const ids = idCells(sheetXml(sink)).slice(0, 4_000);
    expect(ids).toEqual(Array.from({ length: 4_000 }, (_, index) => String(index + 1)));
  });

  it("keeps reducers that change their accumulator in place out of a failed batch", async () => {
    type Totals = { sum: number; ids: number[] };
    const mutating = createExcelSchema<Row>()
      .column("id", {
        accessor: "id",
        summary: (s) => [
          s.cell({
            init: (): Totals => ({ sum: 0, ids: [] }),
            step: (acc: Totals, current) => {
              acc.sum += current.id;
              acc.ids.push(current.id);
              return acc;
            },
            finalize: (acc) => `${acc.sum}/${acc.ids.length}`,
          }),
        ],
      })
      .column("when", { accessor: (current) => current.when ?? null })
      .build();
    const sink = new MemoryWorkbookSink();
    const workbook = Internal.StreamWorkbookBuilder.create({
      sink,
      spoolFactory: new MemorySpoolFactory(),
      stringMode: "inline",
    });
    const table = await workbook.sheet("Rows").table("rows", { schema: mutating });

    await table.commit({ rows: [row(1)] });
    await expect(table.commit({ rows: [row(2), badRow(3)] })).rejects.toThrow(/invalid Date/);
    await table.commit({ rows: [row(2), row(3)] });
    await workbook.finish();

    expect(sheetXml(sink)).toContain("<t>6/3</t>");
  });

  it("makes the table unusable when a reducer with an object accumulator throws", async () => {
    const throwing = createExcelSchema<Row>()
      .column("id", {
        accessor: "id",
        summary: (s) => [
          s.cell({
            init: () => ({ sum: 0 }),
            step: (acc: { sum: number }, current) => {
              if (current.id === 3) throw new Error("reducer failed");
              acc.sum += current.id;
              return acc;
            },
            finalize: (acc) => acc.sum,
          }),
        ],
      })
      .build();
    const workbook = Internal.StreamWorkbookBuilder.create({
      sink: new MemoryWorkbookSink(),
      spoolFactory: new MemorySpoolFactory(),
    });
    const table = await workbook.sheet("Rows").table("rows", { schema: throwing });

    await expect(table.commit({ rows: [row(2), row(3)] })).rejects.toThrow("reducer failed");
    await expect(table.commit({ rows: [row(4)] })).rejects.toThrow(
      /earlier commit failed.*summary reducer.*reducer failed/,
    );
  });

  it("retries a batch after a reducer with a value accumulator throws", async () => {
    const throwing = createExcelSchema<Row>()
      .column("id", {
        accessor: "id",
        summary: (s) => [
          s.cell({
            init: () => 0,
            step: (acc: number, current) => {
              if (current.label === "boom") throw new Error("reducer failed");
              return acc + current.id;
            },
            finalize: (acc) => acc,
          }),
        ],
      })
      .build();
    const sink = new MemoryWorkbookSink();
    const workbook = Internal.StreamWorkbookBuilder.create({
      sink,
      spoolFactory: new MemorySpoolFactory(),
    });
    const table = await workbook.sheet("Rows").table("rows", { schema: throwing });

    await table.commit({ rows: [row(1)] });
    await expect(table.commit({ rows: [row(2), row(3, { label: "boom" })] })).rejects.toThrow(
      "reducer failed",
    );
    await table.commit({ rows: [row(2), row(3)] });
    await workbook.finish();

    expect(idCells(sheetXml(sink))).toEqual(["1", "2", "3", "6"]);
  });

  it("drops totals-row min and max seen only in a failed first batch", async () => {
    type Amount = { amount: number; when?: Date };
    const totals = createExcelSchema<Amount>({ mode: "excel-table" })
      .column("amount", { accessor: "amount", totalsRow: { function: "min" } })
      .column("high", { accessor: "amount", totalsRow: { function: "max" } })
      .column("when", { accessor: (current) => current.when ?? null })
      .build();
    const sink = new MemoryWorkbookSink();
    const workbook = Internal.StreamWorkbookBuilder.create({
      sink,
      spoolFactory: new MemorySpoolFactory(),
    });
    const table = await workbook.sheet("Rows").table("rows", { schema: totals, totalsRow: true });

    await expect(
      table.commit({
        rows: [{ amount: 0 }, { amount: 999 }, { amount: 1, when: new Date(Number.NaN) }],
      }),
    ).rejects.toThrow(/invalid Date/);
    await table.commit({ rows: [{ amount: 5 }, { amount: 6 }] });
    await workbook.finish();

    const xml = sheetXml(sink);
    expect(xml).toMatch(/SUBTOTAL\(105,[^<]*\)<\/f><v>5<\/v>/);
    expect(xml).toMatch(/SUBTOTAL\(104,[^<]*\)<\/f><v>6<\/v>/);
  });
});

describe("a rejected batch in a grouped stream table", () => {
  type Line = { id: string; region: string; amount: number };
  const groupedSchema = createExcelSchema<Line>()
    .column("id", { accessor: "id", summary: (s) => [s.label("Total")] })
    .column("region", { accessor: "region" })
    .column("amount", { accessor: "amount", summary: (s) => [s.formula("sum")] })
    .build();
  const groupBy = [{ column: "region", subtotals: true }] as const;
  const first: Line[] = [
    { id: "1", region: "N", amount: 10 },
    { id: "2", region: "N", amount: 20 },
  ];
  // "P" closes the "N" group, which registers the subtotal styles; then "N" comes back.
  const rejected: Line[] = [
    { id: "3", region: "P", amount: 1 },
    { id: "4", region: "N", amount: 2 },
  ];
  const last: Line[] = [{ id: "5", region: "S", amount: 30 }];

  async function build(withRejectedBatch: boolean) {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook
      .sheet("S")
      .table("t", { schema: groupedSchema, groupBy: [...groupBy] });
    await table.commit({ rows: first });
    if (withRejectedBatch) {
      await expect(table.commit({ rows: rejected })).rejects.toThrow(/came back/);
    }
    await table.commit({ rows: last });
    const entries = unzipWorkbookEntries(await streamWorkbookBytes(workbook));
    return [entries.get("xl/styles.xml"), entries.get("xl/worksheets/sheet1.xml")];
  }

  it("writes the same styles and cells as a run without it", async () => {
    expect(await build(true)).toEqual(await build(false));
  });
});

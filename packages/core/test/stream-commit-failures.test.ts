import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema } from "../src";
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
});

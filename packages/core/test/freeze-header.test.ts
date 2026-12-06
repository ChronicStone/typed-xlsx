import { describe, expect, it } from "vite-plus/test";
import {
  createExcelSchema,
  createWorkbook,
  createWorkbookStream,
  type WorkbookSheetOptions,
} from "../src";
import { MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { id: number; q1: number; q2: number };
const flat = createExcelSchema<Row>()
  .column("id", { accessor: "id" })
  .column("q1", { accessor: "q1" })
  .build();
const grouped = createExcelSchema<Row>()
  .column("id", { accessor: "id" })
  .group("quarters", { header: "Quarters" }, (group) =>
    group.column("q1", { accessor: "q1" }).column("q2", { accessor: "q2" }),
  )
  .build();
const rows: Row[] = [{ id: 1, q1: 2, q2: 3 }];

function pane(sheetXml: string) {
  return /<pane [^>]*\/>/.exec(sheetXml)?.[0];
}

function buffered(options: WorkbookSheetOptions, title?: string, schema: any = flat) {
  const bytes = createWorkbook()
    .sheet("S", options)
    .table("t", { schema, rows, ...(title ? { title } : {}) })
    .toUint8ArraySync();
  return unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!;
}

async function streamed(options: WorkbookSheetOptions, title?: string, schema: any = grouped) {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  const table = await workbook
    .sheet("S", options)
    .table("t", { schema, ...(title ? { title } : {}) });
  await table.commit({ rows });
  const sink = new MemoryWorkbookSink();
  await workbook.pipeTo(
    new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
  );
  return unzipWorkbookEntries(sink.toUint8Array()).get("xl/worksheets/sheet1.xml")!;
}

describe('freezePane: { rows: "header" }', () => {
  it("freezes the header row of a table without a title", () => {
    expect(pane(buffered({ freezePane: { rows: "header" } }))).toBe(
      '<pane ySplit="1" topLeftCell="A2" state="frozen" activePane="bottomLeft"/>',
    );
  });

  it("freezes the title and the header of a titled table", () => {
    expect(pane(buffered({ freezePane: { rows: "header" } }, "Sales"))).toBe(
      '<pane ySplit="2" topLeftCell="A3" state="frozen" activePane="bottomLeft"/>',
    );
  });

  it("includes group header rows and combines with columns, in both writers", async () => {
    const options = { freezePane: { rows: "header", columns: 1 } } as const;
    const expected =
      '<pane xSplit="1" ySplit="3" topLeftCell="B4" state="frozen" activePane="bottomRight"/>';
    expect(pane(buffered(options, "Sales", grouped))).toBe(expected);
    expect(pane(await streamed(options, "Sales"))).toBe(expected);
  });

  it("uses the tallest header of the first row of tables placed side by side", () => {
    const bytes = createWorkbook()
      .sheet("S", { freezePane: { rows: "header" }, tablesPerRow: 2 })
      .table("left", { schema: flat, rows })
      .table("right", { schema: grouped, rows, title: "Right" })
      .toUint8ArraySync();
    expect(pane(unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!)).toContain(
      'ySplit="3"',
    );
  });

  it("leaves numeric rows as they are", () => {
    expect(pane(buffered({ freezePane: { rows: 1 } }, "Sales"))).toContain('ySplit="1"');
  });
});

import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, defineColumns } from "../src";
import * as Internal from "../src/index-internal";
import { MemorySpoolFactory, MemoryWorkbookSink } from "./helpers";
import { expectWorksheetChildOrder } from "./support/ooxml-order";
import {
  expectWorkbookXmlToBeWellFormed,
  readWorkbookEntry,
  unzipWorkbookEntries,
} from "./support/xlsx";

type Order = { id: string; status: "open" | "overdue" | "paid"; amount: number; lines?: string[] };

const orders: Order[] = [
  { id: "A-1", status: "open", amount: 120 },
  { id: "A-2", status: "overdue", amount: 80.5 },
  { id: "A-3", status: "paid", amount: 42 },
];

const reportSchema = createExcelSchema<Order>()
  .column("id", { accessor: "id" })
  .column("status", { accessor: "status" })
  .column("amount", {
    accessor: "amount",
    format: "#,##0.00",
    style: { font: { color: "1D4ED8" } },
    summary: (s) => [s.formula("sum")],
  })
  .rows({
    style: ({ row }) =>
      row.status === "overdue" ? { fill: { color: "FEF2F2" }, font: { italic: true } } : undefined,
    conditionalStyle: (c) =>
      c.when(({ refs }) => refs.column("status").eq("overdue"), { font: { bold: true } }),
  })
  .build();

const tableSchema = createExcelSchema<Order>({ mode: "excel-table" })
  .column("id", { accessor: "id" })
  .column("status", { accessor: "status" })
  .column("amount", { accessor: "amount", format: "#,##0.00" })
  .rows({
    style: ({ rowIndex }) => (rowIndex % 2 === 1 ? { fill: { color: "F1F5F9" } } : undefined),
    conditionalStyle: (c) =>
      c.when(({ refs }) => refs.column("amount").gt(100), { font: { color: "B91C1C" } }),
  })
  .build();

function sheetOf(bytes: Uint8Array) {
  const entries = unzipWorkbookEntries(bytes);
  expectWorkbookXmlToBeWellFormed(entries);
  const sheet = readWorkbookEntry(entries, "xl/worksheets/sheet1.xml");
  expectWorksheetChildOrder(sheet);
  return { sheet, styles: readWorkbookEntry(entries, "xl/styles.xml") };
}

/** Style index of each cell of a row, by its reference. */
function cellStyles(sheet: string, row: number) {
  const rowXml = new RegExp(`<row r="${row}"[^>]*>(.*?)</row>`).exec(sheet)?.[1] ?? "";
  return Object.fromEntries(
    [...rowXml.matchAll(/<c r="([A-Z]+)\d+"(?: s="(\d+)")?/g)].map((match) => [
      match[1],
      Number(match[2] ?? 0),
    ]),
  );
}

function cellXfs(styles: string) {
  const xfs = /<cellXfs[^>]*>(.*?)<\/cellXfs>/.exec(styles)![1]!;
  return [...xfs.matchAll(/<xf [^>]*?(?:\/>|>.*?<\/xf>)/g)].map((match) => match[0]);
}

/** A cell format with its font and fill written out, so two writers' styles compare by content. */
function describeXf(styles: string, xf: string) {
  const part = (list: string, item: string) =>
    [
      ...new RegExp(`<${list}[^>]*>(.*?)</${list}>`)
        .exec(styles)![1]!
        .matchAll(new RegExp(`<${item}>.*?</${item}>|<${item}/>`, "g")),
    ].map((match) => match[0]);
  const id = (name: string) => Number(new RegExp(`${name}="(\\d+)"`).exec(xf)?.[1] ?? 0);
  return {
    numFmtId: id("numFmtId"),
    font: part("fonts", "font")[id("fontId")],
    fill: part("fills", "fill")[id("fillId")],
    alignment: /<alignment[^>]*>/.exec(xf)?.[0],
  };
}

async function streamBytes(
  build: (workbook: ReturnType<typeof Internal.StreamWorkbookBuilder.create>) => Promise<void>,
) {
  const sink = new MemoryWorkbookSink();
  const workbook = Internal.StreamWorkbookBuilder.create({
    sink,
    spoolFactory: new MemorySpoolFactory(),
  });
  await build(workbook);
  await workbook.finish();
  return sink.toUint8Array();
}

describe("row styles", () => {
  it("writes one row rule over the whole body, column fixed and row relative", async () => {
    const workbook = createWorkbook();
    workbook
      .sheet("Orders")
      .table("orders", { schema: reportSchema, rows: orders, title: "Orders" });
    const { sheet } = sheetOf(await workbook.toUint8Array());

    // Title on row 1, header on row 2, body on rows 3 to 5, summary on row 6.
    const blocks = [
      ...sheet.matchAll(/<conditionalFormatting sqref="([^"]+)">(.*?)<\/conditionalFormatting>/g),
    ];
    expect(blocks.map((block) => block[1])).toEqual(["A3:C5"]);
    expect(blocks[0]![2]).toContain("<formula>($B3=&quot;overdue&quot;)</formula>");
    expect(blocks[0]![2]!.match(/<cfRule /g)).toHaveLength(1);
  });

  it("merges the row style under the column style, which wins property by property", async () => {
    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", { schema: reportSchema, rows: orders });
    const { sheet, styles } = sheetOf(await workbook.toUint8Array());
    const xfs = cellXfs(styles);

    const overdue = cellStyles(sheet, 3);
    const open = cellStyles(sheet, 2);
    // The overdue row's cells carry the fill; the open row's don't.
    expect(overdue.A).not.toBe(open.A);
    expect(overdue.C).not.toBe(open.C);
    expect(styles).toContain('rgb="FFFEF2F2"');

    // The amount cell keeps its number format and its own font color over the row's italic font.
    const amountXf = xfs[overdue.C!]!;
    const openAmountXf = xfs[open.C!]!;
    expect(amountXf).toMatch(/numFmtId="(\d+)"/);
    expect(/numFmtId="(\d+)"/.exec(amountXf)![1]).toBe(/numFmtId="(\d+)"/.exec(openAmountXf)![1]);
    const fontId = Number(/fontId="(\d+)"/.exec(amountXf)![1]);
    const fonts = [
      .../<font>.*?<\/font>|<font\/>/g[Symbol.matchAll](
        /<fonts[^>]*>(.*?)<\/fonts>/.exec(styles)![1]!,
      ),
    ].map((match) => match[0]);
    expect(fonts[fontId]).toContain('rgb="FF1D4ED8"');
    expect(fonts[fontId]).toContain("<i/>");
  });

  it("writes the same rule and styles in the stream writer", async () => {
    const buffered = createWorkbook();
    buffered
      .sheet("Orders")
      .table("orders", { schema: reportSchema, rows: orders, title: "Orders" });
    const bufferedSheet = sheetOf(await buffered.toUint8Array());

    const bytes = await streamBytes(async (workbook) => {
      const table = await workbook
        .sheet("Orders")
        .table("orders", { schema: reportSchema, title: "Orders" });
      await table.commit({ rows: orders.slice(0, 2) });
      await table.commit({ rows: orders.slice(2) });
    });
    const streamed = sheetOf(bytes);
    const rule = (xml: string) =>
      /<conditionalFormatting.*?<\/conditionalFormatting>/.exec(xml)?.[0];
    expect(rule(streamed.sheet)).toBe(rule(bufferedSheet.sheet));
    // The writers number styles in their own order: compare what each cell's format holds.
    const formats = (written: { sheet: string; styles: string }, row: number) =>
      Object.values(cellStyles(written.sheet, row)).map((index) =>
        describeXf(written.styles, cellXfs(written.styles)[index]!),
      );
    for (const row of [3, 4, 5])
      expect(formats(streamed, row)).toEqual(formats(bufferedSheet, row));
  });

  it("works in Excel table mode, buffered and streamed", async () => {
    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", { schema: tableSchema, rows: orders });
    const { sheet } = sheetOf(await workbook.toUint8Array());
    expect(sheet).toContain('<conditionalFormatting sqref="A2:C4">');
    expect(sheet).toContain("<formula>($C2&gt;100)</formula>");
    expect(cellStyles(sheet, 3).A).not.toBe(cellStyles(sheet, 2).A);

    const bytes = await streamBytes(async (stream) => {
      const table = await stream.sheet("Orders").table("orders", { schema: tableSchema });
      await table.commit({ rows: orders });
    });
    const streamed = sheetOf(bytes).sheet;
    expect(streamed).toContain('<conditionalFormatting sqref="A2:C4">');
    expect(streamed).toContain("<formula>($C2&gt;100)</formula>");
  });

  it("shifts the rule with the table and keeps column rules first", async () => {
    const schema = createExcelSchema<Order>()
      .column("id", { accessor: "id" })
      .column("status", {
        accessor: "status",
        conditionalStyle: (c) =>
          c.when(({ refs }) => refs.column("status").eq("paid"), { fill: { color: "DCFCE7" } }),
      })
      .rows({
        conditionalStyle: (c) =>
          c.when(({ refs }) => refs.column("status").eq("overdue"), { fill: { color: "FEE2E2" } }),
      })
      .build();
    const workbook = createWorkbook();
    workbook
      .sheet("Orders", { tablesPerRow: 2 })
      .table("first", { schema: reportSchema, rows: orders })
      .table("orders", { schema, rows: orders });
    const { sheet } = sheetOf(await workbook.toUint8Array());
    const blocks = [
      ...sheet.matchAll(/<conditionalFormatting sqref="([^"]+)">(.*?)<\/conditionalFormatting>/g),
    ].map((block) => ({
      ref: block[1],
      rules: [...block[2]!.matchAll(/priority="(\d+)"><formula>([^<]+)</g)].map((rule) => ({
        priority: Number(rule[1]),
        formula: rule[2]!.replaceAll("&quot;", '"'),
      })),
    }));
    // The second table starts on column E: its status column is F.
    expect(blocks).toContainEqual({
      ref: "E2:F4",
      rules: [{ priority: expect.any(Number), formula: '($F2="overdue")' }],
    });
    const paid = blocks.find((block) => block.ref === "F2:F4")!.rules[0]!;
    const overdue = blocks.find((block) => block.ref === "E2:F4")!.rules[0]!;
    expect(paid.priority).toBeLessThan(overdue.priority);
  });

  it("writes no rule for an empty table", async () => {
    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", { schema: reportSchema, rows: [] });
    const { sheet } = sheetOf(await workbook.toUint8Array());
    expect(sheet).not.toContain("<conditionalFormatting");
  });

  it("styles every sub-row of an expanded record", async () => {
    const schema = createExcelSchema<Order>()
      .column("id", { accessor: "id" })
      .column("line", { accessor: (row) => row.lines ?? [] })
      .rows({
        style: ({ subRowIndex }) => (subRowIndex > 0 ? { font: { italic: true } } : undefined),
      })
      .build();
    const workbook = createWorkbook();
    workbook
      .sheet("Orders")
      .table("orders", { schema, rows: [{ ...orders[0]!, lines: ["a", "b", "c"] }] });
    const { sheet } = sheetOf(await workbook.toUint8Array());
    expect(cellStyles(sheet, 3).B).not.toBe(cellStyles(sheet, 2).B);
    expect(cellStyles(sheet, 3).B).toBe(cellStyles(sheet, 4).B);
  });

  it("adds two cell formats per column for zebra stripes over 100,000 rows", async () => {
    const schema = createExcelSchema<{ n: number; label: string }>()
      .column("n", { accessor: "n", format: "0" })
      .column("label", { accessor: "label" })
      .column("double", { accessor: (row) => row.n * 2, style: { font: { bold: true } } })
      .rows({
        style: ({ rowIndex }) => (rowIndex % 2 === 0 ? { fill: { color: "F8FAFC" } } : undefined),
      })
      .build();
    const rows = Array.from({ length: 100_000 }, (_, n) => ({ n, label: `row ${n}` }));
    const workbook = createWorkbook();
    workbook.sheet("Rows").table("rows", { schema, rows });
    const { styles } = sheetOf(await workbook.toUint8Array());
    // Default, header, and two per column.
    expect(cellXfs(styles).length).toBeLessThanOrEqual(2 + 1 + 3 * 2);
  }, 60_000);

  it("can be set once, on the schema only", () => {
    const builder = createExcelSchema<Order>().column("id", { accessor: "id" });
    builder.rows({ style: { font: { bold: true } } });
    expect(() => builder.rows({ style: { font: { italic: true } } })).toThrow(
      /rows\(\) was already called/,
    );
    expect(() =>
      createExcelSchema<Order>().group("g", (group) =>
        group.column("id", { accessor: "id" }).rows({ style: {} }),
      ),
    ).toThrow(/inside group 'g'/);
    const set = defineColumns<Order>().column("id", { accessor: "id" }).rows({ style: {} });
    expect(() => createExcelSchema<Order>().columns(set)).toThrow(/column set calls rows\(\)/);
    const dynamic = createExcelSchema<Order>()
      .dynamic("more", (more) => {
        more.column("id", { accessor: "id" }).rows({ style: {} });
      })
      .build();
    const workbook = createWorkbook();
    workbook.sheet("Orders").table("orders", { schema: dynamic, rows: orders });
    return expect(workbook.toUint8Array()).rejects.toThrow(/inside dynamic block 'more'/);
  });
});

import { describe, expect, it } from "vite-plus/test";
import {
  createExcelSchema,
  createWorkbook,
  createWorkbookStream,
  defineColumns,
  richText,
} from "../src";
import { readWorkbookEntry, unzipWorkbookEntries } from "./support/xlsx";
import { streamWorkbookBytes } from "./support/ooxml-order";

// Cell padding with the other features of a sheet: styles built once per column, rich text,
// column sets, notes, grouped sub-rows and the hidden sheet of long dropdown lists.

type Order = { id: string; ref: string | number; lines: string[]; office: string };

const offices = Array.from({ length: 40 }, (_, index) => `Office ${index + 1}, Paris`);

const audit = defineColumns<{ office: string }>().column("office", {
  header: "Office",
  accessor: "office",
  validation: (v) => v.list(offices),
});

const schema = createExcelSchema<Order>()
  // A fixed style is built once for the column; text and numbers in it still pad on their side.
  .column("ref", { header: "Ref", accessor: "ref", style: { font: { italic: true } } })
  .column("label", {
    header: "Label",
    accessor: "id",
    note: ({ row }) => `Order ${row.id}`,
    transform: ({ value }) => richText([{ text: value, font: { bold: true } }, " order"]),
  })
  .column("line", { header: "Line", accessor: "lines" })
  .columns(audit)
  .build();

const orders: Order[] = [
  { id: "A", ref: "A-1", lines: ["a1", "a2"], office: "Office 1, Paris" },
  { id: "B", ref: 42, lines: ["b1"], office: "Office 2, Paris" },
];

const options = { schema, title: "Orders", groupSubRows: { collapsed: true } } as const;

const builders = {
  buffered: async () =>
    unzipWorkbookEntries(
      createWorkbook()
        .sheet("Orders")
        .table("orders", { ...options, rows: orders })
        .toUint8ArraySync(),
    ),
  stream: async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook.sheet("Orders").table("orders", options);
    await table.commit({ rows: orders });
    return unzipWorkbookEntries(await streamWorkbookBytes(workbook));
  },
};

function alignmentOf(entries: Map<string, string>, ref: string) {
  const sheet = readWorkbookEntry(entries, "xl/worksheets/sheet1.xml");
  const styles = readWorkbookEntry(entries, "xl/styles.xml");
  const cell = new RegExp(`<c r="${ref}"(?: [^>]*)? s="(\\d+)"`).exec(sheet);
  if (!cell) throw new Error(`no styled cell ${ref}`);
  const cellXfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)![1]!;
  const xfs = [...cellXfs.matchAll(/<xf [^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g)].map((match) => match[0]);
  return /<alignment[^>]*\/>/.exec(xfs[Number(cell[1])]!)?.[0] ?? "";
}

const left = '<alignment horizontal="left" vertical="center" indent="1"/>';
const right = '<alignment horizontal="right" vertical="center" indent="1"/>';

describe.each(Object.entries(builders))("cell padding on a full sheet (%s)", (_name, build) => {
  // Title on row 1, header on row 2, order A on rows 3-4, order B on row 5.
  it("pads text and numbers that share a column's fixed style on their own side", async () => {
    const entries = await build();
    expect(alignmentOf(entries, "A3")).toBe(left);
    expect(alignmentOf(entries, "A5")).toBe(right);
  });

  it("pads rich text like text and keeps its runs", async () => {
    const entries = await build();
    expect(alignmentOf(entries, "B3")).toBe(left);
    expect(readWorkbookEntry(entries, "xl/worksheets/sheet1.xml")).toMatch(
      /<c r="B3" t="inlineStr" s="\d+"><is><r><rPr>[^<]*<rFont val="Calibri"\/><b\/>/,
    );
  });

  it("pads column set columns, and keeps notes, outlines and the lookup sheet", async () => {
    const entries = await build();
    const sheet = readWorkbookEntry(entries, "xl/worksheets/sheet1.xml");
    expect(alignmentOf(entries, "D3")).toBe(left);
    expect(readWorkbookEntry(entries, "xl/comments1.xml")).toContain("Order B");
    expect(sheet).toContain('hidden="1" outlineLevel="1"');
    // The hidden lookup sheet is never shown, so its cells stay unstyled.
    const lookup = readWorkbookEntry(entries, "xl/worksheets/sheet2.xml");
    expect(lookup).toContain("Office 40, Paris");
    expect(lookup).not.toMatch(/ s="\d+"/);
  });
});

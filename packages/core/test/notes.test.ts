import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { MemorySpoolFactory } from "./helpers";
import { StreamWorkbookBuilder } from "../src/workbook/stream";
import {
  expectWorkbookXmlToBeWellFormed,
  readWorkbookEntry,
  unzipWorkbookEntries,
} from "./support/xlsx";
import { expectWorksheetChildOrder, streamWorkbookBytes } from "./support/ooxml-order";

type Invoice = { id: string; amount: number; manual: boolean; lines: string[] };

const rows: Invoice[] = [
  { id: "A", amount: 10, manual: true, lines: ["x"] },
  { id: "B", amount: 20, manual: false, lines: ["y"] },
  { id: "C", amount: 30, manual: true, lines: ["z", "w"] },
];

const schema = createExcelSchema<Invoice>()
  .column("id", { accessor: "id", headerNote: { text: "Invoice number", author: "Ops" } })
  .column("amount", {
    accessor: "amount",
    headerNote: "EUR, excl. VAT",
    note: ({ row, value }) =>
      row.manual
        ? { text: `Edited by hand: ${String(value)} & <ok>`, author: "Finance" }
        : undefined,
  })
  .column("line", { accessor: "lines", note: ({ subRowIndex }) => (subRowIndex > 0 ? "more" : "") })
  .build();

function expectNotes(entries: Map<string, string>) {
  expectWorkbookXmlToBeWellFormed(entries);
  const sheet = readWorkbookEntry(entries, "xl/worksheets/sheet1.xml");
  const comments = readWorkbookEntry(entries, "xl/comments1.xml");
  const vml = readWorkbookEntry(entries, "xl/drawings/vmlDrawing1.vml");
  const rels = readWorkbookEntry(entries, "xl/worksheets/_rels/sheet1.xml.rels");
  const contentTypes = readWorkbookEntry(entries, "[Content_Types].xml");

  expectWorksheetChildOrder(sheet);
  expect(sheet).toContain('<legacyDrawing r:id="rIdVml1"/>');
  // Named authors in the order they were met, then the empty author of notes without one.
  const authors = [...comments.matchAll(/<author>([^<]*)<\/author>/g)].map((match) => match[1]);
  expect([...authors].sort()).toEqual(["", "Finance", "Ops"]);
  expect(authors.at(-1)).toBe("");
  // Title on row 1, header on row 2, body from row 3; record C spans rows 5 and 6, and its merged
  // amount cell gets one note, on row 5.
  const refs = [...comments.matchAll(/<comment ref="([A-Z]+\d+)" authorId="(\d+)">/g)].map(
    (match) => `${match[1]}:${authors[Number(match[2])]}`,
  );
  expect(refs.sort()).toEqual(["A2:Ops", "B2:", "B3:Finance", "B5:Finance", "C6:"]);
  expect(comments).toContain("<text><t>Edited by hand: 10 &amp; &lt;ok&gt;</t></text></comment>");
  expect(vml.match(/<v:shape /g)).toHaveLength(5);
  expect(vml).toContain('<o:idmap v:ext="edit" data="1"/>');
  expect(vml).toContain('id="_x0000_s1025"');
  expect(vml).toContain("<x:Row>4</x:Row><x:Column>1</x:Column>");
  expect(rels).toContain('Target="../comments1.xml"');
  expect(rels).toContain('Target="../drawings/vmlDrawing1.vml"');
  expect(contentTypes).toContain(
    '<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>',
  );
  expect(contentTypes).toContain('PartName="/xl/comments1.xml"');
  // The second sheet has no notes.
  expect(entries.has("xl/comments2.xml")).toBe(false);
  expect(readWorkbookEntry(entries, "xl/worksheets/sheet2.xml")).not.toContain("legacyDrawing");
}

const plain = createExcelSchema<{ id: string }>().column("id", { accessor: "id" }).build();

describe("cell notes", () => {
  it("writes header and body notes with their VML drawing (buffered)", () => {
    const bytes = createWorkbook()
      .sheet("Invoices")
      .table("invoices", { title: "Invoices", schema, rows })
      .sheet("Plain")
      .table("plain", { schema: plain, rows: [{ id: "x" }] })
      .toUint8ArraySync();
    expectNotes(unzipWorkbookEntries(bytes));
  });

  it("writes header and body notes with their VML drawing (stream)", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const invoices = await workbook
      .sheet("Invoices")
      .table("invoices", { title: "Invoices", schema });
    const other = await workbook.sheet("Plain").table("plain", { schema: plain });
    await invoices.commit({ rows: rows.slice(0, 2) });
    await invoices.commit({ rows: rows.slice(2) });
    await other.commit({ rows: [{ id: "x" }] });
    expectNotes(unzipWorkbookEntries(await streamWorkbookBytes(workbook)));
  });

  it("spools streamed notes instead of keeping them in memory", async () => {
    const spoolFactory = new MemorySpoolFactory();
    const workbook = StreamWorkbookBuilder.create({ spoolFactory });
    const table = await workbook.sheet("Invoices").table("invoices", { schema });
    await table.commit({ rows });
    const notes = spoolFactory.spools.get("Invoices:invoices:notes")!.toString();
    expect(notes.trim().split("\n")).toEqual([
      '[1,1,0,"Edited by hand: 10 & <ok>"]',
      '[3,1,0,"Edited by hand: 30 & <ok>"]',
      '[4,2,-1,"more"]',
    ]);
  });

  it("does not create a note spool for a table without body notes", async () => {
    const spoolFactory = new MemorySpoolFactory();
    const workbook = StreamWorkbookBuilder.create({ spoolFactory });
    const table = await workbook.sheet("Plain").table("plain", { schema: plain });
    await table.commit({ rows: [{ id: "x" }] });
    expect([...spoolFactory.spools.keys()]).toEqual(["Plain:plain"]);
  });

  it("types the note callback", () => {
    createExcelSchema<Invoice>().column("amount", {
      accessor: "amount",
      note: ({ row, rowIndex, subRowIndex }) => `${row.id}-${rowIndex}-${subRowIndex}`,
    });
    createExcelSchema<Invoice>().column("amount", {
      accessor: "amount",
      // @ts-expect-error a note is text or { text, author }
      note: () => 42,
    });
    createExcelSchema<Invoice>().column("amount", {
      accessor: "amount",
      // @ts-expect-error a header note has no callback
      headerNote: () => "x",
    });
  });
});

describe("note shape ids", () => {
  it("gives each sheet's VML drawing enough id blocks for all its notes", async () => {
    const many = createExcelSchema<{ id: number }>()
      .column("id", { accessor: "id", note: ({ row }) => `n${row.id}` })
      .build();
    const data = Array.from({ length: 1500 }, (_, id) => ({ id }));
    const buffered = unzipWorkbookEntries(
      createWorkbook()
        .sheet("A")
        .table("a", { schema: many, rows: data })
        .sheet("B")
        .table("b", { schema: many, rows: data.slice(0, 2) })
        .toUint8ArraySync(),
    );
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const a = await workbook.sheet("A").table("a", { schema: many });
    const b = await workbook.sheet("B").table("b", { schema: many });
    await a.commit({ rows: data });
    await b.commit({ rows: data.slice(0, 2) });
    const streamed = unzipWorkbookEntries(await streamWorkbookBytes(workbook));

    for (const entries of [buffered, streamed]) {
      const first = readWorkbookEntry(entries, "xl/drawings/vmlDrawing1.vml");
      const second = readWorkbookEntry(entries, "xl/drawings/vmlDrawing2.vml");
      expect(first).toContain('<o:idmap v:ext="edit" data="1,2"/>');
      expect(first).toContain('id="_x0000_s2524"');
      expect(second).toContain('<o:idmap v:ext="edit" data="3"/>');
      expect(second).toContain('id="_x0000_s3073"');
    }
  });
});

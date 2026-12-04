import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream, richText } from "../src";
import {
  expectWorkbookXmlToBeWellFormed,
  readWorkbookEntry,
  unzipWorkbookEntries,
} from "./support/xlsx";
import { streamWorkbookBytes } from "./support/ooxml-order";

type Invoice = { id: string; dueInDays: number; tags: string[] };

const rows: Invoice[] = [
  { id: "A", dueInDays: -3, tags: ["urgent", "vip"] },
  { id: "B", dueInDays: 4, tags: ["new"] },
];

const schema = createExcelSchema<Invoice>()
  .column("id", { accessor: "id" })
  .column("status", {
    accessor: "dueInDays",
    transform: ({ value }) =>
      value < 0
        ? richText([
            { text: "Overdue", font: { bold: true, color: { rgb: "B91C1C" }, name: "Arial" } },
            ` since ${-value} days`,
          ])
        : "On time",
  })
  .column("tags", {
    accessor: "tags",
    transform: ({ value }) => value.map((tag) => richText([{ text: tag, font: { italic: true } }])),
  })
  .build();

const title = richText([{ text: "Q1", font: { bold: true, size: 14 } }, " invoices & credits"]);

function expectRichText(entries: Map<string, string>) {
  expectWorkbookXmlToBeWellFormed(entries);
  const sheet = readWorkbookEntry(entries, "xl/worksheets/sheet1.xml");
  expect(sheet).toMatch(
    /<c r="A1" t="inlineStr"( s="\d+")?><is><r><rPr><b\/><sz val="14"\/><\/rPr><t>Q1<\/t><\/r><r><t xml:space="preserve"> invoices &amp; credits<\/t><\/r><\/is><\/c>/,
  );
  expect(sheet).toMatch(
    /<c r="B3" t="inlineStr"( s="\d+")?><is><r><rPr><rFont val="Arial"\/><b\/><color rgb="FFB91C1C"\/><\/rPr><t>Overdue<\/t><\/r><r><t xml:space="preserve"> since 3 days<\/t><\/r><\/is><\/c>/,
  );
  // One rich value per sub-row.
  expect(sheet).toMatch(/<c r="C4" t="inlineStr"( s="\d+")?><is><r><rPr><i\/><\/rPr><t>vip<\/t>/);
  // Rich text never goes to shared strings.
  const shared = entries.get("xl/sharedStrings.xml") ?? "";
  expect(shared).not.toContain("Overdue");
  expect(shared).not.toContain("<r>");
}

describe("rich text", () => {
  it("writes runs inline for cell values and titles (buffered)", () => {
    const bytes = createWorkbook()
      .sheet("Invoices")
      .table("invoices", { title, schema, rows })
      .toUint8Array();
    expectRichText(unzipWorkbookEntries(bytes));
  });

  for (const strings of ["shared", "inline"] as const) {
    it(`writes runs inline for cell values and titles (stream, ${strings} strings)`, async () => {
      const workbook = createWorkbookStream({ tempStorage: "memory", strings });
      const table = await workbook.sheet("Invoices").table("invoices", { title, schema });
      await table.commit({ rows });
      expectRichText(unzipWorkbookEntries(await streamWorkbookBytes(workbook)));
    });
  }

  it("sizes columns from the plain text", () => {
    const sheet = readWorkbookEntry(
      unzipWorkbookEntries(createWorkbook().sheet("S").table("t", { schema, rows }).toUint8Array()),
      "xl/worksheets/sheet1.xml",
    );
    // "Overdue since 3 days" is 20 characters; the column is 20 + 5 wide.
    expect(sheet).toContain('<col min="2" max="2" width="25" customWidth="1"/>');
  });

  it("cuts rich text over the cell limit when textOverflow is truncate, keeping fonts", () => {
    const long = createExcelSchema<{ n: number }>()
      .column("text", {
        accessor: "n",
        transform: () => richText([{ text: "Bold ", font: { bold: true } }, "x".repeat(40_000)]),
      })
      .build();
    expect(() =>
      createWorkbook()
        .sheet("S")
        .table("t", { schema: long, rows: [{ n: 1 }] })
        .toUint8Array(),
    ).toThrow("Excel allows 32,767");
    const sheet = readWorkbookEntry(
      unzipWorkbookEntries(
        createWorkbook({ textOverflow: "truncate" })
          .sheet("S")
          .table("t", { schema: long, rows: [{ n: 1 }] })
          .toUint8Array(),
      ),
      "xl/worksheets/sheet1.xml",
    );
    const text = /<r><t>(x+…)<\/t><\/r>/.exec(sheet)?.[1];
    expect(sheet).toContain('<r><rPr><b/></rPr><t xml:space="preserve">Bold </t></r>');
    expect(5 + (text?.length ?? 0)).toBe(32_767);
  });

  it("is a value, not a header or a name", () => {
    const value = richText(["a"]);
    createExcelSchema<{ a: string }>()
      // @ts-expect-error column headers stay plain text
      .column("a", { accessor: "a", header: value });
    // @ts-expect-error sheet names are plain text
    createWorkbook().sheet(value);
    createExcelSchema<{ a: string }>().column("a", {
      accessor: "a",
      // @ts-expect-error dropdown items are plain text
      validation: (v) => v.list([value]),
    });
    createExcelSchema<{ a: string }>().column("a", { accessor: "a", defaultValue: value });
  });

  it("is only built by richText", () => {
    const lookalike = createExcelSchema<{ a: number }>()
      .column("a", {
        accessor: "a",
        transform: () => ({ kind: "rich-text", runs: [{ text: "x" }], text: "x" }) as never,
      })
      .build();
    expect(() =>
      createWorkbook()
        .sheet("S")
        .table("t", { schema: lookalike, rows: [{ a: 1 }] })
        .toUint8Array(),
    ).toThrow("got a object value");
  });
});

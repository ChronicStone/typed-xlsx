import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import {
  readWorkbookEntry,
  unzipWorkbookEntries,
  expectWorkbookXmlToBeWellFormed,
} from "./support/xlsx";
import { expectWorksheetChildOrder, streamWorkbookBytes } from "./support/ooxml-order";

type Visit = { customer: string; office: string; status: string };

const offices = Array.from({ length: 100 }, (_, index) => `Office ${index + 1} – "Main" & Co`);

const schema = createExcelSchema<Visit>()
  .column("customer", {
    accessor: "customer",
    validation: (v) => v.list(["ACME, Inc.", "Globex"]),
  })
  .column("office", { accessor: "office", validation: (v) => v.list(offices) })
  .column("status", { accessor: "status", validation: (v) => v.list(["open", "closed"]) })
  .build();

// Same long list on a second table: it reuses the first lookup column.
const otherSchema = createExcelSchema<{ office: string }>()
  .column("office", { accessor: "office", validation: (v) => v.list(offices) })
  .build();

const rows: Visit[] = [{ customer: "Globex", office: "Office 1", status: "open" }];

function expectLookupLists(entries: Map<string, string>) {
  expectWorkbookXmlToBeWellFormed(entries);
  const workbook = readWorkbookEntry(entries, "xl/workbook.xml");
  const report = readWorkbookEntry(entries, "xl/worksheets/sheet1.xml");
  const lookup = readWorkbookEntry(entries, "xl/worksheets/sheet3.xml");

  expect(workbook).toContain(
    '<sheets><sheet name="Visits" sheetId="1" r:id="rId1"/><sheet name="Offices" sheetId="2" r:id="rId2"/>' +
      '<sheet name="_lists" sheetId="3" state="veryHidden" r:id="rId3"/></sheets>',
  );
  expect(workbook).toContain(
    '<definedNames><definedName name="typedXlsxList1" hidden="1">&apos;_lists&apos;!$A$1:$A$2</definedName>' +
      '<definedName name="typedXlsxList2" hidden="1">&apos;_lists&apos;!$B$1:$B$100</definedName></definedNames>',
  );
  expect(report).toContain("<formula1>typedXlsxList1</formula1>");
  expect(report).toContain("<formula1>typedXlsxList2</formula1>");
  // A short list without commas stays inline.
  expect(report).toContain("<formula1>&quot;open,closed&quot;</formula1>");
  expect(readWorkbookEntry(entries, "xl/worksheets/sheet2.xml")).toContain(
    "<formula1>typedXlsxList2</formula1>",
  );
  expectWorksheetChildOrder(lookup);
  expect(lookup).toContain('<c r="A1" t="inlineStr"><is><t>ACME, Inc.</t></is></c>');
  expect(lookup).toContain(
    '<c r="B100" t="inlineStr"><is><t>Office 100 – &quot;Main&quot; &amp; Co</t></is></c>',
  );
  expect(lookup).not.toContain("C1");
  expect(readWorkbookEntry(entries, "[Content_Types].xml")).toContain(
    'PartName="/xl/worksheets/sheet3.xml"',
  );
  expect(readWorkbookEntry(entries, "xl/_rels/workbook.xml.rels")).toContain(
    'Target="worksheets/sheet3.xml"',
  );
}

describe("dropdown lists that do not fit inline", () => {
  it("writes them to a very hidden lookup sheet (buffered)", () => {
    const bytes = createWorkbook()
      .sheet("Visits")
      .table("visits", { schema, rows })
      .sheet("Offices")
      .table("offices", { schema: otherSchema, rows: [{ office: "Office 2" }] })
      .toUint8ArraySync();
    expectLookupLists(unzipWorkbookEntries(bytes));
  });

  it("writes them to a very hidden lookup sheet (stream)", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const visits = await workbook.sheet("Visits").table("visits", { schema });
    const other = await workbook.sheet("Offices").table("offices", { schema: otherSchema });
    await visits.commit({ rows });
    await other.commit({ rows: [{ office: "Office 2" }] });
    expectLookupLists(unzipWorkbookEntries(await streamWorkbookBytes(workbook)));
  });

  it("keeps a workbook without long lists free of the lookup sheet", () => {
    const short = createExcelSchema<{ status: string }>()
      .column("status", { accessor: "status", validation: (v) => v.list(["open", "closed"]) })
      .build();
    const entries = unzipWorkbookEntries(
      createWorkbook().sheet("S").table("t", { schema: short, rows: [] }).toUint8ArraySync(),
    );
    expect(entries.has("xl/worksheets/sheet2.xml")).toBe(false);
    expect(readWorkbookEntry(entries, "xl/workbook.xml")).not.toContain("definedNames");
  });

  it("names the lookup sheet apart from a user sheet called _lists", () => {
    const entries = unzipWorkbookEntries(
      createWorkbook().sheet("_lists").table("t", { schema, rows }).toUint8ArraySync(),
    );
    const workbook = readWorkbookEntry(entries, "xl/workbook.xml");
    expect(workbook).toContain('<sheet name="_lists (2)" sheetId="2" state="veryHidden"');
    expect(workbook).toContain("&apos;_lists (2)&apos;!$A$1:$A$2");
  });
});

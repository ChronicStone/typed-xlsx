import { describe, expect, it } from "vite-plus/test";
import {
  createExcelSchema,
  createWorkbook,
  createWorkbookStream,
  headerFooter as hf,
  type WorkbookSheetOptions,
} from "../src";
import {
  expectWorkbookXmlToBeWellFormed,
  readWorkbookEntry,
  unzipWorkbookEntries,
} from "./support/xlsx";
import {
  expectWorkbookChildOrder,
  expectWorksheetChildOrder,
  streamWorkbookBytes,
} from "./support/ooxml-order";

type Invoice = { id: string; customer: string; amount: number };

const rows: Invoice[] = [
  { id: "INV-1", customer: "Acme", amount: 1200 },
  { id: "INV-2", customer: "Globex", amount: 80 },
];

const schema = createExcelSchema<Invoice>()
  .group("ref", (group) => group.column("id", { accessor: "id" }))
  .column("customer", { accessor: "customer" })
  .column("amount", { accessor: "amount" })
  .build();

const sheetOptions: WorkbookSheetOptions = {
  showGridLines: false,
  zoom: 85,
  tabColor: { rgb: "1F6FEB" },
  print: {
    orientation: "landscape",
    paperSize: "A4",
    fitTo: "width",
    margins: { top: 1, left: 0.5 },
    header: { center: "Invoices & credits" },
    footer: { left: [hf.sheetName], right: ["Page ", hf.pageNumber, " of ", hf.pageCount] },
    repeatHeaderRows: true,
    gridLines: true,
    headings: true,
    center: { horizontal: true },
  },
};

function buffered(options: WorkbookSheetOptions = sheetOptions) {
  return unzipWorkbookEntries(
    createWorkbook()
      .sheet("Cover")
      .sheet("Invoices", options)
      .table("invoices", { title: "Q1 invoices", schema, rows })
      .toUint8ArraySync(),
  );
}

async function streamed(options: WorkbookSheetOptions = sheetOptions) {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  workbook.sheet("Cover");
  const table = await workbook
    .sheet("Invoices", options)
    .table("invoices", { title: "Q1 invoices", schema });
  await table.commit({ rows });
  return unzipWorkbookEntries(await streamWorkbookBytes(workbook));
}

describe("sheet print setup and view", () => {
  for (const [mode, build] of [
    ["buffered", async (options?: WorkbookSheetOptions) => buffered(options)],
    ["stream", streamed],
  ] as const) {
    it(`writes print setup, view options and print titles (${mode})`, async () => {
      const entries = await build();
      expectWorkbookXmlToBeWellFormed(entries);
      const sheet = readWorkbookEntry(entries, "xl/worksheets/sheet2.xml");
      const workbook = readWorkbookEntry(entries, "xl/workbook.xml");

      expectWorksheetChildOrder(sheet);
      expectWorkbookChildOrder(workbook);
      expect(sheet).toContain(
        '<sheetPr><tabColor rgb="FF1F6FEB"/><pageSetUpPr fitToPage="1"/></sheetPr>',
      );
      expect(sheet).toContain(
        '<sheetView workbookViewId="0" showGridLines="0" zoomScale="85" zoomScaleNormal="85"/>',
      );
      expect(sheet).toContain(
        '<printOptions horizontalCentered="1" headings="1" gridLines="1"/>' +
          '<pageMargins left="0.5" right="0.7" top="1" bottom="0.75" header="0.3" footer="0.3"/>' +
          '<pageSetup paperSize="9" fitToWidth="1" fitToHeight="0" orientation="landscape"/>' +
          "<headerFooter><oddHeader>&amp;CInvoices &amp;&amp; credits</oddHeader>" +
          "<oddFooter>&amp;L&amp;A&amp;RPage &amp;P of &amp;N</oddFooter></headerFooter>",
      );
      // Title on row 1, group band on row 2, column headers on row 3: the title is not repeated.
      expect(workbook).toContain(
        '<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="1">&apos;Invoices&apos;!$2:$3</definedName></definedNames>',
      );
    });

    it(`repeats the title when asked (${mode})`, async () => {
      const entries = await build({ print: { repeatHeaderRows: { includeTitle: true } } });
      expect(readWorkbookEntry(entries, "xl/workbook.xml")).toContain(
        "&apos;Invoices&apos;!$1:$3</definedName>",
      );
    });

    it(`hides sheets and keeps Excel on a visible tab (${mode})`, async () => {
      const entries = await build({ visibility: "veryHidden" });
      const workbook = readWorkbookEntry(entries, "xl/workbook.xml");
      expect(workbook).toContain(
        '<sheet name="Invoices" sheetId="2" state="veryHidden" r:id="rId2"/>',
      );
      expect(workbook).not.toContain("<bookViews>");
    });
  }

  it("writes no new elements for a sheet without these options", () => {
    const entries = buffered({});
    const sheet = readWorkbookEntry(entries, "xl/worksheets/sheet2.xml");
    const workbook = readWorkbookEntry(entries, "xl/workbook.xml");
    for (const element of [
      "<sheetPr",
      "<printOptions",
      "<pageMargins",
      "<pageSetup",
      "<headerFooter",
    ]) {
      expect(sheet).not.toContain(element);
    }
    expect(workbook).not.toContain("<definedNames");
    expect(workbook).not.toContain("<bookViews");
    expect(workbook).not.toContain("state=");
  });

  it("points the active tab at the first visible sheet when the first sheet is hidden", () => {
    const workbook = readWorkbookEntry(
      unzipWorkbookEntries(
        createWorkbook().sheet("Data", { visibility: "hidden" }).sheet("Report").toUint8ArraySync(),
      ),
      "xl/workbook.xml",
    );
    expect(workbook).toContain(
      '<bookViews><workbookView firstSheet="1" activeTab="1"/></bookViews>',
    );
    expect(workbook).toContain('state="hidden"');
  });

  it("quotes sheet names with apostrophes in print titles", () => {
    const workbook = readWorkbookEntry(
      unzipWorkbookEntries(
        createWorkbook()
          .sheet("Bob's sales", { print: { repeatHeaderRows: true } })
          .table("invoices", { schema, rows, render: { groupHeaders: false } })
          .toUint8ArraySync(),
      ),
      "xl/workbook.xml",
    );
    expect(workbook).toContain("&apos;Bob&apos;&apos;s sales&apos;!$1:$1</definedName>");
  });

  it("rejects a workbook where every sheet is hidden", async () => {
    expect(() =>
      createWorkbook().sheet("Only", { visibility: "hidden" }).toUint8ArraySync(),
    ).toThrow("At least one sheet must be visible");

    const workbook = createWorkbookStream({ tempStorage: "memory" });
    workbook.sheet("Only", { visibility: "veryHidden" });
    await expect(streamWorkbookBytes(workbook)).rejects.toThrow(
      "At least one sheet must be visible",
    );
  });

  it("rejects values Excel cannot store", () => {
    expect(() => createWorkbook().sheet("A", { zoom: 5 })).toThrow("zoom 5");
    expect(() => createWorkbook().sheet("A", { tabColor: { rgb: "blue" } })).toThrow("tabColor");
    expect(() => createWorkbook().sheet("A", { print: { scale: 500 } })).toThrow("print.scale 500");
    expect(() => createWorkbook().sheet("A", { print: { fitTo: { width: 1.5 } } })).toThrow(
      "print.fitTo.width",
    );
    expect(() => createWorkbook().sheet("A", { print: { margins: { top: -1 } } })).toThrow(
      "print.margins.top",
    );
    expect(() =>
      createWorkbook().sheet("A", { print: { header: { center: "x".repeat(300) } } }),
    ).toThrow("Excel allows 255");
    expect(() =>
      createWorkbook()
        .sheet("A", { print: { repeatHeaderRows: true } })
        .toUint8ArraySync(),
    ).toThrow("has no table");
  });

  it("types print options", () => {
    expect(() =>
      createWorkbook().sheet("A", {
        // @ts-expect-error fitTo and scale size the page two different ways
        print: { fitTo: "page", scale: 80 },
      }),
    ).toThrow("keep one");
    // @ts-expect-error unknown paper size
    createWorkbook().sheet("A", { print: { paperSize: "A9" } });
    expect(() =>
      // @ts-expect-error unknown sheet visibility
      createWorkbook().sheet("A", { visibility: "collapsed" }),
    ).toThrow("visibility 'collapsed'");
    createWorkbook().sheet("A", {
      // @ts-expect-error a header field must come from headerFooter, not a raw code
      print: { footer: { right: [{ kind: "header-footer-field", code: "&Z" }] } },
    });
  });
});

import { describe, expect, it } from "vite-plus/test";
import {
  buildKitchenSinkBufferedBlob,
  buildKitchenSinkBufferedExample,
} from "./fixtures/kitchen-sink/buffered";
import { buildKitchenSinkStreamExample } from "./fixtures/kitchen-sink/stream";
import {
  expectWorkbookXmlToBeWellFormed,
  readWorkbookEntry,
  unzipWorkbookEntries,
} from "./support/xlsx";

describe("kitchen sink examples", () => {
  it("truncates the note that is over Excel's cell limit instead of failing", async () => {
    for (const entries of [
      unzipWorkbookEntries(buildKitchenSinkBufferedExample()),
      unzipWorkbookEntries(await buildKitchenSinkStreamExample()),
    ]) {
      const text = [...entries.values()].join("\n");

      expect(text).toContain("Audit trail: archived export, line by line.");
      expect(text).toContain("\u2026</t>");
    }
  });

  it("builds the buffered kitchen sink as a Blob with the same parts", async () => {
    const blob = await buildKitchenSinkBufferedBlob();

    expect(unzipWorkbookEntries(new Uint8Array(await blob.arrayBuffer()))).toEqual(
      unzipWorkbookEntries(buildKitchenSinkBufferedExample()),
    );
  });

  it("writes print setup, long dropdowns, notes, rich text and grouped sub-rows", async () => {
    for (const entries of [
      unzipWorkbookEntries(buildKitchenSinkBufferedExample()),
      unzipWorkbookEntries(await buildKitchenSinkStreamExample()),
    ]) {
      expectWorkbookXmlToBeWellFormed(entries);
      const workbook = readWorkbookEntry(entries, "xl/workbook.xml");
      const formulaColumns = readWorksheetByName(entries, "Formula Columns");
      const validation = readWorksheetByName(entries, "Validation");
      const grid = readWorksheetByName(entries, "Kitchen Sink Grid");
      const lookup = readWorksheetByName(entries, "_lists");

      expect(formulaColumns).toContain('<tabColor rgb="FF2563EB"/>');
      expect(formulaColumns).toContain('orientation="landscape"');
      expect(workbook).toMatch(/<definedName name="_xlnm.Print_Titles" localSheetId="\d+">/);
      expect(workbook).toContain('state="veryHidden"');
      expect(lookup).toContain("Office 40, Osaka");
      expect(validation).toContain("<formula1>typedXlsxList1</formula1>");
      expect(validation).toContain('<legacyDrawing r:id="rIdVml1"/>');
      expect(validation).toMatch(/<rPr>(<[^>]+>)*<strike\/>(<[^>]+>)*<\/rPr>/);
      expect(readWorksheetRelationshipsByName(entries, "Validation")).toContain("comments");
      expect(grid).toContain('outlineLevel="1"');
      expect(grid).toContain('<outlinePr summaryBelow="0"/>');
      // Data bar on revenue, color scale on the average order formula column.
      const charts = readWorksheetByName(entries, "Charts");
      expect(charts).toMatch(/<cfRule type="dataBar" priority="\d+">/);
      expect(charts).toMatch(/<cfRule type="colorScale" priority="\d+">/);
      expect(charts).toContain("<x14:conditionalFormattings>");
      expect(charts).toMatch(/<cfRule type="iconSet" priority="\d+"><iconSet iconSet="3Arrows">/);
    }
  });

  it("builds buffered and stream kitchen sink workbooks", async () => {
    buildKitchenSinkBufferedExample();
    await buildKitchenSinkStreamExample();
  });

  it("emits a structurally valid buffered kitchen sink workbook with conditional formatting", () => {
    const entries = unzipWorkbookEntries(buildKitchenSinkBufferedExample());

    expectWorkbookXmlToBeWellFormed(entries);

    const formulaColumnsSheet = readWorksheetByName(entries, "Formula Columns");
    const sparklineGallerySheet = readWorksheetByName(entries, "Sparkline Gallery");
    const styles = readWorkbookEntry(entries, "xl/styles.xml");
    const workbook = readWorkbookEntry(entries, "xl/workbook.xml");

    expect(workbook).toContain("Grouped Formula Scope");
    // The order number column holds digits as text: Excel's warning is off for its body cells.
    expect(readWorksheetByName(entries, "Kitchen Sink Grid")).toContain(
      '<ignoredErrors><ignoredError sqref="P3:P10 N16:N23" numberStoredAsText="1"/></ignoredErrors>',
    );
    expect(sparklineGallerySheet).toContain("<x14:sparklineGroups");
    expect(sparklineGallerySheet).toContain('<row r="4" ht="44" customHeight="1">');
    expect(sparklineGallerySheet).toContain('type="line"');
    expect(sparklineGallerySheet).toContain('type="column"');
    expect(sparklineGallerySheet).toContain('type="stacked"');
    expect(formulaColumnsSheet).toContain("<conditionalFormatting");
    // The sheet has a title, so data starts on row 3 and the totals row (7) stays unformatted.
    expect(formulaColumnsSheet).toContain('sqref="I3:I6"');
    expect(formulaColumnsSheet).toContain("($I3&lt;1000)");
    expect(formulaColumnsSheet).toContain("AND(($I3&gt;=5000),(H3&gt;=0.85))");
    // Typed fx helpers, a range criteria count and fx.call in summaries.
    // accountCode is declared last and placed after the customer, in column B.
    expect(formulaColumnsSheet).toMatch(/<c r="B3"[^>]*><f>UPPER\(LEFT\(TRIM\(A3\),3\)\)<\/f>/);
    expect(formulaColumnsSheet).toContain("<f>IFERROR(ROUNDUP((I3/F3),2),0)</f>");
    expect(formulaColumnsSheet).toContain("<f>COUNTIF(K3:K6,&quot;REVIEW&quot;)</f>");
    expect(formulaColumnsSheet).toContain("<f>MEDIAN(L3:L6)</f>");
    // rows(): one rule over the whole body, the column fixed and the row relative.
    expect(formulaColumnsSheet).toContain(
      '<conditionalFormatting sqref="A3:L6"><cfRule type="expression" dxfId=',
    );
    expect(formulaColumnsSheet).toContain("<formula>($K3=&quot;REVIEW&quot;)</formula>");
    // Four conditional formats; the pivot styles add theirs after them.
    expect(Number(/<dxfs count="(\d+)"/.exec(styles)?.[1])).toBeGreaterThanOrEqual(4);
    expect(styles).toContain("FFFEE2E2");
    expect(styles).toContain("FFDCFCE7");
  });

  it("declares every conditional formatting style it references", async () => {
    for (const entries of [
      unzipWorkbookEntries(buildKitchenSinkBufferedExample()),
      unzipWorkbookEntries(await buildKitchenSinkStreamExample()),
    ]) {
      const styles = readWorkbookEntry(entries, "xl/styles.xml");
      const dxfCount = Number(/<dxfs count="(\d+)"/.exec(styles)?.[1] ?? 0);
      const referenced = [...entries]
        .filter(([path]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(path))
        .flatMap(([, xml]) => [...xml.matchAll(/dxfId="(\d+)"/g)].map((match) => Number(match[1])));

      expect(referenced.length).toBeGreaterThan(0);
      expect(Math.max(...referenced)).toBeLessThan(dxfCount);
    }
  });

  it("emits validation xml in the kitchen sink examples", async () => {
    const bufferedEntries = unzipWorkbookEntries(buildKitchenSinkBufferedExample());
    const bufferedValidationSheet = readWorksheetByName(bufferedEntries, "Validation");
    const bufferedProtectedSheet = readWorksheetByName(bufferedEntries, "Protected Input");
    const bufferedHyperlinkSheet = readWorksheetByName(bufferedEntries, "Hyperlinks");
    const bufferedHyperlinkRels = readWorksheetRelationshipsByName(bufferedEntries, "Hyperlinks");
    const bufferedImagesSheet = readWorksheetByName(bufferedEntries, "Images");
    const bufferedImagesRels = readWorksheetRelationshipsByName(bufferedEntries, "Images");
    const bufferedDrawing = readWorkbookEntry(bufferedEntries, "xl/drawings/drawing1.xml");
    const bufferedStyles = readWorkbookEntry(bufferedEntries, "xl/styles.xml");
    const bufferedWorkbook = readWorkbookEntry(bufferedEntries, "xl/workbook.xml");

    expect(bufferedValidationSheet).toContain("<dataValidations");
    expect(bufferedValidationSheet).toContain('type="list"');
    expect(bufferedValidationSheet).toContain('type="whole"');
    expect(bufferedValidationSheet).toContain('type="date"');
    expect(bufferedProtectedSheet).toContain("<sheetProtection");
    expect(bufferedProtectedSheet).toContain('password="');
    expect(bufferedStyles).toContain('<protection locked="0"/>');
    expect(bufferedStyles).toContain('<protection hidden="1"/>');
    expect(bufferedHyperlinkSheet).toContain("<hyperlinks>");
    expect(bufferedHyperlinkRels).toContain("relationships/hyperlink");
    expect(bufferedImagesSheet).toContain("<drawing");
    expect(bufferedImagesRels).toContain("relationships/drawing");
    expect(bufferedDrawing).toContain("<xdr:oneCellAnchor>");
    expect(readWorksheetByName(bufferedEntries, "Charts")).toContain("<drawing");
    expect([...bufferedEntries.keys()].some((path) => path.startsWith("xl/charts/chart"))).toBe(
      true,
    );
    expect(bufferedEntries.has("xl/pivotTables/pivotTable1.xml")).toBe(true);
    expect(readWorkbookEntry(bufferedEntries, "xl/pivotTables/pivotTable2.xml")).toContain(
      'showDataAs="percentOfTotal"',
    );
    expect(readWorkbookEntry(bufferedEntries, "xl/pivotTables/pivotTable2.xml")).toMatch(
      /<pivotTableStyleInfo name="typed-xlsx Pivot \d+"/,
    );
    expect(readWorkbookEntry(bufferedEntries, "xl/pivotCache/pivotCacheDefinition2.xml")).toContain(
      'groupBy="quarters"',
    );
    expect(readWorksheetRelationshipsByName(bufferedEntries, "Pivot")).toContain("pivotTable");
    expect(bufferedEntries.has("xl/media/image1.png")).toBe(true);
    expect(bufferedEntries.has("xl/media/image2.png")).toBe(true);
    expect(bufferedEntries.has("xl/media/image3.png")).toBe(true);
    expect(bufferedWorkbook).toContain("<workbookProtection");
    expect(bufferedWorkbook).toContain('lockStructure="1"');
    expect(bufferedWorkbook).toContain('workbookPassword="');

    const streamedEntries = unzipWorkbookEntries(await buildKitchenSinkStreamExample());
    const streamedSparklineGallerySheet = readWorksheetByName(streamedEntries, "Sparkline Gallery");
    const streamedValidationSheet = readWorksheetByName(streamedEntries, "Validation");
    const streamedProtectedSheet = readWorksheetByName(streamedEntries, "Protected Input");
    const streamedHyperlinkSheet = readWorksheetByName(streamedEntries, "Hyperlinks");
    const streamedHyperlinkRels = readWorksheetRelationshipsByName(streamedEntries, "Hyperlinks");
    const streamedImagesSheet = readWorksheetByName(streamedEntries, "Images");
    const streamedImagesRels = readWorksheetRelationshipsByName(streamedEntries, "Images");
    const streamedDrawing = readWorkbookEntry(streamedEntries, "xl/drawings/drawing1.xml");
    const streamedStyles = readWorkbookEntry(streamedEntries, "xl/styles.xml");
    const streamedWorkbook = readWorkbookEntry(streamedEntries, "xl/workbook.xml");

    expect(streamedSparklineGallerySheet).toContain("<x14:sparklineGroups");
    expect(streamedSparklineGallerySheet).toContain('<row r="4" ht="44" customHeight="1">');
    expect(streamedValidationSheet).toContain("<dataValidations");
    expect(streamedValidationSheet).toContain('type="list"');
    expect(streamedValidationSheet).toContain('type="whole"');
    expect(streamedValidationSheet).toContain('type="date"');
    expect(streamedProtectedSheet).toContain("<sheetProtection");
    expect(streamedProtectedSheet).toContain('password="');
    expect(streamedStyles).toContain('<protection locked="0"/>');
    expect(streamedStyles).toContain('<protection hidden="1"/>');
    expect(streamedHyperlinkSheet).toContain("<hyperlinks>");
    expect(streamedHyperlinkRels).toContain("relationships/hyperlink");
    expect(streamedImagesSheet).toContain("<drawing");
    expect(streamedImagesRels).toContain("relationships/drawing");
    expect(streamedDrawing).toContain("<xdr:oneCellAnchor>");
    expect(readWorkbookEntry(streamedEntries, "xl/pivotCache/pivotCacheDefinition2.xml")).toContain(
      '<cacheField name="Years" numFmtId="0" databaseField="0">',
    );
    expect(streamedEntries.has("xl/media/image1.png")).toBe(true);
    expect(streamedEntries.has("xl/media/image2.png")).toBe(true);
    expect(streamedEntries.has("xl/media/image3.png")).toBe(true);
    expect(streamedWorkbook).toContain("<workbookProtection");
    expect(streamedWorkbook).toContain('lockStructure="1"');
    expect(streamedWorkbook).toContain('workbookPassword="');
  });
});

function readWorksheetByName(entries: Map<string, string>, sheetName: string) {
  const path = resolveWorksheetPathByName(entries, sheetName);
  return readWorkbookEntry(entries, path);
}

function readWorksheetRelationshipsByName(entries: Map<string, string>, sheetName: string) {
  const path = resolveWorksheetPathByName(entries, sheetName);
  const sheetFileName = path.split("/").pop();
  return readWorkbookEntry(entries, `xl/worksheets/_rels/${sheetFileName}.rels`);
}

function resolveWorksheetPathByName(entries: Map<string, string>, sheetName: string) {
  const workbookXml = readWorkbookEntry(entries, "xl/workbook.xml");
  const workbookRelsXml = readWorkbookEntry(entries, "xl/_rels/workbook.xml.rels");
  const sheetMatch = [
    ...workbookXml.matchAll(
      /<sheet name="([^"]+)" sheetId="\d+"(?: state="[^"]+")? r:id="([^"]+)"/g,
    ),
  ].find((match) => match[1] === sheetName);
  if (!sheetMatch?.[2]) {
    throw new Error(`Missing sheet '${sheetName}'.`);
  }

  const relationshipMatch = new RegExp(
    `<Relationship Id="${sheetMatch[2]}"[^>]+Target="([^"]+)"`,
  ).exec(workbookRelsXml);
  if (!relationshipMatch?.[1]) {
    throw new Error(`Missing worksheet relationship for '${sheetName}'.`);
  }

  return `xl/${relationshipMatch[1]}`;
}

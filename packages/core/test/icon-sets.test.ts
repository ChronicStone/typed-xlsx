import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook } from "../src";
import * as Internal from "../src/index-internal";
import { MemorySpoolFactory, MemoryWorkbookSink } from "./helpers";
import { expectWorksheetChildOrder } from "./support/ooxml-order";
import {
  expectWorkbookXmlToBeWellFormed,
  readWorkbookEntry,
  unzipWorkbookEntries,
} from "./support/xlsx";

type Row = { region: string; growth: number; score: number | null; label: string };
const rows: Row[] = [
  { region: "EMEA", growth: -0.05, score: 1, label: "a" },
  { region: "AMER", growth: 0.04, score: 3, label: "b" },
  { region: "APAC", growth: 0.2, score: null, label: "c" },
];

const schema = createExcelSchema<Row>()
  .column("region", { accessor: "region" })
  .column("growth", {
    accessor: "growth",
    format: "0%",
    iconSet: { icons: "3-arrows", steps: [0, 0.1] },
    summary: (s) => [s.formula("average")],
  })
  .column("score", {
    accessor: "score",
    iconSet: { icons: "5-ratings", iconOnly: true, reverse: true },
  })
  .column("rank", {
    formula: ({ refs }) => refs.column("score").mul(2),
    iconSet: { icons: "3-stars", steps: [20, 80], unit: "percentile" },
  })
  .build();

function sheetOf(bytes: Uint8Array) {
  const entries = unzipWorkbookEntries(bytes);
  expectWorkbookXmlToBeWellFormed(entries);
  const sheet = readWorkbookEntry(entries, "xl/worksheets/sheet1.xml");
  expectWorksheetChildOrder(sheet);
  return sheet;
}

describe("icon sets", () => {
  it("writes Excel 2007 icon sets over the body rows only", async () => {
    const workbook = createWorkbook();
    workbook.sheet("S").table("t", { schema, rows, title: "Growth" });
    const sheet = sheetOf(await workbook.toUint8Array());
    // Title row 1, header row 2, body rows 3 to 5, summary row 6.
    expect(sheet).toContain(
      '<conditionalFormatting sqref="B3:B5"><cfRule type="iconSet" priority="1"><iconSet iconSet="3Arrows"><cfvo type="percent" val="0"/><cfvo type="num" val="0"/><cfvo type="num" val="0.1"/></iconSet></cfRule></conditionalFormatting>',
    );
    expect(sheet).toContain(
      '<conditionalFormatting sqref="C3:C5"><cfRule type="iconSet" priority="2"><iconSet iconSet="5Rating" showValue="0" reverse="1"><cfvo type="percent" val="0"/><cfvo type="percent" val="20"/><cfvo type="percent" val="40"/><cfvo type="percent" val="60"/><cfvo type="percent" val="80"/></iconSet></cfRule></conditionalFormatting>',
    );
  });

  it("writes the sets only Excel 2010 has in the worksheet extension", async () => {
    const workbook = createWorkbook();
    workbook.sheet("S").table("t", { schema, rows });
    const sheet = sheetOf(await workbook.toUint8Array());
    // No empty 2007 block for the stars column.
    expect(sheet).not.toContain('sqref="D2:D4"');
    expect(sheet).toMatch(
      /<x14:cfRule type="iconSet" priority="3" id="\{1C05E751-[0-9A-F-]+\}"><x14:iconSet iconSet="3Stars"><x14:cfvo type="percent"><xm:f>0<\/xm:f><\/x14:cfvo><x14:cfvo type="percentile"><xm:f>20<\/xm:f><\/x14:cfvo><x14:cfvo type="percentile"><xm:f>80<\/xm:f><\/x14:cfvo><\/x14:iconSet><\/x14:cfRule><xm:sqref>D2:D4<\/xm:sqref>/,
    );
  });

  it("writes the same rules from the stream writer and in Excel table mode", async () => {
    const tableSchema = createExcelSchema<Row>({ mode: "excel-table" })
      .column("region", { accessor: "region" })
      .column("growth", { accessor: "growth", iconSet: { icons: "4-traffic-lights" } })
      .column("box", { accessor: "growth", iconSet: { icons: "5-boxes" } })
      .build();
    const buffered = createWorkbook();
    buffered.sheet("S").table("t", { schema: tableSchema, rows });
    const bufferedSheet = sheetOf(await buffered.toUint8Array());

    const sink = new MemoryWorkbookSink();
    const stream = Internal.StreamWorkbookBuilder.create({
      sink,
      spoolFactory: new MemorySpoolFactory(),
    });
    const table = await stream.sheet("S").table("t", { schema: tableSchema });
    await table.commit({ rows: rows.slice(0, 1) });
    await table.commit({ rows: rows.slice(1) });
    await stream.finish();
    const streamed = sheetOf(sink.toUint8Array());
    const conditional = (xml: string) =>
      [
        ...xml.matchAll(
          /<conditionalFormatting.*?<\/conditionalFormatting>|<x14:conditionalFormattings>.*?<\/x14:conditionalFormattings>/g,
        ),
      ].map((match) => match[0]);
    expect(conditional(streamed)).toEqual(conditional(bufferedSheet));
    expect(bufferedSheet).toContain('<iconSet iconSet="4TrafficLights">');
    expect(bufferedSheet).toContain('<x14:iconSet iconSet="5Boxes">');
  });

  it("checks options and values when the file is built", async () => {
    expect(() =>
      createExcelSchema<Row>().column("growth", {
        accessor: "growth",
        iconSet: { icons: "3-arrows", steps: [0.5, 0.1] },
      }),
    ).toThrow(/steps must go up/);
    expect(() =>
      createExcelSchema<Row>().column("growth", {
        accessor: "growth",
        iconSet: { icons: "4-arrows", steps: [1, 2] } as never,
      }),
    ).toThrow(/has 4 icons, so steps takes 3 values/);
    const text = createExcelSchema<Row>()
      .column("label", {
        accessor: "label",
        transform: ({ value }) => value,
        iconSet: { icons: "3-flags" },
      })
      .build();
    const workbook = createWorkbook();
    workbook.sheet("S").table("t", { schema: text, rows });
    await expect(workbook.toUint8Array()).rejects.toThrow(/has a iconSet, which needs numbers/);
  });
});

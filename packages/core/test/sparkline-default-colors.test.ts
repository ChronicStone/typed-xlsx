import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { a: string; jan: number; feb: number; mar: number };
const rows: Row[] = [
  { a: "Acme", jan: 5, feb: -9, mar: 3 },
  { a: "Globex", jan: -2, feb: 4, mar: -6 },
];
const schema = createExcelSchema<Row>()
  .column("a", { accessor: "a" })
  .column("jan", { accessor: "jan" })
  .column("feb", { accessor: "feb" })
  .column("mar", { accessor: "mar" })
  .column("line", { type: "sparkline", source: { from: "jan", to: "mar" } })
  .column("col", { type: "sparkline", source: ["jan", "feb", "mar"], sparklineType: "column" })
  .column("wl", { type: "sparkline", source: { from: "jan", to: "mar" }, sparklineType: "winLoss" })
  .build();

function groups(xml: string) {
  return [...xml.matchAll(/<x14:sparklineGroup [^>]*>(.*?)<\/x14:sparklineGroup>/g)].map(
    (m) => m[1]!,
  );
}

function expectColored(xml: string) {
  const found = groups(xml);
  expect(found).toHaveLength(3);
  for (const group of found) {
    // Excel draws column and win/loss sparklines only with a series color.
    expect(group).toMatch(/<x14:colorSeries rgb="FF[0-9A-F]{6}"\/>/);
    expect(group).toMatch(/<x14:colorNegative rgb="FF[0-9A-F]{6}"\/>/);
    expect(group).toMatch(/<x14:colorMarkers rgb="FF[0-9A-F]{6}"\/>/);
  }
}

describe("sparkline colors without a style", () => {
  it("are written from the theme (buffered)", () => {
    const bytes = createWorkbook().sheet("S").table("t", { schema, rows }).toUint8ArraySync();
    expectColored(unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!);
  });

  it("are written from the theme (stream)", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook.sheet("S").table("t", { schema });
    await table.commit({ rows });
    const sink = new MemoryWorkbookSink();
    await workbook.pipeTo(
      new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
    );
    expectColored(unzipWorkbookEntries(sink.toUint8Array()).get("xl/worksheets/sheet1.xml")!);
  });
});

describe("default sparkline colors", () => {
  it("match the default theme's sparkline tokens", async () => {
    const { DEFAULT_SPARKLINE_COLORS } = await import("../src/sparkline/runtime");
    const { spreadsheetThemes } = await import("../src");
    const colors = spreadsheetThemes.classic.tokens.colors;
    expect(DEFAULT_SPARKLINE_COLORS).toEqual({
      series: colors.sparklineSeries,
      markers: colors.sparklineMarkers,
      first: colors.sparklineFirst,
      last: colors.sparklineLast,
      high: colors.sparklineHigh,
      low: colors.sparklineLow,
      negative: colors.sparklineNegative,
      axis: colors.sparklineAxis,
    });
  });

  it("give way to a style color", () => {
    const styled = createExcelSchema<Row>()
      .column("jan", { accessor: "jan" })
      .column("feb", { accessor: "feb" })
      .column("s", {
        type: "sparkline",
        source: ["jan", "feb"],
        sparklineType: "column",
        style: { series: "#7C3AED" },
      })
      .build();
    const bytes = createWorkbook()
      .sheet("S")
      .table("t", { schema: styled, rows })
      .toUint8ArraySync();
    const xml = unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!;
    expect(xml).toContain('<x14:colorSeries rgb="FF7C3AED"/>');
  });
});

describe("a sparkline column over a record's sub-rows", () => {
  type Line = { id: string; sub: string[] };
  const subRowSchema = createExcelSchema<Line>()
    .column("id", { accessor: "id" })
    .column("sub", { accessor: "sub" })
    .column("jan", { accessor: () => 1 })
    .column("feb", { accessor: () => 2 })
    .column("line", { type: "sparkline", source: { from: "jan", to: "feb" } })
    .build();
  const subRows: Line[] = [{ id: "a", sub: ["x", "y"] }];
  const merges = (bytes: Uint8Array) =>
    [
      ...unzipWorkbookEntries(bytes)
        .get("xl/worksheets/sheet1.xml")!
        .matchAll(/<mergeCell ref="([^"]+)"/g),
    ].map((match) => match[1]);

  it("is not merged, in the stream as in the buffered builder", async () => {
    const buffered = createWorkbook()
      .sheet("S")
      .table("t", { schema: subRowSchema, rows: subRows })
      .toUint8ArraySync();
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook.sheet("S").table("t", { schema: subRowSchema });
    await table.commit({ rows: subRows });
    const sink = new MemoryWorkbookSink();
    await workbook.pipeTo(
      new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
    );
    expect(merges(buffered)).toEqual(["A2:A3", "C2:C3", "D2:D3"]);
    expect(merges(sink.toUint8Array())).toEqual(merges(buffered));
  });
});

import { describe, expect, it } from "vite-plus/test";
import * as core from "../src/core";
import { createWorkbook as createFullWorkbook } from "../src";
import { unzipWorkbookEntries } from "./support/xlsx";

type Sale = { month: string; revenue: number };

const schema = core
  .createExcelSchema<Sale>()
  .column("month", { accessor: "month" })
  .column("revenue", { accessor: "revenue", format: "#,##0" })
  .build();
const rows: Sale[] = [
  { month: "Jan", revenue: 10 },
  { month: "Feb", revenue: 12 },
];

describe('"typed-xlsx/core"', () => {
  it("writes the same file as the full build for a table", () => {
    const fromCore = core
      .createWorkbook()
      .sheet("S")
      .table("t", { schema, rows })
      .toUint8ArraySync();
    const fromFull = createFullWorkbook()
      .sheet("S")
      .table("t", { schema, rows })
      .toUint8ArraySync();
    expect(fromCore).toEqual(fromFull);
  });

  it("writes data bars and color scales, with their extension, like the full build", () => {
    const visual = core
      .createExcelSchema<Sale>()
      .column("month", { accessor: "month" })
      .column("revenue", { accessor: "revenue", dataBar: {}, colorScale: {} })
      .build();
    const fromCore = core
      .createWorkbook()
      .sheet("S")
      .table("t", { schema: visual, rows })
      .toUint8ArraySync();
    const fromFull = createFullWorkbook()
      .sheet("S")
      .table("t", { schema: visual, rows })
      .toUint8ArraySync();
    expect(fromCore).toEqual(fromFull);
    const sheet = unzipWorkbookEntries(fromCore).get("xl/worksheets/sheet1.xml")!;
    expect(sheet).toContain("<dataBar");
    expect(sheet).toContain("<colorScale>");
    // The Excel 2010 data bar sits in the worksheet's extLst, without any sparkline.
    expect(sheet).toMatch(/<extLst><ext [^>]*><x14:conditionalFormattings>/);
    expect(sheet).not.toContain("sparklineGroup");
  });

  it("explains that charts and pivot tables need the full build", () => {
    const sheet = core.createWorkbook().sheet("S").table("t", { schema, rows }) as any;
    const message =
      'Charts and pivot tables are not part of "typed-xlsx/core". Import createWorkbook from "typed-xlsx" to use them.';
    expect(() => sheet.chart("c", () => ({ marks: [] }))).toThrow(message);
    expect(() => sheet.pivot("p", () => ({}))).toThrow(message);
  });

  it("explains that sparkline columns need the full build", () => {
    const withTrend = core
      .createExcelSchema<Sale>()
      .column("month", { accessor: "month" })
      .column("revenue", { accessor: "revenue" })
      .column("spark", { type: "sparkline", source: ["revenue"] })
      .build();
    // A type error in TypeScript (see type-errors/workbook.ts); JavaScript callers get this.
    expect(() =>
      core
        .createWorkbook()
        .sheet("S")
        .table("t", { schema: withTrend, rows } as never)
        .toUint8ArraySync(),
    ).toThrow('Sparkline columns are not part of "typed-xlsx/core"');
    const full = createFullWorkbook()
      .sheet("S")
      .table("t", { schema: withTrend, rows })
      .toUint8ArraySync();
    expect(unzipWorkbookEntries(full).get("xl/worksheets/sheet1.xml")).toContain("sparklineGroup");
  });

  it("does not offer chart() or pivot() in its types", () => {
    const sheet = core.createWorkbook().sheet("S").table("t", { schema, rows });
    // @ts-expect-error charts are not part of typed-xlsx/core
    expect(sheet.chart).toBeTypeOf("function");
    // @ts-expect-error pivot tables are not part of typed-xlsx/core
    expect(sheet.pivot).toBeTypeOf("function");
  });
});

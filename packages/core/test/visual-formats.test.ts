import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream, spreadsheetThemes } from "../src";
import { readWorkbookEntry, unzipWorkbookEntries } from "./support/xlsx";

/** Data bars and color scales: column options written as native conditional formats. */

type Region = { region: string; revenue: number; margin: number | null; growth: number };

const rows: Region[] = [
  { region: "North", revenue: 120, margin: 0.42, growth: 0.18 },
  { region: "South", revenue: 64, margin: null, growth: -0.07 },
  { region: "East", revenue: 98, margin: 0.31, growth: 0.04 },
];

const schema = createExcelSchema<Region>()
  .column("region", { header: "Region", accessor: "region", summary: (s) => [s.label("Total")] })
  .column("revenue", {
    header: "Revenue",
    accessor: "revenue",
    dataBar: {},
    summary: (s) => [s.formula("sum")],
  })
  .column("margin", {
    header: "Margin",
    accessor: "margin",
    colorScale: { colors: "white-green", min: 0, max: 0.5 },
  })
  .column("growth", {
    header: "Growth",
    accessor: "growth",
    colorScale: {},
    dataBar: { color: { rgb: "16A34A" }, negativeColor: { rgb: "#DC2626" }, gradient: true },
  })
  .build();

function sheetXml(bytes: Uint8Array, sheet = 1) {
  return readWorkbookEntry(unzipWorkbookEntries(bytes), `xl/worksheets/sheet${sheet}.xml`);
}

function buffered(build: (workbook: ReturnType<typeof createWorkbook>) => void) {
  const workbook = createWorkbook();
  build(workbook);
  return workbook.toUint8ArraySync();
}

async function streamBytes(
  tables: Array<{ schema: any; rows: any[]; options?: Record<string, unknown>; batches?: number }>,
) {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  const sheet = workbook.sheet("S");
  for (const [index, table] of tables.entries()) {
    const handle = await sheet.table(`t${index}`, {
      schema: table.schema,
      ...table.options,
    } as never);
    const size = Math.ceil(table.rows.length / (table.batches ?? 1)) || 1;
    for (let offset = 0; offset < table.rows.length; offset += size) {
      await handle.commit({ rows: table.rows.slice(offset, offset + size) });
    }
  }
  return new Uint8Array(await new Response(workbook.toReadableStream()).arrayBuffer());
}

/** The part of a sheet after `</sheetData>`: merges, conditional formats, extensions. */
const tail = (xml: string) => xml.slice(xml.indexOf("</sheetData>"));
const blocks = (xml: string) =>
  [...xml.matchAll(/<conditionalFormatting sqref="([^"]+)">(.*?)<\/conditionalFormatting>/g)].map(
    ([, sqref, body]) => ({ sqref, body }),
  );

describe("color scales", () => {
  it("writes 2- and 3-color scales over the data rows only", () => {
    const xml = sheetXml(
      buffered((workbook) => workbook.sheet("S").table("t", { schema, rows, title: "Regions" })),
    );
    // Row 1 title, row 2 header, rows 3-5 data, row 6 summary.
    expect(blocks(xml).find((block) => block.sqref === "C3:C5")?.body).toBe(
      '<cfRule type="colorScale" priority="2"><colorScale><cfvo type="num" val="0"/><cfvo type="num" val="0.5"/><color rgb="FFFCFCFF"/><color rgb="FF63BE7B"/></colorScale></cfRule>',
    );
    expect(blocks(xml).find((block) => block.sqref === "D3:D5")?.body).toContain(
      '<cfRule type="colorScale" priority="3"><colorScale><cfvo type="min"/><cfvo type="percentile" val="50"/><cfvo type="max"/><color rgb="FFF8696B"/><color rgb="FFFFEB84"/><color rgb="FF63BE7B"/></colorScale></cfRule>',
    );
  });

  it("maps presets and a fixed middle value", () => {
    const scaled = createExcelSchema<{ v: number }>()
      .column("a", { accessor: "v", colorScale: { colors: "green-yellow-red", mid: 0 } })
      .column("b", { accessor: "v", colorScale: { colors: "red-white" } })
      .column("c", {
        accessor: "v",
        colorScale: { colors: [{ rgb: "000000" }, { rgb: "#111111" }, { rgb: "FF222222" }] },
      })
      .build();
    const xml = sheetXml(
      buffered((workbook) => workbook.sheet("S").table("t", { schema: scaled, rows: [{ v: 1 }] })),
    );
    const [a, b, c] = blocks(xml).map((block) => block.body);
    expect(a).toContain(
      '<cfvo type="min"/><cfvo type="num" val="0"/><cfvo type="max"/><color rgb="FF63BE7B"/><color rgb="FFFFEB84"/><color rgb="FFF8696B"/>',
    );
    expect(b).toContain('<color rgb="FFF8696B"/><color rgb="FFFCFCFF"/>');
    expect(c).toContain('<color rgb="FF000000"/><color rgb="FF111111"/><color rgb="FF222222"/>');
  });
});

describe("data bars", () => {
  it("writes the 2007 rule with an id and the 2010 rule in the worksheet extensions", () => {
    const xml = sheetXml(buffered((workbook) => workbook.sheet("S").table("t", { schema, rows })));
    const revenue = blocks(xml).find((block) => block.sqref === "B2:B4")!.body;
    const id = /<x14:id>(\{[0-9A-F-]+\})<\/x14:id>/.exec(revenue)![1]!;
    expect(id).toMatch(/^\{[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-8[0-9A-F]{3}-[0-9A-F]{12}\}$/);
    expect(revenue).toBe(
      `<cfRule type="dataBar" priority="1"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar><extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:id>${id}</x14:id></ext></extLst></cfRule>`,
    );
    expect(xml).toContain(
      `<x14:cfRule type="dataBar" id="${id}"><x14:dataBar minLength="0" maxLength="100" border="1" gradient="0" negativeBarBorderColorSameAsPositive="0"><x14:cfvo type="autoMin"/><x14:cfvo type="autoMax"/><x14:borderColor rgb="FF638EC6"/><x14:negativeFillColor rgb="FFFF0000"/><x14:negativeBorderColor rgb="FFFF0000"/><x14:axisColor rgb="FF000000"/></x14:dataBar></x14:cfRule><xm:sqref>B2:B4</xm:sqref>`,
    );
    // Gradient bars leave out gradient="0" and keep their colors.
    expect(xml).toMatch(
      /<x14:dataBar minLength="0" maxLength="100" border="1" negativeBarBorderColorSameAsPositive="0"><x14:cfvo type="autoMin"\/><x14:cfvo type="autoMax"\/><x14:borderColor rgb="FF16A34A"\/><x14:negativeFillColor rgb="FFDC2626"\/>/,
    );
  });

  it("writes fixed ends and hides the value for bar-only bars", () => {
    const fixed = createExcelSchema<{ v: number }>()
      .column("v", { accessor: "v", dataBar: { min: 0, max: 100, barOnly: true } })
      .build();
    const xml = sheetXml(
      buffered((workbook) => workbook.sheet("S").table("t", { schema: fixed, rows: [{ v: 5 }] })),
    );
    expect(xml).toContain(
      '<dataBar showValue="0"><cfvo type="num" val="0"/><cfvo type="num" val="100"/><color rgb="FF638EC6"/></dataBar>',
    );
    expect(xml).toContain(
      '<x14:cfvo type="num"><xm:f>0</xm:f></x14:cfvo><x14:cfvo type="num"><xm:f>100</xm:f></x14:cfvo>',
    );
  });

  it("gives every data bar its own id, the same on every build", () => {
    const build = () =>
      buffered((workbook) => {
        workbook.sheet("A").table("t", { schema, rows });
        workbook.sheet("B").table("t", { schema, rows });
      });
    const first = build();
    const ids = [sheetXml(first, 1), sheetXml(first, 2)].flatMap((xml) =>
      [...xml.matchAll(/<x14:id>([^<]+)<\/x14:id>/g)].map((match) => match[1]),
    );
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    expect(sheetXml(build(), 2)).toBe(sheetXml(first, 2));
  });

  it("puts the conditional formatting extension before sparklines in one extLst", () => {
    type Monthly = { jan: number; feb: number; mar: number };
    const withSparkline = createExcelSchema<Monthly>()
      .column("jan", { accessor: "jan", dataBar: {} })
      .column("feb", { accessor: "feb" })
      .column("mar", { accessor: "mar" })
      .column("trend", { type: "sparkline", source: ["jan", "feb", "mar"] })
      .build();
    const xml = sheetXml(
      buffered((workbook) =>
        workbook
          .sheet("S")
          .table("t", { schema: withSparkline, rows: [{ jan: 1, feb: 2, mar: 3 }] }),
      ),
    );
    expect(xml.match(/<extLst>/g)).toHaveLength(2); // the cfRule's own, and the worksheet's
    const worksheetExtensions = xml.slice(xml.lastIndexOf("<extLst>"));
    expect(worksheetExtensions.indexOf("{78C0D931-6437-407d-A8EE-F0AAD7539E65}")).toBeGreaterThan(
      0,
    );
    expect(worksheetExtensions.indexOf("{78C0D931-6437-407d-A8EE-F0AAD7539E65}")).toBeLessThan(
      worksheetExtensions.indexOf("{05C60535-1F16-4fd2-B633-F4F36F0B64E0}"),
    );
    expect(worksheetExtensions.endsWith("</extLst></worksheet>")).toBe(true);
  });
});

describe("data bars and color scales with other rules", () => {
  it("writes conditional styles first, then the color scale, then the data bar", () => {
    const combined = createExcelSchema<{ v: number }>()
      .column("v", {
        accessor: "v",
        conditionalStyle: (rules) =>
          rules.when(({ refs }) => refs.column("v").gt(10), { fill: { color: { rgb: "FEE2E2" } } }),
        colorScale: {},
        dataBar: {},
      })
      .build();
    const xml = sheetXml(
      buffered((workbook) =>
        workbook.sheet("S").table("t", { schema: combined, rows: [{ v: 5 }] }),
      ),
    );
    expect(blocks(xml)).toHaveLength(1);
    expect(
      [...blocks(xml)[0]!.body.matchAll(/<cfRule type="(\w+)"[^>]*priority="(\d+)"/g)].map(
        ([, type, priority]) => `${type}:${priority}`,
      ),
    ).toEqual(["expression:1", "colorScale:2", "dataBar:3"]);
  });

  it("covers an Excel table's data rows, not its totals row", () => {
    const table = createExcelSchema<{ v: number }>({ mode: "excel-table" })
      .column("v", { header: "V", accessor: "v", dataBar: {}, totalsRow: { function: "sum" } })
      .build();
    const xml = sheetXml(
      buffered((workbook) =>
        workbook
          .sheet("S")
          .table("t", { schema: table, rows: [{ v: 1 }, { v: 2 }], totalsRow: true }),
      ),
    );
    expect(blocks(xml).map((block) => block.sqref)).toEqual(["A2:A3"]);
    expect(xml).toContain("<xm:sqref>A2:A3</xm:sqref>");
  });

  it("shifts each table's range with the table", () => {
    const xml = sheetXml(
      buffered((workbook) =>
        workbook
          .sheet("S", { tablesPerRow: 2 })
          .table("a", { schema, rows })
          .table("b", { schema, rows: rows.slice(0, 2) }),
      ),
    );
    const sqrefs = blocks(xml).map((block) => block.sqref);
    expect(sqrefs).toEqual(["B2:B4", "C2:C4", "D2:D4", "G2:G3", "H2:H3", "I2:I3"]);
    expect([...xml.matchAll(/<xm:sqref>([^<]+)<\/xm:sqref>/g)].map((m) => m[1])).toEqual([
      "B2:B4",
      "D2:D4",
      "G2:G3",
      "I2:I3",
    ]);
  });

  it("writes nothing for a table without rows", () => {
    const xml = sheetXml(
      buffered((workbook) => workbook.sheet("S").table("t", { schema, rows: [] })),
    );
    expect(xml).not.toContain("<conditionalFormatting");
    expect(xml).not.toContain("<extLst>");
  });

  it("writes the same rules from the stream builder, across batches", async () => {
    // Two tables stacked on the sheet, the first committed in three batches.
    const expected = tail(
      sheetXml(
        buffered((workbook) =>
          workbook
            .sheet("S")
            .table("t0", { schema, rows })
            .table("t1", { schema, rows: rows.slice(0, 2) }),
        ),
      ),
    );
    const streamed = tail(
      sheetXml(
        await streamBytes([
          { schema, rows, batches: 3 },
          { schema, rows: rows.slice(0, 2) },
        ]),
      ),
    );
    expect(streamed).toBe(expected);
    expect(blocks(streamed).map((block) => block.sqref)).toEqual([
      "B2:B4",
      "C2:C4",
      "D2:D4",
      "B8:B9",
      "C8:C9",
      "D8:D9",
    ]);
  });
});

describe("theme colors and option checks", () => {
  it("takes colors from the theme unless the column sets its own", () => {
    const theme = spreadsheetThemes.ocean.extend({
      tokens: { colors: { dataBar: "0EA5E9", colorScaleLow: "FFFFFF" } },
    });
    const themed = createExcelSchema<{ v: number }>()
      .column("a", { accessor: "v", dataBar: {}, colorScale: {} })
      .column("b", { accessor: "v", dataBar: { color: { rgb: "111111" } } })
      .theme(theme)
      .build();
    const xml = sheetXml(
      buffered((workbook) => workbook.sheet("S").table("t", { schema: themed, rows: [{ v: 1 }] })),
    );
    const [a, b] = blocks(xml).map((block) => block.body);
    expect(a).toContain('<color rgb="FFFFFFFF"/><color rgb="FFFFEB84"/>');
    expect(a).toContain('<color rgb="FF0EA5E9"/>');
    expect(b).toContain('<color rgb="FF111111"/>');
  });

  it.each([
    [{ dataBar: { min: 10, max: 10 } }, "dataBar.min (10) must be below dataBar.max (10)"],
    [{ dataBar: { max: Number.NaN } }, "dataBar.max is NaN"],
    [{ colorScale: { min: 0, mid: -1 } }, "colorScale.min (0) must be below colorScale.mid (-1)"],
    [{ colorScale: { colors: "white-green" as const, mid: 1 } }, "colorScale.mid sets the middle"],
    [{ dataBar: { color: { rgb: "blue" } } }, 'Color "blue" is not a hex color'],
  ])("rejects %j", (options, message) => {
    expect(() => {
      const bad = createExcelSchema<{ v: number }>()
        .column("v", { accessor: "v", ...options } as never)
        .build();
      buffered((workbook) => workbook.sheet("S").table("t", { schema: bad, rows: [{ v: 1 }] }));
    }).toThrow(message);
  });
});

describe("data bars and color scales on values that are not numbers", () => {
  const textSchema = createExcelSchema<Region>()
    .column("label", {
      accessor: "revenue",
      transform: ({ value }) => value.toFixed(2),
      colorScale: {},
    })
    .build();
  const message =
    /Column 'label' has a colorScale, which needs numbers, and got the text "120\.00"\. Return a number or null/;

  it("throws when a transform returns text (buffered)", () => {
    expect(() =>
      createWorkbook().sheet("S").table("t", { schema: textSchema, rows }).toUint8ArraySync(),
    ).toThrow(message);
  });

  it("throws when a transform returns text (stream)", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook.sheet("S").table("t", { schema: textSchema });
    await expect(table.commit({ rows })).rejects.toThrow(message);
    await workbook.dispose();
  });

  it("accepts a transform that returns numbers", () => {
    const lengths = createExcelSchema<Region>()
      .column("length", {
        accessor: "region",
        transform: ({ value }) => value.length,
        dataBar: {},
      })
      .build();
    const xml = sheetXml(
      createWorkbook().sheet("S").table("t", { schema: lengths, rows }).toUint8ArraySync(),
    );
    expect(xml).toContain("<dataBar");
  });
});

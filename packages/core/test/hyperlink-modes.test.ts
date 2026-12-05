import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { EXCEL_MAX_SHEET_HYPERLINKS } from "../src/workbook/internal/hyperlinks";
import { richText } from "../src/rich-text";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { id: number; url: string };

const LIMIT = EXCEL_MAX_SHEET_HYPERLINKS;

const rowsOf = (count: number, start = 0): Row[] =>
  Array.from({ length: count }, (_, index) => ({
    id: start + index,
    url: `https://example.com/${start + index}`,
  }));

function linkSchema(as?: "auto" | "link" | "formula") {
  return createExcelSchema<Row>()
    .column("id", { type: "hyperlink", accessor: "id", target: (row) => row.url, as })
    .build();
}

async function toBytes(workbook: ReturnType<typeof createWorkbookStream>) {
  return new Uint8Array(await new Response(workbook.toReadableStream()).arrayBuffer());
}

/** One sheet, one table per entry of `tables`, in both writers. */
async function writeBoth(
  schema: ReturnType<typeof linkSchema>,
  tables: Row[][],
): Promise<Record<"buffered" | "stream", Map<string, string>>> {
  let buffered = createWorkbook().sheet("Links", { tablesPerRow: 1 });
  tables.forEach((rows, index) => {
    buffered = buffered.table(`t${index}`, { schema, rows });
  });
  const stream = createWorkbookStream({ tempStorage: "memory" });
  const sheet = stream.sheet("Links", { tablesPerRow: 1 });
  for (const [index, rows] of tables.entries()) {
    const table = await sheet.table(`t${index}`, { schema });
    await table.commit({ rows });
  }
  return {
    buffered: unzipWorkbookEntries(buffered.toUint8ArraySync()),
    stream: unzipWorkbookEntries(await toBytes(stream)),
  };
}

const sheet = (entries: Map<string, string>) => entries.get("xl/worksheets/sheet1.xml")!;
const recordCount = (xml: string) => xml.match(/<hyperlink /g)?.length ?? 0;
/** `[match, ref, formula, cached]` of every formula cell, without the style id. */
const formulaCells = (xml: string) =>
  [...xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*><f>([^<]*)<\/f>(?:<v>([^<]*)<\/v>)?<\/c>/g)].map(
    ([, ref, formula, cached]) => ["", ref, formula, cached] as const,
  );
const cell = (xml: string, ref: string) =>
  new RegExp(`<c r="${ref}"[^>]*?(?:/>|>.*?</c>)`).exec(xml)?.[0];

// Each case writes 65,000+ rows in both builders.
describe("hyperlinks past Excel's per-sheet limit", { timeout: 60_000 }, () => {
  it("writes 65,530 links as records and nothing else", async () => {
    for (const [writer, entries] of Object.entries(
      await writeBoth(linkSchema(), [rowsOf(LIMIT)]),
    )) {
      const xml = sheet(entries);
      expect(recordCount(xml), writer).toBe(LIMIT);
      expect(formulaCells(xml), writer).toHaveLength(0);
    }
  });

  it("writes the 65,531st link as a HYPERLINK() formula with its value cached", async () => {
    const both = await writeBoth(linkSchema(), [rowsOf(LIMIT + 1)]);
    for (const [writer, entries] of Object.entries(both)) {
      const xml = sheet(entries);
      expect(recordCount(xml), writer).toBe(LIMIT);
      const last = LIMIT + 2;
      expect(cell(xml, `A${last}`), writer).toMatch(
        new RegExp(
          `^<c r="A${last}" s="\\d+"><f>HYPERLINK\\(&quot;https://example.com/${LIMIT}&quot;,${LIMIT}\\)</f><v>${LIMIT}</v></c>$`,
        ),
      );
      // The formula cell keeps the link style of the cells before it.
      expect(/ s="(\d+)"/.exec(cell(xml, `A${last}`)!)![1]).toBe(
        / s="(\d+)"/.exec(cell(xml, `A${last - 1}`)!)![1],
      );
      expect(entries.get("xl/worksheets/_rels/sheet1.xml.rels")!.match(/hyperlink"/g)).toHaveLength(
        LIMIT,
      );
    }
    expect(formulaCells(sheet(both.stream))).toEqual(formulaCells(sheet(both.buffered)));
  });

  it("counts the links of every table on the sheet", async () => {
    const both = await writeBoth(linkSchema(), [rowsOf(LIMIT - 10), rowsOf(15, LIMIT)]);
    for (const [writer, entries] of Object.entries(both)) {
      const xml = sheet(entries);
      expect(recordCount(xml), writer).toBe(LIMIT);
      expect(
        formulaCells(xml).map((match) => match[3]),
        writer,
      ).toEqual(["10", "11", "12", "13", "14"].map((offset) => String(LIMIT + Number(offset))));
    }
  });

  it("spends the last links row by row when a record spans sub-rows, in both writers", async () => {
    // Two link columns, two sub-rows each: 4 links per record. 16,382 records use 65,528 links,
    // so the last record has 2 left: the two on its first row, not column A's two.
    const schema = createExcelSchema<Row>()
      .column("a", { type: "hyperlink", accessor: (row) => [row.id, -row.id], target: "url" })
      .column("b", { type: "hyperlink", accessor: (row) => [row.id, -row.id], target: "url" })
      .build() as unknown as ReturnType<typeof linkSchema>;
    const both = await writeBoth(schema, [rowsOf(16_383)]);
    const lastRow = 1 + 16_383 * 2;
    for (const [writer, entries] of Object.entries(both)) {
      const xml = sheet(entries);
      expect(recordCount(xml), writer).toBe(LIMIT);
      expect(
        formulaCells(xml).map((match) => match[1]),
        writer,
      ).toEqual([`A${lastRow}`, `B${lastRow}`]);
    }
  });

  it('throws at the 65,531st link with as: "link", naming the sheet and column', async () => {
    const schema = linkSchema("link");
    const rows = rowsOf(LIMIT + 1);
    expect(() =>
      createWorkbook().sheet("Links").table("t", { schema, rows }).toUint8ArraySync(),
    ).toThrow(/Sheet 'Links' would need more than 65,530 hyperlinks \(column 'id'\)/);
    const stream = createWorkbookStream({ tempStorage: "memory" });
    const table = await stream.sheet("Links").table("t", { schema });
    await table.commit({ rows: rows.slice(0, LIMIT) });
    await expect(table.commit({ rows: rows.slice(LIMIT) })).rejects.toThrow(
      /Sheet 'Links' would need more than 65,530 hyperlinks \(column 'id'\)/,
    );
    await stream.dispose();
  });

  it("gives a failed batch's links back to the sheet", async () => {
    const schema = createExcelSchema<Row & { bad?: boolean }>()
      .column("id", {
        type: "hyperlink",
        accessor: (row) => {
          if (row.bad) throw new Error("boom");
          return row.id;
        },
        target: (row) => row.url,
      })
      .build();
    const stream = createWorkbookStream({ tempStorage: "memory" });
    const table = await stream.sheet("Links").table("t", { schema });
    await table.commit({ rows: rowsOf(LIMIT - 1) });
    await expect(
      table.commit({ rows: [...rowsOf(1, LIMIT - 1), { id: 0, url: "x", bad: true }] }),
    ).rejects.toThrow("boom");
    await table.commit({ rows: rowsOf(2, LIMIT - 1) });
    const xml = sheet(unzipWorkbookEntries(await toBytes(stream)));
    expect(recordCount(xml)).toBe(LIMIT);
    expect(formulaCells(xml)).toHaveLength(1);
    expect(formulaCells(xml)[0]![1]).toBe(`A${LIMIT + 2}`);
  });
});

describe('hyperlinks with as: "formula"', () => {
  type LinkRow = {
    label: string | number | boolean | Date | null;
    url: string;
  };

  async function formulaSheet(schema: any, rows: object[]) {
    const buffered = sheet(
      unzipWorkbookEntries(
        createWorkbook().sheet("S").table("t", { schema, rows }).toUint8ArraySync(),
      ),
    );
    const stream = createWorkbookStream({ tempStorage: "memory" });
    const table = await stream.sheet("S").table("t", { schema });
    await table.commit({ rows });
    const streamed = sheet(unzipWorkbookEntries(await toBytes(stream)));
    // Header cells and style ids differ between the writers; the formula cells do not.
    expect(formulaCells(streamed)).toEqual(formulaCells(buffered));
    expect(recordCount(buffered) + recordCount(streamed)).toBe(0);
    return buffered;
  }

  it("writes every value type as the display and caches it", async () => {
    const schema = createExcelSchema<LinkRow>()
      .column("label", {
        type: "hyperlink",
        accessor: "label",
        target: (row) => row.url,
        as: "formula",
        style: (row) => (row.label instanceof Date ? { numFmt: "yyyy-mm-dd" } : undefined),
      })
      .build();
    const xml = await formulaSheet(schema, [
      { label: 'Say "hi" & bye', url: 'https://example.com/?q="a"&b=1' },
      { label: 1.5e21, url: "https://example.com/n" },
      { label: true, url: "https://example.com/b" },
      { label: new Date(Date.UTC(2026, 2, 14)), url: "https://example.com/d" },
      { label: null, url: "#'Other sheet'!A1" },
    ]);
    const cells = formulaCells(xml).map(([, ref, formula, cached]) => [ref, formula, cached]);
    expect(cells).toEqual([
      [
        "A2",
        "HYPERLINK(&quot;https://example.com/?q=&quot;&quot;a&quot;&quot;&amp;b=1&quot;,&quot;Say &quot;&quot;hi&quot;&quot; &amp; bye&quot;)",
        "Say &quot;hi&quot; &amp; bye",
      ],
      ["A3", "HYPERLINK(&quot;https://example.com/n&quot;,1.5E+21)", "1.5e+21"],
      ["A4", "HYPERLINK(&quot;https://example.com/b&quot;,TRUE)", "1"],
      ["A5", "HYPERLINK(&quot;https://example.com/d&quot;,46095)", "46095"],
      ["A6", "HYPERLINK(&quot;#&apos;Other sheet&apos;!A1&quot;,&quot;&quot;)", ""],
    ]);
    expect(cell(xml, "A2")).toContain(' t="str"');
    expect(cell(xml, "A4")).toContain(' t="b"');
  });

  it("splits targets longer than 255 characters into joined literals", async () => {
    const long = (length: number) => `https://example.com/${"a".repeat(length - 20)}`;
    const schema = createExcelSchema<{ url: string }>()
      .column("url", {
        type: "hyperlink",
        accessor: () => "go",
        target: (row) => row.url,
        as: "formula",
      })
      .build();
    const xml = await formulaSheet(schema, [{ url: long(256) }, { url: long(2_000) }]);
    const [first, second] = formulaCells(xml).map((match) =>
      match[2]!.replaceAll("&quot;", '"').replaceAll("&amp;", "&"),
    );
    const literals = (formula: string) =>
      /^HYPERLINK\((.*),"go"\)$/.exec(formula)![1]!.split('"&"');
    expect(literals(first!).map((part) => part.replaceAll('"', "").length)).toEqual([255, 1]);
    expect(literals(second!).map((part) => part.replaceAll('"', "").length)).toEqual([
      255, 255, 255, 255, 255, 255, 255, 215,
    ]);
    expect(literals(second!).join("").replaceAll('"', "")).toBe(long(2_000));
  });

  it("throws when the formula would pass 8,192 characters", () => {
    const schema = createExcelSchema<{ url: string }>()
      .column("url", {
        type: "hyperlink",
        accessor: () => "go",
        target: (row) => row.url,
        as: "formula",
      })
      .build();
    expect(() =>
      createWorkbook()
        .sheet("S")
        .table("t", { schema, rows: [{ url: `https://example.com/${"a".repeat(8_200)}` }] })
        .toUint8ArraySync(),
    ).toThrow(
      /Column 'url' has a hyperlink whose HYPERLINK\(\) formula would be [\d,]+ characters; Excel allows 8,192/,
    );
  });

  it("wraps a formula column and writes rich text as plain text", async () => {
    type Line = { qty: number; price: number; name: string };
    const schema = createExcelSchema<Line>()
      .column("qty", { accessor: "qty" })
      .column("price", { accessor: "price" })
      .column("total", {
        formula: ({ refs }) => refs.column("qty").mul(refs.column("price")),
        hyperlink: { target: "https://example.com/total", as: "formula" },
      })
      .column("name", {
        accessor: (row) => richText([{ text: row.name, font: { bold: true } }]),
        hyperlink: { target: "https://example.com/name", as: "formula" },
      })
      .build();
    const xml = await formulaSheet(schema, [{ qty: 2, price: 3, name: "Ada" }]);
    expect(formulaCells(xml).map(([, ref, formula, cached]) => [ref, formula, cached])).toEqual([
      // The wrapped formula's stored value: HYPERLINK() shows its second argument.
      ["C2", "HYPERLINK(&quot;https://example.com/total&quot;,(A2*B2))", "6"],
      ["D2", "HYPERLINK(&quot;https://example.com/name&quot;,&quot;Ada&quot;)", "Ada"],
    ]);
  });

  it("keeps a wrapped formula's stored error", async () => {
    type Line = { qty: number; price: number };
    const schema = createExcelSchema<Line>()
      .column("qty", { accessor: "qty" })
      .column("price", { accessor: "price" })
      .column("unit", {
        formula: ({ refs }) => refs.column("qty").div(refs.column("price")),
        hyperlink: { target: "https://example.com/unit", as: "formula" },
      })
      .build();
    const xml = await formulaSheet(schema, [{ qty: 2, price: 0 }]);
    expect(cell(xml, "C2")).toMatch(/ t="e"><f>HYPERLINK\([^<]*\)<\/f><v>#DIV\/0!<\/v><\/c>$/);
  });

  it("works in a native Excel table", async () => {
    const schema = createExcelSchema<Row>({ mode: "excel-table" })
      .column("id", { type: "hyperlink", accessor: "id", target: (row) => row.url, as: "formula" })
      .build();
    const xml = await formulaSheet(schema, rowsOf(2));
    expect(formulaCells(xml).map((match) => match[2])).toEqual([
      "HYPERLINK(&quot;https://example.com/0&quot;,0)",
      "HYPERLINK(&quot;https://example.com/1&quot;,1)",
    ]);
  });

  it("throws at schema build when a tooltip is set", () => {
    expect(() =>
      createExcelSchema<Row>()
        .column("id", {
          type: "hyperlink",
          accessor: "id",
          target: (row) => row.url,
          tooltip: "Open",
          as: "formula",
        })
        .build(),
    ).toThrow(/Column 'id' has a hyperlink with as: "formula" and a tooltip/);
    expect(() =>
      createExcelSchema<Row>()
        .column("id", {
          accessor: "id",
          hyperlink: { target: "https://example.com", tooltip: "Open", as: "formula" },
        })
        .build(),
    ).toThrow(/Column 'id' has a hyperlink with as: "formula" and a tooltip/);
  });

  it("throws when a target function returns a formula link with a tooltip", () => {
    const schema = createExcelSchema<Row>()
      .column("id", {
        accessor: "id",
        hyperlink: (row) => ({ target: row.url, tooltip: "Open", as: "formula" }),
      })
      .build();
    expect(() =>
      createWorkbook()
        .sheet("S")
        .table("t", { schema, rows: rowsOf(1) })
        .toUint8ArraySync(),
    ).toThrow(/Column 'id' has a hyperlink with as: "formula" and a tooltip/);
  });
});

import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { expectWorkbookXmlToBeWellFormed, unzipWorkbookEntries } from "./support/xlsx";
import { expectWorksheetChildOrder, streamWorkbookBytes } from "./support/ooxml-order";
import { libreOfficeCsvRows, SOFFICE } from "./support/libreoffice";

// Grouped rows next to the other 6.0 features: row styles, icon sets, numeric text, column
// placement, blocks and print targets. Each was built on its own branch.

type Line = { region: string; customer: string; postcode: string; qty: number; price: number };

// Sorted by region, as a stream needs them.
const lines: Line[] = [
  { region: "North", customer: "Acme", postcode: "01234", qty: 2, price: 10 },
  { region: "North", customer: "Cid", postcode: "75001", qty: 1, price: 7 },
  { region: "South", customer: "Beta", postcode: "09000", qty: 5, price: 3 },
  { region: "South", customer: "Dot", postcode: "13000", qty: 4, price: 2 },
];

const STRIPE = "FFF8FAFC";

// Declared order: customer, postcode, qty, price, total, region. With `place`, the sheet order is
// region (A), customer (B), total (C), postcode (D), qty (E), price (F).
const schema = createExcelSchema<Line>()
  .column("customer", { accessor: "customer", summary: (s) => [s.label("Total")] })
  .column("postcode", { accessor: "postcode" })
  .column("qty", {
    accessor: "qty",
    iconSet: { icons: "3-arrows" },
    summary: (s) => [s.formula("sum")],
  })
  .column("price", { accessor: "price" })
  .column("total", {
    formula: ({ refs }) => refs.column("qty").mul(refs.column("price")),
    place: { after: "customer" },
    summary: (s) => [s.formula("sum")],
  })
  .column("region", { accessor: "region", place: { before: "customer" } })
  .rows({
    style: ({ rowIndex }) => (rowIndex % 2 === 1 ? { fill: { color: STRIPE } } : undefined),
    conditionalStyle: (c) =>
      c.when(({ refs }) => refs.column("qty").gt(3), { font: { bold: true } }),
  })
  .build();

const groupBy = [{ column: "region", subtotals: true }] as const;

/** Sheet rows: each cell's text, number or `=formula → stored value`, and its style index. */
function readSheet(entries: Map<string, string>, sheet = "xl/worksheets/sheet1.xml") {
  const shared = [
    ...(entries.get("xl/sharedStrings.xml") ?? "").matchAll(/<si><t[^>]*>([^<]*)<\/t><\/si>/g),
  ].map((match) => match[1]!);
  const xml = entries.get(sheet)!;
  const cells = new Map<string, { text: string; style: number }>();
  for (const [, ref, attributes, body] of xml.matchAll(
    /<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>(.*?)<\/c>)/g,
  )) {
    const style = Number(/ s="(\d+)"/.exec(attributes!)?.[1] ?? 0);
    const formula = /<f>([^<]*)<\/f>/.exec(body ?? "")?.[1];
    const value = /<v>([^<]*)<\/v>/.exec(body ?? "")?.[1];
    const inline = /<t[^>]*>([^<]*)<\/t>/.exec(body ?? "")?.[1];
    const text = formula
      ? `=${formula.replaceAll("&apos;", "'")}${value === undefined ? "" : ` → ${value}`}`
      : attributes!.includes('t="s"')
        ? shared[Number(value)]!
        : (inline ?? value ?? "");
    cells.set(ref!, { text, style });
  }
  return { xml, cells, text: (ref: string) => cells.get(ref)?.text ?? "" };
}

/** Fill colors of the cell formats in styles.xml, by style index. */
function fills(entries: Map<string, string>) {
  const styles = entries.get("xl/styles.xml")!;
  const fillColors = [...styles.matchAll(/<fill>(.*?)<\/fill>/g)].map(
    (match) => /fgColor rgb="([^"]+)"/.exec(match[1]!)?.[1],
  );
  const xfs = /<cellXfs[^>]*>(.*?)<\/cellXfs>/.exec(styles)![1]!;
  return [...xfs.matchAll(/<xf ([^>]*?)\/?>/g)].map(
    (match) => fillColors[Number(/fillId="(\d+)"/.exec(match[1]!)?.[1] ?? 0)],
  );
}

function bufferedReport() {
  return createWorkbook()
    .sheet("S")
    .table("t", { schema, rows: lines, groupBy: [...groupBy] })
    .block("head", ({ refs }) => ({
      place: { above: "t" },
      title: "Lines",
      kpis: [
        { label: "Qty", value: refs.table("t").column("qty").sum() },
        { label: "Total", value: refs.table("t").column("total").sum() },
        { label: "Average", value: refs.table("t").column("qty").average() },
        { label: "Lines", value: refs.table("t").column("customer").countA() },
      ],
    }))
    .toUint8ArraySync();
}

async function streamedReport() {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  const sheet = workbook.sheet("S");
  const table = await sheet.table("t", { schema, groupBy: [...groupBy] });
  sheet.block("head", {
    place: { above: "t" },
    title: "Lines",
    kpis: [
      { label: "Qty", value: table.column("qty").sum() },
      { label: "Total", value: table.column("total").sum() },
      { label: "Average", value: table.column("qty").average() },
      { label: "Lines", value: table.column("customer").countA() },
    ],
  });
  await table.commit({ rows: lines });
  return streamWorkbookBytes(workbook);
}

// Block title on row 1, KPIs on rows 3-4, a gap, the header on row 6. Body: North label (7),
// two records (8-9), North subtotal (10), South label (11), records (12-13), subtotal (14), and
// the grand total (15).
const RECORDS = "8:9 12:13";

describe.each([
  ["buffered", async () => bufferedReport()],
  ["stream", streamedReport],
] as const)("a grouped table with the other 6.0 features (%s)", (_, build) => {
  it("(a) row styles cover record rows only, and the row rule's range stays valid", async () => {
    const entries = unzipWorkbookEntries(await build());
    const sheet = readSheet(entries);
    const fill = fills(entries);
    const fillOf = (ref: string) => fill[sheet.cells.get(ref)!.style];
    // Stripes on every other record of each group, never on label or subtotal rows.
    expect(["A8", "A9", "A12", "A13"].map(fillOf)).toEqual([undefined, STRIPE, undefined, STRIPE]);
    for (const ref of ["A7", "B10", "A11", "B14", "B15"]) expect(fillOf(ref)).not.toBe(STRIPE);
    // The rule starts on the first record row, so $E8 is that row's qty.
    expect(sheet.xml).toContain(
      '<conditionalFormatting sqref="A8:F9 A12:F13"><cfRule type="expression" dxfId="0" priority="2"><formula>($E8&gt;3)</formula>',
    );
  });

  it("(b) the icon set and the numeric text ranges cover record rows only", async () => {
    const sheet = readSheet(unzipWorkbookEntries(await build()));
    expect(sheet.xml).toContain(
      '<conditionalFormatting sqref="E8:E9 E12:E13"><cfRule type="iconSet"',
    );
    expect(sheet.xml).toContain(
      '<ignoredErrors><ignoredError sqref="D8:D9 D12:D13" numberStoredAsText="1"/></ignoredErrors>',
    );
  });

  it("(c, e) placed columns: the group label in the first column, subtotals on the final letters", async () => {
    const sheet = readSheet(unzipWorkbookEntries(await build()));
    expect(["A6", "B6", "C6", "D6", "E6", "F6"].map(sheet.text)).toEqual([
      "Region",
      "Customer",
      "Total",
      "Postcode",
      "Qty",
      "Price",
    ]);
    // `region` was placed first and is the group column: its labels open each group in A.
    expect([sheet.text("A7"), sheet.text("A11")]).toEqual(["North", "South"]);
    expect(sheet.text("C8")).toBe("=(E8*F8) → 20");
    expect([sheet.text("B10"), sheet.text("C10"), sheet.text("E10")]).toEqual([
      "Total",
      "=SUBTOTAL(9,C8:C9) → 27",
      "=SUBTOTAL(9,E8:E9) → 3",
    ]);
    expect([sheet.text("C15"), sheet.text("E15")]).toEqual([
      "=SUBTOTAL(9,C7:C14) → 50",
      "=SUBTOTAL(9,E7:E14) → 12",
    ]);
  });

  it("(d) block KPIs read the record rows, so subtotals are not counted twice", async () => {
    const sheet = readSheet(unzipWorkbookEntries(await build()));
    const areas = (column: string) =>
      RECORDS.split(" ")
        .map((rows) => {
          const [start, end] = rows.split(":");
          return `'S'!$${column}$${start}:$${column}$${end}`;
        })
        .join(",");
    expect(["A4", "B4", "C4", "D4"].map(sheet.text)).toEqual([
      `=SUM(${areas("E")}) → 12`,
      `=SUM(${areas("C")}) → 50`,
      `=AVERAGE(${areas("E")}) → 3`,
      `=COUNTA(${areas("B")}) → 4`,
    ]);
  });
});

describe.skipIf(!SOFFICE)("grouped table KPIs recalculated by LibreOffice", () => {
  it("compute the values typed-xlsx stores", { timeout: 120_000 }, () => {
    const rows = libreOfficeCsvRows(bufferedReport());
    // Row 4 holds the KPI values, as LibreOffice computes them.
    expect(rows[3]!.slice(0, 4)).toEqual(["12", "50", "3", "4"]);
  });
});

describe("block KPIs over a grouped table with many groups", () => {
  const many = Array.from({ length: 1_000 }, (_, index) => ({
    region: `R${String(index).padStart(3, "0")}`,
    customer: "C",
    postcode: "00001",
    qty: 1,
    price: 1,
  }));

  it("nest past 255 ranges and fall back to AGGREGATE() past 8,192 characters", () => {
    const build = (rows: Line[], count: boolean) =>
      readSheet(
        unzipWorkbookEntries(
          createWorkbook()
            .sheet("S")
            .table("t", { schema, rows, groupBy: [...groupBy] })
            .block("head", ({ refs }) => ({
              place: { above: "t" },
              kpis: [
                { label: "Qty", value: refs.table("t").column("qty").sum() },
                { label: "Avg", value: refs.table("t").column("qty").average() },
                ...(count
                  ? [{ label: "N", value: refs.table("t").column("customer").countA() }]
                  : []),
              ],
            }))
            .toUint8ArraySync(),
        ),
      );
    // 300 groups: nested calls, still exact.
    const nested = build(many.slice(0, 300), true);
    expect(nested.text("A2")).toMatch(/^=SUM\(SUM\('S'!\$E\$6,'S'!\$E\$9,.*\) → 300$/);
    expect(nested.text("B2")).toMatch(/^=SUM\(SUM\(.*\)\)\/SUM\(COUNT\(.*\) → 1$/);
    expect(nested.text("C2")).toMatch(/^=SUM\(COUNTA\(.*\) → 300$/);
    // 1,000 groups: too long for one formula. AGGREGATE(…,0,…) skips the subtotal cells and, unlike
    // SUBTOTAL(), keeps the rows an autoFilter hides.
    const fallback = build(many, false);
    expect(fallback.text("A2")).toMatch(/^=_xlfn\.AGGREGATE\(9,0,'S'!\$E\$5:\$E\$3004\) → 1000$/);
    expect(fallback.text("B2")).toMatch(/^=_xlfn\.AGGREGATE\(1,0,'S'!\$E\$5:\$E\$3004\) → 1$/);
    expect(() => build(many, true)).toThrow(
      'Block "head": kpis[2]: it calls COUNTA() over a column of a table that groups its rows into 1,000 record ranges',
    );
  });

  it("declare AGGREGATE(), which LibreOffice computes", { timeout: 120_000 }, () => {
    const bytes = createWorkbook()
      .sheet("S")
      .table("t", { schema, rows: many, groupBy: [...groupBy], autoFilter: true })
      .block("head", ({ refs }) => ({
        place: { above: "t" },
        kpis: [{ label: "Qty", value: refs.table("t").column("qty").sum() }],
      }))
      .toUint8ArraySync();
    expect(unzipWorkbookEntries(bytes).get("xl/workbook.xml")).toMatch(
      /<definedName name="_xlfn\.AGGREGATE" hidden="1">#NAME\?<\/definedName>/,
    );
    // LibreOffice is not installed in CI.
    if (SOFFICE) expect(libreOfficeCsvRows(bytes)[1]![0]).toBe("1000");
  });
});

describe("print targets name blocks", () => {
  it("takes a block id in print.area and print.pageBreaks.after (buffered and stream)", async () => {
    const print = { area: ["head", "t"], pageBreaks: { after: ["head"] } };
    const buffered = unzipWorkbookEntries(
      createWorkbook()
        .sheet("S", { print })
        .table("t", { schema, rows: lines, groupBy: [...groupBy] })
        .block("head", () => ({ place: { above: "t" }, title: "Lines" }))
        .toUint8ArraySync(),
    );
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("S", { print });
    const table = await sheet.table("t", { schema, groupBy: [...groupBy] });
    sheet.block("head", { place: { above: "t" }, title: "Lines" });
    await table.commit({ rows: lines });
    const streamed = unzipWorkbookEntries(await streamWorkbookBytes(workbook));

    for (const entries of [buffered, streamed]) {
      // The block is row 1, the gap row 2, the table rows 3 to 12.
      expect(entries.get("xl/workbook.xml")).toContain(
        `<definedName name="_xlnm.Print_Area" localSheetId="0">&apos;S&apos;!$A$1:$F$12</definedName>`,
      );
      const xml = entries.get("xl/worksheets/sheet1.xml")!;
      expect(xml).toContain(
        '<rowBreaks count="1" manualBreakCount="1"><brk id="1" max="16383" man="1"/></rowBreaks>',
      );
      expectWorksheetChildOrder(xml);
    }
  });

  it("lists the sheet's tables and blocks for an unknown id", () => {
    expect(() =>
      createWorkbook()
        .sheet("S", { print: { pageBreaks: { after: ["header"] } } })
        .table("t", { schema, rows: lines })
        .block("head", () => ({ place: { above: "t" }, title: "Lines" }))
        .toUint8ArraySync(),
    ).toThrow(
      "Sheet 'S' names 'header' in print.pageBreaks.after, but the sheet has no table or block with that id. Tables: 't'. Blocks: 'head'.",
    );
  });
});

describe("(f) worksheet element order with every part present", () => {
  type Sale = { month: string; revenue: number };
  const sales = createExcelSchema<Sale>({ mode: "excel-table" })
    .column("month", { accessor: "month" })
    .column("revenue", { accessor: "revenue", dataBar: {} })
    .build();
  const starred = createExcelSchema<Line>()
    .column("customer", {
      accessor: "customer",
      hyperlink: ({ row }) => ({ target: `https://example.com/${row.customer}` }),
      summary: (s) => [s.label("Total")],
    })
    .column("postcode", { accessor: "postcode" })
    .column("qty", {
      accessor: "qty",
      iconSet: { icons: "3-stars" },
      validation: (v) => v.integer().gt(0),
      summary: (s) => [s.formula("sum")],
    })
    .column("region", { accessor: "region", place: { before: "customer" } })
    .rows({
      conditionalStyle: (c) =>
        c.when(({ refs }) => refs.column("qty").gt(3), { font: { bold: true } }),
    })
    .build();

  it("writes ignoredErrors, x14 icon sets, breaks, print parts, drawing, tableParts and extLst in order", async () => {
    const bytes = createWorkbook()
      .sheet("S", {
        protection: true,
        print: {
          orientation: "landscape",
          area: ["head", "lines"],
          pageBreaks: { after: ["lines"] },
          margins: { top: 0.5 },
          gridLines: true,
          footer: { center: "Page" },
        },
      })
      .table("lines", { schema: starred, rows: lines, groupBy: [...groupBy] })
      .block("head", ({ refs }) => ({
        place: { above: "lines" },
        title: "Lines",
        kpis: [{ label: "Qty", value: refs.table("lines").column("qty").sum() }],
      }))
      .table("sales", {
        schema: sales,
        rows: [
          { month: "Jan", revenue: 10 },
          { month: "Feb", revenue: 20 },
        ],
      })
      .chart("trend", ({ refs }) => ({
        marks: [refs.table("sales").bar({ x: "month", y: "revenue" })],
      }))
      .toUint8ArraySync();
    const entries = unzipWorkbookEntries(bytes);
    expectWorkbookXmlToBeWellFormed(entries);
    const xml = entries.get("xl/worksheets/sheet1.xml")!;
    for (const part of [
      "<sheetProtection",
      "<conditionalFormatting",
      "<dataValidations",
      "<hyperlinks>",
      "<printOptions",
      "<pageMargins",
      "<pageSetup",
      "<headerFooter>",
      "<rowBreaks",
      "<ignoredErrors>",
      "<drawing ",
      "<tableParts",
      "<x14:conditionalFormatting",
      "<x14:iconSet",
    ]) {
      expect(xml, part).toContain(part);
    }
    expectWorksheetChildOrder(xml);
    // The x14 icon set covers the record rows only.
    expect(xml).toMatch(/<x14:iconSet iconSet="3Stars">.*?<xm:sqref>D8:D9 D12:D13<\/xm:sqref>/);
  });
});

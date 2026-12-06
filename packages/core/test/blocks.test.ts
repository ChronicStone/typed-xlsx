import { describe, expect, it } from "vite-plus/test";
import { deflateSync } from "node:zlib";
import {
  createExcelSchema,
  createWorkbook,
  createWorkbookStream,
  spreadsheetThemes,
  type BlockKpi,
} from "../src";
import * as core from "../src/core";
import { readStream, unzipWorkbookEntries } from "./support/xlsx";
import { libreOfficeCsvRows, libreOfficeFormulaValues, SOFFICE } from "./support/libreoffice";

type Invoice = { id: string; customer: string; total: number; issuedAt: Date };

const invoices = createExcelSchema<Invoice>()
  .column("id", { header: "Invoice", accessor: "id" })
  .column("customer", { header: "Customer", accessor: "customer" })
  .column("total", { header: "Total", accessor: "total", format: "#,##0.00" })
  .column("issuedAt", { header: "Issued", accessor: "issuedAt", format: "yyyy-mm-dd" })
  .build();

const excelInvoices = createExcelSchema<Invoice>({ mode: "excel-table" })
  .column("id", { header: "Invoice", accessor: "id" })
  .column("total", { header: "Total", accessor: "total" })
  .build();

const rows: Invoice[] = [
  { id: "A-1", customer: "Acme", total: 100, issuedAt: new Date(Date.UTC(2026, 0, 2)) },
  { id: "A-2", customer: "Globex", total: 250.5, issuedAt: new Date(Date.UTC(2026, 1, 3)) },
  { id: "A-3", customer: "Initech", total: 49.5, issuedAt: new Date(Date.UTC(2026, 2, 4)) },
];

interface Cell {
  ref: string;
  style?: string;
  formula?: string;
  value?: string;
  text?: string;
}

/** The cells, merges, row heights and column widths of a sheet, read from its XML. */
function readSheet(bytes: Uint8Array, sheet = 1) {
  const entries = unzipWorkbookEntries(bytes);
  const xml = entries.get(`xl/worksheets/sheet${sheet}.xml`)!;
  const shared = [...(entries.get("xl/sharedStrings.xml") ?? "").matchAll(/<si>(.*?)<\/si>/g)].map(
    ([, item]) => [...item!.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map(([, text]) => text).join(""),
  );
  const cells = new Map<string, Cell>();
  for (const [, attributes, body = ""] of xml.matchAll(/<c ([^>]*?)(?:\/>|>(.*?)<\/c>)/g)) {
    const ref = /r="([A-Z]+\d+)"/.exec(attributes!)![1]!;
    const type = /t="(\w+)"/.exec(attributes!)?.[1];
    const value = /<v>([^<]*)<\/v>/.exec(body)?.[1];
    cells.set(ref, {
      ref,
      style: /s="(\d+)"/.exec(attributes!)?.[1],
      formula: /<f>([^<]*)<\/f>/
        .exec(body)?.[1]
        ?.replaceAll("&apos;", "'")
        .replaceAll("&quot;", '"'),
      value,
      text:
        type === "s"
          ? shared[Number(value)]
          : type === "inlineStr"
            ? /<t[^>]*>([^<]*)<\/t>/.exec(body)?.[1]
            : undefined,
    });
  }
  const merges = [...xml.matchAll(/<mergeCell ref="([^"]+)"/g)].map(([, ref]) => ref!);
  const heights = new Map(
    [...xml.matchAll(/<row r="(\d+)"[^>]*?ht="([\d.]+)"/g)].map(([, row, height]) => [
      Number(row),
      Number(height),
    ]),
  );
  const columns = [...xml.matchAll(/<col min="(\d+)"[^>]*width="([\d.]+)"/g)].map(
    ([, column, width]) => [Number(column), Number(width)] as const,
  );
  return { xml, entries, cells, merges, heights, columns };
}

function textAt(sheet: ReturnType<typeof readSheet>, ref: string) {
  return sheet.cells.get(ref)?.text;
}

/** A PNG of `width` x `height` pixels, one colour. */
function png(width: number, height: number) {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes: Uint8Array) => {
    let c = 0xffffffff;
    for (const byte of bytes) c = table[(c ^ byte) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
    return out;
  };
  const header = new Uint8Array(13);
  new DataView(header.buffer).setUint32(0, width);
  new DataView(header.buffer).setUint32(4, height);
  header[8] = 8;
  header[9] = 2;
  const raw = new Uint8Array(height * (1 + width * 3)).fill(120);
  for (let y = 0; y < height; y += 1) raw[y * (1 + width * 3)] = 0;
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", new Uint8Array(deflateSync(raw))),
    chunk("IEND", new Uint8Array()),
  ];
  const out = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

describe("sheet blocks: layout", () => {
  it("puts a block above a table, pushing the table down, and freezes it with the header", () => {
    const sheet = readSheet(
      createWorkbook()
        .sheet("Invoices", { freezePane: { rows: "header" }, print: { repeatHeaderRows: true } })
        .table("invoices", { schema: invoices, rows })
        .block("head", () => ({
          place: { above: "invoices" },
          title: "Q1 invoices",
          subtitle: "Acme SAS",
          fields: [{ label: "Period", value: "Jan to Mar 2026" }],
        }))
        .toUint8ArraySync(),
    );

    expect(textAt(sheet, "A1")).toBe("Q1 invoices");
    expect(textAt(sheet, "A2")).toBe("Acme SAS");
    expect(textAt(sheet, "A3")).toBe("Period");
    expect(textAt(sheet, "B3")).toBe("Jan to Mar 2026");
    // Title and subtitle span the table's four columns; the field value spans the rest.
    expect(sheet.merges).toEqual(["A1:D1", "A2:D2", "B3:D3"]);
    // One gap row, then the table's header on row 5.
    expect(textAt(sheet, "A5")).toBe("Invoice");
    expect(sheet.xml).toContain('<pane ySplit="5" topLeftCell="A6" state="frozen"');
    // Printing repeats the table's header only, not the block.
    expect(sheet.entries.get("xl/workbook.xml")).toContain("&apos;Invoices&apos;!$5:$5");
  });

  it("repeats the blocks above the table on printed pages when asked", () => {
    const sheet = readSheet(
      createWorkbook()
        .sheet("Invoices", { print: { repeatHeaderRows: { includeBlocks: true } } })
        .table("invoices", { schema: invoices, rows, title: "Invoices" })
        .block("head", () => ({ place: { above: "invoices" }, title: "Report" }))
        .block("note", () => ({ place: { rightOf: "head" }, subtitle: "Draft" }))
        .toUint8ArraySync(),
    );
    // Block on row 1, gap on row 2, the table's title on row 3 and its header on row 4.
    expect(sheet.entries.get("xl/workbook.xml")).toContain("&apos;Invoices&apos;!$1:$4");
  });

  it("keeps the frozen header and its title and group header rows below a block", () => {
    const grouped = createExcelSchema<Invoice>()
      .column("id", { header: "Invoice", accessor: "id" })
      .group("money", { header: "Money" }, (group) =>
        group.column("total", { header: "Total", accessor: "total" }),
      )
      .build();
    const sheet = readSheet(
      createWorkbook()
        .sheet("S", { freezePane: { rows: "header" } })
        .table("t", { schema: grouped, rows, title: "Invoices" })
        .block("head", () => ({ place: { above: "t" }, title: "Report" }))
        .toUint8ArraySync(),
    );
    // Block row 1, gap row 2, table title row 3, group headers row 4, column headers row 5.
    expect(textAt(sheet, "A3")).toBe("Invoices");
    expect(textAt(sheet, "B4")).toBe("Money");
    expect(textAt(sheet, "B5")).toBe("Total");
    expect(sheet.xml).toContain('<pane ySplit="5"');
  });

  it("places blocks below, beside and in the flow", () => {
    const sheet = readSheet(
      createWorkbook()
        .sheet("S")
        .block("intro", () => ({ title: "Intro" }))
        .table("t", { schema: invoices, rows })
        .block("left", () => ({ place: { leftOf: "t" }, subtitle: "Left" }))
        .block("right", () => ({ place: { rightOf: "t" }, subtitle: "Right" }))
        .block("foot", () => ({ place: { below: "t" }, subtitle: "Foot" }))
        .toUint8ArraySync(),
    );
    // The flow block takes the first slot, then the table's band: left block, table, right block.
    expect(textAt(sheet, "A1")).toBe("Intro");
    expect(textAt(sheet, "A3")).toBe("Left");
    expect(textAt(sheet, "C3")).toBe("Invoice");
    expect(textAt(sheet, "H3")).toBe("Right");
    // The block below starts at the table's column, under its last row.
    expect(textAt(sheet, "C8")).toBe("Foot");
    expect(sheet.merges).toContain("C8:F8");
  });

  it("spans a narrow table with at least two columns for fields, and owns the extra one", () => {
    const narrow = createExcelSchema<Invoice>().column("id", { accessor: "id" }).build();
    const sheet = readSheet(
      createWorkbook()
        .sheet("S")
        .table("t", { schema: narrow, rows })
        .block("head", () => ({
          place: { above: "t" },
          fields: [{ label: "Filters applied", value: "Customer is Acme, Globex or Initech" }],
        }))
        .toUint8ArraySync(),
    );
    expect(textAt(sheet, "A1")).toBe("Filters applied");
    expect(textAt(sheet, "B1")).toBe("Customer is Acme, Globex or Initech");
    // Column B is the block's own, so it is sized for the value; column A stays the table's.
    const without = readSheet(
      createWorkbook().sheet("S").table("t", { schema: narrow, rows }).toUint8ArraySync(),
    );
    expect(sheet.columns[0]).toEqual(without.columns[0]);
    expect(sheet.columns[1]![1]).toBeGreaterThan(30);
  });

  it("does not change the width of the table columns it sits over", () => {
    const build = (withBlock: boolean) => {
      const sheet = createWorkbook().sheet("S").table("t", { schema: invoices, rows });
      return readSheet(
        (withBlock
          ? sheet.block("head", ({ refs }) => ({
              place: { above: "t" },
              title: "A long report title that is much wider than every column of the table",
              kpis: [
                {
                  label: "Chiffre d'affaires facturé",
                  value: refs.table("t").column("total").sum(),
                },
              ],
            }))
          : sheet
        ).toUint8ArraySync(),
      ).columns;
    };
    expect(build(true)).toEqual(build(false));
  });

  it("lays KPI tiles out on the table's column widths and wraps them", () => {
    const kpis: BlockKpi[] = Array.from({ length: 12 }, (_, index) => ({
      label: `KPI ${index + 1}`,
      value: index * 1000,
      format: "#,##0",
    }));
    const sheet = readSheet(
      createWorkbook()
        .sheet("S")
        .table("t", { schema: invoices, rows })
        .block("kpis", () => ({ place: { above: "t" }, kpis }))
        .toUint8ArraySync(),
    );
    const labels = [...sheet.cells.values()].filter((cell) => cell.text?.startsWith("KPI "));
    expect(labels).toHaveLength(12);
    // Four columns hold four tiles a line, so twelve take three lines of label and value rows.
    expect(labels.map((cell) => cell.ref)).toEqual([
      "A1",
      "B1",
      "C1",
      "D1",
      "A3",
      "B3",
      "C3",
      "D3",
      "A5",
      "B5",
      "C5",
      "D5",
    ]);
    expect(sheet.cells.get("D6")?.value).toBe("11000");
  });

  it("stretches the last tile of a line the next tile did not fit on", () => {
    const sheet = readSheet(
      createWorkbook()
        .sheet("S")
        .block("kpis", () => ({
          width: 3,
          kpisPerRow: 2,
          kpis: [
            { label: "One", value: 1 },
            { label: "Two", value: 2 },
            { label: "Three", value: 3 },
          ],
        }))
        .toUint8ArraySync(),
    );
    // The first line's second tile runs to the block's third column; the last line keeps its width.
    expect(sheet.merges).toEqual(["B1:C1", "B2:C2"]);
  });

  it("honours kpisPerRow and a block's own width", () => {
    const sheet = readSheet(
      createWorkbook()
        .sheet("S")
        .block("kpis", () => ({
          width: 3,
          kpisPerRow: 2,
          kpis: [
            { label: "One", value: 1 },
            { label: "Two", value: 2 },
            { label: "Three", value: 3 },
          ],
        }))
        .toUint8ArraySync(),
    );
    expect(textAt(sheet, "A1")).toBe("One");
    expect(textAt(sheet, "B1")).toBe("Two");
    expect(textAt(sheet, "A3")).toBe("Three");
    // Only the columns its tiles use get a width.
    expect(sheet.columns.map(([column]) => column)).toEqual([1, 2]);
  });

  it("wraps a 200-character title and sizes its row", () => {
    const title = "Rapport trimestriel des factures émises ".repeat(5);
    const sheet = readSheet(
      createWorkbook()
        .sheet("S")
        .table("t", { schema: invoices, rows })
        .block("head", () => ({ place: { above: "t" }, title }))
        .toUint8ArraySync(),
    );
    expect(textAt(sheet, "A1")).toBe(title);
    expect(sheet.heights.get(1)).toBeGreaterThan(60);
    expect(sheet.heights.get(1)).toBeLessThanOrEqual(409);
  });

  it("puts the logo on its own first row, at its aspect ratio", () => {
    const bytes = createWorkbook()
      .sheet("S")
      .table("t", { schema: invoices, rows })
      .block("head", () => ({
        place: { above: "t" },
        logo: { data: png(120, 40), height: 30, alt: "Acme" },
        title: "Report",
      }))
      .toUint8ArraySync();
    const sheet = readSheet(bytes);
    const drawing = sheet.entries.get("xl/drawings/drawing1.xml")!;
    // 90 x 30 px, in EMUs.
    expect(drawing).toContain('cx="857250" cy="285750"');
    expect(drawing).toContain('descr="Acme"');
    expect(sheet.heights.get(1)).toBeGreaterThanOrEqual(23);
    expect(textAt(sheet, "A2")).toBe("Report");
  });

  it("writes right-aligned text on a right-to-left sheet", () => {
    const sheet = readSheet(
      createWorkbook()
        .sheet("S", { rightToLeft: true })
        .table("t", { schema: invoices, rows })
        .block("head", () => ({
          place: { above: "t" },
          title: "تقرير",
          kpis: [{ label: "x", value: 1 }],
        }))
        .toUint8ArraySync(),
    );
    const styles = sheet.entries.get("xl/styles.xml")!;
    const xfs = [...styles.split("<cellXfs")[1]!.matchAll(/<xf [^>]*?(?:\/>|>.*?<\/xf>)/g)].map(
      ([xf]) => xf,
    );
    expect(xfs[Number(sheet.cells.get("A1")!.style)]).toContain('horizontal="right"');
  });
});

describe("sheet blocks: KPI formulas and stored values", () => {
  it("totals a report table column with a range formula and stores the value", () => {
    const sheet = readSheet(
      createWorkbook()
        .sheet("Invoices")
        .table("invoices", { schema: invoices, rows })
        .block("kpis", ({ refs }) => ({
          place: { above: "invoices" },
          kpis: [
            { label: "Total", value: refs.table("invoices").column("total").sum() },
            { label: "Count", value: refs.table("invoices").column("customer").countA() },
            { label: "Avg", value: refs.table("invoices").column("total").average() },
            { label: "Min", value: refs.table("invoices").column("total").min() },
            { label: "Max", value: refs.table("invoices").column("total").max() },
          ],
        }))
        .toUint8ArraySync(),
    );
    const formulas = [...sheet.cells.values()].filter((cell) => cell.formula);
    // Five tiles on the table's four columns take two lines (rows 1 to 4), then come a gap row,
    // the table's header on row 6 and its body on rows 7 to 9.
    expect(formulas.map((cell) => [cell.formula, cell.value])).toEqual([
      ["SUM('Invoices'!$C$7:$C$9)", "400"],
      ["COUNTA('Invoices'!$B$7:$B$9)", "3"],
      ["AVERAGE('Invoices'!$C$7:$C$9)", "133.33333333333334"],
      ["MIN('Invoices'!$C$7:$C$9)", "49.5"],
      ["MAX('Invoices'!$C$7:$C$9)", "250.5"],
    ]);
  });

  it("reads a table of another sheet", () => {
    const bytes = createWorkbook()
      .sheet("Data")
      .table("invoices", { schema: invoices, rows })
      .sheet("Summary")
      .block("kpis", ({ refs }) => ({
        kpis: [
          { label: "Total", value: refs.sheet("Data").table("invoices").column("total").sum() },
        ],
      }))
      .toUint8ArraySync();
    const sheet = readSheet(bytes, 2);
    expect(sheet.cells.get("A2")).toMatchObject({ formula: "SUM('Data'!$C$2:$C$4)", value: "400" });
  });

  it("uses a structured reference over an Excel table", () => {
    const sheet = readSheet(
      createWorkbook()
        .sheet("S")
        .table("t", { schema: excelInvoices, rows, name: "Invoices" })
        .block("kpis", ({ refs }) => ({
          place: { above: "t" },
          kpis: [{ label: "Total", value: refs.table("t").column("total").sum() }],
        }))
        .toUint8ArraySync(),
    );
    expect(sheet.cells.get("A2")).toMatchObject({
      formula: "SUM(Invoices[[Total]])",
      value: "400",
    });
    // The Excel table starts below the block and the gap row.
    expect(sheet.entries.get("xl/tables/table1.xml")).toContain('ref="A4:B7"');
  });

  it("writes Excel's result for nothing over a report table without rows", () => {
    const sheet = readSheet(
      createWorkbook()
        .sheet("S")
        .table("t", { schema: invoices, rows: [] })
        .block("kpis", ({ refs }) => ({
          place: { above: "t" },
          kpis: [
            { label: "Total", value: refs.table("t").column("total").sum() },
            { label: "Count", value: refs.table("t").column("id").countA() },
            { label: "Avg", value: refs.table("t").column("total").average() },
          ],
        }))
        .toUint8ArraySync(),
    );
    const values = ["A2", "B2", "C2"].map((ref) => sheet.cells.get(ref));
    // No range to point at: the formula is the result Excel gives over nothing, as in schema
    // formulas that read an empty table.
    expect(values.map((cell) => [cell?.formula, cell?.value])).toEqual([
      ["0", "0"],
      ["0", "0"],
      ["#DIV/0!", "#DIV/0!"],
    ]);
  });

  it("keeps the formula over an empty Excel table", () => {
    const sheet = readSheet(
      createWorkbook()
        .sheet("S")
        .table("t", { schema: excelInvoices, rows: [], name: "Empty" })
        .block("kpis", ({ refs }) => ({
          place: { above: "t" },
          kpis: [
            { label: "Total", value: refs.table("t").column("total").sum() },
            { label: "Avg", value: refs.table("t").column("total").average() },
          ],
        }))
        .toUint8ArraySync(),
    );
    expect(sheet.cells.get("A2")).toMatchObject({ formula: "SUM(Empty[[Total]])", value: "0" });
    // AVERAGE over the table's one blank row, as in a schema formula: #DIV/0! in Excel.
    expect(sheet.cells.get("B2")).toMatchObject({ formula: "AVERAGE(Empty[[Total]])" });
  });

  it('stores no value over a report table with formulaValues: "excel-table"', () => {
    const sheet = readSheet(
      createWorkbook({ formulaValues: "excel-table" })
        .sheet("S")
        .table("t", { schema: invoices, rows })
        .block("kpis", ({ refs }) => ({
          place: { above: "t" },
          kpis: [{ label: "Total", value: refs.table("t").column("total").sum() }],
        }))
        .toUint8ArraySync(),
    );
    expect(sheet.cells.get("A2")).toMatchObject({ formula: "SUM('S'!$C$5:$C$7)" });
    expect(sheet.cells.get("A2")?.value).toBeUndefined();
  });

  it("writes fields with their number format and static KPI values", () => {
    const bytes = createWorkbook()
      .sheet("S")
      .block("head", () => ({
        fields: [
          { label: "Generated", value: new Date(Date.UTC(2026, 3, 2)), format: "yyyy-mm-dd" },
        ],
        kpis: [{ label: "Late", value: 12 }],
      }))
      .toUint8ArraySync();
    const sheet = readSheet(bytes);
    expect(sheet.cells.get("B1")?.value).toBe("46114");
    expect(sheet.entries.get("xl/styles.xml")).toContain('formatCode="yyyy-mm-dd"');
    expect(sheet.cells.get("A4")?.value).toBe("12");
  });
});

describe("sheet blocks: themes", () => {
  it("follows the theme of the table it is placed against, and the block's own overrides", () => {
    const styles = (bytes: Uint8Array) => unzipWorkbookEntries(bytes).get("xl/styles.xml")!;
    const forest = createWorkbook()
      .sheet("S")
      .table("t", { schema: invoices, rows, theme: spreadsheetThemes.forest })
      .block("head", () => ({ place: { above: "t" }, kpis: [{ label: "x", value: 1 }] }))
      .toUint8ArraySync();
    // The KPI tile takes forest's header fill.
    expect(styles(forest)).toContain('rgb="FFDCFCE7"');

    const custom = createWorkbook()
      .sheet("S")
      .block("head", () => ({
        title: "x",
        style: { title: { font: { color: { rgb: "B91C1C" } } } },
      }))
      .toUint8ArraySync();
    expect(styles(custom)).toContain('rgb="FFB91C1C"');
  });

  it("lets a theme restyle the block slots", () => {
    const theme = spreadsheetThemes.classic.extend({
      slots: { blockKpiValue: { font: { color: { rgb: "7C3AED" } } } },
    });
    expect(theme.slot("blockKpiValue").font).toMatchObject({
      bold: true,
      size: 16,
      color: { rgb: "7C3AED" },
    });
  });

  it("takes bare hex colors in style, KPI, field and theme slots, like { rgb }", () => {
    const build = (color: (hex: string) => string | { rgb: string }) => {
      const theme = spreadsheetThemes.classic.extend({
        slots: { blockKpiLabel: { fill: { color: color("FEF3C7") } } },
      });
      const bytes = createWorkbook()
        .sheet("S")
        .block("head", () => ({
          theme,
          title: "x",
          fields: [{ label: "a", value: "b", style: { font: { color: color("0E7490") } } }],
          kpis: [{ label: "k", value: 1, style: { font: { color: color("#7C3AED") } } }],
          style: { title: { font: { color: color("B91C1C") } } },
        }))
        .toUint8ArraySync();
      return unzipWorkbookEntries(bytes).get("xl/styles.xml")!;
    };
    const hex = build((value) => value);
    for (const argb of ["FFFEF3C7", "FF0E7490", "FF7C3AED", "FFB91C1C"]) {
      expect(hex).toContain(`rgb="${argb}"`);
    }
    expect(hex).toBe(build((value) => ({ rgb: value.replace("#", "") })));
  });
});

describe("sheet blocks: errors", () => {
  const sheet = () => createWorkbook().sheet("S").table("t", { schema: invoices, rows }) as any;

  it("rejects a block with nothing to show", () => {
    expect(() => sheet().block("empty", () => ({}))).toThrow(
      'Block "empty": it has nothing to show. Give it a logo, a title, a subtitle, fields or kpis.',
    );
  });

  it("rejects a place that names nothing declared before it", () => {
    expect(() => sheet().block("b", () => ({ place: { above: "later" }, title: "x" }))).toThrow(
      'Block "b": place.above must name a table or block declared before it on sheet "S", got "later". Declared: t.',
    );
    expect(() =>
      sheet().block("b", () => ({ place: { above: "t", below: "t" }, title: "x" })),
    ).toThrow("place takes one of above, below, leftOf or rightOf");
  });

  it("rejects unknown options and ids already used", () => {
    expect(() => sheet().block("b", () => ({ titel: "x" }))).toThrow(
      "'titel' is not a block option",
    );
    expect(() => sheet().block("t", () => ({ title: "x" }))).toThrow(
      'Block "t": "t" is already used on sheet "S".',
    );
  });

  it("names the block when a KPI reads a column the table does not render", () => {
    const book = createWorkbook()
      .sheet("S")
      .table("t", { schema: invoices, rows, select: { exclude: ["total"] } }) as any;
    book.block("b", ({ refs }: any) => ({
      kpis: [{ label: "x", value: refs.table("t").column("total").sum() }],
    }));
    expect(() => book.toUint8ArraySync()).toThrow(
      `Block "b": kpis[0]: it reads column 'total' of refs.table("t"), but table 't' on sheet 'S' has no such column. Its columns: id, customer, issuedAt.`,
    );
  });

  it("refuses a block beside a table that folds its sub-rows", () => {
    type Order = { id: string; lines: Array<{ sku: string }> };
    const orders = createExcelSchema<Order>()
      .column("id", { accessor: "id" })
      .column("sku", { accessor: (row) => row.lines.map((line) => line.sku) })
      .build();
    const book = createWorkbook()
      .sheet("Orders")
      .table("o", {
        schema: orders,
        rows: [{ id: "1", lines: [{ sku: "a" }, { sku: "b" }] }],
        groupSubRows: true,
      })
      .block("side", () => ({ place: { rightOf: "o" }, title: "Side" }));
    expect(() => book.toUint8ArraySync()).toThrow(
      "Table 'o' on sheet 'Orders' groups its sub-rows, but block 'side' sits beside it on the same rows",
    );
  });
});

describe("sheet blocks: streaming", () => {
  async function stream(
    build: (workbook: ReturnType<typeof createWorkbookStream>) => Promise<void>,
  ) {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    await build(workbook);
    const chunks = await readStream(workbook.toReadableStream());
    return chunks;
  }

  it("writes a block above a streamed table once its rows are known", async () => {
    const bytes = await stream(async (workbook) => {
      const sheet = workbook.sheet("Sales", { freezePane: { rows: "header" } });
      const table = await sheet.table("sales", { schema: invoices });
      sheet.block("head", {
        place: { above: "sales" },
        title: "Sales",
        kpis: [
          { label: "Total", value: table.column("total").sum() },
          { label: "Count", value: table.column("id").countA() },
        ],
      });
      await table.commit({ rows });
      await table.commit({ rows });
    });
    const sheet = readSheet(bytes);
    expect(textAt(sheet, "A1")).toBe("Sales");
    expect(sheet.cells.get("A4")).toMatchObject({
      formula: "SUM('Sales'!$C$7:$C$12)",
      value: "800",
    });
    expect(sheet.cells.get("B4")).toMatchObject({
      formula: "COUNTA('Sales'!$A$7:$A$12)",
      value: "6",
    });
    expect(sheet.xml).toContain('<pane ySplit="6"');
  });

  it("writes the same cells as the buffered builder", async () => {
    const spec = (sum: any) => ({
      place: { above: "t" } as const,
      title: "Report",
      fields: [{ label: "Period", value: "Q1" }],
      kpis: [{ label: "Total", value: sum, format: "#,##0.00" }],
    });
    const buffered = readSheet(
      createWorkbook()
        .sheet("S")
        .table("t", { schema: invoices, rows })
        .block("head", ({ refs }) => spec(refs.table("t").column("total").sum()))
        .toUint8ArraySync(),
    );
    const streamed = readSheet(
      await stream(async (workbook) => {
        const sheet = workbook.sheet("S");
        const table = await sheet.table("t", { schema: invoices });
        sheet.block("head", spec(table.column("total").sum()));
        await table.commit({ rows });
      }),
    );
    // Text is shared in one and inline in the other, so it is compared as text.
    const view = (sheet: ReturnType<typeof readSheet>) =>
      [...sheet.cells.values()].map(({ ref, formula, value, text }) =>
        text === undefined ? { ref, formula, value } : { ref, text },
      );
    expect(view(streamed)).toEqual(view(buffered));
    expect(streamed.merges).toEqual(buffered.merges);
    expect(streamed.heights).toEqual(buffered.heights);
  });

  it("refuses a KPI over a table that already has committed rows", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("S");
    const table = await sheet.table("t", { schema: invoices });
    await table.commit({ rows });
    expect(() =>
      sheet.block("late", { kpis: [{ label: "x", value: table.column("total").sum() }] }),
    ).toThrow('Block "late": declare it before committing rows to "t".');
    // A block without table KPIs can come at any time.
    sheet.block("foot", { place: { below: "t" }, subtitle: "Source: warehouse" });
    const sheetXml = readSheet(await readStream(workbook.toReadableStream()));
    expect(textAt(sheetXml, "A6")).toBe("Source: warehouse");
  });

  it("checks the column of a KPI when the block is declared", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("S");
    const table = await sheet.table("t", { schema: invoices, select: { exclude: ["total"] } });
    expect(() =>
      sheet.block("b", { kpis: [{ label: "x", value: (table as any).column("total").sum() }] }),
    ).toThrow(
      `Block "b": kpis[0]: it reads column 'total' of refs.table("t"), but table 't' on sheet 'S' has no such column.`,
    );
    await workbook.dispose();
  });
});

describe('sheet blocks: "typed-xlsx/core"', () => {
  it("writes the same file as the full build", () => {
    const build = (create: typeof createWorkbook) =>
      create()
        .sheet("S")
        .table("t", { schema: invoices, rows })
        .block("head", ({ refs }) => ({
          place: { above: "t" },
          title: "Report",
          kpis: [{ label: "Total", value: refs.table("t").column("total").sum() }],
        }))
        .toUint8ArraySync();
    expect(build(core.createWorkbook as never)).toEqual(build(createWorkbook));
  });
});

describe.skipIf(!SOFFICE)("sheet blocks recalculated by LibreOffice", () => {
  it("computes the KPIs typed-xlsx stores", { timeout: 180_000 }, () => {
    const bytes = createWorkbook()
      .sheet("Invoices")
      .table("invoices", { schema: invoices, rows })
      .block("kpis", ({ refs }) => ({
        place: { above: "invoices" },
        kpis: [
          { label: "Total", value: refs.table("invoices").column("total").sum() },
          { label: "Count", value: refs.table("invoices").column("customer").countA() },
          { label: "Min", value: refs.table("invoices").column("total").min() },
          { label: "Max", value: refs.table("invoices").column("total").max() },
        ],
      }))
      .toUint8ArraySync();
    // LibreOffice writes numbers in the system locale, so "49,5" can come quoted.
    const line = libreOfficeCsvRows(bytes)[1]!.join(",");
    const values = [...line.matchAll(/"([^"]*)"|([^,]+)/g)].map(([, quoted, plain]) =>
      Number((quoted ?? plain)!.replace(",", ".")),
    );
    expect(values.slice(0, 4)).toEqual([400, 3, 49.5, 250.5]);
  });
});

describe("sheet blocks: KPI values are formulas over the tables", () => {
  type Sale = { region: string; product: string; revenue: number; orders: number };
  const sales = createExcelSchema<Sale>()
    .column("region", { accessor: "region" })
    .column("product", { accessor: "product" })
    .column("revenue", { accessor: "revenue", summary: (s) => [s.formula("sum")] })
    .column("orders", { accessor: "orders", summary: (s) => [s.formula("sum")] })
    .build();
  // Sorted by region, as a stream needs them.
  const saleRows: Sale[] = [
    { region: "N", product: "a", revenue: 100, orders: 4 },
    { region: "N", product: "b", revenue: 50, orders: 1 },
    { region: "S", product: "a", revenue: 30, orders: 5 },
  ];
  const groupBy = [{ column: "region", subtotals: true }] as const;

  function buffered(grouped: boolean) {
    return createWorkbook()
      .sheet("S")
      .table("t", { schema: sales, rows: saleRows, ...(grouped ? { groupBy: [...groupBy] } : {}) })
      .block("head", ({ refs, fx }) => ({
        place: { above: "t" },
        kpis: [
          // COUNT counts numbers, COUNTA cells that are not empty, as in schema formulas.
          // @ts-expect-error: count() on a text column is a type error; JavaScript gets COUNT, 0.
          { label: "Count", value: refs.table("t").column("product").count() },
          { label: "Lines", value: refs.table("t").column("product").countA() },
          {
            label: "Per order",
            value: fx.safeDiv(
              refs.table("t").column("revenue").sum(),
              refs.table("t").column("orders").sum(),
            ),
          },
          { label: "Rounded", value: refs.table("t").column("revenue").average().round(1) },
        ],
      }))
      .toUint8ArraySync();
  }

  async function streamed() {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("S");
    const table = await sheet.table("t", { schema: sales, groupBy: [...groupBy] });
    sheet.block("head", {
      place: { above: "t" },
      kpis: [
        // @ts-expect-error: count() on a text column is a type error; JavaScript gets COUNT, 0.
        { label: "Count", value: table.column("product").count() },
        { label: "Lines", value: table.column("product").countA() },
        {
          label: "Per order",
          value: table.column("revenue").sum().div(table.column("orders").sum()),
        },
        { label: "Rounded", value: table.column("revenue").average().round(1) },
      ],
    });
    await table.commit({ rows: saleRows });
    return readStream(workbook.toReadableStream());
  }

  const formulaAndValue = (sheet: ReturnType<typeof readSheet>, ref: string) => [
    sheet.cells.get(ref)?.formula,
    sheet.cells.get(ref)?.value,
  ];

  it("writes count() as COUNT, countA() as COUNTA, and a ratio, with stored values", () => {
    const sheet = readSheet(buffered(false));
    expect(["A2", "B2", "C2", "D2"].map((ref) => formulaAndValue(sheet, ref))).toEqual([
      ["COUNT('S'!$B$5:$B$7)", "0"],
      ["COUNTA('S'!$B$5:$B$7)", "3"],
      ["IF((SUM('S'!$D$5:$D$7)&lt;&gt;0),(SUM('S'!$C$5:$C$7)/SUM('S'!$D$5:$D$7)),0)", "18"],
      ["ROUND(AVERAGE('S'!$C$5:$C$7),1)", "60"],
    ]);
  });

  it.each([
    ["buffered", async () => buffered(true)],
    ["stream", streamed],
  ] as const)("reads a grouped table's records only (%s)", async (_, build) => {
    const sheet = readSheet(await build());
    // Header row 4, N label 5, records 6-7, N subtotal 8, S label 9, record 10, S subtotal 11.
    const records = (column: string) => `'S'!$${column}$6:$${column}$7,'S'!$${column}$10`;
    expect(formulaAndValue(sheet, "B2")).toEqual([`COUNTA(${records("B")})`, "3"]);
    expect(sheet.cells.get("C2")?.value).toBe("18");
    expect(sheet.cells.get("C2")?.formula).toContain(`SUM(${records("C")})`);
  });

  it.skipIf(!SOFFICE)("stores what LibreOffice computes", { timeout: 120_000 }, () => {
    for (const bytes of [buffered(false), buffered(true)]) {
      const computed = libreOfficeFormulaValues(bytes);
      const stored = readSheet(bytes);
      for (const ref of ["A2", "B2", "C2", "D2"]) {
        expect(Number(computed.get(`S!${ref}`)), ref).toBe(Number(stored.cells.get(ref)?.value));
      }
    }
  });
});

describe("sheet blocks: a table column where a KPI needs a single value", () => {
  type Item = { id: string; v: number };
  const items = createExcelSchema<Item>()
    .column("id", { accessor: "id" })
    .column("v", { accessor: "v" })
    .build();
  const message =
    'Block "h": KPI "x": its formula passes a table column where a single value is expected';

  it("names the block and the KPI (buffered)", () => {
    const build = () =>
      createWorkbook()
        .sheet("S")
        .table("t", { schema: items, rows: [{ id: "a", v: 1 }] })
        .block("h", ({ refs }) => ({
          kpis: [
            {
              label: "x",
              // Possible from JavaScript, or through a cast.
              value: refs.table("t").lookup({
                where: "id",
                is: refs.table("t").column("id") as never,
                take: "v",
              }),
            },
          ],
        }))
        .toUint8ArraySync();
    expect(build).toThrow(message);
  });

  it("names the block and the KPI (stream)", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("S");
    const table = await sheet.table("t", { schema: items });
    expect(() =>
      sheet.block("h", {
        kpis: [{ label: "x", value: table.column("v").countIf(table.column("id") as never) }],
      }),
    ).toThrow(message);
    await workbook.dispose();
  });
});

describe("sheet blocks: values computed in TypeScript with reduce()", () => {
  const overHundred = {
    init: () => 0,
    step: (count: number, row: Invoice) => count + (row.total > 100 ? 1 : 0),
  };
  const customers = {
    init: () => new Set<string>(),
    step: (seen: Set<string>, row: Invoice) => seen.add(row.customer),
    finalize: (seen: Set<string>) => seen.size,
  };
  const spec = (table: {
    column: (id: "total" | "issuedAt") => any;
    reduce: (definition: any) => any;
  }) => ({
    place: { above: "t" } as const,
    fields: [
      { label: "Last invoice", value: table.column("issuedAt").max(), format: "yyyy-mm-dd" },
      { label: "Customers", value: table.reduce(customers) },
    ],
    kpis: [
      { label: "Total", value: table.column("total").sum(), format: "#,##0.00" },
      { label: "Over 100", value: table.reduce(overHundred) },
      {
        label: "Largest",
        value: table.reduce({
          init: () => ({ id: "", total: -Infinity }),
          step: (top: { id: string; total: number }, row: Invoice) =>
            row.total > top.total ? row : top,
          finalize: (top: { id: string }) => top.id,
        }),
      },
    ],
  });
  /** Each value cell: its formula and stored value, or its plain value. */
  const values = (sheet: ReturnType<typeof readSheet>) =>
    // Field labels span A:B and their values C:D; the KPI tiles sit on row 5.
    ["C1", "C2", "A5", "B5", "C5"].map((ref) => {
      const cell = sheet.cells.get(ref);
      return cell?.formula ? [cell.formula, cell.value] : (cell?.text ?? cell?.value);
    });
  const expected = [
    ["MAX('S'!$D$8:$D$10)", "46085"],
    "3",
    ["SUM('S'!$C$8:$C$10)", "400"],
    "1",
    "A-2",
  ];

  function buffered() {
    return createWorkbook()
      .sheet("S")
      .table("t", { schema: invoices, rows })
      .block("head", ({ refs }) => spec(refs.table("t")))
      .toUint8ArraySync();
  }

  it("writes a formula field, reduced fields and KPIs, and formula KPIs in one block", () => {
    const sheet = readSheet(buffered());
    expect(textAt(sheet, "A1")).toBe("Last invoice");
    expect(textAt(sheet, "A4")).toBe("Total");
    expect(values(sheet)).toEqual(expected);
    // The format of a reduced value applies as for a static one.
    expect(sheet.entries.get("xl/styles.xml")).toContain('formatCode="yyyy-mm-dd"');
  });

  it("steps the records as they are committed in a stream, and writes the same cells", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("S");
    const table = await sheet.table("t", { schema: invoices });
    sheet.block("head", spec(table));
    await table.commit({ rows: rows.slice(0, 2) });
    await table.commit({ rows: rows.slice(2) });
    const streamed = readSheet(await readStream(workbook.toReadableStream()));
    expect(values(streamed)).toEqual(expected);
    const view = (written: ReturnType<typeof readSheet>) =>
      [...written.cells.values()].map(({ ref, formula, value, text }) =>
        text === undefined ? { ref, formula, value } : { ref, text },
      );
    expect(view(streamed)).toEqual(view(readSheet(buffered())));
  });

  it("passes each record with its index, in the order they are written", async () => {
    const seen: Array<[string, number]> = [];
    const track = {
      init: () => 0,
      step: (count: number, row: Invoice, index: number) => {
        seen.push([row.id, index]);
        return count + 1;
      },
    };
    createWorkbook()
      .sheet("S")
      .table("t", { schema: invoices, rows })
      .block("head", ({ refs }) => ({
        kpis: [{ label: "n", value: refs.table("t").reduce(track) }],
      }))
      .toUint8ArraySync();
    expect(seen).toEqual([
      ["A-1", 0],
      ["A-2", 1],
      ["A-3", 2],
    ]);
  });

  it("refuses a reduce over a streamed table that already has committed rows", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("S");
    const table = await sheet.table("t", { schema: invoices });
    const other = await sheet.table("u", { schema: invoices });
    await table.commit({ rows });
    expect(() =>
      sheet.block("late", {
        kpis: [
          { label: "fresh", value: other.reduce(overHundred) },
          { label: "x", value: table.reduce(overHundred) },
        ],
      }),
    ).toThrow('Block "late": declare it before committing rows to "t".');
    // The block that threw left no reducer on the other table.
    await other.commit({ rows });
    await workbook.dispose();
  });

  type Order = { region: string; id: string; lines: string[]; amount: number };
  const orders = createExcelSchema<Order>()
    .column("region", { accessor: "region" })
    .column("id", { accessor: "id" })
    .column("line", { accessor: (row) => row.lines })
    .column("amount", { accessor: "amount", summary: (s) => [s.formula("sum")] })
    .build();
  // Sorted by region, as a stream needs them; the first order has three sub-rows.
  const orderRows: Order[] = [
    { region: "N", id: "o1", lines: ["a", "b", "c"], amount: 10 },
    { region: "N", id: "o2", lines: ["d"], amount: 20 },
    { region: "S", id: "o3", lines: ["e", "f"], amount: 30 },
  ];
  const count = { init: () => 0, step: (n: number) => n + 1 };
  const amounts = {
    init: () => 0,
    step: (total: number, row: Order) => total + row.amount,
  };

  it("steps each record once in a grouped table with sub-rows (buffered)", () => {
    const sheet = readSheet(
      createWorkbook()
        .sheet("S")
        .table("t", {
          schema: orders,
          rows: orderRows,
          groupBy: [{ column: "region", subtotals: true }],
        })
        .block("head", ({ refs }) => ({
          place: { above: "t" },
          kpis: [
            { label: "Orders", value: refs.table("t").reduce(count) },
            { label: "Amount", value: refs.table("t").reduce(amounts) },
          ],
        }))
        .toUint8ArraySync(),
    );
    expect([sheet.cells.get("A2")?.value, sheet.cells.get("B2")?.value]).toEqual(["3", "60"]);
  });

  it("steps each record once in a grouped table with sub-rows (stream)", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("S");
    const table = await sheet.table("t", {
      schema: orders,
      groupBy: [{ column: "region", subtotals: true }],
    });
    sheet.block("head", {
      place: { above: "t" },
      kpis: [
        { label: "Orders", value: table.reduce(count) },
        { label: "Amount", value: table.reduce(amounts) },
      ],
    });
    await table.commit({ rows: orderRows });
    const written = readSheet(await readStream(workbook.toReadableStream()));
    expect([written.cells.get("A2")?.value, written.cells.get("B2")?.value]).toEqual(["3", "60"]);
  });

  it("keeps a batch whose step throws out of the total, as for summary reducers", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("S");
    const table = await sheet.table("t", { schema: invoices });
    sheet.block("head", {
      place: { above: "t" },
      kpis: [
        {
          label: "Total",
          value: table.reduce({
            init: () => 0,
            step: (total: number, row: Invoice) => {
              if (row.id === "bad") throw new Error("bad row");
              return total + row.total;
            },
          }),
        },
      ],
    });
    await table.commit({ rows });
    await expect(table.commit({ rows: [{ ...rows[0]!, id: "bad" }] })).rejects.toThrow("bad row");
    await table.commit({ rows: rows.slice(0, 1) });
    const written = readSheet(await readStream(workbook.toReadableStream()));
    expect(written.cells.get("A2")?.value).toBe("500");
  });

  /** Each row of the sheet: its cells' text, value or formula. */
  const rowsOf = (written: ReturnType<typeof readSheet>) => {
    const byRow = new Map<number, string[]>();
    for (const cell of written.cells.values()) {
      const row = Number(/\d+/.exec(cell.ref)![0]);
      const shown = cell.formula ? `=${cell.formula}` : (cell.text ?? cell.value);
      if (shown !== undefined) byRow.set(row, [...(byRow.get(row) ?? []), shown]);
    }
    return [...byRow.entries()].map(([row, cells]) => `${row}: ${cells.join(" | ")}`);
  };

  it("undoes the group rows of a batch whose step throws, so a retry writes the same groups", async () => {
    type Line = { region: string; id: string; amount: number };
    const lines = createExcelSchema<Line>()
      .column("region", { accessor: "region" })
      .column("id", { accessor: "id" })
      .column("amount", { accessor: "amount", summary: (s) => [s.formula("sum")] })
      .build();
    const written = async (failFirst: boolean) => {
      const workbook = createWorkbookStream({ tempStorage: "memory" });
      const sheet = workbook.sheet("S");
      const table = await sheet.table("t", {
        schema: lines,
        groupBy: [{ column: "region", subtotals: true }],
      });
      sheet.block("h", {
        place: { above: "t" },
        kpis: [
          {
            label: "Amount",
            value: table.reduce({
              init: () => 0,
              step: (total: number, row: Line) => {
                if (row.id === "bad") throw new Error("bad row");
                return total + row.amount;
              },
            }),
          },
        ],
      });
      await table.commit({ rows: [{ region: "N", id: "n1", amount: 1 }] });
      const batch = [
        { region: "S", id: "s1", amount: 2 },
        { region: "S", id: "s2", amount: 4 },
      ];
      if (failFirst) {
        await expect(
          table.commit({ rows: [batch[0]!, { ...batch[1]!, id: "bad" }] }),
        ).rejects.toThrow('Block "h": kpis[0] ("Amount"): bad row');
      }
      await table.commit({ rows: batch });
      return rowsOf(readSheet(await readStream(workbook.toReadableStream())));
    };
    const retried = await written(true);
    expect(retried).toEqual(await written(false));
    expect(retried).toContain("7: =SUBTOTAL(9,C6:C6)");
    expect(retried).toContain("11: =SUBTOTAL(9,C9:C10)");
    expect(retried).toContain("2: 7");
  });

  it("stops a grouped table when a step throws after a group reducer kept an object", async () => {
    type Line = { region: string; amount: number };
    const lines = createExcelSchema<Line>()
      .column("region", { accessor: "region" })
      .column("amount", {
        accessor: "amount",
        summary: (s) => [
          s.cell({
            init: () => ({ total: 0 }),
            step: (sum, row) => {
              sum.total += row.amount;
              return sum;
            },
            finalize: (sum) => sum.total,
          }),
        ],
      })
      .build();
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("S");
    const table = await sheet.table("t", {
      schema: lines,
      groupBy: [{ column: "region", subtotals: true }],
    });
    sheet.block("h", {
      kpis: [
        {
          label: "n",
          value: table.reduce({
            init: () => 0,
            step: (n: number, row: Line) => {
              if (row.amount < 0) throw new Error("negative");
              return n + 1;
            },
          }),
        },
      ],
    });
    await table.commit({ rows: [{ region: "N", amount: 1 }] });
    await expect(table.commit({ rows: [{ region: "N", amount: -1 }] })).rejects.toThrow("negative");
    await expect(table.commit({ rows: [{ region: "N", amount: 2 }] })).rejects.toThrow(
      "may have changed its accumulator in place",
    );
    await workbook.dispose();
  });

  it("names the block and the value when init, step or finalize throws (buffered)", () => {
    const build = (definition: any) => () =>
      createWorkbook()
        .sheet("S")
        .table("t", { schema: invoices, rows })
        .block("head", ({ refs }) => ({
          kpis: [{ label: "x", value: refs.table("t").reduce(definition) }],
        }))
        .toUint8ArraySync();
    const boom = () => {
      throw new Error("boom");
    };
    for (const definition of [
      { init: boom, step: (n: number) => n },
      { init: () => 0, step: boom },
      { init: () => 0, step: (n: number) => n, finalize: boom },
    ]) {
      let thrown: unknown;
      try {
        build(definition)();
      } catch (error) {
        thrown = error;
      }
      expect((thrown as Error).message).toBe('Block "head": kpis[0] ("x"): boom');
      expect(((thrown as Error).cause as Error).message).toBe("boom");
    }
  });

  it("names the value that reads a table the workbook does not have (buffered)", () => {
    const build = (value: (refs: any) => unknown) => () =>
      createWorkbook()
        .sheet("S")
        .table("t", { schema: invoices, rows })
        .block("head", ({ refs }) => ({
          fields: [{ label: "x", value: value(refs) as never }],
        }))
        .toUint8ArraySync();
    expect(build((refs) => refs.sheet("Other").table("t").reduce(overHundred))).toThrow(
      'Block "head": fields[0] reads refs.sheet("Other").table("t"), which is not a table of the workbook. Check the sheet name and the table id.',
    );
    expect(build((refs) => refs.sheet("Other").table("t").column("total").sum())).toThrow(
      'Block "head": fields[0] reads refs.sheet("Other").table("t"), which is not a table of the workbook. Check the sheet name and the table id.',
    );
  });

  it("names the block and the slot when reduce() gives a value a cell cannot hold", () => {
    expect(() =>
      createWorkbook()
        .sheet("S")
        .table("t", { schema: invoices, rows })
        .block("head", ({ refs }) => ({
          kpis: [
            { label: "ok", value: 1 },
            {
              label: "Seen",
              // @ts-expect-error: the accumulator is a Set, so finalize is required.
              value: refs.table("t").reduce({ init: () => new Set(), step: (s) => s }),
            },
          ],
        }))
        .toUint8ArraySync(),
    ).toThrow(
      'Block "head": kpis[1] ("Seen"): reduce() gave an object, but a cell takes text, a finite number, a boolean, a date or null. Add finalize to turn the accumulator into one.',
    );
  });

  it("refuses a reduce without init or step", () => {
    expect(() =>
      createWorkbook()
        .sheet("S")
        .table("t", { schema: invoices, rows })
        .block("head", ({ refs }) => ({
          // @ts-expect-error: step is required.
          kpis: [{ label: "x", value: refs.table("t").reduce({ init: () => 0 }) }],
        })),
    ).toThrow('reduce() of table "t" takes { init, step, finalize? } functions');
  });

  it.skipIf(!SOFFICE)(
    "keeps reduced values as LibreOffice recalculates the formulas",
    { timeout: 180_000 },
    () => {
      const csv = libreOfficeCsvRows(buffered());
      // Row 1: the formula field (a date), row 2 the reduced field, row 5 the KPIs.
      expect(csv[0]!.slice(2, 3)).toEqual(["2026-03-04"]);
      expect(csv[1]!.slice(2, 3)).toEqual(["3"]);
      expect(csv[4]!.slice(0, 3).map((value) => value.replace(/"/g, ""))).toEqual([
        "400",
        "1",
        "A-2",
      ]);
    },
  );

  it("writes the same file from typed-xlsx/core", () => {
    const build = (create: typeof createWorkbook) =>
      create()
        .sheet("S")
        .table("t", { schema: invoices, rows })
        .block("head", ({ refs }) => spec(refs.table("t")))
        .toUint8ArraySync();
    expect(build(core.createWorkbook as never)).toEqual(build(createWorkbook));
  });
});

describe("sheet blocks: hidden columns", () => {
  type Column = "id" | "customer" | "total" | "issuedAt";
  const hiding = (hidden: Column[]) =>
    createExcelSchema<Invoice>()
      .column("id", { header: "Invoice", accessor: "id", hidden: hidden.includes("id") })
      .column("customer", {
        header: "Customer",
        accessor: "customer",
        hidden: hidden.includes("customer"),
      })
      .column("total", { header: "Total", accessor: "total", hidden: hidden.includes("total") })
      .column("issuedAt", {
        header: "Issued",
        accessor: "issuedAt",
        hidden: hidden.includes("issuedAt"),
      })
      .build();
  const spec = (total: any) => ({
    place: { above: "t" } as const,
    title: "Report",
    fields: [{ label: "Period", value: "Q1" }],
    kpis: [
      { label: "Total", value: total, format: "#,##0.00" },
      { label: "Invoices", value: 3 },
    ],
  });
  const buffered = (hidden: Column[]) =>
    createWorkbook()
      .sheet("S")
      .table("t", { schema: hiding(hidden), rows })
      .block("head", ({ refs }) => spec(refs.table("t").column("total").sum()))
      .toUint8ArraySync();
  async function streamed(hidden: Column[]) {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("S");
    const table = await sheet.table("t", { schema: hiding(hidden) });
    sheet.block("head", spec(table.column("total").sum()));
    await table.commit({ rows });
    return readStream(workbook.toReadableStream());
  }
  /** The block's rows: everything above the table's header, which follows a gap row. */
  function blockContent(bytes: Uint8Array) {
    const sheet = readSheet(bytes);
    const hiddenColumns = [...sheet.xml.matchAll(/<col min="(\d+)"[^>]*hidden="1"/g)].map(
      ([, column]) => String.fromCharCode(64 + Number(column)),
    );
    const header = [...sheet.cells.values()].find((cell) => cell.text === "Issued")!;
    const headerRow = Number(/\d+/.exec(header.ref)![0]);
    const filled = [...sheet.cells.values()]
      .filter((cell) => Number(/\d+/.exec(cell.ref)![0]) < headerRow - 1)
      .filter((cell) => cell.text !== undefined || cell.formula !== undefined || cell.value)
      .map((cell) => `${cell.ref}=${cell.text ?? cell.formula ?? cell.value}`);
    const merges = sheet.merges.filter((merge) => Number(/\d+/.exec(merge)![0]) < headerRow - 1);
    return { hiddenColumns, filled, merges };
  }

  it.each([
    [
      "the first column",
      ["id"] as Column[],
      {
        hiddenColumns: ["A"],
        filled: [
          "B1=Report",
          "B2=Period",
          "C2=Q1",
          "B4=Total",
          "C4=Invoices",
          "B5=SUM('S'!$C$8:$C$10)",
          "C5=3",
        ],
        merges: ["B1:D1", "C2:D2"],
      },
    ],
    [
      "a middle column",
      ["customer"] as Column[],
      {
        hiddenColumns: ["B"],
        filled: [
          "A1=Report",
          "A2=Period",
          "C2=Q1",
          "A4=Total",
          "C4=Invoices",
          "A5=SUM('S'!$C$8:$C$10)",
          "C5=3",
        ],
        merges: ["A1:D1", "C2:D2"],
      },
    ],
    [
      "the last two columns",
      ["total", "issuedAt"] as Column[],
      {
        hiddenColumns: ["C", "D"],
        filled: [
          "A1=Report",
          "A2=Period",
          "B2=Q1",
          "A4=Total",
          "B4=Invoices",
          "A5=SUM('S'!$C$8:$C$10)",
          "B5=3",
        ],
        merges: ["A1:B1"],
      },
    ],
  ])("writes nothing in hidden columns when the table hides %s", async (_, hidden, expected) => {
    const fromBuffered = blockContent(buffered(hidden));
    expect(fromBuffered).toEqual(expected);
    // The streamed table writes the same block.
    expect(blockContent(await streamed(hidden))).toEqual(expected);
  });

  it("anchors the logo in the first visible column", () => {
    const bytes = createWorkbook()
      .sheet("S")
      .table("t", { schema: hiding(["id"]), rows })
      .block("head", () => ({
        place: { above: "t" },
        logo: { data: png(120, 40), height: 30 },
        title: "Report",
      }))
      .toUint8ArraySync();
    const drawing = readSheet(bytes).entries.get("xl/drawings/drawing1.xml")!;
    expect(drawing).toMatch(/<xdr:from><xdr:col>1<\/xdr:col>/);
  });

  it("throws, naming the block and the table, when every column of the table is hidden", async () => {
    const all: Column[] = ["id", "customer", "total", "issuedAt"];
    const message =
      "Block \"head\" is placed above table 't', whose columns are all hidden, so it has no visible column to write in.";
    expect(() => buffered(all)).toThrow(message);
    await expect(streamed(all)).rejects.toThrow(message);
  });

  // Without place, the block takes as many visible columns as its content needs, like a block
  // placed above a table: the hidden columns of a table below it are skipped, not counted.
  const flow = {
    title: "Report",
    fields: [{ label: "Period", value: "Q1" }],
    kpis: [
      { label: "One", value: 1, format: "0" },
      { label: "Two", value: 2, format: "0" },
      { label: "Three", value: 3, format: "0" },
    ],
  };
  it.each([
    [
      "buffered",
      async () =>
        createWorkbook()
          .sheet("S")
          .block("intro", () => flow)
          .table("t", { schema: hiding(["customer", "total"]), rows })
          .toUint8ArraySync(),
    ],
    [
      "stream",
      async () => {
        const workbook = createWorkbookStream({ tempStorage: "memory" });
        const sheet = workbook.sheet("S");
        sheet.block("intro", flow);
        const table = await sheet.table("t", { schema: hiding(["customer", "total"]) });
        await table.commit({ rows });
        return readStream(workbook.toReadableStream());
      },
    ],
  ] as const)(
    "gives a block without place its visible columns over hidden ones below it (%s)",
    async (_, build) => {
      const sheet = readSheet(await build());
      // Columns B and C are hidden: the block's three columns are A, D and E.
      expect(textAt(sheet, "A1")).toBe("Report");
      expect(textAt(sheet, "A2")).toBe("Period");
      expect(textAt(sheet, "D2")).toBe("Q1");
      expect(["A4", "D4", "E4"].map((ref) => textAt(sheet, ref))).toEqual(["One", "Two", "Three"]);
      expect(sheet.merges).toEqual(expect.arrayContaining(["A1:E1", "D2:E2"]));
      for (const ref of ["B1", "C1", "B2", "C2", "B4", "C4", "B5", "C5"]) {
        expect(textAt(sheet, ref) ?? sheet.cells.get(ref)?.value, ref).toBeUndefined();
      }
    },
  );
});

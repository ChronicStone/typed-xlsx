import { unzipSync } from "fflate";
import { describe, expect, it } from "vite-plus/test";
import {
  createExcelSchema,
  createWorkbook,
  createWorkbookStream,
  defineSpreadsheetTheme,
  spreadsheetThemes,
} from "../src";

/**
 * Excel has no cell padding, so the writer indents each cell on the side its value is aligned to:
 * text on the left, numbers, dates and formula results on the right. These cases read the
 * alignment every written cell ends up with, in both builders.
 */

type Row = {
  name: string;
  amount: number;
  date: Date;
  paid: boolean;
  note: string | null;
};

const rows: Row[] = [
  { name: "Acme", amount: 1234567, date: new Date("2026-03-14"), paid: true, note: null },
  { name: "Northwind", amount: 98.5, date: new Date("2026-11-02"), paid: false, note: "late" },
];

const reportSchema = createExcelSchema<Row>()
  .column("name", { header: "Name", accessor: "name" })
  .column("amount", {
    header: "Amount",
    accessor: "amount",
    style: { numFmt: "#,##0.00" },
    summary: (summary) => [summary.formula("sum")],
  })
  .column("date", { header: "Date", accessor: "date", style: { numFmt: "yyyy-mm-dd" } })
  .column("paid", { header: "Paid", accessor: "paid" })
  .column("note", { header: "Note", accessor: "note" })
  .column("double", {
    header: "Double",
    formula: ({ refs }) => refs.column("amount").mul(2),
  })
  .column("big", {
    header: "Big",
    formula: ({ refs, fx }) => fx.if(refs.column("amount").gt(100), "yes", "no"),
  })
  .column("isBig", {
    header: "Is big",
    formula: ({ refs, fx }) => fx.if(refs.column("amount").gt(100), true, false),
  })
  .build();

type Built = { sheet: string; styles: string };

async function readStream(workbook: ReturnType<typeof createWorkbookStream>) {
  const reader = workbook.toReadableStream().getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

function decode(bytes: Uint8Array): Built {
  const files = unzipSync(bytes);
  const text = (path: string) => new TextDecoder().decode(files[path]);
  return { sheet: text("xl/worksheets/sheet1.xml"), styles: text("xl/styles.xml") };
}

const builders = {
  buffered: async (
    schema: any,
    rowsToWrite: any[],
    options: Record<string, unknown> = {},
    sheetOptions?: Record<string, unknown>,
  ) =>
    decode(
      createWorkbook()
        .sheet("S", sheetOptions as never)
        .table("t", { schema, rows: rowsToWrite, ...options } as never)
        .toUint8ArraySync(),
    ),
  stream: async (
    schema: any,
    rowsToWrite: any[],
    options: Record<string, unknown> = {},
    sheetOptions?: Record<string, unknown>,
  ) => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook
      .sheet("S", sheetOptions as never)
      .table("t", { schema, ...options } as never);
    await table.commit({ rows: rowsToWrite });
    return decode(await readStream(workbook));
  },
};

/** The `<alignment>` element of the cell at `ref`, or `""` when its style has none. */
function alignmentOf(built: Built, ref: string) {
  const cell = new RegExp(`<c r="${ref}"(?: [^>]*)? s="(\\d+)"`).exec(built.sheet);
  if (!cell) throw new Error(`no styled cell ${ref}`);
  const cellXfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(built.styles)![1]!;
  const xfs = [...cellXfs.matchAll(/<xf [^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g)].map((match) => match[0]);
  return /<alignment[^>]*\/>/.exec(xfs[Number(cell[1])]!)?.[0] ?? "";
}

function columnWidths(built: Built) {
  return [...built.sheet.matchAll(/<col min="\d+" max="\d+" width="([\d.]+)"/g)].map((match) =>
    Number(match[1]),
  );
}

function cellXfCount(built: Built) {
  return Number(/<cellXfs count="(\d+)"/.exec(built.styles)![1]);
}

describe.each(Object.entries(builders))("cell padding in the %s builder", (_name, build) => {
  it("indents text on the left and numbers, dates and numeric formulas on the right", async () => {
    const built = await build(reportSchema, rows);

    // Row 1 is the header, row 2 the first body row, row 4 the summary.
    expect(alignmentOf(built, "A2")).toBe(
      '<alignment horizontal="left" vertical="center" indent="1"/>',
    );
    expect(alignmentOf(built, "B2")).toBe(
      '<alignment horizontal="right" vertical="center" indent="1"/>',
    );
    expect(alignmentOf(built, "C2")).toBe(
      '<alignment horizontal="right" vertical="center" indent="1"/>',
    );
    expect(alignmentOf(built, "F2")).toBe(
      '<alignment horizontal="right" vertical="center" indent="1"/>',
    );
    expect(alignmentOf(built, "G2")).toBe(
      '<alignment horizontal="left" vertical="center" indent="1"/>',
    );
    expect(alignmentOf(built, "B4")).toBe(
      '<alignment horizontal="right" vertical="center" indent="1"/>',
    );
  });

  it("leaves centred, boolean and empty cells without an indent", async () => {
    const built = await build(reportSchema, rows);

    expect(alignmentOf(built, "A1")).toBe('<alignment horizontal="center" vertical="center"/>');
    expect(alignmentOf(built, "D2")).toBe('<alignment vertical="center"/>');
    expect(alignmentOf(built, "E2")).toBe('<alignment vertical="center"/>');
    expect(alignmentOf(built, "E3")).toBe(
      '<alignment horizontal="left" vertical="center" indent="1"/>',
    );
    expect(alignmentOf(built, "H2")).toBe('<alignment vertical="center"/>');
  });

  it("keeps the alignment a column sets", async () => {
    const schema = createExcelSchema<Row>()
      .column("centred", {
        header: "C",
        accessor: "name",
        style: { alignment: { horizontal: "center" } },
      })
      .column("noIndent", { header: "N", accessor: "amount", style: { alignment: { indent: 0 } } })
      .column("leftNumber", {
        header: "L",
        accessor: "amount",
        style: { alignment: { horizontal: "left" } },
      })
      .column("wrapped", {
        header: "W",
        accessor: "name",
        style: { alignment: { vertical: "top", wrapText: true } },
      })
      .column("dynamic", {
        header: "D",
        accessor: "amount",
        style: (row) =>
          row.paid ? { font: { bold: true } } : { alignment: { horizontal: "center" } },
      })
      .build();
    const built = await build(schema, rows);

    expect(alignmentOf(built, "A2")).toBe('<alignment horizontal="center" vertical="center"/>');
    expect(alignmentOf(built, "B2")).toBe('<alignment vertical="center" indent="0"/>');
    expect(alignmentOf(built, "C2")).toBe(
      '<alignment horizontal="left" vertical="center" indent="1"/>',
    );
    expect(alignmentOf(built, "D2")).toBe(
      '<alignment horizontal="left" vertical="top" wrapText="1" indent="1"/>',
    );
    expect(alignmentOf(built, "E2")).toBe(
      '<alignment horizontal="right" vertical="center" indent="1"/>',
    );
    expect(alignmentOf(built, "E3")).toBe('<alignment horizontal="center" vertical="center"/>');
  });

  it("is switched off or deepened by the theme and the table defaults", async () => {
    const off = defineSpreadsheetTheme({ cellPadding: 0 });
    expect(off.cellPadding).toBe(0);
    expect(off.extend({ tokens: { colors: { headerFill: "000000" } } }).cellPadding).toBe(0);

    const viaTheme = await build(reportSchema, rows, { theme: off });
    expect(viaTheme.styles).not.toContain("indent=");

    const viaDefaults = await build(reportSchema, rows, { defaults: { cellPadding: 0 } });
    expect(viaDefaults.styles).not.toContain("indent=");

    const schemaThemed = createExcelSchema<Row>()
      .column("name", { header: "Name", accessor: "name" })
      .theme(spreadsheetThemes.ocean.extend({ cellPadding: 0 }))
      .build();
    expect((await build(schemaThemed, rows)).styles).not.toContain("indent=");
    // The table's own defaults win over its schema's theme.
    expect(
      alignmentOf(await build(schemaThemed, rows, { defaults: { cellPadding: 2 } }), "A2"),
    ).toBe('<alignment horizontal="left" vertical="center" indent="2"/>');
  });

  it("widens auto-sized columns by the indent, and only those", async () => {
    type Wide = { code: string; total: number; flag: boolean };
    const schema = createExcelSchema<Wide>()
      .column("code", { header: "C", accessor: "code" })
      .column("total", { header: "T", accessor: "total" })
      .column("flag", { header: "F", accessor: "flag" })
      .column("centred", {
        header: "X",
        accessor: "code",
        style: { alignment: { horizontal: "center" } },
      })
      .column("fixed", { header: "Fixed", accessor: "total", width: 9 })
      .column("twice", { header: "Twice", formula: ({ refs }) => refs.column("total").mul(2) })
      .build();
    const wideRows: Wide[] = [{ code: "ABCDEFGH", total: 1234567, flag: true }];

    // Unpadded: the widest value (or header) plus 5. A formula is measured by its stored value.
    expect(columnWidths(await build(schema, wideRows, { defaults: { cellPadding: 0 } }))).toEqual([
      13, 12, 9, 13, 14, 12,
    ]);
    // Each indent level takes two characters; booleans, centred and fixed columns keep their width.
    expect(columnWidths(await build(schema, wideRows))).toEqual([15, 14, 9, 13, 14, 14]);
    expect(columnWidths(await build(schema, wideRows, { defaults: { cellPadding: 2 } }))).toEqual([
      17, 16, 9, 13, 14, 16,
    ]);
  });

  it("adds no more than one style per padded side, whatever the rows", async () => {
    type Line = { label: string; value: number; urgent: boolean };
    const schema = createExcelSchema<Line>()
      .column("label", {
        header: "Label",
        accessor: "label",
        style: (row) => (row.urgent ? { font: { bold: true } } : {}),
      })
      .column("value", {
        header: "Value",
        accessor: (row) => (row.value % 3 === 0 ? `#${row.value}` : row.value),
        style: (row) => (row.urgent ? { fill: { color: { rgb: "FEE2E2" } } } : {}),
      })
      .build();
    const lines = Array.from({ length: 300 }, (_, index) => ({
      label: `L${index}`,
      value: index,
      urgent: index % 2 === 0,
    }));

    const padded = cellXfCount(await build(schema, lines));
    const unpadded = cellXfCount(await build(schema, lines, { defaults: { cellPadding: 0 } }));
    // Unpadded, each column has a plain and an urgent style. Padded, the value column splits
    // further by side (text left, numbers right): two more styles at most.
    expect(padded - unpadded).toBeLessThanOrEqual(2);
  });

  it("pads a formula that copies a column like the value it copies", async () => {
    type Copy = { name: string; note: string | null; amount: number; done: boolean };
    const schema = createExcelSchema<Copy>()
      .column("name", { header: "Name", accessor: "name" })
      .column("note", { header: "Note", accessor: "note" })
      .column("amount", { header: "Amount", accessor: "amount" })
      .column("done", { header: "Done", accessor: "done", type: "checkbox" })
      .column("copyName", { header: "Copy", formula: ({ refs }) => refs.column("name") })
      .column("copyAmount", { header: "Copy", formula: ({ refs }) => refs.column("amount") })
      .column("copyDone", { header: "Copy", formula: ({ refs }) => refs.column("done") })
      .column("pick", {
        header: "Pick",
        formula: ({ refs, fx }) =>
          fx.if(refs.column("amount").gt(100), refs.column("name"), refs.column("note")),
      })
      .column("mixed", {
        header: "Mixed",
        formula: ({ refs, fx }) => fx.if(refs.column("amount").gt(100), "big", 0),
      })
      .build();
    const built = await build(schema, [
      { name: "Acme Incorporated", note: null, amount: 500, done: true },
      { name: "Northwind", note: "late", amount: 5, done: false },
    ]);

    // Text copied from a text column goes left, a number right, a checkbox gets no indent.
    expect(alignmentOf(built, "E2")).toBe(
      '<alignment horizontal="left" vertical="center" indent="1"/>',
    );
    expect(alignmentOf(built, "F2")).toBe(
      '<alignment horizontal="right" vertical="center" indent="1"/>',
    );
    expect(alignmentOf(built, "G2")).toBe('<alignment vertical="center"/>');
    // A formula that stores its value is padded by that value, row by row.
    expect(alignmentOf(built, "H3")).toBe(
      '<alignment horizontal="left" vertical="center" indent="1"/>',
    );
    expect(alignmentOf(built, "H2")).toBe(
      '<alignment horizontal="left" vertical="center" indent="1"/>',
    );
    expect(alignmentOf(built, "I2")).toBe(
      '<alignment horizontal="left" vertical="center" indent="1"/>',
    );
    expect(alignmentOf(built, "I3")).toBe(
      '<alignment horizontal="right" vertical="center" indent="1"/>',
    );
  });

  it("pads formula functions by the type they return, and leaves fx.call unpadded", async () => {
    type Line = { name: string; amount: number };
    const schema = createExcelSchema<Line>()
      .column("name", { header: "Name", accessor: "name" })
      .column("amount", { header: "Amount", accessor: "amount" })
      .column("upper", {
        header: "Upper",
        formula: ({ refs, fx }) => fx.upper(refs.column("name")),
      })
      .column("label", {
        header: "Label",
        formula: ({ refs, fx }) => fx.text(refs.column("amount"), "0.00"),
      })
      .column("length", {
        header: "Length",
        formula: ({ refs, fx }) => fx.len(refs.column("name")),
      })
      .column("year", { header: "Year", formula: ({ fx }) => fx.year(fx.today()) })
      .column("blank", {
        header: "Blank",
        formula: ({ refs, fx }) => fx.if(fx.isBlank(refs.column("name")), true, false),
      })
      .column("safe", {
        header: "Safe",
        formula: ({ refs, fx }) => fx.ifError(refs.column("amount").div(2), 0),
      })
      .column("custom", {
        header: "Custom",
        formula: ({ refs, fx }) => fx.call("TEXTJOIN", ",", true, refs.column("name")),
      })
      .build();
    const built = await build(schema, [{ name: "Acme", amount: 12 }]);
    const left = '<alignment horizontal="left" vertical="center" indent="1"/>';
    const right = '<alignment horizontal="right" vertical="center" indent="1"/>';
    const general = '<alignment vertical="center"/>';

    expect(
      ["C2", "D2", "E2", "F2", "G2", "H2", "I2"].map((ref) => alignmentOf(built, ref)),
    ).toEqual([left, left, right, right, general, right, general]);
  });

  it("does not pad tables on a right-to-left sheet", async () => {
    const built = await build(reportSchema, rows, {}, { rightToLeft: true });
    const unpadded = await build(reportSchema, rows, { defaults: { cellPadding: 0 } });

    expect(built.styles).not.toContain("indent=");
    expect(columnWidths(built)).toEqual(columnWidths(unpadded));
    // The view still comes from the sheet: only the padding is left out.
    expect(built.sheet).toContain('rightToLeft="1"');
  });

  it("pads native Excel table cells and its totals row", async () => {
    const schema = createExcelSchema<Row>({ mode: "excel-table" })
      .column("name", { header: "Name", accessor: "name", totalsRow: { label: "Total" } })
      .column("amount", { header: "Amount", accessor: "amount", totalsRow: { function: "sum" } })
      .column("double", {
        header: "Double",
        formula: ({ refs }) => refs.column("amount").mul(2),
        totalsRow: { function: "sum" },
      })
      .build();
    const built = await build(schema, rows, { totalsRow: true });

    expect(alignmentOf(built, "A2")).toBe(
      '<alignment horizontal="left" vertical="center" indent="1"/>',
    );
    expect(alignmentOf(built, "C2")).toBe(
      '<alignment horizontal="right" vertical="center" indent="1"/>',
    );
    // Totals row: its label on the left, its sums on the right.
    expect(alignmentOf(built, "A4")).toBe(
      '<alignment horizontal="left" vertical="center" indent="1"/>',
    );
    expect(alignmentOf(built, "B4")).toBe(
      '<alignment horizontal="right" vertical="center" indent="1"/>',
    );
  });
});

describe("cell padding off", () => {
  it("writes no indent and the unpadded widths", async () => {
    const built = await builders.buffered(reportSchema, rows, {
      title: "Report",
      defaults: { cellPadding: 0 },
    });

    expect(built.styles).not.toContain("indent=");
    expect(built.styles).not.toContain('horizontal="right"');
  });
});

import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import {
  expectWorkbookXmlToBeWellFormed,
  readWorkbookEntry,
  unzipWorkbookEntries,
} from "./support/xlsx";
import { expectWorksheetChildOrder, streamWorkbookBytes } from "./support/ooxml-order";
import { libreOfficeCsvRows, libreOfficeFormulaValues, SOFFICE } from "./support/libreoffice";

type Invoice = { id: string; customer: string; region: string; amount: number };

const invoices: Invoice[] = [
  { id: "INV-1", customer: "Acme", region: "North", amount: 100 },
  { id: "INV-4", customer: "Cid", region: "South", amount: 70 },
  { id: "INV-3", customer: "Beta", region: "North", amount: 30 },
  { id: "INV-2", customer: "Acme", region: "North", amount: 50 },
];
/** The same records, sorted by region then customer, as a stream needs them. */
const sortedInvoices = [invoices[0]!, invoices[3]!, invoices[2]!, invoices[1]!];

const schema = createExcelSchema<Invoice>()
  .column("id", { header: "Invoice", accessor: "id", summary: (s) => [s.label("Total")] })
  .column("customer", { accessor: "customer" })
  .column("region", { accessor: "region" })
  .column("amount", { accessor: "amount", summary: (s) => [s.formula("sum")] })
  .build();

interface SheetRow {
  r: number;
  level: number;
  hidden: boolean;
  collapsed: boolean;
  cells: Record<string, string>;
}

/** Rows of a written sheet: outline attributes, and each cell's text, number or `=formula`. */
function sheetRows(entries: Map<string, string>, sheet = "xl/worksheets/sheet1.xml") {
  const shared = [
    ...(entries.get("xl/sharedStrings.xml") ?? "").matchAll(/<si><t[^>]*>([^<]*)<\/t><\/si>/g),
  ].map((match) => match[1]!);
  const xml = readWorkbookEntry(entries, sheet);
  return [...xml.matchAll(/<row ([^>]*)>(.*?)<\/row>/g)].map(([, attributes, content]) => {
    const cells: Record<string, string> = {};
    for (const [, ref, cellAttributes, body] of content!.matchAll(
      /<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>(.*?)<\/c>)/g,
    )) {
      if (!body) continue;
      const formula = /<f>([^<]*)<\/f>/.exec(body)?.[1];
      const value = /<v>([^<]*)<\/v>/.exec(body)?.[1];
      const inline = /<t[^>]*>([^<]*)<\/t>/.exec(body)?.[1];
      cells[ref!] = formula
        ? `=${formula}${value === undefined ? "" : ` → ${value}`}`
        : cellAttributes!.includes('t="s"')
          ? shared[Number(value)]!
          : (inline ?? value ?? "");
    }
    return {
      r: Number(/r="(\d+)"/.exec(attributes!)![1]),
      level: Number(/outlineLevel="(\d+)"/.exec(attributes!)?.[1] ?? 0),
      hidden: attributes!.includes('hidden="1"'),
      collapsed: attributes!.includes('collapsed="1"'),
      cells,
    } satisfies SheetRow;
  });
}

const twoLevels = [
  { column: "region", subtotals: true },
  {
    column: "customer",
    label: ({ key, count }: { key: string | null; count: number }) => `${key} (${count})`,
    subtotals: true,
  },
] as const;

/** The same levels for a stream, whose labels have no count. */
const streamLevels = [
  { column: "region", subtotals: true },
  {
    column: "customer",
    label: ({ key }: { key: string | null }) => `${key} (streamed)`,
    subtotals: true,
  },
] as const;

/** What a two-level grouped table writes. */
const expectedTwoLevels = [
  { r: 1, level: 0, cells: { A: "Invoice", B: "Customer", C: "Region", D: "Amount" } },
  { r: 2, level: 0, cells: { A: "North" } },
  { r: 3, level: 1, cells: { A: "Acme (2)" } },
  { r: 4, level: 2, cells: { A: "INV-1", B: "Acme", C: "North", D: "100" } },
  { r: 5, level: 2, cells: { A: "INV-2", B: "Acme", C: "North", D: "50" } },
  { r: 6, level: 1, cells: { A: "Total", D: "=SUBTOTAL(9,D4:D5) → 150" } },
  { r: 7, level: 1, cells: { A: "Beta (1)" } },
  { r: 8, level: 2, cells: { A: "INV-3", B: "Beta", C: "North", D: "30" } },
  { r: 9, level: 1, cells: { A: "Total", D: "=SUBTOTAL(9,D8:D8) → 30" } },
  { r: 10, level: 0, cells: { A: "Total", D: "=SUBTOTAL(9,D3:D9) → 180" } },
  { r: 11, level: 0, cells: { A: "South" } },
  { r: 12, level: 1, cells: { A: "Cid (1)" } },
  { r: 13, level: 2, cells: { A: "INV-4", B: "Cid", C: "South", D: "70" } },
  { r: 14, level: 1, cells: { A: "Total", D: "=SUBTOTAL(9,D13:D13) → 70" } },
  { r: 15, level: 0, cells: { A: "Total", D: "=SUBTOTAL(9,D12:D14) → 70" } },
  { r: 16, level: 0, cells: { A: "Total", D: "=SUBTOTAL(9,D2:D15) → 250" } },
];

function shape(rows: SheetRow[]) {
  return rows.map(({ r, level, cells }) => ({ r, level, cells }));
}

describe("groupBy (buffered)", () => {
  it("writes label rows, records and SUBTOTAL rows, nested in an outline", () => {
    const entries = unzipWorkbookEntries(
      createWorkbook()
        .sheet("Receivables")
        .table("invoices", { schema, rows: invoices, autoFilter: true, groupBy: twoLevels })
        .toUint8ArraySync(),
    );
    expectWorkbookXmlToBeWellFormed(entries);
    const sheet = readWorkbookEntry(entries, "xl/worksheets/sheet1.xml");
    expectWorksheetChildOrder(sheet);
    expect(sheet).toContain('<sheetPr><outlinePr summaryBelow="0"/></sheetPr>');
    expect(sheet).toMatch(/<sheetFormatPr defaultRowHeight="[^"]+" outlineLevelRow="2"\/>/);
    // Up to the last body row: the grand total on row 16 stays out of the filter.
    expect(sheet).toContain('<autoFilter ref="A1:D15"/>');
    expect(shape(sheetRows(entries))).toEqual(expectedTwoLevels);
  });

  it("keeps the first-seen order of groups, or sorts them", () => {
    const keys = (
      sort?: "asc" | "desc" | ((left: string | null, right: string | null) => number),
    ) =>
      sheetRows(
        unzipWorkbookEntries(
          createWorkbook()
            .sheet("S")
            .table("t", {
              schema,
              rows: invoices,
              groupBy: [{ column: "customer", ...(sort ? { sort } : {}) }],
            })
            .toUint8ArraySync(),
        ),
      )
        .filter((row) => row.cells.A && !row.cells.B && row.r > 1 && row.cells.A !== "Total")
        .map((row) => row.cells.A);

    expect(keys()).toEqual(["Acme", "Cid", "Beta"]);
    expect(keys("asc")).toEqual(["Acme", "Beta", "Cid"]);
    expect(keys("desc")).toEqual(["Cid", "Beta", "Acme"]);
    expect(keys((left, right) => (left ?? "").length - (right ?? "").length)).toEqual([
      "Cid",
      "Acme",
      "Beta",
    ]);
  });

  it("writes collapsed groups folded: hidden rows, collapsed label row", () => {
    const rows = sheetRows(
      unzipWorkbookEntries(
        createWorkbook()
          .sheet("S")
          .table("t", {
            schema,
            rows: invoices,
            groupBy: [
              { column: "region", subtotals: true },
              { column: "customer", subtotals: true, collapsed: true },
            ],
          })
          .toUint8ArraySync(),
      ),
    );
    const flags = rows.map(
      (row) => `${row.r}:${row.level}${row.hidden ? "h" : ""}${row.collapsed ? "c" : ""}`,
    );
    expect(flags).toEqual([
      "1:0",
      "2:0",
      "3:1c",
      "4:2h",
      "5:2h",
      "6:1",
      "7:1c",
      "8:2h",
      "9:1",
      "10:0",
      "11:0",
      "12:1c",
      "13:2h",
      "14:1",
      "15:0",
      "16:0",
    ]);
  });

  it("groups empty keys together and keeps keys of different types apart", () => {
    type Row = { key: string | number | Date | null | undefined; n: number };
    const keySchema = createExcelSchema<Row>()
      .column("key", { accessor: (row) => row.key ?? null })
      .column("n", { accessor: "n", summary: (s) => [s.formula("sum")] })
      .build();
    const day = (n: number) => new Date(Date.UTC(2026, 0, n));
    const rows: Row[] = [
      { key: null, n: 1 },
      { key: 1, n: 2 },
      { key: "1", n: 3 },
      { key: "", n: 4 },
      { key: day(5), n: 5 },
      { key: undefined, n: 6 },
      { key: day(5), n: 7 },
      { key: "acme", n: 8 },
      { key: "Acme", n: 9 },
    ];
    const labels = sheetRows(
      unzipWorkbookEntries(
        createWorkbook()
          .sheet("S")
          .table("t", { schema: keySchema, rows, groupBy: [{ column: "key", subtotals: true }] })
          .toUint8ArraySync(),
      ),
    )
      .filter((row) => row.cells.A && !row.cells.B && row.r > 1)
      .map((row) => row.cells.A);
    expect(labels).toEqual(["(blank)", "1", "1", "2026-01-05", "acme", "Acme"]);
  });

  it("writes no group row for an empty table", () => {
    const rows = sheetRows(
      unzipWorkbookEntries(
        createWorkbook()
          .sheet("S")
          .table("t", { schema, rows: [], groupBy: twoLevels })
          .toUint8ArraySync(),
      ),
    );
    expect(shape(rows)).toEqual([
      { r: 1, level: 0, cells: { A: "Invoice", B: "Customer", C: "Region", D: "Amount" } },
      { r: 2, level: 0, cells: { A: "Total", D: "=0" } },
    ]);
  });

  it("maps each summary function to its SUBTOTAL code and runs summary.cell per group", () => {
    type Row = { team: string; score: number };
    const scores = createExcelSchema<Row>()
      .column("team", {
        accessor: "team",
        summary: (s) => [
          s.cell({
            init: () => 0,
            step: (count) => count + 1,
            finalize: (count) => `${count} rows`,
          }),
        ],
      })
      .column("score", {
        accessor: "score",
        summary: (s) => [
          s.formula("average"),
          s.formula("count"),
          s.formula("min"),
          s.formula("max"),
          s.formula(({ column, fx }) => fx.round(column.cells().average(), 1)),
        ],
      })
      .build();
    const rows = sheetRows(
      unzipWorkbookEntries(
        createWorkbook()
          .sheet("S")
          .table("t", {
            schema: scores,
            rows: [
              { team: "A", score: 1 },
              { team: "A", score: 3 },
              { team: "B", score: 10 },
            ],
            groupBy: [{ column: "team", subtotals: true }],
          })
          .toUint8ArraySync(),
      ),
    );
    expect(rows.slice(4, 9).map((row) => [row.cells.A, row.cells.B])).toEqual([
      ["2 rows", "=SUBTOTAL(1,B3:B4) → 2"],
      [undefined, "=SUBTOTAL(2,B3:B4) → 2"],
      [undefined, "=SUBTOTAL(5,B3:B4) → 1"],
      [undefined, "=SUBTOTAL(4,B3:B4) → 3"],
      [undefined, "=ROUND(SUBTOTAL(1,B3:B4),1) → 2"],
    ]);
    expect(rows.at(-5)?.cells).toEqual({
      A: "3 rows",
      B: "=SUBTOTAL(1,B2:B16) → 4.666666666666667",
    });
  });

  it("gives row-aware summary formulas the group's own records", () => {
    type Row = { team: string; points: number[] };
    const rows = sheetRows(
      unzipWorkbookEntries(
        createWorkbook()
          .sheet("S")
          .table("t", {
            schema: createExcelSchema<Row>()
              .column("team", { accessor: "team" })
              .column("points", {
                accessor: "points",
                summary: (s) => [
                  s.formula(({ column }) => column.rows().max((row) => row.cells().sum())),
                ],
              })
              .build(),
            rows: [
              { team: "A", points: [1, 2] },
              { team: "A", points: [5] },
              { team: "B", points: [4, 4] },
            ],
            groupBy: [{ column: "team", subtotals: true }],
          })
          .toUint8ArraySync(),
      ),
    );
    expect(rows.filter((row) => row.cells.B?.startsWith("=")).map((row) => row.cells.B)).toEqual([
      "=MAX(SUM(B3:B4),SUM(B5:B5))",
      "=MAX(SUM(B8:B9))",
      "=MAX(SUM(B3:B4),SUM(B5:B5),SUM(B8:B9))",
    ]);
  });

  it("rejects range functions that would count the subtotal rows", () => {
    const counting = createExcelSchema<Invoice>()
      .column("customer", { accessor: "customer" })
      .column("amount", {
        accessor: "amount",
        summary: (s) => [s.formula(({ column }) => column.cells().countIf(">0"))],
      })
      .build();
    const build = (subtotals: boolean) =>
      createWorkbook()
        .sheet("S")
        .table("t", {
          schema: counting,
          rows: invoices,
          groupBy: [{ column: "customer", subtotals }],
        })
        .toUint8ArraySync();

    expect(() => build(true)).toThrow(
      "Summary 1 of column 'amount' calls COUNTIF() over the column in a grouped table with subtotals.",
    );
    // Without subtotal rows the range holds only records and label rows.
    expect(() => build(false)).not.toThrow();
  });

  it("rejects a number from summary.cell next to a summary formula of the same column", () => {
    const mixed = createExcelSchema<Invoice>()
      .column("customer", { accessor: "customer" })
      .column("amount", {
        accessor: "amount",
        summary: (s) => [
          s.formula("sum"),
          s.cell({ init: () => 0, step: (n, row) => n + row.amount, finalize: (n) => n }),
        ],
      })
      .build();
    expect(() =>
      createWorkbook()
        .sheet("S")
        .table("t", {
          schema: mixed,
          rows: invoices,
          groupBy: [{ column: "customer", subtotals: true }],
        })
        .toUint8ArraySync(),
    ).toThrow("column 'amount' has a summary formula and a summary.cell() that returns a number");
  });

  it("puts the label in the first visible column and keeps it out of column widths", () => {
    const hiddenFirst = createExcelSchema<Invoice>()
      .column("id", { accessor: "id", hidden: true })
      .column("customer", { accessor: "customer" })
      .column("amount", { accessor: "amount" })
      .build();
    const label = "Très long libellé de groupe ".repeat(8);
    const entries = unzipWorkbookEntries(
      createWorkbook()
        .sheet("S")
        .table("t", {
          schema: hiddenFirst,
          rows: invoices,
          groupBy: [{ column: "customer", label: () => label }],
        })
        .toUint8ArraySync(),
    );
    expect(sheetRows(entries)[1]!.cells).toEqual({ B: label });
    const widths = [
      ...readWorkbookEntry(entries, "xl/worksheets/sheet1.xml").matchAll(/width="([\d.]+)"/g),
    ].map((match) => Number(match[1]));
    expect(Math.max(...widths)).toBeLessThan(30);
  });

  it("limits conditional formats, data bars and validations to record rows", () => {
    const visual = createExcelSchema<Invoice>()
      .column("customer", { accessor: "customer" })
      .column("amount", {
        accessor: "amount",
        dataBar: {},
        conditionalStyle: (c) =>
          c.when(({ refs }) => refs.column("amount").gt(60), { font: { bold: true } }),
        validation: (v) => v.decimal().between(0, 1000),
        summary: (s) => [s.formula("sum")],
      })
      .build();
    const sheet = readWorkbookEntry(
      unzipWorkbookEntries(
        createWorkbook()
          .sheet("S")
          .table("t", {
            schema: visual,
            rows: invoices,
            groupBy: [{ column: "customer", subtotals: true }],
          })
          .toUint8ArraySync(),
      ),
      "xl/worksheets/sheet1.xml",
    );
    // Records sit at rows 3-4, 7 and 10, between label rows (2, 6, 9) and subtotal rows (5, 8, 11).
    expect(sheet).toContain('<conditionalFormatting sqref="B3:B4 B7:B7 B10:B10">');
    expect(sheet).toContain("<formula>($B3&gt;60)</formula>");
    expect(sheet).toContain('sqref="B3:B4 B7:B7 B10:B10"');
    expect(sheet).toContain("<xm:sqref>B3:B4 B7:B7 B10:B10</xm:sqref>");
  });

  it("nests sub-rows below the records of a grouped table", () => {
    type Order = { customer: string; lines: number[] };
    const rows = sheetRows(
      unzipWorkbookEntries(
        createWorkbook()
          .sheet("S")
          .table("t", {
            schema: createExcelSchema<Order>()
              .column("customer", { accessor: "customer" })
              .column("lines", { accessor: "lines" })
              .build(),
            rows: [{ customer: "A", lines: [1, 2] }],
            groupSubRows: true,
            groupBy: [{ column: "customer" }],
          })
          .toUint8ArraySync(),
      ),
    );
    expect(rows.map((row) => `${row.r}:${row.level}`)).toEqual(["1:0", "2:0", "3:1", "4:2"]);
  });

  it("rejects what Excel cannot outline or what the grouping cannot read", () => {
    const levels = Array.from({ length: 7 }, () => ({ column: "customer" as const }));
    expect(() =>
      createWorkbook()
        .sheet("S")
        .table("t", { schema, rows: invoices, groupSubRows: true, groupBy: levels as never })
        .toUint8ArraySync(),
    ).toThrow("needs 8 outline levels. Excel allows 7");

    expect(() =>
      createWorkbook()
        .sheet("S")
        .table("t", { schema, rows: invoices, groupBy: [{ column: "nope" }] } as never)
        .toUint8ArraySync(),
    ).toThrow("groupBy[0] names column 'nope', which the table does not write");

    const withFormula = createExcelSchema<Invoice>()
      .column("amount", { accessor: "amount" })
      .column("double", { formula: ({ refs }) => refs.column("amount").mul(2) })
      .build();
    expect(() =>
      createWorkbook()
        .sheet("S")
        .table("t", { schema: withFormula, rows: invoices, groupBy: [{ column: "double" }] })
        .toUint8ArraySync(),
    ).toThrow("a formula column");

    const excel = createExcelSchema<Invoice>({ mode: "excel-table" })
      .column("customer", { accessor: "customer" })
      .build();
    expect(() =>
      createWorkbook()
        .sheet("S")
        .table("t", { schema: excel, rows: invoices, groupBy: [{ column: "customer" }] } as never)
        .toUint8ArraySync(),
    ).toThrow("an Excel table cannot hold label or subtotal rows");

    expect(() =>
      createWorkbook()
        .sheet("S", { tablesPerRow: 2 })
        .table("grouped", { schema, rows: invoices, groupBy: [{ column: "customer" }] })
        .table("plain", { schema, rows: invoices })
        .toUint8ArraySync(),
    ).toThrow(
      "Table 'grouped' on sheet 'S' groups its rows (groupBy), but table 'plain' sits beside it",
    );

    // The types reject both; a JavaScript caller gets these.
    const grouped = () =>
      createWorkbook()
        .sheet("S")
        .table("t", { schema, rows: invoices, groupBy: [{ column: "region" }] }) as never as {
        chart: (
          id: string,
          build: (args: { refs: any }) => unknown,
        ) => { toUint8ArraySync(): unknown };
        pivot: (
          id: string,
          build: (args: { refs: any }) => unknown,
        ) => { toUint8ArraySync(): unknown };
      };
    expect(() =>
      grouped()
        .chart("c", ({ refs }) => ({ marks: [refs.table("t").bar({ x: "region", y: "amount" })] }))
        .toUint8ArraySync(),
    ).toThrow(`Chart "c": table "S/t" groups its rows (groupBy)`);
    expect(() =>
      grouped()
        .pivot("p", ({ refs }) =>
          refs.table("t").pivot({ rows: ["region"], values: { amount: "sum" } }),
        )
        .toUint8ArraySync(),
    ).toThrow(`Pivot "p": table "S/t" groups its rows (groupBy)`);
  });

  it("counts label and subtotal rows against Excel's row limit", () => {
    const rows = Array.from({ length: 1_048_576 - 3 }, (_, n) => ({
      id: String(n),
      customer: "A",
      region: "N",
      amount: 1,
    }));
    // Header + label + records + subtotal + grand total: 2 rows over.
    expect(() =>
      createWorkbook()
        .sheet("Big")
        .table("t", { schema, rows, groupBy: [{ column: "customer", subtotals: true }] })
        .toUint8ArraySync(),
    ).toThrow("Sheet 'Big' would need 1,048,577 rows; Excel allows 1,048,576 per sheet");
  }, 120_000);
});

describe("groupBy (stream)", () => {
  async function streamed(commits: Invoice[][], groupBy: readonly object[] = streamLevels) {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook
      .sheet("Receivables")
      .table("invoices", { schema, autoFilter: true, groupBy: groupBy as never });
    for (const rows of commits) await table.commit({ rows });
    return unzipWorkbookEntries(await streamWorkbookBytes(workbook));
  }

  const bufferedRows = () =>
    sheetRows(
      unzipWorkbookEntries(
        createWorkbook()
          .sheet("Receivables")
          .table("invoices", { schema, rows: invoices, autoFilter: true, groupBy: streamLevels })
          .toUint8ArraySync(),
      ),
    );

  it("writes the same rows as the buffered writer from sorted rows", async () => {
    const entries = await streamed([
      sortedInvoices.slice(0, 1),
      sortedInvoices.slice(1, 3),
      sortedInvoices.slice(3),
    ]);
    expectWorkbookXmlToBeWellFormed(entries);
    const sheet = readWorkbookEntry(entries, "xl/worksheets/sheet1.xml");
    expectWorksheetChildOrder(sheet);
    expect(sheet).toContain('<sheetPr><outlinePr summaryBelow="0"/></sheetPr>');
    expect(sheet).toMatch(/outlineLevelRow="2"/);
    // Up to the last body row: the grand total on row 16 stays out of the filter.
    expect(sheet).toContain('<autoFilter ref="A1:D15"/>');
    const rows = sheetRows(entries);
    expect(rows).toEqual(bufferedRows());
    expect(rows[2]!.cells.A).toBe("Acme (streamed)");
    expect(shape(rows).map(({ r, level }) => ({ r, level }))).toEqual(
      expectedTwoLevels.map(({ r, level }) => ({ r, level })),
    );
  });

  it("throws, naming the key, when a group comes back, and keeps the batch out", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook.sheet("S").table("t", { schema, groupBy: streamLevels });
    await table.commit({ rows: [sortedInvoices[0]!, sortedInvoices[3]!] });
    await expect(
      table.commit({ rows: [{ ...sortedInvoices[3]!, id: "INV-9" }, sortedInvoices[1]!] }),
    ).rejects.toThrow(
      `Table 't': groupBy 'region' key "North" came back at record 3 after its group closed. A streamed table writes each group as its rows arrive, so rows must be sorted by region, then customer before they are committed.`,
    );
    // The failed batch left nothing behind: the table goes on from where it was.
    await table.commit({ rows: [{ ...sortedInvoices[3]!, id: "INV-5" }] });
    const rows = sheetRows(unzipWorkbookEntries(await streamWorkbookBytes(workbook)));
    expect(rows.map((row) => row.cells.A)).toEqual([
      "Invoice",
      "North",
      "Acme (streamed)",
      "INV-1",
      "Total",
      "Total",
      "South",
      "Cid (streamed)",
      "INV-4",
      "INV-5",
      "Total",
      "Total",
      "Total",
    ]);
  });

  it("names the key under its parent when an inner group comes back", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook.sheet("S").table("t", { schema, groupBy: streamLevels });
    await expect(
      table.commit({ rows: [invoices[0]!, invoices[2]!, invoices[3]!] }),
    ).rejects.toThrow(`groupBy 'customer' key "Acme" (under "North") came back at record 2`);
    await workbook.dispose();
  });

  it("writes an empty grouped table and a table whose rows arrive one by one", async () => {
    expect(shape(sheetRows(await streamed([])))).toEqual([
      { r: 1, level: 0, cells: { A: "Invoice", B: "Customer", C: "Region", D: "Amount" } },
      { r: 2, level: 0, cells: { A: "Total", D: "=0" } },
    ]);
    expect(sheetRows(await streamed(sortedInvoices.map((row) => [row])))).toEqual(bufferedRows());
  });

  it("rejects a pivot over a grouped table", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook.sheet("S").table("t", { schema, groupBy: [{ column: "region" }] });
    // The type has no pivot(); a JavaScript caller reaches the runtime check.
    const untyped = table as never as { pivot: (spec: object) => never };
    expect(() =>
      workbook
        .sheet("P")
        .pivot("p", untyped.pivot({ rows: ["region"], values: { amount: "sum" } })),
    ).toThrow(`Pivot "p": table "t" groups its rows (groupBy)`);
    await workbook.dispose();
  });
});

describe("print area and page breaks", () => {
  it("writes Print_Area around the named tables and breaks after a table or before groups", () => {
    const entries = unzipWorkbookEntries(
      createWorkbook()
        .sheet("Receivables", {
          print: { area: ["invoices", "notes"], pageBreaks: { after: ["invoices"] } },
        })
        .table("invoices", {
          schema,
          rows: invoices,
          groupBy: [{ column: "customer", subtotals: true, pageBreak: true }],
        })
        .table("notes", { schema, rows: invoices.slice(0, 1) })
        .toUint8ArraySync(),
    );
    const workbook = readWorkbookEntry(entries, "xl/workbook.xml");
    expect(workbook).toContain(
      `<definedName name="_xlnm.Print_Area" localSheetId="0">&apos;Receivables&apos;!$A$1:$D$16</definedName>`,
    );
    const sheet = readWorkbookEntry(entries, "xl/worksheets/sheet1.xml");
    expectWorksheetChildOrder(sheet);
    // Groups start at rows 6 and 9 (0-based 5 and 8); the table ends on row 12.
    expect(sheet).toContain(
      '<rowBreaks count="3" manualBreakCount="3"><brk id="5" max="16383" man="1"/><brk id="8" max="16383" man="1"/><brk id="12" max="16383" man="1"/></rowBreaks>',
    );
  });

  it("names the unknown id and the sheet's tables and blocks", () => {
    expect(() =>
      createWorkbook()
        .sheet("S", { print: { area: ["invoice"] } })
        .table("invoices", { schema, rows: invoices })
        .toUint8ArraySync(),
    ).toThrow(
      "Sheet 'S' names 'invoice' in print.area, but the sheet has no table or block with that id. Tables: 'invoices'. Blocks: none.",
    );
  });

  it("stops at Excel's 1,026 manual page breaks", () => {
    const rows = Array.from({ length: 1_100 }, (_, n) => ({ ...invoices[0]!, customer: `C${n}` }));
    expect(() =>
      createWorkbook()
        .sheet("S")
        .table("t", { schema, rows, groupBy: [{ column: "customer", pageBreak: true }] })
        .toUint8ArraySync(),
    ).toThrow("Sheet 'S' has 1,099 manual page breaks; Excel keeps at most 1,026.");
  });

  it("writes the same print setup from a stream", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook
      .sheet("Receivables", { print: { area: ["invoices"], pageBreaks: { after: ["invoices"] } } })
      .table("invoices", {
        schema,
        groupBy: [{ column: "customer", subtotals: true, pageBreak: true }],
      });
    await table.commit({
      rows: [...invoices].sort((a, b) => a.customer.localeCompare(b.customer)),
    });
    const entries = unzipWorkbookEntries(await streamWorkbookBytes(workbook));
    expect(readWorkbookEntry(entries, "xl/workbook.xml")).toContain(
      `<definedName name="_xlnm.Print_Area" localSheetId="0">&apos;Receivables&apos;!$A$1:$D$12</definedName>`,
    );
    expect(readWorkbookEntry(entries, "xl/worksheets/sheet1.xml")).toContain(
      '<rowBreaks count="3" manualBreakCount="3"><brk id="5" max="16383" man="1"/><brk id="8" max="16383" man="1"/><brk id="12" max="16383" man="1"/></rowBreaks>',
    );
  });
});

describe.skipIf(!SOFFICE)("groupBy recalculated by LibreOffice", () => {
  it("computes the subtotal values typed-xlsx stores", { timeout: 180_000 }, () => {
    const build = (formulaValues: "all" | "excel-table") =>
      createWorkbook({ formulaValues })
        .sheet("S")
        .table("t", { schema, rows: invoices, groupBy: twoLevels })
        .toUint8ArraySync();
    // Stored values from one file; LibreOffice computes the other, which stores none.
    const stored = sheetRows(unzipWorkbookEntries(build("all"))).map((row) => {
      const formula = row.cells.D?.match(/→ (.*)$/)?.[1];
      return formula ?? row.cells.D ?? "";
    });
    const unstored = sheetRows(unzipWorkbookEntries(build("excel-table")));
    expect(unstored.some((row) => row.cells.D?.startsWith("=") && !row.cells.D.includes("→"))).toBe(
      true,
    );
    const computed = libreOfficeCsvRows(build("excel-table")).map((row) => row[3] ?? "");
    expect(computed.slice(1)).toEqual(stored.slice(1));
  });
});

describe("refs.summary() in a grouped table with subtotals", () => {
  type Line = { region: string; revenue: number; profit: number };
  const marginSchema = createExcelSchema<Line>()
    .column("region", { accessor: "region" })
    .column("revenue", { accessor: "revenue", summary: (s) => [s.formula("sum")] })
    .column("profit", { accessor: "profit", summary: (s) => [s.formula("sum")] })
    .column("margin", {
      formula: ({ refs, fx }) => fx.safeDiv(refs.column("profit"), refs.column("revenue")),
      summary: (s) => [
        s.formula(({ refs, fx }) => fx.safeDiv(refs.summary("profit"), refs.summary("revenue"))),
      ],
    })
    .build();
  const lines: Line[] = [
    { region: "N", revenue: 100, profit: 10 },
    { region: "N", revenue: 50, profit: 5 },
    { region: "S", revenue: 50, profit: 20 },
  ];
  const levels = [{ column: "region", subtotals: true }] as const;
  const buffered = () =>
    createWorkbook()
      .sheet("S")
      .table("t", { schema: marginSchema, rows: lines, groupBy: [...levels] })
      .toUint8ArraySync();
  async function streamed() {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook
      .sheet("S")
      .table("t", { schema: marginSchema, groupBy: [...levels] });
    await table.commit({ rows: lines });
    return streamWorkbookBytes(workbook);
  }

  it.each([
    ["buffered", async () => buffered()],
    ["stream", streamed],
  ] as const)(
    "reads each group's own subtotals, and the grand total row its totals (%s)",
    async (_, build) => {
      const rows = sheetRows(unzipWorkbookEntries(await build()));
      const margin = (r: number) => rows.find((row) => row.r === r)!.cells.D;
      // Header 1, N label 2, records 3-4, N subtotal 5, S label 6, record 7, S subtotal 8, total 9.
      expect(margin(5)).toBe("=IF((B5&lt;&gt;0),(C5/B5),0) → 0.1");
      expect(margin(8)).toBe("=IF((B8&lt;&gt;0),(C8/B8),0) → 0.4");
      expect(margin(9)).toBe("=IF((B9&lt;&gt;0),(C9/B9),0) → 0.175");
    },
  );

  it.skipIf(!SOFFICE)("matches LibreOffice's recalculation", { timeout: 120_000 }, () => {
    const computed = libreOfficeFormulaValues(buffered());
    expect(["S!D5", "S!D8", "S!D9"].map((ref) => Number(computed.get(ref)))).toEqual([
      0.1, 0.4, 0.175,
    ]);
  });
});

describe("subtotalLabel", () => {
  const levels = [
    {
      column: "region",
      subtotals: true,
      subtotalLabel: ({ key }: { key: string | null }) => `${key} total`,
    },
    {
      column: "customer",
      subtotals: true,
      subtotalLabel: ({
        key,
        count,
        level,
      }: {
        key: string | null;
        count: number;
        level: number;
      }) => `${key}: ${count} (level ${level})`,
    },
  ] as const;
  const buffered = (groupBy: any, table: any = schema) =>
    createWorkbook()
      .sheet("S")
      .table("t", { schema: table, rows: invoices, groupBy })
      .toUint8ArraySync();
  async function streamed(groupBy: any, table: any = schema) {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const handle = await workbook.sheet("S").table("t", { schema: table, groupBy });
    await handle.commit({ rows: sortedInvoices });
    return streamWorkbookBytes(workbook);
  }
  const firstCells = (bytes: Uint8Array) =>
    sheetRows(unzipWorkbookEntries(bytes)).map((row) => row.cells.A ?? "");

  it.each([
    ["buffered", async () => buffered([...levels])],
    ["stream", async () => streamed([...levels])],
  ] as const)(
    "replaces the summary's label in each level's subtotal rows, not in the grand total (%s)",
    async (_, build) => {
      expect(firstCells(await build())).toEqual([
        "Invoice",
        "North",
        "Acme",
        "INV-1",
        "INV-2",
        "Acme: 2 (level 1)",
        "Beta",
        "INV-3",
        "Beta: 1 (level 1)",
        "North total",
        "South",
        "Cid",
        "INV-4",
        "Cid: 1 (level 1)",
        "South total",
        "Total",
      ]);
    },
  );

  it("leaves a level without subtotalLabel on the schema's label", () => {
    const rows = firstCells(
      buffered([
        { column: "region", subtotals: true },
        { column: "customer", subtotals: true, subtotalLabel: "Customer total" },
      ]),
    );
    expect(rows.filter((cell) => cell.includes("otal"))).toEqual([
      "Customer total",
      "Customer total",
      "Total",
      "Customer total",
      "Total",
      "Total",
    ]);
  });

  // No s.label() in the summary row: the text goes in the first visible cell, which is empty.
  const noLabel = createExcelSchema<Invoice>()
    .column("id", { header: "Invoice", accessor: "id", hidden: true })
    .column("customer", { accessor: "customer" })
    .column("region", { accessor: "region" })
    .column("amount", { accessor: "amount", summary: (s) => [s.formula("sum")] })
    .build();
  it.each([
    [
      "buffered",
      async () =>
        buffered([{ column: "region", subtotals: true, subtotalLabel: "Region total" }], noLabel),
    ],
    [
      "stream",
      async () =>
        streamed([{ column: "region", subtotals: true, subtotalLabel: "Region total" }], noLabel),
    ],
  ] as const)(
    "writes it in the first visible cell when the summary row has no label cell (%s)",
    async (_, build) => {
      const rows = sheetRows(unzipWorkbookEntries(await build()));
      // Header 1, North 2, records 3-5, North subtotal 6, South 7, record 8, subtotal 9, total 10.
      const subtotal = rows.find((row) => row.r === 6)!.cells;
      expect(subtotal.A).toBeUndefined();
      expect(subtotal.B).toBe("Region total");
      expect(subtotal.D).toMatch(/^=SUBTOTAL\(9,D3:D5\)/);
      expect(rows.find((row) => row.r === 9)!.cells.B).toBe("Region total");
      expect(rows.find((row) => row.r === 10)!.cells.B).toBeUndefined();
    },
  );

  it("does not overwrite a filled first cell when the summary row has no label cell", () => {
    const filled = createExcelSchema<Invoice>()
      .column("amount", { accessor: "amount", summary: (s) => [s.formula("sum")] })
      .column("region", { accessor: "region" })
      .build();
    const rows = sheetRows(
      unzipWorkbookEntries(
        buffered([{ column: "region", subtotals: true, subtotalLabel: "Region total" }], filled),
      ),
    );
    expect(rows.some((row) => Object.values(row.cells).includes("Region total"))).toBe(false);
  });

  // A summary that reads the label cell with refs.summary() sees the text the cell shows.
  const echo = createExcelSchema<Invoice>()
    .column("id", { header: "Invoice", accessor: "id", summary: (s) => [s.label("Total")] })
    .column("customer", { accessor: "customer" })
    .column("region", { accessor: "region" })
    .column("amount", { accessor: "amount", summary: (s) => [s.formula("sum")] })
    .column("echo", {
      accessor: () => "",
      summary: (s) => [s.formula(({ refs }) => refs.summary("id"))],
    })
    .build();
  const regionTotal = [
    {
      column: "region",
      subtotals: true,
      subtotalLabel: ({ key }: { key: string | null }) => `${key} total`,
    },
  ];
  it.each([
    ["buffered", async () => buffered(regionTotal, echo)],
    ["stream", async () => streamed(regionTotal, echo)],
  ] as const)("refs.summary() reads the subtotal label the cell shows (%s)", async (_, build) => {
    const rows = sheetRows(unzipWorkbookEntries(await build()));
    // Header 1, North 2, records 3-5, North subtotal 6, South 7, record 8, subtotal 9, total 10.
    const cells = (r: number) => rows.find((row) => row.r === r)!.cells;
    expect(cells(6).A).toBe("North total");
    expect(cells(6).E).toBe("=A6 → North total");
    expect(cells(9).E).toBe("=A9 → South total");
    expect(cells(10).A).toBe("Total");
    expect(cells(10).E).toBe("=A10 → Total");
  });

  it("throws when subtotalLabel is set without subtotals, or returns no text", () => {
    expect(() => buffered([{ column: "region", subtotalLabel: "Region total" }])).toThrow(
      "Table 't': groupBy[0] ('region') sets subtotalLabel without subtotals: true, so it has no subtotal row to label.",
    );
    expect(() =>
      buffered([{ column: "region", subtotals: true, subtotalLabel: () => null }]),
    ).toThrow("Table 't': the subtotalLabel of groupBy[0] ('region') returned null; return text.");
  });
});

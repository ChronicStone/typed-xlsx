import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream, defineColumns } from "../src";
import { createWorkbook as createCoreWorkbook } from "../src/core";
import { textMayReadAsDate } from "../src/formula/table-data";
import { libreOfficeFormulaValues, SOFFICE } from "./support/libreoffice";
import {
  expectWorkbookXmlToBeWellFormed,
  readStream,
  readWorkbookEntry,
  unzipWorkbookEntries,
} from "./support/xlsx";

/**
 * Cross-table formulas: a schema reads other tables with `.uses()`, and the workbook binds them
 * with the `tables` option. Each case checks the formula text, the stored value, and, when
 * LibreOffice is installed, that LibreOffice computes the same value.
 */

type Rate = { code: string; rate: number };
type Order = { id: string; currency: string; amount: number };

const rateRows: Rate[] = [
  { code: "USD", rate: 0.9 },
  { code: "GBP", rate: 1.2 },
  { code: "Île-de-France", rate: 3 },
];
const orderRows: Order[] = [
  { id: "a", currency: "usd", amount: 10 },
  { id: "b", currency: "GBP", amount: 5 },
  { id: "c", currency: "JPY", amount: 1 },
  { id: "d", currency: "Île-de-France", amount: 2 },
];

const reportRates = createExcelSchema<Rate>()
  .column("code", { accessor: "code" })
  .column("rate", { accessor: "rate", summary: (s) => [s.formula("sum"), s.formula("max")] })
  .build();
const tableRates = createExcelSchema<Rate>({ mode: "excel-table" })
  .column("code", { accessor: "code", header: "Code [ISO]" })
  .column("rate", { accessor: "rate", header: "O'Rate #", totalsRow: { function: "sum" } })
  .build();

function orderSchema() {
  return createExcelSchema<Order>()
    .uses({ rates: reportRates })
    .column("id", { accessor: "id" })
    .column("currency", { accessor: "currency" })
    .column("amount", { accessor: "amount", summary: (s) => [s.formula("sum")] })
    .column("eur", {
      formula: ({ refs, tables }) =>
        refs
          .column("amount")
          .mul(tables.rates.lookup({ where: "code", is: refs.column("currency"), take: "rate" })),
    })
    .column("eurOr0", {
      formula: ({ refs, tables }) =>
        refs.column("amount").mul(
          tables.rates.lookup({
            where: "code",
            is: refs.column("currency"),
            take: "rate",
            fallback: 0,
          }),
        ),
    })
    .column("total", { formula: ({ tables }) => tables.rates.column("rate").sum() })
    .column("average", { formula: ({ tables }) => tables.rates.column("rate").average() })
    .column("count", { formula: ({ tables }) => tables.rates.column("rate").count() })
    .column("min", { formula: ({ tables }) => tables.rates.column("rate").min() })
    .column("max", { formula: ({ tables }) => tables.rates.column("rate").max() })
    .column("seen", {
      formula: ({ refs, tables }) => tables.rates.column("code").countIf(refs.column("currency")),
    })
    .column("matched", {
      formula: ({ refs, tables }) =>
        tables.rates.column("rate").sumIf({ where: "code", is: refs.column("currency") }),
    })
    .column("rateSum", { formula: ({ tables }) => tables.rates.summary("rate") })
    .column("rateMax", { formula: ({ tables }) => tables.rates.summary("rate", 1) })
    .build();
}

/** Every formula cell that stores a value, keyed `Sheet!A1`. */
function storedValues(bytes: Uint8Array) {
  const entries = unzipWorkbookEntries(bytes);
  const workbook = readWorkbookEntry(entries, "xl/workbook.xml");
  const values = new Map<string, string>();
  [...workbook.matchAll(/<sheet name="([^"]*)" sheetId="\d+" r:id="rId(\d+)"/g)].forEach(
    ([, name, id]) => {
      const xml = readWorkbookEntry(entries, `xl/worksheets/sheet${id}.xml`);
      for (const cell of xml.matchAll(
        /<c r="([A-Z]+\d+)"[^>]*><f>[^<]*<\/f><v>([^<]*)<\/v><\/c>/g,
      )) {
        values.set(`${name!.replaceAll("&apos;", "'")}!${cell[1]}`, cell[2]!);
      }
    },
  );
  return values;
}

function formulasOf(bytes: Uint8Array, sheet = 1) {
  const xml = readWorkbookEntry(unzipWorkbookEntries(bytes), `xl/worksheets/sheet${sheet}.xml`);
  return new Map(
    [...xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*><f>([^<]*)<\/f>/g)].map((match) => [
      match[1]!,
      match[2]!
        .replaceAll("&apos;", "'")
        .replaceAll("&quot;", '"')
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replaceAll("&amp;", "&"),
    ]),
  );
}

/** LibreOffice recalculates the file: every stored value must be what it computes. */
function expectLibreOfficeAgrees(bytes: Uint8Array, minimum = 1) {
  if (!SOFFICE) return;
  const ours = storedValues(bytes);
  const theirs = libreOfficeFormulaValues(bytes);
  let compared = 0;
  for (const [ref, value] of ours) {
    const computed = theirs.get(ref);
    expect(computed, ref).toBeDefined();
    if (Number.isFinite(Number(value)) && value !== "") {
      expect(Number(computed), `${ref}: stored ${value}, LibreOffice ${computed}`).toBeCloseTo(
        Number(value),
        9,
      );
    } else {
      expect(computed, ref).toBe(value);
    }
    compared += 1;
  }
  expect(compared).toBeGreaterThanOrEqual(minimum);
}

describe("cross-table formulas: buffered", () => {
  it("reads a report table on another sheet with absolute ranges, and stores the values", async () => {
    const bytes = await createWorkbook()
      .sheet("Rates: 2026/Q1")
      .table("fx", { schema: reportRates, rows: rateRows })
      .sheet("Orders")
      .table("orders", {
        schema: orderSchema(),
        rows: orderRows,
        tables: ({ refs }) => ({ rates: refs.sheet("Rates: 2026/Q1").table("fx") }),
      })
      .toUint8Array();
    const entries = unzipWorkbookEntries(bytes);
    expectWorkbookXmlToBeWellFormed(entries);
    const formulas = formulasOf(bytes, 2);
    // The sheet name is cleaned (":" and "/" are not allowed) and quoted.
    expect(formulas.get("D2")).toBe(
      "(C2*INDEX('Rates 2026 Q1'!$B$2:$B$4,MATCH(B2,'Rates 2026 Q1'!$A$2:$A$4,0)))",
    );
    expect(formulas.get("E2")).toBe(
      "(C2*_xlfn.IFNA(INDEX('Rates 2026 Q1'!$B$2:$B$4,MATCH(B2,'Rates 2026 Q1'!$A$2:$A$4,0)),0))",
    );
    expect(formulas.get("F2")).toBe("SUM('Rates 2026 Q1'!$B$2:$B$4)");
    expect(formulas.get("M2")).toBe("'Rates 2026 Q1'!$B$5");
    expect(formulas.get("N2")).toBe("'Rates 2026 Q1'!$B$6");
    const stored = storedValues(bytes);
    expect(stored.get("Orders!D2")).toBe("9"); // "usd" matches "USD": case is ignored
    expect(stored.get("Orders!D4")).toBe("#N/A");
    expect(stored.get("Orders!E4")).toBe("0");
    expect(stored.get("Orders!D5")).toBe("6"); // Île-de-France
    expect(stored.get("Orders!F2")).toBe("5.1");
    expect(stored.get("Orders!M2")).toBe("5.1");
    expect(stored.get("Orders!N2")).toBe("3");
    expectLibreOfficeAgrees(bytes, 40);
  }, 60_000);

  it("reads a native Excel table with structured references, whatever the reading table's mode", async () => {
    const reader = createExcelSchema<Order>({ mode: "excel-table" })
      .uses({ rates: tableRates })
      .column("currency", { accessor: "currency" })
      .column("amount", { accessor: "amount" })
      .column("eur", {
        formula: ({ refs, tables }) =>
          refs
            .column("amount")
            .mul(tables.rates.lookup({ where: "code", is: refs.column("currency"), take: "rate" })),
      })
      .column("total", { formula: ({ tables }) => tables.rates.summary("rate") })
      .build();
    const bytes = await createWorkbook()
      .sheet("Rates")
      .table("fx", { schema: tableRates, rows: rateRows, totalsRow: true })
      .sheet("Orders")
      .table("orders", {
        schema: reader,
        rows: orderRows,
        tables: ({ refs }) => ({ rates: refs.sheet("Rates").table("fx") }),
      })
      .toUint8Array();
    const entries = unzipWorkbookEntries(bytes);
    expectWorkbookXmlToBeWellFormed(entries);
    const formulas = formulasOf(bytes, 2);
    expect(formulas.get("C2")).toBe(
      "(orders[[#This Row],[Amount]]*INDEX(fx[[O''Rate '#]],MATCH(orders[[#This Row],[Currency]],fx[[Code '[ISO']]],0)))",
    );
    expect(formulas.get("D2")).toBe("fx[[#Totals],[O''Rate '#]]");
    expect(readWorkbookEntry(entries, "xl/tables/table2.xml")).toContain(
      "<calculatedColumnFormula>(orders[[#This Row],[Amount]]*INDEX(fx[[O&apos;&apos;Rate &apos;#]]",
    );
    const stored = storedValues(bytes);
    expect(stored.get("Orders!C2")).toBe("9");
    expect(stored.get("Orders!D2")).toBe("5.1");
    expectLibreOfficeAgrees(bytes, 8);
  }, 60_000);

  it("fills a report table's range into an Excel table's calculated column", async () => {
    const reader = createExcelSchema<Order>({ mode: "excel-table" })
      .uses({ rates: reportRates })
      .column("amount", { accessor: "amount" })
      .column("share", {
        formula: ({ refs, tables }) => refs.column("amount").div(tables.rates.column("rate").sum()),
      })
      .build();
    const bytes = await createWorkbook()
      .sheet("Rates")
      .table("fx", { schema: reportRates, rows: rateRows })
      .table("orders", {
        schema: reader,
        rows: orderRows,
        tables: ({ refs }) => ({ rates: refs.table("fx") }),
      })
      .toUint8Array();
    const entries = unzipWorkbookEntries(bytes);
    expect(readWorkbookEntry(entries, "xl/tables/table1.xml")).toContain(
      "<calculatedColumnFormula>(orders[[#This Row],[Amount]]/SUM(&apos;Rates&apos;!$B$2:$B$4))</calculatedColumnFormula>",
    );
    expectLibreOfficeAgrees(bytes, 4);
  }, 60_000);

  it("binds the same schema to two tables, and two schemas to each other's tables", async () => {
    const orders = orderSchema();
    const usesOrders = createExcelSchema<Rate>()
      .uses({ orders })
      .column("code", { accessor: "code" })
      .column("rate", { accessor: "rate" })
      .column("ordered", {
        formula: ({ refs, tables }) =>
          tables.orders.column("amount").sumIf({ where: "currency", is: refs.column("code") }),
      })
      .build();
    const bytes = await createWorkbook()
      .sheet("Rates A")
      .table("fx", { schema: reportRates, rows: rateRows })
      .sheet("Rates B")
      .table("fx", { schema: reportRates, rows: [{ code: "USD", rate: 2 }] })
      .sheet("Orders")
      .table("a", {
        schema: orders,
        rows: orderRows,
        tables: ({ refs }) => ({ rates: refs.sheet("Rates A").table("fx") }),
      })
      .table("b", {
        schema: orders,
        rows: orderRows,
        tables: ({ refs }) => ({ rates: refs.sheet("Rates B").table("fx") }),
      })
      .table("back", {
        schema: usesOrders,
        rows: rateRows,
        tables: ({ refs }) => ({ orders: refs.table("a") }),
      })
      .toUint8Array();
    const formulas = formulasOf(bytes, 3);
    expect(formulas.get("F2")).toBe("SUM('Rates A'!$B$2:$B$4)");
    // Table "b" starts on row 8 (table "a": header, 4 rows, a summary row, then a gap row).
    expect(formulas.get("F9")).toBe("SUM('Rates B'!$B$2)");
    const stored = storedValues(bytes);
    expect(stored.get("Orders!D9")).toBe("20");
    // "Back" sums the orders of each currency: USD has the "usd" order (10).
    expect(stored.get("Orders!C16")).toBe("10");
    expectLibreOfficeAgrees(bytes, 60);
  }, 60_000);

  it("writes constants when the report table it reads has no rows", async () => {
    const bytes = await createWorkbook()
      .sheet("Rates")
      .table("fx", { schema: reportRates, rows: [] })
      .sheet("Orders")
      .table("orders", {
        schema: orderSchema(),
        rows: orderRows.slice(0, 1),
        tables: ({ refs }) => ({ rates: refs.sheet("Rates").table("fx") }),
      })
      .toUint8Array();
    const formulas = formulasOf(bytes, 2);
    expect(formulas.get("D2")).toBe("(C2*#N/A)");
    expect(formulas.get("E2")).toBe("(C2*_xlfn.IFNA(#N/A,0))");
    expect(formulas.get("F2")).toBe("0");
    expect(formulas.get("G2")).toBe("#DIV/0!");
    expect(formulas.get("J2")).toBe("0");
    const stored = storedValues(bytes);
    expect(stored.get("Orders!E2")).toBe("0");
    expectLibreOfficeAgrees(bytes, 5);
  }, 60_000);

  it("reads an empty Excel table through its blank row", async () => {
    const reader = createExcelSchema<Order>()
      .uses({ rates: tableRates })
      .column("currency", { accessor: "currency" })
      .column("rate", {
        formula: ({ refs, tables }) =>
          tables.rates.lookup({
            where: "code",
            is: refs.column("currency"),
            take: "rate",
            fallback: -1,
          }),
      })
      .column("total", { formula: ({ tables }) => tables.rates.column("rate").sum() })
      .build();
    const bytes = await createWorkbook()
      .sheet("Rates")
      .table("fx", { schema: tableRates, rows: [] })
      .table("orders", {
        schema: reader,
        rows: orderRows.slice(0, 1),
        tables: ({ refs }) => ({ rates: refs.table("fx") }),
      })
      .toUint8Array();
    const stored = storedValues(bytes);
    expect(stored.get("Rates!B5")).toBe("-1");
    expect(stored.get("Rates!C5")).toBe("0");
    expectLibreOfficeAgrees(bytes, 2);
  }, 60_000);

  it("reads columns in groups, dynamic blocks and sub-rows, and hidden columns", async () => {
    type Product = { sku: string; sizes: string[]; prices: number[]; secret: number };
    const products = createExcelSchema<Product, { regions: string[] }>()
      .column("sku", { accessor: "sku" })
      .group("detail", (g) =>
        g
          .column("size", { accessor: (row) => row.sizes })
          .column("price", { accessor: (row) => row.prices }),
      )
      .dynamic("regions", (builder, { ctx }) => {
        for (const region of ctx.regions) {
          builder.column(`stock-${region}`, { accessor: () => 1 });
        }
      })
      .column("secret", { accessor: "secret", hidden: true })
      .build();
    type Line = { sku: string; size: string };
    const lines = createExcelSchema<Line>()
      .uses({ products })
      .column("sku", { accessor: "sku" })
      .column("size", { accessor: "size" })
      .group("found", (g) =>
        g
          .column("price", {
            formula: ({ refs, tables }) =>
              tables.products.lookup({ where: "size", is: refs.column("size"), take: "price" }),
          })
          .column("secret", {
            formula: ({ refs, tables }) =>
              tables.products.lookup({ where: "sku", is: refs.column("sku"), take: "secret" }),
          }),
      )
      .column("rows", { formula: ({ tables }) => tables.products.column("price").count() })
      .build();
    const bytes = await createWorkbook()
      .sheet("Products")
      .table("products", {
        schema: products,
        context: { regions: ["eu", "us"] },
        rows: [
          { sku: "A", sizes: ["S", "M"], prices: [10, 12], secret: 7 },
          { sku: "B", sizes: ["L"], prices: [20], secret: 8 },
        ],
      })
      .table("lines", {
        schema: lines,
        rows: [
          { sku: "B", size: "M" },
          { sku: "A", size: "L" },
        ],
        tables: ({ refs }) => ({ products: refs.table("products") }),
      })
      .toUint8Array();
    const stored = storedValues(bytes);
    // Products takes rows 1 (group band), 2 (headers) and 3-5 (A's two sizes, then B).
    const formulas = formulasOf(bytes);
    expect(formulas.get("C9")).toBe("INDEX('Products'!$C$3:$C$5,MATCH(B9,'Products'!$B$3:$B$5,0))");
    expect(formulas.get("D9")).toBe("INDEX('Products'!$F$3:$F$5,MATCH(A9,'Products'!$A$3:$A$5,0))");
    expect(stored.get("Products!C9")).toBe("12");
    expect(stored.get("Products!D9")).toBe("8");
    expect(stored.get("Products!E9")).toBe("3");
    expectLibreOfficeAgrees(bytes, 6);
  }, 60_000);

  it("takes tables from a column set, and expands lookups over the reader's own sub-rows", async () => {
    const convert = defineColumns<{ currencies: string[] }>()
      .uses({ rates: reportRates })
      .column("currency", { accessor: (row) => row.currencies })
      .column("rate", {
        formula: ({ refs, tables }) =>
          tables.rates.lookup({ where: "code", is: refs.column("currency"), take: "rate" }),
      });
    const schema = createExcelSchema<{ currencies: string[] }>().columns(convert).build();
    const bytes = await createWorkbook()
      .sheet("S")
      .table("fx", { schema: reportRates, rows: rateRows })
      .table("x", {
        schema,
        rows: [{ currencies: ["USD", "GBP"] }],
        tables: ({ refs }) => ({ rates: refs.table("fx") }),
      })
      .toUint8Array();
    const stored = storedValues(bytes);
    expect(stored.get("S!B9")).toBe("0.9");
    expect(stored.get("S!B10")).toBe("1.2");
    expectLibreOfficeAgrees(bytes, 2);
  }, 60_000);

  it("names the problem when a bound table lacks what the formula reads", async () => {
    const build = (select: { exclude: ["rate"] } | undefined, summary = false) => {
      const schema = createExcelSchema<Order>()
        .uses({ rates: reportRates })
        .column("currency", { accessor: "currency" })
        .column("x", {
          formula: ({ refs, tables }) =>
            summary
              ? tables.rates.summary("code")
              : tables.rates.lookup({ where: "code", is: refs.column("currency"), take: "rate" }),
        })
        .build();
      return createWorkbook()
        .sheet("R")
        .table("fx", { schema: reportRates, rows: rateRows, ...(select ? { select } : {}) })
        .table("o", {
          schema,
          rows: orderRows,
          tables: ({ refs }) => ({ rates: refs.table("fx") as never }),
        })
        .toUint8Array();
    };
    await expect(build({ exclude: ["rate"] })).rejects.toThrow(
      "Formula column 'x': it reads column 'rate' of tables.rates, but table 'fx' on sheet 'R' has no such column. Its columns: code.",
    );
    await expect(build(undefined, true)).rejects.toThrow(
      "Formula column 'x': it reads tables.rates.summary(\"code\", 0), but column 'code' of table 'fx' on sheet 'R' has no summary.",
    );
  });

  it("rejects bindings JavaScript callers get wrong", () => {
    const orders = orderSchema();
    const sheet = createWorkbook().sheet("A").table("fx", { schema: reportRates, rows: [] });
    expect(() => (sheet.table as any)("o", { schema: orders, rows: [] })).toThrow(
      "Table 'o': its schema reads 'rates' (.uses()). Bind each one with the tables option",
    );
    expect(() =>
      (sheet.table as any)("o", {
        schema: orders,
        rows: [],
        tables: ({ refs }: any) => ({ rates: refs.table("fx"), more: refs.table("fx") }),
      }),
    ).toThrow("Table 'o': tables binds 'more', which its schema does not read. It reads 'rates'.");
    // A table declared after the one that reads it.
    const later = createWorkbook()
      .sheet("A")
      .table("o", {
        schema: orders,
        rows: orderRows,
        tables: (args: any) => ({ rates: args.refs.table("fx") }),
      } as never)
      .table("fx", { schema: reportRates, rows: rateRows });
    expect(() => later.toUint8ArraySync()).toThrow(
      "Table 'o': tables.rates is table 'fx' on sheet 'A', which is not declared before it.",
    );
  });

  it("refs.summary reads another column's summary in the same summary row", async () => {
    type Line = { revenue: number; profit: number };
    const schema = createExcelSchema<Line>()
      .column("revenue", {
        accessor: "revenue",
        summary: (s) => [s.formula("sum"), s.formula("average")],
      })
      .column("profit", { accessor: "profit", summary: (s) => [s.formula("sum")] })
      .column("margin", {
        formula: ({ refs, fx }) => fx.safeDiv(refs.column("profit"), refs.column("revenue")),
        summary: (s) => [
          s.formula(({ refs, fx }) => fx.safeDiv(refs.summary("profit"), refs.summary("revenue"))),
        ],
      })
      .build();
    const rows = [
      { revenue: 100, profit: 10 },
      { revenue: 50, profit: 20 },
    ];
    const bytes = await createWorkbook().sheet("S").table("t", { schema, rows }).toUint8Array();
    expect(formulasOf(bytes).get("C4")).toBe("IF((A4<>0),(B4/A4),0)");
    expect(storedValues(bytes).get("S!C4")).toBe("0.2");
    expectLibreOfficeAgrees(bytes, 4);

    const missing = createExcelSchema<Line>()
      .column("revenue", { accessor: "revenue", summary: (s) => [s.formula("sum")] })
      .column("profit", {
        accessor: "profit",
        summary: (s) => [s.label("—"), s.formula(({ refs }) => refs.summary("revenue"))],
      })
      .build();
    expect(() =>
      createWorkbook().sheet("S").table("t", { schema: missing, rows }).toUint8ArraySync(),
    ).toThrow(
      "Summary 2 of column 'profit': it reads refs.summary(\"revenue\"), but column 'revenue' has no summary in this summary row.",
    );

    // Streamed too.
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook.sheet("S").table("t", { schema });
    await table.commit({ rows });
    const streamed = await readStream(workbook.toReadableStream());
    expect(formulasOf(streamed).get("C4")).toBe("IF((A4<>0),(B4/A4),0)");
    expect(storedValues(streamed).get("S!C4")).toBe("0.2");
  }, 60_000);

  it("refs.summary stores a value when the column it reads sits to its right", async () => {
    type Line = { region: string; revenue: number; profit: number };
    // margin is declared last but placed first, so its summary is written before the ones it reads.
    const schema = createExcelSchema<Line>()
      .column("region", { accessor: "region" })
      .column("revenue", { accessor: "revenue", summary: (s) => [s.formula("sum")] })
      .column("profit", { accessor: "profit", summary: (s) => [s.formula("sum")] })
      .column("margin", {
        place: { after: "region" },
        formula: ({ refs, fx }) => fx.safeDiv(refs.column("profit"), refs.column("revenue")),
        summary: (s) => [
          s.formula(({ refs, fx }) => fx.safeDiv(refs.summary("profit"), refs.summary("revenue"))),
        ],
      })
      .build();
    const rows = [
      { region: "N", revenue: 100, profit: 10 },
      { region: "N", revenue: 50, profit: 5 },
      { region: "S", revenue: 50, profit: 20 },
    ];
    const bytes = await createWorkbook().sheet("S").table("t", { schema, rows }).toUint8Array();
    expect(formulasOf(bytes).get("B5")).toBe("IF((C5<>0),(D5/C5),0)");
    expect(storedValues(bytes).get("S!B5")).toBe("0.175");
    expectLibreOfficeAgrees(bytes, 6);

    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook.sheet("S").table("t", { schema });
    await table.commit({ rows });
    expect(storedValues(await readStream(workbook.toReadableStream())).get("S!B5")).toBe("0.175");

    // Group subtotals too: header 1, N label 2, records 3-4, N subtotal 5, S label 6, record 7,
    // S subtotal 8, grand total 9.
    const groupBy = [{ column: "region", subtotals: true }] as const;
    const grouped = await createWorkbook()
      .sheet("S")
      .table("t", { schema, rows, groupBy: [...groupBy] })
      .toUint8Array();
    const groupedStream = createWorkbookStream({ tempStorage: "memory" });
    const groupedTable = await groupedStream
      .sheet("S")
      .table("t", { schema, groupBy: [...groupBy] });
    await groupedTable.commit({ rows });
    for (const file of [grouped, await readStream(groupedStream.toReadableStream())]) {
      const stored = storedValues(file);
      expect(["S!B5", "S!B8", "S!B9"].map((ref) => stored.get(ref))).toEqual([
        "0.1",
        "0.4",
        "0.175",
      ]);
    }
  }, 60_000);

  it("orders tabs with place, and keeps formulas pointing at the right sheet", async () => {
    const bytes = await createWorkbook()
      .sheet("Data")
      .table("fx", { schema: reportRates, rows: rateRows })
      .sheet("Other")
      .sheet("Summary", { place: { before: "Data" } })
      .table("o", {
        schema: orderSchema(),
        rows: orderRows,
        tables: ({ refs }) => ({ rates: refs.sheet("Data").table("fx") }),
      })
      .toUint8Array();
    const workbook = readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/workbook.xml");
    expect([...workbook.matchAll(/<sheet name="([^"]*)"/g)].map((match) => match[1])).toEqual([
      "Summary",
      "Data",
      "Other",
    ]);
    expect(formulasOf(bytes, 1).get("F2")).toBe("SUM('Data'!$B$2:$B$4)");
    expect(() =>
      createWorkbook()
        .sheet("A")
        .sheet("B", { place: { before: "Nope" as never } })
        .toUint8ArraySync(),
    ).toThrow(
      "Sheet 'B' has place: { before: 'Nope' }, but the workbook has no sheet named 'Nope'.",
    );
  });

  it("reads a sheet whose name was cut to 31 characters and de-duplicated", async () => {
    const long = "Exchange rates for every currency we invoice in";
    const bytes = await createWorkbook()
      .sheet(long)
      .table("fx", { schema: reportRates, rows: [] })
      .sheet(`${long}!`)
      .table("fx", { schema: reportRates, rows: rateRows })
      .sheet("Orders")
      .table("o", {
        schema: orderSchema(),
        rows: orderRows,
        tables: ({ refs }) => ({ rates: refs.sheet(`${long}!`).table("fx") }),
      })
      .toUint8Array();
    expect(formulasOf(bytes, 3).get("F2")).toBe("SUM('Exchange rates for every cu (2)'!$B$2:$B$4)");
    expectLibreOfficeAgrees(bytes, 40);
  }, 60_000);

  it("works on protected sheets and from typed-xlsx/core", async () => {
    const bytes = await createCoreWorkbook()
      .sheet("Rates", { protection: { password: "x" } })
      .table("fx", { schema: reportRates, rows: rateRows })
      .sheet("Orders", { protection: { password: "x" } })
      .table("o", {
        schema: orderSchema(),
        rows: orderRows,
        tables: ({ refs }) => ({ rates: refs.sheet("Rates").table("fx") }),
      })
      .toUint8Array();
    expect(storedValues(bytes).get("Orders!D2")).toBe("9");
    expectLibreOfficeAgrees(bytes, 40);
  }, 60_000);

  it("validates against another table's column, with a softer alert", async () => {
    type Pick = { category: string };
    const categories = createExcelSchema<{ name: string }>({ mode: "excel-table" })
      .column("name", { accessor: "name" })
      .build();
    const schema = createExcelSchema<Pick>()
      .uses({ categories, rates: reportRates })
      .column("category", {
        accessor: "category",
        validation: (v, { tables }) =>
          v
            .list(tables.categories.column("name"))
            .error({ style: "warning", title: "Unknown category" }),
      })
      .column("currency", {
        accessor: "category",
        validation: (v, { tables }) =>
          v
            .custom(({ refs }) =>
              tables.rates.column("code").countIf(refs.column("currency")).gt(0),
            )
            .error({ style: "information", message: "Not a known currency" }),
      })
      .build();
    const bytes = await createWorkbook()
      .sheet("Lists")
      .table("cats", { schema: categories, rows: [{ name: "Food" }, { name: "Rent" }] })
      .table("fx", { schema: reportRates, rows: [] })
      .sheet("Picks")
      .table("p", {
        schema,
        rows: [{ category: "Food" }],
        tables: ({ refs }) => ({
          categories: refs.sheet("Lists").table("cats"),
          rates: refs.sheet("Lists").table("fx"),
        }),
      })
      .toUint8Array();
    const sheet = readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/worksheets/sheet2.xml");
    expect(sheet).toContain(
      '<dataValidation sqref="A2:A2" type="list" showErrorMessage="1" errorTitle="Unknown category" errorStyle="warning"><formula1>&apos;Lists&apos;!$A$2:$A$3</formula1></dataValidation>',
    );
    // The rates table is empty: COUNTIF of nothing is 0.
    expect(sheet).toContain(
      'type="custom" showErrorMessage="1" error="Not a known currency" errorStyle="information"><formula1>(0&gt;0)</formula1>',
    );
  });
});

describe("cross-table formulas: lookup keys", () => {
  const keys = createExcelSchema<{ key: string | number; value: number }>()
    .column("key", { accessor: "key" })
    .column("value", { accessor: "value" })
    .build();
  const reader = createExcelSchema<{ key: string | number }>()
    .uses({ keys })
    .column("key", { accessor: "key" })
    .column("value", {
      formula: ({ refs, tables }) =>
        tables.keys.lookup({ where: "key", is: refs.column("key"), take: "value" }),
    })
    .column("count", {
      formula: ({ refs, tables }) => tables.keys.column("key").countIf(refs.column("key")),
    })
    .build();

  async function lookups(
    keyRows: Array<{ key: string | number; value: number }>,
    find: Array<string | number>,
  ) {
    const bytes = await createWorkbook()
      .sheet("K")
      .table("keys", { schema: keys, rows: keyRows })
      .sheet("L")
      .table("l", {
        schema: reader,
        rows: find.map((key) => ({ key })),
        tables: ({ refs }) => ({ keys: refs.sheet("K").table("keys") }),
      })
      .toUint8Array();
    const stored = storedValues(bytes);
    return {
      bytes,
      values: find.map((_, index) => stored.get(`L!B${index + 2}`)),
      counts: find.map((_, index) => stored.get(`L!C${index + 2}`)),
    };
  }

  it("stores accented keys that match exactly, and skips the ambiguous ones", async () => {
    const { bytes, values, counts } = await lookups(
      [
        { key: "Île-de-France", value: 1 },
        { key: "Été", value: 2 },
        { key: "ete", value: 3 },
        { key: "Bretagne", value: 4 },
        { key: "PARIS", value: 5 },
        { key: "Paris", value: 6 },
        { key: 75, value: 7 },
        { key: "75", value: 8 },
        { key: "Paris", value: 9 },
      ],
      ["Île-de-France", "Été", "été", "ete", "bretagne", "paris", 75, "75", "Lyon", "Br*", "Ÿ"],
    );
    expect(values).toEqual([
      "1", // the same text, alone in its group
      undefined, // "Été" and "ete" differ only by accents and case: not certain
      undefined,
      undefined,
      "4", // ASCII case is certain
      "5", // the first of "PARIS", "Paris", "Paris"
      "7", // the number, not the text "75"
      "8",
      "#N/A", // no key is anywhere near
      undefined, // wildcards
      "#N/A",
    ]);
    expect(counts.slice(0, 2)).toEqual(["1", undefined]);
    expect(counts[5]).toBe("3");
    expectLibreOfficeAgrees(bytes, 10);
  }, 60_000);

  it("keeps the first row of duplicate keys, like MATCH", async () => {
    const { bytes, values } = await lookups(
      [
        { key: "A", value: 1 },
        { key: "A", value: 2 },
      ],
      ["A"],
    );
    expect(values).toEqual(["1"]);
    expectLibreOfficeAgrees(bytes, 2);
  }, 60_000);
});

describe("cross-table criteria and lookup keys over 255 characters", () => {
  // Excel 16.115 computes #VALUE! for MATCH, COUNTIF, SUMIF and AVERAGEIF when the lookup value or
  // the criteria is text over 255 characters: no value may be stored for them.
  const ref = createExcelSchema<{ key: string; val: number }>()
    .column("key", { accessor: "key" })
    .column("val", { accessor: "val" })
    .build();
  const long = "x".repeat(300);
  const reader = createExcelSchema<{ k: string }>()
    .uses({ ref })
    .column("k", { accessor: "k" })
    .column("lookup", {
      formula: ({ refs, tables }) =>
        tables.ref.lookup({ where: "key", is: refs.column("k"), take: "val", fallback: 0 }),
    })
    .column("countIf", {
      formula: ({ refs, tables }) => tables.ref.column("key").countIf(refs.column("k")),
    })
    .column("sumIf", {
      formula: ({ refs, tables }) =>
        tables.ref.column("val").sumIf({ where: "key", is: refs.column("k") }),
    })
    .column("averageIf", {
      formula: ({ refs, tables }) =>
        tables.ref.column("val").averageIf({ where: "key", is: refs.column("k") }),
    })
    .column("literal", { formula: ({ tables }) => tables.ref.column("key").countIf(long) })
    .build();

  it("stores no value for a long key, read from a cell or written in the formula", async () => {
    const bytes = await createWorkbook()
      .sheet("Ref")
      .table("ref", {
        schema: ref,
        rows: [
          { key: long, val: 22 },
          { key: "short", val: 5 },
        ],
      })
      .sheet("Read")
      .table("read", {
        schema: reader,
        rows: [{ k: long }, { k: "short" }],
        tables: ({ refs }) => ({ ref: refs.sheet("Ref").table("ref") }),
      })
      .toUint8Array();
    const stored = storedValues(bytes);
    // Row 2 reads the 300-character key, row 3 a short one that still matches normally.
    expect(["B2", "C2", "D2", "E2", "F2"].map((cell) => stored.get(`Read!${cell}`))).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(["B3", "C3", "D3", "E3"].map((cell) => stored.get(`Read!${cell}`))).toEqual([
      "5",
      "1",
      "5",
      "5",
    ]);
  });

  it("stores no value for a same-table countIf with long criteria, as before", async () => {
    const schema = createExcelSchema<{ a: number }>()
      .column("a", { accessor: "a" })
      .column("n", { formula: ({ row }) => row.series("a").countIf(long) })
      .build();
    const bytes = await createWorkbook()
      .sheet("S")
      .table("t", { schema, rows: [{ a: 1 }] })
      .toUint8Array();
    expect(storedValues(bytes).get("S!B2")).toBeUndefined();
  });
});

describe("criteria text that Excel may read as a date", () => {
  it("treats codes with letters as plain text, and month names in 7 languages and am/pm as dates", () => {
    for (const plain of [
      "P-2611",
      "INV-2026-001",
      "Île-de-France",
      "v1.2",
      "Q1 2026",
      "PO-12:30",
      "SKU-12",
      "A-1",
      "Ma-12",
    ]) {
      expect(textMayReadAsDate(plain), plain).toBe(false);
    }
    for (const date of [
      "Jan-26",
      "5 Jan",
      "1-2",
      "12:30 pm",
      "12:30pm",
      "9 a",
      "2026-11-05",
      "5 SEPT 2026",
      "december 31",
      "3.14",
      // Other languages Excel reads dates in: French, German, Spanish, Italian, Portuguese, Dutch.
      "5-janv",
      "5 janv.",
      "12-mai",
      "3-févr",
      "1 août",
      "3-Dez",
      "14 Mär",
      "2-Jänner",
      "5-ene",
      "9 dic",
      "4-gen",
      "7 ott",
      "11-out",
      "8 okt",
      "6 mrt",
      "10-mei",
      "1-setembro",
      // Codes that read as a month stay possible dates: no value rather than a wrong one.
      "MAR-12",
      "DEC-5",
    ]) {
      expect(textMayReadAsDate(date), date).toBe(true);
    }
  });

  const ref = createExcelSchema<{ key: string; val: number }>()
    .column("key", { accessor: "key" })
    .column("val", { accessor: "val" })
    .build();
  const reader = createExcelSchema<{ k: string }>()
    .uses({ ref })
    .column("k", { accessor: "k" })
    .column("countIf", {
      formula: ({ refs, tables }) => tables.ref.column("key").countIf(refs.column("k")),
    })
    .column("sumIf", {
      formula: ({ refs, tables }) =>
        tables.ref.column("val").sumIf({ where: "key", is: refs.column("k") }),
    })
    .column("averageIf", {
      formula: ({ refs, tables }) =>
        tables.ref.column("val").averageIf({ where: "key", is: refs.column("k") }),
    })
    .build();

  it("stores COUNTIF, SUMIF and AVERAGEIF values for codes like P-2611, and none for Jan-26", async () => {
    const bytes = await createWorkbook()
      .sheet("Ref")
      .table("ref", {
        schema: ref,
        rows: [
          { key: "P-2611", val: 4 },
          { key: "P-2611", val: 6 },
          { key: "INV-2026-001", val: 7 },
          { key: "Jan-26", val: 1 },
        ],
      })
      .sheet("Read")
      .table("read", {
        schema: reader,
        rows: [{ k: "P-2611" }, { k: "INV-2026-001" }, { k: "Jan-26" }],
        tables: ({ refs }) => ({ ref: refs.sheet("Ref").table("ref") }),
      })
      .toUint8Array();
    const stored = storedValues(bytes);
    const row = (n: number) => ["B", "C", "D"].map((col) => stored.get(`Read!${col}${n}`));
    expect(row(2)).toEqual(["2", "10", "5"]);
    expect(row(3)).toEqual(["1", "7", "7"]);
    expect(row(4)).toEqual([undefined, undefined, undefined]);
    expectLibreOfficeAgrees(bytes, 6);
  }, 60_000);
});

describe("cross-table formulas: streaming", () => {
  it("reads a streamed table declared before its rows, and seals it on the first read", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const fx = await workbook.sheet("Rates").table("fx", { schema: reportRates });
    const orders = await workbook
      .sheet("Orders", { place: { before: "Rates" } })
      .table("orders", { schema: orderSchema(), tables: { rates: fx } });
    await fx.commit({ rows: rateRows.slice(0, 1) });
    await fx.commit({ rows: rateRows.slice(1) });
    await orders.commit({ rows: orderRows });
    await expect(fx.commit({ rows: rateRows })).rejects.toThrow(
      "Cannot commit rows to table 'fx': table 'orders' reads it and has started committing rows, so its formulas and stored values are already written. Commit every row of 'fx' before the first row of 'orders'.",
    );
    const bytes = await readStream(workbook.toReadableStream());
    expectWorkbookXmlToBeWellFormed(unzipWorkbookEntries(bytes));
    const buffered = await createWorkbook()
      .sheet("Rates")
      .table("fx", { schema: reportRates, rows: rateRows })
      .sheet("Orders", { place: { before: "Rates" } })
      .table("orders", {
        schema: orderSchema(),
        rows: orderRows,
        tables: ({ refs }) => ({ rates: refs.sheet("Rates").table("fx") }),
      })
      .toUint8Array();
    // Same formulas and stored values as the buffered workbook.
    expect(formulasOf(bytes, 1)).toEqual(formulasOf(buffered, 1));
    expect(storedValues(bytes)).toEqual(storedValues(buffered));
    expectLibreOfficeAgrees(bytes, 40);
  }, 60_000);

  it("rejects a reader declared after the table it looks up in has rows", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const fx = await workbook.sheet("Rates").table("fx", { schema: reportRates });
    await fx.commit({ rows: rateRows });
    await expect(
      workbook.sheet("Orders").table("orders", { schema: orderSchema(), tables: { rates: fx } }),
    ).rejects.toThrow(
      "Table 'orders' reads table 'fx', which already has rows. Streamed rows are not kept, so the values its formulas store would miss them: declare 'orders' before committing rows to 'fx'.",
    );
    await workbook.dispose();
  });

  it("reads Excel tables, and fills report ranges into an Excel table's calculated column", async () => {
    const reader = createExcelSchema<Order>({ mode: "excel-table" })
      .uses({ rates: reportRates, table: tableRates })
      .column("currency", { accessor: "currency" })
      .column("amount", { accessor: "amount" })
      .column("share", {
        formula: ({ refs, tables }) => refs.column("amount").div(tables.rates.column("rate").sum()),
      })
      .column("eur", {
        formula: ({ refs, tables }) =>
          refs.column("amount").mul(
            tables.table.lookup({
              where: "code",
              is: refs.column("currency"),
              take: "rate",
              fallback: 0,
            }),
          ),
      })
      .build();
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const fx = await workbook.sheet("Rates").table("fx", { schema: reportRates });
    const fx2 = await workbook.sheet("Rates").table("fxTable", { schema: tableRates });
    const orders = await workbook
      .sheet("Orders")
      .table("orders", { schema: reader, tables: { rates: fx, table: fx2 } });
    await fx.commit({ rows: rateRows });
    await fx2.commit({ rows: rateRows });
    await orders.commit({ rows: orderRows });
    const bytes = await readStream(workbook.toReadableStream());
    const entries = unzipWorkbookEntries(bytes);
    expect(readWorkbookEntry(entries, "xl/tables/table2.xml")).toContain(
      "<calculatedColumnFormula>(orders[[#This Row],[Amount]]/SUM(&apos;Rates&apos;!$B$2:$B$4))</calculatedColumnFormula>",
    );
    expect(storedValues(bytes).get("Orders!D2")).toBe("9");
    expectLibreOfficeAgrees(bytes, 8);
  }, 60_000);

  it("rejects a table of another workbook", async () => {
    const one = createWorkbookStream({ tempStorage: "memory" });
    const two = createWorkbookStream({ tempStorage: "memory" });
    const fx = await one.sheet("Rates").table("fx", { schema: reportRates });
    await expect(
      two.sheet("Orders").table("orders", { schema: orderSchema(), tables: { rates: fx } }),
    ).rejects.toThrow("Table 'orders': tables.rates is a table of another workbook.");
    await one.dispose();
    await two.dispose();
  });
});

describe("cross-table formulas: limits", () => {
  it("checks a formula's length once the other table's ranges are written", async () => {
    const schema = createExcelSchema<Order>()
      .uses({ rates: reportRates })
      .column("amount", { accessor: "amount" })
      .column("x", {
        formula: ({ tables, fx }) =>
          fx.sum(...Array.from({ length: 260 }, () => tables.rates.column("rate").sum())),
      })
      .build();
    const name = "A very long sheet name for rates";
    await expect(
      createWorkbook()
        .sheet(name)
        .table("fx", { schema: reportRates, rows: rateRows })
        .sheet("O")
        .table("o", {
          schema,
          rows: orderRows,
          tables: ({ refs }) => ({ rates: refs.sheet(name).table("fx") }),
        })
        .toUint8Array(),
    ).rejects.toThrow(
      "characters once its ranges are written; Excel allows 8,192. Shorten the sheet name of the table it reads, or the formula.",
    );
  });
});

describe("sheet place", () => {
  const tabs = (bytes: Uint8Array) =>
    [
      ...readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/workbook.xml").matchAll(
        /<sheet name="([^"]*)"/g,
      ),
    ].map((match) => match[1]);

  it("puts a sheet right before or right after an earlier one", () => {
    const bytes = createWorkbook()
      .sheet("Data")
      .sheet("Notes")
      .sheet("Summary", { place: { before: "Data" } })
      .sheet("Appendix", { place: { after: "Data" } })
      .toUint8ArraySync();
    expect(tabs(bytes)).toEqual(["Summary", "Data", "Appendix", "Notes"]);
  });

  it("takes a sheet handle or a name in a stream", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const data = workbook.sheet("Data");
    await data.table("fx", { schema: reportRates });
    workbook.sheet("Summary", { place: { before: data } });
    workbook.sheet("Appendix", { place: { after: "Data" } });
    expect(tabs(await readStream(workbook.toReadableStream()))).toEqual([
      "Summary",
      "Data",
      "Appendix",
    ]);
  });

  it("refuses the top-level before, a missing sheet and a loop", () => {
    expect(() =>
      createWorkbook()
        .sheet("A")
        .sheet("B", { before: "A" } as never),
    ).toThrow(`Sheet 'B' has before: "A". Write place: { before: "Name" } instead.`);
    expect(() =>
      createWorkbook()
        .sheet("A")
        .sheet("B", { place: { after: "Nope" as never } })
        .toUint8ArraySync(),
    ).toThrow(
      "Sheet 'B' has place: { after: 'Nope' }, but the workbook has no sheet named 'Nope'.",
    );
    expect(() =>
      createWorkbook()
        .sheet("A", { place: { before: "B" } } as never)
        .sheet("B", { place: { after: "A" } })
        .toUint8ArraySync(),
    ).toThrow("the places form a loop");
  });
});

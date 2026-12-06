import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { evaluateFormulaExpr } from "../src/formula/evaluate";
import type { FormulaEvaluationContext } from "../src/formula/evaluate";
import type { FormulaExpr } from "../src/formula/expr";
import { formulaCell, FormulaError, type CellData } from "../src/cell-data";
import type { PrimitiveCellValue } from "../src/schema/builder";
import { readWorkbookEntry, unzipWorkbookEntries } from "./support/xlsx";

const lit = (value: string | number | boolean): FormulaExpr => ({ kind: "literal", value });
const ref = (columnId: string): FormulaExpr => ({ kind: "ref", columnId });
const fn = (name: string, ...args: FormulaExpr[]): FormulaExpr => ({
  kind: "function",
  name: name as "SUM",
  args,
});
const bin = (op: string, left: FormulaExpr, right: FormulaExpr): FormulaExpr => ({
  kind: "binary",
  op: op as "+",
  left,
  right,
});
const range = (aggregate: "SUM" | "AVERAGE" | "COUNT" | "MIN" | "MAX"): FormulaExpr => ({
  kind: "collection-aggregate",
  aggregate,
  target: { kind: "series", columnId: "x" },
});

function context(
  series: CellData[] = [],
  values: Record<string, CellData> = {},
): FormulaEvaluationContext {
  return {
    getColumnValue: (columnId) => values[columnId],
    getColumnSeries: () => series,
    getScopeValues: () => series,
  };
}

const DIV_0 = new FormulaError("#DIV/0!");

describe("formula evaluator matches Excel", () => {
  const cases: Array<[string, FormulaExpr, CellData[], PrimitiveCellValue | FormulaError]> = [
    ["ROUND(-2.5, 0)", fn("ROUND", lit(-2.5), lit(0)), [], -3],
    ["ROUND(2.5, 0)", fn("ROUND", lit(2.5), lit(0)), [], 3],
    ["ROUND(1.005, 2)", fn("ROUND", lit(1.005), lit(2)), [], 1.01],
    ["ROUND(2.675, 2)", fn("ROUND", lit(2.675), lit(2)), [], 2.68],
    ["ROUND(-1.005, 2)", fn("ROUND", lit(-1.005), lit(2)), [], -1.01],
    ["ROUND(1234.5678, -2)", fn("ROUND", lit(1234.5678), lit(-2)), [], 1200],
    ["ROUND(-0.4, 0)", fn("ROUND", lit(-0.4), lit(0)), [], 0],
    ['"12" = 12', bin("=", lit("12"), lit(12)), [], false],
    ['TRUE > "z"', bin(">", lit(true), lit("z")), [], true],
    ['"abc" = "ABC"', bin("=", lit("abc"), lit("ABC")), [], true],
    ['"a" < "B"', bin("<", lit("a"), lit("B")), [], true],
    ['"a" > 5', bin(">", lit("a"), lit(5)), [], true],
    ["FALSE < TRUE", bin("<", lit(false), lit(true)), [], true],
    ["blank = 0", bin("=", ref("blank"), lit(0)), [], true],
    ['blank = ""', bin("=", ref("blank"), lit("")), [], true],
    ['"12" * 2', bin("*", lit("12"), lit(2)), [], 24],
    ["TRUE + 1", bin("+", lit(true), lit(1)), [], 2],
    ["COUNT over [1, blank, 3]", range("COUNT"), [1, null, 3], 2],
    ["AVERAGE over [1, blank, 3]", range("AVERAGE"), [1, null, 3], 2],
    ['SUM over [1, "12", TRUE]', range("SUM"), [1, "12", true], 1],
    ["MIN over [blank, blank]", range("MIN"), [null, null], 0],
    ["SUM(1, 12, TRUE) direct args", fn("SUM", lit(1), lit("12"), lit(true)), [], 14],
    [
      'COUNT(1, "12", TRUE, "abc") direct args',
      fn("COUNT", lit(1), lit("12"), lit(true), lit("abc")),
      [],
      3,
    ],
    ["SUM(text cell ref) ignores text", fn("SUM", ref("text"), lit(1)), [], 1],
    ["IF(TRUE, 1, 2)", fn("IF", lit(true), lit(1), lit(2)), [], 1],
    ["IF(0, 1, 2)", fn("IF", lit(0), lit(1), lit(2)), [], 2],
    ["AVERAGE over []", range("AVERAGE"), [], DIV_0],
    ["AVERAGE over [text]", range("AVERAGE"), ["a", true], DIV_0],
    ['"abc" * 2', bin("*", lit("abc"), lit(2)), [], undefined],
    ['"" * 2', bin("*", lit(""), lit(2)), [], undefined],
    ["10 / 0", bin("/", lit(10), lit(0)), [], DIV_0],
    ["10 / blank", bin("/", lit(10), ref("blank")), [], DIV_0],
    ['"abc" / 0 is #VALUE! first: left to Excel', bin("/", lit("abc"), lit(0)), [], undefined],
    ["errors propagate: (10 / 0) + 1", bin("+", bin("/", lit(10), lit(0)), lit(1)), [], DIV_0],
    ["errors propagate through comparisons", bin("=", bin("/", lit(1), lit(0)), lit(1)), [], DIV_0],
    ["IF(1/0, 1, 2)", fn("IF", bin("/", lit(1), lit(0)), lit(1), lit(2)), [], DIV_0],
    [
      "IF(TRUE, 1, 1/0) only reads its branch",
      fn("IF", lit(true), lit(1), bin("/", lit(1), lit(0))),
      [],
      1,
    ],
    ["ROUND(1/0, 2)", fn("ROUND", bin("/", lit(1), lit(0)), lit(2)), [], DIV_0],
    [
      'an unknown before an error stays unknown: "a" * 1/0',
      bin("*", lit("a"), bin("/", lit(1), lit(0))),
      [],
      undefined,
    ],
    ["AND(FALSE, 1/0)", fn("AND", lit(false), bin("/", lit(1), lit(0))), [], DIV_0],
    ["SUM(1, 1/0)", fn("SUM", lit(1), bin("/", lit(1), lit(0))), [], DIV_0],
    ["COUNT(1, 1/0) skips the error", fn("COUNT", lit(1), bin("/", lit(1), lit(0))), [], 1],
    ["COUNTA(1, 1/0) counts the error", fn("COUNTA", lit(1), bin("/", lit(1), lit(0))), [], 2],
    ["AVERAGE(blank ref)", fn("AVERAGE", ref("blank")), [], DIV_0],
    ["SUM over a range with an error", range("SUM"), [1, formulaCell("1/0", DIV_0)], DIV_0],
    ["COUNT over a range with an error", range("COUNT"), [1, formulaCell("1/0", DIV_0), 2], 2],
    ['SUM(1, "abc") direct args', fn("SUM", lit(1), lit("abc")), [], undefined],
    ['IF("false", 1, 2)', fn("IF", lit("false"), lit(1), lit(2)), [], undefined],
    [
      "0.1 + 0.2 = 0.3 (15-digit tie)",
      bin("=", bin("+", lit(0.1), lit(0.2)), lit(0.3)),
      [],
      undefined,
    ],
  ];

  it.each(cases)("%s", (_label, expr, series, expected) => {
    const values = { text: "12" };
    expect(evaluateFormulaExpr(expr, context(series, values))).toEqual(expected);
  });
});

describe("formula evaluator: functions beyond the basics", () => {
  const cases: Array<[string, FormulaExpr, PrimitiveCellValue | FormulaError]> = [
    ["IFERROR(4, 0)", fn("IFERROR", lit(4), lit(0)), 4],
    ["IFERROR(1/0, 0)", fn("IFERROR", bin("/", lit(1), lit(0)), lit(0)), 0],
    [
      'IFERROR("a" * 2, 0) is left to Excel',
      fn("IFERROR", bin("*", lit("a"), lit(2)), lit(0)),
      undefined,
    ],
    ["IFERROR(ref to #DIV/0!, 0)", fn("IFERROR", ref("divided"), lit(0)), 0],
    ["IFNA(4, 0)", fn("_xlfn.IFNA", lit(4), lit(0)), 4],
    ["IFNA(1/0, 0) keeps #DIV/0!", fn("_xlfn.IFNA", bin("/", lit(1), lit(0)), lit(0)), DIV_0],
    ["ISBLANK(1/0)", fn("ISBLANK", bin("/", lit(1), lit(0))), false],
    ["ISBLANK(blank ref)", fn("ISBLANK", ref("blank")), true],
    ["ISBLANK(text ref)", fn("ISBLANK", ref("text")), false],
    ['ISBLANK("") literal', fn("ISBLANK", lit("")), false],
    ['ISBLANK(ref to "") is uncertain', fn("ISBLANK", ref("empty")), undefined],
    ["ROUNDUP(2.1, 0)", fn("ROUNDUP", lit(2.1), lit(0)), 3],
    ["ROUNDUP(-2.1, 0)", fn("ROUNDUP", lit(-2.1), lit(0)), -3],
    ["ROUNDUP(1.231, 2)", fn("ROUNDUP", lit(1.231), lit(2)), 1.24],
    ["ROUNDDOWN(-2.9, 0)", fn("ROUNDDOWN", lit(-2.9), lit(0)), -2],
    ["ROUNDDOWN(1234.5, -2)", fn("ROUNDDOWN", lit(1234.5), lit(-2)), 1200],
    [
      "ROUNDUP(0.1+0.2, 1) is uncertain",
      fn("ROUNDUP", bin("+", lit(0.1), lit(0.2)), lit(1)),
      undefined,
    ],
    ["INT(-1.5)", fn("INT", lit(-1.5)), -2],
    ["MOD(-3, 2)", fn("MOD", lit(-3), lit(2)), 1],
    ["MOD(3, -2)", fn("MOD", lit(3), lit(-2)), -1],
    ["MOD(5, 0)", fn("MOD", lit(5), lit(0)), DIV_0],
    [
      'LEFT("abc", 1/0) after text is left to Excel',
      fn("LEFT", lit("abc"), bin("/", lit(1), lit(0))),
      undefined,
    ],
    ["POWER(1/0, 2)", fn("POWER", bin("/", lit(1), lit(0)), lit(2)), DIV_0],
    ["MOD(5.5, 2) is left to Excel", fn("MOD", lit(5.5), lit(2)), undefined],
    ["POWER(2, 10)", fn("POWER", lit(2), lit(10)), 1024],
    ["POWER(0, 0)", fn("POWER", lit(0), lit(0)), undefined],
    ["POWER(-8, 1/3)", fn("POWER", lit(-8), bin("/", lit(1), lit(3))), undefined],
    ["SQRT(16)", fn("SQRT", lit(16)), 4],
    ["SQRT(-1)", fn("SQRT", lit(-1)), undefined],
    [
      'CONCATENATE("a", 1, TRUE, blank)',
      fn("CONCATENATE", lit("a"), lit(1), lit(true), ref("blank")),
      "a1TRUE",
    ],
    ["CONCATENATE(1.5) is left to Excel", fn("CONCATENATE", lit(1.5)), undefined],
    ["CONCATENATE(999999999999999)", fn("CONCATENATE", lit(999999999999999)), "999999999999999"],
    ["CONCATENATE(1E+15) is left to Excel", fn("CONCATENATE", lit(1e15)), undefined],
    ["LEN(-1E+15) is left to Excel", fn("LEN", lit(-1e15)), undefined],
    ['LEN("héllo")', fn("LEN", lit("héllo")), 5],
    ["LEN(emoji) is uncertain", fn("LEN", lit("a😀")), undefined],
    ['LEFT("abc", 2)', fn("LEFT", lit("abc"), lit(2)), "ab"],
    ['RIGHT("abc", 0)', fn("RIGHT", lit("abc"), lit(0)), ""],
    ['RIGHT("abc", 5)', fn("RIGHT", lit("abc"), lit(5)), "abc"],
    ['LEFT("abc", -1)', fn("LEFT", lit("abc"), lit(-1)), undefined],
    ['UPPER("abc")', fn("UPPER", lit("abc")), "ABC"],
    ['UPPER("straße") is uncertain', fn("UPPER", lit("straße")), undefined],
    ['TRIM("  a   b ")', fn("TRIM", lit("  a   b ")), "a b"],
    ['TEXT(1, "0.00") is left to Excel', fn("TEXT", lit(1), lit("0.00")), undefined],
    ["DATE(2024, 2, 29)", fn("DATE", lit(2024), lit(2), lit(29)), 45351],
    ["DATE(2024, 14, 1) rolls into 2025", fn("DATE", lit(2024), lit(14), lit(1)), 45689],
    ["DATE(124, 1, 1) adds 1900", fn("DATE", lit(124), lit(1), lit(1)), 45292],
    [
      "DATE(1900, 1, 1) is before the fake leap day",
      fn("DATE", lit(1900), lit(1), lit(1)),
      undefined,
    ],
    ["YEAR(45351)", fn("YEAR", lit(45351)), 2024],
    ["MONTH(45351.75)", fn("MONTH", lit(45351.75)), 2],
    ["DAY(45351)", fn("DAY", lit(45351)), 29],
    ["EOMONTH(45322, 1)", fn("EOMONTH", lit(45322), lit(1)), 45351],
    ["EOMONTH(45322, -1)", fn("EOMONTH", lit(45322), lit(-1)), 45291],
    ["TODAY() is volatile", fn("TODAY"), undefined],
    ["NOW() is volatile", fn("NOW"), undefined],
    ['COUNTA(1, "", blank ref)', fn("COUNTA", lit(1), lit(""), ref("blank")), 2],
    ["an unknown function is left to Excel", fn("SOMEFN", lit(3), lit(5)), undefined],
    [
      "a known function with the wrong arity is left to Excel",
      fn("SQRT", lit(4), lit(1)),
      undefined,
    ],
    ["a formula cell with no cached value is unknown", bin("+", ref("pending"), lit(1)), undefined],
    ["a formula cell's cached value is used", bin("+", ref("cached"), lit(1)), 3],
    [
      "a formula cell with an empty result is not an empty cell",
      fn("ISBLANK", ref("emptyResult")),
      undefined,
    ],
    ["COUNTA of a formula cell with an empty result", fn("COUNTA", ref("emptyResult")), undefined],
  ];

  it.each(cases)("%s", (_label, expr, expected) => {
    const values: Record<string, CellData> = {
      text: "12",
      empty: "",
      pending: formulaCell("1/0"),
      cached: formulaCell("1+1", 2),
      emptyResult: formulaCell("A2", null),
      divided: formulaCell("1/0", DIV_0),
    };
    expect(evaluateFormulaExpr(expr, context([], values))).toEqual(expected);
  });

  it("counts non-empty cells for a COUNTA scope and leaves pending formula cells to Excel", () => {
    const scope = (series: CellData[]) =>
      evaluateFormulaExpr(
        { kind: "scope-aggregate", aggregate: "COUNTA", scopeId: "g" },
        context(series),
      );
    expect(scope([1, null, "x", false])).toBe(3);
    expect(scope([1, formulaCell("1/0")])).toBeUndefined();
  });
});

type Row = { a: number | null; b: string; c: number | null };

describe("formula evaluator in excel-table output", () => {
  it("stores Excel-compatible values next to formulas and omits uncertain ones", () => {
    const schema = createExcelSchema<Row>({ mode: "excel-table" })
      .group("figures", (group) =>
        group
          .column("a", { header: "A", accessor: "a" })
          .column("b", { header: "B", accessor: "b" })
          .column("c", { header: "C", accessor: "c" }),
      )
      .column("rounded", {
        header: "Rounded",
        formula: ({ fx }) => fx.round(fx.literal(-2.5), 0),
      })
      .column("same", {
        header: "Same",
        formula: ({ fx }) => fx.if(fx.literal("12").eq(12), 1, 0),
      })
      .column("average", {
        header: "Average",
        formula: ({ fx, refs }) => fx.average(refs.group("figures")),
      })
      .column("count", {
        header: "Count",
        formula: ({ fx, refs }) => fx.count(refs.group("figures")),
      })
      .column("sum", {
        header: "Sum",
        formula: ({ fx, refs }) => fx.sum(refs.group("figures")),
      })
      .column("direct", {
        header: "Direct",
        formula: ({ fx }) => fx.sum(fx.literal(1), fx.literal("12"), fx.literal(true)),
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("S").table("t", {
      schema,
      rows: [
        { a: 1, b: "12", c: 3 },
        { a: null, b: "x", c: null },
      ],
    });
    const xml = readWorkbookEntry(
      unzipWorkbookEntries(workbook.toUint8ArraySync()),
      "xl/worksheets/sheet1.xml",
    );

    const cached = (cellRef: string) => {
      const cell = xml.match(
        new RegExp(`<c r="${cellRef}"[^>]*>(?:<f>[^<]*</f>)(?:<v>([^<]*)</v>)?</c>`),
      );
      expect(cell, `formula cell ${cellRef}`).not.toBeNull();
      return cell?.[1];
    };

    // columns: D rounded, E same, F average, G count, H sum, I direct; row 2 is the first data row
    expect([
      cached("D2"),
      cached("E2"),
      cached("F2"),
      cached("G2"),
      cached("H2"),
      cached("I2"),
    ]).toEqual(["-3", "0", "2", "2", "4", "14"]);
    // second row has no numbers: AVERAGE is #DIV/0! in Excel, stored as an error cell
    expect([cached("F3"), cached("G3"), cached("H3")]).toEqual(["#DIV/0!", "0", "0"]);
    expect(xml).toContain('<c r="F3" s="2" t="e"><f>');
  });
});

describe("excel-table totals row over formula cells", () => {
  type Line = { qty: number; divisor: number };
  const schema = createExcelSchema<Line>({ mode: "excel-table" })
    .column("qty", { header: "Qty", accessor: "qty", totalsRow: { function: "sum" } })
    .column("divisor", { header: "Divisor", accessor: "divisor" })
    .column("ratio", {
      header: "Ratio",
      formula: ({ refs }) => refs.column("qty").div(refs.column("divisor")),
      totalsRow: { function: "sum" },
    })
    .column("double", {
      header: "Double",
      formula: ({ refs }) => refs.column("qty").mul(2),
      totalsRow: { function: "sum" },
    })
    .build();
  const rows = [
    { qty: 4, divisor: 2 },
    { qty: 3, divisor: 0 },
  ];

  const totals = (xml: string) =>
    [...xml.matchAll(/<c r="([A-Z]+)4"[^>]*><f>[^<]*<\/f>(?:<v>([^<]*)<\/v>)?<\/c>/g)].map(
      ([, column, value]) => [column, value],
    );

  it("stores no total when a body cell is an error, in both builders", async () => {
    const buffered = createWorkbook();
    buffered.sheet("S").table("t", { schema, rows, totalsRow: true });
    const bufferedXml = readWorkbookEntry(
      unzipWorkbookEntries(buffered.toUint8ArraySync()),
      "xl/worksheets/sheet1.xml",
    );

    const stream = createWorkbookStream({ tempStorage: "memory" });
    const table = await stream.sheet("S").table("t", { schema, totalsRow: true });
    await table.commit({ rows });
    const streamXml = readWorkbookEntry(
      unzipWorkbookEntries(
        new Uint8Array(await new Response(stream.toReadableStream()).arrayBuffer()),
      ),
      "xl/worksheets/sheet1.xml",
    );

    // Ratio's second row is #DIV/0!, so Excel's SUBTOTAL is #DIV/0! too: no value is stored.
    expect(totals(bufferedXml)).toEqual([
      ["A", "7"],
      ["C", undefined],
      ["D", "14"],
    ]);
    expect(totals(streamXml)).toEqual(totals(bufferedXml));
  });
});

import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook } from "../src";
import * as Internal from "../src/index-internal";
import { MemorySpoolFactory, MemoryWorkbookSink } from "./helpers";
import { readWorkbookEntry, unzipWorkbookEntries } from "./support/xlsx";

type Row = {
  qty: number;
  price: number;
  name: string;
  due: Date;
  lines: number[];
};

const rows: Row[] = [
  {
    qty: 3,
    price: 2.5,
    name: "  Ada  Lovelace ",
    due: new Date(Date.UTC(2026, 0, 15)),
    lines: [1, -2, 3],
  },
];

/** One formula column per scalar helper, in report mode: A=qty B=price C=name D=due E=lines. */
const reportSchema = createExcelSchema<Row>()
  .column("qty", { accessor: "qty" })
  .column("price", { accessor: "price" })
  .column("name", { accessor: "name" })
  .column("due", { accessor: "due" })
  .column("line", { accessor: (row) => row.lines })
  .column("ifError", { formula: ({ refs, fx }) => fx.ifError(refs.column("qty").div(0), 0) })
  .column("ifNa", { formula: ({ refs, fx }) => fx.ifNa(refs.column("qty"), "n/a") })
  .column("isBlank", { formula: ({ refs, fx }) => fx.if(fx.isBlank(refs.column("name")), 1, 0) })
  .column("roundUp", { formula: ({ refs, fx }) => fx.roundUp(refs.column("price"), 0) })
  .column("roundDown", { formula: ({ refs, fx }) => fx.roundDown(refs.column("price")) })
  .column("int", { formula: ({ refs, fx }) => fx.int(refs.column("price")) })
  .column("mod", { formula: ({ refs, fx }) => fx.mod(refs.column("qty"), 2) })
  .column("power", { formula: ({ refs, fx }) => fx.power(refs.column("qty"), 2) })
  .column("sqrt", { formula: ({ refs, fx }) => fx.sqrt(refs.column("qty")) })
  .column("concat", {
    formula: ({ refs, fx }) => fx.concat(refs.column("name"), " x", refs.column("qty")),
  })
  .column("text", { formula: ({ refs, fx }) => fx.text(refs.column("price"), "0.00") })
  .column("left", { formula: ({ refs, fx }) => fx.left(fx.trim(refs.column("name")), 3) })
  .column("right", { formula: ({ refs, fx }) => fx.right(refs.column("name")) })
  .column("len", { formula: ({ refs, fx }) => fx.len(refs.column("name")) })
  .column("upper", { formula: ({ refs, fx }) => fx.upper(refs.column("name")) })
  .column("lower", { formula: ({ refs, fx }) => fx.lower(refs.column("name")) })
  .column("date", { formula: ({ fx }) => fx.date(2026, 2, 1) })
  .column("year", { formula: ({ refs, fx }) => fx.year(refs.column("due")) })
  .column("month", { formula: ({ refs, fx }) => fx.month(refs.column("due")) })
  .column("day", { formula: ({ refs, fx }) => fx.day(refs.column("due")) })
  .column("eomonth", { formula: ({ refs, fx }) => fx.eoMonth(refs.column("due"), 1) })
  .column("today", { formula: ({ fx }) => fx.today() })
  .column("now", { formula: ({ fx }) => fx.now() })
  .column("countA", { formula: ({ row }) => row.series("line").countA(), expansion: "single" })
  .column("countBlank", {
    formula: ({ row }) => row.series("line").countBlank(),
    expansion: "single",
  })
  .column("countIf", {
    formula: ({ row }) => row.series("line").countIf(">0"),
    expansion: "single",
  })
  .column("sumIf", {
    formula: ({ row, refs, fx }) => row.series("line").sumIf(fx.concat(">", refs.column("qty"))),
    expansion: "single",
  })
  .column("averageIf", {
    formula: ({ row }) => row.series("line").averageIf("<>0"),
    expansion: "single",
  })
  .column("stdev", {
    formula: ({ row, fx }) => fx.call("STDEV.S", row.series("line")),
    expansion: "single",
  })
  .column("callCondition", {
    formula: ({ refs, fx }) => fx.if(fx.call("ISNUMBER", refs.column("qty")), "num", "other"),
  })
  .column("callChain", { formula: ({ refs, fx }) => fx.call("SIGN", refs.column("qty")).mul(10) })
  .build();

const expectedReportFormulas = [
  "IFERROR((A2/0),0)",
  '_xlfn.IFNA(A2,"n/a")',
  "IF(ISBLANK(C2),1,0)",
  "ROUNDUP(B2,0)",
  "ROUNDDOWN(B2,0)",
  "INT(B2)",
  "MOD(A2,2)",
  "POWER(A2,2)",
  "SQRT(A2)",
  'CONCATENATE(C2," x",A2)',
  'TEXT(B2,"0.00")',
  "LEFT(TRIM(C2),3)",
  "RIGHT(C2,1)",
  "LEN(C2)",
  "UPPER(C2)",
  "LOWER(C2)",
  "DATE(2026,2,1)",
  "YEAR(D2)",
  "MONTH(D2)",
  "DAY(D2)",
  "EOMONTH(D2,1)",
  "TODAY()",
  "NOW()",
  "COUNTA(E2:E4)",
  "COUNTBLANK(E2:E4)",
  'COUNTIF(E2:E4,">0")',
  'SUMIF(E2:E4,CONCATENATE(">",A2))',
  'AVERAGEIF(E2:E4,"<>0")',
  "_xlfn.STDEV.S(E2:E4)",
  'IF(ISNUMBER(A2),"num","other")',
  "(SIGN(A2)*10)",
];

function decode(text: string | undefined) {
  return text
    ?.replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

function formulas(xml: string) {
  return [...xml.matchAll(/<f>([^<]*)<\/f>/g)].map((match) => decode(match[1]));
}

function sheetXml(bytes: Uint8Array) {
  return readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/worksheets/sheet1.xml");
}

describe("formula functions", () => {
  it("writes every helper in a buffered report", () => {
    const workbook = createWorkbook();
    workbook.sheet("S").table("t", { schema: reportSchema, rows });
    expect(formulas(sheetXml(workbook.toUint8ArraySync()))).toEqual(expectedReportFormulas);
  });

  it("writes the same formulas when streamed", async () => {
    const sink = new MemoryWorkbookSink();
    const workbook = Internal.StreamWorkbookBuilder.create({
      sink,
      spoolFactory: new MemorySpoolFactory(),
    });
    const table = await workbook.sheet("S").table("t", { schema: reportSchema });
    await table.commit({ rows });
    await workbook.finish();
    expect(formulas(sheetXml(sink.toUint8Array()))).toEqual(expectedReportFormulas);
  });

  it("writes structured references and only caches values it is sure of in excel tables", async () => {
    const schema = createExcelSchema<Row>({ mode: "excel-table" })
      .column("qty", { header: "Qty", accessor: "qty" })
      .column("name", { header: "Name", accessor: "name" })
      .column("trimmed", {
        header: "Trimmed",
        formula: ({ refs, fx }) => fx.trim(refs.column("name")),
      })
      .column("upper", {
        header: "Upper",
        formula: ({ refs, fx }) => fx.upper(refs.column("name")),
      })
      .column("safe", {
        header: "Safe",
        formula: ({ refs, fx }) => fx.ifError(refs.column("qty").div(2), 0),
      })
      .column("divided", { header: "Divided", formula: ({ refs }) => refs.column("qty").div(0) })
      .column("guarded", {
        header: "Guarded",
        formula: ({ refs, fx }) => fx.ifError(refs.column("divided"), 0),
      })
      .column("eom", { header: "Eom", formula: ({ fx }) => fx.eoMonth(fx.date(2024, 1, 31), 1) })
      .column("today", { header: "Today", formula: ({ fx }) => fx.today() })
      .column("called", {
        header: "Called",
        formula: ({ refs, fx }) => fx.call("ABS", refs.column("qty")),
      })
      .build();

    const buffered = createWorkbook();
    buffered.sheet("S").table("t", { schema, rows });
    const sink = new MemoryWorkbookSink();
    const streamed = Internal.StreamWorkbookBuilder.create({
      sink,
      spoolFactory: new MemorySpoolFactory(),
    });
    await (await streamed.sheet("S").table("t", { schema })).commit({ rows });
    await streamed.finish();

    for (const xml of [sheetXml(buffered.toUint8ArraySync()), sheetXml(sink.toUint8Array())]) {
      const cells = [
        ...xml.matchAll(/<c r="([A-Z]+2)"[^>]*><f>([^<]*)<\/f>(?:<v>([^<]*)<\/v>)?/g),
      ].map(([, ref, formula, value]) => [ref, decode(formula), decode(value)]);
      expect(cells).toEqual([
        ["C2", "TRIM(t[[#This Row],[Name]])", "Ada Lovelace"],
        ["D2", "UPPER(t[[#This Row],[Name]])", "  ADA  LOVELACE "],
        ["E2", "IFERROR((t[[#This Row],[Qty]]/2),0)", "1.5"],
        // stored as an error cell (t="e"), like Excel saves it
        ["F2", "(t[[#This Row],[Qty]]/0)", "#DIV/0!"],
        // reads that error and falls back
        ["G2", "IFERROR(t[[#This Row],[Divided]],0)", "0"],
        ["H2", "EOMONTH(DATE(2024,1,31),1)", "45351"],
        ["I2", "TODAY()", undefined],
        ["J2", "ABS(t[[#This Row],[Qty]])", "3"],
      ]);
    }
  });

  it("adds range helpers to summary cells and rows", () => {
    const schema = createExcelSchema<{ amounts: number[] }>()
      .column("amount", {
        accessor: (row) => row.amounts,
        summary: (summary) => [
          summary.formula(({ column }) => column.cells().countIf(">0")),
          summary.formula(({ column }) => column.cells().sumIf("<0")),
          summary.formula(({ column }) => column.cells().averageIf(">0")),
          summary.formula(({ column }) => column.cells().countA()),
          summary.formula(({ column }) => column.cells().countBlank()),
          summary.formula(({ column, fx }) => fx.call("MEDIAN", column.cells())),
          summary.formula(({ column }) => column.rows().sum((row) => row.cells().countIf(">0"))),
          summary.formula(({ column, fx }) => fx.ifError(fx.call("STDEV.S", column.cells()), 0)),
        ],
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("S").table("t", { schema, rows: [{ amounts: [1, -2] }, { amounts: [3] }] });
    expect(formulas(sheetXml(workbook.toUint8ArraySync()))).toEqual([
      'COUNTIF(A2:A4,">0")',
      'SUMIF(A2:A4,"<0")',
      'AVERAGEIF(A2:A4,">0")',
      "COUNTA(A2:A4)",
      "COUNTBLANK(A2:A4)",
      "MEDIAN(A2:A4)",
      'SUM(COUNTIF(A2:A3,">0"),COUNTIF(A4:A4,">0"))',
      "IFERROR(_xlfn.STDEV.S(A2:A4),0)",
    ]);

    const empty = createWorkbook();
    empty.sheet("S").table("t", { schema, rows: [] });
    // No data rows: there is no range to point at, so constants are written.
    expect(formulas(sheetXml(empty.toUint8ArraySync()))).toEqual([
      "0",
      "0",
      '""',
      "0",
      "0",
      '""',
      "0",
      'IFERROR("",0)',
    ]);
  });

  it("counts non-empty scope cells with fx.countA", async () => {
    const schema = createExcelSchema<{ a: number | null; b: string | null }>({
      mode: "excel-table",
    })
      .group("g", (group) =>
        group
          .column("a", { header: "A", accessor: "a" })
          .column("b", { header: "B", accessor: "b" }),
      )
      .column("filled", { header: "Filled", formula: ({ refs, fx }) => fx.countA(refs.group("g")) })
      .build();

    const sink = new MemoryWorkbookSink();
    const workbook = Internal.StreamWorkbookBuilder.create({
      sink,
      spoolFactory: new MemorySpoolFactory(),
    });
    const table = await workbook.sheet("S").table("t", { schema });
    await table.commit({
      rows: [
        { a: 1, b: null },
        { a: null, b: "x" },
        { a: 2, b: "y" },
      ],
    });
    await workbook.finish();
    const xml = sheetXml(sink.toUint8Array());
    expect(
      [...xml.matchAll(/<f>([^<]*)<\/f><v>([^<]*)<\/v>/g)].map(([, formula, value]) => [
        formula,
        value,
      ]),
    ).toEqual([
      ["COUNTA(t[[#This Row],[A]],t[[#This Row],[B]])", "1"],
      ["COUNTA(t[[#This Row],[A]],t[[#This Row],[B]])", "1"],
      ["COUNTA(t[[#This Row],[A]],t[[#This Row],[B]])", "2"],
    ]);
  });

  it("checks fx.call names at runtime too", () => {
    const build = (name: string) =>
      createExcelSchema<{ a: number }>()
        .column("a", { accessor: "a" })
        .column("f", { formula: ({ refs, fx }) => fx.call(name, refs.column("a")) })
        .build();

    const write = (name: string) => {
      const workbook = createWorkbook();
      workbook.sheet("S").table("t", { schema: build(name), rows: [{ a: 1 }] });
      return formulas(sheetXml(workbook.toUint8ArraySync()));
    };

    expect(write("XLOOKUP")).toEqual(["_xlfn.XLOOKUP(A2)"]);
    expect(write("_xlfn.XLOOKUP")).toEqual(["_xlfn.XLOOKUP(A2)"]);
    expect(write("_xlfn.SOMEDAY")).toEqual(["_xlfn.SOMEDAY(A2)"]);
    expect(() => write("sum")).toThrow(/'sum' is not an Excel function name/);
    expect(() => write("SUM(A1)+")).toThrow(/not an Excel function name/);
    expect(() => write("FILTER")).toThrow(/FILTER returns a spilling array/);
    for (const name of [
      "TEXTBEFORE",
      "TEXTAFTER",
      "VALUETOTEXT",
      "ARRAYTOTEXT",
      "FORECAST.ETS",
      "FORECAST.ETS.CONFINT",
      "FORECAST.ETS.SEASONALITY",
      "FORECAST.ETS.STAT",
      "ENCODEURL",
      "ISOMITTED",
      "MODE.MULT",
      "REGEXTEST",
    ]) {
      expect(write(name)).toEqual([`_xlfn.${name}(A2)`]);
    }
    for (const name of ["GROUPBY", "PIVOTBY", "TRIMRANGE", "STOCKHISTORY", "MUNIT"]) {
      expect(() => write(name)).toThrow(`${name} returns a spilling array`);
    }
  });
});

describe("cached values next to formula cells without a value", () => {
  it("leaves results that read an empty-valued formula cell to Excel", () => {
    const schema = createExcelSchema<{ a: number | null; t2: number }>({ mode: "excel-table" })
      .column("a", { header: "A", accessor: "a" })
      .group("g", (group) =>
        group
          .column("t2", { header: "T2", accessor: "t2" })
          .column("copyA", { header: "CopyA", formula: ({ refs }) => refs.column("a") }),
      )
      .column("blank", {
        header: "Blank",
        formula: ({ refs, fx }) => fx.if(fx.isBlank(refs.column("copyA")), 1, 0),
      })
      .column("countA", {
        header: "CountA",
        formula: ({ refs, fx }) => fx.countA(refs.column("copyA")),
      })
      .column("concat", {
        header: "Concat",
        formula: ({ refs, fx }) => fx.concat(refs.column("copyA"), "x"),
      })
      .column("average", {
        header: "Average",
        formula: ({ refs, fx }) => fx.average(refs.group("g")),
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("S").table("t", { schema, rows: [{ a: null, t2: 10 }] });
    const xml = sheetXml(workbook.toUint8ArraySync());
    const cached = [
      ...xml.matchAll(/<c r="([A-Z]+2)"[^>]*><f>[^<]*<\/f>(?:<v>([^<]*)<\/v>)?/g),
    ].map(([, ref, value]) => [ref, value]);
    // C2 copyA, D2 blank, E2 countA, F2 concat, G2 average: Excel reads copyA as 0, not empty.
    expect(cached).toEqual([
      ["C2", undefined],
      ["D2", undefined],
      ["E2", undefined],
      ["F2", undefined],
      ["G2", undefined],
    ]);
  });
});

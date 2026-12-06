import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook } from "../src";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { a: number };
const rows = [{ a: 1 }];

type ReportSchema = Parameters<typeof createWorkbook>[0] extends unknown
  ? ReturnType<ReturnType<typeof createExcelSchema<Row>>["build"]>
  : never;

function build(schema: ReportSchema | { kind: "report" }, sheet = {}) {
  return createWorkbook()
    .sheet("S", sheet)
    .table("t", { rows, schema: schema as ReportSchema })
    .toUint8ArraySync();
}
const column = (options: object) =>
  createExcelSchema<Row>()
    .column("a", { accessor: "a", ...options } as never)
    .build();

describe("values Excel would repair are errors at build time", () => {
  it.each([
    [{ style: { font: { size: 1000 } } }, /font size 1000. Excel takes 1 to 409/],
    [{ style: { font: { size: 0 } } }, /font size 0/],
    [{ style: { font: { name: "N".repeat(32) } } }, /\(32 characters\). Excel allows 31/],
    [{ style: { alignment: { textRotation: 200 } } }, /textRotation 200/],
    [{ style: { alignment: { indent: 251 } } }, /indent 251/],
    [{ format: "0".repeat(256) }, /number format has 256 characters; Excel allows 255/],
  ])("style %j", (options, message) => {
    expect(() => build(column(options))).toThrow(message);
  });

  it("accepts the edges of each style range", () => {
    expect(() =>
      build(
        column({
          style: {
            font: { size: 409, name: "N".repeat(31) },
            alignment: { textRotation: 255, indent: 250 },
          },
          format: "0".repeat(255),
        }),
      ),
    ).not.toThrow();
  });

  it.each([[-1], [Number.NaN], [Number.POSITIVE_INFINITY]])("column width %s", (width) => {
    expect(() => column({ width })).toThrow(/Column 'a' has width/);
    expect(() => column({ minWidth: width })).toThrow(/Column 'a' has minWidth/);
  });

  it.each([[2_000_000], [-1], [1.5]])("frozen rows %s", (frozen) => {
    expect(() => build(column({}), { freezePane: { rows: frozen } })).toThrow(/Sheet 'S' freezes/);
  });

  it("rejects a formula longer than 8,192 characters", () => {
    const schema = createExcelSchema<Row>()
      .column("a", { accessor: "a" })
      .column("f", {
        formula: ({ fx, refs }) =>
          fx.concat(refs.column("a"), ...Array.from({ length: 50 }, () => "z".repeat(200))),
      })
      .build();
    expect(() => build(schema)).toThrow(/A formula has [\d,]+ characters; Excel allows 8,192/);
  });

  it("rejects a validation formula longer than 255 characters", () => {
    const schema = createExcelSchema<Row>()
      .column("a", {
        accessor: "a",
        validation: (v) =>
          v.custom(({ refs, fx }) => fx.concat(refs.column("a"), "q".repeat(300)).eq("x")),
      })
      .build();
    expect(() => build(schema)).toThrow(/validation formula of \d+ characters; Excel allows 255/);
  });
});

describe("formula text values", () => {
  it("splits text longer than 255 characters with & so Excel can read it", () => {
    const long = `${"y".repeat(300)}"q`;
    const schema = createExcelSchema<Row>()
      .column("a", { accessor: "a" })
      .column("f", { formula: ({ fx, refs }) => fx.concat(refs.column("a"), long) })
      .build();
    const xml = unzipWorkbookEntries(build(schema)).get("xl/worksheets/sheet1.xml")!;
    const formula = /<f>(.*?)<\/f>/
      .exec(xml)![1]!
      .replaceAll("&quot;", '"')
      .replaceAll("&amp;", "&");
    const values = [...formula.matchAll(/"((?:[^"]|"")*)"/g)].map((match) => match[1]!);
    expect(values.every((value) => value.length <= 255)).toBe(true);
    expect(values.join("").replaceAll('""', '"')).toBe(long);
    expect(formula).toMatch(/^CONCATENATE\(A2,\(".*"&".*"\)\)$/);
  });
});

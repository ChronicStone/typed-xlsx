import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook } from "../src";

type Row = { a: string; b: number };

const rows: Row[] = [{ a: "x", b: 1 }];

function write(
  schema: Parameters<ReturnType<ReturnType<typeof createWorkbook>["sheet"]>["table"]>[1],
) {
  const workbook = createWorkbook();
  workbook.sheet("S").table("t", schema as never);
  return workbook.toUint8ArraySync();
}

describe("schema ids", () => {
  it("rejects an id repeated at the same level when the schema is built", () => {
    expect(() =>
      createExcelSchema<Row>()
        .column("a", { accessor: "a" })
        .group("a", (g) => g.column("x", { accessor: "b" })),
    ).toThrow("Column with id 'a' already exists.");
    expect(() =>
      createExcelSchema<Row>().group("g", (g) =>
        g.column("x", { accessor: "b" }).column("x", { accessor: "b" }),
      ),
    ).toThrow("Column with id 'x' already exists.");
  });

  it("allows the same column id in two groups when a condition keeps only one", () => {
    const schema = createExcelSchema<Row, { net: boolean }>()
      .group("net", { condition: ({ ctx }) => ctx.net }, (g) =>
        g.column("amount", { header: "Net", accessor: "b" }),
      )
      .group("gross", { condition: ({ ctx }) => !ctx.net }, (g) =>
        g.column("amount", { header: "Gross", accessor: "b" }),
      )
      .build();

    expect(() => write({ schema, rows, context: { net: true } })).not.toThrow();
  });

  it("allows the same column id in two groups when select keeps only one", () => {
    const schema = createExcelSchema<Row>()
      .group("first", (g) => g.column("amount", { accessor: "b" }))
      .group("second", (g) => g.column("amount", { accessor: "b" }))
      .build();

    expect(() => write({ schema, rows, select: { exclude: ["second"] } })).not.toThrow();
    expect(() => write({ schema, rows })).toThrow("Column id 'amount' is used twice in table 't'.");
  });

  it("checks a column repeated across levels when the table is written", () => {
    const schema = createExcelSchema<Row>({ mode: "excel-table" })
      .column("a", { accessor: "a" })
      .group("g", (g) => g.column("a", { accessor: "b" }))
      .build();

    expect(() => write({ schema, rows })).toThrow("Column id 'a' is used twice in table 't'.");
  });

  it("allows a group and a column inside it to share an id", () => {
    const schema = createExcelSchema<Row>()
      .group("payout", (g) => g.column("payout", { accessor: "b" }))
      .build();
    expect(schema.columns.map((node) => node.id)).toEqual(["payout"]);
    expect(() => write({ schema, rows })).not.toThrow();
  });
});

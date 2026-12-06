import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook } from "../src";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { status: string; qty: number; due: Date; code: string };

const STATUSES = ["draft", "active"] as const;

function validationsXml(
  schema: Parameters<ReturnType<ReturnType<typeof createWorkbook>["sheet"]>["table"]>[1]["schema"],
) {
  const bytes = createWorkbook()
    .sheet("S")
    .table("t", { schema, rows: [{ status: "draft", qty: 1, due: new Date(0), code: "a" }] })
    .toUint8ArraySync();
  const xml = unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!;
  return [...xml.matchAll(/<dataValidation [^>]*>.*?<\/dataValidation>/g)].map((match) => match[0]);
}

describe("validation builder", () => {
  it("writes one rule per kind, and accepts a readonly list", () => {
    const schema = createExcelSchema<Row>()
      .column("status", {
        accessor: "status",
        validation: (v) => v.list(STATUSES).showDropDown().allowBlank(),
      })
      .column("qty", {
        accessor: "qty",
        validation: (v) => v.integer().between(0, 10).allowBlank().error("0 to 10"),
      })
      .column("due", {
        accessor: "due",
        validation: (v) => v.date().gte(new Date(Date.UTC(2025, 0, 1))),
      })
      .column("code", {
        accessor: "code",
        validation: (v) => v.textLength().lte(8).prompt("8 max"),
      })
      .build();

    const rules = validationsXml(schema);
    expect(rules).toHaveLength(4);
    expect(rules[0]).toContain('type="list"');
    expect(rules[0]).toContain("<formula1>&quot;draft,active&quot;</formula1>");
    expect(rules[1]).toMatch(/type="whole" operator="between"/);
    expect(rules[1]).toContain("<formula1>0</formula1><formula2>10</formula2>");
    expect(rules[2]).toMatch(/type="date" operator="greaterThanOrEqual"/);
    expect(rules[3]).toMatch(/type="textLength" operator="lessThanOrEqual"/);
  });

  it("only offers each kind's own methods", () => {
    createExcelSchema<Row>()
      // @ts-expect-error A list has no comparison.
      .column("a", { accessor: "status", validation: (v) => v.list(["a"]).between(1, 5) })
      // @ts-expect-error showDropDown only applies to lists.
      .column("b", { accessor: "qty", validation: (v) => v.integer().gt(0).showDropDown() })
      // @ts-expect-error A number rule needs its comparison before it is complete.
      .column("c", { accessor: "qty", validation: (v) => v.integer() })
      // @ts-expect-error One comparison per rule.
      .column("d", { accessor: "qty", validation: (v) => v.integer().gt(0).lt(5) })
      // @ts-expect-error Number rules compare with numbers.
      .column("e", { accessor: "qty", validation: (v) => v.decimal().gt("1") })
      // @ts-expect-error The start of the chain is not a rule.
      .column("f", { accessor: "qty", validation: (v) => v })
      .column("g", {
        accessor: "qty",
        validation: (v) => v.custom(({ refs }) => refs.column("g").gt(0)).allowBlank(),
      })
      .build();
    expect(true).toBe(true);
  });
});

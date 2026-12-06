import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, defineColumns } from "../src";
import * as Internal from "../src/index-internal";
import { resolveColumns } from "../src/planner/rows";
import { MemorySpoolFactory, MemoryWorkbookSink } from "./helpers";
import { readWorkbookEntry, unzipWorkbookEntries } from "./support/xlsx";

type Account = { name: string; region: string; q1: number; q2: number; hidden: string };

const accounts: Account[] = [
  { name: "Acme", region: "EMEA", q1: 10, q2: 5, hidden: "x" },
  { name: "Globex", region: "AMER", q1: 7, q2: 8, hidden: "y" },
];

const ids = (schema: unknown, select?: object) =>
  resolveColumns(schema as Parameters<typeof resolveColumns>[0], undefined, select).map(
    (column) => column.id,
  );

async function sheetXml(build: (workbook: ReturnType<typeof createWorkbook>) => void) {
  const workbook = createWorkbook();
  build(workbook);
  const entries = unzipWorkbookEntries(await workbook.toUint8Array());
  return { sheet: readWorkbookEntry(entries, "xl/worksheets/sheet1.xml"), entries };
}

/** Each cell's formula or value, by reference. */
function cells(sheet: string) {
  return Object.fromEntries(
    [...sheet.matchAll(/<c r="([A-Z]+\d+)"[^>]*?(?:\/>|>(.*?)<\/c>)/g)].map((match) => [
      match[1],
      /<f>(.*?)<\/f>/.exec(match[2] ?? "")?.[1] ??
        /<v>(.*?)<\/v>/.exec(match[2] ?? "")?.[1] ??
        /<t[^>]*>(.*?)<\/t>/.exec(match[2] ?? "")?.[1],
    ]),
  );
}

const totalFirst = createExcelSchema<Account>()
  .column("account", { accessor: "name" })
  .column("q1", { accessor: "q1" })
  .column("q2", { accessor: "q2" })
  .column("total", {
    formula: ({ refs }) => refs.column("q1").add(refs.column("q2")),
    place: { before: "q1" },
  })
  .build();

describe("column placement", () => {
  it("shows a placed column before or after its target", () => {
    expect(ids(totalFirst)).toEqual(["account", "total", "q1", "q2"]);
    const after = createExcelSchema<Account>()
      .column("account", { accessor: "name" })
      .column("q1", { accessor: "q1" })
      .column("total", { formula: ({ refs }) => refs.column("q1"), place: { after: "account" } })
      .build();
    expect(ids(after)).toEqual(["account", "total", "q1"]);
  });

  it("keeps declaration order for several columns placed against one target", () => {
    const schema = createExcelSchema<Account>()
      .column("a", { accessor: "name" })
      .column("b", { accessor: "q1" })
      .column("x", { accessor: "q1", place: { before: "b" } })
      .column("y", { accessor: "q1", place: { before: "b" } })
      .column("p", { accessor: "q1", place: { after: "a" } })
      .column("q", { accessor: "q1", place: { after: "a" } })
      .build();
    expect(ids(schema)).toEqual(["a", "p", "q", "x", "y", "b"]);
  });

  it("writes references to the final positions, with stored values, in report mode", async () => {
    const { sheet } = await sheetXml((workbook) =>
      workbook.sheet("S").table("t", { schema: totalFirst, rows: accounts }),
    );
    const written = cells(sheet);
    expect(written.B2).toBe("(C2+D2)");
    expect(written.B3).toBe("(C3+D3)");
    expect(written.C2).toBe("10");
  });

  it("computes stored values in declaration order in Excel table mode", async () => {
    const schema = createExcelSchema<Account>({ mode: "excel-table" })
      .column("account", { accessor: "name" })
      .column("q1", { accessor: "q1" })
      .column("q2", { accessor: "q2" })
      .column("total", {
        formula: ({ refs }) => refs.column("q1").add(refs.column("q2")),
        place: { before: "q1" },
      })
      .column("share", {
        formula: ({ refs }) => refs.column("q1").div(refs.column("total")),
        place: { after: "total" },
      })
      .build();
    const { sheet } = await sheetXml((workbook) =>
      workbook.sheet("S").table("t", { schema, rows: accounts }),
    );
    const row = /<row r="2"[^>]*>(.*?)<\/row>/.exec(sheet)![1]!;
    expect(row).toContain(
      '<c r="B2" s="3"><f>(t[[#This Row],[Q1]]+t[[#This Row],[Q2]])</f><v>15</v></c>',
    );
    expect(row).toMatch(
      /<c r="C2"[^>]*><f>\(t\[\[#This Row\],\[Q1\]\]\/t\[\[#This Row\],\[Total\]\]\)<\/f><v>0\.666/,
    );
  });

  it("writes the same cells from the stream writer", async () => {
    const sink = new MemoryWorkbookSink();
    const stream = Internal.StreamWorkbookBuilder.create({
      sink,
      spoolFactory: new MemorySpoolFactory(),
    });
    const table = await stream.sheet("S").table("t", { schema: totalFirst });
    await table.commit({ rows: accounts.slice(0, 1) });
    await table.commit({ rows: accounts.slice(1) });
    await stream.finish();
    const streamed = cells(
      readWorkbookEntry(unzipWorkbookEntries(sink.toUint8Array()), "xl/worksheets/sheet1.xml"),
    );
    expect(streamed.B2).toBe("(C2+D2)");
    expect(streamed.B3).toBe("(C3+D3)");
  });

  it("places next to a group or dynamic block, never inside another level", async () => {
    const schema = createExcelSchema<Account>()
      .column("account", { accessor: "name" })
      .group("quarters", { header: "Quarters" }, (group) =>
        group
          .column("q1", { accessor: "q1" })
          .column("q2", { accessor: "q2" })
          .column("qTotal", {
            formula: ({ refs }) => refs.column("q1").add(refs.column("q2")),
            place: { before: "q1" },
          }),
      )
      .dynamic("extra", (builder) => {
        builder.column("x1", { accessor: "q1" }).column("x0", {
          accessor: "q2",
          place: { before: "x1" },
        });
      })
      .column("total", {
        formula: ({ refs, fx }) => fx.sum(refs.group("quarters")),
        place: { before: "quarters" },
      })
      .column("region", { accessor: "region", place: { after: "extra" }, hidden: true })
      .column("last", { accessor: "name", place: { before: "extra" } })
      .build();
    expect(ids(schema)).toEqual([
      "account",
      "total",
      "qTotal",
      "q1",
      "q2",
      "last",
      "x0",
      "x1",
      "region",
    ]);
    const { sheet } = await sheetXml((workbook) =>
      workbook.sheet("S").table("t", { schema, rows: accounts }),
    );
    // The group band still covers its own three columns.
    expect(sheet).toContain('<mergeCell ref="C1:E1"/>');
    const written = cells(sheet);
    expect(written.B3).toBe("SUM(C3,D3,E3)");
    expect(written.C3).toBe("(D3+E3)");

    expect(() =>
      createExcelSchema<Account>()
        .column("account", { accessor: "name" })
        .group("g", (group) =>
          group.column("q1", { accessor: "q1", place: { before: "account" } }),
        ),
    ).toThrow(/placed before 'account', which is not declared before it at the same level/);
  });

  it("applies select after placement and keeps the schema's order", () => {
    expect(ids(totalFirst, { exclude: ["q1"] })).toEqual(["account", "total", "q2"]);
    expect(ids(totalFirst, { include: ["q2", "total", "q1"] })).toEqual(["total", "q1", "q2"]);
  });

  it("places columns of a column set, and next to them", () => {
    const set = defineColumns<{ q1: number; q2: number }>()
      .column("q1", { accessor: "q1" })
      .column("q2", { accessor: "q2", place: { before: "q1" } });
    const schema = createExcelSchema<Account>()
      .column("account", { accessor: "name" })
      .columns(set)
      .column("total", {
        formula: ({ refs }) => refs.column("q1").add(refs.column("q2")),
        place: { after: "account" },
      })
      .build();
    expect(ids(schema)).toEqual(["account", "total", "q2", "q1"]);
  });

  it("rejects a placement that names no earlier id", () => {
    const builder = createExcelSchema<Account>().column("account", { accessor: "name" });
    expect(() =>
      builder.column("x", { accessor: "q1", place: { before: "nope" as "account" } }),
    ).toThrow(/placed before 'nope'/);
    expect(() =>
      (builder.column as (id: string, definition: object) => unknown)("y", {
        accessor: "q1",
        place: { before: "account", after: "account" },
      }),
    ).toThrow(/either \{ before: id \} or \{ after: id \}/);
  });
});

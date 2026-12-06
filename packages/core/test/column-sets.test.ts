import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, defineColumns } from "../src";
import * as Internal from "../src/index-internal";
import { MemorySpoolFactory, MemoryWorkbookSink } from "./helpers";
import { readWorkbookEntry, unzipWorkbookEntries } from "./support/xlsx";

type Order = { id: string; amount: number; createdAt: Date; updatedBy: string };

const rows: Order[] = [
  { id: "A-1", amount: 100, createdAt: new Date(Date.UTC(2026, 0, 2)), updatedBy: "ada" },
];

const audit = defineColumns<{ createdAt: Date; updatedBy: string }>()
  .column("createdAt", { header: "Created", accessor: "createdAt", format: "yyyy-mm-dd" })
  .column("updatedBy", { header: "Updated by", accessor: "updatedBy" });

const money = defineColumns<{ amount: number }, { vat: number }>()
  .column("amount", { header: "Amount", accessor: "amount" })
  .column("gross", {
    header: "Gross",
    formula: ({ refs, ctx }) => refs.column("amount").mul(1 + ctx.vat),
  });

function sheetXml(bytes: Uint8Array) {
  return readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/worksheets/sheet1.xml");
}

function headers(xml: string, bytes: Uint8Array) {
  const shared = readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/sharedStrings.xml");
  const strings = [...shared.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((match) => match[1]);
  const firstRow = xml.match(/<row r="1"[^>]*>(.*?)<\/row>/)?.[1] ?? "";
  return [...firstRow.matchAll(/<v>(\d+)<\/v>/g)].map((match) => strings[Number(match[1])]);
}

function formulas(xml: string) {
  return [...xml.matchAll(/<f>([^<]*)<\/f>/g)].map((match) => match[1]);
}

describe("column sets", () => {
  const schema = createExcelSchema<Order, { vat: number }>()
    .column("id", { header: "Id", accessor: "id" })
    .columns(money)
    .columns(audit)
    .column("net", {
      header: "Net",
      formula: ({ refs }) => refs.column("gross").sub(refs.column("amount")),
    })
    .build();

  it("adds the set's columns in place, with formulas inside and after the set", () => {
    const workbook = createWorkbook();
    workbook.sheet("S").table("t", { schema, rows, context: { vat: 0.2 } });
    const bytes = workbook.toUint8ArraySync();
    const xml = sheetXml(bytes);

    expect(headers(xml, bytes)).toEqual(["Id", "Amount", "Gross", "Created", "Updated by", "Net"]);
    expect(formulas(xml)).toEqual(["(B2*1.2)", "(C2-B2)"]);
  });

  it("writes the same cells when streamed", async () => {
    const sink = new MemoryWorkbookSink();
    const workbook = Internal.StreamWorkbookBuilder.create({
      sink,
      spoolFactory: new MemorySpoolFactory(),
    });
    const table = await workbook.sheet("S").table("t", { schema, context: { vat: 0.2 } });
    await table.commit({ rows });
    await workbook.finish();

    const buffered = createWorkbook();
    buffered.sheet("S").table("t", { schema, rows, context: { vat: 0.2 } });
    expect(formulas(sheetXml(sink.toUint8Array()))).toEqual(
      formulas(sheetXml(buffered.toUint8ArraySync())),
    );
  });

  it("selects set columns by id", () => {
    const workbook = createWorkbook();
    workbook.sheet("S").table("t", {
      schema,
      rows,
      context: { vat: 0.2 },
      select: { include: ["id", "createdAt"] },
    });
    const bytes = workbook.toUint8ArraySync();
    expect(headers(sheetXml(bytes), bytes)).toEqual(["Id", "Created"]);
  });

  it("works in Excel table schemas, with structured references to set columns", () => {
    const tableAudit = defineColumns<{ createdAt: Date }>({ mode: "excel-table" }).column(
      "createdAt",
      { header: "Created", accessor: "createdAt" },
    );
    const tableSchema = createExcelSchema<Order>({ mode: "excel-table" })
      .column("id", { header: "Id", accessor: "id" })
      .columns(tableAudit)
      .column("year", {
        header: "Year",
        formula: ({ refs, fx }) => fx.year(refs.column("createdAt")),
      })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("S").table("orders", { schema: tableSchema, rows });
    const xml = sheetXml(workbook.toUint8ArraySync());
    expect(xml).toContain("<f>YEAR(orders[[#This Row],[Created]])</f><v>2026</v>");
  });

  it("can be used by several schemas and inside groups without sharing state", () => {
    const first = createExcelSchema<Order>().columns(audit).build();
    const second = createExcelSchema<Order>()
      .column("id", { accessor: "id" })
      .group("meta", (group) => group.columns(audit))
      .build();

    expect(first.columns.map((node) => node.id)).toEqual(["createdAt", "updatedBy"]);
    expect(second.columns.map((node) => node.id)).toEqual(["id", "meta"]);
    // The set itself is unchanged.
    expect(audit.build().columns.map((node) => node.id)).toEqual(["createdAt", "updatedBy"]);
  });

  it("rejects a set used twice when the schema is built", () => {
    expect(() =>
      createExcelSchema<Order>()
        .columns(audit)
        .columns(audit as never),
    ).toThrow("Column with id 'createdAt' already exists.");
  });

  it("checks ids nested in groups when the table is written, as for any group", () => {
    const nested = defineColumns<{ id: string }>().group("ids", (group) =>
      group.column("id", { accessor: "id" }),
    );
    // A group callback without `return` hides `id` from the type check, so only the runtime sees it.
    const nestedSchema = createExcelSchema<Order>()
      .group("g", (group) => {
        group.column("id", { accessor: "id" });
      })
      .columns(nested)
      .build();

    expect(() =>
      createWorkbook().sheet("S").table("t", { schema: nestedSchema, rows }).toUint8ArraySync(),
    ).toThrow("Column id 'id' is used twice in table 't'.");
    const workbook = createWorkbook();
    workbook.sheet("S").table("t", { schema: nestedSchema, rows, select: { exclude: ["g"] } });
    expect(() => workbook.toUint8ArraySync()).not.toThrow();
  });

  it("rejects a set made for the other mode at runtime too", () => {
    expect(() => createExcelSchema<Order>({ mode: "excel-table" }).columns(audit as never)).toThrow(
      'This column set was defined for report schemas, not excel-table schemas: create it with defineColumns<Row>({ mode: "excel-table" }).',
    );
  });
});

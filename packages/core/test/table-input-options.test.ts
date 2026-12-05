import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";

type Row = { id: number };
const report = createExcelSchema<Row>().column("id", { accessor: "id" }).build();
const excelTable = createExcelSchema<Row>({ mode: "excel-table" })
  .column("id", { accessor: "id" })
  .build();
const rows = [{ id: 1 }];

describe("Excel table input", () => {
  it("has no title or render option", async () => {
    // @ts-expect-error An Excel table has no title row.
    createWorkbook().sheet("A").table("sales", { schema: excelTable, rows, title: "Orders" });
    const render = { groupHeaders: false };
    // @ts-expect-error An Excel table has one flat header row.
    createWorkbook().sheet("B").table("refunds", { schema: excelTable, rows, render });
    const stream = createWorkbookStream({ tempStorage: "memory" });
    const sheet = stream.sheet("C");
    // @ts-expect-error An Excel table has no title row.
    await sheet.table("orders", { schema: excelTable, title: "Orders" }).catch(() => {});
    await stream.dispose();
  });

  it("still throws for a title or grouped headers passed from JavaScript", async () => {
    const title = { title: "Orders" } as object;
    const grouped = { render: { groupHeaders: true } } as object;
    const titled = createWorkbook();
    titled.sheet("A").table("sales", { schema: excelTable, rows, ...title });
    expect(() => titled.toUint8ArraySync()).toThrow(/does not support rendered title rows/);
    const withGroups = createWorkbook();
    withGroups.sheet("B").table("refunds", { schema: excelTable, rows, ...grouped });
    expect(() => withGroups.toUint8ArraySync()).toThrow(
      /does not support grouped header rendering/,
    );
    const stream = createWorkbookStream({ tempStorage: "memory" });
    await expect(
      stream.sheet("C").table("orders", { schema: excelTable, ...title }),
    ).rejects.toThrow(/does not support rendered title rows/);
    await stream.dispose();
  });
});

describe("autoFilter", () => {
  it("is a boolean in both modes", () => {
    createWorkbook().sheet("A").table("sales", { schema: report, rows, autoFilter: true });
    createWorkbook().sheet("B").table("refunds", { schema: excelTable, rows, autoFilter: false });
    const autoFilter = { enabled: true };
    // @ts-expect-error The { enabled } form was removed in 6.0.
    createWorkbook().sheet("C").table("orders", { schema: report, rows, autoFilter });
  });

  it("throws for the removed object form passed from JavaScript", () => {
    const workbook = createWorkbook();
    workbook
      .sheet("A")
      .table("sales", { schema: report, rows, ...({ autoFilter: { enabled: true } } as object) });
    expect(() => workbook.toUint8ArraySync()).toThrow(/Table 'sales': autoFilter is true or false/);
  });
});

import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { readWorkbookEntry, unzipWorkbookEntries } from "./support/xlsx";
import { streamWorkbookBytes } from "./support/ooxml-order";
import { libreOfficeFormulaValues, SOFFICE } from "./support/libreoffice";

type Order = { ref: string; status: string; amount: number };

const orders: Order[] = [
  { ref: "A-1", status: "open", amount: 120 },
  { ref: "A-2", status: "closed", amount: 80 },
  { ref: "A-3", status: "open", amount: 45.5 },
  { ref: "A-4", status: "closed", amount: 300 },
  { ref: "A-5", status: "open", amount: 10 },
];

const schema = createExcelSchema<Order>()
  .column("ref", {
    accessor: "ref",
    summary: (s) => [s.label("Total"), s.label("Average"), s.label("Count")],
  })
  .group("figures", { header: "Figures" }, (group) => {
    group.column("status", {
      accessor: "status",
      summary: (s) => [s.empty(), s.empty(), s.formula(({ column }) => column.cells().countA())],
    });
    group.column("amount", {
      accessor: "amount",
      summary: (s) => [
        s.formula("sum"),
        s.formula("average"),
        s.formula(({ column }) => column.cells().count()),
      ],
    });
  })
  .build();

/** Each formula cell of the sheet as `ref: formula → stored value`. */
function formulaCells(xml: string) {
  return [...xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*><f>([^<]*)<\/f>(?:<v>([^<]*)<\/v>)?/g)].map(
    ([, ref, formula, value]) => `${ref}: ${formula} → ${value}`,
  );
}

function autoFilterRef(xml: string) {
  return /<autoFilter ref="([^"]+)"\/>/.exec(xml)?.[1];
}

function sheetXml(bytes: Uint8Array) {
  return readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/worksheets/sheet1.xml");
}

function buffered(options: { rows?: Order[]; autoFilter?: boolean; title?: string } = {}) {
  return createWorkbook()
    .sheet("Orders")
    .table("orders", {
      schema,
      rows: options.rows ?? orders,
      autoFilter: options.autoFilter ?? true,
      ...(options.title ? { title: options.title } : {}),
    })
    .toUint8ArraySync();
}

async function streamed(options: { commits?: Order[][]; title?: string } = {}) {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  const table = await workbook.sheet("Orders").table("orders", {
    schema,
    autoFilter: true,
    ...(options.title ? { title: options.title } : {}),
  });
  for (const rows of options.commits ?? [orders.slice(0, 2), orders.slice(2)]) {
    await table.commit({ rows });
  }
  return new Uint8Array(await streamWorkbookBytes(workbook));
}

describe("report table autoFilter and summary rows", () => {
  // Group header on row 1, leaf headers on row 2, records on rows 3-7, summaries on rows 8-10.
  const filteredSummaries = [
    "C8: SUBTOTAL(9,C3:C7) → 555.5",
    "C9: SUBTOTAL(1,C3:C7) → 111.1",
    "B10: SUBTOTAL(3,B3:B7) → 5",
    "C10: SUBTOTAL(2,C3:C7) → 5",
  ];

  it("filters the header row through the last record, and writes SUBTOTAL summaries (buffered)", () => {
    const xml = sheetXml(buffered());
    expect(autoFilterRef(xml)).toBe("A2:C7");
    expect(formulaCells(xml)).toEqual(filteredSummaries);
  });

  it("writes the same range and summaries when streamed in several commits", async () => {
    const xml = sheetXml(await streamed());
    expect(autoFilterRef(xml)).toBe("A2:C7");
    expect(formulaCells(xml)).toEqual(filteredSummaries);
  });

  it("keeps SUM, AVERAGE and COUNT without an autoFilter", () => {
    const xml = sheetXml(buffered({ autoFilter: false }));
    expect(autoFilterRef(xml)).toBeUndefined();
    expect(formulaCells(xml)).toEqual([
      "C8: SUM(C3:C7) → 555.5",
      "C9: AVERAGE(C3:C7) → 111.1",
      "B10: COUNTA(B3:B7) → 5",
      "C10: COUNT(C3:C7) → 5",
    ]);
  });

  it("starts below a title row and ends at the last record", async () => {
    expect(autoFilterRef(sheetXml(buffered({ title: "Orders" })))).toBe("A3:C8");
    expect(autoFilterRef(sheetXml(await streamed({ title: "Orders" })))).toBe("A3:C8");
  });

  it("covers the header row alone when there are no records", async () => {
    expect(autoFilterRef(sheetXml(buffered({ rows: [] })))).toBe("A2:C2");
    expect(autoFilterRef(sheetXml(await streamed({ commits: [] })))).toBe("A2:C2");
  });

  it("follows the table when a block sits above it", () => {
    const xml = sheetXml(
      createWorkbook()
        .sheet("Orders")
        .table("orders", { schema, rows: orders, autoFilter: true })
        .block("head", () => ({ place: { above: "orders" }, title: "Q1 orders" }))
        .toUint8ArraySync(),
    );
    // Block on row 1, a gap row, then the table's headers on rows 3-4.
    expect(autoFilterRef(xml)).toBe("A4:C9");
    expect(formulaCells(xml)[0]).toBe("C10: SUBTOTAL(9,C5:C9) → 555.5");
  });

  it("writes min and max as SUBTOTAL(5) and SUBTOTAL(4)", () => {
    const minMax = createExcelSchema<Order>()
      .column("amount", {
        accessor: "amount",
        summary: (s) => [
          s.formula("min"),
          s.formula(({ column }) => column.cells().max()),
          s.formula(({ column }) => column.cells().sum()),
        ],
      })
      .build();
    const xml = sheetXml(
      createWorkbook()
        .sheet("S")
        .table("t", { schema: minMax, rows: orders, autoFilter: true })
        .toUint8ArraySync(),
    );
    expect(formulaCells(xml)).toEqual([
      "A7: SUBTOTAL(5,A2:A6) → 10",
      "A8: SUBTOTAL(4,A2:A6) → 300",
      "A9: SUBTOTAL(9,A2:A6) → 555.5",
    ]);
  });

  it.skipIf(!SOFFICE)(
    "LibreOffice computes the values the SUBTOTAL summaries store",
    () => {
      const computed = libreOfficeFormulaValues(buffered());
      expect(
        ["C8", "C9", "B10", "C10"].map((ref) => Number(computed.get(`Orders!${ref}`))),
      ).toEqual([555.5, 111.1, 5, 5]);
    },
    120_000,
  );
});

describe("header widths of filtered tables", () => {
  type Line = { label: string; amount: number };
  const lines: Line[] = [{ label: "x", amount: 1 }];
  const reportSchema = createExcelSchema<Line>()
    .column("label", { header: "Customer reference", accessor: "label" })
    .column("amount", { header: "Amount", accessor: "amount", width: 10 })
    .build();
  const excelTableSchema = createExcelSchema<Line>({ mode: "excel-table" })
    .column("label", { header: "Customer reference", accessor: "label" })
    .column("amount", { header: "Amount", accessor: "amount", width: 10 })
    .build();

  function widths(bytes: Uint8Array) {
    return [...sheetXml(bytes).matchAll(/<col [^>]*width="([^"]+)"/g)].map(([, width]) =>
      Number(width),
    );
  }

  it("leaves room for the filter button after the header text, but keeps a fixed width", async () => {
    const report = (autoFilter: boolean) =>
      widths(
        createWorkbook()
          .sheet("S")
          .table("t", { schema: reportSchema, rows: lines, autoFilter })
          .toUint8ArraySync(),
      );
    const excelTable = (autoFilter: boolean) =>
      widths(
        createWorkbook()
          .sheet("S")
          .table("t", { schema: excelTableSchema, rows: lines, autoFilter })
          .toUint8ArraySync(),
      );
    const streamedExcelTable = async () => {
      const workbook = createWorkbookStream({ tempStorage: "memory" });
      const table = await workbook.sheet("S").table("t", { schema: excelTableSchema });
      await table.commit({ rows: lines });
      return widths(new Uint8Array(await streamWorkbookBytes(workbook)));
    };

    // "Customer reference" is 18 characters; the filter button takes 3 more. Widths carry 5 of
    // padding. The fixed width of "Amount" does not move.
    expect(report(false)).toEqual([23, 15]);
    expect(report(true)).toEqual([26, 15]);
    expect(excelTable(false)).toEqual([23, 15]);
    expect(excelTable(true)).toEqual([26, 15]);
    expect(await streamedExcelTable()).toEqual([26, 15]);
  });
});

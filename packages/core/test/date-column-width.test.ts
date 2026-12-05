import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { estimateNumberFormatWidth, measurePrimitiveValue } from "../src/planner/metrics";

type Row = { due: Date };

const rows: Row[] = [{ due: new Date("2026-11-30T00:00:00Z") }];

const dateSchema = () =>
  createExcelSchema<Row>()
    .column("due", { header: "Due", accessor: "due", style: { numFmt: "yyyy-mm-dd" } })
    .build();

function columnWidths(bytes: Uint8Array) {
  const xml = strFromU8(unzipSync(bytes)["xl/worksheets/sheet1.xml"]!);
  return [...xml.matchAll(/<col [^>]*width="([\d.]+)"/g)].map((match) => Number(match[1]));
}

async function streamBytes(schema: ReturnType<typeof dateSchema>) {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  const table = await workbook.sheet("S").table("t", { schema, defaults: { cellPadding: 0 } });
  await table.commit({ rows });
  const chunks: Uint8Array[] = [];
  for await (const chunk of workbook.toReadableStream() as unknown as AsyncIterable<Uint8Array>) {
    chunks.push(chunk);
  }
  const size = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

describe("date column width", () => {
  it("measures a date from its number format, not its ISO text", () => {
    const date = new Date("2026-11-30T00:00:00Z");
    expect(measurePrimitiveValue(date, "yyyy-mm-dd")).toBe(10);
    expect(measurePrimitiveValue(date, "dd/mm/yyyy hh:mm")).toBe(16);
    expect(measurePrimitiveValue(date, "mmmm d, yyyy")).toBe(18);
    expect(measurePrimitiveValue(date, "m/d/yyyy")).toBe(10);
    expect(measurePrimitiveValue(date, null)).toBe(24);
    expect(measurePrimitiveValue(date)).toBe(10);
    expect(measurePrimitiveValue(new Date("2026-11-30T14:30:00Z"))).toBe(16);
    expect(measurePrimitiveValue(new Date(Number.NaN))).toBe(0);
  });

  it("reads literals, escapes and currency blocks in a format", () => {
    // 年 and 月 are wide characters: two columns each.
    expect(estimateNumberFormatWidth('yyyy"年"m"月"')).toBe(10);
    expect(estimateNumberFormatWidth("[$-409]dddd, mmmm d")).toBe(23);
    expect(estimateNumberFormatWidth("hh:mm AM/PM")).toBe(8);
    expect(estimateNumberFormatWidth("d\\-mmm")).toBe(6);
    expect(estimateNumberFormatWidth("[h]:mm")).toBe(6);
  });

  it("sizes a yyyy-mm-dd column close to 10 characters in both builders", async () => {
    const schema = dateSchema();

    const workbook = createWorkbook();
    workbook.sheet("S").table("t", { schema, rows, defaults: { cellPadding: 0 } });
    const [buffered] = columnWidths(workbook.toUint8ArraySync());
    const [stream] = columnWidths(await streamBytes(schema));

    expect(buffered).toBeLessThan(16);
    expect(stream).toBe(buffered);
  });

  it("uses a column's string format", async () => {
    const schema = createExcelSchema<Row>()
      .column("due", { header: "Due", accessor: "due", format: "dd/mm/yyyy hh:mm" })
      .build();

    const workbook = createWorkbook();
    workbook.sheet("S").table("t", { schema, rows, defaults: { cellPadding: 0 } });
    const [buffered] = columnWidths(workbook.toUint8ArraySync());

    expect(buffered).toBeGreaterThanOrEqual(16);
    expect(buffered).toBeLessThan(22);
  });
});

describe("date column width with a per-row format", () => {
  it("keeps the wide measure when the format is computed per row", async () => {
    const date = new Date("2026-12-31T00:00:00Z");
    const longFormat = "dddd, mmmm d, yyyy";
    const byFormat = createExcelSchema<Row>()
      .column("due", { header: "Due", accessor: "due", format: () => longFormat })
      .build();
    const byStyle = createExcelSchema<Row>()
      .column("due", { header: "Due", accessor: "due", style: () => ({ numFmt: longFormat }) })
      .build();
    const formatBeatsStyle = createExcelSchema<Row>()
      .column("due", {
        header: "Due",
        accessor: "due",
        format: () => longFormat,
        style: { numFmt: "yy" },
      })
      .build();

    for (const schema of [byFormat, byStyle, formatBeatsStyle]) {
      const workbook = createWorkbook();
      workbook
        .sheet("S")
        .table("t", { schema, rows: [{ due: date }], defaults: { cellPadding: 0 } });
      const [width] = columnWidths(workbook.toUint8ArraySync());
      expect(width).toBeGreaterThanOrEqual(24);
    }
  });
});

import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { measurePrimitiveValue, measureText } from "../src/planner/metrics";

function columnWidths(bytes: Uint8Array) {
  const xml = strFromU8(unzipSync(bytes)["xl/worksheets/sheet1.xml"]!);
  return [...xml.matchAll(/<col [^>]*width="([\d.]+)"/g)].map((match) => Number(match[1]));
}

describe("number column width", () => {
  it("measures a number from the text its format shows", () => {
    expect(measurePrimitiveValue(123456789, '#,##0.00 "EUR"')).toBe("123,456,789.00 EUR".length);
    expect(measurePrimitiveValue(2500000, '"USD" #,##0.00')).toBe("USD 2,500,000.00".length);
    expect(measurePrimitiveValue(0.1 + 0.2, "0.00")).toBe("0.30".length);
    expect(measurePrimitiveValue(0.5, "0.000%")).toBe("50.000%".length);
    expect(measurePrimitiveValue(1234567, "#,##0")).toBe("1,234,567".length);
    expect(measurePrimitiveValue(999.999, "0.00")).toBe("1000.00".length);
    expect(measurePrimitiveValue(7, "000")).toBe("007".length);
    expect(measurePrimitiveValue(1234567, '#,##0,"K"')).toBe("1,235K".length);
    expect(measurePrimitiveValue(1234.5, "[$€-x-euro2] #,##0.00")).toBe("€ 1,234.50".length);
    expect(measurePrimitiveValue(12345.678, "0.00E+00")).toBe("1.23E+04".length);
    expect(measurePrimitiveValue(1234.5, '"$"General')).toBe("$1234.5".length);
    expect(measurePrimitiveValue(0.25, "@")).toBe("0.25".length);
  });

  it("picks the negative and zero sections", () => {
    expect(measurePrimitiveValue(-1234.5, "#,##0.00")).toBe("-1,234.50".length);
    expect(measurePrimitiveValue(-1234.5, "#,##0.00;(#,##0.00)")).toBe("(1,234.50)".length);
    expect(measurePrimitiveValue(0, '#,##0.00;(#,##0.00);"-"')).toBe(1);
    expect(measurePrimitiveValue(-5, "0;[Red]0")).toBe(1);
    expect(measurePrimitiveValue(12, '_-* #,##0.00 "€"_-;-* #,##0.00 "€"_-')).toBe(
      " 12.00 € ".length,
    );
  });

  it("measures a number with a date format as a date", () => {
    expect(measurePrimitiveValue(46000, "yyyy-mm-dd")).toBe(10);
  });

  it("keeps the plain text measure without a known format", () => {
    expect(measurePrimitiveValue(0.1 + 0.2)).toBe(String(0.1 + 0.2).length);
    expect(measurePrimitiveValue(1234.5, null)).toBe(6);
    expect(measurePrimitiveValue(1234.5, "General")).toBe(6);
  });

  it("measures bigint", () => {
    expect(measurePrimitiveValue(12345678901234567890n)).toBe(20);
    expect(measurePrimitiveValue(1234567n, "#,##0")).toBe("1,234,567".length);
  });

  it("counts East Asian wide characters twice", () => {
    expect(measureText("東京都渋谷区")).toBe(12);
    expect(measureText("abc東京")).toBe(7);
    expect(measureText("ｱｲｳ")).toBe(3); // half-width katakana stays narrow
    expect(measureText("ＡＢＣ")).toBe(6); // full-width Latin
    expect(measureText("👍👍")).toBe(4);
    expect(measureText("héllo\n東京")).toBe(5);
    expect(measurePrimitiveValue("한국어")).toBe(6);
  });

  type Row = { eur: number; ratio: number; avg: number; city: string };
  const rows: Row[] = [
    {
      eur: 123456789,
      ratio: 0.5,
      avg: 0.1 + 0.2,
      city: "東京都渋谷区神宮前一丁目二番地三号ビル五階",
    },
    { eur: 98765432, ratio: 0.25, avg: 1 / 3, city: "大阪府大阪市北区梅田三丁目一番三号" },
  ];
  const schema = createExcelSchema<Row>()
    .column("eur", { header: "EUR", accessor: "eur", style: { numFmt: '#,##0.00 "EUR"' } })
    .column("ratio", { header: "%", accessor: "ratio", format: "0.000%" })
    .column("avg", { header: "Avg", accessor: "avg", style: { numFmt: "0.00" } })
    .column("city", { header: "City", accessor: "city" })
    .build();

  it("sizes formatted number and CJK columns the same in both builders", async () => {
    const workbook = createWorkbook();
    workbook.sheet("S").table("t", { schema, rows, defaults: { cellPadding: 0 } });
    const buffered = columnWidths(workbook.toUint8ArraySync());

    const stream = createWorkbookStream({ tempStorage: "memory" });
    const table = await stream.sheet("S").table("t", { schema, defaults: { cellPadding: 0 } });
    await table.commit({ rows });
    const chunks: Uint8Array[] = [];
    for await (const chunk of stream.toReadableStream() as unknown as AsyncIterable<Uint8Array>) {
      chunks.push(chunk);
    }
    const streamed = columnWidths(new Uint8Array(Buffer.concat(chunks)));

    expect(streamed).toEqual(buffered);
    const [eur, ratio, avg, city] = buffered as [number, number, number, number];
    expect(eur).toBeGreaterThanOrEqual(18);
    expect(eur).toBeLessThan(24);
    expect(ratio).toBeGreaterThanOrEqual(7);
    expect(avg).toBeLessThan(10);
    expect(city).toBeGreaterThanOrEqual(42);
  });
});

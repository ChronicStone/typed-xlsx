import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { month: string; region: string; revenue: number; share: number };
const rows: Row[] = ["Jan", "Feb", "Mar"].flatMap((month, i) =>
  ["N", "S"].map((region) => ({ month, region, revenue: 150_000 + i * 50_000, share: 0.4 })),
);
const schema = createExcelSchema<Row>()
  .column("month", { accessor: "month" })
  .column("region", { accessor: "region" })
  .column("revenue", { accessor: "revenue", style: { numFmt: '"$"#,##0' } })
  .column("share", { accessor: "share", format: "0.0%" })
  .build();

const CURRENCY = "&quot;$&quot;#,##0";

function charts(bytes: Uint8Array) {
  const entries = unzipWorkbookEntries(bytes);
  return [...entries.keys()]
    .filter((path) => /^xl\/charts\/chart\d+\.xml$/.test(path))
    .sort()
    .map((path) => entries.get(path)!);
}

function valueAxisFormats(xml: string) {
  return [
    ...xml.matchAll(/<c:valAx>.*?<c:numFmt formatCode="([^"]*)" sourceLinked="(\d)"\/>/g),
  ].map((match) => `${match[1]}|${match[2]}`);
}

describe("chart value axes take the source column's number format", () => {
  it("buffered table and pivot charts", () => {
    const workbook = createWorkbook()
      .sheet("Data")
      .table("sales", { schema, rows })
      .chart("bar", ({ refs }) => ({
        marks: [
          refs.table("sales").bar({ x: "month", y: "revenue" }),
          refs.table("sales").line({ x: "month", y: "share", axis: "y2" }),
        ],
      }))
      .pivot("byRegion", ({ refs }) =>
        refs.table("sales").pivot({ rows: ["region"], values: { revenue: "sum" } }),
      )
      .chart("pivotChart", ({ refs }) => ({ marks: [refs.pivot("byRegion").bar()] }));
    const [table, pivot] = charts(workbook.toUint8ArraySync());
    // Written as the format itself, not linked: Excel can draw the axis before it reads the cells.
    expect(valueAxisFormats(table!)).toEqual([`${CURRENCY}|0`, "0.0%|0"]);
    expect(table).toContain(`<c:formatCode>${CURRENCY}</c:formatCode>`);
    expect(valueAxisFormats(pivot!)).toEqual([`${CURRENCY}|0`]);
  });

  it("keeps an explicit axis format, and General for a percent stack", () => {
    const workbook = createWorkbook()
      .sheet("Data")
      .table("sales", { schema, rows })
      .chart("explicit", ({ refs }) => ({
        marks: [refs.table("sales").bar({ x: "month", y: "revenue" })],
        axes: { y: { format: "#,##0" } },
      }))
      .chart("percent", ({ refs }) => ({
        marks: [refs.table("sales").bar({ x: "month", y: ["revenue"], stack: "percent" })],
      }));
    const [explicit, percent] = charts(workbook.toUint8ArraySync());
    expect(valueAxisFormats(explicit!)).toEqual(["#,##0|0"]);
    expect(valueAxisFormats(percent!)).toEqual(["General|1"]);
  });

  it("stream table and pivot charts", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const sheet = workbook.sheet("Data");
    const sales = await sheet.table("sales", { schema });
    const byRegion = sheet.pivot(
      "byRegion",
      sales.pivot({ rows: ["region"], values: { revenue: "sum" } }),
    );
    await sales.commit({ rows });
    sheet.chart("bar", { marks: [sales.bar({ x: "month", y: "revenue" })] });
    sheet.chart("pivotChart", { marks: [byRegion.bar()] });
    const sink = new MemoryWorkbookSink();
    await workbook.pipeTo(
      new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
    );
    const found = charts(sink.toUint8Array()).map(valueAxisFormats);
    expect(found).toContainEqual([`${CURRENCY}|0`]);
    expect(found.every((formats) => formats[0] === `${CURRENCY}|0`)).toBe(true);
  });
});

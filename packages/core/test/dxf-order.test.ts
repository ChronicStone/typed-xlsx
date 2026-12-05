import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { expectDxfChildOrder, streamWorkbookBytes } from "./support/ooxml-order";
import { readWorkbookEntry, unzipWorkbookEntries } from "./support/xlsx";

const schema = createExcelSchema<{ amount: number }>()
  .column("amount", {
    header: "Amount",
    accessor: "amount",
    conditionalStyle: (c) =>
      c.when(({ refs }) => refs.column("amount").gt(10), {
        font: { bold: true, color: { rgb: "9C0006" } },
        fill: { color: { rgb: "FFC7CE" } },
        border: { bottom: { style: "thin", color: { rgb: "9C0006" } } },
        numFmt: "#,##0.00",
        alignment: { horizontal: "center" },
      }),
  })
  .build();

describe("conditional style <dxf>", () => {
  it("writes font, numFmt, fill, alignment and border in schema order (both builders)", async () => {
    const buffered = createWorkbook()
      .sheet("S")
      .table("t", { schema, rows: [{ amount: 12 }] });
    const stream = createWorkbookStream({ tempStorage: "memory" });
    const table = await stream.sheet("S").table("t", { schema });
    await table.commit({ rows: [{ amount: 12 }] });

    for (const bytes of [buffered.toUint8ArraySync(), await streamWorkbookBytes(stream)]) {
      const styles = readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/styles.xml");
      expect(expectDxfChildOrder(styles)).toBe(1);
      expect(styles).toMatch(
        /<dxf><font>.*<\/font><numFmt [^>]*\/><fill>.*<\/fill><alignment [^>]*\/><border>/,
      );
    }
  });
});

describe("conditional style number format", () => {
  const formatSchema = createExcelSchema<{ amount: number }>()
    .column("amount", {
      header: "Amount",
      accessor: "amount",
      style: { numFmt: "#,##0.00" },
      conditionalStyle: (c) =>
        c
          .when(({ refs }) => refs.column("amount").gt(1000), { numFmt: '"BIG "#,##0.000' })
          .when(({ refs }) => refs.column("amount").lt(0), { numFmt: "#,##0.00" }),
    })
    .build();

  it("uses the workbook's custom number format ids (both builders)", async () => {
    const buffered = createWorkbook()
      .sheet("S")
      .table("t", { schema: formatSchema, rows: [{ amount: 1234.5 }] });
    const stream = createWorkbookStream({ tempStorage: "memory" });
    const table = await stream.sheet("S").table("t", { schema: formatSchema });
    await table.commit({ rows: [{ amount: 1234.5 }] });

    for (const bytes of [buffered.toUint8ArraySync(), await streamWorkbookBytes(stream)]) {
      const styles = readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/styles.xml");
      const numFmts = /<numFmts[^>]*>(.*?)<\/numFmts>/.exec(styles)?.[1] ?? "";
      const declared = new Map(
        [...numFmts.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"\/>/g)].map((m) => [
          m[2],
          m[1],
        ]),
      );
      const dxfs = /<dxfs[^>]*>(.*?)<\/dxfs>/.exec(styles)?.[1] ?? "";
      const dxfFormats = [...dxfs.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"\/>/g)];
      expect(dxfFormats).toHaveLength(2);
      for (const [, id, code] of dxfFormats) {
        expect(Number(id)).toBeGreaterThanOrEqual(164);
        // Same id as the shared table, so a cell format and a dxf never disagree on an id.
        expect(declared.get(code!)).toBe(id);
      }
    }
  });
});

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

    for (const bytes of [buffered.toUint8Array(), await streamWorkbookBytes(stream)]) {
      const styles = readWorkbookEntry(unzipWorkbookEntries(bytes), "xl/styles.xml");
      expect(expectDxfChildOrder(styles)).toBe(1);
      expect(styles).toMatch(
        /<dxf><font>.*<\/font><numFmt [^>]*\/><fill>.*<\/fill><alignment [^>]*\/><border>/,
      );
    }
  });
});

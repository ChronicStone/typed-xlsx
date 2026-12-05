import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { readStream, unzipWorkbookEntries } from "./support/xlsx";

/** An Excel table's totals row shows its values in the column's number format. */

type Row = { at: Date; amt: number };

const schema = createExcelSchema<Row>({ mode: "excel-table" })
  .column("at", { accessor: "at", format: "yyyy-mm-dd", totalsRow: { function: "max" } })
  .column("amt", { accessor: "amt", style: { numFmt: "#,##0.00" }, totalsRow: { function: "sum" } })
  .column("seen", { accessor: "at", format: "yyyy-mm-dd", totalsRow: { function: "count" } })
  .build();
const rows: Row[] = [{ at: new Date(Date.UTC(2026, 0, 2)), amt: 1234.5 }];

async function workbooks() {
  const buffered = createWorkbook();
  buffered.sheet("S").table("t", { schema, rows, name: "Dates", totalsRow: true });
  const stream = createWorkbookStream({ tempStorage: "memory" });
  const table = await stream.sheet("S").table("t", { schema, name: "Dates", totalsRow: true });
  await table.commit({ rows });
  return {
    buffered: unzipWorkbookEntries(buffered.toUint8ArraySync()),
    stream: unzipWorkbookEntries(await readStream(stream.toReadableStream())),
  };
}

/** The number format code of a cell, or "General". */
function formatOf(entries: Map<string, string>, ref: string) {
  const sheet = entries.get("xl/worksheets/sheet1.xml")!;
  const styles = entries.get("xl/styles.xml")!;
  const styleIndex = Number(new RegExp(`<c r="${ref}"(?: s="(\\d+)")?`).exec(sheet)?.[1] ?? 0);
  const xfs = /<cellXfs[^>]*>(.*?)<\/cellXfs>/s.exec(styles)![1]!.match(/<xf [^>]*?(?:\/>|>)/g)!;
  const id = /numFmtId="(\d+)"/.exec(xfs[styleIndex]!)?.[1] ?? "0";
  if (id === "0") return "General";
  return new RegExp(`<numFmt numFmtId="${id}" formatCode="([^"]*)"`).exec(styles)?.[1] ?? id;
}

describe("Excel table totals row format", () => {
  it("uses the column's format and keeps counts as plain numbers", async () => {
    for (const [writer, entries] of Object.entries(await workbooks())) {
      expect([writer, formatOf(entries, "A2"), formatOf(entries, "A3")]).toEqual([
        writer,
        "yyyy-mm-dd",
        "yyyy-mm-dd",
      ]);
      expect([writer, formatOf(entries, "B3")]).toEqual([writer, "#,##0.00"]);
      // A count of dates is a number of cells, not a date.
      expect([writer, formatOf(entries, "C2"), formatOf(entries, "C3")]).toEqual([
        writer,
        "yyyy-mm-dd",
        "General",
      ]);
    }
  });
});

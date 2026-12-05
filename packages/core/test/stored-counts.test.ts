import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { readStream, unzipWorkbookEntries } from "./support/xlsx";

/**
 * COUNTA and an Excel table's "count" total (SUBTOTAL(103, …)) count every formula cell, even one
 * that shows "". The values stored for them must match what Excel computes, in both writers.
 */

type Row = { i: number; name: string; label: string | number | null };

const rows: Row[] = [
  { i: 1, name: "a", label: "x" },
  { i: 2, name: "b", label: null },
  { i: 3, name: "c", label: 5 },
];

async function sheets(
  schema: any,
  table: Record<string, unknown> = {},
): Promise<Record<"buffered" | "stream", string>> {
  const buffered = createWorkbook();
  buffered.sheet("S").table("t", { schema, rows, ...table });
  const stream = createWorkbookStream({ tempStorage: "memory" });
  const handle = await stream.sheet("S").table("t", { schema, ...table });
  await handle.commit({ rows });
  const read = (bytes: Uint8Array) => unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!;
  return {
    buffered: read(buffered.toUint8ArraySync()),
    stream: read(await readStream(stream.toReadableStream())),
  };
}

/** The value stored next to the formula of cell `ref`, or undefined when none is. */
function storedValue(xml: string, ref: string) {
  const cell = new RegExp(`<c r="${ref}"[^>]*>(.*?)</c>`).exec(xml)?.[1];
  if (!cell?.includes("<f>")) throw new Error(`no formula in ${ref}`);
  return /<v>([^<]*)<\/v>/.exec(cell)?.[1];
}

describe("stored counts over formula cells", () => {
  it("counts a link written as HYPERLINK() over an empty value in COUNTA", async () => {
    const schema = createExcelSchema<Row>()
      .column("name", { accessor: "name", summary: (s) => [s.label("n"), s.label("")] })
      .column("link", {
        type: "hyperlink",
        accessor: (row) => row.label,
        target: (row) => `https://e.com/${row.i}`,
        as: "formula",
        summary: (s) => [
          s.formula(({ column }) => column.cells().countA()),
          s.formula(({ column }) => column.cells().count()),
        ],
      })
      .build();
    for (const [writer, xml] of Object.entries(await sheets(schema))) {
      // B3 is HYPERLINK(url, ""): a formula, so COUNTA counts it.
      expect([writer, storedValue(xml, "B5"), storedValue(xml, "B6")]).toEqual([writer, "3", "1"]);
    }
  });

  it('counts formula cells that show "" in an Excel table "count" total', async () => {
    const schema = createExcelSchema<Row>({ mode: "excel-table" })
      .column("name", { accessor: "name" })
      .column("flag", {
        formula: ({ refs, fx }) => fx.if(refs.column("name").eq("b"), "", "x"),
        totalsRow: { function: "count" },
      })
      .column("link", {
        type: "hyperlink",
        accessor: (row) => row.label,
        target: (row) => `https://e.com/${row.i}`,
        as: "formula",
        totalsRow: { function: "count" },
      })
      .build();
    for (const [writer, xml] of Object.entries(
      await sheets(schema, { name: "Tc", totalsRow: true }),
    )) {
      expect([writer, storedValue(xml, "B5"), storedValue(xml, "C5")]).toEqual([writer, "3", "3"]);
    }
  });
});

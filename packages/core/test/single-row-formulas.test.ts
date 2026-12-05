import { unzipSync } from "fflate";
import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";

// One-row records compile each formula once and splice in the row number. A literal that happens
// to contain the numbers used to check that compilation makes it fall back to writing each row,
// which must give the same formulas.

type Row = { amount: number; note: string };

const rows: Row[] = [
  { amount: 1, note: "a" },
  { amount: 2, note: "b" },
];

const schema = createExcelSchema<Row>()
  .column("amount", { accessor: "amount" })
  .column("note", { accessor: "note" })
  .column("seriesProbeA", {
    formula: ({ row, fx }) => row.series("amount").average().add(fx.literal(900000002)),
  })
  .column("seriesProbeB", {
    formula: ({ row }) => row.series("amount").sum().add(800000002),
  })
  .column("refProbeA", {
    formula: ({ refs }) => refs.column("amount").add(900000002),
  })
  .column("textProbeB", {
    formula: ({ refs, fx }) => fx.if(refs.column("amount").gt(1), "ACC-800000002", "other"),
  })
  .column("plain", {
    formula: ({ refs }) => refs.column("amount").mul(2),
  })
  .build();

const expected = [
  "(AVERAGE(A2:A2)+900000002)",
  "(SUM(A2:A2)+800000002)",
  "(A2+900000002)",
  "IF((A2&gt;1),&quot;ACC-800000002&quot;,&quot;other&quot;)",
  "(A2*2)",
  "(AVERAGE(A3:A3)+900000002)",
  "(SUM(A3:A3)+800000002)",
  "(A3+900000002)",
  "IF((A3&gt;1),&quot;ACC-800000002&quot;,&quot;other&quot;)",
  "(A3*2)",
];

function formulas(bytes: Uint8Array) {
  const sheet = new TextDecoder().decode(unzipSync(bytes)["xl/worksheets/sheet1.xml"]);
  return [...sheet.matchAll(/<f>([^<]*)<\/f>/g)].map((match) => match[1]);
}

describe("formulas of one-row records", () => {
  it("writes literals that contain the compile probe numbers in buffered mode", () => {
    const bytes = createWorkbook().sheet("S").table("t", { schema, rows }).toUint8ArraySync();

    expect(formulas(bytes)).toEqual(expected);
  });

  it("writes literals that contain the compile probe numbers in stream mode", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const table = await workbook.sheet("S").table("t", { schema });
    await table.commit({ rows: [rows[0]!] });
    await table.commit({ rows: [rows[1]!] });
    const chunks: Uint8Array[] = [];
    for await (const chunk of workbook.toNodeReadable()) chunks.push(chunk as Uint8Array);

    expect(formulas(new Uint8Array(Buffer.concat(chunks)))).toEqual(expected);
  });
});

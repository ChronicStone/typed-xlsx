import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { streamWorkbookBytes } from "./support/ooxml-order";
import { unzipWorkbookEntries } from "./support/xlsx";

type Sale = { region: string; revenue: number };

const schema = createExcelSchema<Sale>()
  .column("region", { header: "Region", accessor: "region" })
  .column("revenue", { header: "Revenue", accessor: "revenue", format: "$#,##0.00" })
  .build();

const rows: Sale[] = [
  { region: "North", revenue: 1200.5 },
  { region: "South", revenue: 800 },
];

/** The number format a pivot's "Sum of Revenue" field is shown with. */
function dataFieldFormat(entries: Map<string, string>) {
  const pivot = [...entries].find(([path]) => path.startsWith("xl/pivotTables/"))![1];
  const id = /<dataField name="Sum of Revenue"[^>]*numFmtId="(\d+)"/.exec(pivot)?.[1];
  if (id === undefined) return undefined;
  const styles = entries.get("xl/styles.xml")!;
  return new RegExp(`<numFmt numFmtId="${id}" formatCode="([^"]*)"`).exec(styles)?.[1];
}

describe("pivot values over a column with a format", () => {
  it("use the column's format in both builders", async () => {
    const buffered = createWorkbook()
      .sheet("Data")
      .table("sales", { schema, rows })
      .sheet("Pivot")
      .pivot("byRegion", ({ refs }) =>
        refs
          .sheet("Data")
          .table("sales")
          .pivot({ rows: ["region"], values: { revenue: "sum" } }),
      );

    const stream = createWorkbookStream({ tempStorage: "memory" });
    const table = await stream.sheet("Data").table("sales", { schema });
    stream
      .sheet("Pivot")
      .pivot("byRegion", table.pivot({ rows: ["region"], values: { revenue: "sum" } }));
    await table.commit({ rows });

    for (const bytes of [buffered.toUint8ArraySync(), await streamWorkbookBytes(stream)]) {
      expect(dataFieldFormat(unzipWorkbookEntries(bytes))).toBe("$#,##0.00");
    }
  });
});

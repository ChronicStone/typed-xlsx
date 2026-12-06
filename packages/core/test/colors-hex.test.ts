import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook } from "../src";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { amount: number };
const rows = [{ amount: 1 }, { amount: -2 }];

function stylesAndSheet(bytes: () => Uint8Array) {
  const entries = unzipWorkbookEntries(bytes());
  return { styles: entries.get("xl/styles.xml")!, sheet: entries.get("xl/worksheets/sheet1.xml")! };
}

describe("colors", () => {
  it("accept a bare hex string, with or without #, and the deprecated { rgb }", () => {
    const schema = createExcelSchema<Row>()
      .column("a", { accessor: "amount", style: { font: { color: "16A34A" } } })
      .column("b", { accessor: "amount", style: { font: { color: "#16A34A" } } })
      .column("c", { accessor: "amount", style: { font: { color: { rgb: "16A34A" } } } })
      .column("d", {
        accessor: "amount",
        dataBar: { color: "#2563EB", negativeColor: "DC2626" },
        colorScale: { colors: ["FFFFFF", "#16A34A"] },
      })
      .build();
    const { styles, sheet } = stylesAndSheet(() =>
      createWorkbook().sheet("S").table("t", { schema, rows }).toUint8ArraySync(),
    );
    // One font for the three spellings of the same color.
    expect(styles.match(/<color rgb="FF16A34A"\/>/g)).toHaveLength(1);
    expect(sheet).toContain('rgb="FF2563EB"');
    expect(sheet).toContain('rgb="FFDC2626"');
    expect(sheet).toContain('rgb="FF16A34A"');
  });

  it("make a literal that is not hex a type error", () => {
    createExcelSchema<Row>()
      // @ts-expect-error "green" is not a hex color.
      .column("a", { accessor: "amount", style: { fill: { color: "green" } } })
      // @ts-expect-error Five digits.
      .column("b", { accessor: "amount", headerStyle: { font: { color: "#16A34" } } })
      // @ts-expect-error Not hex.
      .column("c", { accessor: "amount", dataBar: { color: "#GGGGGG" } })
      // @ts-expect-error Not hex, in the deprecated form.
      .column("d", { accessor: "amount", style: { font: { color: { rgb: "blue" } } } })
      // @ts-expect-error Not hex, in a color scale.
      .column("e", { accessor: "amount", colorScale: { colors: ["FFFFFF", "red"] } })
      .column("f", { accessor: "amount", style: { fill: { color: "FF16A34A" } } })
      .build();
    expect(true).toBe(true);
  });

  it("throws a clear error for a color that is not hex and not a literal", () => {
    const color: string = "green";
    const schema = createExcelSchema<Row>()
      .column("a", { accessor: "amount", style: () => ({ fill: { color } }) })
      .build();
    expect(() =>
      createWorkbook().sheet("S").table("t", { schema, rows }).toUint8ArraySync(),
    ).toThrow(/Color "green" is not a hex color/);
  });
});

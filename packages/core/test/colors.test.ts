import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, richText } from "../src";
import { readWorkbookEntry, unzipWorkbookEntries } from "./support/xlsx";

function build(color: string) {
  const schema = createExcelSchema<{ a: string }>()
    .column("a", {
      accessor: "a",
      style: { font: { color: { rgb: color } }, fill: { color: { rgb: color } } },
      transform: ({ value }) => richText([{ text: value, font: { color: { rgb: color } } }]),
      conditionalStyle: (c) =>
        c.when(({ refs }) => refs.column("a").eq("x"), { font: { color: { rgb: color } } }),
    })
    .build();
  return unzipWorkbookEntries(
    createWorkbook()
      .sheet("S", { tabColor: { rgb: color } })
      .table("t", { schema, rows: [{ a: "x" }] })
      .toUint8ArraySync(),
  );
}

describe("colors", () => {
  it("writes '#'-prefixed hex colors as ARGB everywhere", () => {
    const entries = build("#ff0000");
    const text =
      readWorkbookEntry(entries, "xl/styles.xml") +
      readWorkbookEntry(entries, "xl/worksheets/sheet1.xml");
    expect(text).not.toContain('rgb="#');
    expect(readWorkbookEntry(entries, "xl/styles.xml")).toContain('<color rgb="FFff0000"/>');
    expect(readWorkbookEntry(entries, "xl/styles.xml")).toContain('<fgColor rgb="FFff0000"/>');
    expect(readWorkbookEntry(entries, "xl/worksheets/sheet1.xml")).toContain(
      '<tabColor rgb="FFff0000"/>',
    );
  });

  it("keeps 6- and 8-digit hex as written", () => {
    const styles = readWorkbookEntry(build("80FF0000"), "xl/styles.xml");
    expect(styles).toContain('<color rgb="80FF0000"/>');
    expect(readWorkbookEntry(build("1F6FEB"), "xl/styles.xml")).toContain(
      '<color rgb="FF1F6FEB"/>',
    );
  });

  it("rejects colors that are not hex", () => {
    expect(() => build("red")).toThrow('Color "red" is not a hex color');
    expect(() => build("#12345")).toThrow('Color "#12345" is not a hex color');
  });
});

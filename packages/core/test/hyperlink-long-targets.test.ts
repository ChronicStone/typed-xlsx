import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { label: string; url: string };
const url = (length: number) => {
  const base = "https://example.com/search?q=";
  return base + "a".repeat(length - base.length);
};

function schema(as: "auto" | "link" | "formula") {
  return createExcelSchema<Row>()
    .column("label", { accessor: "label", hyperlink: ({ row }) => ({ target: row.url, as }) })
    .build();
}

function buffered(as: "auto" | "link" | "formula", target: string) {
  return createWorkbook()
    .sheet("Links")
    .table("t", { schema: schema(as), rows: [{ label: "x", url: target }] })
    .toUint8ArraySync();
}

async function streamed(as: "auto" | "link" | "formula", target: string) {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  const table = await workbook.sheet("Links").table("t", { schema: schema(as) });
  await table.commit({ rows: [{ label: "x", url: target }] });
  const sink = new MemoryWorkbookSink();
  await workbook.pipeTo(
    new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
  );
  return sink.toUint8Array();
}

describe("hyperlink targets longer than HYPERLINK() reads", () => {
  it("throw for as: formula over 255 characters, naming the cell (buffered and stream)", async () => {
    expect(() => buffered("formula", url(256))).toThrow(
      /Sheet 'Links', column 'label', data row 1: the hyperlink target has 256 characters; HYPERLINK\(\) reads at most 255/,
    );
    await expect(streamed("formula", url(256))).rejects.toThrow(
      /data row 1: the hyperlink target has 256/,
    );
  });

  it("keep a formula link of exactly 255 characters", () => {
    const xml = unzipWorkbookEntries(buffered("formula", url(255))).get(
      "xl/worksheets/sheet1.xml",
    )!;
    expect(xml).toContain("<f>HYPERLINK(");
  });

  it("are written as cell links in auto mode, with the full target", () => {
    const target = url(430);
    const entries = unzipWorkbookEntries(buffered("auto", target));
    expect(entries.get("xl/worksheets/_rels/sheet1.xml.rels")).toContain(`Target="${target}"`);
    expect(entries.get("xl/worksheets/sheet1.xml")).not.toContain("HYPERLINK(");
  });
});

describe("cell hyperlink targets over Excel's 2,079 characters", () => {
  it.each(["auto", "link", "formula"] as const)("throw in %s mode", async (as) => {
    expect(() => buffered(as, url(2080))).toThrow(/2,080 characters; Excel allows 2,079/);
    await expect(streamed(as, url(2080))).rejects.toThrow(/2,080 characters; Excel allows 2,079/);
  });

  it("accept 2,079 characters", () => {
    expect(() => buffered("auto", url(2079))).not.toThrow();
  });
});

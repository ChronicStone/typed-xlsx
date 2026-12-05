import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { readStream, unzipWorkbookEntries } from "./support/xlsx";

type Row = { id: bigint; label: string };

const big = 9007199254740993n;
const rows: Row[] = [
  { id: big, label: "first" },
  { id: 12n, label: "second" },
];

const schema = createExcelSchema<Row>()
  .column("label", { header: "Label", accessor: "label" })
  .column("id", {
    header: "Id",
    accessor: (row) => row.id as never,
    summary: (summary) => [
      summary.cell({
        init: () => big,
        step: (max: bigint) => max,
        finalize: (max) => max as never,
      }),
    ],
  })
  .build();

async function streamed(strings: "auto" | "inline" | "shared") {
  const workbook = createWorkbookStream({ tempStorage: "memory", strings });
  const table = await workbook.sheet("S").table("t", { schema });
  await table.commit({ rows });
  return unzipWorkbookEntries(await readStream(workbook.toReadableStream()));
}

/** The text a cell shows: its inline string, or the shared string its index points to. */
function cellText(entries: Map<string, string>, ref: string) {
  const sheet = entries.get("xl/worksheets/sheet1.xml")!;
  const cell = new RegExp(`<c r="${ref}"[^>]*?(?:/>|>(.*?)</c>)`).exec(sheet);
  if (!cell) throw new Error(`no cell ${ref}`);
  const inline = /<is><t[^>]*>([^<]*)<\/t><\/is>/.exec(cell[1] ?? "");
  if (inline) return inline[1];
  if (/t="s"/.test(cell[0])) {
    const index = Number(/<v>(\d+)<\/v>/.exec(cell[1]!)![1]);
    const shared = entries.get("xl/sharedStrings.xml");
    if (!shared) throw new Error(`cell ${ref} points at shared string ${index}, but there is none`);
    return [...shared.matchAll(/<si><t[^>]*>([^<]*)<\/t><\/si>/g)][index]?.[1];
  }
  return /<v>([^<]*)<\/v>/.exec(cell[1] ?? "")?.[1];
}

function cellStyle(entries: Map<string, string>, ref: string) {
  const sheet = entries.get("xl/worksheets/sheet1.xml")!;
  return new RegExp(`<c r="${ref}"(?: s="(\\d+)")?`).exec(sheet)?.[1];
}

describe("bigint beyond Number.MAX_SAFE_INTEGER", () => {
  for (const strings of ["auto", "inline", "shared"] as const) {
    it(`writes its exact digits as text in a stream with ${strings} strings`, async () => {
      const entries = await streamed(strings);
      expect(cellText(entries, "B2")).toBe(String(big));
      expect(cellText(entries, "B3")).toBe("12");
      expect(cellText(entries, "B4")).toBe(String(big));
    });
  }

  it("writes the same cells in the buffered builder", () => {
    const workbook = createWorkbook();
    workbook.sheet("S").table("t", { schema, rows });
    const entries = unzipWorkbookEntries(workbook.toUint8ArraySync());
    expect(cellText(entries, "B2")).toBe(String(big));
    expect(cellText(entries, "B4")).toBe(String(big));
  });

  it("pads a bigint like the text or number it is written as", async () => {
    const paddedSchema = createExcelSchema<{ value: unknown }>()
      .column("value", { header: "Value", accessor: (row) => row.value as never })
      .build();
    const values = [big, "text", 12n, 12];
    const workbook = createWorkbookStream({ tempStorage: "memory", strings: "inline" });
    const table = await workbook.sheet("S").table("t", { schema: paddedSchema });
    await table.commit({ rows: values.map((value) => ({ value })) });
    const entries = unzipWorkbookEntries(await readStream(workbook.toReadableStream()));
    expect(cellStyle(entries, "A2")).toBe(cellStyle(entries, "A3"));
    expect(cellStyle(entries, "A4")).toBe(cellStyle(entries, "A5"));
    expect(cellStyle(entries, "A2")).not.toBe(cellStyle(entries, "A4"));
  });
});

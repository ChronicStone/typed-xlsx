import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import type { WorkbookStreamOptions } from "../src";
import { createSharedStringsCollector } from "../src/ooxml/shared-strings";
import { AUTO_SHARED_STRINGS_LIMITS } from "../src/workbook/stream";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { label: string; amount?: number };

const schema = createExcelSchema<Row>()
  .column("label", { accessor: "label", summary: (s) => [s.label("Total")] })
  .column("amount", {
    accessor: (row) => row.amount ?? 0,
    summary: (s) => [s.formula("sum")],
  })
  .build();

async function toBytes(workbook: ReturnType<typeof createWorkbookStream>) {
  return new Uint8Array(await new Response(workbook.toReadableStream()).arrayBuffer());
}

async function streamBytes(
  options: WorkbookStreamOptions,
  batches: Row[][],
  build: (workbook: ReturnType<typeof createWorkbookStream>) => Promise<void> = async () => {},
) {
  const workbook = createWorkbookStream({ tempStorage: "memory", ...options });
  const table = await workbook.sheet("Rows").table("rows", { schema });
  for (const rows of batches) await table.commit({ rows });
  await build(workbook);
  return toBytes(workbook);
}

function sheetXml(bytes: Uint8Array) {
  return unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!;
}

function sstCounts(bytes: Uint8Array) {
  const entries = unzipWorkbookEntries(bytes);
  const sst = entries.get("xl/sharedStrings.xml");
  if (!sst) return undefined;
  const sheet = entries.get("xl/worksheets/sheet1.xml")!;
  return {
    count: Number(/count="(\d+)"/.exec(sst)![1]),
    uniqueCount: Number(/uniqueCount="(\d+)"/.exec(sst)![1]),
    items: sst.match(/<si>/g)?.length ?? 0,
    references: sheet.match(/ t="s"/g)?.length ?? 0,
  };
}

/** The cell `ref`'s XML. */
function cell(xml: string, ref: string) {
  return new RegExp(`<c r="${ref}"[^>]*?(?:/>|>.*?</c>)`).exec(xml)?.[0];
}

const labels = (count: number, prefix = "id-") =>
  Array.from({ length: count }, (_, index) => ({ label: `${prefix}${index}` }));

describe("shared strings collector limits", () => {
  it("returns -1 for a new string once full and keeps sharing known ones", () => {
    const strings = createSharedStringsCollector({ maxUnique: 2 });
    expect(strings.add("a")).toBe(0);
    expect(strings.add("b")).toBe(1);
    expect(strings.add("c")).toBe(-1);
    expect(strings.add("a")).toBe(0);
    expect(strings.count()).toBe(2);
    // Only cells that point into the table count as references.
    expect(strings.references()).toBe(3);
  });

  it("stops at the character budget", () => {
    const strings = createSharedStringsCollector({ maxChars: 5 });
    expect(strings.add("abc")).toBe(0);
    expect(strings.add("def")).toBe(-1);
    expect(strings.add("de")).toBe(1);
    expect(strings.add("x")).toBe(-1);
  });

  it("gives the characters back on rollback", () => {
    const strings = createSharedStringsCollector({ maxChars: 5 });
    strings.add("ab");
    const checkpoint = strings.checkpoint();
    expect(strings.add("cde")).toBe(1);
    expect(strings.add("f")).toBe(-1);
    strings.rollback(checkpoint);
    expect(strings.add("xyz")).toBe(1);
  });
});

// Filling the table takes 65,536 rows.
describe('stream strings: "auto"', { timeout: 60_000 }, () => {
  it('is the default and writes the same file as "shared" under the limits', async () => {
    const rows: Row[] = [
      { label: "Ada", amount: 1 },
      { label: " padded ", amount: 2 },
      { label: "Ada", amount: 3 },
    ];
    const shared = await streamBytes({ strings: "shared" }, [rows]);
    const byDefault = await streamBytes({}, [rows]);
    const auto = await streamBytes({ strings: "auto" }, [rows]);
    const sharedEntries = unzipWorkbookEntries(shared);
    for (const bytes of [byDefault, auto]) {
      const entries = unzipWorkbookEntries(bytes);
      expect([...entries.keys()].sort()).toEqual([...sharedEntries.keys()].sort());
      for (const [path, xml] of entries) expect(xml, path).toBe(sharedEntries.get(path));
    }
  });

  it("writes new strings inline past 65,536 distinct strings and keeps sharing known ones", async () => {
    const full = labels(AUTO_SHARED_STRINGS_LIMITS.maxUnique);
    const bytes = await streamBytes({}, [full, [{ label: "id-7" }, { label: " new one " }]]);
    const xml = sheetXml(bytes);
    const first = full.length + 2; // header row + 65,536 rows
    expect(cell(xml, `A${first}`)).toBe(`<c r="A${first}" s="1" t="s"><v>7</v></c>`);
    expect(cell(xml, `A${first + 1}`)).toBe(
      `<c r="A${first + 1}" t="inlineStr" s="1"><is><t xml:space="preserve"> new one </t></is></c>`,
    );
    const counts = sstCounts(bytes)!;
    expect(counts.uniqueCount).toBe(AUTO_SHARED_STRINGS_LIMITS.maxUnique);
    expect(counts.items).toBe(counts.uniqueCount);
    expect(counts.count).toBe(counts.references);
    expect(counts.count).toBe(AUTO_SHARED_STRINGS_LIMITS.maxUnique + 1);
    // The summary label after the cap is still written, inline.
    expect(xml).toContain("<is><t>Total</t></is>");
  });

  it("writes new strings inline past 4,194,304 characters", async () => {
    const long = (index: number) => `${index}`.padEnd(30_000, "x");
    // 139 strings of 30,000 characters fill 4,170,000; the 140th does not fit.
    const rows = Array.from({ length: 140 }, (_, index) => ({ label: long(index) }));
    const xml = sheetXml(await streamBytes({}, [rows, [{ label: long(0) }]]));
    expect(cell(xml, "A140")).toBe('<c r="A140" s="1" t="s"><v>138</v></c>');
    expect(cell(xml, "A141")).toMatch(/^<c r="A141" t="inlineStr" s="1"><is><t>139x/);
    expect(cell(xml, "A142")).toBe('<c r="A142" s="1" t="s"><v>0</v></c>');
  });

  it("gives a failed batch's strings back to the budget", async () => {
    const workbook = createWorkbookStream({ tempStorage: "memory" });
    const failing = createExcelSchema<{ label: string; fail?: boolean }>()
      .column("label", {
        accessor: (row) => {
          if (row.fail) throw new Error("boom");
          return row.label;
        },
      })
      .build();
    const table = await workbook.sheet("Rows").table("rows", { schema: failing });
    const almostFull = labels(AUTO_SHARED_STRINGS_LIMITS.maxUnique - 1);
    await table.commit({ rows: almostFull });
    await expect(
      table.commit({ rows: [{ label: "takes-the-last-slot" }, { label: "", fail: true }] }),
    ).rejects.toThrow("boom");
    await table.commit({ rows: [{ label: "after-retry" }, { label: "past-the-cap" }] });
    const xml = sheetXml(await toBytes(workbook));
    const row = almostFull.length + 2;
    expect(cell(xml, `A${row}`)).toBe(
      `<c r="A${row}" s="1" t="s"><v>${AUTO_SHARED_STRINGS_LIMITS.maxUnique - 1}</v></c>`,
    );
    expect(cell(xml, `A${row + 1}`)).toContain('t="inlineStr"');
  });
});

describe("stream strings: deprecated memoryProfile", () => {
  const rows = labels(3);
  const hasSst = async (options: WorkbookStreamOptions) =>
    sstCounts(await streamBytes(options, [rows])) !== undefined;

  it("maps each profile to a string mode, and strings wins", async () => {
    expect(await hasSst({ memoryProfile: "low-memory" })).toBe(false);
    expect(await hasSst({ memoryProfile: "compact-file" })).toBe(true);
    expect(await hasSst({ memoryProfile: "balanced" })).toBe(true);
    expect(await hasSst({ memoryProfile: "low-memory", strings: "shared" })).toBe(true);
    expect(await hasSst({ memoryProfile: "compact-file", strings: "inline" })).toBe(false);
  });
});

describe("unsafe bigint cells", () => {
  type BigRow = { name: string; id: bigint };
  // The text column comes first, so a wrong shared-string index would point at "first".
  const bigSchema = createExcelSchema<BigRow>()
    .column("name", { accessor: "name" })
    // bigint is not a typed cell value; it reaches the writer from untyped rows.
    .column("id", {
      accessor: (row) => row.id as unknown as number,
      summary: (s) => [
        s.cell({
          init: () => 9007199254740993n as unknown as number,
          step: (acc) => acc,
          finalize: (acc) => acc,
        }),
      ],
    })
    .build();
  const rows = [{ name: "first", id: 9007199254740993n }];

  it.each(["auto", "inline", "shared"] as const)(
    "writes 9007199254740993n as its digits with strings: %s",
    async (strings) => {
      const workbook = createWorkbookStream({ tempStorage: "memory", strings });
      const table = await workbook.sheet("Rows").table("rows", { schema: bigSchema });
      await table.commit({ rows });
      const bytes = await toBytes(workbook);
      const entries = unzipWorkbookEntries(bytes);
      const xml = entries.get("xl/worksheets/sheet1.xml")!;
      const sst = entries.get("xl/sharedStrings.xml");
      for (const ref of ["B2", "B3"]) {
        const xmlCell = cell(xml, ref)!;
        const index = /t="s"[^>]*><v>(\d+)<\/v>/.exec(xmlCell)?.[1];
        const text =
          index === undefined
            ? /<is><t>([^<]*)<\/t><\/is>/.exec(xmlCell)?.[1]
            : [...sst!.matchAll(/<si><t[^>]*>([^<]*)<\/t><\/si>/g)][Number(index)]?.[1];
        expect(text, `${ref}: ${xmlCell}`).toBe("9007199254740993");
      }
    },
  );

  it("writes 9007199254740993n as its digits in a buffered workbook", () => {
    const bytes = createWorkbook()
      .sheet("Rows")
      .table("rows", { schema: bigSchema, rows })
      .toUint8Array();
    const entries = unzipWorkbookEntries(bytes);
    const xmlCell = cell(entries.get("xl/worksheets/sheet1.xml")!, "B2")!;
    const index = Number(/<v>(\d+)<\/v>/.exec(xmlCell)![1]);
    const items = [
      ...entries.get("xl/sharedStrings.xml")!.matchAll(/<si><t[^>]*>([^<]*)<\/t><\/si>/g),
    ];
    expect(xmlCell).toContain('t="s"');
    expect(items[index]?.[1]).toBe("9007199254740993");
  });
});

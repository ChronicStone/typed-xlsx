import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { readStream, unzipWorkbookEntries } from "./support/xlsx";

type Line = { code: string; label: string | null; amount: number };

function lineSchema(accessor: "code" | ((row: Line) => string)) {
  return createExcelSchema<Line>()
    .column("code", {
      accessor,
      header: "Identifier",
      maxWidth: 6,
      ...(typeof accessor === "function" ? { note: () => "" } : {}),
    })
    .column("label", { accessor: "label", style: { font: { size: 26 } } })
    .column("amount", { accessor: "amount", format: "#,##0.00", dataBar: {} })
    .column("copy", { formula: ({ refs }) => refs.column("label") })
    .column("double", {
      formula: ({ refs }) => refs.column("amount").mul(2),
      summary: (summary) => [summary.formula("sum")],
    })
    .build();
}

afterEach(() => vi.unstubAllGlobals());

describe("compiled body rows", () => {
  it("preserves dynamic formatting and row callbacks for single-item arrays", () => {
    const rows = [
      { code: "123", prices: [10] },
      { code: "北\n京", prices: [15] },
    ];
    type Item = (typeof rows)[number];
    const write = (accessor: "code" | ((row: Item) => string)) => {
      const style = vi.fn(({ rowIndex }: { rowIndex: number }) => ({
        font: { bold: rowIndex === 0, size: 25 },
      }));
      const format = vi.fn(({ rowIndex }: { rowIndex: number }) => (rowIndex ? "0.00" : "0%"));
      const schema = createExcelSchema<Item>()
        .column("code", {
          accessor,
          style,
          ...(typeof accessor === "function" ? { note: () => "" } : {}),
        })
        .column("price", { accessor: "prices", format })
        .rows({ style: ({ rowIndex }) => ({ font: { italic: rowIndex === 1 } }) })
        .build();
      const bytes = createWorkbook()
        .sheet("Orders")
        .table("items", { schema, rows })
        .toUint8ArraySync();
      expect(style).toHaveBeenCalledTimes(rows.length);
      expect(format).toHaveBeenCalledTimes(rows.length);
      return unzipWorkbookEntries(bytes);
    };
    expect(write("code")).toEqual(write((row) => row.code));
  });

  it("reuses accessor and transform results up to a mid-record expansion", () => {
    const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const calls: string[] = [];
    const schema = createExcelSchema<{ id: number }>()
      .column("first", {
        accessor: (row) => {
          calls.push(`first${row.id}`);
          return row.id;
        },
      })
      .column("parts", {
        accessor: "id",
        transform: ({ value }) => {
          calls.push(`parts${value}`);
          return value === 2 ? [20, 21] : [value * 10];
        },
      })
      .column("last", {
        accessor: (row) => {
          calls.push(`last${row.id}`);
          return row.id;
        },
      })
      .build();
    const bytes = createWorkbook()
      .sheet("Orders")
      .table("items", { schema, rows })
      .toUint8ArraySync();
    expect(calls).toEqual(rows.flatMap(({ id }) => [`first${id}`, `parts${id}`, `last${id}`]));
    const sheet = unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml");
    expect(sheet).toContain('ref="A3:A4"');
    expect(sheet).toContain("<v>21</v>");
    expect(sheet).toContain("<v>30</v>");
  });

  it("rejects the export if a worksheet compression job fails", async () => {
    const { getBuiltinModule } = process;
    const zlib = getBuiltinModule("node:zlib");
    const failure = new Error("worksheet compression failed");
    vi.stubGlobal("process", {
      ...process,
      getBuiltinModule: (name: string) =>
        name === "node:zlib"
          ? {
              ...zlib,
              deflateRaw: (
                bytes: Uint8Array,
                options: import("node:zlib").ZlibOptions,
                callback: import("node:zlib").CompressCallback,
              ) => {
                if (bytes.length >= 1024 * 1024) callback(failure, Buffer.alloc(0));
                else zlib.deflateRaw(bytes, options, callback);
              },
            }
          : getBuiltinModule(name),
    });
    const rows = Array.from({ length: 9000 }, (_, index) => ({
      code: "X",
      label: "a",
      amount: index,
    }));
    const book = createWorkbook()
      .sheet("Orders")
      .table("items", { schema: lineSchema("code"), rows });
    await expect(book.toUint8Array()).rejects.toBe(failure);
  });

  it("preserves worksheet order and contents across asynchronous compression blocks", async () => {
    const rows = Array.from({ length: 9000 }, (_, index) => ({
      code: `item-${index}`,
      label: "a & b 🍎",
      amount: index,
    }));
    const schema = lineSchema("code");
    const exportBook = () =>
      createWorkbook()
        .sheet("One")
        .table("first", { schema, rows })
        .sheet("Two")
        .table("second", { schema, rows, title: "Second 🛒" });
    const expected = unzipWorkbookEntries(exportBook().toUint8ArraySync());
    const actual = unzipWorkbookEntries(await exportBook().toUint8Array());
    expect(actual).toEqual(expected);
    vi.stubGlobal("process", { ...process, getBuiltinModule: undefined });
    expect(unzipWorkbookEntries(await exportBook().toUint8Array())).toEqual(expected);
  });

  it("matches the general planner for headers, widths, formula caches and summaries", () => {
    const rows = [
      { code: "0001", label: null, amount: 999.999 },
      { code: "A&B", label: "東京\n🍎", amount: 999999999999999 },
    ];
    const write = (schema: ReturnType<typeof lineSchema>) =>
      unzipWorkbookEntries(
        createWorkbook()
          .sheet("Orders")
          .table("orders", { title: "Orders 💡", schema, rows })
          .toUint8ArraySync(),
      );
    expect(write(lineSchema("code"))).toEqual(write(lineSchema((row) => row.code)));
  });

  it.each(["buffered", "stream"])("reads an expanded record only once in %s mode", async (mode) => {
    type RecordRow = { name: string; parts: string[] };
    const readName = vi.fn((row: RecordRow) => row.name);
    const readParts = vi.fn((row: RecordRow) => row.parts);
    const schema = createExcelSchema<RecordRow>()
      .column("name", { accessor: readName })
      .column("parts", { accessor: readParts })
      .build();
    const rows = [
      { name: "one", parts: ["a"] },
      { name: "two", parts: ["b", "c"] },
    ];
    let bytes: Uint8Array;
    if (mode === "buffered") {
      bytes = createWorkbook().sheet("S").table("items", { schema, rows }).toUint8ArraySync();
    } else {
      const book = createWorkbookStream({ tempStorage: "memory", strings: "inline" });
      const table = await book.sheet("S").table("items", { schema });
      await table.commit({ rows });
      bytes = await readStream(book.toReadableStream());
    }
    expect(readName).toHaveBeenCalledTimes(rows.length);
    expect(readParts).toHaveBeenCalledTimes(rows.length);
    expect(unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")).toContain('ref="A3:A4"');
  });

  it.each([1, 2])(
    "matches portable streaming for multiple batches across %i table(s)",
    async (count) => {
      const schema = lineSchema("code");
      async function write() {
        const book = createWorkbookStream({ tempStorage: "memory", strings: "inline" });
        const sheet = book.sheet("S", { tablesPerRow: 2 });
        for (let index = 0; index < count; index++) {
          const table = await sheet.table(`items${index}`, { schema });
          for (const batch of [0, 1]) {
            const rows = Array.from({ length: 420 }, (_, offset) => ({
              code: `${index}-${batch}-${offset}`,
              label: "🛒 café & tea",
              amount: offset,
            }));
            await table.commit({ rows });
          }
        }
        return unzipWorkbookEntries(await readStream(book.toReadableStream()));
      }
      const native = await write();
      vi.stubGlobal("process", { ...process, getBuiltinModule: undefined });
      expect(native).toEqual(await write());
      expect(native.get("xl/worksheets/sheet1.xml")).toContain(`${count - 1}-1-419`);
    },
  );
});

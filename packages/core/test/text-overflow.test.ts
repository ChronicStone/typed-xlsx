import { describe, expect, it } from "vitest";
import {
  createExcelSchema,
  createWorkbook,
  createWorkbookStream,
  type WorkbookTextOverflow,
} from "../src";
import { fitCellText } from "../src/workbook/internal/limits";
import { unzipWorkbookEntries } from "./support/xlsx";

const LIMIT = 32_767;
const OVER = "x".repeat(LIMIT + 1);
const ELLIPSIS = "…";

type Row = { note: string };
type Mode = "buffered" | "stream-shared" | "stream-inline";
const MODES: Mode[] = ["buffered", "stream-shared", "stream-inline"];

/** Every text node the workbook wrote, from the worksheets and the shared strings. */
function writtenTexts(bytes: Uint8Array) {
  const texts: string[] = [];
  for (const [path, xml] of unzipWorkbookEntries(bytes)) {
    if (!path.startsWith("xl/worksheets/sheet") && path !== "xl/sharedStrings.xml") continue;
    for (const match of xml.matchAll(/<t[^>]*>([^<]*)<\/t>/g)) texts.push(match[1]!);
  }
  return texts;
}

async function collect(stream: ReadableStream<Uint8Array>) {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Writes one table in the given mode and returns the file's bytes. */
async function write(
  mode: Mode,
  textOverflow: WorkbookTextOverflow | undefined,
  input: { schema: unknown; rows: object[]; context?: object; title?: string },
): Promise<Uint8Array> {
  const options = textOverflow === undefined ? {} : { textOverflow };

  if (mode === "buffered") {
    return createWorkbook(options)
      .sheet("S")
      .table("t", input as never)
      .toUint8Array();
  }

  const workbook = createWorkbookStream({
    ...options,
    tempStorage: "memory",
    strings: mode === "stream-shared" ? "shared" : "inline",
  });
  try {
    const { rows, ...rest } = input;
    const table = await workbook.sheet("S").table("t", rest as never);
    await (table as unknown as { commit(batch: { rows: object[] }): Promise<void> }).commit({
      rows,
    });
    return await collect(workbook.toReadableStream());
  } finally {
    await workbook.dispose();
  }
}

const noteSchema = createExcelSchema<Row>().column("note", { header: "Note", accessor: "note" });

describe("textOverflow", () => {
  describe.each(MODES)("%s", (mode) => {
    const schema = noteSchema.build();

    it("throws by default, naming the cell", async () => {
      await expect(write(mode, undefined, { schema, rows: [{ note: OVER }] })).rejects.toThrow(
        "Cell A2 has 32,768 characters; Excel allows 32,767 per cell. Shorten the text or split it across cells.",
      );
    });

    it('throws with "error", with the same message as the default', async () => {
      await expect(write(mode, "error", { schema, rows: [{ note: OVER }] })).rejects.toThrow(
        "Cell A2 has 32,768 characters; Excel allows 32,767 per cell. Shorten the text or split it across cells.",
      );
    });

    it("truncates a value cell to 32,767 characters ending with an ellipsis", async () => {
      const bytes = await write(mode, "truncate", { schema, rows: [{ note: "y".repeat(40_000) }] });
      const texts = writtenTexts(bytes);

      expect(texts).toContain("Note");
      expect(texts).toContain("y".repeat(LIMIT - 1) + ELLIPSIS);
      expect(Math.max(...texts.map((text) => text.length))).toBe(LIMIT);
    });

    it("leaves text of exactly 32,767 characters untouched", async () => {
      const exact = "z".repeat(LIMIT);
      const bytes = await write(mode, "truncate", { schema, rows: [{ note: exact }] });

      expect(writtenTexts(bytes)).toContain(exact);
    });

    it("truncates text of 32,768 characters, the first one over", async () => {
      const bytes = await write(mode, "truncate", { schema, rows: [{ note: OVER }] });

      expect(writtenTexts(bytes)).toContain("x".repeat(LIMIT - 1) + ELLIPSIS);
    });

    it("keeps a surrogate pair that ends exactly before the ellipsis", async () => {
      // The pair sits at characters 32,765 and 32,766 (1-based), the last two that are kept.
      const note = "x".repeat(LIMIT - 3) + "😀" + "tail".repeat(10);
      const bytes = await write(mode, "truncate", { schema, rows: [{ note }] });

      expect(writtenTexts(bytes)).toContain("x".repeat(LIMIT - 3) + "😀" + ELLIPSIS);
    });

    it("drops half a surrogate pair instead of leaving it before the ellipsis", async () => {
      // The high surrogate would be the last kept character, its low surrogate cut away.
      const note = "x".repeat(LIMIT - 2) + "😀" + "tail".repeat(10);
      const bytes = await write(mode, "truncate", { schema, rows: [{ note }] });
      const truncated = writtenTexts(bytes).find((text) => text.endsWith(ELLIPSIS))!;

      expect(truncated).toBe("x".repeat(LIMIT - 2) + ELLIPSIS);
      expect(truncated).toHaveLength(LIMIT - 1);
    });

    it("truncates a long string produced by transform", async () => {
      const transformed = createExcelSchema<{ lines: string[] }>()
        .column("lines", {
          header: "Lines",
          accessor: "lines",
          transform: ({ value }) => value.join("\n"),
        })
        .build();
      const lines = Array.from({ length: 5_000 }, (_, index) => `line ${index}`);
      const joined = lines.join("\n");
      expect(joined.length).toBeGreaterThan(LIMIT);

      const bytes = await write(mode, "truncate", { schema: transformed, rows: [{ lines }] });
      const texts = writtenTexts(bytes);

      expect(texts).toContain(joined.slice(0, LIMIT - 1) + ELLIPSIS);

      await expect(
        write(mode, undefined, { schema: transformed, rows: [{ lines }] }),
      ).rejects.toThrow(/Cell A2 has \d+,\d{3} characters; Excel allows 32,767 per cell/);
    });

    it("truncates a column header", async () => {
      const longHeader = createExcelSchema<Row>()
        .column("note", { header: "h".repeat(40_000), accessor: "note" })
        .build();

      await expect(
        write(mode, undefined, { schema: longHeader, rows: [{ note: "a" }] }),
      ).rejects.toThrow(/Cell A1 has 40,000 characters/);

      const bytes = await write(mode, "truncate", { schema: longHeader, rows: [{ note: "a" }] });
      expect(writtenTexts(bytes)).toContain("h".repeat(LIMIT - 1) + ELLIPSIS);
    });

    it("truncates the header of a dynamic column", async () => {
      const dynamic = createExcelSchema<Row, { labels: string[] }>()
        .column("note", { header: "Note", accessor: "note" })
        .dynamic("extra", (builder, { ctx }) => {
          ctx.labels.forEach((label, index) => {
            builder.column(`extra${index}`, { header: label, accessor: "note" });
          });
        })
        .build();
      const label = "d".repeat(33_000);

      await expect(
        write(mode, undefined, {
          schema: dynamic,
          context: { labels: [label] },
          rows: [{ note: "a" }],
        }),
      ).rejects.toThrow(/Cell B1 has 33,000 characters/);

      const bytes = await write(mode, "truncate", {
        schema: dynamic,
        context: { labels: [label] },
        rows: [{ note: "a" }],
      });
      expect(writtenTexts(bytes)).toContain("d".repeat(LIMIT - 1) + ELLIPSIS);
    });

    it("truncates a group header and a table title", async () => {
      const grouped = createExcelSchema<Row>()
        .group("g", { header: "G".repeat(35_000) }, (group) =>
          group.column("note", { header: "Note", accessor: "note" }),
        )
        .build();

      await expect(
        write(mode, undefined, { schema: grouped, rows: [{ note: "a" }] }),
      ).rejects.toThrow(/Cell A1 has 35,000 characters/);

      const bytes = await write(mode, "truncate", { schema: grouped, rows: [{ note: "a" }] });
      expect(writtenTexts(bytes)).toContain("G".repeat(LIMIT - 1) + ELLIPSIS);

      const titled = await write(mode, "truncate", {
        schema,
        rows: [{ note: "a" }],
        title: "T".repeat(36_000),
      });
      expect(writtenTexts(titled)).toContain("T".repeat(LIMIT - 1) + ELLIPSIS);
    });

    it("truncates a summary label", async () => {
      const summarized = createExcelSchema<Row>()
        .column("note", {
          header: "Note",
          accessor: "note",
          summary: (summary) => [summary.label("S".repeat(40_000))],
        })
        .build();
      const rows = [{ note: "a" }];

      await expect(write(mode, undefined, { schema: summarized, rows })).rejects.toThrow(
        /characters; Excel allows 32,767 per cell/,
      );

      const bytes = await write(mode, "truncate", { schema: summarized, rows });
      expect(writtenTexts(bytes)).toContain("S".repeat(LIMIT - 1) + ELLIPSIS);
    });

    it("keeps an excel table's column name equal to its truncated header cell", async () => {
      const tableSchema = createExcelSchema<Row>({ mode: "excel-table" })
        .column("note", { header: "h".repeat(40_000), accessor: "note" })
        .build();
      const bytes = await write(mode, "truncate", { schema: tableSchema, rows: [{ note: "a" }] });
      const expected = "h".repeat(LIMIT - 1) + ELLIPSIS;

      expect(writtenTexts(bytes)).toContain(expected);
      expect(unzipWorkbookEntries(bytes).get("xl/tables/table1.xml")).toContain(
        `<tableColumn id="1" name="${expected}"/>`,
      );
    });

    it("leaves a file without over-long text identical with either policy", async () => {
      const rows = [{ note: "short" }, { note: "z".repeat(LIMIT) }];
      const withError = await write(mode, "error", { schema, rows });
      const withTruncate = await write(mode, "truncate", { schema, rows });

      const sheet = (bytes: Uint8Array) =>
        unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml");
      expect(sheet(withTruncate)).toBe(sheet(withError));
      expect(writtenTexts(withTruncate)).toEqual(writtenTexts(withError));
    });
  });
});

describe("fitCellText", () => {
  it("returns the same string when it fits, whatever the policy", () => {
    const text = "a".repeat(LIMIT);
    expect(fitCellText("A1", text)).toBe(text);
    expect(fitCellText("A1", text, "truncate")).toBe(text);
  });

  it("cuts to exactly 32,767 characters", () => {
    const cut = fitCellText("A1", "b".repeat(100_000), "truncate");
    expect(cut).toHaveLength(LIMIT);
    expect(cut.endsWith(ELLIPSIS)).toBe(true);
  });

  it("drops a high surrogate left at the cut, and keeps a complete pair", () => {
    expect(fitCellText("A1", "x".repeat(LIMIT - 2) + "😀".repeat(3), "truncate")).toBe(
      "x".repeat(LIMIT - 2) + ELLIPSIS,
    );
    expect(fitCellText("A1", "x".repeat(LIMIT - 3) + "😀".repeat(3), "truncate")).toBe(
      "x".repeat(LIMIT - 3) + "😀" + ELLIPSIS,
    );
  });

  it("never splits a pair of an emoji run", () => {
    // Every other offset of an emoji-only string would land inside a pair.
    for (const prefix of [LIMIT - 4, LIMIT - 3, LIMIT - 2]) {
      const cut = fitCellText("A1", "x".repeat(prefix) + "😀".repeat(5), "truncate");
      const body = cut.slice(0, -1);
      const last = body.charCodeAt(body.length - 1);
      expect(last >= 0xd800 && last <= 0xdbff).toBe(false);
      expect(cut.length).toBeLessThanOrEqual(LIMIT);
    }
  });
});

import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { amounts: number[] };

// The docs' "sum of per-record averages": one term per record.
const averageSchema = createExcelSchema<Row>()
  .column("amount", {
    accessor: (row) => row.amounts,
    summary: (summary) => [
      summary.formula(({ column }) => column.rows().sum((row) => row.cells().average())),
      summary.formula(({ column }) => column.rows().average((row) => row.cells().max())),
      summary.formula(({ column }) => column.rows().count((row) => row.cells().min())),
      summary.formula(({ column }) => column.rows().max((row) => row.cells().sum())),
    ],
  })
  .build();

const sumSchema = createExcelSchema<Row>()
  .column("amount", {
    accessor: (row) => row.amounts,
    summary: (summary) => [
      summary.formula(({ column }) => column.rows().sum((row) => row.cells().sum())),
      summary.formula(({ column }) => column.rows().sum((row) => row.cells().count())),
    ],
  })
  .build();

const rows = (count: number): Row[] =>
  Array.from({ length: count }, (_, index) => ({ amounts: [index, index + 1] }));

function formulas(xml: string) {
  return [...xml.matchAll(/<f>([^<]*)<\/f>/g)].map((match) => match[1]!);
}

function bufferedFormulas(schema: typeof averageSchema, count: number) {
  const bytes = createWorkbook()
    .sheet("Rows")
    .table("rows", { schema, rows: rows(count) })
    .toUint8ArraySync();
  return formulas(unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!);
}

async function streamFormulas(schema: typeof averageSchema, count: number) {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  const table = await workbook.sheet("Rows").table("rows", { schema });
  await table.commit({ rows: rows(count) });
  const sink = new MemoryWorkbookSink();
  await workbook.pipeTo(
    new WritableStream({
      write: (chunk) => sink.write(chunk),
      close: () => sink.close(),
    }),
  );
  return formulas(unzipWorkbookEntries(sink.toUint8Array()).get("xl/worksheets/sheet1.xml")!);
}

/** Largest argument count of any function call in a formula. */
function maxArguments(formula: string) {
  const stack: number[] = [];
  let max = 0;
  for (const char of formula) {
    if (char === "(") stack.push(1);
    else if (char === ",") stack[stack.length - 1]! += 1;
    else if (char === ")") max = Math.max(max, stack.pop()!);
  }
  return max;
}

describe.each([
  [
    "buffered",
    async (schema: typeof averageSchema, count: number) => bufferedFormulas(schema, count),
  ],
  ["stream", streamFormulas],
] as const)("row-aware summary formulas (%s)", (_mode, build) => {
  it("keeps small tables byte-identical", async () => {
    const [sum, average, count, max] = await build(averageSchema, 2);
    expect(sum).toBe("SUM(AVERAGE(A2:A3),AVERAGE(A4:A5))");
    expect(average).toBe("AVERAGE(MAX(A2:A3),MAX(A4:A5))");
    expect(count).toBe("COUNT(MIN(A2:A3),MIN(A4:A5))");
    expect(max).toBe("MAX(SUM(A2:A3),SUM(A4:A5))");
  });

  it("stays within 255 arguments per function at 300 records, with the same meaning", async () => {
    const [sum, average, count, max] = await build(averageSchema, 300);
    for (const formula of [sum, average, count, max]) {
      expect(maxArguments(formula!)).toBeLessThanOrEqual(255);
      expect(formula!.length).toBeLessThanOrEqual(8_192);
    }
    const terms = (inner: string) =>
      Array.from({ length: 300 }, (_, index) => `${inner}(A${2 + index * 2}:A${3 + index * 2})`);
    const average300 = terms("AVERAGE");
    expect(sum).toBe(
      `SUM(SUM(${average300.slice(0, 255).join(",")}),SUM(${average300.slice(255).join(",")}))`,
    );
    const max300 = terms("MAX");
    // AVERAGE is not associative: an average of averages is wrong, so divide the total by the count.
    expect(average).toBe(
      `SUM(SUM(${max300.slice(0, 255).join(",")}),SUM(${max300.slice(255).join(",")}))/300`,
    );
    const min300 = terms("MIN");
    // COUNT of COUNTs would count the groups: add the group counts instead.
    expect(count).toBe(
      `SUM(COUNT(${min300.slice(0, 255).join(",")}),COUNT(${min300.slice(255).join(",")}))`,
    );
    const sum300 = terms("SUM");
    expect(max).toBe(
      `MAX(MAX(${sum300.slice(0, 255).join(",")}),MAX(${sum300.slice(255).join(",")}))`,
    );
  });

  it("collapses a sum of per-record sums or counts into one range", async () => {
    expect(await build(sumSchema, 5_000)).toEqual(["SUM(A2:A10001)", "COUNT(A2:A10001)"]);
  });

  it("names the column and summary when a formula exceeds 8,192 characters", async () => {
    await expect(build(averageSchema, 5_000)).rejects.toThrow(
      /Summary 1 of column 'amount'.*8,192.*reducer summary/,
    );
  });
});
